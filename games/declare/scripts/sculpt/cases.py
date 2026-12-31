"""The suitcase of Nothing to Declare, in light grey where a player's colour goes: `tray` and `lid` lie open on the
table (seen from above, the hinge towards +y), `shut` stands on the belt.

The tray's origin is the middle of its inside, on the bottom; the lid's is the middle of the hinge, and it is modelled
folded all the way back, flat. The shut case stands on z = 0, its front towards -y.
"""

import numpy as np

from clay import V, ball, both, box, bump, cone, cut, egg, grow, mirror, mix, noise, ring, tube, turn
from figure import GOLD, SEAT, STEEL, WHITE, flat, paint
from things import DARK, below, capsule, left_of, lying, part, pill, slab

# Inside; client/src/things.ts has the same numbers.
W, H = 4.4, 3.0
DEEP = 0.62
WALL = 0.17
LEATHER = (0.17, 0.065, 0.028)
LINING = (0.80, 0.60, 0.40)
SHELL = flat(SEAT, 0.34, 0, 1)

rect = lambda w, h, r=0.0: lambda P: _rounded(np.abs(P[:, 0]) - w / 2 + r, np.abs(P[:, 1]) - h / 2 + r) - r
_rounded = lambda a, b: np.minimum(np.maximum(a, b), 0) + np.hypot(np.maximum(a, 0), np.maximum(b, 0))
move = lambda f, x=0, y=0, z=0: lambda P: f(P - V(x, y, z))
corners = lambda f: lambda P: f(np.concatenate([np.abs(P[:, :2]), P[:, 2:]], 1))
quilt = lambda P: np.minimum(
    np.abs(((P[:, 0] + P[:, 1]) / 0.44) % 1 - 0.5), np.abs(((P[:, 0] - P[:, 1]) / 0.44) % 1 - 0.5)
)


def stitches(d, P, along):
    """A row of stitches where d is 0."""
    return np.maximum(np.abs(d) - 0.007, np.abs((along / 0.075) % 1 - 0.5) * 0.075 - 0.024)


def tray():
    outer = slab(rect(W + 2 * WALL, H + 2 * WALL, 0.30), DEEP / 2 - 0.05, DEEP / 2 + 0.05, 0.09)
    inner = move(slab(rect(W + 0.05, H + 0.05, 0.16), DEEP, DEEP, 0.05), 0, 0, 0)
    rim = both(
        slab(
            lambda P: np.abs(rect(W + 2 * WALL - 0.12, H + 2 * WALL - 0.12, 0.26)(P)) - 0.058, DEEP - 0.01, 0.045, 0.03
        ),
        below(9),
    )
    ribs = (
        lambda P: 0.018
        * np.sin(P[:, 2] * 32)
        * (np.maximum(np.abs(P[:, 0]) - W / 2 - 0.1, np.abs(P[:, 1]) - H / 2 - 0.1) > 0)
    )
    shell = bump(cut(0.03, outer, inner), ribs)
    puff = lambda P: 0.030 * (1 - np.exp(-((quilt(P) / 0.10) ** 2)))
    cloth = cut(
        0.05,
        slab(rect(W + 0.10, H + 0.10, 0.18), DEEP / 2, DEEP / 2 + 0.01, 0.03),
        move(slab(rect(W - 0.01, H - 0.01, 0.14), DEEP, DEEP - 0.05, 0.05), 0, 0, 0.0),
    )
    cloth = bump(cloth, lambda P: puff(P) * (P[:, 2] < 0.12) + 0.004 * noise(P, 13))
    pads = corners(
        both(
            both(
                grow(outer, 0.022), lambda P: 0.62 - (P[:, 0] - W / 2 - WALL + 0.45) - (P[:, 1] - H / 2 - WALL + 0.45)
            ),
            below(DEEP - 0.05),
        )
    )
    clasp = lambda x: mix(
        0.01,
        box((x, -H / 2 - WALL - 0.03, DEEP - 0.1), (0.17, 0.035, 0.11), 0.025),
        box((x, -H / 2 - WALL - 0.07, DEEP - 0.12), (0.075, 0.03, 0.07), 0.02),
    )
    hinges = mirror(
        mix(
            0.01,
            turn(
                tube((1.35, H / 2 + WALL + 0.02, DEEP - 0.02), 0.045, 0.24, 0.01),
                (1.35, H / 2 + WALL + 0.02, DEEP - 0.02),
                "y",
                90,
            ),
            box((1.35, H / 2 + WALL - 0.02, DEEP - 0.12), (0.22, 0.035, 0.10), 0.02),
        )
    )
    grip = mix(
        0.03,
        capsule(-0.34, -H / 2 - WALL - 0.17, 0.34, -H / 2 - WALL - 0.17, 0.06, 0.32),
        mirror(cone((0.36, -H / 2 - WALL - 0.16, 0.32), (0.42, -H / 2 - WALL + 0.02, 0.32), 0.055, 0.06)),
    )
    big = lambda P: stitches(
        rect(W + 2 * WALL - 0.12, H + 2 * WALL - 0.12, 0.26)(P), P, np.where(np.abs(P[:, 0]) > W / 2, P[:, 1], P[:, 0])
    )
    return [
        part(
            "shell",
            shell,
            (-W / 2 - 0.26, -H / 2 - 0.26, -0.12),
            (W / 2 + 0.26, H / 2 + 0.26, DEEP + 0.02),
            SHELL,
            900,
            0.026,
            texture=0.7,
        ),
        part(
            "rim",
            rim,
            (-W / 2 - 0.26, -H / 2 - 0.26, DEEP - 0.1),
            (W / 2 + 0.26, H / 2 + 0.26, DEEP + 0.08),
            paint(flat(LEATHER, 0.45), (big, (0.86, 0.66, 0.36), 0.7, 0, 0.006)),
            900,
            0.018,
        ),
        part(
            "cloth",
            cloth,
            (-W / 2 - 0.12, -H / 2 - 0.12, -0.04),
            (W / 2 + 0.12, H / 2 + 0.12, DEEP),
            paint(
                flat(LINING, 0.92),
                (lambda P: np.maximum(quilt(P) * 0.44 - 0.012, P[:, 2] - 0.12), (0.55, 0.36, 0.20), 0.9, 0, 0.02),
            ),
            900,
            0.022,
            texture=0.8,
        ),
        part(
            "pads",
            pads,
            (-W / 2 - 0.3, -H / 2 - 0.3, -0.16),
            (W / 2 + 0.3, H / 2 + 0.3, DEEP),
            flat(LEATHER, 0.42),
            700,
            0.022,
            texture=0.7,
        ),
        part(
            "metal",
            mix(0.001, clasp(-1.3), clasp(1.3), hinges),
            (-1.7, -H / 2 - 0.34, 0.3),
            (1.7, H / 2 + 0.3, DEEP + 0.1),
            flat(GOLD, 0.22, 1),
            700,
            0.013,
            thin=True,
        ),
        part(
            "grip",
            grip,
            (-0.52, -H / 2 - 0.44, 0.2),
            (0.52, -H / 2 - 0.1, 0.44),
            flat(LEATHER, 0.42),
            260,
            0.014,
            thin=True,
        ),
    ]


