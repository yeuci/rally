"""Room for One More's cast: the bellhop and the five passengers. Not run by itself: build.sh hands it to
tooling/clay/character.py, and tooling/clay/preview.py renders it. Every character is a list of parts; a player's colour goes where the paint says `seat`."""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import *

INK = (0.045, 0.05, 0.12)
LEATHER = (0.16, 0.065, 0.03)
Z = HEAD_Z

below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
CLOTH = flat(SEAT, 0.82, 0, 1)


def ninja():
    """Small, wrapped up to the eyes, a sword on the back. Weighs next to nothing."""
    slit = both(box((0, -0.45, Z + 0.055), (0.335, 0.28, 0.135), 0.10), lambda P: P[:, 1] + 0.1)
    hood = bump(
        cut(0.02, mix(0.03, grow(skull, 0.036), cone((0, 0.02, 1.14), (0, 0.02, 1.4), 0.17, 0.2)), slit),
        lambda P: 0.006 * np.sin((P[:, 2] - 0.35 * np.abs(P[:, 0])) * 48 + 2 * noise(P, 5)) * (P[:, 2] < Z - 0.05)
        + 0.003 * noise(P, 12),
    )
    band_z = Z + 0.235
    band = both(grow(skull, 0.062), lambda P: np.abs(P[:, 2] - band_z - 0.12 * P[:, 1]) - 0.052)
    plate = both(box((0, -0.45, band_z - 0.05), (0.125, 0.2, 0.055), 0.03), both(grow(skull, 0.085), lambda P: P[:, 1]))
    knot = mix(
        0.02,
        ball((0, 0.50, band_z + 0.05), 0.062),
        cone((0.02, 0.52, band_z + 0.03), (0.13, 0.66, band_z - 0.20), 0.030, 0.052, 0.5),
        cone((-0.02, 0.52, band_z + 0.03), (-0.08, 0.68, band_z - 0.26), 0.030, 0.052, 0.5),
    )
    suit = torso(0.285, 0.215, 0.30, 0.80, 0.128)
    lapel = lambda P: np.abs(P[:, 0] * np.sign(P[:, 1]) * -1 - (P[:, 2] - 0.62) * 0.36 + 0.03) - 0.026
    coat = bump(
        both(suit, above(0.46)),
        lambda P: folds("z", 0.68, 0.006, 44, 0.09)(P)
        + 0.003 * noise(P, 9)
        + 0.010 * np.clip(-lapel(P) / 0.01, 0, 1) * (P[:, 1] < 0),
    )
    sash = bump(belt(suit, 0.60, 0.058, 0.024), lambda P: 0.004 * np.sin(P[:, 2] * 150))
    sash_knot = mix(
        0.015,
        ball((0.10, front_of(suit, 0.60) - 0.035, 0.60), 0.048),
        cone((0.11, front_of(suit, 0.60) - 0.04, 0.58), (0.17, front_of(suit, 0.60) - 0.05, 0.40), 0.022, 0.036, 0.5),
        cone((0.09, front_of(suit, 0.60) - 0.04, 0.58), (0.06, front_of(suit, 0.60) - 0.06, 0.37), 0.022, 0.036, 0.5),
    )
    wraps = lambda k: lambda P: 0.006 * np.sin((P[:, 0] if k else P[:, 2]) * 110 + P[:, 1] * 14)
    forearm = bump(cuff(0.60, 0.13, 0.112), wraps(True))
    shin = mirror(bump(both(cone((0.155, 0, 0.33), (0.165, 0, 0.10), 0.142, 0.128), below(0.32)), wraps(False)))
    sword = lambda f: turn(f, (0, 0.33, 1.02), "y", 38)
    sheath = sword(box((0, 0.335, 0.92), (0.036, 0.022, 0.40), 0.02))
    guard = sword(tube((0, 0.335, 1.335), 0.072, 0.014, 0.01))
    grip = sword(
        bump(tube((0, 0.335, 1.47), 0.030, 0.13, 0.012), lambda P: 0.004 * np.sin(P[:, 2] * 130) * np.sin(P[:, 0] * 90))
    )
    dark = flat((0.05, 0.05, 0.065), 0.8)
    return [
        Part("face", head(None, nose, False), *HEAD_BOX, skin(), ("head", "chest"), 500, 0.0095),
        Part("eyes", eyes, *EYE_BOX, gaze((0.10, 0.20, 0.07), 0.075, 0.45), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.225, 0.268, 0.300, 1.25), *BROW_BOX, flat((0.03, 0.02, 0.02), 0.7), ("head",), 90, 0.005),
        Part("hood", hood, (-0.62, -0.62, 1.0), (0.62, 0.55, 2.22), CLOTH, ("head",), 900, 0.0085, texture=0.8),
        Part("band", band, (-0.62, -0.62, 1.6), (0.62, 0.6, 2.1), dark, ("head",), 260, 0.0065, True),
        Part("plate", plate, (-0.2, -0.62, 1.7), (0.2, -0.2, 2.0), flat(STEEL, 0.25, 1), ("head",), 90, 0.005, True),
        Part("knot", knot, (-0.25, 0.4, 1.4), (0.25, 0.8, 2.1), dark, ("head",), 220, 0.006),
        Part("coat", coat, (-0.42, -0.4, 0.4), (0.42, 0.42, 1.3), CLOTH, TORSO, 520, 0.007, texture=0.8),
        Part("sash", sash, (-0.42, -0.4, 0.5), (0.42, 0.42, 0.7), dark, ("spine", "hips"), 200, 0.006, True),
        Part("tails", sash_knot, (-0.1, -0.5, 0.28), (0.3, -0.1, 0.7), dark, ("hips",), 180, 0.005),
        Part("sleeve", sleeve(0.118, 0.100, 0.100, 0.52), *ARM_BOX, CLOTH, ARM, 380, 0.0065, texture=0.8),
        Part("wrap", forearm, *ARM_BOX, flat((0.09, 0.09, 0.11), 0.85), ARM, 260, 0.006, texture=0.8),
        Part("hand", hand(0.92, False), *HAND_BOX, dark, ARM, 480, 0.006, texture=0.7),
        Part("legs", trousers(0.155, 0.128, 0.26, (0.27, 0.215, 0.13)), *LEG_BOX, CLOTH, LEG, 380, 0.007, texture=0.8),
        Part("shin", shin, *LEG_BOX, flat((0.09, 0.09, 0.11), 0.85), LEG, 240, 0.006, texture=0.8),
        Part("shoe", shoe(0.92, 0.09), *FOOT_BOX, dark, FOOT, 300, 0.006, texture=0.7),
        Part("sheath", mix(0.002, sheath), (-0.5, 0.2, 0.4), (0.5, 0.45, 1.5), dark, ("chest",), 120, 0.006, True),
        Part("guard", guard, (-0.5, 0.2, 1.0), (0.5, 0.45, 1.6), flat(GOLD, 0.25, 1), ("chest",), 90, 0.005, True),
        Part("grip", grip, (-0.6, 0.2, 1.0), (0.6, 0.45, 1.75), flat((0.45, 0.42, 0.38), 0.8), ("chest",), 110, 0.005),
    ]


