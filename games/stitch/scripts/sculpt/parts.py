"""Stitched Up: what gets sewn on. Every part's seam is at the origin and it grows up +z, its face towards -y.
Legs are single legs hanging down from the hip at the origin."""

import numpy as np
from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import Part, flat, paint

WHITE = (0.88, 0.86, 0.80)
CREAM = (0.86, 0.72, 0.50)
ORANGE = (0.95, 0.24, 0.02)
YELLOW = (0.95, 0.52, 0.04)
RED = (0.70, 0.025, 0.025)
PINK = (0.90, 0.32, 0.34)
BLUE = (0.03, 0.13, 0.50)
TEAL = (0.02, 0.28, 0.30)
GREEN = (0.06, 0.28, 0.07)
WOOD = (0.40, 0.17, 0.055)
DARK = (0.14, 0.05, 0.022)
BLACK = (0.016, 0.016, 0.024)
IRON = (0.045, 0.05, 0.065)
GOLD = (0.95, 0.56, 0.13)
STEEL = (0.55, 0.57, 0.62)
GREY = (0.27, 0.24, 0.24)


def part(name, shape, lo, hi, paint, triangles, voxel=0.008, **more):
    return Part(name, shape, [v - 0.03 for v in lo], [v + 0.03 for v in hi], paint, (), triangles, voxel, **more)


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
around = lambda P, x=0, y=0: np.arctan2(P[:, 0] - x, -(P[:, 1] - y))
radius = lambda P, x=0, y=0: np.hypot(P[:, 0] - x, P[:, 1] - y)


def bent(k, *pts):
    """A hose through points (x, y, z, r)."""
    return mix(k, *[cone(a[:3], b[:3], a[3], b[3]) for a, b in zip(pts, pts[1:])])


def grainy(c, d, axis=2, f=3):
    def p(P):
        s = np.ones(3, np.float32)
        s[axis] = 0.12
        k = np.clip(0.5 + 0.5 * np.sin(P[:, axis] * f + noise(P * V(*s), 16) * 7), 0, 1)[:, None]
        n = len(P)
        return V(*c) + (V(*d) - V(*c)) * k, np.full(n, 0.6), np.zeros(n), np.zeros(n)

    return p


def fluffy(amp=0.010, f=16, stretch=(1, 1, 0.45)):
    s = V(*stretch)
    return lambda P: amp * noise(P * s, f) + amp * 0.5 * noise(P * s, f * 2.1, 4)


def mottled(c, d, f=9, rough=0.85):
    def p(P):
        k = np.clip(0.5 + 0.8 * noise(P, f), 0, 1)[:, None]
        n = len(P)
        return V(*c) + (V(*d) - V(*c)) * k, np.full(n, rough), np.zeros(n), np.zeros(n)

    return p


# --- legs ---


def chicken_leg():
    fluff = mix(0.05, egg((0, 0.01, -0.08), (0.155, 0.165, 0.17)), egg((0, 0.0, -0.20), (0.10, 0.11, 0.10)))
    a = lambda P: np.arctan2(P[:, 0], P[:, 1])
    fluff = bump(
        fluff,
        lambda P: 0.018 * np.abs(np.sin(a(P) * 5 + np.floor(P[:, 2] * 14) * 1.57)) * np.clip((P[:, 2] * 14) % 1, 0, 1)
        + 0.006 * noise(P, 20),
    )
    bone = bent(0.012, (0, 0.0, -0.18, 0.042), (0, 0.035, -0.36, 0.036), (0, 0.0, -0.58, 0.034))
    knob = mix(0.012, ball((0, 0.035, -0.37), 0.058), ball((0, 0.0, -0.57), 0.052))
    toe = lambda x, y, r=0.040: bent(
        0.012, (0, 0, -0.585, 0.036), (x * 0.55, y * 0.55, -0.580, r * 0.9), (x, y, -0.592, r)
    )
    foot = mix(0.02, bone, knob, toe(-0.15, -0.17), toe(0, -0.235), toe(0.15, -0.17), toe(0, 0.14, 0.032))
    foot = bump(foot, lambda P: -0.006 * np.exp(-((((P[:, 2] * 15) % 1 - 0.5) / 0.14) ** 2)) * (P[:, 2] > -0.54))
    claws = mix(
        0.001,
        *[
            cone((x, y, -0.592), (x * 1.24, y * 1.24, -0.605), 0.026, 0.008)
            for x, y in ((-0.15, -0.17), (0, -0.235), (0.15, -0.17))
        ],
    )
    return [
        part("fluff", fluff, (-0.2, -0.2, -0.33), (0.2, 0.2, 0.09), mottled(WHITE, (0.80, 0.66, 0.46), 7), 500, 0.0065),
        part(
            "leg", both(foot, above(-0.635)), (-0.22, -0.30, -0.64), (0.22, 0.20, -0.14), flat(ORANGE, 0.45), 760, 0.006
        ),
        part("claw", claws, (-0.22, -0.32, -0.64), (0.22, -0.16, -0.55), flat(DARK, 0.35), 90, 0.005, thin=True),
    ]


def donkey_leg():
    leg = bent(
        0.05, (0, 0.03, -0.05, 0.155), (0, 0.055, -0.24, 0.105), (0, -0.005, -0.44, 0.080), (0, -0.01, -0.52, 0.10)
    )
    leg = bump(mix(0.03, leg, ball((0, 0.03, -0.30), 0.095)), fluffy(0.008, 18))
    tuft = bump(
        mix(0.02, cone((0, 0.02, -0.42), (0, 0.03, -0.55), 0.095, 0.155)),
        lambda P: 0.020 * np.abs(np.sin(around(P) * 9 + P[:, 2] * 12)),
    )
    hoof = both(cone((0, -0.02, -0.50), (0, -0.055, -0.62), 0.115, 0.165), above(-0.64))
    hoof = cut(0.01, hoof, box((0, -0.24, -0.62), (0.014, 0.12, 0.10), 0.006))
    shoe = both(both(cone((0, -0.02, -0.50), (0, -0.055, -0.62), 0.12, 0.172), above(-0.655)), below(-0.625))
    return [
        part(
            "leg",
            leg,
            (-0.2, -0.18, -0.58),
            (0.2, 0.24, 0.11),
            mottled((0.20, 0.15, 0.14), (0.31, 0.24, 0.21)),
            620,
            0.007,
        ),
        part(
            "tuft",
            both(tuft, above(-0.575)),
            (-0.19, -0.15, -0.59),
            (0.19, 0.23, -0.34),
            flat((0.90, 0.78, 0.58), 0.9),
            260,
            0.0065,
        ),
        part("hoof", hoof, (-0.20, -0.25, -0.65), (0.20, 0.14, -0.50), flat(DARK, 0.35), 260, 0.0065),
        part("shoe", shoe, (-0.2, -0.26, -0.66), (0.2, 0.15, -0.61), flat(STEEL, 0.3, 0.9), 120, 0.005, thin=True),
    ]


