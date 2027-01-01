"""Stitched Up: what gets sewn on to, and what lies about in the barn. Bodies stand on z = 0 and look to -y; eyes are the
game's. Patches of cloth mark where they have been mended."""

import numpy as np
from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import flat, paint
from parts import (
    BLACK,
    BLUE,
    CREAM,
    DARK,
    GOLD,
    GREEN,
    IRON,
    ORANGE,
    RED,
    STEEL,
    TEAL,
    WHITE,
    WOOD,
    YELLOW,
    above,
    around,
    below,
    bent,
    fluffy,
    grainy,
    mottled,
    part,
    radius,
)

MOUTH = (0.16, 0.012, 0.02)


def cloth(c, d, f=34, lines=0.5):
    """Checked cotton."""

    def p(P):
        n = len(P)
        u, v = (P[:, 0] + P[:, 1] * 0.5) * f, (P[:, 2] + P[:, 1] * 0.5) * f
        k = ((np.sin(u) > 0).astype(np.float32) + (np.sin(v) > 0)) * lines
        return V(*c) + (V(*d) - V(*c)) * k[:, None], np.full(n, 0.9), np.zeros(n), np.zeros(n)

    return p


def patch(body, at, r, out=0.014, square=0.0):
    """A bit of cloth lying on a shape around `at`, and the stitches along its edge."""
    at = V(*at)
    n = np.zeros(3)
    e = 0.02
    f0 = body(at[None])[0]
    for i in range(3):
        q = at.copy()
        q[i] += e
        n[i] = (body(q[None])[0] - f0) / e
    n /= np.linalg.norm(n)
    at = at - n * f0
    up = np.array((0, 0, 1.0)) if abs(n[2]) < 0.9 else np.array((0, 1.0, 0))
    u = np.cross(up, n)
    u /= np.linalg.norm(u)
    w = np.cross(n, u)

    def flat_(P):
        q = P - at
        x, y = q @ u.astype(np.float32), q @ w.astype(np.float32)
        if square:
            return np.maximum(np.abs(x), np.abs(y) * 0.95) + 0.12 * np.hypot(x, y) - r, x, y
        return np.hypot(x, y) - r, x, y

    sheet = lambda P: np.maximum(
        np.maximum(np.abs(body(P)) - out, flat_(P)[0]), np.linalg.norm(P - at, axis=1) - r * 1.7
    )

    def thread(P):
        d, x, y = flat_(P)
        a = np.arctan2(y, x)
        k = (a * 14 / 6.283) % 1 - 0.5
        return np.maximum(
            np.maximum(np.hypot(np.abs(k) * 6.283 / 14 * r - 0.0, np.abs(body(P)) - out) - 0.0125, np.abs(d) - 0.030),
            np.linalg.norm(P - at, axis=1) - r * 1.7,
        )

    return sheet, thread