def kid():
    """A propeller cap, freckles, a gap in the grin, a backpack."""
    grin = mix(0.01, smile(0.165, 0.034, -0.045))
    tooth = both(mirror(box((0.036, -0.415, Z - 0.182), (0.030, 0.035, 0.034), 0.008)), lambda P: P[:, 1] + 0.38)
    freckles = mirror(
        mix(0.001, *[ball((x, -0.41, Z - 0.075 - 0.03 * (i % 2)), 0.013) for i, x in enumerate((0.20, 0.25, 0.30, 0.35))])
    )
    ginger = (0.42, 0.115, 0.025)
    mop = hair(0.30, 0.16, 0.014, 13, 0.045)
    cap_shape = both(grow(skull, 0.066), above(Z + 0.29))
    cap = bump(cap_shape, lambda P: -0.007 * np.exp(-((np.sin(np.arctan2(P[:, 0], P[:, 1]) * 3) / 0.09) ** 2)))
    brim = both(
        turn(tube((0, -0.40, Z + 0.315), 0.30, 0.017, 0.015), (0, -0.40, Z + 0.315), "x", 8), lambda P: P[:, 1] + 0.30
    )
    top = Z + 0.50
    stalk = tube((0, 0, top + 0.05), 0.018, 0.07, 0.008)
    blades = mix(
        0.01,
        ball((0, 0, top + 0.125), 0.034),
        *[
            turn(egg((s * 0.165, 0, top + 0.125), (0.15, 0.055, 0.014)), (0, 0, top + 0.125), "x", s * 24)
            for s in (-1, 1)
        ],
    )
    body = torso(0.305, 0.215, 0.31, 0.80, 0.128)
    shirt = bump(both(body, above(0.47)), lambda P: folds("z", 0.66, 0.007, 42, 0.09)(P) + 0.003 * noise(P, 9))
    stripes = lambda axis: lambda P: 0.028 - np.abs(((P[:, 2] if axis else np.abs(P[:, 0])) * 7.4 + 0.2) % 1 - 0.5) / 7.4
    striped = lambda axis: paint(flat(WHITE, 0.85), (lambda P: -stripes(axis)(P) + 0.012, SEAT, 0.85, 0, 0.006, 1))
    collar = ring((0, 0.01, 1.205), 0.165, 0.030, (1, 1, 1.2))
    forearm = mirror(cone((0.40, 0, ARM_Z), (0.72, 0, ARM_Z), 0.080, 0.070))
    shorts = both(trousers(0.178, 0.170, 0.20, (0.285, 0.225, 0.14)), above(0.235))
    shin = mirror(cone((0.155, 0, 0.32), (0.165, 0, 0.10), 0.098, 0.088))
    sock = mirror(
        bump(
            both(cone((0.162, 0, 0.24), (0.165, 0, 0.08), 0.112, 0.108), below(0.205)), lambda P: 0.003 * np.sin(P[:, 2] * 190)
        )
    )
    pack = bump(
        mix(0.05, box((0, 0.335, 0.86), (0.215, 0.13, 0.25), 0.09), box((0, 0.45, 0.76), (0.15, 0.07, 0.11), 0.05)),
        lambda P: -0.006 * np.exp(-(((P[:, 2] - 0.93) / 0.007) ** 2)) + 0.003 * noise(P, 10),
    )
    straps = mirror(
        both(both(grow(body, 0.028), lambda P: np.abs(P[:, 0] - 0.165) - 0.034), lambda P: 0.72 - P[:, 2] + 0.0 * P[:, 1])
    )
    laces = mirror(
        mix(0.002, *[cone((0.115, y, 0.145 + 0.0 * i), (0.235, y, 0.145), 0.011, 0.011) for i, y in enumerate((-0.10, -0.145))])
    )
    face = paint(skin(grin, (0.90, 0.56, 0.42)), (freckles, (0.55, 0.22, 0.12), 0.5, 0, 0.008))
    red = flat((0.62, 0.05, 0.04), 0.5)
    return [
        Part("head", head(grin), *HEAD_BOX, face, ("head", "chest"), 1200, 0.0085, texture=1.4),
        Part("tooth", tooth, (-0.1, -0.5, 1.4), (0.1, -0.3, 1.6), flat((0.95, 0.93, 0.88), 0.2), ("head",), 60, 0.004),
        Part("eyes", eyes, *EYE_BOX, gaze((0.05, 0.22, 0.36), 0.125), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.225, 0.262, 0.222, 0.9), *BROW_BOX, flat(ginger, 0.7), ("head",), 90, 0.005),
        Part("hair", mop, (-0.62, -0.62, 1.35), (0.62, 0.6, 2.25), flat(ginger, 0.5), ("head",), 520, 0.0075),
        Part(
            "cap",
            cap,
            (-0.65, -0.65, 1.88),
            (0.65, 0.65, 2.3),
            paint(
                flat(WHITE, 0.8),
                (lambda P: -np.sin(np.arctan2(P[:, 0], P[:, 1]) * 3) * 0.05, SEAT, 0.8, 0, 0.004, 1),
            ),
            ("head",),
            300,
            0.007,
        ),
        Part("brim", brim, (-0.4, -0.85, 1.85), (0.4, -0.2, 2.12), CLOTH, ("head",), 120, 0.005, True),
        Part("stalk", stalk, (-0.05, -0.05, 2.0), (0.05, 0.05, 2.32), flat(GOLD, 0.3, 1), ("head",), 40, 0.004, True),
        Part("blades", blades, (-0.36, -0.1, 2.2), (0.36, 0.1, 2.37), flat((0.95, 0.55, 0.03), 0.35), ("head",), 180, 0.004, True),
        Part("shirt", shirt, (-0.42, -0.4, 0.4), (0.42, 0.42, 1.3), striped(1), TORSO, 480, 0.007),
        Part("collar", collar, (-0.26, -0.24, 1.12), (0.26, 0.26, 1.31), CLOTH, ("chest",), 140, 0.006, True),
        Part("sleeve", sleeve(0.122, 0.118, 0.124, 0.42, 0.005), *ARM_BOX, striped(0), ARM, 280, 0.0065),
        Part("arm", forearm, *ARM_BOX, flat((0.90, 0.56, 0.42), 0.5), ARM, 220, 0.0065, texture=0.7),
        Part("hand", hand(0.95, False), *HAND_BOX, flat((0.90, 0.56, 0.42), 0.5), ARM, 460, 0.006, texture=0.7),
        Part("shorts", shorts, *LEG_BOX, flat((0.05, 0.085, 0.19), 0.85), LEG, 340, 0.007),
        Part("shin", shin, *LEG_BOX, flat((0.90, 0.56, 0.42), 0.5), LEG, 120, 0.007, texture=0.6),
        Part("sock", sock, *LEG_BOX, flat(WHITE, 0.9), LEG, 160, 0.006, True),
        Part("shoe", shoe(0.98), *FOOT_BOX, red, FOOT, 320, 0.006, texture=0.8),
        Part("sole", sole(0.98, 0.026), *FOOT_BOX, flat(WHITE, 0.6), ("foot", "toes"), 180, 0.006, True),
        Part("laces", laces, (-0.3, -0.25, 0.08), (0.3, -0.03, 0.2), flat(WHITE, 0.8), ("foot",), 100, 0.005, True),
        Part("pack", pack, (-0.35, 0.1, 0.5), (0.35, 0.62, 1.2), flat((0.70, 0.36, 0.03), 0.8), ("chest", "spine"), 260, 0.008),
        Part("straps", straps, (-0.35, -0.4, 0.6), (0.35, 0.4, 1.4), flat((0.40, 0.19, 0.02), 0.8), ("chest", "spine"), 260, 0.006, True),
    ]


