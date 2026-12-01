# impostor_core.py — pure math (numpy) shared by the scenewright-models relightable-impostor scripts: coordinate frames, view
# angles, quad layout, supersampled downsampling, edge dilation, channel packing, region labels.
# Written for scenewright-models (no third-party code copied); free to use.
#
# No bpy import: runs both inside Blender (-P) and in Blender's bundled Python (numpy + OpenImageIO):
#   <blender>/<version>/python/bin/python3.x -I ...
# OpenImageIO is only needed by the image read/write functions (imported lazily, inside them).
#
# CONVENTIONS (match glTF / Three.js; used by every impostor file):
# - Object frame L: meters, +Y up, +Z is the object's front (the way it "faces"), +X is the object's LEFT; right-handed.
#   Blender meshes (Z-up) store L as b = (L.x, -L.z, L.y), the same axis swap the glTF exporter undoes.
# - View angles: azimuth around +Y, 0° = camera on the +Z side (sees the front), 90° = +X side (object's left),
#   180° = behind. Positive elevation = camera above, looking down.
# - View space of one image set: x = image right, y = image up, z = TOWARD the camera (OpenGL / Three.js style).
# - Quad UV: u to the right, v up from the bottom row (Three.js default flipY). Images are written top row first.
# - Depth: signed distance along view_dir from the quad plane (through the pivot point), positive = farther from camera.
#   3D point of a texel: P_L = point on quad(uv) + d * view_dir.
import math
import numpy as np

# ------------------------------------------------------------------ coordinate frames
def L2B(v):
    """Frame L (Y-up) → Blender coordinates (Z-up). Takes (..., 3)."""
    v = np.asarray(v, dtype=np.float64)
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)

def B2L(v):
    """Blender coordinates (Z-up) → frame L (Y-up). Takes (..., 3)."""
    v = np.asarray(v, dtype=np.float64)
    return np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)

def view_basis(azimuth_deg, elevation_deg):
    """Orthonormal basis of the capture camera in frame L: (right, up, view_dir). view_dir = direction the camera LOOKS.
    up is the derivative of the camera direction w.r.t. elevation, so it does not degenerate even looking straight down (90°)."""
    az, el = math.radians(azimuth_deg), math.radians(elevation_deg)
    to_cam = np.array([math.cos(el) * math.sin(az), math.sin(el), math.cos(el) * math.cos(az)])
    d = -to_cam
    u = np.array([-math.sin(el) * math.sin(az), math.cos(el), -math.sin(el) * math.cos(az)])
    r = np.cross(d, u)
    return r, u, d

def parse_views(spec):
    """'az:el[:name],az:el[:name]' → [(name, az, el)]. Default name 'a<az>_e<el>'."""
    out = []
    for part in [p for p in spec.split(",") if p.strip()]:
        f = part.strip().split(":")
        if len(f) < 2:
            raise ValueError(f"view '{part}': expected az:el[:name]")
        az, el = float(f[0]), float(f[1])
        name = f[2] if len(f) > 2 and f[2] else f"a{f[0]}_e{f[1]}"
        out.append((name, az, el))
    return out

def _round_up4(n):
    return int(n + (-n) % 4)

