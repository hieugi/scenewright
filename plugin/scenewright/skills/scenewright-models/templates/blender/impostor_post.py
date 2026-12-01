# impostor_post.py — step 3: turn the supersampled EXRs from impostor_bake.py (and impostor_labels.py) into 8-bit images
# for the page: downsample in linear space, dilate past the edge, pack channels. Written for scenewright-models, free to use.
# Runs with Blender's bundled Python (numpy + OpenImageIO; nothing to install), or inside Blender with -P ... -- <args>:
#   <blender>/<version>/python/bin/python3.x -I impostor_post.py work/ assets/ [options]
#     --names a,b          sets to process (default: every <name>.crop.json in work/)
#     --prefix person_     output file name prefix (default none)
#     --format webp|png    output format (default webp, lossless except albedo)
#     --dilate 6           px to dilate past the coverage edge (normal, AO, depth, albedo)
#     --label-dilate N     px to dilate labels (default = the set's pad, so GPU bakes can reach them)
#     --label-step 32      label pixel value = id × step (32 → up to 8 ids incl. background; 16 → 16 ids)
#     --albedo-quality 90  lossy WebP for albedo (0 = lossless)
#
# Output in assets/ (per set, same pixel grid, top row first, UV v up):
#   <p><name>_normal.*    RGB: R,G = view-space normal x,y (n·0.5 + 0.5); B = AO (1 = unoccluded). z = √(1−x²−y²)
#   <p><name>_depth.*     gray: (d − near)/(far − near), d along view_dir from the quad plane, positive = farther
#   <p><name>_coverage.*  gray: coverage (straight alpha). Separate so the page does NOT load the scanned color image just
#                         for the outline
#   <p><name>_label.*     gray: id × step (if <name>.labels.exr exists); sample with NearestFilter, no mipmaps
#   <p><name>_albedo.*    sRGB RGB (if baked with --albedo)
# and in work/: <name>.post.json (near/far, measurements, checks), <name>_preview.png (normal | AO | depth | labels |
# test relight from right and from left — the lit side must swap, otherwise the normal sign is wrong).
# OpenImageIO writes lossless WebP (exact levels). For smaller normals, recompress with cwebp/sharp near-lossless
# (≤ 2 levels error); do NOT use lossy WebP for normals (YUV 4:2:0 shifts them by tens of degrees).
import sys, os, json, glob, argparse
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import impostor_core as core

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser(prog="impostor_post.py")
ap.add_argument("work"); ap.add_argument("out")
ap.add_argument("--names", default=None)
ap.add_argument("--prefix", default="")
ap.add_argument("--format", choices=["webp", "png"], default="webp")
ap.add_argument("--dilate", type=int, default=6)
ap.add_argument("--label-dilate", type=int, default=None)
ap.add_argument("--label-step", type=int, default=32)
ap.add_argument("--albedo-quality", type=int, default=90)
a = ap.parse_args(argv)
os.makedirs(a.out, exist_ok=True)
names = a.names.split(",") if a.names else sorted(os.path.basename(p)[:-10] for p in glob.glob(os.path.join(a.work, "*.crop.json")))
if not names:
    raise SystemExit(f"ERROR: no <name>.crop.json in {a.work}")

def relight(n, ao, ldir):
    l = core.normalize(np.asarray(ldir, dtype=np.float64))
    return np.clip(n @ l, 0, None) * 0.85 + ao * (0.15 + 0.1 * n[..., 1])

