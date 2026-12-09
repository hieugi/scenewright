# build_codefox.py — headless Blender: model a stylized anthro fox entirely from code (no external asset), in the
# T-pose, meters, facing -Y, Z up, so rig_character.py can rig it like any downloaded model.
#
#   blender -b --factory-startup --disable-autoexec -P build_codefox.py -- <shape.json> <out_dir>
#
# Method, the way a character artist blocks out a figure:
#  - body: a skin-modifier skeleton (ZSphere-like) with measured radii -> subdivision = one continuous, soft surface;
#  - head: a sphere shaped by smooth displacement fields (cranium, muzzle, cheeks, chin), cheek fluff tufts;
#  - anime eyes painted in code (numpy) on a texture, nose, brows; ears as curved, flattened cones;
#  - hair: tapered swept strands (bangs, side locks, a ponytail of clumps) over a hair cap;
#  - clothes as separate shells (cropped sweater with puffy sleeves and rib bands, shorts with side stripes);
#  - wrench: hard-surface parts with bevels, placed in the reference model's grip frame; the clips close the fingers on it.
# Proportions come from shape.json (joints measured on the reference model); the design is our own.

import bpy, bmesh, sys, os, json, math
import numpy as np
from mathutils import Vector, Matrix, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:]
shape_path, out_dir = argv[0], argv[1]
os.makedirs(out_dir, exist_ok=True)
SH = json.load(open(shape_path))
bpy.ops.wm.read_factory_settings(use_empty=True)

def B(p):                      # three.js (x, y up, z fwd) -> Blender (x, -z... ) : Blender = (x, -z, y)
    return Vector((p[0], -p[2], p[1]))
J = {k: B(v["h"]) for k, v in SH["joints"].items()}
JT = {k: B(v["t"]) for k, v in SH["joints"].items()}
V = Vector

# ---------------------------------------------------------------------------------------------- palette (sRGB)
PAL = {
    "fur": (0.56, 0.6, 0.67), "furDark": (0.4, 0.43, 0.5), "cream": (0.95, 0.92, 0.86), "sock": (0.16, 0.17, 0.21),
    "claw": (0.96, 0.95, 0.92), "nose": (0.08, 0.08, 0.1), "earIn": (0.93, 0.7, 0.72),
    "hair": (0.9, 0.91, 0.95), "hairShade": (0.66, 0.66, 0.8),
    "sweater": (0.88, 0.63, 0.2), "rib": (0.72, 0.48, 0.12), "band": (0.97, 0.93, 0.83),
    "shorts": (0.14, 0.18, 0.3), "stripe": (0.94, 0.94, 0.92), "steel": (0.62, 0.66, 0.7), "grip": (0.17, 0.42, 0.55),
}
def lin(c):
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)
def mix(a, b, t):
    t = max(0.0, min(1.0, t)); return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t)

def new_obj(name, me):
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def apply_mods(o):
    bpy.context.view_layer.objects.active = o
    for o2 in bpy.context.view_layer.objects: o2.select_set(o2 == o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def material(name, rough=0.8, metal=0.0, use_vc=True, image=None):
    m = bpy.data.materials.new(name)
    if m.node_tree is None: m.use_nodes = True  # Blender 6.0 drops use_nodes
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if image is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = image; t.extension = "EXTEND"; nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    elif use_vc:
        a = nt.nodes.new("ShaderNodeVertexColor"); a.layer_name = "Col"; nt.links.new(a.outputs["Color"], b.inputs["Base Color"])
    return m

def paint(o, fn):
    """vertex colors (linear) per corner from fn(world_pos, normal, vertex_index) -> sRGB tuple"""
    me = o.data
    if "Col" not in me.color_attributes:
        me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER")
    ca = me.color_attributes["Col"]
    mw = o.matrix_world
    cache = {}
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            if vi not in cache:
                v = me.vertices[vi]
                cache[vi] = lin(fn(mw @ v.co, (mw.to_3x3() @ v.normal).normalized(), vi))
            c = cache[vi]; ca.data[li].color = (c[0], c[1], c[2], 1.0)

def skin_mesh(name, verts, edges, radii, root=0, subsurf=2):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], edges, []); me.update()
    o = new_obj(name, me)
    m = o.modifiers.new("skin", "SKIN"); m.use_smooth_shade = True; m.branch_smoothing = 0.6
    sv = me.skin_vertices[0].data
    for i, r in enumerate(radii):
        sv[i].radius = (r[0], r[1]) if isinstance(r, (tuple, list)) else (r, r)
        sv[i].use_root = (i == root)
    s = o.modifiers.new("sub", "SUBSURF"); s.levels = subsurf; s.render_levels = subsurf
    apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o

