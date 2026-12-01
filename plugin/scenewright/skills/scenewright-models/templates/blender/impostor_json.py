# impostor_json.py — step 5: write impostor.json, the manifest the page reads to build the impostor quad: image sets per
# view, the 4 quad corners in the object frame, capture camera basis, channel conventions, region labels, shadow proxy.
# Written for scenewright-models, free to use. Standard library only: runs with any python3 (-I), no Blender needed.
#
#   python3 -I impostor_json.py work/ assets/ [options]
#     --main name         main set (default: the first set in bake --views order)
#     --names a,b         sets to include (default: every set with a <name>.post.json)
#     --asset "text"      one-line description of the object (include the model source, e.g. "seated person, user's scan")
#     --origin-note "..." where the origin O of frame L sits on the object (e.g. "ground below the front edge of the seat")
#     --out name.json     file name (default impostor.json, written to assets/)
# Reads work/model.json, <name>.crop.json, <name>.post.json, labels.json (if any), proxy.json (if any). Checks that every
# referenced image file exists in assets/.
import sys, os, json, glob, argparse, datetime

ap = argparse.ArgumentParser(prog="impostor_json.py")
ap.add_argument("work"); ap.add_argument("assets")
ap.add_argument("--main", default=None)
ap.add_argument("--names", default=None)
ap.add_argument("--asset", default="relightable impostor baked from a 3D model (scenewright-models)")
ap.add_argument("--origin-note", default="origin of frame L as defined at bake time (see work/model.json)")
ap.add_argument("--out", default="impostor.json")
a = ap.parse_args(sys.argv[1:])

def r(v, k=6):
    """Round for compactness (6 decimals = µm). meters_per_px keeps 9 digits: it is multiplied by hundreds of pixels, and
    rounding to 5 digits already shifted the quad edge by 0.08 px."""
    if isinstance(v, (list, tuple)): return [r(x, k) for x in v]
    if isinstance(v, dict): return {x: r(y, 9 if x == "meters_per_px" else k) for x, y in v.items()}
    return round(v, k) if isinstance(v, float) else v

def load(p, default=None):
    return json.load(open(p)) if os.path.exists(p) else default

mj = load(os.path.join(a.work, "model.json"))
if mj is None:
    raise SystemExit("ERROR: missing work/model.json (run impostor_bake.py first)")
if a.names:
    names = a.names.split(",")
else:
    names = [os.path.basename(p)[:-10] for p in glob.glob(os.path.join(a.work, "*.post.json"))]
    order = {n: load(os.path.join(a.work, f"{n}.crop.json"), {}).get("view_index", 99) for n in names}
    names.sort(key=lambda n: (order[n], n))
if not names:
    raise SystemExit("ERROR: no <name>.post.json yet (run impostor_post.py first)")
main = a.main or names[0]
labels = load(os.path.join(a.work, "labels.json"))
proxy = load(os.path.join(a.work, "proxy.json"))

sets, missing = {}, []
step = None
for n in names:
    c = load(os.path.join(a.work, f"{n}.crop.json")); p = load(os.path.join(a.work, f"{n}.post.json"))
    for f in p["files"].values():
        if not os.path.exists(os.path.join(a.assets, f)):
            missing.append(f)
    step = p.get("label_step", step)
    bake = {"supersample": f'{c["supersample"]}x{c["supersample"]} samples/px at sub-pixel centres',
            "pad_px": c["pad_px"], "dilate_px": p["dilate_px"], "ao_distance_m": c["ao_distance_m"],
            "ao_samples": c["ao_samples"], "partial_alpha_px": p["partial_px"],
            "backfacing_normals_clamped_px": p["backfacing_normal_px_clamped"], "ao_mean_on_body": p["ao_mean_on_body"]}
    if "label_coverage_mismatch_px" in p:
        bake["label_coverage_mismatch_px"] = p["label_coverage_mismatch_px"]
    sets[n] = r({
        "azimuth_deg": c["azimuth_deg"], "elevation_deg": c["elevation_deg"],
        "role": "main" if n == main else "spare",
        "files": p["files"],
        "width_px": c["width_px"], "height_px": c["height_px"], "meters_per_px": c["meters_per_px"],
        "quad_width_m": c["quad_width_m"], "quad_height_m": c["quad_height_m"],
        "pivot": {
            "quad_plane": "perpendicular to view_dir_L, passing through pivot_L",
            "pivot_L": c["pivot_L"],
            "quad_bottom_center_L": c["quad_bottom_center_L"], "quad_center_L": c["quad_center_L"],
            "quad_corners_L": c["quad_corners_L"],
            "uv_of_pivot": c["uv_of_pivot"], "uv_of_origin_O": c["uv_of_origin"],
        },
        "view_basis_L": {"right": c["right_L"], "up": c["up_L"], "view_dir": c["view_dir_L"],
                         "toward_camera": [-x for x in c["view_dir_L"]]},
        "depth": {"near_m": p["depth_near_m"], "far_m": p["depth_far_m"]},
        "bake": bake,
    })
if missing:
    raise SystemExit(f"ERROR: missing files in {a.assets}: {missing}")

