"""Procedural PBR texture generator for the executive office.

Every map is tileable (built from periodic spectral noise) and authored at a known
real-world size so the scene can apply a correct texel density. Run:

    python3 office/tools/gen_textures.py

Outputs WebP files to office/assets/textures/. Packed "orm" maps follow the glTF /
three.js convention: R = ambient occlusion, G = roughness, B = metalness.
"""
import os
import sys
import numpy as np
import cv2

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'textures')
os.makedirs(OUT, exist_ok=True)
SIZES = {}  # name -> real-world size in metres (documented in textures.json)


def rng(seed):
    return np.random.default_rng(seed)


def spectral(h, w, beta, seed, lo=1.0, hi=None, aniso=(1.0, 1.0)):
    """Periodic 1/f^beta noise normalised to [0, 1]. aniso stretches frequencies."""
    r = rng(seed)
    fy = np.fft.fftfreq(h)[:, None] * h * aniso[0]
    fx = np.fft.fftfreq(w)[None, :] * w * aniso[1]
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1.0
    amp = f ** (-beta / 2.0)
    amp[f < lo] = 0.0
    if hi:
        amp[f > hi] = 0.0
    phase = r.uniform(0, 2 * np.pi, (h, w))
    spec = amp * np.exp(1j * phase)
    n = np.real(np.fft.ifft2(spec))
    n -= n.min()
    n /= n.max() + 1e-9
    return n.astype(np.float32)


def wblur(a, ksize, sigmaX, sigmaY=0, borderType=None):
    """Gaussian blur with wrap-around edges so tiles stay seamless."""
    sy = sigmaY or sigmaX
    p = int(np.ceil(max(sigmaX, sy) * 4)) + 2
    big = np.pad(a, p, mode='wrap')
    big = cv2.GaussianBlur(big, ksize, sigmaX=sigmaX, sigmaY=sy)
    return big[p:-p, p:-p]


