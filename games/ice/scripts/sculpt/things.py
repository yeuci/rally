"""What stands, lies and floats about, on one sheet: every sculpture has its origin on the ground in its middle (the saw:
where the right hand holds it, its blade to -y) and looks to -y; one unit is one unit of the game (a walker is about 1.3
tall). Not run by itself: build.sh hands it to tooling/clay/sheet.py.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import GOLD, STEEL, WHITE, Part, flat, paint

SNOW = (0.90, 0.94, 0.99)
ICE = (0.42, 0.74, 0.92)
DEEP = (0.10, 0.42, 0.62)
RED = (0.82, 0.06, 0.05)
ORANGE = (0.95, 0.33, 0.02)
WOOD = (0.34, 0.16, 0.06)
BLACK = (0.018, 0.018, 0.024)
GREEN = (0.05, 0.25, 0.17)


def part(name, shape, lo, hi, paint, triangles, voxel=0.02, **more):
    return Part(name, shape, [v - 0.06 for v in lo], [v + 0.06 for v in hi], paint, (), triangles, voxel, **more)


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
around = lambda P: np.arctan2(P[:, 0], -P[:, 1])
radius = lambda P: np.hypot(P[:, 0], P[:, 1])


def snowy(base, rough=0.85, low=0.05, up=0.35, tint=(0.60, 0.76, 0.92)):
    """`base` with snow lying on whatever faces up would hold it: here, simply everything, bluer towards the ground."""

    def f(P):
        c, r, m, s = flat(base, rough)(P)
        k = np.clip((up - P[:, 2]) / (up - low), 0, 1)[:, None]
        return c * (1 - k) + c * V(*tint) * k, r, m, s

    return f


def saw():
    """A chainsaw in its player's colour, far too big for anybody."""
    body = bump(
        mix(
            0.02,
            box((0, 0.02, 0.02), (0.088, 0.175, 0.095), 0.04),
            box((0.075, 0.05, 0.0), (0.045, 0.10, 0.075), 0.03),
            box((0, 0.20, 0.0), (0.060, 0.06, 0.060), 0.03),
        ),
        lambda P: -0.006
        * (np.abs((P[:, 1] * 26) % 1 - 0.5) < 0.16)
        * (np.abs(P[:, 2] - 0.02) < 0.05)
        * (P[:, 0] > 0.10),
    )
    handle = mix(
        0.012,
        cone((0, 0.20, 0.07), (0, 0.33, 0.10), 0.026, 0.026),
        cone((0, 0.33, 0.10), (0, 0.33, -0.05), 0.026, 0.026),
        cone((0, 0.33, -0.05), (0, 0.18, -0.06), 0.026, 0.026),
        mirror(cone((0.0, -0.09, 0.215), (0.105, -0.09, 0.195), 0.020, 0.020)),
        mirror(cone((0.105, -0.09, 0.195), (0.118, -0.09, 0.02), 0.020, 0.020)),
    )
    pipe = mix(0.006, tube((-0.10, 0.03, 0.05), 0.035, 0.045, 0.01), tube((-0.10, 0.03, 0.10), 0.022, 0.03, 0.006))
    flat_ = lambda P: np.abs(P[:, 0]) - 0.012
    bar = both(mix(0.005, *[cone((0, -0.12, 0.0), (0, -0.66, 0.0), 0.062, 0.068)]), flat_)
    rim = lambda P: cone((0, -0.12, 0.0), (0, -0.66, 0.0), 0.062, 0.068)(P)
    along = lambda P: np.where(np.abs(P[:, 2]) > 0.05, P[:, 1], P[:, 2] * 1.2)
    chain = both(
        lambda P: np.abs(rim(P)) - 0.013 - 0.011 * ((along(P) * 17) % 1 > 0.45),
        lambda P: np.maximum(np.abs(P[:, 0]) - 0.020, P[:, 1] + 0.13),
    )
    slot = lambda P: cone((0, -0.30, 0.0), (0, -0.54, 0.0), 0.014, 0.014)(P)
    return [
        part(
            "body",
            body,
            (-0.10, -0.17, -0.10),
            (0.14, 0.28, 0.13),
            flat((0.80, 0.80, 0.80), 0.28, 0, 1),
            420,
            0.0062,
            texture=1.4,
        ),
        part("handle", handle, (-0.15, -0.13, -0.10), (0.15, 0.37, 0.25), flat(BLACK, 0.55), 420, 0.0062),
        part("pipe", pipe, (-0.14, -0.02, 0.0), (-0.05, 0.08, 0.14), flat(STEEL, 0.3, 1), 90, 0.0055, thin=True),
        part(
            "bar",
            bar,
            (-0.02, -0.74, -0.08),
            (0.02, -0.10, 0.08),
            paint(flat((0.80, 0.82, 0.85), 0.25, 1), (slot, BLACK, 0.5, 0, 0.004)),
            60,
            0.005,
            thin=True,
            texture=1.5,
        ),
        part(
            "chain",
            chain,
            (-0.03, -0.76, -0.10),
            (0.03, -0.12, 0.10),
            flat((0.16, 0.16, 0.18), 0.4, 1),
            420,
            0.0045,
            thin=True,
            texture=1.2,
        ),
    ]


