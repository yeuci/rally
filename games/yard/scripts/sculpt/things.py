"""What drives, stands and lies about in the cul-de-sac, on one sheet: every sculpture has its origin on the ground in its
middle and looks to -y; one unit is a metre of the game. Not run by itself: build.sh hands it to tooling/clay/sheet.py.
"""

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, ringx, tube, turn
from figure import GOLD, SEAT, STEEL, WHITE, Part, flat, paint

SNOW = (0.90, 0.94, 0.99)
RED = (0.72, 0.035, 0.030)
CREAM = (0.90, 0.84, 0.72)
WOOD = (0.36, 0.17, 0.065)
DARK = (0.030, 0.032, 0.045)
RUBBER = (0.022, 0.023, 0.030)
ORANGE = (0.93, 0.27, 0.015)
YELLOW = (0.95, 0.60, 0.03)
GLOW = (1.0, 0.83, 0.42)
LACQUER = flat(SEAT, 0.28, 0, 1)


def part(name, shape, lo, hi, paint, triangles, voxel=0.012, **more):
    return Part(name, shape, [v - 0.04 for v in lo], [v + 0.04 for v in hi], paint, (), triangles, voxel, **more)


below = lambda z: lambda P: P[:, 2] - z
above = lambda z: lambda P: z - P[:, 2]
around = lambda P: np.arctan2(P[:, 0], -P[:, 1])
shift = lambda f, x=0, y=0, z=0: lambda P: f(P - V(x, y, z))
drift = lambda P: 0.020 * noise(P, 5) + 0.010 * noise(P, 13)


def letters(text, width, height, font_size=90, lines=1):
    """Text as a distance-like field over (u, v) in -1 … 1, drawn with whatever plain font there is."""
    w, h = 512, int(512 * height / width)
    img = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(img)
    font = ImageFont.load_default(font_size)
    d.multiline_text((w / 2, h / 2), text, 255, font=font, anchor="mm", align="center", spacing=8, stroke_width=3)
    a = np.asarray(img, np.float32) / 255

    def f(u, v):
        i = np.clip(((u + 1) / 2 * w).astype(int), 0, w - 1)
        j = np.clip(((1 - v) / 2 * h).astype(int), 0, h - 1)
        on = (np.abs(u) < 1) & (np.abs(v) < 1)
        return np.where(on, 0.5 - a[j, i], 0.5) * 0.02

    return f


# --- what drives ---


def tyre(r, half, lugs, hub):
    """A wheel on the x axis, its middle at the origin."""
    flatx = lambda P: np.hypot(P[:, 1], P[:, 2])
    turn_ = lambda P: np.arctan2(P[:, 1], P[:, 2])
    shape = lambda P: (
        np.sqrt(np.maximum(flatx(P) - r + 0.05, 0) ** 2 + np.maximum(np.abs(P[:, 0]) - half + 0.05, 0) ** 2)
        + np.minimum(np.maximum(flatx(P) - r + 0.05, np.abs(P[:, 0]) - half + 0.05), 0)
        - 0.05
    )
    tread = lambda P: (
        0.022
        * np.clip(np.sin(turn_(P) * lugs + np.sign(P[:, 0]) * (np.abs(P[:, 0]) / half * 1.9)) * 4, -1, 1)
        * np.clip((flatx(P) - r * 0.80) / 0.03, 0, 1)
    )
    body = cut(0.012, bump(shape, tread), lambda P: np.maximum(flatx(P) - r * 0.58, half * 0.55 - np.abs(P[:, 0])))
    rim = lambda P: np.maximum(flatx(P) - r * 0.60, np.abs(P[:, 0]) - half * 0.72)
    cap = mix(
        0.02,
        lambda P: np.maximum(flatx(P) - r * 0.24, np.abs(P[:, 0]) - half * 0.98),
        *[
            lambda P, a=a: np.maximum(
                np.hypot(P[:, 1] - np.sin(a) * r * 0.40, P[:, 2] - np.cos(a) * r * 0.40) - 0.022,
                np.abs(P[:, 0]) - half * 0.86,
            )
            for a in np.linspace(0, 2 * np.pi, 6)[:-1]
        ],
    )
    b = (half + 0.03, r + 0.03, r + 0.03)
    lo = tuple(-v for v in b)
    return [
        part("tyre", body, lo, b, flat(RUBBER, 0.85), 420, 0.0085),
        part("rim", mix(0.006, rim, cap), lo, b, flat(hub, 0.35), 220, 0.0075),
    ]


def wheel():
    return tyre(0.31, 0.115, 13, CREAM)


def wheel_small():
    return tyre(0.215, 0.090, 11, CREAM)


