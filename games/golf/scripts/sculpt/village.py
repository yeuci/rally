"""village.py <out dir> <hole> [--look]: one hole and the village round it, modelled here out of the numbers the rules
use (<out dir>/holes.json, written by scripts/holes.ts), lit by Cycles, and the light kept in one map. `--look` renders
a picture from the player's side instead (<out dir>/look-<hole>.png). `village.py <out dir> shared` writes what all
holes have in common: the tiling pictures and what shiny things mirror.

Blender axes: x right, y away from whoever plays, z up. In the game y becomes -z.
Separate meshes: `green` (the grass that is played on: the game draws moving shadows on it), `near` and `far` (the
village), `post0` … (what stands on the grass, its origin on the ground so that it can wobble) and `fan` (the windmill's
sails, their origin on the axle).
"""

import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import bpy
import bmesh
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

import bake
import look
from joinery import Workshop
from surfaces import X, Y, N, blend, image, material, noise, normals

out = os.path.abspath(sys.argv[1])
what = sys.argv[2]
LOOK = "--look" in sys.argv
with open(f"{out}/holes.json") as f:
    book = json.load(f)
hole = next(h for h in book["holes"] if h["key"] == (what if what != "shared" else "market"))
KERB = book["kerb"]
GROUND = -0.35
# Always the same village for the same hole.
rng = np.random.default_rng(100 + hole["id"])

scene = look.reset(threads=4, samples=32, w=585, h=1266)


# --- surfaces ---
def draw_turf():
    """Mown twice, crosswise: squares, light and dark."""
    half = lambda v: np.clip((np.abs((v * 2) % 1 - 0.5) - 0.25) / 0.012 + 0.5, 0, 1)
    band = half(Y) * 0.62 + half(X) * 0.38
    fine = noise(70, 3, 3)
    a = blend((0.262, 0.530, 0.215), (0.350, 0.610, 0.262), band)
    a = blend(a, (0.44, 0.68, 0.30), (fine - 0.5) * 1.3)
    return blend(a, (0.19, 0.43, 0.17), (noise(60, 8, 3) - 0.52) * 1.5), fine


def draw_meadow():
    fine = noise(44, 13, 4)
    a = blend((0.36, 0.60, 0.20), (0.56, 0.72, 0.26), noise(3, 11, 4) * 1.5 - 0.25)
    a = blend(a, (0.27, 0.50, 0.16), (fine - 0.48) * 2.2)
    dots = noise(90, 17, 1)
    return blend(a, (0.88, 0.86, 0.50), (dots - 0.93) * 14), fine


def cells(n, seed, wobble=0.32):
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


def draw_stones(n, seed, dark, light, gap):
    edge, tone = cells(n, seed)
    a = blend(dark, light, tone * 0.8 + noise(20, seed, 3) * 0.3)
    k = np.clip((0.13 - edge) / 0.08, 0, 1)
    return blend(a, gap, k), np.clip(edge * 3, 0, 1) * 1.6 + noise(30, seed, 3) * 0.15


def draw_tiles(dark, light, seed):
    """Roof tiles in rows, round at the bottom."""
    rows, cols = 6, 6
    v = Y * rows
    j = np.floor(v)
    u = X * cols + 0.5 * (j % 2)
    i = np.floor(u) % cols
    fu, fv = u % 1 - 0.5, v % 1
    tone = np.random.default_rng(seed).random((rows, cols))[j.astype(int) % rows, i.astype(int)]
    low = 0.30 - 0.22 * np.sqrt(np.clip(1 - (fu / 0.5) ** 2, 0, 1))
    gone = np.clip((low - fv) / 0.03, 0, 1)
    side = np.clip((np.abs(fu) - 0.465) / 0.02, 0, 1) * (fv > low)
    a = blend(dark, light, tone * 0.9 + noise(24, seed, 3) * 0.25)
    shade = np.clip(1 - 0.62 * gone - 0.45 * side, 0, 1) * (0.86 + 0.14 * fv)
    return a * shade[..., None], (1 - fv) * 0.9 * (1 - gone) + 0.18 * (1 - (2 * fu) ** 2) - side * 0.3


def draw_planks(dark, light, seed, boards=5):
    row = np.floor(X * boards)
    grain = noise(3, seed, 3)
    rings = (
        np.sin((X * boards * 5 + grain * 4 + np.sin(Y * 2 * np.pi + row * 2.1) * 0.6 + row * 1.7) * 2 * np.pi) * 0.5
        + 0.5
    )
    tone = np.random.default_rng(seed).random(boards)[row.astype(int)]
    gap = np.clip((np.abs((X * boards) % 1 - 0.5) - 0.478) / 0.01, 0, 1)
    a = blend(dark, light, rings * 0.30 + tone * 0.45 + noise(9, seed + 1, 4) * 0.35)
    return a * (1 - 0.7 * gap[..., None]), rings * 0.3 - gap * 4


turf, turf_h = draw_turf()
meadow, meadow_h = draw_meadow()
cobble, cobble_h = draw_stones(7, 5, (0.56, 0.50, 0.43), (0.80, 0.74, 0.64), (0.42, 0.40, 0.28))
wall, wall_h = draw_stones(5, 9, (0.60, 0.58, 0.55), (0.84, 0.81, 0.75), (0.45, 0.42, 0.38))
clay_, clay_h = draw_tiles((0.62, 0.25, 0.14), (0.86, 0.42, 0.24), 2)
slate, slate_h = draw_tiles((0.22, 0.34, 0.46), (0.40, 0.54, 0.66), 6)
oak, oak_h = draw_planks((0.52, 0.33, 0.18), (0.80, 0.58, 0.35), 21)
sand = noise(6, 31, 5)
grit = noise(120, 33, 2)
PICTURES = {
    "turf": image("turf", turf),
    "meadow": image("meadow", meadow),
    "cobble": image("cobble", cobble),
    "wall": image("wall", wall),
    "clay": image("clay", clay_),
    "slate": image("slate", slate),
    "oak": image("oak", oak),
    "sand": image(
        "sand", blend(blend((0.84, 0.72, 0.50), (0.94, 0.85, 0.65), sand), (0.72, 0.58, 0.38), (grit - 0.6) * 2)
    ),
}
BUMPS = {
    "turf": image("turf-n", normals(turf_h, 3.0), True),
    "meadow": image("meadow-n", normals(meadow_h, 5.0), True),
    "cobble": image("cobble-n", normals(cobble_h, 3.0), True),
    "wall": image("wall-n", normals(wall_h, 3.0), True),
    "clay": image("clay-n", normals(clay_h, 5.0), True),
    "slate": image("slate-n", normals(slate_h, 5.0), True),
    "oak": image("oak-n", normals(oak_h, 1.2), True),
}
ROUGH = {"turf": 0.9, "meadow": 0.95, "cobble": 0.8, "wall": 0.85, "clay": 0.6, "slate": 0.5, "oak": 0.6, "sand": 0.95}
M = {k: material(k, rough=ROUGH[k], picture=im, bumps=BUMPS.get(k)) for k, im in PICTURES.items()}