def lid():
    """The upper half, folded back: its inside faces up."""
    h = H + 2 * WALL
    mid = h / 2
    at = lambda f: move(f, 0, mid, 0)
    outer = at(slab(rect(W + 2 * WALL, h, 0.30), 0.14, 0.17, 0.08))
    inner = at(slab(rect(W + 0.05, H + 0.05, 0.16), 0.38, 0.30, 0.05))
    cloth = at(
        cut(0.04, slab(rect(W + 0.10, H + 0.10, 0.18), 0.17, 0.13, 0.03), slab(rect(W, H, 0.14), 0.42, 0.30, 0.05))
    )
    cloth = bump(
        cloth, lambda P: 0.024 * (1 - np.exp(-((quilt(P) / 0.10) ** 2))) * (P[:, 2] < 0.2) + 0.004 * noise(P, 13)
    )
    rim = at(slab(lambda P: np.abs(rect(W + 2 * WALL - 0.12, h - 0.12, 0.26)(P)) - 0.058, 0.30, 0.03, 0.025))
    # A pocket with an elastic edge, bulging a little.
    fill = lambda P: 0.10 * np.clip(1 - (P[:, 0] / 1.9) ** 2, 0, 1) * np.clip(1 - ((P[:, 1] - 2.2) / 0.9) ** 2, 0, 1)
    gather = lambda P: 0.016 * np.sin(P[:, 0] * 40 + 2 * noise(P, 3)) * np.exp(-(((P[:, 1] - 1.42) / 0.22) ** 2))
    pocket = (
        lambda P: np.maximum(
            np.maximum(np.abs(P[:, 0]) - 1.95, np.abs(P[:, 1] - 2.2) - 0.86),
            np.abs(P[:, 2] - 0.15 - fill(P) - gather(P)) - 0.022,
        )
        * 0.7
    )
    edge = (
        lambda P: np.maximum(
            np.abs(P[:, 0]) - 1.95, np.hypot(P[:, 1] - 1.36, P[:, 2] - 0.17 - fill(P) - gather(P)) - 0.045
        )
        * 0.7
    )
    strap = (
        lambda x: lambda P: np.maximum(
            np.maximum(np.abs(P[:, 0] - x) - 0.105, np.abs(P[:, 1] - mid) - 1.46),
            np.abs(P[:, 2] - 0.20 - fill(P) - 0.03) - 0.016,
        )
        * 0.7
    )
    buckles = mirror(
        cut(0.01, box((1.25, 0.86, 0.26), (0.16, 0.12, 0.03), 0.03), box((1.25, 0.86, 0.28), (0.10, 0.065, 0.06), 0.02))
    )
    pads = lambda P: corners(
        both(
            both(
                grow(slab(rect(W + 2 * WALL, h, 0.30), 0.14, 0.17, 0.08), 0.022),
                lambda Q: 0.62 - (Q[:, 0] - W / 2 - WALL + 0.45) - (Q[:, 1] - h / 2 + 0.45),
            ),
            below(0.26),
        )
    )(P - V(0, mid, 0))
    seam = lambda P: np.minimum(
        stitches(np.abs(P[:, 0]) - 1.32, P, P[:, 1]), stitches(np.abs(P[:, 0]) - 1.18, P, P[:, 1])
    )
    dots = (
        lambda P: np.hypot(
            ((P[:, 0] / 0.30 + 0.5 * (np.round(P[:, 1] / 0.15) % 2)) % 1 - 0.5) * 0.30,
            (P[:, 1] / 0.15 - np.round(P[:, 1] / 0.15)) * 0.15,
        )
        - 0.032
    )
    lo, hi = (-W / 2 - 0.26, -0.06, -0.1), (W / 2 + 0.26, h + 0.06, 0.36)
    return [
        part("shell", cut(0.03, outer, inner), lo, hi, SHELL, 700, 0.026, texture=0.6),
        part("rim", rim, lo, hi, flat(LEATHER, 0.45), 700, 0.018),
        part(
            "cloth",
            cloth,
            lo,
            hi,
            paint(flat(LINING, 0.92), (lambda P: quilt(P) * 0.44 - 0.012, (0.55, 0.36, 0.20), 0.9, 0, 0.02)),
            700,
            0.022,
            texture=0.7,
        ),
        part(
            "pocket",
            mix(0.02, pocket, edge),
            (-2.0, 1.25, 0.05),
            (2.0, 3.1, 0.36),
            paint(flat((0.62, 0.36, 0.20), 0.9), (dots, (0.86, 0.68, 0.46), 0.9, 0, 0.01)),
            900,
            0.018,
            texture=0.8,
        ),
        part(
            "straps",
            mix(0.001, strap(-1.25), strap(1.25)),
            (-1.4, 0.15, 0.1),
            (1.4, 3.2, 0.42),
            paint(flat(LEATHER, 0.5), (seam, (0.86, 0.66, 0.36), 0.7, 0, 0.006)),
            360,
            0.013,
            thin=True,
        ),
        part("buckles", buckles, (-1.45, 0.7, 0.2), (1.45, 1.0, 0.32), flat(GOLD, 0.22, 1), 360, 0.010, thin=True),
        part(
            "pads",
            pads,
            (-W / 2 - 0.3, -0.06, -0.12),
            (W / 2 + 0.3, h + 0.1, 0.3),
            flat(LEATHER, 0.42),
            500,
            0.022,
            texture=0.5,
        ),
    ]