def igloo():
    """Blocks of snow, with a way in."""
    dome = egg((0, 0, 0), (0.95, 0.95, 0.86))
    tunnel = lambda r: both(turn(tube((0, -0.72, 0.02), r, 0.36, 0.03), (0, -0.72, 0.02), "x", 90), above(0))

    def joints(P):
        h = np.clip(P[:, 2] / 0.86, 0, 0.999)
        row = np.arcsin(h) / (np.pi / 2) * 5
        n = np.array([14, 13, 11, 8, 5])[np.clip(row.astype(int), 0, 4)]
        turn_ = (np.arctan2(P[:, 0], P[:, 1]) / (2 * np.pi) * n + 0.5 * (row.astype(int) % 2)) % 1
        flat_ = np.minimum(
            np.abs(row - np.round(row)) * 0.27, np.minimum(turn_, 1 - turn_) * 5.6 / n * np.sqrt(1 - h * h)
        )
        return flat_

    groove = lambda P: -0.030 * np.exp(-((joints(P) / 0.020) ** 2))
    shell = bump(both(dome, above(0)), lambda P: groove(P) + 0.010 * noise(P, 8) + 0.004 * noise(P, 24))
    arch = bump(
        tunnel(0.40),
        lambda P: 0.010 * noise(P, 9)
        - 0.022 * np.exp(-((((np.arctan2(P[:, 0], P[:, 2]) * 1.45) % 1 - 0.5) / 0.05) ** 2)),
    )
    whole = cut(
        0.03,
        mix(0.05, shell, arch),
        both(turn(tube((0, -0.85, 0.02), 0.265, 0.60, 0.02), (0, -0.85, 0.02), "x", 90), above(-1)),
    )
    heap = bump(both(ring((0, 0, 0.0), 0.93, 0.11, (1, 1, 0.8)), above(0)), lambda P: 0.03 * noise(P, 6))
    hole = lambda P: np.maximum(np.hypot(P[:, 0], P[:, 2] - 0.02) - 0.272, P[:, 1] + 0.24)

    def tone(P):
        c, r, m, s = snowy(SNOW, 0.8, 0.0, 0.5)(P)
        k = np.exp(-((joints(P) / 0.030) ** 2))[:, None] * 0.55
        return c * (1 - k) + V(0.34, 0.60, 0.82) * k, r, m, s

    return [
        part(
            "shell",
            mix(
                0.05,
                whole,
                both(heap, below(0.2)),
            ),
            (-1.08, -1.14, 0),
            (1.08, 1.08, 0.92),
            paint(tone, (hole, (0.02, 0.05, 0.11), 0.9, 0, 0.03)),
            900,
            0.0165,
        ),
    ]


