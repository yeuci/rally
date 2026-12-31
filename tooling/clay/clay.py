"""clay: sculpting with distance fields. A shape is f(P) -> distance, P an (n,3) array; Blender axes: x left, -y front, z up."""

import numpy as np, bpy

bpy.utils.expose_bundled_modules()
V = lambda *a: np.array(a, dtype=np.float32)


def ball(c, r):
    c = V(*c)
    return lambda P: np.linalg.norm(P - c, axis=1) - r


def egg(c, r):
    c, r = V(*c), V(*r)

    def f(P):
        q = P - c
        k0 = np.linalg.norm(q / r, axis=1)
        k1 = np.linalg.norm(q / (r * r), axis=1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

    return f


def cone(a, b, ra, rb, flat=1.0):
    """A capsule whose radius goes from ra to rb; flat squashes it front to back."""
    a, b = V(*a), V(*b)
    ab = b - a
    L = float(ab @ ab)

    def f(P):
        q = P - a
        t = np.clip(q @ ab / L, 0, 1)
        d = q - t[:, None] * ab
        d = d * V(1, 1 / flat, 1)
        return (np.linalg.norm(d, axis=1) - (ra + (rb - ra) * t)) * min(1, flat)

    return f


def box(c, h, r=0.02):
    c, h = V(*c), V(*h) - r

    def f(P):
        q = np.abs(P - c) - h
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - r

    return f


def tube(c, r, h, e=0.02):
    """Upright cylinder, half height h, edges rounded by e."""
    c = V(*c)

    def f(P):
        q = P - c
        d = np.stack([np.hypot(q[:, 0], q[:, 1]) - r + e, np.abs(q[:, 2]) - h + e], 1)
        return np.minimum(d.max(1), 0) + np.linalg.norm(np.maximum(d, 0), axis=1) - e

    return f


def ring(c, R, r, sq=(1, 1, 1)):
    c, sq = V(*c), V(*sq)
    return lambda P: np.hypot(np.hypot((P - c)[:, 0] / sq[0], (P - c)[:, 1] / sq[1]) - R, (P - c)[:, 2] / sq[2]) - r


def ringx(c, R, r):
    c = V(*c)
    return lambda P: np.hypot(np.hypot((P - c)[:, 1], (P - c)[:, 2]) - R, (P - c)[:, 0]) - r


def turn(f, at, axis, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    at = V(*at)

    def g(P):
        q = (P - at).copy()
        u, v = q[:, i].copy(), q[:, j].copy()
        q[:, i] = c * u + s * v
        q[:, j] = -s * u + c * v
        return f(q + at)

    return g


def mix(k, *fs):
    def f(P):
        d = fs[0](P)
        for g in fs[1:]:
            e = g(P)
            h = np.clip(0.5 + 0.5 * (e - d) / k, 0, 1)
            d = e + (d - e) * h - k * h * (1 - h)
        return d

    return f


def cut(k, a, b):
    def f(P):
        d, e = a(P), -b(P)
        h = np.clip(0.5 - 0.5 * (e - d) / k, 0, 1)
        return d + (e - d) * (1 - h) + k * h * (1 - h)

    return f


def both(a, b):
    return lambda P: np.maximum(a(P), b(P))


def grow(f, r):
    return lambda P: f(P) - r


def bump(f, g):
    return lambda P: f(P) - g(P)


def mirror(f):
    return lambda P: f(np.concatenate([np.abs(P[:, :1]), P[:, 1:]], 1))


def noise(P, s, seed=0):
    """Smooth value noise, -1..1."""
    q = P * s
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def h(x, y, z):
        n = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return (n ^ (n >> 16)) / 2147483648.0 - 1

    r = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                r = r + h(i[:, 0] + a, i[:, 1] + b, i[:, 2] + c) * (f[:, 0] if a else 1 - f[:, 0]) * (
                    f[:, 1] if b else 1 - f[:, 1]
                ) * (f[:, 2] if c else 1 - f[:, 2])
    return r


def mesh(f, lo, hi, size):
    """Skin of a shape as (points, quads, triangles)."""
    import openvdb as vdb

    lo, hi = V(*lo), V(*hi)
    n = np.ceil((hi - lo) / size).astype(int) + 1
    ax = [lo[i] + np.arange(n[i]) * size for i in range(3)]
    out = np.empty(n, dtype=np.float32)
    yz = np.stack(np.meshgrid(ax[1], ax[2], indexing="ij"), -1).reshape(-1, 2)
    for a in range(0, n[0], 24):
        xs = ax[0][a : a + 24]
        P = np.empty((len(xs) * len(yz), 3), np.float32)
        P[:, 0] = np.repeat(xs, len(yz))
        P[:, 1:] = np.tile(yz, (len(xs), 1))
        out[a : a + 24] = f(P).reshape(len(xs), n[1], n[2])
    g = vdb.FloatGrid(background=1.0)
    g.copyFromArray(out)
    g.transform = vdb.createLinearTransform(
        [[size, 0, 0, 0], [0, size, 0, 0], [0, 0, size, 0], [float(lo[0]), float(lo[1]), float(lo[2]), 1]]
    )
    pts, tris, quads = g.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    return pts, quads, tris