def normal_from_height(hgt, strength):
    dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5
    dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 0.5
    nx, ny, nz = -dx * strength, dy * strength, np.ones_like(hgt)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / l, ny / l, nz / l], -1)
    return ((n * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8)


def to8(a):
    return (np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)


def srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def save(name, rgb, quality=92, lossless=False):
    path = os.path.join(OUT, name + '.webp')
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR) if rgb.ndim == 3 and rgb.shape[2] == 3 else (
        cv2.cvtColor(rgb, cv2.COLOR_RGBA2BGRA) if rgb.ndim == 3 else rgb)
    params = [cv2.IMWRITE_WEBP_QUALITY, 101 if lossless else quality]
    cv2.imwrite(path, bgr, params)
    print('wrote', name, rgb.shape, os.path.getsize(path) // 1024, 'KB')


def orm(ao, rough, metal=0.0):
    m = np.full_like(rough, metal) if np.isscalar(metal) else metal
    return np.stack([to8(ao), to8(rough), to8(m)], -1)


def splat(canvas, ys, xs, radii, values, mode='max'):
    """Draw soft wrapped discs (tileable) into a float canvas."""
    h, w = canvas.shape
    for y, x, r, v in zip(ys, xs, radii, values):
        ri = int(np.ceil(r)) + 1
        yy, xx = np.mgrid[-ri:ri + 1, -ri:ri + 1]
        d = np.sqrt(yy * yy + xx * xx) / max(r, 0.5)
        k = np.clip(1.0 - d, 0, 1) ** 0.6
        rows = (np.arange(-ri, ri + 1) + int(y)) % h
        cols = (np.arange(-ri, ri + 1) + int(x)) % w
        sub = canvas[np.ix_(rows, cols)]
        if mode == 'max':
            canvas[np.ix_(rows, cols)] = np.maximum(sub, k * v)
        else:
            canvas[np.ix_(rows, cols)] = sub + k * v


def splat_hard(canvas, ys, xs, radii, values):
    h, w = canvas.shape
    for y, x, r, v in zip(ys, xs, radii, values):
        ri = int(np.ceil(r)) + 1
        yy, xx = np.mgrid[-ri:ri + 1, -ri:ri + 1]
        m = (yy * yy + xx * xx) <= r * r
        rows = (np.arange(-ri, ri + 1) + int(y)) % h
        cols = (np.arange(-ri, ri + 1) + int(x)) % w
        sub = canvas[np.ix_(rows, cols)]
        sub[m] = v
        canvas[np.ix_(rows, cols)] = sub


# --------------------------------------------------------------------------- floor
def polished_concrete(name, size_px, metres, seed, base, tint, aggregate=1.0, gloss=0.28):
    SIZES[name] = metres
    S = size_px
    mpp = metres / S  # metres per pixel
    r = rng(seed)
    cloud = spectral(S, S, 3.2, seed, lo=1.5)
    mid = spectral(S, S, 2.4, seed + 1, lo=6)
    fine = spectral(S, S, 1.2, seed + 2, lo=60)
    # Sand-sized fines exposed by grinding.
    sand = (r.random((S, S)) ** 6).astype(np.float32)
    sand = wblur(sand, (0, 0), 0.6)
    # Coarse aggregate 2-9 mm, several stone colours.
    count = int(aggregate * (metres * metres) * 1600)
    ys, xs = r.uniform(0, S, count), r.uniform(0, S, count)
    radii = (r.lognormal(np.log(0.0022), 0.45, count) / mpp).clip(0.8, 0.0065 / mpp)
    # Hard discs carry a stone id; a noise warp then breaks them into irregular,
    # angular-looking cross sections like ground aggregate.
    stone_id = np.zeros((S, S), np.float32)
    splat_hard(stone_id, ys, xs, radii, r.uniform(0.05, 1.0, count))
    wx = (spectral(S, S, 1.6, seed + 7, lo=S // 40) - 0.5) * (0.0035 / mpp)
    wy = (spectral(S, S, 1.6, seed + 8, lo=S // 40) - 0.5) * (0.0035 / mpp)
    gy, gx = np.mgrid[0:S, 0:S].astype(np.float32)
    big = np.pad(stone_id, 64, mode='wrap')
    stone_id = cv2.remap(big, gx + wx + 64, gy + wy + 64, cv2.INTER_NEAREST)
    stone = wblur((stone_id > 0).astype(np.float32), (0, 0), 0.7)
    pits = (r.random((S, S)) > 0.99985).astype(np.float32)
    pits = wblur(pits, (0, 0), 1.1 / (mpp * 1000) + 0.5)
    pits = np.clip(pits * 25, 0, 1)

    val = base * (0.86 + 0.22 * cloud + 0.08 * (mid - 0.5) + 0.05 * (fine - 0.5)) + 0.05 * (sand - 0.15)
    col = np.stack([val * tint[0], val * tint[1], val * tint[2]], -1)
    stones = np.array([[0.30, 0.29, 0.28], [0.58, 0.55, 0.50], [0.20, 0.20, 0.21],
                       [0.48, 0.44, 0.38], [0.66, 0.65, 0.62]], np.float32)
    idx = np.clip((stone_id * len(stones)).astype(int), 0, len(stones) - 1)
    stone_col = stones[idx] * (0.9 + 0.2 * fine[..., None])
    a = stone[..., None]
    stone_col = stone_col * 0.35 + col * 0.65  # ground flush, partly veiled by cement paste
    col = col * (1 - a) + stone_col * a
    col *= (1 - 0.65 * pits)[..., None]
    rough = gloss + 0.10 * cloud + 0.06 * (mid - 0.5) - 0.05 * a[..., 0] + 0.35 * pits
    # Fine polishing swirls.
    swirl = spectral(S, S, 1.0, seed + 3, lo=150, aniso=(1.0, 0.25))
    rough += 0.04 * (swirl - 0.5)
    height = 0.6 * fine * 0.05 - pits * 0.6 - (1 - a[..., 0]) * 0.02
    ao = 1.0 - 0.5 * pits
    save(name + '_albedo', to8(srgb(col)), 90)
    save(name + '_normal', normal_from_height(height, 6.0), 94)
    save(name + '_orm', orm(ao, rough, 0.0), 92)


# ------------------------------------------------------------------------- walls
def cast_concrete(name, size_px, metres, seed, base, rough_base):
    SIZES[name] = metres
    S = size_px
    r = rng(seed)
    cloud = spectral(S, S, 3.4, seed, lo=1.5)
    mid = spectral(S, S, 2.2, seed + 1, lo=8)
    fine = spectral(S, S, 1.5, seed + 2, lo=80)
    # Formwork bugholes: small air voids with a soft rim.
    holes = np.zeros((S, S), np.float32)
    count = int(metres * metres * 900)
    mpp = metres / S
    radii = (r.lognormal(np.log(0.0011), 0.5, count) / mpp).clip(0.7, 0.005 / mpp)
    splat(holes, r.uniform(0, S, count), r.uniform(0, S, count), radii, r.uniform(0.6, 1, count))
    # Faint efflorescence / laitance streaks running vertically.
    streak = spectral(S, S, 2.6, seed + 4, lo=2, aniso=(0.12, 1.0))
    val = base * (0.80 + 0.32 * cloud + 0.16 * (mid - 0.5) + 0.05 * (fine - 0.5) + 0.08 * (streak - 0.5))
    val *= (1 - 0.55 * holes)
    col = np.stack([val * 1.0, val * 0.985, val * 0.955], -1)
    rough = rough_base + 0.12 * (mid - 0.5) + 0.06 * (fine - 0.5) + 0.25 * holes - 0.06 * cloud
    height = 0.05 * fine + 0.03 * mid - holes * 0.8
    save(name + '_albedo', to8(srgb(col)), 90)
    save(name + '_normal', normal_from_height(height, 5.0), 94)
    save(name + '_orm', orm(1 - 0.6 * holes, rough, 0.0), 92)


# ------------------------------------------------------------------------- walnut
def walnut(name, w_px, h_px, w_m, h_m, seed, finish_rough=0.42):
    """Rift/quarter-sawn black walnut veneer. v (rows) runs along the grain."""
    SIZES[name] = [w_m, h_m]
    H, W = h_px, w_px
    r = rng(seed)
    y = np.linspace(0, 1, H, endpoint=False, dtype=np.float32)[:, None]
    x = np.linspace(0, 1, W, endpoint=False, dtype=np.float32)[None, :]
    warp_lo = spectral(H, W, 3.6, seed, lo=1, aniso=(1.0, 1.0))
    warp_hi = spectral(H, W, 2.6, seed + 1, lo=3, aniso=(0.25, 1.0))
    # Growth rings: count across the panel width (~3-5 mm spacing).
    rings = w_m / 0.0042
    u = x * rings + (warp_lo - 0.5) * 11.0 + (warp_hi - 0.5) * 2.4
    # Each ring gets its own width/darkness from a 1D table (periodic).
    table_n = int(round(rings))
    widths = r.uniform(0.15, 0.85, table_n + 1)
    dark = r.uniform(0.55, 1.0, table_n + 1)
    ring_i = np.floor(u).astype(int) % table_n
    frac = u - np.floor(u)
    lw = widths[ring_i]
    late = np.clip((frac - (1 - lw)) / 0.12, 0, 1) * np.clip((1 - frac) / 0.05 + 0.2, 0, 1)
    late = late * dark[ring_i]
    figure = spectral(H, W, 2.8, seed + 2, lo=2, aniso=(0.08, 1.0))  # long streaks
    tone = spectral(H, W, 3.8, seed + 3, lo=1)
    # Walnut palette (linear): dark chocolate earlywood -> near-black latewood, violet-grey cast.
    early = np.array([0.090, 0.052, 0.034], np.float32)
    latec = np.array([0.030, 0.017, 0.013], np.float32)
    warm = np.array([0.130, 0.075, 0.042], np.float32)
    t = late[..., None]
    col = early * (1 - t) + latec * t
    band = spectral(H, W, 3.2, seed + 5, lo=1, aniso=(0.3, 1.0))
    col = col * (0.55 + 0.9 * figure[..., None]) * (0.7 + 0.6 * band[..., None]) + (warm - early) * (tone[..., None] - 0.35) * 1.1
    # Medullary flecks and pores: short dark dashes along the grain.
    pores = (r.random((H, W)) > 0.986).astype(np.float32)
    pores = wblur(pores, (0, 0), 0.6, 4.0)
    pores = np.clip(pores * 5, 0, 1)
    col *= (1 - 0.45 * pores)[..., None]
    rough = finish_rough + 0.06 * (figure - 0.5) + 0.18 * pores + 0.04 * late
    height = -pores * 0.6 - late * 0.08 + figure * 0.03
    save(name + '_albedo', to8(srgb(col)), 92)
    save(name + '_normal', normal_from_height(height, 3.5), 94)
    save(name + '_orm', orm(1 - 0.35 * pores, rough, 0.0), 92)


# --------------------------------------------------------------------------- rug
def wool_rug(name, S, metres, seed):
    """Hand-loomed wool flatweave: ~4 mm loops grouped into ~12 mm ribs, with
    heathered yarn and slow dye-lot variation so it reads at room distance."""
    SIZES[name] = metres
    r = rng(seed)
    loops = int(metres / 0.004)
    ribs = int(metres / 0.012)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    jitter = spectral(S, S, 2.0, seed, lo=4)
    gy = np.sin((yy * loops + 0.25 * jitter) * 2 * np.pi)
    gx = np.sin((xx * loops + 0.5 * (np.floor(yy * loops) % 2)) * 2 * np.pi)
    loop = np.clip(0.5 + 0.5 * gx * gy, 0, 1) ** 0.7
    rib = 0.5 + 0.5 * np.sin((yy * ribs + 0.6 * jitter) * 2 * np.pi)
    rib = rib ** 3
    fuzz = spectral(S, S, 0.8, seed + 1, lo=S // 8)
    # Heathered yarn: per-row random tone streaks along the weft.
    row_tone = r.random(ribs * 3).astype(np.float32)
    row_idx = np.clip((yy * ribs * 3).astype(int), 0, ribs * 3 - 1)
    heather_rows = row_tone[row_idx]
    streak = spectral(S, S, 1.6, seed + 3, lo=6, aniso=(1.0, 0.08))
    tone = spectral(S, S, 3.0, seed + 2, lo=1)
    base = np.array([0.215, 0.198, 0.172], np.float32)  # greige undyed wool
    v = (0.66 + 0.30 * loop + 0.07 * rib + 0.14 * (heather_rows - 0.5) + 0.12 * (streak - 0.5)
         + 0.08 * (tone - 0.5) + 0.06 * (fuzz - 0.5))
    col = base * v[..., None]
    height = loop * 0.7 + rib * 0.35 + fuzz * 0.3
    save(name + '_albedo', to8(srgb(col)), 90)
    save(name + '_normal', normal_from_height(height, 2.6), 92)
    save(name + '_orm', orm(0.62 + 0.25 * loop + 0.13 * rib, 0.93 + 0.05 * (fuzz - 0.5), 0.0), 90)


# ------------------------------------------------------------------- metal/steel
def brushed_metal(name, S, metres, seed):
    SIZES[name] = metres
    streak = spectral(S, S, 1.4, seed, lo=6, aniso=(1.0, 0.02))
    streak2 = spectral(S, S, 1.0, seed + 1, lo=40, aniso=(1.0, 0.01))
    blot = spectral(S, S, 3.0, seed + 2, lo=1)
    rough = 0.30 + 0.10 * (streak - 0.5) + 0.06 * (streak2 - 0.5) + 0.05 * blot
    height = streak2 * 0.4 + streak * 0.2
    save(name + '_normal', normal_from_height(height, 1.6), 94)
    save(name + '_orm', orm(np.ones_like(rough), rough, 1.0), 92)


def powder_coat(name, S, metres, seed):
    SIZES[name] = metres
    peel = spectral(S, S, 2.0, seed, lo=S // 24)
    fine = spectral(S, S, 1.0, seed + 1, lo=S // 4)
    blot = spectral(S, S, 3.0, seed + 2, lo=1)
    rough = 0.52 + 0.08 * (blot - 0.5) + 0.04 * (fine - 0.5)
    save(name + '_normal', normal_from_height(peel * 0.5 + fine * 0.1, 1.4), 94)
    save(name + '_orm', orm(np.ones_like(rough), rough, 0.0), 92)


def knit(name, S, metres, seed, base, rough=0.9, mesh=False):
    """Knit/mesh upholstery (chair) and felt (desk mat)."""
    SIZES[name] = metres
    pitch = metres / (0.0016 if mesh else 0.0012)
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32) / S
    a = np.sin(xx * pitch * 2 * np.pi) * np.sin(yy * pitch * 2 * np.pi)
    if mesh:
        cell = np.abs(np.sin(xx * pitch * np.pi)) * np.abs(np.sin(yy * pitch * np.pi))
        h = 1 - np.clip(cell * 2.2, 0, 1)
    else:
        h = 0.5 + 0.5 * a
    fuzz = spectral(S, S, 0.9, seed, lo=S // 10)
    tone = spectral(S, S, 3.0, seed + 1, lo=1)
    v = 0.85 + 0.25 * h + 0.10 * (fuzz - 0.5) + 0.05 * (tone - 0.5)
    col = np.array(base, np.float32) * v[..., None]
    save(name + '_albedo', to8(srgb(col)), 90)
    save(name + '_normal', normal_from_height(h * 0.6 + fuzz * 0.3, 2.5), 92)
    save(name + '_orm', orm(0.7 + 0.3 * h, rough + 0.05 * (fuzz - 0.5), 0.0), 90)


# ------------------------------------------------------------------------ plant
def strelitzia_leaf(name, W, H, seed):
    """Bird of paradise leaf: u (cols) runs base->tip, v (rows) across the blade.
    Alpha carries the characteristic lateral tears between parallel veins."""
    r = rng(seed)
    u = np.linspace(0, 1, W, dtype=np.float32)[None, :]
    v = np.linspace(-1, 1, H, dtype=np.float32)[:, None]
    av = np.abs(v)
    # Lateral veins sweep diagonally from the midrib towards the tip.
    vein_coord = u * 70 - av * 9.0
    veins = np.abs(np.sin(vein_coord * np.pi)) ** 18
    mid = np.exp(-(v / 0.035) ** 2)
    tone = spectral(H, W, 3.0, seed, lo=1)
    speck = spectral(H, W, 1.3, seed + 1, lo=40)
    deep = np.array([0.018, 0.058, 0.022], np.float32)
    light = np.array([0.040, 0.105, 0.034], np.float32)
    t = np.clip(0.35 + 0.5 * tone + 0.15 * speck - 0.2 * av, 0, 1)[..., None]
    col = deep * (1 - t) + light * t
    col = col * (1 + 0.25 * veins[..., None]) + np.array([0.12, 0.13, 0.06]) * mid[..., None] * 0.6
    # Dry, browned margins and tip, as on real indoor specimens.
    edge = np.clip((av - 0.86) / 0.14, 0, 1) + np.clip((u - 0.95) / 0.05, 0, 1)
    brown = np.array([0.16, 0.10, 0.04], np.float32)
    e = np.clip(edge * (0.6 + 0.6 * speck), 0, 1)[..., None]
    col = col * (1 - e) + brown * e
    # Tears: follow vein lines from the margin inward.
    alpha = np.ones((H, W), np.float32)
    n_tears = r.integers(5, 10)
    for _ in range(n_tears):
        u0 = r.uniform(0.25, 0.9)
        side = r.choice([-1, 1])
        depth = r.uniform(0.25, 0.75)
        width = r.uniform(0.0015, 0.004)
        # Points along the vein through (u0, edge): vein_coord = const.
        c = u0 * 70 - 9.0
        tear = np.abs((u * 70 - av * 9.0) - c) < width * 70
        tear &= (av > (1 - depth)) & (np.sign(v) == side)
        alpha[tear] = 0
    # Blade outline: elliptical-oblong, petiole at u=0.
    outline = (av < np.clip(np.clip(np.sin(np.clip(u, 0, 1) * np.pi), 0, 1) ** 0.55 * 1.02, 0, 1))
    alpha *= outline
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.7)
    height = mid * 0.9 + veins * 0.25 + tone * 0.05
    rgba = np.dstack([to8(srgb(col)), to8(alpha)])
    save(name + '_albedo', rgba, 92)
    save(name + '_normal', normal_from_height(height, 3.0), 92)
    rough = 0.38 + 0.25 * e[..., 0] + 0.05 * (speck - 0.5)
    save(name + '_orm', orm(np.ones_like(rough), rough, 0.0), 90)


def bark_mulch(name, S, metres, seed):
    SIZES[name] = metres
    r = rng(seed)
    canvas = np.zeros((S, S), np.float32)
    ids = np.zeros((S, S), np.float32)
    count = int(metres * metres * 9000)
    mpp = metres / S
    radii = r.uniform(0.002, 0.007, count) / mpp
    ys, xs = r.uniform(0, S, count), r.uniform(0, S, count)
    splat(canvas, ys, xs, radii, r.uniform(0.4, 1, count))
    splat(ids, ys, xs, radii, r.uniform(0, 1, count))
    fine = spectral(S, S, 1.0, seed, lo=S // 6)
    col = np.array([0.050, 0.034, 0.024], np.float32) * (0.55 + 0.9 * canvas[..., None] + 0.4 * (ids[..., None] - 0.5))
    col *= (0.85 + 0.3 * fine[..., None])
    save(name + '_albedo', to8(srgb(col)), 88)
    save(name + '_normal', normal_from_height(canvas + 0.2 * fine, 5.0), 90)
    save(name + '_orm', orm(0.55 + 0.45 * canvas, 0.9 + 0.0 * canvas, 0.0), 88)


def main():
    only = set(sys.argv[1:])
    jobs = {
        'floor': lambda: polished_concrete('floor_concrete', 2048, 2.0, 11, 0.27, (1.0, 0.985, 0.96)),
        'wall': lambda: cast_concrete('wall_concrete', 2048, 2.0, 23, 0.235, 0.62),
        'ceiling': lambda: cast_concrete('ceiling_concrete', 1024, 2.0, 31, 0.30, 0.78),
        'walnut': lambda: walnut('walnut', 1024, 4096, 0.6, 2.4, 41),
        'rug': lambda: wool_rug('rug_wool', 1024, 0.4, 51),
        'brushed': lambda: brushed_metal('brushed_metal', 1024, 0.4, 61),
        'powder': lambda: powder_coat('powder_coat', 512, 0.25, 71),
        'mesh': lambda: knit('chair_mesh', 512, 0.12, 81, (0.018, 0.018, 0.019), 0.8, mesh=True),
        'fabric': lambda: knit('chair_fabric', 512, 0.15, 82, (0.022, 0.022, 0.024), 0.95),
        'felt': lambda: knit('felt', 512, 0.2, 83, (0.034, 0.034, 0.036), 0.98),
        'leaf': lambda: [strelitzia_leaf('leaf_%d' % i, 1024, 384, 90 + i) for i in range(3)],
        'mulch': lambda: bark_mulch('mulch', 512, 0.3, 99),
    }
    for k, job in jobs.items():
        if not only or k in only:
            job()
    import json
    meta_path = os.path.join(OUT, 'textures.json')
    meta = json.load(open(meta_path)) if os.path.exists(meta_path) else {}
    meta.update(SIZES)
    json.dump(meta, open(meta_path, 'w'), indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