def tent():
    """Canvas over two poles, with the flaps open."""
    roof = (
        lambda P: (
            np.abs(P[:, 0]) * 1.05
            + P[:, 2] * 0.80
            - 0.80
            # The ridge sags between the poles.
            + 0.035 * np.sin(np.clip((P[:, 1] + 0.75) / 1.5, 0, 1) * np.pi)
        )
        * 0.76
    )
    body = both(both(roof, lambda P: np.abs(P[:, 1]) - 0.76), above(0))
    body = bump(body, lambda P: 0.012 * np.sin(P[:, 1] * 9 + 1) * np.clip(1 - P[:, 2], 0, 1) + 0.005 * noise(P, 7))
    door = lambda P: np.maximum(
        np.maximum((np.abs(P[:, 0]) * 1.75 + P[:, 2] * 0.80 - 0.62) * 0.55, P[:, 1] + 0.10), -P[:, 1] - 1.2
    )
    whole = cut(0.02, body, door)
    ridge = mix(
        0.01,
        cone((0, -0.90, 1.01), (0, 0.84, 1.01), 0.030, 0.030),
        cone((0, -0.80, 0), (0, -0.80, 1.08), 0.028, 0.024),
        cone((0, 0.79, 0), (0, 0.79, 1.06), 0.028, 0.024),
    )
    snow = bump(
        both(
            grow(roof, 0.045),
            lambda P: np.maximum(np.maximum(np.abs(P[:, 1]) - 0.72, 0.62 - P[:, 2] + 0.10 * noise(P, 4)), -9),
        ),
        lambda P: 0.020 * noise(P, 6),
    )
    bars = lambda P: np.abs((P[:, 1] / 0.38) % 1 - 0.5) * 0.38 - 0.095
    return [
        part(
            "canvas",
            whole,
            (-0.82, -0.82, 0),
            (0.82, 0.82, 1.06),
            paint(
                flat(ORANGE, 0.85),
                (bars, (0.92, 0.85, 0.72), 0.85, 0, 0.008),
                (lambda P: door(P) - 0.012, (0.20, 0.06, 0.02), 0.9, 0, 0.01),
            ),
            560,
            0.0145,
        ),
        part("poles", ridge, (-0.05, -0.95, 0), (0.05, 0.90, 1.12), flat(WOOD, 0.8), 160, 0.0095, thin=True),
        part("snow", snow, (-0.34, -0.78, 0.55), (0.34, 0.78, 1.12), flat(SNOW, 0.9), 360, 0.0125),
    ]