def sheet_material():
    load = lambda kind, data: bpy.data.images.load(f"{out}/props-{kind}.webp")
    color, bumps = load("color", False), load("normal", True)
    bumps.colorspace_settings.name = "Non-Color"
    return material("props", rough=0.8, picture=color, bumps=bumps)


M.update(
    props=sheet_material(),
    cream=material("cream", (0.84, 0.74, 0.56), 0.85),
    rose=material("rose", (0.78, 0.40, 0.33), 0.85),
    sky=material("sky", (0.34, 0.55, 0.70), 0.85),
    mint=material("mint", (0.45, 0.66, 0.46), 0.85),
    honey=material("honey", (0.86, 0.58, 0.22), 0.85),
    beam=material("beam", (0.14, 0.062, 0.028), 0.7),
    white=material("white", (0.86, 0.85, 0.80), 0.5),
    red=material("red", (0.70, 0.055, 0.04), 0.5),
    blue=material("blue", (0.05, 0.19, 0.48), 0.5),
    yellow=material("yellow", (0.92, 0.56, 0.04), 0.5),
    door=material("door", (0.04, 0.22, 0.17), 0.45),
    glass=material("glass", (0.10, 0.17, 0.24), 0.12),
    glow=material("glow", (1.0, 0.80, 0.45), 0.4, 0, 2.4),
    iron=material("iron", (0.05, 0.055, 0.07), 0.45),
    bed=material("bed", (0.045, 0.135, 0.13), 0.9),
    hill=material("hill", (0.22, 0.36, 0.10), 0.95),
)


class Builders(Workshop):
    """Edges with a single facet: there are a great many of them."""

    def finish(self, o, material, bevel=0.0, tile=1.0, segments=1):
        if bevel < 0.03:
            bevel = 0
        return super().finish(o, material, bevel, tile, segments)


w = Builders(M)
WALLS = ["cream", "rose", "sky", "mint", "honey"]


def put(make, x, y, turn=0.0, scale=1.0, z=GROUND):
    """What `make` builds round the origin, standing there."""
    before = {k: len(v) for k, v in w.groups.items()}
    make()
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(scale, 4)
    for k, list_ in w.groups.items():
        for o in list_[before.get(k, 0) :]:
            o.data.transform(m)
            o.data.update()


bpy.ops.import_scene.gltf(filepath=f"{out}/props.glb")
SHEET = {o.name: o for o in bpy.data.objects if o.type == "MESH"}
for o in SHEET.values():
    o.hide_render = True
    # As it was imported: y-up turned into z-up on the object. And the normals come as numbers that would not turn along
    # with the copies: weld the seams and let them follow from the faces, as they were made.
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix.Identity(4)
    if "custom_normal" in o.data.attributes:
        o.data.attributes.remove(o.data.attributes["custom_normal"])
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(o.data)
    bm.free()


def prop(name, x, y, turn=None, scale=1.0, z=GROUND, tall=1.0):
    """A copy of one of props.py's sculptures."""
    src = SHEET[name]
    o = bpy.data.objects.new(name, src.data.copy())
    scene.collection.objects.link(o)
    turn = rng.random() * 6.28 if turn is None else turn
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((scale, scale, scale * tall, 1))
    o.data.transform(m)
    o.data.materials.clear()
    o.data.materials.append(M["props"])
    # The same name as everything else here, or joining keeps two sets.
    o.data.uv_layers[0].name = "UVMap"
    w.groups.setdefault(w.group, []).append(o)
    return o


# --- houses ---
def window(x, y, z, wide=0.42, high=0.5, side=1, lit=False, boxes=True):
    """Facing -y (side 1) or +y."""
    w.box(wide + 0.12, 0.07, high + 0.12, x, y, z - 0.06, "white", 0.015)
    w.box(wide, 0.05, high, x, y - side * 0.025, z, "glow" if lit else "glass", 0.0)
    w.box(0.035, 0.05, high, x, y - side * 0.04, z, "white", 0.0)
    w.box(wide, 0.05, 0.035, x, y - side * 0.04, z + high * 0.5, "white", 0.0)
    if boxes:
        w.box(wide + 0.16, 0.18, 0.12, x, y - side * 0.12, z - 0.19, "beam", 0.02)
        prop("flowers", x, y - side * 0.13, scale=0.72, z=z - 0.10)


def roof(wide, deep, rise, z, tiles, over=0.24, thick=0.13):
    """Two slopes over a box `wide` × `deep` whose walls end at z; the ridge runs along x."""
    half = deep / 2 + over
    slope = math.atan2(rise, deep / 2)
    drop = over * math.tan(slope)
    long = math.hypot(half, rise + drop)
    for s in (-1, 1):
        # Built flat, so that the tiles lie straight, and then leant.
        n = len(w.groups.get(w.group, []))
        o = w.box(wide + 2 * over, long, thick, 0, 0, 0, tiles, 0.02, tile=1.5)
        a = slope if s < 0 else -slope
        # The rows start at the eaves.
        if s > 0:
            o.data.transform(Matrix.Rotation(math.pi, 4, "Z"))
        o.data.transform(Matrix.Translation((0, s * half / 2, z + (rise - drop) / 2)) @ Matrix.Rotation(a, 4, "X"))
    w.box(wide + 2 * over + 0.04, 0.2, 0.12, 0, 0, z + rise + 0.05, tiles, 0.04, tile=1.5)


def gable(wide, deep, rise, z, m):
    for s in (-1, 1):
        points = [(s * wide / 2, -deep / 2, z), (s * wide / 2, deep / 2, z), (s * wide / 2, 0, z + rise)]
        inner = [(s * (wide / 2 - 0.1), y, h) for _, y, h in points]
        faces = [(0, 1, 2), (5, 4, 3)] if s > 0 else [(2, 1, 0), (3, 4, 5)]
        w.raw(points + inner, faces, 0, 0, 0, m)


