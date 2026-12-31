"""surfaces: tiling textures drawn with numpy (colour and normal), and the materials that use them."""

import bpy
import numpy as np

N = 512
Y, X = np.mgrid[0:N, 0:N] / N


def noise(cells, seed=0, octaves=4):
    """Tiling value noise, 0..1."""
    rng = np.random.default_rng(seed)
    out, amp, total = np.zeros((N, N)), 1.0, 0.0
    for o in range(octaves):
        n = cells * 2**o
        g = rng.random((n, n))
        x, y = X * n, Y * n
        i, j = x.astype(int), y.astype(int)
        u, v = x - i, y - j
        u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
        at = lambda p, q: g[(j + q) % n, (i + p) % n]
        out += amp * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v)
        total += amp
        amp *= 0.5
    return out / total


def blend(a, b, k):
    """From colour (or picture) `a` to `b` where `k` is 1."""
    return np.array(a) + (np.array(b) - np.array(a)) * np.clip(k, 0, 1)[..., None]


def normals(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength * N / 512
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength * N / 512
    n = np.stack([-dx, -dy, np.ones_like(height)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5


def image(name, rgb, data=False):
    """A Blender image. `rgb` is what a file holds: sRGB for a colour, plain numbers with `data`."""
    im = bpy.data.images.new(name, N, N)
    im.colorspace_settings.name = "Non-Color" if data else "sRGB"
    a = np.ones((N, N, 4), np.float32)
    a[..., :3] = np.clip(rgb, 0, 1)
    im.pixels.foreach_set(a.ravel())
    im.update()
    im.pack()
    return im


def pixels(im):
    """The image as bytes, top row first."""
    w, h = im.size
    a = np.empty(w * h * 4, np.float32)
    im.pixels.foreach_get(a)
    return (np.clip(a.reshape(h, w, 4)[::-1, :, :3], 0, 1) * 255 + 0.5).astype(np.uint8)


def material(name, color=(1, 1, 1), rough=0.5, metal=0.0, glow=0.0, picture=None, bumps=None):
    """A material the game can rebuild: plain numbers, a colour or a picture, maybe a normal map."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Base Color"].default_value = (*color, 1)
    m["rough"], m["metal"], m["glow"], m["color"] = rough, metal, glow, color
    if picture:
        t = n.new("ShaderNodeTexImage")
        t.image = picture
        l.new(t.outputs[0], b.inputs["Base Color"])
    if bumps:
        t = n.new("ShaderNodeTexImage")
        t.image = bumps
        q = n.new("ShaderNodeNormalMap")
        l.new(t.outputs[0], q.inputs["Color"])
        l.new(q.outputs[0], b.inputs["Normal"])
    if glow:
        b.inputs["Emission Color"].default_value = (*color, 1)
        b.inputs["Emission Strength"].default_value = glow
    return m
