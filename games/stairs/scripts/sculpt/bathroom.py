"""bathroom.py <out dir> [--look [step]]: the staircase and the giant's bathroom round it, modelled here, lit by Cycles,
and the light kept in one map (<out dir>/light.webp). Needs things.glb from sheet.py first. `--look 12` renders what
somebody on step 12 sees instead (<out dir>/look.png).

Blender axes: x right, y up the stairs, z up; one unit is one unit of the game, where y becomes -z.
Separate meshes: `steps` (everything somebody can stand on: the game draws moving shadows on it), `near0` … `near4`
(what stands along ten steps each, so that the game only draws those in sight) and `walls`.
"""

import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import bpy
import numpy as np
from mathutils import Matrix

import bake
import look
from joinery import Workshop, arc
from scenery import everything, load_sheet, place, sheet_material, split_unseen
from surfaces import X, Y, N, blend, image, material, noise, normals

out = os.path.abspath(sys.argv[1])
# As in games/stairs/server/src/constants.ts (TOP, LANES, LANE) and client/src/scene.ts (RISE, RUN).
TOP, LANES, LANE = 40, 5, 1.1
RISE, RUN = 0.42, 0.66
HALF = LANES * LANE / 2
rng = np.random.default_rng(11)
scene = look.reset(threads=4, samples=32, w=585, h=1266)


# --- surfaces ---
def tiles(n, dark, light, grout, seed, gap=0.045, round_=0.10, gloss=0.35):
    """Square tiles, each its own shade, with soft edges."""
    u, v = (X * n) % 1 - 0.5, (Y * n) % 1 - 0.5
    tone = np.random.default_rng(seed).random((n, n))[(Y * n).astype(int), (X * n).astype(int)]
    q = np.maximum(np.stack([np.abs(u), np.abs(v)]) - (0.5 - gap - round_), 0)
    d = np.hypot(q[0], q[1]) - round_
    k = np.clip(d / 0.02 + 0.5, 0, 1)
    face = blend(dark, light, tone * 0.85 + noise(5, seed, 3) * gloss)
    return blend(face, grout, k), np.clip(-d / 0.10, 0, 1) ** 0.5


def draw_tread():
    """A lane is half the picture wide. Dark enough for white soap to stand out on."""
    side = np.abs(X - 0.5) - 0.25
    a = blend((0.40, 0.72, 0.79), (0.26, 0.58, 0.70), np.clip(side / 0.004 + 0.5, 0, 1))
    speck = noise(70, 5, 1)
    a = blend(a, (0.80, 0.93, 0.92), (speck - 0.82) * 6)
    a = blend(a, (0.24, 0.55, 0.64), (noise(90, 6, 1) - 0.86) * 7)
    line = np.clip((0.0075 - np.abs(side)) / 0.003, 0, 1)
    return blend(a, (0.80, 0.90, 0.88), line), 1 - line


def draw_floor():
    odd = ((X * 2).astype(int) + (Y * 2).astype(int)) % 2
    a = blend((0.95, 0.90, 0.82), (0.93, 0.55, 0.50), odd)
    a = blend(a, (0.99, 0.96, 0.92), (noise(60, 15, 1) - 0.82) * 8)
    edge = np.maximum(np.abs((X * 2) % 1 - 0.5), np.abs((Y * 2) % 1 - 0.5))
    line = np.clip((edge - 0.485) / 0.006, 0, 1)
    return blend(a, (0.78, 0.68, 0.62), line), 1 - line


def draw_curtain():
    """Bubbles on white."""
    r = np.random.default_rng(21)
    a = np.ones((N, N, 3)) * np.array((0.95, 0.93, 0.88))
    for tone in ((0.95, 0.42, 0.36), (0.25, 0.66, 0.72), (0.98, 0.74, 0.28)) * 5:
        cx, cy, size = r.random(), r.random(), 0.03 + r.random() * 0.065
        d = np.hypot(np.abs((X - cx + 0.5) % 1 - 0.5), np.abs((Y - cy + 0.5) % 1 - 0.5))
        a = blend(a, tone, np.clip((size - d) / 0.004, 0, 1))
        a = blend(a, (0.95, 0.93, 0.88), np.clip((size * 0.62 - d) / 0.004, 0, 1))
    return a