def cottage(walls="cream", tiles="clay", wide=2.7, deep=2.2, high=1.75, rise=1.25, lit=True, chimney=1):
    """Half timbered, its front to -y."""

    def make():
        w.box(wide + 0.1, deep + 0.1, 0.34, 0, 0, 0, "wall", 0.03, tile=1.4)
        w.box(wide, deep, high, 0, 0, 0.1, walls, 0.02)
        gable(wide, deep, rise, high + 0.1, walls)
        z0, z1 = 0.34, high + 0.1
        t = 0.13
        for sx in (-1, 1):
            for sy in (-1, 1):
                w.box(t, t, z1 - z0, sx * (wide / 2 - 0.03), sy * (deep / 2 - 0.03), z0, "beam", 0.02)
            w.box(t, deep, t, sx * (wide / 2 + 0.005), 0, z1 - t, "beam", 0.02)
            w.box(t, t, rise * 0.8, sx * (wide / 2 + 0.005), 0, z1, "beam", 0.02)
        for sy in (-1, 1):
            w.box(wide, t, t, 0, sy * (deep / 2 + 0.005), z1 - t, "beam", 0.02)
            for x in (-wide * 0.14, wide * 0.14):
                w.box(t, t * 0.9, z1 - z0, x, sy * (deep / 2 + 0.005), z0, "beam", 0.02)
        y = -deep / 2
        # Door in the middle, windows either side.
        w.box(0.56, 0.08, 1.12, 0, y - 0.05, 0.12, "beam", 0.02)
        w.box(0.46, 0.06, 1.04, 0, y - 0.09, 0.12, "door", 0.02)
        w.lathe(
            [(0, 0.0), (0.035, 0.0), (0.035, 0.03), (0, 0.045)],
            0.15,
            y - 0.12,
            "yellow",
            z=0.62,
            steps=10,
            rot=(math.pi / 2, 0, 0),
        )
        w.box(0.8, 0.34, 0.1, 0, y - 0.2, 0, "wall", 0.03, tile=1.4)
        for s in (-1, 1):
            window(s * wide * 0.33, y - 0.02, 0.78, lit=lit and s > 0)
        # Windows in the sides, for they are what most people see.
        for s in (-1, 1):
            w.box(0.07, 0.62, 0.62, s * (wide / 2 + 0.01), -deep * 0.0, 0.76, "white", 0.015)
            w.box(
                0.05, 0.48, 0.48, s * (wide / 2 + 0.035), -deep * 0.0, 0.83, "glow" if lit and s > 0 else "glass", 0.0
            )
            w.box(0.05, 0.035, 0.48, s * (wide / 2 + 0.05), 0, 0.83, "white", 0.0)
            w.box(0.05, 0.48, 0.035, s * (wide / 2 + 0.05), 0, 1.05, "white", 0.0)
            w.box(0.18, 0.72, 0.12, s * (wide / 2 + 0.12), 0, 0.60, "beam", 0.02)
            prop("flowers", s * (wide / 2 + 0.13), 0, scale=0.75, z=0.69)
        roof(wide, deep, rise, z1, tiles)
        if chimney:
            w.box(0.36, 0.36, 1.15, chimney * wide * 0.28, deep * 0.16, high + rise * 0.55, "wall", 0.03, tile=1.2)
            w.box(
                0.46, 0.46, 0.1, chimney * wide * 0.28, deep * 0.16, high + rise * 0.55 + 1.12, "wall", 0.03, tile=1.2
            )

    return make


def windmill():
    """A white tower with a cap, its sails to -y."""
    w.lathe([(1.36, 0), (1.42, 0.02), (1.40, 0.5), (1.32, 0.5)], 0, 0, "wall", steps=32)
    w.lathe([(1.30, 0.45), (0.92, 4.0), (0, 4.0)], 0, 0, "white", steps=32)
    for z, r in ((1.55, 1.17), (2.85, 1.04)):
        w.lathe(
            [(r + 0.02, z), (r + 0.065, z + 0.02), (r + 0.05, z + 0.12), (r - 0.01, z + 0.12)], 0, 0, "beam", steps=32
        )
    w.lathe([(1.12, 3.95), (1.14, 4.05), (1.05, 4.35), (0.75, 4.80), (0.30, 5.08), (0, 5.12)], 0, 0, "red", steps=32)
    w.lathe([(0, 5.1), (0.10, 5.12), (0.05, 5.25), (0.09, 5.34), (0, 5.42)], 0, 0, "yellow", steps=14)
    w.box(0.62, 0.3, 1.2, 0, -1.22, 0.05, "beam", 0.02)
    w.box(0.5, 0.3, 1.1, 0, -1.25, 0.05, "door", 0.02)
    for z, y in ((1.9, -1.10), (3.1, -0.98)):
        w.box(0.46, 0.2, 0.56, 0, y, z, "beam", 0.02)
        w.box(0.34, 0.2, 0.44, 0, y - 0.03, z + 0.06, "glow", 0.0)
    w.lathe([(0, 0), (0.11, 0), (0.11, 1.25), (0, 1.25)], 0, -0.3, "beam", z=4.4, steps=12, rot=(math.pi / 2, 0, 0))


def sails():
    """Round the origin, in the plane of x and z."""
    w.lathe(
        [(0, 0.14), (0.16, 0.12), (0.22, 0.0), (0.16, -0.14), (0, -0.16)],
        0,
        0,
        "yellow",
        steps=18,
        rot=(math.pi / 2, 0, 0),
    )
    for i in range(4):
        before = len(w.groups[w.group])
        w.box(0.11, 0.09, 2.7, 0, 0, 0.0, "beam", 0.01)
        w.box(0.62, 0.03, 1.95, 0.36, -0.01, 0.68, "white", 0.0)
        for k in range(5):
            w.box(0.70, 0.05, 0.05, 0.34, -0.03, 0.66 + k * 0.48, "beam", 0.0)
        w.box(0.05, 0.05, 1.98, 0.67, -0.03, 0.66, "beam", 0.0)
        for o in w.groups[w.group][before:]:
            o.data.transform(Matrix.Rotation(i * math.pi / 2 + 0.35, 4, "Y"))