def snowman():
    """Somebody gave him his own hat. It did not help."""
    balls = mix(0.05, egg((0, 0, 0.30), (0.42, 0.41, 0.35)), ball((0, 0, 0.80), 0.285), ball((0, 0, 1.19), 0.215))
    body = bump(both(balls, above(0)), lambda P: 0.016 * noise(P, 7) + 0.006 * noise(P, 20))
    y = lambda z, r, c: -np.sqrt(max(r * r - (z - c) ** 2, 0))
    coal = mix(
        0.001,
        mirror(ball((0.075, -0.195, 1.255), 0.028)),
        *[ball((x, -0.205 + abs(x) * 0.16, 1.105 + x * x * 3.5), 0.018) for x in (-0.085, -0.045, 0, 0.045, 0.085)],
        *[ball((0, y(z, 0.285, 0.80) - 0.002, z), 0.032) for z in (0.72, 0.84, 0.96)],
    )
    carrot = bump(cone((0, -0.19, 1.19), (0.03, -0.47, 1.175), 0.042, 0.010), lambda P: 0.003 * np.sin(P[:, 1] * 120))
    hat = mix(
        0.008,
        turn(tube((0, 0.02, 1.38), 0.27, 0.014, 0.012), (0, 0, 1.38), "x", -8),
        turn(tube((0, 0.02, 1.52), 0.165, 0.14, 0.02), (0, 0, 1.38), "x", -8),
    )
    band = turn(tube((0, 0.02, 1.432), 0.171, 0.030, 0.006), (0, 0, 1.38), "x", -8)
    shawl = bump(
        mix(
            0.02,
            ring((0, 0, 1.005), 0.215, 0.058, (1, 1, 1)),
            cone((0.10, -0.20, 1.0), (0.15, -0.30, 0.72), 0.050, 0.066, 0.5),
        ),
        lambda P: 0.004 * np.abs(np.sin(around(P) * 22)),
    )
    arm = mirror(
        mix(
            0.01,
            cone((0.24, 0, 0.86), (0.58, -0.02, 1.08), 0.022, 0.016),
            cone((0.46, -0.01, 1.0), (0.56, -0.02, 0.97), 0.013, 0.010),
            cone((0.50, -0.01, 1.03), (0.53, -0.02, 1.16), 0.013, 0.009),
        )
    )
    return [
        part("body", body, (-0.46, -0.45, 0), (0.46, 0.45, 1.42), snowy(SNOW), 560, 0.0115),
        part("coal", coal, (-0.13, -0.34, 0.66), (0.13, -0.14, 1.30), flat(BLACK, 0.6), 260, 0.006, thin=True),
        part("carrot", carrot, (-0.05, -0.50, 1.13), (0.07, -0.14, 1.25), flat(ORANGE, 0.6), 80, 0.006, thin=True),
        part(
            "hat",
            hat,
            (-0.30, -0.30, 1.32),
            (0.30, 0.33, 1.70),
            paint(flat(BLACK, 0.55), (band, RED, 0.6, 0, 0.004)),
            300,
            0.0085,
        ),
        part("shawl", shawl, (-0.30, -0.38, 0.62), (0.30, 0.30, 1.08), flat((0.05, 0.42, 0.50), 0.9), 360, 0.0075),
        part("arms", arm, (-0.62, -0.05, 0.82), (0.62, 0.04, 1.18), flat(WOOD, 0.85), 160, 0.0065, thin=True),
    ]


def fir():
    """Bent under its snow."""
    tiers = [(0.30, 0.66, 0.56), (0.66, 0.53, 0.52), (1.00, 0.40, 0.46), (1.30, 0.27, 0.42)]

    def boughs(P, out=0.0, z=0.0):
        a, r = around(P), radius(P)
        d = np.full(len(P), 9.0, np.float32)
        for i, (base, wide, high) in enumerate(tiers):
            h = P[:, 2] - base - z
            edge = wide * (1 + 0.10 * np.sin(a * 7 + i * 1.7) + 0.05 * np.sin(a * 13 + i))
            # Drooping at the rim.
            drop = -0.12 * np.clip(r / edge, 0, 1.2) ** 2
            cone_ = (r - edge * np.clip(1 - (h - drop) / high, 0, 1)) * 0.72
            d = np.minimum(d, np.maximum(cone_, (drop - h) * 0.9))
        return d - out

    green = bump(boughs, lambda P: 0.018 * noise(P, 16) + 0.010 * np.sin(around(P) * 30 + P[:, 2] * 8))
    # Snow on the upper part of each tier: green shows at every rim.
    lies = [(b + 0.24, b + 0.44) for b, _, _ in tiers[:3]] + [(1.56, 1.74)]

    def snow(P):
        z = P[:, 2] + 0.06 * noise(P, 5)
        band = np.min([np.maximum(a - z, z - b) for a, b in lies], axis=0)
        return np.maximum(boughs(P, 0.026) - 0.012 * noise(P, 9), band)

    trunk = cone((0, 0, 0), (0, 0, 0.4), 0.10, 0.08)
    return [
        part(
            "trunk", both(trunk, above(0)), (-0.12, -0.12, 0), (0.12, 0.12, 0.42), flat(WOOD, 0.9), 60, 0.012, thin=True
        ),
        part("green", green, (-0.78, -0.78, 0.10), (0.78, 0.78, 1.76), flat(GREEN, 0.9), 700, 0.0155),
        part(
            "snow",
            snow,
            (-0.70, -0.70, 0.20),
            (0.70, 0.70, 1.86),
            flat(SNOW, 0.9),
            860,
            0.0145,
        ),
    ]


