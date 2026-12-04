# render_house.py — check renders of the house GLB (Cycles CPU): high 3/4 view like the reference, warm key + blue night sky.
#   blender -b --factory-startup --disable-autoexec -P render_house.py -- model.glb out.png [--clay] [--view ref|front|side|close|back]
#           [--w 1400 --h 750 --samples 48]
import bpy, sys, os, math
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, out = os.path.abspath(argv[0]), os.path.abspath(argv[1])
def opt(n, d, c=str): return c(argv[argv.index(n) + 1]) if n in argv else d
clay = "--clay" in argv; view = opt("--view", "ref")
W, H, SPP = opt("--w", 1400, int), opt("--h", 750, int), opt("--samples", 48, int)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene

def pmat(name, col, rough=1.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None: m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*col, 1); b.inputs["Roughness"].default_value = rough
    return m

bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, -0.005))
gnd = bpy.context.active_object; gnd.data.materials.append(pmat("dirt", (0.32, 0.22, 0.12)))

world = bpy.data.worlds.new("w"); sc.world = world
if world.node_tree is None: world.use_nodes = True
bg = world.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.05, 0.075, 0.17, 1); bg.inputs["Strength"].default_value = 1.6

def sun(direction, color, strength, angle=3.0):
    d = bpy.data.lights.new("sun", "SUN"); d.color = color; d.energy = strength; d.angle = math.radians(angle)
    o = bpy.data.objects.new("sun", d); sc.collection.objects.link(o)
    o.rotation_euler = Vector(direction).to_track_quat("-Z", "Y").to_euler(); return o
sun((0.45, 1.0, -0.85), (1.0, 0.72, 0.45), 3.2)           # warm sun from the front-left (ray direction)
sun((-0.8, -0.6, -0.5), (0.45, 0.55, 1.0), 0.6, 10)        # cool rim from the back-right

cams = {"ref": ((-3.5, -21.0, 12.5), (1.0, -0.6, 3.6), 30),
        "front": ((0.5, -26, 4.5), (0.5, 0, 4.3), 35),
        "side": ((26, -6, 6), (0.5, -1.0, 4.0), 35),
        "back": ((6, 24, 12), (0.5, 0, 4.0), 30),
        "close": ((1.5, -9.5, 4.2), (0.3, -2.4, 3.3), 30),
        "hood": ((-3.5, -7.5, 5.5), (-0.4, -3.0, 2.8), 35)}
loc, tgt, lens = cams[view]
cd = bpy.data.cameras.new("cam"); cd.lens = lens
cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam); sc.camera = cam
cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

if clay:
    sc.view_layers[0].material_override = pmat("clay", (0.62, 0.62, 0.62), 0.8)

sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = W, H; sc.render.resolution_percentage = 100
try: sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Punchy"
except Exception: pass
sc.render.filepath = out
bpy.ops.render.render(write_still=True)
print("saved", out)