def church():
    """The nave runs along x, the tower stands at its left end; the front is -y."""
    w.box(3.6, 2.2, 0.3, 0.5, 0, 0, "wall", 0.03, tile=1.4)
    w.box(3.4, 2.0, 2.0, 0.5, 0, 0.1, "cream", 0.02)
    before = len(w.groups[w.group])
    gable(3.4, 2.0, 1.4, 2.1, "cream")
    roof(3.4, 2.0, 1.4, 2.1, "slate")
    for o in w.groups[w.group][before:]:
        o.data.transform(Matrix.Translation((0.5, 0, 0)))
    for x in (-0.2, 0.7, 1.6):
        w.box(0.40, 0.08, 0.85, x, -1.01, 0.75, "wall", 0.02, tile=1.4)
        w.lathe(
            [(0, 0), (0.20, 0), (0.20, 0.08), (0, 0.08)], x, -0.97, "wall", z=1.60, steps=20, rot=(math.pi / 2, 0, 0)
        )
        w.box(0.26, 0.08, 0.85, x, -1.035, 0.80, "glow", 0.0)
    w.box(1.35, 1.35, 4.1, -1.75, -0.1, 0, "wall", 0.05, tile=1.6)
    w.box(1.5, 1.5, 0.14, -1.75, -0.1, 4.05, "cream", 0.03)
    w.box(1.5, 1.5, 0.12, -1.75, -0.1, 2.5, "cream", 0.03)
    points = [(-0.86, -0.86, 0), (0.86, -0.86, 0), (0.86, 0.86, 0), (-0.86, 0.86, 0), (0, 0, 2.5)]
    w.raw(points, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (3, 2, 1, 0)], -1.75, -0.1, 4.18, "slate")
    w.lathe([(0, 0), (0.09, 0.03), (0.04, 0.15), (0.03, 0.42), (0, 0.44)], -1.75, -0.1, "yellow", z=6.6, steps=12)
    w.box(0.72, 0.1, 1.35, -1.75, -0.80, 0, "beam", 0.03)
    w.box(0.58, 0.1, 1.24, -1.75, -0.84, 0, "red", 0.02)
    # The clock, five to twelve.
    disc = [(0, 0), (0.42, 0), (0.42, 0.05), (0, 0.05)]
    w.lathe(disc, -1.75, -0.77, "beam", z=3.3, steps=28, rot=(math.pi / 2, 0, 0))
    w.lathe([(r * 0.88, z) for r, z in disc], -1.75, -0.79, "white", z=3.3, steps=28, rot=(math.pi / 2, 0, 0))
    w.box(0.035, 0.03, 0.30, -1.75, -0.85, 3.3, "iron", 0)
    o = w.box(0.045, 0.03, 0.22, 0, 0, 0, "iron", 0)
    o.data.transform(Matrix.Translation((-1.75, -0.85, 3.3)) @ Matrix.Rotation(-0.5, 4, "Y"))


def barn():
    """Red boards, white trim, the big door to -y."""
    w.box(3.3, 2.7, 0.2, 0, 0, 0, "wall", 0.03, tile=1.4)
    w.box(3.2, 2.6, 2.0, 0, 0, 0.1, "red", 0.02)
    gable(3.2, 2.6, 1.5, 2.1, "red")
    roof(3.2, 2.6, 1.5, 2.1, "slate")
    for sx in (-1, 1):
        for sy in (-1, 1):
            w.box(0.14, 0.14, 2.0, sx * 1.58, sy * 1.28, 0.1, "white", 0.02)
        w.box(0.1, 0.9, 1.0, sx * 1.61, 0, 0.7, "white", 0.02)
        w.box(0.1, 0.74, 0.84, sx * 1.63, 0, 0.78, "glass", 0.0)
        w.box(0.1, 0.05, 0.84, sx * 1.65, 0, 0.78, "white", 0.0)
        w.box(0.1, 0.74, 0.05, sx * 1.65, 0, 1.17, "white", 0.0)
    w.box(1.5, 0.08, 1.6, 0, -1.32, 0.1, "white", 0.02)
    for s in (-1, 1):
        w.box(0.64, 0.08, 1.44, s * 0.345, -1.35, 0.16, "red", 0.01)
        o = w.box(0.09, 0.05, 1.52, 0, 0, -0.76, "white", 0)
        o.data.transform(Matrix.Translation((s * 0.345, -1.40, 0.88)) @ Matrix.Rotation(s * 0.42, 4, "Y"))
    prop("bale", 1.15, -1.75, 0.3, 0.8, z=0)


def stall(cloth="red"):
    def make():
        """A market stall, its counter to -y."""
        w.box(2.0, 0.8, 0.78, 0, 0, 0, "oak", 0.03, tile=1.2)
        w.box(2.2, 1.0, 0.08, 0, 0, 0.78, "oak", 0.02, tile=1.2)
        for sx in (-1, 1):
            w.box(0.09, 0.09, 1.95, sx * 0.98, -0.42, 0, "white", 0.02)
            w.box(0.09, 0.09, 2.35, sx * 0.98, 0.42, 0, "white", 0.02)
        # The awning, in stripes.
        n = 9
        for i in range(n):
            x0 = -1.2 + i * 2.4 / n
            m = cloth if i % 2 == 0 else "white"
            wide = 2.4 / n
            curve = [(0.62, 2.42), (0.2, 2.34), (-0.25, 2.14), (-0.62, 1.86), (-0.66, 1.66)]
            points = [(x, y, z) for x in (x0, x0 + wide) for y, z in curve] + [
                (x, y, z - 0.04) for x in (x0, x0 + wide) for y, z in curve
            ]
            k = len(curve)
            faces = []
            for j in range(k - 1):
                faces += [(j, j + 1, k + j + 1, k + j), (3 * k + j, 3 * k + j + 1, 2 * k + j + 1, 2 * k + j)]
            w.raw(points, faces, 0, 0, 0, m)
        prop("crate", -0.55, -0.05, 0.1, 0.85, z=0.86)
        prop("crate", 0.42, 0.02, -0.15, 0.85, z=0.86)
        prop("sack", 1.45, -0.25, 0.4, 0.75, z=0)

    return make


