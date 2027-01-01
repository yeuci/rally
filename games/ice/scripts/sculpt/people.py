"""Thin Ice's cast. Not run by itself: build.sh hands it to tooling/clay/character.py, and tooling/clay/preview.py
renders it. A player's colour goes where the paint says `seat`.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import *

Z = HEAD_Z
ORANGE = (0.93, 0.34, 0.03)
NAVY = (0.025, 0.04, 0.10)
FUR = (0.86, 0.90, 0.95)
ICE = (0.22, 0.48, 0.74)

below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
WOOL = flat(SEAT, 0.92, 0, 1)
DARK = tuple(0.5 * c for c in SEAT)
round_ = lambda P: np.arctan2(P[:, 0], -P[:, 1])
stripes = lambda along, w: lambda P: np.abs((along(P) / w) % 1 - 0.5) * w - w / 4
# Ribs of a knitted hat, scarf or cuff, and its stitches.
ribs = lambda n, deep=0.008: lambda P: deep * np.abs(np.sin(round_(P) * n)) + 0.002 * np.sin(P[:, 2] * 260)


def tufts(deep, k=17, seed=0):
    """Long fur: locks that hang down and lie over each other."""

    def f(P):
        a = round_(P) * 3.2 + 0.9 * noise(P, 4, seed)
        lock = np.abs(np.sin(a * 2.1 + noise(P, 6, seed + 1))) ** 0.6
        row = (P[:, 2] * k / 6 + 0.55 * noise(P, 5, seed + 2)) % 1
        return deep * (row * 0.75 + lock * 0.5) + deep * 0.35 * noise(P, 26, seed + 3)

    return f


def scarf(y=0.0, r=0.215, thick=0.075, tail=True):
    """Round the neck, one end over the shoulder in front."""
    wrap = mix(
        0.03,
        turn(ring((0, y, 1.245), r, thick, (1.08, 1, 1)), (0, y, 1.245), "x", 7),
        turn(ring((0, y, 1.325), r - 0.02, thick * 0.8, (1.08, 1, 1)), (0, y, 1.325), "x", -6),
    )
    end = mix(
        0.02,
        egg((0.13, -0.27, 1.20), (0.085, 0.07, 0.08)),
        cone((0.14, -0.33, 1.14), (0.19, -0.395, 0.82), 0.066, 0.090, 0.5),
    )
    whole = mix(0.02, wrap, end) if tail else wrap
    return bump(whole, lambda P: 0.005 * np.abs(np.sin((P[:, 2] * 0.6 + round_(P) * 0.22) * 70)))


scarf_bars = (stripes(lambda P: P[:, 2] + 0.03, 0.16), WHITE, 0.92, 0, 0.006)


def beanie(size=0.05, z=0.30, bobble=True):
    """A woollen hat with its edge turned up."""
    dome = bump(
        both(mix(0.05, grow(skull, size), egg((0, 0.05, Z + 0.34), (0.44, 0.43, 0.36))), above(Z + z)), ribs(15)
    )
    edge = bump(both(grow(skull, size + 0.03), lambda P: np.abs(P[:, 2] - Z - z - 0.005) - 0.062), ribs(15, 0.012))
    return (mix(0.015, dome, ball((0, 0.06, Z + 0.78), 0.02)) if bobble else dome), edge


bobble = bump(ball((0, 0.06, Z + 0.80), 0.135), lambda P: 0.022 * noise(P, 22) + 0.012 * noise(P, 44))


def boots(tone, trim=None, r=0.0):
    """Big ones, with a fur edge."""
    shaft = mirror(
        bump(
            mix(
                0.05,
                cone((0.164, 0.01, 0.34), (0.168, 0.01, 0.10), 0.135 + r, 0.115 + r),
                egg((0.172, -0.10, 0.085), (0.125 + r, 0.205, 0.10)),
            ),
            lambda P: 0.004 * noise(P, 10),
        )
    )
    parts = [
        Part(
            "boot",
            both(shaft, lambda P: np.maximum(P[:, 2] - 0.35, 0.022 - P[:, 2])),
            (-0.4, -0.42, -0.02),
            (0.4, 0.24, 0.42),
            flat(tone, 0.6),
            FOOT,
            420,
            0.006,
        ),
        Part("sole", sole(1.1), *FOOT_BOX, flat((0.03, 0.025, 0.025), 0.8), ("foot", "toes"), 150, 0.006, True),
    ]
    if trim:
        edge = mirror(
            bump(ring((0.164, 0.01, 0.345), 0.110 + r, 0.050), lambda P: 0.014 * noise(P, 22) + 0.008 * noise(P, 46))
        )
        parts.append(Part("trim", edge, (-0.38, -0.24, 0.26), (0.38, 0.26, 0.43), flat(trim, 0.95), LEG, 300, 0.0065))
    return parts


def timber():
    """Fells trees all summer and does not see why he should stop in winter."""
    tone = (0.88, 0.50, 0.34)
    ginger = (0.62, 0.17, 0.025)
    beard = bump(
        cut(
            0.03,
            both(
                mix(
                    0.07,
                    grow(skull, 0.050),
                    egg((0, -0.20, Z - 0.42), (0.36, 0.28, 0.32)),
                    cone((0, -0.28, Z - 0.5), (0, -0.33, Z - 0.80), 0.20, 0.06),
                ),
                lambda P: np.maximum(
                    P[:, 2] - (Z - 0.10) - 0.9 * np.clip(np.abs(P[:, 0]) - 0.26, 0, 1), P[:, 1] - 0.05
                ),
            ),
            egg((0, -0.47, Z - 0.20), (0.095, 0.12, 0.040)),
        ),
        lambda P: 0.016
        * np.sin(round_(P) * 13 + P[:, 2] * 9 + 2 * noise(P, 5))
        * np.clip((Z - 0.1 - P[:, 2]) * 6, 0, 1)
        + 0.006 * noise(P, 20),
    )
    tache = mirror(
        bump(
            mix(
                0.02,
                egg((0.085, -0.490, Z - 0.135), (0.100, 0.055, 0.050)),
                cone((0.13, -0.480, Z - 0.14), (0.27, -0.43, Z - 0.20), 0.045, 0.018),
            ),
            lambda P: 0.006 * np.sin(P[:, 0] * 90 + P[:, 2] * 40),
        )
    )
    hat, edge = beanie(0.055, 0.27, False)
    body = torso(0.35, 0.265, 0.345, 0.86, 0.15)
    shirt = bump(
        cut(0.01, both(grow(body, 0.014), above(0.50)), egg((0, -0.14, 1.33), (0.15, 0.3, 0.16))),
        lambda P: folds("z", 0.72, 0.008, 40, 0.12)(P) + 0.003 * noise(P, 9),
    )
    checked = lambda along: (
        (stripes(lambda P: P[:, 2] + 0.02, 0.19), DARK, 0.92, 0, 0.006, 1),
        (
            lambda P: np.maximum(stripes(along, 0.19)(P), stripes(lambda P: P[:, 2] + 0.02, 0.19)(P)),
            (0.22,) * 3,
            0.92,
            0,
            0.006,
            1,
        ),
        (
            lambda P: np.maximum(stripes(along, 0.19)(P), -stripes(lambda P: P[:, 2] + 0.02, 0.19)(P)),
            DARK,
            0.92,
            0,
            0.006,
            1,
        ),
    )
    brace = mirror(
        both(grow(body, 0.032), lambda P: np.maximum(np.abs(P[:, 0] - 0.145 - 0.02 * P[:, 2]) - 0.034, above(0.55)(P)))
    )
    jeans = (0.035, 0.075, 0.18)
    y = front_of(grow(body, 0.032), 0.62, 0.155)
    buttons = mirror(mix(0.004, *[egg((0.157, y - 0.004, z), (0.026, 0.016, 0.026)) for z in (0.60,)]))
    return [
        Part(
            "head",
            head(None, egg((0, -0.475, Z - 0.05), (0.088, 0.085, 0.075))),
            *HEAD_BOX,
            skin(None, tone),
            ("head", "chest"),
            1100,
            0.0085,
            texture=1.4,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.05, 0.20, 0.10), 0.105, -0.1), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.262, 0.300, 0.262, 1.9), *BROW_BOX, flat(ginger, 0.8), ("head",), 120, 0.005),
        Part(
            "beard", beard, (-0.6, -0.72, 0.74), (0.6, 0.12, 1.92), flat(ginger, 0.85), ("head", "chest"), 980, 0.0085
        ),
        Part(
            "tache",
            tache,
            (-0.34, -0.62, 1.38),
            (0.34, -0.34, 1.62),
            flat((0.72, 0.22, 0.035), 0.8),
            ("head",),
            220,
            0.005,
        ),
        Part("hat", hat, (-0.66, -0.66, 1.84), (0.66, 0.66, 2.48), WOOL, ("head",), 700, 0.0085),
        Part("edge", edge, (-0.66, -0.66, 1.84), (0.66, 0.66, 2.06), WOOL, ("head",), 560, 0.0075),
        Part(
            "shirt",
            shirt,
            (-0.50, -0.46, 0.46),
            (0.50, 0.44, 1.36),
            paint(WOOL, *checked(lambda P: round_(P) * 0.36 + 0.02)),
            TORSO,
            620,
            0.0072,
            texture=1.1,
        ),
        Part(
            "brace",
            brace,
            (-0.34, -0.48, 0.5),
            (0.34, 0.46, 1.34),
            flat((0.30, 0.03, 0.02), 0.6),
            TORSO,
            240,
            0.0055,
            True,
        ),
        Part("button", buttons, (-0.24, -0.5, 0.54), (0.24, -0.2, 0.66), flat(GOLD, 0.3, 1), TORSO, 60, 0.004, True),
        Part(
            "sleeve",
            sleeve(0.145, 0.128, 0.130, 0.68),
            *ARM_BOX,
            paint(WOOL, *checked(lambda P: P[:, 0])),
            ARM,
            420,
            0.0065,
        ),
        Part("cuff", cuff(0.69, 0.030, 0.138), *ARM_BOX, WOOL, ARM, 200, 0.006, True),
        Part("hand", hand(1.12), *HAND_BOX, flat((0.45, 0.22, 0.07), 0.75), ARM, 480, 0.006, texture=0.7),
        Part(
            "trousers",
            trousers(0.19, 0.155, 0.16),
            (-0.42, -0.34, 0.1),
            (0.42, 0.34, 0.76),
            flat(jeans, 0.85),
            LEG,
            420,
            0.007,
        ),
        *boots((0.28, 0.12, 0.035)),
    ]


def yeti():
    """Nobody has ever seen him. He finds that hurtful."""
    fur = lambda f, deep=0.034, k=17, seed=0: bump(grow(f, -deep * 0.4), tufts(deep, k, seed))
    grin = smile(0.170, 0.030, -0.085)
    plate = cut(
        0.03,
        both(grow(skull, 0.030), lambda P: np.hypot(P[:, 0] / 0.370, (P[:, 2] - (Z - 0.045)) / 0.305) * 0.3 - 0.3),
        sockets,
    )
    face = both(
        mix(0.03, cut(0.03, plate, grin), egg((0, -0.475, Z - 0.075), (0.105, 0.060, 0.062))), lambda P: P[:, 1] + 0.12
    )
    mane = cut(
        0.05,
        fur(
            mix(
                0.10,
                grow(skull, 0.085),
                egg((0, 0.06, Z + 0.30), (0.44, 0.42, 0.40)),
                egg((0, 0.05, Z - 0.34), (0.46, 0.40, 0.22)),
            ),
            0.050,
        ),
        lambda P: np.maximum(np.hypot(P[:, 0] / 0.345, (P[:, 2] - (Z - 0.05)) / 0.285) * 0.3 - 0.3, P[:, 1] + 0.16),
    )
    horn = mirror(
        bump(
            mix(
                0.03,
                cone((0.34, 0.02, Z + 0.42), (0.50, 0.0, Z + 0.56), 0.085, 0.066),
                cone((0.50, 0.0, Z + 0.56), (0.55, -0.03, Z + 0.76), 0.066, 0.016),
            ),
            lambda P: 0.006 * np.sin((P[:, 2] + P[:, 0] * 0.5) * 95),
        )
    )
    teeth = mirror(cone((0.085, -0.475, Z - 0.245), (0.088, -0.492, Z - 0.155), 0.030, 0.012))
    tummy = fur(
        mix(0.10, torso(0.385, 0.295, 0.37, 0.90, 0.17), egg((0, -0.03, 0.76), (0.385, 0.33, 0.30))), 0.042, 15, 9
    )
    arm = bump(
        mirror(
            mix(
                0.05,
                cone((0.20, 0, ARM_Z), (0.47, 0, ARM_Z), 0.155, 0.145),
                cone((0.47, 0, ARM_Z), (0.72, 0, ARM_Z), 0.145, 0.150),
            )
        ),
        lambda P: 0.030 * ((np.abs(P[:, 0]) * 7 + 0.5 * noise(P, 6)) % 1)
        + 0.014 * np.abs(np.sin(np.arctan2(P[:, 1], P[:, 2] - ARM_Z) * 7 + 2 * noise(P, 7)))
        - 0.012,
    )
    leg = bump(
        mirror(cone((0.14, 0, 0.46), (0.168, 0, 0.17), 0.185, 0.165)),
        lambda P: 0.028 * ((-P[:, 2] * 8 + 0.5 * noise(P, 6)) % 1) + 0.012 * noise(P, 24) - 0.010,
    )
    foot = mirror(
        mix(
            0.03,
            egg((0.180, -0.10, 0.07), (0.125, 0.20, 0.080)),
            egg((0.172, 0.03, 0.08), (0.10, 0.11, 0.085)),
            *[ball((0.18 + dx, -0.275 + abs(dx) * 0.35, 0.052), 0.050) for dx in (-0.075, 0, 0.075)],
        )
    )
    # A hat that was knitted for somebody smaller.
    knit = lambda f: turn(f, (0, 0, Z + 0.4), "y", 7)
    cap = knit(bump(both(egg((0, 0.05, Z + 0.50), (0.335, 0.345, 0.355)), above(Z + 0.56)), ribs(13)))
    turnup = knit(
        bump(
            both(egg((0, 0.05, Z + 0.50), (0.375, 0.385, 0.30)), lambda P: np.abs(P[:, 2] - Z - 0.555) - 0.052),
            ribs(13, 0.012),
        )
    )
    shadow = (0.50, 0.64, 0.82)
    # Blue in the depth of the fur.
    coat = lambda deep, k, seed: lambda P: (
        V(*FUR) + (V(*shadow) - V(*FUR)) * np.clip(1 - tufts(deep, k, seed)(P) / (deep * 0.85), 0, 1)[:, None] * 0.75,
        np.full(len(P), 0.95),
        np.zeros(len(P)),
        np.zeros(len(P)),
    )
    limb = lambda P: (
        V(*FUR) * (1 - 0.14 * np.clip(noise(P, 11), 0, 1))[:, None] + 0,
        np.full(len(P), 0.95),
        np.zeros(len(P)),
        np.zeros(len(P)),
    )
    return [
        Part(
            "head",
            face,
            (-0.46, -0.66, 1.26),
            (0.46, -0.06, 2.02),
            skin(grin, ICE),
            ("head",),
            820,
            0.0075,
            texture=1.5,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.42, 0.17, 0.02), 0.120, 0.05), ("head",), 280, 0.0035, texture=2.4),
        Part(
            "brow",
            bump(brows(0.315, 0.335, 0.275, 2.2), lambda P: 0.012 * noise(P, 30)),
            (-0.38, -0.60, 1.82),
            (0.38, -0.28, 2.1),
            flat(FUR, 0.95),
            ("head",),
            180,
            0.006,
        ),
        Part("mane", mane, (-0.70, -0.66, 1.12), (0.70, 0.66, 2.44), coat(0.050, 17, 0), ("head",), 1250, 0.0095),
        Part(
            "horn",
            horn,
            (-0.62, -0.16, 1.98),
            (0.62, 0.14, 2.48),
            flat((0.78, 0.62, 0.36), 0.45),
            ("head",),
            300,
            0.0065,
        ),
        Part(
            "cap",
            cap,
            (-0.5, -0.46, 2.12),
            (0.5, 0.52, 2.60),
            paint(WOOL, (stripes(lambda P: P[:, 2] + 0.07, 0.17), WHITE, 0.92, 0, 0.008)),
            ("head",),
            420,
            0.0085,
        ),
        Part("turnup", turnup, (-0.5, -0.46, 2.08), (0.5, 0.52, 2.34), WOOL, ("head",), 440, 0.0075),
        Part("teeth", teeth, (-0.13, -0.55, 1.38), (0.13, -0.42, 1.54), flat(WHITE, 0.25), ("head",), 80, 0.004, True),
        Part(
            "body",
            both(tummy, lambda P: P[:, 2] - 1.27),
            (-0.56, -0.52, 0.34),
            (0.56, 0.5, 1.32),
            coat(0.042, 15, 9),
            TORSO,
            800,
            0.0085,
        ),
        Part(
            "scarf",
            scarf(0.0, 0.265, 0.088),
            (-0.46, -0.55, 0.68),
            (0.46, 0.42, 1.46),
            paint(WOOL, scarf_bars),
            ("chest",),
            700,
            0.007,
        ),
        Part("arm", arm, (-0.94, -0.24, 0.86), (0.94, 0.24, 1.34), limb, ARM, 560, 0.0075),
        Part(
            "hand",
            hand(1.25, False),
            (-1.14, -0.28, 0.9),
            (1.14, 0.2, 1.3),
            flat(ICE, 0.5),
            ARM,
            480,
            0.0065,
            texture=0.7,
        ),
        Part("leg", leg, (-0.44, -0.34, 0.04), (0.44, 0.34, 0.72), limb, LEG, 420, 0.0075),
        Part("foot", foot, (-0.38, -0.44, -0.03), (0.38, 0.22, 0.24), flat(ICE, 0.5), FOOT, 420, 0.006),
    ]


def mitten():
    """Her mother put it all on her. She cannot quite put her arms down."""
    tone = (0.72, 0.36, 0.20)
    black = (0.016, 0.011, 0.012)
    grin = smile(0.140, 0.028, -0.050)
    gap = lambda P: np.maximum(np.abs(P[:, 0]) - 0.034, np.abs(P[:, 2] - (Z - 0.186)) - 0.016)
    opening = lambda P: np.maximum(
        np.hypot(P[:, 0] / 0.395, (P[:, 2] - (Z - 0.01)) / 0.375) * 0.35 - 0.35, P[:, 1] + 0.10
    )
    hood = bump(
        cut(
            0.04,
            mix(
                0.08,
                grow(skull, 0.095),
                egg((0, 0.10, Z + 0.05), (0.56, 0.52, 0.56)),
                cone((0, 0.05, 1.25), (0, 0.02, 1.4), 0.30, 0.36),
            ),
            opening,
        ),
        lambda P: -0.008 * np.exp(-((P[:, 0] / 0.012) ** 2)) + 0.007 * noise(P, 6),
    )
    hood = both(hood, lambda P: 1.17 - P[:, 2])

    def fluff(P):
        # A ring of fur round the face, leaning forward.
        q = np.hypot(P[:, 0] / 1.02, (P[:, 2] - (Z - 0.01)) / 0.985)
        y = -0.290 - 0.10 * np.clip((P[:, 2] - Z) / 0.4, -1, 1)
        return np.hypot(q - 0.425, (P[:, 1] - y) * 0.9) - 0.088

    fluff_ = bump(fluff, lambda P: 0.024 * noise(P, 16) + 0.016 * noise(P, 34))
    fringe = bump(
        mix(
            0.03,
            egg((0.12, -0.405, Z + 0.235), (0.17, 0.06, 0.085)),
            egg((-0.13, -0.405, Z + 0.25), (0.16, 0.06, 0.07)),
        ),
        lambda P: 0.006 * np.sin(P[:, 0] * 70 + P[:, 2] * 30),
    )
    quilt = lambda along, w: lambda P: -0.026 * np.exp(-((((along(P) / w) % 1 - 0.5) * w / 0.020) ** 2))
    body = mix(0.08, torso(0.36, 0.27, 0.38, 0.88, 0.16), cone((0, 0, 0.92), (0, 0, 0.56), 0.33, 0.40, 0.90))
    coat = bump(
        both(grow(body, 0.040), lambda P: np.maximum(0.43 - P[:, 2], P[:, 2] - 1.30)),
        lambda P: quilt(lambda P: P[:, 2] + 0.02, 0.155)(P) + 0.006 * noise(P, 9),
    )
    y = lambda z: front_of(coat, z)
    zip_ = both(
        grow(body, 0.052),
        lambda P: np.maximum(np.abs(P[:, 0]) - 0.020, np.maximum(P[:, 1], np.abs(P[:, 2] - 0.84) - 0.38)),
    )
    pull = mix(
        0.006,
        ball((0, y(1.10) - 0.03, 1.10), 0.022),
        cone((0, y(1.10) - 0.035, 1.09), (0, y(1.0) - 0.035, 1.02), 0.014, 0.022, 0.6),
    )
    hem = bump(
        both(ring((0, 0, 0.445), 0.345, 0.062, (1, 0.9, 1)), above(0.36)),
        lambda P: 0.018 * noise(P, 20) + 0.01 * noise(P, 42),
    )
    arm = bump(
        sleeve(0.158, 0.152, 0.150, 0.70, 0.004),
        lambda P: quilt(lambda P: np.abs(P[:, 0]) + 0.01, 0.135)(P) + 0.004 * noise(P, 9),
    )
    wrist = mirror(bump(ringx((0.725, 0, ARM_Z), 0.105, 0.045), lambda P: 0.015 * noise(P, 22) + 0.008 * noise(P, 46)))
    mitt = mirror(
        bump(
            mix(
                0.03,
                egg((0.865, 0.0, ARM_Z), (0.135, 0.108, 0.082)),
                cone((0.82, -0.07, ARM_Z), (0.875, -0.150, ARM_Z - 0.01), 0.047, 0.044),
            ),
            lambda P: 0.003 * np.sin(P[:, 0] * 130),
        )
    )
    snow = (0.88, 0.89, 0.92)
    return [
        Part(
            "head",
            head(grin, egg((0, -0.452, Z - 0.065), (0.060, 0.055, 0.050)), False),
            *HEAD_BOX,
            paint(
                skin(grin, tone),
                (gap, WHITE, 0.3, 0, 0.006),
                (egg((0, -0.49, Z - 0.06), (0.06, 0.05, 0.05)), (0.80, 0.20, 0.12), 0.45, 0, 0.05),
            ),
            ("head", "chest"),
            1000,
            0.0085,
            texture=1.5,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.14, 0.06, 0.02), 0.130, 0.0), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.295, 0.312, 0.268, 0.9), *BROW_BOX, flat(black, 0.8), ("head",), 100, 0.005),
        Part("fringe", fringe, (-0.34, -0.52, 1.76), (0.34, -0.28, 2.02), flat(black, 0.5), ("head",), 220, 0.006),
        Part("hood", hood, (-0.70, -0.62, 1.12), (0.70, 0.72, 2.34), WOOL, ("head",), 860, 0.009),
        Part("fluff", fluff_, (-0.62, -0.56, 1.10), (0.62, -0.08, 2.22), flat(snow, 0.95), ("head",), 900, 0.0075),
        Part(
            "coat",
            coat,
            (-0.54, -0.54, 0.38),
            (0.54, 0.52, 1.34),
            WOOL,
            ("spine", "chest", "hips", "upperleg"),
            760,
            0.0078,
        ),
        Part("zip", zip_, (-0.05, -0.56, 0.44), (0.05, -0.1, 1.26), flat(STEEL, 0.35, 1), TORSO, 120, 0.005, True),
        Part("pull", pull, (-0.05, -0.56, 0.96), (0.05, -0.2, 1.16), flat(GOLD, 0.35, 1), TORSO, 60, 0.004, True),
        Part("hem", hem, (-0.48, -0.46, 0.34), (0.48, 0.46, 0.54), flat(snow, 0.95), ("hips", "upperleg"), 520, 0.007),
        Part("sleeve", arm, (-0.88, -0.24, 0.88), (0.88, 0.24, 1.33), WOOL, ARM, 480, 0.007),
        Part("wrist", wrist, (-0.80, -0.18, 0.92), (0.80, 0.18, 1.28), flat(snow, 0.95), ARM, 340, 0.0065),
        Part(
            "mitt",
            mitt,
            (-1.06, -0.24, 0.98),
            (1.06, 0.16, 1.24),
            flat((0.85, 0.10, 0.10), 0.9),
            ARM,
            360,
            0.006,
            texture=0.7,
        ),
        Part(
            "trousers",
            trousers(0.175, 0.150, 0.16),
            (-0.42, -0.34, 0.1),
            (0.42, 0.34, 0.76),
            flat(NAVY, 0.8),
            LEG,
            340,
            0.007,
        ),
        *boots((0.34, 0.19, 0.10), snow),
    ]


def penguin():
    """It is his ice. He only lets the others think that they were invited."""
    black = (0.030, 0.042, 0.085)
    white = (0.90, 0.91, 0.93)
    orange = (0.95, 0.38, 0.03)
    dome = mix(0.10, egg((0, 0.01, Z + 0.02), (0.475, 0.455, 0.475)), egg((0, -0.04, Z - 0.22), (0.44, 0.41, 0.30)))
    scalp = mix(0.03, cut(0.05, dome, sockets), neck)
    # Two white cheeks that meet over the beak.
    mask = mirror(lambda P: np.hypot((P[:, 0] - 0.175) / 0.215, (P[:, 2] - (Z - 0.02)) / 0.285) * 0.22 - 0.22)
    mask_ = lambda P: np.maximum(mask(P), P[:, 1] + 0.05)
    beak = mix(
        0.02,
        cone((0, -0.43, Z - 0.095), (0, -0.66, Z - 0.125), 0.090, 0.018, 1.0),
        egg((0, -0.45, Z - 0.155), (0.085, 0.13, 0.032)),
    )
    slit = lambda P: np.abs(P[:, 2] - (Z - 0.137) - 0.02 * np.cos(P[:, 0] * 30)) - 0.004
    tummy = mix(0.10, egg((0, 0.0, 0.72), (0.42, 0.375, 0.47)), cone((0, 0, 1.0), (0, 0, 1.2), 0.30, 0.22, 0.92))
    bib = lambda P: np.maximum(np.hypot(P[:, 0] / 0.315, (P[:, 2] - 0.70) / 0.47) * 0.3 - 0.3, P[:, 1] + 0.02)
    tail = mix(0.03, cone((0, 0.32, 0.42), (0, 0.52, 0.30), 0.12, 0.03, 0.7))
    feathers = lambda P: 0.004 * noise(P, 20) + 0.0025 * np.sin(P[:, 2] * 120 + 5 * noise(P, 6))
    wing = mirror(
        bump(
            mix(
                0.04,
                cone((0.24, 0.0, ARM_Z), (0.55, 0.0, ARM_Z), 0.135, 0.125, 1.0),
                egg((0.72, -0.01, ARM_Z), (0.255, 0.130, 0.062)),
                cone((0.80, -0.05, ARM_Z), (0.88, -0.14, ARM_Z), 0.050, 0.034),
            ),
            feathers,
        )
    )
    under = lambda P: P[:, 2] - (ARM_Z - 0.035)
    hat, edge = beanie(0.050, 0.30)
    foot = mirror(
        both(
            mix(
                0.03,
                egg((0.175, -0.06, 0.055), (0.115, 0.17, 0.060)),
                *[
                    cone((0.175, -0.10, 0.045), (0.175 + dx, -0.315 + abs(dx) * 0.4, 0.035), 0.055, 0.042)
                    for dx in (-0.105, 0, 0.105)
                ],
                cone((0.165, 0.02, 0.06), (0.15, 0.0, 0.34), 0.085, 0.120),
            ),
            lambda P: np.maximum(0.006 - P[:, 2], P[:, 2] - 0.36),
        )
    )
    dark = flat(black, 0.5)
    return [
        Part(
            "head",
            scalp,
            (-0.60, -0.62, 1.08),
            (0.60, 0.55, 2.22),
            paint(dark, (mask_, white, 0.55, 0, 0.012), (cheeks, (0.92, 0.55, 0.50), 0.55, 0, 0.12)),
            ("head", "chest"),
            1000,
            0.0085,
            texture=1.4,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.05, 0.16, 0.30), 0.100, -0.12), ("head",), 280, 0.0035, texture=2.4),
        Part(
            "beak",
            beak,
            (-0.14, -0.74, 1.42),
            (0.14, -0.30, 1.68),
            paint(flat(orange, 0.32), (slit, (0.45, 0.10, 0.02), 0.5, 0, 0.005)),
            ("head",),
            260,
            0.0055,
        ),
        Part(
            "hat",
            hat,
            (-0.66, -0.66, 1.88),
            (0.66, 0.66, 2.50),
            paint(WOOL, (stripes(lambda P: P[:, 2] - 0.02, 0.17), WHITE, 0.92, 0, 0.008)),
            ("head",),
            700,
            0.0085,
        ),
        Part("edge", edge, (-0.66, -0.66, 1.88), (0.66, 0.66, 2.10), WOOL, ("head",), 560, 0.0075),
        Part("bobble", bobble, (-0.2, -0.14, 2.28), (0.2, 0.26, 2.64), flat(WHITE, 0.95), ("head",), 320, 0.0065),
        Part(
            "body",
            bump(mix(0.04, tummy, tail), feathers),
            (-0.50, -0.46, 0.22),
            (0.50, 0.60, 1.30),
            paint(dark, (bib, white, 0.6, 0, 0.014)),
            TORSO,
            760,
            0.008,
        ),
        Part(
            "scarf",
            scarf(0.0, 0.225, 0.075),
            (-0.42, -0.48, 0.70),
            (0.42, 0.36, 1.44),
            paint(WOOL, scarf_bars),
            ("chest",),
            680,
            0.007,
        ),
        Part(
            "wing",
            wing,
            (-1.06, -0.26, 0.92),
            (1.06, 0.18, 1.30),
            paint(dark, (under, white, 0.6, 0, 0.012)),
            ARM,
            620,
            0.0068,
        ),
        Part("foot", foot, (-0.42, -0.42, -0.03), (0.42, 0.2, 0.40), flat(orange, 0.45), FOOT, 460, 0.006),
    ]


CAST = {f.__name__: f for f in (timber, yeti, mitten, penguin)}
