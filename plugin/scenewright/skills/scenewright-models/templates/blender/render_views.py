# render_views.py — render the model from standard views and compare silhouettes with reference images. Headless, no GPU.
# Written for scenewright-models, free to use. Tested with Blender 5.2 LTS.
# The "numeric gate" idea (silhouette IoU, bbox aspect) comes from blender-game-skills and claude-modeling-skills (MIT);
# no code copied.
#
#   blender -b --factory-startup --disable-autoexec -P render_views.py -- model.glb|.gltf|.blend out_dir [options]
#     --views front,side,top,persp   views (front = from the glTF front (+Z), side = from the right (+X), top, back, left;
#                                    persp = 3/4 perspective, for humans / critics only)
#     --size 512                     image side (px)
#     --samples 16                   Cycles samples (CPU)
#     --ref front=a.png,side=b.png   reference image per view: image with alpha (mask) or photo on a plain background (auto-cut)
#     --tol 0.12                     background color distance threshold when auto-cutting a photo
#     --textured                     render with real materials on a gray backdrop like a product shot (to CREATE references)
#     --bg 0.5,0.5,0.52              backdrop color with --textured (pick one clearly unlike the object: colored for gray metal)
#
# Output: <view>.png (clay, transparent background; or real materials with --textured), <view>-overlay.png with --ref
#     (white = match, red = reference only, cyan = model only), report.json (IoU, bbox aspect, size, triangles).
# Without a GPU, Workbench and Eevee do not run (they need libEGL/GPU); Cycles CPU does (about 1–3 s per 512² image).
#
# IoU compares SHAPE: both silhouettes are cropped to their bbox and resampled to one grid, so the reference needs no
# matching framing or zoom. Real size is checked separately (report.json "size_m"); bbox aspect (h/w) is reported separately.
# References should be near-orthographic (shot from afar, telephoto, straight on); close perspective shots give falsely low IoU.
# Photo backgrounds should be one color unlike the object; enclosed background regions (inside handles, holes) of 0.2% of
# the image or more also count as background.

import bpy, sys, os, math, json
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if len(argv) < 2:
    print("usage: blender -b --factory-startup --disable-autoexec -P render_views.py -- model.glb out/ [--views ...] [--ref front=a.png]")
    sys.exit(2)
src, out = os.path.abspath(argv[0]), os.path.abspath(argv[1])
os.makedirs(out, exist_ok=True)

def opt(name, default=None, cast=str):
    if name in argv:
        i = argv.index(name)
        return cast(argv[i + 1])
    return default

views = opt("--views", "front,side,top,persp").split(",")
size = opt("--size", 512, int)
samples = opt("--samples", 16, int)
tol = opt("--tol", 0.12, float)
textured = "--textured" in argv
refs = dict(kv.split("=", 1) for kv in opt("--ref", "").split(",") if "=" in kv)

# ---------------------------------------------------------------- load model
ext = os.path.splitext(src)[1].lower()
if ext == ".blend":
    bpy.ops.wm.open_mainfile(filepath=src)
    for o in list(bpy.context.scene.objects):
        if o.type in {"CAMERA", "LIGHT"}: bpy.data.objects.remove(o, do_unlink=True)
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene
meshes = [o for o in scene.objects if o.type == "MESH"]
if not meshes:
    print("ERROR: no mesh"); sys.exit(3)
bpy.context.view_layer.update()

deps = bpy.context.evaluated_depsgraph_get()
pts, tris = [], 0
for o in meshes:
    ev = o.evaluated_get(deps); me = ev.to_mesh()
    mw = o.matrix_world
    pts.extend(mw @ v.co for v in me.vertices)
    me.calc_loop_triangles(); tris += len(me.loop_triangles)
    ev.to_mesh_clear()
P = np.array([p[:] for p in pts])
lo, hi = P.min(0), P.max(0)
center = Vector(((lo + hi) / 2).tolist()); ext3 = hi - lo

# ---------------------------------------------------------------- render: Cycles CPU, simple studio lights
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = samples
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = size
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.film_transparent = not textured
scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Standard"

world = bpy.data.worlds.new("w"); scene.world = world
if world.node_tree is None: world.use_nodes = True
bg_rgb = tuple(float(c) for c in opt("--bg", "0.5,0.5,0.52").split(","))
wn = world.node_tree.nodes; wl = world.node_tree.links
env = wn["Background"]
env.inputs[0].default_value = (0.8, 0.8, 0.8, 1)
env.inputs[1].default_value = 0.6 if textured else 0.3   # clay: dark environment to read the form
if textured:
    # Like a real studio: the camera sees the BACKDROP (--bg color) while surfaces reflect a neutral gray environment.
    # With one color for both, metal reflects the backdrop color exactly and the silhouette cannot be separated.
    backdrop = wn.new("ShaderNodeBackground"); backdrop.inputs[0].default_value = (*bg_rgb, 1); backdrop.inputs[1].default_value = 1.0
    lp = wn.new("ShaderNodeLightPath"); mix = wn.new("ShaderNodeMixShader")
    wl.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    wl.new(env.outputs[0], mix.inputs[1]); wl.new(backdrop.outputs[0], mix.inputs[2])
    wl.new(mix.outputs[0], wn["World Output"].inputs["Surface"])