def tractor():
    """Bought for the lawn, used twice. Steering wheel at (0, 0.02, 0.80), seat at 0.50; the driver sits at y = 0.34."""
    hood = mix(
        0.06,
        box((0, -0.34, 0.50), (0.235, 0.36, 0.165), 0.10),
        box((0, -0.16, 0.56), (0.245, 0.17, 0.145), 0.09),
    )
    vents = lambda P: np.maximum.reduce(
        [
            np.abs(((P[:, 1] + 0.02) / 0.075) % 1 - 0.5) * 0.075 - 0.016,
            np.abs(P[:, 2] - 0.52) - 0.055,
            np.abs(P[:, 1] + 0.36) - 0.16,
        ]
    )
    nose = both(grow(hood, 0.010), lambda P: np.maximum(P[:, 1] + 0.630, np.abs(P[:, 2] - 0.47) - 0.090))
    bars = lambda P: 0.014 * np.clip(np.sin(P[:, 0] * 92) * 3, -1, 1)
    lamp = mirror(egg((0.155, -0.665, 0.580), (0.060, 0.045, 0.060)))
    bezel = mirror(turn(ring((0.155, -0.672, 0.580), 0.063, 0.014), (0.155, -0.672, 0.580), "x", 90))
    chassis = mix(
        0.03,
        box((0, -0.02, 0.27), (0.17, 0.62, 0.065), 0.03),
        mirror(cone((0.10, -0.42, 0.215), (0.40, -0.42, 0.215), 0.035, 0.035)),
        mirror(cone((0.10, 0.36, 0.31), (0.38, 0.36, 0.31), 0.05, 0.05)),
        box((0, -0.64, 0.30), (0.24, 0.05, 0.05), 0.02),
    )
    floor = box((0, 0.06, 0.345), (0.34, 0.22, 0.020), 0.014)
    # Over each back wheel, like half a barrel.
    arc = lambda P: np.hypot(P[:, 1] - 0.36, P[:, 2] - 0.31)
    fender = mirror(
        lambda P: np.maximum.reduce([np.abs(arc(P) - 0.385) - 0.022, np.abs(P[:, 0] - 0.415) - 0.140, 0.36 - P[:, 2]])
        - 0.010
    )
    back = mix(0.05, box((0, 0.44, 0.46), (0.28, 0.20, 0.07), 0.05), box((0, 0.64, 0.50), (0.24, 0.05, 0.13), 0.04))
    saddle = mix(
        0.045,
        box((0, 0.36, 0.555), (0.190, 0.165, 0.045), 0.040),
        turn(box((0, 0.545, 0.69), (0.185, 0.040, 0.155), 0.038), (0, 0.545, 0.56), "x", -10),
    )
    seams = lambda P: -0.007 * (np.abs(np.sin(P[:, 0] * 34)) < 0.16)
    tilt = lambda f: turn(f, (0, 0.03, 0.82), "x", 24)
    helm = mix(
        0.008,
        tilt(ring((0, 0.03, 0.82), 0.145, 0.019)),
        tilt(mirror(cone((0, 0.03, 0.82), (0.14, 0.03, 0.82), 0.014, 0.014))),
        tilt(cone((0, 0.03, 0.82), (0, 0.17, 0.82), 0.014, 0.014)),
        tilt(ball((0, 0.03, 0.825), 0.034)),
        cone((0, 0.02, 0.81), (0, -0.10, 0.58), 0.022, 0.026),
    )
    pipe = mix(
        0.01,
        tube((0.14, -0.30, 0.78), 0.032, 0.15, 0.008),
        tube((0.14, -0.30, 0.76), 0.046, 0.075, 0.012),
        turn(tube((0.14, -0.30, 0.935), 0.040, 0.008, 0.005), (0.14, -0.26, 0.935), "x", 28),
    )
    mast = cone((-0.33, 0.62, 0.50), (-0.35, 0.68, 1.56), 0.012, 0.008)
    pennant = lambda P: np.maximum.reduce(
        [
            np.abs(P[:, 0] + 0.35 + 0.018 * np.sin((P[:, 1] - 0.68) * 17)) - 0.010,
            0.665 - P[:, 1],
            (np.abs(P[:, 2] - 1.44) - 0.125 * (1 - (P[:, 1] - 0.67) / 0.36)) * 0.95,
        ]
    )
    number = letters("4", 0.16, 0.16, 430)
    plate = lambda P: np.where(
        np.abs(P[:, 0]) > 0.20, number(-np.sign(P[:, 0]) * (P[:, 1] + 0.02) / 0.10, (P[:, 2] - 0.58) / 0.10), 1
    )
    return [
        part(
            "hood",
            hood,
            (-0.27, -0.72, 0.32),
            (0.27, 0.04, 0.74),
            paint(LACQUER, (vents, DARK, 0.6, 0, 0.006)),
            520,
            0.0095,
        ),
        part("nose", bump(nose, bars), (-0.26, -0.74, 0.36), (0.26, -0.60, 0.58), flat(DARK, 0.4, 0.6), 180, 0.0080),
        part("lamps", lamp, (-0.23, -0.73, 0.50), (0.23, -0.60, 0.66), flat(GLOW, 0.15), 160, 0.0060),
        part("bezels", bezel, (-0.25, -0.70, 0.49), (0.25, -0.64, 0.67), flat(STEEL, 0.25, 1), 160, 0.0055, thin=True),
        part(
            "chassis", mix(0.01, chassis, floor), (-0.44, -0.72, 0.14), (0.44, 0.62, 0.40), flat(DARK, 0.6), 340, 0.0110
        ),
        part("fenders", fender, (-0.58, -0.06, 0.34), (0.58, 0.80, 0.74), LACQUER, 360, 0.0100),
        part("back", back, (-0.32, 0.20, 0.34), (0.32, 0.72, 0.66), LACQUER, 220, 0.0100),
        part(
            "saddle",
            bump(saddle, seams),
            (-0.22, 0.17, 0.48),
            (0.22, 0.66, 0.88),
            flat((0.055, 0.050, 0.060), 0.55),
            300,
            0.0095,
        ),
        part("helm", helm, (-0.18, -0.15, 0.54), (0.18, 0.20, 0.94), flat(DARK, 0.45), 380, 0.0062, thin=True),
        part("pipe", pipe, (0.08, -0.36, 0.62), (0.20, -0.22, 0.98), flat(STEEL, 0.30, 1), 200, 0.0065, thin=True),
        part("mast", mast, (-0.38, 0.60, 0.46), (-0.30, 0.71, 1.58), flat(WHITE, 0.4), 40, 0.0055, thin=True),
        part(
            "pennant", pennant, (-0.40, 0.66, 1.28), (-0.30, 1.04, 1.58), flat(SEAT, 0.7, 0, 1), 120, 0.0060, thin=True
        ),
    ]


def blade():
    """In front of it all: a curved sheet, 1.66 wide, its edge at y = -1.0."""
    bow = lambda P: np.hypot(P[:, 1] + 1.30, P[:, 2] - 0.33)
    sheet = lambda P: np.maximum.reduce(
        [np.abs(bow(P) - 0.40) - 0.024, np.abs(P[:, 0]) - 0.83, P[:, 1] * -1 - 1.16, np.abs(P[:, 2] - 0.30) - 0.29]
    )
    # The ends stand out a little, and keep the heap together.
    ends = mirror(
        lambda P: np.maximum.reduce(
            [np.abs(P[:, 0] - 0.825) - 0.020, bow(P) - 0.425, 0.20 - bow(P), 0.02 - P[:, 2], P[:, 2] - 0.58]
        )
    )
    edge = box((0, -1.045, 0.035), (0.84, 0.035, 0.030), 0.010)
    ribs = mix(
        0.01,
        *[
            lambda P, x=x: np.maximum.reduce(
                [np.abs(P[:, 0] - x) - 0.022, np.abs(bow(P) - 0.440) - 0.030, np.abs(P[:, 2] - 0.30) - 0.25]
            )
            for x in (-0.56, -0.19, 0.19, 0.56)
        ],
    )
    arms = mirror(
        mix(0.02, cone((0.20, -0.62, 0.29), (0.20, -0.90, 0.27), 0.036, 0.036), ball((0.20, -0.885, 0.27), 0.055))
    )
    tape = lambda P: np.maximum(np.abs((((P[:, 0] + P[:, 2]) / 0.16) % 1) - 0.5) * 0.16 - 0.04, 0.62 - np.abs(P[:, 0]))
    return [
        part(
            "sheet",
            mix(0.006, sheet, ends),
            (-0.86, -1.18, 0.0),
            (0.86, -0.84, 0.62),
            paint(flat(YELLOW, 0.35), (tape, DARK, 0.4, 0, 0.008)),
            620,
            0.0100,
            texture=1.2,
        ),
        part("edge", edge, (-0.86, -1.09, 0.0), (0.86, -1.0, 0.07), flat(STEEL, 0.3, 1), 60, 0.0085, thin=True),
        part("ribs", mix(0.01, ribs, arms), (-0.60, -0.96, 0.04), (0.60, -0.58, 0.58), flat(DARK, 0.5), 340, 0.0085),
    ]


