"""What lies about in the bathroom, on one sheet: every sculpture has its origin on the ground in its middle (the bell:
where it hangs) and looks to -y; one unit is one unit of the game (a climber is about 1.25 tall). Not run by itself:
build.sh hands it to tooling/clay/sheet.py. bathroom.py puts copies of most of them on the ledges and lights them
there; the suds, the wave, the duck and the bell are moved by the game.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import GOLD, STEEL, WHITE, Part, flat, paint

PINK = (0.90, 0.30, 0.42)
MINT = (0.36, 0.76, 0.62)
AQUA = (0.05, 0.46, 0.58)
YELLOW = (0.96, 0.62, 0.03)
CORAL = (0.95, 0.24, 0.15)
WOOD = (0.52, 0.30, 0.14)
NAVY = (0.03, 0.06, 0.16)


def part(name, shape, lo, hi, paint, triangles, voxel=0.02, **more):
    return Part(name, shape, [v - 0.06 for v in lo], [v + 0.06 for v in hi], paint, (), triangles, voxel, **more)


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
around = lambda P: np.arctan2(P[:, 0], -P[:, 1])
radius = lambda P: np.hypot(P[:, 0], P[:, 1])


def froth(seed, wide, deep, high, n, r0, r1):
    """Bubbles heaped up: big ones at the bottom, small ones on top and at the edge."""
    rng = np.random.default_rng(seed)
    balls = []
    for i in range(n):
        a, k = i * 2.4 + rng.random() * 0.5, np.sqrt((i + 0.5) / n)
        up = (1 - k * k) * high * (0.35 + 0.65 * rng.random())
        balls.append(
            (np.cos(a) * k * wide, np.sin(a) * k * deep, up, r1 + (r0 - r1) * (1 - k) * (0.6 + 0.4 * rng.random()))
        )
    c = np.array(balls, np.float32)

    def f(P):
        d = np.linalg.norm(P[:, None, :] - c[None, :, :3], axis=2) - c[None, :, 3]
        # Close together, but every bubble still a bubble.
        k = 0.018
        return -k * np.log(np.exp(-np.clip(d, -0.5, 0.6) / k).sum(1))

    def shine(P):
        d = np.sort(np.abs(np.linalg.norm(P[:, None, :] - c[None, :, :3], axis=2) - c[None, :, 3]), axis=1)
        crease = np.clip(1 - (d[:, 1] - d[:, 0]) / 0.05, 0, 1)[:, None]
        m = len(P)
        return (
            V(0.97, 0.98, 1.0) + (V(0.52, 0.74, 0.90) - V(0.97, 0.98, 1.0)) * crease * 0.75,
            np.full(m, 0.16),
            np.zeros(m),
            np.zeros(m),
        )

    return both(f, above(-0.02)), shine


def suds():
    f, shine = froth(3, 0.40, 0.19, 0.17, 30, 0.135, 0.062)
    return [part("suds", f, (-0.52, -0.32, -0.02), (0.52, 0.32, 0.36), shine, 420, 0.0085)]


def surf():
    """A piece of the wave."""
    f, shine = froth(8, 0.52, 0.42, 0.62, 44, 0.27, 0.12)
    return [part("surf", f, (-0.80, -0.70, -0.02), (0.80, 0.70, 0.95), shine, 560, 0.013)]


def duck():
    """Rubber, and rather large."""
    body = mix(0.10, egg((0, 0.04, 0.30), (0.42, 0.50, 0.31)), cone((0, 0.36, 0.42), (0, 0.56, 0.62), 0.16, 0.05))
    head = mix(0.07, ball((0, -0.16, 0.79), 0.285), cone((0, -0.10, 0.45), (0, -0.14, 0.68), 0.22, 0.20))
    wing = mirror(
        mix(
            0.04,
            egg((0.39, 0.06, 0.36), (0.085, 0.27, 0.165)),
            cone((0.38, 0.22, 0.40), (0.34, 0.40, 0.50), 0.07, 0.03),
        )
    )
    beak = mix(0.02, egg((0, -0.47, 0.765), (0.155, 0.145, 0.045)), egg((0, -0.44, 0.715), (0.115, 0.115, 0.036)))
    eye = mirror(egg((0.135, -0.385, 0.865), (0.052, 0.040, 0.066)))
    pupil = mirror(ball((0.128, -0.428, 0.868), 0.030))
    glint = mirror(ball((0.146, -0.436, 0.890), 0.012))
    seam = lambda P: np.maximum(np.abs(P[:, 0]) - 0.004, 0.3 - P[:, 1])
    belly = both(mix(0.05, body, head, wing), above(0.0))
    return [
        part(
            "body",
            belly,
            (-0.5, -0.5, 0),
            (0.5, 0.64, 1.1),
            paint(flat(YELLOW, 0.24), (seam, (0.80, 0.45, 0.02), 0.3, 0, 0.006)),
            900,
            0.014,
        ),
        part("beak", beak, (-0.18, -0.64, 0.66), (0.18, -0.28, 0.83), flat((0.95, 0.24, 0.02), 0.28), 180, 0.008),
        part(
            "eyes",
            eye,
            (-0.20, -0.44, 0.78),
            (0.20, -0.33, 0.94),
            paint(flat(WHITE, 0.1), (pupil, (0.01, 0.01, 0.014), 0.08, 0, 0.005), (glint, (1, 1, 1), 0.08, 0, 0.004)),
            120,
            0.006,
            thin=True,
            texture=1.5,
        ),
    ]


def bell():
    """Brass, with a bow round its neck and a rope to pull. Hangs from the origin."""
    turned = lambda P, k: np.interp(P[:, 2], [-1.42, -1.36, -1.25, -1.00, -0.70, -0.42, -0.26, -0.18], k)
    outer = lambda P: (radius(P) - turned(P, [0.80, 0.79, 0.68, 0.53, 0.46, 0.42, 0.30, 0.0])) * 0.75
    shell = both(outer, lambda P: np.maximum(-1.42 - P[:, 2], P[:, 2] + 0.17))
    inner = lambda P: (radius(P) - turned(P, [0.73, 0.71, 0.60, 0.46, 0.39, 0.34, 0.0, -0.2])) * 0.75
    rims = lambda P: 0.018 * (np.exp(-(((P[:, 2] + 1.18) / 0.022) ** 2)) + np.exp(-(((P[:, 2] + 0.56) / 0.020) ** 2)))
    crown = mix(
        0.03, tube((0, 0, -0.17), 0.12, 0.05, 0.02), turn(ring((0, 0, -0.06), 0.085, 0.034), (0, 0, -0.06), "x", 90)
    )
    clapper = mix(0.02, ball((0, 0, -1.44), 0.150), cone((0, 0, -0.4), (0, 0, -1.4), 0.035, 0.035))
    rope = bump(
        cone((0, 0, -1.55), (0, 0, -2.25), 0.034, 0.034), lambda P: 0.007 * np.sin(P[:, 2] * 60 + around(P) * 2)
    )
    tassel = bump(
        mix(0.02, ball((0, 0, -2.28), 0.075), cone((0, 0, -2.33), (0, 0, -2.52), 0.055, 0.095)),
        lambda P: 0.008 * np.sin(around(P) * 14) * (P[:, 2] < -2.33),
    )
    bow = mix(
        0.02,
        egg((0, -0.44, -0.40), (0.085, 0.07, 0.08)),
        mirror(
            bump(
                cone((0.08, -0.43, -0.39), (0.34, -0.40, -0.32), 0.045, 0.150, 0.45),
                lambda P: 0.006 * np.sin(P[:, 0] * 45),
            )
        ),
        mirror(cone((0.04, -0.44, -0.45), (0.17, -0.46, -0.78), 0.040, 0.075, 0.35)),
    )
    band = both(grow(lambda P: outer(P), 0.022), lambda P: np.abs(P[:, 2] + 0.40) - 0.050)
    return [
        part(
            "bell",
            mix(0.015, bump(cut(0.01, shell, both(inner, below(-0.3))), rims), crown),
            (-0.84, -0.84, -1.44),
            (0.84, 0.84, 0.08),
            flat((0.95, 0.56, 0.13), 0.20, 1),
            1000,
            0.016,
        ),
        part(
            "clapper",
            clapper,
            (-0.17, -0.17, -1.60),
            (0.17, 0.17, -0.38),
            flat((0.42, 0.22, 0.06), 0.35, 1),
            160,
            0.012,
            thin=True,
            texture=0.6,
        ),
        part(
            "rope",
            mix(0.01, rope, tassel),
            (-0.12, -0.12, -2.58),
            (0.12, 0.12, -1.5),
            flat(CORAL, 0.8),
            260,
            0.0085,
            thin=True,
            texture=0.8,
        ),
        part("bow", mix(0.01, bow, band), (-0.55, -0.62, -0.92), (0.55, 0.55, -0.12), flat(CORAL, 0.55), 520, 0.011),
    ]


def soap():
    bar = box((0, 0, 0.27), (0.78, 0.50, 0.25), 0.17)
    dent = egg((0, 0, 0.56), (0.56, 0.32, 0.075))
    star = lambda P: radius(P) - 0.135 * (1 + 0.42 * np.cos(5 * np.arctan2(P[:, 0], P[:, 1]))) - 0.0
    top = both(star, lambda P: np.abs(P[:, 2] - 0.485) - 0.035)
    return [
        part(
            "bar",
            mix(0.02, bump(cut(0.03, bar, dent), lambda P: 0.004 * noise(P, 6)), top),
            (-0.8, -0.52, 0),
            (0.8, 0.52, 0.56),
            flat(PINK, 0.32),
            560,
            0.016,
        )
    ]


def sponge():
    rng = np.random.default_rng(4)
    pits = rng.random((70, 3)).astype(np.float32) * V(1.7, 1.15, 0.62) - V(0.85, 0.575, 0.0)
    size = 0.035 + 0.06 * rng.random(70).astype(np.float32)
    hole = lambda P: (np.linalg.norm(P[:, None, :] - pits[None], axis=2) - size[None]).min(1)
    body = bump(box((0, 0, 0.33), (0.80, 0.52, 0.31), 0.09), lambda P: 0.010 * noise(P, 14))
    scour = lambda P: P[:, 2] - 0.15 - 0.01 * noise(P, 8)
    return [
        part(
            "body",
            cut(0.02, body, hole),
            (-0.84, -0.56, 0),
            (0.84, 0.56, 0.68),
            paint(
                flat((0.98, 0.72, 0.16), 0.95),
                (hole, (0.72, 0.42, 0.05), 0.95, 0, 0.03),
                (scour, (0.06, 0.36, 0.17), 0.95, 0, 0.012),
            ),
            700,
            0.017,
        )
    ]


def shampoo():
    """Stands on its cap's other end: a tall bottle with a bubble on the label."""
    body = bump(
        box((0, 0, 1.12), (0.52, 0.30, 1.10), 0.24),
        lambda P: -0.05 * np.exp(-(((P[:, 2] - 1.15) / 0.34) ** 2)) * (np.abs(P[:, 0]) > 0.3),
    )
    shoulder = mix(0.12, body, tube((0, 0, 2.22), 0.20, 0.10, 0.04))
    cap = bump(tube((0, 0, 2.52), 0.27, 0.23, 0.05), lambda P: 0.010 * np.sin(around(P) * 22))
    front = lambda P: P[:, 1] + 0.18
    label = lambda P: np.maximum(np.maximum(np.abs(P[:, 0]) - 0.36, np.abs(P[:, 2] - 1.10) - 0.62), front(P))
    disc = lambda x, z, r: lambda P: np.maximum(np.hypot(P[:, 0] - x, P[:, 2] - z) - r, front(P))
    line = lambda P: np.maximum(
        np.maximum(np.abs(P[:, 0]) - 0.24, np.minimum(np.abs(P[:, 2] - 0.72), np.abs(P[:, 2] - 0.62)) - 0.020), front(P)
    )
    return [
        part(
            "body",
            shoulder,
            (-0.55, -0.34, 0),
            (0.55, 0.34, 2.34),
            paint(
                flat((0.42, 0.18, 0.62), 0.22),
                (label, (0.95, 0.90, 0.80), 0.5, 0, 0.008),
                (disc(-0.05, 1.28, 0.21), (0.95, 0.36, 0.52), 0.45, 0, 0.008),
                (disc(0.17, 1.50, 0.095), (0.98, 0.66, 0.16), 0.45, 0, 0.008),
                (disc(0.18, 1.06, 0.07), (0.30, 0.70, 0.72), 0.45, 0, 0.008),
                (line, (0.42, 0.18, 0.62), 0.5, 0, 0.006),
            ),
            620,
            0.022,
        ),
        part("cap", cap, (-0.3, -0.3, 2.28), (0.3, 0.3, 2.77), flat((0.98, 0.72, 0.20), 0.3), 240, 0.014),
    ]