def tub():
    """A bathtub with a good soak in it."""

    def wall(P, out=0.0):
        z = np.clip(P[:, 2], 0, 1)
        g = 0.72 + 0.28 * np.clip(z / 0.8, 0, 1) ** 0.6
        q = np.hypot(np.maximum(np.abs(P[:, 0]) - 0.30 * g, 0) / 1.0, P[:, 1] * 0.98)
        return q - 0.52 * g - out

    hull = lambda P: np.maximum(wall(P) * 0.9, np.abs(P[:, 2] - 0.43) - 0.37)
    hull = mix(0.05, hull, lambda P: np.maximum(wall(P, -0.13) * 0.8, np.abs(P[:, 2] - 0.09) - 0.06))
    hull = mix(0.03, hull, lambda P: np.hypot(wall(P, 0.02), P[:, 2] - 0.80) - 0.060)
    hole = lambda P: np.maximum(wall(P, -0.07), 0.45 - P[:, 2])
    mouth = mix(
        0.03,
        bent(
            0.02,
            (-0.30, -0.475, 0.36, 0.045),
            (-0.15, -0.465, 0.27, 0.085),
            (0, -0.46, 0.245, 0.100),
            (0.15, -0.465, 0.27, 0.085),
            (0.30, -0.475, 0.36, 0.045),
        ),
    )
    shell = cut(0.03, cut(0.02, hull, hole), mouth)
    enamel = paint(
        flat((0.035, 0.36, 0.40), 0.14),
        (lambda P: 0.705 - P[:, 2] + 0.0 * P[:, 0], WHITE, 0.12, 0, 0.012),
        (lambda P: np.abs(P[:, 2] - 0.665) - 0.008, GOLD, 0.3, 0.6, 0.006),
        (grow(hole, 0.012), WHITE, 0.15, 0, 0.01),
        (grow(mouth, 0.004), MOUTH, 0.5, 0, 0.012),
    )
    teeth = mix(
        0.002,
        box((-0.095, -0.470, 0.335), (0.050, 0.030, 0.046), 0.014),
        box((0.105, -0.470, 0.335), (0.044, 0.030, 0.036), 0.014),
        box((0.0, -0.440, 0.165), (0.038, 0.028, 0.030), 0.012),
    )
    tongue = egg((0.03, -0.425, 0.195), (0.13, 0.060, 0.050))
    rng = np.random.default_rng(8)
    suds = []
    for i in range(54):
        a = rng.random() * 6.283
        r = np.sqrt(rng.random())
        x, y = np.cos(a) * r * 0.62, np.sin(a) * r * 0.36
        s = 0.07 + rng.random() * 0.07
        suds.append(ball((x, y, 0.80 + (1 - r) * 0.10 + rng.random() * 0.03), s))
    suds += [
        ball((0.50, -0.50, 0.77), 0.07),
        ball((0.57, -0.52, 0.69), 0.055),
        ball((0.52, -0.545, 0.62), 0.04),
        ball((-0.62, -0.40, 0.80), 0.065),
    ]
    foam = mix(0.022, *suds)
    duck = mix(
        0.03,
        egg((0, 0.22, 1.04), (0.15, 0.17, 0.11)),
        ball((0, 0.13, 1.19), 0.105),
        cone((0, 0.34, 1.08), (0, 0.42, 1.16), 0.06, 0.02),
    )
    bill = mix(0.01, egg((0, 0.02, 1.175), (0.058, 0.060, 0.022)))
    specks = mirror(ball((0.045, 0.045, 1.225), 0.020))
    pipe = mix(
        0.02,
        bent(
            0.03,
            (-0.76, 0.06, 0.60, 0.040),
            (-0.80, 0.06, 0.95, 0.040),
            (-0.74, 0.03, 1.07, 0.040),
            (-0.62, 0.0, 1.06, 0.040),
            (-0.58, -0.01, 0.98, 0.044),
        ),
        cone((-0.80, -0.06, 0.93), (-0.80, 0.18, 0.93), 0.030, 0.030),
        *[bent(0.005, (-0.80, 0.06 + s * 0.16, 0.93, 0.045), (-0.80, 0.06 + s * 0.16, 1.02, 0.028)) for s in (-1, 1)],
        *[
            cone((-0.80 + x, 0.06 + s * 0.16 + y, 1.03), (-0.80 - x, 0.06 + s * 0.16 - y, 1.03), 0.024, 0.024)
            for s in (-1, 1)
            for x, y in ((0.07, 0), (0, 0.07))
        ],
    )
    feet = mirror(
        mix(
            0.02,
            *[
                bent(0.02, (0.40, s * 0.26, 0.10, 0.070), (0.47, s * 0.34, 0.02, 0.060), (0.50, s * 0.40, 0.0, 0.050))
                for s in (-1, 1)
            ],
        )
    )
    sheet, thread = patch(hull, (0.50, -0.45, 0.42), 0.125, square=1)
    sheet2, thread2 = patch(hull, (-0.52, -0.42, 0.50), 0.085)
    return [
        part("shell", shell, (-0.92, -0.64, 0.0), (0.92, 0.64, 0.90), enamel, 2400, 0.0105),
        part("teeth", teeth, (-0.16, -0.52, 0.12), (0.16, -0.39, 0.40), flat(WHITE, 0.15), 200, 0.006, thin=True),
        part(
            "tongue",
            tongue,
            (-0.13, -0.50, 0.13),
            (0.18, -0.35, 0.27),
            flat((0.80, 0.10, 0.14), 0.35),
            90,
            0.007,
            thin=True,
        ),
        part(
            "foam",
            foam,
            (-0.80, -0.62, 0.56),
            (0.80, 0.52, 1.02),
            lambda P: flat((0.93, 0.95, 0.97), 0.55)(P),
            1700,
            0.0095,
            texture=0.6,
        ),
        part(
            "duck",
            duck,
            (-0.17, 0.0, 0.93),
            (0.17, 0.46, 1.32),
            paint(flat((0.98, 0.62, 0.03), 0.2), (specks, BLACK, 0.1, 0, 0.006)),
            420,
            0.007,
        ),
        part("bill", bill, (-0.07, -0.06, 1.14), (0.07, 0.09, 1.21), flat(ORANGE, 0.3), 90, 0.0055),
        part("taps", pipe, (-0.90, -0.20, 0.55), (-0.52, 0.32, 1.13), flat(GOLD, 0.2, 0.9), 760, 0.0075, thin=True),
        part(
            "feet",
            both(feet, above(-0.03)),
            (-0.58, -0.47, -0.04),
            (0.58, 0.47, 0.20),
            flat(GOLD, 0.25, 0.9),
            320,
            0.008,
            thin=True,
        ),
        part(
            "patch",
            mix(0.002, sheet, sheet2),
            (-0.72, -0.64, 0.25),
            (0.72, -0.20, 0.62),
            lambda P: tuple(
                np.where((P[:, 0] > 0).reshape(-1, *([1] * (a.ndim - 1))), a, b)
                for a, b in zip(cloth(RED, (0.95, 0.72, 0.55))(P), cloth(YELLOW, (0.98, 0.80, 0.40), 50)(P))
            ),
            420,
            0.007,
        ),
        part(
            "thread",
            mix(0.001, thread, thread2),
            (-0.74, -0.66, 0.23),
            (0.74, -0.20, 0.64),
            flat((0.93, 0.88, 0.76), 0.8),
            520,
            0.0055,
            thin=True,
        ),
    ]