def chef():
    """A tall hat, a proud moustache, a round belly under the apron."""
    grin = smile(0.10, 0.018, -0.135)
    dark = (0.055, 0.028, 0.018)
    tache = mirror(
        bump(
            mix(
                0.03,
                egg((0.075, -0.475, Z - 0.135), (0.085, 0.055, 0.050)),
                cone((0.12, -0.468, Z - 0.145), (0.24, -0.425, Z - 0.125), 0.040, 0.026),
                cone((0.24, -0.425, Z - 0.125), (0.295, -0.40, Z - 0.055), 0.026, 0.010),
            ),
            lambda P: 0.004 * np.sin(P[:, 2] * 150 + np.abs(P[:, 0]) * 60),
        )
    )
    big_nose = egg((0, -0.475, Z - 0.05), (0.100, 0.090, 0.078))
    lean = lambda f: turn(turn(f, (0, 0, Z + 0.4), "y", -7), (0, 0, Z + 0.4), "x", -5)
    hat_band = lean(bump(tube((0, 0.03, Z + 0.43), 0.345, 0.115, 0.02), lambda P: 0.002 * noise(P, 20)))
    puffs = [
        egg((0.215 * np.cos(a), 0.03 + 0.215 * np.sin(a), Z + 0.66), (0.205, 0.205, 0.165))
        for a in np.linspace(0, 2 * np.pi, 8)[:-1]
    ]
    puff = lean(bump(mix(0.045, *puffs, egg((0, 0.03, Z + 0.72), (0.29, 0.29, 0.17))), lambda P: 0.004 * noise(P, 9)))
    body = mix(0.10, torso(0.355, 0.24, 0.36, 0.86, 0.138), egg((0, -0.085, 0.72), (0.385, 0.345, 0.30)))
    jacket = bump(
        both(body, above(0.46)),
        lambda P: folds("z", 0.95, 0.006, 40, 0.09)(P)
        + 0.003 * noise(P, 9)
        - 0.006 * np.exp(-(((P[:, 0] - 0.13) / 0.007) ** 2)) * (P[:, 1] < 0),
    )
    buttons = mix(0.002, *[button(body, x, z, 0.028) for x in (-0.11, 0.075) for z in (0.90, 1.0)])
    apron = both(
        both(grow(body, 0.020), lambda P: np.maximum(P[:, 2] - 0.80, 0.33 - P[:, 2])),
        lambda P: P[:, 1] + 0.02 - 0.25 * np.maximum(0, 0.60 - P[:, 2]),
    )
    apron = mix(0.02, apron, both(grow(cone((0, -0.07, 0.62), (0, -0.09, 0.30), 0.375, 0.385, 0.86), 0.012), both(lambda P: np.abs(P[:, 2] - 0.45) - 0.17, cut(0.01, lambda P: P[:, 1] + 0.06, cone((0, -0.07, 0.62), (0, -0.09, 0.20), 0.355, 0.365, 0.86)))))
    strings = belt(body, 0.78, 0.022, 0.026)
    y = front_of(body, 1.14)
    scarf = mix(
        0.02,
        ring((0, 0.01, 1.225), 0.17, 0.045, (1, 1, 1.1)),
        ball((0, -0.215, 1.18), 0.046),
        cone((0.015, -0.23, 1.17), (0.075, -0.285, 1.045), 0.024, 0.042, 0.55),
        cone((-0.015, -0.23, 1.17), (-0.065, -0.290, 1.055), 0.024, 0.042, 0.55),
    )
    check = lambda P: np.maximum(
        np.abs(((P[:, 2] * 11) % 1) - 0.5) - 0.25, -np.abs((np.arctan2(P[:, 0] - np.sign(P[:, 0]) * 0.16, P[:, 1]) * 3.2 % 1) - 0.5) + 0.25
    )
    trews = paint(flat((0.55, 0.55, 0.55), 0.85), (lambda P: check(P) * 0.05, (0.10, 0.10, 0.12), 0.85, 0, 0.01))
    white = flat((0.86, 0.85, 0.82), 0.8)
    return [
        Part("head", head(grin, big_nose), *HEAD_BOX, skin(grin, (0.88, 0.50, 0.36)), ("head", "chest"), 1200, 0.0085, texture=1.4),
        Part("eyes", eyes, *EYE_BOX, gaze((0.20, 0.09, 0.03), 0.10, -0.3), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.262, 0.305, 0.262, 1.45), *BROW_BOX, flat(dark, 0.7), ("head",), 100, 0.005),
        Part("tache", tache, (-0.35, -0.58, 1.4), (0.35, -0.32, 1.66), flat(dark, 0.5), ("head",), 260, 0.0045),
        Part("hair", hair(0.24, 0.20), (-0.6, -0.6, 1.35), (0.6, 0.55, 2.2), flat(dark, 0.5), ("head",), 300, 0.0075),
        Part("band", hat_band, (-0.5, -0.45, 1.9), (0.5, 0.5, 2.3), white, ("head",), 160, 0.0065),
        Part("puff", puff, (-0.6, -0.55, 2.05), (0.6, 0.6, 2.7), white, ("head",), 620, 0.0085, texture=0.8),
        Part("jacket", jacket, (-0.48, -0.55, 0.4), (0.48, 0.45, 1.32), white, TORSO, 560, 0.0075),
        Part("buttons", buttons, (-0.2, -0.5, 0.8), (0.2, -0.1, 1.1), flat((0.06, 0.06, 0.07), 0.3), ("spine", "chest"), 160, 0.004, True),
        Part("apron", apron, (-0.5, -0.6, 0.2), (0.5, 0.3, 0.9), CLOTH, TORSO, 420, 0.0065, texture=0.9),
        Part("strings", strings, (-0.5, -0.6, 0.7), (0.5, 0.5, 0.86), CLOTH, TORSO, 180, 0.006, True),
        Part("scarf", scarf, (-0.3, -0.42, 0.95), (0.3, 0.3, 1.32), CLOTH, ("chest",), 340, 0.006),
        Part("sleeve", sleeve(0.134, 0.118, 0.116), *ARM_BOX, white, ARM, 440, 0.0065),
        Part("cuff", cuff(0.675, 0.052, 0.130), *ARM_BOX, white, ARM, 160, 0.006, True),
        Part("hand", hand(1.0, False), *HAND_BOX, flat((0.88, 0.50, 0.36), 0.5), ARM, 480, 0.006, texture=0.7),
        Part("legs", trousers(0.180, 0.140, 0.10, (0.31, 0.24, 0.14)), *LEG_BOX, trews, LEG, 420, 0.007),
        Part("shoe", shoe(1.0), *FOOT_BOX, flat(BLACK, 0.25), FOOT, 300, 0.006, texture=0.7),
        Part("sole", sole(1.0), *FOOT_BOX, flat((0.05, 0.04, 0.04), 0.7), ("foot", "toes"), 160, 0.006, True),
    ]


