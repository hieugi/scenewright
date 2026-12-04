# build_house_orange.py — a hand-painted-style cottage with an orange roof (a test of scenewright-models source C1).
# Built from one 3/4 perspective picture (no orthographic views) => no IoU gate; proportions estimated from a ~2.6 m door.
#   blender -b --factory-startup --disable-autoexec -P build_house_orange.py -- out_dir
# "Hand-painted" colour generated in code: wood grain, lit bevels, gradients, AO -> baked with Cycles CPU into textures (exportable to glTF).

import bpy, bmesh, sys, os, math, json, random, time
from mathutils import Vector, Matrix

OUT = os.path.abspath((sys.argv[sys.argv.index("--") + 1:] or ["out"])[0])
os.makedirs(os.path.join(OUT, "tex"), exist_ok=True)
FAST = "--fast" in sys.argv          # small bakes for quick tries
R = random.Random(7)
T0 = time.time()

BRIEF = {
    "name": "house_orange",
    "size_m": {"width": 16.4, "depth": 9.0, "height": 9.4},   # estimated from a ~2.6 m door (no real measurements)
    "tolerance": 0.15,
    "tri_budget": 200000,
    "notes": "One 3/4 perspective picture: the back, the left side, the back roof and the rear chimney are guesses.",
}

# ------------------------------------------------------------------ helpers
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def smooth(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t)
def V(*a): return Vector(a)
def frame(X, Y, Z, P):
    return Matrix(((X[0], Y[0], Z[0], P[0]), (X[1], Y[1], Z[1], P[1]), (X[2], Y[2], Z[2], P[2]), (0, 0, 0, 1)))
def Tr(x, y, z): return Matrix.Translation((x, y, z))
def RotZ(a): return Matrix.Rotation(a, 4, "Z")
M_SIDE = frame(V(0, 1, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 0, 0))   # (y, z) polygon for gable walls

# ------------------------------------------------------------------ geometry grouped by material
ACC = {}
def tbm():
    t = bmesh.new(); t.loops.layers.uv.new("grain"); t.loops.layers.float_color.new("paint"); return t

def process(t, bevel_w, tone, uv_fn, tint=None, angle=30):
    """Bevel edges (bevel faces tagged edge=1 to be painted light), assign grain UVs and colour by face angle."""
    tint = R.random() if tint is None else tint
    bmesh.ops.recalc_face_normals(t, faces=t.faces[:])
    newf = set()
    if bevel_w > 0:
        edges = [e for e in t.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle)]
        if edges:
            r = bmesh.ops.bevel(t, geom=edges, offset=bevel_w, offset_type="OFFSET", segments=1, profile=0.5,
                                affect="EDGES", clamp_overlap=True)
            newf = set(r["faces"])
    t.normal_update()
    uvl = t.loops.layers.uv["grain"]; col = t.loops.layers.float_color["paint"]
    for f in t.faces:
        e = 1.0 if f in newf else 0.0
        for l in f.loops:
            l[col] = (tint, e, tone, 1.0)
            l[uvl].uv = uv_fn(l.vert.co, f.normal)

def emit(mat, t):
    A = ACC.setdefault(mat, {"v": [], "f": [], "uv": [], "col": []})
    off = len(A["v"]); t.verts.index_update()
    A["v"].extend(v.co[:] for v in t.verts)
    uvl = t.loops.layers.uv["grain"]; col = t.loops.layers.float_color["paint"]
    for f in t.faces:
        A["f"].append([v.index + off for v in f.verts])
        for l in f.loops:
            A["uv"].append(tuple(l[uvl].uv)); A["col"].append(tuple(l[col]))
    t.free()

def grain_local(long_axis):
    ou, ov = R.uniform(0, 30), R.uniform(0, 30)
    ax = [0, 1, 2]; ax.remove(long_axis); a, b = ax
    def fn(co, n):
        if abs(n[long_axis]) > 0.7: return (co[a] + ou, co[b] + ov)
        if abs(n[a]) > abs(n[b]): return (co[long_axis] + ou, co[b] + ov)
        return (co[long_axis] + ou, co[a] + ov)
    return fn

def dedupe(pts, eps=1e-4):
    out = []
    for p in pts:
        if not out or (abs(p[0] - out[-1][0]) > eps or abs(p[1] - out[-1][1]) > eps): out.append(p)
    if len(out) > 2 and abs(out[0][0] - out[-1][0]) < eps and abs(out[0][1] - out[-1][1]) < eps: out.pop()
    return out

def prism(mat, pts, depth, M, bevel_w=0.02, tone=0.0, long_axis=2, tint=None, uvmode="grain"):
    """A polygon in the local XZ plane, extruded along local Y (depth), placed by matrix M."""
    pts = dedupe(pts)
    t = tbm()
    fr = [t.verts.new((x, -depth / 2, z)) for x, z in pts]
    bk = [t.verts.new((x, depth / 2, z)) for x, z in pts]
    t.faces.new(fr); t.faces.new(bk[::-1])
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n; t.faces.new((fr[i], fr[j], bk[j], bk[i]))
    if uvmode == "local01":
        xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
        x0, w = min(xs), max(xs) - min(xs); z0, h = min(zs), max(zs) - min(zs)
        fn = lambda co, nn: ((co.x - x0) / w, (co.z - z0) / h)
    else:
        fn = grain_local(long_axis)
    process(t, bevel_w, tone, fn, tint)
    bmesh.ops.transform(t, matrix=M, verts=t.verts[:])
    emit(mat, t)

def box(mat, size, M, bevel_w=0.03, tone=0.0, long_axis=0, tint=None, uvmode="grain"):
    sx, sy, sz = size
    prism(mat, [(-sx / 2, -sz / 2), (sx / 2, -sz / 2), (sx / 2, sz / 2), (-sx / 2, sz / 2)], sy, M, bevel_w, tone,
          long_axis, tint, uvmode)

def beam_between(mat, p0, p1, w, h, bevel_w=0.03, tone=0.6, up=V(0, 0, 1)):
    p0, p1 = Vector(p0), Vector(p1); X = (p1 - p0).normalized()
    Z = (up - X * up.dot(X)).normalized(); Y = Z.cross(X)
    box(mat, ((p1 - p0).length, w, h), frame(X, Y, Z, (p0 + p1) / 2), bevel_w, tone, long_axis=0)

