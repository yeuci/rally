"""Not in My Yard's cast: four neighbours, as they were when they heard the first plough. Not run by itself: build.sh hands
it to tooling/clay/character.py, and tooling/clay/preview.py renders it. A player's colour goes where the paint says
`seat`. They are seen from above and sitting on a tractor, so most of what they are is on their heads.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import *

Z = HEAD_Z
below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
round_ = lambda P: np.arctan2(P[:, 0], -P[:, 1])
TERRY = flat(SEAT, 0.95, 0, 1)
CLOTH = flat(SEAT, 0.85, 0, 1)
CREAM = (0.88, 0.82, 0.70)
fleece = lambda P: 0.006 * noise(P, 42) + 0.006 * noise(P, 21, 3)
dashes = lambda P, w: np.abs((P / w) % 1 - 0.5) * w - w / 4


def gown(belly=0.34, hem=0.16, wide=0.37, cloth=TERRY, trim=TERRY, plush=fleece, quilt=False):
    """A dressing gown down to the shins, crossed in front and tied with a cord."""
    body = torso(belly, 0.235, belly + 0.01, 0.84, 0.135)
    skirt = both(
        cone((0, 0.0, 0.62), (0, 0.0, hem), belly - 0.03, wide, 0.84),
        lambda P: np.maximum(hem - P[:, 2], P[:, 2] - 0.64),
    )
    diamonds = lambda P: (
        0.010 * np.abs(np.sin((P[:, 2] * 11 + round_(P) * 4)) * np.sin((P[:, 2] * 11 - round_(P) * 4))) ** 0.5
    )
    shape = bump(mix(0.05, body, skirt), diamonds if quilt else plush)

    def trimmed(P):
        k = np.clip(0.5 - edge(P) / 0.012, 0, 1)
        return [a + (b - a) * (k if a.ndim == 1 else k[:, None]) for a, b in zip(cloth(P), trim(P))]

    # The hem of one side over the other, from the neck to the belt and on down.
    edge = lambda P: np.maximum(np.abs(P[:, 0] + 0.24 * (P[:, 2] - 0.66)) - 0.034, P[:, 1])
    collar = bump(
        mix(
            0.02,
            ring((0, 0.015, 1.215), 0.185, 0.062, (1.05, 1.0, 1)),
            ring((0, 0.0, 1.16), 0.21, 0.05, (1.05, 1.0, 1)),
        ),
        plush,
    )
    cord = mix(
        0.012,
        bump(
            ring((0, 0.0, 0.70), belly + 0.006, 0.030, (1, 0.87, 1)),
            lambda P: 0.006 * np.sin(round_(P) * 40 + P[:, 2] * 120),
        ),
        ball((0.05, -belly * 0.87 - 0.01, 0.70), 0.052),
        cone((0.05, -belly * 0.87 - 0.02, 0.69), (0.10, -belly * 0.87 - 0.045, 0.46), 0.026, 0.030),
        cone((0.04, -belly * 0.87 - 0.02, 0.69), (-0.01, -belly * 0.87 - 0.05, 0.50), 0.026, 0.030),
    )
    return [
        Part(
            "gown",
            shape,
            (-0.48, -0.46, 0.08),
            (0.48, 0.46, 1.32),
            trimmed,
            TORSO + ("upperleg",),
            900,
            0.0085,
            texture=1.1,
        ),
        Part("collar", collar, (-0.34, -0.34, 1.06), (0.34, 0.34, 1.34), trim, ("chest",), 300, 0.0075),
        Part("cord", cord, (-0.44, -0.46, 0.38), (0.44, 0.42, 0.80), trim, ("spine", "hips"), 320, 0.0065, True),
        Part("sleeve", bump(sleeve(0.140, 0.132, 0.142), plush), *ARM_BOX, cloth, ARM, 460, 0.007),
        Part("cuff", bump(cuff(0.70, 0.045, 0.145), plush), *ARM_BOX, trim, ARM, 180, 0.0065, True),
    ]


def slippers(color, fluffy=True):
    soft = lambda P: 0.016 * noise(P, 24) + 0.008 * noise(P, 50)
    return [
        Part(
            "legs",
            mirror(cone((0.14, 0, 0.36), (0.165, 0, 0.08), 0.10, 0.082)),
            *LEG_BOX,
            flat(SKIN, 0.5),
            LEG,
            160,
            0.007,
        ),
        Part(
            "slipper",
            bump(grow(shoe(1.02, 0.11), 0.004), soft) if fluffy else shoe(1.02, 0.11),
            (-0.40, -0.42, -0.03),
            (0.40, 0.24, 0.28),
            flat(color, 0.95),
            FOOT,
            360,
            0.0068,
        ),
    ]


def curlers():
    """Mrs. Number Four. Twelve curlers, half-moon glasses, a quilted gown. Has lived here the longest and says so."""
    tone = (0.88, 0.56, 0.42)
    frown = smile(0.10, 0.018, -0.245)
    frown = both(turn(ring((0, -0.415, Z - 0.235), 0.115, 0.018), (0, -0.415, Z - 0.235), "x", 90), above(Z - 0.165))
    silver = (0.60, 0.60, 0.66)
    cap = bump(hair(0.20, 0.20, 0.0, 17, 0.045), lambda P: 0.008 * noise(P, 16) + 0.004 * np.sin(P[:, 2] * 80))
    # Rows of them over the head, each with a strand wound round it.
    rolls, strands = [], []
    for y, lift, xs in (
        (-0.27, 0.43, (-0.20, 0.20)),
        (-0.06, 0.53, (-0.33, 0.0, 0.33)),
        (0.17, 0.50, (-0.31, 0.0, 0.31)),
        (0.37, 0.34, (-0.20, 0.20)),
    ):
        for x in xs:
            z = Z + lift - 0.85 * x * x
            tilt = -x * 62
            at = (x, y, z)
            roll = lambda r, half, at=at, tilt=tilt: turn(
                lambda P: np.maximum(np.hypot(P[:, 1] - at[1], P[:, 2] - at[2]) - r, np.abs(P[:, 0] - at[0]) - half),
                at,
                "y",
                tilt,
            )
            rolls.append(roll(0.088, 0.140))
            strands.append(roll(0.104, 0.092))
    holes = lambda P: -0.012 * (np.abs(np.sin(P[:, 0] * 42)) < 0.34)
    wound = lambda P: 0.008 * np.abs(np.sin(P[:, 0] * 62 + noise(P, 9)))
    wire = lambda x: turn(ring((x, -0.50, Z - 0.03), 0.112, 0.014), (x, -0.50, Z - 0.03), "x", 80)
    glasses = mix(
        0.004,
        wire(0.160),
        wire(-0.160),
        cone((-0.05, -0.515, Z - 0.01), (0.05, -0.515, Z - 0.01), 0.013, 0.013),
        mirror(cone((0.268, -0.47, Z), (0.49, -0.02, Z + 0.04), 0.012, 0.012)),
    )
    return [
        Part(
            "head",
            head(frown, egg((0, -0.465, Z - 0.05), (0.07, 0.07, 0.06))),
            *HEAD_BOX,
            skin(frown, tone),
            ("head", "chest"),
            1100,
            0.0085,
            texture=1.4,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.20, 0.30), 0.055, 0.30), ("head",), 280, 0.0035, texture=2.2),
        Part("brow", brows(0.235, 0.285, 0.265, 1.0), *BROW_BOX, flat(silver, 0.7), ("head",), 90, 0.005),
        Part("hair", cap, (-0.62, -0.62, 1.35), (0.62, 0.62, 2.26), flat(silver, 0.6), ("head",), 560, 0.0085),
        Part(
            "strands",
            bump(mix(0.004, *strands), wound),
            (-0.60, -0.48, 1.84),
            (0.60, 0.56, 2.34),
            flat((0.68, 0.68, 0.73), 0.5),
            ("head",),
            900,
            0.0068,
        ),
        Part(
            "curlers",
            bump(mix(0.004, *rolls), holes),
            (-0.62, -0.48, 1.84),
            (0.62, 0.56, 2.34),
            flat(SEAT, 0.35, 0, 1),
            ("head",),
            900,
            0.0060,
        ),
        Part(
            "glasses",
            glasses,
            (-0.56, -0.58, 1.46),
            (0.56, 0.04, 1.80),
            flat(GOLD, 0.2, 1),
            ("head",),
            480,
            0.005,
            True,
        ),
        *gown(0.355, 0.15, 0.385, trim=flat((0.36, 0.56, 0.52), 0.6), quilt=True),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 420, 0.006, texture=0.7),
        *slippers((0.90, 0.50, 0.60)),
    ]


def bobble():
    """Mr. Number Seven. Was going to sleep in. Striped pyjamas, a waistcoat full of feathers, his father's hat."""
    tone = (0.84, 0.47, 0.31)
    brown = (0.115, 0.048, 0.018)
    tache = mirror(
        bump(
            mix(
                0.03,
                egg((0.085, -0.475, Z - 0.155), (0.115, 0.060, 0.058)),
                cone((0.15, -0.465, Z - 0.165), (0.285, -0.395, Z - 0.215), 0.050, 0.020),
            ),
            lambda P: 0.006 * np.sin(np.abs(P[:, 0]) * 110 + P[:, 2] * 60),
        )
    )
    dome = both(mix(0.05, grow(skull, 0.085), egg((0, 0.03, Z + 0.34), (0.44, 0.42, 0.34))), above(Z + 0.18))
    rib = lambda P: 0.014 * np.abs(np.sin(round_(P) * 17)) + 0.004 * np.sin(P[:, 2] * 130)
    brim = bump(both(grow(skull, 0.125), lambda P: np.abs(P[:, 2] - Z - 0.225) - 0.085), rib)
    fair = lambda P: np.minimum(
        np.abs(P[:, 2] - Z - 0.44 - 0.030 * np.sign(np.sin(round_(P) * 13))) - 0.020, np.abs(P[:, 2] - Z - 0.56) - 0.012
    )
    pom = bump(ball((0, 0.05, Z + 0.80), 0.165), lambda P: 0.030 * noise(P, 20) + 0.022 * noise(P, 44, 2))
    body = torso(0.345, 0.235, 0.345, 0.84, 0.130)
    puffs = lambda P: 0.030 * np.abs(np.sin(P[:, 2] * 21.0)) ** 0.7
    vest = bump(
        both(grow(body, 0.030), lambda P: np.maximum(0.52 - P[:, 2], np.minimum(0.018 - np.abs(P[:, 0]), -P[:, 1]))),
        puffs,
    )
    zip_ = both(grow(body, 0.036), lambda P: np.maximum(np.abs(P[:, 0]) - 0.026, np.maximum(0.52 - P[:, 2], P[:, 1])))
    stripe = paint(
        flat((0.80, 0.84, 0.90), 0.9), (lambda P: dashes(P[:, 0] + 0.02, 0.062), (0.16, 0.28, 0.52), 0.9, 0, 0.006)
    )
    around = lambda P: dashes(np.arctan2(P[:, 1], P[:, 2] - ARM_Z) * 0.12, 0.062)
    sleeves = paint(flat((0.80, 0.84, 0.90), 0.9), (around, (0.16, 0.28, 0.52), 0.9, 0, 0.006))
    boot = mirror(
        mix(
            0.05,
            cone((0.168, 0.02, 0.36), (0.170, 0.015, 0.11), 0.150, 0.128),
            egg((0.175, -0.11, 0.085), (0.135, 0.195, 0.10)),
        )
    )
    return [
        Part("head", head(None), *HEAD_BOX, skin(None, tone), ("head", "chest"), 1100, 0.0085, texture=1.4),
        Part("eyes", eyes, *EYE_BOX, gaze((0.22, 0.10, 0.03), 0.050), ("head",), 280, 0.0035, texture=2.2),
        Part("brow", brows(0.240, 0.275, 0.235, 1.3), *BROW_BOX, flat(brown, 0.7), ("head",), 90, 0.005),
        Part("tache", tache, (-0.36, -0.58, 1.36), (0.36, -0.32, 1.60), flat(brown, 0.7), ("head",), 260, 0.0055),
        Part(
            "hat",
            bump(dome, rib),
            (-0.66, -0.66, 1.80),
            (0.66, 0.66, 2.40),
            paint(CLOTH, (fair, CREAM, 0.95, 0, 0.008)),
            ("head",),
            620,
            0.0080,
            texture=1.2,
        ),
        Part("brim", brim, (-0.68, -0.66, 1.76), (0.68, 0.66, 2.02), flat(CREAM, 0.95), ("head",), 420, 0.0075),
        Part("pom", pom, (-0.24, -0.18, 2.24), (0.24, 0.30, 2.68), flat(CREAM, 1.0), ("head",), 320, 0.0075),
        Part(
            "pyjamas",
            bump(body, lambda P: 0.003 * noise(P, 9)),
            (-0.46, -0.44, 0.42),
            (0.46, 0.42, 1.32),
            stripe,
            TORSO,
            360,
            0.0075,
        ),
        Part("vest", vest, (-0.50, -0.48, 0.46), (0.50, 0.46, 1.34), flat(SEAT, 0.45, 0, 1), TORSO, 760, 0.0075),
        Part("zip", zip_, (-0.08, -0.44, 0.50), (0.08, -0.10, 1.26), flat(STEEL, 0.35, 1), TORSO, 90, 0.006, True),
        Part("sleeve", sleeve(0.128, 0.114, 0.118), *ARM_BOX, sleeves, ARM, 420, 0.0065),
        Part("hand", hand(1.06, False), *HAND_BOX, flat(tone, 0.5), ARM, 440, 0.006, texture=0.7),
        Part("trousers", trousers(), *LEG_BOX, stripe, LEG, 360, 0.007),
        Part(
            "boot", boot, (-0.40, -0.42, -0.03), (0.40, 0.26, 0.50), flat((0.055, 0.115, 0.065), 0.30), FOOT, 420, 0.007
        ),
    ]