def knight():
    """Full armour, the visor up, a plume and a tabard in the player's colour."""
    scowl = smile(0.075, 0.016, -0.15)
    opening = both(
        mix(0.05, box((0, -0.5, Z + 0.04), (0.315, 0.32, 0.175), 0.10), box((0, -0.5, Z - 0.16), (0.215, 0.32, 0.16), 0.08)),
        lambda P: P[:, 1] + 0.12,
    )
    shell = mix(0.04, grow(skull, 0.058), cone((0, 0.02, 1.22), (0, 0.02, 1.42), 0.29, 0.30))
    rivets = lambda n, z, r: mix(
        0.001, *[ball((r * np.sin(a), -r * np.cos(a) * 0.95, z), 0.017) for a in np.linspace(-2.6, 2.6, n)]
    )
    helm = cut(0.012, shell, opening)
    ridge = both(grow(skull, 0.092), lambda P: np.maximum(np.abs(P[:, 0]) - 0.026, 0.06 - (P[:, 2] - Z)))
    rim = both(
        both(grow(shell, 0.016), lambda P: P[:, 1] + 0.10),
        cut(0.004, grow(opening, 0.032), grow(opening, -0.002)),
    )
    # The visor, pushed up over the brow, with its slits.
    up = lambda f: turn(f, (0, -0.02, Z + 0.10), "x", -58)
    visor0 = both(grow(skull, 0.105), lambda P: np.maximum(np.maximum(P[:, 1] + 0.10, np.abs(P[:, 2] - Z - 0.0) - 0.135), -9))
    hollow = grow(skull, 0.070)
    slits = mix(0.001, *[box((0, -0.5, Z + dz), (0.27, 0.3, 0.013), 0.01) for dz in (0.045, -0.02, -0.075)])
    visor = up(cut(0.008, cut(0.01, visor0, hollow), slits))
    hinges = mirror(both(ringx((0.525, -0.02, Z + 0.10), 0.0, 0.072), lambda P: np.abs(P[:, 0] - 0.54) - 0.035))
    plume = bump(
        mix(
            0.05,
            *[
                egg((0, 0.02 + 0.16 * np.sin(t * 1.9), Z + 0.56 + 0.17 * np.sin(t * 2.3) - 0.62 * t * t), (0.075 + 0.03 * np.sin(t * 3), 0.13, 0.12))
                for t in np.linspace(0, 1.0, 7)
            ],
            *[
                egg((0, 0.18 + 0.38 * t, Z + 0.62 - 0.50 * t * t), (0.09 * (1 - 0.35 * t), 0.13, 0.13 - 0.03 * t))
                for t in np.linspace(0, 1.0, 6)
            ],
        ),
        lambda P: 0.010 * np.sin(np.arctan2(P[:, 2] - Z - 0.2, P[:, 1] - 0.1) * 34 + np.abs(P[:, 0]) * 40),
    )
    body = torso(0.335, 0.250, 0.35, 0.86, 0.150)
    tabard = bump(
        both(grow(body, 0.018), lambda P: np.maximum(np.abs(P[:, 0]) - 0.235, 0.33 - P[:, 2])),
        lambda P: 0.004 * noise(P, 9) + folds("z", 0.5, 0.006, 34, 0.12)(P),
    )
    skirt = both(cone((0, -0.02, 0.62), (0, -0.04, 0.24), 0.345, 0.375, 0.86), lambda P: np.maximum(np.maximum(np.abs(P[:, 0]) - 0.235, 0.27 - P[:, 2]), P[:, 2] - 0.56))
    skirt = cut(0.004, grow(skirt, 0.0), cone((0, -0.02, 0.62), (0, -0.04, 0.24), 0.315, 0.345, 0.86))
    tabard = mix(0.015, tabard, skirt)
    # A crown on the chest, in gold.
    fy = lambda x, z: front_of(body, z, x) - 0.022
    crown = mix(
        0.006,
        *[cone((x, fy(x, 0.86), 0.86), (x + 0.045, fy(x + 0.045, 0.86), 0.86), 0.018, 0.018) for x in (-0.09, -0.045, 0, 0.045)],
        *[cone((x, fy(x, 0.87), 0.87), (x * 1.25, fy(x, 0.965), 0.965 - 0.01 * abs(x) * 10), 0.020, 0.008) for x in (-0.08, 0, 0.08)],
        *[ball((x * 1.25, fy(x, 0.97) - 0.004, 0.975 - 0.01 * abs(x) * 10), 0.016) for x in (-0.08, 0, 0.08)],
    )
    mail = bump(both(body, above(0.42)), lambda P: 0.005 * np.sin(P[:, 0] * 120 + P[:, 1] * 120) * np.sin(P[:, 2] * 150))
    strap = belt(body, 0.585, 0.036, 0.036)
    clasp = buckle(grow(body, 0.020), 0.585)
    shoulder = mirror(
        mix(
            0.006,
            *[
                both(
                    egg((0.235 + 0.055 * i, 0, ARM_Z + 0.01 - 0.012 * i), (0.165 - 0.012 * i, 0.185 - 0.012 * i, 0.175 - 0.012 * i)),
                    turn(lambda P, i=i: (0.02 - 0.0 * i) - (P[:, 2] - ARM_Z), (0.235, 0, ARM_Z), "y", 24 + 14 * i),
                )
                for i in range(3)
            ],
        )
    )
    arm = bump(sleeve(0.112, 0.104, 0.104, 0.66, 0), lambda P: 0.004 * np.sin(P[:, 0] * 130) * np.sin((P[:, 1] + P[:, 2]) * 130))
    vambrace = mirror(
        mix(0.01, both(cone((0.50, 0, ARM_Z), (0.74, 0, ARM_Z), 0.128, 0.150), lambda P: np.abs(P[:, 0] - 0.615) - 0.115), ringx((0.72, 0, ARM_Z), 0.142, 0.014), ringx((0.51, 0, ARM_Z), 0.122, 0.011))
    )
    greave = mirror(
        mix(
            0.015,
            both(cone((0.15, 0, 0.36), (0.165, 0, 0.10), 0.158, 0.142), lambda P: np.maximum(P[:, 2] - 0.33, 0.09 - P[:, 2])),
            egg((0.15, -0.10, 0.345), (0.105, 0.085, 0.085)),
            both(ring((0.165, 0, 0.115), 0.140, 0.014), lambda P: P[:, 2] - 0.2),
        )
    )
    boot = bump(shoe(1.05, 0.115), lambda P: 0.007 * np.abs(np.sin(P[:, 1] * 34)) * (P[:, 1] < -0.06))
    steel = flat(STEEL, 0.27, 1)
    worn = paint(steel, (lambda P: 0.35 - noise(P, 6, 4), (0.50, 0.52, 0.56), 0.42, 1, 0.5))
    gold = flat(GOLD, 0.25, 1)
    ringmail = flat((0.32, 0.33, 0.36), 0.42, 0.9)
    return [
        Part("face", head(scowl, nose, False), *HEAD_BOX, skin(scowl), ("head", "chest"), 620, 0.0088, texture=1.2),
        Part("eyes", eyes, *EYE_BOX, gaze((0.08, 0.17, 0.30), 0.085, 0.30), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(0.235, 0.275, 0.285, 1.3), *BROW_BOX, flat((0.20, 0.10, 0.04), 0.7), ("head",), 90, 0.005),
        Part("helm", helm, (-0.65, -0.65, 1.0), (0.65, 0.6, 2.25), worn, ("head",), 800, 0.0085),
        Part("rim", rim, (-0.65, -0.65, 1.2), (0.65, 0.1, 2.1), gold, ("head",), 380, 0.0065, True),
        Part("ridge", ridge, (-0.1, -0.65, 1.65), (0.1, 0.65, 2.3), gold, ("head",), 180, 0.006, True),
        Part("visor", visor, (-0.7, -0.75, 1.5), (0.7, 0.4, 2.45), worn, ("head",), 620, 0.0065),
        Part("hinge", hinges, (-0.65, -0.2, 1.6), (0.65, 0.2, 1.95), gold, ("head",), 100, 0.006, True),
        Part("plume", plume, (-0.2, -0.3, 1.45), (0.2, 0.85, 2.6), flat(SEAT, 0.7, 0, 1), ("head",), 440, 0.0075, texture=0.8),
        Part("mail", mail, (-0.45, -0.45, 0.36), (0.45, 0.42, 1.32), ringmail, TORSO, 420, 0.006, texture=0.8),
        Part("tabard", tabard, (-0.42, -0.5, 0.2), (0.42, 0.5, 1.34), CLOTH, TORSO, 560, 0.0065),
        Part("crown", crown, (-0.2, -0.5, 0.78), (0.2, -0.1, 1.05), gold, ("spine", "chest"), 220, 0.004, True),
        Part("strap", strap, (-0.45, -0.45, 0.5), (0.45, 0.45, 0.68), flat(LEATHER, 0.45), ("spine", "hips"), 180, 0.006, True),
        Part("clasp", clasp, (-0.1, -0.5, 0.48), (0.1, -0.2, 0.69), gold, ("spine", "hips"), 60, 0.004, True),
        Part("shoulder", shoulder, (-0.55, -0.24, 0.88), (0.55, 0.24, 1.34), worn, ("chest", "upperarm"), 460, 0.007),
        Part("arm", arm, *ARM_BOX, ringmail, ARM, 260, 0.006, texture=0.7),
        Part("vambrace", vambrace, *ARM_BOX, worn, ARM, 280, 0.0065),
        Part("hand", hand(1.05), *HAND_BOX, flat((0.10, 0.09, 0.09), 0.5, 0.3), ARM, 480, 0.006, texture=0.7),
        Part("legs", bump(trousers(0.165, 0.130, 0.20), lambda P: 0.004 * np.sin(P[:, 0] * 120) * np.sin(P[:, 2] * 140)), *LEG_BOX, ringmail, LEG, 280, 0.0065, texture=0.7),
        Part("greave", greave, *LEG_BOX, worn, LEG, 340, 0.0065),
        Part("boot", boot, *FOOT_BOX, worn, FOOT, 340, 0.006),
        Part("sole", sole(1.05), *FOOT_BOX, flat(LEATHER, 0.6), ("foot", "toes"), 150, 0.006, True),
    ]