def well():
    w.lathe([(0.72, 0), (0.74, 0.1), (0.72, 0.62), (0.52, 0.62), (0.52, 0.25), (0, 0.25)], 0, 0, "wall", steps=24)
    w.lathe([(0.78, 0.60), (0.78, 0.72), (0.48, 0.72), (0.48, 0.60)], 0, 0, "cobble", steps=24)
    w.lathe([(0, 0.40), (0.52, 0.40)], 0, 0, "bed", steps=24)
    for s in (-1, 1):
        w.box(0.12, 0.12, 1.5, s * 0.66, 0, 0.3, "beam", 0.02)
    w.pipe([(-0.7, 0, 1.45), (0, 0, 1.45), (0.7, 0, 1.45)], 0.055, "oak", 3, 1)
    w.lathe([(0, 0), (0.15, 0), (0.19, 0.26), (0.16, 0.26), (0.13, 0.05), (0, 0.05)], 0.1, 0, "oak", z=0.80, steps=16)
    w.pipe([(0.1, 0, 1.45), (0.1, 0, 1.25), (0.1, 0, 1.05)], 0.018, "honey", 2, 1)
    before = len(w.groups[w.group])
    roof(1.4, 1.1, 0.55, 1.78, "clay", 0.14, 0.09)


def lamp():
    w.lathe(
        [(0, 0), (0.17, 0), (0.15, 0.10), (0.06, 0.18), (0.045, 1.7), (0.09, 1.74), (0, 1.76)], 0, 0, "iron", steps=14
    )
    w.lathe([(0, 1.76), (0.09, 1.76), (0.15, 2.05), (0, 2.05)], 0, 0, "glow", steps=6)
    w.lathe([(0.20, 2.04), (0.20, 2.08), (0.05, 2.24), (0.04, 2.32), (0, 2.34)], 0, 0, "iron", steps=6)


def fence(n=3, m="white"):
    def make():
        """Along x, `n` fields of 0.9."""
        long = n * 0.9
        for i in range(n + 1):
            w.box(0.1, 0.1, 0.72, i * 0.9 - long / 2, 0, 0, m, 0.03)
        for z in (0.26, 0.52):
            w.box(long, 0.05, 0.09, 0, 0, z, m, 0.015)

    return make


# --- the hole ---
P = [(x, -z) for x, z in hole["outline"]]
xs, ys = [p[0] for p in P], [p[1] for p in P]
X0, X1, Y0, Y1 = min(xs), max(xs), min(ys), max(ys)


def inside(x, y):
    c = False
    for (a, b), (e, f) in zip(P, P[1:] + P[:1]):
        if (b > y) != (f > y) and x < (e - a) * (y - b) / (f - b) + a:
            c = not c
    return c


def off(x, y):
    """How far from the hole's outline, less than 0 on the grass."""
    best = 1e9
    for (a, b), (e, f) in zip(P, P[1:] + P[:1]):
        ex, ey = e - a, f - b
        t = min(1, max(0, ((x - a) * ex + (y - b) * ey) / (ex * ex + ey * ey)))
        best = min(best, math.hypot(x - a - t * ex, y - b - t * ey))
    return -best if inside(x, y) else best


def height(x, y):
    h = 0.0
    for hx, hz, high, r in hole["hills"]:
        k = 1 - ((x - hx) ** 2 + (y + hz) ** 2) / (r * r)
        if k > 0:
            h += high * k * k
    return h


in_area = lambda x, y, a: abs(x - a[0]) < a[2] / 2 and abs(y + a[1]) < a[3] / 2


def grass():
    """The outline, cut into pieces where the ground is not flat, without the water."""
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in P])

    def slice_(co, no):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=co, plane_no=no)

    cuts_x, cuts_y = set(), set()
    # Never one huge face: the light is stored by the piece.
    cuts_x.update(np.arange(math.ceil(X0 / 3) * 3, X1, 3.0))
    cuts_y.update(np.arange(math.ceil(Y0 / 3) * 3, Y1, 3.0))
    for x, z, wide, deep in hole["water"]:
        cuts_x.update((x - wide / 2, x + wide / 2))
        cuts_y.update((-z - deep / 2, -z + deep / 2))
    for x, z, _, r in hole["hills"]:
        cuts_x.update(np.arange(x - r, x + r + 0.01, 0.24))
        cuts_y.update(np.arange(-z - r, -z + r + 0.01, 0.24))
    for c in cuts_x:
        slice_((c, 0, 0), (1, 0, 0))
    for c in cuts_y:
        slice_((0, c, 0), (0, 1, 0))
    wet = [f for f in bm.faces if any(in_area(*f.calc_center_median()[:2], a) for a in hole["water"])]
    bmesh.ops.delete(bm, geom=wet, context="FACES")
    for v in bm.verts:
        v.co.z = height(v.co.x, v.co.y)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return w.finish(w._object(bm, (0, 0, 0)), "turf", tile=3.4)


def rounded(x, y, wide, deep, z, m, r=0.55, tile=1.6):
    """A flat patch with round, slightly uneven corners."""
    pts = []
    for cx, cy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for a in np.radians(np.linspace(a0, a0 + 90, 8)):
            pts.append((x + cx * (wide / 2 - r) + r * math.cos(a), y + cy * (deep / 2 - r) + r * math.sin(a)))
    points = [(px, py, z) for px, py in pts]
    return w.raw(points, [tuple(range(len(points)))], 0, 0, 0, m)


w.group = "green"
grass()
for x, z, wide, deep in hole["sand"]:
    rounded(x, -z, wide + 0.16, deep + 0.16, 0.012, "sand")
if hole["spinner"]:
    s = hole["spinner"]
    w.lathe([(0, 0.014), (0.75, 0.014)], s["x"], -s["z"], "cobble", steps=32)
for x, z, wide, deep in hole["bridges"]:
    n = round(deep / 0.28)
    for i in range(n):
        w.box(
            wide + 0.06, deep / n - 0.025, 0.09, x, -z - deep / 2 + (i + 0.5) * deep / n, -0.09, "oak", 0.015, tile=1.1
        )

w.group = "near"
for i, (a, b) in enumerate(P):
    c, d = P[(i + 1) % len(P)]
    long = math.hypot(c - a, d - b)
    before = len(w.groups.get("near", []))
    w.box(long, 2 * KERB, 0.60, 0, 0, 0, "oak", 0.045, tile=1.3)
    w.groups["near"][before].data.transform(
        Matrix.Translation(((a + c) / 2, (b + d) / 2, GROUND)) @ Matrix.Rotation(math.atan2(d - b, c - a), 4, "Z")
    )
    w.lathe(
        [
            (0, 0),
            (0.25, 0),
            (0.25, 0.70),
            (0.20, 0.74),
            (0.10, 0.76),
            (0.19, 0.86),
            (0.20, 0.95),
            (0.13, 1.06),
            (0, 1.10),
        ],
        a,
        b,
        "white",
        z=GROUND,
        steps=18,
    )