def council():
    """Three forms and a stamp got it here. It will not hurry."""
    cab = mix(0.05, box((0, 0.18, 0.84), (0.43, 0.44, 0.34), 0.10), box((0, 0.20, 0.50), (0.46, 0.60, 0.17), 0.07))
    bonnet = box((0, -0.38, 0.58), (0.40, 0.22, 0.20), 0.08)
    body = mix(0.05, cab, bonnet)
    glass = lambda P: np.minimum(
        np.maximum(np.abs(P[:, 0]) - 0.32, np.abs(P[:, 2] - 0.93) - 0.155),
        1,
    )
    front = lambda P: np.maximum.reduce([glass(P), P[:, 1] + 0.16, -P[:, 1] - 0.34, 0.815 - P[:, 2]])
    rear = lambda P: np.maximum(glass(P), 0.58 - P[:, 1])
    side = lambda P: np.maximum.reduce(
        [np.abs(P[:, 1] - 0.18) - 0.31, np.abs(P[:, 2] - 0.93) - 0.155, 0.38 - np.abs(P[:, 0])]
    )
    panes = lambda P: np.minimum.reduce([front(P), rear(P), side(P)])
    chevron = lambda P: np.maximum.reduce(
        [
            np.abs(((np.abs(P[:, 0]) + P[:, 2]) / 0.15) % 1 - 0.5) * 0.15 - 0.037,
            np.abs(P[:, 2] - 0.44) - 0.07,
            0.55 - np.abs(P[:, 1] - 0.15),
        ]
    )
    stripe = lambda P: np.maximum(np.abs(P[:, 2] - 0.645) - 0.030, 0.38 - np.abs(P[:, 0]))
    roof = bump(box((0, 0.18, 1.225), (0.38, 0.38, 0.050), 0.04), drift)
    mouth = cut(0.02, box((0, -0.78, 0.30), (0.78, 0.20, 0.28), 0.06), box((0, -0.92, 0.30), (0.70, 0.22, 0.21), 0.04))
    worm = lambda P: np.maximum(
        np.hypot(P[:, 1] + 0.80, P[:, 2] - 0.28)
        - 0.125
        - 0.050 * np.clip(np.sin(np.arctan2(P[:, 1] + 0.80, P[:, 2] - 0.28) * 2 + P[:, 0] * 26) * 3, -1, 1),
        np.abs(P[:, 0]) - 0.69,
    )
    lamps = mirror(ball((0.27, -0.585, 0.66), 0.062))
    bumper = box((0, 0.78, 0.36), (0.44, 0.05, 0.07), 0.03)
    return [
        part(
            "body",
            body,
            (-0.50, -0.62, 0.30),
            (0.50, 0.82, 1.20),
            paint(
                flat(ORANGE, 0.35),
                (stripe, WHITE, 0.4, 0, 0.006),
                (chevron, WHITE, 0.4, 0, 0.006),
                (lambda P: panes(P) - 0.018, DARK, 0.5, 0, 0.006),
                (panes, (0.16, 0.30, 0.42), 0.08, 0, 0.006),
            ),
            760,
            0.0130,
            texture=1.1,
        ),
        part("roof", roof, (-0.44, -0.24, 1.12), (0.44, 0.62, 1.34), flat(SNOW, 0.9), 200, 0.0120),
        part("mouth", mouth, (-0.80, -1.02, 0.0), (0.80, -0.56, 0.60), flat(ORANGE, 0.4), 420, 0.0120),
        part("worm", worm, (-0.72, -0.98, 0.10), (0.72, -0.62, 0.46), flat(STEEL, 0.35, 1), 620, 0.0110),
        part("lamps", lamps, (-0.35, -0.66, 0.58), (0.35, -0.52, 0.74), flat(GLOW, 0.15), 120, 0.0070),
        part("bumper", bumper, (-0.46, 0.70, 0.26), (0.46, 0.84, 0.46), flat(DARK, 0.6), 60, 0.0100),
    ]


def chute():
    """On the council's nose; the game turns it. It throws to -y."""
    bend = lambda P: np.hypot(P[:, 1] + 0.20, P[:, 2] - 0.34)
    pipe = mix(
        0.02,
        tube((0, 0, 0.17), 0.105, 0.18, 0.01),
        lambda P: np.maximum.reduce(
            [np.abs(bend(P) - 0.20) - 0.095, np.abs(P[:, 0]) - 0.10, 0.32 - P[:, 2], -P[:, 1] - 0.24]
        ),
        ring((0, 0, 0.02), 0.115, 0.030),
    )
    inside = lambda P: np.maximum.reduce(
        [np.abs(bend(P) - 0.20) - 0.066, np.abs(P[:, 0]) - 0.072, 0.30 - P[:, 2], -P[:, 1] - 0.40]
    )
    return [
        part(
            "chute",
            cut(0.008, pipe, inside),
            (-0.16, -0.27, -0.02),
            (0.16, 0.16, 0.66),
            paint(flat(ORANGE, 0.4), (lambda P: inside(P) - 0.006, DARK, 0.6, 0, 0.006)),
            360,
            0.0080,
        )
    ]


def beacon():
    dome = both(egg((0, 0, 0.035), (0.075, 0.075, 0.125)), above(0.03))
    return [
        part(
            "foot",
            tube((0, 0, 0.018), 0.085, 0.018, 0.008),
            (-0.09, -0.09, 0),
            (0.09, 0.09, 0.04),
            flat(DARK, 0.5),
            60,
            0.0055,
        ),
        part("dome", dome, (-0.08, -0.08, 0.03), (0.08, 0.08, 0.17), flat((1.0, 0.48, 0.02), 0.1), 120, 0.0050),
    ]


# --- what stands round about ---


def siding(P, axis=2, w=0.155):
    """Boards, one over the other."""
    return 0.014 * ((P[:, axis] / w) % 1)


