"""market.py <out dir> [--look [x y]] [--count]: the Christmas market by night, modelled here, lit by Cycles, and the
light kept in one map (<out dir>/light.webp). Needs things.glb from sheet.py first. `--look 3 -4` renders what somebody
who stands there sees instead (<out dir>/look.png).

Blender axes: x right, y away from the camera, z up; one unit is one unit of the game, where y becomes -z.
Separate meshes: `ground` (the game draws moving shadows on it), `near` (the stalls and what stands on the square),
`far` (houses and woods), `firtree` (the one in the middle: the game fades it when somebody is behind it) and `bulbs`.
"""

import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
sys.path.insert(0, HERE)
import bpy
import numpy as np
from mathutils import Matrix

import bake
import look
from joinery import Workshop
from scenery import everything, load_sheet, place, sheet_material, split_unseen
from surfaces import X, Y, N, blend, image, material, noise, normals
from things import TIERS

out = os.path.abspath(sys.argv[1])
LOOK = "--look" in sys.argv
rng = np.random.default_rng(24)
scene = look.reset(threads=4, samples=32, w=585, h=1266)

# What stands where is the rules' to say: read it from there.
rules = open(os.path.join(HERE, "../../server/src/square.ts")).read()
WIDE, DEEP = (float(re.search(rf"export const {n} = ([\d.]+);", rules)[1]) for n in ("WIDE", "DEEP"))
SOLIDS = [
    (kind, *(float(v) for v in rest.split(",")))
    for kind, rest in re.findall(r"^  (?:round|square)\('(\w+)', ([-\d., ]+)\),$", rules, re.M)
]
assert len(SOLIDS) == 18, "has square.ts changed its looks?"
only = lambda kind: [(s[1], -s[2]) for s in SOLIDS if s[0] == kind]


# --- surfaces ---
def cells(n, seed, wobble=0.34):
    """Tiling cobbles: how far from the edge of a stone, and a number for each."""
    r = np.random.default_rng(seed)
    p = (r.random((n, n, 2)) - 0.5) * 2 * wobble
    tone = r.random((n, n))
    best, second = np.full((N, N), 9.0), np.full((N, N), 9.0)
    which = np.zeros((N, N))
    gx, gy = X * n, Y * n
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            i, j = np.floor(gx).astype(int) + di, np.floor(gy).astype(int) + dj
            q = p[j % n, i % n]
            d = np.hypot(gx - i - 0.5 - q[..., 0], gy - j - 0.5 - q[..., 1])
            closer = d < best
            second = np.where(closer, best, np.minimum(second, d))
            which = np.where(closer, tone[j % n, i % n], which)
            best = np.where(closer, d, best)
    return second - best, which


def draw_cobble():
    edge, tone = cells(8, 5)
    a = blend((0.42, 0.39, 0.42), (0.60, 0.55, 0.54), tone * 0.85 + noise(20, 5, 3) * 0.25)
    # Snow has stayed in the joints.
    k = np.clip((0.15 - edge + (noise(5, 9, 3) - 0.5) * 0.22) / 0.08, 0, 1)
    return blend(a, (0.64, 0.66, 0.74), k * 0.6), np.clip(edge * 3, 0, 1) * 1.5 + noise(30, 5, 3) * 0.15


def draw_snow():
    soft, fine = noise(5, 41, 4), noise(70, 43, 2)
    a = blend((0.84, 0.88, 0.96), (0.95, 0.97, 1.0), soft)
    return blend(a, (1, 1, 1), (fine - 0.72) * 4), soft * 2.0 + fine * 0.25


def draw_planks(dark, light, seed, boards=5):
    row = np.floor(X * boards)
    grain = noise(3, seed, 3)
    rings = np.sin((X * boards * 5 + grain * 4 + np.sin(Y * 2 * np.pi + row * 2.1) * 0.6 + row * 1.7) * 2 * np.pi)
    tone = np.random.default_rng(seed).random(boards)[row.astype(int)]
    gap = np.clip((np.abs((X * boards) % 1 - 0.5) - 0.475) / 0.01, 0, 1)
    a = blend(dark, light, (rings * 0.5 + 0.5) * 0.30 + tone * 0.45 + noise(9, seed + 1, 4) * 0.35)
    return a * (1 - 0.7 * gap[..., None]), rings * 0.15 - gap * 4


