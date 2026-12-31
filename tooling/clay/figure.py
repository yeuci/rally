"""figure: the parts people share, sculpted to fit the KayKit adventurers' skeleton (T-pose, arms along x at ARM_Z).

A character is a list of Part. `build` turns it into detailed Blender objects; character.py makes the light, skinned
model out of those. Parts that wear a player's colour are sculpted in light grey and marked `seat=1`: the game tints them.
"""

import time
from dataclasses import dataclass
from typing import Callable, Sequence

import bpy
import numpy as np

from clay import V, ball, both, box, cone, cut, egg, grow, mesh, mirror, mix, noise, ring, ringx, turn, bump

HEAD_Z = 1.66
ARM_Z = 1.107

SKIN = (0.86, 0.50, 0.34)
WHITE = (0.90, 0.88, 0.84)
BLACK = (0.02, 0.02, 0.028)
GOLD = (0.95, 0.62, 0.20)
STEEL = (0.62, 0.64, 0.68)
# Cloth in a player's colour: the game multiplies it.
SEAT = (0.80, 0.80, 0.80)

ARM = ("upperarm", "lowerarm", "wrist", "hand", "chest")
TORSO = ("spine", "chest", "hips")
LEG = ("hips", "upperleg", "lowerleg", "foot")
FOOT = ("foot", "toes", "lowerleg")


@dataclass
class Part:
    name: str
    shape: Callable
    lo: Sequence[float]
    hi: Sequence[float]
    paint: Callable
    bones: Sequence[str]
    # Triangles in the light model, and the voxel the sculpture is meshed at.
    triangles: int
    voxel: float
    # Thin or small: baked from close by, on less of the texture.
    thin: bool = False
    # Share of the texture, against its size.
    texture: float = 1.0


# --- paint: P -> (colour, roughness, metal, seat) ---


def flat(color, rough, metal=0.0, seat=0.0):
    def f(P):
        n = len(P)
        return np.tile(V(*color), (n, 1)), np.full(n, rough), np.full(n, metal), np.full(n, seat)

    return f


def paint(base, *over):
    """`over`: (shape, colour, roughness, metal, softness[, seat]) painted where the shape is."""

    def f(P):
        c, r, m, s = base(P)
        for shape, color, rough, metal, soft, *seat in over:
            k = np.clip(0.5 - shape(P) / soft, 0, 1)
            c = c + (V(*color) - c) * k[:, None]
            r = r + (rough - r) * k
            m = m + (metal - m) * k
            s = s + ((seat[0] if seat else 0.0) - s) * k
        return c, r, m, s

    return f


# --- the head ---

skull = mix(
    0.10,
    egg((0, 0, HEAD_Z + 0.02), (0.47, 0.44, 0.44)),
    mirror(egg((0.2, -0.15, HEAD_Z - 0.16), (0.25, 0.25, 0.22))),
    egg((0, -0.12, HEAD_Z - 0.26), (0.24, 0.24, 0.14)),
)
ear = mirror(
    cut(
        0.03,
        egg((0.475, 0.02, HEAD_Z - 0.03), (0.065, 0.10, 0.125)),
        egg((0.525, -0.03, HEAD_Z - 0.03), (0.035, 0.055, 0.075)),
    )
)
sockets = mirror(egg((0.17, -0.47, HEAD_Z + 0.045), (0.125, 0.10, 0.15)))
neck = cone((0, 0.02, 1.16), (0, 0.02, 1.4), 0.15, 0.17)
nose = egg((0, -0.455, HEAD_Z - 0.055), (0.075, 0.065, 0.06))


def smile(width=0.155, thick=0.021, z=-0.06):
    """A groove for the mouth."""
    return both(
        turn(ring((0, -0.41, HEAD_Z + z), width, thick), (0, -0.41, HEAD_Z + z), "x", 90),
        box((0, -0.4, HEAD_Z + z - 0.2), (0.2, 0.3, 0.135)),
    )


def head(mouth=None, nose=nose, ears=True):
    face = cut(0.05, skull, sockets)
    if mouth is not None:
        face = cut(0.03, face, mouth)
    return mix(0.03, face, *([ear] if ears else []), nose, neck)