def opening_at(x, z, w, h, y):
    return lambda P: np.maximum.reduce([np.abs(P[:, 0] - x) - w, np.abs(P[:, 2] - z) - h, P[:, 1] - y])


def window(x, z, w, h, y):
    """A warm one, with a cross in it and snow on the sill: (frame, pane, snow)."""
    frame = cut(
        0.004,
        box((x, y, z), (w + 0.065, 0.055, h + 0.065), 0.016),
        both(
            box((x, y - 0.05, z), (w, 0.08, h), 0.008),
            lambda P: np.maximum(0.018 - np.abs(P[:, 0] - x), 0.018 - np.abs(P[:, 2] - z)),
        ),
    )
    pane = box((x, y - 0.006, z), (w + 0.01, 0.024, h + 0.01), 0.004)
    sill = bump(egg((x, y - 0.085, z - h - 0.050), (w + 0.085, 0.085, 0.055)), lambda P: 0.008 * noise(P, 12))
    return frame, pane, sill


def house_of(walls, roof, snow, trims, panes, sills, door, extra, lo, hi):
    lamp_lit = lambda P: 0.30 + 0.70 * np.clip(0.5 + 0.5 * noise(P, 3), 0, 1)

    def lit(P):
        c, r, m, s = flat(GLOW, 0.2)(P)
        return c * lamp_lit(P)[:, None], r, m, s

    return [
        part("walls", bump(walls, siding), lo, hi, flat(SEAT, 0.75, 0, 1), 420, 0.0230, texture=0.75),
        part("roof", roof, lo, hi, flat((0.155, 0.105, 0.125), 0.8), 420, 0.0230, texture=0.55),
        part("snow", bump(snow, drift), lo, hi, flat(SNOW, 0.9), 760, 0.0230, texture=0.7),
        part("trims", mix(0.002, *trims), lo, hi, flat((0.90, 0.88, 0.84), 0.6), 900, 0.0165, thin=True, texture=0.6),
        part("panes", mix(0.002, *panes), lo, hi, lit, 120, 0.0190, texture=0.6),
        part("sills", mix(0.002, *sills), lo, hi, flat(SNOW, 0.9), 260, 0.0165, thin=True, texture=0.5),
        part("door", door[0], lo, hi, door[1], 240, 0.0165, texture=0.7),
        *extra,
    ]


def gable(P, w, h, eaves, slope):
    """How far outside of a tent over x, `eaves` high at its sides."""
    return (P[:, 2] - eaves - (w - np.abs(P[:, 0])) * slope) / np.sqrt(1 + slope * slope)


def door_at(x, y, tone):
    panel = mix(
        0.004,
        cut(
            0.006,
            box((x, y, 0.60), (0.235, 0.040, 0.52), 0.020),
            mix(
                0.001,
                *[
                    box((x + sx, y - 0.045, z), (0.075, 0.018, 0.135), 0.01)
                    for sx in (-0.105, 0.105)
                    for z in (0.42, 0.80)
                ],
            ),
        ),
        ball((x + 0.175, y - 0.060, 0.58), 0.028),
    )
    wreath = bump(
        turn(ring((x, y - 0.065, 0.98), 0.105, 0.038), (x, y - 0.065, 0.98), "x", 90), lambda P: 0.014 * noise(P, 34)
    )
    knob = lambda P: ball((x + 0.175, y - 0.060, 0.58), 0.032)(P)
    return mix(0.002, panel, wreath), paint(
        flat(tone, 0.45),
        (knob, GOLD, 0.25, 1, 0.006),
        (lambda P: wreath(P) - 0.008, (0.045, 0.20, 0.07), 0.9, 0, 0.006),
    )


def house():
    """Steep roof, a dormer, a porch with two posts. 3.0 wide, 2.3 deep, 3.1 tall; the front door at y = -1.2."""
    w, d, eaves, slope = 1.30, 1.05, 1.28, 1.02
    walls = lambda P: np.maximum.reduce(
        [np.abs(P[:, 0]) - w, np.abs(P[:, 1]) - d, gable(P, w, 0, eaves, slope), -P[:, 2]]
    )
    tent = lambda a, b, over, deep: lambda P: np.maximum.reduce(
        [
            gable(P, w, 0, eaves, slope) - b,
            a - gable(P, w, 0, eaves, slope),
            np.abs(P[:, 0]) - w - over,
            np.abs(P[:, 1]) - d - deep,
        ]
    )
    tiles = lambda P: 0.018 * ((P[:, 2] / 0.16) % 1)
    roof = bump(tent(0.0, 0.075, 0.24, 0.20), tiles)
    snow = mix(0.06, grow(tent(0.10, 0.19, 0.16, 0.14), 0.045))
    chimney = box((0.72, 0.30, 2.50), (0.17, 0.17, 0.52), 0.02)
    bricks = lambda P: np.minimum(
        np.abs((P[:, 2] / 0.095) % 1 - 0.5) * 0.095 - 0.040,
        9,
    )
    pot = cut(
        0.01, box((0.72, 0.30, 3.03), (0.205, 0.205, 0.045), 0.015), box((0.72, 0.30, 3.06), (0.10, 0.10, 0.08), 0.01)
    )
    porch = bump(box((0, -1.32, 1.33), (0.46, 0.27, 0.035), 0.02), lambda P: 0.0 * P[:, 0])
    porch_snow = egg((0, -1.32, 1.385), (0.47, 0.28, 0.095))
    posts = mirror(tube((0.40, -1.53, 0.66), 0.036, 0.66, 0.008))
    step = box((0, -1.32, 0.035), (0.44, 0.28, 0.045), 0.02)
    ws = [
        window(x, z, a, b, -d)
        for x, z, a, b in ((-0.83, 0.72, 0.20, 0.26), (0.83, 0.72, 0.20, 0.26), (0, 1.90, 0.23, 0.25))
    ]
    board = lambda P: np.maximum.reduce(
        [
            np.abs(gable(P, w, 0, eaves, slope) - 0.02) - 0.075,
            np.abs(P[:, 1] + d + 0.19) - 0.030,
            np.abs(P[:, 0]) - w - 0.25,
        ]
    )
    corners = mirror(box((w, -d, 0.62), (0.050, 0.050, 0.66), 0.012))
    lo, hi = (-1.62, -1.68, -0.02), (1.62, 1.34, 3.16)
    return house_of(
        walls,
        mix(0.01, roof, porch),
        mix(0.05, snow, porch_snow, egg((0.72, 0.30, 3.09), (0.19, 0.19, 0.05))),
        [*[f for f, _, _ in ws], board, corners, posts, step],
        [p for _, p, _ in ws],
        [s for _, _, s in ws],
        door_at(0, -d, (0.16, 0.055, 0.040)),
        [
            part(
                "chimney",
                mix(0.01, chimney, pot),
                (0.50, 0.08, 1.90),
                (0.94, 0.52, 3.10),
                paint(flat((0.42, 0.13, 0.085), 0.85), (lambda P: -bricks(P), (0.60, 0.54, 0.48), 0.9, 0, 0.006)),
                120,
                0.0140,
            )
        ],
        lo,
        hi,
    )