def bear():
    """Big, brown and polite: a bow tie, a waistcoat that does not quite close."""
    fur = lambda amp=0.010: lambda P: amp * np.abs(noise(P * V(1, 1, 0.45), 26, 2)) + amp * 0.7 * noise(P * V(1, 1, 0.5), 60, 8)
    brown, pale = (0.27, 0.115, 0.045), (0.62, 0.38, 0.20)
    muzzle = mix(0.04, egg((0, -0.44, Z - 0.13), (0.215, 0.165, 0.155)), egg((0, -0.36, Z - 0.22), (0.17, 0.16, 0.10)))
    mouth = mix(
        0.004,
        both(turn(ring((0.062, -0.575, Z - 0.155), 0.064, 0.013), (0.062, -0.575, Z - 0.155), "x", 90), below(Z - 0.150)),
        both(turn(ring((-0.062, -0.575, Z - 0.155), 0.064, 0.013), (-0.062, -0.575, Z - 0.155), "x", 90), below(Z - 0.150)),
        cone((0, -0.60, Z - 0.09), (0, -0.60, Z - 0.16), 0.010, 0.010),
    )
    big = grow(skull, 0.035)
    round_ear = mirror(egg((0.36, 0.03, Z + 0.40), (0.165, 0.085, 0.165)))
    ear_dish = mirror(egg((0.37, -0.07, Z + 0.40), (0.105, 0.055, 0.105)))
    thick_neck = cone((0, 0.03, 1.12), (0, 0.02, 1.42), 0.25, 0.27)
    crown_tuft = mix(0.02, *[cone((x, -0.04, Z + 0.46), (x * 2.2, -0.12, Z + 0.575), 0.045, 0.012) for x in (-0.05, 0.02, 0.075)])
    head_shape = bump(
        cut(0.03, cut(0.014, mix(0.05, cut(0.05, big, mirror(egg((0.17, -0.50, Z + 0.055), (0.115, 0.10, 0.135)))), muzzle, round_ear, thick_neck, crown_tuft), mouth), ear_dish),
        lambda P: fur()(P) * np.clip(muzzle(P) / 0.05, 0.25, 1),
    )
    bear_nose = mix(0.02, egg((0, -0.605, Z - 0.045), (0.088, 0.055, 0.055)), egg((0, -0.60, Z - 0.08), (0.045, 0.045, 0.04)))
    face = paint(
        flat(brown, 0.85),
        (grow(muzzle, 0.012), pale, 0.85, 0, 0.05),
        (grow(ear_dish, 0.02), pale, 0.85, 0, 0.04),
        (mouth, (0.05, 0.02, 0.015), 0.7, 0, 0.015),
    )
    trunk = mix(
        0.12,
        torso(0.44, 0.32, 0.42, 0.92, 0.19),
        egg((0, -0.09, 0.70), (0.485, 0.43, 0.36)),
        egg((0, 0.02, 0.46), (0.42, 0.36, 0.17)),
    )
    belly = paint(flat(brown, 0.88), (egg((0, -0.50, 0.72), (0.30, 0.30, 0.36)), pale, 0.88, 0, 0.10))
    open_front = lambda P: 0.055 + 0.60 * np.maximum(0, 0.86 - P[:, 2]) - np.abs(P[:, 0])
    vest = both(
        both(grow(trunk, 0.030), lambda P: np.maximum(P[:, 2] - 1.24, 0.56 - 0.05 * np.abs(P[:, 0]) - P[:, 2])),
        lambda P: np.maximum(open_front(P) * (P[:, 1] < 0) - 9 * (P[:, 1] >= 0), np.abs(P[:, 0]) - 0.52),
    )
    vest = cut(0.02, vest, mirror(ringx((0.42, 0, ARM_Z), 0, 0.225)))
    vest = bump(vest, lambda P: 0.0035 * np.sin(P[:, 0] * 150) * np.sin(P[:, 2] * 150) + 0.003 * noise(P, 8))
    hem = both(both(grow(trunk, 0.040), lambda P: np.maximum(P[:, 2] - 1.23, 0.565 - 0.05 * np.abs(P[:, 0]) - P[:, 2])), lambda P: np.where(P[:, 1] < 0, np.abs(open_front(P) + 0.020) - 0.017, 1))
    vest_buttons = mirror(mix(0.002, *[button(grow(trunk, 0.034), 0.100 + 0.60 * max(0, 0.86 - z), z, 0.030) for z in (0.72, 0.84, 0.96)]))
    ty = -0.33
    tie = mix(
        0.012,
        egg((0, ty - 0.03, 1.205), (0.052, 0.045, 0.052)),
        mirror(bump(cone((0.05, ty - 0.01, 1.205), (0.175, ty + 0.01, 1.205), 0.030, 0.092, 0.55), lambda P: 0.006 * np.sin(P[:, 2] * 70))),
    )
    arm = mirror(bump(mix(0.06, cone((0.22, 0, ARM_Z), (0.46, 0.01, ARM_Z), 0.185, 0.160), cone((0.46, 0.01, ARM_Z), (0.72, 0, ARM_Z), 0.160, 0.145)), fur()))
    paw = mirror(
        bump(
            mix(
                0.035,
                egg((0.80, 0, ARM_Z), (0.135, 0.135, 0.105)),
                *[cone((0.86, y, ARM_Z), (0.925, y * 1.15, ARM_Z - 0.01), 0.050, 0.046) for y in (-0.075, 0, 0.075)],
                cone((0.78, -0.09, ARM_Z), (0.83, -0.165, ARM_Z - 0.01), 0.048, 0.044),
            ),
            fur(0.006),
        )
    )
    claws = mirror(mix(0.002, *[cone((0.955, y * 1.15, ARM_Z), (1.005, y * 1.2, ARM_Z - 0.025), 0.020, 0.006) for y in (-0.075, 0, 0.075)]))
    legs = mirror(bump(both(mix(0.05, cone((0.17, 0, 0.42), (0.185, 0, 0.12), 0.205, 0.175)), lambda P: 0.07 - P[:, 2]), fur()))
    foot = mirror(
        bump(
            both(mix(0.05, egg((0.195, -0.12, 0.085), (0.155, 0.215, 0.115)), *[ball((0.195 + dx, -0.30, 0.075), 0.056) for dx in (-0.085, 0, 0.085)]), lambda P: 0.004 - P[:, 2]),
            fur(0.006),
        )
    )
    toes = mirror(mix(0.002, *[cone((0.195 + dx, -0.340, 0.07), (0.195 + dx, -0.385, 0.045), 0.020, 0.006) for dx in (-0.085, 0, 0.085)]))
    tail = bump(ball((0, 0.40, 0.56), 0.105), fur())
    dark = flat((0.03, 0.018, 0.014), 0.25)
    coat = flat(brown, 0.88)
    return [
        Part("head", head_shape, (-0.68, -0.72, 1.0), (0.68, 0.62, 2.34), face, ("head", "chest"), 1300, 0.0088, texture=1.25),
        Part("eyes", eyes, *EYE_BOX, gaze((0.17, 0.075, 0.02), 0.115, -0.35), ("head",), 280, 0.0035, texture=2.4),
        Part("nose", bear_nose, (-0.14, -0.72, 1.5), (0.14, -0.5, 1.72), dark, ("head",), 140, 0.004),
        Part("brow", brows(0.318, 0.300, 0.235, 1.2), *BROW_BOX, flat((0.10, 0.04, 0.018), 0.8), ("head",), 90, 0.005),
        Part("trunk", bump(trunk, fur()), (-0.6, -0.62, 0.2), (0.6, 0.56, 1.42), belly, TORSO, 760, 0.0085),
        Part("vest", vest, (-0.6, -0.62, 0.45), (0.6, 0.56, 1.34), CLOTH, TORSO, 620, 0.0068),
        Part("hem", hem, (-0.6, -0.65, 0.45), (0.6, 0.1, 1.34), flat(GOLD, 0.45, 0.6), TORSO, 220, 0.006, True),
        Part("buttons", vest_buttons, (-0.35, -0.65, 0.62), (0.35, -0.2, 1.06), flat(GOLD, 0.25, 1), TORSO, 180, 0.0045, True),
        Part("tie", tie, (-0.32, -0.5, 1.06), (0.32, -0.2, 1.36), flat(SEAT, 0.6, 0, 1), ("chest",), 300, 0.005),
        Part("arm", arm, (-0.95, -0.25, 0.85), (0.95, 0.25, 1.38), coat, ARM, 460, 0.0078, texture=0.8),
        Part("paw", paw, (-1.06, -0.28, 0.93), (1.06, 0.2, 1.28), flat((0.20, 0.08, 0.032), 0.85), ARM, 560, 0.007, texture=0.7),
        Part("claws", claws, (-1.06, -0.15, 1.03), (1.06, 0.15, 1.16), dark, ("hand",), 120, 0.004, True),
        Part("legs", legs, (-0.45, -0.3, 0.02), (0.45, 0.3, 0.68), coat, LEG, 360, 0.0078, texture=0.7),
        Part("foot", foot, (-0.42, -0.44, -0.03), (0.42, 0.2, 0.28), flat((0.20, 0.08, 0.032), 0.85), FOOT, 440, 0.007, texture=0.7),
        Part("toes", toes, (-0.36, -0.44, 0.0), (0.36, -0.26, 0.14), dark, ("toes",), 100, 0.004, True),
        Part("tail", tail, (-0.16, 0.25, 0.42), (0.16, 0.56, 0.7), coat, ("hips",), 80, 0.008, texture=0.6),
    ]


