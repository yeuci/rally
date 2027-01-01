"""What stands and lies about on the market, on one sheet: every sculpture has its origin on the ground in its middle
(`fringe`: where the scarf ends, hanging on to -y) and looks to -y; one unit is one unit of the game (a contestant is
about 1.4 tall). Not run by itself: build.sh hands it to tooling/clay/sheet.py.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import GOLD, SEAT, SKIN, STEEL, WHITE, Part, flat, paint

SNOW = (0.90, 0.94, 0.99)
RED = (0.72, 0.035, 0.030)
GREEN = (0.035, 0.22, 0.10)
CREAM = (0.90, 0.84, 0.72)
WOOD = (0.36, 0.17, 0.065)
DARK = (0.17, 0.075, 0.030)
BLACK = (0.018, 0.018, 0.024)
CRUMB = (0.46, 0.175, 0.045)


def part(name, shape, lo, hi, paint, triangles, voxel=0.012, **more):
    return Part(name, shape, [v - 0.04 for v in lo], [v + 0.04 for v in hi], paint, (), triangles, voxel, **more)


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
around = lambda P: np.arctan2(P[:, 0], -P[:, 1])
radius = lambda P: np.hypot(P[:, 0], P[:, 1])
# A material of several: each point takes the paint of the shape it lies deepest in.
grainy = lambda c, d, k=9: lambda P: (
    V(*c) + (V(*d) - V(*c)) * np.clip(0.5 + 0.5 * np.sin(P[:, 2] * 3 + noise(P * V(1, 1, 0.15), k) * 9), 0, 1)[:, None],
    np.full(len(P), 0.75),
    np.zeros(len(P)),
    np.zeros(len(P)),
)


# --- wool ---


def winding(r, strands, deep, seed=3):
    """Thread wound round and round, each lot another way."""
    rng = np.random.default_rng(seed)
    lots = []
    for _ in range(7):
        n = rng.normal(size=3)
        n /= np.linalg.norm(n)
        lots.append((n.astype(np.float32), rng.random() * r * 0.5))

    def f(P):
        q = P / np.maximum(np.linalg.norm(P, axis=1, keepdims=True), 1e-6)
        best, out = np.full(len(P), -9.0, np.float32), np.zeros(len(P), np.float32)
        for i, (n, off) in enumerate(lots):
            h = q @ n
            # A band of strands on a great circle, the later ones on top.
            band = 1 - np.abs(h) / 0.42
            lie = band + 0.16 * i
            on = (band > 0) & (lie > best)
            best = np.where(on, lie, best)
            out = np.where(on, np.abs(np.sin(h * strands + off * 9)) * 0.75 + 0.25 * np.clip(band * 5, 0, 1), out)
        return deep * out

    return f


def yarn(r, color, seat, strands=34):
    wound = winding(r, strands, 1.0)

    def f(P):
        k = np.clip(wound(P), 0, 1)[:, None]
        n = len(P)
        c = V(*color) * (0.52 + 0.48 * k)
        return c, np.full(n, 0.9), np.zeros(n), np.full(n, seat)

    return f


def wool():
    """To knit on with. It gets its colour in the game."""
    lift = lambda f: lambda P: f(P - V(0, 0, 0.27))
    shape = bump(ball((0, 0, 0), 0.262), winding(0.27, 34, 0.020))
    loose = mix(
        0.004,
        *[
            cone(
                (0.20 + 0.05 * i, -0.10 - 0.055 * np.sin(i * 1.3), -0.245),
                (0.25 + 0.05 * i, -0.10 - 0.055 * np.sin(i * 1.3 + 1.3), -0.245),
                0.014,
                0.014,
            )
            for i in range(6)
        ],
    )
    return [
        part(
            "ball",
            lift(shape),
            (-0.29, -0.29, -0.02),
            (0.29, 0.29, 0.56),
            lift(yarn(0.27, SEAT, 1)),
            320,
            0.0062,
            texture=1.5,
        ),
        part("end", lift(loose), (0.17, -0.18, 0.0), (0.54, -0.02, 0.05), flat(SEAT, 0.9, 0, 1), 60, 0.005, thin=True),
    ]


def gold():
    """Everybody wants this one."""
    lift = lambda f: lambda P: f(P - V(0, 0, 0.40))
    shape = bump(ball((0, 0, 0), 0.365), winding(0.37, 30, 0.028, 8))

    def shine(P):
        k = np.clip(winding(0.37, 30, 1.0, 8)(P), 0, 1)[:, None]
        n = len(P)
        return V(0.62, 0.30, 0.03) * (1 - k) + V(1.0, 0.70, 0.20) * k, np.full(n, 0.28), np.full(n, 0.85), np.zeros(n)

    needle = mix(
        0.002,
        cone((-0.52, -0.06, -0.20), (0.50, 0.10, 0.52), 0.026, 0.020),
        cone((0.52, -0.06, -0.20), (-0.50, 0.10, 0.52), 0.026, 0.020),
    )
    knob = mix(0.001, ball((0.51, 0.10, 0.53), 0.052), ball((-0.51, 0.10, 0.53), 0.052))
    return [
        part("ball", lift(shape), (-0.40, -0.40, 0.0), (0.40, 0.40, 0.80), lift(shine), 380, 0.0082, texture=1.3),
        part(
            "needle",
            lift(needle),
            (-0.56, -0.12, 0.16),
            (0.56, 0.16, 0.96),
            flat((0.80, 0.78, 0.74), 0.25, 0.6),
            100,
            0.0065,
            thin=True,
        ),
        part("knob", lift(knob), (-0.58, 0.02, 0.84), (0.58, 0.18, 1.0), flat(RED, 0.25), 80, 0.006, thin=True),
    ]


def fringe():
    """Tassels."""
    rng = np.random.default_rng(5)
    strands = []
    for i in range(8):
        x = (i - 3.5) * 0.056
        bend = rng.normal() * 0.022
        strands += [
            ball((x, -0.01, 0.022), 0.029),
            cone((x, -0.02, 0.022), (x + bend, -0.13, 0.018), 0.021, 0.025),
            cone((x + bend, -0.13, 0.018), (x + bend * 2.2, -0.235, 0.014), 0.025, 0.019),
        ]
    shape = bump(mix(0.004, *strands), lambda P: 0.004 * np.sin(P[:, 1] * 120 + P[:, 0] * 260))
    return [
        part(
            "fringe",
            both(shape, above(0)),
            (-0.26, -0.28, 0),
            (0.26, 0.04, 0.06),
            flat((0.93, 0.91, 0.88), 0.95),
            300,
            0.0046,
            texture=1.3,
        )
    ]


# --- green things ---


def boughs_of(tiers):
    def boughs(P, out=0.0):
        a, r = around(P), radius(P)
        d = np.full(len(P), 9.0, np.float32)
        for i, (base, wide, high) in enumerate(tiers):
            h = P[:, 2] - base
            edge = wide * (1 + 0.09 * np.sin(a * 8 + i * 1.7) + 0.05 * np.sin(a * 15 + i))
            drop = -0.14 * wide * np.clip(r / edge, 0, 1.2) ** 2
            cone_ = (r - edge * np.clip(1 - (h - drop) / high, 0, 1)) * 0.72
            d = np.minimum(d, np.maximum(cone_, (drop - h) * 0.9))
        return d - out

    return boughs


def tree():
    """The one in the middle: 4.4 tall, in a tub. Its lights come in market.py, which has the same TIERS."""
    boughs = boughs_of(TIERS)
    green = bump(
        boughs, lambda P: 0.040 * noise(P, 7) + 0.018 * np.sin(around(P) * 42 + P[:, 2] * 7) + 0.012 * noise(P, 20)
    )

    def snow(P):
        z = P[:, 2] + 0.12 * noise(P, 2.6)
        band = np.min([np.maximum(b + 0.52 * h - z, z - b - 0.80 * h) for b, _, h in TIERS[:-1]], axis=0)
        return np.maximum(boughs(P, 0.040) - 0.020 * noise(P, 5), band)

    tones = [(RED, 0.10), ((0.95, 0.62, 0.16), 0.12), ((0.80, 0.82, 0.86), 0.14), ((0.10, 0.30, 0.70), 0.10)]
    hang = {i: [] for i in range(4)}
    n = 0
    for t, (base, wide, high) in enumerate(TIERS[:-1]):
        count = [11, 9, 7, 6, 4][t]
        for i in range(count):
            a = (i + 0.5 * (t % 2)) / count * 6.283
            hang[n % 4].append(ball((np.sin(a) * wide * 0.95, -np.cos(a) * wide * 0.95, base - 0.10 * wide), 0.105))
            n += 1
    tub = bump(
        mix(0.02, cone((0, 0, 0.0), (0, 0, 0.46), 1.14, 1.26)),
        lambda P: -0.030 * np.exp(-((((around(P) * 22 / 6.283) % 1 - 0.5) * 0.34 / 0.02) ** 2)),
    )
    tub = both(both(tub, above(0)), below(0.50))
    hoop = lambda P: np.maximum(np.abs(radius(P) - 1.20 - 0.06) - 0.05, np.abs(np.abs(P[:, 2] - 0.26) - 0.15) - 0.035)
    heap = bump(egg((0, 0, 0.42), (1.18, 1.18, 0.22)), lambda P: 0.03 * noise(P, 4))
    parts = [
        part("green", green, (-1.62, -1.62, 0.40), (1.62, 1.62, 4.32), flat(GREEN, 0.9), 1500, 0.030, texture=0.8),
        part("snow", snow, (-1.50, -1.50, 0.60), (1.50, 1.50, 4.40), flat(SNOW, 0.9), 1500, 0.028, texture=0.7),
        part("tub", tub, (-1.32, -1.32, 0), (1.32, 1.32, 0.50), grainy(WOOD, DARK), 260, 0.022, texture=0.6),
        part(
            "hoop",
            hoop,
            (-1.34, -1.34, 0.05),
            (1.34, 1.34, 0.47),
            flat(GOLD, 0.4, 0.9),
            320,
            0.018,
            thin=True,
            texture=0.5,
        ),
        part("heap", heap, (-1.2, -1.2, 0.44), (1.2, 1.2, 0.66), flat(SNOW, 0.9), 120, 0.024, texture=0.4),
    ]
    for i, (tone, rough) in enumerate(tones):
        parts.append(
            part(
                f"bauble{i}",
                mix(0.001, *hang[i]),
                (-1.55, -1.55, 0.3),
                (1.55, 1.55, 3.9),
                flat(tone, rough, 0.5 if i else 0.2),
                420,
                0.019,
                thin=True,
                texture=0.5,
            )
        )
    return parts


TIERS = [
    (0.62, 1.42, 1.20),
    (1.28, 1.20, 1.05),
    (1.92, 0.97, 0.95),
    (2.52, 0.74, 0.85),
    (3.06, 0.50, 0.75),
    (3.52, 0.28, 0.72),
]


def star():
    """On top of it."""
    flat_ = lambda P: np.abs(P[:, 1]) * 1.6 - 0.10

    def f(P):
        a = (np.arctan2(P[:, 0], P[:, 2]) / (2 * np.pi) * 5) % 1 - 0.5
        r = np.hypot(P[:, 0], P[:, 2])
        x, y = r * np.cos(a * 2 * np.pi / 5), np.abs(r * np.sin(a * 2 * np.pi / 5))
        # From a tip (at a = 0, r = 0.36) to the notch between two.
        edge = (0.36 - 0.0) * 0.5 - (x * 0.5 + y * 1.0) * 1.0
        return -edge * 0.8 + np.abs(P[:, 1]) * 1.1

    return [
        part(
            "star",
            f,
            (-0.38, -0.20, -0.38),
            (0.38, 0.20, 0.38),
            flat((1.0, 0.72, 0.22), 0.25, 0.8),
            120,
            0.008,
            texture=1.0,
        )
    ]


def fir():
    """Bent under its snow."""
    tiers = [(0.30, 0.66, 0.56), (0.66, 0.53, 0.52), (1.00, 0.40, 0.46), (1.30, 0.27, 0.42)]
    boughs = boughs_of(tiers)
    green = bump(boughs, lambda P: 0.018 * noise(P, 16) + 0.010 * np.sin(around(P) * 30 + P[:, 2] * 8))
    lies = [(b + 0.20, b + 0.44) for b, _, _ in tiers[:3]] + [(1.52, 1.74)]

    def snow(P):
        z = P[:, 2] + 0.06 * noise(P, 5)
        return np.maximum(
            boughs(P, 0.026) - 0.012 * noise(P, 9), np.min([np.maximum(a - z, z - b) for a, b in lies], axis=0)
        )

    trunk = both(cone((0, 0, 0), (0, 0, 0.4), 0.10, 0.08), above(0))
    return [
        part("trunk", trunk, (-0.10, -0.10, 0), (0.10, 0.10, 0.40), flat(DARK, 0.9), 40, 0.012, thin=True, texture=0.5),
        part(
            "green",
            green,
            (-0.76, -0.76, 0.12),
            (0.76, 0.76, 1.74),
            flat((0.045, 0.20, 0.13), 0.9),
            520,
            0.0165,
            texture=0.6,
        ),
        part("snow", snow, (-0.68, -0.68, 0.22), (0.68, 0.68, 1.84), flat(SNOW, 0.9), 620, 0.0155, texture=0.6),
    ]


# --- what stands about ---


def snowman():
    """Dressed for the occasion, with a mug of something hot. This cannot end well."""
    body = bump(
        both(
            mix(0.05, egg((0, 0, 0.30), (0.44, 0.43, 0.35)), ball((0, 0, 0.80), 0.295), ball((0, 0, 1.20), 0.225)),
            above(0),
        ),
        lambda P: 0.016 * noise(P, 7) + 0.006 * noise(P, 20),
    )
    y = lambda z, r, c: -np.sqrt(max(r * r - (z - c) ** 2, 0))
    coal = mix(
        0.001,
        mirror(ball((0.078, -0.205, 1.265), 0.029)),
        *[ball((x, -0.215 + abs(x) * 0.16, 1.115 + x * x * 3.5), 0.019) for x in (-0.085, -0.045, 0, 0.045, 0.085)],
        *[ball((0, y(z, 0.295, 0.80) - 0.002, z), 0.033) for z in (0.72, 0.84, 0.96)],
    )
    carrot = cone((0, -0.20, 1.20), (0.03, -0.49, 1.185), 0.044, 0.010)
    hat = mix(
        0.008,
        turn(tube((0, 0.02, 1.40), 0.28, 0.014, 0.012), (0, 0, 1.40), "x", -8),
        turn(tube((0, 0.02, 1.55), 0.172, 0.15, 0.02), (0, 0, 1.40), "x", -8),
    )
    band = turn(tube((0, 0.02, 1.452), 0.178, 0.030, 0.006), (0, 0, 1.40), "x", -8)
    arm = mirror(
        mix(
            0.01,
            cone((0.24, 0, 0.88), (0.56, -0.08, 0.98), 0.022, 0.016),
            cone((0.50, -0.07, 0.96), (0.58, -0.16, 1.05), 0.013, 0.009),
            cone((0.50, -0.07, 0.96), (0.55, -0.02, 1.10), 0.013, 0.009),
        )
    )
    mug = cut(
        0.01,
        mix(0.01, tube((0.60, -0.14, 1.03), 0.075, 0.085, 0.01), ring((0.60, -0.14, 1.03), 0.001, 0.001)),
        tube((0.60, -0.14, 1.10), 0.058, 0.07, 0.01),
    )
    return [
        part("body", body, (-0.46, -0.45, 0), (0.46, 0.45, 1.44), flat(SNOW, 0.85), 420, 0.0125, texture=0.8),
        part("coal", coal, (-0.13, -0.35, 0.66), (0.13, -0.15, 1.31), flat(BLACK, 0.6), 200, 0.0065, thin=True),
        part(
            "carrot",
            carrot,
            (-0.05, -0.50, 1.14),
            (0.07, -0.16, 1.26),
            flat((0.95, 0.33, 0.02), 0.6),
            60,
            0.0065,
            thin=True,
        ),
        part(
            "hat",
            hat,
            (-0.31, -0.31, 1.34),
            (0.31, 0.34, 1.74),
            paint(flat(BLACK, 0.55), (band, GREEN, 0.6, 0, 0.004)),
            260,
            0.0092,
        ),
        part("arms", arm, (-0.62, -0.20, 0.84), (0.62, 0.02, 1.14), flat(DARK, 0.85), 140, 0.0068, thin=True),
        part("mug", mug, (0.50, -0.24, 0.93), (0.70, -0.04, 1.13), flat(RED, 0.25), 120, 0.0055, thin=True),
    ]


def barrel():
    """Mulled wine, by the smell of it. Snow on the lid."""
    a = lambda P: (around(P) * 14 / 6.283) % 1 - 0.5
    shape = bump(
        both(egg((0, 0, 0.50), (0.47, 0.47, 0.98)), lambda P: np.abs(P[:, 2] - 0.47) - 0.47),
        lambda P: -0.016 * np.exp(-((a(P) * 0.19 / 0.010) ** 2)),
    )
    hoops = lambda P: np.maximum(
        np.abs(egg((0, 0, 0.50), (0.47, 0.47, 0.98))(P)) - 0.018,
        np.min([np.abs(P[:, 2] - z) for z in (0.12, 0.30, 0.64, 0.82)], axis=0) - 0.030,
    )
    snow = bump(both(egg((0.02, 0, 0.93), (0.42, 0.41, 0.13)), above(0.90)), lambda P: 0.016 * noise(P, 7))
    tap = mix(
        0.01,
        cone((0, -0.42, 0.34), (0, -0.60, 0.34), 0.030, 0.026),
        cone((0, -0.57, 0.34), (0, -0.57, 0.25), 0.024, 0.020),
        cone((-0.05, -0.52, 0.41), (0.05, -0.52, 0.41), 0.018, 0.018),
        cone((0, -0.52, 0.34), (0, -0.52, 0.41), 0.014, 0.014),
    )
    return [
        part(
            "staves",
            shape,
            (-0.48, -0.48, 0),
            (0.48, 0.48, 0.96),
            grainy((0.42, 0.20, 0.08), DARK),
            260,
            0.0115,
            texture=0.8,
        ),
        part(
            "hoops",
            hoops,
            (-0.50, -0.50, 0.07),
            (0.50, 0.50, 0.87),
            flat((0.20, 0.20, 0.23), 0.4, 1),
            360,
            0.0092,
            thin=True,
            texture=0.7,
        ),
        part("snow", snow, (-0.44, -0.44, 0.90), (0.46, 0.44, 1.08), flat(SNOW, 0.9), 120, 0.0115, texture=0.6),
        part("tap", tap, (-0.08, -0.64, 0.21), (0.08, -0.40, 0.44), flat(GOLD, 0.25, 1), 120, 0.0058, thin=True),
    ]


def well():
    """A wishing well. Most wish for wool."""
    a = lambda P: around(P) * 9 / 6.283
    rows = lambda P: P[:, 2] / 0.24
    joints = lambda P: np.minimum(
        np.abs(rows(P) - np.round(rows(P))) * 0.24,
        np.abs((a(P) + 0.5 * (np.floor(rows(P)) % 2)) % 1 - 0.5) * -0.62 + 0.31,
    )
    stone = bump(
        both(tube((0, 0, 0.35), 0.86, 0.36, 0.05), above(0)),
        lambda P: -0.034 * np.exp(-((joints(P) / 0.024) ** 2)) + 0.016 * noise(P, 7),
    )
    stone = cut(0.03, stone, tube((0, 0, 0.60), 0.60, 0.40, 0.03))
    cap = bump(both(ring((0, 0, 0.72), 0.74, 0.135, (1, 1, 0.55)), above(0.66)), lambda P: 0.020 * noise(P, 6))

    def tone(P):
        n = len(P)
        k = np.clip(
            noise(
                np.stack([np.floor(a(P) + 0.5 * (np.floor(rows(P)) % 2)), np.floor(rows(P)), 0 * P[:, 0]], 1).astype(
                    np.float32
                )
                + 0.5,
                1.7,
            )
            * 0.5
            + 0.5,
            0,
            1,
        )[:, None]
        c = V(0.28, 0.28, 0.33) * (1 - k) + V(0.48, 0.45, 0.44) * k
        j = np.exp(-((joints(P) / 0.020) ** 2))[:, None] * 0.7
        return c * (1 - j), np.full(n, 0.85), np.zeros(n), np.zeros(n)

    post = mirror(both(box((0.74, 0, 0.90), (0.065, 0.065, 0.62), 0.015), above(0.3)))
    beam = mix(
        0.01,
        cone((-0.82, 0, 1.44), (0.82, 0, 1.44), 0.075, 0.075),
        cone((0.80, 0, 1.44), (0.98, 0, 1.44), 0.022, 0.022),
        cone((0.98, 0, 1.44), (0.98, 0, 1.28), 0.022, 0.022),
    )
    rope = bump(
        mix(
            0.01,
            tube((0, 0, 0), 0.01, 0.01),
            turn(tube((0, 0, 1.44), 0.098, 0.13, 0.02), (0, 0, 1.44), "y", 90),
            cone((0.02, -0.09, 1.40), (0.02, -0.09, 1.00), 0.019, 0.019),
        ),
        lambda P: 0.008 * np.sin(P[:, 0] * 150),
    )
    pail = cut(
        0.01,
        cone((0.02, -0.09, 0.80), (0.02, -0.09, 0.95), 0.125, 0.155),
        cone((0.02, -0.09, 0.90), (0.02, -0.09, 1.10), 0.11, 0.14),
    )
    pail = both(pail, lambda P: np.abs(P[:, 2] - 0.88) - 0.11)
    return [
        part(
            "stone",
            stone,
            (-0.90, -0.90, 0),
            (0.90, 0.90, 0.74),
            paint(tone, (lambda P: np.maximum(radius(P) - 0.61, above(0.24)(P)), (0.02, 0.03, 0.05), 0.5, 0, 0.03)),
            460,
            0.018,
            texture=0.7,
        ),
        part("snow", cap, (-0.90, -0.90, 0.66), (0.90, 0.90, 0.82), flat(SNOW, 0.9), 300, 0.016, texture=0.5),
        part(
            "frame",
            mix(0.001, post, beam),
            (-0.92, -0.08, 0.30),
            (1.02, 0.08, 1.54),
            grainy(WOOD, DARK),
            220,
            0.0125,
            thin=True,
            texture=0.7,
        ),
        part(
            "rope",
            rope,
            (-0.16, -0.13, 0.94),
            (0.16, 0.13, 1.56),
            flat((0.62, 0.46, 0.26), 0.9),
            180,
            0.0078,
            thin=True,
        ),
        part("pail", pail, (-0.16, -0.27, 0.76), (0.20, 0.09, 1.0), grainy((0.42, 0.22, 0.10), DARK), 160, 0.0085),
    ]


def bench():
    """Somebody has left their shopping."""
    slats = mix(
        0.001,
        *[box((0, y, 0.43), (0.98, 0.058, 0.024), 0.014) for y in (-0.20, -0.06, 0.08)],
        *[box((0, 0.26, z), (0.98, 0.022, 0.060), 0.014) for z in (0.66, 0.84)],
    )
    legs = mirror(
        mix(
            0.02,
            cone((0.78, -0.22, 0.40), (0.80, -0.26, 0.02), 0.032, 0.030),
            cone((0.78, 0.18, 0.40), (0.80, 0.26, 0.02), 0.032, 0.030),
            cone((0.78, 0.18, 0.40), (0.78, 0.30, 0.90), 0.030, 0.024),
            cone((0.78, -0.24, 0.40), (0.78, 0.20, 0.40), 0.030, 0.030),
            cone((0.78, -0.24, 0.40), (0.78, -0.22, 0.60), 0.024, 0.022),
            cone((0.78, -0.22, 0.60), (0.78, 0.24, 0.62), 0.022, 0.022),
        )
    )
    snow = bump(
        mix(
            0.03,
            egg((-0.15, 0.255, 0.915), (0.80, 0.060, 0.050)),
            egg((-0.62, -0.02, 0.46), (0.34, 0.24, 0.060)),
            egg((0.05, 0.03, 0.455), (0.30, 0.17, 0.040)),
        ),
        lambda P: 0.014 * noise(P, 8),
    )
    return [
        part(
            "slats",
            slats,
            (-1.0, -0.28, 0.39),
            (1.0, 0.30, 0.92),
            grainy((0.44, 0.10, 0.04), (0.28, 0.06, 0.025)),
            220,
            0.0105,
            thin=True,
            texture=0.6,
        ),
        part(
            "legs",
            legs,
            (-0.86, -0.32, 0),
            (0.86, 0.34, 0.94),
            flat((0.03, 0.032, 0.04), 0.4, 0.6),
            420,
            0.0092,
            thin=True,
            texture=0.5,
        ),
        part("snow", snow, (-1.0, -0.30, 0.40), (0.72, 0.33, 0.98), flat(SNOW, 0.9), 260, 0.0115, texture=0.5),
    ]


def present(x, y, z, w, d, h, tone, bow, name, turn_=0.0):
    t = lambda f: turn(f, (x, y, z), "z", turn_)
    b = t(box((x, y, z + h / 2), (w / 2, d / 2, h / 2), 0.014))
    tape = t(lambda P: np.minimum(np.abs(P[:, 0] - x), np.abs(P[:, 1] - y)) - 0.030)
    loops = t(
        mix(
            0.008,
            *[
                turn(egg((x + s * 0.062, y, z + h + 0.036), (0.066, 0.030, 0.040)), (x, y, z + h), "z", r)
                for s in (-1, 1)
                for r in (0, 90)
            ],
            ball((x, y, z + h + 0.022), 0.030),
        )
    )
    r = max(w, d) * 0.72
    return [
        part(
            f"{name}box",
            b,
            (x - r, y - r, z),
            (x + r, y + r, z + h),
            paint(flat(tone, 0.35), (tape, bow, 0.3, 0, 0.006)),
            60,
            0.0085,
            texture=0.8,
        ),
        part(
            f"{name}bow",
            loops,
            (x - 0.14, y - 0.14, z + h - 0.01),
            (x + 0.14, y + 0.14, z + h + 0.09),
            flat(bow, 0.3),
            140,
            0.0062,
            thin=True,
            texture=0.8,
        ),
    ]


def presents():
    return [
        *present(-0.20, 0.06, 0, 0.44, 0.36, 0.32, RED, (0.95, 0.70, 0.25), "a", 8),
        *present(0.24, -0.02, 0, 0.34, 0.34, 0.24, (0.05, 0.28, 0.42), WHITE, "b", -14),
        *present(0.02, 0.05, 0.32, 0.26, 0.24, 0.18, (0.06, 0.34, 0.14), (0.85, 0.10, 0.10), "c", 24),
    ]


# --- for sale ---


def crate(heap, tone_lid=None):
    """An open box of slats, 0.86 wide, and what it is full of (reaching to 0.44)."""
    walls = cut(0.004, box((0, 0, 0.13), (0.43, 0.30, 0.13), 0.01), box((0, 0, 0.17), (0.395, 0.265, 0.15), 0.005))
    slots = lambda P: np.maximum(np.abs(np.abs(P[:, 2] - 0.13) - 0.045) - 0.006, -9)
    return [
        part(
            "crate",
            cut(
                0.004,
                walls,
                lambda P: np.maximum(
                    slots(P),
                    0.028 - np.abs(P[:, 2] - 0.13) * 0 - np.maximum(np.abs(P[:, 0]) - 0.415, np.abs(P[:, 1]) - 0.285),
                ),
            ),
            (-0.44, -0.31, 0),
            (0.44, 0.31, 0.27),
            grainy((0.58, 0.34, 0.15), (0.42, 0.22, 0.09)),
            160,
            0.0085,
            texture=0.6,
        ),
        *heap,
    ]


def piled(seed, n, r, squash=1.0, top=0.30):
    """Centres of a heap of round things in a crate."""
    rng = np.random.default_rng(seed)
    at = []
    for i in range(n * 30):
        p = V(rng.uniform(-0.38 + r, 0.38 - r), rng.uniform(-0.25 + r, 0.25 - r), 0)
        p[2] = top - 1.1 * (p[0] ** 2 + 1.8 * p[1] ** 2) + 0.03 * rng.normal()
        if all(np.linalg.norm((p - q) * V(1, 1, 0.6)) > r * 1.55 for q in at):
            at.append(p)
        if len(at) == n:
            break
    return at


def baubles():
    at = piled(3, 17, 0.088)
    tones = [RED, (0.95, 0.62, 0.16), (0.10, 0.32, 0.62), (0.80, 0.82, 0.86)]
    heap = []
    for i, tone in enumerate(tones):
        mine = mix(0.001, *[ball(p, 0.090) for p in at[i::4]])
        heap.append(
            part(
                f"b{i}",
                mine,
                (-0.44, -0.31, 0.12),
                (0.44, 0.31, 0.46),
                flat(tone, 0.10, 0.55),
                220,
                0.0085,
                texture=0.6,
            )
        )
    return crate(heap)


def skeins():
    at = piled(9, 12, 0.110, top=0.28)
    tones = [(0.72, 0.06, 0.07), (0.05, 0.30, 0.45), (0.92, 0.80, 0.55), (0.30, 0.10, 0.36)]
    heap = []
    for i, tone in enumerate(tones):
        mine = [bump(ball((0, 0, 0), 0.108), winding(0.11, 30, 0.012, 20 + j)) for j in range(len(at[i::4]))]
        moved = mix(0.001, *[(lambda f, p: lambda P: f(P - p))(f, p) for f, p in zip(mine, at[i::4])])
        heap.append(
            part(f"s{i}", moved, (-0.44, -0.31, 0.10), (0.44, 0.31, 0.46), flat(tone, 0.9), 240, 0.0078, texture=0.7)
        )
    return crate(heap)


def hearts():
    """Gingerbread, with a message in icing for whoever reads that small."""

    def heart(P):
        x, z = np.abs(P[:, 0]) / 0.17, P[:, 2] / 0.17
        return (np.sqrt(np.maximum((x - 0.48) ** 2 + (z - 0.35) ** 2, 0)) - 0.58) * 0.17 * (z > 0.05) + (
            (x * 0.72 + -z * 0.69 - 0.53) * 0.17
        ) * (z <= 0.05)

    def one(x, y, z, a, out=0.0, deep=0.030):
        return turn(lambda P: np.maximum(heart(P - V(x, y, z)) - out, np.abs(P[:, 1] - y) - deep), (x, y, z), "y", a)

    spots = [
        (-0.26, -0.18, 0.28, 6),
        (0.03, -0.19, 0.30, -8),
        (0.29, -0.17, 0.27, 10),
        (-0.13, 0.0, 0.40, -5),
        (0.17, 0.01, 0.42, 7),
        (-0.28, 0.16, 0.44, 4),
        (0.02, 0.17, 0.48, -6),
        (0.30, 0.17, 0.45, 8),
    ]
    lean = lambda f: turn(f, (0, 0, 0.1), "x", -20)
    dough = lean(mix(0.002, *[one(*s) for s in spots]))
    lines = lean(
        mix(
            0.001,
            *[
                (
                    lambda s: lambda P: np.maximum(
                        np.abs(one(*s, out=-0.030, deep=9)(P)) - 0.011, np.abs(P[:, 1] - s[1] + 0.030) - 0.010
                    )
                )(s)
                for s in spots
            ],
        )
    )
    return crate(
        [
            part("dough", dough, (-0.48, -0.34, 0.08), (0.48, 0.34, 0.68), flat(CRUMB, 0.8), 460, 0.0085),
            part(
                "icing",
                lines,
                (-0.48, -0.36, 0.08),
                (0.48, 0.34, 0.68),
                flat((0.95, 0.92, 0.90), 0.4),
                560,
                0.0058,
                thin=True,
                texture=0.7,
            ),
        ]
    )


def canes():
    """Sticks of sugar in a tall glass."""
    rng = np.random.default_rng(4)
    jar = cut(0.006, tube((0, 0, 0.17), 0.20, 0.17, 0.02), tube((0, 0, 0.22), 0.18, 0.18, 0.02))
    sticks = []
    for i in range(7):
        a = i / 7 * 6.283
        x, y = 0.09 * np.sin(a), 0.09 * np.cos(a)
        ux, uy = np.sin(a) * 0.20 + rng.normal() * 0.03, np.cos(a) * 0.16
        top = V(x + ux * 0.8, y + uy * 0.8, 0.56 + 0.05 * rng.random())
        side = V(np.sin(a + 0.8), np.cos(a + 0.8), 0)
        pts = [V(x, y, 0.06), top] + [
            top + side * 0.065 * (1 - np.cos(t)) + V(0, 0, 0.065 * np.sin(t)) for t in (0.8, 1.6, 2.4, 3.14)
        ]
        sticks += [cone(tuple(p), tuple(q), 0.025, 0.025) for p, q in zip(pts, pts[1:])]
    spiral = lambda P: np.abs(((P[:, 2] * 9 + np.arctan2(P[:, 0], P[:, 1]) * 0.9) % 1) - 0.5) * 0.11 - 0.0275
    return [
        part(
            "jar", jar, (-0.21, -0.21, 0), (0.21, 0.21, 0.35), flat((0.30, 0.42, 0.50), 0.08), 200, 0.0085, texture=0.5
        ),
        part(
            "sticks",
            mix(0.001, *sticks),
            (-0.42, -0.42, 0.04),
            (0.42, 0.42, 0.72),
            paint(flat((0.93, 0.91, 0.88), 0.25), (spiral, RED, 0.25, 0, 0.01)),
            620,
            0.0068,
            thin=True,
        ),
    ]


def mugs():
    """Cocoa, in a row, steaming."""
    at = [(-0.28, -0.10), (0.0, -0.13), (0.28, -0.10), (-0.14, 0.13), (0.15, 0.14)]
    one = lambda x, y: cut(
        0.008,
        mix(
            0.01,
            tube((x, y, 0.10), 0.095, 0.10, 0.012),
            turn(ring((x + 0.115, y, 0.10), 0.050, 0.016, (1, 1, 1)), (x + 0.115, y, 0.10), "x", 90),
        ),
        tube((x, y, 0.19), 0.076, 0.05, 0.006),
    )
    cream = mix(
        0.01,
        *[
            egg((x + dx, y + dy, 0.185), (0.038, 0.036, 0.030))
            for x, y in at
            for dx, dy in ((-0.03, 0.01), (0.03, 0.015), (0, -0.03))
        ],
    )
    cocoa = mix(0.001, *[tube((x, y, 0.145), 0.080, 0.02, 0.004) for x, y in at])
    stars = lambda P: np.maximum(np.abs(((P[:, 2] - 0.02) / 0.075) % 1 - 0.5) * 0.075 - 0.010, -9)
    tray = mix(0.006, box((0, 0, 0.012), (0.46, 0.28, 0.012), 0.01))
    lift = lambda f: lambda P: f(P - V(0, 0, 0.02))
    return [
        part(
            "tray",
            tray,
            (-0.47, -0.29, 0),
            (0.47, 0.29, 0.03),
            grainy((0.50, 0.28, 0.12), DARK),
            50,
            0.0085,
            texture=0.5,
        ),
        part(
            "mug",
            lift(mix(0.001, *[one(x, y) for x, y in at])),
            (-0.40, -0.24, 0.02),
            (0.47, 0.25, 0.23),
            paint(flat(RED, 0.2), (lift(stars), (0.93, 0.90, 0.85), 0.2, 0, 0.004)),
            620,
            0.0068,
            texture=0.7,
        ),
        part(
            "cocoa",
            lift(cocoa),
            (-0.38, -0.24, 0.13),
            (0.38, 0.24, 0.19),
            flat((0.16, 0.06, 0.02), 0.25),
            80,
            0.0068,
            thin=True,
            texture=0.4,
        ),
        part(
            "cream",
            lift(cream),
            (-0.38, -0.24, 0.16),
            (0.38, 0.24, 0.24),
            flat((0.95, 0.92, 0.86), 0.7),
            220,
            0.0058,
            thin=True,
            texture=0.5,
        ),
    ]


def pretzels():
    """On a stand, big as steering wheels."""

    def one(z, y, r=0.155):
        pts = []
        for t in np.linspace(0, 2 * np.pi, 26):
            # A loop that crosses itself at the bottom.
            x = np.sin(t) + 0.0 * t
            pts.append(
                (
                    r * 1.15 * np.sin(t) * (1 + 0.25 * np.cos(t)),
                    y,
                    z + r * 0.9 * np.cos(t) * (1 if np.cos(t) > 0 else 0.85),
                )
            )
        arms = [
            ((-0.10, y - 0.03, z + 0.02), (0.05, y - 0.03, z - 0.11)),
            ((0.10, y - 0.03, z + 0.02), (-0.05, y - 0.03, z - 0.11)),
            ((-0.10, y - 0.03, z + 0.02), (-0.02, y - 0.035, z + 0.075)),
            ((0.10, y - 0.03, z + 0.02), (0.02, y - 0.035, z + 0.075)),
        ]
        return mix(
            0.012,
            *[cone(a, b, 0.034, 0.034) for a, b in zip(pts, pts[1:])],
            *[cone(a, b, 0.028, 0.030) for a, b in arms],
        )

    stand = mix(
        0.006,
        tube((0, 0.05, 0.02), 0.20, 0.02, 0.01),
        cone((0, 0.05, 0.02), (0, 0.05, 0.88), 0.020, 0.018),
        *[cone((0, 0.05, z), (0, -0.16, z + 0.03), 0.014, 0.014) for z in (0.40, 0.80)],
        ball((0, 0.05, 0.90), 0.034),
    )
    salt = lambda P: 0.030 - (noise(P, 48, 6) - 0.55)
    shape = mix(0.001, one(0.68, -0.13), one(0.30, -0.13))
    return [
        part(
            "stand",
            stand,
            (-0.21, -0.19, 0),
            (0.21, 0.26, 0.94),
            flat(GOLD, 0.35, 0.9),
            220,
            0.0078,
            thin=True,
            texture=0.5,
        ),
        part(
            "pretzel",
            shape,
            (-0.26, -0.21, 0.10),
            (0.26, -0.07, 0.88),
            paint(flat((0.48, 0.16, 0.030), 0.28), (salt, (0.95, 0.93, 0.90), 0.6, 0, 0.05)),
            620,
            0.0072,
        ),
    ]


def houses():
    """Two little gingerbread houses, icing for snow."""
    out, white, lights = [], [], []
    for x, y, s, a in ((-0.20, 0.03, 1.0, 10), (0.24, -0.04, 0.78, -16)):
        p = (x, y, 0)
        t = lambda f, p=p, a=a: turn(f, p, "z", a)
        roof = lambda P, x=x, s=s, o=0.0: (np.abs(P[:, 0] - x) * 0.80 + P[:, 2] * 0.60 - 0.318 * s - o)
        out.append(t(both(both(box((x, y, 0.2 * s), (0.155 * s, 0.150 * s, 0.35 * s), 0.008), roof), above(0))))
        slabs = both(
            both(lambda P, r=roof: np.abs(r(P, o=0.016)) - 0.020, lambda P, y=y, s=s: np.abs(P[:, 1] - y) - 0.185 * s),
            above(0.24 * s),
        )
        out.append(t(slabs))
        icing = both(
            both(lambda P, r=roof: np.abs(r(P, o=0.040)) - 0.013, lambda P, y=y, s=s: np.abs(P[:, 1] - y) - 0.19 * s),
            lambda P, s=s: 0.33 * s + 0.03 * np.sin(P[:, 1] * 60) - P[:, 2],
        )
        white.append(t(icing))
        front = y - 0.150 * s
        white.append(
            t(
                mix(
                    0.002,
                    *[
                        cone(
                            (x + 0.045 * s * np.sin(b), front - 0.004, 0.09 * s + 0.07 * s * np.cos(b)),
                            (x + 0.045 * s * np.sin(b + 0.5), front - 0.004, 0.09 * s + 0.07 * s * np.cos(b + 0.5)),
                            0.010,
                            0.010,
                        )
                        for b in np.arange(-1.9, 1.5, 0.5)
                    ],
                )
            )
        )
        lights.append(
            t(
                mix(
                    0.001,
                    ball((x, front - 0.006, 0.27 * s), 0.030 * s),
                    *[ball((x + d * s, front - 0.006, 0.20 * s), 0.018 * s) for d in (-0.10, 0.10)],
                )
            )
        )
    return [
        part(
            "walls", mix(0.001, *out), (-0.44, -0.24, 0), (0.48, 0.26, 0.60), flat(CRUMB, 0.8), 300, 0.0078, texture=0.9
        ),
        part(
            "icing",
            mix(0.001, *white),
            (-0.46, -0.26, 0),
            (0.50, 0.28, 0.66),
            flat((0.95, 0.93, 0.91), 0.45),
            460,
            0.0062,
            texture=0.7,
        ),
        part(
            "sweets",
            mix(0.001, *lights),
            (-0.40, -0.26, 0.10),
            (0.44, -0.04, 0.34),
            flat(RED, 0.2),
            120,
            0.0055,
            thin=True,
            texture=0.5,
        ),
    ]


# --- behind the counter ---


def keeper(hair, coat, apron, extra, tone=SKIN, old=False):
    """From the waist up is all anybody sees of them: 1.72 tall, hands on the counter at 1.0."""
    head = mix(
        0.05,
        egg((0, 0, 1.40), (0.255, 0.245, 0.265)),
        egg((0, -0.03, 1.27), (0.20, 0.19, 0.13)),
        mirror(ball((0.255, 0.01, 1.38), 0.050)),
        egg((0, -0.255, 1.365), (0.052, 0.050, 0.044)),
    )
    body = mix(
        0.08,
        cone((0, 0.02, 0.0), (0, 0.02, 0.95), 0.36, 0.235, 0.85),
        mirror(cone((0.22, 0.01, 1.00), (0.12, 0.01, 1.04), 0.105, 0.12)),
    )
    arm = mirror(
        mix(
            0.03,
            cone((0.27, 0, 0.99), (0.37, -0.10, 0.76), 0.095, 0.085),
            cone((0.37, -0.10, 0.76), (0.27, -0.36, 0.84), 0.082, 0.072),
        )
    )
    hand = mirror(mix(0.02, egg((0.255, -0.415, 0.85), (0.062, 0.075, 0.050))))
    eye = mirror(ball((0.092, -0.222, 1.425), 0.030))
    glint = mirror(ball((0.100, -0.248, 1.438), 0.010))
    rosy = mirror(ball((0.155, -0.195, 1.33), 0.045))
    front = lambda P: np.maximum(np.maximum(np.abs(P[:, 0]) - 0.20 - 0.10 * (0.9 - P[:, 2]), P[:, 1]), P[:, 2] - 0.90)
    return [
        part(
            "head",
            head,
            (-0.31, -0.32, 1.12),
            (0.31, 0.26, 1.68),
            paint(
                flat(tone, 0.5),
                (rosy, (0.85, 0.22, 0.16), 0.5, 0, 0.05),
                (eye, (0.012, 0.010, 0.010), 0.1, 0, 0.006),
                (glint, (1, 1, 1), 0.1, 0, 0.004),
            ),
            420,
            0.0085,
            texture=1.5,
        ),
        part(
            "body",
            both(body, above(0.45)),
            (-0.38, -0.34, 0.45),
            (0.38, 0.36, 1.16),
            paint(flat(coat, 0.85), (front, apron, 0.85, 0, 0.008)),
            260,
            0.0125,
            texture=0.8,
        ),
        part("arm", arm, (-0.48, -0.46, 0.64), (0.48, 0.12, 1.10), flat(coat, 0.85), 260, 0.0105, texture=0.6),
        part("hand", hand, (-0.33, -0.50, 0.79), (0.33, -0.33, 0.91), flat(tone, 0.5), 120, 0.0075, thin=True),
        *hair(),
        *extra(),
    ]


def baker():
    """Moustache by nature, hat by trade."""
    hat = mix(
        0.03,
        bump(tube((0, 0.01, 1.66), 0.235, 0.075, 0.02), lambda P: 0.006 * np.sin(around(P) * 30)),
        egg((-0.10, 0, 1.80), (0.17, 0.17, 0.12)),
        egg((0.11, 0.02, 1.81), (0.16, 0.17, 0.12)),
        egg((0.01, -0.07, 1.84), (0.17, 0.15, 0.12)),
    )
    tache = mirror(
        mix(
            0.01,
            egg((0.050, -0.268, 1.312), (0.065, 0.032, 0.028)),
            cone((0.08, -0.262, 1.312), (0.155, -0.222, 1.345), 0.022, 0.009),
        )
    )
    brow = mirror(cone((0.055, -0.235, 1.490), (0.135, -0.208, 1.500), 0.015, 0.011))
    return keeper(
        lambda: [
            part("hat", hat, (-0.29, -0.26, 1.58), (0.29, 0.25, 1.97), flat((0.90, 0.89, 0.87), 0.85), 320, 0.0098)
        ],
        (0.80, 0.78, 0.74),
        (0.66, 0.05, 0.05),
        lambda: [
            part(
                "tache",
                mix(0.001, tache, brow),
                (-0.18, -0.32, 1.27),
                (0.18, -0.19, 1.53),
                flat((0.10, 0.045, 0.02), 0.6),
                200,
                0.0055,
                thin=True,
            )
        ],
    )


def knitter():
    """Sells wool. Saw the whole thing."""
    hair = mix(
        0.03,
        cut(0.02, egg((0, 0.035, 1.44), (0.285, 0.265, 0.270)), egg((0, -0.27, 1.34), (0.235, 0.21, 0.21))),
        ball((0, 0.05, 1.755), 0.115),
    )
    hair = bump(both(hair, above(1.25)), lambda P: 0.008 * np.sin(around(P) * 24 + P[:, 2] * 20))
    rims = mix(
        0.003,
        mirror(turn(ring((0.095, -0.262, 1.415), 0.066, 0.011), (0.095, -0.262, 1.415), "x", 90)),
        cone((-0.03, -0.268, 1.42), (0.03, -0.268, 1.42), 0.009, 0.009),
    )
    pins = mix(
        0.002,
        cone((-0.20, 0.03, 1.70), (0.18, 0.06, 1.86), 0.012, 0.012),
        cone((0.20, 0.03, 1.70), (-0.18, 0.06, 1.86), 0.012, 0.012),
    )
    shawl = bump(
        mix(
            0.04,
            ring((0, 0.01, 1.05), 0.235, 0.085, (1, 0.9, 1)),
            cone((0, -0.22, 1.0), (0, -0.30, 0.78), 0.09, 0.03, 0.6),
        ),
        lambda P: 0.007 * np.abs(np.sin(around(P) * 20)) + 0.004 * np.sin(P[:, 2] * 110),
    )
    return keeper(
        lambda: [
            part("hair", hair, (-0.31, -0.25, 1.24), (0.31, 0.32, 1.89), flat((0.72, 0.72, 0.76), 0.7), 380, 0.0098)
        ],
        (0.16, 0.10, 0.30),
        (0.84, 0.78, 0.68),
        lambda: [
            part(
                "rims",
                mix(0.001, rims, pins),
                (-0.22, -0.29, 1.33),
                (0.22, 0.09, 1.89),
                flat(GOLD, 0.25, 1),
                320,
                0.0050,
                thin=True,
            ),
            part("shawl", shawl, (-0.34, -0.35, 0.74), (0.34, 0.30, 1.16), flat((0.70, 0.12, 0.22), 0.92), 300, 0.0095),
        ],
        (0.88, 0.58, 0.44),
    )


CAST = {
    f.__name__: f
    for f in (
        wool,
        gold,
        fringe,
        tree,
        star,
        fir,
        snowman,
        barrel,
        well,
        bench,
        presents,
        baubles,
        skeins,
        hearts,
        canes,
        mugs,
        pretzels,
        houses,
        baker,
        knitter,
    )
}