def cottage():
    """Long and low, the roof along the street, the door to one side, a bay window. 3.2 wide, 2.1 deep, 2.6 tall."""
    w, d, eaves, slope = 1.48, 0.98, 1.22, 0.98
    tent_ = lambda P: (P[:, 2] - eaves - (d - np.abs(P[:, 1])) * slope) / np.sqrt(1 + slope * slope)
    walls = lambda P: np.maximum.reduce([np.abs(P[:, 0]) - w, np.abs(P[:, 1]) - d, tent_(P), -P[:, 2]])
    shell = lambda a, b, over, deep: lambda P: np.maximum.reduce(
        [tent_(P) - b, a - tent_(P), np.abs(P[:, 0]) - w - over, np.abs(P[:, 1]) - d - deep]
    )
    roof = bump(shell(0.0, 0.075, 0.18, 0.26), lambda P: 0.018 * ((P[:, 2] / 0.16) % 1))
    # A dormer, with a little roof of its own.
    dx = -0.58
    dorm = lambda P: np.maximum.reduce(
        [
            np.abs(P[:, 0] - dx) - 0.40,
            np.abs(P[:, 1] + 0.42) - 0.44,
            P[:, 2] - 1.86 - (0.40 - np.abs(P[:, 0] - dx)) * 0.8,
            1.2 - P[:, 2],
        ]
    )
    hat = lambda a, b, o: lambda P: np.maximum.reduce(
        [
            (P[:, 2] - 1.86 - (0.40 - np.abs(P[:, 0] - dx)) * 0.8) * 0.78 - b,
            a - (P[:, 2] - 1.86 - (0.40 - np.abs(P[:, 0] - dx)) * 0.8) * 0.78,
            np.abs(P[:, 0] - dx) - 0.40 - o,
            np.abs(P[:, 1] + 0.40) - 0.54 - o * 0.3,
        ]
    )
    chimney = box((-1.08, 0.30, 2.12), (0.19, 0.17, 0.44), 0.02)
    bricks = lambda P: np.abs((P[:, 2] / 0.095) % 1 - 0.5) * 0.095 - 0.040
    pot = cut(
        0.01, box((-1.08, 0.30, 2.57), (0.225, 0.205, 0.045), 0.015), box((-1.08, 0.30, 2.60), (0.10, 0.10, 0.08), 0.01)
    )
    ws = [
        window(-0.78, 0.70, 0.36, 0.28, -d),
        window(1.08, 0.72, 0.19, 0.26, -d),
        window(dx, 1.72, 0.20, 0.19, -0.86),
    ]
    gutter = cone((-w - 0.17, -d - 0.25, eaves - 0.215), (w + 0.17, -d - 0.25, eaves - 0.215), 0.040, 0.040)
    corners = mirror(box((w, -d, 0.58), (0.050, 0.050, 0.62), 0.012))
    step = box((0.42, -1.16, 0.035), (0.36, 0.22, 0.045), 0.02)
    lo, hi = (-1.74, -1.42, -0.02), (1.74, 1.34, 2.66)
    return house_of(
        mix(0.005, walls, dorm),
        mix(0.01, roof, hat(0.0, 0.055, 0.10)),
        mix(
            0.05,
            grow(shell(0.10, 0.18, 0.10, 0.18), 0.045),
            grow(hat(0.08, 0.13, 0.04), 0.035),
            egg((-1.08, 0.30, 2.63), (0.20, 0.18, 0.05)),
        ),
        [*[f for f, _, _ in ws], gutter, corners, step],
        [p for _, p, _ in ws],
        [s for _, _, s in ws],
        door_at(0.42, -d, (0.045, 0.16, 0.19)),
        [
            part(
                "chimney",
                mix(0.01, chimney, pot),
                (-1.32, 0.08, 1.60),
                (-0.84, 0.52, 2.64),
                paint(flat((0.42, 0.13, 0.085), 0.85), (lambda P: -bricks(P), (0.60, 0.54, 0.48), 0.9, 0, 0.006)),
                120,
                0.0140,
            )
        ],
        lo,
        hi,
    )


def fir():
    """Snowed in, like everything else. 2.3 tall."""
    tiers = ((0.20, 0.78, 0.62), (0.66, 0.64, 0.58), (1.08, 0.50, 0.54), (1.46, 0.36, 0.52))

    def boughs(P):
        a, r = around(P), np.hypot(P[:, 0], P[:, 1])
        best = np.full(len(P), 9.0, np.float32)
        for i, (z, wide, high) in enumerate(tiers):
            t = np.clip((P[:, 2] - z) / high, 0, 1)
            # Long fingers that hang at their ends.
            n = 9 - i
            k = np.abs(np.sin(a * n / 2 + i * 1.3))
            edge = wide * (1 - t) ** 0.85 * (0.80 + 0.20 * k)
            sag = z - 0.06 * k + 0.16 * (1 - np.clip(r / wide, 0, 1))
            best = np.minimum(best, np.maximum((r - edge) * 0.72, sag - P[:, 2]))
        return best

    green = lambda P: 0.012 * noise(P, 26) + 0.010 * noise(P, 12)
    cap = lambda P: np.maximum(
        boughs(P) - 0.045, 0.045 - 0.09 * noise(P, 4) - (boughs(P - V(0, 0, 0.11)) - boughs(P)) * 0.9
    )
    needles = lambda P: (
        V(0.030, 0.150, 0.075)
        + (V(0.075, 0.27, 0.12) - V(0.030, 0.150, 0.075)) * np.clip(0.5 + noise(P, 15), 0, 1)[:, None],
        np.full(len(P), 0.9),
        np.zeros(len(P)),
        np.zeros(len(P)),
    )
    return [
        part(
            "trunk",
            tube((0, 0, 0.14), 0.10, 0.16, 0.01),
            (-0.11, -0.11, 0),
            (0.11, 0.11, 0.30),
            flat((0.16, 0.08, 0.035), 0.9),
            40,
            0.0130,
        ),
        part("boughs", bump(boughs, green), (-0.84, -0.84, 0.08), (0.84, 0.84, 2.04), needles, 620, 0.0190),
        part("load", cap, (-0.86, -0.86, 0.20), (0.86, 0.86, 2.12), flat(SNOW, 0.92), 620, 0.0190, texture=0.7),
    ]