def pram():
    """The frame: a plank, and two springs down to the axle."""
    plank = box((0, 0, -0.05), (0.30, 0.20, 0.045), 0.03)
    spring = mirror(
        mix(
            0.01,
            bent(
                0.02,
                (0.20, 0, -0.06, 0.030),
                (0.33, 0, -0.14, 0.030),
                (0.36, 0, -0.26, 0.030),
                (0.26, 0, -0.35, 0.030),
                (0.10, 0, -0.36, 0.030),
            ),
        )
    )
    axle = cone((-0.44, 0, -0.36), (0.44, 0, -0.36), 0.030, 0.030)
    hub = mirror(ball((0.47, 0, -0.36), 0.055))
    return [
        part("plank", plank, (-0.32, -0.22, -0.12), (0.32, 0.22, 0.02), grainy(WOOD, DARK, 0), 160, 0.007),
        part(
            "iron",
            mix(0.01, spring, axle),
            (-0.48, -0.06, -0.42),
            (0.48, 0.06, -0.02),
            flat((0.45, 0.47, 0.52), 0.25, 0.9),
            620,
            0.006,
            thin=True,
        ),
        part("hub", hub, (-0.54, -0.08, -0.43), (0.54, 0.08, -0.29), flat(GOLD, 0.3, 0.9), 120, 0.006, thin=True),
    ]


def wheel():
    """A pram wheel on the x axis, centre at the origin."""
    tyre = ringx((0, 0, 0), 0.245, 0.040)
    rim = ringx((0, 0, 0), 0.205, 0.018)
    spokes = mix(
        0.004,
        *[cone((0, 0, 0), (0, np.sin(a) * 0.2, np.cos(a) * 0.2), 0.014, 0.014) for a in np.arange(8) * np.pi / 4],
        turn(tube((0, 0, 0), 0.055, 0.04), (0, 0, 0), "y", 90),
    )
    return [
        part("tyre", tyre, (-0.05, -0.29, -0.29), (0.05, 0.29, 0.29), flat(WHITE, 0.6), 420, 0.007),
        part(
            "rim",
            mix(0.002, rim, spokes),
            (-0.05, -0.23, -0.23),
            (0.05, 0.23, 0.23),
            flat(RED, 0.3, 0.2),
            520,
            0.0055,
            thin=True,
        ),
    ]


# --- animals: their eyes are put in by the game ---


def goose():
    neck = bent(0.07, (0, 0.02, 0.0, 0.150), (0, 0.06, 0.16, 0.100), (0, 0.055, 0.40, 0.078), (0, -0.015, 0.62, 0.082))
    head = mix(
        0.06, neck, egg((0, -0.085, 0.71), (0.125, 0.165, 0.125)), mirror(egg((0.05, -0.14, 0.685), (0.07, 0.08, 0.07)))
    )
    a = lambda P: np.arctan2(P[:, 0], P[:, 1] - 0.03)
    head = bump(
        head,
        lambda P: 0.016 * np.clip(1 - P[:, 2] / 0.2, 0, 1) * np.abs(np.sin(a(P) * 5))
        + 0.004 * noise(P * V(1, 1, 0.4), 22),
    )
    upper = mix(0.02, egg((0, -0.30, 0.695), (0.075, 0.150, 0.045)), egg((0, -0.235, 0.725), (0.065, 0.075, 0.060)))
    lower = egg((0, -0.275, 0.630), (0.060, 0.125, 0.028))
    beak = mix(0.006, upper, turn(lower, (0, -0.2, 0.65), "x", 14))
    mouth = egg((0, -0.25, 0.662), (0.062, 0.11, 0.030))
    nostril = mirror(ball((0.030, -0.325, 0.740), 0.011))
    bow = mix(
        0.012,
        ball((0, -0.045, 0.415), 0.040),
        mirror(egg((0.095, -0.05, 0.43), (0.080, 0.032, 0.062))),
        mirror(cone((0.02, -0.055, 0.40), (0.07, -0.085, 0.29), 0.028, 0.040, 0.5)),
    )
    band = both(grow(neck, 0.014), lambda P: np.abs(P[:, 2] - 0.415 - P[:, 1] * 0.2) - 0.030)
    return [
        part(
            "goose",
            head,
            (-0.19, -0.28, -0.10),
            (0.19, 0.24, 0.87),
            paint(flat(WHITE, 0.8), (egg((0, 0.05, 0.03), (0.2, 0.2, 0.10)), (0.62, 0.60, 0.58), 0.8, 0, 0.08)),
            1300,
            0.0068,
        ),
        part(
            "beak",
            beak,
            (-0.10, -0.47, 0.56),
            (0.10, -0.12, 0.81),
            paint(flat(ORANGE, 0.4), (nostril, DARK, 0.5, 0, 0.008)),
            420,
            0.0055,
        ),
        part(
            "gullet",
            mouth,
            (-0.08, -0.38, 0.62),
            (0.08, -0.12, 0.70),
            flat((0.35, 0.03, 0.03), 0.5),
            60,
            0.006,
            thin=True,
        ),
        part("bow", mix(0.008, bow, band), (-0.20, -0.16, 0.26), (0.20, 0.18, 0.52), flat(RED, 0.6), 420, 0.0055),
    ]


