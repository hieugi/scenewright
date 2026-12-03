# measure_shape.py — headless Blender: measure a rigged character as numbers a code-built character can follow
# ("same build, own design"): joint positions plus, per bone and per mesh role, the cross-section half-widths along the
# bone (side-to-side and front-to-back). No mesh or texture data leaves the file, only proportions.
#
#   blender -b --factory-startup --disable-autoexec -P measure_shape.py -- <rigged.blend> <config.json> <out.json>
#
# Output is in glTF / three.js space: Y up, character facing +Z, character's left = +X, meters.

import bpy, sys, json
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
src, cfg_path, out = argv
cfg = json.load(open(cfg_path))
bpy.ops.wm.open_mainfile(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
to3 = lambda v: [round(v.x, 4), round(v.z, 4), round(-v.y, 4)]
roles = {n: c.get("role", "body") for n, c in cfg["meshes"].items()}
SAMPLES = [0.0, 0.25, 0.5, 0.75, 1.0]

res = {"joints": {}, "parents": {}, "radii": {}}
for b in arm.data.bones:
    res["joints"][b.name] = {"head": to3(arm.matrix_world @ b.head_local), "tail": to3(arm.matrix_world @ b.tail_local)}
    res["parents"][b.name] = b.parent.name if b.parent else None

for o in bpy.data.objects:
    if o.type != "MESH":
        continue
    r = roles.get(o.name, "body")
    if r in ("prop", "head"):
        continue
    names = {vg.index: vg.name for vg in o.vertex_groups}
    per_bone = {}
    for v in o.data.vertices:
        gs = [(g.weight, names.get(g.group)) for g in v.groups if names.get(g.group) in arm.data.bones]
        if not gs:
            continue
        w, bn = max(gs)
        if w < 0.5:
            continue
        per_bone.setdefault(bn, []).append(o.matrix_world @ v.co)
    for bn, pts in per_bone.items():
        b = arm.data.bones[bn]
        h = arm.matrix_world @ b.head_local; t = arm.matrix_world @ b.tail_local
        ax = (t - h); L = ax.length
        if L < 1e-5:
            continue
        ax.normalize()
        # side axis: character X projected perpendicular to the bone; front axis completes the frame
        side = Vector((1, 0, 0)) - ax * ax.x
        if side.length < 0.3:
            side = Vector((0, 0, 1)) - ax * ax.z
        side.normalize(); front = ax.cross(side).normalized()
        prof = []
        for s in SAMPLES:
            sel = []
            for p in pts:
                d = p - h; tt = d.dot(ax) / L
                if abs(tt - s) <= 0.13:
                    sel.append(d - ax * d.dot(ax))
            if len(sel) < 4:
                prof.append(None); continue
            sx = sorted(abs(q.dot(side)) for q in sel); sf = sorted(abs(q.dot(front)) for q in sel)
            prof.append([round(sx[int(len(sx) * 0.9)], 4), round(sf[int(len(sf) * 0.9)], 4)])
        res["radii"].setdefault(r, {})[bn] = prof

json.dump(res, open(out, "w"), indent=0)
print("SHAPE", out, {k: len(v) for k, v in res["radii"].items()})
