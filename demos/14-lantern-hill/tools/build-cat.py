# Lantern Hill: builds the round watercolour cat as one smooth skinned mesh and exports assets/cat.glb.
# Run: blender -b --factory-startup --disable-autoexec --python tools/build-cat.py -- assets/cat.glb
#
# Shape (Blender units = metres, Z up, the cat faces -Y, which the glTF exporter turns into +Z forward, Y up):
#   an almost perfect ball (the body is the head), two small triangular ears, a short curled tail, four paw bumps.
# The primitives are joined by a voxel remesh (one surface, no seams), smoothed, then decimated to <= 8k triangles.
# Skin weights come from the same primitives (soft nearest-primitive weights), so they are clean by construction.
# The face (bead eyes and the small "w" mouth) is a second small mesh weighted 100 % to the body bone; the two stubby
# front arms are a third mesh, each 100 % on its arm bone (arm.L / arm.R, children of body).
# No textures and no vertex colours: js/cat.js paints the coat in code from the bind-pose position.
# The constants below are mirrored in js/cat.js (CAT_SHAPE); change both together.
import bpy, bmesh, math, sys
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else 'assets/cat.glb'
MAX_TRIS = 8000

# ---- shape constants (metres) ----------------------------------------------------------------------
BODY_C = Vector((0.0, 0.0, 0.272))          # ball centre
BODY_R = Vector((0.256, 0.25, 0.252))       # ball radii x (width), y (depth), z (height): round (round 4: no loaf)
PAWS = {                                    # paw bump centres (x, y, z), radius 0.045, bottoms touch the ground
    'paw.FL': Vector((0.1, -0.112, 0.041)), 'paw.FR': Vector((-0.1, -0.112, 0.041)),
    'paw.BL': Vector((0.104, 0.1, 0.041)), 'paw.BR': Vector((-0.104, 0.1, 0.041)),
}
PAW_R = 0.041
EAR_TILT = math.radians(36)                 # ear base direction from straight up, sideways
EAR_BASE_R, EAR_H, EAR_FLAT = 0.084, 0.136, 0.42
TAIL_PTS = [Vector(p) for p in [(0.07, 0.205, 0.12), (0.095, 0.275, 0.115), (0.115, 0.32, 0.15), (0.12, 0.33, 0.21),
                                (0.115, 0.31, 0.26), (0.105, 0.275, 0.285)]]
TAIL_R = [0.042, 0.038, 0.034, 0.031, 0.028, 0.024]
EYE_X, EYE_Z, EYE_R = 0.098, 0.262, 0.021
MOUTH_Z = 0.222
# stubby front arms (round 2): a rounded stub on each side, a little forward and below the middle. A separate mesh whose
# shoulder end is sunk into the ball, so the joint stays hidden when the arm swings or is raised over the head.
ARM_Z, ARM_FWD, ARM_LEN, ARM_R = 0.15, 0.15, 0.105, 0.052   # round 3: short nubs, low, near the chin


def arm_frame(side):
    s = 1 if side == 'L' else -1
    d = Vector((s * 0.5, -0.55, -0.65)).normalized()             # forward, down, a little outward
    x = s * BODY_R.x * math.sqrt(max(0.0, 1 - (ARM_FWD / BODY_R.y) ** 2 - ((ARM_Z - BODY_C.z) / BODY_R.z) ** 2))
    shoulder = Vector((x, -ARM_FWD, ARM_Z)) - d * 0.03                     # sunk 3 cm inside the surface
    return shoulder, d


def ellipsoid_front(x, z, off=0.0):
    """Point on the front (-Y) of the body ellipsoid at (x, z), pushed `off` metres along the normal."""
    u, w = x / BODY_R.x, (z - BODY_C.z) / BODY_R.z
    yy = -BODY_R.y * math.sqrt(max(0.0, 1 - u * u - w * w))
    p = Vector((x, yy, z))
    n = Vector(((p.x - BODY_C.x) / BODY_R.x ** 2, (p.y - BODY_C.y) / BODY_R.y ** 2, (p.z - BODY_C.z) / BODY_R.z ** 2)).normalized()
    return p + n * off, n