def pump():
    """Hand soap with a pump."""
    body = mix(0.10, tube((0, 0, 0.88), 0.50, 0.87, 0.16), tube((0, 0, 1.78), 0.20, 0.14, 0.04))
    collar = bump(tube((0, 0, 1.98), 0.21, 0.09, 0.03), lambda P: 0.008 * np.sin(around(P) * 24))
    nozzle = mix(
        0.04,
        cone((0, 0, 2.05), (0, 0, 2.38), 0.055, 0.055),
        egg((0, -0.03, 2.42), (0.19, 0.21, 0.075)),
        cone((0, -0.10, 2.43), (0, -0.52, 2.38), 0.065, 0.045),
        cone((0, -0.52, 2.38), (0, -0.55, 2.28), 0.045, 0.036),
    )
    label = lambda P: np.maximum(np.abs(P[:, 2] - 0.88) - 0.46, np.abs(around(P)) - 1.0)
    wave = lambda P: np.maximum(np.abs(P[:, 2] - 0.80 - 0.07 * np.sin(around(P) * 9)) - 0.035, np.abs(around(P)) - 0.85)
    drop = lambda P: np.maximum(
        np.linalg.norm(
            np.stack([around(P) * 0.5, (P[:, 2] - 1.12) * (0.8 + 0.9 * np.clip(P[:, 2] - 1.12, 0, 1) * 0)], 1), axis=1
        )
        - 0.13,
        np.abs(around(P)) - 1,
    )
    return [
        part(
            "body",
            body,
            (-0.52, -0.52, 0),
            (0.52, 0.52, 1.93),
            paint(
                flat((0.05, 0.52, 0.60), 0.18),
                (label, (0.94, 0.95, 0.92), 0.5, 0, 0.01),
                (wave, (0.05, 0.42, 0.56), 0.5, 0, 0.008),
                (drop, CORAL, 0.5, 0, 0.008),
            ),
            560,
            0.02,
        ),
        part(
            "top", mix(0.005, collar, nozzle), (-0.24, -0.6, 1.88), (0.24, 0.24, 2.52), flat(WHITE, 0.25), 420, 0.0115
        ),
    ]


