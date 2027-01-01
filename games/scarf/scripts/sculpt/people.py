"""Loose Thread's cast. Not run by itself: build.sh hands it to tooling/clay/character.py, and tooling/clay/preview.py
renders it. A player's colour goes where the paint says `seat`. Everybody wears the beginning of their scarf: the rest
of it the game draws.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import *

Z = HEAD_Z
ICING = (0.93, 0.91, 0.88)
RED = (0.72, 0.035, 0.035)
below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
WOOL = flat(SEAT, 0.92, 0, 1)
CLOTH = flat(SEAT, 0.82, 0, 1)
round_ = lambda P: np.arctan2(P[:, 0], -P[:, 1])
stripes = lambda along, w: lambda P: np.abs((along(P) / w) % 1 - 0.5) * w - w / 4
ribs = lambda n, deep=0.008: lambda P: deep * np.abs(np.sin(round_(P) * n)) + 0.002 * np.sin(P[:, 2] * 260)


def scarf(r=0.235, thick=0.088, deep=1.0, y=0.0):
    """Twice round the neck, and off over the shoulder behind, where the game goes on with it."""
    wrap = mix(
        0.025,
        turn(ring((0, y, 1.235), r, thick, (1.10, deep, 1)), (0, y, 1.235), "x", 6),
        turn(ring((0, y, 1.335), r - 0.015, thick * 0.9, (1.10, deep, 1)), (0, y, 1.335), "x", -7),
    )
    knot = mix(
        0.03,
        egg((0.06, y + r * deep + 0.035, 1.25), (0.13, 0.085, 0.115)),
        cone((0.03, y + r * deep + 0.05, 1.22), (0.0, y + r * deep + 0.10, 1.02), 0.105, 0.125, 0.5),
    )

    def knit(P):
        # Stitches that lie in rows along the scarf.
        a = round_(P) * 22
        row = (P[:, 2] + 0.05 * np.sin(round_(P) * 2)) * 46
        return 0.011 * np.abs(np.sin(a + np.abs((row % 2) - 1) * 1.6)) + 0.006 * np.abs(np.sin(row * np.pi / 2))

    return Part(
        "scarf",
        bump(mix(0.02, wrap, knot), knit),
        (-0.44, -0.46, 0.88),
        (0.44, 0.52, 1.50),
        paint(
            WOOL,
            (lambda P: np.maximum(stripes(round_, 1.5708)(P) * 0.3 + 0.045, P[:, 2] - 9), ICING, 0.92, 0, 0.012),
        ),
        ("chest",),
        860,
        0.0072,
        texture=1.2,
    )


def mittens(size=1.0):
    return mirror(
        bump(
            mix(
                0.03,
                egg((0.865, 0.0, ARM_Z), (0.135 * size, 0.108 * size, 0.085 * size)),
                cone((0.82, -0.07, ARM_Z), (0.875, -0.155, ARM_Z - 0.01), 0.048 * size, 0.045 * size),
            ),
            lambda P: 0.004 * np.sin(P[:, 0] * 120),
        )
    )


def ginger():
    """Out of the oven at noon and on the run ever since. Somebody has already had a bite."""
    crumb = (0.46, 0.175, 0.045)
    dark = (0.27, 0.085, 0.022)
    deep = 0.185
    flat_ = lambda f, d=deep: lambda P: np.maximum(f(P), np.abs(P[:, 1]) - d)
    # Cut out of dough with a cutter: an outline, and edges the oven made round.
    puffed = lambda f: lambda P: (
        np.sqrt(np.maximum(f(P) + 0.13, 0) ** 2 + np.maximum(np.abs(P[:, 1]) - deep + 0.13, 0) ** 2)
        + np.minimum(np.maximum(f(P) + 0.13, np.abs(P[:, 1]) - deep + 0.13), 0)
        - 0.13
    )
    disc = lambda P: np.hypot(P[:, 0], P[:, 2] - Z - 0.06) - 0.525
    bite = lambda P: np.min(
        [np.hypot(P[:, 0] - x, P[:, 2] - z) - r for x, z, r in ((-0.44, 2.20, 0.15), (-0.27, 2.28, 0.13))], axis=0
    )
    grain = lambda P: 0.010 * noise(P, 9) + 0.005 * noise(P, 28) - 0.014 * (noise(P, 17, 4) > 0.72)
    face = bump(cut(0.015, puffed(disc), bite), grain)
    trunk = lambda P: mix(
        0.10,
        cone((0, 0, 0.60), (0, 0, 1.08), 0.335, 0.245, 1.0),
        cone((-0.16, 0, 1.107), (0.16, 0, 1.107), 0.155, 0.155),
    )(P * V(1, 0, 1))
    limb = lambda a, b, r0, r1: lambda P: cone(a, b, r0, r1)(P * V(1, 0, 1))
    arm = bump(puffed(mirror(limb((0.18, 0, ARM_Z), (0.86, 0, ARM_Z), 0.155, 0.175))), grain)
    leg = bump(puffed(mirror(limb((0.155, 0, 0.55), (0.190, 0, 0.175), 0.170, 0.175))), grain)
    front = -deep - 0.004
    # Icing, squeezed on in lines.
    line = lambda pts, r=0.019: mix(0.004, *[cone(a, b, r, r) for a, b in zip(pts, pts[1:])])
    wave = lambda x, z, n: [(x(t), front, z(t)) for t in np.linspace(0, 1, n)]
    rim = line([(0.455 * np.sin(a), front, Z + 0.06 + 0.455 * np.cos(a)) for a in np.linspace(-0.32, 5.55, 60)], 0.016)
    grin = line([(0.235 * np.sin(a), front, Z + 0.03 - 0.235 * np.cos(a)) for a in np.linspace(-0.95, 0.95, 14)], 0.021)
    brow = mirror(line([(0.10, front, Z + 0.285), (0.17, front, Z + 0.325), (0.255, front, Z + 0.285)], 0.019))
    zig = lambda n, a, b: [
        (a[0] + (b[0] - a[0]) * i / n, a[2] + (b[2] - a[2]) * i / n, (-1) ** i) for i in range(n + 1)
    ]
    cuffs = mirror(
        line([(0.735 + 0.030 * s, front, z) for _, z, s in zig(7, (0, 0, ARM_Z - 0.155), (0, 0, ARM_Z + 0.155))], 0.018)
    )
    anklets = mirror(line([(x, front, 0.235 + 0.030 * s) for x, _, s in zig(7, (0.022, 0, 0), (0.345, 0, 0))], 0.018))
    hem = line([(x, front, 0.625 + 0.032 * s) for x, _, s in zig(13, (-0.315, 0, 0), (0.315, 0, 0))], 0.018)
    both_sides = lambda f: lambda P: f(np.stack([P[:, 0], -np.abs(P[:, 1]), P[:, 2]], 1))
    drops = mix(0.001, *[egg((0, front, z), (0.060, 0.062, 0.060)) for z in (0.755, 0.925)])
    ball_ = mirror(egg((0.165, front + 0.01, Z + 0.10), (0.098, 0.050, 0.122)))
    iris = mirror(lambda P: np.maximum(np.hypot(P[:, 0] - 0.155, P[:, 2] - Z - 0.085) - 0.060, P[:, 1]))
    glint = mirror(lambda P: np.maximum(np.hypot(P[:, 0] - 0.180, P[:, 2] - Z - 0.115) - 0.019, P[:, 1]))
    cheek = mirror(lambda P: np.maximum(np.hypot(P[:, 0] - 0.325, P[:, 2] - Z + 0.055) - 0.045, P[:, 1]))

    def dough(shape):
        def f(P):
            # Darker where it is thin and got the most heat.
            k = np.clip(1 + shape(P * V(1, 0, 1)) / 0.085, 0, 1)[:, None] ** 2
            s = np.clip(noise(P, 13) * 0.5 + 0.5, 0, 1)[:, None] * 0.18
            c = V(*crumb) * (1.05 - s) * (1 - k * 0.75) + V(*dark) * k * 0.75
            n = len(P)
            return c, np.full(n, 0.82), np.zeros(n), np.zeros(n)

        return f

    icing = flat(ICING, 0.38)
    return [
        Part(
            "head",
            face,
            (-0.58, -0.24, 1.12),
            (0.58, 0.24, 2.28),
            paint(
                dough(disc),
                (lambda P: bite(P) - 0.02, (0.66, 0.32, 0.11), 0.9, 0, 0.02),
                (cheek, (0.80, 0.20, 0.12), 0.7, 0, 0.09),
            ),
            ("head",),
            900,
            0.0085,
            texture=1.3,
        ),
        Part(
            "eyes",
            ball_,
            (-0.29, -0.26, 1.60),
            (0.29, -0.08, 1.92),
            paint(
                flat((0.95, 0.94, 0.92), 0.2),
                (iris, (0.016, 0.010, 0.008), 0.08, 0, 0.005),
                (glint, (1, 1, 1), 0.08, 0, 0.004),
            ),
            ("head",),
            240,
            0.0035,
            texture=2.2,
        ),
        Part(
            "piping",
            mix(0.004, both(rim, lambda P: -(bite(P) - 0.03)), grin, brow),
            (-0.52, -0.24, 1.18),
            (0.52, -0.12, 2.24),
            icing,
            ("head",),
            900,
            0.0055,
            True,
        ),
        Part(
            "body",
            bump(puffed(trunk), grain),
            (-0.44, -0.24, 0.22),
            (0.44, 0.24, 1.32),
            dough(trunk),
            TORSO,
            520,
            0.0075,
        ),
        Part(
            "arm",
            arm,
            (-1.10, -0.24, 0.88),
            (1.10, 0.24, 1.34),
            dough(lambda P: np.abs(P[:, 2] - ARM_Z) - 0.16),
            ARM,
            460,
            0.007,
        ),
        Part(
            "leg",
            leg,
            (-0.42, -0.24, -0.03),
            (0.42, 0.24, 0.74),
            dough(lambda P: np.abs(np.abs(P[:, 0]) - 0.18) - 0.17),
            LEG + ("toes",),
            460,
            0.007,
        ),
        Part("hem", both_sides(hem), (-0.37, -0.24, 0.55), (0.37, 0.24, 0.70), icing, TORSO, 360, 0.005, True),
        Part("cuffs", both_sides(cuffs), (-0.80, -0.24, 0.90), (0.80, 0.24, 1.32), icing, ARM, 420, 0.005, True),
        Part("anklets", both_sides(anklets), (-0.40, -0.24, 0.16), (0.40, 0.24, 0.32), icing, LEG, 360, 0.005, True),
        # Sugar on the gumdrops.
        Part(
            "gumdrops",
            bump(drops, lambda P: 0.004 * noise(P, 90)),
            (-0.09, -0.28, 0.66),
            (0.09, -0.10, 1.02),
            flat(SEAT, 0.35, 0, 1),
            TORSO,
            180,
            0.0045,
        ),
        scarf(0.215, 0.090),
    ]


def ewe():
    """Recognised the wool at once. She wants it back."""
    fleece = (0.90, 0.87, 0.80)
    shade = (0.62, 0.55, 0.47)
    hide = (0.085, 0.066, 0.064)

    def curls(k, deep, seed=0):
        """Ringlets, side by side: round bumps with a swirl in each."""

        def f(P):
            # Off the straight and narrow, or they stand in ranks.
            q = P @ np.float32([[0.80, 0.36, -0.48], [-0.60, 0.48, -0.64], [0.0, 0.80, 0.60]]) * k
            q = q + 0.55 * np.stack([noise(P, k * 0.45, seed + i) for i in range(3)], 1)
            q[:, 0] += 0.5 * (np.floor(q[:, 1]) % 2)
            q[:, 2] += 0.5 * (np.floor(q[:, 0]) % 2)
            d = np.linalg.norm(q - np.floor(q) - 0.5, axis=1)
            return deep * np.clip(1 - (d / 0.62) ** 2, 0, 1) ** 0.7 + deep * 0.16 * np.sin(d * 24)

        return f

    def wool(k, deep, seed=0):
        def f(P):
            h = np.clip(curls(k, 1.0, seed)(P), 0, 1)[:, None]
            n = len(P)
            return V(*shade) * (1 - h) + V(*fleece) * h, np.full(n, 0.95), np.zeros(n), np.zeros(n)

        return f

    fluffy = lambda f, k=8.5, deep=0.050, seed=0: bump(grow(f, -deep * 0.3), curls(k, deep, seed))
    muzzle = mix(
        0.08,
        cut(0.05, grow(skull, -0.015), sockets),
        egg((0, -0.44, Z - 0.17), (0.20, 0.17, 0.155)),
    )
    grin = turn(ring((0, -0.56, Z - 0.155), 0.085, 0.013), (0, -0.56, Z - 0.155), "x", 90)
    grin = both(grin, lambda P: P[:, 2] - (Z - 0.185))
    nostril = mirror(ball((0.055, -0.598, Z - 0.125), 0.020))
    face = mix(0.03, cut(0.02, cut(0.015, muzzle, grin), nostril), neck)
    crown = fluffy(
        both(
            mix(0.10, grow(skull, 0.075), egg((0, -0.06, Z + 0.40), (0.38, 0.38, 0.22))),
            lambda P: np.minimum(Z + 0.30 - 0.55 * (P[:, 1] + 0.2) - P[:, 2], 9),
        ),
        8.0,
        0.058,
        3,
    )
    ears = mirror(
        mix(
            0.03,
            turn(egg((0.66, 0.0, Z + 0.02), (0.205, 0.055, 0.095)), (0.45, 0, Z + 0.06), "y", 24),
            cone((0.42, 0.0, Z + 0.07), (0.52, 0.0, Z + 0.05), 0.05, 0.05),
        )
    )
    inner = mirror(
        lambda P: np.maximum(
            turn(egg((0.675, -0.05, Z + 0.02), (0.150, 0.05, 0.058)), (0.45, 0, Z + 0.06), "y", 24)(P), P[:, 1] + 0.01
        )
    )
    tummy = fluffy(
        mix(0.12, torso(0.37, 0.29, 0.38, 0.92, 0.17), egg((0, 0.0, 0.76), (0.42, 0.37, 0.33))), 7.5, 0.056, 7
    )
    sleeves = fluffy(mirror(cone((0.20, 0, ARM_Z), (0.56, 0, ARM_Z), 0.150, 0.155)), 8.5, 0.046, 11)
    arm = mirror(cone((0.50, 0, ARM_Z), (0.72, 0, ARM_Z), 0.082, 0.078))
    legs = mirror(cone((0.155, 0, 0.44), (0.168, 0, 0.12), 0.110, 0.088))
    hoof = mirror(
        cut(
            0.012,
            both(
                mix(
                    0.03,
                    egg((0.172, -0.055, 0.055), (0.118, 0.165, 0.105)),
                    egg((0.170, 0.0, 0.07), (0.105, 0.12, 0.09)),
                ),
                above(0.022),
            ),
            box((0.172, -0.23, 0.05), (0.012, 0.09, 0.12), 0.006),
        )
    )
    # Knitted for cold shins.
    warmer = mirror(
        bump(
            both(cone((0.158, 0, 0.42), (0.170, 0, 0.15), 0.142, 0.135), lambda P: np.abs(P[:, 2] - 0.265) - 0.105),
            lambda P: 0.010 * np.abs(np.sin(np.arctan2(P[:, 0] - 0.164, P[:, 1]) * 11)) + 0.003 * np.sin(P[:, 2] * 190),
        )
    )
    tail = fluffy(egg((0, 0.44, 0.66), (0.12, 0.13, 0.13)), 10, 0.04, 5)
    bars = stripes(lambda P: P[:, 2] + 0.02, 0.10)
    return [
        Part(
            "head",
            face,
            (-0.60, -0.68, 1.08),
            (0.60, 0.55, 2.22),
            paint(
                flat(hide, 0.62),
                (
                    lambda P: both(
                        grow(muzzle, 0.01),
                        lambda P: np.linalg.norm((P - V(0, -0.60, Z - 0.10)) * V(1, 0.6, 1.1), axis=1) - 0.115,
                    )(P),
                    (0.20, 0.13, 0.125),
                    0.5,
                    0,
                    0.05,
                ),
                (grin, (0.50, 0.16, 0.16), 0.5, 0, 0.012),
                (nostril, (0.01, 0.008, 0.008), 0.5, 0, 0.012),
            ),
            ("head", "chest"),
            1000,
            0.0085,
            texture=1.3,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.55, 0.30, 0.05), 0.088, 0.16), ("head",), 280, 0.0035, texture=2.4),
        Part(
            "crown",
            crown,
            (-0.66, -0.66, 1.42),
            (0.66, 0.66, 2.42),
            wool(8.0, 0.058, 3),
            ("head",),
            1000,
            0.0085,
            texture=1.1,
        ),
        Part(
            "ears",
            ears,
            (-0.90, -0.10, 1.48),
            (0.90, 0.10, 1.88),
            paint(flat(hide, 0.7), (inner, (0.50, 0.24, 0.22), 0.7, 0, 0.02)),
            ("head",),
            240,
            0.006,
        ),
        Part(
            "fleece",
            tummy,
            (-0.54, -0.50, 0.30),
            (0.54, 0.50, 1.34),
            wool(7.5, 0.056, 7),
            TORSO + ("upperleg",),
            1000,
            0.0085,
        ),
        Part("sleeves", sleeves, (-0.76, -0.24, 0.90), (0.76, 0.24, 1.33), wool(8.5, 0.046, 11), ARM, 560, 0.0075),
        Part("arm", arm, (-0.82, -0.12, 0.98), (0.82, 0.12, 1.22), flat(hide, 0.65), ARM, 160, 0.006),
        Part("mitten", mittens(1.08), (-1.06, -0.24, 0.98), (1.06, 0.16, 1.24), WOOL, ARM, 360, 0.006, texture=0.8),
        Part("leg", legs, (-0.32, -0.16, 0.06), (0.32, 0.16, 0.52), flat(hide, 0.65), LEG, 180, 0.007),
        Part(
            "warmer",
            warmer,
            (-0.36, -0.20, 0.13),
            (0.36, 0.20, 0.40),
            paint(WOOL, (bars, ICING, 0.92, 0, 0.006)),
            ("lowerleg", "foot", "upperleg"),
            420,
            0.006,
        ),
        Part(
            "hoof", hoof, (-0.32, -0.26, -0.02), (0.32, 0.16, 0.20), flat((0.03, 0.022, 0.02), 0.35), FOOT, 300, 0.0055
        ),
        Part(
            "tail", tail, (-0.18, 0.26, 0.48), (0.18, 0.64, 0.84), wool(10, 0.04, 5), ("hips",), 160, 0.008, texture=0.6
        ),
        scarf(0.240, 0.092),
    ]


def soldier():
    """A nutcracker, off duty. There is nothing he cannot hold on to with those teeth."""
    tone = (0.93, 0.62, 0.46)
    hair_ = (0.90, 0.88, 0.84)
    black = (0.020, 0.020, 0.026)
    gold = flat(GOLD, 0.26, 1)
    mouth = box((0, -0.45, Z - 0.235), (0.185, 0.16, 0.075), 0.02)
    face = cut(0.012, head(None, egg((0, -0.47, Z - 0.035), (0.070, 0.090, 0.095))), mouth)
    teeth = bump(
        both(box((0, -0.405, Z - 0.235), (0.190, 0.05, 0.085), 0.02), lambda P: np.abs(P[:, 2] - Z + 0.235) - 0.082),
        lambda P: -0.010 * np.exp(-((((P[:, 0] / 0.062) % 1 - 0.5) * 0.062 / 0.005) ** 2))
        - 0.012 * np.exp(-(((P[:, 2] - Z + 0.235) / 0.006) ** 2)),
    )
    tache = mirror(
        bump(
            mix(
                0.02,
                egg((0.075, -0.478, Z - 0.125), (0.095, 0.050, 0.038)),
                cone((0.12, -0.465, Z - 0.13), (0.27, -0.40, Z - 0.105), 0.036, 0.020),
                cone((0.27, -0.40, Z - 0.105), (0.315, -0.37, Z - 0.03), 0.020, 0.010),
            ),
            lambda P: 0.005 * np.sin(P[:, 0] * 90 + P[:, 2] * 60),
        )
    )
    beard = bump(
        both(
            mix(
                0.05,
                egg((0, -0.36, Z - 0.42), (0.245, 0.155, 0.145)),
                cone((0, -0.40, Z - 0.46), (0, -0.43, Z - 0.60), 0.13, 0.04),
            ),
            lambda P: P[:, 2] - (Z - 0.315),
        ),
        lambda P: 0.014 * np.sin(P[:, 0] * 60 + 3 * noise(P, 6)) + 0.005 * noise(P, 24),
    )
    locks = bump(
        both(
            mix(0.04, grow(skull, 0.040), mirror(egg((0.43, 0.02, Z - 0.20), (0.13, 0.20, 0.25)))),
            lambda P: np.maximum(np.maximum(-P[:, 1] - 0.10, P[:, 2] - Z - 0.30), Z - 0.42 - P[:, 2]),
        ),
        lambda P: 0.014 * np.abs(np.sin(P[:, 2] * 34 + 2 * noise(P, 5))) + 0.005 * noise(P, 20),
    )
    # A tall fur hat with a gold plate and a feather in the player's colour.
    tip = lambda f: turn(f, (0, 0, Z + 0.3), "x", 4)
    shako = tip(
        bump(
            mix(
                0.06,
                cone((0, 0.0, Z + 0.36), (0, 0.01, Z + 0.66), 0.455, 0.475),
                egg((0, 0.01, Z + 0.86), (0.47, 0.46, 0.27)),
            ),
            lambda P: 0.020
            * np.abs(np.sin(round_(P) * 21 + 4 * noise(P, 5)))
            * np.abs(np.sin(P[:, 2] * 17 + 3 * noise(P, 6, 2)))
            + 0.008 * noise(P, 26),
        )
    )
    shako = both(shako, above(Z + 0.255))
    strap = bump(
        both(grow(skull, 0.030), lambda P: np.abs(P[:, 1] + 0.16 + 0.10 * (Z - P[:, 2])) - 0.030),
        lambda P: 0.004 * np.sin(P[:, 2] * 150),
    )
    strap = both(strap, lambda P: np.maximum(P[:, 2] - Z - 0.30, Z - 0.36 - P[:, 2]))
    plate = tip(
        mix(
            0.01,
            both(egg((0, -0.47, Z + 0.56), (0.125, 0.06, 0.155)), lambda P: P[:, 1] + 0.40),
            *[
                cone((0, -0.50, Z + 0.56), (0.155 * np.sin(a), -0.475, Z + 0.56 + 0.190 * np.cos(a)), 0.024, 0.012)
                for a in np.arange(8) * np.pi / 4
            ],
        )
    )
    plume = tip(
        bump(
            mix(
                0.03,
                cone((0.30, -0.33, Z + 0.52), (0.36, -0.33, Z + 0.98), 0.058, 0.095),
                cone((0.36, -0.33, Z + 0.98), (0.44, -0.33, Z + 1.14), 0.095, 0.045),
            ),
            lambda P: 0.016 * np.abs(np.sin(P[:, 2] * 46 + np.abs(P[:, 0] - 0.35) * 30)),
        )
    )
    body = torso(0.335, 0.265, 0.375, 0.84, 0.155)
    coat = bump(
        both(grow(body, 0.016), above(0.43)), lambda P: folds("z", 0.70, 0.005, 46, 0.09)(P) + 0.0025 * noise(P, 9)
    )
    frogs = lambda P: np.maximum(
        np.min([np.abs(P[:, 2] - z) for z in (0.70, 0.83, 0.96)], axis=0) - 0.019,
        np.maximum(np.abs(P[:, 0]) - 0.175, P[:, 1]),
    )
    knobs = mix(
        0.001,
        *[mirror(ball((0.175, front_of(body, z, 0.175) - 0.022, z), 0.030)) for z in (0.70, 0.83, 0.96)],
        *[ball((0, front_of(body, z) - 0.020, z), 0.028) for z in (0.70, 0.83, 0.96)],
    )
    epaulette = mirror(
        mix(
            0.012,
            turn(tube((0.285, 0, 1.262), 0.118, 0.016, 0.014), (0.285, 0, 1.262), "y", 14),
            *[
                cone(
                    (0.285 + 0.112 * np.cos(a), 0.112 * np.sin(a), 1.245),
                    (0.300 + 0.128 * np.cos(a), 0.128 * np.sin(a), 1.165),
                    0.018,
                    0.015,
                )
                for a in np.linspace(-1.9, 1.9, 11)
            ],
        )
    )
    leg_stripe = lambda P: np.maximum(np.abs(P[:, 1] - 0.005) - 0.020, 0.215 - np.abs(P[:, 0]))
    boot = mirror(
        both(
            mix(
                0.05,
                cone((0.160, 0.0, 0.36), (0.170, 0.0, 0.10), 0.128, 0.110),
                egg((0.174, -0.095, 0.075), (0.118, 0.185, 0.095)),
            ),
            lambda P: np.maximum(P[:, 2] - 0.37, 0.022 - P[:, 2]),
        )
    )
    rosy = mirror(lambda P: np.linalg.norm(P - V(0.285, -0.36, Z - 0.095), axis=1) - 0.055)
    return [
        Part(
            "head",
            face,
            *HEAD_BOX,
            paint(
                skin(None, tone),
                (rosy, (0.90, 0.14, 0.10), 0.35, 0, 0.03),
                (grow(mouth, 0.004), (0.10, 0.01, 0.01), 0.6, 0, 0.01),
            ),
            ("head", "chest"),
            1000,
            0.0085,
            texture=1.4,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.04, 0.16, 0.34), 0.110, 0.05), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.262, 0.318, 0.272, 1.7), *BROW_BOX, flat(hair_, 0.8), ("head",), 120, 0.005),
        Part(
            "teeth",
            teeth,
            (-0.22, -0.50, 1.32),
            (0.22, -0.32, 1.53),
            flat((0.90, 0.87, 0.78), 0.25),
            ("head",),
            180,
            0.0042,
            texture=1.2,
        ),
        Part("tache", tache, (-0.36, -0.58, 1.48), (0.36, -0.32, 1.70), flat(hair_, 0.75), ("head",), 240, 0.0048),
        Part("beard", beard, (-0.30, -0.60, 0.98), (0.30, -0.16, 1.36), flat(hair_, 0.85), ("head",), 340, 0.0065),
        Part("locks", locks, (-0.64, -0.14, 1.20), (0.64, 0.56, 2.00), flat(hair_, 0.85), ("head",), 620, 0.008),
        Part(
            "shako",
            shako,
            (-0.58, -0.58, 1.86),
            (0.58, 0.60, 2.86),
            flat((0.030, 0.028, 0.034), 0.8),
            ("head",),
            800,
            0.009,
        ),
        Part("strap", strap, (-0.60, -0.56, 1.26), (0.60, 0.10, 2.0), gold, ("head",), 300, 0.006, True),
        Part("plate", plate, (-0.22, -0.60, 1.98), (0.22, -0.34, 2.46), gold, ("head",), 340, 0.005, True),
        Part("plume", plume, (0.20, -0.46, 2.12), (0.56, -0.20, 2.88), WOOL, ("head",), 260, 0.0065),
        Part(
            "coat",
            coat,
            (-0.48, -0.44, 0.38),
            (0.48, 0.44, 1.34),
            paint(CLOTH, (frogs, GOLD, 0.35, 0.9, 0.005)),
            TORSO,
            600,
            0.0072,
        ),
        Part("knobs", knobs, (-0.24, -0.46, 0.64), (0.24, -0.14, 1.02), gold, TORSO, 300, 0.0045, True),
        Part(
            "belt",
            belt(body, 0.575, 0.040, 0.032),
            (-0.44, -0.40, 0.50),
            (0.44, 0.40, 0.65),
            flat(ICING, 0.5),
            ("spine", "hips"),
            160,
            0.006,
            True,
        ),
        Part(
            "buckle",
            buckle(grow(body, 0.018), 0.575, 0.072, 0.056),
            (-0.12, -0.46, 0.48),
            (0.12, -0.2, 0.67),
            gold,
            ("spine", "hips"),
            70,
            0.004,
            True,
        ),
        Part(
            "epaulette",
            epaulette,
            (-0.48, -0.18, 1.10),
            (0.48, 0.18, 1.34),
            gold,
            ("chest", "upperarm"),
            420,
            0.0055,
            True,
        ),
        Part("sleeve", sleeve(0.136, 0.118, 0.120), *ARM_BOX, CLOTH, ARM, 420, 0.0062),
        Part("cuff", cuff(0.685, 0.048, 0.136), *ARM_BOX, flat(ICING, 0.7), ARM, 200, 0.006, True),
        Part("glove", hand(1.08), *HAND_BOX, flat(WHITE, 0.75), ARM, 480, 0.0058, texture=0.8),
        Part(
            "trousers",
            trousers(0.178, 0.142, 0.16),
            (-0.42, -0.34, 0.1),
            (0.42, 0.34, 0.76),
            paint(flat((0.055, 0.070, 0.16), 0.8), (leg_stripe, GOLD, 0.4, 0.8, 0.006)),
            LEG,
            400,
            0.0068,
        ),
        Part("boot", boot, (-0.36, -0.34, -0.02), (0.36, 0.20, 0.40), flat(black, 0.08), FOOT, 420, 0.006),
        scarf(0.245, 0.088),
    ]


def elf():
    """Santa's knitting department. On her break, she says."""
    tone = (0.90, 0.56, 0.40)
    copper = (0.55, 0.10, 0.018)
    grin = smile(0.165, 0.030, -0.065)
    gap = lambda P: np.maximum(grin(P) - 0.004, np.abs(P[:, 2] - (Z - 0.225)) - 0.030)
    ears_ = mirror(
        cut(
            0.025,
            mix(
                0.04,
                egg((0.475, 0.03, Z - 0.02), (0.075, 0.07, 0.125)),
                cone((0.50, 0.04, Z + 0.02), (0.80, 0.10, Z + 0.19), 0.085, 0.014, 0.6),
            ),
            mix(
                0.03,
                egg((0.53, -0.035, Z - 0.01), (0.045, 0.055, 0.070)),
                cone((0.54, -0.02, Z + 0.03), (0.70, 0.035, Z + 0.115), 0.042, 0.012),
            ),
        )
    )
    face = mix(
        0.03, cut(0.03, cut(0.05, skull, sockets), grin), ears_, egg((0, -0.462, Z - 0.05), (0.055, 0.062, 0.050)), neck
    )
    freckles = mirror(
        lambda P: np.min(
            [
                np.linalg.norm(P - V(x, y, Z + z), axis=1) - 0.011
                for x, y, z in (
                    (0.20, -0.42, -0.075),
                    (0.245, -0.405, -0.045),
                    (0.265, -0.385, -0.095),
                    (0.305, -0.36, -0.060),
                )
            ],
            axis=0,
        )
    )
    fringe = bump(
        mix(
            0.03,
            egg((0.14, -0.395, Z + 0.245), (0.19, 0.075, 0.085)),
            egg((-0.11, -0.405, Z + 0.255), (0.17, 0.065, 0.075)),
            mirror(cone((0.33, -0.28, Z + 0.24), (0.43, -0.14, Z - 0.04), 0.070, 0.030)),
        ),
        lambda P: 0.008 * np.sin(P[:, 0] * 60 + P[:, 2] * 40),
    )
    # Two plaits.
    plait = mirror(
        mix(
            0.012,
            *[
                egg(
                    (0.455 + 0.014 * (-1) ** i + 0.010 * i, 0.09, Z - 0.22 - 0.085 * i),
                    (0.075 - 0.004 * i, 0.070, 0.064),
                )
                for i in range(5)
            ],
            cone((0.50, 0.09, Z - 0.68), (0.53, 0.07, Z - 0.80), 0.050, 0.018),
        )
    )
    bow = mirror(
        mix(
            0.01,
            ring((0.50, 0.09, Z - 0.635), 0.042, 0.022),
            egg((0.545, 0.03, Z - 0.635), (0.050, 0.028, 0.038)),
            egg((0.455, 0.03, Z - 0.635), (0.050, 0.028, 0.038)),
        )
    )
    # The hat flops over to one side, a bell at its end.
    hat = bump(
        both(
            mix(
                0.07,
                both(grow(skull, 0.050), above(Z + 0.20)),
                cone((0, 0.05, Z + 0.34), (0.04, 0.09, Z + 0.72), 0.40, 0.225),
                cone((0.04, 0.09, Z + 0.72), (0.27, 0.11, Z + 0.93), 0.215, 0.115),
                cone((0.27, 0.11, Z + 0.93), (0.52, 0.09, Z + 0.84), 0.115, 0.035),
            ),
            above(Z + 0.27),
        ),
        lambda P: 0.010 * np.sin(P[:, 2] * 34 + P[:, 0] * 14) * np.clip((P[:, 2] - Z - 0.5) * 4, 0, 1)
        + 0.005 * noise(P, 8),
    )
    teeth_ = lambda P, n, deep: deep * (2 * np.abs((round_(P) * n / (2 * np.pi)) % 1 - 0.5))
    brim = bump(
        both(
            grow(skull, 0.088),
            lambda P: np.maximum(Z + 0.285 - P[:, 2] - 0.0, P[:, 2] - Z - 0.335 - teeth_(P, 11, 0.13)),
        ),
        lambda P: 0.003 * noise(P, 12),
    )
    bell = lambda at, r: cut(
        0.004,
        mix(0.004, ball(at, r), turn(ring(at, r * 0.98, r * 0.14), at, "x", 0)),
        box((at[0], at[1] - r, at[2] - r * 0.45), (r * 0.10, r, r * 0.5), 0.004),
    )
    body = torso(0.345, 0.235, 0.385, 0.84, 0.135)
    tunic = bump(
        both(grow(body, 0.012), lambda P: 0.47 - teeth_(P, 9, 0.10) - P[:, 2]),
        lambda P: folds("z", 0.72, 0.007, 42, 0.10)(P) + 0.003 * noise(P, 9),
    )
    collar = both(
        grow(mix(0.05, body, cone((0, 0, 1.1), (0, 0, 1.3), 0.26, 0.20)), 0.040),
        lambda P: np.maximum(P[:, 2] - 1.24, 1.035 + 0.02 - teeth_(P, 9, 0.11) + 0.05 - P[:, 2]),
    )
    bars = stripes(lambda P: P[:, 2], 0.115)
    bars_x = stripes(lambda P: np.abs(P[:, 0]), 0.115)
    shoe_ = mirror(
        both(
            mix(
                0.04,
                egg((0.175, -0.095, 0.070), (0.112, 0.185, 0.085)),
                egg((0.170, 0.02, 0.10), (0.105, 0.115, 0.100)),
                cone((0.176, -0.24, 0.065), (0.178, -0.37, 0.115), 0.062, 0.036),
                cone((0.178, -0.37, 0.115), (0.178, -0.375, 0.215), 0.036, 0.024),
                cone((0.178, -0.375, 0.215), (0.178, -0.305, 0.235), 0.024, 0.016),
            ),
            above(0.014),
        )
    )
    top = mirror(
        both(
            mix(0.01, cone((0.168, 0.01, 0.15), (0.166, 0.01, 0.22), 0.128, 0.142)),
            lambda P: np.abs(P[:, 2] - 0.185) - 0.034,
        )
    )
    green = (0.04, 0.25, 0.10)
    return [
        Part(
            "head",
            face,
            (-0.88, -0.62, 1.08),
            (0.88, 0.55, 2.22),
            paint(
                skin(grin, tone),
                (gap, WHITE, 0.3, 0, 0.006),
                (freckles, (0.48, 0.20, 0.10), 0.5, 0, 0.008),
                (egg((0, -0.50, Z - 0.05), (0.05, 0.05, 0.045)), (0.85, 0.28, 0.20), 0.45, 0, 0.05),
            ),
            ("head", "chest"),
            1100,
            0.0085,
            texture=1.5,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.05, 0.34, 0.16), 0.122, 0.02), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.285, 0.328, 0.278, 0.9), *BROW_BOX, flat(copper, 0.8), ("head",), 100, 0.005),
        Part(
            "hair",
            hair(0.26, 0.42, 0.012, 15, 0.042),
            (-0.62, -0.60, 1.14),
            (0.62, 0.58, 2.10),
            flat(copper, 0.5),
            ("head",),
            420,
            0.0078,
        ),
        Part("fringe", fringe, (-0.52, -0.52, 1.56), (0.52, -0.06, 2.02), flat(copper, 0.5), ("head",), 300, 0.0062),
        Part("plait", plait, (-0.66, -0.02, 0.80), (0.66, 0.20, 1.56), flat(copper, 0.55), ("head",), 460, 0.006),
        Part("bow", bow, (-0.64, -0.02, 0.94), (0.64, 0.18, 1.12), flat(RED, 0.5), ("head",), 200, 0.005, True),
        Part("hat", hat, (-0.62, -0.60, 1.88), (0.66, 0.66, 2.80), WOOL, ("head",), 860, 0.0088),
        Part("brim", brim, (-0.64, -0.62, 1.90), (0.64, 0.66, 2.18), flat(ICING, 0.9), ("head",), 620, 0.007, True),
        Part(
            "bell",
            bell((0.57, 0.085, Z + 0.755), 0.070),
            (0.46, -0.03, 2.30),
            (0.68, 0.20, 2.52),
            flat(GOLD, 0.2, 1),
            ("head",),
            140,
            0.0042,
            True,
        ),
        Part("tunic", tunic, (-0.50, -0.46, 0.32), (0.50, 0.46, 1.34), CLOTH, TORSO + ("upperleg",), 680, 0.0072),
        Part(
            "collar",
            collar,
            (-0.46, -0.44, 0.92),
            (0.46, 0.44, 1.28),
            flat(green, 0.85),
            ("chest", "spine"),
            420,
            0.006,
            True,
        ),
        Part(
            "belt",
            belt(body, 0.625, 0.036, 0.026),
            (-0.44, -0.40, 0.55),
            (0.44, 0.40, 0.70),
            flat((0.10, 0.04, 0.02), 0.4),
            ("spine", "hips"),
            160,
            0.006,
            True,
        ),
        Part(
            "buckle",
            buckle(grow(body, 0.012), 0.625, 0.070, 0.054),
            (-0.12, -0.46, 0.53),
            (0.12, -0.2, 0.72),
            flat(GOLD, 0.25, 1),
            ("spine", "hips"),
            70,
            0.004,
            True,
        ),
        Part(
            "sleeve",
            sleeve(0.128, 0.104, 0.106),
            *ARM_BOX,
            paint(WOOL, (bars_x, ICING, 0.9, 0, 0.006)),
            ARM,
            420,
            0.006,
        ),
        Part(
            "mitten",
            mittens(0.98),
            (-1.06, -0.24, 0.98),
            (1.06, 0.16, 1.24),
            flat(green, 0.9),
            ARM,
            340,
            0.006,
            texture=0.8,
        ),
        Part(
            "tights",
            trousers(0.150, 0.108, 0.13, (0.28, 0.21, 0.12), 0.004),
            (-0.40, -0.32, 0.08),
            (0.40, 0.32, 0.76),
            paint(WOOL, (bars, ICING, 0.9, 0, 0.006)),
            LEG,
            420,
            0.0066,
        ),
        Part("shoe", shoe_, (-0.32, -0.44, -0.02), (0.32, 0.18, 0.30), flat(green, 0.6), FOOT, 420, 0.0056),
        Part(
            "top",
            top,
            (-0.36, -0.18, 0.13),
            (0.36, 0.20, 0.24),
            flat(ICING, 0.9),
            ("foot", "lowerleg"),
            180,
            0.006,
            True,
        ),
        Part(
            "jingle",
            mirror(ball((0.178, -0.290, 0.235), 0.034)),
            (-0.24, -0.34, 0.18),
            (0.24, -0.24, 0.29),
            flat(GOLD, 0.2, 1),
            FOOT,
            80,
            0.004,
            True,
        ),
        scarf(0.225, 0.088),
    ]


CAST = {f.__name__: f for f in (ginger, ewe, soldier, elf)}