def dog():
    neck = cone((0, 0.04, 0.0), (0, 0.0, 0.34), 0.165, 0.135)
    skull = mix(0.06, neck, egg((0, 0.01, 0.50), (0.215, 0.205, 0.190)), egg((0, -0.08, 0.44), (0.16, 0.16, 0.13)))
    muzzle = mix(
        0.04, egg((0, -0.235, 0.455), (0.115, 0.165, 0.085)), mirror(egg((0.055, -0.27, 0.425), (0.075, 0.115, 0.075)))
    )
    jaw = egg((0, -0.20, 0.315), (0.085, 0.150, 0.042))
    face = bump(mix(0.035, skull, muzzle), fluffy(0.005, 20))
    gape = egg((0, -0.25, 0.362), (0.095, 0.145, 0.036))
    face = cut(0.015, face, gape)
    ear = mirror(
        bump(
            mix(
                0.03,
                cone((0.175, 0.03, 0.60), (0.275, 0.0, 0.50), 0.060, 0.080, 0.7),
                cone((0.275, 0.0, 0.50), (0.300, -0.015, 0.33), 0.080, 0.095, 0.55),
            ),
            fluffy(0.005, 20),
        )
    )
    nose = mix(0.02, egg((0, -0.395, 0.505), (0.062, 0.045, 0.045)))
    tongue = bump(
        mix(
            0.02,
            cone((0, -0.22, 0.335), (0.02, -0.37, 0.325), 0.050, 0.055, 1),
            cone((0.02, -0.37, 0.325), (0.035, -0.40, 0.225), 0.055, 0.050, 0.6),
        ),
        lambda P: -0.008 * np.exp(-((P[:, 0] - 0.02) ** 2) / 6e-5),
    )
    teeth = mirror(
        mix(
            0.002,
            cone((0.062, -0.335, 0.385), (0.062, -0.340, 0.340), 0.020, 0.006),
            cone((0.072, -0.26, 0.385), (0.072, -0.26, 0.350), 0.017, 0.006),
        )
    )
    collar = both(grow(neck, 0.022), lambda P: np.abs(P[:, 2] - 0.155 - P[:, 1] * 0.25) - 0.036)
    tag = mix(
        0.006,
        turn(tube((0, -0.215, 0.085), 0.052, 0.012, 0.008), (0, -0.215, 0.085), "x", 80),
        ringx((0, -0.205, 0.135), 0.02, 0.007),
    )
    spot = egg((0.12, -0.13, 0.57), (0.12, 0.18, 0.13))
    fur = paint(
        flat((0.42, 0.17, 0.05), 0.85),
        (egg((0, -0.33, 0.43), (0.17, 0.22, 0.15)), CREAM, 0.85, 0, 0.05),
        (egg((0, -0.15, 0.62), (0.045, 0.2, 0.2)), CREAM, 0.85, 0, 0.04),
        (egg((0, -0.18, 0.06), (0.11, 0.12, 0.10)), CREAM, 0.85, 0, 0.04),
    )
    return [
        part("dog", face, (-0.24, -0.42, -0.10), (0.24, 0.25, 0.71), fur, 1300, 0.007),
        part(
            "jaw",
            bump(mix(0.03, jaw, egg((0, -0.07, 0.335), (0.09, 0.10, 0.06))), fluffy(0.003, 20)),
            (-0.10, -0.36, 0.26),
            (0.10, 0.03, 0.40),
            flat(CREAM, 0.85),
            220,
            0.006,
        ),
        part(
            "gape",
            egg((0, -0.20, 0.365), (0.075, 0.13, 0.045)),
            (-0.09, -0.35, 0.31),
            (0.09, -0.06, 0.42),
            flat((0.30, 0.02, 0.025), 0.5),
            60,
            0.006,
            thin=True,
        ),
        part("ear", ear, (-0.42, -0.14, 0.22), (0.42, 0.12, 0.67), flat((0.16, 0.055, 0.018), 0.85), 420, 0.0065),
        part("nose", nose, (-0.07, -0.45, 0.45), (0.07, -0.34, 0.56), flat(BLACK, 0.15), 120, 0.005),
        part("tongue", tongue, (-0.07, -0.46, 0.16), (0.11, -0.14, 0.40), flat((0.86, 0.14, 0.18), 0.35), 200, 0.0055),
        part("teeth", teeth, (-0.10, -0.37, 0.33), (0.10, -0.23, 0.42), flat(WHITE, 0.25), 120, 0.0045, thin=True),
        part("collar", collar, (-0.21, -0.22, 0.05), (0.21, 0.26, 0.26), flat(BLUE, 0.4), 260, 0.0065),
        part("tag", tag, (-0.06, -0.25, 0.02), (0.06, -0.17, 0.17), flat(GOLD, 0.25, 0.9), 110, 0.005, thin=True),
    ]


def ram():
    rng = np.random.default_rng(4)
    curls = []
    for i in range(46):
        h = i / 46
        a = i * 2.39996
        r = 0.185 + 0.03 * np.sin(h * 3.1)
        curls.append(ball((np.cos(a) * r, 0.05 + np.sin(a) * r * 0.9, -0.02 + h * 0.36), 0.070 + 0.014 * rng.random()))
    for i in range(20):
        h = 1 - i / 20 * 0.62
        a = i * 2.39996
        r = 0.20 * np.sqrt(max(0, 1 - h * h))
        curls.append(ball((np.cos(a) * r, -0.01 + np.sin(a) * r, 0.52 + 0.16 * h), 0.070))
    wool = mix(0.018, *curls, egg((0, 0.05, 0.16), (0.17, 0.16, 0.22)), egg((0, 0.0, 0.54), (0.18, 0.17, 0.14)))
    face = mix(0.05, egg((0, -0.075, 0.485), (0.145, 0.16, 0.165)), egg((0, -0.215, 0.365), (0.105, 0.125, 0.095)))
    grin = both(turn(ring((0, -0.28, 0.385), 0.060, 0.007), (0, -0.28, 0.385), "x", 75), below(0.365))
    face = cut(0.01, face, grin)
    nose = mirror(egg((0.040, -0.325, 0.400), (0.022, 0.018, 0.014)))
    pts = []
    for i in range(15):
        u = i / 14
        a = 2.2 - u * 6.6
        r = 0.185 * (1 - u * 0.62)
        pts.append((0.235 + 0.145 * u, 0.03 + np.cos(a) * r, 0.545 + np.sin(a) * r, 0.082 * (1 - u * 0.78)))
    horn = mirror(bump(bent(0.01, *pts), lambda P: 0.0085 * np.sin(np.arctan2(P[:, 2] - 0.545, P[:, 1] - 0.03) * 17)))
    ears = mirror(cone((0.13, -0.05, 0.44), (0.25, -0.09, 0.36), 0.030, 0.042, 0.6))
    return [
        part(
            "wool",
            wool,
            (-0.29, -0.22, -0.10),
            (0.29, 0.32, 0.77),
            mottled((0.88, 0.80, 0.66), (0.74, 0.62, 0.45), 6, 0.95),
            1500,
            0.0075,
        ),
        part(
            "face",
            mix(0.02, face, ears),
            (-0.31, -0.36, 0.25),
            (0.31, 0.10, 0.68),
            paint(
                flat((0.075, 0.045, 0.045), 0.7),
                (egg((0, -0.33, 0.33), (0.10, 0.07, 0.075)), (0.36, 0.22, 0.19), 0.6, 0, 0.05),
                (nose, BLACK, 0.3, 0, 0.01),
            ),
            620,
            0.0065,
        ),
        part(
            "horn",
            horn,
            (-0.48, -0.25, 0.27),
            (0.48, 0.30, 0.82),
            mottled((0.72, 0.46, 0.20), (0.45, 0.24, 0.09), 12, 0.5),
            1100,
            0.0068,
        ),
    ]


