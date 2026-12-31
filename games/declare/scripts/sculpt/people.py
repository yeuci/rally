"""Nothing to Declare's cast: the customs officer and three travellers. Not run by itself: build.sh hands it to
tooling/clay/character.py, and tooling/clay/preview.py renders it. A player's colour goes where the paint says `seat`.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import *

NAVY = (0.018, 0.035, 0.11)
LEATHER = (0.16, 0.065, 0.03)
Z = HEAD_Z

below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
CLOTH = flat(SEAT, 0.82, 0, 1)
wrinkled = lambda f, z=0.72: bump(f, lambda P: folds("z", z, 0.006, 46, 0.09)(P) + 0.003 * noise(P, 9))


def shades(size=1.0, drop=0.0):
    """Dark glasses: the lenses, and the frame round them."""
    lens = mirror(egg((0.18, -0.455, Z + 0.035 - drop), (0.145 * size, 0.05, 0.115 * size)))
    bar = cone((-0.06, -0.485, Z + 0.075 - drop), (0.06, -0.485, Z + 0.075 - drop), 0.018, 0.018)
    arms = mirror(cone((0.31, -0.40, Z + 0.07 - drop), (0.49, -0.02, Z + 0.06 - drop), 0.018, 0.016))
    return lens, mix(0.008, bar, arms)


def officer():
    """Has seen every trick. A peaked cap, a badge, a moustache as straight as a ruler."""
    dark = (0.05, 0.03, 0.022)
    tone = (0.66, 0.34, 0.21)
    frown = turn(smile(0.10, 0.017, -0.215), (0, -0.4, Z - 0.215), "y", 180)
    tache = mirror(
        bump(
            mix(
                0.02,
                egg((0.075, -0.47, Z - 0.13), (0.095, 0.045, 0.034)),
                cone((0.10, -0.462, Z - 0.13), (0.20, -0.425, Z - 0.145), 0.032, 0.022),
            ),
            lambda P: 0.004 * np.sin(P[:, 0] * 130),
        )
    )
    tip = lambda f: turn(f, (0, 0, Z + 0.35), "x", 7)
    band = tip(tube((0, 0.0, Z + 0.33), 0.44, 0.065, 0.02))
    crown = tip(mix(0.05, egg((0, 0.02, Z + 0.50), (0.56, 0.53, 0.105)), egg((0, -0.10, Z + 0.52), (0.43, 0.38, 0.13))))
    peak = tip(
        both(
            cut(0.01, egg((0, -0.34, Z + 0.275), (0.40, 0.32, 0.075)), egg((0, -0.34, Z + 0.235), (0.42, 0.34, 0.075))),
            lambda P: P[:, 1] + 0.33,
        )
    )
    y = -0.47
    badge = tip(
        mix(
            0.006,
            both(ball((0, y - 0.02, Z + 0.475), 0.085), lambda P: P[:, 1] - y + 0.045 - 0.09),
            ball((0, y - 0.10, Z + 0.475), 0.03),
            mirror(cone((0.06, y - 0.03, Z + 0.46), (0.19, y + 0.03, Z + 0.50), 0.028, 0.008)),
        )
    )
    cord = tip(both(ring((0, 0, Z + 0.285), 0.452, 0.018), lambda P: P[:, 1] + 0.15))
    body = torso(0.345, 0.25, 0.36, 0.82, 0.145)
    coat = bump(
        both(body, above(0.44)),
        lambda P: folds("z", 0.72, 0.006, 46, 0.09)(P)
        + 0.003 * noise(P, 9)
        - 0.007 * np.exp(-((P[:, 0] / 0.007) ** 2)) * (P[:, 1] < 0) * (P[:, 2] < 1.0),
    )
    opening = lambda P: np.maximum(np.abs(P[:, 0]) - (P[:, 2] - 1.0) * 0.42, P[:, 1])
    tie = lambda P: np.maximum(np.abs(P[:, 0]) - 0.034, P[:, 1])
    buttons = mix(0.002, *[button(body, 0.0, z, 0.026) for z in (0.66, 0.78, 0.90)])
    pockets = (
        lambda P: np.abs(np.maximum(np.abs(np.abs(P[:, 0]) - 0.155) - 0.065, np.abs(P[:, 2] - 0.93) - 0.045)) - 0.004
    )
    boards = mirror(turn(box((0.245, 0, 1.232), (0.075, 0.062, 0.012), 0.012), (0.245, 0, 1.232), "y", 16))
    star = mix(
        0.004,
        ball((0.165, front_of(body, 1.03, 0.165) - 0.012, 1.03), 0.034),
        *[
            ball((0.165 + 0.04 * np.sin(a), front_of(body, 1.03, 0.165) - 0.004, 1.03 + 0.04 * np.cos(a)), 0.014)
            for a in np.arange(5) * 2 * np.pi / 5
        ]
    )
    stripe = lambda P: np.maximum(np.abs(P[:, 1] - 0.005) - 0.018, 0.22 - np.abs(P[:, 0]))
    gold = flat(GOLD, 0.24, 1)
    cloth = paint(
        flat(NAVY, 0.8),
        (opening, (0.60, 0.70, 0.86), 0.8, 0, 0.008),
        (lambda P: np.maximum(tie(P), opening(P)), BLACK, 0.6, 0, 0.006),
        (lambda P: np.maximum(pockets(P), P[:, 1]), (0.008, 0.012, 0.04), 0.9, 0, 0.004),
    )
    return [
        Part(
            "head",
            head(frown, egg((0, -0.47, Z - 0.05), (0.082, 0.085, 0.075))),
            *HEAD_BOX,
            skin(frown, tone),
            ("head", "chest"),
            1200,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.12, 0.13), 0.055, -0.15), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.178, 0.222, 0.232, 1.3), *BROW_BOX, flat(dark, 0.7), ("head",), 100, 0.005),
        Part("tache", tache, (-0.35, -0.58, 1.4), (0.35, -0.32, 1.66), flat(dark, 0.5), ("head",), 200, 0.0045),
        Part(
            "hair",
            hair(0.30, 0.20, 0.006),
            (-0.6, -0.6, 1.35),
            (0.6, 0.55, 2.2),
            flat(dark, 0.5),
            ("head",),
            320,
            0.0075,
        ),
        Part(
            "cap",
            mix(0.012, band, crown),
            (-0.66, -0.66, 1.85),
            (0.66, 0.66, 2.42),
            paint(flat(NAVY, 0.75), (grow(band, 0.004), BLACK, 0.5, 0, 0.01)),
            ("head",),
            520,
            0.0085,
        ),
        Part("peak", peak, (-0.5, -0.82, 1.75), (0.5, -0.2, 2.1), flat(BLACK, 0.07), ("head",), 220, 0.0065),
        Part(
            "badge",
            mix(0.004, badge, cord),
            (-0.52, -0.68, 1.82),
            (0.52, -0.08, 2.3),
            gold,
            ("head",),
            420,
            0.0055,
            True,
        ),
        Part("coat", coat, (-0.46, -0.42, 0.38), (0.46, 0.42, 1.32), cloth, TORSO, 560, 0.007),
        Part(
            "buttons",
            mix(0.002, buttons, star),
            (-0.1, -0.42, 0.6),
            (0.25, -0.1, 1.12),
            gold,
            ("spine", "chest"),
            240,
            0.004,
            True,
        ),
        Part(
            "boards",
            boards,
            (-0.36, -0.1, 1.17),
            (0.36, 0.1, 1.3),
            paint(
                flat(NAVY, 0.7), (lambda P: np.abs(np.abs(np.abs(P[:, 0]) - 0.24) - 0.025) - 0.009, GOLD, 0.3, 1, 0.005)
            ),
            ("chest", "upperarm"),
            120,
            0.005,
            True,
        ),
        Part(
            "belt",
            belt(body, 0.575),
            (-0.42, -0.36, 0.5),
            (0.42, 0.36, 0.65),
            flat(BLACK, 0.3),
            ("spine", "hips"),
            160,
            0.006,
            True,
        ),
        Part(
            "buckle",
            buckle(body, 0.575),
            (-0.1, -0.42, 0.48),
            (0.1, -0.2, 0.67),
            gold,
            ("spine", "hips"),
            60,
            0.004,
            True,
        ),
        Part("sleeve", sleeve(0.132, 0.112, 0.114), *ARM_BOX, flat(NAVY, 0.8), ARM, 440, 0.006),
        Part(
            "rings",
            mix(0.004, cuff_ring(0.655), cuff_ring(0.690), cuff_ring(0.725)),
            *ARM_BOX,
            gold,
            ARM,
            280,
            0.005,
            True
        ),
        Part("glove", hand(), *HAND_BOX, flat(WHITE, 0.75), ARM, 520, 0.0055, texture=0.8),
        Part(
            "trousers", trousers(), *LEG_BOX, paint(flat(NAVY, 0.8), (stripe, GOLD, 0.4, 0.8, 0.006)), LEG, 440, 0.0065
        ),
        Part("shoe", shoe(), *FOOT_BOX, flat(BLACK, 0.09), FOOT, 300, 0.0055),
        Part("sole", sole(), *FOOT_BOX, flat((0.05, 0.04, 0.04), 0.6), ("foot", "toes"), 160, 0.006, True),
    ]


def tourist():
    """Sunburnt, a camera round the neck, socks in sandals."""
    grin = smile(0.17, 0.03, -0.055)
    tone = (0.90, 0.40, 0.27)
    nose = egg((0, -0.47, Z - 0.05), (0.085, 0.08, 0.072))
    cream = lambda P: np.maximum(
        np.abs(P[:, 2] - (Z - 0.045)) - 0.032, np.maximum(np.abs(P[:, 0]) - 0.16, P[:, 1] + 0.40)
    )
    tip = lambda f: turn(turn(f, (0, 0, Z + 0.35), "y", -7), (0, 0, Z + 0.35), "x", -9)
    weave = lambda P: 0.005 * np.sin(np.hypot(P[:, 0], P[:, 1]) * 95 + P[:, 2] * 95) + 0.003 * np.sin(
        np.arctan2(P[:, 0], P[:, 1]) * 60
    )
    wave = lambda P: P - np.stack(
        [0 * P[:, 0], 0 * P[:, 0], 0.045 * np.cos(np.arctan2(P[:, 0], P[:, 1]) * 2 + 0.6)], 1
    ).astype(np.float32)
    hat = tip(
        bump(
            mix(
                0.05,
                lambda P: tube((0, 0, Z + 0.27), 0.80, 0.024, 0.02)(wave(P)),
                egg((0, 0.0, Z + 0.32), (0.46, 0.45, 0.36)),
            ),
            weave,
        )
    )
    hat = both(hat, tip(lambda P: Z + 0.20 - P[:, 2]))
    band = tip(
        both(grow(egg((0, 0.0, Z + 0.32), (0.46, 0.45, 0.36)), 0.03), lambda P: np.abs(P[:, 2] - Z - 0.375) - 0.052)
    )
    body = mix(0.09, torso(0.36, 0.245, 0.37, 0.86, 0.138), egg((0, -0.10, 0.70), (0.345, 0.31, 0.25)))
    hem = lambda P: 0.40 + 0.015 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 6) - P[:, 2]
    shirt = bump(
        wrinkled(both(grow(body, 0.012), hem)), lambda P: -0.006 * np.exp(-((P[:, 0] / 0.007) ** 2)) * (P[:, 1] < 0)
    )

    def flowers(P):
        """Hibiscus all over, on a wobbly grid."""
        a = np.where(
            np.abs(P[:, 0]) > 0.4, np.arctan2(P[:, 1], P[:, 2] - ARM_Z) * 0.125, np.arctan2(P[:, 0], -P[:, 1]) * 0.36
        )
        b = np.where(np.abs(P[:, 0]) > 0.4, np.abs(P[:, 0]), P[:, 2])
        q = 0.205
        j = np.round(b / q)
        i = np.round(a / q + 0.5 * (j % 2))
        u, v = a - (i - 0.5 * (j % 2)) * q, b - j * q
        t = np.arctan2(u, v) + 1.7 * i + j
        return np.hypot(u, v) - 0.056 - 0.024 * np.cos(5 * t), np.hypot(u, v) - 0.02

    print_ = paint(
        flat(SEAT, 0.8, 0, 1),
        (lambda P: flowers(P)[0], (0.95, 0.90, 0.80), 0.8, 0, 0.008),
        (lambda P: flowers(P)[1], (0.95, 0.50, 0.03), 0.8, 0, 0.006),
    )
    collar = mirror(
        both(
            turn(box((0.10, -0.12, 1.215), (0.115, 0.10, 0.018), 0.016), (0.10, -0.12, 1.215), "x", 32),
            lambda P: 0.03 - P[:, 0] + 0.5 * np.maximum(0, 1.2 - P[:, 2]),
        )
    )
    cam_y = front_of(body, 0.86) - 0.075
    camera = mix(
        0.006, box((0, cam_y, 0.86), (0.125, 0.052, 0.080), 0.02), box((0, cam_y, 0.945), (0.045, 0.045, 0.022), 0.012)
    )
    lens = turn(
        cut(
            0.006,
            tube((0, cam_y - 0.075, 0.86), 0.070, 0.062, 0.01),
            tube((0, cam_y - 0.075, 0.922), 0.052, 0.02, 0.004),
        ),
        (0, cam_y - 0.075, 0.86),
        "x",
        90,
    )
    glass = lambda P: np.maximum(np.hypot(P[:, 0], P[:, 2] - 0.86) - 0.052, P[:, 1] - cam_y + 0.09)
    strap = mirror(
        mix(
            0.004,
            cone((0.115, cam_y, 0.90), (0.155, front_of(body, 1.05, 0.155) - 0.012, 1.05), 0.014, 0.014),
            cone((0.155, front_of(body, 1.05, 0.155) - 0.012, 1.05), (0.165, -0.03, 1.25), 0.014, 0.014),
        )
    )
    knee = mirror(cone((0.14, 0, 0.40), (0.165, 0, 0.10), 0.115, 0.088))
    shorts = both(trousers(0.20, 0.19, 0.27, (0.32, 0.26, 0.15)), above(0.27))
    pleat = lambda P: np.maximum(np.abs(np.abs(P[:, 0]) - 0.165) - 0.005, P[:, 1])
    sock = mirror(
        bump(
            mix(
                0.03,
                cone((0.166, 0, 0.21), (0.168, 0, 0.09), 0.102, 0.096),
                egg((0.172, -0.10, 0.075), (0.108, 0.165, 0.075)),
            ),
            lambda P: 0.004 * np.sin(np.arctan2(P[:, 0] - 0.167, P[:, 1]) * 22) * (P[:, 2] > 0.13),
        )
    )
    hoops = lambda P: np.abs(np.abs(P[:, 2] - 0.185) - 0.013) - 0.006
    straps = mirror(
        both(
            both(grow(egg((0.172, -0.10, 0.06), (0.125, 0.19, 0.085)), 0.012), lambda P: 0.03 - P[:, 2]),
            lambda P: np.minimum(np.abs(P[:, 1] + 0.17) - 0.032, np.abs(P[:, 1] + 0.03) - 0.028),
        )
    )
    khaki = (0.52, 0.38, 0.20)
    return [
        Part(
            "head",
            head(grin, nose),
            *HEAD_BOX,
            lambda P: paint(skin(grin, tone), (cream, WHITE, 0.7, 0, 0.016))(P),
            ("head", "chest"),
            1200,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.03, 0.18, 0.32), 0.12, 0.1), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.232, 0.258, 0.222, 1.0), *BROW_BOX, flat((0.50, 0.22, 0.05), 0.7), ("head",), 90, 0.005),
        Part(
            "hair",
            hair(0.24, 0.16, 0.010),
            (-0.6, -0.6, 1.35),
            (0.6, 0.55, 2.2),
            flat((0.50, 0.22, 0.05), 0.45),
            ("head",),
            320,
            0.0075,
        ),
        Part(
            "hat",
            hat,
            (-0.92, -0.92, 1.72),
            (0.92, 0.92, 2.42),
            flat((0.78, 0.55, 0.25), 0.85),
            ("head",),
            640,
            0.011,
            texture=0.8,
        ),
        Part("band", band, (-0.6, -0.6, 1.88), (0.6, 0.6, 2.2), CLOTH, ("head",), 240, 0.0075, True),
        Part("shirt", shirt, (-0.5, -0.52, 0.34), (0.5, 0.45, 1.33), print_, TORSO, 620, 0.007, texture=1.1),
        Part("collar", collar, (-0.26, -0.3, 1.08), (0.26, 0.05, 1.34), print_, ("chest",), 160, 0.006, True),
        Part(
            "camera",
            camera,
            (-0.16, cam_y - 0.08, 0.75),
            (0.16, cam_y + 0.08, 1.0),
            paint(flat((0.05, 0.05, 0.055), 0.4), (lambda P: 0.9 - P[:, 2], STEEL, 0.3, 1, 0.006)),
            ("spine", "chest"),
            160,
            0.005,
        ),
        Part(
            "lens",
            lens,
            (-0.1, cam_y - 0.17, 0.76),
            (0.1, cam_y, 0.96),
            paint(flat((0.03, 0.03, 0.035), 0.35), (glass, (0.02, 0.05, 0.13), 0.04, 0, 0.004)),
            ("spine", "chest"),
            200,
            0.0045,
        ),
        Part(
            "strap",
            strap,
            (-0.24, -0.5, 0.86),
            (0.24, 0.06, 1.3),
            flat(LEATHER, 0.5),
            ("spine", "chest"),
            160,
            0.0055,
            True,
        ),
        Part("sleeve", sleeve(0.142, 0.142, 0.158, 0.50, 0.007), *ARM_BOX, print_, ARM, 400, 0.0065),
        Part(
            "arm",
            mirror(cone((0.34, 0, ARM_Z), (0.74, 0, ARM_Z), 0.098, 0.072)),
            *ARM_BOX,
            flat(tone, 0.5),
            ARM,
            240,
            0.0065
        ),
        Part("hand", hand(1.0, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part("knees", knee, *LEG_BOX, flat(tone, 0.5), LEG, 200, 0.007, texture=0.7),
        Part(
            "shorts",
            shorts,
            *LEG_BOX,
            paint(flat(khaki, 0.85), (pleat, (0.30, 0.21, 0.10), 0.9, 0, 0.006)),
            LEG,
            380,
            0.007
        ),
        Part(
            "socks",
            sock,
            (-0.36, -0.36, -0.02),
            (0.36, 0.2, 0.28),
            paint(flat(WHITE, 0.9), (hoops, (0.65, 0.03, 0.03), 0.9, 0, 0.005)),
            FOOT,
            360,
            0.006,
        ),
        Part("sandals", mix(0.004, straps, sole(1.02)), *FOOT_BOX, flat(LEATHER, 0.6), FOOT, 380, 0.006),
    ]


def granny():
    """Would never. A bun, half-moon glasses, a cardigan and pearls."""
    grin = smile(0.115, 0.018, -0.085)
    tone = (0.88, 0.56, 0.42)
    silver = (0.66, 0.66, 0.70)
    curls = lambda P: 0.016 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 13) * np.sin(P[:, 2] * 34) + 0.004 * noise(P, 26)
    cap = bump(hair(0.245, 0.20, 0.0, 17, 0.062), curls)
    bun = bump(
        ball((0, 0.08, Z + 0.60), 0.205),
        lambda P: 0.012 * np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.08) * 7 + P[:, 2] * 26),
    )
    pins = mix(
        0.004,
        cone((-0.27, -0.06, Z + 0.50), (0.27, 0.10, Z + 0.72), 0.014, 0.014),
        ball((0.27, 0.10, Z + 0.72), 0.034),
        cone((0.27, -0.06, Z + 0.50), (-0.27, 0.10, Z + 0.72), 0.014, 0.014),
        ball((-0.27, 0.10, Z + 0.72), 0.034),
    )
    wire = lambda x: turn(ring((x, -0.49, Z - 0.015), 0.118, 0.013), (x, -0.49, Z - 0.015), "x", 80)
    glasses = mix(
        0.004,
        wire(0.165),
        wire(-0.165),
        cone((-0.05, -0.505, Z + 0.01), (0.05, -0.505, Z + 0.01), 0.013, 0.013),
        mirror(cone((0.275, -0.46, Z + 0.01), (0.49, -0.02, Z + 0.04), 0.012, 0.012)),
    )
    body = torso(0.36, 0.235, 0.37, 0.86, 0.128)
    opening = lambda P: np.maximum(np.abs(P[:, 0]) - 0.05 - 0.10 * np.maximum(0, P[:, 2] - 0.85), P[:, 1])
    knit = lambda P: 0.0035 * np.sin(P[:, 2] * 190) + 0.004 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 48)
    cardigan = bump(both(grow(body, 0.012), lambda P: np.maximum(0.50 - P[:, 2], -opening(P))), knit)
    blouse = both(body, above(0.48))
    lace = ring((0, 0.0, 1.235), 0.165, 0.035, (1, 1, 1.2))
    pearls = mix(
        0.0015,
        *[
            ball((0.175 * np.sin(a), -0.02 - 0.225 * np.cos(a), 1.165 - 0.085 * np.cos(a)), 0.033)
            for a in np.linspace(-1.75, 1.75, 15)
        ]
    )
    buttons = mix(0.002, *[button(body, -0.085, z, 0.024) for z in (0.62, 0.74, 0.86)])
    pleats = lambda P: 0.014 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 18) * np.clip((0.58 - P[:, 2]) / 0.2, 0, 1)
    skirt = bump(
        both(
            cone((0, 0.0, 0.58), (0, 0.0, 0.16), 0.315, 0.385, 0.84),
            lambda P: np.maximum(0.185 - P[:, 2], P[:, 2] - 0.60),
        ),
        pleats,
    )
    checks = lambda P: np.minimum(
        np.abs((P[:, 2] / 0.12) % 1 - 0.5) * 0.12 - 0.012,
        np.abs((np.arctan2(P[:, 0], P[:, 1]) * 18 / (2 * np.pi)) % 1 - 0.5) * 0.11 - 0.012,
    )
    tweed = paint(flat((0.17, 0.13, 0.16), 0.95), (checks, (0.42, 0.33, 0.36), 0.95, 0, 0.006))
    stockings = mirror(cone((0.13, 0, 0.36), (0.165, 0, 0.10), 0.10, 0.082))
    return [
        Part(
            "head",
            head(grin, egg((0, -0.465, Z - 0.05), (0.07, 0.07, 0.06))),
            *HEAD_BOX,
            skin(grin, tone),
            ("head", "chest"),
            1200,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.12, 0.22, 0.30), 0.085, -0.25), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.325, 0.315, 0.245, 0.9), *BROW_BOX, flat(silver, 0.7), ("head",), 90, 0.005),
        Part(
            "hair",
            mix(0.05, cap, bun),
            (-0.66, -0.66, 1.35),
            (0.66, 0.62, 2.52),
            flat(silver, 0.55),
            ("head",),
            760,
            0.0085,
        ),
        Part("pins", pins, (-0.36, -0.14, 2.08), (0.36, 0.2, 2.46), CLOTH, ("head",), 200, 0.0055, True),
        Part(
            "glasses",
            glasses,
            (-0.56, -0.56, 1.48),
            (0.56, 0.04, 1.80),
            flat(GOLD, 0.2, 1),
            ("head",),
            520,
            0.005,
            True,
        ),
        Part(
            "blouse",
            mix(0.03, blouse, lace),
            (-0.46, -0.44, 0.42),
            (0.46, 0.42, 1.32),
            flat(WHITE, 0.8),
            TORSO,
            420,
            0.0075,
        ),
        Part("cardigan", cardigan, (-0.48, -0.44, 0.44), (0.48, 0.44, 1.32), CLOTH, TORSO, 680, 0.0065, texture=1.1),
        Part(
            "pearls",
            pearls,
            (-0.24, -0.32, 1.02),
            (0.24, 0.1, 1.28),
            flat((0.92, 0.88, 0.82), 0.12),
            ("chest",),
            420,
            0.0055,
            True,
        ),
        Part(
            "buttons",
            buttons,
            (-0.15, -0.44, 0.56),
            (0.0, -0.1, 0.94),
            flat((0.92, 0.88, 0.82), 0.2),
            ("spine", "chest"),
            120,
            0.004,
            True,
        ),
        Part(
            "sleeve",
            bump(sleeve(0.128, 0.112, 0.116), lambda P: 0.0035 * np.sin(np.abs(P[:, 0]) * 190)),
            *ARM_BOX,
            CLOTH,
            ARM,
            460,
            0.006
        ),
        Part("cuff", cuff(0.69, 0.036, 0.112), *ARM_BOX, flat(WHITE, 0.8), ARM, 140, 0.006, True),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part("skirt", skirt, (-0.46, -0.42, 0.1), (0.46, 0.42, 0.66), tweed, ("hips", "upperleg"), 560, 0.0075),
        Part("legs", stockings, *LEG_BOX, flat((0.62, 0.40, 0.30), 0.6), LEG, 200, 0.007, texture=0.6),
        Part("shoe", shoe(0.98), *FOOT_BOX, flat((0.20, 0.04, 0.05), 0.22), FOOT, 300, 0.006),
        Part("sole", sole(0.98), *FOOT_BOX, flat((0.05, 0.03, 0.03), 0.7), ("foot", "toes"), 150, 0.006, True),
    ]


def agent():
    """Nothing suspicious here: a trench coat with the collar up, a hat pulled down, a false nose and moustache."""
    tone = (0.86, 0.52, 0.36)
    dark = (0.025, 0.02, 0.02)
    lens, frame = shades(1.0, 0.0)
    fake = egg((0, -0.505, Z - 0.045), (0.105, 0.12, 0.095))
    tache = mirror(
        bump(
            mix(
                0.03,
                egg((0.085, -0.475, Z - 0.155), (0.11, 0.055, 0.052)),
                cone((0.13, -0.465, Z - 0.165), (0.225, -0.42, Z - 0.205), 0.045, 0.020),
            ),
            lambda P: 0.008 * np.sin(P[:, 0] * 90 + P[:, 2] * 40),
        )
    )
    tip = lambda f: turn(f, (0, 0, Z + 0.3), "x", 9)
    brim = lambda P: 0.05 * np.cos(np.arctan2(P[:, 0], P[:, 1]) * 2)
    felt = mix(
        0.04,
        lambda P: tube((0, 0, Z + 0.27), 0.70, 0.022, 0.02)(
            P + np.stack([0 * P[:, 0], 0 * P[:, 0], brim(P)], 1).astype(np.float32)
        ),
        cut(
            0.09,
            both(cone((0, 0.0, Z + 0.30), (0, 0.0, Z + 0.58), 0.475, 0.37), below(Z + 0.72)),
            mix(
                0.03,
                cone((0, -0.36, Z + 0.80), (0, 0.36, Z + 0.80), 0.10, 0.10),
                mirror(egg((0.33, -0.33, Z + 0.62), (0.12, 0.14, 0.14))),
            ),
        ),
    )
    felt = tip(both(bump(felt, lambda P: 0.0025 * noise(P, 30)), above(Z + 0.18)))
    ribbon = tip(
        both(
            grow(cone((0, 0.0, Z + 0.30), (0, 0.0, Z + 0.58), 0.475, 0.37), 0.014),
            lambda P: np.abs(P[:, 2] - Z - 0.36) - 0.05,
        )
    )
    body = torso(0.345, 0.245, 0.40, 0.82, 0.145)
    skirt = both(
        cone((0, 0.0, 0.58), (0, 0.0, 0.20), 0.335, 0.40, 0.84), lambda P: np.maximum(0.19 - P[:, 2], P[:, 2] - 0.62)
    )
    lap = lambda P: P[:, 0] - 0.10 + 0.16 * (P[:, 2] - 0.9)
    coat = bump(
        mix(0.04, both(body, above(0.50)), skirt),
        lambda P: folds("z", 0.72, 0.007, 42, 0.10)(P)
        + 0.003 * noise(P, 9)
        + 0.012 * np.clip(-lap(P) / 0.012, 0, 1) * (P[:, 1] < 0)
        - 0.012 * np.exp(-(((P[:, 0]) / 0.012) ** 2)) * (P[:, 1] > 0) * (P[:, 2] < 0.45),
    )
    collar = cut(
        0.02,
        lambda P: np.maximum(
            np.abs(np.hypot(P[:, 0], P[:, 1] * 1.05) - 0.30 - 0.55 * np.maximum(P[:, 2] - 1.24, 0)) - 0.020,
            np.maximum(1.10 - P[:, 2], P[:, 2] - 1.40 - 0.05 * np.clip(P[:, 1] / 0.3, -1, 1)),
        )
        * 0.8,
        both(box((0, -0.35, 1.32), (0.085, 0.25, 0.3), 0.02), lambda P: P[:, 1]),
    )
    lapels = mirror(
        both(
            both(
                grow(body, 0.024),
                lambda P: np.maximum(
                    np.abs(P[:, 0] - 0.09 - (P[:, 2] - 1.02) * 0.35) - 0.062, np.abs(P[:, 2] - 1.08) - 0.12
                ),
            ),
            lambda P: P[:, 1],
        )
    )
    flaps = mirror(
        both(
            both(
                grow(body, 0.034), lambda P: np.maximum(np.abs(P[:, 0] - 0.19) - 0.075, np.abs(P[:, 2] - 0.485) - 0.03)
            ),
            lambda P: P[:, 1],
        )
    )
    buttons = mix(0.002, *[button(grow(body, 0.012), x, z, 0.027) for x in (-0.10, 0.045) for z in (0.68, 0.80, 0.92)])
    waist = belt(body, 0.575, 0.036, 0.03)
    tails = mix(
        0.004,
        *[
            cone(
                (s * 0.02, front_of(body, 0.575) - 0.04, 0.575),
                (s * 0.075 + 0.02, front_of(body, 0.575) - 0.055, 0.42),
                0.026,
                0.03,
                0.5,
            )
            for s in (-1, 1)
        ],
        ball((0, front_of(body, 0.575) - 0.045, 0.575), 0.042)
    )
    tan = flat((0.74, 0.74, 0.74), 0.8, 0, 1)
    deep = flat((0.50, 0.50, 0.50), 0.75, 0, 1)
    return [
        Part("head", head(None, nose), *HEAD_BOX, skin(None, tone), ("head", "chest"), 1100, 0.0085, texture=1.4),
        Part(
            "nose",
            fake,
            (-0.14, -0.66, 1.48),
            (0.14, -0.36, 1.74),
            flat((0.92, 0.42, 0.32), 0.3),
            ("head",),
            160,
            0.0055,
        ),
        Part(
            "lens",
            lens,
            (-0.36, -0.54, 1.54),
            (0.36, -0.38, 1.85),
            flat((0.012, 0.012, 0.016), 0.04),
            ("head",),
            300,
            0.0055,
        ),
        Part(
            "frame",
            frame,
            (-0.56, -0.54, 1.66),
            (0.56, 0.02, 1.80),
            flat((0.02, 0.02, 0.02), 0.25),
            ("head",),
            220,
            0.005,
            True,
        ),
        Part("tache", tache, (-0.3, -0.58, 1.4), (0.3, -0.32, 1.6), flat(dark, 0.55), ("head",), 280, 0.0045),
        Part("hair", hair(0.26, 0.22), (-0.6, -0.6, 1.35), (0.6, 0.55, 2.2), flat(dark, 0.5), ("head",), 300, 0.0075),
        Part(
            "hat",
            felt,
            (-0.84, -0.86, 1.66),
            (0.84, 0.86, 2.50),
            flat((0.62, 0.62, 0.62), 0.9, 0, 1),
            ("head",),
            700,
            0.0105,
            texture=0.8,
        ),
        Part("ribbon", ribbon, (-0.6, -0.6, 1.86), (0.6, 0.6, 2.2), flat(BLACK, 0.45), ("head",), 240, 0.0075, True),
        Part("coat", coat, (-0.5, -0.45, 0.13), (0.5, 0.45, 1.33), tan, (*TORSO, "upperleg"), 820, 0.0075, texture=1.1),
        Part("collar", collar, (-0.46, -0.44, 1.04), (0.46, 0.44, 1.52), deep, ("chest",), 420, 0.0075, True),
        Part(
            "lapels", mix(0.004, lapels, flaps), (-0.34, -0.44, 0.42), (0.34, 0.02, 1.24), deep, TORSO, 260, 0.006, True
        ),
        Part(
            "buttons",
            buttons,
            (-0.16, -0.44, 0.62),
            (0.1, -0.1, 0.98),
            flat((0.10, 0.05, 0.02), 0.25),
            ("spine", "chest"),
            200,
            0.004,
            True,
        ),
        Part(
            "belt",
            mix(0.004, waist, tails),
            (-0.44, -0.46, 0.36),
            (0.44, 0.42, 0.65),
            deep,
            ("spine", "hips"),
            320,
            0.006,
            True,
        ),
        Part("sleeve", sleeve(0.140, 0.122, 0.126), *ARM_BOX, tan, ARM, 460, 0.006),
        Part("cuff", cuff(0.655, 0.022, 0.137), *ARM_BOX, deep, ARM, 140, 0.006, True),
        Part("glove", hand(), *HAND_BOX, flat((0.05, 0.035, 0.03), 0.4), ARM, 520, 0.0055, texture=0.7),
        Part(
            "trousers", trousers(0.165, 0.135), *LEG_BOX, flat((0.05, 0.05, 0.06), 0.8), LEG, 300, 0.0065, texture=0.7
        ),
        Part("shoe", shoe(1.02), *FOOT_BOX, flat(BLACK, 0.1), FOOT, 300, 0.0055),
        Part("sole", sole(1.02), *FOOT_BOX, flat((0.10, 0.06, 0.04), 0.6), ("foot", "toes"), 160, 0.006, True),
    ]


CAST = {f.__name__: f for f in (officer, tourist, granny, agent)}