def sweep(name, pts, radius, seg=12, up=V((0, 0, 1)), caps=True, flat=None):
    """tube along a polyline; radius(t) -> (r_side, r_up) ; flat: optional fixed 'up' axis per point for ribbons"""
    bm = bmesh.new(); rings = []
    n = len(pts)
    for i, p in enumerate(pts):
        t = i / (n - 1)
        d = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
        u = (flat[i] if flat else up).copy(); u = (u - d * u.dot(d)); u = u.normalized() if u.length > 1e-6 else V((1, 0, 0))
        s = d.cross(u).normalized()
        r1, r2 = radius(t)
        ring = [bm.verts.new(p + s * math.cos(a) * r1 + u * math.sin(a) * r2) for a in [k / seg * 2 * math.pi for k in range(seg)]]
        rings.append(ring)
    for i in range(n - 1):
        for k in range(seg):
            a, b = rings[i][k], rings[i][(k + 1) % seg]; c, d2 = rings[i + 1][(k + 1) % seg], rings[i + 1][k]
            bm.faces.new((a, b, c, d2))
    if caps:
        bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = new_obj(name, me)
    for pg in o.data.polygons: pg.use_smooth = True
    return o

def catmull(ctrl, per=6):
    out = []
    P = [ctrl[0]] + list(ctrl) + [ctrl[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(per):
            t = k / per; t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(ctrl[-1].copy())
    return out

def lerp(a, b, t): return a + (b - a) * t

# ============================================================================================== BODY (skin skeleton)
hips, spine, chest, upc, neck, headJ = J["hips"], J["spine"], J["chest"], J["upperChest"], J["neck"], J["head"]
vs, es, rs = [], [], []
def add(p, r, parent=None):
    vs.append(V(p)); rs.append(r)
    if parent is not None: es.append((parent, len(vs) - 1))
    return len(vs) - 1
# torso: pelvis bottom -> neck top (radii: side, front)
i_pel = add(hips + V((0, 0.0, -0.075)), (0.085, 0.075))
i_hip = add(hips + V((0, 0.0, 0.0)), (0.12, 0.098), i_pel)
i_wst = add(lerp(hips, spine, 1.0) + V((0, 0.0, 0.0)), (0.098, 0.084), i_hip)
i_bel = add(lerp(spine, chest, 0.5), (0.1, 0.088), i_wst)
i_che = add(chest + V((0, -0.01, 0)), (0.115, 0.1), i_bel)
i_upc = add(upc + V((0, -0.004, 0)), (0.104, 0.082), i_che)
i_nk0 = add(lerp(upc, neck, 0.75), (0.06, 0.055), i_upc)
i_nk1 = add(neck + V((0, 0.006, 0.05)), (0.052, 0.05), i_nk0)
# arms
arm_tips = {}
for S, sg in (("left", 1), ("right", -1)):
    sh, el, wr, ht = J[f"{S}UpperArm"], J[f"{S}LowerArm"], J[f"{S}Hand"], JT[f"{S}Hand"]
    i_cl = add(lerp(upc, sh, 0.45) + V((0, 0, 0.01)), (0.07, 0.06), i_upc)
    i_sh = add(sh, (0.056, 0.058), i_cl)
    i_bi = add(lerp(sh, el, 0.45), (0.05, 0.054), i_sh)
    i_el = add(el, (0.04, 0.042), i_bi)
    i_fa = add(lerp(el, wr, 0.4), (0.041, 0.04), i_el)
    i_wr = add(wr, (0.026, 0.03), i_fa)
    i_pa = add(lerp(wr, ht, 0.55), (0.024, 0.036), i_wr)
    arm_tips[S] = (i_wr, i_pa, wr, ht)
# fingers on both hands, open (palm down, fingers along +-X, spread across Y; thumb forward and down): the rig gives
# them bones and the clips close the right hand around the wrench (grip pose), as on the reference model
for S, sg in (("left", 1), ("right", -1)):
    wr, ht = J[f"{S}Hand"], JT[f"{S}Hand"]
    i_pa = arm_tips[S][1]
    for k, (dy, L, r) in enumerate([(-0.02, 0.07, 0.0105), (-0.006, 0.078, 0.011), (0.008, 0.072, 0.0105), (0.021, 0.06, 0.0095)]):
        base = ht + V((-0.005 * sg, dy, -0.002))
        p = i_pa
        for s in (0.0, 0.4, 0.75, 1.0):
            p = add(base + V((sg * L * s, dy * 0.25 * s, -0.012 * s * s)), (r * (1 - 0.25 * s), r * 0.85 * (1 - 0.25 * s)), p)
    p = arm_tips[S][0]
    for s, off in ((0.35, V((0.022, -0.026, -0.01))), (0.7, V((0.04, -0.045, -0.018))), (1.0, V((0.055, -0.058, -0.024)))):
        p = add(wr + V((off.x * sg, off.y, off.z)), (0.012 * (1.1 - 0.3 * s), 0.011 * (1.1 - 0.3 * s)), p)
# legs (digitigrade): hip, thigh, knee, shin, hock, metatarsus, ball, toes
for S, sg in (("left", 1), ("right", -1)):
    hp, kn, hk, bl = J[f"{S}UpperLeg"], J[f"{S}LowerLeg"], J[f"{S}Foot"], J[f"{S}Toes"]
    tp = JT[f"{S}Toes"]
    i0 = add(hp + V((0, 0, 0.02)), (0.082, 0.088), i_hip)
    i1 = add(lerp(hp, kn, 0.5) + V((0, -0.012, 0)), (0.078, 0.094), i0)
    i2 = add(kn, (0.052, 0.058), i1)
    i3 = add(lerp(kn, hk, 0.4) + V((0, 0.014, 0)), (0.056, 0.064), i2)
    i4 = add(hk, (0.034, 0.042), i3)
    i5 = add(lerp(hk, bl, 0.5), (0.032, 0.036), i4)
    i6 = add(bl + V((0, 0.004, 0.012)), (0.036, 0.04), i5)
    add(tp + V((0, 0.006, 0.006)), (0.03, 0.02), i6)
# tail: fluffy, along the measured chain
tail = [B(SH["joints"][f"tail_{i}"]["h"]) for i in range(1, 7)] + [B(SH["joints"]["tail_6"]["t"])]
tail[0] = tail[0] + V((0, -0.02, 0))
tr = [(0.035, 0.035), (0.075, 0.07), (0.098, 0.092), (0.105, 0.1), (0.095, 0.09), (0.07, 0.066), (0.02, 0.02)]
prev = i_hip
for i, (p, r) in enumerate(zip(tail, tr)):
    prev = add(p, r, prev if i else i_hip)

body = skin_mesh("Body", vs, es, rs, root=i_hip, subsurf=2)

# ============================================================================================== HEAD (metaballs)
# Metaballs blend soft volumes like clay pressed together: cranium, a tapering chain for the fox muzzle, cheeks, jaw.
hc = headJ + V((0, -0.012, 0.1))
# Metaballs are tuned for ~1-unit scenes: build at 10x and scale down. An isolated ellipsoid element of radius 1 and
# size s gives a half-width of about 0.57 s, so sizes below are half-widths in meters converted with that factor.
K = 10.0
mb = bpy.data.metaballs.new("headMB"); mb.resolution = 0.035; mb.render_resolution = 0.035; mb.threshold = 0.6
mbo = new_obj("headMB", mb)
def ball(p, hx, hy, hz, stiff=2.0):
    e = mb.elements.new(); e.type = "ELLIPSOID"; e.co = tuple((p - hc) * K); e.radius = 1.0; e.stiffness = stiff
    e.size_x, e.size_y, e.size_z = hx * K / 0.57, hy * K / 0.57, hz * K / 0.57
ball(hc + V((0, 0.01, 0.012)), 0.098, 0.092, 0.092)                      # cranium
ball(hc + V((0, -0.02, -0.028)), 0.08, 0.072, 0.062)                     # lower face
for dy, dz, hx, hy, hz in [(-0.075, -0.036, 0.048, 0.05, 0.04), (-0.11, -0.044, 0.034, 0.04, 0.03), (-0.14, -0.049, 0.022, 0.03, 0.021)]:
    ball(hc + V((0, dy, dz)), hx, hy, hz)                                  # fox muzzle, narrowing to the nose
for sg in (1, -1):
    ball(hc + V((sg * 0.064, -0.035, -0.042)), 0.045, 0.04, 0.036)        # cheeks
ball(hc + V((0, -0.075, -0.068)), 0.03, 0.04, 0.02)                       # jaw / chin
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
hm = bpy.data.meshes.new_from_object(mbo.evaluated_get(dg))
bpy.data.objects.remove(mbo)
hm.transform(Matrix.Translation(hc) @ Matrix.Scale(1 / K, 4))
head = new_obj("Head", hm)
rm = head.modifiers.new("rm", "REMESH"); rm.mode = "VOXEL"; rm.voxel_size = 0.0035
sm = head.modifiers.new("sm", "SMOOTH"); sm.factor = 0.6; sm.iterations = 4
dc = head.modifiers.new("dc", "DECIMATE"); dc.ratio = 0.2
apply_mods(head)
for p in head.data.polygons: p.use_smooth = True
head.data.uv_layers.new(name="UVMap")
hb = [v.co for v in head.data.vertices]
print("HEAD extent", [round(max(c[i] for c in hb) - min(c[i] for c in hb), 3) for i in range(3)], "front", round(min(c.y for c in hb), 3))
# cheek fluff: flat pointed blades sweeping out and down (anime fox cheeks)
tufts = []
for sg in (1, -1):
    for k, (dz, dy, L, ang) in enumerate([(-0.03, -0.02, 0.058, -0.35), (-0.055, -0.01, 0.05, -0.8), (-0.008, -0.025, 0.042, 0.05)]):
        base = hc + V((sg * 0.09, dy, dz))
        tip = base + V((sg * L * math.cos(ang), 0.01, L * math.sin(ang)))
        tufts.append(sweep(f"tuft{sg}{k}", catmull([base, lerp(base, tip, 0.55) + V((0, 0.004, 0.006)), tip], 4),
                           lambda t: (0.024 * (1 - t) ** 1.2 + 0.0008, 0.006 * (1 - t) + 0.0008), seg=8, up=V((0, 1, 0))))
# nose
bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1.0, location=tuple(hc + V((0, -0.168, -0.05))))
nose = bpy.context.active_object; nose.name = "Nose"; nose.scale = (0.017, 0.012, 0.012); bpy.ops.object.transform_apply(scale=True)
for p in nose.data.polygons: p.use_smooth = True

# ---------------------------------------------------------------------------------------------- anime eye texture
def eye_image(name, size=256):
    yy, xx = np.mgrid[0:size, 0:size] / (size - 1) * 2 - 1
    xx = xx; yy = -yy
    img = np.ones((size, size, 4), dtype=np.float32)
    sclera = np.array(lin((0.98, 0.98, 0.99)))
    img[..., :3] = sclera
    r = np.sqrt((xx * 1.0) ** 2 + ((yy + 0.05) * 0.85) ** 2)
    iris_c = np.array(lin((0.15, 0.55, 0.62))); iris_d = np.array(lin((0.05, 0.22, 0.32)))
    t = np.clip(r / 0.62, 0, 1)[..., None]
    grad = iris_d * (1 - (yy[..., None] * 0.5 + 0.5)) + iris_c * (yy[..., None] * 0.5 + 0.5)
    iris = grad * (0.75 + 0.25 * (1 - t))
    m = (r < 0.62)[..., None]
    img[..., :3] = np.where(m, iris, img[..., :3])
    ring = ((r > 0.56) & (r < 0.62))[..., None]
    img[..., :3] = np.where(ring, iris_d * 0.6, img[..., :3])
    pup = (np.sqrt(xx ** 2 + ((yy + 0.05) * 0.7) ** 2) < 0.26)[..., None]
    img[..., :3] = np.where(pup, np.array(lin((0.03, 0.04, 0.06))), img[..., :3])
    for cx, cy, rr in ((-0.22, 0.25, 0.15), (0.2, -0.28, 0.07)):
        hl = (np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) < rr)[..., None]
        img[..., :3] = np.where(hl, 1.0, img[..., :3])
    lid = ((yy > 0.66) & (np.abs(xx) < 0.98) | ((yy > 0.5) & (xx > 0.7)))[..., None]
    img[..., :3] = np.where(lid, np.array(lin((0.07, 0.07, 0.09))), img[..., :3])
    im = bpy.data.images.new(name, size, size, alpha=False)
    im.pixels.foreach_set(img[::-1].ravel()); im.pack()
    return im
