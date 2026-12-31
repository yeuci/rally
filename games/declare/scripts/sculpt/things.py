"""What goes into the suitcases of Nothing to Declare, each a list of parts. Not run by itself: tooling/clay/sheet.py
bakes them onto one texture and xray.py looks through them.

A thing lies flat as it does in the case, seen from above: x right, y towards the lid, z up from the bottom of the case.
Its outline is the one in client/src/things.ts.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import GOLD, STEEL, WHITE, Part, flat, paint

BONES = ()
CREAM = (0.86, 0.74, 0.55)
RED = (0.72, 0.035, 0.03)
DARK = (0.03, 0.032, 0.04)
WOOD = (0.36, 0.15, 0.055)


def part(name, shape, lo, hi, paint, triangles, voxel=0.011, **more):
    # A little room round it: what reaches the box is cut off flat there.
    return Part(name, shape, [v - 0.05 for v in lo], [v + 0.05 for v in hi], paint, BONES, triangles, voxel, **more)


def squash(f, k, z=0.0):
    """`f` flattened to `k` of its height, around height z."""

    def g(P):
        q = P.copy()
        q[:, 2] = (q[:, 2] - z) / k + z
        return f(q) * min(1, k)

    return g


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
left_of = lambda x: lambda P: P[:, 0] - x
capsule = lambda ax, ay, bx, by, r, z=0.0, end=None: cone((ax, ay, z), (bx, by, z), r, end or r)
lying = lambda f, at: turn(f, at, "x", 90)


def slab(outline, z, half, r=0.02):
    """A flat shape: `outline` is a distance in x and y."""

    def f(P):
        a, b = outline(P) + r, np.abs(P[:, 2] - z) - half + r
        return np.minimum(np.maximum(a, b), 0) + np.hypot(np.maximum(a, 0), np.maximum(b, 0)) - r

    return f


def pill(ax, ay, bx, by, r):
    a, b = V(ax, ay), V(bx, by)
    ab = b - a
    long = max(float(ab @ ab), 1e-9)

    def f(P):
        q = P[:, :2] - a
        t = np.clip(q @ ab / long, 0, 1)
        return np.linalg.norm(q - t[:, None] * ab, axis=1) - r

    return f


def pan():
    at = (-0.3, 0)
    dish = cut(0.02, tube((*at, 0.13), 0.5, 0.13, 0.05), tube((*at, 0.21), 0.445, 0.165, 0.05))
    radius = lambda P: np.hypot(P[:, 0] - at[0], P[:, 1] - at[1])
    dish = mix(0.02, dish, slab(pill(0.10, 0, 0.32, 0, 0.055), 0.2, 0.03, 0.015))
    inside = lambda P: np.maximum(radius(P) - 0.462, 0.012 - P[:, 2])
    grooves = lambda P: 0.0016 * np.sin(radius(P) * 130) * (radius(P) < 0.42) * (P[:, 2] > 0.02)
    grip = mix(
        0.02, slab(pill(0.36, 0, 0.93, 0, 0.082), 0.215, 0.05, 0.04), slab(pill(0.3, 0, 0.42, 0, 0.066), 0.21, 0.04)
    )
    grip = cut(0.012, grip, tube((0.92, 0, 0.215), 0.036, 0.2, 0.0))
    rivets = mix(0.001, ball((0.13, 0.028, 0.225), 0.016), ball((0.13, -0.028, 0.225), 0.016))
    copper = flat((0.80, 0.30, 0.13), 0.24, 1)
    return [
        part(
            "dish",
            bump(dish, grooves),
            (-0.84, -0.54, -0.03),
            (0.36, 0.54, 0.3),
            paint(copper, (inside, (0.05, 0.05, 0.055), 0.34, 0.6, 0.01)),
            1100,
        ),
        part("grip", grip, (0.26, -0.13, 0.13), (1.06, 0.13, 0.3), flat(DARK, 0.42), 420),
        part("rivets", rivets, (0.08, -0.07, 0.19), (0.18, 0.07, 0.26), flat(STEEL, 0.25, 1), 60, 0.005, thin=True),
    ]


def teapot():
    z = 0.32
    body = squash(mix(0.05, egg((0, -0.03, z), (0.43, 0.38, 0.43)), egg((0, -0.16, z), (0.36, 0.26, 0.36))), 0.74, z)
    foot = squash(lying(tube((0, -0.40, z), 0.25, 0.035, 0.015), (0, -0.40, z)), 0.74, z)
    lid = squash(
        mix(
            0.02,
            both(egg((0, 0.24, z), (0.27, 0.2, 0.27)), lambda P: 0.31 - P[:, 1]),
            lying(tube((0, 0.31, z), 0.27, 0.018, 0.012), (0, 0.31, z)),
        ),
        0.74,
        z,
    )
    knob = ball((0, 0.47, z), 0.062)
    spout = mix(
        0.04, cone((0.34, -0.08, z), (0.56, 0.06, z), 0.13, 0.085), cone((0.56, 0.06, z), (0.72, 0.29, z), 0.085, 0.055)
    )
    spout = cut(0.012, spout, ball((0.755, 0.34, z), 0.055))
    handle = both(ring((-0.42, 0.0, z), 0.19, 0.042), left_of(-0.33))
    petals = lambda P: np.minimum.reduce(
        [
            np.hypot(P[:, 0] - 0.105 * np.cos(a), P[:, 1] + 0.07 - 0.105 * np.sin(a)) - 0.056
            for a in np.arange(6) * np.pi / 3 + 0.3
        ]
    )
    middle = lambda P: np.hypot(P[:, 0], P[:, 1] + 0.07) - 0.052
    top = lambda f: lambda P: np.maximum(f(P), z - P[:, 2])
    enamel = flat((0.03, 0.22, 0.36), 0.16)
    rim = lambda P: np.abs(P[:, 1] - 0.292) - 0.013
    return [
        part(
            "body",
            mix(0.015, body, foot),
            (-0.46, -0.48, -0.03),
            (0.46, 0.36, 0.68),
            paint(enamel, (top(petals), WHITE, 0.2, 0, 0.012), (top(middle), (0.95, 0.55, 0.06), 0.2, 0, 0.012)),
            1000,
        ),
        part(
            "lid",
            mix(0.015, lid, knob),
            (-0.31, 0.26, 0.0),
            (0.31, 0.56, 0.64),
            paint(enamel, (rim, GOLD, 0.25, 1, 0.008), (grow(knob, 0.008), GOLD, 0.25, 1, 0.008)),
            420,
        ),
        part("spout", spout, (0.18, -0.24, 0.16), (0.82, 0.4, 0.48), enamel, 360),
        part("handle", handle, (-0.68, -0.26, 0.24), (-0.3, 0.26, 0.4), flat(GOLD, 0.25, 1), 320, 0.009, thin=True),
    ]


def wrench():
    z = 0.09
    bar = slab(pill(-0.5, 0, 0.5, 0, 0.078), z, 0.05, 0.025)
    channel = slab(pill(-0.36, 0, 0.36, 0, 0.044), z + 0.052, 0.02, 0.012)
    jaw = slab(pill(0.62, 0, 0.62, 0, 0.2), z, 0.07, 0.025)
    mouth = turn(box((0.76, 0, z), (0.17, 0.088, 0.2), 0.02), (0.62, 0, z), "z", 14)
    eye = slab(pill(-0.6, 0, -0.6, 0, 0.17), z, 0.075, 0.025)
    a = lambda P: np.arctan2(P[:, 1], P[:, 0] + 0.6)
    nut = lambda P: np.maximum(
        np.hypot(P[:, 0] + 0.6, P[:, 1]) - 0.098 - 0.010 * np.cos(a(P) * 12), np.abs(P[:, 2] - z) - 0.2
    )
    shape = cut(0.008, cut(0.012, cut(0.012, mix(0.05, bar, jaw, eye), channel), mouth), nut)
    chrome = flat((0.66, 0.68, 0.72), 0.2, 1)
    return [
        part(
            "wrench",
            shape,
            (-0.8, -0.24, -0.02),
            (0.86, 0.24, 0.2),
            paint(chrome, (channel, (0.30, 0.32, 0.36), 0.5, 1, 0.01)),
            1100,
            0.009,
        )
    ]


def clock():
    r = lambda P: np.hypot(P[:, 0], P[:, 1])
    body = cut(0.012, tube((0, 0, 0.15), 0.4, 0.15, 0.07), tube((0, 0, 0.32), 0.335, 0.06, 0.01))
    feet = mirror(cone((0.22, -0.3, 0.13), (0.30, -0.45, 0.13), 0.045, 0.03))
    face = tube((0, 0, 0.255), 0.335, 0.012, 0.004)
    hand = lambda a, long, w: lambda P: np.maximum(pill(0, 0, long * np.sin(a), long * np.cos(a), w)(P), 0.2 - P[:, 2])

    def ticks(P):
        a = np.arctan2(P[:, 0], P[:, 1]) * 12 / (2 * np.pi)
        off = np.abs(a - np.round(a)) * 2 * np.pi / 12 * r(P)
        big = np.round(a) % 3 == 0
        return np.maximum(off - np.where(big, 0.017, 0.009), np.abs(r(P) - 0.275) - np.where(big, 0.042, 0.026))

    bells = mirror(
        squash(
            both(ball((0.24, 0.40, 0.16), 0.17), lambda P: 0.36 - P[:, 1] * 0.88 - np.abs(P[:, 0]) * 0.36), 0.85, 0.16
        )
    )
    caps = mirror(ball((0.292, 0.548, 0.16), 0.032))
    hammer = mix(
        0.012,
        cone((0, 0.36, 0.16), (0, 0.50, 0.16), 0.016, 0.016),
        cone((-0.045, 0.51, 0.16), (0.045, 0.51, 0.16), 0.032, 0.032),
    )
    loop = both(ring((0, 0.42, 0.16), 0.2, 0.016), lambda P: 0.50 - P[:, 1])
    dial = paint(
        flat((0.93, 0.90, 0.80), 0.16),
        (ticks, DARK, 0.2, 0, 0.006),
        (hand(-1.05, 0.15, 0.019), DARK, 0.2, 0, 0.006),
        (hand(0.95, 0.225, 0.013), DARK, 0.2, 0, 0.006),
        (hand(3.3, 0.14, 0.008), RED, 0.2, 0, 0.006),
        (lambda P: r(P) - 0.03, RED, 0.2, 0, 0.006),
    )
    brass = flat(GOLD, 0.2, 1)
    return [
        part(
            "body",
            mix(0.02, body, feet),
            (-0.44, -0.52, -0.03),
            (0.44, 0.44, 0.34),
            paint(flat(RED, 0.2), (lambda P: np.abs(r(P) - 0.352) - 0.02 + 10 * (P[:, 2] < 0.27), GOLD, 0.2, 1, 0.01)),
            900,
        ),
        part("face", face, (-0.38, -0.38, 0.22), (0.38, 0.38, 0.3), dial, 160, 0.007, texture=1.3),
        part("bells", mix(0.004, bells, caps), (-0.46, 0.2, -0.02), (0.46, 0.62, 0.36), brass, 640, 0.009),
        part(
            "hammer",
            mix(0.004, hammer, loop),
            (-0.26, 0.32, 0.1),
            (0.26, 0.68, 0.22),
            flat(STEEL, 0.25, 1),
            380,
            0.007,
            thin=True,
        ),
    ]


def book():
    cover = lambda z: slab(
        lambda P: np.maximum(np.abs(P[:, 0]) - 0.36, np.abs(P[:, 1]) - 0.51) - 0.012, z, 0.018, 0.012
    )
    spine = both(
        both(cone((-0.33, -0.6, 0.145), (-0.33, 0.6, 0.145), 0.145, 0.145), lambda P: np.abs(P[:, 1]) - 0.522),
        left_of(-0.29),
    )
    ribs = lambda P: 0.012 * np.exp(-(((np.abs(np.abs(P[:, 1]) - 0.17) - 0.13) / 0.016) ** 2)) * (P[:, 0] < -0.3)
    frame = lambda P: np.abs(np.maximum(np.abs(P[:, 0] - 0.03) - 0.25, np.abs(P[:, 1]) - 0.40)) - 0.009
    globe = lambda P: np.minimum(
        np.abs(np.hypot(P[:, 0] - 0.03, P[:, 1] - 0.1) - 0.15) - 0.011,
        np.minimum(
            np.abs(np.hypot((P[:, 0] - 0.03) / 0.5, P[:, 1] - 0.1) - 0.15) * 0.6 - 0.008,
            np.where(
                np.hypot(P[:, 0] - 0.03, P[:, 1] - 0.1) < 0.15,
                np.minimum(np.abs(P[:, 1] - 0.1), np.abs(P[:, 0] - 0.03)) - 0.007,
                1,
            ),
        ),
    )
    lines = lambda P: np.minimum(
        np.maximum(np.abs(P[:, 1] + 0.16) - 0.022, np.abs(P[:, 0] - 0.03) - 0.17),
        np.maximum(np.abs(P[:, 1] + 0.25) - 0.014, np.abs(P[:, 0] - 0.03) - 0.11),
    )
    gold = lambda P: np.where(P[:, 2] > 0.27, np.minimum(np.minimum(frame(P), globe(P)), lines(P)), 1)
    shape = bump(
        mix(0.012, cover(0.018), cover(0.272), cut(0.01, spine, box((-0.12, 0, 0.145), (0.22, 0.7, 0.108), 0.02))), ribs
    )
    shape = bump(shape, lambda P: -0.004 * np.clip(-gold(P) / 0.004, 0, 1) + 0.0012 * noise(P, 60))
    pages = box((0.0, 0, 0.145), (0.335, 0.488, 0.118), 0.012)
    leaves = lambda P: 0.003 * np.sin(P[:, 2] * 260 + noise(P, 8))
    return [
        part(
            "cover",
            shape,
            (-0.5, -0.56, -0.02),
            (0.4, 0.56, 0.31),
            paint(flat((0.035, 0.17, 0.10), 0.55), (gold, GOLD, 0.28, 1, 0.006)),
            700,
            0.009,
            texture=1.2,
        ),
        part(
            "pages",
            bump(pages, leaves),
            (-0.36, -0.52, 0.01),
            (0.36, 0.52, 0.28),
            flat(CREAM, 0.85),
            100,
            0.012,
            texture=0.6,
        ),
    ]


def ham():
    z = 0.27
    meat = squash(
        mix(0.12, egg((-0.17, 0, z), (0.40, 0.375, 0.34)), cone((0.02, 0, z), (0.30, 0, z), 0.27, 0.135)), 0.88, z
    )
    score = lambda P: np.minimum(
        np.abs(((P[:, 0] + P[:, 1]) / 0.15) % 1 - 0.5), np.abs(((P[:, 0] - P[:, 1]) / 0.15) % 1 - 0.5)
    )
    cuts = lambda P: -0.014 * np.exp(-((score(P) / 0.10) ** 2)) * np.clip((P[:, 0] + 0.42) / 0.1, 0, 1)
    bone = mix(
        0.03,
        cone((0.2, 0, z), (0.66, 0, z), 0.062, 0.055),
        ball((0.71, 0.048, z), 0.068),
        ball((0.71, -0.048, z), 0.068),
    )
    slice_ = lambda P: P[:, 0] + 0.47 + 0.02 * noise(P, 6)
    meat = bump(both(meat, lambda P: -0.50 - P[:, 0]), lambda P: cuts(P) + 0.004 * noise(P, 14))
    glaze = lambda P: score(P) * 0.15 - 0.012
    skin = paint(
        flat((0.60, 0.15, 0.045), 0.27),
        (glaze, (0.30, 0.05, 0.015), 0.35, 0, 0.05),
        (slice_, (0.80, 0.27, 0.22), 0.4, 0, 0.012),
    )
    return [
        part("meat", meat, (-0.62, -0.42, -0.06), (0.5, 0.42, 0.62), skin, 1100),
        part("bone", bone, (0.2, -0.16, 0.14), (0.82, 0.16, 0.4), flat((0.88, 0.80, 0.64), 0.4), 380, 0.009),
    ]


def baguette():
    z = 0.145
    loaf = squash(cone((-0.84, 0, z), (0.84, 0, z), 0.168, 0.168), 0.86, z)
    loaf = lambda P, f=loaf: f(P) + 0.09 * np.clip(np.abs(P[:, 0]) - 0.6, 0, 1) ** 1.5
    u = lambda P: (P[:, 0] + P[:, 1] * 0.9) / 0.29
    near = lambda P: np.abs(u(P) - np.round(u(P)))
    slash = lambda P: np.maximum(
        near(P) * 0.29 - 0.045 * np.clip(1 - (P[:, 1] / 0.13) ** 2, 0, 1),
        np.maximum(np.abs(P[:, 0]) - 0.80, z - P[:, 2]),
    )
    open_ = lambda P: -0.028 * np.exp(-((np.maximum(slash(P), 0) / 0.02) ** 2)) + 0.016 * np.exp(
        -(((slash(P) - 0.03) / 0.018) ** 2)
    )
    crust = paint(
        flat((0.62, 0.27, 0.07), 0.6),
        (lambda P: 0.07 - P[:, 2] + 0.12, (0.42, 0.15, 0.035), 0.55, 0, 0.12),
        (slash, (0.88, 0.66, 0.36), 0.8, 0, 0.03),
    )
    return [
        part(
            "loaf",
            bump(loaf, lambda P: open_(P) + 0.005 * noise(P, 16)),
            (-1.05, -0.21, -0.03),
            (1.05, 0.21, 0.34),
            crust,
            1300,
        )
    ]


def teddy():
    fur = lambda P: 0.010 * noise(P, 22) + 0.006 * noise(P, 45, 3)
    head = mix(
        0.03, squash(ball((0, 0.29, 0.25), 0.25), 0.9, 0.25), mirror(egg((0.19, 0.49, 0.22), (0.105, 0.105, 0.07)))
    )
    head = cut(0.03, head, mirror(egg((0.195, 0.50, 0.30), (0.06, 0.06, 0.05))))
    body = squash(egg((0, -0.18, 0.24), (0.31, 0.33, 0.29)), 0.85, 0.24)
    limbs = mirror(
        mix(
            0.02,
            cone((0.22, 0.02, 0.24), (0.37, -0.05, 0.25), 0.105, 0.12),
            cone((0.17, -0.42, 0.2), (0.21, -0.52, 0.24), 0.13, 0.135),
        )
    )
    snout = egg((0, 0.235, 0.45), (0.115, 0.09, 0.085))
    pads = mirror(egg((0.215, -0.545, 0.345), (0.085, 0.085, 0.05)))
    tummy = egg((0, -0.20, 0.5), (0.19, 0.21, 0.06))
    eyes = mirror(ball((0.095, 0.335, 0.455), 0.032))
    nose = egg((0, 0.265, 0.535), (0.045, 0.032, 0.026))
    mouth = lambda P: np.maximum(
        np.minimum(pill(0, 0.25, 0, 0.20, 0.006)(P), mirror(lambda Q: pill(0, 0.20, 0.045, 0.175, 0.006)(Q))(P)),
        0.45 - P[:, 2],
    )
    bow = mix(
        0.015,
        mirror(squash(cone((0.03, 0.055, 0.47), (0.14, 0.06, 0.45), 0.03, 0.085), 0.7, 0.46)),
        ball((0, 0.055, 0.485), 0.042),
    )
    brown, pale = (0.42, 0.175, 0.055), (0.80, 0.52, 0.27)
    return [
        part(
            "fur",
            bump(mix(0.025, head, body, limbs), fur),
            (-0.54, -0.7, -0.05),
            (0.54, 0.66, 0.56),
            paint(
                flat(brown, 0.95),
                (grow(pads, 0.01), pale, 0.95, 0, 0.03),
                (tummy, pale, 0.95, 0, 0.05),
                (mirror(egg((0.195, 0.50, 0.29), (0.062, 0.062, 0.06))), pale, 0.95, 0, 0.03),
            ),
            1700,
            0.012,
        ),
        part(
            "snout",
            bump(snout, lambda P: 0.006 * noise(P, 30)),
            (-0.15, 0.12, 0.34),
            (0.15, 0.35, 0.56),
            paint(flat(pale, 0.95), (mouth, DARK, 0.7, 0, 0.006)),
            160,
            0.008,
        ),
        part(
            "eyes",
            mix(0.001, eyes, nose),
            (-0.16, 0.2, 0.4),
            (0.16, 0.4, 0.58),
            flat((0.012, 0.01, 0.01), 0.1),
            200,
            0.006,
            thin=True,
        ),
        part("bow", bow, (-0.27, -0.06, 0.36), (0.27, 0.18, 0.56), flat(RED, 0.6), 260, 0.008, thin=True),
    ]


def duck():
    z = 0.27
    body = squash(
        mix(0.08, egg((0, -0.09, z), (0.42, 0.29, 0.31)), cone((-0.28, 0.0, z), (-0.45, 0.14, z), 0.14, 0.05)), 0.85, z
    )
    head = squash(ball((0.25, 0.28, z), 0.212), 0.95, z)
    wing = mix(
        0.03,
        egg((-0.06, -0.06, 0.48), (0.21, 0.13, 0.07)),
        cone((-0.15, -0.02, 0.485), (-0.27, 0.06, 0.45), 0.06, 0.03),
    )
    feathers = (
        lambda P: -0.010
        * np.exp(-((((P[:, 0] + 0.8 * P[:, 1]) * 9 % 1 - 0.5) / 0.12) ** 2))
        * (P[:, 0] < -0.08)
        * (wing(P) < 0.02)
    )
    beak = mix(
        0.012,
        squash(cone((0.42, 0.26, z), (0.53, 0.275, z), 0.075, 0.035), 0.9, z),
        squash(cone((0.42, 0.225, z), (0.50, 0.215, z), 0.06, 0.03), 0.9, z),
    )
    eye = egg((0.30, 0.335, 0.452), (0.04, 0.052, 0.022))
    pupil = lambda P: np.maximum(np.hypot(P[:, 0] - 0.308, P[:, 1] - 0.332) - 0.028, z - P[:, 2])
    shine = lambda P: np.hypot(P[:, 0] - 0.318, P[:, 1] - 0.346) - 0.010
    yellow = flat((0.95, 0.55, 0.02), 0.24)
    return [
        part(
            "body", bump(mix(0.045, body, head, wing), feathers), (-0.54, -0.42, -0.03), (0.52, 0.53, 0.6), yellow, 1300
        ),
        part("beak", beak, (0.33, 0.12, 0.15), (0.6, 0.38, 0.39), flat((0.88, 0.17, 0.015), 0.3), 220, 0.008),
        part(
            "eye",
            eye,
            (0.24, 0.26, 0.41),
            (0.36, 0.41, 0.49),
            paint(flat(WHITE, 0.12), (pupil, (0.01, 0.01, 0.012), 0.1, 0, 0.005), (shine, (1, 1, 1), 0.1, 0, 0.004)),
            90,
            0.005,
            thin=True,
        ),
    ]


def bottle():
    z = 0.2
    body = squash(cone((0, -0.31, z), (0, 0.18, z), 0.235, 0.235), 0.8, z)
    body = mix(0.05, both(body, lambda P: -0.525 - P[:, 1]), lying(tube((0, 0.36, z), 0.085, 0.06, 0.01), (0, 0.36, z)))
    turned = lambda y, r, h: lying(tube((0, y, z), r, h, 0.014), (0, y, z))
    pump = mix(
        0.012,
        turned(0.44, 0.112, 0.045),
        turned(0.53, 0.04, 0.07),
        squash(cone((-0.03, 0.60, z), (0.13, 0.59, z), 0.055, 0.032), 0.8, z),
    )
    grip = lambda P: 0.004 * np.sin(np.arctan2(P[:, 0], P[:, 2] - z) * 26) * (P[:, 1] < 0.49)
    label = lambda P: np.maximum(np.maximum(np.abs(P[:, 0]) - 0.17, np.abs(P[:, 1] + 0.12) - 0.215), z - P[:, 2])
    drop = lambda P: np.maximum(
        mix(0.03, lambda Q: np.hypot(Q[:, 0], Q[:, 1] + 0.10) - 0.07, lambda Q: pill(0, -0.05, 0, 0.045, 0.012)(Q))(P),
        z - P[:, 2],
    )
    text = lambda P: np.maximum(
        np.minimum(
            np.maximum(np.abs(P[:, 1] + 0.225) - 0.014, np.abs(P[:, 0]) - 0.12),
            np.maximum(np.abs(P[:, 1] + 0.27) - 0.009, np.abs(P[:, 0]) - 0.08),
        ),
        z - P[:, 2],
    )
    return [
        part(
            "body",
            body,
            (-0.28, -0.58, -0.02),
            (0.28, 0.44, 0.44),
            paint(
                flat((0.015, 0.42, 0.34), 0.18),
                (label, WHITE, 0.35, 0, 0.008),
                (drop, (0.02, 0.40, 0.55), 0.3, 0, 0.007),
                (text, (0.03, 0.12, 0.16), 0.35, 0, 0.005),
            ),
            700,
            texture=1.1,
        ),
        part("pump", bump(pump, grip), (-0.15, 0.36, 0.06), (0.2, 0.7, 0.34), flat(WHITE, 0.3), 420, 0.008),
    ]


def flipflop():
    waist = lambda P: 0.035 * np.exp(-(((P[:, 1] + 0.10) / 0.16) ** 2))
    foot = lambda P: pill(0, -0.45, 0, 0.42, 0.215)(P) + waist(P)
    sole = slab(foot, 0.07, 0.07, 0.03)
    dents = lambda P: 0.004 * np.sin(P[:, 0] * 75) * np.sin(P[:, 1] * 75) * (P[:, 2] > 0.12) - 0.010 * np.exp(
        -(((P[:, 1] - 0.34) ** 2 + P[:, 0] ** 2) / 0.02)
    ) * (P[:, 2] > 0.1)
    layer = lambda P: np.abs(P[:, 2] - 0.07) - 0.017
    stripes = lambda P: np.maximum(np.abs(((P[:, 1] + 0.3 * P[:, 0]) * 5) % 1 - 0.5) * 0.2 - 0.045, 0.12 - P[:, 2])
    strap = mirror(
        mix(
            0.02,
            cone((0.0, 0.34, 0.17), (0.085, 0.20, 0.235), 0.03, 0.038),
            cone((0.085, 0.20, 0.235), (0.185, -0.02, 0.17), 0.038, 0.034),
            cone((0.185, -0.02, 0.17), (0.20, -0.09, 0.10), 0.034, 0.026),
        )
    )
    flower = (
        lambda P: np.hypot(P[:, 0], P[:, 1] - 0.27) - 0.062 - 0.022 * np.cos(np.arctan2(P[:, 1] - 0.27, P[:, 0]) * 5)
    )
    bloom = both(slab(flower, 0.25, 0.022, 0.015), below(1))
    return [
        part(
            "sole",
            bump(sole, dents),
            (-0.25, -0.7, -0.02),
            (0.25, 0.68, 0.17),
            paint(
                flat((0.96, 0.50, 0.04), 0.75),
                (stripes, (0.03, 0.42, 0.50), 0.75, 0, 0.01),
                (layer, WHITE, 0.7, 0, 0.008),
            ),
            700,
        ),
        part(
            "strap",
            strap,
            (-0.26, -0.15, 0.06),
            (0.26, 0.4, 0.29),
            flat((0.86, 0.05, 0.12), 0.35),
            460,
            0.009,
            thin=True,
        ),
        part(
            "flower",
            mix(0.004, bloom, ball((0, 0.27, 0.27), 0.03)),
            (-0.1, 0.17, 0.21),
            (0.1, 0.37, 0.32),
            paint(
                flat(WHITE, 0.4),
                (lambda P: np.hypot(P[:, 0], P[:, 1] - 0.27) - 0.034, (0.95, 0.55, 0.03), 0.4, 0, 0.008),
            ),
            160,
            0.006,
            thin=True,
        ),
    ]


def goggles():
    r = lambda P: np.hypot((np.abs(P[:, 0]) - 0.32) * 0.96, P[:, 1] * 1.12)
    cup = lambda P: np.maximum(
        np.abs(r(P) - 0.215) - 0.045 + 0.10 * np.clip(P[:, 2] - 0.13, 0, 1), np.abs(P[:, 2] - 0.12) - 0.10
    )
    cup = grow(lambda P, f=cup: f(P) + 0.02, 0.02)
    bridge = mix(
        0.02,
        cone((-0.09, 0.02, 0.15), (0.0, 0.055, 0.17), 0.034, 0.03),
        cone((0.0, 0.055, 0.17), (0.09, 0.02, 0.15), 0.03, 0.034),
    )
    lens = lambda P: grow(
        lambda Q: np.maximum(r(Q) - 0.188, np.abs(Q[:, 2] - 0.155 - 0.05 * (1 - (r(Q) / 0.2) ** 2)) - 0.012), 0.004
    )(P)
    lugs = mirror(box((0.585, 0, 0.10), (0.035, 0.065, 0.045), 0.02))
    band = lambda P: np.maximum(
        np.abs(np.hypot(P[:, 0] / 1.0, (P[:, 1] + 0.02) / 0.36) - 0.575) * 0.4 - 0.014,
        np.maximum(np.abs(P[:, 2] - 0.05) - 0.045, P[:, 1] - 0.02),
    )
    streak = lambda P: np.abs(P[:, 0] * np.sign(P[:, 0]) - 0.30 - P[:, 1] * 0.6 + 0.02) - 0.028
    return [
        part(
            "rims",
            mix(0.02, cup, bridge, lugs),
            (-0.66, -0.28, 0.0),
            (0.66, 0.28, 0.26),
            flat((0.03, 0.36, 0.62), 0.32),
            1100,
            0.010,
        ),
        part(
            "lens",
            lens,
            (-0.56, -0.24, 0.1),
            (0.56, 0.24, 0.25),
            paint(flat((0.02, 0.05, 0.075), 0.06), (streak, (0.16, 0.42, 0.55), 0.06, 0, 0.03)),
            300,
            0.009,
            thin=True,
        ),
        part(
            "band", band, (-0.64, -0.3, -0.01), (0.64, 0.06, 0.12), flat((0.93, 0.42, 0.02), 0.6), 460, 0.009, thin=True
        ),
    ]


def brush():
    z = 0.11
    paddle = slab(pill(0, 0.19, 0, 0.42, 0.215), z, 0.055, 0.045)
    grip = squash(
        mix(0.05, cone((0, -0.05, z), (0, -0.30, z), 0.055, 0.075), cone((0, -0.30, z), (0, -0.66, z), 0.075, 0.062)),
        0.8,
        z,
    )
    hole = tube((0, -0.655, z), 0.028, 0.3, 0)
    cushion = slab(pill(0, 0.19, 0, 0.42, 0.172), z + 0.055, 0.035, 0.03)
    pitch = 0.062
    cell = lambda v: (v / pitch - np.round(v / pitch)) * pitch
    row = lambda P: np.round(P[:, 1] / pitch) % 2 * pitch / 2
    spot = lambda P: np.hypot(cell(P[:, 0] + row(P)), cell(P[:, 1]))
    pins = lambda P: np.maximum(
        np.maximum(
            np.minimum(spot(P) - 0.0085, np.hypot(spot(P), P[:, 2] - 0.30) - 0.017),
            np.maximum(P[:, 2] - 0.312, 0.17 - P[:, 2]),
        ),
        pill(0, 0.19, 0, 0.42, 0.146)(P),
    )
    return [
        part(
            "wood",
            cut(0.012, mix(0.05, paddle, grip), hole),
            (-0.25, -0.76, 0.0),
            (0.25, 0.67, 0.2),
            flat((0.52, 0.03, 0.20), 0.24),
            800,
        ),
        part("cushion", cushion, (-0.2, -0.02, 0.1), (0.2, 0.63, 0.23), flat((0.93, 0.60, 0.70), 0.6), 140),
        part(
            "pins",
            pins,
            (-0.17, 0.0, 0.18),
            (0.17, 0.61, 0.34),
            flat((0.03, 0.03, 0.04), 0.35),
            1500,
            0.0068,
            thin=True,
        ),
    ]


def shirt():
    soft = lambda P: 0.006 * noise(P, 4) + 0.004 * noise(P, 11, 2)
    fold = slab(lambda P: np.maximum(np.abs(P[:, 0]) - 0.47, np.abs(P[:, 1] + 0.01) - 0.565) - 0.02, 0.10, 0.10, 0.075)
    layers = lambda P: -0.012 * np.exp(-(((P[:, 2] - 0.06) / 0.010) ** 2)) - 0.010 * np.exp(
        -(((P[:, 2] - 0.115) / 0.009) ** 2)
    )
    placket = lambda P: np.maximum(np.abs(P[:, 0]) - 0.042, 0.1 - P[:, 2])
    side = lambda P: (np.abs(P[:, 0]) - 0.36 - 0.03 * np.sin(P[:, 1] * 3)) / 0.02
    raised = lambda P: 0.007 * np.clip(-placket(P) / 0.006, 0, 1) * (P[:, 1] < 0.36) - 0.007 * np.exp(
        -(side(P) ** 2)
    ) * (P[:, 2] > 0.1)
    wing = mirror(
        both(
            slab(
                lambda P: np.maximum(
                    np.maximum((P[:, 0] - 0.05) * 0.72 + (0.36 - P[:, 1]) * 0.72 - 0.075, P[:, 1] - 0.565),
                    np.maximum(-0.03 - (P[:, 0] - 0.02) * 0.85 + (0.45 - P[:, 1]) * 0.55, P[:, 0] - 0.30),
                ),
                0.225,
                0.028,
                0.02,
            ),
            left_of(0.32),
        )
    )
    stand = cut(
        0.01,
        both(squash(ring((0, 0.50, 0.215), 0.135, 0.045), 1.1, 0.215), below(0.27)),
        box((0, 0.36, 0.25), (0.05, 0.06, 0.1)),
    )
    buttons = lambda P: np.maximum(
        np.hypot(P[:, 0], (P[:, 1] - 0.05) / 0.24 % 1 * 0.24 - 0.12) - 0.020,
        np.maximum(np.abs(P[:, 2] - 0.212) - 0.010, np.abs(P[:, 1] + 0.13) - 0.42),
    )
    pocket = lambda P: np.maximum(
        np.abs(np.maximum(np.abs(P[:, 0] - 0.22) - 0.10, np.abs(P[:, 1] - 0.08) - 0.115)) - 0.005, 0.15 - P[:, 2]
    )
    stripes = lambda P: np.abs((P[:, 0] / 0.085) % 1 - 0.5) * 0.085 - 0.011
    linen, blue = (0.80, 0.84, 0.90), (0.10, 0.24, 0.55)
    weave = lambda P: 0.0012 * np.sin(P[:, 0] * 420) * np.sin(P[:, 1] * 420)
    cloth = paint(flat(linen, 0.9), (stripes, blue, 0.9, 0, 0.006))
    return [
        part(
            "cloth",
            bump(
                fold, lambda P: soft(P) + layers(P) + raised(P) + weave(P) - 0.006 * np.clip(-pocket(P) / 0.004, 0, 1)
            ),
            (-0.54, -0.64, -0.03),
            (0.54, 0.62, 0.26),
            cloth,
            700,
        ),
        part(
            "collar",
            mix(0.012, wing, stand),
            (-0.34, 0.2, 0.14),
            (0.34, 0.68, 0.29),
            paint(flat(linen, 0.9)),
            420,
            0.009,
        ),
        part(
            "buttons",
            buttons,
            (-0.04, -0.56, 0.18),
            (0.04, 0.3, 0.24),
            flat((0.93, 0.92, 0.88), 0.25),
            160,
            0.005,
            thin=True,
        ),
    ]


# --- what may not come in ---


def cactus():
    z = 0.26
    limb = lambda *a, r=0.105: squash(cone((a[0], a[1], z), (a[2], a[3], z), r, r), 0.95, z)
    trunk = squash(cone((0, -0.42, z), (0, 0.42, z), 0.185, 0.195), 0.95, z)
    ribs = lambda P: 0.016 * np.cos(np.arctan2(P[:, 0], P[:, 2] - z) * 11) * (np.abs(P[:, 0]) < 0.21)
    left = mix(0.05, limb(-0.15, -0.05, -0.41, -0.02), limb(-0.42, 0.0, -0.42, 0.25))
    right = mix(0.05, limb(0.15, 0.10, 0.39, 0.14), limb(0.40, 0.14, 0.40, 0.38))
    arm = lambda x: lambda P: 0.010 * np.cos(np.arctan2(P[:, 0] - x, P[:, 2] - z) * 8)
    body = mix(0.035, bump(trunk, ribs), bump(left, arm(-0.42)), bump(right, arm(0.40)))
    pot = squash(
        lying(mix(0.012, tube((0, -0.56, z), 0.2, 0.12, 0.03), tube((0, -0.46, z), 0.235, 0.045, 0.02)), (0, -0.56, z)),
        0.95,
        z,
    )
    petal = lambda x, y, s: [
        egg((x + s * 0.075 * np.cos(a), y + s * 0.05 * np.sin(a) + 0.03, z + 0.03), (s * 0.055, s * 0.05, s * 0.05))
        for a in np.arange(6) * np.pi / 3
    ]
    flower = mix(0.008, *petal(0.0, 0.62, 1.0), *petal(0.40, 0.49, 0.7), *petal(-0.42, 0.36, 0.7))

    def spines(P):
        a = (
            np.arctan2(np.where(np.abs(P[:, 0]) < 0.24, P[:, 0], np.abs(P[:, 0]) - 0.41), P[:, 2] - z)
            * np.where(np.abs(P[:, 0]) < 0.24, 11, 8)
            / (2 * np.pi)
        )
        u, v = (a - np.round(a)) * 0.10, ((P[:, 1] / 0.085 + 0.5 * (np.round(a) % 2)) % 1 - 0.5) * 0.085
        return np.minimum(np.abs(u) + np.abs(v) * 0.35, np.abs(v) + np.abs(u) * 0.35) - 0.0095

    green = paint(
        flat((0.055, 0.30, 0.07), 0.6),
        (lambda P: ribs(P) + 0.004, (0.025, 0.15, 0.045), 0.6, 0, 0.018),
        (spines, (0.95, 0.93, 0.80), 0.5, 0, 0.006),
    )
    return [
        part("plant", body, (-0.56, -0.5, 0.0), (0.54, 0.66, 0.52), green, 1700, 0.010, texture=1.2),
        part(
            "pot",
            pot,
            (-0.27, -0.72, 0.0),
            (0.27, -0.38, 0.53),
            paint(flat((0.62, 0.20, 0.085), 0.8), (lambda P: np.abs(P[:, 1] + 0.60) - 0.022, WHITE, 0.8, 0, 0.008)),
            420,
        ),
        part(
            "flowers",
            flower,
            (-0.56, 0.3, 0.2),
            (0.54, 0.74, 0.36),
            paint(
                flat((0.90, 0.06, 0.32), 0.5),
                (
                    mix(
                        0.001,
                        ball((0, 0.65, z + 0.06), 0.045),
                        ball((0.40, 0.52, z + 0.05), 0.032),
                        ball((-0.42, 0.39, z + 0.05), 0.032),
                    ),
                    (0.98, 0.72, 0.06),
                    0.5,
                    0,
                    0.02,
                ),
            ),
            420,
            0.008,
            thin=True,
        ),
    ]


def crown():
    z = 0.24
    k = 0.52
    a = lambda P: np.arctan2(P[:, 0], (P[:, 2] - z) / k)
    r = lambda P: np.hypot(P[:, 0], (P[:, 2] - z) / k)
    wide = lambda P: 0.43 + 0.10 * np.clip(P[:, 1] + 0.1, 0, 1)
    points = 8
    tooth = lambda P: np.abs(((a(P) / (2 * np.pi) * points) % 1) - 0.5) * 2
    top = lambda P: 0.36 - 0.34 * (1 - tooth(P)) ** 0.8
    wall = (
        lambda P: np.maximum(np.abs(r(P) - wide(P)) - 0.03, np.maximum(-0.33 - P[:, 1], (P[:, 1] - top(P)) * 0.55))
        * 0.62
    )
    band = lambda y, h, t: lambda P: np.maximum(np.abs(r(P) - wide(P)) - t, np.abs(P[:, 1] - y) - h) * 0.6
    gold = mix(0.012, wall, band(-0.30, 0.028, 0.055), band(-0.10, 0.024, 0.052))
    spot = lambda i, y, R: (R * np.sin(i * 2 * np.pi / points), y, z + k * R * np.cos(i * 2 * np.pi / points))
    pearls = mix(0.001, *[ball(spot(i, 0.395, 0.485), 0.052) for i in range(points)])
    gems = [egg(spot(i, -0.20, 0.462), (0.05, 0.058, 0.05)) for i in range(points)]
    velvet = squash(both(mix(0.05, egg((0, -0.02, z), (0.39, 0.27, 0.39))), lambda P: -0.28 - P[:, 1]), k, z)
    hue = lambda P: np.where(
        (np.round(a(P) / (2 * np.pi) * points) % 2)[:, None] == 0, V(0.70, 0.01, 0.03), V(0.02, 0.10, 0.60)
    )

    def jewels(P):
        n = len(P)
        return hue(P), np.full(n, 0.07), np.zeros(n), np.zeros(n)

    return [
        part("gold", gold, (-0.6, -0.36, -0.02), (0.6, 0.42, 0.52), flat((0.98, 0.60, 0.13), 0.2, 1), 1500, 0.010),
        part(
            "velvet",
            velvet,
            (-0.42, -0.32, 0.0),
            (0.42, 0.28, 0.48),
            flat((0.42, 0.012, 0.05), 0.95),
            260,
            0.014,
            texture=0.6,
        ),
        part(
            "pearls",
            pearls,
            (-0.56, 0.31, -0.06),
            (0.56, 0.46, 0.55),
            flat((0.94, 0.90, 0.84), 0.12),
            480,
            0.009,
            thin=True,
        ),
        part("gems", mix(0.001, *gems), (-0.54, -0.28, -0.06), (0.54, -0.12, 0.55), jewels, 420, 0.008, thin=True),
    ]


def gnome():
    z = 0.25
    body = squash(
        mix(0.06, egg((0, -0.27, z), (0.295, 0.27, 0.28)), cone((0, -0.1, z), (0, 0.06, z), 0.2, 0.15)), 0.85, z
    )
    arms = mirror(
        mix(
            0.03,
            cone((0.2, -0.06, z + 0.03), (0.26, -0.22, z + 0.10), 0.09, 0.075),
            cone((0.26, -0.22, z + 0.10), (0.13, -0.29, z + 0.21), 0.075, 0.065),
        )
    )
    hands = mirror(ball((0.095, -0.30, z + 0.235), 0.062))
    boots = mirror(
        mix(0.03, egg((0.12, -0.56, z + 0.05), (0.095, 0.075, 0.14)), egg((0.12, -0.52, z), (0.09, 0.08, 0.10)))
    )
    head = squash(ball((0, 0.17, z), 0.19), 0.95, z)
    nose = ball((0, 0.17, z + 0.20), 0.052)
    ears = mirror(egg((0.195, 0.16, z), (0.035, 0.055, 0.04)))
    beard = squash(
        mix(
            0.05,
            egg((0, 0.06, z + 0.09), (0.185, 0.13, 0.15)),
            cone((0, -0.02, z + 0.12), (0, -0.22, z + 0.22), 0.13, 0.03),
        ),
        0.95,
        z,
    )
    strands = (
        lambda P: 0.012 * np.sin(P[:, 0] * 95 + 6 * P[:, 1] + 2 * noise(P, 6)) * np.clip((0.12 - P[:, 1]) / 0.1, 0, 1)
    )
    tash = mirror(mix(0.01, cone((0.02, 0.125, z + 0.205), (0.13, 0.105, z + 0.165), 0.036, 0.024)))
    hat = squash(
        mix(
            0.04,
            cone((0, 0.32, z), (0.0, 0.58, z), 0.205, 0.10),
            cone((0.0, 0.58, z), (0.05, 0.80, z + 0.02), 0.10, 0.03),
        ),
        0.95,
        z,
    )
    brim = squash(lying(tube((0, 0.27, z), 0.232, 0.032, 0.025), (0, 0.27, z)), 0.95, z)
    hat = bump(
        both(mix(0.02, hat, brim), lambda P: 0.235 - P[:, 1]),
        lambda P: 0.012 * np.sin(P[:, 1] * 38 + 2 * noise(P, 5)) * (P[:, 1] > 0.36),
    )
    eyes = mirror(ball((0.072, 0.205, z + 0.168), 0.024))
    belt = both(grow(body, 0.018), lambda P: np.abs(P[:, 1] + 0.375) - 0.035)
    buckle = cut(
        0.004,
        box((0, -0.375, z + 0.232), (0.055, 0.05, 0.03), 0.01),
        box((0, -0.375, z + 0.26), (0.03, 0.026, 0.03), 0.004),
    )
    skin = (0.86, 0.46, 0.30)
    return [
        part(
            "coat",
            mix(0.01, body, arms),
            (-0.38, -0.56, -0.02),
            (0.38, 0.12, 0.56),
            flat((0.03, 0.14, 0.46), 0.55),
            700,
        ),
        part(
            "head",
            mix(0.012, head, nose, ears),
            (-0.25, -0.03, 0.02),
            (0.25, 0.38, 0.52),
            paint(flat(skin, 0.42), (grow(nose, 0.01), (0.80, 0.24, 0.17), 0.4, 0, 0.04)),
            420,
            0.010,
        ),
        part(
            "beard",
            bump(mix(0.012, beard, tash), strands),
            (-0.24, -0.28, 0.16),
            (0.24, 0.24, 0.52),
            flat((0.90, 0.87, 0.80), 0.8),
            560,
            0.009,
        ),
        part("hat", hat, (-0.26, 0.2, -0.02), (0.26, 0.88, 0.52), flat((0.70, 0.025, 0.025), 0.5), 480),
        part(
            "boots",
            mix(0.005, boots, belt),
            (-0.34, -0.66, -0.02),
            (0.34, -0.32, 0.54),
            flat((0.045, 0.028, 0.02), 0.35),
            480,
        ),
        part(
            "details",
            mix(0.001, eyes, buckle),
            (-0.1, -0.45, 0.4),
            (0.1, 0.26, 0.54),
            paint(flat(GOLD, 0.2, 1), (lambda P: 0.1 - P[:, 1], (0.012, 0.01, 0.01), 0.1, 0, 0.01)),
            260,
            0.006,
            thin=True,
        ),
        part("hands", hands, (-0.18, -0.38, 0.38), (0.18, -0.22, 0.57), flat(skin, 0.42), 160, 0.009),
    ]


def chicken():
    z = 0.2
    body = squash(
        mix(0.09, egg((0, -0.06, z), (0.225, 0.27, 0.23)), cone((0, 0.12, z), (0.05, 0.42, z), 0.12, 0.078)), 0.85, z
    )
    head = squash(egg((0.075, 0.56, z), (0.115, 0.13, 0.13)), 0.9, z)
    pimples = lambda P: 0.006 * np.clip(noise(P, 24, 4), 0, 1) * (P[:, 1] < 0.42)
    wings = mirror(
        mix(
            0.02,
            egg((0.20, -0.03, z + 0.05), (0.065, 0.16, 0.075)),
            cone((0.225, -0.12, z + 0.05), (0.265, -0.23, z + 0.05), 0.045, 0.02),
        )
    )
    legs = mirror(
        mix(
            0.02,
            cone((0.09, -0.25, z), (0.125, -0.47, z), 0.075, 0.036),
            cone((0.125, -0.47, z), (0.155, -0.66, z), 0.036, 0.03),
        )
    )
    toes = [
        cone((0.155, -0.66, z), (0.155 + 0.095 * np.sin(a), -0.66 - 0.095 * np.cos(a), z), 0.028, 0.018)
        for a in (-0.75, 0.0, 0.75)
    ]
    feet = mirror(mix(0.012, *toes))
    beak = squash(
        mix(
            0.012,
            cone((0.16, 0.56, z), (0.275, 0.575, z), 0.052, 0.012),
            cone((0.15, 0.525, z), (0.245, 0.495, z), 0.04, 0.012),
        ),
        0.9,
        z,
    )
    comb = squash(
        mix(0.015, ball((0.02, 0.69, z), 0.048), ball((0.085, 0.72, z), 0.055), ball((0.145, 0.675, z), 0.042)), 0.7, z
    )
    wattle = squash(
        mix(
            0.012, egg((0.165, 0.45, z + 0.02), (0.034, 0.055, 0.04)), egg((0.125, 0.44, z + 0.05), (0.03, 0.05, 0.035))
        ),
        1,
        z,
    )
    eye = egg((0.10, 0.59, z + 0.112), (0.038, 0.042, 0.022))
    pupil = lambda P: np.hypot(P[:, 0] - 0.108, P[:, 1] - 0.588) - 0.016
    yellow, red = (0.93, 0.60, 0.13), (0.78, 0.025, 0.02)
    return [
        part(
            "body",
            bump(mix(0.03, body, head, wings, legs), pimples),
            (-0.32, -0.72, -0.02),
            (0.32, 0.72, 0.44),
            paint(flat(yellow, 0.42), (lambda P: P[:, 1] + 0.46, (0.90, 0.33, 0.03), 0.42, 0, 0.04)),
            1500,
            0.010,
        ),
        part(
            "feet", feet, (-0.3, -0.8, 0.14), (0.3, -0.6, 0.26), flat((0.90, 0.33, 0.03), 0.42), 380, 0.008, thin=True
        ),
        part("red", mix(0.001, comb, wattle), (-0.05, 0.36, 0.08), (0.22, 0.8, 0.32), flat(red, 0.4), 420, 0.008),
        part("beak", beak, (0.1, 0.46, 0.12), (0.31, 0.64, 0.28), flat((0.93, 0.38, 0.02), 0.35), 180, 0.007),
        part(
            "eye",
            eye,
            (0.05, 0.53, 0.27),
            (0.15, 0.65, 0.35),
            paint(flat(WHITE, 0.15), (pupil, (0.01, 0.01, 0.01), 0.1, 0, 0.004)),
            80,
            0.005,
            thin=True,
        ),
    ]


THINGS = {
    f.__name__: f
    for f in (pan, teapot, wrench, clock, book, ham, baguette, teddy, duck, bottle, flipflop, goggles, brush, shirt)
}
FORBIDDEN = {f.__name__: f for f in (cactus, crown, gnome, chicken)}
CAST = {**THINGS, **FORBIDDEN}