def shut():
    """Standing up, 2.1 wide."""
    w, h, d = 2.1, 1.46, 0.74
    z = h / 2 + 0.06
    r2 = lambda P: _rounded(np.abs(P[:, 0]) - w / 2 + 0.2, np.abs(P[:, 2] - z) - h / 2 + 0.2) - 0.2

    def body(P):
        a, b = r2(P) + 0.09, np.abs(P[:, 1]) - d / 2 + 0.09
        return np.minimum(np.maximum(a, b), 0) + np.hypot(np.maximum(a, 0), np.maximum(b, 0)) - 0.09

    grooves = lambda P: 0.012 * np.exp(-((((np.abs(P[:, 1]) - 0.2) / 0.02) ** 2))) * (r2(P) > -0.06) - 0.016 * np.exp(
        -(((r2(P) + 0.13) / 0.018) ** 2)
    ) * (np.abs(P[:, 1]) > d / 2 - 0.05)
    shell = bump(body, grooves)
    seam = lambda P: np.maximum(np.abs(P[:, 1]) - 0.035, np.abs(r2(P)) - 0.022)
    strap = mirror(both(grow(body, 0.026), lambda P: np.abs(P[:, 0] - 0.62) - 0.085))
    stitched = lambda P: np.minimum(stitches(np.abs(np.abs(P[:, 0]) - 0.62) - 0.062, P, P[:, 2] + P[:, 1]), 1)
    buckles = mirror(
        cut(
            0.008,
            box((0.62, -d / 2 - 0.045, z + 0.42), (0.125, 0.028, 0.10), 0.025),
            box((0.62, -d / 2 - 0.06, z + 0.42), (0.075, 0.05, 0.055), 0.015),
        )
    )
    prong = mirror(cone((0.62, -d / 2 - 0.075, z + 0.33), (0.62, -d / 2 - 0.065, z + 0.46), 0.014, 0.014))
    pads = mirror(
        both(
            both(grow(body, 0.018), lambda P: 0.52 - (P[:, 0] - w / 2 + 0.36) - (np.abs(P[:, 2] - z) - h / 2 + 0.36)),
            lambda P: -P[:, 0],
        )
    )
    grip = mix(
        0.03,
        cone((-0.19, 0, z + h / 2 + 0.17), (0.19, 0, z + h / 2 + 0.17), 0.05, 0.05),
        mirror(cone((0.19, 0, z + h / 2 + 0.17), (0.27, 0, z + h / 2 + 0.01), 0.045, 0.05)),
    )
    feet = mirror(mix(0.001, ball((0.8, -0.24, 0.05), 0.06), ball((0.8, 0.24, 0.05), 0.06)))
    front = lambda f: lambda P: np.maximum(f(P), P[:, 1] + d / 2 - 0.05)
    disc = lambda x, dz, r: front(lambda P: np.hypot(P[:, 0] - x, P[:, 2] - z - dz) - r)
    # Stickers: a sun over the sea, a ticket, a star.
    sea = front(
        lambda P: np.maximum(
            np.hypot(P[:, 0] + 0.02, P[:, 2] - z + 0.28) - 0.205, P[:, 2] - z + 0.31 + 0.012 * np.sin(P[:, 0] * 45)
        )
    )
    star = front(
        lambda P: np.hypot(P[:, 0] - 0.20, P[:, 2] - z - 0.20)
        - 0.105
        - 0.045 * np.cos(5 * np.arctan2(P[:, 0] - 0.20, P[:, 2] - z - 0.20))
    )
    ticket = lambda g: front(
        lambda P: np.maximum(
            np.abs((P[:, 0] + 0.24) * 0.96 + (P[:, 2] - z - 0.22) * 0.26) - 0.20 - g,
            np.abs((P[:, 2] - z - 0.22) * 0.96 - (P[:, 0] + 0.24) * 0.26) - 0.115 - g,
        )
    )
    bars = front(
        lambda P: np.maximum(
            np.abs((((P[:, 0] + 0.24) * 0.96 + (P[:, 2] - z - 0.22) * 0.26) / 0.05) % 1 - 0.5) * 0.05 - 0.009,
            np.maximum(
                np.abs((P[:, 0] + 0.24) * 0.96 + (P[:, 2] - z - 0.22) * 0.26) - 0.15,
                np.abs((P[:, 2] - z - 0.22) * 0.96 - (P[:, 0] + 0.24) * 0.26 + 0.03) - 0.05,
            ),
        )
    )
    stuck = paint(
        SHELL,
        (seam, (0.10, 0.10, 0.11), 0.5, 0, 0.01),
        (disc(-0.02, -0.28, 0.235), WHITE, 0.35, 0, 0.006),
        (disc(-0.02, -0.28, 0.205), (0.95, 0.42, 0.04), 0.35, 0, 0.006),
        (disc(-0.02, -0.25, 0.075), (0.98, 0.80, 0.25), 0.35, 0, 0.006),
        (sea, (0.015, 0.20, 0.42), 0.35, 0, 0.006),
        (ticket(0.02), WHITE, 0.35, 0, 0.006),
        (ticket(0.0), (0.05, 0.42, 0.36), 0.35, 0, 0.006),
        (bars, WHITE, 0.35, 0, 0.004),
        (front(lambda P: star(P) - 0.022), WHITE, 0.35, 0, 0.006),
        (star, (0.90, 0.10, 0.22), 0.35, 0, 0.006),
    )
    lo, hi = (-w / 2 - 0.06, -d / 2 - 0.1, -0.02), (w / 2 + 0.06, d / 2 + 0.08, h + 0.12)
    return [
        part("shell", shell, lo, hi, stuck, 900, 0.013, texture=1.1),
        part(
            "straps",
            strap,
            lo,
            hi,
            paint(flat(LEATHER, 0.45), (stitched, (0.86, 0.66, 0.36), 0.7, 0, 0.006)),
            600,
            0.012,
        ),
        part("pads", mix(0.001, pads, feet), lo, hi, flat(LEATHER, 0.42), 600, 0.013),
        part("grip", grip, (-0.36, -0.08, h), (0.36, 0.08, h + 0.34), flat(LEATHER, 0.4), 240, 0.010, thin=True),
        part(
            "buckles",
            mix(0.001, buckles, prong),
            (-0.8, -d / 2 - 0.12, z + 0.25),
            (0.8, -d / 2, z + 0.56),
            flat(GOLD, 0.22, 1),
            360,
            0.008,
            thin=True,
        ),
    ]


CAST = {"tray": tray, "lid": lid, "shut": shut}