for x, z, wide, deep in hole["water"]:
    w.box(wide, deep, 0.1, x, -z, -0.62, "bed", 0)
    for s in (-1, 1):
        w.box(0.24, deep + 0.36, 0.66, x + s * (wide / 2 + 0.06), -z, -0.62, "wall", 0.03, tile=1.3)
        w.box(
            wide + 0.36,
            0.24,
            0.632 if hole["bridges"] else 0.66,
            x,
            -z + s * (deep / 2 + 0.06),
            -0.62,
            "wall",
            0.03,
            tile=1.3,
        )
    for bx, bz, bw, bd in hole["bridges"]:
        for s in (-1, 1):
            for k in (-1, 0, 1):
                w.box(0.13, 0.13, 1.05, bx + s * (bw / 2 + 0.05), -bz + k * (bd / 2 - 0.05), -0.55, "beam", 0.03)
            for k in (-1, 1):
                ys_ = np.linspace(0, k * (bd / 2 - 0.05), 5)
                w.pipe(
                    [
                        (bx + s * (bw / 2 + 0.05), -bz + y, 0.42 - 0.12 * math.sin(abs(y) / (bd / 2) * math.pi))
                        for y in ys_
                    ],
                    0.035,
                    "honey",
                    3,
                    4,
                )
for i, (x, z, wide, deep) in enumerate(hole["blocks"]):
    if deep > 3:
        # A long wall with a hedge on it.
        w.box(wide, deep, 0.85, x, -z, GROUND, "wall", 0.05, tile=1.5)
        w.box(wide + 0.08, deep + 0.08, 0.1, x, -z, 0.48, "cobble", 0.03, tile=1.5)
        n = int(deep / 0.85)
        for k in range(n):
            prop(
                "bush" if k % 3 else "flowers",
                x,
                -z - deep / 2 + (k + 0.5) * deep / n,
                scale=0.72 if k % 3 else 1.1,
                z=0.52,
            )
    else:
        for k in (-1, 1):
            prop("bale", x, -z + k * deep / 4, 0 if k > 0 else math.pi, wide / 1.66, z=-0.02, tall=0.9)
        prop("bale", x + 0.1, -z, 0.35, wide / 1.8, z=0.72, tall=0.9)

# What stands on the grass, each a mesh of its own round its own foot.
KIND = {
    "market": ("barrel", 0.50),
    "pond": ("stump", 0.44),
    "pudding": ("skep", 0.52),
    "baker": ("sack", 0.42),
    "millrace": ("barrel", 0.50),
    "church": ("mushroom", 0.56),
}
posts = []
for i, (x, z, r, _) in enumerate(hole["posts"]):
    name, own = KIND[hole["key"]]
    w.group = f"post{i}"
    prop(name, x, -z, rng.random() * 0.8 - 0.4, r / own, z=height(x, -z) - 0.01)
    posts.append((w.group, x, -z))

# --- the village ---
w.group = "near"
free = []  # Where something big stands already: x, y, radius.


def settle(make, x, y, turn, r, scale=1.0):
    put(make, x, y, turn, scale)
    free.append((x, y, r))


def edge(side, y):
    """How far out the hole reaches at y, on that side."""
    far = 0.0
    for q in np.arange(y - 1.4, y + 1.41, 0.35):
        for v in np.arange(0, 9, 0.1):
            if inside(side * v, q):
                far = max(far, v)
    return far


# Special buildings first, then cottages in what room is left on either side.
key = hole["key"]
long = Y1 - Y0
mid = (X0 + X1) / 2
if key == "windmill":
    settle(windmill, 7.0, 12.2, -0.5, 2.2)
    FAN = (7.0 - 1.62 * math.sin(0.5), 12.2 - 1.62 * math.cos(0.5), GROUND + 4.4, -0.5)
if key == "church":
    settle(church, 0.6, Y1 + 3.6, 0.0, 3.2, 1.15)
if key == "sheep":
    settle(barn, -6.3, 7.6, math.pi / 2, 2.4)
    settle(barn, 6.5, 13.4, -math.pi / 2, 2.4, 0.9)
if key == "market":
    settle(stall("red"), 4.6, 4.4, -0.25, 1.4)
    settle(stall("blue"), 7.2, 4.9, -0.1, 1.4)
    settle(stall("yellow"), -4.3, 9.2, math.pi / 2 + 0.1, 1.4)
if key in ("pond", "pudding", "millrace"):
    settle(well, X1 + 1.6, 1.2, 0.3, 1.2)
if key == "baker":
    settle(stall("yellow"), -3.2, 11.2, 0.35, 1.5)
