# rig_character.py — headless Blender: build a humanoid skeleton for an UNRIGGED character mesh, skin it, export a GLB.
# Works on bipeds standing in T- or A-pose, plantigrade (human) or digitigrade (anthro animals), facing -Y, Z up, meters,
# feet at the origin (prepare_model.py produces exactly that).
#
#   blender -b --factory-startup --disable-autoexec -P rig_character.py -- <mesh.blend> <config.json> <out_dir> [--ref ref_joints.json]
#
# Writes: out_dir/rigged.blend, out_dir/character.glb, out_dir/rig_report.json (landmarks, weight checks, comparison
# with --ref when given). Bone names follow the VRM 1.0 humanoid list (hips, spine, chest, upperChest, neck, head,
# leftUpperArm ...), plus chains (tail_1.., hair_1.., ear.L_1..) and a prop socket (prop.R under rightHand).
#
# How: landmarks come from slices of the body mesh (no clicking), so the same script runs on another character; any
# landmark can be overridden in config "rig.landmarks". Weights: Blender bone heat per mesh group with only the bones
# that mesh may follow; clothing copies weights from the body (nearest surface), the way game studios skin clothes.

import bpy, bmesh, sys, os, json, math, heapq
from mathutils import Vector, Matrix
from mathutils.kdtree import KDTree

argv = sys.argv[sys.argv.index("--") + 1:]
src, cfg_path, out_dir = argv[0], argv[1], argv[2]
ref_path = argv[argv.index("--ref") + 1] if "--ref" in argv else None
cfg = json.load(open(cfg_path)); rc = cfg.get("rig", {})
os.makedirs(out_dir, exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=src)
report = {"landmarks": {}, "notes": []}

meshes_cfg = cfg["meshes"]
objs = {o.name: o for o in bpy.data.objects if o.type == "MESH"}
role = lambda o: meshes_cfg.get(o.name, {}).get("role", "body")
body_objs = [o for o in objs.values() if role(o) == "body"]
P = [o.matrix_world @ v.co for o in body_objs for v in o.data.vertices]
H = max(p.z for p in P)
V = lambda x, y, z: Vector((x, y, z))

def band(pts, axis, c, half):
    return [p for p in pts if abs(p[axis] - c) <= half]

def centroid(pts):
    n = len(pts)
    return sum(pts, Vector()) / n if n else None

def smooth(seq, k=2):
    out = []
    for i in range(len(seq)):
        w = seq[max(0, i - k): i + k + 1]
        out.append(sum(w) / len(w))
    return out

# ---------------------------------------------------------------- torso width, shoulder height, arms
def x_extent(pts):
    return (min(p.x for p in pts), max(p.x for p in pts)) if pts else (0, 0)

zs = [H * (0.30 + 0.005 * i) for i in range(int(0.55 / 0.005))]
widths = []
for z in zs:
    b = band(P, 2, z, H * 0.004)
    widths.append(x_extent(b)[1] - x_extent(b)[0] if b else 0)
# arms (T/A pose) make the silhouette jump in width: shoulder height = the band where the width is maximal
i_arm = max(range(len(zs)), key=lambda i: widths[i])
z_arm = zs[i_arm]
# torso half-width: just below the armpit, where the width falls back to the torso
i_tor = i_arm
while i_tor > 0 and widths[i_tor] > 0.45 * widths[i_arm]:
    i_tor -= 1
z_armpit = zs[i_tor]
tor_b = band(P, 2, zs[i_tor] - H * 0.02, H * 0.006)
tor_half = max(abs(p.x) for p in tor_b) if tor_b else H * 0.1
report["landmarks"]["_shoulder_band_z"] = z_arm
report["landmarks"]["_torso_half_width"] = tor_half

