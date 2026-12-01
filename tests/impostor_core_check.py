# Checks the pure functions of plugin/scenewright/skills/scenewright-models/templates/blender/impostor_core.py (no Blender needed, only numpy).
# Called from tests/blender-impostor.test.mjs:  python3 -I -B tests/impostor_core_check.py <templates/blender folder>
# Prints one JSON line {check name: "ok" | "FAIL: reason"}.
import sys, json, math, traceback
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
import numpy as np
import impostor_core as c

R = {}
def check(name):
    def deco(fn):
        try:
            fn(); R[name] = "ok"
        except Exception as e:
            R[name] = "FAIL: " + (str(e) or type(e).__name__) + " | " + traceback.format_exc().splitlines()[-2].strip()
        return fn
    return deco

def close(a, b, tol, what=""):
    a, b = np.asarray(a, float), np.asarray(b, float)
    err = float(np.max(np.abs(a - b))) if a.size else 0.0
    assert err <= tol, f"{what} off by {err:.3g} > {tol}"

@check("view_basis: orthonormal, right-handed, matches the demo 6 convention")
def _():
    for az in (0, 30, 90, 180, 245):
        for el in (-30, 0, 2.5, 45, 89.9, 90):
            r, u, d = c.view_basis(az, el)
            M = np.stack([r, u, d])
            close(M @ M.T, np.eye(3), 1e-12, f"orthonormal az{az} el{el}")
            close(np.cross(r, u), -d, 1e-12, "x × y = z (towards camera)")
    th = math.radians(2.5)
    r, u, d = c.view_basis(180, 2.5)                 # demo 6: camera behind, tilted down 2.5°
    close(d, [0, -math.sin(th), math.cos(th)], 1e-12, "view_dir")
    close(u, [0, math.cos(th), math.sin(th)], 1e-12, "up")
    close(r, [-1, 0, 0], 1e-12, "right")
    r, u, d = c.view_basis(0, 0)                     # front view: the object's left (+X) is on the image right
    close(r, [1, 0, 0], 1e-12, "right front"); close(d, [0, 0, -1], 1e-12, "view_dir front")

@check("L2B / B2L are inverses, correct glTF axis swap")
def _():
    v = np.random.default_rng(1).normal(size=(50, 3))
    close(c.B2L(c.L2B(v)), v, 1e-15)
    close(c.L2B([1, 2, 3]), [1, -3, 2], 0)

@check("parse_views: default and given names")
def _():
    assert c.parse_views("180:2.5:back,0:0") == [("back", 180.0, 2.5), ("a0_e0", 0.0, 0.0)]

@check("pack/unpack normal + AO: angle error by z (8-bit xy), AO ±0.5/255")
def _():
    rng = np.random.default_rng(2)
    n = rng.normal(size=(64, 64, 3)); n[..., 2] = np.abs(n[..., 2]); n = c.normalize(n)
    ao = rng.random((64, 64))
    n2, ao2 = c.unpack_normal_ao(c.pack_normal_ao(n, ao))
    close(np.linalg.norm(n2, axis=-1), 1, 1e-9, "length")
    ang = np.degrees(np.arccos(np.clip((n * n2).sum(-1), -1, 1)))
    # xy quantisation (step 2/255) pushes the z error to about (1/255)/z rad: small on faces seen head-on, large near the silhouette
    assert np.median(ang) < 0.3 and ang[n[..., 2] > 0.5].max() < 0.8, \
        f"median angle error {np.median(ang):.2f}°, max(z>0.5) {ang[n[..., 2] > 0.5].max():.2f}°"
    close(ao2, ao, 0.5 / 255 + 1e-12, "AO")

@check("face_camera: forces z >= 0 and counts back-facing normals")
def _():
    n = np.array([[[0, 0, 1], [0.6, 0, -0.8]]], float)
    m, back = c.face_camera(n)
    assert back.tolist() == [[False, True]] and (m[..., 2] >= 0).all()
    close(np.linalg.norm(m, axis=-1), 1, 1e-12)

@check("8-bit depth: near/far enclose all, error ≤ half a step")
def _():
    d = np.linspace(-0.231, 0.648, 1000)
    near, far = c.depth_range(d)
    assert near <= d.min() and far >= d.max() and near > -0.26 and far < 0.68, (near, far)
    close(c.decode_depth(c.encode_depth(d, near, far), near, far), d, 0.5 * (far - near) / 255 + 1e-9, "decode")