def bellhop():
    """Runs the lift: a red uniform, gold trim and a pillbox hat. Nobody's colour."""
    red, plum, hair_color = (0.62, 0.035, 0.045), (0.35, 0.02, 0.035), (0.13, 0.055, 0.03)
    grin = smile()
    at = (0.05, 0.02, Z + 0.47)
    tilt = lambda f: turn(turn(f, at, "y", 9), at, "x", -6)
    hat = tilt(
        bump(
            mix(0.012, tube(at, 0.325, 0.125, 0.035), tube((at[0], at[1], at[2] + 0.125), 0.30, 0.018, 0.015)),
            lambda P: 0.0022 * noise(P, 26),
        )
    )
    hat_gold = tilt(
        mix(
            0.006,
            ring((at[0], at[1], at[2] - 0.085), 0.33, 0.022),
            ring((at[0], at[1], at[2] + 0.10), 0.318, 0.012),
            ball((at[0], at[1], at[2] + 0.155), 0.035),
        )
    )
    body = torso()
    coat = bump(
        both(body, lambda P: 0.43 + 0.02 * np.sin(np.arctan2(P[:, 0], P[:, 1]) * 5) - P[:, 2]),
        lambda P: folds("z", 0.72, 0.006, 46, 0.09)(P)
        + 0.004 * noise(P, 9)
        - 0.007 * np.exp(-((P[:, 0] / 0.007) ** 2)) * (P[:, 1] < 0)
        - 0.005 * np.exp(-(((np.abs(P[:, 0]) - 0.165 - 0.1 * (P[:, 2] - 0.8)) / 0.006) ** 2)),
    )
    buttons = mix(
        0.002, *[button(body, s * (0.085 + 0.045 * (z - 0.6)), z) for s in (-1, 1) for z in (0.62, 0.74, 0.86, 0.98)]
    )
    collar = ring((0, 0.01, 1.215), 0.165, 0.042, (1, 1, 1.35))
    fringe = lambda a: cone(
        (0.235 + 0.106 * np.sin(a), -0.108 * np.cos(a), 1.19 - 0.03 * np.sin(a)),
        (0.235 + 0.124 * np.sin(a), -0.118 * np.cos(a), 1.12 - 0.035 * np.sin(a)),
        0.013,
        0.015,
    )
    pad = mirror(
        mix(
            0.012,
            turn(egg((0.235, 0, 1.205), (0.115, 0.115, 0.032)), (0.235, 0, 1.205), "y", 16),
            *[fringe(a) for a in np.linspace(0.15, 3.0, 11)],
        )
    )
    stripe = lambda P: np.maximum(np.abs(P[:, 1] - 0.005) - 0.022, 0.22 - np.abs(P[:, 0]))
    gold = flat(GOLD, 0.24, 1)
    rings = mix(0.004, cuff_ring(0.655), cuff_ring(0.726))
    return [
        Part("head", head(grin), *HEAD_BOX, skin(grin), ("head", "chest"), 1200, 0.0085, texture=1.4),
        Part("eyes", eyes, *EYE_BOX, gaze(), ("head",), 280, 0.0035, texture=2.4),
        Part("brow", brows(), *BROW_BOX, flat(hair_color, 0.7), ("head",), 90, 0.005),
        Part("hair", hair(), (-0.6, -0.6, 1.35), (0.6, 0.55, 2.2), flat(hair_color, 0.42), ("head",), 400, 0.0075),
        Part("hat", hat, (-0.36, -0.4, 1.94), (0.46, 0.44, 2.36), flat(red, 0.85), ("head",), 220, 0.0065),
        Part("hatgold", hat_gold, (-0.4, -0.42, 1.94), (0.5, 0.48, 2.40), gold, ("head",), 380, 0.006, True),
        Part("coat", coat, (-0.45, -0.4, 0.38), (0.45, 0.42, 1.3), flat(red, 0.82), TORSO, 560, 0.007),
        Part("buttons", buttons, (-0.2, -0.4, 0.55), (0.2, -0.1, 1.05), gold, ("spine", "chest"), 240, 0.004, True),
        Part("collar", collar, (-0.26, -0.24, 1.12), (0.26, 0.26, 1.31), gold, ("chest",), 140, 0.006, True),
        Part("belt", belt(body, 0.565), (-0.42, -0.36, 0.5), (0.42, 0.36, 0.63), flat(BLACK, 0.3), ("spine", "hips"), 160, 0.006, True),
        Part("buckle", buckle(body, 0.565), (-0.1, -0.42, 0.48), (0.1, -0.2, 0.65), gold, ("spine", "hips"), 60, 0.004, True),
        Part("pad", pad, (-0.42, -0.18, 1.02), (0.42, 0.18, 1.3), flat(GOLD, 0.32, 1), ("chest", "upperarm"), 380, 0.0055, True),
        Part("sleeve", sleeve(), *ARM_BOX, flat(red, 0.82), ARM, 460, 0.006),
        Part("cuff", cuff(), *ARM_BOX, flat(INK, 0.7), ARM, 140, 0.006, True),
        Part("cuffgold", rings, *ARM_BOX, gold, ARM, 260, 0.005, True),
        Part("glove", hand(), *HAND_BOX, flat(WHITE, 0.75), ARM, 540, 0.0055, texture=0.8),
        Part("trousers", trousers(), *LEG_BOX, paint(flat(INK, 0.8), (stripe, GOLD, 0.4, 0.8, 0.006)), LEG, 460, 0.0065),
        Part("shoe", shoe(), *FOOT_BOX, flat(BLACK, 0.09), FOOT, 320, 0.0055),
        Part("sole", sole(), *FOOT_BOX, flat((0.10, 0.06, 0.04), 0.6), ("foot", "toes"), 160, 0.006, True),
    ]


CAST = {f.__name__: f for f in (ninja, kid, chef, knight, bear, bellhop)}