mosaic, mosaic_h = tiles(8, (0.05, 0.50, 0.58), (0.30, 0.76, 0.78), (0.86, 0.92, 0.90), 3)
wall, wall_h = tiles(4, (0.62, 0.84, 0.80), (0.80, 0.93, 0.89), (0.95, 0.96, 0.93), 7, 0.018, 0.05, 0.2)
tread, tread_h = draw_tread()
floor, floor_h = draw_floor()
loops = noise(80, 41, 2)
PICTURES = {
    "mosaic": image("mosaic", mosaic),
    "wall": image("wall", wall),
    "tread": image("tread", tread),
    "floor": image("floor", floor),
    "curtain": image("curtain", draw_curtain()),
    "mat": image("mat", blend((0.86, 0.34, 0.42), (0.98, 0.60, 0.64), loops)),
}
BUMPS = {
    "mosaic": image("mosaic-n", normals(mosaic_h, 2.0), True),
    "wall": image("wall-n", normals(wall_h, 2.4), True),
    "mat": image("mat-n", normals(loops, 4.0), True),
}
ROUGH = {"mosaic": 0.16, "wall": 0.18, "tread": 0.22, "floor": 0.2, "curtain": 0.7, "mat": 0.95}
M = {k: material(k, rough=ROUGH[k], picture=im, bumps=BUMPS.get(k)) for k, im in PICTURES.items()}
M.update(
    things=sheet_material(out, "things", 0.4),
    white=material("white", (0.88, 0.87, 0.84), 0.25),
    coral=material("coral", (0.92, 0.17, 0.12), 0.45),
    chrome=material("chrome", (0.80, 0.82, 0.85), 0.10, 1),
    gold=material("gold", (0.95, 0.60, 0.18), 0.22, 1),
    glow=material("glow", (0.80, 0.93, 1.0), 0.4, 0, 2.2),
)

w = Workshop(M)
THINGS = load_sheet(f"{out}/things.glb")
at = lambda s: (s * RUN, s * RISE)


def thing(name, x, y, z, turn=0.0, scale=1.0):
    return place(w, THINGS[name], M["things"], x, y, z, turn, scale)


# --- what one climbs ---
w.group = "steps"
FRONT = -9.0
w.box(2 * 7.2, -FRONT - RUN / 2, 0.3, 0, (FRONT - RUN / 2) / 2, -0.3, "floor", 0, tile=2.2)
w.box(4.9, 2.1, 0.07, 0, -0.75, 0, "mat", 0.03, tile=0.9)
for s in range(1, TOP + 1):
    y, z = at(s)
    deep = RUN if s < TOP else 7.0
    mid = y - RUN / 2 + deep / 2
    w.box(2 * HALF, deep, 0.96, 0, mid, z - 1.0, "mosaic", 0, tile=1.4)
    w.box(2 * HALF, deep + 0.05, 0.07, 0, mid - 0.025, z - 0.07, "tread", 0, tile=2 * LANE)
    # A strip of rubber along the edge, gold on every tenth.
    w.box(2 * HALF, 0.11, 0.085, 0, y - RUN / 2 - 0.02, z - 0.078, "gold" if s % 10 == 0 else "coral", 0.02)
near = lambda s: f"near{int(max(0, min(TOP, s)) // 10)}"
for s in range(5, TOP + 1, 5):
    w.group = near(s)
    y, z = at(s)
    for q in (-1, 1):
        bpy.ops.object.text_add(rotation=(math.pi / 2, 0, 0))
        t = bpy.context.object
        t.data.body, t.data.size, t.data.extrude = str(s), 0.36, 0.012
        t.data.align_x, t.data.align_y = "CENTER", "CENTER"
        t.data.resolution_u = 3
        t.location = (q * 2.35, y - RUN / 2 - 0.012, z - 0.245)
        bpy.ops.object.convert(target="MESH")
        w.finish(bpy.context.object, "white")