def lamppost():
    """In the middle of the island, with the council's opinion on it. 2.5 tall, the light at 2.36."""
    post = mix(
        0.03,
        tube((0, 0, 0.10), 0.13, 0.10, 0.03),
        cone((0, 0, 0.1), (0, 0, 2.12), 0.058, 0.040),
        ring((0, 0, 0.46), 0.060, 0.022),
        ring((0, 0, 2.05), 0.060, 0.026),
    )
    cage = mix(
        0.004,
        tube((0, 0, 2.175), 0.125, 0.018, 0.008),
        *[
            cone(
                (0.115 * np.sin(a), 0.115 * np.cos(a), 2.18), (0.155 * np.sin(a), 0.155 * np.cos(a), 2.50), 0.011, 0.011
            )
            for a in np.linspace(0.3, 0.3 + 2 * np.pi, 7)[:-1]
        ],
        cone((0, 0, 2.52), (0, 0, 2.66), 0.17, 0.03),
    )
    glass = cone((0, 0, 2.23), (0, 0, 2.43), 0.085, 0.120)
    hood = egg((0, 0, 2.66), (0.18, 0.18, 0.085))
    sign = box((0, -0.075, 1.50), (0.36, 0.016, 0.215), 0.012)
    words = letters("NO\nDUMPING", 0.68, 0.39, 96)
    face = lambda P: np.maximum(words(P[:, 0] / 0.34, (P[:, 2] - 1.50) / 0.195), P[:, 1] + 0.075)
    frame = lambda P: np.maximum(np.maximum(np.abs(P[:, 0]) - 0.335, np.abs(P[:, 2] - 1.50) - 0.190), P[:, 1] + 0.075)
    return [
        part("post", post, (-0.16, -0.16, 0), (0.16, 0.16, 2.14), flat((0.035, 0.060, 0.065), 0.45), 300, 0.0105),
        part(
            "cage",
            cage,
            (-0.20, -0.20, 2.14),
            (0.20, 0.20, 2.70),
            flat((0.035, 0.060, 0.065), 0.45),
            420,
            0.0080,
            thin=True,
        ),
        part("glass", glass, (-0.14, -0.14, 2.14), (0.14, 0.14, 2.56), flat(GLOW, 0.15), 120, 0.0080),
        part("hood", hood, (-0.20, -0.20, 2.58), (0.20, 0.20, 2.78), flat(SNOW, 0.9), 120, 0.0085),
        part(
            "sign",
            sign,
            (-0.38, -0.10, 1.26),
            (0.38, -0.05, 1.74),
            paint(flat(RED, 0.45), (frame, WHITE, 0.45, 0, 0.004), (face, (0.02, 0.02, 0.03), 0.5, 0, 0.004)),
            80,
            0.0062,
            texture=2.6,
        ),
    ]


def picket():
    """A metre of fence along x."""
    slat = (
        lambda x: lambda P: np.maximum.reduce(
            [
                np.abs(P[:, 0] - x) - 0.052,
                np.abs(P[:, 1]) - 0.018,
                P[:, 2] - 0.52 - (0.052 - np.abs(P[:, 0] - x)) * 1.1,
                -P[:, 2],
            ]
        )
        - 0.006
    )
    slats = mix(0.001, *[slat(x) for x in (-0.40, -0.20, 0.0, 0.20, 0.40)])
    rails = mix(0.001, *[box((0, 0.030, z), (0.50, 0.016, 0.030), 0.006) for z in (0.16, 0.38)])
    caps = mix(0.001, *[egg((x, 0, 0.585), (0.060, 0.036, 0.030)) for x in (-0.40, -0.20, 0.0, 0.20, 0.40)])
    return [
        part(
            "slats",
            mix(0.002, slats, rails),
            (-0.50, -0.03, 0),
            (0.50, 0.05, 0.60),
            flat((0.86, 0.85, 0.82), 0.6),
            200,
            0.0085,
        ),
        part("caps", caps, (-0.48, -0.05, 0.54), (0.48, 0.05, 0.62), flat(SNOW, 0.9), 90, 0.0075, thin=True),
    ]


def mailbox():
    """With the flag up. 1.0 tall."""
    barrel = (
        lambda P: np.maximum.reduce(
            [
                np.minimum(
                    np.hypot(P[:, 0], P[:, 2] - 0.84) - 0.12,
                    np.maximum(np.abs(P[:, 0]) - 0.12, np.abs(P[:, 2] - 0.78) - 0.07),
                ),
                np.abs(P[:, 1]) - 0.20,
            ]
        )
        - 0.008
    )
    flag = mix(
        0.002,
        box((0.145, -0.02, 0.92), (0.008, 0.014, 0.11), 0.004),
        box((0.145, 0.025, 1.0), (0.008, 0.055, 0.032), 0.004),
    )
    lid = lambda P: np.maximum(barrel(P) - 0.01, P[:, 1] + 0.185)
    return [
        part(
            "post",
            box((0, 0.02, 0.34), (0.045, 0.045, 0.36), 0.012),
            (-0.05, -0.03, 0),
            (0.05, 0.07, 0.72),
            flat(WOOD, 0.85),
            50,
            0.0085,
        ),
        part(
            "barrel",
            barrel,
            (-0.14, -0.22, 0.68),
            (0.14, 0.22, 0.99),
            paint(LACQUER, (lid, (0.86, 0.86, 0.84), 0.4, 0, 0.006)),
            200,
            0.0072,
        ),
        part("flag", flag, (0.13, -0.05, 0.80), (0.16, 0.09, 1.05), flat(RED, 0.4), 60, 0.0050, thin=True),
        part(
            "load",
            bump(egg((0, 0, 0.975), (0.125, 0.20, 0.060)), lambda P: 0.01 * noise(P, 14)),
            (-0.14, -0.22, 0.90),
            (0.14, 0.22, 1.05),
            flat(SNOW, 0.9),
            110,
            0.0075,
        ),
    ]