def quad_layout(V_L, pivot, azimuth_deg, elevation_deg, size_px, pad_px, fit="height"):
    """Lay out the quad for one view from the mesh vertices (frame L).
    fit='height': image height = size_px; fit='long': the silhouette's long side = size_px. The other side is rounded
    up to a multiple of 4 (slack split evenly). The silhouette sits exactly pad_px from the edge on the fitted axis,
    >= pad_px on the other. Returns a plain-number dict (lists), ready to write to <name>.crop.json."""
    V_L = np.asarray(V_L, dtype=np.float64); pivot = np.asarray(pivot, dtype=np.float64)
    r, u, d = view_basis(azimuth_deg, elevation_deg)
    q = V_L - pivot
    pr, pu, pd = q @ r, q @ u, q @ d
    span_r = max(float(pr.max() - pr.min()), 1e-6); span_u = max(float(pu.max() - pu.min()), 1e-6)
    N = int(size_px)
    if N <= 2 * pad_px + 2:
        raise ValueError("size_px too small for pad_px")
    if fit == "long" and span_r > span_u:
        mpp = span_r / (N - 2 * pad_px)
        W = N; H = _round_up4(math.ceil(span_u / mpp) + 2 * pad_px)
    else:
        mpp = span_u / (N - 2 * pad_px)
        H = N; W = _round_up4(math.ceil(span_r / mpp) + 2 * pad_px)
    Ww, Hw = W * mpp, H * mpp
    cr = (pr.max() + pr.min()) / 2; cu = (pu.max() + pu.min()) / 2
    C = pivot + r * cr + u * cu
    corners = {
        "bottom_left": C - r * Ww / 2 - u * Hw / 2, "bottom_right": C + r * Ww / 2 - u * Hw / 2,
        "top_right": C + r * Ww / 2 + u * Hw / 2, "top_left": C - r * Ww / 2 + u * Hw / 2,
    }
    return {
        "azimuth_deg": float(azimuth_deg), "elevation_deg": float(elevation_deg),
        "width_px": int(W), "height_px": int(H), "pad_px": int(pad_px), "fit": fit,
        "meters_per_px": float(mpp), "quad_width_m": float(Ww), "quad_height_m": float(Hw),
        "pivot_L": pivot.tolist(), "quad_center_L": C.tolist(), "quad_bottom_center_L": (C - u * Hw / 2).tolist(),
        "quad_corners_L": {k: v.tolist() for k, v in corners.items()},
        "right_L": r.tolist(), "up_L": u.tolist(), "view_dir_L": d.tolist(),
        "depth_extent_from_quad_plane_m": [float(pd.min()), float(pd.max())],
    }

def uv_of(p, crop):
    """UV (u right, v up) of point p (frame L) projected along view_dir onto the crop's quad."""
    q = np.asarray(p, dtype=np.float64) - np.asarray(crop["quad_center_L"])
    return [float(q @ np.asarray(crop["right_L"]) / crop["quad_width_m"] + 0.5),
            float(q @ np.asarray(crop["up_L"]) / crop["quad_height_m"] + 0.5)]

def texel_point(uv, depth, crop):
    """Inverse: 3D point (frame L) of the texel at uv with decoded depth."""
    uv = np.asarray(uv, dtype=np.float64)
    C = np.asarray(crop["quad_center_L"]); r = np.asarray(crop["right_L"]); u = np.asarray(crop["up_L"])
    d = np.asarray(crop["view_dir_L"])
    return (C + r * ((uv[..., 0:1] - 0.5) * crop["quad_width_m"]) + u * ((uv[..., 1:2] - 0.5) * crop["quad_height_m"])
            + d * np.asarray(depth)[..., None])

def pixel_uv(H, W):
    """UV at each pixel center, (H, W, 2), row 0 = top of the image."""
    y, x = np.mgrid[0:H, 0:W]
    return np.stack([(x + 0.5) / W, 1.0 - (y + 0.5) / H], -1)

# ------------------------------------------------------------------ color
def srgb2lin(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)

def lin2srgb(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0), 1 / 2.4) - 0.055)

def lin2lab(c):
    """Linear RGB (Rec.709, D65) → CIELAB. (N, 3)."""
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = np.asarray(c, dtype=np.float64) @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)

# ------------------------------------------------------------------ supersampled downsampling
def blocks(x, H, W, ss):
    """(H*ss, W*ss, c) → (H, W, ss*ss, c): the subsamples of each output pixel."""
    x = np.asarray(x)
    if x.ndim == 2:
        x = x[..., None]
    c = x.shape[2]
    return x.reshape(H, ss, W, ss, c).transpose(0, 2, 1, 3, 4).reshape(H, W, ss * ss, c)

class Downsampler:
    """Coverage-weighted mean: each output pixel uses only the subsamples that hit the object."""
    def __init__(self, hit_hi, H, W, ss):
        self.H, self.W, self.ss = H, W, ss
        self.w = blocks(np.asarray(hit_hi, dtype=np.float64), H, W, ss)      # (H, W, n, 1)
        self.wsum = self.w.sum(2)                                              # (H, W, 1)
        self.coverage = self.w.mean(2)[..., 0]
        self.valid = self.wsum[..., 0] > 0

    def mean(self, x):
        return (blocks(np.asarray(x, dtype=np.float64), self.H, self.W, self.ss) * self.w).sum(2) / np.maximum(self.wsum, 1e-12)