def turban():
    """Ms. Number Nine. It said to leave the mask on for twenty minutes. That was before the snow."""
    tone = (0.52, 0.255, 0.140)
    lips = egg((0, -0.425, Z - 0.205), (0.085, 0.040, 0.030))
    clay_ = (0.33, 0.56, 0.31)
    rim = mirror(egg((0.170, -0.44, Z + 0.045), (0.155, 0.16, 0.180)))
    spread = lambda P: np.maximum.reduce(
        [
            np.linalg.norm((P - V(0, -0.12, Z - 0.005)) * V(1, 0.9, 1.0), axis=1) - 0.425 + 0.022 * noise(P, 8),
            P[:, 1] + 0.10,
            -rim(P),
            0.035 - np.linalg.norm((P - V(0, -0.42, Z - 0.205)) * V(0.55, 0.5, 1), axis=1),
        ]
    )
    face = bump(head(None, ears=True), lambda P: 0.012 * np.clip(0.5 - spread(P) / 0.014, 0, 1) + 0.002 * noise(P, 30))
    # A towel wound round and tucked in at the front.
    wrap = mix(
        0.035,
        both(grow(skull, 0.085), lambda P: (Z + 0.20) - P[:, 2]),
        turn(egg((0, 0.05, Z + 0.50), (0.40, 0.44, 0.27)), (0, 0, Z + 0.45), "x", 14),
        cone((-0.16, -0.30, Z + 0.40), (0.14, 0.22, Z + 0.86), 0.17, 0.095),
    )
    twist = lambda P: 0.055 * np.abs(np.sin(round_(P) * 1.5 + P[:, 2] * 7.5 + 0.5 * noise(P, 4))) + fleece(P)
    band = turn(ring((0, 0.0, Z + 0.24), 0.475, 0.070, (1, 0.96, 1)), (0, 0, Z + 0.24), "x", 9)
    hoops = mirror(turn(ring((0.50, 0.02, Z - 0.235), 0.075, 0.015), (0.50, 0.02, Z - 0.235), "x", 90))
    return [
        Part(
            "head",
            face,
            *HEAD_BOX,
            paint(skin(None, tone), (spread, clay_, 0.55, 0, 0.014)),
            ("head", "chest"),
            1200,
            0.0085,
            texture=1.5,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.14, 0.06, 0.02), 0.090), ("head",), 280, 0.0035, texture=2.2),
        Part("brow", brows(0.215, 0.245, 0.205, 0.7), *BROW_BOX, flat((0.03, 0.018, 0.012), 0.7), ("head",), 90, 0.005),
        Part(
            "lips",
            lips,
            (-0.12, -0.50, 1.38),
            (0.12, -0.34, 1.53),
            flat((0.60, 0.09, 0.11), 0.3),
            ("head",),
            70,
            0.0045,
            True,
        ),
        Part(
            "turban",
            bump(wrap, twist),
            (-0.66, -0.64, 1.78),
            (0.66, 0.70, 2.68),
            TERRY,
            ("head",),
            900,
            0.0085,
            texture=1.2,
        ),
        Part(
            "band",
            bump(band, lambda P: 0.014 * np.sin(round_(P) * 9 + P[:, 2] * 40) + fleece(P)),
            (-0.64, -0.64, 1.70),
            (0.64, 0.64, 2.12),
            TERRY,
            ("head",),
            480,
            0.0075,
        ),
        Part(
            "hoops", hoops, (-0.56, -0.12, 1.28), (0.56, 0.16, 1.54), flat(GOLD, 0.2, 1), ("head",), 180, 0.0048, True
        ),
        *gown(0.325, 0.17, 0.36, flat((0.90, 0.88, 0.85), 0.95), TERRY),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 420, 0.006, texture=0.7),
        *slippers((0.90, 0.88, 0.85)),
    ]