EYE = eye_image("codefox_eye")
eyes = []
for sg in (1, -1):
    ec = hc + V((sg * 0.047, -0.088, 0.008))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=1.0, location=tuple(ec))
    e = bpy.context.active_object; e.name = f"Eye{sg}"
    e.scale = (0.03, 0.014, 0.038); e.rotation_euler = (0, 0, sg * 0.42)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # planar UV from the front (eye-local x, z)
    me = e.data; uv = me.uv_layers.active or me.uv_layers.new()
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = (0.5 + (co.x * sg * 0.94 + co.y * 0.35 * sg) / 0.064 * 0.5, 0.5 + co.z / 0.08)
    for p in me.polygons: p.use_smooth = True
    eyes.append(e)
# brows
brows = []
for sg in (1, -1):
    a = hc + V((sg * 0.022, -0.094, 0.06)); b = hc + V((sg * 0.07, -0.074, 0.07))
    brows.append(sweep(f"brow{sg}", catmull([a, lerp(a, b, 0.5) + V((0, -0.006, 0.006)), b], 4), lambda t: (0.006 * (1 - 0.6 * t), 0.003), seg=6))

# ---------------------------------------------------------------------------------------------- ears
ears = []
for E, sg in (("ear.L", 1), ("ear.R", -1)):
    b0 = B(SH["joints"][f"{E}_1"]["h"]); b1 = B(SH["joints"][f"{E}_2"]["h"]); tip = B(SH["joints"][f"{E}_2"]["t"])
    b0 = b0 + V((sg * 0.004, 0.0, -0.012))
    path = catmull([b0, b1, tip + V((sg * 0.006, 0, 0.012))], 6)
    ear = sweep(f"Ear{sg}", path, lambda t: (0.05 * (1 - t) ** 0.85 + 0.002, 0.02 * (1 - t) + 0.002), seg=14, up=V((0, -1, 0)))
    ears.append(ear)