def rooster():
    a = lambda P: np.arctan2(P[:, 0], P[:, 1] - 0.03)
    neck = mix(0.05, cone((0, 0.05, 0.02), (0, 0.0, 0.42), 0.175, 0.095), egg((0, -0.03, 0.52), (0.125, 0.135, 0.125)))
    layer = lambda P: (P[:, 2] * 9 + 0.35 * np.abs(np.sin(a(P) * 4.5))) % 1
    neck = bump(neck, lambda P: 0.020 * (1 - layer(P)) * (P[:, 2] < 0.46) + 0.003 * noise(P, 24))

    def plumage(P):
        k = np.clip(P[:, 2] / 0.5, 0, 1)[:, None]
        l = (0.75 + 0.35 * (1 - layer(P)))[:, None]
        n = len(P)
        c = V(0.62, 0.07, 0.015) * (1 - k) + V(0.93, 0.30, 0.03) * k
        return np.clip(c * l, 0, 1), np.full(n, 0.7), np.zeros(n), np.zeros(n)

    comb = mix(
        0.02,
        *[
            cone((0, y, 0.60), (0, y + dy, z), 0.040, 0.046, 1)
            for y, dy, z in ((-0.11, -0.03, 0.70), (-0.035, -0.01, 0.765), (0.045, 0.02, 0.745), (0.105, 0.05, 0.675))
        ],
    )
    comb = both(comb, lambda P: np.abs(P[:, 0]) - 0.030)
    wattle = mirror(egg((0.032, -0.135, 0.375), (0.034, 0.038, 0.075)))
    beak = mix(
        0.004,
        cone((0, -0.12, 0.535), (0, -0.315, 0.485), 0.068, 0.012),
        cone((0, -0.12, 0.460), (0, -0.240, 0.430), 0.045, 0.012),
    )
    return [
        part("neck", neck, (-0.23, -0.20, -0.12), (0.23, 0.27, 0.67), plumage, 1300, 0.0068),
        part(
            "comb",
            mix(0.004, comb, wattle),
            (-0.09, -0.20, 0.28),
            (0.09, 0.22, 0.83),
            flat((0.78, 0.02, 0.03), 0.45),
            520,
            0.0058,
        ),
        part("beak", beak, (-0.08, -0.34, 0.40), (0.08, -0.05, 0.62), flat((0.98, 0.66, 0.06), 0.35), 180, 0.005),
    ]


def pig():
    skin = (0.90, 0.36, 0.34)
    neck = cone((0, 0.05, 0.0), (0, 0.02, 0.28), 0.185, 0.18)
    head = mix(
        0.05, neck, egg((0, 0.0, 0.43), (0.245, 0.215, 0.215)), mirror(egg((0.12, -0.10, 0.34), (0.12, 0.13, 0.11)))
    )
    snout = mix(0.03, head, cone((0, -0.18, 0.385), (0, -0.275, 0.385), 0.092, 0.088))
    snout = both(snout, lambda P: -P[:, 1] - 0.335)
    disc = turn(tube((0, -0.325, 0.385), 0.108, 0.026, 0.018), (0, -0.325, 0.385), "x", 90)
    holes = mirror(egg((0.040, -0.355, 0.390), (0.022, 0.03, 0.032)))
    disc = cut(0.01, disc, holes)
    ear = mirror(
        cut(
            0.01,
            mix(
                0.03,
                cone((0.135, 0.02, 0.58), (0.235, -0.05, 0.66), 0.075, 0.060, 0.55),
                cone((0.235, -0.05, 0.66), (0.255, -0.13, 0.60), 0.060, 0.022, 0.6),
            ),
            egg((0.20, -0.075, 0.61), (0.05, 0.04, 0.07)),
        )
    )
    smile = both(turn(ring((0, -0.20, 0.285), 0.105, 0.010), (0, -0.20, 0.285), "x", 65), below(0.265))
    snout = cut(0.012, snout, smile)
    cheeks = mirror(ball((0.19, -0.16, 0.33), 0.06))
    mud = mix(0.01, egg((-0.12, 0.10, 0.52), (0.14, 0.16, 0.10)), egg((0.15, 0.06, 0.08), (0.12, 0.17, 0.07)))
    return [
        part(
            "pig",
            mix(0.02, snout, ear),
            (-0.31, -0.36, -0.14),
            (0.31, 0.26, 0.74),
            paint(
                flat(skin, 0.55),
                (cheeks, (0.92, 0.18, 0.20), 0.55, 0, 0.09),
                (mud, (0.24, 0.10, 0.04), 0.9, 0, 0.02),
                (smile, (0.35, 0.05, 0.05), 0.5, 0, 0.012),
            ),
            1700,
            0.007,
        ),
        part(
            "disc",
            disc,
            (-0.12, -0.38, 0.26),
            (0.12, -0.28, 0.51),
            paint(flat((0.92, 0.25, 0.26), 0.35), (holes, (0.22, 0.02, 0.03), 0.6, 0, 0.012)),
            300,
            0.0055,
        ),
    ]


# --- what hits ---


def bell_hook():
    """A carved post with an arm; the bell itself swings from (0, -0.34, 0.86)."""
    post = bent(0.03, (0, 0.05, -0.02, 0.085), (0, 0.05, 0.30, 0.060), (0, 0.06, 0.74, 0.055))
    arm = bent(
        0.05,
        (0, 0.06, 0.74, 0.055),
        (0, 0.0, 0.92, 0.055),
        (0, -0.18, 0.985, 0.050),
        (0, -0.34, 0.955, 0.046),
        (0, -0.42, 0.90, 0.040),
    )
    knob = ball((0, -0.43, 0.885), 0.055)
    band = mix(
        0.002, *[tube((0, 0.05 + dy, z), r, 0.022, 0.01) for z, r, dy in ((0.13, 0.092, 0), (0.56, 0.075, 0.005))]
    )
    hook = ringx((0, -0.34, 0.885), 0.045, 0.014)
    return [
        part(
            "post",
            mix(0.03, post, arm, knob),
            (-0.11, -0.50, -0.10),
            (0.11, 0.16, 1.05),
            grainy(WOOD, DARK),
            620,
            0.0068,
        ),
        part(
            "band",
            mix(0.002, band, hook),
            (-0.11, -0.41, 0.09),
            (0.11, 0.16, 0.95),
            flat(IRON, 0.35, 0.8),
            240,
            0.006,
            thin=True,
        ),
    ]


def bell():
    """Hangs from the origin."""

    def prof(z):
        u = np.clip(-(z + 0.09) / 0.46, 0, 1)
        return 0.155 + 0.05 * np.sin(u * 2.6) + 0.155 * u**3.2

    shell = lambda P: np.maximum((radius(P) - prof(P[:, 2])) * 0.8, np.maximum(P[:, 2] + 0.115, -0.55 - P[:, 2]))
    dome = egg((0, 0, -0.125), (0.165, 0.165, 0.075))
    hollow = lambda P: np.maximum((radius(P) - prof(P[:, 2]) + 0.035) * 0.8, P[:, 2] + 0.22)
    body = cut(0.008, mix(0.02, shell, dome), hollow)
    rings = mix(0.002, *[ring((0, 0, z), float(prof(np.array(z))) + 0.002, 0.012) for z in (-0.20, -0.44, -0.50)])
    loop = turn(ring((0, 0, -0.025), 0.045, 0.020), (0, 0, -0.025), "x", 90)
    crack = bent(
        0.002,
        (0.10, -0.33, -0.56, 0.010),
        (0.06, -0.32, -0.49, 0.009),
        (0.09, -0.28, -0.43, 0.008),
        (0.05, -0.25, -0.38, 0.005),
    )
    clap = mix(0.01, cone((0, 0, -0.2), (0, 0, -0.52), 0.022, 0.025), ball((0, 0, -0.565), 0.070))

    def bronze(P):
        n = len(P)
        k = np.clip(0.5 + 0.7 * noise(P, 6), 0, 1)[:, None]
        inside = np.clip((prof(P[:, 2]) - 0.018 - radius(P)) / 0.01, 0, 1)[:, None] * (P[:, 2] < -0.2)[:, None]
        c = (V(0.95, 0.50, 0.10) * k + V(0.78, 0.36, 0.06) * (1 - k)) * (1 - 0.6 * inside)
        return c, 0.28 + 0.15 * (1 - k[:, 0]), np.full(n, 0.85), np.zeros(n)

    return [
        part(
            "bell",
            cut(0.004, mix(0.006, body, rings, loop), crack),
            (-0.38, -0.38, -0.56),
            (0.38, 0.38, 0.05),
            bronze,
            1500,
            0.0075,
        ),
        part("clapper", clap, (-0.08, -0.08, -0.65), (0.08, 0.08, -0.18), flat(IRON, 0.4, 0.8), 180, 0.007, thin=True),
    ]


