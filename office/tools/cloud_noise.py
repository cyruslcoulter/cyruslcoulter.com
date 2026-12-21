"""Tileable 3D noise for the volumetric clouds (src/weather/volumetric.js).

    python3 office/tools/cloud_noise.py      ->  office/assets/textures/cloud_noise.bin

Layout (uint8, x fastest): a 64^3 RGBA shape volume, then a 32^3 single-channel
detail volume.
  shape.r  Perlin-Worley: gradient-noise fbm, dilated by inverted Worley fbm
           (billowy, connected cloud masses)
  shape.gba Worley fbm at 2x, 4x, 8x frequency (erode the masses into cauliflower)
  detail.r  Worley fbm at high frequency (wisps at the edges)
This is the layout popularised by Schneider's Nubis talks (Horizon Zero Dawn, 2015).
"""
import os
import numpy as np

rng = np.random.default_rng(1977)


def worley(n, cells):
    """Inverted F1 Worley noise, tileable with `cells` cells per side, on an n^3 grid."""
    pts = rng.random((cells, cells, cells, 3))
    g = (np.arange(n) + 0.5) / n * cells
    X, Y, Z = np.meshgrid(g, g, g, indexing='ij')
    ci = np.floor(X).astype(int), np.floor(Y).astype(int), np.floor(Z).astype(int)
    best = np.full(X.shape, 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                cx, cy, cz = ci[0] + dx, ci[1] + dy, ci[2] + dz
                p = pts[cx % cells, cy % cells, cz % cells]
                d = (cx + p[..., 0] - X) ** 2 + (cy + p[..., 1] - Y) ** 2 + (cz + p[..., 2] - Z) ** 2
                best = np.minimum(best, d)
    return 1.0 - np.clip(np.sqrt(best), 0, 1)


def worley_fbm(n, cells):
    return worley(n, cells) * 0.625 + worley(n, cells * 2) * 0.25 + worley(n, cells * 4) * 0.125


def perlin(n, cells):
    """Tileable gradient noise in [-1, 1]."""
    grads = rng.normal(size=(cells, cells, cells, 3))
    grads /= np.linalg.norm(grads, axis=-1, keepdims=True)
    g = (np.arange(n) + 0.5) / n * cells
    X, Y, Z = np.meshgrid(g, g, g, indexing='ij')
    i0, j0, k0 = np.floor(X).astype(int), np.floor(Y).astype(int), np.floor(Z).astype(int)
    fx, fy, fz = X - i0, Y - j0, Z - k0
    fade = lambda t: t * t * t * (t * (t * 6 - 15) + 10)
    u, v, w = fade(fx), fade(fy), fade(fz)
    out = 0
    for di in (0, 1):
        for dj in (0, 1):
            for dk in (0, 1):
                gv = grads[(i0 + di) % cells, (j0 + dj) % cells, (k0 + dk) % cells]
                dot = gv[..., 0] * (fx - di) + gv[..., 1] * (fy - dj) + gv[..., 2] * (fz - dk)
                wt = (u if di else 1 - u) * (v if dj else 1 - v) * (w if dk else 1 - w)
                out = out + wt * dot
    return out * 1.6


def remap(x, a, b, c, d):
    return c + (x - a) / (b - a) * (d - c)


def main():
    n = 64
    p = sum(perlin(n, 4 * 2 ** o) * 0.5 ** o for o in range(4)) / 1.875
    p = np.clip(p * 0.5 + 0.5, 0, 1)
    w = worley_fbm(n, 4)
    pw = np.clip(remap(p, w - 1.0, 1.0, 0.0, 1.0), 0, 1)       # Perlin dilated by Worley
    shape = np.stack([pw, worley_fbm(n, 4), worley_fbm(n, 8), worley_fbm(n, 16)], axis=-1)
    detail = worley_fbm(32, 4)

    def u8(a):
        a = (a - a.min()) / (a.max() - a.min())
        return np.round(a * 255).astype(np.uint8)

    # x fastest: transpose (x, y, z) -> (z, y, x) before flattening.
    shape8 = np.stack([u8(shape[..., c]) for c in range(4)], axis=-1).transpose(2, 1, 0, 3)
    detail8 = u8(detail).transpose(2, 1, 0)
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'textures', 'cloud_noise.bin')
    with open(out, 'wb') as f:
        f.write(shape8.tobytes())
        f.write(detail8.tobytes())
    print('wrote', out, os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    main()