def _shift(x, dy, dx):
    """Shift an image (dy down, dx right); exposed area is 0 — no wrap-around like np.roll."""
    out = np.zeros_like(x)
    H, W = x.shape[:2]
    ys, yd = (slice(0, H - dy), slice(dy, H)) if dy >= 0 else (slice(-dy, H), slice(0, H + dy))
    xs, xd = (slice(0, W - dx), slice(dx, W)) if dx >= 0 else (slice(-dx, W), slice(0, W + dx))
    out[yd, xd] = x[ys, xs]
    return out

N8 = [(dy, dx) for dy in (-1, 0, 1) for dx in (-1, 0, 1) if (dy, dx) != (0, 0)]

def dilate(x, mask, iters, fill):
    """Dilate values outward past the mask edge: each round, an empty pixel with filled 8-neighbors takes their mean.
    After iters rounds the rest gets fill. Returns (new_x, dilated_mask).
    Why: mipmaps and bilinear filtering read texels under alpha = 0 too; leaving them empty (black) gives a dark halo."""
    x = np.array(x, dtype=np.float64, copy=True)
    squeeze = x.ndim == 2
    if squeeze:
        x = x[..., None]
    m = np.array(mask, dtype=bool, copy=True)
    for _ in range(int(iters)):
        acc = np.zeros_like(x); cnt = np.zeros(m.shape)
        mf = m.astype(np.float64)
        for dy, dx in N8:
            sm = _shift(mf, dy, dx)
            acc += _shift(x * mf[..., None], dy, dx); cnt += sm
        new = (~m) & (cnt > 0)
        if not new.any():
            break
        x[new] = acc[new] / cnt[new][:, None]
        m = m | new
    x[~m] = fill
    return (x[..., 0] if squeeze else x), m

def dilate_labels(lb, iters):
    """Dilate integer labels (0 = background) outward by iters px; each pixel takes the first labeled neighbor's label (no mixing)."""
    lb = np.array(lb, copy=True)
    for _ in range(int(iters)):
        empty = lb == 0
        if not empty.any():
            break
        best = np.zeros_like(lb)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            s = _shift(lb, dy, dx)
            best = np.where((best == 0) & (s > 0), s, best)
        lb = np.where(empty, best, lb)
    return lb

def masked_blur(x, mask):
    """3×3 Gaussian restricted to the mask (AO with 1 sample per subpixel is still speckled)."""
    k = [(0, 0, 4), (1, 0, 2), (-1, 0, 2), (0, 1, 2), (0, -1, 2), (1, 1, 1), (1, -1, 1), (-1, 1, 1), (-1, -1, 1)]
    mf = mask.astype(np.float64)
    acc = np.zeros_like(x, dtype=np.float64); cnt = np.zeros_like(x, dtype=np.float64)
    for dy, dx, wt in k:
        acc += _shift(x * mf, dy, dx) * wt; cnt += _shift(mf, dy, dx) * wt
    return np.where(mask, acc / np.maximum(cnt, 1e-12), x)

# ------------------------------------------------------------------ normals, depth, labels: 8-bit encoding
def world_to_view(n_L, crop):
    """Frame-L vector → view space of the image set (x right, y up, z toward camera)."""
    r = np.asarray(crop["right_L"]); u = np.asarray(crop["up_L"]); d = np.asarray(crop["view_dir_L"])
    return np.stack([n_L @ r, n_L @ u, -(n_L @ d)], -1)

