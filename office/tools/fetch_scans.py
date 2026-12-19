"""Replace the office's synthesised PBR sets with scanned Poly Haven materials (CC0).

Each scan keeps its own structure (pores, grain, fibres, AO, roughness breakup) but is
re-toned to the material the room was designed around: the albedo takes the old set's
mean colour (measured reflectance values from materials.js), and roughness is
re-centred on the old mean so the tuned look of each surface is preserved. See
docs/texture-quality.md.

    python3 tools/fetch_scans.py            # all sets
    python3 tools/fetch_scans.py walnut     # one set
"""
import io, json, os, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'textures')
CACHE = '/tmp/ph-cache'
API = 'https://api.polyhaven.com/files/'
UA = {'User-Agent': 'cyruslcoulter.com-office-texture-tool'}
get = lambda url, t: urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=t)

# name: (poly haven id, output px, size in metres, albedo mode, contrast, roughness std)
#   albedo mode 'tone': scan luminance structure on the old colour (keeps the palette)
#               'hue':  per-channel gain, keeping the scan's own colour shifts (wood)
SETS = {
    'floor_concrete':   ('concrete_floor_01',     2048, 2.0, 'tone', 0.75, 0.05),
    'wall_concrete':    ('concrete_wall_008',     2048, 2.71, 'tone', 1.0, 0.06),
    'ceiling_concrete': ('white_plaster_02',      1024, 1.0, 'tone', 0.8, 0.05),
    'walnut':           ('walnut_veneer',         2048, 1.8, 'hue', 1.0, 0.06),
    'rug_wool':         ('poly_wool_herringbone', 1024, 0.8, 'tone', 1.0, 0.04),  # chunky flat-weave scale
    'chair_fabric':     ('knitted_fleece',        1024, 0.27, 'tone', 0.9, 0.04),
    'felt':             ('polar_fleece',          1024, 0.27, 'tone', 0.7, 0.03),
}


def fetch(url):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, url.rsplit('/', 1)[1])
    if not os.path.exists(path):
        with get(url, 120) as r, open(path, 'wb') as f:
            f.write(r.read())
    return Image.open(path)


def maps(asset):
    files = json.load(get(API + asset, 60))
    pick = lambda key: files[key]['2k']['jpg']['url']
    return fetch(pick('Diffuse')), fetch(pick('nor_gl')), fetch(pick('arm'))


def to_lin(a): return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
def to_srgb(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.clip(a, 0, None), 1 / 2.4) - 0.055)


def build(name):
    asset, px, size, mode, contrast, rstd = SETS[name]
    old_alb = np.asarray(Image.open(os.path.join(ROOT, name + '_albedo.webp')).convert('RGB'), np.float64) / 255
    old_orm = np.asarray(Image.open(os.path.join(ROOT, name + '_orm.webp')).convert('RGB'), np.float64) / 255
    diff, nor, arm = (m.convert('RGB').resize((px, px), Image.LANCZOS) for m in maps(asset))

    # Albedo, in linear light so the mean reflectance is what the material asked for.
    d = to_lin(np.asarray(diff, np.float64) / 255)
    target = to_lin(old_alb).reshape(-1, 3).mean(0)
    if mode == 'tone':
        lum = d @ [0.2126, 0.7152, 0.0722]
        rel = 1 + contrast * (lum / lum.mean() - 1)
        out = target * rel[..., None]
    else:
        gain = target / d.reshape(-1, 3).mean(0)
        out = d * gain
        out = target + contrast * (out - target)
    alb = Image.fromarray((np.clip(to_srgb(np.clip(out, 0, 1)), 0, 1) * 255 + .5).astype(np.uint8))

    # ORM: AO and roughness from the scan; roughness re-centred on the tuned mean.
    a = np.asarray(arm, np.float64) / 255
    ao = 1 - 0.85 * (1 - a[..., 0])
    r = a[..., 1]
    r = old_orm[..., 1].mean() + (r - r.mean()) * (rstd / max(r.std(), 1e-4))
    orm = np.stack([ao, np.clip(r, 0.02, 1), np.zeros_like(r)], -1)
    orm = Image.fromarray((orm * 255 + .5).astype(np.uint8))

    for kind, im in (('albedo', alb), ('normal', nor), ('orm', orm)):
        im.save(os.path.join(ROOT, f'{name}_{kind}.webp'), 'WEBP', quality=88 if kind == 'albedo' else 90, method=6)
    return size


if __name__ == '__main__':
    names = sys.argv[1:] or list(SETS)
    sizes_path = os.path.join(ROOT, 'textures.json')
    sizes = json.load(open(sizes_path))
    for n in names:
        sizes[n] = build(n)
        print('built', n, SETS[n][0])
    json.dump(sizes, open(sizes_path, 'w'), indent=1, sort_keys=True)
