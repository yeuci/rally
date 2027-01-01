"""Mind the Step's contestants. Not run by itself: build.sh hands it to tooling/clay/character.py, and
tooling/clay/preview.py renders it. A player's colour goes where the paint says `seat`.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import *

Z = HEAD_Z
RUBBER = (0.92, 0.62, 0.05)
PINK = (0.90, 0.22, 0.36)
NAVY = (0.03, 0.05, 0.13)

below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
CLOTH = flat(SEAT, 0.82, 0, 1)
SHINY = flat(SEAT, 0.28, 0, 1)
wrinkled = lambda f, z=0.72: bump(f, lambda P: folds("z", z, 0.006, 46, 0.09)(P) + 0.003 * noise(P, 9))
round_ = lambda P: np.arctan2(P[:, 0], -P[:, 1])
stripes = lambda along, w: lambda P: np.abs((along(P) / w) % 1 - 0.5) * w - w / 4
bare_leg = mirror(
    mix(
        0.04,
        cone((0.135, 0, 0.46), (0.160, 0, 0.27), 0.135, 0.096),
        cone((0.160, 0, 0.27), (0.166, 0, 0.09), 0.10, 0.078),
    )
)
bare_foot = mirror(
    mix(
        0.03,
        egg((0.172, -0.10, 0.052), (0.098, 0.17, 0.062)),
        egg((0.168, 0.02, 0.06), (0.078, 0.09, 0.07)),
        ball((0.125, -0.255, 0.040), 0.040),
        ball((0.180, -0.262, 0.034), 0.032),
        ball((0.226, -0.240, 0.032), 0.028),
    )
)


def bather():
    """Has swum the Channel, twice, by his own account: a striped costume, a bathing cap and that moustache."""
    tone = (0.87, 0.52, 0.37)
    dark = (0.10, 0.045, 0.02)
    tache = mirror(
        bump(
            mix(
                0.02,
                egg((0.075, -0.475, Z - 0.140), (0.085, 0.050, 0.042)),
                cone((0.12, -0.462, Z - 0.145), (0.235, -0.41, Z - 0.140), 0.040, 0.026),
                cone((0.235, -0.41, Z - 0.140), (0.300, -0.385, Z - 0.070), 0.026, 0.017),
                cone((0.300, -0.385, Z - 0.070), (0.270, -0.41, Z - 0.030), 0.017, 0.010),
            ),
            lambda P: 0.004 * np.sin(P[:, 0] * 110 + P[:, 2] * 50),
        )
    )
    cap = bump(
        both(grow(skull, 0.030), lambda P: (Z + 0.335) - 0.55 * np.clip(P[:, 1] + 0.40, 0, 1) - P[:, 2]),
        lambda P: -0.006 * np.exp(-((P[:, 0] / 0.012) ** 2)),
    )
    rim = both(
        grow(skull, 0.046), lambda P: np.abs(P[:, 2] - (Z + 0.350) + 0.55 * np.clip(P[:, 1] + 0.40, 0, 1)) - 0.022
    )
    strap = mirror(both(grow(skull, 0.022), lambda P: np.maximum(np.abs(P[:, 1] - 0.02) - 0.028, P[:, 2] - Z - 0.12)))
    body = mix(0.09, torso(0.350, 0.255, 0.345, 0.88, 0.14), egg((0, -0.05, 0.78), (0.33, 0.28, 0.24)))
    suit = bump(
        cut(
            0.012,
            both(grow(body, 0.012), above(0.40)),
            mix(0.02, egg((0, -0.12, 1.31), (0.20, 0.42, 0.17)), mirror(ringx((0.42, 0, ARM_Z), 0, 0.185))),
        ),
        lambda P: 0.0018 * np.sin(P[:, 2] * 230) + 0.003 * noise(P, 8),
    )
    legs = bump(
        both(
            mix(
                0.05,
                mirror(cone((0.13, 0, 0.50), (0.158, 0, 0.27), 0.165, 0.140)),
                egg((0, 0.01, 0.50), (0.30, 0.235, 0.14)),
            ),
            above(0.275),
        ),
        lambda P: 0.0018 * np.sin(P[:, 2] * 230) + 0.003 * noise(P, 8),
    )
    hoop = paint(flat(SEAT, 0.86, 0, 1), (stripes(lambda P: P[:, 2] + 0.02, 0.135), (0.86, 0.82, 0.74), 0.86, 0, 0.006))
    # The number of the day, pinned on.
    y = front_of(grow(body, 0.012), 0.86)
    bib = both(grow(body, 0.026), box((0, y, 0.86), (0.125, 0.12, 0.10), 0.02))
    medal = lambda P: np.abs(np.hypot(P[:, 0] * 1.25, P[:, 2] - 0.86) - 0.048) - 0.014
    hairy = lambda P: np.maximum(
        np.abs(P[:, 0]) - 0.07 - 0.02 * noise(P, 30), np.abs(P[:, 2] - 1.12) - 0.05 - 0.02 * noise(P, 36)
    )
    arm = mirror(
        mix(
            0.03,
            cone((0.24, 0, ARM_Z), (0.46, 0, ARM_Z), 0.128, 0.098),
            egg((0.37, -0.01, ARM_Z + 0.02), (0.12, 0.11, 0.115)),
            cone((0.46, 0, ARM_Z), (0.74, 0, ARM_Z), 0.100, 0.076),
        )
    )
    return [
        Part(
            "head",
            head(None, egg((0, -0.475, Z - 0.045), (0.085, 0.085, 0.075))),
            *HEAD_BOX,
            skin(None, tone),
            ("head", "chest"),
            1150,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.22, 0.34), 0.095, -0.1), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.275, 0.315, 0.262, 1.6), *BROW_BOX, flat(dark, 0.7), ("head",), 110, 0.005),
        Part("tache", tache, (-0.38, -0.6, 1.40), (0.38, -0.32, 1.70), flat(dark, 0.45), ("head",), 360, 0.0045),
        Part("cap", cap, (-0.6, -0.6, 1.55), (0.6, 0.55, 2.22), SHINY, ("head",), 640, 0.0075),
        Part("rim", rim, (-0.62, -0.62, 1.60), (0.62, 0.58, 1.98), flat(WHITE, 0.35), ("head",), 300, 0.0055, True),
        Part("strap", strap, (-0.62, -0.1, 1.22), (0.62, 0.12, 1.90), flat(WHITE, 0.4), ("head",), 140, 0.0055, True),
        Part(
            "body",
            both(body, above(0.60)),
            (-0.46, -0.46, 0.55),
            (0.46, 0.42, 1.34),
            paint(flat(tone, 0.5), (hairy, dark, 0.8, 0, 0.02)),
            TORSO,
            300,
            0.0075,
        ),
        Part("suit", suit, (-0.48, -0.5, 0.36), (0.48, 0.45, 1.34), hoop, TORSO, 640, 0.0068, texture=1.1),
        Part("legs", legs, (-0.42, -0.32, 0.22), (0.42, 0.32, 0.74), hoop, LEG, 380, 0.007),
        Part(
            "bib",
            bib,
            (-0.2, -0.5, 0.72),
            (0.2, -0.1, 1.0),
            paint(flat(WHITE, 0.7), (medal, NAVY, 0.7, 0, 0.004)),
            TORSO,
            120,
            0.005,
            True,
        ),
        Part("arm", arm, *ARM_BOX, flat(tone, 0.5), ARM, 420, 0.0065),
        Part("hand", hand(1.05, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part("shin", bare_leg, *LEG_BOX, flat(tone, 0.5), LEG, 260, 0.0065),
        Part("foot", bare_foot, *FOOT_BOX, flat(tone, 0.5), FOOT, 360, 0.0055),
    ]


def drizzle():
    """Nine, and dressed for it: a sou'wester, a mac that is far too big, and wellingtons."""
    tone = (0.92, 0.56, 0.40)
    straw = (0.72, 0.42, 0.12)
    grin = smile(0.150, 0.030, -0.045)
    gap = lambda P: np.maximum(np.abs(P[:, 0]) - 0.05, np.abs(P[:, 2] - (Z - 0.195)) - 0.018)
    # Pushed back, or there would be no face to see.
    tip = lambda f: turn(f, (0, 0.05, Z + 0.25), "x", -12)
    dome = tip(both(egg((0, 0.03, Z + 0.27), (0.535, 0.525, 0.385)), above(Z + 0.26)))
    # A brim that hangs down the neck behind.
    rim = tip(
        cut(
            0.008,
            both(
                egg((0, 0.10, Z + 0.25), (0.74, 0.80, 0.24)),
                lambda P: np.maximum(P[:, 2] - (Z + 0.32), (Z + 0.18) - 0.34 * np.clip(P[:, 1], 0, 1) - P[:, 2]),
            ),
            egg((0, 0.10, Z + 0.195), (0.685, 0.745, 0.20)),
        )
    )
    seams = lambda P: np.abs(np.sin(np.arctan2(P[:, 0], P[:, 1] - 0.03) * 2)) * 0.4 - 0.012
    knob = tip(egg((0, 0.03, Z + 0.655), (0.045, 0.045, 0.025)))
    fringe = bump(
        mix(
            0.03,
            egg((0.10, -0.42, Z + 0.20), (0.16, 0.05, 0.07)),
            egg((-0.10, -0.42, Z + 0.21), (0.15, 0.05, 0.06)),
            mirror(egg((0.40, -0.22, Z + 0.06), (0.05, 0.08, 0.15))),
        ),
        lambda P: 0.006 * np.sin(P[:, 0] * 80 + P[:, 2] * 25),
    )
    body = torso(0.34, 0.25, 0.36, 0.80, 0.14)
    coat = bump(
        both(
            mix(0.06, grow(body, 0.015), cone((0, 0, 0.86), (0, 0, 0.30), 0.33, 0.46, 0.88)),
            lambda P: np.maximum(0.33 - P[:, 2], P[:, 2] - 1.25),
        ),
        lambda P: 0.012 * np.sin(round_(P) * 7 + 1) * np.clip((0.75 - P[:, 2]) / 0.4, 0, 1)
        - 0.006 * np.exp(-((P[:, 0] / 0.007) ** 2)) * (P[:, 1] < 0)
        + 0.004 * noise(P, 7),
    )
    lining = lambda P: P[:, 2] - 0.36
    y = lambda z: front_of(coat, z)
    toggles = mix(
        0.002, *[cone((-0.055, y(z) - 0.012, z), (0.055, y(z) - 0.012, z), 0.020, 0.020) for z in (0.62, 0.80, 0.98)]
    )
    pocket = mirror(both(grow(coat, 0.012), box((0.225, -0.30, 0.60), (0.095, 0.25, 0.035), 0.012)))
    collar = bump(both(ring((0, 0.0, 1.235), 0.20, 0.062, (1, 0.95, 1)), above(1.17)), lambda P: 0.003 * noise(P, 12))
    boot = mirror(
        bump(
            mix(
                0.05,
                cone((0.164, 0.01, 0.34), (0.168, 0.01, 0.10), 0.128, 0.108),
                egg((0.172, -0.10, 0.075), (0.115, 0.205, 0.095)),
            ),
            lambda P: 0.003 * noise(P, 10),
        )
    )
    boot = both(boot, lambda P: np.maximum(P[:, 2] - 0.375, 0.022 - P[:, 2]))
    top = lambda P: 0.335 - P[:, 2]
    leg = mirror(cone((0.13, 0, 0.44), (0.160, 0, 0.30), 0.105, 0.095))
    return [
        Part(
            "head",
            head(grin),
            *HEAD_BOX,
            lambda P: paint(skin(grin, tone), (gap, WHITE, 0.3, 0, 0.006))(P),
            ("head", "chest"),
            1150,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.20, 0.11, 0.04), 0.135, 0.0), ("head",), 280, 0.0035, texture=2.4),
        Part("fringe", fringe, (-0.5, -0.56, 1.5), (0.5, -0.08, 2.0), flat(straw, 0.45), ("head",), 280, 0.006),
        Part(
            "hat",
            mix(0.012, dome, knob),
            (-0.66, -0.68, 1.70),
            (0.66, 0.72, 2.34),
            paint(SHINY, (seams, tuple(0.72 * c for c in SEAT), 0.3, 0, 0.006, 1)),
            ("head",),
            680,
            0.0075,
        ),
        Part("rim", rim, (-0.8, -0.8, 1.40), (0.8, 1.0, 2.12), SHINY, ("head",), 520, 0.0075),
        Part(
            "coat",
            coat,
            (-0.52, -0.5, 0.28),
            (0.52, 0.5, 1.30),
            paint(SHINY, (lining, WHITE, 0.5, 0, 0.006)),
            ("spine", "chest", "hips", "upperleg"),
            720,
            0.0075,
        ),
        Part("collar", collar, (-0.32, -0.32, 1.12), (0.32, 0.32, 1.32), SHINY, ("chest",), 220, 0.006),
        Part(
            "toggles",
            toggles,
            (-0.1, -0.56, 0.56),
            (0.1, -0.2, 1.04),
            flat((0.20, 0.09, 0.03), 0.4),
            TORSO,
            200,
            0.0045,
            True,
        ),
        Part("pocket", pocket, (-0.36, -0.56, 0.54), (0.36, -0.16, 0.66), SHINY, TORSO, 120, 0.0055, True),
        Part("sleeve", sleeve(0.140, 0.132, 0.150, 0.74), *ARM_BOX, SHINY, ARM, 420, 0.0065),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part("leg", leg, *LEG_BOX, flat(NAVY, 0.8), LEG, 120, 0.007),
        Part(
            "boot",
            boot,
            (-0.4, -0.42, -0.02),
            (0.4, 0.24, 0.42),
            paint(flat((0.80, 0.05, 0.05), 0.18), (top, WHITE, 0.3, 0, 0.006)),
            FOOT,
            460,
            0.006,
        ),
        Part("sole", sole(1.06), *FOOT_BOX, flat(WHITE, 0.5), ("foot", "toes"), 150, 0.006, True),
    ]


