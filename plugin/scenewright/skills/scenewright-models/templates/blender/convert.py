# convert.py — headless Blender as a universal converter: FBX / OBJ / PLY / STL / USD(Z) / glTF / .blend → GLB.
# Written for the scenewright-models skill, free to use. Tested with Blender 5.2 LTS; uses the 4.2+ import/export API.
#
#   blender -b --factory-startup --disable-autoexec -P convert.py -- in.fbx out.glb [options]
#     --scale 0.01         multiply size (file in cm → 0.01; mm → 0.001). Measure with glb-inspect.mjs first.
#     --rotate-x -90       extra rotation about X (degrees) when the model lies on its back after import (common for scanner PLY/STL)
#     --rotate-z 0         rotation about the vertical axis (degrees)
#     --remove-ground      delete DETACHED, flat mesh pieces at the bottom (scanned tabletop / turntable); leaves the object alone
#     --cut-below 0.002    delete every vertex lower than this (m, after scale, from the bottom) — for ground ATTACHED to the object.
#                          Also cuts the object's base (leaves it open); fine when the base sits on a surface. Try --remove-ground first.
#     --origin bottom      origin at bottom center (bottom) | bbox center (center) | unchanged (keep)
#     --no-textures        drop textures (shape only, e.g. for a collision proxy)
#     --sharp-angle 60     OBJ/STL/PLY without normals: smooth, keep edges sharper than this angle
#     --smooth / --no-smooth  force smoothing on / off (default: only fully flat-shaded OBJ/STL/PLY)
#
# Prints the final size (m) to compare with the real size. Writes Y-up GLB (the glTF exporter converts Z-up → Y-up).
# No compression here: optimize (simplify, resize, webp, meshopt) afterwards with gltf-transform, see references/budget-optimize.md.

import bpy, bmesh, sys, os, math
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    print("usage: blender -b --factory-startup --disable-autoexec -P convert.py -- in.ext out.glb [--scale s] [--rotate-x deg] [--cut-below m] [--origin bottom|center|keep]")
    sys.exit(2)
src, dst = os.path.abspath(argv[0]), os.path.abspath(argv[1])

def opt(name, default=None, cast=float):
    if name in argv:
        i = argv.index(name)
        return cast(argv[i + 1]) if cast else True
    return default

scale = opt("--scale", 1.0)
rot_x = opt("--rotate-x", 0.0)
rot_z = opt("--rotate-z", 0.0)
cut_below = opt("--cut-below", None)
remove_ground = "--remove-ground" in argv
origin = opt("--origin", "bottom", str)
no_tex = "--no-textures" in argv

ext = os.path.splitext(src)[1].lower()

# ---------------------------------------------------------------- import
if ext == ".blend":
    bpy.ops.wm.open_mainfile(filepath=src)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    importers = {
        ".fbx": lambda: bpy.ops.import_scene.fbx(filepath=src),
        ".obj": lambda: bpy.ops.wm.obj_import(filepath=src),
        ".ply": lambda: bpy.ops.wm.ply_import(filepath=src),
        ".stl": lambda: bpy.ops.wm.stl_import(filepath=src),
        ".usd": lambda: bpy.ops.wm.usd_import(filepath=src),
        ".usda": lambda: bpy.ops.wm.usd_import(filepath=src),
        ".usdc": lambda: bpy.ops.wm.usd_import(filepath=src),
        ".usdz": lambda: bpy.ops.wm.usd_import(filepath=src),
        ".glb": lambda: bpy.ops.import_scene.gltf(filepath=src),
        ".gltf": lambda: bpy.ops.import_scene.gltf(filepath=src),
        ".dae": lambda: bpy.ops.wm.collada_import(filepath=src),
        ".3ds": lambda: bpy.ops.import_scene.max3ds(filepath=src),
    }
    if ext not in importers:
        print(f"ERROR: unsupported extension {ext}"); sys.exit(3)
    importers[ext]()

# ---------------------------------------------------------------- relink textures with broken paths
# Files from another machine often point to absolute paths (C:\Users\...). Look for the same file name next to the source or
# in subfolders; spaces and underscores get mixed up (the OBJ importer turns "_" into " " when reading Windows paths in .mtl).
src_dir = os.path.dirname(src)
def _find_image(name):
    base = name.replace("\\", "/").split("/")[-1]
    want = {base, base.replace(" ", "_"), base.replace("_", " ")}
    for root, _, files in os.walk(src_dir):
        for f in files:
            if f in want or f.lower() in {w.lower() for w in want}:
                return os.path.join(root, f)
    return None
for img in bpy.data.images:
    if img.source != "FILE" or img.packed_file:
        continue
    path = bpy.path.abspath(img.filepath)
    if img.filepath and not os.path.exists(path):
        found = _find_image(img.filepath)
        if found:
            img.filepath = found; img.reload()
            print(f"relinked texture: {os.path.basename(found)}")
        else:
            print(f"WARNING: missing texture {img.filepath}")

meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
if not meshes:
    print("ERROR: no mesh after import (is the file a point cloud / Gaussian splat?)"); sys.exit(4)

# Drop cameras and lights from the file: the target scene has its own lighting
for o in list(bpy.context.scene.objects):
    if o.type in {"CAMERA", "LIGHT"}:
        bpy.data.objects.remove(o, do_unlink=True)