cobble, cobble_h = draw_cobble()
snow, snow_h = draw_snow()
planks, planks_h = draw_planks((0.36, 0.19, 0.09), (0.66, 0.41, 0.22), 21)
PICTURES = {"cobble": image("cobble", cobble), "snow": image("snow", snow), "planks": image("planks", planks)}
BUMPS = {
    "cobble": image("cobble-n", normals(cobble_h, 3.0), True),
    "snow": image("snow-n", normals(snow_h, 2.4), True),
    "planks": image("planks-n", normals(planks_h, 1.2), True),
}
ROUGH = {"cobble": 0.55, "snow": 0.8, "planks": 0.65}
M = {k: material(k, rough=ROUGH[k], picture=im, bumps=BUMPS.get(k)) for k, im in PICTURES.items()}
WARM = (1.0, 0.60, 0.22)
M.update(
    things=sheet_material(out, "things", 0.7),
    cream=material("cream", (0.86, 0.80, 0.68), 0.8),
    red=material("red", (0.68, 0.045, 0.035), 0.75),
    green=material("green", (0.03, 0.27, 0.12), 0.75),
    blue=material("blue", (0.05, 0.19, 0.48), 0.75),
    plum=material("plum", (0.30, 0.07, 0.33), 0.75),
    iron=material("iron", (0.035, 0.04, 0.055), 0.4),
    beam=material("beam", (0.10, 0.045, 0.022), 0.7),
    rose=material("rose", (0.52, 0.24, 0.20), 0.85),
    sand=material("sand", (0.66, 0.52, 0.33), 0.85),
    mint=material("mint", (0.28, 0.42, 0.36), 0.85),
    glow=material("glow", WARM, 0.4, 0, 3.0),
    window=material("window", (1.0, 0.52, 0.16), 0.4, 0, 1.3),
    ruby=material("ruby", (1.0, 0.10, 0.06), 0.4, 0, 2.2),
    lime=material("lime", (0.20, 1.0, 0.22), 0.4, 0, 1.6),
    azure=material("azure", (0.16, 0.50, 1.0), 0.4, 0, 2.2),
)


class Builders(Workshop):
    """Edges with a single facet, and only where somebody would notice."""

    def finish(self, o, material, bevel=0.0, tile=1.0, segments=1):
        return super().finish(o, material, bevel if bevel >= 0.03 else 0, tile, segments)


w = Builders(M)
THINGS = load_sheet(f"{out}/things.glb")
thing = lambda name, x, y, z=0.0, turn=0.0, scale=1.0, tall=1.0: place(
    w, THINGS[name], M["things"], x, y, z, turn, scale, tall
)
LAMPS = []


def light(x, y, z, power, color=WARM, size=0.12):
    LAMPS.append((x, y, z, power, color, size))


def put(make, x, y, turn=0.0, scale=1.0):
    """What `make` builds round the origin, standing there instead, its lamps too."""
    before = {g: len(l) for g, l in w.groups.items()}
    lamps = len(LAMPS)
    make()
    m = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4)
    for g, l in w.groups.items():
        for o in l[before.get(g, 0) :]:
            o.data.transform(m)
    for i in range(lamps, len(LAMPS)):
        a = LAMPS[i]
        LAMPS[i] = (*(m @ Matrix.Translation(a[:3])).to_translation(), *a[3:])


def bulb(x, y, z, tone="glow", r=0.055):
    was, w.group = w.group, "bulbs" if w.group != "firtree" else "firtree"
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, z))
    w.finish(bpy.context.object, tone)
    w.group = was