def pan():
    handle = bent(0.02, (0, 0, -0.02, 0.055), (0, 0, 0.20, 0.046), (0, 0, 0.36, 0.030))
    neck = cone((0, 0, 0.34), (0, 0.01, 0.50), 0.026, 0.034)
    C = 0.77
    lie = lambda f: turn(f, (0, 0, C), "x", 90)
    dish = lie(lambda P: np.maximum(radius(P - V(0, 0, C)) - 0.335 - (P[:, 2] - C) * 0.35, np.abs(P[:, 2] - C) - 0.055))
    dish = grow(dish, 0.012)
    hollow = lie(lambda P: np.maximum(radius(P - V(0, 0, C)) - 0.295 - (P[:, 2] - C) * 0.35, -(P[:, 2] - C) - 0.020))
    iron = mix(0.02, cut(0.01, dish, hollow), neck)
    a = lambda P: np.arctan2(P[:, 0], P[:, 2] - C)
    white = lambda P: np.maximum(
        np.hypot(P[:, 0] - 0.02, P[:, 2] - C + 0.01) - 0.205 - 0.035 * np.sin(a(P) * 3 + 1) - 0.02 * np.sin(a(P) * 5),
        np.abs(P[:, 1] + 0.008) - 0.018,
    )
    white = mix(0.02, white, egg((0.03, -0.012, C), (0.13, 0.03, 0.13)))
    yolk = egg((0.035, -0.040, C + 0.005), (0.088, 0.055, 0.088))
    return [
        part(
            "iron", iron, (-0.38, -0.10, 0.33), (0.38, 0.10, 1.15), flat((0.055, 0.06, 0.085), 0.32, 0.6), 820, 0.0072
        ),
        part(
            "handle",
            handle,
            (-0.08, -0.08, -0.09),
            (0.08, 0.08, 0.40),
            paint(flat(RED, 0.35), (lambda P: np.abs(P[:, 2] - 0.02) - 0.012, GOLD, 0.3, 0.8, 0.006)),
            220,
            0.006,
        ),
        part(
            "egg", white, (-0.26, -0.06, C - 0.26), (0.28, 0.02, C + 0.26), flat((0.93, 0.91, 0.86), 0.35), 320, 0.006
        ),
        part("yolk", yolk, (-0.07, -0.11, C - 0.1), (0.14, 0.02, C + 0.11), flat((0.98, 0.46, 0.02), 0.12), 140, 0.006),
    ]


def rake():
    stick = bump(
        bent(0.02, (0, 0, -0.03, 0.050), (0.008, 0, 0.5, 0.036), (0, 0, 1.02, 0.036)), lambda P: 0.003 * noise(P, 9)
    )
    bar = mix(
        0.02, cone((-0.285, 0, 1.06), (0.285, 0, 1.06), 0.040, 0.040), cone((0, 0, 0.92), (0, 0, 1.08), 0.048, 0.060)
    )
    tine = [
        bent(0.01, (x, 0, 1.06, 0.027), (x * 1.06, -0.10, 1.075, 0.025), (x * 1.10, -0.205, 1.02, 0.015))
        for x in np.linspace(-0.265, 0.265, 6)
    ]
    leaf = mix(
        0.004,
        egg((-0.16, -0.13, 1.10), (0.085, 0.055, 0.014)),
        cone((-0.24, -0.15, 1.10), (-0.09, -0.11, 1.105), 0.006, 0.006),
    )
    return [
        part(
            "stick",
            stick,
            (-0.07, -0.07, -0.10),
            (0.07, 0.07, 1.05),
            grainy((0.62, 0.32, 0.11), (0.45, 0.20, 0.06)),
            260,
            0.0065,
        ),
        part(
            "head",
            mix(0.008, bar, *tine),
            (-0.34, -0.24, 0.88),
            (0.34, 0.07, 1.13),
            flat((0.035, 0.30, 0.16), 0.35, 0.4),
            760,
            0.0065,
        ),
        part(
            "leaf",
            leaf,
            (-0.26, -0.20, 1.06),
            (-0.06, -0.06, 1.13),
            flat((0.85, 0.30, 0.03), 0.7),
            90,
            0.005,
            thin=True,
        ),
    ]


def plunger():
    stick = bent(0.01, (0, 0, -0.03, 0.046), (0, 0, 0.60, 0.038), (0, 0, 0.66, 0.038))

    def prof(z):
        u = np.clip((z - 0.62) / 0.30, 0, 1)
        return (
            0.075
            + 0.155 * np.sin(np.clip(u * 1.25, 0, 1) * np.pi / 2) ** 1.5
            + 0.018 * np.exp(-(((u - 0.96) / 0.06) ** 2))
        )

    cup = lambda P: np.maximum((radius(P) - prof(P[:, 2])) * 0.75, np.maximum(0.60 - P[:, 2], P[:, 2] - 0.925))
    hollow = lambda P: np.maximum((radius(P) - prof(P[:, 2]) + 0.035) * 0.75, 0.74 - P[:, 2])
    cup = cut(0.012, mix(0.02, cup, tube((0, 0, 0.62), 0.068, 0.05)), hollow)
    return [
        part(
            "stick",
            stick,
            (-0.06, -0.06, -0.09),
            (0.06, 0.06, 0.72),
            paint(
                grainy((0.70, 0.42, 0.16), (0.55, 0.28, 0.09)),
                (lambda P: np.abs(P[:, 2] - 0.12) - 0.03, TEAL, 0.5, 0, 0.006),
            ),
            200,
            0.006,
        ),
        part("cup", cup, (-0.27, -0.27, 0.55), (0.27, 0.27, 0.95), flat((0.80, 0.05, 0.035), 0.3), 800, 0.007),
    ]