def chair():
    """An armchair that has swallowed a good many coins."""
    velvet, deep, piping = (0.50, 0.035, 0.16), (0.30, 0.015, 0.10), (0.95, 0.60, 0.16)
    base = box((0, 0.02, 0.27), (0.62, 0.50, 0.215), 0.10)
    back = mix(
        0.10,
        box((0, 0.34, 0.86), (0.52, 0.17, 0.52), 0.16),
        egg((0, 0.34, 1.24), (0.50, 0.20, 0.22)),
        mirror(egg((0.47, 0.28, 1.05), (0.13, 0.20, 0.30))),
    )
    arms = mirror(
        mix(
            0.05,
            box((0.66, -0.03, 0.42), (0.135, 0.47, 0.36), 0.12),
            turn(tube((0.68, -0.03, 0.74), 0.170, 0.50, 0.05), (0.68, -0.03, 0.74), "x", 90),
        )
    )
    scroll = mirror(
        turn(
            mix(0.002, ring((0.68, -0.545, 0.74), 0.105, 0.014), ball((0.68, -0.545, 0.74), 0.035)),
            (0.68, -0.545, 0.74),
            "x",
            90,
        )
    )
    buttons = [(x, z) for z, row in ((1.24, (-0.24, 0, 0.24)), (0.80, (-0.24, 0.24))) for x in row]
    tuck = lambda P: sum(
        -0.045 * np.exp(-((P[:, 0] - x) ** 2 + (P[:, 2] - z) ** 2) / 0.0035) * (P[:, 1] < 0.34) for x, z in buttons
    )
    tufts = bump(back, lambda P: tuck(P) + 0.004 * noise(P, 7))
    cushion = bump(
        box((0, -0.10, 0.58), (0.505, 0.47, 0.115), 0.10),
        lambda P: 0.02 * np.exp(-(P[:, 0] ** 2 + (P[:, 1] + 0.1) ** 2) / 0.1) + 0.006 * noise(P, 6),
    )
    lip = lambda P: np.maximum(np.abs(cushion(P)) - 0.016, np.abs(P[:, 2] - 0.58) - 0.014)
    mouth = bent(
        0.02,
        (-0.33, -0.48, 0.43, 0.04),
        (-0.17, -0.50, 0.385, 0.072),
        (0, -0.50, 0.375, 0.08),
        (0.17, -0.50, 0.385, 0.072),
        (0.33, -0.48, 0.43, 0.04),
    )
    frame = cut(0.03, mix(0.03, base, arms), mouth)
    teeth = mix(
        0.002,
        *[
            box((x, -0.465, 0.435), (0.036, 0.028, h), 0.013)
            for x, h in ((-0.20, 0.030), (-0.11, 0.040), (0.09, 0.040), (0.18, 0.032))
        ],
    )
    tongue = bump(
        mix(
            0.03,
            cone((0.02, -0.40, 0.355), (0.02, -0.53, 0.345), 0.095, 0.095, 1),
            cone((0.02, -0.53, 0.345), (0.03, -0.575, 0.235), 0.095, 0.085, 0.45),
        ),
        lambda P: -0.010 * np.exp(-((P[:, 0] - 0.02) ** 2) / 1.2e-4),
    )
    btn = mix(0.001, *[egg((x, 0.155 + (0.02 if z > 1 else 0), z), (0.034, 0.024, 0.034)) for x, z in buttons])
    fringe = lambda P: np.maximum(
        np.maximum(
            np.abs(box((0, 0.0, 0.10), (0.79, 0.53, 0.3), 0.10)(P) - 0.0)
            - 0.022
            - 0.010 * np.sin(np.where(np.abs(P[:, 1]) > 0.50, P[:, 0], P[:, 1]) * 60),
            np.abs(P[:, 2] - 0.075) - 0.065,
        ),
        -9,
    )
    coat = lambda P: (lambda c, r, m, s: (c * (0.85 + 0.22 * noise(P, 5) + 0.10 * noise(P, 30))[:, None], r, m, s))(
        *paint(flat(velvet, 0.75), (grow(mouth, 0.004), MOUTH, 0.5, 0, 0.012))(P)
    )
    sheet, thread = patch(arms, (0.72, -0.52, 0.42), 0.095, square=1)
    sheet2, thread2 = patch(back, (-0.30, 0.16, 1.28), 0.10)
    doily = lambda P: np.maximum(
        np.abs(back(P)) - 0.014,
        np.maximum(1.27 + 0.022 * np.cos(P[:, 0] * 46) - P[:, 2], np.abs(P[:, 0] - 0.06) - 0.22),
    )
    return [
        part("frame", frame, (-0.90, -0.60, 0.04), (0.90, 0.56, 0.95), coat, 1900, 0.0105),
        part("back", tufts, (-0.66, 0.08, 0.36), (0.66, 0.60, 1.50), coat, 1400, 0.0105),
        part(
            "cushion",
            cushion,
            (-0.53, -0.60, 0.45),
            (0.53, 0.40, 0.72),
            lambda P: (lambda c, r, m, s: (c * (0.9 + 0.2 * noise(P, 6))[:, None], r, m, s))(
                *flat((0.90, 0.40, 0.10), 0.8)(P)
            ),
            620,
            0.009,
        ),
        part(
            "piping",
            mix(0.002, lip, scroll),
            (-0.86, -0.62, 0.55),
            (0.86, 0.42, 0.90),
            flat((0.95, 0.72, 0.36), 0.6),
            620,
            0.0075,
            thin=True,
        ),
        part("button", btn, (-0.30, 0.10, 0.74), (0.30, 0.22, 1.30), flat(GOLD, 0.3, 0.7), 260, 0.006, thin=True),
        part("teeth", teeth, (-0.25, -0.51, 0.38), (0.23, -0.42, 0.49), flat(WHITE, 0.2), 200, 0.006, thin=True),
        part("tongue", tongue, (-0.10, -0.64, 0.13), (0.14, -0.29, 0.46), flat((0.86, 0.12, 0.18), 0.35), 260, 0.0075),
        part("fringe", fringe, (-0.84, -0.58, -0.01), (0.84, 0.58, 0.15), flat(piping, 0.8), 900, 0.0085, texture=0.6),
        part("doily", doily, (-0.20, 0.08, 1.22), (0.32, 0.60, 1.50), flat((0.92, 0.90, 0.84), 0.9), 260, 0.0075),
        part(
            "patch",
            mix(0.002, sheet, sheet2),
            (-0.46, -0.66, 0.26),
            (0.90, 0.30, 1.42),
            lambda P: tuple(
                np.where((P[:, 0] > 0).reshape(-1, *([1] * (a.ndim - 1))), a, b)
                for a, b in zip(cloth(TEAL, (0.60, 0.80, 0.72), 50)(P), cloth(GREEN, (0.60, 0.72, 0.25), 50)(P))
            ),
            360,
            0.0075,
        ),
        part(
            "thread",
            mix(0.001, thread, thread2),
            (-0.48, -0.68, 0.24),
            (0.92, 0.32, 1.44),
            flat((0.93, 0.88, 0.76), 0.8),
            520,
            0.006,
            thin=True,
        ),
    ]