def chick():
    """One of the penguin's many cousins. They only came to watch."""
    body = mix(
        0.05,
        egg((0, 0, 0.27), (0.185, 0.17, 0.25)),
        ball((0, -0.01, 0.56), 0.155),
        cone((0, 0.14, 0.14), (0, 0.23, 0.07), 0.05, 0.015),
    )
    wing = mirror(turn(egg((0.195, 0.01, 0.30), (0.030, 0.085, 0.155)), (0.18, 0, 0.42), "y", -16))
    belly = lambda P: np.maximum(np.hypot(P[:, 0] / 0.135, (P[:, 2] - 0.26) / 0.215) * 0.13 - 0.13, P[:, 1] + 0.01)
    face = mirror(
        lambda P: np.maximum(
            np.hypot((P[:, 0] - 0.062) / 0.078, (P[:, 2] - 0.565) / 0.085) * 0.08 - 0.08, P[:, 1] + 0.03
        )
    )
    eye = mirror(ball((0.062, -0.150, 0.590), 0.024))
    glint = mirror(ball((0.070, -0.172, 0.602), 0.008))
    beak = mix(0.01, cone((0, -0.14, 0.535), (0, -0.235, 0.515), 0.038, 0.008))
    foot = mirror(
        both(
            mix(
                0.01,
                *[
                    cone((0.085, -0.02, 0.022), (0.085 + d, -0.155 + abs(d) * 0.4, 0.014), 0.026, 0.020)
                    for d in (-0.045, 0, 0.045)
                ],
            ),
            above(0),
        )
    )
    return [
        part(
            "body",
            mix(0.012, body, wing),
            (-0.27, -0.18, 0),
            (0.27, 0.26, 0.74),
            paint(
                flat((0.035, 0.045, 0.085), 0.5),
                (belly, WHITE, 0.6, 0, 0.008),
                (face, WHITE, 0.6, 0, 0.006),
                (eye, (0.008, 0.008, 0.01), 0.1, 0, 0.003),
                (glint, (1, 1, 1), 0.1, 0, 0.002),
            ),
            420,
            0.0062,
            texture=1.4,
        ),
        part(
            "beak",
            mix(0.001, beak, foot),
            (-0.16, -0.26, 0),
            (0.16, 0.03, 0.59),
            flat((0.95, 0.38, 0.03), 0.4),
            200,
            0.0055,
        ),
    ]


