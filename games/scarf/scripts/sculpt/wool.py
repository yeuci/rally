"""wool.py <out dir>: what the scarves are made of (wool-color, wool-normal, wool-mask.webp): one repeat of a pattern
knitted by hand, here with numpy. u goes across a scarf, v along it. Where the mask is red it takes its player's colour.
"""

import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import numpy as np
from PIL import Image

from surfaces import N, X, Y, blend, noise, normals

out = os.path.abspath(sys.argv[1])
os.makedirs(out, exist_ok=True)

# A stitch to a letter: # is cream.
PATTERN = """
................
................
................
................
................
................
################
................
#..#..#..#..#..#
.##.##.##.##.##.
................
################
################
................
................
.......##.......
.#....#..#....#.
#.#..#.##.#..#.#
.#..#.#..#.#..#.
...#.#.##.#.#...
.#..#.#..#.#..#.
#.#..#.##.#..#.#
.#....#..#....#.
.......##.......
................
................
################
################
................
.##.##.##.##.##.
#..#..#..#..#..#
................
################
................
................
................
................
................
................
................
"""
rows = PATTERN.split()
grid = np.array([[c == "#" for c in r] for r in rows], float)
high, wide = grid.shape

# Stocking stitch: every stitch is a V, its two legs leaning on the one below.
fx = (X * wide) % 1
leg = np.abs(fx - 0.5) * 2
along = Y * high + leg * 0.85
fy = along % 1
row = np.floor(along).astype(int) % high
col = (X * wide).astype(int) % wide
cream = grid[row, col]
fluff = noise(64, 4, 2)
ridge = np.sin(np.pi * fy) ** 0.6 * (1 - (np.abs(leg - 0.52) / 0.52) ** 3.5)
twist = 0.5 + 0.5 * np.sin((fy * 3 + leg * 2.0) * 2 * np.pi)
height = np.clip(ridge, 0, 1) * (0.86 + 0.14 * twist) + 0.10 * fluff

shade = (0.50 + 0.50 * np.clip(height, 0, 1))[..., None]
a = blend((0.90, 0.90, 0.90), (0.985, 0.955, 0.90), cream) * shade * (0.96 + 0.08 * fluff[..., None])
save = lambda name, rgb, quality: Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(
    f"{out}/{name}.webp", quality=quality, method=6
)
save("wool-color", a, 84)
save("wool-normal", normals(height, 3.2), 84)
save("wool-mask", np.stack([1 - cream, np.full_like(X, 0.94), np.zeros_like(X)], -1), 88)
print("wool:", {k: os.path.getsize(f"{out}/wool-{k}.webp") // 1024 for k in ("color", "normal", "mask")}, "KB")