def pumpkin():
    """First prize, 1987."""
    a = around
    rib = lambda P: np.abs(np.sin(a(P) * 5 + 1.5708))
    hull = mix(0.02, egg((0, 0, 0.56), (0.74, 0.68, 0.52)))
    top = egg((0, 0, 1.10), (0.27, 0.27, 0.15))
    hull = bump(
        cut(0.10, hull, top),
        lambda P: 0.050 * (rib(P) ** 0.5 - 0.7) * np.clip(radius(P) / 0.4, 0, 1) + 0.006 * noise(P, 5),
    )
    hull = both(hull, above(0.055))
    mouth = mix(
        0.008,
        bent(
            0.02,
            (-0.36, -0.555, 0.43, 0.040),
            (-0.20, -0.57, 0.33, 0.085),
            (0, -0.575, 0.30, 0.098),
            (0.20, -0.57, 0.33, 0.085),
            (0.36, -0.555, 0.43, 0.040),
        ),
    )
    fangs = mix(
        0.004,
        box((-0.11, -0.60, 0.405), (0.044, 0.14, 0.044), 0.008),
        box((0.13, -0.60, 0.405), (0.048, 0.14, 0.044), 0.008),
        box((0.01, -0.60, 0.205), (0.050, 0.14, 0.040), 0.008),
    )
    mouth = cut(0.006, mouth, fangs)
    shell = cut(0.018, hull, both(mouth, lambda P: P[:, 1] + 0.40))

    def skin(P):
        k = rib(P)[:, None]
        n = len(P)
        low = np.clip(1 - P[:, 2] / 0.5, 0, 1)[:, None]
        c = V(0.96, 0.27, 0.012) * k + V(0.70, 0.11, 0.006) * (1 - k)
        c = c * (1 + 0.12 * noise(P, 8))[:, None]
        green = np.clip(1 - radius(P) / 0.30 + 0.25 * noise(P, 9), 0, 1)[:, None] * (P[:, 2] > 0.7)[:, None]
        c = c + (V(0.30, 0.34, 0.05) - c) * green * 0.8
        inside = np.clip(0.5 - (grow(mouth, 0.006)(P)) / 0.014, 0, 1)[:, None]
        deep = np.clip((P[:, 1] + 0.57) / 0.05, 0, 1)[:, None]
        c = c + (V(1.0, 0.60, 0.12) * (1 - deep) + V(0.28, 0.02, 0.01) * deep - c) * inside
        return c, 0.38 + 0.2 * inside[:, 0], np.zeros(n), np.zeros(n)

    stalk = bump(
        bent(0.05, (0, 0, 0.90, 0.135), (0.01, 0.02, 1.02, 0.085), (0.06, 0.05, 1.12, 0.080)),
        lambda P: 0.014 * np.sin(a(P) * 6),
    )
    leaf = []
    for t, l in ((2.35, 0.34), (-2.3, 0.30)):
        c, s = np.sin(t), -np.cos(t)
        leaf.append(
            lambda P, c=c, s=s, l=l: np.maximum(
                (
                    np.hypot(
                        (P[:, 0] - c * (0.17 + l * 0.5)) * c + (P[:, 1] - s * (0.17 + l * 0.5)) * s,
                        ((P[:, 1]) * c - (P[:, 0]) * s) * 1.35,
                    )
                    - l * 0.62
                    - 0.045
                    * np.cos(
                        5
                        * np.arctan2(
                            (P[:, 1]) * c - (P[:, 0]) * s,
                            (P[:, 0] - c * (0.17 + l * 0.5)) * c + (P[:, 1] - s * (0.17 + l * 0.5)) * s,
                        )
                    )
                )
                * 0.7,
                np.abs(
                    P[:, 2]
                    - (
                        1.115
                        - 0.50 * np.clip(radius(P) - 0.18, 0, 1) ** 1.4
                        - 0.03 * np.abs(P[:, 1] * c - P[:, 0] * s) * 5
                    )
                )
                * 0.8
                - 0.014,
            )
        )
    leaves = mix(0.01, *leaf)
    curl = []
    for i in range(26):
        u = i / 25
        t = u * 15
        r = 0.05 + 0.03 * np.sin(u * 3)
        curl.append(
            (
                -0.10 - 0.42 * u + np.cos(t) * r,
                0.12 + 0.05 * u + np.sin(t) * r,
                1.05 + 0.14 * np.sin(u * 3.0) + u * 0.04,
                0.019 - 0.008 * u,
            )
        )
    vine = bent(0.006, *curl)
    rosette = mix(
        0.006,
        turn(tube((0, 0, 0), 0.072, 0.016, 0.01), (0, 0, 0), "x", 90),
        turn(ring((0, 0, 0), 0.085, 0.024), (0, 0, 0), "x", 90),
        cone((-0.02, 0.01, -0.06), (-0.06, 0.02, -0.21), 0.030, 0.038, 0.5),
        cone((0.02, 0.01, -0.06), (0.06, 0.02, -0.21), 0.030, 0.038, 0.5),
    )
    place = lambda f: lambda P: turn(f, (0, 0, 0), "z", 42)(P - V(0.47, -0.545, 0.56))
    sheet, thread = patch(hull, (-0.52, -0.46, 0.55), 0.115, out=0.018, square=1)
    return [
        part("shell", shell, (-0.80, -0.74, 0.04), (0.80, 0.74, 1.10), skin, 2600, 0.0105),
        part(
            "stalk",
            stalk,
            (-0.16, -0.16, 0.86),
            (0.18, 0.18, 1.22),
            mottled((0.20, 0.24, 0.06), (0.42, 0.34, 0.12), 10),
            320,
            0.0075,
        ),
        part(
            "leaves",
            leaves,
            (-0.62, -0.20, 0.72),
            (0.62, 0.62, 1.16),
            lambda P: (lambda c, r, m, s: (c * (0.9 + 0.35 * noise(P, 10))[:, None], r, m, s))(
                *flat((0.09, 0.33, 0.05), 0.65)(P)
            ),
            620,
            0.0085,
        ),
        part(
            "vine", vine, (-0.66, 0.02, 0.96), (0.02, 0.28, 1.30), flat((0.16, 0.42, 0.06), 0.5), 620, 0.006, thin=True
        ),
        part(
            "rosette",
            place(rosette),
            (0.34, -0.68, 0.30),
            (0.60, -0.42, 0.70),
            lambda P: paint(
                flat((0.04, 0.16, 0.62), 0.5),
                (
                    place(turn(tube((0, 0, 0), 0.060, 0.05, 0.01), (0, 0, 0), "x", 90)),
                    (0.95, 0.88, 0.62),
                    0.5,
                    0,
                    0.006,
                ),
            )(P),
            420,
            0.0062,
        ),
        part(
            "patch", sheet, (-0.76, -0.72, 0.36), (-0.28, -0.20, 0.76), cloth(BLUE, (0.50, 0.66, 0.92), 50), 260, 0.0075
        ),
        part(
            "thread",
            thread,
            (-0.78, -0.74, 0.34),
            (-0.26, -0.20, 0.78),
            flat((0.93, 0.88, 0.76), 0.8),
            360,
            0.006,
            thin=True,
        ),
    ]


