"""Office 2 wall finish: roller-applied eggshell paint over skim-coated plaster.

    python3 tools/paint_maps.py        (from office/; needs fetch_scans.py's cache dir)

Writes studio_paint_normal.webp and studio_paint_orm.webp (2048 px over 2.0 m, about
1 px/mm) and records the size in textures.json. No albedo map: paint is one colour
and the material keeps its own (navy) colour.

What a painted wall looks like up close, and what this reproduces:
  - Roller "orange peel" stipple: as a nap roller leaves the wet film it splits and
    leaves rounded domes and shallow craters, roughly 1-4 mm across, slightly drawn out
    in the rolling direction (vertical). The film then levels, so the bumps are soft
    and low, never sharp grit. Modelled as sparse soft domes and a few ring-shaped
    craters at two sizes, not filtered white noise.
  - Stipple density varies: where the roller was reloaded it is heavier, where it ran
    dry it is lighter. A low-frequency mask modulates the stipple amplitude.
  - The plaster under the paint is not flat: trowel undulation from a real scan
    (Poly Haven painted_plaster_wall, CC0) shows through at a lower strength.
  - Sheen: eggshell sits at GGX roughness ~0.5. The stipple tops are a touch glossier
    than the valleys, and lap marks drift the sheen over tens of centimetres.
"""
import json, os, urllib.request
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'textures')
CACHE = '/tmp/ph-cache'
UA = {'User-Agent': 'cyruslcoulter.com-office-texture-tool'}
N, SIZE = 2048, 2.0                      # px, metres
MM = N / (SIZE * 1000)                   # px per mm
rng = np.random.default_rng(11)


def fetch(asset, key):
    os.makedirs(CACHE, exist_ok=True)
    files = json.load(urllib.request.urlopen(urllib.request.Request('https://api.polyhaven.com/files/' + asset, headers=UA)))
    url = files[key]['2k']['jpg']['url']
    path = os.path.join(CACHE, url.rsplit('/', 1)[1])
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path, 'wb') as f:
            f.write(r.read())
    return Image.open(path).convert('RGB').resize((N, N), Image.LANCZOS)


def soft_field(scale_px, seed):
    """Tileable low-frequency field in [-1, 1]."""
    f = gaussian_filter(np.random.default_rng(seed).normal(size=(N, N)), scale_px, mode='wrap')
    return f / (np.abs(f).max() + 1e-9)


def domes(count, radius_mm, aniso=1.25):
    """Sparse impulses blurred into soft domes (tileable)."""
    imp = np.zeros((N, N))
    ys, xs = rng.integers(0, N, count), rng.integers(0, N, count)
    np.add.at(imp, (ys, xs), rng.uniform(0.4, 1.0, count))
    s = radius_mm * MM
    return gaussian_filter(imp, (s * aniso, s), mode='wrap') * (2 * np.pi * s * s * aniso)


# Stipple height in mm-ish units (only relative scale matters before normal strength).
coverage = 0.65 + 0.35 * soft_field(70 * MM, 5)            # roller load, ~0.1-0.2 m patches
fine = domes(int(N * N / (2.2 * MM) ** 2 * 0.55), 0.55)     # ~1 mm domes
mid = domes(int(N * N / (4.0 * MM) ** 2 * 0.45), 1.1)      # ~2-3 mm domes
craters = domes(int(N * N / (9 * MM) ** 2 * 0.25), 1.4)
craters = craters - gaussian_filter(craters, 1.6 * MM, mode='wrap') * 1.2   # ring rims
stipple = (0.55 * fine + 0.9 * mid + 0.25 * craters)
stipple = gaussian_filter(stipple, 0.45 * MM, mode='wrap')   # film levelling
stipple = (stipple - stipple.mean()) / stipple.std() * coverage

# Substrate: scanned skim-coat undulation, taken from the scan's normal as slopes.
sub = np.asarray(fetch('painted_plaster_wall', 'nor_gl'), np.float64) / 255
sub_dx, sub_dy = (sub[..., 0] - .5) * 2, (sub[..., 1] - .5) * 2

gy, gx = np.gradient(stipple)
k = 0.055                                     # stipple slope strength
dx = -gx * k + 0.45 * sub_dx
dy = gy * k + 0.45 * sub_dy                   # image rows run down, GL green runs up
nz = np.ones_like(dx)
ln = np.sqrt(dx * dx + dy * dy + nz * nz)
normal = np.stack([dx / ln * .5 + .5, dy / ln * .5 + .5, nz / ln * .5 + .5], -1)

# ORM. Roughness: eggshell 0.5, glossier crowns, slightly duller valleys, lap marks.
rel = np.clip(stipple / 2.5, -1, 1)
lap = soft_field((150 * MM, 40 * MM), 9)      # vertical-ish lap marks, ~0.25 m bands
rough = 0.5 - 0.035 * rel + 0.02 * lap + rng.normal(0, 0.006, (N, N))
ao = 1 - 0.12 * np.clip(-rel, 0, 1)
orm = np.stack([ao, np.clip(rough, 0, 1), np.zeros_like(ao)], -1)

save = lambda arr, name: Image.fromarray((np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8)).save(
    os.path.join(ROOT, name), 'WEBP', quality=88, method=6)
save(normal, 'studio_paint_normal.webp')
save(orm, 'studio_paint_orm.webp')
p = os.path.join(ROOT, 'studio_paint_albedo.webp')
if os.path.exists(p):
    os.remove(p)
sizes = json.load(open(os.path.join(ROOT, 'textures.json')))
sizes['studio_paint'] = SIZE
json.dump(sizes, open(os.path.join(ROOT, 'textures.json'), 'w'), indent=1, sort_keys=True)
print('studio_paint', N, 'px over', SIZE, 'm')
