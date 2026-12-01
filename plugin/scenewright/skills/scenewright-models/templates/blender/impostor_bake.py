# impostor_bake.py — step 1 of the relightable impostor: render the model's UNLIT passes with an orthographic,
# supersampled camera, once per view. Written for scenewright-models, free to use. Blender 5.2 LTS, Cycles CPU.
#
#   blender -b --factory-startup --disable-autoexec -P impostor_bake.py -- model.glb work/ --views 180:2.5:back [options]
#     --views az:el[:name],... view angles (deg). az around +Y: 0 = camera in front of the object (+Z), 180 = behind;
#                              el > 0 = looking down. MATCH the scene camera's view of the object; several views = several sets.
#     --height-px 512          output image side (px) per --fit
#     --fit height|long        height: image height = --height-px; long: silhouette's long side = --height-px
#     --ss 4                   supersample ss × ss subsamples per output pixel (1 centered sample each)
#     --pad 8                  padding px per side (enough for edge dilation + a few mip levels)
#     --ao-distance 0.25       self-occlusion AO radius (m); default 0.25 × object height (1 m person → 0.25 m)
#     --ao-samples 16          AO rays per subsample
#     --albedo                 also capture base color (material Base Color, textures included) — only when the page uses
#                              the model's colors; skip for "model as mold" (colors generated in code)
#     --pivot x,y,z            point (frame L) the quad plane passes through; depth is measured from this plane. Default:
#                              "pivot" in --frame, else the bbox center. Pick a contact point (seat, feet) for easy placement.
#     --scale / --frame / --yaw  bring the model into frame L (see impostor_bl.py)
#
# Output in work/:
#   <name>.exr       multilayer EXR (W·ss × H·ss): Combined (alpha = coverage), tb_normal (shading normal, Blender world),
#                    tb_pos (position, Blender world, m), tb_ao (self-occlusion AO), tb_albedo (if --albedo, linear)
#   <name>.crop.json quad layout (frame L), camera basis, Blender camera as numbers (so impostor_labels.py rebuilds it exactly)
#   model.json       source, load parameters, frame-L bbox, triangle count
# Then: impostor_labels.py (optional) → impostor_post.py → impostor_proxy.py → impostor_json.py. See impostor_run.sh.
#
# Normals are the mesh's shading normals (smooth per vertex), no normal-map detail. Coverage is geometric:
# alpha textures (hair cards, leaves) are not counted.
import bpy, sys, os, json, math, argparse
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import impostor_bl as B
import impostor_core as core

ap = argparse.ArgumentParser(prog="impostor_bake.py")
ap.add_argument("model"); ap.add_argument("work")
ap.add_argument("--views", required=True)
ap.add_argument("--height-px", type=int, default=512)
ap.add_argument("--fit", choices=["height", "long"], default="height")
ap.add_argument("--ss", type=int, default=4)
ap.add_argument("--pad", type=int, default=8)
ap.add_argument("--ao-distance", type=float, default=None)
ap.add_argument("--ao-samples", type=int, default=16)
ap.add_argument("--albedo", action="store_true")
ap.add_argument("--pivot", default=None)
B.add_model_args(ap)
a = ap.parse_args(B.script_args())
os.makedirs(a.work, exist_ok=True)

ob, fr = B.load_model(a.model, a.frame, a.scale, a.yaw)
V = B.verts_L(ob)
lo, hi = V.min(0), V.max(0)
height = float(hi[1] - lo[1])
ao_dist = a.ao_distance if a.ao_distance is not None else round(0.25 * max(height, 1e-3), 4)
if a.pivot:
    pivot = np.array([float(x) for x in a.pivot.split(",")])
elif "pivot" in fr:
    pivot = np.array(fr["pivot"], dtype=np.float64)
else:
    pivot = (lo + hi) / 2
tris = B.triangles(ob)
print(f"MODEL {len(V)} verts, {tris} tris, bbox L {lo.round(4).tolist()} … {hi.round(4).tolist()}, AO {ao_dist} m")

# ---------------------------------------------------------------- materials: keep the Base Color source, replace the surface with AOVs
if not ob.data.materials:
    ob.data.materials.append(bpy.data.materials.new("default"))