def ear_frame(side):
    s = 1 if side == 'L' else -1
    d = Vector((s * math.sin(EAR_TILT), -0.12, math.cos(EAR_TILT))).normalized()     # outward, a little forward
    # base point on the ellipsoid along d from the centre
    t = 1 / math.sqrt((d.x / BODY_R.x) ** 2 + (d.y / BODY_R.y) ** 2 + (d.z / BODY_R.z) ** 2)
    base = BODY_C + d * (t - 0.022)
    return base, d


# ---- clean scene -----------------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def add_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def sphere(name, c, r, seg=32):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=seg // 2, radius=1.0)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ Matrix.Diagonal((r.x, r.y, r.z, 1)) if isinstance(r, Vector)
                        else Matrix.Translation(c) @ Matrix.Scale(r, 4), verts=bm.verts)
    return add_obj(name, bm)


def ear(name, side):
    base, d = ear_frame(side)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=EAR_BASE_R, radius2=0.004, depth=EAR_H)
    bmesh.ops.translate(bm, vec=Vector((0, 0, EAR_H / 2)), verts=bm.verts)            # base at z = 0
    bmesh.ops.scale(bm, vec=Vector((1, EAR_FLAT, 1)), verts=bm.verts)                # flat triangle seen from the front
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(base) @ rot, verts=bm.verts)
    return add_obj(name, bm), base, d


# ---- primitives ------------------------------------------------------------------------------------
parts = [sphere('body', BODY_C, BODY_R, 48)]
ears = {}
for s in 'LR':
    ob, base, d = ear('ear.' + s, s)
    parts.append(ob); ears[s] = (base, d)
for name, c in PAWS.items():
    parts.append(sphere(name, c, Vector((PAW_R, PAW_R * 1.15, PAW_R * 0.9)), 20))
# tail: overlapping spheres along the curl, densified so the remesh gives a round tube
tail_samples = []
for i in range(len(TAIL_PTS) - 1):
    for k in range(4):
        f = k / 4
        tail_samples.append((TAIL_PTS[i].lerp(TAIL_PTS[i + 1], f), TAIL_R[i] + (TAIL_R[i + 1] - TAIL_R[i]) * f))
tail_samples.append((TAIL_PTS[-1], TAIL_R[-1]))
for i, (c, r) in enumerate(tail_samples):
    parts.append(sphere(f'tail_{i}', c, r, 16))

bpy.ops.object.select_all(action='DESELECT')
for ob in parts:
    ob.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
cat = bpy.context.active_object
cat.name = 'cat_body'

# ---- one surface: voxel remesh, smooth, decimate -----------------------------------------------------
rm = cat.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.0055; rm.adaptivity = 0.0
sm = cat.modifiers.new('smooth', 'CORRECTIVE_SMOOTH'); sm.iterations = 6; sm.smooth_type = 'SIMPLE'; sm.use_only_smooth = True
bpy.ops.object.modifier_apply(modifier='remesh')
bpy.ops.object.modifier_apply(modifier='smooth')
lap = cat.modifiers.new('lap', 'LAPLACIANSMOOTH'); lap.iterations = 4; lap.lambda_factor = 0.4
bpy.ops.object.modifier_apply(modifier='lap')
tris_now = sum(len(p.vertices) - 2 for p in cat.data.polygons)
dec = cat.modifiers.new('dec', 'DECIMATE'); dec.ratio = min(1.0, (MAX_TRIS - 1600) / max(1, tris_now)); dec.use_collapse_triangulate = True
bpy.ops.object.modifier_apply(modifier='dec')
for p in cat.data.polygons:
    p.use_smooth = True

# ---- face mesh: bead eyes and the "w" mouth --------------------------------------------------------
fbm = bmesh.new()
for s in (1, -1):
    p, n = ellipsoid_front(s * EYE_X, EYE_Z, EYE_R * 0.25)
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=14, v_segments=8, radius=EYE_R)
    bmesh.ops.scale(tmp, vec=Vector((1, 1, 0.55)), verts=tmp.verts)                  # flattened along its normal
    rot = Vector((0, 0, 1)).rotation_difference(n).to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(p) @ rot, verts=tmp.verts)
    me = bpy.data.meshes.new('tmp'); tmp.to_mesh(me); tmp.free(); fbm.from_mesh(me); bpy.data.meshes.remove(me)