for name in names:
    crop = json.load(open(os.path.join(a.work, f"{name}.crop.json")))
    ss, W, H = crop["supersample"], crop["width_px"], crop["height_px"]
    Lr = core.read_exr_layers(os.path.join(a.work, f"{name}.exr"))
    hit = Lr["Combined"][..., 3] > 0.5
    ds = core.Downsampler(hit, H, W, ss)
    valid, cov = ds.valid, ds.coverage

    # normals: Blender world → frame L → view space; average then normalize
    nL = core.B2L(Lr["tb_normal"][..., :3])
    n = ds.mean(core.world_to_view(nL, crop))
    n, back = core.face_camera(n)
    back &= valid
    # depth: world position → frame L → distance along view_dir from the quad plane (through the pivot)
    pL = core.B2L(Lr["tb_pos"][..., :3])
    dep_hi = (pL - np.asarray(crop["pivot_L"])) @ np.asarray(crop["view_dir_L"])
    depth = ds.mean(dep_hi[..., None])[..., 0]
    ao = core.masked_blur(np.clip(ds.mean(Lr["tb_ao"][..., :1])[..., 0], 0, 1), valid)
    if not valid.any():
        raise SystemExit(f"ERROR {name}: empty image (camera cannot see the object?)")
    near, far = core.depth_range(depth[valid])

    # do not renormalize the dilated part: means of unit vectors stay inside the unit disk; the shader rebuilds z = √(1 − x² − y²)
    nD, _ = core.dilate(n, valid, a.dilate, np.array([0.0, 0.0, 1.0]))
    aoD, _ = core.dilate(ao, valid, a.dilate, 1.0)
    dD, _ = core.dilate(depth, valid, a.dilate, far)
    ext = "." + a.format
    base = os.path.join(a.out, a.prefix + name)
    files = {"normal_ao": a.prefix + name + "_normal" + ext, "depth": a.prefix + name + "_depth" + ext,
             "coverage": a.prefix + name + "_coverage" + ext}
    core.save_image(base + "_normal" + ext, core.pack_normal_ao(nD, aoD))
    core.save_image(base + "_depth" + ext, core.encode_depth(dD, near, far))
    core.save_image(base + "_coverage" + ext, core.q8(cov))

    post = {"name": name, "depth_near_m": near, "depth_far_m": far, "dilate_px": a.dilate,
            "coverage_px": int(valid.sum()), "partial_px": int(((cov > 0) & (cov < 1)).sum()),
            "backfacing_normal_px_clamped": int(back.sum()), "ao_mean_on_body": float(ao[valid].mean()),
            "depth_step_m": (far - near) / 255}

    if "tb_albedo" in Lr:
        alb = core.lin2srgb(np.clip(ds.mean(np.clip(Lr["tb_albedo"][..., :3], 0, None)), 0, 1))
        albD, _ = core.dilate(alb, valid, a.dilate, alb[valid].mean(0))
        q = None if a.albedo_quality <= 0 else a.albedo_quality
        core.save_image(base + "_albedo" + ext, core.q8(albD), quality=q if a.format == "webp" else None)
        files["albedo"] = a.prefix + name + "_albedo" + ext

    lab_path = os.path.join(a.work, f"{name}.labels.exr")
    labD = None
    if os.path.exists(lab_path):
        LL = core.read_exr_layers(lab_path)
        lhit = LL["Combined"][..., 3] > 0.5
        n_ids = int(np.rint(LL["tb_label"][..., 0].max())) + 1
        lab = core.label_majority(LL["tb_label"][..., 0], lhit, H, W, ss, n_ids)
        mism = int(((lab > 0) != valid).sum())
        unlabeled = int((valid & (lab == 0)).sum())
        labD = core.dilate_labels(lab, a.label_dilate if a.label_dilate is not None else crop["pad_px"])
        core.save_image(base + "_label" + ext, core.encode_labels(labD, a.label_step))
        files["labels"] = a.prefix + name + "_label" + ext
        post.update({"label_step": a.label_step, "label_coverage_mismatch_px": mism, "label_zero_on_coverage_px": unlabeled,
                     "label_px": {str(k): int((lab == k).sum()) for k in range(1, n_ids)}})
        print(f"LABEL {name}: coverage mismatch {mism} px" + ("" if mism == 0 else "  ← label camera does not match bake camera?"))
    post["files"] = files
    json.dump(post, open(os.path.join(a.work, f"{name}.post.json"), "w"), indent=1)

    # preview: normal | AO | depth | labels | test relight from image right | from image left
    bg = np.full((H, W, 3), 0.25)
    A = cov[..., None]
    def over(rgb): return rgb * A + bg * (1 - A)
    panels = [over(nD * 0.5 + 0.5), over(np.repeat(aoD[..., None], 3, 2)),
              over(np.repeat(((dD - near) / (far - near))[..., None], 3, 2))]
    if labD is not None:
        pal = np.array([[0, 0, 0], [230, 180, 40], [40, 90, 220], [235, 90, 120], [120, 60, 20], [30, 220, 200],
                        [150, 40, 200], [250, 250, 250]] * 4, float) / 255
        panels.append(over(pal[np.minimum(labD, len(pal) - 1)]))
    for ldir in ([1, 0.4, 0.5], [-1, 0.4, 0.5]):
        panels.append(over(np.repeat(relight(nD, aoD, ldir)[..., None], 3, 2)))
    sep = np.ones((H, 4, 3))
    sheet = np.concatenate(sum([[p, sep] for p in panels], [])[:-1], 1)
    core.save_image(os.path.join(a.work, f"{name}_preview.png"), core.q8(sheet))
    print(f"POST {name}: {W}×{H}, depth {near}…{far} m (step {post['depth_step_m'] * 1000:.2f} mm), "
          f"coverage {post['coverage_px']} px, mean AO {post['ao_mean_on_body']:.3f}, back-facing normals clamped {post['backfacing_normal_px_clamped']} px")
