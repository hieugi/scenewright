# impostor_labels.py — step 2 (optional): REGION LABELS for the impostor (shirt, pants, skin, hair...), so the page can
# generate colors in code per region. Labels each mesh face, then renders with EXACTLY the impostor_bake.py camera
# (read from <name>.crop.json). Written for scenewright-models, free to use. Blender 5.2 LTS, Cycles CPU.
#
#   blender -b --factory-startup --disable-autoexec -P impostor_labels.py -- work/ --source material [options]
#     --source material        id per material: default id = material slot index + 1; --map map.json sets ids by name
#                              {"Shirt": 1, "Skin": 3} (exact name first, then substring, case-insensitive)
#     --source attribute:NAME  id from an integer FACE attribute on the mesh (face groups prepared in Blender)
#     --source npy:labels.npy  per-face ids computed elsewhere (face order as in a previous run's labels_faces.npy)
#     --source classify --config cfg.json   single-piece scan: classify each face by hue and lightness of the texture
#                              under it + geometric rules in frame L, then neighbor vote and small-island merge. The texture
#                              is used only to ASSIGN LABELS, never for color. cfg layout: see impostor_labels_example.json
#                              and impostor_core.classify.
#     --names a,b              sets to render (default: every <name>.crop.json in work/)
#     --no-render              only label and print stats (fast rule tuning, no render)
#     --tex-max 1024           shrink textures to this side before color sampling (memory; a 4096² float costs ~256 MB)
# Model and load parameters (--scale, --frame, --yaw) come from work/model.json written by impostor_bake.py, so the mesh
# matches the bake vertex for vertex; pass --model / --scale / --frame / --yaw only to deliberately differ.
#
# Output in work/: labels_faces.npy (per-face id), labels.json (id → name legend, area share per region, source),
# <name>.labels.exr (Combined alpha = coverage, tb_label = id, 1 centered sample per subsample as in the bake).
# impostor_post.py takes the majority label per pixel and checks label coverage equals impostor coverage (0 px mismatch).
import bpy, sys, os, json, glob, argparse
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import impostor_bl as B
import impostor_core as core

ap = argparse.ArgumentParser(prog="impostor_labels.py")
ap.add_argument("work")
ap.add_argument("--source", required=True)
ap.add_argument("--map", default=None)
ap.add_argument("--config", default=None)
ap.add_argument("--names", default=None)
ap.add_argument("--no-render", action="store_true")
ap.add_argument("--tex-max", type=int, default=1024)
ap.add_argument("--model", default=None)
ap.add_argument("--scale", type=float, default=None)
ap.add_argument("--frame", default=None)
ap.add_argument("--yaw", type=float, default=None)
a = ap.parse_args(B.script_args())
mj = json.load(open(os.path.join(a.work, "model.json")))
ob, fr = B.load_model(a.model or mj["source"], a.frame if a.frame is not None else mj["frame"],
                      a.scale if a.scale is not None else mj["scale"], a.yaw if a.yaw is not None else mj["yaw_deg"])
me = ob.data
nf = len(me.polygons)

def pget(coll, attr, n, width=1, dtype=np.float64):
    arr = np.empty(n * width, dtype=dtype); coll.foreach_get(attr, arr)
    return arr.reshape(n, width) if width > 1 else arr

mat_idx = pget(me.polygons, "material_index", nf, dtype=np.int32)
area = pget(me.polygons, "area", nf)
mat_names = [m.name if m else "" for m in me.materials]
legend = {}
stats = {}

if a.source == "material":
    if a.map:
        mp = json.load(open(a.map))
        lut = []
        for nm in mat_names:
            hit = mp.get(nm)
            if hit is None:
                hit = next((v for k, v in mp.items() if k.lower() in nm.lower()), None)
            if hit is None:
                raise SystemExit(f"ERROR: material '{nm}' not in {a.map} (available: {mat_names})")
            lut.append(int(hit)); legend.setdefault(int(hit), nm)
        lut = np.array(lut + [0], np.int64)
    else:
        lut = np.arange(1, len(mat_names) + 2, dtype=np.int64); lut[-1] = 0
        legend = {k + 1: nm for k, nm in enumerate(mat_names)}
    mi = np.where((mat_idx >= 0) & (mat_idx < len(mat_names)), mat_idx, len(mat_names))
    lab = lut[mi]