def puff():
    """A net puff on a string."""
    f = bump(
        ball((0, 0, 0.60), 0.52),
        lambda P: 0.075 * np.abs(np.sin(noise(P, 2.4, 3) * 9 + P[:, 2] * 7)) + 0.03 * noise(P, 15, 2),
    )
    loop = turn(ring((0, 0, 1.24), 0.15, 0.028), (0, 0, 1.24), "x", 90)
    dark = lambda P: np.linalg.norm(P - V(0, 0, 0.60), axis=1) - 0.535
    return [
        part(
            "puff",
            f,
            (-0.66, -0.66, 0),
            (0.66, 0.66, 1.26),
            paint(flat((0.98, 0.42, 0.58), 0.8), (dark, (0.70, 0.12, 0.30), 0.85, 0, 0.05)),
            700,
            0.019,
        ),
        part("loop", loop, (-0.2, -0.05, 1.04), (0.2, 0.05, 1.44), flat(WHITE, 0.7), 140, 0.009, thin=True),
    ]


def brush():
    """A scrubbing brush on its bristles."""
    top = bump(
        both(egg((0, 0, 0.50), (0.84, 0.36, 0.30)), above(0.42)),
        lambda P: 0.004 * np.sin(P[:, 1] * 60 + noise(P, 3) * 6),
    )
    base = both(
        box((0, 0, 0.42), (0.80, 0.33, 0.06), 0.05), lambda P: np.hypot(P[:, 0] / 0.82, P[:, 1] / 0.345) * 0.4 - 0.4
    )
    hair = bump(
        both(
            lambda P: np.hypot(P[:, 0] / 0.74, P[:, 1] / 0.29) * 0.35 - 0.35,
            lambda P: np.maximum(0.0 - P[:, 2], P[:, 2] - 0.38),
        ),
        lambda P: 0.030 * np.maximum(np.sin(P[:, 0] * 44), 0) * np.maximum(np.sin(P[:, 1] * 44), -0.4),
    )
    return [
        part("top", mix(0.02, top, base), (-0.86, -0.4, 0.34), (0.86, 0.4, 0.84), flat(WOOD, 0.45), 420, 0.014),
        part("hair", hair, (-0.8, -0.36, 0), (0.8, 0.36, 0.38), flat((0.92, 0.84, 0.66), 0.9), 300, 0.014),
    ]