def teapot():
    pot = bump(
        mix(0.03, egg((0, 0, 0.30), (0.275, 0.275, 0.235)), tube((0, 0, 0.055), 0.16, 0.055, 0.02)), lambda P: 0.0
    )
    spin = lambda f: turn(f, (0, 0, 0), "z", 24)
    spout = spin(
        bent(0.03, (0, -0.20, 0.20, 0.085), (0, -0.36, 0.27, 0.058), (0, -0.42, 0.42, 0.042), (0, -0.49, 0.50, 0.046))
    )
    spout = cut(0.01, spout, spin(cone((0, -0.46, 0.49), (0, -0.53, 0.56), 0.026, 0.034)))
    handle = spin(
        bent(
            0.02,
            (0, 0.24, 0.42, 0.034),
            (0, 0.40, 0.46, 0.034),
            (0, 0.46, 0.30, 0.034),
            (0, 0.38, 0.17, 0.034),
            (0, 0.24, 0.16, 0.034),
        )
    )
    lid = mix(0.02, egg((0, 0, 0.50), (0.165, 0.165, 0.065)), ring((0, 0, 0.49), 0.155, 0.018))
    knob = mix(0.01, ball((0, 0, 0.605), 0.052), cone((0, 0, 0.54), (0, 0, 0.60), 0.03, 0.03))

    def china(P):
        c, r, m, s = flat((0.90, 0.88, 0.84), 0.15)(P)
        a = around(P)
        n = len(P)
        h = P[:, 2]
        for band in (0.11, 0.455):
            k = np.clip((0.016 - np.abs(h - band)) / 0.004, 0, 1)[:, None] * (radius(P) < 0.29)[:, None]
            c = c + (V(*BLUE) - c) * k
        # Flowers round its belly.
        u = (a * 7 / 6.283) % 1 - 0.5
        x, y = u * 6.283 / 7 * 0.27, h - 0.285
        d = np.hypot(x, y)
        petals = 0.062 + 0.018 * np.cos(np.arctan2(y, x) * 5)
        k = np.clip((petals - d) / 0.005, 0, 1)[:, None] * (radius(P) < 0.29)[:, None]
        c = c + (V(*BLUE) - c) * k
        k = np.clip((0.024 - d) / 0.005, 0, 1)[:, None] * (radius(P) < 0.29)[:, None]
        c = c + (V(*YELLOW) - c) * k
        return c, r, m, s

    return [
        part("pot", mix(0.015, pot, spout), (-0.30, -0.56, 0.0), (0.30, 0.30, 0.58), china, 1300, 0.0068),
        part("handle", handle, (-0.24, 0.10, 0.10), (0.24, 0.50, 0.52), flat(BLUE, 0.15), 320, 0.006),
        part("lid", lid, (-0.19, -0.19, 0.44), (0.19, 0.19, 0.58), flat(BLUE, 0.15), 260, 0.006),
        part("knob", knob, (-0.06, -0.06, 0.53), (0.06, 0.06, 0.67), flat(GOLD, 0.2, 0.8), 110, 0.0055),
    ]


# --- tricks ---


def cactus():
    pot = both(
        mix(0.01, cone((0, 0, -0.03), (0, 0, 0.19), 0.145, 0.205), tube((0, 0, 0.215), 0.235, 0.045, 0.02)),
        above(-0.03),
    )
    a = lambda P, x=0: np.arctan2(P[:, 0] - x, P[:, 1])
    trunk = egg((0, 0, 0.50), (0.175, 0.175, 0.345))
    arm = bent(0.04, (0.12, 0, 0.42, 0.075), (0.28, 0, 0.44, 0.080), (0.31, 0, 0.62, 0.075))
    arm2 = bent(0.04, (-0.12, 0, 0.53, 0.06), (-0.235, 0, 0.55, 0.065), (-0.25, 0, 0.70, 0.058))
    ribs = lambda P: np.abs(np.sin(a(P) * 5))
    plant = bump(mix(0.03, trunk, arm, arm2), lambda P: 0.018 * ribs(P) * (np.abs(P[:, 0]) < 0.19))
    rng = np.random.default_rng(3)
    spikes = []
    for i in range(10):
        for h in np.linspace(0.30, 0.78, 6):
            t = (i + 0.5) / 10 * 6.283
            r = 0.175 * np.sqrt(max(0.05, 1 - ((h - 0.5) / 0.345) ** 2)) + 0.014
            x, y = np.sin(t) * r, np.cos(t) * r
            spikes.append(cone((x, y, h), (x * 1.34, y * 1.34, h + 0.02), 0.0095, 0.004))
    for s, x0, zs in ((1, 0.31, (0.48, 0.56, 0.64)), (-1, -0.25, (0.58, 0.66))):
        for z in zs:
            for t in (0.4, 2.0, 3.5, 5.0):
                x, y = x0 + np.sin(t) * 0.075, np.cos(t) * 0.075
                spikes.append(cone((x, y, z), (x0 + np.sin(t) * 0.125, np.cos(t) * 0.125, z + 0.01), 0.0095, 0.004))
    flower = mix(
        0.012,
        *[
            egg((np.sin(t) * 0.072, np.cos(t) * 0.072 - 0.01, 0.865), (0.052, 0.052, 0.030))
            for t in np.arange(6) * 1.047
        ],
    )
    heart = ball((0, -0.01, 0.885), 0.040)
    soil = tube((0, 0, 0.235), 0.2, 0.025)
    return [
        part(
            "pot",
            pot,
            (-0.25, -0.25, -0.04),
            (0.25, 0.25, 0.27),
            paint(
                flat((0.66, 0.20, 0.07), 0.8),
                (
                    lambda P: np.abs(P[:, 2] - 0.09 - 0.02 * np.sign(np.sin(around(P) * 12))) - 0.016,
                    CREAM,
                    0.8,
                    0,
                    0.005,
                ),
            ),
            420,
            0.007,
        ),
        part(
            "soil",
            soil,
            (-0.21, -0.21, 0.20),
            (0.21, 0.21, 0.27),
            flat((0.06, 0.03, 0.015), 0.95),
            60,
            0.008,
            texture=0.4,
        ),
        part(
            "plant",
            plant,
            (-0.34, -0.21, 0.18),
            (0.41, 0.21, 0.87),
            lambda P: (lambda c, r, m, s: (c * (0.55 + 0.6 * ribs(P))[:, None], r, m, s))(
                *flat((0.07, 0.40, 0.13), 0.55)(P)
            ),
            1000,
            0.007,
        ),
        part(
            "spikes",
            mix(0.0005, *spikes),
            (-0.40, -0.27, 0.26),
            (0.46, 0.27, 0.83),
            flat((0.95, 0.90, 0.70), 0.5),
            1100,
            0.0048,
            thin=True,
            texture=0.4,
        ),
        part("flower", flower, (-0.14, -0.15, 0.82), (0.14, 0.13, 0.91), flat((0.92, 0.10, 0.34), 0.5), 220, 0.0055),
        part("heart", heart, (-0.05, -0.06, 0.84), (0.05, 0.04, 0.93), flat(YELLOW, 0.5), 60, 0.006, thin=True),
    ]


def umbrella_stick():
    crook = bent(0.02, (0, 0, 0.0, 0.036), (0, 0, 0.12, 0.036), (0, 0, 0.42, 0.024), (0, 0, 0.94, 0.022))
    grip = bent(0.01, (0, 0, -0.03, 0.055), (0, 0, 0.15, 0.048))
    return [
        part("stick", crook, (-0.05, -0.05, 0.05), (0.05, 0.05, 1.0), flat(STEEL, 0.25, 0.8), 160, 0.006, thin=True),
        part("grip", grip, (-0.07, -0.07, -0.09), (0.07, 0.07, 0.21), grainy(WOOD, DARK), 140, 0.006),
    ]