def snorkel():
    """Never goes near water without the full kit: mask, snorkel, flippers and a rubber ring."""
    tone = (0.42, 0.19, 0.095)
    curl = (0.018, 0.011, 0.010)
    grin = smile(0.160, 0.032, -0.060)
    hair_ = bump(
        both(
            mix(0.06, grow(skull, 0.075), egg((0, 0.10, Z + 0.24), (0.53, 0.50, 0.44))),
            lambda P: np.maximum(
                -(P[:, 1] + 0.16 + 3.2 * np.maximum(0, P[:, 2] - Z - 0.22)),
                (Z - 0.20) + 0.05 * np.abs(P[:, 0]) - P[:, 2],
            ),
        ),
        lambda P: 0.030 * noise(P, 13) + 0.016 * noise(P, 27),
    )
    puffs = mirror(bump(ball((0.42, 0.14, Z + 0.45), 0.215), lambda P: 0.028 * noise(P, 14) + 0.014 * noise(P, 29)))
    ties = mirror(turn(ring((0.355, 0.115, Z + 0.33), 0.110, 0.032), (0.355, 0.115, Z + 0.33), "y", 38))
    # The mask is pushed up on her forehead.
    up = lambda f: turn(f, (0, -0.40, Z + 0.25), "x", -30)
    glass = up(box((0, -0.455, Z + 0.255), (0.235, 0.045, 0.095), 0.045))
    frame = up(
        cut(
            0.01,
            box((0, -0.450, Z + 0.255), (0.285, 0.065, 0.142), 0.062),
            box((0, -0.52, Z + 0.255), (0.225, 0.06, 0.088), 0.045),
        )
    )
    band = both(
        grow(skull, 0.098), lambda P: np.maximum(np.abs(P[:, 2] - Z - 0.23 - 0.10 * P[:, 1]) - 0.026, -0.18 - P[:, 1])
    )
    pipe = mix(
        0.02,
        cone((0.50, -0.14, Z - 0.02), (0.56, -0.10, Z + 0.30), 0.036, 0.036),
        cone((0.56, -0.10, Z + 0.30), (0.55, 0.00, Z + 0.62), 0.036, 0.038),
        cone((0.50, -0.14, Z - 0.02), (0.40, -0.30, Z - 0.13), 0.036, 0.034),
    )
    tip = lambda P: (Z + 0.50) - P[:, 2]
    body = torso(0.315, 0.225, 0.335, 0.82, 0.13)
    suit = bump(
        cut(
            0.012,
            both(grow(body, 0.010), above(0.42)),
            mix(0.02, egg((0, -0.12, 1.30), (0.17, 0.42, 0.17)), mirror(ringx((0.40, 0, ARM_Z), 0, 0.175))),
        ),
        lambda P: 0.003 * noise(P, 8),
    )
    hips = mix(0.05, mirror(egg((0.14, 0.0, 0.46), (0.165, 0.185, 0.13))), egg((0, 0.01, 0.52), (0.30, 0.23, 0.14)))
    dots = (
        lambda P: np.linalg.norm(
            np.stack(
                [
                    ((round_(P) * 0.33 / 0.13) + 0.5 * (np.floor(P[:, 2] / 0.115) % 2)) % 1 - 0.5,
                    (P[:, 2] / 0.115) % 1 - 0.5,
                ],
                1,
            )
            * V(0.13, 0.115),
            axis=1,
        )
        - 0.024
    )
    lycra = paint(flat((0.02, 0.33, 0.36), 0.55), (dots, (0.88, 0.80, 0.55), 0.55, 0, 0.005))
    tyre = bump(
        ring((0, 0.0, 0.70), 0.405, 0.145, (1, 0.92, 1)),
        lambda P: 0.004 * np.sin(round_(P) * 40) * (np.hypot(P[:, 0], P[:, 1]) < 0.36),
    )
    wedges = lambda P: np.abs((round_(P) / (np.pi / 3)) % 1 - 0.5) * 0.42 - 0.105
    valve = cone((0.10, -0.42, 0.80), (0.11, -0.47, 0.84), 0.024, 0.020)
    arm = mirror(
        mix(
            0.03,
            cone((0.24, 0, ARM_Z), (0.46, 0, ARM_Z), 0.108, 0.086),
            cone((0.46, 0, ARM_Z), (0.74, 0, ARM_Z), 0.086, 0.070),
        )
    )
    fin = mirror(
        bump(
            mix(
                0.03,
                egg((0.170, -0.02, 0.070), (0.105, 0.155, 0.085)),
                both(
                    cone((0.172, -0.10, 0.045), (0.195, -0.38, 0.036), 0.115, 0.190, 1.0),
                    lambda P: np.abs(P[:, 2] - 0.040 + 0.05 * (P[:, 1] + 0.2)) - 0.020,
                ),
            ),
            lambda P: 0.008
            * (
                np.exp(-(((P[:, 0] - 0.10) / 0.014) ** 2))
                + np.exp(-(((P[:, 0] - 0.185) / 0.014) ** 2))
                + np.exp(-(((P[:, 0] - 0.27) / 0.014) ** 2))
            )
            * (P[:, 1] < -0.16),
        )
    )
    return [
        Part(
            "head",
            head(grin, egg((0, -0.450, Z - 0.055), (0.078, 0.060, 0.056))),
            *HEAD_BOX,
            skin(grin, tone),
            ("head", "chest"),
            1150,
            0.0085,
            texture=1.4
        ),
        Part("eyes", eyes, *EYE_BOX, gaze((0.17, 0.07, 0.02), 0.130, 0.05), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.262, 0.280, 0.245, 0.9), *BROW_BOX, flat(curl, 0.7), ("head",), 90, 0.005),
        Part("hair", hair_, (-0.68, -0.6, 1.35), (0.68, 0.72, 2.40), flat(curl, 0.75), ("head",), 520, 0.008),
        Part("puffs", puffs, (-0.72, -0.16, 1.82), (0.72, 0.44, 2.42), flat(curl, 0.75), ("head",), 420, 0.008),
        Part("ties", ties, (-0.56, -0.08, 1.82), (0.56, 0.32, 2.16), SHINY, ("head",), 200, 0.0055, True),
        Part(
            "band",
            band,
            (-0.66, -0.4, 1.72),
            (0.66, 0.66, 2.08),
            flat((0.03, 0.03, 0.04), 0.5),
            ("head",),
            200,
            0.0055,
            True,
        ),
        Part("frame", frame, (-0.36, -0.66, 1.68), (0.36, -0.28, 2.18), SHINY, ("head",), 420, 0.0055, True),
        Part(
            "glass",
            glass,
            (-0.28, -0.62, 1.72),
            (0.28, -0.32, 2.12),
            flat((0.30, 0.62, 0.74), 0.05, 0.35),
            ("head",),
            100,
            0.006,
        ),
        Part(
            "pipe",
            pipe,
            (0.32, -0.38, 1.46),
            (0.66, 0.10, 2.36),
            paint(flat((0.92, 0.90, 0.86), 0.3), (tip, (0.95, 0.24, 0.04), 0.3, 0, 0.004)),
            ("head",),
            260,
            0.0055,
            True,
        ),
        Part(
            "body",
            both(body, above(0.60)),
            (-0.46, -0.46, 0.55),
            (0.46, 0.42, 1.34),
            flat(tone, 0.5),
            TORSO,
            240,
            0.0075,
        ),
        Part("suit", mix(0.02, suit, hips), (-0.48, -0.5, 0.30), (0.48, 0.45, 1.34), lycra, TORSO, 520, 0.007),
        Part(
            "tyre",
            tyre,
            (-0.60, -0.58, 0.52),
            (0.60, 0.58, 0.88),
            paint(SHINY, (wedges, WHITE, 0.25, 0, 0.006)),
            ("spine", "hips"),
            620,
            0.0075,
        ),
        Part(
            "valve",
            valve,
            (0.05, -0.52, 0.76),
            (0.16, -0.38, 0.88),
            flat(WHITE, 0.35),
            ("spine", "hips"),
            60,
            0.005,
            True,
        ),
        Part("arm", arm, *ARM_BOX, flat(tone, 0.5), ARM, 380, 0.0065),
        Part("hand", hand(0.95, False), *HAND_BOX, flat(tone, 0.5), ARM, 480, 0.006, texture=0.7),
        Part("shin", bare_leg, *LEG_BOX, flat(tone, 0.5), LEG, 260, 0.0065),
        Part("fin", fin, (-0.44, -0.62, -0.02), (0.44, 0.18, 0.2), flat((0.95, 0.42, 0.03), 0.3), FOOT, 520, 0.0058),
    ]


