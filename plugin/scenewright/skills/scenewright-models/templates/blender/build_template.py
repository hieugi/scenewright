# build_template.py — script skeleton for building an object in Blender with code (scenewright-models source C1).
# Written for scenewright-models, free to use. Tested with Blender 5.2 LTS.
#
# Copy to build_<name>.py, edit BRIEF and build(), and rerun the WHOLE script after every change (the script is the single
# source of truth, like procedural's "everything is seeded": a rerun gives the identical result, and editing one part
# does not break another).
#
#   blender -b --factory-startup --disable-autoexec -P build_<name>.py -- out_dir
#   → out_dir/<name>.glb, <name>.blend, manifest.json (measured size vs. BRIEF, triangles, mesh errors)
# Then check with render_views.py (silhouette IoU vs. references) and glb-inspect.mjs (budget).
#
# Units: meters. Blender axes: X width, Y depth (−Y is the FRONT — exported to glTF as +Z), Z height. Object bottom at z = 0.

import bpy, bmesh, sys, os, math, json
from mathutils import Vector, Matrix

OUT = os.path.abspath((sys.argv[sys.argv.index("--") + 1:] or ["out"])[0])
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- 1. BRIEF: edit per object
BRIEF = {
    "name": "vat_mau",             # output file name (kept: the tests look for vat_mau.glb)
    # real size (m), measured or from product specs — the size gate compares against these (±5% by default)
    "size_m": {"width": 0.30, "depth": 0.20, "height": 0.23},
    "tolerance": 0.05,
    "tri_budget": 40000,           # by role in the scene (budget-optimize.md §1)
    "notes": "which parts are visible in the references, which are guessed (back, bottom)",
    # join parts sharing a material into one mesh (one draw call per material). Turn off when a part moves on its own
    # (opening lid, spinning wheel) or must be picked separately in Three.js — then give parts clear names.
    "join_by_material": True,
}

# ---------------------------------------------------------------- 2. modeling tools
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = "METRIC"; s.unit_settings.scale_length = 1.0

def _link(name, mesh):
    ob = bpy.data.objects.new(name, mesh); bpy.context.scene.collection.objects.link(ob); return ob

def mat(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, **extra):
    """PBR material using only glTF-exportable parameters (Principled BSDF: color, roughness, metallic, IOR, transmission,
    coat, sheen, emission). Blender procedural nodes do NOT export to glTF — bake textures if needed (blender-modeling.md)."""
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    if m.node_tree is None: m.use_nodes = True          # Blender 5.x+ new materials already have nodes; 6.0 drops use_nodes
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    for k, v in extra.items():                     # e.g. coat=0.5 → "Coat Weight"; transmission=1 → "Transmission Weight"
        key = {"coat": "Coat Weight", "transmission": "Transmission Weight", "ior": "IOR",
               "emission": "Emission Strength", "sheen": "Sheen Weight"}.get(k, k)
        b.inputs[key].default_value = v
    return m

def assign(ob, material):
    ob.data.materials.clear(); ob.data.materials.append(material); return ob

def bevel(ob, width=0.002, segments=3, angle=35):
    """Bevel: real edges are never perfectly sharp; a small bevel catches highlights and makes the object look "manufactured"."""
    m = ob.modifiers.new("bevel", "BEVEL"); m.width = width; m.segments = segments
    m.limit_method = "ANGLE"; m.angle_limit = math.radians(angle); m.harden_normals = True
    return ob

def box(name, size, loc=(0, 0, 0), material=None, bevel_w=0.0):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bm.to_mesh(me); bm.free()
    ob = _link(name, me); ob.location = loc
    if bevel_w: bevel(ob, bevel_w)
    return assign(ob, material) if material else ob