def umbrella():
    """The canopy, open, hanging from its tip at the origin; the game folds it."""
    R = 0.60
    a = lambda P: np.arctan2(P[:, 0], P[:, 1])

    def rim(P):
        u = np.abs(((a(P) * 8 / (2 * np.pi)) % 1) - 0.5) * 2
        return u

    def sheet(P):
        r = radius(P)
        sag = 0.030 * (1 - rim(P) ** 2) * np.clip(r / 0.5, 0, 1)
        dome = -0.62 * (1 - np.sqrt(np.clip(1 - (r / 0.66) ** 2, 0.02, 1))) - sag
        edge = 0.50 + 0.05 * rim(P) ** 2
        return np.maximum((np.abs(P[:, 2] - dome) - 0.017) * 0.55, r - edge)

    tip = mix(0.01, cone((0, 0, -0.02), (0, 0, 0.10), 0.028, 0.012), ball((0, 0, 0.0), 0.034))
    ends = mix(
        0.001, *[ball((np.sin(t) * 0.545, np.cos(t) * 0.545, -0.285), 0.022) for t in (np.arange(8)) * np.pi / 4]
    )

    def stripes(P):
        k = (np.floor(a(P) * 8 / (2 * np.pi) + 8) % 2)[:, None]
        n = len(P)
        hem = np.clip((radius(P) - 0.49) / 0.006, 0, 1)[:, None]
        c = V(0.72, 0.02, 0.04) * k + V(0.90, 0.80, 0.62) * (1 - k)
        return c * (1 - hem * 0.25), np.full(n, 0.65), np.zeros(n), np.zeros(n)

    return [
        part("sheet", sheet, (-0.58, -0.58, -0.46), (0.58, 0.58, 0.04), stripes, 1100, 0.0065),
        part(
            "tip",
            mix(0.001, tip, ends),
            (-0.58, -0.58, -0.33),
            (0.58, 0.58, 0.12),
            flat(GOLD, 0.3, 0.8),
            260,
            0.0062,
            thin=True,
        ),
    ]


def clock():
    wood = mix(
        0.004,
        box((0, 0, 0.06), (0.215, 0.160, 0.085), 0.02),
        box((0, 0, 0.36), (0.165, 0.125, 0.26), 0.02),
        box((0, 0, 0.76), (0.215, 0.155, 0.185), 0.03),
        box((0, 0, 0.60), (0.195, 0.15, 0.022), 0.012),
        box((0, 0, 0.945), (0.240, 0.18, 0.024), 0.014),
    )
    hood = both(turn(tube((0, 0, 0.93), 0.195, 0.14, 0.02), (0, 0, 0.93), "x", 90), above(0.94))
    wood = mix(0.004, wood, hood)
    window = box((0, -0.14, 0.355), (0.105, 0.06, 0.185), 0.03)
    wood = cut(0.008, wood, window)
    knobs = mix(0.001, mirror(ball((0.205, -0.02, 1.005), 0.042)), ball((0, -0.02, 1.155), 0.050))
    dial = turn(tube((0, -0.155, 0.765), 0.160, 0.016, 0.008), (0, -0.155, 0.765), "x", 90)
    bezel = turn(ring((0, -0.165, 0.765), 0.163, 0.018), (0, -0.165, 0.765), "x", 90)
    bob = mix(
        0.004,
        cone((0, -0.105, 0.50), (0, -0.105, 0.27), 0.010, 0.010),
        turn(tube((0, -0.105, 0.255), 0.062, 0.014, 0.008), (0, -0.105, 0.255), "x", 90),
    )

    def face(P):
        c, r, m, s = flat((0.90, 0.84, 0.68), 0.35)(P)
        x, z = P[:, 0], P[:, 2] - 0.765
        d = np.hypot(x, z)
        a = np.arctan2(x, z)
        u = (a * 12 / 6.283 + 0.5) % 1 - 0.5
        tick = (np.abs(u) * 6.283 / 12 * d < 0.011) & (d > 0.105) & (d < 0.135)

        def hand(t, l, w):
            along, off = x * np.sin(t) + z * np.cos(t), x * np.cos(t) - z * np.sin(t)
            return (along > -0.02) & (along < l) & (np.abs(off) < w * (1 - 0.5 * np.clip(along / l, 0, 1)))

        k = tick | hand(5.24, 0.075, 0.016) | hand(1.05, 0.108, 0.013) | (d < 0.018)
        # A rosy blush: this one is alive.
        b = np.hypot(np.abs(x) - 0.085, z + 0.045) < 0.026
        c[b] = V(0.90, 0.36, 0.26)
        c[k] = V(*BLACK)
        return c, r, m, s

    return [
        part(
            "case",
            wood,
            (-0.27, -0.20, -0.05),
            (0.27, 0.20, 1.15),
            grainy((0.42, 0.13, 0.04), (0.22, 0.06, 0.02)),
            1100,
            0.0072,
        ),
        part(
            "dark",
            box((0, -0.088, 0.355), (0.10, 0.006, 0.18), 0.004),
            (-0.12, -0.11, 0.16),
            (0.12, -0.07, 0.55),
            flat((0.035, 0.015, 0.012), 0.5),
            60,
            0.006,
            texture=0.4,
        ),
        part("dial", dial, (-0.17, -0.19, 0.59), (0.17, -0.13, 0.94), face, 200, 0.0045, texture=1.8),
        part(
            "gold",
            mix(0.001, bezel, bob, knobs),
            (-0.26, -0.20, 0.17),
            (0.26, 0.06, 1.22),
            flat(GOLD, 0.25, 0.85),
            620,
            0.006,
            thin=True,
        ),
    ]


