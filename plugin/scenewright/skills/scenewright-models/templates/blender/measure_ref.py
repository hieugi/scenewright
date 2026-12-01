# measure_ref.py — measure the silhouette in a reference image as numbers (meters), so the build follows measurements
# rather than eyeballing. Written for scenewright-models, free to use. Tested with Blender 5.2 LTS.
#
#   blender -b --factory-startup --disable-autoexec -P measure_ref.py -- img.png --height 0.305 [--rows 32] [--tol 0.12]
#                                                                               [--width 0.32] [--cols 24] [--json out.json]
#   --height / --width   real size of the silhouette bbox in the image (either one; straight-on, near-orthographic view)
#   --rows N             number of horizontal slices (over height): each prints z, left edge, right edge, width, center —
#                        use as the lathe() profile (radius = width / 2) or to place details at the right height
#   --cols N             number of vertical slices (over width): each prints x, bottom, top of the solid part — for
#                        spouts, handles, roofs
#
# A slice with several segments (e.g. body + spout at the same height) prints each segment, to separate the body from
# protrusions. Coordinates: z from the silhouette bottom, x from the bbox center (negative = image left).

import bpy, sys, os, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from refmask import load_rgba, mask_of

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    print("usage: blender -b -P measure_ref.py -- img.png --height 0.305 [--rows 32] [--cols 24]"); sys.exit(2)
def opt(name, default=None, cast=float):
    if name in argv: return cast(argv[argv.index(name) + 1])
    return default

m = mask_of(load_rgba(os.path.abspath(argv[0])), opt("--tol", 0.12))   # row 0 = image bottom (bpy reads bottom-up)
ys, xs = np.nonzero(m)
if len(xs) == 0:
    print("ERROR: could not extract a silhouette (background not uniform? adjust --tol)"); sys.exit(3)
y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
hpx, wpx = y1 - y0 + 1, x1 - x0 + 1
if opt("--height"): mpp = opt("--height") / hpx
elif opt("--width"): mpp = opt("--width") / wpx
else: print("need --height or --width (m)"); sys.exit(2)
cx = (x0 + x1) / 2

def runs(line):
    """runs of consecutive True → [(start, end)]"""
    d = np.diff(np.concatenate([[0], line.astype(int), [0]]))
    return list(zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0] - 1))

out = {"image": argv[0], "m_per_px": mpp, "bbox_m": {"width": round(wpx * mpp, 4), "height": round(hpx * mpp, 4)},
       "aspect_h_over_w": round(hpx / wpx, 3), "rows": [], "cols": []}
print(f"bbox: width {wpx*mpp:.4f} m × height {hpx*mpp:.4f} m (h/w {hpx/wpx:.3f}), {mpp*1000:.3f} mm/px")
nr = int(opt("--rows", 32))
print("\nz (m)    segments: left → right (m), width (m)")
for i in range(nr + 1):
    y = int(round(y0 + i * (hpx - 1) / nr))
    segs = [(round((a - cx) * mpp, 4), round((b - cx) * mpp, 4), round((b - a + 1) * mpp, 4)) for a, b in runs(m[y, x0:x1 + 1]) for a, b in [(a + x0, b + x0)]]
    z = round((y - y0) * mpp, 4)
    out["rows"].append({"z": z, "segments": segs})
    print(f"{z:7.4f}  " + "  |  ".join(f"{l:+.4f} → {r:+.4f} ({w:.4f})" for l, r, w in segs))
nc = int(opt("--cols", 0))
if nc:
    print("\nx (m)    segments: bottom → top (m)")
    for i in range(nc + 1):
        x = int(round(x0 + i * (wpx - 1) / nc))
        segs = [(round(a * mpp, 4), round(b * mpp, 4)) for a, b in runs(m[y0:y1 + 1, x])]   # runs already offset from y0
        xm = round((x - cx) * mpp, 4)
        out["cols"].append({"x": xm, "segments": segs})
        print(f"{xm:+7.4f}  " + "  |  ".join(f"{a:.4f} → {b:.4f}" for a, b in segs))
if opt("--json", None, str):
    json.dump(out, open(opt("--json", None, str), "w"), indent=1)
