"""Micro-detail maps for the office's small props, where no scan fits.

    python3 tools/detail_maps.py            (from office/)

All maps tile, carry a physical size in textures.json (metres), and follow the
pipeline's conventions: albedo sRGB, normal (OpenGL, +Y up) and ORM linear
(R = AO, G = roughness, B = metalness).

  brushed_metal  Satin-brushed stainless/aluminium. Brushing is thousands of
                 parallel abrasion lines of varying depth and length, so the
                 height field is noise stretched ~150:1 along U, plus a few deeper
                 stray scratches and a slow sheen drift. Roughness follows the
                 lines (deeper grooves scatter more).
  wear           Shared imperfection mask, sampled in world-scale UVs by
                 engine/wear.js. R: finger grease (fingertip ovals with faint
                 ridges, palm smears, wipe arcs). G: hairline micro-scratches
                 (short, randomly oriented). B: fine dust specks. Used only to
                 move roughness, never colour (texture-quality.md, rule 6).
  paper          Uncoated 80-100 gsm paper: fibre flecks in albedo, a soft tooth
                 in the normal, matte.
  ceramic        Glazed stoneware mug: iron speckle in the body showing through a
                 satin glaze; long, low glaze undulation in the normal.
"""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'textures')
rng = np.random.default_rng(23)
SIZES = {}


def save(name, arr, q=90, lossless=False):
    # Lossy WebP is YUV 4:2:0, which bleeds packed channels into each other; masks
    # whose channels mean different things are stored lossless.
    Image.fromarray((np.clip(arr, 0, 1) * 255 + .5).astype(np.uint8)).save(
        os.path.join(ROOT, name + '.webp'), 'WEBP', quality=100 if lossless else q, lossless=lossless, method=6)


def to_srgb(a): return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.clip(a, 0, None), 1 / 2.4) - 0.055)


def normal_from_height(h, strength):
    gy, gx = np.gradient(h)
    dx, dy = -gx * strength, gy * strength
    ln = np.sqrt(dx * dx + dy * dy + 1)
    return np.stack([dx / ln * .5 + .5, dy / ln * .5 + .5, 1 / ln * .5 + .5], -1)


def field(n, sigma, seed=None):
    r = np.random.default_rng(seed) if seed is not None else rng
    f = gaussian_filter(r.normal(size=(n, n)), sigma, mode='wrap')
    return (f - f.mean()) / (f.std() + 1e-9)