@check("labels: id × step is lossless, read back from bytes and from normalised values; errors on overflow past 255")
def _():
    ids = np.arange(8).reshape(2, 4)
    v = c.encode_labels(ids, 32)
    assert (c.decode_labels(v, 32) == ids).all() and (c.decode_labels(v / 255.0, 32) == ids).all()
    try:
        c.encode_labels(np.array([8]), 32); raise AssertionError("no overflow error")
    except ValueError:
        pass
    assert (c.decode_labels(c.encode_labels(np.arange(16), 16), 16) == np.arange(16)).all()

@check("dilate: every pixel within the radius gets the neighbour mean, beyond the radius = fill, no wrap-around")
def _():
    H, W = 40, 50
    y, x = np.mgrid[0:H, 0:W]
    mask = (x - 2) ** 2 + (y - 20) ** 2 < 36                      # disc against the left edge: np.roll would leak it to the right edge
    val = np.dstack([x / W, y / H, np.full((H, W), 0.5)])
    out, grown = c.dilate(val, mask, 4, np.array([9.0, 9.0, 9.0]))
    close(out[mask], val[mask], 0, "unchanged inside mask")
    # Chebyshev distance to the mask
    dist = np.full((H, W), 99); dist[mask] = 0; cur = mask.copy()
    for k in range(1, 6):
        nb = np.zeros_like(cur)
        for dy, dx in c.N8: nb |= c._shift(cur, dy, dx)
        dist[nb & ~cur] = k; cur |= nb
    assert (grown == (dist <= 4)).all(), "dilated area has the wrong radius"
    assert (out[dist > 4] == 9.0).all(), "beyond the radius must be fill"
    assert not grown[:, W - 3:].any(), "dilation wrapped to the right edge"
    ring = (dist >= 1) & (dist <= 4)
    for yy, xx in zip(*np.nonzero(ring)):
        nbv = [out[yy + dy, xx + dx] for dy, dx in c.N8 if 0 <= yy + dy < H and 0 <= xx + dx < W and dist[yy + dy, xx + dx] < dist[yy, xx]]
        lo, hi = np.min(nbv, 0), np.max(nbv, 0)
        assert (out[yy, xx] >= lo - 1e-12).all() and (out[yy, xx] <= hi + 1e-12).all(), f"pixel ({yy},{xx}) outside the neighbour range"

@check("dilate_labels: labels spread the full radius, no mixing, no spreading inwards")
def _():
    lb = np.zeros((20, 20), int); lb[5:10, 5:10] = 2; lb[10:15, 5:10] = 3
    out = c.dilate_labels(lb, 3)
    assert (out[lb > 0] == lb[lb > 0]).all()
    assert set(np.unique(out)) == {0, 2, 3}
    assert (out[2:18, 2:13] > 0).all() and out[0, 0] == 0 and out[17, 13] == 0

@check("masked_blur: mixes only inside the mask, keeps constants")
def _():
    m = np.zeros((10, 10), bool); m[2:8, 2:8] = True
    x = np.where(m, 0.7, 5.0)
    y = c.masked_blur(x, m)
    close(y[m], 0.7, 1e-12); close(y[~m], 5.0, 0)

@check("Downsampler + label_majority: coverage-weighted mean, majority label")
def _():
    ss, H, W = 2, 2, 2
    hit = np.array([[1, 1, 0, 0], [1, 0, 0, 0], [1, 1, 1, 1], [1, 1, 1, 0]], bool)
    ds = c.Downsampler(hit, H, W, ss)
    close(ds.coverage, [[0.75, 0], [1, 0.75]], 1e-12)
    val = np.where(hit, 2.0, 100.0)[..., None]
    m = ds.mean(val)[..., 0]
    close(m[ds.valid], 2.0, 1e-12, "values outside the object leaked into the mean")
    lab = np.array([[1, 2, 0, 0], [2, 0, 0, 0], [3, 3, 1, 1], [3, 1, 1, 0]])
    out = c.label_majority(lab, hit, H, W, ss, 4)
    assert out.tolist() == [[2, 0], [3, 1]], out.tolist()