cheeks = mirror(ball((0.29, -0.36, HEAD_Z - 0.12), 0.055))
ear_hollow = mirror(egg((0.525, -0.03, HEAD_Z - 0.03), (0.03, 0.05, 0.07)))


def skin(mouth=None, tone=SKIN):
    c = np.array(tone)
    blush = tuple(np.clip(c * V(1.0, 0.56, 0.6), 0, 1))
    over = [(cheeks, blush, 0.5, 0, 0.16), (ear_hollow, tuple(c * V(0.84, 0.6, 0.6)), 0.5, 0, 0.05)]
    if mouth is not None:
        over.append((mouth, (0.35, 0.06, 0.05), 0.5, 0, 0.02))
    return paint(flat(tone, 0.48), *over)


eyes = mirror(egg((0.17, -0.385, HEAD_Z + 0.045), (0.112, 0.075, 0.138)))


def gaze(iris=(0.30, 0.115, 0.03), lid=0.115, lid_slope=0.0):
    """Eyeballs: white, iris, pupil, two highlights, and the shade of the upper lid (`lid`: its height)."""

    def f(P):
        n = len(P)
        side = np.sign(P[:, 0])
        c = np.tile(V(0.93, 0.93, 0.92), (n, 1))
        x = np.abs(P[:, 0]) - 0.160
        z = P[:, 2] - (HEAD_Z + 0.035)
        front = P[:, 1] < -0.38
        d = np.hypot(x, z * 0.92)

        def dot(c, color, d, radius):
            k = np.clip((radius - d) / 0.005 + 0.5, 0, 1) * front
            return c + (color - c) * k[:, None]

        c = dot(c, V(*iris) * 0.15, d, 0.086)
        c = dot(c, V(*iris) * (1 + 0.9 * np.clip(-z / 0.08, 0, 1))[:, None], d, 0.075)
        c = dot(c, V(0.010, 0.007, 0.007), d, 0.049)
        c = dot(c, V(1, 1, 1), np.hypot(P[:, 0] - side * 0.160 - 0.030, z - 0.040), 0.023)
        c = dot(c, V(0.8, 0.8, 0.8), np.hypot(P[:, 0] - side * 0.160 + 0.030, z + 0.038), 0.010)
        shade = np.clip((z - lid - lid_slope * x) / 0.012 + 0.5, 0, 1)
        return c * (1 - 0.55 * shade)[:, None], np.full(n, 0.08), np.zeros(n), np.zeros(n)

    return f


def brows(inner=0.292, middle=0.300, outer=0.250, thick=1.0):
    """Eyebrows by the heights of their three points: low inner ends look cross, high ones worried."""
    a, b, c = (0.095, -0.448, HEAD_Z + inner), (0.175, -0.430, HEAD_Z + middle), (0.262, -0.385, HEAD_Z + outer)
    return mirror(mix(0.012, cone(a, b, 0.019 * thick, 0.025 * thick), cone(b, c, 0.025 * thick, 0.013 * thick)))


def hair(front=0.22, back=0.22, tuft=0.009, strands=17, size=0.038):
    """A cap of hair: the hairline `front` over the brow, down to `back` under the middle of the head."""
    cap = both(
        grow(skull, size), lambda P: -np.minimum(P[:, 1] + 0.22 - np.maximum(0, P[:, 2] - (HEAD_Z + front)) * 1.4, 9)
    )
    lines = lambda P: tuft * np.abs(np.sin(np.arctan2(P[:, 0], P[:, 1]) * strands + P[:, 2] * 5 + 1.5 * noise(P, 5)))
    return bump(both(cap, lambda P: (HEAD_Z - back) + 0.1 * np.abs(P[:, 0]) - P[:, 2]), lambda P: lines(P) - tuft * 0.45)


# --- cloth ---


def folds(axis, at, amp, k, width):
    """Creases across a sleeve ("x") or a coat or trouser leg ("z"), around `at`."""

    def f(P):
        along = np.abs(P[:, 0]) if axis == "x" else P[:, 2]
        return (
            amp
            * np.sin((P[:, 0] if axis == "x" else P[:, 2]) * k + 2.2 * noise(P, 7, 3) + 2.6 * P[:, 1])
            * np.exp(-(((along - at) / width) ** 2))
        )

    return f