def hoodie():
    """The kid from Number Two, who had only just gone to bed. Headphones over the hood; cannot hear you."""
    tone = (0.93, 0.62, 0.48)
    line = both(turn(ring((0.03, -0.425, Z - 0.17), 0.075, 0.015), (0.03, -0.425, Z - 0.17), "x", 90), below(Z - 0.185))
    blond = (0.66, 0.40, 0.10)
    fringe = bump(
        both(
            mix(0.04, grow(skull, 0.05), egg((0.10, -0.36, Z + 0.25), (0.30, 0.16, 0.16))),
            lambda P: np.maximum(P[:, 1] + 0.06, (Z + 0.155 + 0.30 * np.abs(P[:, 0] + 0.16)) - P[:, 2]),
        ),
        lambda P: 0.012 * np.abs(np.sin(P[:, 0] * 30 + P[:, 2] * 12)),
    )
    shell = mix(0.06, grow(skull, 0.095), egg((0, 0.12, Z + 0.14), (0.52, 0.50, 0.50)))
    opening = egg((0, -0.56, Z - 0.03), (0.415, 0.44, 0.465))
    hood = cut(0.035, both(mix(0.05, shell, egg((0, 0.10, 1.26), (0.32, 0.27, 0.17))), above(1.14)), opening)
    creases = lambda P: 0.006 * np.sin(P[:, 2] * 26 + 3 * noise(P, 4)) * (P[:, 1] > 0) + 0.003 * noise(P, 24)
    lip = lambda P: np.maximum(np.abs(opening(P) - 0.028) - 0.020, np.abs(shell(P) + 0.03) - 0.09)
    cans = mirror(
        mix(
            0.02,
            turn(tube((0.60, 0.02, Z + 0.0), 0.165, 0.060, 0.035), (0.60, 0.02, Z + 0.0), "y", 90),
            turn(tube((0.655, 0.02, Z + 0.0), 0.115, 0.040, 0.030), (0.655, 0.02, Z + 0.0), "y", 90),
        )
    )
    arch = both(
        lambda P: np.maximum(
            np.abs(np.hypot(P[:, 0] / 1.02, P[:, 2] - Z + 0.02) - 0.655) - 0.030, np.abs(P[:, 1] - 0.02) - 0.050
        ),
        above(Z + 0.02),
    )
    body = torso(0.325, 0.235, 0.33, 0.84, 0.140)
    jumper = bump(body, lambda P: folds("z", 0.66, 0.010, 40, 0.10)(P) + 0.003 * noise(P, 9))
    pouch = lambda P: np.maximum.reduce(
        [
            grow(body, 0.014)(P),
            np.abs(P[:, 2] - 0.70) - 0.095,
            np.abs(P[:, 0]) - 0.20 + 0.55 * (P[:, 2] - 0.66).clip(0),
            P[:, 1],
        ]
    )
    strings = mirror(
        mix(0.008, cone((0.085, -0.30, 1.17), (0.095, -0.325, 0.92), 0.013, 0.013), ball((0.095, -0.328, 0.91), 0.022))
    )
    plaid = lambda P: np.minimum(dashes(P[:, 2], 0.12) + 0.014, dashes(P[:, 0], 0.11) + 0.014)
    return [
        Part("head", head(line), *HEAD_BOX, skin(line, tone), ("head", "chest"), 1100, 0.0085, texture=1.4),
        Part("eyes", eyes, *EYE_BOX, gaze((0.06, 0.24, 0.34), 0.020), ("head",), 280, 0.0035, texture=2.2),
        Part("brow", brows(0.262, 0.262, 0.222, 0.9), *BROW_BOX, flat(blond, 0.7), ("head",), 90, 0.005),
        Part("fringe", fringe, (-0.56, -0.66, 1.72), (0.56, 0.0, 2.20), flat(blond, 0.55), ("head",), 420, 0.0075),
        Part(
            "hood",
            bump(hood, creases),
            (-0.68, -0.62, 1.12),
            (0.68, 0.72, 2.30),
            paint(CLOTH, (lip, CREAM, 0.95, 0, 0.012)),
            ("head", "chest"),
            1000,
            0.0088,
            texture=1.2,
        ),
        Part(
            "cans",
            cans,
            (-0.74, -0.20, 1.44),
            (0.74, 0.24, 1.88),
            flat((0.025, 0.025, 0.035), 0.35),
            ("head",),
            420,
            0.0068,
        ),
        Part(
            "arch",
            arch,
            (-0.74, -0.08, 1.62),
            (0.74, 0.12, 2.38),
            flat((0.85, 0.86, 0.88), 0.35),
            ("head",),
            260,
            0.0068,
            True,
        ),
        Part("jumper", jumper, (-0.46, -0.44, 0.42), (0.46, 0.42, 1.32), CLOTH, TORSO, 420, 0.0075),
        Part("pouch", pouch, (-0.26, -0.42, 0.56), (0.26, -0.10, 0.84), CLOTH, TORSO, 120, 0.0065),
        Part(
            "strings",
            strings,
            (-0.14, -0.38, 0.86),
            (0.14, -0.22, 1.20),
            flat(CREAM, 0.9),
            ("chest",),
            100,
            0.0048,
            True,
        ),
        Part("sleeve", sleeve(0.140, 0.126, 0.132, crease=0.012), *ARM_BOX, CLOTH, ARM, 440, 0.0068),
        Part("cuff", cuff(0.71, 0.036, 0.118), *ARM_BOX, CLOTH, ARM, 140, 0.006, True),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 420, 0.006, texture=0.7),
        Part(
            "trousers",
            trousers(0.185, 0.150),
            *LEG_BOX,
            paint(flat((0.55, 0.06, 0.06), 0.9), (plaid, (0.06, 0.06, 0.12), 0.9, 0, 0.010)),
            LEG,
            360,
            0.007,
        ),
        *slippers((0.34, 0.20, 0.10))[1:],
    ]


CAST = {f.__name__: f for f in (curlers, bobble, turban, hoodie)}