def towels():
    """Three, rolled up."""
    spiral = (
        lambda y0, z0: lambda P: (
            np.abs(
                ((np.hypot(P[:, 1] - y0, P[:, 2] - z0) - np.arctan2(P[:, 2] - z0, P[:, 1] - y0) * 0.013) / 0.082) % 1
                - 0.5
            )
            - 0.40
        )
        * 0.08
    )
    rolls = [(-0.44, 0.40), (0.44, 0.40), (0.0, 1.13)]
    parts = []
    tones = ((0.94, 0.90, 0.80), (0.30, 0.66, 0.70), (0.95, 0.46, 0.38))
    for i, ((y, z), tone) in enumerate(zip(rolls, tones)):
        f = both(
            bump(lambda P, y=y, z=z: np.hypot(P[:, 1] - y, P[:, 2] - z) - 0.40, lambda P: 0.010 * noise(P, 16, i)),
            lambda P: np.abs(P[:, 0]) - 0.78,
        )
        f = bump(f, lambda P, y=y, z=z: -0.03 * np.clip(spiral(y, z)(P) / 0.008, 0, 1) * (np.abs(P[:, 0]) > 0.72))
        hem = lambda P: np.abs(np.abs(P[:, 0]) - 0.56) - 0.035
        parts.append(
            part(
                f"roll{i}",
                f,
                (-0.8, y - 0.43, z - 0.43),
                (0.8, y + 0.43, z + 0.43),
                paint(flat(tone, 0.95), (hem, WHITE, 0.95, 0, 0.01)),
                300,
                0.018,
            )
        )
    return parts