for k, m in enumerate(ob.data.materials):
    if m is None:
        ob.data.materials[k] = bpy.data.materials.new(f"slot{k}")
for m in {m.name: m for m in ob.data.materials}.values():
    nt = B.ensure_nodes(m); N = nt.nodes.new; Lk = nt.links.new
    p = B.principled(m)
    out = B.output_node(nt)
    for s in ("Surface", "Volume", "Displacement"):
        if s in out.inputs:
            for l in list(out.inputs[s].links):
                nt.links.remove(l)
    # Opaque surface so Combined alpha = coverage. It must be NON-ZERO emission: Cycles treats a shader with no non-zero
    # closure (black emission) as transparent — rays pass through and AOVs also record back faces (summed positions, wrong depth).
    em = N("ShaderNodeEmission"); em.inputs["Color"].default_value = (1, 1, 1, 1); em.inputs["Strength"].default_value = 1.0
    Lk(em.outputs[0], out.inputs["Surface"])
    geo = N("ShaderNodeNewGeometry")
    for nm, sock in (("tb_normal", geo.outputs["Normal"]), ("tb_pos", geo.outputs["Position"])):
        o = N("ShaderNodeOutputAOV"); o.aov_name = nm; Lk(sock, o.inputs["Color"])
    ao = N("ShaderNodeAmbientOcclusion"); ao.samples = a.ao_samples; ao.only_local = True
    ao.inputs["Distance"].default_value = ao_dist
    o = N("ShaderNodeOutputAOV"); o.aov_name = "tb_ao"; Lk(ao.outputs["AO"], o.inputs["Value"])
    if a.albedo:
        o = N("ShaderNodeOutputAOV"); o.aov_name = "tb_albedo"
        bc = p.inputs["Base Color"] if p else None
        if bc is not None and bc.is_linked:
            Lk(bc.links[0].from_socket, o.inputs["Color"])
        else:
            col = tuple(bc.default_value) if bc is not None else tuple(m.diffuse_color)
            o.inputs["Color"].default_value = col

sc = B.setup_raw_cycles()
aovs = [("tb_normal", "COLOR"), ("tb_pos", "COLOR"), ("tb_ao", "VALUE")] + ([("tb_albedo", "COLOR")] if a.albedo else [])
B.add_aovs(aovs)

for k, (name, az, el) in enumerate(core.parse_views(a.views)):
    crop = core.quad_layout(V, pivot, az, el, a.height_px, a.pad, a.fit)
    crop["name"] = name; crop["view_index"] = k; crop["supersample"] = a.ss
    crop["ao_distance_m"] = ao_dist; crop["ao_samples"] = a.ao_samples; crop["albedo"] = bool(a.albedo)
    crop["uv_of_pivot"] = core.uv_of(pivot, crop); crop["uv_of_origin"] = core.uv_of([0, 0, 0], crop)
    crop["blender_camera"] = B.camera_spec(crop, a.ss)
    for o in [o for o in bpy.data.objects if o.type == "CAMERA"]:
        bpy.data.objects.remove(o, do_unlink=True)
    B.make_camera(crop["blender_camera"])
    exr = os.path.abspath(os.path.join(a.work, f"{name}.exr"))
    B.render_to(exr)
    json.dump(crop, open(os.path.join(a.work, f"{name}.crop.json"), "w"), indent=1)
    print(f"BAKE {name}: az {az} el {el} → {crop['width_px']}×{crop['height_px']} px (×{a.ss}), "
          f"{crop['meters_per_px'] * 1000:.2f} mm/px, quad {crop['quad_width_m']:.4f} × {crop['quad_height_m']:.4f} m")

json.dump({"source": os.path.abspath(a.model), "scale": a.scale, "frame": a.frame, "frame_data": fr, "yaw_deg": a.yaw,
           "pivot_L": pivot.tolist(), "bbox_L": {"min": lo.tolist(), "max": hi.tolist()},
           "vertices": len(V), "triangles": tris, "materials": [m.name for m in ob.data.materials]},
          open(os.path.join(a.work, "model.json"), "w"), indent=1)