def patch(x, y, rx, ry, z, seed, name="snow"):
    """Snow lying there: a flat mound with a ragged edge."""
    r = np.random.default_rng(seed)
    n = 34
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    k = (
        1
        + 0.13 * np.sin(a * 2 + r.random() * 6)
        + 0.08 * np.sin(a * 3 + r.random() * 6)
        + 0.05 * np.sin(a * 5 + r.random() * 6)
    )
    points, faces = [], []
    for ring_, up in ((1.0, 0.0), (0.86, 0.6), (0.5, 0.95)):
        points += [(rx * q * ring_ * math.cos(t), ry * q * ring_ * math.sin(t), up * z) for t, q in zip(a, k)]
    points.append((0, 0, z))
    for ring_ in range(2):
        for i in range(n):
            j = (i + 1) % n
            faces.append((ring_ * n + i, ring_ * n + j, (ring_ + 1) * n + j, (ring_ + 1) * n + i))
    faces += [(2 * n + i, 2 * n + (i + 1) % n, 3 * n) for i in range(n)]
    o = w.raw(points, faces, x, y, 0.006, name)
    for d in o.data.uv_layers.active.data:
        d.uv = (d.uv[0] / 2.6, d.uv[1] / 2.6)
    o.data.shade_smooth()
    return o


# --- the ground ---
w.group = "ground"
w.box(2 * WIDE, 2 * DEEP, 0.4, 0, 0, -0.4, "cobble", 0, tile=2.9)
for q in (-1, 1):
    w.box(9, 2 * DEEP + 26, 0.4, q * (WIDE + 4.5), 2, -0.395, "snow", 0, tile=4.5)
w.box(2 * WIDE, 9, 0.4, 0, -DEEP - 4.5, -0.395, "snow", 0, tile=4.5)
w.box(2 * WIDE, 16, 0.4, 0, DEEP + 8, -0.395, "snow", 0, tile=4.5)
# It has been swept, but not very well.
for i in range(26):
    t = i / 26
    for q in (-1, 1):
        if i < 13:
            patch(
                q * (WIDE + 0.15), -DEEP + 1 + i * 2.05, 0.75 + 0.5 * rng.random(), 1.25, 0.05, 100 + i + 50 * (q > 0)
            )
for i in range(11):
    patch(-WIDE + 1 + i * 2.0, -DEEP - 0.2, 1.3, 0.7 + 0.45 * rng.random(), 0.05, 200 + i)
    patch(-WIDE + 1 + i * 2.0, DEEP + 0.2, 1.3, 0.8 + 0.3 * rng.random(), 0.05, 220 + i)
for x, y, r in ((0, 0, 2.05), (0, -8.2, 1.35), (7.9, -10.4, 0.95), (-7.9, -10.9, 0.9), (8.3, 10.6, 0.9), (0, 6.6, 1.3)):
    patch(x, y, r, r * (0.55 if y == 6.6 else 0.97), 0.035, int(300 + r * 100 + x))
for x, y in only("lamp"):
    patch(x, y, 0.55, 0.52, 0.04, int(400 + x * 3 + y))