def cyl(name, r, h, loc=(0, 0, 0), verts=48, material=None, bevel_w=0.0, axis="Z"):
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r, depth=h)
    bm.to_mesh(me); bm.free()
    ob = _link(name, me); ob.location = loc
    if axis == "X": ob.rotation_euler = (0, math.pi / 2, 0)
    elif axis == "Y": ob.rotation_euler = (math.pi / 2, 0, 0)
    if bevel_w: bevel(ob, bevel_w)
    return assign(ob, material) if material else ob

def lathe(name, profile, steps=96, loc=(0, 0, 0), material=None, close=True):
    """Surface of revolution (kettle body, bottle, vase, knob, lamp base): profile = [(radius, z), ...] bottom to top, spun
    around Z. Get the profile by measuring the edge of a side (orthographic) image — each point a real (r, z) pair, not eyeballed."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    vs = [bm.verts.new((r, 0, z)) for r, z in profile]
    for a, b in zip(vs, vs[1:]): bm.edges.new((a, b))
    bmesh.ops.spin(bm, geom=bm.verts[:] + bm.edges[:], cent=(0, 0, 0), axis=(0, 0, 1), angle=2 * math.pi, steps=steps, use_merge=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    if close:                                           # cap the bottom/top when r > 0
        boundary = [e for e in bm.edges if e.is_boundary]
        if boundary: bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    bm.to_mesh(me); bm.free()
    ob = _link(name, me); ob.location = loc
    return assign(ob, material) if material else ob

def sweep(name, points, radius, material=None, resolution=12, profile_sides=12, cyclic=False, taper=None):
    """Tube / curved bar (handle, spout, cable, bent frame): curve through the points, section radius; taper = [factor per point]."""
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"
    cu.bevel_depth = radius; cu.bevel_resolution = max(1, profile_sides // 4); cu.resolution_u = resolution
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS"); sp.points.add(len(points) - 1)
    for i, p in enumerate(points):
        sp.points[i].co = (*p, 1); sp.points[i].radius = taper[i] if taper else 1.0
    sp.use_endpoint_u = True; sp.order_u = min(4, len(points)); sp.use_cyclic_u = cyclic
    ob = _link(name, cu)
    ob = to_mesh(ob)
    for f in ob.data.polygons: f.use_smooth = True
    return assign(ob, material) if material else ob

def extrude_profile(name, pts2d, depth, plane="XZ", offset=0.0, material=None):
    """Arbitrary flat plate (hinge, tab, faceplate, raised logo): 2D polygon extruded to a thickness. plane XZ = seen from the front."""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    if plane == "XZ": vs = [bm.verts.new((x, -depth / 2 + offset, z)) for x, z in pts2d]
    elif plane == "YZ": vs = [bm.verts.new((-depth / 2 + offset, y, z)) for y, z in pts2d]
    else: vs = [bm.verts.new((x, y, -depth / 2 + offset)) for x, y in pts2d]
    f = bm.faces.new(vs)
    d = {"XZ": (0, depth, 0), "YZ": (depth, 0, 0)}.get(plane, (0, 0, depth))
    r = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=d, verts=[e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = _link(name, me)
    return assign(ob, material) if material else ob

def boolean(target, cutter, op="DIFFERENCE", keep_cutter=False):
    """Cut holes, slots, windows; merge solids (UNION); keep the overlap (INTERSECT). Applied at once so later steps see the result."""
    m = target.modifiers.new("bool", "BOOLEAN"); m.operation = op; m.object = cutter; m.solver = "EXACT"
    apply_mods(target)
    if not keep_cutter: bpy.data.objects.remove(cutter, do_unlink=True)
    return target

def mirror(ob, axis="X"):
    m = ob.modifiers.new("mirror", "MIRROR"); m.use_axis = [axis == "X", axis == "Y", axis == "Z"]; m.use_clip = True
    return ob

def subsurf(ob, levels=2):
    """Soft surfaces (molded plastic shell, cushion): blockout + subdivision. Hold edges with support loops or creases."""
    m = ob.modifiers.new("subsurf", "SUBSURF"); m.levels = m.render_levels = levels; return ob

def solidify(ob, thickness=0.002):
    m = ob.modifiers.new("solidify", "SOLIDIFY"); m.thickness = thickness; return ob

def array(ob, count, offset=(0.02, 0, 0)):
    m = ob.modifiers.new("array", "ARRAY"); m.count = count
    m.use_relative_offset = False; m.use_constant_offset = True; m.constant_offset_displacement = offset
    return ob

def to_mesh(ob):
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target="MESH"); return bpy.context.view_layer.objects.active

def apply_mods(ob):
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    return ob

# ---------------------------------------------------------------- 3. build the object: edit this part
def build():
    """In phases (blender-modeling.md §3): 1 blockout in proportion → check IoU; 2 main forms; 3 details; 4 materials.
    After each phase run render_views.py against the references before moving on."""
    metal = mat("metal", (0.75, 0.74, 0.72), rough=0.3, metal=1.0)
    body = box("body", (0.30, 0.20, 0.20), loc=(0, 0, 0.10), material=metal, bevel_w=0.004)
    knob = cyl("knob", 0.02, 0.03, loc=(0, 0, 0.215), material=mat("black_plastic", (0.03, 0.03, 0.03), rough=0.4))
    return [body, knob]

# ---------------------------------------------------------------- 4. finish, measure, export
def finish(parts):
    for ob in parts: apply_mods(ob)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if BRIEF.get("join_by_material", True):
        groups = {}
        for ob in meshes:
            key = ob.data.materials[0].name if ob.data.materials else ""
            groups.setdefault(key, []).append(ob)
        for key, obs in groups.items():
            if len(obs) < 2: continue
            bpy.ops.object.select_all(action="DESELECT")
            for o in obs: o.select_set(True)
            bpy.context.view_layer.objects.active = obs[0]
            bpy.ops.object.join()
            bpy.context.view_layer.objects.active.name = key or "no_material"
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    # UVs for meshes without them (needed for texture baking or UV-based detail on the Three.js side)
    for ob in meshes:
        if not ob.data.uv_layers:
            bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
            bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
            bpy.ops.object.mode_set(mode="OBJECT")
    # measure
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    tris = nonmanifold = loose = 0
    for ob in meshes:
        for c in ob.bound_box:
            w = ob.matrix_world @ Vector(c); lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        bm = bmesh.new(); bm.from_mesh(ob.data)
        tris += sum(len(f.verts) - 2 for f in bm.faces)
        nonmanifold += sum(1 for e in bm.edges if not e.is_manifold and not e.is_boundary)
        loose += sum(1 for v in bm.verts if not v.link_edges)
        bm.free()
    size = hi - lo
    want = BRIEF["size_m"]; tol = BRIEF.get("tolerance", 0.05)
    got = {"width": size.x, "depth": size.y, "height": size.z}
    dims = {k: {"want": want[k], "got": round(got[k], 4), "err": round((got[k] - want[k]) / want[k], 3),
                "ok": abs(got[k] - want[k]) <= tol * want[k]} for k in want}
    manifest = {"name": BRIEF["name"], "dims": dims, "triangles": tris, "tri_budget": BRIEF["tri_budget"],
                "tri_ok": tris <= BRIEF["tri_budget"], "nonmanifold_edges": nonmanifold, "loose_verts": loose,
                "bottom_z": round(lo.z, 4), "notes": BRIEF["notes"]}
    json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=2, ensure_ascii=False)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, BRIEF["name"] + ".blend"))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, BRIEF["name"] + ".glb"), export_format="GLB",
                              export_yup=True, export_apply=True, export_cameras=False, export_lights=False)
    for k, d in dims.items():
        print(f"{'ok ' if d['ok'] else 'OFF'} {k}: {d['got']} m (want {d['want']}, error {d['err']:+.1%})")
    print(f"triangles {tris:,} / {BRIEF['tri_budget']:,}  non-manifold edges {nonmanifold}  loose verts {loose}  bottom z={lo.z:.4f}")

reset()
finish(build())