n = 0
for side in (-1, 1):
    y = Y0 + 0.6 + (1.2 if side > 0 else 0)
    while y < Y1 + 1.5:
        x = side * (edge(side, y) + 2.2 + rng.random() * 0.4)
        if all(math.hypot(x - a, y - b) > r + 1.9 for a, b, r in free):
            i = n + hole["id"] * 2
            put(
                cottage(
                    WALLS[i % 5],
                    "slate" if (i // 2) % 2 else "clay",
                    2.5 + rng.random() * 0.5,
                    2.1,
                    1.65 + rng.random() * 0.5,
                    chimney=1 if n % 2 else -1,
                ),
                x,
                y,
                side * math.pi / 2 + (rng.random() - 0.5) * 0.24,
            )
            free.append((x, y, 1.75))
            n += 1
            y += 3.9 + rng.random() * 0.8
        else:
            y += 0.5
# A row at the far end.
for k, x in enumerate(np.arange(mid - 6.6, mid + 6.7, 3.3)):
    y = Y1 + 2.9 + 0.5 * (k % 2)
    if all(math.hypot(x - a, y - b) > r + 1.7 for a, b, r in free):
        put(
            cottage(WALLS[(k + 3 + hole["id"]) % 5], "clay" if k % 2 else "slate", 2.7, 2.2, 1.8 + 0.3 * (k % 2)),
            x,
            y,
            (mid - x) * 0.04,
        )
        free.append((x, y, 1.75))


def clear(x, y, r):
    return off(x, y) > r + 0.25 and all(math.hypot(x - a, y - b) > q * 0.92 + r for a, b, q in free)


# Small things along the kerb.
SMALL = [
    ("barrel", 0.46, 0.8),
    ("crate", 0.42, 0.95),
    ("sack", 0.40, 0.85),
    ("rock", 0.5, 0.9),
    ("bush", 0.6, 1.0),
    ("bush", 0.6, 0.9),
    ("flowers", 0.3, 1.25),
    ("flowers", 0.3, 1.1),
]
walk = [(a, b, c, d) for (a, b), (c, d) in zip(P, P[1:] + P[:1])]
for a, b, c, d in walk:
    length = math.hypot(c - a, d - b)
    nx, ny = (d - b) / length, -(c - a) / length
    if off((a + c) / 2 + nx, (b + d) / 2 + ny) < 0:
        nx, ny = -nx, -ny
    t = 0.7
    while t < length - 0.4:
        name, r, size = SMALL[int(rng.random() * len(SMALL))]
        x, y = a + (c - a) * t / length + nx * (0.42 + r), b + (d - b) * t / length + ny * (0.42 + r)
        # Nothing between the player and the tee.
        if y > Y0 and clear(x, y, r * 0.7):
            prop(name, x, y, scale=size)
            free.append((x, y, r * 0.8))
        t += 0.75 + rng.random() * 1.1
for x, y in ((X0 - 0.75, Y0 + 5.6), (X1 + 0.75, Y0 + 9.4), (X0 - 0.75, Y1 - 1.0), (X1 + 0.75, Y0 + 2.4)):
    if clear(x, y, 0.1):
        put(lamp, x, y)
        free.append((x, y, 0.4))
if clear(X0 - 0.9, Y0 + 1.9, 0.2):
    prop("sign", X0 - 0.9, Y0 + 1.9, 0.3, 1.1)
# Trees between the houses.
for _ in range(500):
    x, y = X0 - 8 + rng.random() * (X1 - X0 + 16), Y0 - 1.5 + rng.random() * (long + 10)
    near = off(x, y)
    if near > 1.3 and clear(x, y, 1.0) and len(free) < 90 and (y > Y0 + 1 or abs(x) > 6.5):
        prop("tree" if rng.random() < 0.6 else "poplar", x, y, scale=0.9 + rng.random() * 0.45)
        free.append((x, y, 1.0))
# Bunting over the tee.
colors = ["red", "yellow", "blue", "white", "mint", "honey"]
for s in (-1, 1):
    w.lathe(
        [(0, 0), (0.09, 0), (0.06, 2.56), (0.10, 2.61), (0.10, 2.71), (0, 2.76)],
        s * 3.3,
        Y0 - 1.7,
        "beam",
        z=GROUND,
        steps=12,
    )
rope = [(x, Y0 - 1.7, 2.25 - 0.42 * (1 - (x / 3.3) ** 2)) for x in np.linspace(-3.3, 3.3, 15)]
w.pipe(rope, 0.02, "white", 2, 2)
for i in range(14):
    x = -3.3 + (i + 0.5) * 6.6 / 14
    z = 2.25 - 0.42 * (1 - (x / 3.3) ** 2)
    w.raw(
        [(x - 0.17, Y0 - 1.7, z), (x + 0.17, Y0 - 1.7, z), (x, Y0 - 1.73, z - 0.36)],
        [(2, 1, 0)],
        0,
        0,
        0,
        colors[i % 6],
    )
# Tufts and flowers in the meadow.
count = 0
for _ in range(1500):
    x, y = X0 - 4.5 + rng.random() * (X1 - X0 + 9), Y0 - 6 + rng.random() * (long + 8)
    if count < 95 and clear(x, y, 0.05):
        prop("flowers" if rng.random() < 0.28 else "tuft", x, y, scale=0.8 + rng.random() * 0.7)
        count += 1


def ground(x0, x1, y0, y1, step, holes=False):
    """Meadow, without what the grass and the pond cover anyway."""
    nx, ny = round((x1 - x0) / step), round((y1 - y0) / step)
    index, points, faces = {}, [], []

    def at(i, j):
        if (i, j) not in index:
            x, y = x0 + i * step, y0 + j * step
            index[(i, j)] = len(points)
            far = max(0, math.hypot(x - mid, y - (Y0 + Y1) / 2) - 17)
            points.append((x, y, GROUND + 0.012 * far * far * (0.6 + 0.4 * math.sin(x * 0.21 + y * 0.13))))
        return index[(i, j)]

    for j in range(ny):
        for i in range(nx):
            cx, cy = x0 + (i + 0.5) * step, y0 + (j + 0.5) * step
            if holes and off(cx, cy) < -step:
                continue
            if not holes and NX0 < cx < NX1 and NY0 < cy < NY1:
                continue
            faces.append((at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)))
    return w.raw(points, faces, 0, 0, 0, "meadow")


NX0, NY0 = math.floor(X0 - 6), math.floor(Y0 - 7)
# An even number of steps across, so that the coarse meadow outside meets it.
NX1, NY1 = NX0 + 2 * math.ceil((X1 + 6 - NX0) / 2), NY0 + 2 * math.ceil((Y1 + 6 - NY0) / 2)
ground(NX0, NX1, NY0, NY1, 1.0, True)
# A path from house to house.
for side in (-1, 1):
    pts = [(side * (edge(side, y) + 0.98), y) for y in np.arange(Y0 - 2, Y1 + 0.6, 1.0)]
    left = [(x - 0.42, y, GROUND + 0.012) for x, y in pts]
    right = [(x + 0.42, y, GROUND + 0.012) for x, y in pts]
    k = len(pts)
    w.raw(left + right, [(k + i, k + i + 1, i + 1, i) for i in range(k - 1)], 0, 0, 0, "cobble")
w.group = "far"
ground(NX0 - 26, NX1 + 26, NY0 - 10, NY1 + 30, 2.0)
for i in range(16):
    x, y = mid - 30 + i * 4 + rng.random() * 2, Y1 + 12 + (i % 3) * 4 + rng.random() * 2
    prop("tree" if i % 2 else "poplar", x, y, scale=1.5, z=GROUND + 0.4)
if key == "windmill":
    w.group = "fan"
    sails()