def light(name, rot, energy):
    L = bpy.data.lights.new(name, "SUN"); L.energy = energy; L.angle = math.radians(8)
    ob = bpy.data.objects.new(name, L); scene.collection.objects.link(ob)
    ob.rotation_euler = [math.radians(a) for a in rot]
light("key", (50, 0, 35), 2.2 if not textured else 3.0); light("fill", (60, 0, -120), 0.5 if not textured else 1.0)
light("rim", (110, 0, 180), 1.2)

if not textured:
    clay = bpy.data.materials.new("clay")
    if clay.node_tree is None: clay.use_nodes = True
    b = clay.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.62, 0.6, 0.57, 1); b.inputs["Roughness"].default_value = 0.6
    bpy.context.view_layer.material_override = clay

cam_data = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam); scene.camera = cam
R = float(np.linalg.norm(ext3)) * 0.5
# camera directions (Blender Z up; glTF +Z front → Blender −Y)
DIRS = {"front": (0, -1, 0), "back": (0, 1, 0), "side": (1, 0, 0), "left": (-1, 0, 0), "top": (0, 0, 1), "persp": (0.75, -1, 0.6)}

def aim(direction):
    d = Vector(direction).normalized()
    cam.location = center + d * (R * 6)
    if abs(d.z) > 0.99:                       # straight down: the default camera already looks −Z with +Y up (= the object's back)
        cam.rotation_euler = (0, 0, 0)
    else:                                     # camera looks along local −Z, up is local +Y
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()

def render(view):
    aim(DIRS[view])
    if view == "persp":
        cam_data.type = "PERSP"; cam_data.lens = 85
        cam.location = center + Vector(DIRS[view]).normalized() * (R * 5.0)   # 85 mm: object fills about 3/4 of the frame
    else:
        cam_data.type = "ORTHO"
        ax = {"front": (0, 2), "back": (0, 2), "side": (1, 2), "left": (1, 2), "top": (0, 1)}[view]
        cam_data.ortho_scale = float(max(ext3[ax[0]], ext3[ax[1]])) * 1.15
    cam_data.clip_end = R * 20
    f = os.path.join(out, f"{view}.png")
    scene.render.filepath = f
    bpy.ops.render.render(write_still=True)
    return f

# ---------------------------------------------------------------- read images, extract silhouettes, IoU: refmask.py
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from refmask import load_rgba, mask_of, norm_crop

def save_rgb(arr, path):
    h, w, _ = arr.shape
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    rgba = np.concatenate([arr, np.ones((h, w, 1), np.float32)], axis=2)
    img.pixels.foreach_set(rgba.ravel()); img.filepath_raw = path; img.file_format = "PNG"; img.save()
    bpy.data.images.remove(img)

report = {"model": src, "triangles": tris,
          # Blender X, Y, Z (Z up) → glTF: width X, height Z, depth Y
          "size_m": {"width_x": round(float(ext3[0]), 4), "depth": round(float(ext3[1]), 4), "height": round(float(ext3[2]), 4)},
          "views": {}}
for v in views:
    if v not in DIRS:
        print(f"skipping unknown view: {v}"); continue
    f = render(v)
    entry = {"image": f}
    if v in refs:
        mref = mask_of(load_rgba(os.path.abspath(refs[v])), tol)
        frac = float(mref.mean())
        if frac < 0.02 or frac > 0.95:
            print(f"WARNING {v}: silhouette cut from the reference covers {frac:.1%} of the image — object same color as background?"
                  f" reshoot on a contrasting background, adjust --tol, or provide an image with alpha (mask)")
        mr, ar = norm_crop(mref)
        mm, am = norm_crop(mask_of(load_rgba(f), tol))
        inter, union = (mr & mm).sum(), (mr | mm).sum()
        entry.update(iou=round(float(inter / union) if union else 0.0, 3),
                     aspect_ref=round(ar, 3), aspect_model=round(am, 3),
                     aspect_err=round(abs(am - ar) / ar, 3) if ar else None)
        ov = np.zeros(mr.shape + (3,), np.float32)
        ov[mr & mm] = 1; ov[mr & ~mm] = (1, 0.15, 0.15); ov[~mr & mm] = (0.1, 0.8, 1)
        entry["overlay"] = os.path.join(out, f"{v}-overlay.png"); save_rgb(ov, entry["overlay"])
    report["views"][v] = entry
    print(f"{v}: " + ", ".join(f"{k}={entry[k]}" for k in ("iou", "aspect_ref", "aspect_model") if k in entry))
json.dump(report, open(os.path.join(out, "report.json"), "w"), indent=2, ensure_ascii=False)
print(f"size (m) width {report['size_m']['width_x']} × depth {report['size_m']['depth']} × height {report['size_m']['height']}, triangles {tris:,}")