# --- the barn ---


def hen():
    """The public."""
    body = mix(
        0.06,
        egg((0, 0.05, 0.22), (0.175, 0.235, 0.185)),
        cone((0, -0.10, 0.28), (0, -0.155, 0.47), 0.115, 0.078),
        cone((0, 0.20, 0.30), (0, 0.30, 0.44), 0.085, 0.050),
    )
    a = lambda P: np.arctan2(P[:, 0], P[:, 1])
    body = bump(
        both(body, above(0.03)),
        lambda P: 0.010 * np.abs(np.sin(a(P) * 7 + np.floor(P[:, 2] * 14) * 1.57)) * (P[:, 2] < 0.36),
    )
    wing = mirror(bump(egg((0.165, 0.07, 0.24), (0.040, 0.14, 0.095)), lambda P: 0.008 * np.sin(P[:, 1] * 60)))
    comb = both(
        mix(0.01, *[ball((0, y, z), 0.032) for y, z in ((-0.20, 0.545), (-0.155, 0.570), (-0.11, 0.545))]),
        lambda P: np.abs(P[:, 0]) - 0.022,
    )
    wattle = mirror(egg((0.016, -0.215, 0.405), (0.018, 0.02, 0.036)))
    beak = cone((0, -0.215, 0.465), (0, -0.290, 0.445), 0.032, 0.008)
    eye = mirror(ball((0.063, -0.185, 0.490), 0.021))
    return [
        part(
            "hen",
            mix(0.01, body, wing),
            (-0.22, -0.26, 0.0),
            (0.22, 0.36, 0.57),
            flat((0.90, 0.88, 0.83), 0.85, 0, 1),
            560,
            0.007,
        ),
        part(
            "red",
            mix(0.003, comb, wattle),
            (-0.05, -0.26, 0.35),
            (0.05, -0.05, 0.62),
            flat((0.75, 0.02, 0.03), 0.5),
            160,
            0.0055,
        ),
        part(
            "beak",
            beak,
            (-0.05, -0.31, 0.42),
            (0.05, -0.18, 0.51),
            flat((0.98, 0.50, 0.03), 0.4),
            50,
            0.0055,
            thin=True,
        ),
        part("eye", eye, (-0.09, -0.22, 0.45), (0.09, -0.15, 0.52), flat(BLACK, 0.1), 70, 0.005, thin=True),
    ]


