"""room.py <out dir> [--look]: the lift lobby. Modelled here, lit by Cycles, and the light kept in one map, so at run
time it is a handful of draws without a single light. `--look` renders a picture instead (out/look.png).

Blender axes: x right, y into the wall, z up; one unit is about half a grown-up. In the game y becomes -z.

Separate meshes, so the game can move them: `room` (everything that stays), `car` (the cabin, its origin at the middle
of the doorstep), `strand` and `fray` (one of the cable's five strands, whole and parted; its origin where it leaves the
car) and `needle` (the dial's, pointing along +x from its pivot).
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

# The doorway and the cabin; client/src/scene.ts has the same numbers.
DOOR = 4.2
CABIN = 4.4
LINTEL = 6.4
AXIS = 1.4
WALL_W, WALL_H = 17, 13

scene = look.reset(samples=48, w=780, h=1560)


# --- surfaces ---


def veins(seed, cells):
    return np.clip(1 - np.abs(noise(cells, seed) - 0.5 + 0.12 * (noise(9, seed + 3) - 0.5)) * 26, 0, 1) ** 2


def draw_marble():
    odd = ((X * 2).astype(int) + (Y * 2).astype(int)) % 2
    white = blend((0.90, 0.87, 0.82), (0.62, 0.58, 0.55), veins(1, 3) * 0.8 + (noise(5, 7) - 0.4) * 0.35)
    black = blend((0.055, 0.06, 0.065), (0.55, 0.47, 0.32), veins(5, 3) * 0.7)
    joint = np.maximum(np.abs((X * 2) % 1 - 0.5), np.abs((Y * 2) % 1 - 0.5))
    return blend(np.where(odd[..., None] == 1, black, white), (0.23, 0.19, 0.15), (joint - 0.489) / 0.006)


def draw_paper():
    """Art-deco fans, gold on green."""
    u, v = (X * 2) % 1 - 0.5, (Y * 2 + (X * 2).astype(int) * 0.5) % 1 - 0.5
    d = np.hypot(np.abs(u), v + 0.30)
    fan = np.zeros((N, N))
    for r in (0.44, 0.36, 0.28, 0.20, 0.12):
        fan = np.maximum(fan, np.clip(1 - np.abs(d - r * 1.55) / 0.008, 0, 1) * (v > -0.30) * (d < 0.70))
    a = np.arctan2(u, v + 0.3)
    ribs = np.clip(1 - np.abs(((a * 9 / np.pi) % 1) - 0.5) * 24 * d * 1.2, 0, 1)
    fan = np.maximum(fan, ribs * (d < 0.62) * (v > -0.30) * (d > 0.18))
    weave = noise(64, 11, 2)
    ground = blend((0.022, 0.155, 0.135), (0.03, 0.20, 0.17), noise(4, 3)) * (0.86 + 0.28 * weave)[..., None]
    return blend(ground, (0.72, 0.50, 0.20), 0.85 * fan), fan * 0.5 + weave * 0.35


def draw_wood():
    grain = noise(3, 21, 3)
    rings = (np.sin((X * 9 + grain * 5 + 0.25 * np.sin(Y * 2 * np.pi)) * 2 * np.pi) * 0.5 + 0.5) * 0.5
    rings = rings + noise(6, 22, 5) * 0.5
    fibre = np.random.default_rng(9).random((8, N)).repeat(N // 8, 0)
    fibre = (fibre + np.roll(fibre, 1, 1) + np.roll(fibre, 2, 1)) / 3
    return blend((0.115, 0.035, 0.014), (0.34, 0.125, 0.045), rings * 0.75 + fibre * 0.3), rings * 0.4 + fibre * 0.25


def draw_leather():
    """Buttoned diamonds."""
    seam = np.minimum(np.abs(((X * 4 + Y * 4) % 1) - 0.5), np.abs(((X * 4 - Y * 4) % 1) - 0.5))
    puff = 1 - np.clip(1 - seam * 3.2, 0, 1) ** 2.2
    return blend((0.17, 0.012, 0.016), (0.52, 0.045, 0.05), puff * 0.85 + noise(40, 31, 2) * 0.2), puff * 7


def draw_brick():
    row = (Y * 8).astype(int)
    bx = np.abs(((X * 4 + (row % 2) * 0.5) % 1) - 0.5)
    by = np.abs(((Y * 8) % 1) - 0.5)
    mortar = np.clip(np.maximum((bx - 0.46) / 0.04, (by - 0.42) / 0.08), 0, 1)
    clay = noise(30, 51, 3)
    return blend((0.20, 0.125, 0.10), (0.36, 0.19, 0.14), clay) * (1 - 0.6 * mortar[..., None]), (1 - mortar) * 2 + clay


def draw_poster():
    """A skyline at dusk under a fan of rays."""
    up = Y
    a = np.arctan2(X - 0.5, up - 0.18)
    rays = (np.sin(a * 22) > 0) * np.clip(1.2 - up, 0, 1)
    sky = blend(blend((0.95, 0.62, 0.30), (0.10, 0.25, 0.32), up * 1.25), (1.0, 0.84, 0.55), rays * 0.35)
    rng = np.random.default_rng(12)
    for depth, tone in ((0.62, (0.16, 0.30, 0.34)), (0.42, (0.07, 0.15, 0.20))):
        x = 0.06
        while x < 0.92:
            w = 0.07 + rng.random() * 0.07
            h = depth * (0.55 + 0.6 * rng.random())
            for step in range(3):
                inside = (np.abs(X - x - w / 2) < w / 2 * (1 - 0.28 * step)) * (up < h + 0.045 * step)
                sky = blend(sky, tone, inside)
            lit = (((X * 90).astype(int) % 3 == 0) & ((up * 60).astype(int) % 3 == 0)) * (np.abs(X - x - w / 2) < w * 0.36)
            sky = blend(sky, (0.98, 0.80, 0.42), lit * (up < h - 0.03) * (rng.random((N, N)) > 0.02) * 0.8)
            x += w * 0.92
    edge = np.maximum(np.abs(X - 0.5), np.abs(up - 0.5))
    return blend(sky, (0.93, 0.87, 0.74), (edge - 0.465) / 0.004)


paper, paper_h = draw_paper()
wood, wood_h = draw_wood()
leather, leather_h = draw_leather()
brick, brick_h = draw_brick()
pile = noise(96, 41, 2)
PICTURES = {
    "marble": image("marble", draw_marble()),
    "paper": image("paper", paper),
    "wood": image("wood", wood),
    "leather": image("leather", leather),
    "carpet": image("carpet", blend((0.24, 0.008, 0.02), (0.55, 0.03, 0.055), pile)),
    "brick": image("brick", brick),
    "poster": image("poster", draw_poster()),
}
BUMPS = {
    "paper": image("paper-n", normals(paper_h, 1.6), True),
    "wood": image("wood-n", normals(wood_h, 1.2), True),
    "leather": image("leather-n", normals(leather_h, 3.2), True),
    "carpet": image("carpet-n", normals(pile, 3.0), True),
    "brick": image("brick-n", normals(brick_h, 2.2), True),
}
ROUGH = {"marble": 0.12, "paper": 0.62, "wood": 0.28, "leather": 0.42, "carpet": 0.95, "brick": 0.9, "poster": 0.35}
M = {k: material(k, rough=ROUGH[k], picture=im, bumps=BUMPS.get(k)) for k, im in PICTURES.items()}
M.update(
    brass=material("brass", (0.92, 0.60, 0.22), 0.22, 1),
    leaf=material("leaf", (0.045, 0.19, 0.05), 0.38),
    soil=material("soil", (0.05, 0.03, 0.02), 0.9),
    steel=material("steel", (0.55, 0.56, 0.60), 0.32, 1),
    ink=material("ink", (0.035, 0.022, 0.028), 0.4),
    velvet=material("velvet", (0.42, 0.012, 0.03), 0.9),
    glow=material("glow", (1, 0.80, 0.50), 0.4, 0, 7),
    green=material("green", (0.03, 0.33, 0.10), 0.35),
    amber=material("amber", (0.95, 0.42, 0.02), 0.35),
    red=material("red", (0.72, 0.02, 0.015), 0.35),
    ivory=material("ivory", (0.86, 0.80, 0.66), 0.35),
)

# --- the lobby ---
w = Workshop(M)
SIDE = (WALL_W - DOOR) / 2 - 0.25
CENTRE = DOOR / 2 + 0.25 + SIDE / 2
w.box(WALL_W, 13, 0.2, 0, -6.3, -0.2, "marble", 0, tile=2.4)
w.box(DOOR + 0.5, 0.3, WALL_H - LINTEL - 0.4, 0, 0.15, LINTEL + 0.4, "paper", 0, tile=1.5)
for q in (-1, 1):
    # Wall, wainscot, panels.
    w.box(SIDE, 0.3, WALL_H, q * CENTRE, 0.15, 0, "paper", 0, tile=1.5)
    c, span = q * (CENTRE + 0.12), SIDE - 0.24
    w.box(span, 0.14, 1.25, c, -0.05, 0, "wood", 0.02)
    w.box(span, 0.24, 0.11, c, -0.08, 1.25, "wood", 0.035)
    w.box(span, 0.22, 0.22, c, -0.08, 0, "wood", 0.05)
    w.box(span, 0.06, 0.03, c, -0.2, 1.36, "brass", 0.01)
    for i in range(4):
        x = q * (3.35 + i * 1.35)
        for a, b, wide, high in ((0, 0, 1.0, 0.06), (0, 0.74, 1.0, 0.06), (-0.5, 0, 0.06, 0.8), (0.5, 0, 0.06, 0.8)):
            w.box(wide, 0.05, high, x + a, -0.13, 0.32 + b, "wood", 0.018)
        w.box(0.8, 0.07, 0.56, x, -0.11, 0.43, "wood", 0.05)
    # Pillars.
    p = q * (DOOR / 2 + 0.32)
    w.box(0.55, 0.5, LINTEL + 0.1, p, -0.02, 0, "wood", 0.05, tile=1.4)
    w.box(0.7, 0.66, 0.55, p, -0.05, 0, "brass", 0.06)
    w.box(0.66, 0.62, 0.3, p, -0.05, LINTEL - 0.25, "brass", 0.06)
    for d in (-0.14, 0, 0.14):
        w.box(0.045, 0.05, LINTEL - 1.1, p + d, -0.29, 0.7, "brass", 0.015)
    # Palms.
    px, py = q * 4.75, -1.25
    pot = [(0, 0), (0.62, 0), (0.66, 0.06), (0.56, 0.14), (0.5, 0.3), (0.66, 0.85), (0.78, 1.02), (0.8, 1.1)]
    w.lathe(pot + [(0.72, 1.12), (0.68, 1.0), (0, 0.98)], px, py, "brass")
    w.lathe([(0, 1.01), (0.67, 1.02)], px, py, "soil")
    rng = np.random.default_rng(5 + q)
    for i in range(26):
        a = i * 2.4 + rng.random()
        long, high = 1.05 + rng.random() * 0.7, 1.2 + rng.random() * 1.2
        half = 0.15 + rng.random() * 0.05
        ca, sa, K = math.cos(a), math.sin(a), 8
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
    # Ropes along the carpet.
    post = [(0, 0), (0.34, 0), (0.35, 0.05), (0.28, 0.09), (0.06, 0.14), (0.05, 1.2), (0.11, 1.26), (0.11, 1.32)]
    for y in (-2.3, -4.9):
        w.lathe(post + [(0.05, 1.36), (0.13, 1.46), (0.13, 1.56), (0, 1.66)], q * 3.05, y, "brass")
    rope = [(3.05, -2.3, 1.28), (3.1, -2.9, 0.82), (3.1, -3.6, 0.68), (3.1, -4.3, 0.82), (3.05, -4.9, 1.28)]
    w.pipe([(q * x, y, z) for x, y, z in rope], 0.075, "velvet")
    # Wall lamps.
    lx = q * 4.9
    shade = [(0, 0), (0.09, 0.02), (0.14, 0.3), (0.34, 0.95), (0.36, 1.0), (0.33, 1.0), (0.12, 0.33), (0, 0.3)]
    w.lathe(shade, lx, -0.42, "glow", z=4.9)
    w.lathe([(0, -0.35), (0.05, -0.28), (0.06, 0), (0.2, 0.22), (0.17, 0.27), (0, 0.22)], lx, -0.42, "brass", z=4.9)
    w.box(0.3, 0.12, 0.75, lx, -0.1, 4.65, "brass", 0.05)
    w.pipe([(lx, -0.12, 4.8), (lx, -0.36, 4.6), (lx, -0.42, 4.85)], 0.035, "brass")
    # Posters.
    for a, b, wide, high in ((0, 2.05, 1.7, 0.1), (0, 4.0, 1.7, 0.1), (-0.8, 2.05, 0.1, 2.05), (0.8, 2.05, 0.1, 2.05)):
        w.box(wide, 0.1, high, q * 6.9 + a, -0.06, b, "brass", 0.03)
    o = w.box(1.5, 0.05, 1.9, q * 6.9, -0.03, 2.1, "poster", 0.0)
    for li, loop in enumerate(o.data.loops):
        v = o.data.vertices[loop.vertex_index].co
        o.data.uv_layers.active.data[li].uv = ((v.x - q * 6.9) / 1.5 + 0.5, (v.z - 2.1) / 1.9)
# The call buttons.
w.box(0.34, 0.07, 0.62, 2.98, -0.03, 2.15, "brass", 0.05)
for z, m in ((2.6, "green"), (2.32, "ivory")):
    w.lathe([(0, 0.07), (0.07, 0.065), (0.085, 0.02), (0.085, 0)], 2.98, -0.06, m, z=z, steps=18, rot=(math.pi / 2, 0, 0))
# Over the door: beam, dial, rays.
w.box(DOOR + 1.35, 0.62, 0.75, 0, -0.05, LINTEL, "wood", 0.06, tile=1.4)
w.box(DOOR + 1.6, 0.78, 0.16, 0, -0.08, LINTEL + 0.72, "brass", 0.05)
w.box(DOOR + 1.5, 0.72, 0.1, 0, -0.07, LINTEL - 0.04, "brass", 0.035)
DIAL = LINTEL + 0.9
w.slab(arc(1.62, 0, math.pi, 40), 0.3, 0, -0.05, DIAL, "brass", 0.05)
w.slab(arc(1.42, 0, math.pi, 40), 0.06, 0, -0.34, DIAL + 0.03, "ivory", 0.01)
# The dial goes from empty (left) to 1.18 × the rated load; amber where strands start to go, red where it may snap.
for a0, a1, m in ((1.72, 3.08, "green"), (0.84, 1.69, "amber"), (0.06, 0.81, "red")):
    w.slab(arc(1.3, a0, a1, 18) + arc(0.84, a1, a0, 18), 0.03, 0, -0.39, DIAL + 0.05, m, 0.008)
for i, a in enumerate(np.linspace(0.12, math.pi - 0.12, 13)):
    r = 2.35 if i % 2 else 2.75
    ends = [(k * math.cos(a), -0.12, DIAL + k * math.sin(a)) for k in (1.7, r)]
    w.pipe(ends, 0.045, "brass", 2)
# The shaft.
w.box(DOOR + 0.8, 0.3, 16, 0, 3.1, -1, "brick", 0, tile=1.6)
for q in (-1, 1):
    w.box(0.3, 2.9, 16, q * (DOOR / 2 + 0.25), 1.66, -1, "brick", 0, tile=1.6)
    w.box(0.09, 0.12, 16, q * (DOOR / 2 - 0.02), 2.2, -1, "steel", 0.02)
# The carpet.
w.box(3.4, 3.9, 0.035, 0, -2.15, 0, "carpet", 0.012, tile=1.0)
for q in (-1, 1):
    w.box(0.09, 3.9, 0.042, q * 1.52, -2.15, 0, "ivory", 0.01, tile=1)

# --- what moves ---
w.group = "car"
w.box(DOOR - 0.06, 2.7, 0.2, 0, 1.62, -0.2, "wood", 0.02, tile=1.2)
w.box(DOOR - 0.06, 0.12, CABIN, 0, 2.88, 0, "leather", 0, tile=1.6)
w.box(DOOR - 0.06, 2.7, 0.16, 0, 1.62, CABIN, "wood", 0.03, tile=1.2)
w.box(DOOR - 0.3, 0.1, 0.1, 0, 2.72, 1.5, "brass", 0.04)
w.box(DOOR - 0.12, 0.12, 0.22, 0, 0.34, CABIN - 0.2, "brass", 0.04)
w.box(DOOR - 0.12, 0.1, 0.06, 0, 0.30, 0, "brass", 0.02)
for q in (-1, 1):
    w.box(0.12, 2.6, CABIN, q * (DOOR / 2 - 0.09), 1.6, 0, "leather", 0, tile=1.6)
    w.box(0.1, 0.1, CABIN, q * (DOOR / 2 - 0.13), 0.36, 0, "brass", 0.03)
for x in (-1.1, 0, 1.1):
    w.lathe([(0, 0), (0.24, 0), (0.24, -0.05), (0, -0.06)], x, AXIS, "glow", z=CABIN - 0.01, steps=24)
w.box(DOOR - 0.5, 0.34, 0.2, 0, AXIS, CABIN + 0.16, "steel", 0.04)
hub = [(0.42, 0), (0.46, 0.06), (0.46, 0.20), (0.30, 0.34), (0.22, 0.42), (0.22, 0.50), (0, 0.50)]
w.lathe(hub, 0, AXIS, "brass", z=CABIN + 0.36)

# One strand of a five-strand rope; the game places it five times round the axis.
helix = lambda z, r=0.105, lead=1.35: (r * math.cos(z * 2 * math.pi / lead), r * math.sin(z * 2 * math.pi / lead), z)
w.group = "strand"
w.pipe([helix(z) for z in np.arange(-0.15, 10, 0.17)], 0.082, "steel", 2, 2)
w.group = "fray"
low = [helix(z) for z in np.arange(-0.15, 0.40, 0.15)]
w.pipe(low + [(0.26, 0.02, 0.62), (0.42, -0.05, 0.70), (0.52, -0.10, 0.60)], 0.078, "steel", 2, 3)
high = [helix(z) for z in np.arange(10, 1.55, -0.17)]
w.pipe(high + [(0.25, 0.05, 1.42), (0.38, 0.10, 1.30), (0.42, 0.10, 1.12)], 0.078, "steel", 2, 3)
w.group = "needle"
w.slab([(-0.28, -0.07), (0.9, -0.045), (1.14, 0), (0.9, 0.045), (-0.28, 0.07)], 0.05, 0, 0.0, 0, "ink", 0.012)
w.lathe([(0, 0.16), (0.10, 0.14), (0.15, 0.07), (0.15, 0)], 0, -0.02, "brass", steps=24, rot=(math.pi / 2, 0, 0))
# The needle and the cable are lit where they hang, not where they were made.
PLACES = {"needle": (0, -0.44, DIAL + 0.05), "strand": (0, AXIS, CABIN + 0.80), "fray": (0, AXIS, CABIN + 0.80)}

# --- light: the lamps, and big soft windows behind whoever looks ---
look.area((0, -11, 10), (0, 0, 3), 1500, 5, (1, 0.90, 0.76))
look.area((-7, -7, 7), (1, 0, 2), 420, 3, (0.72, 0.84, 1))
scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0.12


def bulb(x, y, z, power, size=0.12, color=(1, 0.72, 0.42)):
    d = bpy.data.lights.new("bulb", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, color, size
    o = bpy.data.objects.new("bulb", d)
    o.location = (x, y, z)
    scene.collection.objects.link(o)


for q in (-1, 1):
    bulb(q * 4.9, -0.45, 6.05, 190)
for x in (-1.1, 1.1):
    bulb(x, 1.3, CABIN - 0.35, 150, 0.2)
bulb(1.3, 0.9, CABIN + 1.5, 60, 0.3, (1, 0.80, 0.58))

groups = w.join()
for name, at in PLACES.items():
    groups[name].location = at
print({k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}, "triangles", flush=True)
if "--look" in sys.argv:
    look.camera((0.4, -26, 5.3), (0, 0, 4.6), 32)
    scene.render.resolution_percentage = 60
    scene.render.filepath = f"{out}/look.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

objects = list(groups.values())
bake.lightmap(objects, out)
groups["fray"].hide_render = True
bake.reflections((0, -5.0, 2.6), (0, 0, 2.6), out)
groups["fray"].hide_render = False
for name in PLACES:
    groups[name].location = (0, 0, 0)
bake.export(objects, PICTURES, BUMPS, out, "room")
print("baked", {f: os.path.getsize(f"{out}/{f}") // 1024 for f in sorted(os.listdir(out)) if "-color" not in f})
