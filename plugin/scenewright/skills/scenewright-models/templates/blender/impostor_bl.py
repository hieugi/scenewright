# impostor_bl.py — Blender (bpy) helpers shared by impostor_bake.py, impostor_labels.py, impostor_proxy.py,
# impostor_verify.py: load the model into object frame L, set up Cycles for the unlit passes, build the orthographic
# camera from <name>.crop.json. Written for scenewright-models, free to use. Tested with Blender 5.2 LTS (Cycles CPU).
# Frame L and view-angle conventions: see the top of impostor_core.py.
#
# Shared model-loading arguments (every script takes the same set, so the mesh matches vertex for vertex at every step):
#   --scale s        multiply size after import (OBJ in cm → 0.01)
#   --frame f.json   source coordinates → frame L. "Source coordinates" = after import and --scale, in the Y-up
#                    convention of glTF/OBJ. One of two forms:
#                      {"matrix": [[4 rows × 4 cols]]}                    L = M · [p; 1]
#                      {"origin": [x,y,z], "axes": {"x": [...], "y": [...], "z": [...]}}   L = R (p − origin), rows of R = axes
#                    Add "pivot": [x,y,z] (frame L) to put the quad plane through that point (e.g. the seat point) when
#                    --pivot is not passed. Without --frame, a normalized model (convert.py: meters, Y-up, origin at
#                    bottom center, front +Z) is used as is.
#   --yaw deg        extra rotation around L's +Y (after --frame), when the model's front is not +Z
import bpy, sys, os, json, math
sys.dont_write_bytecode = True
import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import impostor_core as core

def script_args():
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

def add_model_args(ap):
    ap.add_argument("--scale", type=float, default=1.0)
    ap.add_argument("--frame", default=None)
    ap.add_argument("--yaw", type=float, default=0.0)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def import_model(path):
    path = os.path.abspath(path)
    ext = os.path.splitext(path)[1].lower()
    if ext == ".blend":
        bpy.ops.wm.open_mainfile(filepath=path, load_ui=False)
        for o in list(bpy.data.objects):
            if o.type in {"CAMERA", "LIGHT"}:
                bpy.data.objects.remove(o, do_unlink=True)
        return
    reset()
    imp = {
        ".glb": lambda: bpy.ops.import_scene.gltf(filepath=path),
        ".gltf": lambda: bpy.ops.import_scene.gltf(filepath=path),
        ".obj": lambda: bpy.ops.wm.obj_import(filepath=path),
        ".fbx": lambda: bpy.ops.import_scene.fbx(filepath=path),
        ".ply": lambda: bpy.ops.wm.ply_import(filepath=path),
        ".stl": lambda: bpy.ops.wm.stl_import(filepath=path),
        ".usd": lambda: bpy.ops.wm.usd_import(filepath=path),
        ".usda": lambda: bpy.ops.wm.usd_import(filepath=path),
        ".usdc": lambda: bpy.ops.wm.usd_import(filepath=path),
        ".usdz": lambda: bpy.ops.wm.usd_import(filepath=path),
    }
    if ext not in imp:
        raise SystemExit(f"ERROR: unsupported format {ext} (convert with convert.py first)")
    imp[ext]()

def frame_matrix(frame_path=None, scale=1.0, yaw_deg=0.0):
    """4×4 matrix (Blender) taking imported coordinates to the Blender representation of frame L. Returns (Matrix, frame_dict)."""
    fr = {}
    F = np.eye(4)
    if frame_path:
        fr = json.load(open(frame_path))
        if "matrix" in fr:
            F = np.array(fr["matrix"], dtype=np.float64)
        elif "axes" in fr:
            R = np.array([fr["axes"]["x"], fr["axes"]["y"], fr["axes"]["z"]], dtype=np.float64)
            o = np.array(fr.get("origin", [0, 0, 0]), dtype=np.float64)
            F[:3, :3] = R; F[:3, 3] = -R @ o
        else:
            raise SystemExit("ERROR: frame.json needs 'matrix' or 'axes' (+ 'origin')")
    S = np.diag([scale, scale, scale, 1.0])
    c, s = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
    Ry = np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]])
    P = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], dtype=np.float64)   # Blender → Y-up
    T = np.linalg.inv(P) @ Ry @ F @ S @ P
    if np.linalg.det(T[:3, :3]) < 0:
        print("WARNING: frame transform contains a reflection (determinant < 0): face winding will flip")
    return Matrix(T.tolist()), fr

def load_model(path, frame=None, scale=1.0, yaw=0.0, name="model"):
    """Load the model, apply modifiers and world matrices, join all meshes into ONE object (keeping materials), move to frame L.
    Returns (object, frame_dict)."""
    import_model(path)
    scene = bpy.context.scene
    deps = bpy.context.evaluated_depsgraph_get()
    meshes = []
    for o in [o for o in scene.objects if o.type == "MESH"]:
        ev = o.evaluated_get(deps)
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=deps)
        me.transform(o.matrix_world)
        if not me.materials:
            for slot in o.material_slots:
                me.materials.append(slot.material)
        meshes.append(me)
    if not meshes:
        raise SystemExit("ERROR: model has no mesh")
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    objs = []
    for k, me in enumerate(meshes):
        ob = bpy.data.objects.new(f"{name}_{k}", me)
        scene.collection.objects.link(ob); objs.append(ob)
    if len(objs) > 1:
        for ob in objs:
            ob.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
            bpy.ops.object.join()
    ob = objs[0]
    ob.name = name
    M, fr = frame_matrix(frame, scale, yaw)
    ob.data.transform(M)
    ob.data.update()
    return ob, fr