def bale():
    """Hay, tied with twine."""
    straw = lambda P: 0.016 * noise(P * V(1, 9, 9), 5) + 0.012 * noise(P * V(2, 16, 12), 6, 3)
    cords = lambda P: np.minimum(np.abs(P[:, 0] - 0.27), np.abs(P[:, 0] + 0.27))
    block = box((0, 0, 0.30), (0.62, 0.34, 0.30), 0.06)
    hay = bump(block, lambda P: straw(P) - 0.030 * np.exp(-((cords(P) / 0.035) ** 2)))
    rope = lambda P: np.hypot(cords(P), block(P) + 0.008) - 0.016

    def dry(P):
        k = np.clip(0.5 + 0.9 * noise(P * V(1, 10, 10), 6), 0, 1)[:, None]
        n = len(P)
        return V(0.90, 0.56, 0.16) * k + V(0.52, 0.27, 0.05) * (1 - k), np.full(n, 0.95), np.zeros(n), np.zeros(n)

    return [
        part("hay", hay, (-0.68, -0.40, -0.02), (0.68, 0.40, 0.66), dry, 420, 0.0095),
        part(
            "rope",
            rope,
            (-0.32, -0.38, -0.02),
            (0.32, 0.38, 0.64),
            flat((0.62, 0.05, 0.04), 0.8),
            260,
            0.0065,
            thin=True,
        ),
    ]