# --- the stalls ---
def stall(cloth, goods, who, seed):
    """Its counter to -y."""

    def make():
        r = np.random.default_rng(seed)
        w.group = "near"
        w.box(3.5, 0.72, 0.90, 0, -0.52, 0, "planks", 0.03, tile=1.1)
        w.box(3.66, 0.90, 0.07, 0, -0.53, 0.90, "beam", 0.02)
        # A cloth over the edge of it, in points.
        for i in range(9):
            x = (i - 4) * 0.40
            pts = [(-0.20, 0), (0.20, 0), (0.0, -0.30)]
            w.slab(pts, 0.02, x, -0.975, 0.90, cloth if i % 2 == 0 else "cream", 0)
        for q in (-1, 1):
            w.box(0.10, 0.10, 2.44, q * 1.70, 0.86, 0, "beam", 0)
            w.box(0.10, 0.10, 2.14, q * 1.70, -0.14, 0, "beam", 0)
        w.box(3.4, 0.06, 1.5, 0, 0.88, 0.0, "planks", 0, tile=1.1)
        # Stripes of canvas, high at the back; snow has settled there.
        y0, z0, y1, z1 = -0.52, 2.14, 1.02, 2.66
        bays = 9
        for i in range(bays):
            a, b = (i / bays - 0.5) * 3.8, ((i + 1) / bays - 0.5) * 3.8
            sag = lambda t: -0.05 * math.sin(t * math.pi)
            pts, faces = [], []
            for j in range(4):
                t = j / 3
                y, z = y0 + (y1 - y0) * t, z0 + (z1 - z0) * t + sag(t)
                pts += [(a, y, z), ((a + b) / 2, y, z + 0.035), (b, y, z)]
            for j in range(3):
                for k in range(2):
                    faces.append((j * 3 + k, j * 3 + k + 1, j * 3 + k + 4, j * 3 + k + 3))
            tone = cloth if i % 2 == 0 else "cream"
            w.raw(pts, faces, 0, 0, 0, tone)
            # Its scallops.
            edge = [(a, y0, z0), ((a + b) / 2, y0 - 0.02, z0 + 0.035), (b, y0, z0)]
            arc = [(b + (a - b) * t, y0 - 0.03, z0 - 0.20 * math.sin(math.pi * t) ** 0.6) for t in (0.2, 0.4, 0.6, 0.8)]
            w.raw(edge + arc, [tuple(range(7))[::-1]], 0, 0, 0, tone)
        for x, y, rx, ry in ((-0.9 + r.normal() * 0.2, 0.62, 0.85, 0.36), (0.85 + r.normal() * 0.2, 0.55, 0.95, 0.42)):
            o = patch(0, 0, rx, ry, 0.11, seed * 7 + int(x > 0))
            o.data.transform(
                Matrix.Translation((x, y, z0 + (z1 - z0) * (y - y0) / (y1 - y0) + 0.0))
                @ Matrix.Rotation(math.atan2(z1 - z0, y1 - y0), 4, "X")
            )
        for i, name in enumerate(goods):
            tall = {
                "baubles": 1.02,
                "skeins": 1.02,
                "hearts": 1.0,
                "mugs": 1.02,
                "pretzels": 0.92,
                "canes": 1.05,
                "houses": 1.02,
            }
            thing(name, (i - (len(goods) - 1) / 2) * 1.08, -0.56, 0.97, (r.random() - 0.5) * 0.16, tall.get(name, 1.0))
        if who:
            thing(who, 0.35 * (r.random() - 0.5), 0.30, 0.12, 0, 1.0)
        for i in range(8):
            t = i / 7
            bulb((t - 0.5) * 3.5, y0 - 0.06, z0 - 0.20 - 0.10 * math.sin(t * 2 * math.pi) ** 2)
        light(-0.8, -0.35, 1.92, 42, WARM, 0.25)
        light(0.8, -0.35, 1.92, 42, WARM, 0.25)

    return make


GOODS = [
    ("red", ("mugs", "hearts", "canes"), None),
    ("blue", ("skeins", "baubles", "skeins"), "knitter"),
    ("green", ("pretzels", "hearts", "mugs"), "baker"),
    ("plum", ("canes", "houses", "baubles"), None),
    ("green", ("baubles", "canes", "skeins"), "knitter"),
    ("red", ("hearts", "pretzels", "houses"), "baker"),
    ("red", ("hearts", "pretzels", "mugs"), "baker"),
    ("blue", ("skeins", "houses", "baubles"), "knitter"),
]
for i, (x, y) in enumerate(only("stall")):
    turn = 0 if abs(y) > 11 else (math.pi / 2 if x < 0 else -math.pi / 2)
    cloth, goods, who = GOODS[i]
    put(stall(cloth, goods, who, 11 + i), x, y, turn)


