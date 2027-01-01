"""places.py <bench|ring> <out dir> [--look [far]] [--count]: where Stitched Up is played, modelled here, lit by Cycles,
and the light kept in one map each (<out dir>/<place>-light.webp). `bench` is the workbench in the barn, `ring` the show
ring outside it. Needs bodies.glb from sheet.py first. `--look` renders what the game sees instead (<out>/look-<place>.png).

Blender axes: x right, y away from the camera, z up; one unit is one unit of the game, where y becomes -z.
Separate meshes: `ground` (the game draws moving shadows on it), `near` and `far`.
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
sys.path.insert(0, HERE)
import bpy
import numpy as np

import bake
import look
from joinery import Workshop
from scenery import everything, load_sheet, place, sheet_material, split_unseen
from surfaces import X, Y, N, blend, image, material, noise, normals

PLACE = sys.argv[1]
out = os.path.abspath(sys.argv[2])
LOOK = "--look" in sys.argv
rng = np.random.default_rng(7)
scene = look.reset(threads=4, samples=32, w=585, h=1266)


# --- surfaces ---
def planks(dark, light, seed, boards=4, worn=0.0, across=False):
    """Boards along v (along u if `across`), with knots and, where `worn`, bare wood."""
    u, v = (Y, X) if across else (X, Y)
    row = np.floor(u * boards)
    r = np.random.default_rng(seed)
    grain = noise(3, seed, 3)
    rings = np.sin((u * boards * 5 + grain * 4 + np.sin(v * 2 * np.pi + row * 2.1) * 0.6 + row * 1.7) * 2 * np.pi)
    tone = r.random(boards)[row.astype(int)]
    gap = np.clip((np.abs((u * boards) % 1 - 0.5) - 0.478) / 0.008, 0, 1)
    # Each board ends somewhere.
    ends = r.random(boards)[row.astype(int)]
    gap = np.maximum(gap, np.clip(1 - np.abs((v - ends + 0.5) % 1 - 0.5) / 0.004, 0, 1))
    a = blend(dark, light, (rings * 0.5 + 0.5) * 0.28 + tone * 0.45 + noise(9, seed + 1, 4) * 0.35)
    if worn:
        k = np.clip((noise(14, seed + 5, 4) - 0.60) * 9, 0, 1) * worn
        a = blend(a, (0.50, 0.36, 0.22), k)
    return a * (1 - 0.72 * gap[..., None]), rings * 0.16 - gap * 4


def draw_grass():
    soft, fine = noise(5, 41, 4), noise(60, 43, 3)
    a = blend((0.10, 0.24, 0.035), (0.27, 0.44, 0.08), soft * 0.7 + fine * 0.45)
    return blend(a, (0.50, 0.58, 0.16), (fine - 0.66) * 3), fine * 1.2


def draw_straw():
    """Stalks lying every way."""
    a = np.zeros((N, N))
    for i, (kx, ky) in enumerate(((23, 5), (-19, 11), (9, 21), (14, -17), (27, -3))):
        w_ = noise(6, 60 + i, 2)
        line = np.sin((X * kx + Y * ky + w_ * 1.6) * 2 * np.pi)
        a = np.maximum(a, np.clip(line * 1.6 - 0.9, 0, 1) * np.clip(noise(12, 70 + i, 2) * 2.4 - 0.75, 0, 1))
    c = blend((0.52, 0.32, 0.10), (0.74, 0.52, 0.20), noise(7, 80, 4))
    return blend(c, (0.98, 0.80, 0.42), a * 0.85), a * 1.5


def draw_quilt():
    """Eight by eight patches, some dotted, some striped, all stitched round."""
    tones = [
        (0.78, 0.10, 0.07),
        (0.90, 0.53, 0.11),
        (0.05, 0.31, 0.34),
        (0.86, 0.76, 0.56),
        (0.14, 0.31, 0.08),
        (0.68, 0.18, 0.31),
    ]
    n = 6
    i, j = np.floor(X * n).astype(int), np.floor(Y * n).astype(int)
    u, v = (X * n) % 1, (Y * n) % 1
    c = np.array(tones)[(i * 5 + j * 3 + (i * j) % 3) % 6]
    kind = (i + j) % 3
    dots = np.hypot((u * 4) % 1 - 0.5, (v * 4) % 1 - 0.5) < 0.21
    lines = (u * 5) % 1 < 0.45
    k = np.where(kind == 0, dots, np.where(kind == 1, lines, False)) * 0.45
    c = blend(c, (0.95, 0.90, 0.80), k)
    edge = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    along = np.where(np.minimum(u, 1 - u) < np.minimum(v, 1 - v), v, u)
    stitch = (np.abs(edge - 0.085) < 0.017) & ((along * 8) % 1 < 0.6)
    c = blend(c, (0.98, 0.94, 0.84), stitch * 0.9)
    puff = np.clip(edge * 7, 0, 1) ** 0.5 * 3 - stitch * 0.8
    return c * (0.9 + 0.15 * noise(40, 3, 2))[..., None], puff


def draw_sky():
    """Morning behind the hills, with clouds: once across, not tiling upwards."""
    up = 1 - Y
    c = blend((0.98, 0.80, 0.56), (0.36, 0.62, 0.90), np.clip(up * 1.9 - 0.25, 0, 1))
    c = blend(c, (0.14, 0.36, 0.76), np.clip(up * 1.6 - 0.75, 0, 1))
    wide = noise(4, 12, 5) * 0.65 + noise(9, 13, 4) * 0.35
    k = np.clip((wide - 0.53) * 7, 0, 1) * np.clip(up * 4 - 0.5, 0, 1)
    return blend(c, (1.0, 0.95, 0.88), k * 0.9), np.zeros((N, N))


DRAWN = {
    "bench": {
        "wall": planks((0.10, 0.30, 0.27), (0.24, 0.50, 0.43), 11, 4, 0.35),
        "top": planks((0.52, 0.30, 0.13), (0.80, 0.54, 0.27), 21, 4, 0, True),
        "front": planks((0.25, 0.115, 0.045), (0.46, 0.25, 0.11), 31, 5),
        "quilt": draw_quilt(),
    },
    "ring": {
        "grass": draw_grass(),
        "straw": draw_straw(),
        "red": planks((0.34, 0.035, 0.022), (0.58, 0.10, 0.055), 41, 5),
        "sky": draw_sky(),
    },
}[PLACE]
ROUGH = {"top": 0.5, "front": 0.6, "wall": 0.75, "quilt": 0.95, "grass": 1, "straw": 1, "red": 0.8}
PICTURES = {k: image(k, c) for k, (c, h) in DRAWN.items()}
BUMPS = {k: image(f"{k}-n", normals(h, 1.2), True) for k, (c, h) in DRAWN.items() if k != "sky"}
M = {
    k: material(k, rough=ROUGH.get(k, 0.8), glow=1.0 if k == "sky" else 0, picture=im, bumps=BUMPS.get(k))
    for k, im in PICTURES.items()
}
M.update(
    bodies=sheet_material(out, "bodies", 0.7),
    cream=material("cream", (0.86, 0.76, 0.58), 0.8),
    post=material("post", (0.62, 0.44, 0.25), 0.75),
    dark=material("dark", (0.10, 0.045, 0.025), 0.8),
    iron=material("iron", (0.10, 0.10, 0.12), 0.4),
    brass=material("brass", (0.90, 0.60, 0.22), 0.3, 1),
    scarlet=material("scarlet", (0.74, 0.055, 0.03), 0.8),
    yellow=material("yellow", (0.94, 0.56, 0.04), 0.8),
    blue=material("blue", (0.03, 0.19, 0.66), 0.8),
    green=material("green", (0.02, 0.40, 0.14), 0.8),
    plum=material("plum", (0.33, 0.08, 0.38), 0.8),
    pink=material("pink", (0.82, 0.24, 0.36), 0.8),
    slate=material("slate", (0.11, 0.15, 0.21), 0.6),
    hill=material("hill", (0.27, 0.43, 0.10), 1),
    meadow=material("meadow", (0.40, 0.54, 0.15), 1),
    leaf=material("leaf", (0.13, 0.30, 0.045), 1),
    glass=material("glass", (0.44, 0.60, 0.62), 0.12),
    glow=material("glow", (1.0, 0.72, 0.34), 0.4, 0, 2.6),
)


class Builders(Workshop):
    """Edges with a single facet, and only where somebody would notice."""

    def finish(self, o, material, bevel=0.0, tile=1.0, segments=1):
        return super().finish(o, material, bevel if bevel >= 0.025 else 0, tile, segments)


w = Builders(M)
SHEET = load_sheet(f"{out}/bodies.glb")
thing = lambda name, x, y, z=0.0, turn=0.0, scale=1.0: place(w, SHEET[name], M["bodies"], x, y, z, turn, scale)
LAMPS = []


def spread(o, by):
    """Its pattern, so many times as large."""
    for d in o.data.uv_layers.active.data:
        d.uv = (d.uv[0] / by, d.uv[1] / by)


def ball(x, y, z, r, material, squash=1.0, detail=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=r, location=(x, y, z))
    o = bpy.context.object
    o.scale.z = squash
    return w.finish(o, material)


# --- the barn, from inside ---
def spool(x, y, z, tone, s=1.0, lying=0.0):
    wood = [
        (0, 0),
        (0.20, 0),
        (0.20, 0.05),
        (0.12, 0.08),
        (0.12, 0.40),
        (0.20, 0.43),
        (0.20, 0.48),
        (0.05, 0.48),
        (0.05, 0.47),
        (0, 0.47),
    ]
    rot = (math.pi / 2, 0, lying) if lying else None
    w.lathe([(r * s, h * s) for r, h in wood], x, y, "cream", z, 20, rot)
    turns = [(0.12, 0.08)] + [(0.172 + 0.008 * (i % 2), 0.085 + i * 0.0205) for i in range(16)] + [(0.12, 0.40)]
    w.lathe([(r * s, h * s) for r, h in turns], x, y, tone, z, 20, rot)


def jar(x, y, z, tone, s=1.0):
    """Buttons in a glass: what is in it, and a lid."""
    w.lathe(
        [(0, 0), (0.15 * s, 0), (0.17 * s, 0.03), (0.17 * s, 0.24 * s), (0.14 * s, 0.30 * s), (0, 0.30 * s)],
        x,
        y,
        "glass",
        z,
        18,
    )
    for i in range(20):
        a, h = i * 2.4, 0.04 + (i % 5) * 0.046
        ball(
            x + math.cos(a) * 0.150 * s,
            y + math.sin(a) * 0.150 * s,
            z + h * s,
            0.030 * s,
            [tone, "cream", "yellow", "blue", "scarlet"][i % 5],
            0.8,
            1,
        )
    w.lathe([(0, 0.30 * s), (0.155 * s, 0.30 * s), (0.155 * s, 0.36 * s), (0, 0.37 * s)], x, y, "scarlet", z, 18)


def bolt(x, y, z, tone, long=0.9, r=0.13, turn=0.0):
    """A roll of cloth, lying, its end towards us."""
    w.lathe(
        [(0, 0), (0.035, 0), (0.035, 0.01), (r, 0.01), (r, long), (0, long)],
        x,
        y,
        tone,
        z + r,
        18,
        (math.pi / 2, 0, turn),
    )
    w.lathe(
        [(0, -0.012), (r * 0.55, -0.012), (r * 0.55, 0.0)], x, y - 0.001, "cream", z + r, 14, (math.pi / 2, 0, turn)
    )


def bench():
    w.group = "far"
    w.box(20, 0.2, 15, 0, 2.7, -6, "wall", 0, tile=3.0)
    for x in (-7.6, 7.6):
        w.box(0.5, 0.5, 15, x, 2.35, -6, "post", 0.05, 2)
    w.box(20, 0.5, 0.42, 0, 2.35, 4.9, "post", 0.05, 2)
    w.box(20, 12, 0.3, 0, -3.3, -5.7, "front", 0, tile=3)
    # Where the limbs will stand that were won: one board high up, and one on either side.
    w.box(4.7, 0.40, 0.11, 0, 2.38, 2.17, "top", 0.03, 1.6)
    for x in (-1.9, 0, 1.9):
        w.box(0.09, 0.26, 0.30, x, 2.46, 1.87, "post", 0.0)
    for q in (-1, 1):
        w.box(1.30, 0.40, 0.10, q * 1.68, 2.38, 0.81, "top", 0.03, 1.6)
        for a in (-0.45, 0.45):
            w.box(0.08, 0.26, 0.24, q * 1.68 + a, 2.46, 0.57, "post", 0.0)
    # Further along, for those with a wide screen: shelves with cloth, thread and buttons.
    tones = ["scarlet", "yellow", "blue", "green", "pink", "plum", "cream"]
    for q in (-1, 1):
        for z in (0.55, 1.75, 2.95):
            w.box(3.6, 0.55, 0.10, q * 5.2, 2.30, z, "top", 0.03, 1.6)
            for i in range(6):
                x = q * 5.2 + (i - 2.5) * 0.56
                k = int(rng.integers(7))
                if (i + int(z * 2)) % 3 == 0:
                    spool(x, 2.28, z + 0.10, tones[k], 1.0 + 0.3 * rng.random())
                elif (i + int(z * 2)) % 3 == 1:
                    jar(x, 2.28, z + 0.10, tones[k], 1.15)
                else:
                    bolt(x - 0.1, 2.0, z + 0.10, tones[k])
                    bolt(x + 0.15, 2.0, z + 0.10, tones[(k + 2) % 7])
                    bolt(x + 0.02, 2.0, z + 0.33, tones[(k + 4) % 7])
    # Tools on nails, a tape measure, and prints of earlier champions.
    for x, z, tone in ((-0.72, 1.16, "blue"), (0.74, 1.10, "scarlet")):
        w.box(0.62, 0.05, 0.78, x, 2.57, z, "post", 0.0)
        w.box(0.52, 0.03, 0.68, x, 2.545, z + 0.05, "cream", 0.0)
        w.box(0.40, 0.02, 0.10, x, 2.53, z + 0.10, tone, 0.0)
        if x < 0:
            # A goose in an armchair.
            w.slab(
                [
                    (-0.16, 0),
                    (0.16, 0),
                    (0.18, 0.16),
                    (0.11, 0.17),
                    (0.10, 0.28),
                    (-0.10, 0.28),
                    (-0.11, 0.17),
                    (-0.18, 0.16),
                ],
                0.012,
                x,
                2.53,
                z + 0.25,
                "plum",
                0,
            )
            w.pipe(
                [(x + 0.02, 2.515, z + 0.45), (x + 0.03, 2.515, z + 0.60), (x - 0.04, 2.515, z + 0.64)],
                0.028,
                "cream",
                2,
                3,
            )
            w.slab([(0, 0), (-0.08, 0.02), (0, 0.05)], 0.012, x - 0.05, 2.515, z + 0.60, "yellow", 0)
        else:
            w.lathe(
                [(0, 0), (0.10, 0.0), (0.16, 0.05), (0.17, 0.12), (0.12, 0.20), (0, 0.21)],
                x,
                2.53,
                "yellow",
                z + 0.25,
                14,
            )
            for a in (-0.06, 0.06):
                w.box(0.03, 0.012, 0.10, x + a, 2.525, z + 0.17, "cream", 0)
    w.pipe([(-2.42, 2.5, 2.06), (-2.46, 2.48, 1.7), (-2.38, 2.48, 1.35), (-2.5, 2.48, 1.12)], 0.030, "yellow", 1, 5)
    w.pipe([(-2.42, 2.5, 2.06), (-2.34, 2.48, 1.8), (-2.36, 2.48, 1.55)], 0.030, "yellow", 1, 5)
    # Bales by the wall.
    for x, y, z, t in (
        (-5.1, 0.8, -5.4, 0.2),
        (5.2, 1.1, -5.4, -0.25),
        (5.0, 1.2, -4.3, 0.1),
        (-6.9, 1.3, -5.4, -0.15),
    ):
        thing("bale", x, y, z, t, 1.8)

    # The bench itself: a thick top, and two shelves in front of it like a market stall's.
    w.group = "ground"
    w.box(8.6, 2.9, 0.24, 0, 0.35, -0.24, "top", 0.06, 3.0)
    quilt = w.lathe(
        [(0, 0.0), (1.44, 0.0), (1.50, 0.012), (1.52, 0.03), (1.49, 0.05), (1.44, 0.055), (0, 0.055)],
        0,
        0.15,
        "quilt",
        0,
        56,
    )
    spread(quilt, 2.6)
    w.box(8.6, 0.92, 0.14, 0, -1.28, -1.59, "top", 0.04, 3.0)
    w.box(8.6, 0.95, 0.14, 0, -2.10, -2.42, "top", 0.04, 3.0)
    w.group = "near"
    for i in range(44):
        a = i / 44 * 2 * math.pi
        ball(math.cos(a) * 1.515, math.sin(a) * 1.515 + 0.15, 0.022, 0.115, "cream", 0.42, 2)
    w.box(8.4, 0.2, 1.35, 0, -0.86, -1.59, "front", 0, 2.4)
    w.box(8.4, 0.16, 0.86, 0, -1.66, -2.42, "front", 0, 2.4)
    w.box(8.5, 0.16, 3.2, 0, -2.5, -5.7, "front", 0, 2.4)
    # A lip on both shelves, with brass nails.
    for y, z in ((-1.75, -1.50), (-2.585, -2.33)):
        w.box(8.6, 0.05, 0.09, 0, y, z - 0.045, "post", 0.0, 2)
        for i in range(19):
            ball((i - 9) * 0.46, y - 0.026, z, 0.022, "brass", 1, 1)
    spool(-2.15, 0.92, 0, "scarlet", 1.15)
    spool(-1.62, 1.30, 0, "blue", 0.95)
    spool(2.28, 1.16, 0, "yellow", 1.2)
    spool(-2.65, 1.35, 0, "green", 1.0)
    thing("cushion", 1.66, 1.22, 0, 0, 1.05)
    thing("scissors", -1.86, -0.35, 0.012, 0.42, 0.72)
    jar(2.62, 0.45, 0, "pink", 1.15)
    jar(3.1, 0.95, 0, "green", 1.3)
    bolt(-3.1, 0.35, 0, "pink", 0.9, 0.15, 0.25)
    bolt(-3.45, 0.30, 0, "yellow", 0.9, 0.15, 0.25)
    bolt(-3.28, 0.35, 0.27, "plum", 0.9, 0.15, 0.22)
    bolt(3.7, 0.25, 0, "blue", 0.9, 0.16, -0.25)
    bolt(4.05, 0.3, 0, "scarlet", 0.9, 0.16, -0.25)
    # Loose ends, dropped needles and a few buttons.
    w.pipe(
        [(-1.95, 0.60, 0.02), (-1.72, 0.20, 0.015), (-1.95, -0.05, 0.015), (-2.3, -0.3, 0.015), (-2.2, -0.75, 0.015)],
        0.014,
        "scarlet",
        1,
        6,
    )
    for x, y, tone in (
        (1.9, -0.55, "blue"),
        (2.15, -0.35, "scarlet"),
        (1.98, -0.82, "yellow"),
        (-2.6, 0.1, "green"),
        (2.7, -0.3, "cream"),
    ):
        w.lathe([(0, 0.008), (0.045, 0.008), (0.055, 0.022), (0.072, 0.022), (0.078, 0.0)], x, y, tone, 0.0, 14)
    # Two lanterns.
    for q in (-1, 1):
        w.pipe([(q * 1.95, 1.2, 4.1), (q * 1.95, 1.2, 6.5)], 0.014, "iron", 1, 1)
        thing("lantern", q * 1.95, 1.2, 4.1)
        LAMPS.append((q * 1.95, 1.0, 3.55, 75, (1.0, 0.66, 0.34), 0.22))


# --- the ring, outside ---
def tree(x, y, s):
    w.lathe([(0.17 * s, 0), (0.12 * s, 0.5 * s), (0.10 * s, 1.5 * s)], x, y, "dark", 0, 8)
    for a, c, b, r in (
        (0, 0, 1.95, 0.86),
        (-0.56, -0.15, 1.52, 0.62),
        (0.55, -0.1, 1.55, 0.66),
        (0.1, 0.1, 2.45, 0.56),
        (0.2, -0.5, 1.6, 0.5),
    ):
        o = ball(x + a * s, y + c * s, b * s, r * s, "leaf", 0.95, 3)
        k = rng.random(3) * 6
        for v in o.data.vertices:
            v.co *= (
                1
                + 0.055 * math.sin(v.co.x * 9 / s + k[0]) * math.sin(v.co.y * 8 / s + k[1])
                + 0.04 * math.sin(v.co.z * 11 / s + k[2])
            )
        o.data.shade_smooth()


def ring():
    w.group = "ground"
    spread(w.lathe([(0, 0.0), (4.25, 0.0), (4.45, -0.02)], 0, 0, "straw", 0, 64), 2.9)
    w.box(60, 46, 0.3, 0, 9, -0.32, "grass", 0, 3.4)
    # Chalk.
    w.group = "near"
    c = [(r * math.cos(a), r * math.sin(a), 0.008) for a in np.linspace(0, 2 * math.pi, 73)[:-1] for r in (3.70, 3.84)]
    w.raw(c, [(2 * i, 2 * i + 1, (2 * i + 3) % 144, (2 * i + 2) % 144) for i in range(72)], 0, 0, 0, "cream")
    # Bales all round, two high at the back; the hens of the audience sit on them (client/src/places.ts knows where).
    for i in range(22):
        a = i / 22 * 2 * math.pi + 0.14
        back = -math.sin(a)
        if back < -0.52:
            continue
        x, y = math.cos(a) * 4.78, -math.sin(a) * 4.78
        thing("bale", x, y, 0, a * -1 + math.pi / 2, 1.0)
        if back > -0.1 and i % 2:
            b = a + 0.14
            thing("bale", math.cos(b) * 5.28, -math.sin(b) * 5.28, 0.585, -a + math.pi / 2 + (i % 3 - 1) * 0.1, 0.96)
    for x, y, t in ((-5.9, 4.2, 0.4), (6.2, 3.6, -0.5), (-6.6, 0.2, 1.3), (6.9, -0.4, 1.5)):
        thing("bale", x, y, 0, t, 1.0)
    # Poles with flags between them, and bulbs.
    poles = [(-7.4, 1.2), (-4.9, 2.9), (0, 5.9), (4.9, 2.9), (7.4, 1.2)]
    tones = ["scarlet", "yellow", "blue", "cream", "green"]
    for x, y in poles:
        w.lathe([(0.10, 0), (0.07, 4.15)], x, y, "cream", 0, 10)
        ball(x, y, 4.25, 0.14, "brass", 1, 2)
        for k in range(5):
            w.lathe([(0.099 - k * 0.006, 0), (0.096 - k * 0.006, 0.30)], x, y, "scarlet", 0.35 + k * 0.8, 10)
    for p in range(4):
        (a, b), (c_, d) = poles[p], poles[p + 1]
        line = lambda f: (a + (c_ - a) * f, b + (d - b) * f, 4.05 - math.sin(f * math.pi) * 0.75)
        w.pipe([line(i / 8) for i in range(9)], 0.016, "cream", 1, 2)
        n = 7 if p in (0, 3) else 12
        ux, uy = (c_ - a) / math.hypot(c_ - a, d - b), (d - b) / math.hypot(c_ - a, d - b)
        for i in range(n):
            x, y, z = line((i + 0.5) / n)
            s = 0.20
            flap = 0.05 * math.sin(i * 2.1)
            pts = [(x - ux * s, y - uy * s, z), (x + ux * s, y + uy * s, z), (x + uy * flap, y - ux * flap, z - 0.44)]
            w.raw(pts, [(0, 2, 1)], 0, 0, 0, tones[(i + p) % 5])
    # The barn.
    w.group = "far"
    bx, by = 1.2, 13.4
    w.box(11, 6, 4.6, bx, by, 0, "red", 0, 2.6)
    gable = [(-5.6, 0), (5.6, 0), (3.6, 2.5), (0, 3.9), (-3.6, 2.5)]
    w.slab(gable, 5.9, bx, by + 2.95, 4.5, "red", 0, 2.6)
    roof = [(-5.95, -0.25), (-3.75, 2.62), (0, 4.14), (3.75, 2.62), (5.95, -0.25)]
    for (a, b), (c_, d) in zip(roof, roof[1:]):
        o = w.box(math.hypot(c_ - a, d - b) + 0.1, 7.2, 0.22, 0, 0, -0.11, "slate", 0)
        t = math.atan2(d - b, c_ - a)
        for v in o.data.vertices:
            x, z = v.co.x, v.co.z
            v.co.x, v.co.z = (
                x * math.cos(t) - z * math.sin(t) + bx + (a + c_) / 2,
                x * math.sin(t) + z * math.cos(t) + 4.5 + (b + d) / 2,
            )
            v.co.y += by
    front = by - 3.02
    w.box(3.5, 0.10, 3.55, bx, front, 0, "cream", 0)
    w.box(3.1, 0.10, 3.30, bx, front - 0.03, 0, "dark", 0)
    for q in (-1, 1):
        w.slab(
            [(-0.11, 0), (0.11, 0), (q * 3.0 + 0.11, 3.3), (q * 3.0 - 0.11, 3.3)],
            0.06,
            bx - q * 1.5,
            front - 0.08,
            0,
            "cream",
            0,
        )
    w.box(0.16, 0.08, 3.3, bx, front - 0.10, 0, "cream", 0)
    for q in (-1, 1):
        w.box(1.5, 0.08, 1.5, bx + q * 3.7, front + 0.02, 1.5, "cream", 0)
        w.box(1.25, 0.08, 1.25, bx + q * 3.7, front - 0.01, 1.625, "dark", 0)
        w.box(0.09, 0.08, 1.3, bx + q * 3.7, front - 0.04, 1.6, "cream", 0)
        w.box(1.3, 0.08, 0.09, bx + q * 3.7, front - 0.04, 2.2, "cream", 0)
        w.box(0.2, 0.12, 4.6, bx + q * 5.45, front - 0.02, 0, "cream", 0)
    w.lathe(
        [(0, 0), (0.80, 0), (0.80, 0.12), (0.62, 0.12), (0.62, 0.05)],
        bx,
        front + 0.02,
        "cream",
        6.25,
        28,
        (math.pi / 2, 0, 0),
    )
    w.lathe([(0, 0.051), (0.62, 0.051)], bx, front + 0.02, "dark", 6.25, 28, (math.pi / 2, 0, 0))
    # A weathercock.
    w.pipe([(bx, by, 8.5), (bx, by, 9.6)], 0.03, "iron", 1, 1)
    w.slab(
        [
            (-0.5, 0.1),
            (-0.15, -0.05),
            (0.2, 0.0),
            (0.45, 0.35),
            (0.35, 0.5),
            (0.15, 0.25),
            (-0.15, 0.25),
            (-0.55, 0.55),
        ],
        0.05,
        bx,
        by,
        9.5,
        "brass",
        0,
    )
    # Hills, trees, a fence, and the sky.
    for x, y, r, tone in (
        (-16, 33, 16, "meadow"),
        (6, 39, 20, "hill"),
        (24, 33, 15, "meadow"),
        (-32, 36, 18, "hill"),
        (38, 38, 18, "hill"),
    ):
        w.lathe([(r * math.sin(a), r * math.cos(a)) for a in np.linspace(0, 1.25, 12)], x, y, tone, -r * 0.66, 40)
    for x, y, s in (
        (-7.5, 11, 1.5),
        (-10.5, 15, 2.0),
        (9.8, 11.5, 1.7),
        (12.5, 16, 2.2),
        (-13, 9, 1.5),
        (14, 8.5, 1.5),
        (-6.2, 19, 2.1),
        (-16, 14, 2.1),
        (17.5, 13, 2.0),
    ):
        tree(x, y, s)
    for i in range(-16, 17):
        x = i * 1.25
        if abs(x - bx) > 6.0:
            w.box(0.15, 0.12, 1.15, x, 10.6, 0, "cream", 0)
    for z in (0.40, 0.80):
        for q in (-1, 1):
            w.box(13.6, 0.06, 0.13, bx + q * 12.9, 10.52, z, "cream", 0)
    pts, n = [], 25
    for i in range(n):
        a = math.radians(-62 + 124 * i / (n - 1))
        pts += [(math.sin(a) * 56, math.cos(a) * 56 - 8, -4), (math.sin(a) * 56, math.cos(a) * 56 - 8, 34)]
    o = w.raw(pts, [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n - 1)], 0, 0, 0, "sky")
    uv = o.data.uv_layers.active.data
    for p in o.data.polygons:
        for li in p.loop_indices:
            v = o.data.loops[li].vertex_index
            uv[li].uv = (v // 2 / (n - 1) * 2, (1 - v % 2) * 0.998 + 0.001)


{"bench": bench, "ring": ring}[PLACE]()


# --- light ---
def sun(power, color, at, angle=0.03):
    d = bpy.data.lights.new("sun", "SUN")
    d.energy, d.color, d.angle = power, color, angle
    o = bpy.data.objects.new("sun", d)
    o.location = at
    scene.collection.objects.link(o)
    look.aim(o, (0, 0, 0))


def area(at, to, power, size, color):
    d = bpy.data.lights.new("area", "AREA")
    d.energy, d.color, d.size = power, color, size
    o = bpy.data.objects.new("area", d)
    o.location = at
    scene.collection.objects.link(o)
    look.aim(o, to)


sky = scene.world.node_tree.nodes["Background"]
blinds = []
if PLACE == "ring":
    # As in client/src/places.ts: an early sun over the player's left shoulder.
    sun(5.6, (1.0, 0.84, 0.62), (-3.4, -5.6, 7.0))
    sky.inputs[0].default_value = (0.46, 0.64, 1.0, 1)
    sky.inputs[1].default_value = 1.05
else:
    # Morning through a window behind the player: its bars lie across the wall.
    area((0.5, -7.5, 5.5), (0, 0.5, 0.0), 620, 4.5, (1.0, 0.86, 0.68))
    area((0, -8.5, 0.5), (0, -1.6, -2.2), 300, 4, (1.0, 0.84, 0.66))
    sun(6.5, (1.0, 0.80, 0.52), (-4.4, -7.0, 5.2), 0.008)
    sky.inputs[0].default_value = (0.60, 0.68, 0.90, 1)
    sky.inputs[1].default_value = 0.34
    d = np.array((-4.4, -7.0, 5.2))
    d = d / np.linalg.norm(d)
    # Boards across its way, with four panes left open; they throw shadows here and nothing else.
    at = np.array((0.5, 2.6, 2.35)) + d * 9
    side = np.cross((0, 0, 1), d)
    side /= np.linalg.norm(side)
    up = np.cross(d, side)

    def board(u0, u1, v0, v1):
        p = [tuple(at + side * u + up * v) for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1))]
        me = bpy.data.meshes.new("blind")
        me.from_pydata(p, [], [(0, 1, 2, 3)])
        o = bpy.data.objects.new("blind", me)
        scene.collection.objects.link(o)
        o.visible_camera = o.visible_diffuse = o.visible_glossy = False
        blinds.append(o)

    a, b = 2.0, 1.25
    board(-16, -a, -16, 16), board(a, 16, -16, 16), board(-a, a, b, 16), board(-a, a, -16, -b)
    board(-0.10, 0.10, -b, b), board(-a, a, -0.09, 0.09)
for x, y, z, power, color, size in LAMPS:
    d = bpy.data.lights.new("lamp", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, color, size
    o = bpy.data.objects.new("lamp", d)
    o.location = (x, y, z)
    scene.collection.objects.link(o)

groups = w.join()
count = lambda: {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}
print(PLACE, count(), "triangles", flush=True)

# Where the game looks from (client/src/scene.ts): the last one is the widest.
if PLACE == "bench":
    SHOTS = [
        ((0, -13.2, 2.7), (0, 0, -0.3)),
        ((0, -11.6, 2.5), (0, 0, -0.1)),
        ((1, -7, 1.8), (0.6, 0, 0.3)),
        ((-1, -7, 1.8), (-0.6, 0, 0.3)),
        ((0, -17, 3.3), (0, 0, -0.3)),
    ]
else:
    SHOTS = [
        ((0, -18, 7.9), (0, 0, 0.62)),
        ((0, -12, 5.2), (0, 0, 0.7)),
        ((-1.5, -9.5, 4.2), (-1, 0, 0.8)),
        ((1.5, -9.5, 4.2), (1, 0, 0.8)),
        ((0, -11.5, 3.2), (0, 0, 0.75)),
        ((0, -24, 10), (0, 0, 0.6)),
    ]
if LOOK:
    rest = sys.argv[sys.argv.index("--look") + 1 :]
    look.camera(*SHOTS[int(rest[0]) if rest else 0], 32)
    scene.cycles.samples = 24
    scene.render.resolution_percentage = 70
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = f"{out}/look-{PLACE}.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

EYES = np.array(
    [(x + dx, y, z + dz) for (x, y, z), _ in SHOTS for dx in (-0.8, 0, 0.8) for dz in (-0.3, 0.4)], np.float32
)
everywhere = everything(groups.values())
for name, o in groups.items():
    if name != "ground":
        split_unseen(o, EYES, everywhere, 1.0, 90)
print(count(), "triangles seen", flush=True)
if "--count" in sys.argv:
    sys.exit()
objects = list(groups.values())
detail = {"ground": 1.5, "near": 0.9, "far": 0.8} if PLACE == "bench" else {"ground": 1.1, "near": 1.0, "far": 0.5}
bake.lightmap(objects, out, 2048 if PLACE == "ring" else 1536, 72, f"{PLACE}-light", detail, 84, 1.3)
if PLACE == "ring":
    bake.reflections((0, -2.0, 1.2), (0, 6, 1.2), out)
bake.export(objects, PICTURES, BUMPS, out, PLACE, {"bodies": True})
print(
    "baked", os.path.getsize(f"{out}/{PLACE}-light.webp") // 1024, os.path.getsize(f"{out}/{PLACE}.glb") // 1024, "KB"
)
