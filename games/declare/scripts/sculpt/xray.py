"""xray.py <out dir>: what the scanner sees of every thing, and of the case itself.

Each thing always lies the same side up, so how much of what a ray from above goes through can be worked out here, from
the sculptures: a picture per thing, laid over each other in the game. Red is food, cloth and paper, green plastic, blue
metal, and their brightness how much of it there is.

  xray.webp   the things, TILE units a tile, COLUMNS across, in the order of ORDER
  case.webp   the case, SCREEN units
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import numpy as np
from PIL import Image

import cases
import things
from clay import V, ball, box, cone, mix, ring, tube
from things import capsule, pill, slab

PIXELS = 320
TILE = 2.24
COLUMNS = 6
# The scanner's window: how much it shows, and where its middle is from the middle of the case.
SCREEN, MIDDLE = (5.1, 3.8), (0, -0.12)
STEP = 0.014

O, P_, M = 0, 1, 2


def cog(x, y, r, teeth, z=0.12):
    a = lambda P: np.arctan2(P[:, 1] - y, P[:, 0] - x)
    d = lambda P: np.hypot(P[:, 0] - x, P[:, 1] - y)
    return lambda P: np.maximum(
        np.maximum(d(P) - r - 0.014 * np.sign(np.sin(a(P) * teeth)), 0.3 * r - d(P)), np.abs(P[:, 2] - z) - 0.02
    )


coil = lambda P: np.maximum(
    np.abs(np.hypot(P[:, 0], P[:, 1] + 0.12) - 0.05 - 0.012 * np.arctan2(P[:, 1] + 0.12, P[:, 0])) % 0.04 - 0.008,
    np.maximum(np.hypot(P[:, 0], P[:, 1] + 0.12) - 0.13, np.abs(P[:, 2] - 0.16) - 0.02),
)
whistle = lambda x, y, z: lambda P: np.maximum(
    np.abs(np.hypot(P[:, 0] - x, P[:, 1] - y) - 0.05) - 0.014, np.abs(P[:, 2] - z) - 0.05
)
seeds = mix(0.001, *[ball((0.09 * np.sin(i * 2.4), -0.35 + i * 0.075, 0.26), 0.02) for i in range(10)])

# part: (what of, how thick its wall is (None: solid), how dense); "*" is for the parts not named. Then what is inside.
SEEN = {
    "pan": ({"*": (M, None, 3.6), "grip": (P_, None, 3.0)}, []),
    "teapot": ({"*": (M, 0.035, 4.6), "handle": (M, None, 5.0)}, []),
    "wrench": ({"*": (M, None, 4.6)}, []),
    "clock": (
        {"*": (M, 0.03, 4.0), "face": (P_, None, 3.0), "hammer": (M, None, 6.0)},
        [
            (cog(0, 0.02, 0.13, 14), M, 9),
            (cog(0.17, -0.1, 0.09, 10), M, 9),
            (cog(-0.13, 0.17, 0.075, 9), M, 9),
            (coil, M, 8),
        ],
    ),
    "book": ({"*": (O, None, 2.0)}, []),
    "ham": (
        {"*": (O, None, 0.75), "bone": (O, None, 3.6)},
        [(cone((-0.32, 0, 0.27), (0.3, 0, 0.27), 0.075, 0.06), O, 3.0)],
    ),
    "baguette": ({"*": (O, None, 1.35)}, []),
    "teddy": ({"*": (O, None, 0.8), "eyes": (P_, None, 6.0)}, [(whistle(0, -0.2, 0.25), P_, 4)]),
    "duck": ({"*": (P_, 0.035, 5.0)}, [(whistle(-0.05, -0.2, 0.2), M, 3)]),
    "bottle": (
        {"*": (P_, 0.03, 4.0), "pump": (P_, 0.03, 5.0)},
        [
            (lambda P: np.maximum(pill(0, -0.3, 0, 0.0, 0.2)(P), np.abs(P[:, 2] - 0.2) - 0.14), P_, 1.1),
            (capsule(0, -0.42, 0, 0.45, 0.022, 0.2), P_, 7),
        ],
    ),
    "flipflop": ({"*": (P_, None, 2.4), "strap": (P_, None, 4.5)}, []),
    "goggles": ({"*": (P_, None, 3.2)}, []),
    "brush": ({"*": (P_, None, 2.2), "pins": (M, None, 6.0)}, []),
    "shirt": ({"*": (O, None, 1.35), "collar": (O, None, 3.0), "buttons": (P_, None, 12.0)}, []),
    "cactus": ({"*": (P_, None, 1.5), "pot": (O, 0.045, 4.5)}, [(seeds, P_, 5)]),
    "crown": ({"*": (M, None, 4.4), "velvet": (O, 0.03, 1.2), "pearls": (P_, None, 5.0), "gems": (P_, None, 6.0)}, []),
    "gnome": ({"*": (O, 0.045, 4.2), "details": (M, None, 5.0), "boots": (O, None, 2.2)}, []),
    "chicken": ({"*": (P_, 0.032, 5.2), "feet": (P_, None, 4.0)}, [(whistle(0, -0.1, 0.2), M, 4)]),
}
ORDER = list(things.CAST)
assert set(ORDER) == set(SEEN)


def through(solids, lo, hi, w, h):
    """Rays from above over the box lo..hi (x, y), `w` by `h` of them: how much of each stuff is on the way."""
    out = np.zeros((h, w, 3), np.float32)
    px, py = (hi[0] - lo[0]) / w, (hi[1] - lo[1]) / h
    for shape, (a, b), stuff, wall, dense in solids:
        i0, i1 = max(0, int((a[0] - lo[0]) / px)), min(w, int((b[0] - lo[0]) / px) + 1)
        j0, j1 = max(0, int((a[1] - lo[1]) / py)), min(h, int((b[1] - lo[1]) / py) + 1)
        xs, ys = lo[0] + (np.arange(i0, i1) + 0.5) * px, lo[1] + (np.arange(j0, j1) + 0.5) * py
        grid = np.stack(np.meshgrid(xs, ys), -1).reshape(-1, 2)
        total = np.zeros(len(grid), np.float32)
        for z in np.arange(a[2], b[2], STEP):
            P = np.empty((len(grid), 3), np.float32)
            P[:, :2], P[:, 2] = grid, z
            d = shape(P)
            inside = np.clip(0.5 - d / 0.014, 0, 1)
            if wall:
                inside = inside * np.clip(0.5 + (d + wall) / 0.014, 0, 1)
            total += inside * STEP * dense
        out[j0:j1, i0:i1, stuff] += total.reshape(j1 - j0, i1 - i0)
    return out


def solids_of(parts, seen, extra=(), box_=((-1.1, -1.1, 0.0), (1.1, 1.1, 0.62))):
    named = {p.name for p in parts}
    assert set(seen) - {"*"} <= named, (seen, named)
    list_ = [(p.shape, (p.lo, p.hi), *seen.get(p.name, seen["*"])) for p in parts]
    return list_ + [(shape, box_, stuff, None, dense) for shape, stuff, dense in extra]


def save(a, file):
    """Lossless: a lossy picture would let the three stuffs run into each other."""
    im = Image.fromarray((np.clip(a[::-1], 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(file, lossless=True, quality=100, method=6)
    print(file, im.size, os.path.getsize(file) // 1024, "KB; brightest", a.max((0, 1)).round(2), flush=True)


if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    rows = -(-len(ORDER) // COLUMNS)
    sheet = np.zeros((rows * PIXELS, COLUMNS * PIXELS, 3), np.float32)
    for i, name in enumerate(ORDER):
        seen, extra = SEEN[name]
        t = through(
            solids_of(things.CAST[name](), seen, extra), (-TILE / 2, -TILE / 2), (TILE / 2, TILE / 2), PIXELS, PIXELS
        )
        r, c = rows - 1 - i // COLUMNS, i % COLUMNS
        sheet[r * PIXELS : (r + 1) * PIXELS, c * PIXELS : (c + 1) * PIXELS] = t
    save(sheet, f"{out}/xray.webp")
    walls = {
        "*": (O, None, 0.55),
        "shell": (P_, None, 0.22),
        "cloth": (O, None, 0.10),
        "metal": (M, None, 4.0),
        "grip": (O, None, 2.0),
    }
    lo = [m - s / 2 for m, s in zip(MIDDLE, SCREEN)]
    hi = [m + s / 2 for m, s in zip(MIDDLE, SCREEN)]
    save(through(solids_of(cases.tray(), walls), lo, hi, 816, 608), f"{out}/case.webp")