elif a.source.startswith("attribute:"):
    an = a.source.split(":", 1)[1]
    at = me.attributes.get(an)
    if at is None or at.domain != "FACE":
        raise SystemExit(f"ERROR: no face attribute '{an}' (available: {[(x.name, x.domain) for x in me.attributes]})")
    lab = pget(at.data, "value", nf, dtype=np.int64)
    legend = {int(k): str(int(k)) for k in np.unique(lab) if k > 0}
elif a.source.startswith("npy:"):
    lab = np.load(a.source.split(":", 1)[1]).astype(np.int64)
    if len(lab) != nf:
        raise SystemExit(f"ERROR: {a.source} has {len(lab)} labels, mesh has {nf} faces")
    legend = {int(k): str(int(k)) for k in np.unique(lab) if k > 0}
elif a.source == "classify":
    if not a.config:
        raise SystemExit("ERROR: --source classify needs --config cfg.json")
    cfg = json.load(open(a.config))
    nv = len(me.vertices)
    V = core.B2L(pget(me.vertices, "co", nv, 3))
    cen = core.B2L(pget(me.polygons, "center", nf, 3)); nrm = core.B2L(pget(me.polygons, "normal", nf, 3))
    ls = pget(me.polygons, "loop_start", nf, dtype=np.int64); lt = pget(me.polygons, "loop_total", nf, dtype=np.int64)
    lv = pget(me.loops, "vertex_index", len(me.loops), dtype=np.int64)
    # color under the face: 7 points on the face's first triangle → median (less noise at seams and baked shadows)
    lin = np.full((nf, 3), 0.5)
    bary = np.array([[1/3, 1/3, 1/3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6], [.45, .45, .1], [.45, .1, .45], [.1, .45, .45]])
    for k, m in enumerate(me.materials):
        sel = mat_idx == k
        if not sel.any() or m is None:
            continue
        p = B.principled(m)
        bc = p.inputs["Base Color"] if p else None
        tex = B.find_upstream(bc) if bc is not None else None
        if tex is None or tex.image is None or not me.uv_layers:
            c = np.array(bc.default_value[:3] if bc is not None else m.diffuse_color[:3])
            lin[sel] = c
            continue
        uvname = None
        if tex.inputs["Vector"].is_linked and tex.inputs["Vector"].links[0].from_node.type == "UVMAP":
            uvname = tex.inputs["Vector"].links[0].from_node.uv_map or None
        uvl = me.uv_layers.get(uvname) if uvname else None
        uvl = uvl or me.uv_layers.active
        UV = pget(uvl.data, "uv", len(me.loops), 2)
        img = tex.image
        w, h = img.size
        if max(w, h) > a.tex_max:
            img = img.copy(); f = a.tex_max / max(w, h); img.scale(max(1, int(w * f)), max(1, int(h * f))); w, h = img.size
        px = np.empty(w * h * 4, dtype=np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)   # row 0 = BOTTOM
        f_idx = np.nonzero(sel)[0]
        tri = np.stack([UV[ls[f_idx]], UV[ls[f_idx] + 1], UV[ls[f_idx] + 2]], 1)                         # (n, 3, 2)
        uvs = np.einsum("kj,fjc->fkc", bary, tri)
        xs = np.clip(((uvs[..., 0] % 1.0) * w).astype(int), 0, w - 1); ys = np.clip(((uvs[..., 1] % 1.0) * h).astype(int), 0, h - 1)
        med = np.median(px[ys, xs, :3].astype(np.float64), axis=1)
        srgb_stored = (not img.is_float) and img.colorspace_settings.name in ("sRGB", "sRGB EOTF")
        lin[f_idx] = core.srgb2lin(med) if srgb_stored else med
    labc = core.lin2lab(np.clip(lin, 0, None))
    feats = {"L": labc[:, 0], "a": labc[:, 1], "b": labc[:, 2], "C": np.hypot(labc[:, 1], labc[:, 2]),
             "hue": np.degrees(np.arctan2(labc[:, 2], labc[:, 1])),
             "x": cen[:, 0], "y": cen[:, 1], "z": cen[:, 2], "nx": nrm[:, 0], "ny": nrm[:, 1], "nz": nrm[:, 2],
             "mat": mat_idx, "valid": area > 1e-12, "mat_names": mat_names}
    lab0, locked = core.classify(feats, cfg)
    n_ids = int(max(lab0.max(), max([int(r["id"]) for r in cfg.get("rules", [])] + [int(cfg.get("default", 1))]))) + 1
    adj = core.face_adjacency(V, ls, lt, lv, float(cfg.get("weld_m", 1e-4)))
    vt = cfg.get("vote", {})
    lab = core.vote(lab0, adj, area, locked, n_ids, int(vt.get("iters", 12)), float(vt.get("self_weight", 1.2)))
    lab, merged = core.merge_small(lab, adj, area, locked, n_ids, float(cfg.get("merge_small_m2", 4e-4)),
                                   int(cfg.get("merge_rounds", 3)))
    legend = {int(r["id"]): r.get("name", str(r["id"])) for r in cfg.get("rules", [])}
    legend.update({int(k): v for k, v in cfg.get("legend", {}).items()})
    tot = max(area[lab0 > 0].sum(), 1e-12)
    stats = {"adjacent_pairs": int(len(adj)), "merged_small_faces": merged,
             "changed_by_cleanup_pct": round(float(100 * area[lab != lab0].sum() / tot), 2),
             "before_cleanup_area_pct": {str(k): round(float(100 * area[lab0 == k].sum() / tot), 2) for k in np.unique(lab0) if k > 0}}