def gnome():
    """Has seen it all from under there. 0.62 tall."""
    hat = mix(0.03, cone((0, 0.01, 0.37), (0.02, 0.05, 0.62), 0.118, 0.012), ring((0, 0.0, 0.355), 0.105, 0.022))
    beard = bump(
        mix(
            0.03,
            egg((0, -0.085, 0.265), (0.105, 0.060, 0.085)),
            cone((0, -0.10, 0.24), (0, -0.115, 0.13), 0.070, 0.020),
        ),
        lambda P: 0.006 * np.sin(P[:, 0] * 120 + P[:, 2] * 30),
    )
    body = mix(
        0.03,
        cone((0, 0, 0.10), (0, 0, 0.24), 0.135, 0.100),
        mirror(cone((0.10, -0.01, 0.22), (0.085, -0.115, 0.145), 0.040, 0.034)),
    )
    face = mix(0.01, ball((0, -0.01, 0.315), 0.098), ball((0, -0.110, 0.318), 0.030))
    boots = mirror(egg((0.06, -0.045, 0.030), (0.055, 0.080, 0.042)))
    return [
        part("hat", hat, (-0.13, -0.13, 0.32), (0.13, 0.13, 0.64), flat(SEAT, 0.5, 0, 1), 160, 0.0060),
        part(
            "face",
            face,
            (-0.11, -0.15, 0.20),
            (0.11, 0.10, 0.42),
            paint(flat((0.86, 0.50, 0.36), 0.5), (mirror(ball((0.036, -0.098, 0.340), 0.013)), DARK, 0.2, 0, 0.004)),
            110,
            0.0055,
            texture=1.6,
        ),
        part("beard", beard, (-0.12, -0.16, 0.10), (0.12, -0.01, 0.36), flat((0.90, 0.89, 0.87), 0.8), 160, 0.0055),
        part("body", body, (-0.16, -0.16, 0.02), (0.16, 0.14, 0.32), flat((0.10, 0.20, 0.42), 0.6), 150, 0.0065),
        part("boots", boots, (-0.13, -0.14, 0), (0.13, 0.05, 0.08), flat((0.10, 0.045, 0.02), 0.5), 70, 0.0060),
    ]


def flamingo():
    """A present. Two wire legs, 0.95 tall."""
    body = mix(0.05, egg((0, 0.06, 0.52), (0.110, 0.200, 0.120)), cone((0, 0.20, 0.55), (0, 0.33, 0.50), 0.060, 0.018))
    neck = mix(
        0.02,
        cone((0, -0.08, 0.56), (0, -0.175, 0.66), 0.050, 0.036),
        cone((0, -0.175, 0.66), (0, -0.11, 0.80), 0.036, 0.032),
        cone((0, -0.11, 0.80), (0, -0.165, 0.90), 0.032, 0.046),
        ball((0, -0.185, 0.905), 0.055),
    )
    bill = mix(0.01, cone((0, -0.225, 0.895), (0, -0.290, 0.850), 0.030, 0.012))
    legs = mirror(cone((0.035, 0.05, 0.42), (0.045, 0.05, 0.0), 0.011, 0.011))
    wing = mirror(egg((0.095, 0.085, 0.54), (0.030, 0.140, 0.080)))
    feathers = lambda P: 0.008 * np.abs(np.sin(P[:, 1] * 40 + P[:, 2] * 22))
    return [
        part(
            "bird",
            mix(0.02, body, neck, bump(wing, feathers)),
            (-0.14, -0.26, 0.38),
            (0.14, 0.36, 0.98),
            paint(flat((0.95, 0.24, 0.40), 0.3), (mirror(ball((0.046, -0.205, 0.925), 0.013)), DARK, 0.2, 0, 0.004)),
            420,
            0.0070,
        ),
        part(
            "bill",
            bill,
            (-0.04, -0.32, 0.82),
            (0.04, -0.20, 0.93),
            paint(flat((0.95, 0.80, 0.60), 0.3), (lambda P: P[:, 1] + 0.262, DARK, 0.3, 0, 0.006)),
            50,
            0.0045,
        ),
        part("legs", legs, (-0.07, 0.03, 0), (0.07, 0.07, 0.46), flat(STEEL, 0.4, 1), 40, 0.0045, thin=True),
    ]


def snowman():
    """Somebody made him in the road. 1.3 tall."""
    body = bump(
        both(
            mix(0.05, egg((0, 0, 0.27), (0.40, 0.39, 0.32)), ball((0, 0, 0.72), 0.265), ball((0, 0, 1.08), 0.20)),
            above(0),
        ),
        lambda P: 0.015 * noise(P, 7) + 0.006 * noise(P, 20),
    )
    y = lambda z, r, c: -np.sqrt(max(r * r - (z - c) ** 2, 0))
    coal = mix(
        0.001,
        mirror(ball((0.070, -0.182, 1.140), 0.026)),
        *[ball((x, -0.190 + abs(x) * 0.16, 1.025 - x * x * 3.5), 0.016) for x in (-0.075, -0.040, 0, 0.040, 0.075)],
        *[ball((0, y(z, 0.265, 0.72) - 0.002, z), 0.028) for z in (0.65, 0.76, 0.86)],
    )
    carrot = cone((0, -0.18, 1.085), (0.02, -0.43, 1.075), 0.040, 0.008)
    bucket = turn(cone((0, 0.02, 1.25), (0, 0.02, 1.44), 0.165, 0.115), (0, 0, 1.25), "x", -10)
    bucket = both(bucket, turn(lambda P: np.abs(P[:, 2] - 1.34) - 0.115, (0, 0, 1.25), "x", -10))
    arm = mirror(
        mix(
            0.01,
            cone((0.22, 0, 0.80), (0.50, -0.07, 0.94), 0.020, 0.014),
            cone((0.44, -0.06, 0.91), (0.52, -0.14, 1.0), 0.012, 0.008),
        )
    )
    scarf = bump(ring((0, 0, 0.92), 0.185, 0.050, (1, 1, 0.8)), lambda P: 0.008 * np.sin(around(P) * 36))
    return [
        part("body", body, (-0.42, -0.41, 0), (0.42, 0.41, 1.30), flat(SNOW, 0.85), 380, 0.0125, texture=0.8),
        part("coal", coal, (-0.12, -0.31, 0.60), (0.12, -0.13, 1.18), flat(DARK, 0.6), 160, 0.0062, thin=True),
        part(
            "carrot",
            carrot,
            (-0.05, -0.45, 1.02),
            (0.06, -0.14, 1.14),
            flat((0.95, 0.33, 0.02), 0.6),
            50,
            0.0062,
            thin=True,
        ),
        part("bucket", bucket, (-0.20, -0.20, 1.18), (0.20, 0.24, 1.50), flat(STEEL, 0.4, 1), 140, 0.0085),
        part(
            "arms",
            arm,
            (-0.56, -0.18, 0.76),
            (0.56, 0.02, 1.04),
            flat((0.12, 0.055, 0.02), 0.85),
            90,
            0.0062,
            thin=True,
        ),
        part("scarf", scarf, (-0.25, -0.25, 0.86), (0.25, 0.25, 0.98), flat(RED, 0.9), 160, 0.0070),
    ]