def loft_bar(mat, pts, U, w, th, tone=0.6, bevel_w=0.03, tint=None):
    """A rectangular bar swept along a curve (roof trims, door frames). U = the plane normal (thickness direction)."""
    P = [Vector(p) for p in pts]; n = len(P); U = Vector(U)
    Ts = [(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized() for i in range(n)]
    secs = []
    for i in range(n):
        S = U.cross(Ts[i]).normalized(); Ui = Ts[i].cross(S).normalized(); secs.append((S, Ui))
    t = tbm(); VV = []
    for i in range(n):
        S, Ui = secs[i]
        VV.append([t.verts.new(P[i] + S * (sx * w / 2) + Ui * (sy * th / 2)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for i in range(n - 1):
        for k in range(4):
            k2 = (k + 1) % 4; t.faces.new((VV[i][k], VV[i][k2], VV[i + 1][k2], VV[i + 1][k]))
    t.faces.new(VV[0][::-1]); t.faces.new(VV[-1])
    s = [0.0]
    for i in range(1, n): s.append(s[-1] + (P[i] - P[i - 1]).length)
    ou, ov = R.uniform(0, 30), R.uniform(0, 30)
    def fn(co, nrm):
        i = min(range(n), key=lambda k: (co - P[k]).length_squared)
        d = co - P[i]; T = Ts[i]; S, Ui = secs[i]
        if abs(nrm.dot(T)) > 0.7: return (d.dot(S) + ou, d.dot(Ui) + ov)
        u = s[i] + d.dot(T) + ou
        if abs(nrm.dot(Ui)) > abs(nrm.dot(S)): return (u, d.dot(S) + ov)
        return (u, d.dot(Ui) + ov)
    process(t, bevel_w, tone, fn, tint)
    emit(mat, t)

def surf_frame(S, a, b, e=1e-3):
    pa = S(min(a + e, 1), b) - S(max(a - e, 0), b); pb = S(a, min(b + e, 1)) - S(a, max(b - e, 0))
    Ta, Tb = pa.normalized(), pb.normalized(); N = Ta.cross(Tb).normalized()
    if N.z < 0: N = -N; Ta = -Ta
    return Ta, Tb, N

def slab(mat, S, na, nb, thick, tone, hidden=None, bevel_w=0.0, uv_fn=None, tint=None):
    """A thick curved sheet on the parametric surface S(a, b), a, b in [0, 1]; cells covered by another roof are dropped (hidden)."""
    t = tbm(); top, bot = {}, {}
    def vt(i, j):
        if (i, j) not in top:
            a, b = i / na, j / nb; p = S(a, b); N = surf_frame(S, a, b)[2]
            top[(i, j)] = t.verts.new(p); bot[(i, j)] = t.verts.new(p - N * thick)
        return top[(i, j)], bot[(i, j)]
    keep = {(i, j): not (hidden and hidden(S((i + .5) / na, (j + .5) / nb))) for i in range(na) for j in range(nb)}
    for (i, j), k in keep.items():
        if not k: continue
        c = [vt(i, j), vt(i + 1, j), vt(i + 1, j + 1), vt(i, j + 1)]
        t.faces.new([x[0] for x in c]); t.faces.new([x[1] for x in c][::-1])
        for (di, dj), (e0, e1) in (((0, -1), (0, 1)), ((1, 0), (1, 2)), ((0, 1), (2, 3)), ((-1, 0), (3, 0))):
            if not keep.get((i + di, j + dj), False):
                a, b = c[e0], c[e1]; t.faces.new((a[0], b[0], b[1], a[1]))
    if not t.faces: t.free(); return
    process(t, bevel_w, tone, uv_fn or (lambda co, n: (0.0, 0.6)), tint)
    emit(mat, t)

def polyline_sampler(pts):
    P = [Vector(p) for p in pts]; L = [0.0]
    for i in range(1, len(P)): L.append(L[-1] + (P[i] - P[i - 1]).length)
    tot = L[-1]
    def f(u):
        d = clamp(u) * tot
        for i in range(1, len(P)):
            if d <= L[i] or i == len(P) - 1:
                k = (d - L[i - 1]) / max(L[i] - L[i - 1], 1e-9); return P[i - 1].lerp(P[i], clamp(k))
    return f, tot

# ------------------------------------------------------------------ pointed arches (doors, dormers, porch hoods)
def arch_geo(w, ha):
    c = (ha * ha - w * w / 4) / w; r = w / 2 + c; th1 = math.atan2(ha, -c); return c, r, th1

def arch_top_pts(w, hs, ha, n=10):
    """Arch curve from the left foot (-w/2, hs) through the apex (0, hs+ha) to the right foot."""
    c, r, th1 = arch_geo(w, ha)
    arc = [(c + r * math.cos(math.pi + (th1 - math.pi) * i / n), hs + r * math.sin(math.pi + (th1 - math.pi) * i / n)) for i in range(n + 1)]
    return arc + [(-x, z) for x, z in reversed(arc[:-1])]

def arch_pts(w, hs, ha, n=10):
    return [(-w / 2, 0.0)] + arch_top_pts(w, hs, ha, n) + [(w / 2, 0.0)]

def arch_top_fn(w, hs, ha):
    c, r, _ = arch_geo(w, ha)
    def f(x):
        x = -abs(x); x = max(x, -w / 2)
        return hs + math.sqrt(max(r * r - (x - c) ** 2, 0.0))
    return f

def gable_top_pts(w, hs, ha, p=1.0, n=10):
    """Pointed apex from the left foot (-w/2, hs) up to (0, hs+ha) and down to the right foot; p < 1 convex sides, p > 1 flared sides (kicked roof)."""
    left = [(-w / 2 * (1 - i / n), hs + ha * (i / n) ** p) for i in range(n + 1)]
    return left + [(-x, z) for x, z in reversed(left[:-1])]

def gable_pts(w, hs, ha, p=1.0, n=10):
    return [(-w / 2, 0.0)] + gable_top_pts(w, hs, ha, p, n) + [(w / 2, 0.0)]

def gable_top_fn(w, hs, ha, p=1.0):
    return lambda x: hs + ha * (1 - min(abs(x) / (w / 2), 1.0)) ** p

def offset_path(pts, d):
    """Offset a 2D path outward by d (normal to the left of travel; the path runs clockwise around the arch)."""
    out = []
    n = len(pts)
    for i in range(n):
        a = Vector(pts[max(i - 1, 0)]); b = Vector(pts[min(i + 1, n - 1)]); tvec = (b - a).normalized()
        nrm = Vector((-tvec.y, tvec.x))
        out.append((pts[i][0] + nrm.x * d, pts[i][1] + nrm.y * d))
    return out

def to3(pts2, M):
    return [M @ V(x, 0, z) for x, z in pts2]

# ------------------------------------------------------------------ details
def door(P, w, hs, ha, nb=6, p=0.8):
    """Pointed double door: vertical planks, light wood frame, iron straps, knockers, warm lit panes. P = bottom centre, door faces -Y."""
    M0 = Tr(*P); top = gable_top_fn(w, hs, ha, p); bw = w / nb
    for i in range(nb):
        xl = -w / 2 + i * bw + 0.008; xr = xl + bw - 0.016
        xs = [xl + (xr - xl) * k / 3 for k in range(4)]
        poly = [(xl, 0.0), (xr, 0.0)] + [(x, top(x) - 0.012) for x in reversed(xs)]
        prism("wood", poly, R.uniform(0.07, 0.09), M0 @ Tr(0, R.uniform(-0.008, 0.008), 0), 0.018, tone=0.12, long_axis=2)
    prism("glass", gable_pts(w, hs, ha, p), 0.03, M0 @ Tr(0, 0.05, 0), 0.0)
    path = offset_path(gable_pts(w, hs, ha, p), -0.09)
    loft_bar("wood", to3(path, M0 @ Tr(0, -0.06, 0)), V(0, 1, 0), 0.19, 0.2, tone=0.75, bevel_w=0.035)
    for z in (0.42, hs - 0.1):
        box("metal", (w * 0.97, 0.035, 0.1), M0 @ Tr(0, -0.06, z), 0.012, tone=0)
    for sx in (-1, 1):                                    # knockers
        ring = [M0 @ V(sx * 0.17 + 0.09 * math.cos(a), -0.1, hs * 0.55 + 0.09 * math.sin(a)) for a in
                [i / 12 * 2 * math.pi for i in range(13)]]
        loft_bar("metal", ring, V(0, 1, 0), 0.035, 0.035, tone=0, bevel_w=0.006)
        box("metal", (0.09, 0.03, 0.09), M0 @ Tr(sx * 0.17, -0.07, hs * 0.55 + 0.09), 0.01)
    box("glass", (0.035, 0.05, hs + ha * 0.95), M0 @ Tr(0, -0.035, (hs + ha * 0.95) / 2), 0)   # gap between the two leaves
    for sx in (-1, 1):                                    # small warm lit panes above
        cx, cz = sx * w * 0.24, hs - 0.05
        box("glow", (0.26, 0.04, 0.3), M0 @ Tr(cx, -0.05, cz), 0.0)
        box("wood", (0.05, 0.05, 0.34), M0 @ Tr(cx, -0.07, cz), 0.012, tone=0.75, long_axis=2)
        box("wood", (0.3, 0.05, 0.05), M0 @ Tr(cx, -0.07, cz), 0.012, tone=0.75)
        for dz in (-0.17, 0.17):
            box("wood", (0.34, 0.07, 0.06), M0 @ Tr(cx, -0.07, cz + dz), 0.015, tone=0.75)

def hood(cx, yw, zs, w, ha, depth, n=4):
    """Pointed plank hood over the door: an arch from the wall (yw) projecting depth along -Y; front trim board, two brackets."""
    arc = gable_top_pts(w, 0.0, ha, 1.3, 10)
    f, tot = polyline_sampler([(x, 0.0, z) for x, z in arc])
    for k in range(2 * n):
        a0, a1 = k / (2 * n) + 0.004, (k + 1) / (2 * n) - 0.004
        def S(a, b, a0=a0, a1=a1):
            p = f(a0 + (a1 - a0) * a)
            return V(cx + p.x, yw - b * depth * R_hood_jit[k], zs + p.z)
        slab("wood", S, 2, 3, 0.13, tone=0.72, bevel_w=0.03, uv_fn=lambda co, nn: (co.y, co.x + co.z))
    path = offset_path(arc, 0.03)
    path = [(path[0][0] - 0.22, path[0][1] - 0.05)] + path + [(path[-1][0] + 0.22, path[-1][1] - 0.05)]   # kicked ends
    loft_bar("wood", [V(cx + x, yw - depth - 0.06, zs + z) for x, z in path], V(0, 1, 0), 0.24, 0.17, tone=0.8, bevel_w=0.04)
    for sx in (-1, 1):
        beam_between("wood", (cx + sx * w * 0.42, yw - 0.05, zs - 0.75), (cx + sx * w * 0.46, yw - depth * 0.8, zs - 0.02),
                     0.12, 0.12, 0.025, tone=0.8)
R_hood_jit = [R.uniform(0.94, 1.06) for _ in range(64)]

def stone_row(p0, p1, z0=0.0, h=0.34, d=0.55):
    p0, p1 = Vector((*p0, 0)), Vector((*p1, 0)); L = (p1 - p0).length; X = (p1 - p0).normalized()
    Y = V(0, 0, 1).cross(X); s = 0.0
    while s < L - 0.05:
        l = min(R.uniform(0.5, 0.95), L - s)
        c = p0 + X * (s + l / 2) + Y * R.uniform(-0.03, 0.03)
        hh = h * R.uniform(0.85, 1.1)
        box("stone", (l - 0.03, d * R.uniform(0.9, 1.05), hh), frame(X, Y, V(0, 0, 1), c + V(0, 0, z0 + hh / 2)), 0.05,
            tone=R.uniform(0, 0.5))
        s += l

def steps(cx, cy):
    for i in range(3):
        a = R.uniform(-0.4, 0.4)
        box("stone", (R.uniform(0.45, 0.6), R.uniform(0.35, 0.45), 0.09),
            Tr(cx + R.uniform(-0.45, 0.45), cy - 0.35 - i * 0.48, 0.035) @ RotZ(a), 0.035, tone=1.0)

def post(x, y, z0=0.3, z1=3.0):
    box("wood", (0.42, 0.42, z1 - z0), Tr(x, y, (z0 + z1) / 2), 0.05, tone=0.55, long_axis=2)
    box("metal", (0.56, 0.56, 0.4), Tr(x, y, 0.2), 0.035, tone=0)
    box("metal", (0.52, 0.52, 0.42), Tr(x, y, 3.17), 0.035, tone=0)

def beam_x(x0, x1, y, z=3.175):
    box("wood", (x1 - x0, 0.36, 0.35), Tr((x0 + x1) / 2, y, z), 0.045, tone=0.55)
def beam_y(y0, y1, x, z=3.175):
    box("wood", (y1 - y0, 0.36, 0.35), Tr(x, (y0 + y1) / 2, z) @ RotZ(math.pi / 2), 0.045, tone=0.55)

def plank_wall(M, x0, x1, z0, top_fn, depth=0.08, pw=(0.42, 0.72), tone=0.0, gap=0.014, mat="wood"):
    x = x0
    while x < x1 - 0.05:
        xr = min(x1, x + R.uniform(*pw))
        if x1 - xr < 0.18: xr = x1
        xs = [x + gap / 2, (x + xr) / 2, xr - gap / 2]
        poly = [(xs[0], z0), (xs[2], z0)] + [(xx, top_fn(xx)) for xx in reversed(xs)]
        prism(mat, poly, depth * R.uniform(0.85, 1.2), M @ Tr(0, R.uniform(-0.012, 0.012), 0), 0.022,
              tone=tone + R.uniform(0, 0.12), long_axis=2)
        x = xr

def plaster_wall(M, x0, x1, z0, top_fn, n=24):
    xs = [x0 + (x1 - x0) * i / n for i in range(n + 1)]
    poly = [(x0, z0), (x1, z0)] + [(x, top_fn(x)) for x in reversed(xs)]
    prism("plaster", poly, 0.14, M, 0.03, tone=0.0, long_axis=0)

def chimney(cx, cy, z0, z1, size=1.0):
    rows = int((z1 - z0) / 0.3)
    box("stone", (size - 0.2, size - 0.2, z1 - z0), Tr(cx, cy, (z0 + z1) / 2), 0.0, tone=0.9)
    for r in range(rows):
        z = z0 + r * 0.3 + 0.15; off = 0.25 * (r % 2)
        for k in range(4):
            Rk = RotZ(k * math.pi / 2)
            for j, (u0, u1) in enumerate(((-size / 2 - 0.05 + off, off), (off, size / 2 + 0.05))):
                u0, u1 = max(u0, -size / 2 - 0.05), min(u1, size / 2 + 0.05)
                if u1 - u0 < 0.15: continue
                box("stone", ((u1 - u0) - 0.03, 0.26, 0.27),
                    Tr(cx, cy, z) @ Rk @ Tr((u0 + u1) / 2, -size / 2 + 0.12 + R.uniform(-0.02, 0.02), 0), 0.04,
                    tone=R.uniform(0, 0.45))
    cs, ch = size + 0.3, 0.55; zc = z1 + ch / 2 - 0.05
    for k in range(4):
        box("metal", (cs, 0.09, ch), Tr(cx, cy, zc) @ RotZ(k * math.pi / 2) @ Tr(0, -cs / 2 + 0.045, 0), 0.03, tone=0)
    for k in range(4):
        box("metal", (cs + 0.08, 0.14, 0.1), Tr(cx, cy, z1 + ch - 0.05) @ RotZ(k * math.pi / 2) @ Tr(0, -cs / 2 + 0.04, 0), 0.03)
    box("glass", (size - 0.1, size - 0.1, 0.05), Tr(cx, cy, z1 + 0.15), 0)

# ------------------------------------------------------------------ roofs
MR = dict(cx=1.4, L=6.6, Yo=3.3)
def main_roof(a, b, side):
    """a in [-1, 1] along the ridge (X), b 0 eave -> 1 ridge, side -1 front / +1 back. Saddle roof: sagging middle, both ends curling up."""
    curl = smooth(0.68, 1.0, abs(a))
    ze = 4.85 + 0.3 * a * a + 1.7 * curl ** 2
    zr = 9.0 + 0.12 * a * a + 0.45 * curl ** 2
    z = ze + (zr - ze) * b - 0.45 * math.sin(math.pi * b) * (1 - 0.4 * curl)
    y = side * MR["Yo"] * (1 - b) * (1 + 0.1 * curl)
    return V(MR["cx"] + a * MR["L"], y, z)

def main_roof_z(x, y):
    a = (x - MR["cx"]) / MR["L"]
    if abs(a) > 1: return None
    curl = smooth(0.68, 1.0, abs(a)); b = 1 - abs(y) / (MR["Yo"] * (1 + 0.1 * curl))
    if b < 0: return None
    return main_roof(a, b, 1).z

class Wing:
    def __init__(s, **k): s.__dict__.update(k)
    def roof(s, a, b, side):
        """a 0 front gable -> 1 back (Y), b 0 eave -> 1 ridge, side +-1 (X)."""
        span = s.y1 - s.y0 + s.ov; d = a * span
        curl = smooth(1.3, 0.0, d)
        ze = s.ze + 0.95 * curl ** 2; zr = s.zr + 0.12 * curl
        x = s.xc + side * (s.hw + s.ov) * (1 - b) * (1 + 0.1 * curl)
        z = ze + (zr - ze) * b - s.sag * math.sin(math.pi * b)
        y = s.y0 - s.ov + d - 0.3 * curl ** 2 * (1 - b)
        return V(x, y, z)
    def roof_z(s, x, y):
        if not (s.y0 - s.ov - 0.3 <= y <= s.y1 and abs(x - s.xc) <= s.hw + s.ov): return None
        b = 1 - abs(x - s.xc) / (s.hw + s.ov)
        return s.ze + (s.zr - s.ze) * b - s.sag * math.sin(math.pi * b)

W_R = Wing(x0=3.8, x1=7.4, xc=5.6, hw=1.8, y0=-4.5, y1=0.0, ov=0.5, ze=3.35, zr=6.5, sag=0.28, tone=0.0,
           tile=(0.7, 0.74, 0.1), door=(1.45, 1.55, 0.4), back_gable=False)
W_L = Wing(x0=-7.8, x1=-4.6, xc=-6.2, hw=1.6, y0=-3.6, y1=2.75, ov=0.45, ze=3.35, zr=5.9, sag=0.22, tone=0.5,
           tile=(0.42, 0.48, 0.07), door=(1.35, 1.5, 0.38), back_gable=True)
WINGS = [W_R, W_L]
DORMERS = [(-2.7, -2.55), (1.9, -2.55)]      # (x, y of the front face)
DORMER_SHAPE = (1.75, 1.05, 1.15)

def hidden_by_wings(p):
    for W in WINGS:
        z = W.roof_z(p.x, p.y)
        if z is not None and p.z < z + 0.08: return True
    return False

def hidden_main(p):
    if hidden_by_wings(p): return True
    for xd, yd in DORMERS:                                 # hide only the tiles inside the dormer volume (under its arched roof)
        zs = (main_roof_z(xd, yd) or 5.0) - 0.05; w, hs, ha = DORMER_SHAPE
        if yd - 0.15 < p.y < 0.0 and abs(p.x - xd) < w / 2 + 0.2:
            if p.z < zs + gable_top_fn(w + 0.4, hs, ha + 0.12, 0.75)(clamp(p.x - xd, -w / 2 - 0.2, w / 2 + 0.2)) + 0.15: return True
    return False

def hidden_wing(p):
    z = main_roof_z(p.x, p.y)
    return z is not None and p.z < z + 0.08

def tiles_on(S, La, Lb, tw, tl, th, tone, hidden, gap=0.07):
    rows = max(2, round(Lb / (tl * 0.7))); cols = max(2, round(La / (tw + gap)))
    for j in range(rows):
        b = (j + 0.35) / rows - (0.1 / Lb if j == 0 else 0)
        off = 0.5 if j % 2 else 0.0
        for i in range(cols + 1):
            a = (i + off) / cols + R.uniform(-0.12, 0.12) / cols
            if a < 0.35 / cols or a > 1 - 0.35 / cols: continue
            Ta, Tb, N = surf_frame(S, a, clamp(b))
            P = S(a, clamp(b)) - Tb * (0.12 if b < 0 else 0)
            tilt = math.radians(-9 + R.uniform(-3, 3))
            Rt = Matrix.Rotation(tilt, 3, Ta)
            Tb2, N2 = Rt @ Tb, Rt @ N
            Rn = Matrix.Rotation(math.radians(R.uniform(-6, 6)), 3, N2)
            X, Z = Rn @ Ta, Rn @ Tb2
            Y = Z.cross(X)
            sx, sz = tw * R.uniform(0.9, 1.04), tl * R.uniform(0.92, 1.12)
            c = P + N2 * (th / 2 + 0.02 + R.uniform(0, 0.03))
            if hidden and hidden(c): continue
            box("tiles", (sx, th * R.uniform(0.85, 1.15), sz), frame(X, Y, Z, c), bevel_w=th * 0.42,
                tone=tone, uvmode="local01", long_axis=2)

def ridge_caps(pts, tone, w=0.62, h=0.2, seg=0.55):
    f, tot = polyline_sampler(pts); n = max(1, int(tot / seg))
    for i in range(n):
        a = (i + 0.5) / n; p = f(a); X = (f(min(a + 0.01, 1)) - f(max(a - 0.01, 0))).normalized()
        Z = (V(0, 0, 1) - X * X.z).normalized(); Y = Z.cross(X)
        box("tiles", (seg * 1.08, w, h), frame(X, Y, Z, p + Z * 0.08) @ Matrix.Rotation(math.radians(R.uniform(-5, 5)), 4, "X"),
            bevel_w=h * 0.4, tone=tone, uvmode="local01", long_axis=0)

def roof_board(pts, U, w=0.46, th=0.26):
    loft_bar("wood", pts, U, w, th, tone=0.85, bevel_w=0.045)

# ------------------------------------------------------------------ the volumes
def main_block():
    x0, x1, y0, y1 = -4.6, 7.4, -2.75, 2.75
    xf1 = W_R.x0                                           # the front face is hidden by the right wing from x = 3.8
    stone_row((x0, y0), (xf1, y0)); stone_row((x0, y1), (x1, y1)); stone_row((x1, 0.0), (x1, y1))
    plank_wall(Tr(0, y0 + 0.13, 0), x0, xf1, 0.3, lambda x: 3.0)
    plank_wall(Tr(0, y1 - 0.13, 0), x0, x1, 0.3, lambda x: 3.0)
    plank_wall(Tr(x1 - 0.13, 0, 0) @ M_SIDE, 0.0, y1, 0.3, lambda x: 3.0)
    for x in (x0, -1.55, 0.75, xf1): post(x, y0)
    for x in (x0, 1.4, x1): post(x, y1)
    post(x1, 0.0)
    beam_x(x0 - 0.25, xf1, y0); beam_x(x0 - 0.25, x1 + 0.25, y1); beam_y(0.0, y1 + 0.2, x1)
    zt = lambda yy: (lambda x: (main_roof_z(x, yy) or 4.0) - 0.12)
    plaster_wall(Tr(0, y0 + 0.16, 0), x0, xf1, 3.35, zt(y0 + 0.16))
    plaster_wall(Tr(0, y1 - 0.16, 0), x0, x1, 3.35, zt(y1 - 0.16))
    for xe in (x0, x1):
        plaster_wall(Tr(xe, 0, 0) @ M_SIDE, y0, y1, 3.35, lambda yy, xe=xe: (main_roof_z(xe, yy) or 4.0) - 0.12)
    # two roof slopes + tiles
    for side in (-1, 1):
        S = lambda a, b, side=side: main_roof(2 * a - 1, b, side)
        slab("tiles", S, 52, 16, 0.2, tone=1.0, hidden=hidden_by_wings)
        tiles_on(S, 2 * MR["L"], 5.4, 0.82, 0.84, 0.12, 0.0, hidden_main)
        for a in (-1, 1):                                  # barge boards on both gables
            pts = [main_roof(a, b / 14, side) + V(a * 0.08, 0, 0.1) for b in range(15)]
            pts = [pts[0] + (pts[0] - pts[1]) * 1.2] + pts
            roof_board(pts, V(1, 0, 0))
    ridge_caps([main_roof(-1 + 2 * i / 40, 1.0, 1) for i in range(41)], 0.0)
    # dormers
    for xd, yd in DORMERS:
        zr = main_roof_z(xd, yd) or 5.0; zs = zr - 0.05
        w, hs, ha = DORMER_SHAPE
        prism("wood", [(x, z if z > 0 else -0.9) for x, z in gable_pts(w, hs, ha, 0.75)], 3.0, Tr(xd, yd + 1.5, zs), 0.03, tone=0.1, long_axis=0)
        outer = offset_path(gable_pts(w, hs, ha, 0.75), -0.1)
        outer = [(outer[0][0], -0.25)] + outer[1:-1] + [(outer[-1][0], -0.25)]
        loft_bar("wood", to3(outer, Tr(xd, yd - 0.1, zs)), V(0, 1, 0), 0.3, 0.28, tone=0.8, bevel_w=0.05)
        arc = gable_top_pts(w + 0.3, hs + 0.02, ha + 0.12, 0.75, 10)
        f, _ = polyline_sampler([(x, 0, z) for x, z in arc])
        slab("wood", lambda a, b, f=f: V(xd + f(a).x, yd - 0.2 + b * 2.6, zs + f(a).z + 0.1), 20, 4, 0.14, tone=0.8,
             bevel_w=0.035, uv_fn=lambda co, nn: (co.y, co.x + co.z))
        wi, hi, hai, zb = 0.88, 0.62, 0.58, 0.24
        prism("glass", gable_pts(wi, hi, hai, 0.75), 0.05, Tr(xd, yd - 0.03, zs + zb), 0.0)
        inner = gable_pts(wi, hi, hai, 0.75); inner = inner + [inner[0], inner[1]]
        loft_bar("wood", to3(offset_path(inner, -0.05), Tr(xd, yd - 0.08, zs + zb)), V(0, 1, 0), 0.1, 0.12, tone=0.75, bevel_w=0.02)
        box("wood", (0.07, 0.08, hi + hai), Tr(xd, yd - 0.08, zs + zb + (hi + hai) / 2), 0.015, tone=0.75, long_axis=2)
        box("wood", (wi, 0.08, 0.07), Tr(xd, yd - 0.08, zs + zb + hi * 0.95), 0.015, tone=0.75)
    door((-0.4, y0 + 0.02, 0.3), 1.7, 1.75, 0.45)
    hood(-0.4, y0 + 0.09, 2.45, 2.6, 1.25, 1.15)
    steps(-0.4, y0 - 0.2)

def wing_block(W):
    y0, y1, x0, x1 = W.y0, W.y1, W.x0, W.x1
    stone_row((x0, y0), (x1, y0)); stone_row((x0, y0), (x0, y1)); stone_row((x1, y0), (x1, y1))
    if W.back_gable: stone_row((x0, y1), (x1, y1))
    plank_wall(Tr(0, y0 + 0.13, 0), x0, x1, 0.3, lambda x: 3.0)
    plank_wall(Tr(x0 + 0.13, 0, 0) @ M_SIDE, y0, y1, 0.3, lambda x: 3.0)
    plank_wall(Tr(x1 - 0.13, 0, 0) @ M_SIDE, y0, y1, 0.3, lambda x: 3.0)
    for x in (x0, x1): post(x, y0)
    beam_x(x0 - 0.25, x1 + 0.25, y0); beam_y(y0 - 0.2, y1, x0); beam_y(y0 - 0.2, y1, x1)
    gables = [(y0, 1)] + ([(y1, -1)] if W.back_gable else [])
    if W.back_gable:
        for x in (x0, x1): post(x, y1)
        plank_wall(Tr(0, y1 - 0.13, 0), x0, x1, 0.3, lambda x: 3.0); beam_x(x0 - 0.25, x1 + 0.25, y1)
    for yg, inward in gables:
        top = lambda x: W.ze + (W.zr - W.ze) * (1 - abs(x - W.xc) / (W.hw + W.ov)) \
            - W.sag * math.sin(math.pi * (1 - abs(x - W.xc) / (W.hw + W.ov))) - 0.12
        plank_wall(Tr(0, yg + 0.13 * inward, 0), x0 - 0.1, x1 + 0.1, 3.35, top, tone=0.0)
        zap = top(W.xc) - 0.15
        box("wood", (0.24, 0.22, zap - 3.35), Tr(W.xc, yg - 0.0 * inward, (zap + 3.35) / 2), 0.035, tone=0.6, long_axis=2)
        for sx in (-1, 1):
            beam_between("wood", (W.xc + sx * (W.hw - 0.25), yg, 3.4), (W.xc + sx * 0.1, yg, 3.35 + (zap - 3.35) * 0.62),
                         0.22, 0.2, 0.035, tone=0.6)
        box("wood", (2 * W.hw * 0.8, 0.22, 0.2), Tr(W.xc, yg, 3.35 + (zap - 3.35) * 0.45), 0.035, tone=0.6)
    for side in (-1, 1):
        S = lambda a, b, side=side: W.roof(a, b, side)
        Lb = math.hypot(W.hw + W.ov, W.zr - W.ze)
        slab("tiles", S, 22, 12, 0.18, tone=1.0, hidden=hidden_wing)
        tiles_on(S, W.y1 - W.y0 + W.ov, Lb, *W.tile, W.tone, hidden_wing)
        pts = [W.roof(0, b / 14, side) + V(0, -0.1, 0.06) for b in range(15)]
        pts = [pts[0] + (pts[0] - pts[1]) * 1.4 + V(0, 0, 0.12)] + pts + [pts[-1] + (pts[-1] - pts[-2]) * 2.2]
        roof_board(pts, V(0, 1, 0))
        if W.back_gable:
            pts = [W.roof(1, b / 14, side) + V(0, 0.1, 0.06) for b in range(15)]
            pts = pts + [pts[-1] + (pts[-1] - pts[-2]) * 2.2]
            roof_board(pts, V(0, 1, 0))
    ridge_caps([W.roof(i / 20, 1.0, 1) for i in range(21)], W.tone)
    dw, dhs, dha = W.door
    door((W.xc, y0 + 0.02, 0.3), dw, dhs, dha)
    hood(W.xc, y0 + 0.09, 0.3 + dhs + dha - 0.05, dw + 0.75, 1.05, 0.9)
    steps(W.xc, y0 - 0.2)

# ------------------------------------------------------------------ hand-painted materials (baked) and final materials
def sock(socks, ident): return next(s for s in socks if s.identifier == ident)
class G:
    def __init__(s, m):
        if m.node_tree is None: m.use_nodes = True
        s.nt = m.node_tree; s.N = s.nt.nodes; s.L = s.nt.links; s.N.clear()
    def node(s, t, **p):
        n = s.N.new(t)
        for k, v in p.items(): setattr(n, k, v)
        return n
    def put(s, sk, v):
        if isinstance(v, (int, float)): sk.default_value = v
        elif isinstance(v, tuple): sk.default_value = (*v, 1.0) if len(v) == 3 else v
        else: s.L.new(v, sk)
    def mix(s, fac, a, b, blend="MIX"):
        n = s.node("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        s.put(sock(n.inputs, "Factor_Float"), fac); s.put(sock(n.inputs, "A_Color"), a); s.put(sock(n.inputs, "B_Color"), b)
        return sock(n.outputs, "Result_Color")
    def mul(s, a, b): return s.mix(1.0, a, b, "MULTIPLY")
    def math(s, op, a, b=0.0, clamp=False):
        n = s.node("ShaderNodeMath", operation=op, use_clamp=clamp); s.put(n.inputs[0], a); s.put(n.inputs[1], b)
        return n.outputs[0]
    def lerp(s, t, a, b):              # a + (b - a)*t, scalars
        return s.math("ADD", s.math("MULTIPLY", t, b - a), a)
    def ramp(s, fac, stops, interp="LINEAR"):
        n = s.node("ShaderNodeValToRGB"); cr = n.color_ramp; cr.interpolation = interp
        while len(cr.elements) < len(stops): cr.elements.new(0.5)
        for e, (p, c) in zip(cr.elements, stops):
            e.position = p; e.color = (*c, 1.0) if len(c) == 3 else c
        s.put(n.inputs[0], fac); return n.outputs[0]
    def gray(s, v):
        n = s.node("ShaderNodeCombineColor"); s.put(n.inputs[0], v); s.put(n.inputs[1], v); s.put(n.inputs[2], v)
        return n.outputs[0]

def paint_material(name):
    m = bpy.data.materials.new(name + "_paint"); g = G(m)
    out = g.node("ShaderNodeOutputMaterial"); em = g.node("ShaderNodeEmission")
    g.L.new(em.outputs[0], out.inputs["Surface"])
    va = g.node("ShaderNodeVertexColor", layer_name="paint"); sep = g.node("ShaderNodeSeparateColor")
    g.L.new(va.outputs["Color"], sep.inputs[0])
    tint, edge, tone = sep.outputs["Red"], sep.outputs["Green"], sep.outputs["Blue"]
    uvn = g.node("ShaderNodeUVMap", uv_map="grain"); uv = uvn.outputs["UV"]
    xyz = g.node("ShaderNodeSeparateXYZ"); g.L.new(uv, xyz.inputs[0])
    ao = g.node("ShaderNodeAmbientOcclusion", samples=16); ao.inputs["Distance"].default_value = 0.9
    aoK = g.gray(g.lerp(ao.outputs["AO"], 0.42, 1.0))
    geo = g.node("ShaderNodeNewGeometry"); pz = g.node("ShaderNodeSeparateXYZ"); g.L.new(geo.outputs["Position"], pz.inputs[0])
    hK = g.gray(g.lerp(g.math("DIVIDE", pz.outputs["Z"], 1.8, clamp=True), 0.7, 1.0))
    def noise(scale, lo, hi, vec=uv, detail=3.0):
        n = g.node("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail
        g.L.new(vec, n.inputs["Vector"])
        return g.gray(g.lerp(n.outputs["Fac"], lo - (hi - lo) * 0.6, hi + (hi - lo) * 0.6))   # Fac ≈ 0,3–0,7
    tintK = lambda lo, hi: g.gray(g.lerp(tint, lo, hi))

    if name == "wood":
        base = g.mix(tone, (0.2, 0.075, 0.03), (0.58, 0.28, 0.09))
        mp = g.node("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (0.3, 1.0, 1.0); g.L.new(uv, mp.inputs["Vector"])
        wv = g.node("ShaderNodeTexWave", wave_type="BANDS", bands_direction="Y")
        for k, v in (("Scale", 2.2), ("Distortion", 9.0), ("Detail", 2.5), ("Detail Scale", 1.0)): wv.inputs[k].default_value = v
        g.L.new(mp.outputs[0], wv.inputs["Vector"])
        gk = g.ramp(wv.outputs["Fac"], [(0.0, (0.42, 0.42, 0.42)), (0.14, (0.78, 0.78, 0.78)), (0.3, (1.0, 1.0, 1.0)), (1.0, (1.06, 1.06, 1.06))])
        col = g.mul(g.mul(g.mul(base, gk), tintK(0.78, 1.15)), noise(1.2, 0.88, 1.08, mp.outputs[0]))
        hi = g.mix(tone, (0.6, 0.36, 0.17), (1.0, 0.68, 0.34))
        col = g.mix(g.math("MULTIPLY", edge, 0.9), col, hi)
        col = g.mul(g.mul(col, aoK), hK)
    elif name == "tiles":
        base = g.ramp(tone, [(0.0, (0.86, 0.24, 0.015)), (0.3, (0.42, 0.09, 0.05)), (0.8, (0.08, 0.03, 0.02))], "CONSTANT")
        grad = g.gray(g.lerp(xyz.outputs["Y"], 1.5, 0.5))
        col = g.mul(g.mul(g.mul(base, grad), tintK(0.8, 1.15)), noise(3.0, 0.9, 1.06))
        warm = g.mix(g.math("MULTIPLY", tint, 0.35), col, g.mul(col, (1.15, 1.05, 0.7)))
        hi = g.ramp(tone, [(0.0, (1.0, 0.6, 0.12)), (0.3, (0.8, 0.3, 0.16)), (0.8, (0.2, 0.09, 0.05))], "CONSTANT")
        col = g.mix(g.math("MULTIPLY", edge, 0.85), warm, hi)
        col = g.mul(col, aoK)
    elif name == "plaster":
        col = g.mul(g.mul((0.72, 0.62, 0.45), noise(1.3, 0.86, 1.05)), tintK(0.92, 1.05))
        col = g.mix(g.math("MULTIPLY", edge, 0.5), col, (0.85, 0.76, 0.58))
        col = g.mul(col, aoK)
    elif name == "stone":
        base = g.mix(tone, (0.34, 0.37, 0.36), (0.36, 0.42, 0.3))
        col = g.mul(g.mul(base, tintK(0.72, 1.2)), noise(2.5, 0.8, 1.1))
        col = g.mix(g.math("MULTIPLY", edge, 0.85), col, g.mul(base, (1.9, 1.9, 1.8)))
        col = g.mul(col, aoK)
    elif name == "metal":
        base = g.mul((0.13, 0.14, 0.17), tintK(0.85, 1.15))
        col = g.mix(g.math("MULTIPLY", edge, 0.9), g.mul(base, noise(3.0, 0.85, 1.1)), (0.52, 0.55, 0.6))
        col = g.mul(col, aoK)
    g.L.new(col, em.inputs["Color"])
    return m

FINAL = {"wood": dict(rough=0.78), "tiles": dict(rough=0.6), "plaster": dict(rough=0.92), "stone": dict(rough=0.85),
         "metal": dict(rough=0.45, metal=0.3)}
BAKE_RES = {"wood": 2048, "tiles": 2048, "plaster": 1024, "stone": 1024, "metal": 512}

def final_material(name, img=None):
    m = bpy.data.materials.new(name); g = G(m)
    out = g.node("ShaderNodeOutputMaterial"); b = g.node("ShaderNodeBsdfPrincipled")
    g.L.new(b.outputs[0], out.inputs["Surface"])
    if img is not None:
        tx = g.node("ShaderNodeTexImage"); tx.image = img; g.L.new(tx.outputs["Color"], b.inputs["Base Color"])
    p = FINAL.get(name, {})
    b.inputs["Roughness"].default_value = p.get("rough", 0.5); b.inputs["Metallic"].default_value = p.get("metal", 0.0)
    if name == "glass":
        b.inputs["Base Color"].default_value = (0.025, 0.018, 0.014, 1); b.inputs["Roughness"].default_value = 0.25
    if name == "glow":
        b.inputs["Base Color"].default_value = (1.0, 0.62, 0.22, 1)
        b.inputs["Emission Color"].default_value = (1.0, 0.6, 0.22, 1); b.inputs["Emission Strength"].default_value = 3.0
    return m

# ------------------------------------------------------------------ run
bpy.ops.wm.read_factory_settings(use_empty=True)
main_block()
for W in WINGS: wing_block(W)
chimney(-6.9, 1.3, 4.2, 7.4, 1.0)
chimney(6.5, 1.3, 5.5, 9.0, 1.05)
print(f"geometry built in {time.time() - T0:.1f}s")

objs = {}
for name, A in ACC.items():
    me = bpy.data.meshes.new(name); me.from_pydata(A["v"], [], A["f"])
    uv = me.uv_layers.new(name="grain"); uv.data.foreach_set("uv", [c for p in A["uv"] for c in p])
    ca = me.color_attributes.new("paint", "FLOAT_COLOR", "CORNER"); ca.data.foreach_set("color", [c for p in A["col"] for c in p])
    me.validate(); me.update()
    me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(50))
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); objs[name] = ob

sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 8 if FAST else 24
sc.render.bake.margin = 6
imgs = {}
for name, ob in objs.items():
    if name not in BAKE_RES: continue
    me = ob.data
    at = me.uv_layers.new(name="atlas"); me.uv_layers.active = at
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0015, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    pm = paint_material(name); me.materials.clear(); me.materials.append(pm)
    res = BAKE_RES[name] // (4 if FAST else 1)
    img = bpy.data.images.new(name + "_col", res, res, alpha=False)
    tx = pm.node_tree.nodes.new("ShaderNodeTexImage"); tx.image = img; pm.node_tree.nodes.active = tx
imgs_t = time.time()
for name, ob in objs.items():
    if name not in BAKE_RES: continue
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    t1 = time.time()
    bpy.ops.object.bake(type="EMIT", margin=6, use_clear=True)
    img = bpy.data.images[name + "_col"]
    img.filepath_raw = os.path.join(OUT, "tex", name + ".png"); img.file_format = "PNG"; img.save()
    imgs[name] = img
    print(f"bake {name} {img.size[0]}² {time.time() - t1:.1f}s")

for name, ob in objs.items():
    me = ob.data
    if "grain" in me.uv_layers: me.uv_layers.remove(me.uv_layers["grain"])
    if "paint" in me.color_attributes: me.color_attributes.remove(me.color_attributes["paint"])
    me.materials.clear(); me.materials.append(final_material(name, imgs.get(name)))

# measure
lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3); tris = 0; per = {}
for name, ob in objs.items():
    for v in ob.data.vertices:
        lo = Vector(map(min, lo, v.co)); hi = Vector(map(max, hi, v.co))
    ob.data.calc_loop_triangles(); per[name] = len(ob.data.loop_triangles); tris += per[name]
size = hi - lo
got = {"width": size.x, "depth": size.y, "height": size.z}
dims = {k: {"want": BRIEF["size_m"][k], "got": round(got[k], 3), "err": round((got[k] - BRIEF["size_m"][k]) / BRIEF["size_m"][k], 3)} for k in got}
manifest = {"name": BRIEF["name"], "dims": dims, "triangles": tris, "per_material": per, "tri_budget": BRIEF["tri_budget"],
            "bottom_z": round(lo.z, 3), "notes": BRIEF["notes"], "build_s": round(time.time() - T0, 1)}
json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=2, ensure_ascii=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, BRIEF["name"] + ".blend"))
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, BRIEF["name"] + ".glb"), export_format="GLB", export_yup=True,
                          export_apply=True, export_cameras=False, export_lights=False, export_image_format="WEBP",
                          export_image_quality=88)
print(json.dumps(manifest, ensure_ascii=False))