# mouth: two small arcs meeting in the middle (a "w"), a thin tube laid on the surface
arc = []
for side in (-1, 1):
    for k in range(9):
        a = math.pi * k / 8
        x = side * (0.0115 - 0.0115 * math.cos(a))
        z = MOUTH_Z - 0.0085 * math.sin(a)
        arc.append((x, z))
arc = arc[:9][::-1] + arc[9:]
for (x0, z0), (x1, z1) in zip(arc, arc[1:]):
    p0, _ = ellipsoid_front(x0, z0, 0.0015); p1, n1 = ellipsoid_front(x1, z1, 0.0015)
    seg = p1 - p0
    if seg.length < 1e-6:
        continue
    tmp = bmesh.new()
    bmesh.ops.create_cone(tmp, cap_ends=True, segments=6, radius1=0.0022, radius2=0.0022, depth=seg.length + 0.002)
    rot = Vector((0, 0, 1)).rotation_difference(seg.normalized()).to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation((p0 + p1) / 2) @ rot, verts=tmp.verts)
    me = bpy.data.meshes.new('tmp'); tmp.to_mesh(me); tmp.free(); fbm.from_mesh(me); bpy.data.meshes.remove(me)
face = add_obj('cat_face', fbm)

# ---- arms mesh --------------------------------------------------------------------------------------
abm = bmesh.new()
arm_ranges = {}
for side in 'LR':
    sh, d = arm_frame(side)
    tmp = bmesh.new()
    bmesh.ops.create_uvsphere(tmp, u_segments=16, v_segments=10, radius=1.0)
    bmesh.ops.scale(tmp, vec=Vector((ARM_R, ARM_R * 0.95, ARM_LEN * 0.6)), verts=tmp.verts)    # a round nub
    rot = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
    bmesh.ops.transform(tmp, matrix=Matrix.Translation(sh + d * (ARM_LEN * 0.55)) @ rot, verts=tmp.verts)
    me = bpy.data.meshes.new('tmp'); tmp.to_mesh(me); tmp.free()
    n0 = len(abm.verts); abm.from_mesh(me); bpy.data.meshes.remove(me)
    abm.verts.ensure_lookup_table(); arm_ranges[side] = (n0, len(abm.verts))
arms = add_obj('cat_arms', abm)
for p in arms.data.polygons:
    p.use_smooth = True
for p in face.data.polygons:
    p.use_smooth = True

# ---- armature ---------------------------------------------------------------------------------------
arm_data = bpy.data.armatures.new('cat_rig')
rig = bpy.data.objects.new('cat_rig', arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def bone(name, head, tail, parent=None):
    b = eb.new(name); b.head = Vector(head); b.tail = Vector(tail)
    if parent:
        b.parent = eb[parent]
    return b


bone('root', (0, 0, 0), (0, -0.12, 0))
bone('body', (0, 0, 0.0), (0, 0, BODY_C.z * 1.6), 'root')               # head at the ground: squash pivots on the floor
for s in 'LR':
    base, d = ears[s]
    bone('ear.' + s, base, base + d * EAR_H, 'body')
bone('tail.1', TAIL_PTS[0], TAIL_PTS[2], 'body')
for side in 'LR':
    sh, d = arm_frame(side)
    bone('arm.' + side, sh, sh + d * ARM_LEN, 'body')
bone('tail.2', TAIL_PTS[2], TAIL_PTS[4], 'tail.1')
bone('tail.3', TAIL_PTS[4], TAIL_PTS[5] + (TAIL_PTS[5] - TAIL_PTS[4]) * 0.6, 'tail.2')
for name, c in PAWS.items():
    bone(name, (c.x, c.y, 0.0), (c.x, c.y - 0.06, 0.0), 'root')
bpy.ops.object.mode_set(mode='OBJECT')

# ---- skin weights from the primitives (soft nearest primitive, <= 4 influences) --------------------------


def seg_dist(p, a, b):
    ab = b - a; t = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-12, ab.dot(ab))))
    return (p - (a + ab * t)).length, t


