"""room.py <out dir> [--look [table]]: the customs hall, and the table people pack on. Modelled here, lit by Cycles, and
the light kept in one map, so at run time it is a handful of draws without a single light. `--look` renders a picture
instead (out/look.png), of the hall or the table.

Blender axes: x right, y away from whoever looks, z up; one unit is about half a grown-up. In the game y becomes -z.
Separate meshes: `hall` and `table` (its origin the middle of the open case, on the table top, though it is lit far to
the side), `plane` (outside the window, its origin on the ground between its wheels) and `beam`, the scanner's light.
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import bpy
import numpy as np

import bake
import look
from joinery import Workshop, arc
from surfaces import X, Y, N, blend, image, material, noise, normals

out = os.path.abspath(sys.argv[1])
os.makedirs(out, exist_ok=True)

# client/src/room.ts has the same numbers.
BELT = 1.0
BOX_W, BOX_D, BOX_H = 4.5, 2.7, 3.35
SCREEN_W, SCREEN_H, SCREEN_Z = 5.64, 4.2, 6.35
SCREEN_Y = -0.42
VIEWER_Y, VIEWER_W, VIEWER_H = -3.95, 3.36, 2.5
TABLE_AT = (-40, 0, 0)
WALL_Y = 7.0

scene = look.reset(samples=48, w=780, h=1560)


# --- surfaces ---


def draw_terrazzo():
    rng = np.random.default_rng(4)
    a = blend((0.70, 0.68, 0.64), (0.78, 0.76, 0.72), noise(6, 2))
    for tone in ((0.42, 0.28, 0.20), (0.25, 0.27, 0.30), (0.93, 0.92, 0.90), (0.55, 0.42, 0.28), (0.36, 0.45, 0.42)):
        for _ in range(46):
            x, y, r, w = rng.random(), rng.random(), 0.004 + 0.011 * rng.random(), rng.random() * 6
            dx, dy = (X - x + 0.5) % 1 - 0.5, (Y - y + 0.5) % 1 - 0.5
            d = np.hypot(dx, dy) * (1 + 0.35 * np.sin(3 * np.arctan2(dy, dx) + w))
            a = blend(a, tone, (r - d) / 0.0025)
    joint = np.maximum(np.abs(X - 0.5), np.abs(Y - 0.5))
    return blend(a, (0.52, 0.40, 0.22), (joint - 0.4955) / 0.0015)


def draw_planks():
    row = np.floor(X * 4)
    grain = noise(3, 21, 3)
    along = (X * 4 * 6 + grain * 4 + np.sin(Y * 2 * np.pi + row * 2.1) * 0.6 + row * 1.7) * 2 * np.pi
    rings = (np.sin(along) * 0.5 + 0.5) * 0.45 + noise(8, 22, 5) * 0.55
    tone = np.array([0.0, 0.35, 0.12, 0.5])[row.astype(int)]
    fibre = np.random.default_rng(9).random((8, N)).repeat(N // 8, 0)
    gap = np.clip((np.abs((X * 4) % 1 - 0.5) - 0.488) / 0.006, 0, 1)
    a = blend((0.30, 0.135, 0.055), (0.56, 0.30, 0.135), rings * 0.7 + tone * 0.45 + fibre * 0.12)
    return a * (1 - 0.75 * gap[..., None]), rings * 0.5 + fibre * 0.2 - gap * 5


def draw_rubber():
    ridge = np.sin(X * 24 * 2 * np.pi) * 0.5 + 0.5
    return blend((0.018, 0.019, 0.024), (0.042, 0.044, 0.054), ridge * 0.6 + noise(40, 3, 2) * 0.4), ridge * 1.4


def draw_hazard():
    return blend((0.93, 0.52, 0.02), (0.028, 0.028, 0.034), (np.abs(((X * 2 + Y * 2) % 1) - 0.5) - 0.25) / 0.01)


def draw_sky():
    """Early morning: peach at the horizon, streaks of cloud."""
    up = Y
    a = blend(blend((1.0, 0.70, 0.46), (0.86, 0.82, 0.84), up * 3.0), (0.36, 0.60, 0.88), (up - 0.22) * 1.6)
    streak = noise(3, 14, 5) * 0.6 + noise(7, 15, 4) * 0.4
    stretched = np.roll(streak, 40, 0)[(np.arange(N) * 3) % N]
    return blend(a, (1.0, 0.90, 0.82), np.clip((stretched - 0.50) * 5, 0, 1) * np.clip(1.15 - up, 0, 1) * 0.8)


planks, planks_h = draw_planks()
rubber, rubber_h = draw_rubber()
felt = noise(110, 41, 2)
PICTURES = {
    "terrazzo": image("terrazzo", draw_terrazzo()),
    "planks": image("planks", planks),
    "rubber": image("rubber", rubber),
    "hazard": image("hazard", draw_hazard()),
    "sky": image("sky", draw_sky()),
    "runner": image("runner", blend((0.012, 0.16, 0.085), (0.02, 0.27, 0.14), felt)),
}
BUMPS = {
    "planks": image("planks-n", normals(planks_h, 1.0), True),
    "rubber": image("rubber-n", normals(rubber_h, 2.0), True),
    "runner": image("runner-n", normals(felt, 3.0), True),
}
ROUGH = {"terrazzo": 0.13, "planks": 0.38, "rubber": 0.7, "hazard": 0.45, "runner": 0.95}
M = {k: material(k, rough=ROUGH[k], picture=im, bumps=BUMPS.get(k)) for k, im in PICTURES.items() if k != "sky"}


def lit_picture(name, power):
    """A picture that shines."""
    m = material(name, rough=0.6, picture=PICTURES[name])
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    l.new(next(t for t in n if t.type == "TEX_IMAGE").outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = power
    m["glow"] = power
    return m


M.update(
    sky=lit_picture("sky", 2.4),
    white=material("white", (0.84, 0.85, 0.86), 0.32),
    wall=material("wall", (0.72, 0.74, 0.76), 0.75),
    navy=material("navy", (0.028, 0.045, 0.11), 0.34),
    ink=material("ink", (0.016, 0.018, 0.026), 0.36),
    steel=material("steel", (0.62, 0.64, 0.68), 0.28, 1),
    yellow=material("yellow", (0.95, 0.53, 0.02), 0.35),
    green=material("green", (0.010, 0.20, 0.085), 0.4),
    red=material("red", (0.68, 0.030, 0.025), 0.4),
    leaf=material("leaf", (0.045, 0.19, 0.05), 0.4),
    soil=material("soil", (0.05, 0.03, 0.02), 0.9),
    glow=material("glow", (1, 0.93, 0.82), 0.4, 0, 6),
    letters=material("letters", (1, 1, 0.96), 0.4, 0, 3),
    ray=material("ray", (0.16, 0.72, 1.0), 0.4, 0, 6),
    gold=material("gold", (0.92, 0.60, 0.22), 0.25, 1),
    porcelain=material("porcelain", (0.90, 0.88, 0.84), 0.12),
    coffee=material("coffee", (0.055, 0.020, 0.008), 0.08),
)
w = Workshop(M)


def text(words, size, x, y, z, m, flat=False, fat=0.012, depth=0.02):
    """Letters facing the front, or upwards when `flat`; centred at (x, z) or (x, y)."""
    c = bpy.data.curves.new("text", "FONT")
    c.body, c.size, c.align_x, c.align_y, c.extrude, c.offset, c.resolution_u = (
        words,
        size,
        "CENTER",
        "CENTER",
        depth,
        fat,
        2,
    )
    o = bpy.data.objects.new("text", c)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = (x, y, z), (0, 0, 0) if flat else (math.pi / 2, 0, 0)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    return w.finish(bpy.context.object, m)


def framed(wide, high, bar, depth, x, y, z, m, bevel=0.05):
    """Four bars round an opening `wide` × `high`, its middle at height z."""
    for q in (-1, 1):
        w.box(bar, depth, high + 2 * bar, x + q * (wide / 2 + bar / 2), y, z - high / 2 - bar, m, bevel)
        w.box(wide, depth, bar, x, y, z + q * (high / 2 + bar / 2) - bar / 2, m, bevel)


# --- the hall ---
w.group = "hall"
w.box(34, 22, 0.2, 0, -2.5, -0.2, "terrazzo", 0, tile=2.2)
w.box(3.3, 9.0, 0.03, 0, -6.6, 0, "runner", 0.01, tile=1.0)
for q in (-1, 1):
    w.box(0.10, 9.0, 0.036, q * 1.50, -6.6, 0, "porcelain", 0.01)
# The window wall.
w.box(34, 0.5, 0.85, 0, WALL_Y, 0, "white", 0.06)
w.box(34, 0.7, 0.12, 0, WALL_Y - 0.05, 0.85, "steel", 0.04)
for i in range(-5, 6):
    w.box(0.22, 0.42, 12.4, i * 2.9, WALL_Y, 0.9, "white", 0.05)
for z in (4.6, 9.0, 13.0):
    w.box(34, 0.36, 0.18, 0, WALL_Y, z, "white", 0.04)
w.box(34, 6, 0.3, 0, WALL_Y - 2.5, 13.2, "wall", 0.05)
for x in (-7, 0, 7):
    w.box(5.2, 0.5, 0.07, x, 4.0, 13.13, "glow", 0.02)
# Out there: the apron and the sky.
w.box(60, 26, 0.1, 0, WALL_Y + 14, -0.9, "wall", 0)
o = w.box(64, 0.1, 30, 0, WALL_Y + 25, -1.5, "sky", 0)
for li, loop in enumerate(o.data.loops):
    v = o.data.vertices[loop.vertex_index].co
    o.data.uv_layers.active.data[li].uv = (v.x / 64 + 0.5, (v.z + 1.5) / 30)
# The conveyor.
w.box(17, 2.0, 0.10, 0, 0, BELT - 0.10, "rubber", 0.04, tile=1.0)
w.box(17, 1.9, 0.5, 0, 0, 0.40, "navy", 0.05)
for q in (-1, 1):
    w.box(17, 0.16, 0.24, 0, q * 1.08, BELT - 0.18, "steel", 0.05)
    for x in (-7.2, -4.2, 4.2, 7.2):
        w.box(0.22, 0.22, 0.42, x, q * 0.8, 0, "steel", 0.03)
        w.lathe([(0, 0), (0.2, 0), (0.2, 0.05), (0.08, 0.08), (0, 0.08)], x, q * 0.8, "ink", steps=16)
# The machine: a box over the belt with a big window in front.
hw, hd = BOX_W / 2, BOX_D / 2
w.box(BOX_W, 0.24, BOX_H, 0, hd - 0.12, 0, "white", 0.06)
w.box(BOX_W, BOX_D, 0.62, 0, 0, BOX_H - 0.62, "white", 0.14)
w.box(BOX_W - 0.9, 0.30, 0.80, 0, -hd + 0.17, 0, "white", 0.05)
for q in (-1, 1):
    w.box(0.5, 0.30, BOX_H - 0.5, q * (hw - 0.25), -hd + 0.15, 0, "white", 0.08)
    # Rubber strips at either end.
    for i in range(9):
        w.box(
            0.045,
            0.235,
            1.72,
            q * (hw - 0.06),
            -1.0 + i * 0.25,
            BELT + 0.02,
            "ink",
            0.015,
            turn=0.06 * ((i * 7) % 3 - 1),
        )
    w.box(0.16, 0.05, 0.62, q * (hw - 0.52), -hd - 0.005, BELT + 0.55, "ray", 0.02)
    # Warning lamps.
    w.lathe([(0, 0), (0.17, 0), (0.17, 0.07), (0, 0.08)], q * 1.95, -hd + 0.32, "steel", z=BOX_H, steps=20)
framed(BOX_W - 1.0, 1.72, 0.07, 0.10, 0, -hd - 0.01, BELT + 0.92, "steel", 0.02)
w.box(BOX_W + 0.02, 0.05, 0.20, 0, -hd - 0.01, BOX_H - 0.66, "hazard", 0.0, tile=0.8)
w.box(BOX_W - 0.5, 0.06, 1.7, 0, hd - 0.27, BELT + 0.02, "navy", 0.02)
for x in (-1.2, 0, 1.2):
    w.box(0.07, 0.03, 1.5, x, hd - 0.31, BELT + 0.12, "ray", 0.01)
text("X-RAY", 0.34, -1.55, -hd - 0.02, BOX_H - 0.29, "navy", fat=0.012)
text("HAND LUGGAGE ONLY", 0.15, 1.18, -hd - 0.02, BOX_H - 0.29, "navy", fat=0.004)
for i, m in enumerate(("green", "yellow", "red")):
    w.lathe(
        [(0, 0.06), (0.05, 0.055), (0.065, 0.02), (0.065, 0)],
        -0.62 + i * 0.19,
        -hd,
        m,
        z=BOX_H - 0.29,
        steps=16,
        rot=(math.pi / 2, 0, 0),
    )
# The monitor, on two posts.
low = SCREEN_Z - SCREEN_H / 2
for q in (-1, 1):
    w.box(0.3, 0.3, low - BOX_H + 0.4, q * 1.0, SCREEN_Y + 0.55, BOX_H - 0.1, "steel", 0.05)
w.box(SCREEN_W + 0.5, 0.34, SCREEN_H + 0.5, 0, SCREEN_Y + 0.35, low - 0.25, "ink", 0.12)
framed(SCREEN_W, SCREEN_H, 0.27, 0.34, 0, SCREEN_Y + 0.06, SCREEN_Z, "navy", 0.09)
w.box(1.1, 0.05, 0.10, 0, SCREEN_Y - 0.115, low - 0.185, "steel", 0.02)
w.box(0.10, 0.05, 0.07, SCREEN_W / 2 - 0.1, SCREEN_Y - 0.115, low - 0.17, "ray", 0.01)
# The sign.
SIGN = 9.95
for q in (-1, 1):
    w.box(0.06, 0.06, 4.0, q * 2.2, 0.2, SIGN + 0.45, "steel", 0.01)
w.box(6.1, 0.42, 1.16, 0, 0.2, SIGN - 0.58, "green", 0.09)
framed(5.8, 0.86, 0.045, 0.05, 0, -0.02, SIGN, "letters", 0.01)
text("NOTHING TO DECLARE", 0.43, 0.36, -0.02, SIGN, "letters", fat=0.016)
w.slab(
    [(-0.18, 0.13), (0.0, 0.13), (0.0, 0.26), (0.26, 0.0), (0.0, -0.26), (0.0, -0.13), (-0.18, -0.13)][::-1],
    0.03,
    -2.54,
    -0.02,
    SIGN,
    "letters",
    0.0,
)
# Posts with belts at either side of the runner.
post = [
    (0, 0),
    (0.33, 0),
    (0.34, 0.05),
    (0.27, 0.09),
    (0.06, 0.13),
    (0.06, 1.28),
    (0.09, 1.30),
    (0.09, 1.50),
    (0, 1.52),
]
for q in (-1, 1):
    for y in (-3.4, -6.0, -8.6):
        w.lathe(post, q * 3.35, y, "ink", steps=20)
        w.lathe([(0.066, 0.2), (0.066, 0.34)], q * 3.35, y, "steel", steps=20)
    for y in (-4.7, -7.3):
        w.box(0.03, 2.5, 0.15, q * 3.35, y, 1.32, "red", 0.0)
    # Something green by the window.
    px, py = q * 5.0, 4.6
    w.lathe(
        [(0, 0), (0.55, 0), (0.60, 0.05), (0.78, 1.05), (0.80, 1.12), (0.70, 1.12), (0.68, 1.0), (0, 0.98)],
        px,
        py,
        "porcelain",
    )
    w.lathe([(0, 1.01), (0.67, 1.02)], px, py, "soil")
    rng = np.random.default_rng(5 + q)
    for i in range(24):
        a = i * 2.4 + rng.random()
        long, high = 1.1 + rng.random() * 0.8, 1.3 + rng.random() * 1.6
        half = 0.17 + rng.random() * 0.06
        ca, sa, K = math.cos(a), math.sin(a), 7
        points, faces = [], []
        for t in np.linspace(0, 1, K):
            d, z = long * t, 1.0 + high * (t * 1.55 - t * t * (0.75 + 0.35 * (i % 3)))
            s = half * math.sin(math.pi * min(1, t * 0.93 + 0.07)) ** 0.8
            points += [
                (d * ca - s * sa, d * sa + s * ca, z - 0.03),
                (d * ca, d * sa, z + 0.025),
                (d * ca + s * sa, d * sa - s * ca, z - 0.03),
            ]
        for k in range(0, 3 * (K - 1), 3):
            faces += [(k, k + 1, k + 4, k + 3), (k + 1, k + 2, k + 5, k + 4)]
        w.raw(points, faces, px, py, 0, "leaf")
# A stack of trays at the end of the belt.
for i in range(5):
    w.box(1.25, 0.95, 0.05, 5.6, -0.1, BELT + i * 0.09, "ink", 0.02, turn=0.05 * ((i * 5) % 3 - 1))

# --- the plane outside ---
w.group = "plane"
R = 1.5
body = [
    (0, -6.4),
    (0.42, -6.25),
    (0.95, -5.7),
    (1.32, -4.9),
    (R, -3.8),
    (R, 3.2),
    (1.25, 4.9),
    (0.75, 6.4),
    (0.25, 7.4),
    (0, 7.5),
]
w.lathe(body, 0, 0, "white", z=2.35, steps=30, rot=(0, math.pi / 2, 0))
for x in np.arange(-3.6, 3.6, 0.62):
    w.box(0.30, 0.05, 0.40, x, -R - 0.005, 2.45, "ink", 0.02)
for x in (-4.3, 3.9):
    w.box(0.62, 0.05, 1.15, x, -R + 0.02 + (0.05 if x < 0 else 0.02), 1.95, "steel", 0.02)
w.box(11.2, 0.05, 0.16, -0.2, -R - 0.0, 1.95, "red", 0.01)
w.slab([(4.9, 3.3), (6.9, 6.7), (7.9, 6.7), (7.2, 3.0)], 0.22, 0, 0.11, 0, "red", 0.05)
w.box(1.5, 5.4, 0.14, 6.6, 0, 3.15, "white", 0.05)
w.box(2.3, 13.0, 0.22, 0.2, 0, 1.75, "white", 0.08)
for q in (-1, 1):
    w.lathe(
        [(0, -0.9), (0.44, -0.9), (0.56, -0.6), (0.56, 0.4), (0.36, 1.0), (0, 1.0)],
        -0.7,
        q * 3.4,
        "red" if q < 0 else "white",
        z=1.15,
        steps=22,
        rot=(0, math.pi / 2, 0),
    )
for x, y in ((-4.4, 0), (0.9, -1.1), (0.9, 1.1)):
    w.box(0.12, 0.12, 1.0, x, y, 0.3, "steel", 0.02)
    w.lathe(
        [(0, -0.14), (0.36, -0.14), (0.36, 0.14), (0, 0.14)], x, y, "ink", z=0.36, steps=18, rot=(math.pi / 2, 0, 0)
    )

# --- the light that sweeps through a case ---
w.group = "beam"
w.box(0.05, 1.9, 1.6, 0, 0, 0, "ray", 0)

# --- the table people pack on ---
w.group = "table"
w.box(15, 26, 0.3, 0, 3, -0.30, "planks", 0.04, tile=3.2)
vy = VIEWER_Y
w.box(VIEWER_W + 0.62, VIEWER_H + 0.62, 0.20, 0, vy, 0, "ink", 0.09)
for q in (-1, 1):
    w.box(0.23, VIEWER_H + 0.56, 0.10, q * (VIEWER_W / 2 + 0.145), vy, 0.17, "navy", 0.045)
    w.box(VIEWER_W + 0.1, 0.23, 0.10, 0, vy + q * (VIEWER_H / 2 + 0.145), 0.17, "navy", 0.045)
    for p in (-1, 1):
        w.box(0.50, 0.50, 0.30, q * (VIEWER_W / 2 + 0.16), vy + p * (VIEWER_H / 2 + 0.16), 0.0, "yellow", 0.10)
text("X-RAY PREVIEW", 0.14, 0, vy - VIEWER_H / 2 - 0.145, 0.272, "letters", True, 0.003, 0.004)
# A passport with a ticket in it, a cup of coffee, a pencil.
w.box(1.05, 1.45, 0.05, -2.75, vy - 1.55, 0, "navy", 0.02, turn=0.30)
w.box(0.62, 1.75, 0.02, -2.62, vy - 1.30, 0.05, "porcelain", 0.0, turn=0.42)
w.box(0.62, 0.30, 0.024, -2.87, vy - 0.74, 0.05, "red", 0.0, turn=0.42)
cup = [(0, 0.05), (0.62, 0.05), (0.72, 0.10), (0.74, 0.08), (0.62, 0.02), (0, 0.0)]
w.lathe(cup, 3.15, vy - 1.75, "porcelain", steps=36)
w.lathe(
    [(0, 0.07), (0.28, 0.07), (0.38, 0.22), (0.44, 0.62), (0.40, 0.62), (0.35, 0.25), (0, 0.16)],
    3.35,
    vy + 0.75,
    "porcelain",
    steps=36,
)
w.lathe([(0, 0.52), (0.415, 0.52)], 3.15, vy - 1.75, "coffee", steps=36)
w.pipe(
    [(3.56, vy - 1.75, 0.52), (3.82, vy - 1.80, 0.50), (3.78, vy - 1.82, 0.24), (3.52, vy - 1.75, 0.24)],
    0.05,
    "porcelain",
    3,
    5,
)

# --- light: a low sun through the windows, lamps, and a big soft one behind whoever looks ---
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 5.0, (1, 0.72, 0.44), 0.02
o = bpy.data.objects.new("sun", sun)
o.location = (7, 18, 9)
scene.collection.objects.link(o)
look.aim(o, (0, 0, 0))
look.area((0, -12, 11), (0, 0, 3), 1900, 6, (1, 0.94, 0.86))
look.area((-6, -5, 11.5), (0, 0, 1), 600, 5, (0.86, 0.92, 1))
look.area((0, WALL_Y - 0.6, 6), (0, -4, 0), 520, 7, (1, 0.86, 0.72))
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.28


def bulb(x, y, z, power, size=0.12, color=(1, 0.72, 0.42)):
    d = bpy.data.lights.new("bulb", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, color, size
    o = bpy.data.objects.new("bulb", d)
    o.location = (x, y, z)
    scene.collection.objects.link(o)


bulb(0, 0.3, 2.45, 26, 0.3, (0.45, 0.80, 1))
bulb(0, 13, 7, 900, 1.5, (1, 0.85, 0.7))
tx = TABLE_AT[0]
look.area((tx - 5, 5.5, 8), (tx, 0, 0), 760, 2.4, (1, 0.90, 0.76))
look.area((tx + 6, -7, 7), (tx, -1, 0), 260, 5, (0.80, 0.88, 1))

groups = w.join()
# Lit where they stand, not where they were made (the beam: out of everybody's way).
PLACES = {"table": TABLE_AT, "plane": (3.4, 15.5, -0.8), "beam": (0, 0, -30)}
for name, at in PLACES.items():
    groups[name].location = at
groups["plane"].rotation_euler.z = -0.42
# What stands on the table shades it, but is not part of it: the open case.
shades = []
for size, at in (((4.8, 3.4, 0.72), (tx, 0, 0.36)), ((4.8, 0.36, 3.2), (tx, 2.35, 1.4))):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    bpy.context.object.scale = size
    if size[1] < 1:
        bpy.context.object.rotation_euler.x = -0.6
    bpy.context.object.data.materials.append(M["wall"])
    shades.append(bpy.context.object)
print({k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}, "triangles", flush=True)
if "--look" in sys.argv:
    if "table" in sys.argv:
        look.camera((tx, -9, 17), (tx, -1.2, 0), 34)
    else:
        look.camera((0, -25, 6.6), (0, 0, 5.4), 32)
    scene.cycles.samples = 24
    scene.render.resolution_percentage = 60
    scene.render.filepath = f"{out}/look.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

objects = list(groups.values())
bake.lightmap(objects, out)
for o in shades:
    o.hide_render = True
bake.reflections((0, -5.0, 2.6), (0, 0, 2.6), out)
for name in PLACES:
    groups[name].location, groups[name].rotation_euler = (0, 0, 0), (0, 0, 0)
bake.export(objects, PICTURES, BUMPS, out, "room")
print("baked", {f: os.path.getsize(f"{out}/{f}") // 1024 for f in sorted(os.listdir(out)) if "-color" not in f})