# --- what else stands on the square ---
def lamp():
    w.group = "near"
    w.lathe(
        [
            (0, 0),
            (0.25, 0),
            (0.25, 0.10),
            (0.18, 0.16),
            (0.14, 0.42),
            (0.085, 0.52),
            (0.060, 0.70),
            (0.050, 2.50),
            (0.095, 2.55),
            (0.095, 2.62),
            (0.05, 2.68),
            (0.05, 2.80),
            (0, 2.80),
        ],
        0,
        0,
        "iron",
        steps=10,
    )
    w.pipe([(-0.34, 0, 2.52), (0.34, 0, 2.52)], 0.022, "iron", 1, 1)
    w.lathe([(0, 2.80), (0.15, 2.80), (0.19, 2.84), (0, 2.86)], 0, 0, "iron", steps=4)
    for a in range(4):
        t = a * math.pi / 2
        w.pipe(
            [(0.17 * math.cos(t), 0.17 * math.sin(t), 2.84), (0.25 * math.cos(t), 0.25 * math.sin(t), 3.28)],
            0.016,
            "iron",
            1,
            1,
        )
    w.lathe([(0, 3.27), (0.31, 3.27), (0.26, 3.33), (0.09, 3.50), (0.05, 3.58), (0, 3.60)], 0, 0, "iron", steps=4)
    w.lathe([(0.27, 3.335), (0.20, 3.415), (0.11, 3.50), (0, 3.52)], 0, 0, "snow", steps=10)
    # A wreath with a bow.
    w.lathe(
        [(0.15, -0.045), (0.20, 0), (0.15, 0.045), (0.10, 0), (0.15, -0.045)],
        0,
        -0.10,
        "green",
        z=2.22,
        steps=14,
        rot=(math.pi / 2, 0, 0),
    )
    w.slab(
        [
            (-0.10, -0.24),
            (-0.02, -0.12),
            (0.02, -0.12),
            (0.10, -0.24),
            (0.06, -0.10),
            (0.10, -0.03),
            (0, -0.07),
            (-0.10, -0.03),
            (-0.06, -0.10),
        ],
        0.02,
        0,
        -0.145,
        2.18,
        "red",
        0,
    )
    w.group = "bulbs"
    w.lathe([(0, 2.87), (0.145, 2.87), (0.215, 3.26), (0, 3.26)], 0, 0, "glow", steps=4)
    light(0, 0, 3.05, 800, WARM, 0.16)


for x, y in only("lamp"):
    put(lamp, x, y)
w.group = "near"
for kind, turn, scale in (("well", 0.0, 1.0), ("snowman", 0.5, 1.0), ("bench", 0.0, 1.0)):
    for x, y in only(kind):
        thing(kind, x, y, 0, turn, scale)
for i, (x, y) in enumerate(only("barrel")):
    thing("barrel", x, y, 0, 0.5 - i, 1.12)
# Out of everybody's way, along the edge.
for x, y, turn in (
    (-10.2, 3.0 - 7.1, 0.5),
    (10.35, 9.4, -0.4),
    (-10.3, 9.6, 0.3),
    (10.3, -9.0, 0.2),
    (1.9, 12.55, 0.1),
    (-1.9, 12.6, -0.2),
):
    thing("presents", x, y, 0, turn, 0.95)

# --- the tree, its lights and its star ---
w.group = "firtree"
thing("tree", 0, 0)
n = 0
for base, wide, high in TIERS[:-1]:
    count = max(4, int(wide * 9))
    for i in range(count):
        a = (i + 0.3) / count * 2 * math.pi + base
        bulb(
            wide * 0.80 * math.sin(a),
            -wide * 0.80 * math.cos(a),
            base + 0.14 * high,
            ("glow", "ruby", "glow", "azure", "glow", "lime")[n % 6],
            0.050,
        )
        n += 1
# Strings of lights, from the tree to the lamps.
w.group = "near"
for x, y in only("lamp"):
    a, b = np.array((0.0, 0.0, 4.05)), np.array((x, y, 3.56))
    line = [a + (b - a) * t - np.array((0, 0, 1.05 * math.sin(math.pi * t) ** 0.9)) for t in np.linspace(0.08, 1, 13)]
    w.pipe([tuple(p) for p in line], 0.012, "iron", 0, 2)
    for i, p in enumerate(line[1:-1]):
        bulb(p[0], p[1], p[2] - 0.07, ("glow", "ruby", "glow", "azure")[i % 4], 0.060)

# --- houses and woods ---