def torso(belly=0.335, chest=0.235, flare=0.355, depth=0.80, shoulder=0.135):
    """Hips to shoulders."""
    return mix(
        0.09,
        cone((0, 0.01, 0.60), (0, 0.01, 1.02), belly, chest, depth),
        cone((-0.14, 0, 1.10), (0.14, 0, 1.10), shoulder, shoulder),
        mix(0.02, cone((0, 0.01, 0.52), (0, 0.01, 0.56), flare, flare - 0.005, depth)),
    )


def front_of(shape, z, x=0.0):
    """The y where the front of `shape` is, at (x, z)."""
    y = np.linspace(-0.9, 0, 600, dtype=np.float32)
    P = np.stack([np.full(600, x, np.float32), y, np.full(600, z, np.float32)], 1)
    return float(y[np.argmax(shape(P) < 0)])


def button(shape, x, z, r=0.031):
    y = front_of(shape, z, x)
    dish = cut(0.006, egg((x, y, z), (r, 0.022, r)), egg((x, y - 0.026, z), (r * 0.62, 0.012, r * 0.62)))
    return mix(0.004, dish, ball((x, y - 0.012, z), r * 0.26))


def belt(shape, z, half=0.034, out=0.016):
    return both(grow(shape, out), lambda P: np.abs(P[:, 2] - z) - half)


def buckle(shape, z, w=0.062, h=0.05):
    y = front_of(shape, z)
    return cut(
        0.006,
        box((0, y - 0.02, z), (w, 0.018, h), 0.012),
        box((0, y - 0.04, z), (w * 0.58, 0.02, h * 0.52), 0.008),
    )


# --- limbs (each `mirror`ed: one shape is both sides) ---


def sleeve(r0=0.128, r1=0.108, r2=0.112, end=0.70, crease=0.008):
    mid = (0.20 + end) / 2
    return mirror(
        bump(
            mix(
                0.05,
                cone((0.20, 0, ARM_Z), (mid, 0.012, ARM_Z), r0, r1),
                cone((mid, 0.012, ARM_Z), (end, 0, ARM_Z), r1, r2),
            ),
            lambda P: folds("x", mid, crease, 62, 0.08)(P) + 0.003 * noise(P, 11, 5),
        )
    )


def cuff(at=0.69, half=0.034, r=0.126):
    return mirror(
        both(cone((at - half, 0, ARM_Z), (at + half, 0, ARM_Z), r, r), lambda P: np.abs(P[:, 0] - at) - half)
    )


def cuff_ring(at, r=0.118, thick=0.012):
    return mirror(ringx((at, 0, ARM_Z), r, thick))


def hand(size=1.0, stitched=True):
    """A mitten of a hand: palm, three fingers, thumb."""
    s = size
    x = lambda v: 0.72 + (v - 0.72) * s
    r = lambda v: v * s
    shape = mix(
        0.032 * s,
        egg((x(0.815), 0, ARM_Z), (r(0.085), r(0.085), r(0.07))),
        cone((x(0.86), r(-0.052), ARM_Z), (x(0.94), r(-0.06), ARM_Z - 0.007), r(0.037), r(0.034)),
        cone((x(0.86), 0, ARM_Z + 0.003), (x(0.955), 0, ARM_Z - 0.005), r(0.039), r(0.036)),
        cone((x(0.86), r(0.052), ARM_Z), (x(0.935), r(0.058), ARM_Z - 0.007), r(0.036), r(0.033)),
        cone((x(0.80), r(-0.06), ARM_Z - 0.007), (x(0.845), r(-0.135), ARM_Z - 0.012), r(0.037), r(0.034)),
        cone((0.70, 0, ARM_Z), (x(0.77), 0, ARM_Z), 0.072 * min(s, 1.15), 0.062 * s),
    )
    if not stitched:
        return mirror(shape)
    seams = lambda P: np.exp(-(((np.abs(P[:, 1]) - 0.026 * s) / 0.005) ** 2)) * (P[:, 2] > ARM_Z + 0.013) * (P[:, 0] < x(0.86))
    return mirror(bump(shape, lambda P: -0.004 * seams(P)))