def arm_chain(sign):
    pts = [p for p in P if sign * p.x > tor_half * 1.05 and p.z > z_armpit - H * 0.02]
    xs = sorted(sign * p.x for p in pts)
    x_tip = xs[-1]
    step = H * 0.006
    cols, thick = [], []
    x = tor_half * 1.05
    while x < x_tip:
        b = [p for p in pts if abs(sign * p.x - x) <= step]
        if b:
            cols.append((x, centroid(b)))
            thick.append(max(p.z for p in b) - min(p.z for p in b) + max(p.y for p in b) - min(p.y for p in b))
        x += step
    thick = smooth(thick, 2)
    n = len(cols)
    # wrist = thinnest point in the outer 45-85 % of the arm (the hand widens after it)
    lo, hi = int(n * 0.55), int(n * 0.9)
    iw = min(range(lo, hi), key=lambda i: thick[i])
    wrist = cols[iw][1]
    sh_x = tor_half * rc.get("shoulder_x", 1.1)
    sh_c = centroid([p for p in pts if abs(sign * p.x - tor_half * 1.1) <= step * 2]) or wrist
    shoulder = V(sign * sh_x, sh_c.y, sh_c.z)
    elbow_t = rc.get("elbow_ratio", 0.44)
    elbow = shoulder.lerp(wrist, elbow_t)
    ce = min(cols, key=lambda c: abs(c[0] - sign * elbow.x * sign))
    elbow = V(elbow.x, ce[1].y + H * 0.006, ce[1].z)          # elbows sit slightly behind the arm center
    tip = centroid([p for p in pts if sign * p.x > x_tip - step * 2])
    return shoulder, elbow, wrist, tip, pts

# ---------------------------------------------------------------- legs
def crotch_height():
    # scan DOWN from the waist: the first band with no vertex near x=0 is the crotch. Scanning up from the feet stops
    # early when the knees touch (common on stylized and digitigrade legs).
    # A gap must also persist for 8 % of the height below it: bodies hidden under clothes are often hollow or sparse,
    # which makes single empty bands at the belly.
    eps = H * 0.012
    def gap(z):
        bb = band(P, 2, z, H * 0.004)
        return bool(bb) and not any(abs(p.x) < eps for p in bb)
    z = H * 0.62
    while z > H * 0.15:
        if gap(z) and all(gap(z - H * 0.008 * k) for k in range(1, 11)):
            return z
        z -= H * 0.004
    return H * 0.45

def leg_chain(sign, z_crotch):
    rows = []
    z = H * 0.01
    while z < z_crotch:
        b = [p for p in band(P, 2, z, H * 0.006) if sign * p.x > 0.0]
        if b:
            rows.append((z, centroid(b)))
        z += H * 0.006
    ys = smooth([c.y for _, c in rows], 2)
    zz = [z for z, _ in rows]
    # knee: most forward (min y) point in the upper 30-90 % of the leg; hock: most backward point below the knee
    i0, i1 = int(len(rows) * 0.30), int(len(rows) * 0.9)
    ik = min(range(i0, i1), key=lambda i: ys[i])
    ih = max(range(int(len(rows) * 0.05), max(int(len(rows) * 0.05) + 1, ik - 2)), key=lambda i: ys[i])
    ground_y = ys[0]
    digitigrade = (ys[ih] - min(ground_y, ys[ik])) > H * 0.025 and zz[ih] > H * 0.06
    hip = centroid([p for p in band(P, 2, z_crotch + H * 0.035, H * 0.01) if sign * p.x > tor_half * 0.25]) \
        or V(sign * tor_half * 0.5, 0, z_crotch)
    hip = V(sign * abs(hip.x) * 0.85, rows[-1][1].y, z_crotch + H * rc.get("hip_above_crotch", 0.07))
    knee = V(rows[ik][1].x, ys[ik] - H * 0.004, zz[ik])
    if digitigrade:
        hock = V(rows[ih][1].x, ys[ih] + H * 0.004, zz[ih])
    else:
        hock = V(rows[2][1].x, ys[2], H * 0.045)                    # ankle
    foot_pts = [p for p in P if sign * p.x > 0 and p.z < H * 0.035]
    toe_tip_y = min(p.y for p in foot_pts)
    ball = centroid([p for p in foot_pts if p.y < toe_tip_y + H * 0.05]) or hock
    ball = V(ball.x, ball.y + H * 0.01, max(ball.z, H * 0.012))
    toe_tip = V(ball.x, toe_tip_y, ball.z)
    return hip, knee, hock, ball, toe_tip, digitigrade

