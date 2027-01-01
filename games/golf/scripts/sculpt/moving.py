"""What moves, on one sheet: the balls, the clubs, the sheep, the ducks, the mill's arms, and the cup, which stands
somewhere else in every match. Not run by itself: build.sh hands it to tooling/clay/sheet.py.
A player's colour goes where the paint says 1 last.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import SEAT, STEEL, WHITE, Part, flat, paint
from props import WOOD, above, around, part


def golfball():
    """Dimpled, its origin in the middle."""
    n = 150
    i = np.arange(n) + 0.5
    phi, theta = np.arccos(1 - 2 * i / n), np.pi * (1 + 5**0.5) * i
    dots = np.stack([np.cos(theta) * np.sin(phi), np.sin(theta) * np.sin(phi), np.cos(phi)], 1).astype(np.float32) * 0.2

    def dimples(P):
        out = np.full(len(P), 9.0, np.float32)
        for a in range(0, len(P), 40000):
            q = P[a : a + 40000]
            out[a : a + 40000] = np.sqrt(((q[:, None, :] - dots[None]) ** 2).sum(-1)).min(1)
        return -0.0055 * np.exp(-((out / 0.0125) ** 2))

    stripe = lambda P: np.abs(P[:, 2]) - 0.030
    return [
        part(
            "ball",
            bump(ball((0, 0, 0), 0.2), dimples),
            (-0.21,) * 3,
            (0.21,) * 3,
            paint(flat(SEAT, 0.28, 0, 1), (stripe, WHITE, 0.28, 0, 0.006)),
            700,
            0.0055,
            texture=1.6,
        )
    ]


def club():
    """A putter, its origin in the hands, the head down along -z and the face to -y."""
    shaft = cone((0, 0, 0.0), (0, 0, -1.02), 0.022, 0.018)
    grip = bump(
        cone((0, 0, 0.16), (0, 0, -0.26), 0.042, 0.032), lambda P: 0.004 * np.sin((P[:, 2] + around(P) * 0.012) * 90)
    )
    head = mix(
        0.012, box((0, 0.02, -1.06), (0.205, 0.062, 0.062), 0.03), cone((0, 0, -0.95), (0, 0, -1.04), 0.028, 0.034)
    )
    line = lambda P: np.maximum(np.abs(P[:, 0]) - 0.012, -1.02 - P[:, 2])
    return [
        part(
            "shaft",
            shaft,
            (-0.03, -0.03, -1.05),
            (0.03, 0.03, 0.0),
            flat(STEEL, 0.22, 1),
            70,
            0.008,
            thin=True,
            texture=0.7,
        ),
        part("grip", grip, (-0.05, -0.05, -0.3), (0.05, 0.05, 0.21), flat(SEAT, 0.6, 0, 1), 140, 0.007, thin=True),
        part(
            "head",
            head,
            (-0.22, -0.06, -1.13),
            (0.22, 0.1, -0.92),
            paint(flat((0.75, 0.76, 0.80), 0.2, 1), (line, (0.7, 0.05, 0.04), 0.4, 0, 0.005)),
            220,
            0.007,
        ),
    ]


def cup():
    """The hole itself: a white liner, dark at the bottom. Its origin is on the grass."""
    f = cut(0.008, tube((0, 0, -0.20), 0.335, 0.215, 0.012), tube((0, 0, -0.05), 0.295, 0.27, 0.02))
    deep = lambda P: np.maximum(np.hypot(P[:, 0], P[:, 1]) - 0.31, P[:, 2] + 0.12)
    return [
        part(
            "liner",
            f,
            (-0.36, -0.36, -0.43),
            (0.36, 0.36, 0.03),
            paint(flat((0.92, 0.91, 0.88), 0.4), (deep, (0.035, 0.035, 0.04), 0.8, 0, 0.16)),
            520,
            0.011,
        )
    ]


def sheep():
    """Walks with its head to -y. The legs are part of it: at this pace a hop looks like walking."""
    curls = lambda P: 0.055 * np.abs(
        np.sin(P[:, 0] * 15 + 2 * noise(P, 3)) * np.sin(P[:, 1] * 15) * np.sin(P[:, 2] * 15 + 1)
    ) + 0.025 * np.abs(noise(P, 16, 2))
    wool = bump(mix(0.12, egg((0, 0.10, 0.62), (0.42, 0.54, 0.38)), ball((0, -0.36, 0.86), 0.21)), curls)
    face = mix(
        0.04,
        egg((0, -0.58, 0.80), (0.155, 0.19, 0.155)),
        egg((0, -0.72, 0.735), (0.115, 0.11, 0.095)),
        mirror(turn(egg((0.23, -0.47, 0.86), (0.13, 0.05, 0.06)), (0.15, -0.47, 0.86), "y", 24)),
    )
    eye = mirror(ball((0.095, -0.725, 0.85), 0.040))
    pupil = mirror(ball((0.092, -0.765, 0.852), 0.024))
    legs = mix(
        0.002,
        *[cone((sx * 0.21, y, 0.42), (sx * 0.21, y, 0.05), 0.072, 0.064) for sx in (-1, 1) for y in (-0.22, 0.40)]
    )
    hoof = lambda P: P[:, 2] - 0.10
    tag = egg((0.33, -0.475, 0.80), (0.012, 0.045, 0.055))
    dark = (0.055, 0.045, 0.05)
    return [
        part(
            "wool", wool, (-0.5, -0.62, 0.2), (0.5, 0.72, 1.14), flat((0.88, 0.85, 0.78), 0.95), 900, 0.014, texture=1.0
        ),
        part("face", face, (-0.42, -0.86, 0.6), (0.42, -0.36, 1.0), flat(dark, 0.7), 420, 0.010),
        part(
            "eyes",
            eye,
            (-0.15, -0.78, 0.79),
            (0.15, -0.67, 0.9),
            paint(flat(WHITE, 0.15), (pupil, (0.01, 0.01, 0.012), 0.1, 0, 0.005)),
            100,
            0.006,
            thin=True,
            texture=1.6,
        ),
        part(
            "legs",
            legs,
            (-0.3, -0.32, 0),
            (0.3, 0.5, 0.45),
            paint(flat(dark, 0.7), (hoof, (0.02, 0.018, 0.018), 0.4, 0, 0.01)),
            260,
            0.012,
            thin=True,
            texture=0.6,
        ),
    ]


def duck():
    """Swims to -y, its origin on the water."""
    body = mix(0.08, egg((0, 0.04, 0.12), (0.23, 0.36, 0.19)), cone((0, 0.28, 0.16), (0, 0.46, 0.32), 0.10, 0.03))
    head = mix(0.05, ball((0, -0.24, 0.46), 0.150), cone((0, -0.20, 0.20), (0, -0.23, 0.40), 0.12, 0.10))
    wing = mirror(
        mix(
            0.03,
            egg((0.20, 0.06, 0.18), (0.055, 0.23, 0.115)),
            cone((0.19, 0.18, 0.20), (0.15, 0.38, 0.27), 0.045, 0.02),
        )
    )
    beak = mix(0.012, egg((0, -0.42, 0.43), (0.075, 0.10, 0.028)), egg((0, -0.40, 0.405), (0.055, 0.075, 0.02)))
    eye = mirror(ball((0.085, -0.345, 0.505), 0.030))
    pupil = mirror(ball((0.090, -0.368, 0.508), 0.020))
    neckband = lambda P: np.maximum(np.abs(P[:, 2] - 0.315) - 0.020, P[:, 1] + 0.05)
    drake = paint(
        flat((0.62, 0.56, 0.48), 0.6),
        (lambda P: 0.325 - P[:, 2] + 9 * (P[:, 1] > -0.02), (0.01, 0.19, 0.09), 0.25, 0, 0.01),
        (neckband, WHITE, 0.6, 0, 0.01),
        (lambda P: np.maximum(P[:, 1] + 0.10, P[:, 2] - 0.30), (0.26, 0.11, 0.05), 0.6, 0, 0.03),
    )
    return [
        part("body", mix(0.03, body, head, wing), (-0.28, -0.42, -0.1), (0.28, 0.5, 0.64), drake, 620, 0.0095),
        part("beak", beak, (-0.1, -0.54, 0.37), (0.1, -0.3, 0.48), flat((0.92, 0.50, 0.03), 0.35), 110, 0.007),
        part(
            "eyes",
            eye,
            (-0.13, -0.39, 0.46),
            (0.13, -0.3, 0.55),
            paint(flat(WHITE, 0.12), (pupil, (0.01, 0.01, 0.012), 0.1, 0, 0.004)),
            80,
            0.005,
            thin=True,
            texture=1.5,
        ),
    ]


def arm():
    """One arm of the mill at ground level: from the middle along +x, 2.25 long."""
    beam = box((1.16, 0, 0.20), (1.02, 0.085, 0.085), 0.02)
    paddle = bump(
        box((1.38, 0, 0.24), (0.84, 0.115, 0.175), 0.02),
        lambda P: -0.012 * np.exp(-((((P[:, 0] * 6) % 1 - 0.5) / 0.05) ** 2)),
    )
    tip = ball((2.20, 0, 0.24), 0.155)
    bands = lambda P: np.abs((P[:, 0] / 0.56) % 1 - 0.5) * 0.56 - 0.14
    return [
        part("beam", beam, (0.1, -0.1, 0.1), (2.2, 0.1, 0.3), flat(WOOD, 0.7), 60, 0.014, texture=0.6),
        part(
            "paddle",
            paddle,
            (0.5, -0.13, 0.04),
            (2.26, 0.13, 0.43),
            paint(flat((0.86, 0.80, 0.68), 0.55), (bands, (0.72, 0.05, 0.04), 0.5, 0, 0.01)),
            260,
            0.012,
        ),
        part("tip", tip, (2.02, -0.17, 0.07), (2.38, 0.17, 0.41), flat((0.95, 0.60, 0.05), 0.3), 160, 0.012),
    ]


def hub():
    f = mix(0.03, tube((0, 0, 0.20), 0.40, 0.20, 0.04), egg((0, 0, 0.40), (0.30, 0.30, 0.16)))
    knob = mix(0.02, cone((0, 0, 0.5), (0, 0, 0.66), 0.07, 0.05), ball((0, 0, 0.72), 0.10))
    bolts = mix(
        0.001, *[ball((0.335 * np.cos(a), 0.335 * np.sin(a), 0.40), 0.032) for a in np.arange(8) * np.pi / 4 + 0.39]
    )
    return [
        part("hub", f, (-0.42, -0.42, 0), (0.42, 0.42, 0.58), flat((0.10, 0.20, 0.36), 0.45), 340, 0.013),
        part(
            "knob",
            mix(0.001, knob, bolts),
            (-0.38, -0.38, 0.35),
            (0.38, 0.38, 0.84),
            flat((0.90, 0.60, 0.22), 0.3, 1),
            340,
            0.010,
            thin=True,
        ),
    ]


CAST = {f.__name__: f for f in (golfball, club, cup, sheep, duck, arm, hub)}