def stamp(canvas, y, x, patch, op=np.maximum):
    """Add a patch into a tileable canvas with wrap-around."""
    n = canvas.shape[0]
    h, w = patch.shape
    ys = (np.arange(h) + y - h // 2) % n
    xs = (np.arange(w) + x - w // 2) % n
    canvas[np.ix_(ys, xs)] = op(canvas[np.ix_(ys, xs)], patch)


def brushed_metal(N=1024, metres=0.4):
    # Rows are V, columns U: brushing runs along U (columns), so stretch along axis 1.
    lines = gaussian_filter(rng.normal(size=(N, N)), (0.6, 90), mode='wrap')
    lines2 = gaussian_filter(rng.normal(size=(N, N)), (0.9, 30), mode='wrap')
    lines = lines / lines.std() * 0.7 + lines2 / lines2.std() * 0.3
    stray = np.zeros((N, N))
    for _ in range(140):                    # deeper stray scratches, slightly off-axis
        y, x, L = rng.integers(0, N), rng.integers(0, N), rng.integers(30, 260)
        ang = rng.normal(0, 0.02)
        t = np.arange(L)
        ys = (y + t * np.sin(ang)).astype(int) % N
        xs = (x + t * np.cos(ang)).astype(int) % N
        stray[ys, xs] -= rng.uniform(1.5, 3.5) * np.sin(np.pi * t / L)
    stray = gaussian_filter(stray, (0.5, 1.0), mode='wrap')
    height = lines + stray
    drift = field(N, 120, 4)
    rough = 0.33 + 0.045 * lines - 0.02 * stray + 0.035 * drift
    save('brushed_metal_normal', normal_from_height(height, 0.35))
    save('brushed_metal_orm', np.stack([np.ones_like(rough), np.clip(rough, 0, 1), np.ones_like(rough)], -1))
    SIZES['brushed_metal'] = metres


def fingerprint(size=30):
    """A fingertip contact: soft oval of grease with faint concentric ridges."""
    y, x = np.mgrid[-size:size + 1, -size:size + 1].astype(float)
    a = rng.uniform(0, np.pi)
    xr, yr = x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)
    rx, ry = size * rng.uniform(0.55, 0.7), size * rng.uniform(0.8, 0.95)
    r = np.sqrt((xr / rx) ** 2 + (yr / ry) ** 2)
    ridges = 0.75 + 0.25 * np.sin(r * rng.uniform(16, 22) + rng.uniform(0, 6))
    return np.clip(1 - r, 0, 1) ** 0.6 * ridges * rng.uniform(0.5, 1.0)


def wear(N=1024, metres=0.5):
    # R: grease. Fingertip clusters (a hand touches with 2-4 fingers at once), larger
    # palm/side-of-hand smears, and a few curved wipe arcs from a cloth.
    grease = np.zeros((N, N))
    s = N / (metres * 1000)                  # px per mm
    for _ in range(26):
        cy, cx = rng.integers(0, N, 2)
        ang = rng.uniform(0, 2 * np.pi)
        for k in range(rng.integers(1, 5)):
            off = (k - 1.5) * 19 * s
            stamp(grease, int(cy + off * np.sin(ang)), int(cx + off * np.cos(ang)), fingerprint(int(rng.uniform(7, 10) * s)))
    for _ in range(9):
        cy, cx = rng.integers(0, N, 2)
        r = rng.uniform(25, 45) * s
        y, x = np.mgrid[-int(r):int(r) + 1, -int(r):int(r) + 1]
        blob = np.clip(1 - np.hypot(x / r, y / (r * 0.6)), 0, 1) ** 1.5 * rng.uniform(0.25, 0.5)
        stamp(grease, cy, cx, blob)
    arcs = np.zeros((N, N))
    for _ in range(6):
        cy, cx = rng.integers(0, N, 2)
        R = rng.uniform(60, 160) * s
        t = np.linspace(0, rng.uniform(0.6, 1.4), 400) + rng.uniform(0, 6)
        ys = (cy + R * np.sin(t)).astype(int) % N
        xs = (cx + R * np.cos(t)).astype(int) % N
        arcs[ys, xs] = 1
    arcs = gaussian_filter(arcs, 6 * s, mode='wrap')
    arcs = arcs / (arcs.max() + 1e-9) * 0.35
    grease = gaussian_filter(np.maximum(grease, arcs), 0.6, mode='wrap')
    grease *= 0.6 + 0.4 * (field(N, 20, 7) > -0.3)

    # G: hairline scratches from cleaning and handling: short, thin, any direction.
    scratch = np.zeros((N, N))
    for _ in range(900):
        y, x = rng.integers(0, N, 2)
        L = rng.integers(6, 60)
        a = rng.uniform(0, np.pi)
        t = np.arange(L)
        scratch[(y + t * np.sin(a)).astype(int) % N, (x + t * np.cos(a)).astype(int) % N] = rng.uniform(0.3, 1)
    scratch = gaussian_filter(scratch, 0.5, mode='wrap') * 2.2
    scratch *= np.clip(field(N, 60, 8) * 0.5 + 0.6, 0, 1)   # some areas more handled

    # B: dust: sparse fine specks, denser in a few drifts.
    dust = (rng.random((N, N)) > 0.9965).astype(float) * rng.uniform(0.4, 1, (N, N))
    dust = gaussian_filter(dust, 0.7, mode='wrap') * 4 * np.clip(field(N, 90, 9) * 0.4 + 0.7, 0, 1)
    save('wear', np.stack([np.clip(grease, 0, 1), np.clip(scratch, 0, 1), np.clip(dust, 0, 1)], -1), lossless=True)
    SIZES['wear'] = metres


def paper(N=512, metres=0.21):
    fib = np.zeros((N, N))
    for _ in range(2600):                    # cellulose fibres ~1-3 mm, any direction
        y, x = rng.integers(0, N, 2)
        L = rng.integers(3, 14)
        a = rng.uniform(0, np.pi)
        t = np.arange(L)
        fib[(y + t * np.sin(a)).astype(int) % N, (x + t * np.cos(a)).astype(int) % N] += rng.uniform(-1, 1)
    fib = gaussian_filter(fib, 0.5, mode='wrap')
    cloud = field(N, 6, 3)                   # formation (flocculation) clouds
    tooth = field(N, 0.8, 5)
    # Warm off-white (0xe0dacb) in linear, +-3% formation and fibre flecks.
    base = np.array([0.745, 0.701, 0.597])
    alb = base * (1 + 0.025 * cloud + 0.04 * fib)[..., None]
    save('paper_albedo', to_srgb(alb), 92)
    save('paper_normal', normal_from_height(tooth * 0.6 + fib * 0.5 + cloud * 0.4, 0.25))
    rough = 0.9 + 0.03 * tooth
    save('paper_orm', np.stack([1 - 0.06 * np.clip(-tooth, 0, 2), rough, np.zeros_like(rough)], -1))
    SIZES['paper'] = metres


def ceramic(N=512, metres=0.25):
    base = np.array([0.693, 0.659, 0.591])   # 0xd9d4ca glaze, linear
    spk = np.zeros((N, N))
    count = 420
    ys, xs = rng.integers(0, N, count), rng.integers(0, N, count)
    spk[ys, xs] = rng.uniform(0.4, 1, count)
    spk = gaussian_filter(spk, rng.uniform(0.6, 0.9), mode='wrap') * 9
    fine = (rng.random((N, N)) > 0.995) * rng.uniform(0.2, 0.6, (N, N))
    spk = np.clip(spk + gaussian_filter(fine, 0.5, mode='wrap') * 3, 0, 1)
    iron = np.array([0.20, 0.13, 0.08])      # iron spots read brown-black under glaze
    glaze = 1 + 0.03 * field(N, 25, 11)      # glaze pooling: slightly deeper tone
    alb = base * glaze[..., None] * (1 - spk[..., None]) + iron * spk[..., None]
    save('ceramic_albedo', to_srgb(alb), 92)
    wave = field(N, 30, 12) * 1.0 + field(N, 6, 13) * 0.15
    save('ceramic_normal', normal_from_height(wave, 0.8))
    rough = 0.2 + 0.03 * field(N, 40, 14) + 0.05 * spk
    save('ceramic_orm', np.stack([np.ones_like(rough), np.clip(rough, 0, 1), np.zeros_like(rough)], -1))
    SIZES['ceramic'] = metres


if __name__ == '__main__':
    brushed_metal(); wear(); paper(); ceramic()
    p = os.path.join(ROOT, 'textures.json')
    sizes = json.load(open(p))
    sizes.update(SIZES)
    json.dump(sizes, open(p, 'w'), indent=1, sort_keys=True)
    print('built', ', '.join(SIZES))
