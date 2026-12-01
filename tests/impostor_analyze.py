# Measures the impostor set on the test model (tests/impostor_testmodel.py) against analytic values. Called from
# tests/blender-impostor.test.mjs with the Python bundled with Blender (numpy + OpenImageIO):
#   python3.13 -I -B tests/impostor_analyze.py <templates/blender> <work> <assets>
# Prints one JSON line of measurements; the Node test compares them with thresholds.
import sys, os, json
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import numpy as np
import impostor_core as c

work, assets = sys.argv[2], sys.argv[3]
J = json.load(open(os.path.join(assets, "impostor.json")))
out = {}

def img8(f):
    return np.rint(c.read_image(os.path.join(assets, f)) * 255).astype(int)

def crop_of(s):
    return {"quad_center_L": s["pivot"]["quad_center_L"], "right_L": s["view_basis_L"]["right"], "up_L": s["view_basis_L"]["up"],
            "view_dir_L": s["view_basis_L"]["view_dir"], "quad_width_m": s["quad_width_m"], "quad_height_m": s["quad_height_m"]}

def cheb_dist(mask, kmax):
    d = np.full(mask.shape, 999); d[mask] = 0; cur = mask.copy()
    for k in range(1, kmax + 2):
        nb = np.zeros_like(cur)
        for dy, dx in c.N8:
            nb |= c._shift(cur, dy, dx)
        d[nb & ~cur] = k; cur |= nb
    return d

def ring_violations(v, dist, kmax):
    """Pixels in dilation ring 1..kmax must lie within [min, max] (±1 level) of their neighbours nearer the edge, i.e. they were
    set to their mean, not left empty (black) or given the common fill value."""
    H, W = dist.shape
    bad = 0
    for yy, xx in zip(*np.nonzero((dist >= 1) & (dist <= kmax))):
        nb = [v[yy + dy, xx + dx] for dy, dx in c.N8
              if 0 <= yy + dy < H and 0 <= xx + dx < W and dist[yy + dy, xx + dx] < dist[yy, xx]]
        if not nb or (v[yy, xx] < np.min(nb, 0) - 1).any() or (v[yy, xx] > np.max(nb, 0) + 1).any():
            bad += 1
    return bad

for key, s in J["sets"].items():
    f = s["files"]; H, W = s["height_px"], s["width_px"]
    cov = c.read_image(os.path.join(assets, f["coverage"]))[..., 0]
    na = img8(f["normal_ao"]); dep8 = img8(f["depth"])[..., 0]
    n, ao = c.unpack_normal_ao(na.astype(np.uint8))
    near, far = s["depth"]["near_m"], s["depth"]["far_m"]
    dep = c.decode_depth(dep8, near, far)
    on = cov > 0
    full = cov >= 0.999
    k = s["bake"]["dilate_px"]
    dist = cheb_dist(on, k)
    r = {"size": [W, H], "coverage_px": int(on.sum()),
         "rg_outside_unit_disc_px": int((((na[..., 0] / 255 * 2 - 1) ** 2 + (na[..., 1] / 255 * 2 - 1) ** 2 > 1 + 4 / 255) & on).sum()),
         "normal_facing_camera_frac": float((n[..., 2][on] > 0.05).mean()),
         "ao_min": float(ao[on].min()), "ao_max": float(ao[on].max()),
         "ring_bad_normal_ao": ring_violations(na, dist, k), "ring_bad_depth": ring_violations(dep8[..., None], dist, k),
         "outside_not_fill_px": int(((dist > k) & ((na[..., 0] != 128) | (na[..., 1] != 128) | (na[..., 2] != 255) | (dep8 != 255))).sum()),
         "near_m": near, "far_m": far}
    if "albedo" in f:
        r["ring_bad_albedo"] = ring_violations(img8(f["albedo"])[..., :3], dist, k)
    if "labels" in f:
        lab = c.decode_labels(img8(f["labels"])[..., 0], J["labels"]["step"])
        r["label_zero_on_coverage_px"] = int((lab[on] == 0).sum())
        r["label_ids"] = sorted(int(x) for x in np.unique(lab[on]))
    crop = crop_of(s)
    P = c.texel_point(c.pixel_uv(H, W), np.zeros((H, W)), crop)       # points on the quad plane, frame L
    if key == "front":
        x, y = P[..., 0], P[..., 1]
        box = (np.abs(x) <= 0.2) & (y >= 0) & (y <= 0.3)
        rho2 = x ** 2 + (y - 0.42) ** 2
        disc = rho2 <= 0.12 ** 2
        hat = (np.abs(x) <= 0.04) & (y >= 0.54) & (y <= 0.58)
        ana = box | disc | hat
        mine = cov > 0.5
        r["iou_analytic"] = float((ana & mine).sum() / (ana | mine).sum())
        # summed coverage (no threshold) is an unbiased estimate of the silhouette area
        r["area_ratio"] = float(cov.sum() * s["meters_per_px"] ** 2 / (0.4 * 0.3 + np.pi * 0.12 ** 2 + 0.08 * 0.04))
        boxin = (np.abs(x) <= 0.19) & (y >= 0.01) & (y <= 0.29) & full
        r["box_nz_min"] = float(n[..., 2][boxin].min())
        r["box_depth_mean"] = float(dep[boxin].mean()); r["box_depth_maxerr"] = float(np.abs(dep[boxin] + 0.10).max())
        Pt = c.texel_point(c.pixel_uv(H, W), dep, crop)
        r["box_point_z_maxerr"] = float(np.abs(Pt[..., 2][boxin] - 0.10).max())
        sph = (rho2 <= (0.8 * 0.12) ** 2) & full
        na_ = np.dstack([x / 0.12, (y - 0.42) / 0.12, np.sqrt(np.clip(1 - rho2 / 0.12 ** 2, 0, 1))])
        ang = np.degrees(np.arccos(np.clip((n * na_).sum(-1), -1, 1)))[sph]
        r["sphere_normal_deg_mean"] = float(ang.mean()); r["sphere_normal_deg_max"] = float(ang.max())
        dz = -np.sqrt(np.clip(0.12 ** 2 - rho2, 0, None))
        r["sphere_depth_mae"] = float(np.abs(dep[sph] - dz[sph]).mean())
        r["sphere_center_depth"] = float(dep[sph][np.argmin(rho2[sph])])
        r["ao_open_box_mean"] = float(ao[boxin & (y < 0.15)].mean())
        if "labels" in f:
            hatin = (np.abs(x) <= 0.035) & (y >= 0.545) & (y <= 0.575) & full
            r["label_box_ok"] = float((lab[boxin] == 1).mean())
            r["label_head_ok"] = float((lab[sph] == 2).mean())
            r["label_hat_ok"] = float((lab[hatin] == 3).mean())
    out[key] = r

lm = os.path.join(work, "labels_material.npy"); lc = os.path.join(work, "labels_classify.npy")
if os.path.exists(lm) and os.path.exists(lc):
    a, b = np.load(lm), np.load(lc)
    out["classify_vs_material_faces_diff"] = int((a != b).sum())
    out["faces"] = int(len(a))
print(json.dumps(out))