# ---------------------------------------------------------------- normals
# OBJ/STL/PLY (scanners, CAD) often lack normals: they import flat-shaded, look like folded paper, and export with split
# vertices per face (~3x the vertex count). Smooth them, keeping edges sharp by angle. Formats that store shading
# (.blend, .fbx, .usd*, .glb) are left alone — flat faces there may be intentional (low-poly). --smooth / --no-smooth to force.
sharp_deg = opt("--sharp-angle", 60.0)
auto_smooth = ("--smooth" in argv) or (ext in {".obj", ".stl", ".ply"} and "--no-smooth" not in argv)
for o in meshes if auto_smooth else []:
    me = o.data
    if not getattr(me, "has_custom_normals", False) and not any(p.use_smooth for p in me.polygons):
        if hasattr(me, "shade_smooth"):
            me.shade_smooth()
            if hasattr(me, "set_sharp_from_angle"):
                me.set_sharp_from_angle(angle=math.radians(sharp_deg))
        else:
            for p in me.polygons: p.use_smooth = True
        print(f"smoothed {o.name} (no normals; edges sharper than {sharp_deg:.0f}° kept sharp)")

# ---------------------------------------------------------------- rotate + scale about the world origin
roots = [o for o in bpy.context.scene.objects if o.parent is None]
M = Matrix.Rotation(math.radians(rot_z), 4, "Z") @ Matrix.Rotation(math.radians(rot_x), 4, "X") @ Matrix.Scale(scale, 4)
for o in roots:
    o.matrix_world = M @ o.matrix_world
bpy.context.view_layer.update()

has_armature = any(o.type == "ARMATURE" for o in bpy.context.scene.objects)
# Apply transforms to the mesh for a clean GLB (scale 1) — except with an armature: applying scale to skinned meshes breaks the bind pose
if not has_armature:
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

def world_bbox(objs):
    lo, hi = Vector((1e30,) * 3), Vector((-1e30,) * 3)
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    return lo, hi

# ---------------------------------------------------------------- remove detached ground pieces (Blender: Z is up)
if remove_ground:
    lo, hi = world_bbox(meshes)
    H = hi.z - lo.z
    removed = 0
    for o in meshes:
        bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
        mw = o.matrix_world
        seen, islands = set(), []
        for v in bm.verts:                      # split into edge-connected islands
            if v.index in seen: continue
            stack, isl = [v], []
            seen.add(v.index)
            while stack:
                x = stack.pop(); isl.append(x)
                for e in x.link_edges:
                    y = e.other_vert(x)
                    if y.index not in seen: seen.add(y.index); stack.append(y)
            islands.append(isl)
        if len(islands) < 2: continue
        dead = []
        for isl in islands:
            zs = [(mw @ v.co).z for v in isl]
            # flat (thinner than 5% of total height) and at the bottom → ground
            if max(zs) - min(zs) < 0.05 * H and min(zs) - lo.z < 0.05 * H:
                dead += isl
        if dead and len(dead) < len(bm.verts):
            removed += len(dead)
            bmesh.ops.delete(bm, geom=dead, context="VERTS")
            bm.to_mesh(o.data)
        bm.free()
    print(f"removed {removed} vertices of detached ground pieces" if removed else "no detached ground piece found (ground attached to the object? try --cut-below)")

# ---------------------------------------------------------------- cut scanned-in ground (Blender: Z is up)
if cut_below is not None:
    lo, _ = world_bbox(meshes)
    limit = lo.z + cut_below
    removed = 0
    for o in meshes:
        bm = bmesh.new(); bm.from_mesh(o.data)
        mw = o.matrix_world
        dead = [v for v in bm.verts if (mw @ v.co).z < limit]
        removed += len(dead)
        bmesh.ops.delete(bm, geom=dead, context="VERTS")
        bm.to_mesh(o.data); bm.free()
    print(f"cut {removed} vertices below {cut_below} m from the bottom")

# ---------------------------------------------------------------- set origin
if origin != "keep":
    lo, hi = world_bbox(meshes)
    c = (lo + hi) / 2
    pivot = Vector((c.x, c.y, lo.z if origin == "bottom" else c.z))
    for o in [o for o in bpy.context.scene.objects if o.parent is None]:
        o.location -= pivot
    bpy.context.view_layer.update()

# ---------------------------------------------------------------- vertex colors (scanned PLY) → material that reads them
for o in meshes:
    me = o.data
    attrs = getattr(me, "color_attributes", None)
    if attrs and len(attrs) and not me.materials:
        mat = bpy.data.materials.new(f"{o.name}_vcol")
        if mat.node_tree is None: mat.use_nodes = True
        nt = mat.node_tree; bsdf = nt.nodes.get("Principled BSDF")
        node = nt.nodes.new("ShaderNodeVertexColor"); node.layer_name = attrs[0].name
        nt.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
        me.materials.append(mat)

# ---------------------------------------------------------------- report + export
lo, hi = world_bbox(meshes)
size = hi - lo
tris = 0
for o in meshes:
    o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
print(f"size (m, Blender X×Y×Z, Z is height): {size.x:.4f} × {size.y:.4f} × {size.z:.4f}")
print(f"triangles: {tris:,}  meshes: {len(meshes)}  armature: {'yes' if has_armature else 'no'}")

kw = dict(filepath=dst, export_format="GLB", export_yup=True, export_apply=True,
          export_cameras=False, export_lights=False, export_animations=True)
if no_tex:
    kw["export_image_format"] = "NONE"
try:
    bpy.ops.export_scene.gltf(**kw, export_vertex_color="MATERIAL")  # Blender 4.2+
except TypeError:
    bpy.ops.export_scene.gltf(**kw)
print(f"exported {dst}")