def verts_L(ob):
    a = np.empty(len(ob.data.vertices) * 3, dtype=np.float64)
    ob.data.vertices.foreach_get("co", a)
    return core.B2L(a.reshape(-1, 3))

def triangles(ob):
    ob.data.calc_loop_triangles()
    return len(ob.data.loop_triangles)

def ensure_nodes(mat):
    if mat.node_tree is None:
        try:
            mat.use_nodes = True
        except Exception:
            pass
    return mat.node_tree

def setup_raw_cycles(world_strength=0.0):
    """Cycles CPU, 1 centered sample per subpixel (no jitter, box filter), 0 bounces, transparent film, 32-bit multilayer EXR.
    Why: the passes are data (normals, positions, labels), not pictures; blending samples during render shifts edges.
    Supersample downsampling happens later, in linear space, weighted by coverage."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 1
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.use_denoising = False
    for k in ("max_bounces", "diffuse_bounces", "glossy_bounces", "transmission_bounces", "volume_bounces",
              "transparent_max_bounces"):
        if hasattr(sc.cycles, k):
            setattr(sc.cycles, k, 0)
    sc.cycles.pixel_filter_type = "BOX"
    sc.cycles.filter_width = 0.01
    if hasattr(sc.cycles, "use_pixel_jitter"):
        sc.cycles.use_pixel_jitter = False
    sc.render.film_transparent = True
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    im = sc.render.image_settings
    if hasattr(im, "media_type"):
        im.media_type = "MULTI_LAYER_IMAGE"          # Blender 5.x
    im.file_format = "OPEN_EXR_MULTILAYER"
    im.color_depth = "32"
    im.exr_codec = "ZIP"
    w = bpy.data.worlds.new("w"); sc.world = w
    ensure_nodes(w)
    bg = w.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Strength"].default_value = world_strength
    return sc

def add_aovs(names_types):
    vl = bpy.context.scene.view_layers[0]
    for nm, t in names_types:
        if nm not in [a.name for a in vl.aovs]:
            a = vl.aovs.add(); a.name = nm; a.type = t

def camera_spec(crop, ss):
    """Orthographic camera of one crop, written as numbers to crop.json so the label step rebuilds EXACTLY that camera."""
    C = np.array(crop["quad_center_L"]); r = np.array(crop["right_L"]); u = np.array(crop["up_L"]); d = np.array(crop["view_dir_L"])
    near_e, far_e = crop["depth_extent_from_quad_plane_m"]
    size = max(crop["quad_width_m"], crop["quad_height_m"])
    margin = max(0.05, 0.25 * size)
    dist = max(0.0, -near_e) + margin
    loc = core.L2B(C - d * dist)
    X, Y, Z = core.L2B(r), core.L2B(u), core.L2B(-d)
    M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = X, Y, Z, loc
    return {"matrix_world": M.tolist(), "ortho_scale": crop["quad_height_m"], "sensor_fit": "VERTICAL",
            "clip_start": margin * 0.1, "clip_end": dist + max(0.0, far_e) + margin,
            "res_x": crop["width_px"] * ss, "res_y": crop["height_px"] * ss, "distance_to_quad_plane_m": dist}

def make_camera(spec):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new("cam"); cd.type = "ORTHO"
    cd.ortho_scale = spec["ortho_scale"]; cd.sensor_fit = spec["sensor_fit"]
    cd.clip_start = spec["clip_start"]; cd.clip_end = spec["clip_end"]
    cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam)
    cam.matrix_world = Matrix(spec["matrix_world"])
    sc.camera = cam
    sc.render.resolution_x = spec["res_x"]; sc.render.resolution_y = spec["res_y"]
    return cam

def render_to(path):
    sc = bpy.context.scene
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

def find_upstream(socket, node_type="TEX_IMAGE", depth=8):
    """First node of node_type upstream of an input socket (BFS along links)."""
    if socket is None or not socket.is_linked:
        return None
    todo = [(socket.links[0].from_node, 0)]
    seen = set()
    while todo:
        n, k = todo.pop(0)
        if n.name in seen or k > depth:
            continue
        seen.add(n.name)
        if n.type == node_type:
            return n
        for i in n.inputs:
            if i.is_linked:
                todo.append((i.links[0].from_node, k + 1))
    return None

def principled(mat):
    nt = ensure_nodes(mat) if mat else None
    if nt is None:
        return None
    ps = [n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"]
    return ps[0] if ps else None

def output_node(nt):
    outs = [n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"]
    act = [n for n in outs if n.is_active_output]
    if act:
        return act[0]
    if outs:
        return outs[0]
    return nt.nodes.new("ShaderNodeOutputMaterial")