def normalize(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

def face_camera(n):
    """Normalize, count, and clamp back-facing normals (z < 0, from smooth-normal interpolation at the rim) to z >= 0."""
    n = normalize(n)
    back = n[..., 2] < 0
    n = n.copy(); n[..., 2] = np.maximum(n[..., 2], 0)
    return normalize(n), back

def q8(x):
    return np.clip(np.round(np.asarray(x, dtype=np.float64) * 255), 0, 255).astype(np.uint8)

def pack_normal_ao(n, ao):
    """(H,W,3) view-space normal + (H,W) AO → 8-bit RGB: R,G = n.xy*0.5+0.5, B = AO (1 = unoccluded)."""
    return np.dstack([q8(n[..., 0] * 0.5 + 0.5), q8(n[..., 1] * 0.5 + 0.5), q8(ao)])

def unpack_normal_ao(rgb):
    """Inverse of pack_normal_ao, as the page shader does: z = sqrt(max(0, 1 - x² - y²)). Returns (n, ao)."""
    raw = np.asarray(rgb)
    c = raw.astype(np.float64) / 255.0 if np.issubdtype(raw.dtype, np.integer) else raw.astype(np.float64)
    x, y = c[..., 0] * 2 - 1, c[..., 1] * 2 - 1
    n = np.stack([x, y, np.sqrt(np.clip(1 - x * x - y * y, 0, 1))], -1)
    return normalize(n), c[..., 2]

def depth_range(depths, margin_frac=0.02, step=0.001):
    """near/far for 8-bit depth: measured extent ± margin, rounded outward to step (m)."""
    lo, hi = float(np.min(depths)), float(np.max(depths))
    m = max((hi - lo) * margin_frac, step)
    near = math.floor((lo - m) / step) * step; far = math.ceil((hi + m) / step) * step
    return round(near, 6), round(far, 6)

def encode_depth(depth, near, far):
    return q8((np.asarray(depth) - near) / (far - near))

def decode_depth(v8, near, far):
    v = np.asarray(v8, dtype=np.float64)
    return near + (v / 255.0) * (far - near)

def label_majority(lab_hi, hit_hi, H, W, ss, n_ids):
    """Label held by the most subsamples in each pixel (only hits count). 0 = no subsample hit."""
    lab = np.rint(np.asarray(lab_hi)).astype(np.int64)
    lab[~np.asarray(hit_hi, dtype=bool)] = 0
    blk = blocks(lab, H, W, ss)[..., 0]
    cnt = np.stack([(blk == k).sum(2) for k in range(1, n_ids)], 2) if n_ids > 1 else np.zeros((H, W, 0))
    if cnt.shape[2] == 0:
        return np.zeros((H, W), np.int64)
    return np.where(cnt.max(2) > 0, cnt.argmax(2) + 1, 0)

def encode_labels(ids, step=32):
    ids = np.asarray(ids)
    if ids.max(initial=0) * step > 255:
        raise ValueError(f"max id {int(ids.max())} × step {step} exceeds 255: lower the step (16 → 16 ids)")
    return (ids * step).astype(np.uint8)

def decode_labels(v8, step=32):
    """Byte 0..255 → id = round(v / step). A shader reading normalized t uses id = round(t * 255 / step)."""
    v = np.asarray(v8)
    v = v.astype(np.float64) if np.issubdtype(v.dtype, np.integer) else np.asarray(v, dtype=np.float64) * 255.0
    return np.rint(v / step).astype(np.int64)

# ------------------------------------------------------------------ per-face region labels (classify, vote, merge)
def face_adjacency(V, loop_start, loop_total, loop_vert, weld=1e-4):
    """Pairs of faces sharing an edge, after welding coincident vertices (scans split vertices at UV seams). n-gons OK.
    V: (nv, 3); loop_start, loop_total: (nf,); loop_vert: (nl,) vertex index per corner. Returns (npairs, 2)."""
    V = np.asarray(V, dtype=np.float64)
    key = np.round(V / weld).astype(np.int64)
    _, wid = np.unique(key, axis=0, return_inverse=True); wid = wid.ravel()
    ls = np.asarray(loop_start); lt = np.asarray(loop_total); lv = np.asarray(loop_vert)
    face_of_loop = np.repeat(np.arange(len(ls)), lt)
    k = np.arange(len(lv))
    nxt = ls[face_of_loop] + (k - ls[face_of_loop] + 1) % lt[face_of_loop]
    a, b = wid[lv], wid[lv[nxt]]
    e = np.stack([np.minimum(a, b), np.maximum(a, b)], 1)
    keep = e[:, 0] != e[:, 1]
    e, f = e[keep], face_of_loop[keep]
    order = np.lexsort((f, e[:, 1], e[:, 0])); e, f = e[order], f[order]
    same = np.all(e[1:] == e[:-1], axis=1) & (f[1:] != f[:-1])
    return np.stack([f[:-1][same], f[1:][same]], 1)

def _range_ok(v, lim):
    lo, hi = (lim + [None, None])[:2] if isinstance(lim, list) else (lim, None)
    ok = np.ones(v.shape, bool)
    if lo is not None: ok &= v >= lo
    if hi is not None: ok &= v < hi
    return ok

def classify(features, cfg):
    """Label each face by the rules in cfg (read from JSON, no eval). Later rules override earlier ones.
    features: dict name → array (nf,): L, a, b, C, hue (color under the face, for CLASSIFYING only), x, y, z (face
              center, frame L, m), nx, ny, nz (face normal), mat (material index), valid (non-degenerate); mat_names: list.
    cfg: {"default": id, "rules": [{"id": 3, "name": "skin", "lock": false,
            "when": {"y": [0.8, null], "C": [10, null]},       # min <= v < max, null = unbounded
            "lin": [{"coef": {"hue": 0.167, "L": -0.125}, "const": -1.92, "min": 0}],   # linear combination
            "materials": ["Skin"],                              # material name contains one of these strings
            "labels": [1, 2]}]}                                 # only applies to faces currently carrying these labels
    Returns (labels (nf,), locked (nf,) bool)."""
    nf = len(features["x"])
    lab = np.full(nf, int(cfg.get("default", 1)), np.int64)
    locked = np.zeros(nf, bool)
    names = features.get("mat_names", [])
    for rule in cfg.get("rules", []):
        m = np.ones(nf, bool)
        for k, lim in rule.get("when", {}).items():
            if k not in features:
                raise KeyError(f"rule '{rule.get('name', rule['id'])}': no feature '{k}' "
                               f"(available: {sorted(k for k in features if k != 'mat_names')})")
            m &= _range_ok(np.asarray(features[k]), lim)
        for t in rule.get("lin", []):
            s = np.full(nf, float(t.get("const", 0.0)))
            for k, c in t["coef"].items():
                s += float(c) * np.asarray(features[k])
            m &= _range_ok(s, [t.get("min"), t.get("max")])
        if "materials" in rule:
            want = [w.lower() for w in rule["materials"]]
            okm = np.array([any(w in (n or "").lower() for w in want) for n in names] + [False], bool)
            mi = np.asarray(features["mat"]); mi = np.where((mi >= 0) & (mi < len(names)), mi, len(names))
            m &= okm[mi]
        if "labels" in rule:
            m &= np.isin(lab, rule["labels"])
        lab[m] = int(rule["id"])
        locked[m] = bool(rule.get("lock", False))
    valid = np.asarray(features.get("valid", np.ones(nf, bool)), bool)
    lab[~valid] = 0; locked[~valid] = True
    return lab, locked

def vote(lab, adj, area, locked, n_ids, iters=12, self_weight=1.2):
    """Area-weighted neighbor vote; locked faces (geometric 'lock' rules) and label 0 stay unchanged.
    Why: per-face color classification is speckled at baked shadows and seams; neighbors fix most of it."""
    lab = np.array(lab, copy=True)
    A = np.maximum(np.asarray(area, dtype=np.float64), 1e-12)
    i, j = adj[:, 0], adj[:, 1]
    n = len(lab)
    for it in range(int(iters)):
        votes = np.zeros((n, n_ids))
        np.add.at(votes, (i, lab[j]), A[j]); np.add.at(votes, (j, lab[i]), A[i])
        votes[:, 0] = 0                                   # background does not spread onto real faces
        votes[np.arange(n), lab] += A * self_weight
        new = votes.argmax(1)
        keep = locked | (lab == 0) | (votes.sum(1) == 0)
        new[keep] = lab[keep]
        ch = int((new != lab).sum()); lab = new
        if ch == 0:
            break
    return lab

def components(lab, adj):
    """Connected components of same-label faces (min-label propagation + pointer jumping, no scipy)."""
    n = len(lab)
    comp = np.arange(n)
    i, j = adj[:, 0], adj[:, 1]
    s = lab[i] == lab[j]; i, j = i[s], j[s]
    while True:
        m = np.minimum(comp[i], comp[j])
        new = comp.copy()
        np.minimum.at(new, i, m); np.minimum.at(new, j, m)
        new = new[new]
        while True:
            nn = new[new]
            if np.array_equal(nn, new): break
            new = nn
        if np.array_equal(new, comp):
            return comp
        comp = new

def merge_small(lab, adj, area, locked, n_ids, min_area, rounds=3):
    """Merge small islands (total area < min_area m²) into the neighbor label with the most area. Locked faces stay."""
    lab = np.array(lab, copy=True)
    A = np.maximum(np.asarray(area, dtype=np.float64), 1e-12)
    i, j = adj[:, 0], adj[:, 1]
    n = len(lab)
    merged = 0
    for _ in range(int(rounds)):
        comp = components(lab, adj)
        carea = np.bincount(comp, A, minlength=n)
        small = (lab > 0) & (carea[comp] < min_area) & ~locked
        if not small.any():
            break
        votes = np.zeros((n, n_ids))
        m = small[i] & (comp[i] != comp[j]) & (lab[j] > 0); np.add.at(votes, (comp[i[m]], lab[j[m]]), A[j[m]])
        m = small[j] & (comp[i] != comp[j]) & (lab[i] > 0); np.add.at(votes, (comp[j[m]], lab[i[m]]), A[i[m]])
        has = votes.sum(1) > 0
        upd = small & has[comp]
        lab[upd] = votes.argmax(1)[comp[upd]]
        merged += int(upd.sum())
        if not upd.any():
            break
    return lab, merged

# ------------------------------------------------------------------ image read / write (OpenImageIO)
def read_exr_layers(path):
    """Blender multilayer EXR → {layer name: (H, W, c) float32}, row 0 = top. Handles both multipart EXR (one subimage
    per layer) and single-part (channels 'ViewLayer.<layer>.<R|G|B|A|X|Y|Z|V>')."""
    import OpenImageIO as oiio
    out = {}
    nsub = oiio.ImageBuf(path).nsubimages
    for k in range(max(nsub, 1)):
        b = oiio.ImageBuf(path, k, 0)
        px = b.get_pixels(oiio.FLOAT)
        names = list(b.spec().channelnames)
        groups = {}
        for ci, cn in enumerate(names):
            parts = cn.split(".")
            layer = parts[-2] if len(parts) >= 2 else (b.spec().get_string_attribute("name").split(".")[-1] or cn)
            groups.setdefault(layer, []).append(ci)
        for layer, idx in groups.items():
            out[layer] = px[..., idx]
    return out

def read_image(path):
    """PNG/WebP/... → float 0..1, (H, W, c), straight (unpremultiplied) alpha."""
    import OpenImageIO as oiio
    cfg = oiio.ImageSpec(); cfg.attribute("oiio:UnassociatedAlpha", 1)
    b = oiio.ImageBuf(path, 0, 0, cfg)
    px = b.get_pixels(oiio.FLOAT)
    if px is None or b.has_error:
        raise IOError(f"cannot read {path}: {b.geterror()}")
    return px

def save_image(path, arr, quality=None):
    """Write uint8 (H, W[, c]). WebP: libwebp takes only 3–4 channels, so grayscale is written as R = G = B; LOSSLESS by
    default (exact levels, needed for normals, depth, labels). quality=1..100 → lossy WebP (only for RGB albedo).
    No RGBA WebP: without the 'exact' flag libwebp drops color under alpha = 0 (losing the dilation)."""
    import OpenImageIO as oiio
    a = np.asarray(arr)
    if a.dtype != np.uint8:
        raise TypeError("save_image takes uint8")
    if a.ndim == 2:
        a = a[..., None]
    webp = path.lower().endswith(".webp")
    if webp and a.shape[2] == 1:
        a = np.repeat(a, 3, axis=2)
    if webp and a.shape[2] == 4:
        raise ValueError("RGBA WebP loses color under alpha = 0; put alpha in a separate coverage file")
    a = np.ascontiguousarray(a)
    spec = oiio.ImageSpec(a.shape[1], a.shape[0], a.shape[2], oiio.UINT8)
    spec.attribute("oiio:UnassociatedAlpha", 1)
    if webp:
        spec.attribute("compression", "lossless" if quality is None else f"webp:{int(quality)}")
    o = oiio.ImageOutput.create(path)
    if o is None or not o.open(path, spec):
        raise IOError(f"cannot open {path} for writing: {oiio.geterror()}")
    o.write_image(a); o.close()
