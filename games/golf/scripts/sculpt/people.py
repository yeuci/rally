"""Everybody Tees Off's golfers. Not run by itself: build.sh hands it to tooling/clay/character.py, and
tooling/clay/preview.py renders it. A player's colour goes where the paint says `seat`.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import *

LEATHER = (0.16, 0.065, 0.03)
CREAM = (0.80, 0.70, 0.52)
Z = HEAD_Z

below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
CLOTH = flat(SEAT, 0.82, 0, 1)
wrinkled = lambda f, z=0.72: bump(f, lambda P: folds("z", z, 0.006, 46, 0.09)(P) + 0.003 * noise(P, 9))
round_ = lambda P: np.arctan2(P[:, 0], -P[:, 1])


def argyle(across, up, w=0.19, h=0.26):
    """Diamonds, and the thin lines that cross them, over two flat directions."""

    def cells(P):
        a, b = across(P) / w, up(P) / h
        return a, b

    def diamonds(P):
        a, b = cells(P)
        i, j = np.round(a), np.round(b)
        odd = (i + j) % 2 != 0
        d = np.abs(a - i) + np.abs(b - j) - 0.5
        return np.where(odd, 0.1, d) * min(w, h)

    def lines(P):
        a, b = cells(P)
        s, t = a + b + 0.5, a - b + 0.5
        near = lambda v: np.abs(v - np.round(v))
        return np.minimum(near(s), near(t)) * min(w, h) * 0.7 - 0.0045

    return diamonds, lines


def major():
    """Has played here since before the windmill: tweed cap, walrus moustache, argyle and plus fours."""
    tone = (0.86, 0.47, 0.33)
    white = (0.78, 0.77, 0.74)
    tweed = (0.36, 0.25, 0.14)
    bulb = egg((0, -0.475, Z - 0.05), (0.092, 0.088, 0.08))
    tache = mirror(
        bump(
            mix(
                0.03,
                egg((0.085, -0.475, Z - 0.145), (0.105, 0.058, 0.056)),
                cone((0.12, -0.462, Z - 0.155), (0.235, -0.40, Z - 0.20), 0.052, 0.034),
                cone((0.235, -0.40, Z - 0.20), (0.30, -0.375, Z - 0.165), 0.034, 0.014),
            ),
            lambda P: 0.005 * np.sin(P[:, 0] * 120 + P[:, 2] * 60),
        )
    )
    tip = lambda f: turn(f, (0, 0, Z + 0.3), "x", 9)
    crown = tip(
        bump(
            mix(
                0.09,
                egg((0, 0.03, Z + 0.39), (0.56, 0.55, 0.15)),
                egg((0, -0.17, Z + 0.345), (0.44, 0.38, 0.115)),
                egg((0, 0.06, Z + 0.30), (0.49, 0.47, 0.13)),
            ),
            lambda P: -0.006 * np.exp(-(((np.abs(np.sin(round_(P) * 4))) / 0.05) ** 2)) + 0.002 * noise(P, 40),
        )
    )
    peak = tip(
        both(
            cut(0.01, egg((0, -0.36, Z + 0.255), (0.36, 0.30, 0.085)), egg((0, -0.35, Z + 0.215), (0.38, 0.32, 0.085))),
            lambda P: P[:, 1] + 0.30,
        )
    )
    knob = tip(ball((0, 0.03, Z + 0.55), 0.042))
    body = mix(0.09, torso(0.365, 0.245, 0.365, 0.86, 0.14), egg((0, -0.08, 0.72), (0.35, 0.31, 0.24)))
    vee = lambda P: np.maximum(np.abs(P[:, 0]) - (P[:, 2] - 0.98) * 0.62, P[:, 1])
    vest = bump(
        both(grow(body, 0.016), lambda P: np.maximum(0.455 - P[:, 2], -vee(P))),
        lambda P: 0.0022 * np.sin(P[:, 2] * 210) + 0.0022 * np.sin(round_(P) * 90) + 0.003 * noise(P, 8),
    )
    vest = cut(0.012, vest, mirror(ringx((0.40, 0, ARM_Z), 0, 0.185)))
    ribs = lambda P: np.minimum(np.abs(P[:, 2] - 0.49) - 0.03, np.abs(vee(P) - 0.012) - 0.02)
    diamonds, lines = argyle(lambda P: round_(P) * 0.37, lambda P: P[:, 2] - 0.80)
    knit = paint(
        flat(SEAT, 0.88, 0, 1),
        (diamonds, CREAM, 0.88, 0, 0.006),
        (lines, (0.06, 0.07, 0.12), 0.88, 0, 0.004),
        (ribs, (0.06, 0.07, 0.12), 0.88, 0, 0.006),
    )
    shirt = wrinkled(both(body, above(0.60)), 0.9)
    y = front_of(body, 1.17)
    bow = mix(
        0.012,
        egg((0, y - 0.045, 1.185), (0.036, 0.034, 0.036)),
        mirror(
            bump(
                cone((0.035, y - 0.03, 1.185), (0.125, y - 0.015, 1.185), 0.022, 0.066, 0.55),
                lambda P: 0.004 * np.sin(P[:, 2] * 80),
            )
        ),
    )
    puff = mirror(
        bump(
            mix(
                0.05,
                cone((0.13, 0, 0.47), (0.17, 0, 0.33), 0.175, 0.185),
                egg((0.17, -0.005, 0.29), (0.185, 0.18, 0.085)),
            ),
            lambda P: 0.010 * np.sin(np.arctan2(P[:, 0] - 0.17, P[:, 1]) * 11) * np.clip((0.40 - P[:, 2]) / 0.12, 0, 1)
            + 0.003 * noise(P, 9),
        )
    )
    fours = mix(0.03, both(puff, above(0.235)), egg((0, 0.01, 0.50), (0.31, 0.24, 0.14)))
    sock = mirror(cone((0.166, 0, 0.27), (0.168, 0, 0.08), 0.112, 0.092))
    sock_d, sock_l = argyle(
        lambda P: np.arctan2(np.abs(P[:, 0]) - 0.167, -P[:, 1]) * 0.1, lambda P: P[:, 2] - 0.17, 0.105, 0.13
    )
    return [
        Part("head", head(None, bulb), *HEAD_BOX, skin(None, tone), ("head", "chest"), 1150, 0.0085, texture=1.4),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.20, 0.30), 0.075, -0.2), ("head",), 280, 0.0035, texture=2.4),
        Part(
            "brow",
            bump(brows(0.262, 0.302, 0.248, 1.9), lambda P: 0.005 * np.sin(P[:, 0] * 110 + P[:, 2] * 70)),
            *BROW_BOX,
            flat(white, 0.7),
            ("head",),
            130,
            0.005,
        ),
        Part("tache", tache, (-0.38, -0.6, 1.36), (0.38, -0.3, 1.64), flat(white, 0.6), ("head",), 320, 0.0048),
        Part(
            "hair",
            hair(0.20, 0.20, 0.008),
            (-0.6, -0.6, 1.35),
            (0.6, 0.55, 2.2),
            flat(white, 0.55),
            ("head",),
            300,
            0.0075,
        ),
        Part(
            "cap",
            mix(0.012, crown, knob),
            (-0.68, -0.72, 1.76),
            (0.68, 0.72, 2.36),
            paint(
                flat(SEAT, 0.9, 0, 1),
                (lambda P: np.abs((P[:, 0] / 0.17) % 1 - 0.5) * 0.17 - 0.008, tweed, 0.9, 0, 0.006),
                (lambda P: np.abs((P[:, 1] / 0.17) % 1 - 0.5) * 0.17 - 0.008, tweed, 0.9, 0, 0.006),
            ),
            ("head",),
            620,
            0.0085,
        ),
        Part("peak", peak, (-0.46, -0.78, 1.72), (0.46, -0.22, 2.06), flat(tweed, 0.9), ("head",), 200, 0.0065),
        Part("shirt", shirt, (-0.46, -0.46, 0.55), (0.46, 0.42, 1.32), flat(WHITE, 0.8), TORSO, 300, 0.0075),
        Part("vest", vest, (-0.48, -0.5, 0.42), (0.48, 0.45, 1.32), knit, TORSO, 640, 0.0068, texture=1.1),
        Part(
            "bow",
            bow,
            (-0.24, -0.5, 1.06),
            (0.24, -0.1, 1.3),
            flat((0.55, 0.03, 0.03), 0.6),
            ("chest",),
            240,
            0.005,
            True,
        ),
        Part("sleeve", sleeve(0.135, 0.118, 0.118, 0.70), *ARM_BOX, flat(WHITE, 0.8), ARM, 400, 0.0065),
        Part("cuff", cuff(0.70, 0.03, 0.128), *ARM_BOX, flat((0.68, 0.72, 0.80), 0.7), ARM, 160, 0.006, True),
        Part("hand", hand(1.0, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part(
            "fours",
            fours,
            (-0.42, -0.32, 0.18),
            (0.42, 0.32, 0.72),
            paint(
                flat(tweed, 0.95),
                (
                    lambda P: np.abs((round_(P) * 0.3 / 0.075) % 1 - 0.5) * 0.075 - 0.003,
                    (0.62, 0.46, 0.26),
                    0.95,
                    0,
                    0.004,
                ),
                (lambda P: np.abs((P[:, 2] / 0.075) % 1 - 0.5) * 0.075 - 0.003, (0.62, 0.46, 0.26), 0.95, 0, 0.004),
            ),
            LEG,
            520,
            0.007,
        ),
        Part(
            "socks",
            sock,
            (-0.36, -0.2, 0.02),
            (0.36, 0.2, 0.36),
            paint(flat(SEAT, 0.9, 0, 1), (sock_d, CREAM, 0.9, 0, 0.005), (sock_l, (0.06, 0.07, 0.12), 0.9, 0, 0.003)),
            LEG,
            200,
            0.006,
        ),
        Part(
            "shoe",
            shoe(1.02, 0.10),
            *FOOT_BOX,
            paint(flat((0.24, 0.10, 0.04), 0.35), (lambda P: np.abs(P[:, 1] + 0.11) - 0.075, WHITE, 0.4, 0, 0.01)),
            FOOT,
            320,
            0.006,
        ),
        Part("sole", sole(1.02), *FOOT_BOX, flat(LEATHER, 0.6), ("foot", "toes"), 150, 0.006, True),
    ]


def birdie():
    """Twelve, plays off scratch, and knows it: a visor, a ponytail and a grin."""
    grin = smile(0.175, 0.034, -0.045)
    tone = (0.90, 0.53, 0.36)
    ginger = (0.62, 0.17, 0.035)
    freckles = lambda P: np.minimum.reduce(
        [
            np.linalg.norm(P - V(s * x, y, Z + z), axis=1) - 0.0125
            for s in (-1, 1)
            for x, y, z in ((0.22, -0.40, -0.075), (0.275, -0.37, -0.06), (0.25, -0.39, -0.115), (0.32, -0.335, -0.10))
        ]
    )
    tip = lambda f: turn(f, (0, 0, Z + 0.25), "x", 6)
    band = tip(both(grow(skull, 0.062), lambda P: np.abs(P[:, 2] - Z - 0.285) - 0.062))
    brim = tip(
        both(
            cut(0.01, egg((0, -0.40, Z + 0.265), (0.43, 0.40, 0.10)), egg((0, -0.39, Z + 0.215), (0.46, 0.43, 0.10))),
            lambda P: P[:, 1] + 0.36,
        )
    )
    badge = tip(ball((0, -0.50, Z + 0.30), 0.052))
    strands = lambda P: 0.010 * np.abs(np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.4) * 7 + P[:, 2] * 9))
    tail = bump(
        mix(
            0.05,
            egg((0, 0.50, Z + 0.33), (0.12, 0.13, 0.12)),
            cone((0, 0.54, Z + 0.30), (0, 0.70, Z + 0.06), 0.125, 0.135),
            cone((0, 0.70, Z + 0.06), (0, 0.67, Z - 0.22), 0.135, 0.03),
        ),
        strands,
    )
    # Combed straight back from the brow, over the whole head.
    combed = bump(
        both(
            grow(skull, 0.040),
            lambda P: np.maximum(
                -(P[:, 1] + 0.20 + 5 * np.maximum(0, P[:, 2] - Z - 0.20)), (Z - 0.12) + 0.1 * np.abs(P[:, 0]) - P[:, 2]
            ),
        ),
        lambda P: 0.010 * np.abs(np.sin(P[:, 0] * 34 + 1.2 * noise(P, 5))) - 0.004,
    )
    loop = turn(ring((0, 0.455, Z + 0.34), 0.085, 0.032), (0, 0.455, Z + 0.34), "x", 60)
    fringe = mirror(
        bump(
            mix(
                0.03,
                egg((0.17, -0.40, Z + 0.215), (0.16, 0.055, 0.055)),
                egg((0.36, -0.28, Z + 0.13), (0.055, 0.08, 0.13)),
            ),
            lambda P: 0.005 * np.sin(P[:, 0] * 90 + P[:, 2] * 40),
        )
    )
    body = torso(0.315, 0.225, 0.325, 0.82, 0.13)
    polo = bump(
        wrinkled(both(grow(body, 0.008), above(0.50))),
        lambda P: -0.005 * np.exp(-((P[:, 0] / 0.006) ** 2)) * (P[:, 1] < 0) * (P[:, 2] > 0.98),
    )
    collar = mirror(
        both(
            turn(box((0.095, -0.11, 1.215), (0.11, 0.10, 0.018), 0.016), (0.095, -0.11, 1.215), "x", 32),
            lambda P: 0.02 - P[:, 0] + 0.5 * np.maximum(0, 1.2 - P[:, 2]),
        )
    )
    buttons = mix(0.002, *[button(body, 0.0, z, 0.019) for z in (1.03, 1.11)])
    pleats = lambda P: 0.020 * np.abs(np.sin(round_(P) * 9)) * np.clip((0.60 - P[:, 2]) / 0.16, 0, 1)
    skirt = bump(
        both(
            cone((0, 0.0, 0.60), (0, 0.0, 0.22), 0.30, 0.42, 0.86),
            lambda P: np.maximum(0.30 - P[:, 2], P[:, 2] - 0.60),
        ),
        pleats,
    )
    leg = mirror(cone((0.13, 0, 0.42), (0.165, 0, 0.10), 0.112, 0.088))
    sock = mirror(
        bump(
            cone((0.156, 0, 0.255), (0.167, 0, 0.08), 0.112, 0.098),
            lambda P: 0.003 * np.sin(np.arctan2(P[:, 0] - 0.16, P[:, 1]) * 24),
        )
    )
    hoops = lambda P: np.abs(np.abs(P[:, 2] - 0.222) - 0.014) - 0.007
    glove = lambda P: 0.60 - P[:, 0]
    return [
        Part(
            "head",
            head(grin, egg((0, -0.462, Z - 0.05), (0.062, 0.058, 0.052))),
            *HEAD_BOX,
            lambda P: paint(skin(grin, tone), (freckles, (0.62, 0.25, 0.12), 0.5, 0, 0.008))(P),
            ("head", "chest"),
            1200,
            0.0085,
            texture=1.4,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.06, 0.30, 0.12), 0.125, 0.1), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.262, 0.292, 0.250, 0.95), *BROW_BOX, flat(ginger, 0.7), ("head",), 90, 0.005),
        Part("fringe", fringe, (-0.5, -0.56, 1.5), (0.5, -0.12, 2.0), flat(ginger, 0.42), ("head",), 240, 0.006),
        Part("hair", combed, (-0.6, -0.6, 1.35), (0.6, 0.55, 2.24), flat(ginger, 0.42), ("head",), 420, 0.0075),
        Part("tail", tail, (-0.24, 0.32, 1.36), (0.24, 0.92, 2.2), flat(ginger, 0.42), ("head",), 420, 0.0075),
        Part("loop", loop, (-0.16, 0.3, 1.86), (0.16, 0.62, 2.16), CLOTH, ("head",), 140, 0.0055, True),
        Part("band", band, (-0.66, -0.66, 1.72), (0.66, 0.6, 2.12), CLOTH, ("head",), 320, 0.0065, True),
        Part(
            "brim",
            brim,
            (-0.5, -0.92, 1.68),
            (0.5, -0.28, 2.1),
            paint(flat(SEAT, 0.7, 0, 1), (lambda P: P[:, 1] + 0.755, WHITE, 0.6, 0, 0.008)),
            ("head",),
            260,
            0.0065,
        ),
        Part("badge", badge, (-0.08, -0.64, 1.86), (0.08, -0.42, 2.06), flat(WHITE, 0.35), ("head",), 80, 0.005, True),
        Part("polo", polo, (-0.45, -0.42, 0.45), (0.45, 0.42, 1.32), CLOTH, TORSO, 520, 0.007),
        Part("collar", collar, (-0.26, -0.3, 1.08), (0.26, 0.05, 1.34), flat(WHITE, 0.8), ("chest",), 160, 0.006, True),
        Part(
            "buttons", buttons, (-0.05, -0.4, 1.0), (0.05, -0.1, 1.15), flat(WHITE, 0.35), ("chest",), 60, 0.004, True
        ),
        Part("sleeve", sleeve(0.132, 0.130, 0.142, 0.42, 0.005), *ARM_BOX, CLOTH, ARM, 300, 0.0065),
        Part(
            "arm",
            mirror(cone((0.32, 0, ARM_Z), (0.74, 0, ARM_Z), 0.088, 0.068)),
            *ARM_BOX,
            flat(tone, 0.5),
            ARM,
            240,
            0.0065,
        ),
        Part(
            "hand",
            hand(0.96, False),
            *HAND_BOX,
            paint(flat(tone, 0.5), (lambda P: glove(P), WHITE, 0.6, 0, 0.01)),
            ARM,
            480,
            0.006,
            texture=0.7,
        ),
        Part(
            "skirt", skirt, (-0.5, -0.46, 0.26), (0.5, 0.46, 0.64), flat(WHITE, 0.8), ("hips", "upperleg"), 520, 0.007
        ),
        Part("legs", leg, *LEG_BOX, flat(tone, 0.5), LEG, 220, 0.007, texture=0.7),
        Part(
            "socks",
            sock,
            (-0.36, -0.2, 0.02),
            (0.36, 0.2, 0.32),
            paint(flat(WHITE, 0.9), (hoops, SEAT, 0.9, 0, 0.005, 1)),
            LEG,
            200,
            0.006,
        ),
        Part("shoe", shoe(1.0, 0.095), *FOOT_BOX, flat(WHITE, 0.35), FOOT, 320, 0.006),
        Part("sole", sole(1.0), *FOOT_BOX, flat(SEAT, 0.6, 0, 1), ("foot", "toes"), 150, 0.006, True),
    ]


def viking():
    """Took the wrong turning a thousand years ago and stayed for the back nine."""
    tone = (0.84, 0.45, 0.30)
    red = (0.50, 0.115, 0.02)
    lines = lambda k: lambda P: 0.010 * np.abs(np.sin(round_(P) * k + P[:, 2] * 7 + 1.4 * noise(P, 6)))
    beard = bump(
        cut(
            0.03,
            mix(
                0.06,
                both(
                    grow(skull, 0.055),
                    lambda P: np.maximum(
                        P[:, 2] - (Z - 0.02) + 1.1 * np.maximum(0, 0.36 - np.abs(P[:, 0])), P[:, 1] - 0.05
                    ),
                ),
                egg((0, -0.36, Z - 0.36), (0.33, 0.20, 0.23)),
                egg((0, -0.38, Z - 0.52), (0.18, 0.14, 0.18)),
            ),
            egg((0, -0.55, Z - 0.165), (0.10, 0.10, 0.028)),
        ),
        lines(17),
    )
    braid = lambda x: bump(
        mix(
            0.02,
            *[
                egg((x * (1 + 0.1 * i), -0.44 - 0.012 * i, Z - 0.52 - 0.085 * i), (0.066 - 0.005 * i, 0.06, 0.058))
                for i in range(5)
            ],
        ),
        lambda P: 0.006 * np.sin((P[:, 0] + P[:, 2]) * 80),
    )
    braids = mix(0.004, braid(0.12), braid(-0.12))
    rings = mix(0.004, *[tube((s * 0.158, -0.485, Z - 0.80), 0.056, 0.022, 0.01) for s in (-1, 1)])
    tache = mirror(
        bump(
            mix(
                0.03,
                egg((0.085, -0.485, Z - 0.125), (0.10, 0.06, 0.05)),
                cone((0.13, -0.47, Z - 0.14), (0.26, -0.44, Z - 0.27), 0.05, 0.018),
            ),
            lambda P: 0.005 * np.sin(P[:, 0] * 110 + P[:, 2] * 90),
        )
    )
    dome = both(grow(skull, 0.075), lambda P: (Z + 0.195) - P[:, 2])
    rim = both(grow(skull, 0.105), lambda P: np.abs(P[:, 2] - Z - 0.235) - 0.052)
    straps = both(
        grow(skull, 0.095),
        lambda P: np.maximum(np.minimum(np.abs(P[:, 0]), np.abs(P[:, 1])) - 0.045, Z + 0.26 - P[:, 2]),
    )
    studs = mix(
        0.001,
        *[ball((0.553 * np.sin(a), -0.528 * np.cos(a), Z + 0.235), 0.026) for a in np.arange(12) * np.pi / 6 + 0.26],
    )
    horn = mirror(
        bump(
            mix(
                0.04,
                cone((0.50, 0, Z + 0.33), (0.70, 0, Z + 0.40), 0.125, 0.105),
                cone((0.70, 0, Z + 0.40), (0.83, 0, Z + 0.58), 0.105, 0.075),
                cone((0.83, 0, Z + 0.58), (0.82, 0, Z + 0.80), 0.075, 0.018),
            ),
            lambda P: 0.004 * np.sin(np.hypot(P[:, 0] - 0.4, P[:, 2] - Z - 0.8) * 90),
        )
    )
    body = mix(0.10, torso(0.385, 0.275, 0.375, 0.88, 0.16), egg((0, -0.09, 0.72), (0.39, 0.35, 0.27)))
    tunic = wrinkled(both(grow(body, 0.004), above(0.50)))
    fur_line = lambda P: 0.045 * noise(P, 9, 6) + 0.014 * noise(P, 34, 2)
    pelt = bump(
        both(
            both(grow(body, 0.075), lambda P: 0.60 - P[:, 2]),
            lambda P: np.where(P[:, 1] < 0, 0.115 + 0.18 * np.maximum(0, 1.15 - P[:, 2]) - np.abs(P[:, 0]), -1),
        ),
        fur_line,
    )
    pelt = cut(0.02, pelt, mirror(ringx((0.43, 0, ARM_Z), 0, 0.17)))
    strap = belt(body, 0.60, 0.042, 0.022)
    clasp = buckle(grow(body, 0.012), 0.60, 0.08, 0.064)
    pleats = lambda P: 0.016 * np.abs(np.sin(round_(P) * 10)) * np.clip((0.58 - P[:, 2]) / 0.2, 0, 1)
    kilt = bump(
        both(
            cone((0, 0.0, 0.60), (0, 0.0, 0.18), 0.35, 0.425, 0.88),
            lambda P: np.maximum(0.225 - P[:, 2], P[:, 2] - 0.60),
        ),
        pleats,
    )
    band = lambda v, w, at=0.0: np.abs((v + at) % 1 - 0.5) * 1.0 - w
    tartan = paint(
        flat(SEAT, 0.9, 0, 1),
        (lambda P: 0.13 * band(P[:, 2] / 0.13, 0.13), (0.30, 0.30, 0.30), 0.9, 0, 0.008, 1),
        (lambda P: 0.13 * band(round_(P) * 0.40 / 0.13, 0.13), (0.30, 0.30, 0.30), 0.9, 0, 0.008, 1),
        (lambda P: 0.13 * band(P[:, 2] / 0.13, 0.025, 0.5), (0.90, 0.78, 0.40), 0.9, 0, 0.004),
        (lambda P: 0.13 * band(round_(P) * 0.40 / 0.13, 0.025, 0.5), (0.90, 0.78, 0.40), 0.9, 0, 0.004),
    )
    knees = mirror(cone((0.14, 0, 0.40), (0.165, 0, 0.12), 0.118, 0.10))
    boot = bump(
        mix(0.03, shoe(1.08, 0.115), mirror(cone((0.168, 0.01, 0.26), (0.170, 0.01, 0.10), 0.135, 0.118))),
        lambda P: 0.018 * noise(P, 16, 3) * np.clip((P[:, 2] - 0.19) / 0.03, 0, 1),
    )
    wraps = lambda P: np.maximum(
        np.abs((P[:, 2] * 14 + np.arctan2(np.abs(P[:, 0]) - 0.17, P[:, 1]) * 0.32) % 1 - 0.5) * 0.07 - 0.007,
        P[:, 2] - 0.19,
    )
    bracer = mirror(
        both(cone((0.52, 0, ARM_Z), (0.73, 0, ARM_Z), 0.112, 0.122), lambda P: np.abs(P[:, 0] - 0.625) - 0.095)
    )
    steel = paint(flat(STEEL, 0.3, 1), (lambda P: 0.35 - noise(P, 6, 4), (0.48, 0.50, 0.54), 0.45, 1, 0.5))
    gold = flat(GOLD, 0.28, 1)
    hair_ = flat(red, 0.5)
    return [
        Part(
            "head",
            head(None, egg((0, -0.475, Z - 0.05), (0.098, 0.09, 0.082))),
            *HEAD_BOX,
            skin(None, tone),
            ("head", "chest"),
            1000,
            0.0085,
            texture=1.3,
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.05, 0.22, 0.42), 0.085, 0.3), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.205, 0.262, 0.262, 1.7), *BROW_BOX, hair_, ("head",), 110, 0.005),
        Part(
            "hair",
            hair(0.24, 0.34, 0.012, 15, 0.055),
            (-0.64, -0.6, 1.2),
            (0.64, 0.6, 2.0),
            hair_,
            ("head", "chest"),
            340,
            0.0078,
        ),
        Part("beard", beard, (-0.62, -0.7, 0.92), (0.62, 0.14, 1.76), hair_, ("head", "chest"), 700, 0.008),
        Part("braids", braids, (-0.28, -0.64, 0.68), (0.28, -0.34, 1.24), hair_, ("head", "chest"), 360, 0.0058),
        Part("rings", rings, (-0.26, -0.58, 0.8), (0.26, -0.4, 0.93), gold, ("head", "chest"), 100, 0.0045, True),
        Part("tache", tache, (-0.36, -0.62, 1.32), (0.36, -0.36, 1.64), hair_, ("head",), 260, 0.005),
        Part("dome", dome, (-0.66, -0.62, 1.8), (0.66, 0.62, 2.28), steel, ("head",), 380, 0.0085),
        Part("rim", rim, (-0.66, -0.64, 1.8), (0.66, 0.64, 1.99), gold, ("head",), 300, 0.0065, True),
        Part("straps", straps, (-0.64, -0.62, 1.86), (0.64, 0.62, 2.3), gold, ("head",), 340, 0.0065, True),
        Part(
            "studs", studs, (-0.66, -0.64, 1.84), (0.66, 0.64, 1.95), flat(STEEL, 0.25, 1), ("head",), 200, 0.006, True
        ),
        Part(
            "horn",
            horn,
            (-1.0, -0.2, 1.8),
            (1.0, 0.2, 2.56),
            paint(flat((0.82, 0.70, 0.48), 0.4), (lambda P: 0.72 - (P[:, 2] - Z), (0.16, 0.09, 0.05), 0.35, 0, 0.14)),
            ("head",),
            420,
            0.0085,
        ),
        Part("tunic", tunic, (-0.5, -0.52, 0.46), (0.5, 0.46, 1.34), CLOTH, TORSO, 420, 0.0075),
        Part(
            "pelt",
            pelt,
            (-0.62, -0.62, 0.52),
            (0.62, 0.6, 1.42),
            paint(flat((0.26, 0.15, 0.075), 0.95), (lambda P: 0.1 - noise(P, 9, 6), (0.44, 0.29, 0.16), 0.95, 0, 0.5)),
            TORSO,
            700,
            0.0085,
        ),
        Part(
            "strap",
            strap,
            (-0.5, -0.5, 0.52),
            (0.5, 0.45, 0.68),
            flat(LEATHER, 0.45),
            ("spine", "hips"),
            180,
            0.006,
            True,
        ),
        Part("clasp", clasp, (-0.12, -0.56, 0.5), (0.12, -0.24, 0.7), gold, ("spine", "hips"), 70, 0.004, True),
        Part("sleeve", sleeve(0.150, 0.128, 0.122, 0.56), *ARM_BOX, CLOTH, ARM, 320, 0.0065),
        Part(
            "bracer",
            bracer,
            *ARM_BOX,
            paint(
                flat(LEATHER, 0.5),
                (lambda P: np.abs(np.abs(np.abs(P[:, 0]) - 0.625) - 0.075) - 0.012, GOLD, 0.3, 1, 0.005),
            ),
            ARM,
            220,
            0.006,
        ),
        Part("hand", hand(1.1, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part(
            "kilt", kilt, (-0.5, -0.48, 0.18), (0.5, 0.48, 0.64), tartan, ("hips", "upperleg"), 560, 0.007, texture=1.1
        ),
        Part("knees", knees, *LEG_BOX, flat(tone, 0.5), LEG, 180, 0.007, texture=0.6),
        Part(
            "boot",
            boot,
            (-0.4, -0.42, -0.03),
            (0.4, 0.24, 0.34),
            paint(
                flat((0.20, 0.09, 0.04), 0.6),
                (wraps, (0.55, 0.38, 0.20), 0.7, 0, 0.005),
                (lambda P: 0.205 - P[:, 2], (0.52, 0.42, 0.30), 0.95, 0, 0.02),
            ),
            FOOT,
            480,
            0.0065,
        ),
        Part("sole", sole(1.08), *FOOT_BOX, flat(LEATHER, 0.6), ("foot", "toes"), 150, 0.006, True),
    ]


def gopher():
    """Lives under the seventh green. Bought a jumper and joined."""
    fur = lambda amp=0.009: lambda P: amp * np.abs(noise(P * V(1, 1, 0.45), 26, 2)) + amp * 0.7 * noise(
        P * V(1, 1, 0.5), 60, 8
    )
    brown, pale = (0.40, 0.205, 0.085), (0.78, 0.58, 0.36)
    cheek = mirror(egg((0.155, -0.42, Z - 0.155), (0.185, 0.15, 0.135)))
    muzzle = mix(0.05, cheek, egg((0, -0.44, Z - 0.10), (0.14, 0.12, 0.10)))
    small_ear = mirror(egg((0.40, 0.04, Z + 0.31), (0.115, 0.07, 0.115)))
    ear_dish = mirror(egg((0.41, -0.03, Z + 0.31), (0.072, 0.045, 0.072)))
    groove = cone((0, -0.565, Z - 0.09), (0, -0.55, Z - 0.20), 0.010, 0.010)
    mouth = egg((0, -0.50, Z - 0.262), (0.10, 0.09, 0.052))
    shape = bump(
        cut(
            0.02,
            cut(
                0.012,
                mix(
                    0.05,
                    cut(0.05, grow(skull, 0.025), mirror(egg((0.17, -0.50, Z + 0.05), (0.115, 0.10, 0.135)))),
                    muzzle,
                    small_ear,
                    cone((0, 0.03, 1.12), (0, 0.02, 1.42), 0.22, 0.25),
                ),
                mix(0.004, groove, mouth),
            ),
            ear_dish,
        ),
        lambda P: fur()(P) * np.clip(muzzle(P) / 0.05, 0.25, 1),
    )
    snout = mix(
        0.02, egg((0, -0.575, Z - 0.05), (0.072, 0.045, 0.045)), egg((0, -0.572, Z - 0.075), (0.04, 0.04, 0.035))
    )
    tooth = lambda x: box((x, -0.545, Z - 0.275), (0.046, 0.022, 0.072), 0.018)
    teeth = mix(0.001, tooth(0.048), tooth(-0.048))
    hat = bump(
        mix(
            0.03,
            both(
                cone((0, 0, Z + 0.32), (0, 0, Z + 0.52), 0.47, 0.36),
                lambda P: np.maximum(P[:, 2] - Z - 0.58, Z + 0.30 - P[:, 2]),
            ),
            both(
                cone((0, 0, Z + 0.35), (0, 0, Z + 0.20), 0.49, 0.72),
                lambda P: np.maximum(np.maximum(P[:, 2] - Z - 0.345, Z + 0.205 - P[:, 2]), 0),
            ),
        ),
        lambda P: 0.004 * np.sin(np.hypot(P[:, 0], P[:, 1]) * 120) * (P[:, 2] < Z + 0.34) + 0.004 * noise(P, 9),
    )
    hat = turn(
        cut(0.01, hat, both(cone((0, 0, Z + 0.32), (0, 0, Z + 0.10), 0.44, 0.76), below(Z + 0.33))),
        (0, 0, Z + 0.3),
        "x",
        -8,
    )
    hat_band = turn(
        both(cone((0, 0, Z + 0.32), (0, 0, Z + 0.52), 0.483, 0.373), lambda P: np.abs(P[:, 2] - Z - 0.395) - 0.036),
        (0, 0, Z + 0.3),
        "x",
        -8,
    )
    trunk = mix(0.11, torso(0.385, 0.27, 0.38, 0.92, 0.165), egg((0, -0.08, 0.66), (0.42, 0.37, 0.30)))
    cable = lambda P: 0.007 * np.sin(P[:, 2] * 60 + np.sin(round_(P) * 24)) * (np.abs(np.sin(round_(P) * 6)) > 0.55)
    jumper = bump(
        both(grow(trunk, 0.020), lambda P: np.maximum(0.50 - P[:, 2], P[:, 2] - 1.25)),
        lambda P: cable(P) + 0.0025 * np.sin(round_(P) * 110) + 0.004 * noise(P, 7),
    )
    ribs = lambda P: np.abs(P[:, 2] - 0.535) - 0.035
    neck = bump(
        ring((0, 0.0, 1.225), 0.225, 0.052, (1, 1, 1.15)), lambda P: 0.005 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 40)
    )
    flag = lambda P: np.maximum(
        np.minimum(
            np.maximum(np.abs(P[:, 0] + 0.055) - 0.010, np.abs(P[:, 2] - 0.86) - 0.115),
            np.maximum(np.abs(P[:, 2] - 0.92) - 0.052 * (1 - (P[:, 0] + 0.055) / 0.15), np.abs(P[:, 0] - 0.02) - 0.075),
        ),
        P[:, 1],
    )
    paw = mirror(
        bump(
            mix(
                0.035,
                egg((0.80, 0, ARM_Z), (0.115, 0.115, 0.09)),
                *[cone((0.85, y, ARM_Z), (0.91, y * 1.15, ARM_Z - 0.01), 0.044, 0.038) for y in (-0.064, 0, 0.064)],
                cone((0.78, -0.08, ARM_Z), (0.82, -0.145, ARM_Z - 0.01), 0.042, 0.036),
            ),
            fur(0.005),
        )
    )
    legs = mirror(bump(both(cone((0.17, 0, 0.40), (0.18, 0, 0.12), 0.175, 0.145), above(0.07)), fur()))
    foot = mirror(
        bump(
            both(
                mix(
                    0.05,
                    egg((0.185, -0.13, 0.075), (0.125, 0.215, 0.095)),
                    *[ball((0.185 + dx, -0.32, 0.06), 0.045) for dx in (-0.07, 0, 0.07)],
                ),
                above(0.004),
            ),
            fur(0.005),
        )
    )
    tail = bump(
        mix(0.05, cone((0, 0.34, 0.45), (0, 0.55, 0.55), 0.075, 0.095), ball((0, 0.60, 0.62), 0.10)), fur(0.014)
    )
    coat = flat(brown, 0.9)
    face = paint(
        flat(brown, 0.88),
        (grow(muzzle, 0.014), pale, 0.88, 0, 0.05),
        (mirror(egg((0.17, -0.47, Z + 0.06), (0.17, 0.15, 0.19))), pale, 0.88, 0, 0.05),
        (grow(ear_dish, 0.015), (0.62, 0.30, 0.22), 0.8, 0, 0.03),
        (mouth, (0.20, 0.03, 0.03), 0.6, 0, 0.015),
        (groove, (0.12, 0.05, 0.03), 0.7, 0, 0.012),
    )
    return [
        Part("head", shape, (-0.66, -0.7, 1.0), (0.66, 0.62, 2.3), face, ("head", "chest"), 1250, 0.0088, texture=1.3),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.045, 0.015), 0.135, 0.2), ("head",), 280, 0.0035, texture=2.4),
        Part(
            "snout",
            snout,
            (-0.12, -0.68, 1.5),
            (0.12, -0.48, 1.7),
            flat((0.05, 0.02, 0.018), 0.22),
            ("head",),
            130,
            0.004,
        ),
        Part(
            "teeth",
            teeth,
            (-0.12, -0.6, 1.28),
            (0.12, -0.49, 1.48),
            flat((0.92, 0.88, 0.74), 0.2),
            ("head",),
            110,
            0.0045,
            True,
        ),
        Part("brow", brows(0.318, 0.322, 0.262, 1.1), *BROW_BOX, flat((0.14, 0.06, 0.025), 0.8), ("head",), 90, 0.005),
        Part("hat", hat, (-0.8, -0.8, 1.74), (0.8, 0.8, 2.34), flat(CREAM, 0.9), ("head",), 620, 0.0095, texture=0.9),
        Part("band", hat_band, (-0.6, -0.6, 1.92), (0.6, 0.6, 2.2), CLOTH, ("head",), 220, 0.007, True),
        Part(
            "jumper",
            jumper,
            (-0.6, -0.6, 0.45),
            (0.6, 0.54, 1.32),
            paint(flat(SEAT, 0.92, 0, 1), (ribs, (0.55, 0.55, 0.55), 0.92, 0, 0.006, 1), (flag, WHITE, 0.9, 0, 0.007)),
            TORSO,
            720,
            0.0068,
            texture=1.1,
        ),
        Part(
            "neck",
            neck,
            (-0.36, -0.36, 1.14),
            (0.36, 0.36, 1.32),
            flat((0.55, 0.55, 0.55), 0.92, 0, 1),
            ("chest",),
            260,
            0.006,
        ),
        Part(
            "sleeve",
            bump(
                sleeve(0.158, 0.146, 0.142, 0.68, 0.010),
                lambda P: 0.0025 * np.sin(np.arctan2(P[:, 1], P[:, 2] - ARM_Z) * 34),
            ),
            (-0.9, -0.24, 0.88),
            (0.9, 0.24, 1.33),
            CLOTH,
            ARM,
            440,
            0.0068,
        ),
        Part(
            "cuff",
            cuff(0.68, 0.04, 0.148),
            (-0.9, -0.24, 0.88),
            (0.9, 0.24, 1.33),
            flat((0.55, 0.55, 0.55), 0.92, 0, 1),
            ARM,
            160,
            0.006,
            True,
        ),
        Part(
            "paw",
            paw,
            (-1.04, -0.26, 0.95),
            (1.04, 0.2, 1.26),
            flat((0.26, 0.12, 0.05), 0.88),
            ARM,
            520,
            0.0068,
            texture=0.7,
        ),
        Part(
            "rump",
            bump(both(trunk, lambda P: P[:, 2] - 0.56), fur()),
            (-0.56, -0.56, 0.2),
            (0.56, 0.54, 0.62),
            coat,
            TORSO,
            320,
            0.0088,
            texture=0.6,
        ),
        Part("legs", legs, (-0.42, -0.28, 0.02), (0.42, 0.28, 0.62), coat, LEG, 320, 0.0078, texture=0.7),
        Part(
            "foot",
            foot,
            (-0.4, -0.44, -0.03),
            (0.4, 0.18, 0.24),
            flat((0.26, 0.12, 0.05), 0.88),
            FOOT,
            440,
            0.007,
            texture=0.7,
        ),
        Part("tail", tail, (-0.16, 0.22, 0.34), (0.16, 0.78, 0.78), coat, ("hips",), 160, 0.008, texture=0.6),
    ]


CAST = {f.__name__: f for f in (major, birdie, viking, gopher)}
