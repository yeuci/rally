"""sea.py <out dir>: what the ice and the water are made of (tiling pictures), and the sky that everything mirrors. Drawn
with numpy; nothing here needs rendering.
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../../tooling/clay"))
import numpy as np
from PIL import Image

from surfaces import N, X, Y, blend, noise, normals

out = os.path.abspath(sys.argv[1])
os.makedirs(out, exist_ok=True)


def save(name, rgb, quality=88):
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype(np.uint8)).save(
        f"{out}/{name}.webp", quality=quality, method=6
    )


def cracks(cells, seed, width):
    """Hairlines between cells of a random pattern that tiles: 1 on a line."""
    rng = np.random.default_rng(seed)
    at = (
        np.stack(np.meshgrid(np.arange(cells), np.arange(cells)), -1).reshape(-1, 2) + rng.random((cells * cells, 2))
    ) / cells
    bend = (noise(6, seed + 1) - 0.5) * 0.06
    d = []
    for x, y in at:
        dx, dy = np.abs(X + bend - x), np.abs(Y - bend - y)
        d.append(np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)))
    d = np.sort(np.array(d), axis=0)
    return np.clip(1 - (d[1] - d[0]) / width, 0, 1)


# --- the ice: wind-blown snow over old blue ice ---
drift = noise(3, 5)
bare = np.clip((drift - 0.53) * 7, 0, 1)
line = cracks(4, 9, 0.010) * (0.25 + 0.75 * bare)
fine = noise(64, 21, 2)
ice = blend((0.945, 0.965, 0.985), (0.72, 0.87, 0.95), bare * 0.85)
ice = blend(ice, (0.97, 0.985, 1.0), np.clip((noise(24, 7) - 0.55) * 5, 0, 1) * 0.6)
ice = blend(ice, (0.80, 0.90, 0.96), np.clip((0.42 - drift) * 5, 0, 1) * 0.35)
ice = blend(ice, (0.52, 0.78, 0.90), line * 0.6)
ice *= (0.985 + 0.03 * (fine - 0.5))[..., None]
save("ice", ice)
height = drift * 9 * (1 - bare * 0.7) + noise(14, 8) * 2.2 * (1 - bare * 0.8) + fine * 0.35 * (1 - bare) - line * 1.2
save("ice-normal", normals(height, 1.5), 90)

# --- the water: ripples, drawn twice over each other by the game ---
swell = noise(5, 31, 3) * 7 + noise(13, 32, 3) * 3.5 + noise(34, 33, 2) * 1.1
save("water-normal", normals(swell, 1.7), 90)

# --- the sky, all round: a low sun in the south-west, pink over the sea, deep blue above, and a little aurora ---
SCALE = 8.0
w, h = 512, 256
lon = (np.arange(w) + 0.5) / w * 2 * np.pi - np.pi
lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
lon, lat = np.meshgrid(lon, lat)
d = np.stack([np.cos(lat) * np.sin(lon), np.cos(lat) * np.cos(lon), np.sin(lat)], -1)
up = d[..., 2]
ramp = lambda k: np.clip(k, 0, 1)
sky = blend((1.25, 0.86, 0.72), (0.62, 0.78, 1.05), ramp(up / 0.28))
sky = blend(sky, (0.20, 0.42, 0.85), ramp((up - 0.25) / 0.65))
wave = np.sin(lon * 3 + np.sin(lon * 7) * 0.4) * 0.07 + 0.42
aurora = np.exp(-(((up - wave) / 0.07) ** 2)) * (0.5 + 0.5 * np.sin(lon * 9)) * ramp(d[..., 1] + 0.3)
sky = sky + aurora[..., None] * np.array((0.10, 0.75, 0.50))
sun = np.array((-0.62, 0.45, 0.50))
sun /= np.linalg.norm(sun)
near = d @ sun
sky = sky + np.exp(-((1 - near) / 0.012))[..., None] * np.array((60.0, 46.0, 30.0))
sky = sky + np.exp(-((1 - near) / 0.20))[..., None] * np.array((1.3, 0.85, 0.5))
sea = blend((0.50, 0.62, 0.70), (0.04, 0.22, 0.32), ramp(-up / 0.35))
# Light thrown back by the ice itself.
sea = blend(sea, (0.55, 0.72, 0.82), ramp((-up - 0.35) / 0.4))
all_ = blend(sea, sky, ramp(up / 0.02 + 0.5))
Image.fromarray((np.sqrt(np.clip(all_ / SCALE, 0, 1)) * 255 + 0.5).astype(np.uint8)).save(
    f"{out}/reflections.png", optimize=True
)
with open(f"{out}/sea.json", "w") as f:
    json.dump({"reflectionScale": SCALE}, f)
print(
    "sea:",
    {
        n: os.path.getsize(f"{out}/{n}") // 1024
        for n in ("ice.webp", "ice-normal.webp", "water-normal.webp", "reflections.png")
    },
    "KB",
)