def reel():
    """A reel of thread. In the colour the game gives it."""
    wood = mix(
        0.002,
        tube((0, 0, 0.045), 0.215, 0.045, 0.02),
        tube((0, 0, 0.475), 0.215, 0.045, 0.02),
        tube((0, 0, 0.26), 0.10, 0.2),
    )
    wood = cut(0.005, wood, tube((0, 0, 0.52), 0.045, 0.1))
    wind = bump(tube((0, 0, 0.26), 0.175, 0.17, 0.02), lambda P: 0.006 * np.sin(P[:, 2] * 190 + around(P)))
    return [
        part(
            "wood",
            wood,
            (-0.23, -0.23, 0.0),
            (0.23, 0.23, 0.53),
            grainy((0.78, 0.50, 0.22), (0.58, 0.32, 0.11)),
            420,
            0.007,
        ),
        part("wind", wind, (-0.19, -0.19, 0.08), (0.19, 0.19, 0.44), flat((0.86, 0.86, 0.86), 0.8, 0, 1), 260, 0.0055),
    ]


def scissors():
    """Lying flat."""
    blade = lambda s: turn(
        both(
            mix(
                0.01,
                cone((0, 0, 0.022), (0, -0.52, 0.022), 0.045, 0.006, 1),
                cone((0, 0, 0.022), (0, 0.10, 0.022), 0.045, 0.03),
            ),
            lambda P: np.abs(P[:, 2] - 0.022 - s * 0.006) - 0.012,
        ),
        (0, 0, 0),
        "z",
        s * 14,
    )
    bow = lambda s: turn(
        mix(
            0.02,
            ring((0, 0.30, 0.028), 0.095, 0.026, (0.85, 1.15, 1)),
            cone((0, 0.06, 0.028), (0, 0.19, 0.028), 0.030, 0.026),
        ),
        (0, 0, 0),
        "z",
        -s * 20 if False else s * -20,
    )
    return [
        part(
            "steel",
            mix(0.001, blade(1), blade(-1), tube((0, 0, 0.03), 0.028, 0.020, 0.008)),
            (-0.20, -0.56, 0),
            (0.20, 0.16, 0.06),
            flat(STEEL, 0.2, 0.9),
            320,
            0.0055,
        ),
        part("bows", mix(0.001, bow(1), bow(-1)), (-0.30, 0.0, 0), (0.30, 0.46, 0.07), flat(RED, 0.3), 460, 0.006),
    ]


