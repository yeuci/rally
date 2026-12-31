"""joinery: rooms and furniture out of boxes, turned shapes, pipes and slabs, each with tiling UVs from its size."""

import math

import bmesh
import bpy
import numpy as np

ops, data = bpy.ops, bpy.data


class Workshop:
    """Makes things out of `materials` (by name). Everything made lands in the list for `self.group`."""

    def __init__(self, materials):
        self.materials = materials
        self.groups = {}
        self.group = "room"

    def finish(self, o, material, bevel=0.0, tile=1.0, segments=2):
        o.data.materials.clear()
        o.data.materials.append(self.materials[material])
        ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        ops.object.transform_apply(location=True, rotation=True, scale=True)
        if bevel:
            b = o.modifiers.new("bevel", "BEVEL")
            b.width, b.segments, b.limit_method, b.harden_normals = bevel, segments, "ANGLE", True
            ops.object.modifier_apply(modifier="bevel")
        ops.object.shade_smooth_by_angle(angle=0.7)
        # Texture straight through along whichever axis a face looks.
        me = o.data
        uv = me.uv_layers.active or me.uv_layers.new()
        co = np.array([v.co for v in me.vertices])
        for p in me.polygons:
            i, j = [(1, 2), (0, 2), (0, 1)][max(range(3), key=lambda i: abs(p.normal[i]))]
            for li in p.loop_indices:
                c = co[me.loops[li].vertex_index]
                uv.data[li].uv = (c[i] / tile, c[j] / tile)
        self.groups.setdefault(self.group, []).append(o)
        return o

    def _object(self, bm, at, rot=None):
        me = data.meshes.new("part")
        bm.to_mesh(me)
        o = data.objects.new("part", me)
        bpy.context.scene.collection.objects.link(o)
        o.location = at
        o.rotation_euler = rot or (0, 0, 0)
        return o

    def box(self, w, d, h, x, y, z, material, bevel=0.03, tile=2.0, turn=0.0):
        """`w` across, `d` deep, `h` high, standing at height `z`."""
        ops.mesh.primitive_cube_add(size=1, location=(x, y, z + h / 2), rotation=(0, 0, turn))
        o = bpy.context.object
        o.scale = (w, d, h)
        return self.finish(o, material, min(bevel, w * 0.3, d * 0.3, h * 0.3), tile)

    def lathe(self, profile, x, y, material, z=0.0, steps=28, rot=None):
        """A turned shape from (radius, height) points."""
        bm = bmesh.new()
        vs = [bm.verts.new((r, 0, h)) for r, h in profile]
        es = [bm.edges.new(vs[i : i + 2]) for i in range(len(vs) - 1)]
        bmesh.ops.spin(bm, geom=vs + es, axis=(0, 0, 1), cent=(0, 0, 0), steps=steps, angle=2 * math.pi)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.finish(self._object(bm, (x, y, z), rot), material)

    def pipe(self, points, r, material, sides=4, smooth=6):
        c = data.curves.new("pipe", "CURVE")
        c.dimensions = "3D"
        c.bevel_depth, c.bevel_resolution, c.resolution_u = r, sides, smooth
        c.use_fill_caps = True
        s = c.splines.new("NURBS")
        s.points.add(len(points) - 1)
        s.use_endpoint_u = True
        s.order_u = min(4, len(points))
        for q, p in zip(s.points, points):
            q.co = (*p, 1)
        o = data.objects.new("pipe", c)
        bpy.context.scene.collection.objects.link(o)
        ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        ops.object.convert(target="MESH")
        return self.finish(bpy.context.object, material)

    def slab(self, outline, depth, x, y, z, material, bevel=0.02, tile=2.0):
        """A flat shape, its (x, z) outline facing the front, `depth` thick."""
        bm = bmesh.new()
        face = bm.faces.new([bm.verts.new((a, 0, b)) for a, b in outline])
        r = bmesh.ops.extrude_face_region(bm, geom=[face])
        moved = [v for v in r["geom"] if isinstance(v, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=moved, vec=(0, -depth, 0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return self.finish(self._object(bm, (x, y, z)), material, bevel, tile)

    def raw(self, points, faces, x, y, z, material):
        me = data.meshes.new("part")
        me.from_pydata(points, [], faces)
        o = data.objects.new("part", me)
        bpy.context.scene.collection.objects.link(o)
        o.location = (x, y, z)
        return self.finish(o, material)

    def join(self):
        """One object per group."""
        out = {}
        for name, objects in self.groups.items():
            ops.object.select_all(action="DESELECT")
            for o in objects:
                o.select_set(True)
            bpy.context.view_layer.objects.active = objects[0]
            ops.object.join()
            out[name] = bpy.context.object
            out[name].name = out[name].data.name = name
        return out


def arc(r, a0, a1, n):
    return [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(a0, a1, n)]