# ---------------------------------------------------------------------------------------------- hair
hair_parts = []
crown = hc + V((0, 0.006, 0.03))
bpy.ops.mesh.primitive_uv_sphere_add(segments=40, ring_count=24, radius=1.0, location=(0, 0, 0))
cap = bpy.context.active_object; cap.name = "HairCap"
for v in cap.data.vertices:
    n = v.co.normalized()
    r = V((n.x * 0.112, n.y * 0.108, n.z * 0.106))
    if n.z < -0.2 and n.y < 0.2:            # keep the face open: pull the lower front inside the head
        r *= 0.86
    if n.y < -0.55 and n.z < 0.35:
        r *= 0.88
    v.co = r + crown
for p in cap.data.polygons: p.use_smooth = True
hair_parts.append(cap)
# bangs: flat pointed clumps from the crown, ending above the eyes, swept to the character's right
for k, (x, L, sweepx) in enumerate([(-0.07, 0.07, -0.03), (-0.035, 0.085, -0.035), (0.0, 0.09, -0.04), (0.035, 0.08, -0.03), (0.068, 0.065, -0.02)]):
    a = crown + V((x * 0.7, -0.05, 0.09)); m = crown + V((x * 1.0 + sweepx * 0.4, -0.112, 0.06)); t = crown + V((x * 1.05 + sweepx, -0.118, 0.095 - L))
    hair_parts.append(sweep(f"bang{k}", catmull([a, m, t], 6), lambda u: (0.03 * (1 - u) ** 0.9 + 0.001, 0.007 * (1 - u) + 0.001), seg=8, up=V((0, -1, 0.25))))
