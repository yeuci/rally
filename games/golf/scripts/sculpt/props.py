"""What stands about in the village: every sculpture has its origin on the ground in its middle, one unit is one unit
of the game (a golfer is about 1.5 tall). Not run by itself: build.sh hands it to tooling/clay/sheet.py. village.py
puts copies of them round the holes, and lights them there.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import STEEL, WHITE, Part, flat, paint

WOOD = (0.34, 0.16, 0.065)
BARK = (0.17, 0.085, 0.04)
STRAW = (0.78, 0.50, 0.14)


def part(name, shape, lo, hi, paint, triangles, voxel=0.02, **more):
    # A little room round it: what reaches the box is cut off flat there.
    return Part(name, shape, [v - 0.06 for v in lo], [v + 0.06 for v in hi], paint, (), triangles, voxel, **more)


above = lambda z: lambda P: z - P[:, 2]
around = lambda P: np.arctan2(P[:, 0], -P[:, 1])


def leaves(blobs, amp=0.05, seed=1):
    """A crown of leaves: balls melted into each other, with a rough skin."""
    f = mix(0.16, *[ball(c, r) for c, r in blobs])
    return bump(f, lambda P: amp * np.abs(noise(P, 9, seed)) + amp * 0.8 * noise(P, 22, seed + 3))


def green(dark, light, z0, z1):
    """Lighter towards the top, in patches."""

    def f(P):
        k = np.clip((P[:, 2] - z0) / (z1 - z0) + 0.35 * noise(P, 7, 5), 0, 1)[:, None]
        n = len(P)
        return V(*dark) + (V(*light) - V(*dark)) * k, np.full(n, 0.85), np.zeros(n), np.zeros(n)

    return f


def trunk(h, r, lean=0.0):
    return bump(
        mix(
            0.06,
            cone((0, 0, 0.0), (lean, 0, h), r * 1.25, r * 0.8),
            *[
                cone((0, 0, 0.12), (0.26 * np.sin(a) * r * 9, 0.26 * np.cos(a) * r * 9, -0.02), r * 0.7, r * 0.3)
                for a in (0.4, 2.3, 4.4)
            ]
        ),
        lambda P: 0.012 * np.sin(around(P) * 11 + P[:, 2] * 5),
    )


def tree():
    blobs = [
        ((0, 0, 1.95), 0.62),
        ((0.48, 0.1, 1.72), 0.44),
        ((-0.46, -0.08, 1.70), 0.46),
        ((0.08, -0.45, 1.66), 0.42),
        ((-0.05, 0.46, 1.74), 0.42),
        ((0.14, 0.02, 2.36), 0.42),
    ]
    return [
        part(
            "trunk", trunk(1.5, 0.13), (-0.42, -0.42, -0.02), (0.42, 0.42, 1.6), flat(BARK, 0.9), 70, 0.02, texture=0.5
        ),
        part(
            "crown",
            leaves(blobs),
            (-1.0, -0.95, 1.1),
            (1.0, 0.95, 2.86),
            green((0.035, 0.16, 0.022), (0.19, 0.42, 0.05), 1.3, 2.7),
            380,
            0.025,
            texture=0.7,
        ),
    ]


def poplar():
    f = lambda P: egg((0, 0, 1.75), (0.50, 0.50, 1.42))(P)
    crown = bump(
        f,
        lambda P: 0.075 * np.sin(around(P) * 6 + 2.5 * noise(P, 3)) * np.sin(P[:, 2] * 9 + around(P) * 2)
        + 0.05 * noise(P, 20),
    )
    return [
        part(
            "trunk", trunk(0.7, 0.10), (-0.36, -0.36, -0.02), (0.36, 0.36, 0.8), flat(BARK, 0.9), 44, 0.02, texture=0.5
        ),
        part(
            "crown",
            crown,
            (-0.62, -0.62, 0.28),
            (0.62, 0.62, 3.25),
            green((0.022, 0.12, 0.030), (0.10, 0.30, 0.055), 0.6, 3.0),
            280,
            0.025,
            texture=0.6,
        ),
    ]


def bush():
    blobs = [
        ((0, 0, 0.30), 0.36),
        ((0.34, 0.05, 0.24), 0.27),
        ((-0.33, -0.04, 0.25), 0.28),
        ((0.05, -0.26, 0.22), 0.25),
    ]
    berries = mix(
        0.001,
        *[
            ball((0.62 * np.sin(a) * k, 0.40 * np.cos(a) * k - 0.02, 0.30 + 0.22 * np.sin(a * 2.7)), 0.042)
            for i, a in enumerate(np.arange(11) * 2.4)
            for k in (0.92,)
        ]
    )
    return [
        part(
            "crown",
            leaves(blobs, 0.035, 4),
            (-0.66, -0.55, -0.05),
            (0.66, 0.42, 0.72),
            green((0.03, 0.15, 0.03), (0.16, 0.38, 0.06), 0.0, 0.65),
            240,
            0.018,
            texture=0.7,
        ),
        part(
            "berries",
            berries,
            (-0.66, -0.5, 0.0),
            (0.66, 0.45, 0.62),
            flat((0.80, 0.10, 0.25), 0.3),
            110,
            0.013,
            thin=True,
        ),
    ]


def rock():
    f = both(
        mix(
            0.05,
            turn(box((0, 0, 0.16), (0.42, 0.32, 0.24), 0.12), (0, 0, 0.16), "y", 14),
            turn(box((0.26, 0.08, 0.08), (0.26, 0.24, 0.20), 0.09), (0.26, 0, 0), "z", 35),
        ),
        above(-0.04),
    )
    return [
        part(
            "rock",
            bump(f, lambda P: 0.045 * noise(P, 4, 2) + 0.012 * noise(P, 17, 3)),
            (-0.55, -0.45, -0.04),
            (0.62, 0.45, 0.52),
            paint(
                flat((0.42, 0.41, 0.40), 0.85),
                (lambda P: 0.30 - P[:, 2] + 0.14 * noise(P, 6), (0.20, 0.32, 0.07), 0.95, 0, 0.12),
            ),
            260,
            0.018,
            texture=0.7,
        )
    ]


def barrel():
    r = lambda z: 0.40 + 0.10 * (1 - ((z - 0.46) / 0.46) ** 2)
    body = lambda P: np.maximum(np.hypot(P[:, 0], P[:, 1]) - r(P[:, 2]), np.abs(P[:, 2] - 0.46) - 0.46) * 0.95
    staves = (
        lambda P: -0.014
        * np.exp(-(((np.abs(np.sin(around(P) * 8))) / 0.09) ** 2))
        * (np.hypot(P[:, 0], P[:, 1]) > 0.37)
    )
    lid = tube((0, 0, 0.96), 0.355, 0.10, 0.01)
    f = bump(cut(0.01, body, lid), staves)
    hoops = mix(
        0.001,
        *[
            cut(
                0.001,
                lambda P, z=z: np.maximum(np.hypot(P[:, 0], P[:, 1]) - r(z) - 0.022, np.abs(P[:, 2] - z) - 0.042),
                tube((0, 0, z), r(z) - 0.03, 0.2, 0),
            )
            for z in (0.13, 0.32, 0.60, 0.79)
        ]
    )
    planks = lambda P: np.where(P[:, 2] > 0.85, np.abs((P[:, 0] / 0.17) % 1 - 0.5) * 0.17 - 0.008, 1)
    return [
        part(
            "body",
            f,
            (-0.52, -0.52, 0),
            (0.52, 0.52, 0.94),
            paint(
                flat(WOOD, 0.6),
                (lambda P: 0.2 - noise(P * V(1, 1, 0.12), 20, 3), (0.22, 0.095, 0.035), 0.7, 0, 0.5),
                (planks, (0.08, 0.035, 0.015), 0.8, 0, 0.01),
            ),
            360,
            0.013,
            texture=0.9,
        ),
        part(
            "hoops",
            hoops,
            (-0.54, -0.54, 0.05),
            (0.54, 0.54, 0.87),
            flat((0.30, 0.31, 0.34), 0.4, 1),
            280,
            0.013,
            thin=True,
            texture=0.7,
        ),
    ]


def mushroom():
    cap = cut(
        0.03,
        mix(0.04, egg((0, 0, 0.52), (0.56, 0.56, 0.40)), ring((0, 0, 0.50), 0.46, 0.10)),
        mix(0.05, egg((0, 0, 0.36), (0.45, 0.45, 0.16)), tube((0, 0, 0.1), 0.6, 0.25, 0.02)),
    )
    stem = mix(
        0.08,
        cone((0, 0, 0.05), (0, 0, 0.5), 0.27, 0.17),
        ring((0, 0, 0.36), 0.19, 0.03),
        egg((0, 0, 0.02), (0.31, 0.31, 0.10)),
    )
    spots = (
        [(0, 0.05, 0.17)]
        + [(1.05 + 0.1 * (i % 2), a, 0.10 + 0.03 * (i % 3)) for i, a in enumerate(np.arange(7) * 2 * np.pi / 7)]
        + [(0.62, a, 0.075) for a in np.arange(4) * np.pi / 2 + 0.5]
    )
    dots = mix(
        0.001,
        *[
            ball((0.56 * np.sin(t) * np.cos(a), 0.56 * np.sin(t) * np.sin(a), 0.52 + 0.40 * np.cos(t)), r)
            for t, a, r in spots
        ]
    )
    gills = lambda P: 0.010 * np.sin(around(P) * 40)
    return [
        part(
            "cap",
            cap,
            (-0.6, -0.6, 0.32),
            (0.6, 0.6, 0.94),
            paint(
                flat((0.80, 0.035, 0.03), 0.22),
                (dots, WHITE, 0.35, 0, 0.012),
                (lambda P: P[:, 2] - 0.415, (0.80, 0.66, 0.46), 0.8, 0, 0.02),
            ),
            620,
            0.013,
            texture=1.1,
        ),
        part(
            "stem",
            bump(both(stem, above(0)), lambda P: gills(P) * (P[:, 2] > 0.33)),
            (-0.34, -0.34, 0),
            (0.34, 0.34, 0.5),
            flat((0.86, 0.76, 0.58), 0.7),
            220,
            0.013,
        ),
    ]


def stump():
    f = mix(
        0.05,
        cone((0, 0, 0.0), (0, 0, 0.50), 0.42, 0.36),
        *[
            cone((0.25 * np.sin(a), 0.25 * np.cos(a), 0.16), (0.52 * np.sin(a), 0.52 * np.cos(a), -0.02), 0.13, 0.06)
            for a in np.arange(5) * 1.2566
        ]
    )
    f = both(f, lambda P: np.maximum(P[:, 2] - 0.56, -P[:, 2]))
    f = bump(f, lambda P: 0.018 * np.sin(around(P) * 14 + 2 * noise(P, 5)) * (P[:, 2] < 0.545))
    top = lambda P: 0.55 - P[:, 2]
    rings = lambda P: np.maximum(
        np.abs((np.hypot(P[:, 0], P[:, 1]) + 0.012 * noise(P, 6)) % 0.07 - 0.035) - 0.008, top(P)
    )
    return [
        part(
            "wood",
            f,
            (-0.52, -0.52, 0),
            (0.52, 0.52, 0.56),
            paint(
                flat(BARK, 0.9),
                (lambda P: np.maximum(top(P), np.hypot(P[:, 0], P[:, 1]) - 0.35), (0.70, 0.45, 0.22), 0.7, 0, 0.015),
                (rings, (0.45, 0.24, 0.10), 0.75, 0, 0.008),
            ),
            420,
            0.014,
        )
    ]


def skep():
    """An old beehive, wound out of straw."""
    f = both(egg((0, 0, 0.18), (0.46, 0.46, 0.66)), above(0.08))
    f = bump(f, lambda P: 0.028 * np.abs(np.sin((P[:, 2] + around(P) * 0.0143) * 35)) + 0.004 * np.sin(around(P) * 60))
    f = cut(0.02, f, egg((0, -0.45, 0.24), (0.11, 0.16, 0.09)))
    foot = turn(tube((0, 0, 0.05), 0.52, 0.045, 0.02), (0, 0, 0), "z", 10)
    knob = ring((0, 0, 0.86), 0.05, 0.022)
    return [
        part(
            "straw",
            mix(0.02, f, knob),
            (-0.5, -0.5, 0.08),
            (0.5, 0.5, 0.92),
            paint(flat(STRAW, 0.9), (egg((0, -0.45, 0.24), (0.12, 0.17, 0.10)), (0.05, 0.02, 0.01), 0.9, 0, 0.02)),
            520,
            0.013,
        ),
        part("foot", foot, (-0.54, -0.54, 0), (0.54, 0.54, 0.1), flat(WOOD, 0.7), 80, 0.014, texture=0.6),
    ]


def sack():
    f = mix(
        0.10,
        egg((0, 0, 0.30), (0.42, 0.40, 0.34)),
        egg((0, 0, 0.12), (0.42, 0.40, 0.16)),
        cone((0, 0, 0.55), (0, 0, 0.72), 0.17, 0.10),
    )
    f = mix(0.03, f, cone((0, 0, 0.73), (0, 0, 0.84), 0.09, 0.18))
    f = bump(
        both(f, lambda P: np.maximum(-P[:, 2], P[:, 2] - 0.88)),
        lambda P: 0.018 * np.sin(around(P) * 9 + 3 * noise(P, 4)) * np.clip((P[:, 2] - 0.4) / 0.2, 0, 1)
        + 0.012 * noise(P, 7),
    )
    cord = ring((0, 0, 0.735), 0.105, 0.028)
    # An ear of wheat on the front.
    grain = lambda P: np.minimum.reduce(
        [np.hypot((np.abs(P[:, 0]) - 0.05) / 0.6, P[:, 2] - 0.20 - 0.075 * i) - 0.040 for i in range(4)]
        + [np.maximum(np.abs(P[:, 0]) - 0.011, np.abs(P[:, 2] - 0.27) - 0.19)]
    )
    return [
        part(
            "cloth",
            f,
            (-0.46, -0.44, 0),
            (0.46, 0.44, 0.88),
            paint(
                flat((0.72, 0.60, 0.42), 0.95),
                (lambda P: np.maximum(grain(P), P[:, 1]), (0.50, 0.24, 0.05), 0.95, 0, 0.012),
            ),
            420,
            0.014,
        ),
        part(
            "cord", cord, (-0.15, -0.15, 0.7), (0.15, 0.15, 0.77), flat((0.40, 0.08, 0.04), 0.8), 80, 0.010, thin=True
        ),
    ]


def bale():
    """Straw, tied twice."""
    f = box((0, 0, 0.38), (0.82, 0.40, 0.38), 0.07)
    f = bump(
        f,
        lambda P: 0.014 * noise(P * V(0.25, 1, 1), 46, 2)
        + 0.020 * noise(P, 9, 6)
        - 0.030 * np.exp(-(((np.abs(P[:, 0]) - 0.38) / 0.025) ** 2)),
    )
    tie = lambda P: np.abs(np.abs(P[:, 0]) - 0.38) - 0.018
    return [
        part(
            "straw",
            f,
            (-0.84, -0.42, 0),
            (0.84, 0.42, 0.78),
            paint(
                flat(STRAW, 0.95),
                (lambda P: 0.15 - noise(P * V(0.25, 1, 1), 30, 8), (0.55, 0.32, 0.08), 0.95, 0, 0.4),
                (tie, (0.36, 0.06, 0.04), 0.8, 0, 0.01),
            ),
            380,
            0.016,
        )
    ]


def crate():
    f = box((0, 0, 0.30), (0.40, 0.30, 0.30), 0.012)
    f = cut(0.004, f, box((0, 0, 0.36), (0.35, 0.25, 0.30), 0.01))
    gaps = lambda P: np.maximum(
        np.abs((P[:, 2] / 0.2) % 1 - 0.5) * 0.2 - 0.012, -(np.maximum(np.abs(P[:, 0]) - 0.36, np.abs(P[:, 1]) - 0.26))
    )
    f = cut(
        0.004,
        f,
        lambda P: np.maximum(
            np.abs(((P[:, 2] + 0.1) / 0.2) % 1 - 0.5) * 0.2 - 0.012,
            np.minimum(np.abs(P[:, 0]) - 0.33, np.abs(P[:, 1]) - 0.23),
        ),
    )
    apples = mix(
        0.002,
        *[
            egg((x, y, 0.50 + 0.03 * ((i * 7) % 3)), (0.105, 0.105, 0.098))
            for i, (x, y) in enumerate([(x, y) for x in (-0.24, -0.08, 0.09, 0.25) for y in (-0.15, 0.0, 0.15)])
        ]
    )
    red = paint(flat((0.70, 0.05, 0.02), 0.25), (lambda P: 0.1 - noise(P, 5, 9), (0.70, 0.45, 0.04), 0.3, 0, 0.5))
    return [
        part(
            "wood",
            f,
            (-0.42, -0.32, 0),
            (0.42, 0.32, 0.62),
            paint(
                flat((0.55, 0.32, 0.14), 0.8),
                (lambda P: 0.2 - noise(P * V(0.2, 0.2, 1), 34, 3), (0.40, 0.21, 0.08), 0.8, 0, 0.5),
            ),
            240,
            0.012,
        ),
        part("apples", apples, (-0.38, -0.28, 0.38), (0.38, 0.28, 0.68), red, 260, 0.012),
    ]


def flowers():
    rng = np.random.default_rng(3)
    spots = [
        (0, 0, 0.36),
        (0.20, 0.08, 0.28),
        (-0.19, 0.06, 0.31),
        (0.07, -0.19, 0.25),
        (-0.12, -0.15, 0.22),
        (0.10, 0.22, 0.33),
        (-0.27, -0.10, 0.20),
    ]
    stems = mix(0.004, *[cone((x * 0.4, y * 0.4, 0), (x, y, z), 0.016, 0.012) for x, y, z in spots])
    blades = mix(
        0.004,
        *[
            cone(
                (0.1 * np.sin(a), 0.1 * np.cos(a), 0),
                (0.32 * np.sin(a), 0.32 * np.cos(a), 0.13 + 0.05 * (i % 3)),
                0.034,
                0.008,
                1.0,
            )
            for i, a in enumerate(np.arange(9) * 0.7)
        ]
    )

    def bloom(x, y, z):
        petals = [
            egg((x + 0.052 * np.cos(a), y + 0.052 * np.sin(a), z), (0.042, 0.042, 0.022))
            for a in np.arange(5) * 1.2566 + x * 9
        ]
        return mix(0.006, *petals)

    blooms = mix(0.001, *[bloom(*s) for s in spots])
    hearts = mix(0.001, *[ball((x, y, z + 0.014), 0.028) for x, y, z in spots])
    tone = lambda P: np.sin(P[:, 0] * 14 + 1) + np.sin(P[:, 1] * 17)
    return [
        part(
            "green",
            mix(0.004, stems, blades),
            (-0.36, -0.36, 0),
            (0.36, 0.36, 0.38),
            flat((0.10, 0.30, 0.04), 0.8),
            76,
            0.010,
            thin=True,
            texture=0.6,
        ),
        part(
            "blooms",
            blooms,
            (-0.38, -0.30, 0.16),
            (0.32, 0.33, 0.40),
            paint(
                flat((0.92, 0.90, 0.86), 0.7),
                (tone, (0.92, 0.42, 0.62), 0.7, 0, 0.05),
                (hearts, (0.95, 0.55, 0.02), 0.7, 0, 0.008),
            ),
            126,
            0.0085,
            texture=0.8,
        ),
    ]


def tuft():
    blades = mix(
        0.004,
        *[
            cone(
                (0.05 * np.sin(a), 0.05 * np.cos(a), 0),
                ((0.10 + 0.05 * (i % 3)) * np.sin(a), (0.10 + 0.05 * (i % 3)) * np.cos(a), 0.18 + 0.05 * ((i * 5) % 4)),
                0.030,
                0.007,
            )
            for i, a in enumerate(np.arange(8) * 0.785 + 0.2)
        ]
    )
    return [
        part(
            "green",
            blades,
            (-0.24, -0.24, 0),
            (0.24, 0.24, 0.36),
            green((0.06, 0.20, 0.025), (0.28, 0.46, 0.08), 0, 0.3),
            56,
            0.010,
            thin=True,
            texture=0.5,
        )
    ]


def sign():
    """A finger post."""
    post = bump(tube((0, 0, 0.62), 0.055, 0.62, 0.015), lambda P: 0.004 * noise(P * V(1, 1, 0.2), 30))
    arm = lambda z, s: mix(
        0.002,
        box((s * 0.20, -0.05, z), (0.30, 0.022, 0.085), 0.012),
        turn(box((s * 0.50, -0.05, z), (0.06, 0.022, 0.06), 0.010), (s * 0.50, -0.05, z), "y", 45),
    )
    boards = mix(0.001, arm(1.05, 1), arm(0.80, -1))
    lines = lambda P: np.maximum(
        np.minimum(np.abs(P[:, 2] - 1.05), np.abs(P[:, 2] - 0.80)) - 0.014, np.abs(np.abs(P[:, 0]) - 0.22) - 0.17
    )
    return [
        part("post", post, (-0.07, -0.07, 0), (0.07, 0.07, 1.25), flat(BARK, 0.8), 70, 0.012, texture=0.7),
        part(
            "boards",
            boards,
            (-0.6, -0.09, 0.68),
            (0.6, 0.0, 1.17),
            paint(flat((0.86, 0.80, 0.66), 0.7), (lines, (0.10, 0.06, 0.03), 0.8, 0, 0.008)),
            180,
            0.010,
        ),
    ]


CAST = {
    f.__name__: f
    for f in (tree, poplar, bush, rock, barrel, mushroom, stump, skep, sack, bale, crate, flowers, tuft, sign)
}
