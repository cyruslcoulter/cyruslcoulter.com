"""Replace the office's synthesised PBR sets with scanned Poly Haven materials (CC0).

Each scan keeps its own structure (pores, grain, fibres, AO, roughness breakup) but is
re-toned to the material the room was designed around: the albedo takes the designed
mean colour (measured reflectance values, linear RGB below), and roughness is
re-centred on the designed mean so the tuned look of each surface is preserved. The
targets are fixed numbers, so re-running a set is idempotent. See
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

# Designed mean albedo (linear RGB) and roughness of each material, measured from the
# original hand-tuned sets.
WALNUT = (0.0714, 0.0412, 0.0267)
TONES = {
    'floor_concrete':   ((0.2665, 0.2597, 0.2535), 0.332),
    'wall_concrete':    ((0.2325, 0.2272, 0.2209), 0.591),
    'ceiling_concrete': ((0.2878, 0.2796, 0.2734), 0.753),
    'walnut':           (WALNUT, 0.446),
    'rug_wool':         ((0.1864, 0.1736, 0.1498), 0.932),
    'chair_fabric':     ((0.0221, 0.0213, 0.0241), 0.951),
    'felt':             ((0.0336, 0.0332, 0.0360), 0.980),
    # Book cloth / leatherette notebook cover (0x18181a).
    'cover':            ((0.0091, 0.0091, 0.0103), 0.70),
}

# name: dict(asset, px, size in metres, albedo mode, contrast, roughness std, [options])
#   mode 'tone': scan luminance structure on the designed colour (keeps the palette)
#        'hue':  per-channel gain, keeping the scan's own colour shifts (wood)
#   rot: quarter turns applied to every map so grain runs along V (boxUV grainAxis)
#   knee: soft-compress albedo highlights above this multiple of the mean (aggregate)
#   res: source resolution on Poly Haven
SETS = {
    # Ground and polished "salt and pepper" concrete: paste dominates, aggregate is a
    # fine sparkle, not terrazzo. Contrast and the white chips are held down.
    'floor_concrete':   dict(asset='concrete_floor_01', px=2048, size=2.0, mode='tone', contrast=0.5, rstd=0.045, knee=1.25),
    'wall_concrete':    dict(asset='concrete_wall_008', px=2048, size=2.71, mode='tone', contrast=1.0, rstd=0.06),
    'ceiling_concrete': dict(asset='white_plaster_02', px=1024, size=1.0, mode='tone', contrast=0.8, rstd=0.05),
    # Rift-cut black walnut: straight, fine grain with a gentle figure. The scan's grain
    # runs along U, so it is turned a quarter so grain follows V like every walnut UV.
    'walnut':           dict(asset='black_walnut_veneer_02', px=2048, size=1.0, mode='hue', contrast=1.45, rstd=0.07, rot=1),
    'rug_wool':         dict(asset='poly_wool_herringbone', px=1024, size=0.8, mode='tone', contrast=1.0, rstd=0.04),
    'chair_fabric':     dict(asset='knitted_fleece', px=1024, size=0.27, mode='tone', contrast=0.9, rstd=0.04),
    'felt':             dict(asset='polar_fleece', px=1024, size=0.27, mode='tone', contrast=0.7, rstd=0.03),
    'cover':            dict(asset='fabric_leather_02', px=512, size=0.25, mode='tone', contrast=0.6, rstd=0.05, res='1k'),
}


def fetch(url):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, url.rsplit('/', 1)[1])
    if not os.path.exists(path):
        with get(url, 120) as r, open(path, 'wb') as f:
            f.write(r.read())
    return Image.open(path)


def maps(asset, res='2k'):
    files = json.load(get(API + asset, 60))
    pick = lambda key: files[key][res]['jpg']['url']
    return fetch(pick('Diffuse')), fetch(pick('nor_gl')), fetch(pick('arm'))


def to_lin(a): return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
def to_srgb(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.clip(a, 0, None), 1 / 2.4) - 0.055)


def rotate_normal(n, k):
    """Rotate an OpenGL tangent-space normal map image by k quarter turns (CCW)."""
    n = np.rot90(n, k)
    x, y = n[..., 0] - .5, n[..., 1] - .5
    for _ in range(k % 4):
        # Image CCW rotation by 90 degrees maps the tangent (x) to -bitangent... in
        # GL convention (y up in texture space) a CCW turn sends (x, y) -> (-y, x).
        x, y = -y, x
    return np.stack([x + .5, y + .5, n[..., 2]], -1)


def build(name):
    s = SETS[name]
    target, rmean = TONES[name]
    target = np.array(target)
    px, rot = s['px'], s.get('rot', 0)
    diff, nor, arm = (m.convert('RGB').resize((px, px), Image.LANCZOS) for m in maps(s['asset'], s.get('res', '2k')))
    d = to_lin(np.asarray(diff, np.float64) / 255)
    n = np.asarray(nor, np.float64) / 255
    a = np.asarray(arm, np.float64) / 255
    if rot:
        d, a = np.rot90(d, rot), np.rot90(a, rot)
        n = rotate_normal(n, rot)

    # Albedo, in linear light so the mean reflectance is what the material asked for.
    lum = d @ [0.2126, 0.7152, 0.0722]
    rel = lum / lum.mean()
    if 'knee' in s:
        k = s['knee']
        rel = np.where(rel > k, k + (rel - k) * 0.35, rel)
        rel /= rel.mean()
    if s['mode'] == 'tone':
        out = target * (1 + s['contrast'] * (rel - 1))[..., None]
    else:
        out = d * (target / d.reshape(-1, 3).mean(0))
        out = target + s['contrast'] * (out - target)
    alb = Image.fromarray((np.clip(to_srgb(np.clip(out, 0, 1)), 0, 1) * 255 + .5).astype(np.uint8))

    # ORM: AO and roughness from the scan; roughness re-centred on the tuned mean.
    ao = 1 - 0.85 * (1 - a[..., 0])
    r = a[..., 1]
    r = rmean + (r - r.mean()) * (s['rstd'] / max(r.std(), 1e-4))
    orm = np.stack([ao, np.clip(r, 0.02, 1), np.zeros_like(r)], -1)
    orm = Image.fromarray((orm * 255 + .5).astype(np.uint8))
    nrm = Image.fromarray((np.clip(n, 0, 1) * 255 + .5).astype(np.uint8))

    for kind, im in (('albedo', alb), ('normal', nrm), ('orm', orm)):
        im.save(os.path.join(ROOT, f'{name}_{kind}.webp'), 'WEBP', quality=88 if kind == 'albedo' else 90, method=6)
    return s['size']


if __name__ == '__main__':
    names = sys.argv[1:] or list(SETS)
    sizes_path = os.path.join(ROOT, 'textures.json')
    sizes = json.load(open(sizes_path))
    for n in names:
        sizes[n] = build(n)
        print('built', n, SETS[n]['asset'])
    json.dump(sizes, open(sizes_path, 'w'), indent=1, sort_keys=True)