# side locks framing the face
for sg in (1, -1):
    a = crown + V((sg * 0.085, -0.04, 0.05)); m = crown + V((sg * 0.112, -0.06, -0.06)); t = crown + V((sg * 0.1, -0.05, -0.17))
    hair_parts.append(sweep(f"lock{sg}", catmull([a, m, t], 6), lambda u: (0.03 * (1 - u) ** 0.8 + 0.001, 0.008 * (1 - u) + 0.001), seg=8, up=V((sg, 0, 0))))
# ponytail: tie at the back of the head, then clumps following the measured hair chain
hp = [B(SH["joints"][f"hair_{i}"]["h"]) for i in range(1, 6)] + [B(SH["joints"]["hair_5"]["t"])]
tie = crown + V((0, 0.1, 0.02))
for k, (dx, dy, rs_, L) in enumerate([(0, 0, 1.0, 1.0), (0.03, 0.012, 0.7, 0.88), (-0.028, 0.01, 0.72, 0.92), (0.0, 0.03, 0.6, 0.8)]):
    pts = [tie] + [p + V((dx * (i / 5), dy * (i / 5) + 0.02, 0)) for i, p in enumerate(hp[1:])]
    pts = pts[:max(3, int(len(pts) * L) + 1)]
    path = catmull(pts, 6)
    hair_parts.append(sweep(f"tail{k}", path, lambda u, rs_=rs_: (rs_ * (0.035 + 0.035 * math.sin(min(1, u * 1.8) * math.pi / 2)) * (1 - u ** 2) + 0.003,
                                                                   rs_ * (0.028 + 0.022 * math.sin(min(1, u * 1.8) * math.pi / 2)) * (1 - u ** 2) + 0.003), seg=10, up=V((1, 0, 0))))
bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.011, location=tuple(tie))
tieo = bpy.context.active_object; tieo.name = "HairTie"; tieo.rotation_euler = (math.radians(70), 0, 0)
bpy.ops.object.transform_apply(rotation=True)

# ============================================================================================== CLOTHES (shells from the body)
# A garment is the body surface inside its region, pushed out along the normals: it fits the body everywhere and can
# be made baggy on purpose (puffy sleeves, loose hem), with rib bands and soft folds added by displacement.
def shell(name, region, offset, solid=0.005):
    me = body.data.copy(); o = new_obj(name, me)
    bm = bmesh.new(); bm.from_mesh(me)
    kill = [v for v in bm.verts if not region(v.co)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bm.normal_update()
    for v in bm.verts:
        v.co = v.co + v.normal * offset(v.co, v.normal)
    bm.to_mesh(me); bm.free()
    so = o.modifiers.new("so", "SOLIDIFY"); so.thickness = solid; so.offset = -1
    sm = o.modifiers.new("sm", "SMOOTH"); sm.factor = 0.5; sm.iterations = 3
    apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o
hemZ = lerp(spine, chest, 0.42).z
wristX = J["leftHand"].x - 0.012
def in_tail(c): return c.y > 0.08 and c.z < 0.9 and abs(c.x) < 0.14
def sweater_region(c):
    if in_tail(c): return False
    if abs(c.x) < 0.16: return hemZ < c.z < neck.z - 0.01
    return c.z > 0.98 and abs(c.x) < wristX
def sweater_off(c, n):
    ax = abs(c.x)
    if ax < 0.16:
        return 0.02 + 0.012 * smooth(hemZ + 0.08, hemZ, c.z) + 0.004 * math.sin(c.z * 90)
    t = (ax - 0.16) / (wristX - 0.16)
    puff = 0.016 + 0.034 * math.sin(min(1.0, t * 1.05) * math.pi) ** 1.4 * smooth(0.15, 0.55, t)
    folds = 0.0028 * math.sin(t * 30) * smooth(0.3, 0.6, t)
    cuff = smooth(0.9, 1.0, t)
    return puff * (1 - 0.65 * cuff) + folds
sweater = shell("Sweater", sweater_region, sweater_off)
waistZ = lerp(hips, spine, 0.85).z
def shorts_region(c):
    if in_tail(c) and c.z < waistZ - 0.03: return False
    return J["leftUpperLeg"].z - 0.11 < c.z < waistZ and abs(c.x) < 0.2
def shorts_off(c, n):
    return 0.016 + 0.012 * smooth(J["leftUpperLeg"].z - 0.05, J["leftUpperLeg"].z - 0.11, c.z)
shorts = shell("Shorts", shorts_region, shorts_off)
# rib rings: sweater hem and cuffs, shorts waistband, collar
def ring(name, center, axis, radius, tube, sx=1.0, sy=1.0):
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=tube, major_segments=36, minor_segments=8, location=tuple(center))
    o = bpy.context.active_object; o.name = name
    o.rotation_mode = "QUATERNION"; o.rotation_quaternion = V((0, 0, 1)).rotation_difference(axis)
    o.scale = (sx, sy, 1); bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    for p in o.data.polygons: p.use_smooth = True
    return o
rings = [ring("collar", lerp(upc, neck, 0.55) + V((0, 0.004, 0)), V((0, 0, 1)), 0.07, 0.02, 1.0, 0.9),
         ring("band", V((0, 0.0, waistZ - 0.006)), V((0, 0, 1)), 0.112, 0.01, 1.0, 0.86)]
for S, sg in (("left", 1), ("right", -1)):
    rings.append(ring(f"cuff{sg}", V((sg * (wristX - 0.008), J[f"{S}Hand"].y, J[f"{S}Hand"].z)), V((1, 0, 0)), 0.04, 0.011, 1.0, 1.0))
# turtleneck: a short tube over the neck, folded once
tn = sweep("turtleneck", [lerp(upc, neck, 0.45) + V((0, 0.004, 0)), lerp(upc, neck, 0.8) + V((0, 0.006, 0)), neck + V((0, 0.008, 0.035))],
           lambda t: (0.064 - 0.006 * t, 0.058 - 0.006 * t), seg=24, up=V((0, -1, 0)))
rings.append(tn)
rings.append(ring("roll", neck + V((0, 0.008, 0.03)), V((0, 0, 1)), 0.058, 0.014, 1.0, 0.92))     # folded top of the turtleneck
collar = rings[0]