def ellipsoid_dist(p):
    q = Vector(((p.x - BODY_C.x) / BODY_R.x, (p.y - BODY_C.y) / BODY_R.y, (p.z - BODY_C.z) / BODY_R.z))
    return (q.length - 1.0) * min(BODY_R)


def influences(p):
    out = {'body': ellipsoid_dist(p)}
    for s in 'LR':
        base, d = ears[s]
        dd, t = seg_dist(p, base, base + d * EAR_H)
        out['ear.' + s] = dd - EAR_BASE_R * EAR_FLAT * (1 - t) - 0.015 * (1 - t) + 0.012
    for name, c in PAWS.items():
        out[name] = (p - c).length - PAW_R
    # tail: distance to the polyline, split between the three tail bones by the arc parameter
    best, bu = 1e9, 0.0
    n = len(TAIL_PTS) - 1
    for i in range(n):
        dd, t = seg_dist(p, TAIL_PTS[i], TAIL_PTS[i + 1])
        r = TAIL_R[i] + (TAIL_R[i + 1] - TAIL_R[i]) * t
        if dd - r < best:
            best, bu = dd - r, (i + t) / n
    tw = {'tail.1': max(0.0, 1 - abs(bu * 3 - 0.5) / 1.0), 'tail.2': max(0.0, 1 - abs(bu * 3 - 1.5) / 1.0),
          'tail.3': max(0.0, 1 - abs(bu * 3 - 2.6) / 1.0)}
    return out, best, tw


SOFT = 0.012
groups = {}
for name in ['body', 'ear.L', 'ear.R', 'tail.1', 'tail.2', 'tail.3'] + list(PAWS):
    groups[name] = cat.vertex_groups.new(name=name)
stats = {'unweighted': 0, 'maxInfluences': 0}
for v in cat.data.vertices:
    d, tail_d, tw = influences(v.co)
    w = {k: math.exp(-max(0.0, dv) / SOFT) for k, dv in d.items()}
    tsum = sum(tw.values()) or 1
    wt = math.exp(-max(0.0, tail_d) / SOFT)
    for k, x in tw.items():
        w[k] = wt * x / tsum
    # the body owns its own surface: anything clearly on the ball stays body
    if d['body'] < -0.004:
        w['body'] += 3.0
    total = sum(w.values())
    items = sorted(((x / total, k) for k, x in w.items()), reverse=True)[:4]
    items = [(x, k) for x, k in items if x >= 0.01]
    s = sum(x for x, _ in items)
    if not items:
        stats['unweighted'] += 1
        items, s = [(1.0, 'body')], 1.0
    stats['maxInfluences'] = max(stats['maxInfluences'], len(items))
    for x, k in items:
        groups[k].add([v.index], x / s, 'REPLACE')
for side in 'LR':
    g = arms.vertex_groups.new(name='arm.' + side)
    g.add(list(range(*arm_ranges[side])), 1.0, 'REPLACE')
fg = face.vertex_groups.new(name='body')
fg.add([v.index for v in face.data.vertices], 1.0, 'REPLACE')

for ob in (cat, face, arms):
    ob.parent = rig
    m = ob.modifiers.new('armature', 'ARMATURE'); m.object = rig

# ---- materials (named only; colour is painted in js/cat.js) ------------------------------------------
fur = bpy.data.materials.new('cat_fur')
for ob, mat in ((cat, fur), (arms, fur), (face, bpy.data.materials.new('cat_face'))):
    ob.data.materials.append(mat)

tris = sum(len(p.vertices) - 2 for ob in (cat, face, arms) for p in ob.data.polygons)
zs = [v.co.z for v in cat.data.vertices]
print(f'[build-cat] triangles {tris}  height {max(zs) - min(zs):.3f} m  bottom {min(zs):.3f}  '
      f'unweighted {stats["unweighted"]}  maxInfluences {stats["maxInfluences"]}')
assert tris <= MAX_TRIS, f'too many triangles: {tris}'

bpy.ops.object.select_all(action='DESELECT')
for ob in (rig, cat, face, arms):
    ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
                          export_skins=True, export_animations=False, export_materials='EXPORT', export_normals=True,
                          export_texcoords=False, export_attributes=False)
print('[build-cat] wrote', OUT)