def house(wall, wide, deep, high, seed):
    def make():
        r = np.random.default_rng(seed)
        w.group = "far"
        w.box(wide, deep, high, 0, deep / 2, 0, wall, 0)
        # Timbers.
        for q in (-1, 1):
            w.box(0.16, 0.10, high, q * (wide / 2 - 0.08), -0.02, 0, "beam", 0)
        for z in (0.0, high * 0.5, high - 0.16):
            w.box(wide, 0.10, 0.16, 0, -0.02, z, "beam", 0)
        up = wide * 0.48
        # The gable, and the roof over it with its snow.
        w.slab([(-wide / 2, 0), (wide / 2, 0), (0, up)], deep, 0, deep, high, wall, 0)
        w.slab([(-0.08, 0), (0.08, 0), (0.08, up - 0.1), (-0.08, up - 0.1)], 0.06, 0, -0.01, high, "beam", 0)
        for q in (-1, 1):
            o, t = 0.38, 0.17
            pts = [
                (q * (wide / 2 + o), -up * 2 * o / wide),
                (0, up),
                (0, up + t * 1.3),
                (q * (wide / 2 + o), -up * 2 * o / wide + t),
            ]
            w.slab(pts if q < 0 else pts[::-1], deep + 0.7, 0, deep + 0.35, high, "beam", 0)
            s = 0.22
            pts = [
                (q * (wide / 2 + o - 0.08), -up * 2 * o / wide + t),
                (0, up + t * 1.3),
                (0, up + t * 1.3 + s),
                (q * (wide / 2 + o - 0.02), -up * 2 * o / wide + t + s * 0.7),
            ]
            w.slab(pts if q < 0 else pts[::-1], deep + 0.62, 0, deep + 0.31, high, "snow", 0.05, tile=3)
        cx = wide * 0.22
        w.box(0.62, 0.62, 1.5, cx, deep * 0.5, high + up * 0.42, "rose", 0)
        w.box(0.72, 0.72, 0.20, cx, deep * 0.5, high + up * 0.42 + 1.5, "snow", 0.06)
        for z in (high * 0.16, high * 0.60):
            for x in np.linspace(-wide / 2 + 0.85, wide / 2 - 0.85, max(2, int(wide // 1.5))):
                if z < high * 0.3 and abs(x) < 0.75:
                    continue
                lit = r.random() < 0.8
                ww, hh = 0.66, high * 0.24
                w.box(ww, 0.06, hh, x, -0.05, z, "window" if lit else "iron", 0)
                w.box(ww + 0.18, 0.10, 0.09, x, -0.08, z - 0.09, "cream", 0)
                w.box(ww + 0.14, 0.14, 0.07, x, -0.09, z - 0.01, "snow", 0)
                w.box(0.06, 0.05, hh, x, -0.09, z, "cream", 0)
                w.box(ww, 0.05, 0.06, x, -0.09, z + hh / 2, "cream", 0)
        w.box(0.95, 0.10, high * 0.36, 0, -0.04, 0, "green" if seed % 2 else "red", 0)
        w.box(1.25, 0.5, 0.10, 0, -0.25, high * 0.37, "snow", 0.03)
        bulb(0, -0.14, high * 0.44, "glow", 0.09)
        w.lathe(
            [(0.15, 0), (0.24, 0.07), (0.15, 0.14), (0.09, 0.07), (0.15, 0)],
            0,
            -0.10,
            "green",
            z=high * 0.26,
            steps=12,
            rot=(math.pi / 2, 0, 0),
        )
        light(0, -0.9, high * 0.42, 110, WARM, 0.2)

    return make


for x, y, turn, wall, wide, deep, high, seed in (
    (-10.6, 16.4, 0.10, "rose", 5.0, 4, 3.9, 1),
    (-4.6, 16.9, 0.02, "sand", 5.6, 4, 4.5, 2),
    (1.6, 17.2, -0.02, "mint", 4.9, 4, 3.8, 3),
    (7.4, 16.7, -0.06, "sand", 5.2, 4, 4.3, 4),
    (13.2, 15.6, -0.20, "rose", 4.8, 4, 3.8, 5),
    (-15.2, 8.6, math.pi / 2 - 0.1, "mint", 4.8, 4, 3.6, 6),
    (15.2, 7.0, -math.pi / 2 + 0.1, "sand", 5.0, 4, 3.6, 7),
):
    put(house(wall, wide, deep, high, seed), x, y, turn)
w.group = "far"
for x, y in [(q * (13.4 + 3.2 * rng.random()), -13 + i * 2.5 + rng.random()) for i in range(7) for q in (-1, 1)]:
    thing("fir", x, y, -0.05, rng.random() * 6.28, 1.5 + 0.9 * rng.random())
for x, y, s in (
    (-7.4, 15.9, 1.2),
    (4.7, 16.2, 1.3),
    (-1.5, 16.0, 1.1),
    (10.2, 15.5, 1.3),
    (-13.4, 13.2, 1.5),
    (13.0, 12.2, 1.3),
):
    thing("fir", x, y, -0.05, rng.random() * 6.28, s)
for i in range(9):
    patch(-WIDE + 1.2 + i * 2.5, -DEEP - 2.6 - 0.5 * (i % 2), 1.9, 1.1, 0.45, 500 + i).name = "bank"

# --- light ---
MOON = (-5.0, 3.0, 9.0)
moon = bpy.data.lights.new("moon", "SUN")
moon.energy, moon.color, moon.angle = 0.95, (0.50, 0.66, 1.0), 0.04
o = bpy.data.objects.new("moon", moon)
o.location = MOON
scene.collection.objects.link(o)
look.aim(o, (0, 0, 0))
for x, y, z, power, color, size in LAMPS:
    d = bpy.data.lights.new("lamp", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, color, size
    o = bpy.data.objects.new("lamp", d)
    o.location = (x, y, z)
    scene.collection.objects.link(o)
d = bpy.data.lights.new("star", "POINT")
d.energy, d.color, d.shadow_soft_size = 420, (1.0, 0.72, 0.36), 0.3
o = bpy.data.objects.new("star", d)
o.location = (0, -0.2, 4.95)
scene.collection.objects.link(o)
sky = scene.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (0.15, 0.24, 0.62, 1)
sky.inputs[1].default_value = 0.62

groups = w.join()
# What glows is lit by lamps of its own here: a hundred little ones would only make noise.
groups["bulbs"].visible_shadow = False
groups["bulbs"].visible_diffuse = False
count = lambda: {k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}
print(count(), "triangles", flush=True)

# As in client/src/scene.ts.
TILT = math.radians(54)


def eye(x, y, far):
    """Where the game looks from, for somebody who stands there; `far` is more on a narrow screen."""
    fx, fy = x * 0.72, y * 0.88
    return (fx, fy - math.cos(TILT) * far, math.sin(TILT) * far), (fx, fy, 0)


if LOOK:
    rest = [float(a) for a in sys.argv[sys.argv.index("--look") + 1 :][:2]] or [0, -3]
    look.camera(*eye(*rest, 40), 30)
    scene.cycles.samples = 24
    scene.render.resolution_percentage = 70
    scene.view_settings.view_transform = "Standard"
    scene.render.filepath = f"{out}/look.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

EYES = np.array(
    [eye(x, y, far)[0] for x in (-10.5, -5, 0, 5, 10.5) for y in np.linspace(-12.5, 12.5, 7) for far in (22, 42)],
    np.float32,
)
tree = everything(groups.values())
for name, o in groups.items():
    if name != "ground":
        split_unseen(o, EYES, tree, 1.0, 70)
print(count(), "triangles seen", flush=True)
if "--count" in sys.argv:
    sys.exit()
objects = list(groups.values())
bake.lightmap(
    objects,
    out,
    2048,
    64,
    "light",
    {k: {"ground": 1.2, "far": 0.42, "bulbs": 0.05, "firtree": 1.5}.get(k, 0.72) for k in groups},
    82,
    1.3,
)
bake.reflections((0, -5.0, 2.0), (0, 6, 2.0), out)
bake.export(objects, PICTURES, BUMPS, out, "market", {"things": True})
print("baked", os.path.getsize(f"{out}/light.webp") // 1024, os.path.getsize(f"{out}/market.glb") // 1024, "KB")