# --- light: an afternoon sun over the player's left shoulder, and a blue sky ---
sun = bpy.data.lights.new("sun", "SUN")
sun.energy, sun.color, sun.angle = 6.2, (1, 0.86, 0.66), 0.03
o = bpy.data.objects.new("sun", sun)
o.location = (-7, -5, 9)
scene.collection.objects.link(o)
look.aim(o, (0, 0, 0))
sky = scene.world.node_tree.nodes["Background"]
sky.inputs[0].default_value = (0.42, 0.63, 1.0, 1)
sky.inputs[1].default_value = 1.15

if "--parts" in sys.argv:
    from collections import Counter

    c = Counter()
    for o in (o for list_ in w.groups.values() for o in list_):
        name = o.name.split(".")[0]
        c[name if name in SHEET else o.data.materials[0].name] += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print(c.most_common())
    sys.exit()
groups = w.join()
if "fan" in groups:
    fx, fy, fz, fa = FAN
    groups["fan"].location = (fx, fy, fz)
    groups["fan"].rotation_euler.z = fa
print({k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}, "triangles", flush=True)
if LOOK:
    # From where the game looks, at the tee; or all of it from above.
    if "all" in sys.argv:
        look.camera((mid - 9, Y0 - 15, 19), (mid, (Y0 + Y1) / 2 + 1, 0), 46)
        scene.render.resolution_x, scene.render.resolution_y = 1100, 900
    else:
        look.camera((0, -14.5, 15.5), (0, 2.6, 0), 34)
    scene.cycles.samples = 24
    scene.render.filepath = f"{out}/look-{key}.png"
    bpy.ops.render.render(write_still=True)
    sys.exit()

if what == "shared":
    bake.reflections((0, -3, 2.2), (0, 6, 2.2), out)
    for kind, images in (("", PICTURES), ("-normal", BUMPS)):
        for name, im in images.items():
            bake.picture(im, f"{out}/{name}{kind}.webp")
    sys.exit()


def split_unseen(o, eyes):
    """Take the faces nobody can ever see out of `o` into an object of their own: it still casts its shadow here, but the
    phone never gets it. The game looks one way only, so that is every back and every underside."""
    me = o.data
    n = len(me.polygons)
    normal, centre = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32)
    me.polygons.foreach_get("normal", normal)
    me.polygons.foreach_get("center", centre)
    normal, centre = normal.reshape(-1, 3), centre.reshape(-1, 3) + np.array(o.location, np.float32)
    # Only what lies ahead of an eye counts: it looks down at 45 degrees.
    d = eyes[None] - centre[:, None]
    far = np.linalg.norm(d, axis=2)
    faces = (np.einsum("ijk,ik->ij", d, normal) > -0.02 * far) & (-d[..., 1] > 1.5) & (far < 42)
    seen = np.zeros(n, bool)
    pick = np.random.default_rng(1)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) + np.array(o.location, np.float32)
    for i, p in enumerate(me.polygons):
        ahead = np.flatnonzero(faces[i])
        if not len(ahead):
            continue
        spots = [centre[i]] + [centre[i] * 0.15 + co[v] * 0.85 for v in p.vertices]
        for k in pick.permutation(ahead)[:26]:
            for spot in spots:
                line = spot - eyes[k]
                long = float(np.linalg.norm(line))
                if TREE.ray_cast(eyes[k].tolist(), (line / long).tolist(), long - 0.02)[0] is None:
                    seen[i] = True
                    break
            if seen[i]:
                break
    # And what touches something seen, if it faces that way at all: a camera between those tried sees round a corner.
    points = np.zeros(len(me.vertices), bool)
    for i in np.flatnonzero(seen):
        points[list(me.polygons[i].vertices)] = True
    for i in np.flatnonzero(~seen & faces.any(1)):
        seen[i] = any(points[v] for v in me.polygons[i].vertices)
    if seen.all():
        return
    rest = o.copy()
    rest.data = me.copy()
    scene.collection.objects.link(rest)
    for ob, drop in ((o, ~seen), (rest, seen)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(drop)], context="FACES")
        bm.to_mesh(ob.data)
        bm.free()


# Where the game's camera gets to (client/src/scene.ts), and a little more for the store pictures.
EYES = np.array(
    [(x, y, z) for x in (X0 * 0.8 - 1, 0, X1 * 0.8 + 1) for y in np.arange(Y0 - 17, Y1 - 6, 2.0) for z in (9.0, 17.0)],
    np.float32,
)


def everything():
    """All that stands in the way, for the line of sight."""
    points, faces = [], []
    for o in groups.values():
        n = len(points)
        points += [(o.matrix_world @ v.co).to_tuple() for v in o.data.vertices]
        faces += [[n + v for v in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(points, faces)


bpy.context.view_layer.update()
TREE = everything()
for name, o in groups.items():
    if name not in ("green", "fan"):
        split_unseen(o, EYES)
print({k: sum(len(p.vertices) - 2 for p in o.data.polygons) for k, o in groups.items()}, "triangles seen", flush=True)
if "--count" in sys.argv:
    c = np.zeros(len(groups["near"].data.materials), int)
    for p in groups["near"].data.polygons:
        c[p.material_index] += len(p.vertices) - 2
    print(sorted(zip(c.tolist(), (m.name for m in groups["near"].data.materials)), reverse=True)[:12])
objects = list(groups.values())
bake.lightmap(
    objects,
    out,
    2048,
    72,
    f"light-{key}",
    {"far": 0.22, "green": 1.5, "fan": 0.6, **{n: 1.3 for n, _, _ in posts}},
    78,
    1.35,
)
if "fan" in groups:
    groups["fan"].location, groups["fan"].rotation_euler = (0, 0, 0), (0, 0, 0)
for name, x, y in posts:
    o = groups[name]
    o.data.transform(Matrix.Translation((-x, -y, -height(x, y))))
bake.export(objects, {}, {}, out, f"hole-{key}", {**{k: k in BUMPS for k in PICTURES}, "props": True})
with open(f"{out}/hole-{key}.json") as f:
    about = json.load(f)
about["fan"] = [FAN[0], FAN[2], -FAN[1], FAN[3]] if "fan" in groups else None
with open(f"{out}/hole-{key}.json", "w") as f:
    json.dump(about, f, indent=1)
print(
    "baked", os.path.getsize(f"{out}/light-{key}.webp") // 1024, os.path.getsize(f"{out}/hole-{key}.glb") // 1024, "KB"
)