# ============================================================================================== WRENCH (hard surface)
def box(name, size, loc, bevel=0.004):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.active_object; o.name = name
    o.scale = size; bpy.ops.object.transform_apply(scale=True)
    m = o.modifiers.new("bev", "BEVEL"); m.width = bevel; m.segments = 2; apply_mods(o); return o
def cyl(name, r, h, loc, verts=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc); o = bpy.context.active_object; o.name = name
    m = o.modifiers.new("bev", "BEVEL"); m.width = min(0.003, r * 0.3); m.segments = 2; apply_mods(o)
    for p in o.data.polygons: p.use_smooth = True
    return o
# built along local -Z (handle end at +0.05, head at -0.4), jaw opening toward local +Y; then oriented
parts = [cyl("w_grip", 0.017, 0.17, (0, 0, -0.03)), cyl("w_handle", 0.012, 0.2, (0, 0, -0.2)), cyl("w_nut", 0.019, 0.045, (0, 0.0, -0.315), 20),
         box("w_body", (0.034, 0.05, 0.075), (0, 0.0, -0.37)), box("w_jawfix", (0.03, 0.1, 0.022), (0, 0.04, -0.405)),
         box("w_jawmove", (0.028, 0.085, 0.02), (0, 0.045, -0.35)), cyl("w_cap", 0.019, 0.02, (0, 0, 0.06))]
mats_w = {"w_grip": "grip"}
for o in parts:
    paint(o, lambda p, n, i, o=o: PAL["grip"] if o.name == "w_grip" else (PAL["steel"] if o.name != "w_nut" else (0.3, 0.32, 0.35)))
bpy.ops.object.select_all(action="DESELECT")
for o in parts: o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]; bpy.ops.object.join(); wrench = bpy.context.active_object; wrench.name = "Wrench"
# place it in the reference model's grip frame (measured at rest): local -Z -> handle-to-head direction, local +Y -> jaw
# side, the point 13 cm from the handle end (local z = 0.07 - 0.13) on the grip point under the closing fingers
WF = SH["wrench"]
dz = V(WF["dir"]).normalized(); jy = V(WF["jaw"]); jy = (jy - dz * jy.dot(dz)).normalized()
Zw = -dz; Yw = jy; Xw = Yw.cross(Zw).normalized()
R3 = Matrix((Xw, Yw, Zw)).transposed()
wrench.rotation_mode = "QUATERNION"; wrench.rotation_quaternion = R3.to_quaternion()
wrench.location = V(WF["grip"]) - R3 @ V((0, 0, 0.07 - WF["grip_from_handle_end"]))
bpy.ops.object.select_all(action="DESELECT"); wrench.select_set(True); bpy.context.view_layer.objects.active = wrench
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

# ============================================================================================== COLORS
def body_color(p, n, i):
    z = p.z
    c = PAL["fur"]
    # cream chest/belly and inner thighs (front), cream muzzle handled on the head
    front = smooth(-0.15, -0.65, n.y)
    if 0.62 < z < 1.2 and abs(p.x) < 0.09:
        c = mix(c, PAL["cream"], front * smooth(0.62, 0.7, z))
    # socks from just above the knee, with a jagged fur edge
    edge = 0.5 + 0.03 * math.sin(math.atan2(p.y, p.x) * 7)
    if z < 0.56: c = mix(c, PAL["sock"], smooth(edge, edge - 0.04, z))
    # forearm / hand gloves (dark), claws
    if abs(p.x) > 0.47 and z > 0.9: c = mix(c, PAL["sock"], smooth(0.47, 0.5, abs(p.x)))
    if abs(p.x) > 0.64 and z > 0.9: c = mix(c, PAL["claw"], smooth(0.64, 0.68, abs(p.x)))
    if z < 0.03 and p.y < -0.02: c = mix(c, PAL["claw"], smooth(-0.02, -0.05, p.y))
    # tail: darker top, cream tip
    if p.y > 0.1 and 0.25 < z < 0.85 and abs(p.x) < 0.13:
        tip = smooth(0.42, 0.62, p.y) * smooth(0.48, 0.58, z)
        c = mix(mix(PAL["fur"], PAL["furDark"], 0.4), PAL["cream"], tip)
    return c
