# render_sheet.py — headless Blender (Cycles CPU): orthographic views of a .blend, pasted into one contact sheet.
#
#   blender -b --factory-startup --disable-autoexec -P render_sheet.py -- <in.blend> <out.png> [--views front,left,back,q34]
#        [--pose pose.json] [--clay] [--size 420] [--samples 16] [--weights <bone>]
#
# --pose  : {"bone": [x,y,z] degrees, ...} rotations in CHARACTER space (X right, Y back, Z up in Blender) applied on the
#           armature of the file, to stress-test skinning. Several poses: {"poses": [{...}, {...}]} renders one row each.
# --clay  : grey material on everything (shape only).
# --weights <bone> : paint vertex weights of one bone (red = 1, blue = 0) instead of textures.

import bpy, sys, os, json, math
from mathutils import Vector, Matrix, Euler, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:]
src, out = argv[0], argv[1]
def opt(n, d=None):
    return argv[argv.index(n) + 1] if n in argv else d
views = opt("--views", "front,left,back,q34").split(",")
size = int(opt("--size", "420")); samples = int(opt("--samples", "16"))
pose_path = opt("--pose"); clay = "--clay" in argv; wbone = opt("--weights")

bpy.ops.wm.open_mainfile(filepath=src)
sc = bpy.context.scene
for o in list(bpy.data.objects):
    if o.type in ("CAMERA", "LIGHT"):
        bpy.data.objects.remove(o)

if clay or wbone:
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        m = bpy.data.materials.new("clay")
        if m.node_tree is None: m.use_nodes = True  # Blender 5.x+ new materials already have nodes; 6.0 drops use_nodes
        b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = 0.7
        if wbone:
            vg = o.vertex_groups.get(wbone)
            ca = o.data.color_attributes.new("w", "FLOAT_COLOR", "POINT")
            for v in o.data.vertices:
                w = 0.0
                if vg:
                    for g in v.groups:
                        if g.group == vg.index:
                            w = g.weight
                ca.data[v.index].color = (w, 0.05, 1 - w, 1)
            at = m.node_tree.nodes.new("ShaderNodeVertexColor"); at.layer_name = "w"
            m.node_tree.links.new(at.outputs["Color"], b.inputs["Base Color"])
        else:
            b.inputs["Base Color"].default_value = (0.55, 0.55, 0.55, 1)
        o.data.materials.clear(); o.data.materials.append(m)

arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)

def apply_pose(pose):
    if not arm:
        return
    arm.animation_data_clear()
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"; pb.rotation_quaternion = (1, 0, 0, 0)
    bpy.context.view_layer.update()
    # parents first so character-space deltas compose like the runtime (rotation about char axes at the rest pose)
    order = sorted(arm.pose.bones, key=lambda pb: len(pb.parent_recursive))
    for pb in order:
        if pb.name not in pose:
            continue
        e = pose[pb.name]
        d = Euler([math.radians(a) for a in e], "XYZ").to_quaternion()
        R = (arm.matrix_world @ pb.bone.matrix_local).to_quaternion()      # rest orientation in world
        pb.rotation_quaternion = R.inverted() @ d @ R
    bpy.context.view_layer.update()

w = bpy.data.worlds.new("w"); sc.world = w
if w.node_tree is None: w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.42, 0.44, 0.48, 1)
L = bpy.data.lights.new("sun", "SUN"); L.energy = 3.2
lo = bpy.data.objects.new("sun", L); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(50), 0, math.radians(-30))
sc.render.engine = "CYCLES"; sc.cycles.samples = samples; sc.cycles.device = "CPU"
sc.render.resolution_x = size; sc.render.resolution_y = int(size * 1.25)
sc.render.film_transparent = False
cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"
co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co

def bbox():
    pts = []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in bpy.data.objects:
        if o.type == "MESH" and not o.hide_render:
            e = o.evaluated_get(dg)
            pts += [e.matrix_world @ Vector(c) for c in e.bound_box]
    mn = Vector([min(p[i] for p in pts) for i in range(3)]); mx = Vector([max(p[i] for p in pts) for i in range(3)])
    return mn, mx

dirs = {"front": (0, -1, 0), "back": (0, 1, 0), "left": (1, 0, 0), "right": (-1, 0, 0), "q34": (-0.7, -0.7, 0.25), "top": (0, -0.2, 1)}
poses = [None]
if pose_path:
    pj = json.load(open(pose_path)); poses = pj["poses"] if "poses" in pj else [pj]
tiles = []
tmp = os.path.splitext(out)[0] + "_tiles"; os.makedirs(tmp, exist_ok=True)
for pi, pose in enumerate(poses):
    if pose is not None:
        apply_pose(pose)
    mn, mx = bbox(); c = (mn + mx) / 2; ext = mx - mn
    cam.ortho_scale = max(ext.z, ext.x, ext.y) * 1.1
    for v in views:
        d = Vector(dirs[v]).normalized(); co.location = c + d * 10
        co.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        f = f"{tmp}/p{pi}_{v}.png"; sc.render.filepath = f
        bpy.ops.render.render(write_still=True); tiles.append((pi, views.index(v), f))

import OpenImageIO as oiio
H = int(size * 1.25)
sheet = oiio.ImageBuf(oiio.ImageSpec(size * len(views), H * len(poses), 4, oiio.UINT8))
for pi, vi, f in tiles:
    oiio.ImageBufAlgo.paste(sheet, vi * size, pi * H, 0, 0, oiio.ImageBuf(f))
sheet.write(out)
print("SHEET", out)