def fish():
    """The prize."""
    body = mix(0.03, egg((0, 0, 0), (0.085, 0.30, 0.140)), cone((0, 0.20, 0), (0, 0.33, 0), 0.06, 0.03, 1))
    tail = mix(
        0.02,
        turn(egg((0, 0.41, 0.085), (0.020, 0.075, 0.135)), (0, 0.38, 0), "x", -28),
        turn(egg((0, 0.41, -0.085), (0.020, 0.075, 0.135)), (0, 0.38, 0), "x", 28),
    )
    fin = mix(
        0.01,
        turn(egg((0, 0.02, 0.135), (0.016, 0.115, 0.080)), (0, 0.02, 0.13), "x", -14),
        mirror(turn(egg((0.105, 0.0, -0.045), (0.085, 0.050, 0.014)), (0.08, 0, -0.04), "y", 24)),
    )
    scales = lambda P: 0.005 * np.sin(P[:, 1] * 60) * np.sin(P[:, 2] * 60 + 1)
    eye = mirror(ball((0.062, -0.205, 0.035), 0.036))
    pupil = mirror(ball((0.080, -0.214, 0.037), 0.027))
    belly = lambda P: P[:, 2] + 0.035 + 0.02 * np.sin(P[:, 1] * 9)
    gill = lambda P: np.abs(np.hypot(P[:, 1] + 0.24, P[:, 2] * 0.8) - 0.125) - 0.006
    return [
        part(
            "fish",
            mix(0.012, bump(body, scales), tail, fin),
            (-0.18, -0.31, -0.20),
            (0.18, 0.54, 0.24),
            paint(
                flat((0.06, 0.34, 0.62), 0.22),
                (belly, (0.80, 0.86, 0.90), 0.2, 0, 0.02),
                (gill, (0.02, 0.12, 0.26), 0.4, 0, 0.004),
                (eye, (0.95, 0.95, 0.95), 0.1, 0, 0.003),
                (pupil, (0.01, 0.01, 0.012), 0.08, 0, 0.003),
            ),
            520,
            0.0078,
            texture=1.2,
        ),
    ]


def berg(seed, wide, high, peaks):
    """An iceberg, broken rather than molten."""
    rng = np.random.default_rng(seed)
    blocks = []
    for i in range(peaks):
        # Steep sides all round, and a top that leans.
        k = 1 if i == 0 else 0.45 + 0.3 * rng.random()
        at = V(0, 0, 0) if i == 0 else V(rng.normal() * wide * 0.5, rng.normal() * wide * 0.4, 0)
        turn_ = rng.random() * 6
        sides = []
        for s in range(6):
            a = turn_ + s * np.pi / 3 + rng.normal() * 0.16
            n = np.array([np.cos(a), np.sin(a), 0.16 + 0.30 * rng.random()])
            n /= np.linalg.norm(n)
            sides.append((n, wide * k * (0.62 + 0.25 * rng.random())))
        for s in range(2):
            a = rng.random() * 6.3
            n = np.array([np.cos(a) * 0.55, np.sin(a) * 0.55, 1.0])
            n /= np.linalg.norm(n)
            sides.append((n, high * k * (0.66 + 0.2 * rng.random())))
        blocks.append((at, sides))

    def block(P):
        d = np.min(
            [np.max([(P - at) @ n.astype(np.float32) - w for n, w in sides], axis=0) for at, sides in blocks], axis=0
        )
        return np.maximum(d, -0.5 - P[:, 2])

    shape = bump(block, lambda P: 0.020 * noise(P, 2.5, seed) + 0.010 * np.round(noise(P, 4, seed + 1) * 2))

    def tone(P):
        k = np.clip((P[:, 2] + 0.35) / 1.0, 0, 1)[:, None]
        c = V(0.16, 0.58, 0.74) * (1 - k) + V(0.84, 0.92, 0.98) * k
        vein = np.exp(-((np.abs(noise(P, 2.2, seed + 5)) / 0.05) ** 2))[:, None] * 0.35
        n = len(P)
        return c * (1 - vein) + V(0.25, 0.64, 0.86) * vein, np.full(n, 0.32), np.zeros(n), np.zeros(n)

    return shape, tone


def berg_a():
    f, tone = berg(4, 1.5, 2.9, 3)
    return [part("berg", f, (-1.7, -1.7, -0.5), (1.7, 1.7, 3.0), tone, 420, 0.036, texture=0.5)]


def berg_b():
    f, tone = berg(11, 1.25, 1.1, 2)
    return [part("berg", f, (-1.5, -1.5, -0.5), (1.5, 1.5, 1.3), tone, 300, 0.032, texture=0.5)]


CAST = {f.__name__: f for f in (saw, igloo, tent, snowman, fir, chick, fish, berg_a, berg_b)}