def sack():
    """Twenty-five kilos of it. 0.72 tall."""
    belly = mix(0.06, box((0, 0, 0.27), (0.27, 0.16, 0.25), 0.13), box((0, 0, 0.08), (0.30, 0.19, 0.08), 0.07))
    top = mix(0.03, cone((0, 0, 0.52), (0, 0, 0.60), 0.13, 0.055), cone((0, 0, 0.60), (0, 0, 0.70), 0.050, 0.125, 0.7))
    shape = bump(
        mix(0.06, belly, top),
        lambda P: 0.010 * noise(P, 7)
        + 0.014 * np.sin(around(P) * 11) * np.clip((P[:, 2] - 0.44) / 0.1, 0, 1)
        + 0.0016 * np.sin(P[:, 0] * 260) * np.sin(P[:, 2] * 260),
    )
    words = letters("SALT", 0.46, 0.20, 170)
    label = lambda P: words(P[:, 0] * np.sign(-P[:, 1]) / 0.23, (P[:, 2] - 0.27) / 0.10)
    bars = lambda P: np.abs(np.abs(P[:, 2] - 0.27) - 0.145) - 0.012
    cord = bump(ring((0, 0, 0.605), 0.058, 0.019), lambda P: 0.004 * np.sin(around(P) * 30))
    return [
        part(
            "sack",
            shape,
            (-0.32, -0.21, 0),
            (0.32, 0.21, 0.76),
            paint(
                flat((0.84, 0.80, 0.70), 0.9),
                (bars, (0.03, 0.22, 0.60), 0.8, 0, 0.006),
                (label, (0.03, 0.22, 0.60), 0.8, 0, 0.004),
            ),
            480,
            0.0080,
            texture=2.2,
        ),
        part("cord", cord, (-0.09, -0.09, 0.57), (0.09, 0.09, 0.64), flat(RED, 0.8), 110, 0.0055, thin=True),
    ]


def clod():
    """A plough's worth of snow on its way next door, one across."""
    lump = mix(
        0.12,
        *[
            ball(c, r)
            for c, r in (
                ((0, 0, 0), 0.34),
                ((0.22, 0.10, 0.05), 0.22),
                ((-0.20, -0.14, 0.08), 0.24),
                ((0.02, -0.22, -0.12), 0.20),
                ((-0.10, 0.22, -0.06), 0.21),
                ((0.10, 0.02, 0.24), 0.19),
            )
        ],
    )
    return [
        part(
            "clod",
            bump(lump, lambda P: 0.05 * noise(P, 6) + 0.022 * noise(P, 15)),
            (-0.5, -0.5, -0.45),
            (0.5, 0.5, 0.5),
            flat(SNOW, 0.9),
            320,
            0.0130,
        )
    ]


def bin():
    """Collection is on Thursdays. 0.95 tall."""
    body = (
        lambda P: np.maximum.reduce(
            [
                np.abs(P[:, 0]) - 0.19 - 0.05 * P[:, 2],
                np.abs(P[:, 1]) - 0.19 - 0.05 * P[:, 2],
                np.abs(P[:, 2] - 0.44) - 0.36,
            ]
        )
        - 0.015
    )
    lid = mix(
        0.02, box((0, 0, 0.845), (0.255, 0.265, 0.035), 0.025), box((0, 0.27, 0.835), (0.16, 0.025, 0.025), 0.015)
    )
    wheels = mirror(
        lambda P: np.maximum(np.hypot(P[:, 1] - 0.17, P[:, 2] - 0.085) - 0.085, np.abs(P[:, 0] - 0.17) - 0.035)
    )
    grooves = lambda P: -0.008 * (np.abs(np.sin(P[:, 0] * 30)) < 0.2) * (np.abs(P[:, 2] - 0.46) < 0.22)
    return [
        part(
            "body",
            bump(body, grooves),
            (-0.26, -0.26, 0.06),
            (0.26, 0.26, 0.84),
            flat((0.035, 0.145, 0.095), 0.5),
            130,
            0.0105,
        ),
        part("lid", lid, (-0.28, -0.29, 0.79), (0.28, 0.31, 0.90), flat((0.035, 0.145, 0.095), 0.45), 90, 0.0100),
        part("wheels", wheels, (-0.22, 0.07, 0), (0.22, 0.27, 0.18), flat(RUBBER, 0.8), 70, 0.0085),
        part(
            "load",
            bump(egg((0, 0, 0.885), (0.235, 0.245, 0.095)), lambda P: 0.014 * noise(P, 9)),
            (-0.26, -0.27, 0.80),
            (0.26, 0.27, 1.0),
            flat(SNOW, 0.9),
            110,
            0.0100,
        ),
    ]


def bush():
    """Box, clipped round, until this morning. 0.9 across."""
    round_ = both(egg((0, 0, 0.26), (0.45, 0.42, 0.40)), above(0))
    leaves = lambda P: 0.030 * noise(P, 16) + 0.018 * noise(P, 34)
    load = both(egg((0.02, 0, 0.45), (0.42, 0.39, 0.27)), lambda P: 0.40 + 0.05 * noise(P, 5) - P[:, 2])
    tone = lambda P: (
        V(0.030, 0.13, 0.05) + V(0.05, 0.13, 0.04) * np.clip(0.5 + noise(P, 18), 0, 1)[:, None],
        np.full(len(P), 0.9),
        np.zeros(len(P)),
        np.zeros(len(P)),
    )
    return [
        part("leaves", bump(round_, leaves), (-0.48, -0.45, 0), (0.48, 0.45, 0.68), tone, 240, 0.0120),
        part("load", bump(load, drift), (-0.46, -0.43, 0.34), (0.46, 0.43, 0.78), flat(SNOW, 0.9), 200, 0.0120),
    ]


CAST = {
    f.__name__: f
    for f in (
        tractor,
        blade,
        wheel,
        wheel_small,
        council,
        chute,
        beacon,
        house,
        cottage,
        fir,
        lamppost,
        picket,
        mailbox,
        gnome,
        flamingo,
        snowman,
        sack,
        clod,
        bin,
        bush,
    )
}