else:
    raise SystemExit(f"ERROR: invalid --source '{a.source}'")

lab = lab.astype(np.int64)
np.save(os.path.join(a.work, "labels_faces.npy"), lab)
tot = max(area[lab > 0].sum(), 1e-12)
share = {str(k): round(float(100 * area[lab == k].sum() / tot), 2) for k in np.unique(lab) if k > 0}
info = {"source": a.source, "faces": nf, "ids": {str(k): v for k, v in sorted(legend.items())}, "area_pct": share, **stats}
json.dump(info, open(os.path.join(a.work, "labels.json"), "w"), indent=1, ensure_ascii=False)
for k, v in share.items():
    print(f"LABEL {k} {legend.get(int(k), '?')}: {v} % of area")
if a.no_render:
    sys.exit(0)

# ---------------------------------------------------------------- render labels: face attribute → AOV, same camera as the bake
at = me.attributes.get("tb_label") or me.attributes.new("tb_label", "INT", "FACE")
at.data.foreach_set("value", lab.astype(np.int32))
me.materials.clear()
m = bpy.data.materials.new("tb_label"); nt = B.ensure_nodes(m)
out = B.output_node(nt)
for l in list(out.inputs["Surface"].links):
    nt.links.remove(l)
em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (1, 1, 1, 1)   # non-zero: see impostor_bake.py
nt.links.new(em.outputs[0], out.inputs["Surface"])
attr = nt.nodes.new("ShaderNodeAttribute"); attr.attribute_type = "GEOMETRY"; attr.attribute_name = "tb_label"
o = nt.nodes.new("ShaderNodeOutputAOV"); o.aov_name = "tb_label"; nt.links.new(attr.outputs["Fac"], o.inputs["Value"])
me.materials.append(m)
pi = np.zeros(nf, np.int32); me.polygons.foreach_set("material_index", pi); me.update()
B.setup_raw_cycles()
B.add_aovs([("tb_label", "VALUE")])
names = a.names.split(",") if a.names else sorted(os.path.basename(p)[:-10] for p in glob.glob(os.path.join(a.work, "*.crop.json")))
for name in names:
    crop = json.load(open(os.path.join(a.work, f"{name}.crop.json")))
    for c in [c for c in bpy.data.objects if c.type == "CAMERA"]:
        bpy.data.objects.remove(c, do_unlink=True)
    B.make_camera(crop["blender_camera"])
    B.render_to(os.path.abspath(os.path.join(a.work, f"{name}.labels.exr")))
    print(f"LABEL rendered {name}")