paint(body, body_color)
def head_color(p, n, i):
    d = p - hc
    c = mix(mix(PAL["fur"], PAL["cream"], 0.35), PAL["furDark"], smooth(0.05, 0.11, d.z) * 0.35)
    muzzle = smooth(-0.06, -0.12, d.y) * smooth(0.02, -0.03, d.z)
    cheek = smooth(0.05, 0.1, abs(d.x)) * smooth(0.0, -0.05, d.z)
    c = mix(c, PAL["cream"], max(muzzle, cheek, smooth(-0.04, -0.09, d.z)))
    if d.y < -0.15 and d.z < -0.02: c = mix(c, (0.55, 0.45, 0.45), smooth(-0.03, -0.045, d.z) * 0.6)   # mouth line shade
    return c
paint(head, head_color)
for t in tufts: paint(t, lambda p, n, i: PAL["cream"])
paint(nose, lambda p, n, i: PAL["nose"])
for b_ in brows: paint(b_, lambda p, n, i: PAL["hairShade"])
for e in ears:
    paint(e, lambda p, n, i: PAL["sock"] if p.z > 1.49 else (PAL["earIn"] if n.y < -0.3 else PAL["fur"]))
for h in hair_parts:
    paint(h, lambda p, n, i: mix(PAL["hair"], PAL["hairShade"], 0.5 * smooth(0.3, -0.6, n.z) + 0.3 * smooth(1.2, 0.8, p.z)))
paint(tieo, lambda p, n, i: (0.85, 0.3, 0.32))
def sweater_color(p, n, i):
    c = PAL["sweater"]
    if 1.02 < p.z < 1.065 and abs(p.x) < 0.17: c = PAL["band"]                               # chest band
    if abs(p.x) < 0.17 and p.y < -0.05 and 0.93 < p.z < 1.0 and abs(p.x) < 0.035: c = PAL["band"]   # small emblem
    return mix(c, PAL["rib"], 0.12 * (0.5 + 0.5 * math.sin(p.z * 260)))                    # knit ribs
paint(sweater, sweater_color)
for r_ in rings:
    paint(r_, lambda p, n, i, r_=r_: PAL["stripe"] if r_.name == "band" else PAL["rib"])
def shorts_color(p, n, i):
    c = PAL["shorts"]
    if abs(p.x) > 0.1 and abs(n.x) > 0.9: c = PAL["stripe"]                                  # side stripes
    return c
paint(shorts, shorts_color)

# ============================================================================================== materials + join by role
M_FUR = material("CF_Fur", 0.82); M_CLOTH = material("CF_Cloth", 0.9); M_HAIR = material("CF_Hair", 0.55)
M_EYE = material("CF_Eye", 0.25, use_vc=False, image=EYE); M_STEEL = material("CF_Steel", 0.35, 0.8); M_NOSE = material("CF_Nose", 0.3)
def setmat(objs, m):
    for o in objs:
        o.data.materials.clear(); o.data.materials.append(m)
setmat([body], M_FUR); setmat([head] + tufts + ears, M_FUR); setmat([nose] + brows, M_NOSE)
setmat(eyes, M_EYE); setmat(hair_parts + [tieo], M_HAIR); setmat([sweater, shorts] + rings, M_CLOTH); setmat([wrench], M_STEEL)

def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); o = bpy.context.active_object; o.name = name; o.data.name = name
    return o
head_all = join(eyes + [head] + tufts + [nose] + brows, "Head")   # eyes first: join keeps the active object's UV data
ears_all = join(ears, "Ears")
hair_all = join(hair_parts + [tieo], "Hair")
band_rings = [r_ for r_ in rings if r_.name == "band"]; top_rings = [r_ for r_ in rings if r_.name != "band"]
cloth_top = join([sweater] + top_rings, "Sweater")
shorts = join([shorts] + band_rings, "Shorts")
# body + ears share the fur and get weights together; ears are separate pieces of the body mesh for the rig
body_all = join([body, ears_all], "Body")

# bake every object transform into its mesh (joined objects keep the first part's origin, e.g. an eye center)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
# anime proportions: head and hair 10 % larger, scaled about the top of the neck
HS = 1.1
pivot = neck + V((0, 0.0, 0.03))
Sm = Matrix.Translation(pivot) @ Matrix.Scale(HS, 4) @ Matrix.Translation(-pivot)
for o in (head_all, hair_all):
    o.data.transform(Sm); o.data.update()
# outward normals everywhere: swept strands and joined parts can come out inside-out, which three.js draws dark
# (Cycles shades both sides, so the renders here would not show it)
for o in bpy.data.objects:
    if o.type != "MESH": continue
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); o.data.update()
stats = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH"}
stats["total"] = sum(stats.values())
json.dump(stats, open(os.path.join(out_dir, "codefox_stats.json"), "w"), indent=1)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, "mesh.blend"))
print("CODEFOX", json.dumps(stats))