ext = os.path.splitext(sets[main]["files"]["normal_ao"])[1].lstrip(".").upper()
J = {
    "asset": a.asset, "version": 2, "created": datetime.date.today().isoformat(), "units": "metres",
    "generator": "scenewright-models templates/blender/impostor_*.py",
    "local_frame_L": {
        "axes": "+Y up, +Z = the object's front (facing direction), +X = the object's LEFT; right-handed, same as glTF / Three.js",
        "origin_O": a.origin_note,
        "bbox_L": r(mj["bbox_L"]),
        "same_frame_as": [proxy["file"]] if proxy else [],
        "scene_placement": "group.position = world position of O; pick a set, then group.rotation.y = atan2(cam.x - O.x, cam.z - O.z) - radians(set.azimuth_deg), so the scene camera sees the object from the baked direction. Quad, depth and normals are all in L, so the group's matrixWorld carries them to world space.",
    },
    "view_convention": "azimuth about +Y: 0 = camera on the object's front (+Z), 90 = on its left (+X), 180 = behind; elevation > 0 = camera above, looking down. Image right = view_basis_L.right.",
    "choosing_a_set": "for each set, its to-camera direction in world = mat3(group.matrixWorld) * view_basis_L.toward_camera; use the set whose direction is closest (largest dot product) to normalize(cameraPosition - quadCenterWorld). The image is only exact from its own direction (about ±10 degrees is usually fine).",
    "main_set": main,
    "normal_space": {
        "space": "view space of each set (orthographic bake camera): x = image right, y = image up, z = toward the camera (OpenGL / Three.js view-space convention)",
        "encoding": "normal_ao.R = n.x*0.5+0.5, normal_ao.G = n.y*0.5+0.5 (linear data, no sRGB); n.z = sqrt(max(0, 1 - x^2 - y^2)) (always >= 0: visible surfaces face the camera)",
        "to_world": "n_L = n.x*view_basis_L.right + n.y*view_basis_L.up + n.z*view_basis_L.toward_camera; n_world = normalize(mat3(group.matrixWorld) * n_L)",
        "source": "smooth shading normals of the mesh (no normal-map detail)",
    },
    "depth": {
        "encoding": "depth.R (linear, 8-bit, greyscale; R=G=B): d = near_m + v*(far_m - near_m)",
        "meaning": "signed distance along view_dir from the quad plane (which passes through pivot_L); positive = farther from the camera. Point of a texel: P_L = quad point(uv) + d * view_dir_L",
        "precision": "per set: (far_m - near_m) / 255 per step; good for light falloff and contact shading, not for exact gl_FragDepth",
    },
    "packing": {
        "normal_ao": f"RGB {ext} lossless: R,G = view-space normal x,y; B = ambient occlusion (1 = open), self-occlusion only, linear. NoColorSpace.",
        "depth": f"greyscale {ext} lossless (R=G=B): linear depth, see depth. NoColorSpace.",
        "coverage": f"greyscale {ext} lossless (R=G=B): coverage = straight alpha of the cut-out. NoColorSpace. Kept separate from colour, so a page that generates colour in code never downloads a scanned albedo. alphaTest about 0.35-0.5, or alphaToCoverage with MSAA.",
        "albedo": "only if baked with --albedo: RGB unlit base colour, sRGB (SRGBColorSpace); alpha is NOT in this file, read coverage.",
        "dilation": "every channel is dilated beyond the coverage edge (bake.dilate_px), so bilinear filtering and mipmaps never pull in empty texels; labels are dilated by pad_px.",
        "uv": "u to the right, v up from the bottom row (Three.js default flipY = true); all files of a set share one pixel grid",
        "three_js": "TextureLoader for all; premultiplyAlpha = false; mipmaps on for normal_ao/depth/coverage/albedo; labels use NearestFilter, no mipmaps.",
        "legacy": "version 1 manifests (desert-island) had no files.coverage and kept alpha in albedo_alpha.a; a page can read coverage from files.coverage if present, else from albedo_alpha.a",
    },
    "sets": sets,
}
if labels:
    J["labels"] = {
        "step": step,
        "encoding": f"greyscale lossless, same pixel grid as the set; value = id*{step} -> id = round(v*255/{step}) for a normalized sample v. Sample with NearestFilter, no mipmaps, NoColorSpace.",
        "ids": {"0": "background", **labels["ids"]},
        "area_pct": labels.get("area_pct", {}),
        "method": f"per-face labels (source: {labels['source']}), rendered with the exact bake camera of each set, majority per pixel, dilated beyond the coverage edge. Region labels only; no colour from the model's textures.",
        "coverage_check": {n: sets[n]["bake"].get("label_coverage_mismatch_px") for n in names if "labels" in sets[n]["files"]},
    }
if proxy:
    J["proxy"] = {"file": proxy["file"], "triangles": proxy["triangles"], "frame": "L (origin O)",
                  "use": "invisible shadow caster: mesh.material = new MeshBasicMaterial({ colorWrite: false, depthWrite: false }), castShadow = true; no UV, no material"}
out = os.path.join(a.assets, a.out)
json.dump(J, open(out, "w"), indent=2, ensure_ascii=False)
print(f"JSON {out}: {len(sets)} sets, main = {main}" + (", with labels" if labels else "") + (", with proxy" if proxy else ""))