def scrub():
    """Her stairs, her soap: curlers under a scarf, an apron, and rubber gloves up to the elbow."""
    tone = (0.88, 0.54, 0.42)
    grey = (0.52, 0.50, 0.52)
    lips = egg((0, -0.420, Z - 0.205), (0.070, 0.045, 0.026))
    line = lambda P: np.abs(P[:, 2] - (Z - 0.205) - 0.8 * P[:, 0] ** 2) - 0.004
    scarf = bump(
        both(
            mix(0.05, grow(skull, 0.055), egg((0, 0.10, Z + 0.20), (0.52, 0.50, 0.42))),
            lambda P: np.maximum(
                -(P[:, 1] + 0.10 + 2.4 * np.maximum(0, P[:, 2] - Z - 0.26)),
                (Z - 0.24) - 0.5 * np.clip(P[:, 1], 0, 1) * 0.2 - P[:, 2],
            ),
        ),
        lambda P: 0.006 * np.sin(P[:, 0] * 26 + P[:, 2] * 8) * np.clip(P[:, 1] + 0.1, 0, 1) + 0.003 * noise(P, 9),
    )
    spots = (
        lambda P: np.linalg.norm(
            np.stack(
                [
                    (np.arctan2(P[:, 0], P[:, 1]) * 0.5 / 0.16 + 0.5 * (np.floor(P[:, 2] / 0.14) % 2)) % 1 - 0.5,
                    (P[:, 2] / 0.14) % 1 - 0.5,
                ],
                1,
            )
            * V(0.16, 0.14),
            axis=1,
        )
        - 0.030
    )
    knot = mix(
        0.02,
        egg((0, -0.40, Z + 0.49), (0.060, 0.055, 0.052)),
        mirror(
            bump(
                cone((0.05, -0.39, Z + 0.50), (0.19, -0.37, Z + 0.62), 0.026, 0.070, 0.5),
                lambda P: 0.005 * np.sin(P[:, 0] * 60),
            )
        ),
    )
    curlers = [
        ((-0.0, -0.445, Z + 0.345), 0.115),
        ((0.255, -0.375, Z + 0.300), 0.095),
        ((-0.255, -0.375, Z + 0.300), 0.095),
    ]
    roll = lambda c, w, r: cone((c[0] - w, c[1], c[2]), (c[0] + w, c[1], c[2]), r, r)
    rolls = mix(0.004, *[both(roll(c, w, 0.068), lambda P, c=c, w=w: np.abs(P[:, 0] - c[0]) - w) for c, w in curlers])
    locks = mix(
        0.02,
        *[
            bump(
                both(roll(c, w, 0.078), lambda P, c=c, w=w: np.abs(P[:, 0] - c[0]) - w * 0.72),
                lambda P: 0.004 * np.sin(P[:, 0] * 150),
            )
            for c, w in curlers
        ]
    )
    holes = lambda P: np.maximum(np.abs(np.sin(P[:, 0] * 95)) * -0.02 + 0.012, 0.0) - 0.004
    ear_ring = mirror(ball((0.505, -0.05, Z - 0.155), 0.036))
    body = mix(0.10, torso(0.385, 0.255, 0.42, 0.78, 0.14), egg((0, -0.07, 0.98), (0.31, 0.26, 0.17)))
    dress = bump(
        both(
            mix(0.07, grow(body, 0.010), cone((0, 0, 0.70), (0, 0, 0.30), 0.36, 0.44, 0.90)),
            lambda P: np.maximum(0.27 - P[:, 2], P[:, 2] - 1.24),
        ),
        lambda P: 0.010 * np.sin(round_(P) * 8) * np.clip((0.62 - P[:, 2]) / 0.3, 0, 1) + 0.003 * noise(P, 8),
    )
    neckline = egg((0, -0.20, 1.27), (0.15, 0.26, 0.12))
    dress = cut(0.012, dress, neckline)
    apron = both(
        grow(dress, 0.016),
        lambda P: np.maximum(
            P[:, 1] + 0.02,
            np.maximum(
                0.34 - P[:, 2],
                np.maximum(P[:, 2] - 1.10, np.abs(P[:, 0]) - 0.30 + 0.55 * np.clip(P[:, 2] - 0.82, 0, 0.3)),
            ),
        ),
    )
    tie = both(grow(dress, 0.024), lambda P: np.abs(P[:, 2] - 0.80) - 0.030)
    frill = lambda P: 0.375 - P[:, 2]
    y = front_of(apron, 0.56)
    pouch = both(grow(apron, 0.012), box((0, y, 0.575), (0.155, 0.16, 0.085), 0.03))
    arm = mirror(cone((0.40, 0, ARM_Z), (0.62, 0, ARM_Z), 0.112, 0.090))
    puff = mirror(
        bump(
            egg((0.33, 0, ARM_Z + 0.005), (0.165, 0.160, 0.155)),
            lambda P: 0.008 * np.sin(np.arctan2(P[:, 1], P[:, 2] - ARM_Z) * 9),
        )
    )
    glove = mirror(
        bump(
            mix(
                0.012,
                cone((0.565, 0, ARM_Z), (0.75, 0, ARM_Z), 0.118, 0.092),
                both(ringx((0.555, 0, ARM_Z), 0.112, 0.020), lambda P: P[:, 0] * 0 - 1),
            ),
            lambda P: 0.004 * noise(P, 14) + folds("x", 0.66, 0.0025, 40, 0.04)(P),
        )
    )
    slip = mirror(
        mix(0.03, egg((0.172, -0.095, 0.062), (0.112, 0.180, 0.072)), egg((0.166, 0.03, 0.055), (0.092, 0.105, 0.055)))
    )
    pom = mirror(bump(ball((0.172, -0.175, 0.128), 0.058), lambda P: 0.014 * noise(P, 38)))
    leg = mirror(cone((0.14, 0, 0.42), (0.166, 0, 0.09), 0.118, 0.092))
    wrinkle = bump(leg, lambda P: 0.006 * np.sin(P[:, 2] * 75) * np.clip((0.22 - P[:, 2]) / 0.05, 0, 1))
    specs = lambda P: line(P)
    return [
        Part(
            "head",
            mix(0.012, head(None, egg((0, -0.460, Z - 0.055), (0.066, 0.066, 0.055))), lips),
            *HEAD_BOX,
            lambda P: paint(
                skin(None, tone),
                (lips, (0.80, 0.05, 0.10), 0.35, 0, 0.012),
                (lambda P: np.maximum(line(P), grow(lips, 0.012)(P)), (0.35, 0.02, 0.04), 0.5, 0, 0.005),
            )(P),
            ("head", "chest"),
            1150,
            0.0085,
            texture=1.4
        ),
        Part(
            "eyes",
            eyes,
            *EYE_BOX,
            paint_lids(gaze((0.12, 0.26, 0.20), 0.070, -0.15)),
            ("head",),
            280,
            0.0035,
            texture=2.4
        ),
        Part("brow", brows(0.272, 0.322, 0.276, 0.75), *BROW_BOX, flat((0.22, 0.13, 0.10), 0.7), ("head",), 90, 0.005),
        Part(
            "scarf",
            scarf,
            (-0.64, -0.6, 1.30),
            (0.64, 0.68, 2.36),
            paint(CLOTH, (spots, WHITE, 0.82, 0, 0.006)),
            ("head",),
            520,
            0.0075,
        ),
        Part("knot", knot, (-0.30, -0.52, 2.04), (0.30, -0.26, 2.40), CLOTH, ("head",), 260, 0.0055),
        Part(
            "rolls",
            rolls,
            (-0.42, -0.56, 1.84),
            (0.42, -0.26, 2.12),
            paint(flat(PINK, 0.35), (holes, (0.45, 0.06, 0.14), 0.6, 0, 0.006)),
            ("head",),
            300,
            0.005,
        ),
        Part("locks", locks, (-0.42, -0.58, 1.84), (0.42, -0.24, 2.12), flat(grey, 0.5), ("head",), 300, 0.005),
        Part(
            "earring",
            ear_ring,
            (-0.58, -0.12, 1.44),
            (0.58, 0.02, 1.58),
            flat(GOLD, 0.25, 1),
            ("head",),
            100,
            0.005,
            True,
        ),
        Part("neck", both(body, above(1.05)), (-0.4, -0.4, 1.0), (0.4, 0.4, 1.34), flat(tone, 0.5), TORSO, 120, 0.0075),
        Part(
            "dress",
            dress,
            (-0.52, -0.5, 0.24),
            (0.52, 0.5, 1.30),
            paint(
                flat((0.30, 0.42, 0.62), 0.85),
                (stripes(lambda P: round_(P) * 0.36, 0.09), (0.80, 0.82, 0.84), 0.85, 0, 0.005),
            ),
            ("spine", "chest", "hips", "upperleg"),
            640,
            0.0075,
        ),
        Part(
            "apron",
            apron,
            (-0.5, -0.56, 0.30),
            (0.5, 0.02, 1.14),
            paint(CLOTH, (frill, WHITE, 0.85, 0, 0.005)),
            ("spine", "chest", "hips", "upperleg"),
            420,
            0.0065,
            True,
        ),
        Part("tie", tie, (-0.5, -0.5, 0.74), (0.5, 0.5, 0.86), CLOTH, TORSO, 200, 0.006, True),
        Part(
            "pouch",
            pouch,
            (-0.22, -0.58, 0.46),
            (0.22, -0.2, 0.68),
            CLOTH,
            ("spine", "hips", "upperleg"),
            120,
            0.005,
            True,
        ),
        Part("puff", puff, *ARM_BOX, flat((0.80, 0.82, 0.84), 0.85), ARM, 260, 0.0065),
        Part("arm", arm, *ARM_BOX, flat(tone, 0.5), ARM, 160, 0.0065),
        Part("glove", glove, *ARM_BOX, flat(RUBBER, 0.22), ARM, 320, 0.006),
        Part("hand", hand(1.05, False), *HAND_BOX, flat(RUBBER, 0.22), ARM, 480, 0.006, texture=0.7),
        Part("leg", wrinkle, *LEG_BOX, flat((0.62, 0.36, 0.24), 0.7), LEG, 260, 0.0065),
        Part("slipper", slip, *FOOT_BOX, flat(PINK, 0.85), FOOT, 300, 0.006),
        Part("pom", pom, (-0.28, -0.28, 0.04), (0.28, -0.08, 0.22), flat(WHITE, 0.9), FOOT, 200, 0.0055),
    ]


def paint_lids(eye):
    """A little blue on the upper lids."""
    lid = lambda P: (HEAD_Z + 0.108) - P[:, 2]
    return paint(eye, (lid, (0.16, 0.36, 0.62), 0.5, 0, 0.01))


CAST = {f.__name__: f for f in (bather, drizzle, snorkel, scrub)}