@check("quad_layout + uv_of + texel_point: correct padding, multiple of 4, round trip uv → 3D point")
def _():
    V = np.array([[x, y, z] for x in (-0.2, 0.2) for y in (0, 0.58) for z in (-0.12, 0.12)])
    pivot = np.array([0, 0.29, 0])
    for az, el, fit in ((0, 0, "height"), (30, 20, "height"), (180, 2.5, "long"), (90, 0, "long")):
        q = c.quad_layout(V, pivot, az, el, 128, 4, fit)
        W, H, mpp = q["width_px"], q["height_px"], q["meters_per_px"]
        assert W % 4 == 0 or (fit == "long" and W == 128), W
        uv = np.array([c.uv_of(p, q) for p in V])
        px = uv[:, 0] * W; py = (1 - uv[:, 1]) * H
        if fit == "height" or H == 128:
            close([py.min(), H - py.max()], [4, 4], 1e-6, f"vertical padding az{az}")
        assert px.min() >= 4 - 1e-6 and W - px.max() >= 4 - 1e-6, "horizontal padding"
        close(px.min(), W - px.max(), 1e-6, "centred")
        # quad passes through the pivot, 4 corners consistent
        close((np.array(q["quad_center_L"]) - pivot) @ np.array(q["view_dir_L"]), 0, 1e-12, "plane through pivot")
        cn = {k: np.array(v) for k, v in q["quad_corners_L"].items()}
        close(np.linalg.norm(cn["bottom_right"] - cn["bottom_left"]), q["quad_width_m"], 1e-12)
        close(np.linalg.norm(cn["top_left"] - cn["bottom_left"]), q["quad_height_m"], 1e-12)
        close(c.uv_of(cn["bottom_left"], q), [0, 0], 1e-12); close(c.uv_of(cn["top_right"], q), [1, 1], 1e-12)
        d = (V - pivot) @ np.array(q["view_dir_L"])
        close(c.texel_point(uv, d, q), V, 1e-12, "point round trip")

@check("face_adjacency: welds duplicate vertices at seams, counts n-gon pairs")
def _():
    # two triangles sharing an edge but with split vertices (UV seam) + a quad sharing an edge with the second triangle
    V = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [2, 0, 0], [2, 1, 0]], float)
    ls = np.array([0, 3, 6]); lt = np.array([3, 3, 4]); lv = np.array([0, 1, 2, 3, 5, 4, 3, 6, 7, 5])
    adj = c.face_adjacency(V, ls, lt, lv, 1e-4)
    assert sorted(map(tuple, adj.tolist())) == [(0, 1), (1, 2)], adj.tolist()

@check("classify + vote + merge_small: ordered rules, lin, lock, neighbours fix noise, small pieces merged")
def _():
    # 10 × 10 grid of squares (one face each), area 0.01 m²
    n = 10
    yy, xx = np.mgrid[0:n, 0:n]
    idx = lambda y, x: y * n + x
    pairs = [(idx(y, x), idx(y, x + 1)) for y in range(n) for x in range(n - 1)] + [(idx(y, x), idx(y + 1, x)) for y in range(n - 1) for x in range(n)]
    adj = np.array(pairs)
    hue = np.where(yy >= 5, 120.0, 40.0).ravel()
    hue[idx(2, 2)] = 120.0                                       # one noisy-colour face inside region 1
    feats = {"x": xx.ravel() * 0.1, "y": yy.ravel() * 0.1, "z": np.zeros(n * n), "hue": hue, "L": np.full(n * n, 50.0),
             "mat": np.zeros(n * n, int), "mat_names": ["vai"], "valid": np.ones(n * n, bool)}
    cfg = {"default": 1, "rules": [
        {"id": 2, "when": {"hue": [100, 180]}},
        {"id": 3, "when": {"y": [0.85, None], "x": [0.85, None]}, "lock": True},     # one locked face in the corner
        {"id": 4, "lin": [{"coef": {"x": 1, "y": 1}, "const": -0.05, "max": 0}]},    # x + y < 0.05 → only cell (0, 0)
        {"id": 1, "materials": ["khong-co"]}]}                                         # matches no material
    lab, locked = c.classify(feats, cfg)
    L = lab.reshape(n, n)
    assert L[2, 2] == 2 and L[0, 0] == 4 and L[9, 9] == 3 and locked[idx(9, 9)] and not locked[idx(0, 0)]
    area = np.full(n * n, 0.01)
    v = c.vote(lab, adj, area, locked, 5)
    assert v.reshape(n, n)[2, 2] == 1, "neighbours must fix the noisy face"
    assert v.reshape(n, n)[9, 9] == 3, "locked face was changed"
    m, merged = c.merge_small(lab, adj, area, locked, 5, 0.015)
    M = m.reshape(n, n)
    assert M[2, 2] == 1 and M[0, 0] == 1 and M[9, 9] == 3 and merged >= 2, (M[2, 2], M[0, 0], merged)
    comp = c.components(m, adj)
    assert len(np.unique(comp)) == 3, f"{len(np.unique(comp))} pieces left"

print(json.dumps(R, ensure_ascii=False))