def cushion():
    """Pins stuck in a tomato."""
    a = around
    toma = bump(
        egg((0, 0, 0.15), (0.24, 0.24, 0.165)),
        lambda P: -0.022 * np.exp(-((((a(P) * 8 / 6.283) % 1 - 0.5) * 0.5 / 0.05) ** 2)),
    )
    star = lambda P: np.maximum(
        np.abs(egg((0, 0, 0.15), (0.24, 0.24, 0.165))(P)) - 0.014, radius(P) - 0.06 - 0.055 * np.cos(a(P) * 5)
    )
    star = both(star, above(0.2))
    rng = np.random.default_rng(2)
    spots = [(np.cos(t) * r, np.sin(t) * r) for t, r in zip(np.arange(9) * 2.4, 0.06 + rng.random(9) * 0.12)]
    stems = mix(0.0005, *[cone((x, y, 0.24), (x * 1.5, y * 1.5, 0.40), 0.006, 0.006) for x, y in spots])
    heads = [ball((x * 1.5, y * 1.5, 0.41), 0.026) for x, y in spots]
    tones = [BLUE, YELLOW, WHITE]
    return [
        part("red", toma, (-0.26, -0.26, 0), (0.26, 0.26, 0.33), flat((0.74, 0.03, 0.03), 0.7), 420, 0.007),
        part("star", star, (-0.14, -0.14, 0.26), (0.14, 0.14, 0.35), flat(GREEN, 0.8), 160, 0.0055, thin=True),
        part("stem", stems, (-0.30, -0.30, 0.22), (0.30, 0.30, 0.42), flat(STEEL, 0.3, 0.9), 180, 0.0045, thin=True),
        *[
            part(
                f"head{i}",
                mix(0.001, *heads[i::3]),
                (-0.32, -0.32, 0.36),
                (0.32, 0.32, 0.45),
                flat(t, 0.2),
                90,
                0.0055,
                thin=True,
            )
            for i, t in enumerate(tones)
        ],
    ]


def lantern():
    """Hangs from the origin."""
    iron = mix(
        0.004,
        ring((0, 0, -0.50), 0.135, 0.020),
        tube((0, 0, -0.545), 0.155, 0.045, 0.02),
        tube((0, 0, -0.20), 0.120, 0.022, 0.01),
        cone((0, 0, -0.19), (0, 0, -0.10), 0.105, 0.045),
        turn(ring((0, 0, -0.065), 0.055, 0.012), (0, 0, -0.065), "x", 90),
        *[
            cone(
                (np.cos(t) * 0.150, np.sin(t) * 0.150, -0.52),
                (np.cos(t) * 0.118, np.sin(t) * 0.118, -0.20),
                0.011,
                0.011,
            )
            for t in np.arange(6) * 1.0472
        ],
    )
    glass = egg((0, 0, -0.36), (0.120, 0.120, 0.155))
    return [
        part("iron", iron, (-0.19, -0.19, -0.60), (0.19, 0.19, 0.01), flat((0.62, 0.06, 0.03), 0.4, 0.3), 620, 0.0065),
        part("glass", glass, (-0.13, -0.13, -0.52), (0.13, 0.13, -0.20), flat((1.0, 0.72, 0.30), 0.2), 200, 0.007),
    ]


def collar():
    """The cloth ruff round every seam, in the colour the game gives it. Radius 1 is 0.2."""
    a = lambda P: np.arctan2(P[:, 0], P[:, 1])
    f = (
        lambda P: np.hypot(radius(P) - 0.165 - 0.030 * np.clip(-P[:, 2] / 0.06 + 0.4, 0, 1), P[:, 2] * 0.85)
        - 0.046
        - 0.010 * np.sin(a(P) * 12)
    )
    return [
        part(
            "ruff",
            lambda P: f(P) * 0.8,
            (-0.26, -0.26, -0.07),
            (0.26, 0.26, 0.07),
            lambda P: (lambda c, r, m, s: (c * (0.82 + 0.18 * np.sin(a(P) * 12))[:, None], r, m, s))(
                *flat((0.88, 0.88, 0.88), 0.85, 0, 1)(P)
            ),
            420,
            0.0055,
        )
    ]


CAST = {f.__name__: f for f in (tub, chair, pumpkin, hen, bale, reel, scissors, cushion, lantern, collar)}