def sewing():
    base = box((0, 0, 0.055), (0.335, 0.185, 0.060), 0.025)
    bed = box((0, 0, 0.130), (0.305, 0.155, 0.025), 0.018)
    arm = mix(
        0.05,
        cone((0.215, 0, 0.16), (0.225, 0, 0.44), 0.085, 0.080),
        cone((0.225, 0, 0.455), (-0.20, 0, 0.475), 0.085, 0.072),
        cone((-0.20, 0, 0.47), (-0.205, 0, 0.33), 0.078, 0.066),
    )
    wheel_ = mix(
        0.004,
        ringx((0.355, 0, 0.45), 0.110, 0.026),
        turn(tube((0.345, 0, 0.45), 0.042, 0.045, 0.01), (0.345, 0, 0.45), "y", 90),
        *[
            cone((0.355, 0, 0.45), (0.355, np.sin(t) * 0.1, 0.45 + np.cos(t) * 0.1), 0.014, 0.014)
            for t in np.arange(5) * 1.2566
        ],
    )
    needle = mix(
        0.004,
        cone((-0.205, 0, 0.32), (-0.205, 0, 0.16), 0.016, 0.009),
        box((-0.205, -0.01, 0.185), (0.030, 0.045, 0.010), 0.006),
        tube((-0.205, 0, 0.30), 0.03, 0.03, 0.01),
    )
    spool = mix(
        0.002,
        tube((0.05, 0, 0.60), 0.052, 0.045, 0.01),
        tube((0.05, 0, 0.555), 0.066, 0.010, 0.006),
        tube((0.05, 0, 0.648), 0.066, 0.010, 0.006),
    )
    swirl = lambda P: np.minimum(
        np.abs(np.hypot(P[:, 0] - 0.10, P[:, 2] - 0.465) - 0.040) - 0.006,
        np.minimum(
            np.abs(np.hypot(P[:, 0] + 0.02, P[:, 2] - 0.475) - 0.030) - 0.006,
            np.maximum(np.abs(P[:, 2] - 0.47) - 0.005, np.abs(P[:, 0] + 0.10) - 0.05),
        ),
    )
    line = lambda P: np.abs(P[:, 2] - 0.136) - 0.005
    return [
        part("base", base, (-0.35, -0.20, -0.02), (0.35, 0.20, 0.13), grainy(WOOD, DARK, 0), 200, 0.007),
        part(
            "iron",
            mix(0.012, bed, arm),
            (-0.32, -0.18, 0.10),
            (0.33, 0.18, 0.57),
            paint(
                flat((0.015, 0.045, 0.075), 0.18, 0.1), (swirl, GOLD, 0.3, 0.6, 0.006), (line, GOLD, 0.3, 0.6, 0.004)
            ),
            860,
            0.0062,
        ),
        part(
            "steel",
            mix(0.002, wheel_, needle),
            (-0.25, -0.15, 0.15),
            (0.40, 0.15, 0.60),
            flat(STEEL, 0.2, 0.9),
            620,
            0.0055,
            thin=True,
        ),
        part(
            "spool",
            bump(spool, lambda P: 0.003 * np.sin(P[:, 2] * 420) * (np.abs(P[:, 2] - 0.6) < 0.04)),
            (-0.03, -0.08, 0.53),
            (0.13, 0.08, 0.67),
            paint(flat(CREAM, 0.6), (lambda P: np.abs(P[:, 2] - 0.60) - 0.036, RED, 0.8, 0, 0.005)),
            200,
            0.0055,
        ),
    ]


def balloons():
    spots = [
        ((-0.20, 0.02, 0.84), 0.205, RED),
        ((0.21, 0.05, 0.80), 0.190, (0.02, 0.22, 0.72)),
        ((0.02, -0.12, 1.10), 0.215, (0.96, 0.50, 0.02)),
        ((0.03, 0.18, 1.02), 0.17, (0.12, 0.45, 0.10)),
    ]
    out = []
    string = mix(
        0.003,
        *[
            bent(
                0.01,
                (0, 0, -0.02, 0.014),
                (c[0] * 0.35, c[1] * 0.35, 0.30, 0.011),
                (c[0] * 0.95, c[1] * 0.95, c[2] - r * 1.12, 0.011),
            )
            for c, r, _ in spots
        ],
    )
    knot = ball((0, 0, 0.05), 0.045)
    for i, (c, r, tone) in enumerate(spots):
        shape = mix(0.03, egg(c, (r, r, r * 1.10)), egg((c[0], c[1], c[2] - r * 0.55), (r * 0.66, r * 0.66, r * 0.62)))
        tail = cone((c[0], c[1], c[2] - r * 1.10), (c[0], c[1], c[2] - r * 1.26), 0.012, 0.034)
        out.append(
            part(
                f"b{i}",
                mix(0.012, shape, tail),
                [c[0] - r, c[1] - r, c[2] - r * 1.35],
                [c[0] + r, c[1] + r, c[2] + r * 1.12],
                flat(tone, 0.12),
                380,
                0.0075,
            )
        )
    return out + [
        part(
            "string",
            mix(0.01, string, knot),
            (-0.24, -0.16, -0.05),
            (0.26, 0.22, 0.92),
            flat(WHITE, 0.8),
            380,
            0.0055,
            thin=True,
        )
    ]


def accordion():
    L0, L1 = 0.155, 0.56
    plate = lambda z, h: box((0, 0, z), (0.235, 0.155, h), 0.035)
    bellows = (
        lambda P: (
            np.maximum(np.abs(P[:, 0]) - 0.195, np.abs(P[:, 1]) - 0.118)
            - 0.030 * np.abs(((P[:, 2] - L0) / (L1 - L0) * 6) % 1 - 0.5) * 2
        )
        * 0.72
    )
    bellows = grow(both(both(bellows, above(L0 - 0.03)), below(L1 + 0.03)), 0.006)
    keys = mix(0.001, *[box((x, -0.158, 0.075), (0.021, 0.016, 0.052), 0.006) for x in np.linspace(-0.175, 0.175, 8)])
    flats = mix(
        0.001, *[box((x, -0.172, 0.098), (0.012, 0.018, 0.030), 0.005) for x in (-0.15, -0.10, 0.0, 0.05, 0.10)]
    )
    studs = mix(0.001, *[ball((x, -0.16, z), 0.019) for x in np.linspace(-0.15, 0.15, 6) for z in (0.605, 0.655)])
    trim = mix(0.001, *[box((0, 0, z), (0.240, 0.160, 0.010), 0.008) for z in (0.145, 0.575, -0.005, 0.70)])

    def folds(P):
        c, r, m, s = flat((0.86, 0.74, 0.52), 0.7)(P)
        u = np.abs(((P[:, 2] - L0) / (L1 - L0) * 6) % 1 - 0.5) * 2
        k = np.clip((u - 0.72) / 0.05, 0, 1)[:, None]
        return c + (V(*RED) - c) * k, r, m, s

    return [
        part(
            "plate",
            mix(0.001, plate(0.07, 0.085), plate(0.64, 0.072)),
            (-0.25, -0.17, -0.03),
            (0.25, 0.17, 0.73),
            flat((0.62, 0.02, 0.05), 0.16, 0.1),
            360,
            0.007,
        ),
        part("bellows", bellows, (-0.25, -0.17, 0.12), (0.25, 0.17, 0.60), folds, 720, 0.0068),
        part("keys", keys, (-0.21, -0.19, 0.01), (0.21, -0.13, 0.14), flat(WHITE, 0.2), 240, 0.005, thin=True),
        part(
            "flats",
            mix(0.001, flats),
            (-0.18, -0.21, 0.05),
            (0.13, -0.15, 0.14),
            flat(BLACK, 0.2),
            140,
            0.005,
            thin=True,
        ),
        part(
            "gold",
            mix(0.001, trim, studs),
            (-0.26, -0.19, -0.03),
            (0.26, 0.18, 0.73),
            flat(GOLD, 0.25, 0.8),
            520,
            0.006,
            thin=True,
        ),
    ]


CAST = {
    f.__name__: f
    for f in (
        chicken_leg,
        donkey_leg,
        pram,
        wheel,
        goose,
        dog,
        ram,
        rooster,
        pig,
        bell_hook,
        bell,
        pan,
        rake,
        plunger,
        teapot,
        cactus,
        umbrella_stick,
        umbrella,
        clock,
        sewing,
        balloons,
        accordion,
    )
}
