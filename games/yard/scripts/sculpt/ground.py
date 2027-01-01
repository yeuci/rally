"""ground.py <out dir>: what the gardens and the road are made of (tiling pictures), the grain of the snow, and the sky
that everything mirrors. Drawn with numpy; nothing here needs rendering.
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


# --- the lawn: blades of winter grass, lying this way and that ---
rng = np.random.default_rng(3)
height, tone = np.zeros((N, N)), np.zeros((N, N))
for _ in range(5200):
    x, y, a = rng.random() * N, rng.random() * N, rng.normal(-np.pi / 2, 0.75)
    long, wide, high, shade = rng.uniform(16, 34), rng.uniform(1.5, 2.6), rng.uniform(0.35, 1), rng.random()
    t = np.arange(0, long, 0.7)
    bend = rng.normal(0, 0.012)
    px, py = x + np.cos(a + bend * t) * t, y + np.sin(a + bend * t) * t
    w = wide * (1 - t / long) ** 0.6
    for o in np.arange(-2.5, 2.6, 0.6):
        on = np.abs(o) <= w
        i = ((px - np.sin(a) * o)[on]).astype(int) % N
        j = ((py + np.cos(a) * o)[on]).astype(int) % N
        h = high * (0.45 + 0.55 * t[on] / long) * (1 - (o / (w[on] + 0.01)) ** 2 * 0.45)
        over = h > height[j, i]
        height[j[over], i[over]] = h[over]
        tone[j[over], i[over]] = shade
# Light grey-green: every garden colours it a little.
grass = blend((0.30, 0.42, 0.20), (0.62, 0.78, 0.40), height * 0.95)
grass = blend(grass, (0.80, 0.80, 0.50), np.clip(tone - 0.80, 0, 1) * 3.5 * height)
grass = blend(grass, (0.42, 0.33, 0.20), np.clip(0.18 - height, 0, 1) * 4)
grass = blend(grass, (0.86, 0.92, 0.90), np.clip(noise(7, 4) - 0.60, 0, 1) * 2.2 * (height > 0.5))
save("grass", grass)
save("grass-normal", normals(height * 7, 1.1), 88)

# --- the road: asphalt, wet in places, with a patch or two ---
grit = noise(128, 11, 2)
stones = np.clip((noise(96, 12, 2) - 0.58) * 6, 0, 1)
wet = np.clip((noise(3, 13) - 0.52) * 6, 0, 1)
road = blend((0.33, 0.34, 0.38), (0.24, 0.25, 0.30), wet)
road = blend(road, (0.52, 0.52, 0.55), stones * 0.55)
road = road * (0.90 + 0.2 * (grit - 0.5))[..., None]
save("road", road)
save("road-normal", normals(grit * 1.8 * (1 - wet * 0.7) + stones * 1.1, 1.3), 86)

# --- snow: soft lumps and grains ---
lumps = noise(9, 21, 3) * 7 + noise(40, 22, 2) * 1.6 + noise(150, 23, 1) * 0.55
save("snow-normal", normals(lumps, 1.15), 88)

# --- the sky, all round: early morning, a low sun on the left behind us, peach above the roofs ---
SCALE = 8.0
w, h = 512, 256
lon = (np.arange(w) + 0.5) / w * 2 * np.pi - np.pi
lat = np.pi / 2 - (np.arange(h) + 0.5) / h * np.pi
lon, lat = np.meshgrid(lon, lat)
d = np.stack([np.cos(lat) * np.sin(lon), np.cos(lat) * np.cos(lon), np.sin(lat)], -1)
up = d[..., 2]
ramp = lambda k: np.clip(k, 0, 1)
sky = blend((1.35, 1.00, 0.84), (0.74, 0.90, 1.22), ramp(up / 0.30))
sky = blend(sky, (0.36, 0.58, 1.05), ramp((up - 0.25) / 0.65))
sun = np.array((-0.66, 0.38, 0.55))
sun /= np.linalg.norm(sun)
near = d @ sun
sky = sky + np.exp(-((1 - near) / 0.012))[..., None] * np.array((60.0, 46.0, 30.0))
sky = sky + np.exp(-((1 - near) / 0.20))[..., None] * np.array((1.3, 0.9, 0.55))
snow = blend((0.90, 0.92, 1.00), (0.62, 0.72, 0.92), ramp(-up / 0.7))
all_ = blend(snow, sky, ramp(up / 0.02 + 0.5))
Image.fromarray((np.sqrt(np.clip(all_ / SCALE, 0, 1)) * 255 + 0.5).astype(np.uint8)).save(
    f"{out}/reflections.png", optimize=True
)
with open(f"{out}/ground.json", "w") as f:
    json.dump({"reflectionScale": SCALE}, f)
print(
    "ground:", {n: os.path.getsize(f"{out}/{n}") // 1024 for n in sorted(os.listdir(out)) if "-" in n or "r" in n}, "KB"
)