# ---------------------------------------------------------------- neck / head
def neck_head(z_sh):
    rows = []
    z = z_sh
    while z < H * 0.97:
        b = [p for p in band(P, 2, z, H * 0.004) if abs(p.x) < tor_half * 1.2]
        if b:
            rows.append((z, x_extent(b)[1] - x_extent(b)[0], centroid(b)))
        z += H * 0.004
    w = smooth([r[1] for r in rows], 2)
    i_n = min(range(len(rows) // 2), key=lambda i: w[i])               # narrowest in the lower half above the shoulders
    i_h = i_n
    while i_h < len(rows) - 1 and w[i_h] < w[i_n] * 1.25:
        i_h += 1
    neck = V(0, rows[i_n][2].y, rows[i_n][2].z - H * 0.02)
    head = V(0, rows[i_h][2].y, rows[i_h][2].z)
    return neck, head

# ---------------------------------------------------------------- geodesic chains (tail, hair, ears)
def geodesic_chain(o, root_pt, n_bones, tip_pick="far", region=None):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    mw = o.matrix_world
    co = [mw @ v.co for v in bm.verts]
    ok = [region(c) if region else True for c in co]
    start = min((i for i in range(len(co)) if ok[i]), key=lambda i: (co[i] - root_pt).length)
    # loose parts (hair strands, cards) are bridged to nearby vertices of other parts so the path can cross them
    kd = KDTree(len(co))
    for i, c in enumerate(co):
        kd.insert(c, i)
    kd.balance()
    bridge_r = H * 0.012
    dist = {start: 0.0}; prev = {}; pq = [(0.0, start)]
    while pq:
        d, i = heapq.heappop(pq)
        if d > dist.get(i, 1e9):
            continue
        nbr = [e.other_vert(bm.verts[i]).index for e in bm.verts[i].link_edges]
        nbr += [j for (_, j, _) in kd.find_range(co[i], bridge_r)]
        for j in nbr:
            if j == i or not ok[j]:
                continue
            nd = d + (co[i] - co[j]).length
            if nd < dist.get(j, 1e9):
                dist[j] = nd; prev[j] = i; heapq.heappush(pq, (nd, j))
    if tip_pick == "low":
        tip = min(dist, key=lambda i: co[i].z)
    elif tip_pick == "high":
        tip = max(dist, key=lambda i: co[i].z)
    else:
        tip = max(dist, key=lambda i: dist[i])
    dmax = dist[tip]
    # chain points: centroid of vertices binned by geodesic distance; follows the volume, not the surface path
    pts = []
    for k in range(n_bones + 1):
        t = k / n_bones
        sel = [co[i] for i, d in dist.items() if abs(d / dmax - t) <= 0.5 / n_bones]
        pts.append(centroid(sel) if sel else co[tip])
    pts[0] = root_pt.lerp(pts[0], 0.5)
    bm.free()
    return pts, {i: d / dmax for i, d in dist.items()}

# ================================================================= compute landmarks
L = report["landmarks"]
ov = rc.get("landmarks", {})
z_crotch = crotch_height()
L["_crotch_z"] = z_crotch
lsh, lel, lwr, ltip, larm_pts = arm_chain(+1)
rsh, rel, rwr, rtip, rarm_pts = arm_chain(-1)
lhip, lknee, lhock, lball, ltoe, digi = leg_chain(+1, z_crotch)
rhip, rknee, rhock, rball, rtoe, _ = leg_chain(-1, z_crotch)
L["_digitigrade"] = digi
neck, head = neck_head((lsh.z + rsh.z) / 2)
spine_y = centroid(band([p for p in P if abs(p.x) < tor_half], 2, z_crotch + H * 0.09, H * 0.01)).y
hips = V(0, spine_y, z_crotch + H * rc.get("hip_above_crotch", 0.07))
spine = V(0, spine_y, hips.z + H * 0.095)
chest = spine.lerp(neck, 0.38); chest.y = centroid(band([p for p in P if abs(p.x) < tor_half], 2, chest.z, H * 0.01)).y + H * 0.01
upper = spine.lerp(neck, 0.70); upper.y = centroid(band([p for p in P if abs(p.x) < tor_half], 2, upper.z, H * 0.01)).y + H * 0.012
head_top = V(0, head.y, H)
J = {
    "hips": hips, "spine": spine, "chest": chest, "upperChest": upper, "neck": neck, "head": head,
    "leftShoulder": V(tor_half * 0.4, upper.y, lsh.z - H * 0.006), "rightShoulder": V(-tor_half * 0.4, upper.y, rsh.z - H * 0.006),
    "leftUpperArm": lsh, "leftLowerArm": lel, "leftHand": lwr, "rightUpperArm": rsh, "rightLowerArm": rel, "rightHand": rwr,
    "leftUpperLeg": lhip, "leftLowerLeg": lknee, "leftFoot": lhock, "leftToes": lball,
    "rightUpperLeg": rhip, "rightLowerLeg": rknee, "rightFoot": rhock, "rightToes": rball,
}
sym = rc.get("mirror_from")          # "left" | "right": copy one side's limb landmarks to the other (symmetric characters)
if sym:
    o_ = "right" if sym == "left" else "left"
    for k in list(J):
        if k.startswith(sym):
            J[o_ + k[len(sym):]] = V(-J[k].x, J[k].y, J[k].z)
for k, v in ov.items():
    J[k] = Vector(v)
for k, v in J.items():
    L[k] = [round(c, 4) for c in v]

# ---------------------------------------------------------------- fingers (T-pose: fingers along ±X, thumb toward -Y)
def fingers(sign, wrist, tip, arm_pts):
    hand = [p for p in arm_pts if sign * (p.x - wrist.x) > 0]
    hl = abs(tip.x - wrist.x)
    knuck_x = wrist.x + sign * hl * 0.45
    out = {}
    # thumb: hand vertices most toward the front (-Y) in the first half of the hand
    th = [p for p in hand if sign * (p.x - wrist.x) < hl * 0.75]
    th_tip = min(th, key=lambda p: p.y)
    th_base = wrist.lerp(V(knuck_x, wrist.y, wrist.z), 0.25) + V(0, -H * 0.006, -H * 0.004)
    a = th_base; b = th_tip
    out["Thumb"] = [a, a.lerp(b, 0.36), a.lerp(b, 0.68), b]
    # four fingers: cluster the outer third of the hand by y (front to back = index .. little)
    tips = [p for p in hand if sign * (p.x - wrist.x) > hl * 0.62 and p.y > th_tip.y + H * 0.01]
    if len(tips) < 8:
        return out
    ys = sorted(p.y for p in tips)
    lo_y, hi_y = ys[int(len(ys) * 0.03)], ys[int(len(ys) * 0.97)]
    for k, name in enumerate(["Index", "Middle", "Ring", "Little"]):
        y0 = lo_y + (hi_y - lo_y) * k / 4; y1 = lo_y + (hi_y - lo_y) * (k + 1) / 4
        sel = [p for p in tips if y0 <= p.y <= y1]
        if not sel:
            continue
        far = max(sel, key=lambda p: sign * p.x)
        c = centroid(sel)
        base = V(knuck_x, c.y, c.z + H * 0.002)
        end = V(far.x, c.y, c.z)
        out[name] = [base, base.lerp(end, 0.4), base.lerp(end, 0.72), end]
    return out

hands = rc.get("finger_hands", ["left", "right"])     # a hand modeled closed around a prop keeps no finger bones
FING = {"left": fingers(+1, lwr, ltip, larm_pts) if "left" in hands else {},
        "right": fingers(-1, rwr, rtip, rarm_pts) if "right" in hands else {}}
# symmetric characters: mirror the clean hand's fingers (a hand posed around a prop, or partly hidden, detects badly)
if sym in ("left", "right"):
    o_ = "right" if sym == "left" else "left"
    if o_ in hands and FING[sym]:
        FING[o_] = {k: [V(-p.x, p.y, p.z) for p in pts] for k, pts in FING[sym].items()}

# ================================================================= armature
arm_data = bpy.data.armatures.new("rig"); arm = bpy.data.objects.new("rig", arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode="EDIT")
eb = arm_data.edit_bones
FWD = Vector((0, -1, 0)); UP = Vector((0, 0, 1))

def mk(name, h, t, parent=None, deform=True, connect=False):
    b = eb.new(name); b.head = h; b.tail = t
    d = (t - h).normalized()
    b.align_roll(UP if abs(d.dot(FWD)) > 0.8 else FWD)               # local Z toward the front (or up for front/back bones)
    if parent:
        b.parent = eb[parent]; b.use_connect = connect
    b.use_deform = deform
    return b

mk("hips", J["hips"], J["spine"])
mk("spine", J["spine"], J["chest"], "hips")
mk("chest", J["chest"], J["upperChest"], "spine", connect=True)
mk("upperChest", J["upperChest"], J["neck"], "chest", connect=True)
mk("neck", J["neck"], J["head"], "upperChest", connect=True)
mk("head", J["head"], head_top, "neck", connect=True)
for S, sg in (("left", 1), ("right", -1)):
    mk(f"{S}Shoulder", J[f"{S}Shoulder"], J[f"{S}UpperArm"], "upperChest")
    mk(f"{S}UpperArm", J[f"{S}UpperArm"], J[f"{S}LowerArm"], f"{S}Shoulder", connect=True)
    mk(f"{S}LowerArm", J[f"{S}LowerArm"], J[f"{S}Hand"], f"{S}UpperArm", connect=True)
    tipv = ltip if S == "left" else rtip
    hand_end = J[f"{S}Hand"].lerp(V(tipv.x, J[f"{S}Hand"].y, J[f"{S}Hand"].z), 0.42)
    mk(f"{S}Hand", J[f"{S}Hand"], hand_end, f"{S}LowerArm", connect=True)
    for fname, pts in FING[S].items():
        names = ["Metacarpal", "Proximal", "Distal"] if fname == "Thumb" else ["Proximal", "Intermediate", "Distal"]
        par = f"{S}Hand"
        for k, n in enumerate(names):
            mk(f"{S}{fname}{n}", pts[k], pts[k + 1], par, connect=k > 0); par = f"{S}{fname}{n}"
    mk(f"{S}UpperLeg", J[f"{S}UpperLeg"], J[f"{S}LowerLeg"], "hips")
    mk(f"{S}LowerLeg", J[f"{S}LowerLeg"], J[f"{S}Foot"], f"{S}UpperLeg", connect=True)
    mk(f"{S}Foot", J[f"{S}Foot"], J[f"{S}Toes"], f"{S}LowerLeg", connect=True)
    mk(f"{S}Toes", J[f"{S}Toes"], (ltoe if S == "left" else rtoe), f"{S}Foot", connect=True)
# prop socket: at the right palm, pointing along the fingers, not deforming
mk("prop.R", J["rightHand"] + V(-H * 0.035, 0, 0), J["rightHand"] + V(-H * 0.07, 0, 0), "rightHand", deform=False)

# chains from config
chain_bones = {}
bpy.ops.object.mode_set(mode="OBJECT")
chain_pts = {}
for ch in rc.get("chains", []):
    o = objs.get(ch["mesh"]) if ch.get("mesh") else None
    root = J[ch["parent"]] if ch.get("root") is None else Vector(ch["root"])
    if ch.get("root_offset"):
        root = root + Vector(ch["root_offset"]) * H
    region = None
    if ch.get("region") == "above_head_left":
        region = lambda c: c.z > J["head"].z + H * 0.03 and c.x > H * 0.015
    elif ch.get("region") == "above_head_right":
        region = lambda c: c.z > J["head"].z + H * 0.03 and c.x < -H * 0.015
    elif ch.get("region") == "behind_low":            # a tail that is part of the body mesh
        region = lambda c: c.y > J["hips"].y + H * 0.03 and c.z < J["spine"].z and abs(c.x) < H * 0.1
    elif ch.get("region") == "behind_head":
        region = lambda c: c.y > J["head"].y - H * 0.005
    src_obj = o if o else body_objs[0]
    pts, _ = geodesic_chain(src_obj, root, ch["bones"], ch.get("tip", "far"), region)
    chain_pts[ch["name"]] = pts
bpy.ops.object.mode_set(mode="EDIT")
for ch in rc.get("chains", []):
    pts = chain_pts[ch["name"]]
    par = ch["parent"]; names = []
    for k in range(ch["bones"]):
        n = f"{ch['name']}_{k + 1}"
        mk(n, pts[k], pts[k + 1], par, connect=k > 0); par = n; names.append(n)
    chain_bones[ch["name"]] = names
    report["landmarks"]["chain:" + ch["name"]] = [[round(c, 4) for c in p] for p in pts]
bpy.ops.object.mode_set(mode="OBJECT")

# ================================================================= skinning
def set_deform(allowed):
    for b in arm_data.bones:
        b.use_deform = b.name in allowed and b.name != "prop.R"

all_bones = [b.name for b in arm_data.bones]
chain_all = {n for v in chain_bones.values() for n in v}
groups = rc.get("mesh_bones", {})      # mesh role -> which bones it may follow

def heat(o, allowed):
    set_deform(allowed)
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for vg in list(o.vertex_groups):
        if not vg.name.startswith("ref:") and vg.name not in allowed:
            o.vertex_groups.remove(vg)

def bind_only(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_NAME")

body_chains = rc.get("body_chains", ["ear.L", "ear.R"])      # chains whose geometry is part of the body mesh
body_allowed = [b for b in all_bones if b not in chain_all or any(b.startswith(c + "_") for c in body_chains)]
for o in body_objs:
    heat(o, body_allowed)
for o in objs.values():
    r = role(o)
    if r == "tail":
        heat(o, ["hips"] + chain_bones.get("tail", []))
    elif r == "hair":
        heat(o, ["head"] + [n for k, v in chain_bones.items() if k.startswith("hair") for n in v])
    elif r == "head":
        bind_only(o)
        vg = o.vertex_groups.get("head") or o.vertex_groups.new(name="head")
        vg.add(list(range(len(o.data.vertices))), 1.0, "REPLACE")
    elif r == "prop":
        mw = o.matrix_world.copy()
        o.parent = arm; o.parent_type = "BONE"; o.parent_bone = "prop.R"
        o.matrix_world = mw

# clothing: copy weights from the body surface
for o in objs.values():
    if role(o) != "clothing":
        continue
    bind_only(o)
    for b in body_allowed:
        if not o.vertex_groups.get(b):
            o.vertex_groups.new(name=b)
    for bo in body_objs:
        m = o.modifiers.new("dt", "DATA_TRANSFER"); m.object = bo
        m.use_vert_data = True; m.data_types_verts = {"VGROUP_WEIGHTS"}
        m.vert_mapping = "POLYINTERP_NEAREST"
        m.layers_vgroup_select_src = "ALL"; m.layers_vgroup_select_dst = "NAME"
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
        bpy.ops.object.modifier_apply(modifier=m.name)
set_deform([b for b in all_bones if b != "prop.R"])

# fill vertices the heat solver left empty (small loose parts: teeth, claws, lashes) from the nearest weighted vertex
for o in objs.values():
    if role(o) == "prop":
        continue
    bone_vg = {vg.index for vg in o.vertex_groups if vg.name in all_bones}
    has = [any(g.group in bone_vg and g.weight > 0.01 for g in v.groups) for v in o.data.vertices]
    if all(has) or not any(has):
        continue
    kd = KDTree(sum(has))
    for v in o.data.vertices:
        if has[v.index]:
            kd.insert(v.co, v.index)
    kd.balance()
    fill = []
    for v in o.data.vertices:
        if not has[v.index]:
            _, j, _ = kd.find(v.co)
            fill.append((v.index, [(g.group, g.weight) for g in o.data.vertices[j].groups if g.group in bone_vg]))
    for vi, gs in fill:
        for gi, w in gs:
            o.vertex_groups[gi].add([vi], w, "REPLACE")
    report["notes"].append(f"{o.name}: {len(fill)} vertices filled from nearest weighted vertex")

# clean: max 4 influences, normalized, drop < 0.01, report gaps
checks = {}
for o in objs.values():
    if role(o) == "prop":
        continue
    bone_vg = {vg.index for vg in o.vertex_groups if vg.name in all_bones}
    unweighted = 0; maxinf = 0
    for v in o.data.vertices:
        gs = sorted([(g.weight, g.group) for g in v.groups if g.group in bone_vg and g.weight > 0.01], reverse=True)[:4]
        keep = {gi for _, gi in gs}
        for g in list(v.groups):
            if g.group in bone_vg and g.group not in keep:
                o.vertex_groups[g.group].remove([v.index])
        tot = sum(w for w, _ in gs)
        if tot <= 0:
            unweighted += 1
            continue
        for w, gi in gs:
            o.vertex_groups[gi].add([v.index], w / tot, "REPLACE")
        maxinf = max(maxinf, len(gs))
    checks[o.name] = {"verts": len(o.data.vertices), "unweighted": unweighted, "max_influences": maxinf}
report["weights"] = checks

# ================================================================= comparison with the source rig (answer key)
if ref_path:
    ref = json.load(open(ref_path))
    errs = {}
    for k, j in ref["joints"].items():
        b = arm_data.bones.get(k)
        if b:
            errs[k] = round((arm.matrix_world @ b.head_local - Vector(j["head"])).length * 100, 1)   # cm
    report["ref_joint_error_cm"] = dict(sorted(errs.items(), key=lambda kv: -kv[1]))
    # dominant-bone agreement per body vertex (ref groups were merged into the same standard names)
    def std(name):
        for c in ("tail", "hair", "ear.L", "ear.R"):
            if name.startswith(c):
                return c
        return name
    agree = {}; tot = {}
    for o in objs.values():
        if role(o) == "prop":
            continue
        idx = {vg.index: vg.name for vg in o.vertex_groups}
        for v in o.data.vertices:
            ours = [(g.weight, idx[g.group]) for g in v.groups if not idx[g.group].startswith("ref:")]
            refs = [(g.weight, idx[g.group][4:]) for g in v.groups if idx[g.group].startswith("ref:")]
            if not ours or not refs:
                continue
            a = std(max(ours)[1]); r = max(refs)[1]
            tot[r] = tot.get(r, 0) + 1; agree[r] = agree.get(r, 0) + (a == r)
    report["ref_dominant_agreement"] = {k: round(agree[k] / tot[k], 3) for k in sorted(tot, key=lambda k: -tot[k])}
    report["ref_dominant_agreement_all"] = round(sum(agree.values()) / max(1, sum(tot.values())), 3)

# remove answer-key groups before export
for o in objs.values():
    for vg in list(o.vertex_groups):
        if vg.name.startswith("ref:"):
            o.vertex_groups.remove(vg)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, "rigged.blend"))

# ================================================================= export GLB (Y up, skins, no animation, small textures)
sizes = cfg.get("texture_size", {})
for im in bpy.data.images:
    if im.size[0] == 0:
        continue
    tgt = sizes.get(os.path.basename(im.filepath), sizes.get("default", 1024))
    if im.size[0] > tgt:
        im.scale(tgt, int(tgt * im.size[1] / im.size[0]))
bpy.ops.export_scene.gltf(
    filepath=os.path.join(out_dir, "character.glb"), export_format="GLB", use_selection=False,
    export_skins=True, export_animations=False, export_morph=False, export_yup=True,
    export_image_format="WEBP", export_image_quality=82, export_apply=False)
json.dump(report, open(os.path.join(out_dir, "rig_report.json"), "w"), indent=1)
# skeleton.json: bone heads/tails in three.js space (glTF has no bone tails; spring chains and colliders need them)
to3 = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
json.dump({"joints": {b.name: {"h": to3(arm.matrix_world @ b.head_local), "t": to3(arm.matrix_world @ b.tail_local),
                               "p": b.parent.name if b.parent else None} for b in arm_data.bones}},
          open(os.path.join(out_dir, "skeleton.json"), "w"), separators=(",", ":"))
print("RIG", json.dumps({k: report[k] for k in report if k != "landmarks"}))