def beaker():
    """Two toothbrushes in a beaker."""
    cup = cut(0.02, cone((0, 0, 0.06), (0, 0, 1.05), 0.40, 0.46), cone((0, 0, 0.30), (0, 0, 1.60), 0.36, 0.43))
    cup = both(cup, lambda P: np.maximum(0.0 - P[:, 2], P[:, 2] - 1.12))
    spots = (
        lambda P: np.linalg.norm(
            np.stack(
                [
                    ((around(P) / 0.7 + 0.5 * (np.floor(P[:, 2] / 0.28) % 2)) % 1 - 0.5) * 0.31,
                    ((P[:, 2] / 0.28) % 1 - 0.5) * 0.28,
                ],
                1,
            ),
            axis=1,
        )
        - 0.055
    )

    def tooth(x, lean, tone):
        t = lambda f: turn(f, (x, 0, 0.2), "y", lean)
        stick = t(cone((x, 0, 0.15), (x, 0, 2.05), 0.058, 0.048))
        head = t(box((x, 0.0, 2.24), (0.085, 0.045, 0.23), 0.045))
        hair = t(bump(box((x, -0.12, 2.25), (0.075, 0.085, 0.19), 0.02), lambda P: 0.012 * np.sin(P[:, 2] * 70)))
        band = t(lambda P: np.abs(P[:, 2] - 1.55) - 0.13)
        return [
            part(
                f"stick{lean}",
                mix(0.03, stick, head),
                (-0.75, -0.1, 0.1),
                (0.75, 0.1, 2.55),
                paint(flat(tone, 0.3), (band, WHITE, 0.4, 0, 0.01)),
                200,
                0.012,
                thin=True,
                texture=0.8,
            ),
            part(f"hair{lean}", hair, (-0.75, -0.24, 1.9), (0.75, 0.0, 2.55), flat(WHITE, 0.8), 90, 0.012, thin=True),
        ]

    return (
        [
            part(
                "cup",
                cup,
                (-0.5, -0.5, 0),
                (0.5, 0.5, 1.14),
                paint(flat((0.95, 0.93, 0.86), 0.25), (spots, AQUA, 0.25, 0, 0.008)),
                480,
                0.016,
            )
        ]
        + tooth(0.08, 14, CORAL)
        + tooth(-0.10, -11, (0.12, 0.42, 0.80))
    )


