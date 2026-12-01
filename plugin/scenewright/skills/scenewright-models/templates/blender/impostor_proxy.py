# impostor_proxy.py — step 4: shadow-casting proxy for the impostor. The model's own mesh, same frame L, decimated to
# about 2–3k triangles, no UV, no materials. On the page: colorWrite = false (or shadow map only), castShadow = true.
# Written for scenewright-models, free to use. Blender 5.2 LTS.
#
#   blender -b --factory-startup --disable-autoexec -P impostor_proxy.py -- work/ assets/proxy.glb [options]
#     --tris 2900      triangle cap (Decimate collapse, then triangulate)
#     --weld 0.001     weld vertices closer than this (m) before decimating — scans split vertices at UV seams; without
#                      welding, Decimate tears the mesh apart along the seams
# Model and load parameters come from work/model.json (impostor_bake.py), so the proxy shares the impostor quad's frame.
# Output: GLB (Y-up, meters) + work/proxy.json (triangles, bbox vs. the source model).
# For a textured 3D LOD use gltf-transform instead (simplify → webp → meshopt), see references/budget-optimize.md.
import bpy, bmesh, sys, os, json, argparse
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import impostor_bl as B

ap = argparse.ArgumentParser(prog="impostor_proxy.py")
ap.add_argument("work"); ap.add_argument("out")
ap.add_argument("--tris", type=int, default=2900)
ap.add_argument("--weld", type=float, default=0.001)
a = ap.parse_args(B.script_args())
mj = json.load(open(os.path.join(a.work, "model.json")))
ob, _ = B.load_model(mj["source"], mj["frame"], mj["scale"], mj["yaw_deg"], name="proxy")
V0 = B.verts_L(ob); src_tris = B.triangles(ob)
me = ob.data
me.materials.clear()
while me.uv_layers:
    me.uv_layers.remove(me.uv_layers[0])
for at in [x.name for x in me.attributes if x.name in ("custom_normal",)]:
    me.attributes.remove(me.attributes[at])
if getattr(me, "has_custom_normals", False):
    try:
        with bpy.context.temp_override(object=ob, active_object=ob):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    except Exception as e:
        print("clear custom normals:", e)
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=a.weld)
bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(me); bm.free()
n0 = len(me.polygons)
if n0 > a.tris:
    mod = ob.modifiers.new("dec", "DECIMATE"); mod.decimate_type = "COLLAPSE"
    mod.ratio = a.tris / n0; mod.use_collapse_triangulate = True
    deps = bpy.context.evaluated_depsgraph_get()
    newme = bpy.data.meshes.new_from_object(ob.evaluated_get(deps), depsgraph=deps)
    ob.modifiers.clear(); ob.data = newme; me = newme
    # ratio-based Decimate can overshoot by a few triangles: reduce again until under the cap
    for _ in range(4):
        if B.triangles(ob) <= a.tris:
            break
        mod = ob.modifiers.new("dec", "DECIMATE"); mod.decimate_type = "COLLAPSE"
        mod.ratio = 0.99 * a.tris / B.triangles(ob); mod.use_collapse_triangulate = True
        deps = bpy.context.evaluated_depsgraph_get()
        newme = bpy.data.meshes.new_from_object(ob.evaluated_get(deps), depsgraph=deps)
        ob.modifiers.clear(); ob.data = newme; me = newme
for p in me.polygons:
    p.use_smooth = True
me.name = "proxy"
tris = B.triangles(ob)
V1 = B.verts_L(ob)
for o in list(bpy.context.scene.objects):
    o.select_set(o == ob)
bpy.context.view_layer.objects.active = ob
os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=os.path.abspath(a.out), export_format="GLB", use_selection=True, export_yup=True,
                          export_apply=True, export_texcoords=False, export_normals=True, export_materials="NONE")
rep = {"file": os.path.basename(a.out), "triangles": tris, "source_triangles": src_tris, "budget": a.tris,
       "bbox_L": {"min": V1.min(0).tolist(), "max": V1.max(0).tolist()},
       "bbox_shrink_max_m": float(np.max(np.abs(np.concatenate([V1.min(0) - V0.min(0), V1.max(0) - V0.max(0)]))))}
json.dump(rep, open(os.path.join(a.work, "proxy.json"), "w"), indent=1)
print(f"PROXY {src_tris} → {tris} tris (cap {a.tris}), max bbox shift {rep['bbox_shrink_max_m'] * 1000:.1f} mm → {a.out}")