# --- both sides: a low wall with a rail of chrome, and ledges full of things ---
LONG = TOP * RUN
for q in (-1, 1):
    w.group = "rails"
    x0, x1 = q * HALF, q * (HALF + 0.40)
    lo, hi = -RUN / 2 - 0.35, LONG + 0.2
    up = lambda y: y / RUN * RISE
    side = [
        (lo, -0.2),
        (lo, up(lo) + 0.50),
        (hi, up(hi) + 0.50),
        (LONG + 7, up(hi) + 0.50),
        (LONG + 7, up(LONG) - 3),
        (lo + 4, -0.2),
    ]
    n = len(side)
    points = [(x0, a, b) for a, b in side] + [(x1, a, b) for a, b in side]
    faces = [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [
        (i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)
    ]
    # Mirrored, they would all face inwards.
    faces = faces if q > 0 else [f[::-1] for f in faces]
    o = w.raw(points, faces, 0, 0, 0, "mosaic")
    for d in o.data.uv_layers.active.data:
        d.uv = (d.uv[0] / 1.4, d.uv[1] / 1.4)
    # Its cap, and the rail.
    cx = q * (HALF + 0.20)
    w.pipe(
        [(cx, lo - 0.02, up(lo) + 0.50), (cx, hi, up(hi) + 0.50), (cx, hi + 0.02, up(hi) + 0.50)], 0.235, "white", 3, 1
    )
    rail = [(cx, lo, up(lo) + 0.4), (cx, lo - 0.02, up(lo) + 1.05), (cx, lo + 0.25, up(lo) + 1.32)]
    rail += [(cx, y, up(y) + 1.22) for y in np.linspace(0.6, LONG - 0.6, 9)]
    rail += [(cx, LONG + 0.2, up(LONG) + 1.3), (cx, LONG + 0.5, up(LONG) + 1.1), (cx, LONG + 0.5, up(LONG) + 0.4)]
    w.pipe(rail, 0.085, "chrome", 3, 5)
    for s in range(3, TOP, 5):
        y, z = at(s)
        w.lathe(
            [(0.16, 0.0), (0.16, 0.05), (0.06, 0.10), (0.055, 0.62), (0.10, 0.70)], cx, y, "gold", z=z + 0.70, steps=10
        )

    order = ["shampoo", "duck", "sponge", "pump", "towels", "soap", "beaker", "puff", "boat", "brush"]
    for k in range(9):
        s0 = 5 * k - 2
        w.group = near(s0 + 2)
        y0, z = s0 * RUN, (s0 + 2) * RISE + 0.35
        deep = 5 * RUN
        w.box(4.1, deep, 7, q * (HALF + 0.40 + 2.05), y0 + deep / 2, z - 7, "wall", 0, tile=2.0)
        w.box(4.2, 0.24, 0.16, q * (HALF + 0.40 + 2.05), y0 + 0.06, z - 0.12, "white", 0.05)
        # Two or three to a ledge, the tall ones behind; never the same twice in a row.
        for i in range(3):
            name = order[(k * 3 + i * 7 + (0 if q < 0 else 4)) % len(order)]
            big = {"shampoo": 1.0, "pump": 1.0, "beaker": 0.95, "towels": 0.95, "duck": 1.0 + 0.5 * rng.random()}.get(
                name, 1.05
            )
            tall = name in ("shampoo", "pump", "beaker", "towels")
            x = q * (HALF + 0.40 + (0.78 if i == 0 else 2.0 if i == 1 else 3.2) + 0.15 * rng.random())
            y = y0 + (deep - 0.75 if tall else 0.85 + 0.9 * (i == 1)) + 0.15 * rng.random()
            turn = {"towels": math.pi / 2, "boat": -q * 0.9, "brush": 0.5 * q}.get(name, (rng.random() - 0.5) * 0.9)
            thing(name, x, y, z, turn, big)
    # The walls of the room, a round window every ten steps. The sun goes through them.
    w.group = "walls"
    w.box(0.3, LONG + 22, 40, q * 7.4, (LONG + 4) / 2, -8, "wall", 0, tile=2.6)
    for s in range(6, TOP + 6, 10):
        w.group = near(s)
        y, z = at(s)
        turn = (0, -q * math.pi / 2, 0)
        w.lathe([(0, 0.0), (1.05, 0.0)], q * 7.23, y, "glow", z=z + 5.2, steps=28, rot=turn)
        w.lathe(
            [(1.02, 0.0), (1.02, 0.14), (1.10, 0.20), (1.26, 0.18), (1.32, 0.0)],
            q * 7.24,
            y,
            "white",
            z=z + 5.2,
            steps=28,
            rot=turn,
        )

# --- the top ---
w.group = near(TOP)
ty, tz = at(TOP)
BACK = ty + 6.4
w.box(15, 0.3, 14, 0, BACK + 0.15, tz - 2, "wall", 0, tile=2.6)
SUN = tz + 5.4
face = (math.pi / 2, 0, 0)
w.lathe([(0, 0.0), (2.5, 0.0)], 0, BACK - 0.02, "glow", z=SUN, steps=48, rot=face)
w.lathe(
    [(2.46, 0.0), (2.46, 0.16), (2.56, 0.26), (2.84, 0.24), (2.94, 0.0)],
    0,
    BACK - 0.01,
    "white",
    z=SUN,
    steps=48,
    rot=face,
)
for a, b, wide, high in ((0, -2.5, 0.12, 5.0), (-2.5, -0.06, 5.0, 0.12)):
    w.box(wide, 0.1, high, a + (wide / 2 if wide > 1 else 0), BACK - 0.06, SUN + b, "white", 0.02)
# The arch the bell hangs from: BELL is where, client/src/scene.ts has it too.
BELL = (0, ty + 0.95, tz + 4.35)
for q in (-1, 1):
    w.lathe(
        [
            (0, 0),
            (0.42, 0),
            (0.42, 0.14),
            (0.30, 0.24),
            (0.22, 0.40),
            (0.22, 3.55),
            (0.34, 3.66),
            (0.34, 3.80),
            (0, 3.80),
        ],
        q * 2.15,
        BELL[1],
        "white",
        z=tz,
        steps=20,
    )
    for i in range(6):
        w.lathe(
            [(0.215, 0), (0.24, 0.02), (0.24, 0.24), (0.215, 0.26)],
            q * 2.15,
            BELL[1],
            "coral",
            z=tz + 0.62 + i * 0.52,
            steps=20,
        )
    thing("duck", q * 2.15, BELL[1], tz + 3.80, 0.35 * q, 0.72)
w.pipe(
    [
        (-2.15, BELL[1], tz + 3.6),
        (-2.1, BELL[1], tz + 4.5),
        (-1.2, BELL[1], tz + 5.0),
        (0, BELL[1], tz + 5.08),
        (1.2, BELL[1], tz + 5.0),
        (2.1, BELL[1], tz + 4.5),
        (2.15, BELL[1], tz + 3.6),
    ],
    0.15,
    "coral",
    4,
    8,
)
w.pipe([(0, BELL[1], tz + 5.0), (0, BELL[1], tz + 4.36)], 0.06, "gold", 3, 2)
# Shower curtains, drawn back.
for q in (-1, 1):
    K, H = 46, 2
    points, faces = [], []
    for j in range(H):
        for i in range(K):
            x = 2.9 + i / (K - 1) * 3.9
            points.append((q * x, 0.20 * math.sin(i * 1.15) + 0.05 * math.sin(i * 2.7), j * 7.2))
    for i in range(K - 1):
        f = (i, i + 1, i + 1 + K, i + K)
        faces.append(f if q > 0 else f[::-1])
    o = w.raw(points, faces, 0, ty + 4.6, tz + 0.1, "curtain")
    o.data.shade_smooth()
    for li, d in zip(o.data.loops, o.data.uv_layers.active.data):
        i, j = li.vertex_index % K, li.vertex_index // K
        d.uv = (i / 11, j * 2.3)
w.pipe([(-7.2, ty + 4.6, tz + 7.35), (7.2, ty + 4.6, tz + 7.35)], 0.07, "chrome", 3, 2)

# --- light ---
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 5.6, (1, 0.88, 0.70), 0.05
o = bpy.data.objects.new("sun", sun)
o.location = (-4.5, -7, 10)
scene.collection.objects.link(o)
look.aim(o, (0, 0, 0))
sky = scene.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (0.62, 0.80, 1.0, 1)
sky.inputs[1].default_value = 0.95

groups = w.join()
groups["walls"].visible_shadow = False
count = lambda: {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}
print(count(), "triangles", flush=True)


def eye(s, far):
    """Where the game looks from, for somebody on step `s` (client/src/scene.ts); `far` is more on a narrow screen."""
    y, z = at(s)
    return (0, y - 12.0 * far, z + 7.8 * far), (0, y + 2.0, z + 1.4)


if "--look" in sys.argv:
    s = float(sys.argv[-1]) if sys.argv[-1] != "--look" else 4
    look.camera(*eye(s, 1.8), 34)
    scene.cycles.samples = 24
    scene.render.filepath = f"{out}/look.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

EYES = np.array(
    [(x, *eye(s, far)[0][1:]) for s in np.arange(-1, TOP + 2, 1.5) for far in (1.0, 1.9) for x in (-1.5, 1.5)],
    np.float32,
)
tree = everything(groups.values())
for o in groups.values():
    split_unseen(o, EYES, tree, 1.0, 70)
print(count(), "triangles seen", flush=True)
if "--count" in sys.argv:
    from collections import Counter

    c = Counter()
    for o in groups.values():
        for p in o.data.polygons:
            c[o.data.materials[p.material_index].name] += len(p.vertices) - 2
    print(c.most_common())
    sys.exit()
objects = list(groups.values())
bake.lightmap(objects, out, 2048, 72, "light", {k: {"steps": 1.0, "walls": 0.3}.get(k, 0.62) for k in groups}, 80, 1.35)
y, z = at(14)
bake.reflections((0, y - 3, z + 2.2), (0, y + 6, z + 2.2), out)
bake.export(objects, PICTURES, BUMPS, out, "bathroom", {"things": True})
print("baked", os.path.getsize(f"{out}/light.webp") // 1024, os.path.getsize(f"{out}/bathroom.glb") // 1024, "KB")
