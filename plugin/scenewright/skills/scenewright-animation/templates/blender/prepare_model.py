# prepare_model.py — headless Blender: take a downloaded character (FBX/GLB/OBJ), keep only the meshes, fix materials,
# decimate to a budget, scale to real height (meters, feet at the origin), and save an UNRIGGED mesh .blend for rig_character.py.
#
#   blender -b --factory-startup --disable-autoexec -P prepare_model.py -- <src_dir> <config.json> <out_dir> [--ref ref_map.json]
#
# If the source already has a skeleton it is removed: the rig is rebuilt from the mesh by rig_character.py.
# --ref keeps the source skeleton as an answer key: joint positions (same final space) and the source skin weights merged
# into standard bone names (vertex groups "ref:<name>"), so the rebuilt rig can be compared against it.

import bpy, bmesh, sys, os, json, math
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
src_dir, cfg_path, out_dir = argv[0], argv[1], argv[2]
ref_map_path = argv[argv.index("--ref") + 1] if "--ref" in argv else None
cfg = json.load(open(cfg_path))
os.makedirs(out_dir, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
src_file = os.path.join(src_dir, cfg["source"]["file"])
ext = os.path.splitext(src_file)[1].lower()
if ext == ".fbx":
    bpy.ops.import_scene.fbx(filepath=src_file)
elif ext in (".glb", ".gltf"):
    bpy.ops.import_scene.gltf(filepath=src_file)
elif ext == ".obj":
    bpy.ops.wm.obj_import(filepath=src_file, forward_axis="NEGATIVE_Z", up_axis="Y")
else:
    raise SystemExit(f"unsupported source {ext}")

meshes_cfg = cfg["meshes"]
arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
arm = arms[0] if arms else None
# Props held in the hand: the source rig may keep the prop on its own bone (holstered at the hip in the rest pose) and
# only the author's pose puts it in the hand. Take the hand -> prop relation from that pose and re-apply it on the
# hand's rest transform, so the prop sits in the fist that was modeled around it. Config: meshes.<prop>.hold_with =
# source hand bone name.
if arm:
    bpy.context.view_layer.update()
    for name, c in meshes_cfg.items():
        o = bpy.data.objects.get(name); hb = c.get("hold_with")
        if not (o and hb and hb in arm.pose.bones):
            continue
        hand_posed = arm.matrix_world @ arm.pose.bones[hb].matrix
        rel = hand_posed.inverted() @ o.matrix_world
        hand_rest = arm.matrix_world @ arm.data.bones[hb].matrix_local
        c["_rest_world"] = hand_rest @ rel
# Then read every transform in the REST pose. Imports often apply an action: skinned meshes ignore it once the armature
# modifier is removed, but bone-parented objects keep the POSED placement and float away from the bind-pose body.
for a in arms:
    a.data.pose_position = "REST"
    if a.animation_data:
        a.animation_data.action = None
bpy.context.view_layer.update()

# Every animation action applied on import is irrelevant: the base mesh (bind pose) is what we keep.
for o in list(bpy.data.objects):
    if o.type == "MESH" and meshes_cfg.get(o.name, {}).get("role") == "drop":
        bpy.data.objects.remove(o)
for o in list(bpy.data.objects):
    if o.type not in ("MESH", "ARMATURE"):
        bpy.data.objects.remove(o)
unknown = [o.name for o in bpy.data.objects if o.type == "MESH" and o.name not in meshes_cfg]
if unknown:
    print("WARNING meshes not in config (kept as role=body-attached):", unknown)

# ---- answer key: source joints + merged source weights ----------------------------------------------------------
ref = None
if ref_map_path and arm:
    ref_map = json.load(open(ref_map_path))      # {"source bone name": "standard name"}
    ref = {"joints": {}}
    for b in arm.data.bones:
        std = ref_map.get(b.name)
        if std and std not in ref["joints"]:
            ref["joints"][std] = {"head": list(arm.matrix_world @ b.head_local), "tail": list(arm.matrix_world @ b.tail_local)}
    for o in bpy.data.objects:
        if o.type != "MESH" or not o.vertex_groups:
            continue
        idx2std = {vg.index: ref_map.get(vg.name) for vg in o.vertex_groups}
        acc = {}
        for v in o.data.vertices:
            for g in v.groups:
                s = idx2std.get(g.group)
                if s and g.weight > 0:
                    acc.setdefault(s, {})
                    acc[s][v.index] = acc[s].get(v.index, 0) + g.weight
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
        for s, d in acc.items():
            vg = o.vertex_groups.new(name="ref:" + s)
            for vi, w in d.items():
                vg.add([vi], min(1.0, w), "REPLACE")

# ---- strip the skeleton: meshes in bind pose, world transform applied ---------------------------------------------
for o in bpy.data.objects:
    if o.type != "MESH":
        continue
    for m in list(o.modifiers):
        if m.type == "ARMATURE":
            o.modifiers.remove(m)
    mw = meshes_cfg.get(o.name, {}).get("_rest_world") or o.matrix_world.copy()
    o.parent = None
    o.matrix_world = mw
    if not ref:
        for vg in list(o.vertex_groups):
            o.vertex_groups.remove(vg)
    if o.data.shape_keys:
        o.shape_key_clear()
if arm:
    bpy.data.objects.remove(arm)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

bpy.ops.object.select_all(action="DESELECT")
for o in bpy.data.objects:
    o.select_set(True)
bpy.context.view_layer.objects.active = bpy.data.objects[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

# ---- decimate to budget ----------------------------------------------------------------------------------------------
report = {"meshes": {}}
for o in bpy.data.objects:
    c = meshes_cfg.get(o.name, {})
    before = tris(o)
    target = c.get("tris")
    if target and before > target * 1.05:
        bpy.context.view_layer.objects.active = o
        m = o.modifiers.new("dec", "DECIMATE")
        m.decimate_type = "COLLAPSE"
        m.ratio = target / before
        m.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=m.name)
    report["meshes"][o.name] = {"role": c.get("role", "body"), "tris_before": before, "tris": tris(o)}

# ---- scale to real height, feet at origin (Z up here; the glTF exporter turns it into Y up) -------------------------
body = [o for o in bpy.data.objects if meshes_cfg.get(o.name, {}).get("role") == "body"]
pts = [v.co for o in body for v in o.data.vertices]
zmin, zmax = min(p.z for p in pts), max(p.z for p in pts)
foot = [p for p in pts if p.z < zmin + 0.04 * (zmax - zmin)]
cx = sum(p.x for p in foot) / len(foot); cy = sum(p.y for p in foot) / len(foot)
s = cfg["height_m"] / (zmax - zmin)
T = Matrix.Scale(s, 4) @ Matrix.Translation(Vector((-cx, -cy, -zmin)))
for o in bpy.data.objects:
    o.data.transform(T)
    o.data.update()
report["scale"] = s
report["source_height_units"] = zmax - zmin
if ref:
    for j in ref["joints"].values():
        j["head"] = list(T @ Vector(j["head"])); j["tail"] = list(T @ Vector(j["tail"]))
    json.dump(ref, open(os.path.join(out_dir, "ref_joints.json"), "w"), indent=1)

# ---- materials from config -------------------------------------------------------------------------------------------
def load_img(name, non_color=False):
    p = os.path.join(src_dir, name)
    im = bpy.data.images.load(p, check_existing=True)
    if non_color:
        im.colorspace_settings.name = "Non-Color"
    return im

for mname, mc in cfg["materials"].items():
    m = bpy.data.materials.get(mname)
    if not m:
        continue
    if m.node_tree is None: m.use_nodes = True  # Blender 6.0 drops use_nodes; 5.x+ materials already have nodes
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    t = nt.nodes.new("ShaderNodeTexImage"); t.image = load_img(mc["base"])
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    if "normal" in mc:
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = load_img(mc["normal"], True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if "metal" in mc:
        tm = nt.nodes.new("ShaderNodeTexImage"); tm.image = load_img(mc["metal"], True)
        nt.links.new(tm.outputs["Color"], b.inputs["Metallic"])
    if "roughmap" in mc:
        tr = nt.nodes.new("ShaderNodeTexImage"); tr.image = load_img(mc["roughmap"], True)
        nt.links.new(tr.outputs["Color"], b.inputs["Roughness"])
    else:
        b.inputs["Roughness"].default_value = mc.get("rough", 0.8)
    m.blend_method = "OPAQUE" if hasattr(m, "blend_method") else None

# Materials not listed keep their first image as base color (small flat-color maps: nails, brow, nose...).
for m in bpy.data.materials:
    if m.name in cfg["materials"] or not m.node_tree:
        continue
    imgs = [n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
    for im in imgs:
        p = os.path.join(src_dir, os.path.basename(bpy.path.abspath(im.image.filepath)))
        if os.path.exists(p):
            im.image.filepath = p

report["tris_total"] = sum(v["tris"] for v in report["meshes"].values())
json.dump(report, open(os.path.join(out_dir, "prepare_report.json"), "w"), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, "mesh.blend"))
print("PREPARE", json.dumps(report))