def boat():
    """A tin tug that has seen some baths."""
    hull = both(
        mix(0.05, egg((0, 0.0, 0.38), (0.40, 0.86, 0.36)), box((0, 0.35, 0.34), (0.33, 0.42, 0.20), 0.14)),
        lambda P: np.maximum(0.05 - P[:, 2], P[:, 2] - 0.48 - 0.14 * P[:, 1] ** 2),
    )
    deck = both(box((0, 0.10, 0.50), (0.27, 0.55, 0.05), 0.03), below(0.56))
    cabin = box((0, 0.06, 0.76), (0.21, 0.27, 0.23), 0.05)
    roof = box((0, 0.06, 1.01), (0.26, 0.32, 0.035), 0.03)
    funnel = tube((0, 0.10, 1.20), 0.105, 0.19, 0.02)
    port = lambda P: np.maximum(
        np.minimum(np.hypot(P[:, 0], P[:, 2] - 0.80), np.hypot(np.abs(P[:, 1] - 0.06) - 0.11, P[:, 2] - 0.80)) - 0.062,
        -1.0,
    )
    line = lambda P: P[:, 2] - 0.24
    strip = lambda P: np.abs(P[:, 2] - 0.44 - 0.12 * P[:, 1] ** 2) - 0.03
    black = lambda P: 1.30 - P[:, 2]
    return [
        part(
            "hull",
            mix(0.01, hull, deck),
            (-0.42, -0.88, 0.05),
            (0.42, 0.88, 0.62),
            paint(
                flat((0.06, 0.26, 0.62), 0.25),
                (line, (0.80, 0.08, 0.06), 0.25, 0, 0.008),
                (strip, WHITE, 0.3, 0, 0.008),
            ),
            460,
            0.015,
        ),
        part(
            "cabin",
            mix(0.006, cabin, roof),
            (-0.28, -0.28, 0.52),
            (0.28, 0.4, 1.06),
            paint(
                flat(WHITE, 0.3),
                (port, (0.05, 0.16, 0.28), 0.1, 0, 0.007),
                (above(0.985), (0.98, 0.62, 0.08), 0.3, 0, 0.007),
            ),
            240,
            0.011,
        ),
        part(
            "funnel",
            funnel,
            (-0.12, -0.02, 1.0),
            (0.12, 0.22, 1.4),
            paint(flat((0.85, 0.09, 0.07), 0.3), (black, NAVY, 0.3, 0, 0.007)),
            110,
            0.010,
        ),
    ]


CAST = {f.__name__: f for f in (suds, surf, duck, bell, soap, sponge, shampoo, pump, puff, brush, towels, beaker, boat)}
