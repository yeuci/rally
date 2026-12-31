"""scenery: things of a sheet (sheet.py) as part of a scene that is lit once and for all, and that scene without the faces
nobody will ever see."""

import bmesh
import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

import surfaces


def sheet_material(out, name, rough=0.8):
    """The material of <out>/<name>.glb, from its textures."""
    load = lambda kind: bpy.data.images.load(f"{out}/{name}-{kind}.webp")
    color, bumps = load("color"), load("normal")
    bumps.colorspace_settings.name = "Non-Color"
    return surfaces.material(name, rough=rough, picture=color, bumps=bumps)


def load_sheet(path):
    """The things of a sheet by name, not in the picture themselves: copy them with `place`."""
    known = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    things = {o.name: o for o in bpy.data.objects if o not in known and o.type == "MESH"}
    for o in things.values():
        o.hide_render = True
        # As it was imported: y-up turned into z-up on the object. And the normals come as numbers that would not turn
        # along with the copies: weld the seams and let them follow from the faces, as they were made.
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        if "custom_normal" in o.data.attributes:
            o.data.attributes.remove(o.data.attributes["custom_normal"])
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(o.data)
        bm.free()
    return things


def place(workshop, thing, material, x, y, z, turn=0.0, scale=1.0, tall=1.0):
    """A copy of a thing in the workshop's group, standing there."""
    o = bpy.data.objects.new(thing.name, thing.data.copy())
    bpy.context.scene.collection.objects.link(o)
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Diagonal((scale, scale, scale * tall, 1))
    o.data.transform(m)
    o.data.materials.clear()
    o.data.materials.append(material)
    # The same name as everything else, or joining keeps two sets.
    o.data.uv_layers[0].name = "UVMap"
    workshop.groups.setdefault(workshop.group, []).append(o)
    return o


def everything(objects):
    """All that stands in the way, for the line of sight."""
    bpy.context.view_layer.update()
    points, faces = [], []
    for o in objects:
        n = len(points)
        points += [(o.matrix_world @ v.co).to_tuple() for v in o.data.vertices]
        faces += [[n + v for v in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(points, faces)


def split_unseen(o, eyes, tree, ahead=1.5, reach=42):
    """Take the faces nobody can ever see out of `o` into an object of their own: it still casts its shadow here, but the
    phone never gets it. For games that look one way only, along +y: that is every back and every underside. `eyes` is
    where the camera gets to; it sees what is `ahead` or more in front of it and no further off than `reach`."""
    me = o.data
    n = len(me.polygons)
    normal, centre = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32)
    me.polygons.foreach_get("normal", normal)
    me.polygons.foreach_get("center", centre)
    normal, centre = normal.reshape(-1, 3), centre.reshape(-1, 3) + np.array(o.location, np.float32)
    d = eyes[None] - centre[:, None]
    far = np.linalg.norm(d, axis=2)
    faces = (np.einsum("ijk,ik->ij", d, normal) > -0.02 * far) & (-d[..., 1] > ahead) & (far < reach)
    seen = np.zeros(n, bool)
    pick = np.random.default_rng(1)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3) + np.array(o.location, np.float32)
    for i, p in enumerate(me.polygons):
        facing = np.flatnonzero(faces[i])
        if not len(facing):
            continue
        spots = [centre[i]] + [centre[i] * 0.15 + co[v] * 0.85 for v in p.vertices]
        for k in pick.permutation(facing)[:26]:
            for spot in spots:
                line = spot - eyes[k]
                long = float(np.linalg.norm(line))
                if tree.ray_cast(eyes[k].tolist(), (line / long).tolist(), long - 0.02)[0] is None:
                    seen[i] = True
                    break
            if seen[i]:
                break
    # And what touches something seen, if it faces that way at all: a camera between those tried sees round a corner.
    points = np.zeros(len(me.vertices), bool)
    for i in np.flatnonzero(seen):
        points[list(me.polygons[i].vertices)] = True
    for i in np.flatnonzero(~seen & faces.any(1)):
        seen[i] = any(points[v] for v in me.polygons[i].vertices)
    if seen.all():
        return
    rest = o.copy()
    rest.data = me.copy()
    bpy.context.scene.collection.objects.link(rest)
    for ob, drop in ((o, ~seen), (rest, seen)):
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.flatnonzero(drop)], context="FACES")
        bm.to_mesh(ob.data)
        bm.free()
