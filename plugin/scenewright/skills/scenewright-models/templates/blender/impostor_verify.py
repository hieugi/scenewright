# impostor_verify.py — step 6: check that impostor.json matches the delivered image files. Projects every mesh vertex
# (frame L) onto the quad per the JSON, reads coverage, depth, labels from the files in assets/. Written for scenewright-models,
# free to use. Blender 5.2 LTS.
#
#   blender -b --factory-startup --disable-autoexec -P impostor_verify.py -- work/ assets/impostor.json [out.json]
# Pass when (per set):
#   vertices_on_coverage_pct ≈ 100      every vertex lands on (or within 1 px of) a pixel with coverage > 0 (quad placed and sized right)
#   bbox_px_diff ≤ 1                     coverage bbox matches the projected-vertex bbox
#   vertices_in_front_pct ≈ 0            no vertex lies in front of the stored surface (vs. nearest depth in 3×3 px)
#   label_zero_on_coverage_px = 0        every covered pixel has a label (read back from the delivered label file)
# Model and load parameters come from work/model.json.
import bpy, sys, os, json
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import impostor_bl as B
import impostor_core as core

args = B.script_args()
work, mjson = args[0], args[1]
outj = args[2] if len(args) > 2 else os.path.join(work, "verify.json")
mj = json.load(open(os.path.join(work, "model.json")))
J = json.load(open(mjson)); assets = os.path.dirname(os.path.abspath(mjson))
ob, _ = B.load_model(mj["source"], mj["frame"], mj["scale"], mj["yaw_deg"])
PL = B.verts_L(ob)
res = {}
for key, s in J["sets"].items():
    f = s["files"]
    cov = core.read_image(os.path.join(assets, f["coverage"]))[..., 0] if "coverage" in f else \
        core.read_image(os.path.join(assets, f["albedo_alpha"]))[..., 3]
    D = core.read_image(os.path.join(assets, f["depth"]))[..., 0]
    H, W = cov.shape
    crop = {"quad_center_L": s["pivot"]["quad_center_L"], "right_L": s["view_basis_L"]["right"],
            "up_L": s["view_basis_L"]["up"], "view_dir_L": s["view_basis_L"]["view_dir"],
            "quad_width_m": s["quad_width_m"], "quad_height_m": s["quad_height_m"]}
    q = PL - np.array(crop["quad_center_L"])
    uu = q @ np.array(crop["right_L"]) / crop["quad_width_m"] + 0.5
    vv = q @ np.array(crop["up_L"]) / crop["quad_height_m"] + 0.5
    px = np.clip(np.floor(uu * W).astype(int), 0, W - 1); py = np.clip(np.floor((1 - vv) * H).astype(int), 0, H - 1)
    # vertices right on the outline or at depth steps land in the next pixel: check a 1 px (3×3) neighborhood
    shifts = [(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1)]
    cov_nb = np.max([core._shift(cov, dy, dx) for dy, dx in shifts], 0)
    on_strict = cov[py, px] > 0
    on = cov_nb[py, px] > 0
    ys, xs = np.nonzero(cov > 0)
    bb_cov = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
    bb_prj = [int(px.min()), int(py.min()), int(px.max()), int(py.max())]
    dep = (PL - np.array(s["pivot"]["pivot_L"])) @ np.array(crop["view_dir_L"])
    near, far = s["depth"]["near_m"], s["depth"]["far_m"]
    Dm = near + D * (far - near)
    full_px = cov > 0.99
    big = far + 1.0
    dmin = np.min([core._shift(np.where(full_px, Dm, big), dy, dx) + (core._shift(full_px.astype(float), dy, dx) == 0) * big
                   for dy, dx in shifts], 0)
    full = full_px[py, px]
    tol = max(3 * (far - near) / 255, 2 * s["meters_per_px"])
    r = {"vertices_on_coverage_pct": round(float(100 * on.mean()), 3),
         "vertices_on_coverage_strict_pct": round(float(100 * on_strict.mean()), 3),
         "bbox_coverage_px": bb_cov, "bbox_projected_px": bb_prj,
         "bbox_px_diff": int(np.max(np.abs(np.array(bb_cov) - np.array(bb_prj)))),
         "vertices_in_front_pct": round(float(100 * (dep[full] < dmin[py, px][full] - tol).mean()), 3) if full.any() else None,
         "vertices_on_stored_surface_pct": round(float(100 * (np.abs(dep[full] - Dm[py, px][full]) < tol).mean()), 2) if full.any() else None,
         "depth_tolerance_m": round(tol, 5)}
    if "labels" in f:
        step = int(J.get("labels", {}).get("step", 32))
        lab = core.decode_labels(core.read_image(os.path.join(assets, f["labels"]))[..., 0], step)
        # labels are dilated past the edge (intended), so count only COVERED pixels with label 0
        r["label_zero_on_coverage_px"] = int((lab[cov > 0] == 0).sum())
    res[key] = r
    print("VERIFY", key, json.dumps(r))
json.dump(res, open(outj, "w"), indent=1)