def trousers(thigh=0.175, ankle=0.135, bottom=0.10, seat=(0.30, 0.225, 0.14), crease=0.008):
    leg = mirror(
        bump(
            cone((0.13, 0, 0.47), (0.165, 0, 0.15), thigh, ankle),
            lambda P: folds("z", 0.19, crease, 70, 0.07)(P)
            + 0.003 * noise(P, 10, 2)
            - 0.003 * np.exp(-((P[:, 0] - 0.166) ** 2) / 5e-5) * (P[:, 1] < 0),
        )
    )
    return mix(0.03, both(leg, lambda P: bottom - P[:, 2]), egg((0, 0.01, 0.50), seat))


def shoe(size=1.0, up=0.10):
    s = size
    return mirror(
        both(
            mix(
                0.05,
                egg((0.175, -0.115 * s, 0.075), (0.128 * s, 0.185 * s, up)),
                egg((0.172, 0.02, 0.10), (0.105 * s, 0.12 * s, up)),
            ),
            lambda P: 0.028 - P[:, 2],
        )
    )


def sole(size=1.0, half=0.02):
    s = size
    return mirror(
        both(
            mix(
                0.05,
                egg((0.175, -0.118 * s, 0.03), (0.142 * s, 0.2 * s, 0.07)),
                egg((0.172, 0.025, 0.03), (0.115 * s, 0.13 * s, 0.07)),
            ),
            lambda P: np.abs(P[:, 2] - half - 0.004) - half,
        )
    )


HEAD_BOX = ((-0.62, -0.62, 1.08), (0.62, 0.55, 2.22))
EYE_BOX = ((-0.32, -0.5, 1.5), (0.32, -0.28, 1.9))
BROW_BOX = ((-0.34, -0.54, 1.80), (0.34, -0.32, 2.06))
ARM_BOX = ((-0.90, -0.2, 0.90), (0.90, 0.2, 1.31))
HAND_BOX = ((-1.08, -0.22, 0.95), (1.08, 0.16, 1.26))
LEG_BOX = ((-0.40, -0.32, 0.04), (0.40, 0.32, 0.72))
FOOT_BOX = ((-0.38, -0.40, -0.03), (0.38, 0.22, 0.24))


def build(parts, material):
    """The detailed sculpture: one Blender object per part, its paint in point colours."""
    out = []
    for p in parts:
        t = time.time()
        lo, hi = V(*p.lo), V(*p.hi)
        middle, half = (lo + hi) / 2, (hi - lo) / 2 - 1.5 * p.voxel
        # Whatever reaches out of its box is cut off flat there (a neck inside a collar).
        shape = both(p.shape, lambda P: (np.abs(P - middle) - half).max(axis=1))
        points, quads, tris = mesh(shape, p.lo, p.hi, p.voxel)
        assert len(points), f"{p.name}: nothing there"
        me = bpy.data.meshes.new(p.name)
        me.from_pydata(points.tolist(), [], quads.tolist() + tris.tolist())
        me.shade_smooth()
        n = np.empty(len(points) * 3, np.float32)
        me.vertices.foreach_get("normal", n)
        outside = shape((points + n.reshape(-1, 3) * p.voxel).astype(np.float32))
        assert np.median(outside) > 0, f"{p.name} is inside out"
        reach = np.concatenate([lo + 2 * p.voxel - points.min(0), points.max(0) - hi + 2 * p.voxel])
        cropped = " ".join(side for side, r in zip(("-x", "-y", "-z", "+x", "+y", "+z"), reach) if r > 0)
        color, rough, metal, seat = p.paint(points.astype(np.float32))
        one = np.ones(len(points))
        for name, rgb in (("col", color.T), ("orm", (seat, rough, metal))):
            a = me.color_attributes.new(name, "FLOAT_COLOR", "POINT")
            a.data.foreach_set("color", np.stack([*rgb, one], 1).astype(np.float32).ravel())
        o = bpy.data.objects.new(p.name, me)
        bpy.context.scene.collection.objects.link(o)
        me.materials.append(material)
        o["triangles"], o["bones"], o["thin"], o["texture"] = p.triangles, ",".join(p.bones), p.thin, p.texture
        out.append(o)
        print(f"  {p.name:10} {len(points):7} points {time.time() - t:.1f}s{'  cropped at ' + cropped if cropped else ''}", flush=True)
    return out
