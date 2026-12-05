---
name: scenewright-animation
description: Rig and animate characters for web scenes and games (Three.js) - build a skeleton and skin weights for an unrigged humanoid or animal model in headless Blender (or rebuild a bad rig), rig a character built in code, author clips once in character space so they drive any skeleton with standard bone names, run them with a state machine (idle/walk/run blend, jump, one-shot actions with body masks), foot locking and stride matching, props held in the hand (grip normalization, hand targets, two-hand IK), hair/tail/ears as spring chains, cloth (scarf, cape) as Verlet strips with body colliders, and sounds fired on contact frames. Use whenever someone wants a character to move, be controlled, hold a weapon or tool, have flowing cloth or hair, or needs a model rigged, re-rigged or retargeted; also for walk cycles, foot sliding, jittery motion, a prop not staying in the hand. Model loading is scenewright-models; code-built shapes are scenewright-procedural; whole scenes start at scenewright-director.
license: MIT
compatibility: Claude Code or any Agent Skills client. Three.js in a modern browser; Blender LTS (headless) for rigging scripts; templates tested with Node 20+.
metadata:
  suite: "scenewright"
  version: "0.39.0"
---

# scenewright-animation — rigging, clips, runtime motion, secondary motion

Sibling skills are named `scenewright-<name>` in every client.

Sibling of `scenewright-models` (bring a model in) and `scenewright-procedural` (build shapes in code). This skill makes any of them
move: one skeleton convention, one clip library, one runtime, shared by a model and a code-built character.
Written from demo 08 (a fox controlled in a courtyard, code-built vs rigged model, A/B) and common game practice.

## The recipe the game industry uses

1. **Mesh ready:** T- or A-pose, meters, transforms applied, props as separate meshes.
2. **Skeleton:** a standard humanoid bone set (VRM / Unity Humanoid / Mixamo-like names) plus extra chains (tail, hair,
   skirt, ears) and sockets (empty bones that hold props).
3. **Skin weights:** automatic first (heat diffusion, voxel or learned), then fixed; at most 4 bones per vertex; rigid
   props 100 % on one bone; clothes copy weights from the body.
4. **Clips:** pose-to-pose keys with the animation principles (anticipation, overlap, ease, squash), mocap retargeted,
   or generated in code.
5. **Runtime:** state machine + blends + crossfades, upper-body layers, root motion or in-place with stride matching.
6. **Post-process:** IK (feet locked on the ground, second hand on a prop, look-at), secondary motion (spring bones,
   cloth).
7. **Events on contact frames** ("anim notifies") trigger footsteps, whooshes, impacts, effects.

`references/pipeline.md` maps each step to the files here.

## Eight principles

1. **Check the source before rigging.** An official download (FBX/GLB/.blend with all textures) or nothing.
   *Why:* demo 08's first two files were extracted from a web viewer (`model_N.obj`, no MTL, a viewer floor plane,
   duplicate meshes without UVs, missing color maps, rig lost). Rigging them is wasted work. See `references/rigging.md` §1.
2. **Clips live in character space, not bone space.** Keys are rotations about the character's axes as seen in the rest
   pose; the runtime converts with each bone's rest orientation. *Why:* bone rolls differ between a Blender export and a
   code skeleton; character-space clips drove both foxes with zero retargeting code. `references/clips.md` §1.
3. **Cycles need continuous velocity.** Interpolate loops with a time-aware spline; keep per-key easing for one-shot
   actions. *Why:* smoothstep per segment stops every joint at every key: the planted foot moved back in jerks
   (0–48 mm per frame) and the body surged. `references/clips.md` §3.
4. **Feet are locked, not hoped for.** Stride-match the cycle (measure the planted foot's travel inside its contact
   window) and lock planted feet with leg IK, using phase windows from the clip, not height thresholds.
   *Why:* slide went 0.67 → 0.016 m/s walking; height thresholds flickered the lock on and off. `references/runtime.md` §3.
5. **A held prop needs the author's placement, finger bones and a grip pose.** Read props in the rest pose; if the
   source rig keeps the prop on its own bone, carry the author's hand→prop relation from their pose onto the rest hand.
   The holding hand gets finger bones and every clip closes them (retarget the author's grip pose when there is one).
   Drive prop actions with hand targets + second-hand IK; check reach (stylized arms: 0.38 m in demo 08).
   *Why:* demo 08's wrench first floated 13–16 cm in front of the hand (posed transform read), then sat in an open hand:
   the rebuilt rig had skipped the right fingers on the wrong guess that the hand was "modeled closed" (it was open,
   an exact mirror of the left; the author's rig had all 15 finger bones and closed them in their pose).
   `references/rigging.md` §2 and §4, `references/runtime.md` §4.
6. **Secondary motion and cloth are simulated, at a fixed step, against body colliders.** Spring chains for hair, tail,
   ears; Verlet strips for scarves and capes; 120 Hz substeps; colliders from bones (radii include clothes).
   `references/secondary.md`.
7. **Ask the motion style; game motion is exaggerated.** Action anime, bouncy cartoon or heavy action each has its
   own poses, timing and effects; a calm diorama style ("bold once, subtle always") exists for slow exploration pieces
   (`references/game-feel.md`). *Why:* demo 08's real-life motion scored 7/10,
   "tiptoeing"; the action-anime pass added held poses, 0.1 s anticipations, snaps, hit-stop, shake, trails, dust.
8. **Verify motion with numbers and frame sheets, on scripted runs.** Foot slide (raw vs locked), IK error, cloth
   penetration, NaN bones, event timing; frame sheets from deterministic `?manual=1&demo=` runs; fps only on the real
   device. *Why:* stills hide motion faults; camera-relative scripted input made the test character walk in circles.
   `references/verify.md`.

## Workflow

**Step 1 — Source, plan and motion style.** With `scenewright-director`: profile (light = integrated-GPU laptop), which
characters, which actions, props, cloth, and **the motion style** (`references/game-feel.md` §1: ask it). Models come through `scenewright-models` (source A/B, license). Write the action list with durations,
which can run while walking (upper-body mask), which lock movement.

**Step 2 — Rig** (`references/rigging.md`, `templates/blender/`). First settle which rig (`rigging.md` §2): keep the
author's rig, rebuild it against the author's rig, or build one from nothing — and ask the user to confirm the
skeleton when the anatomy is unusual.
- `prepare_model.py`: keep meshes, rebuild materials from the config, decimate to budget, scale to meters, strip any
  old rig (optionally keep it as an answer key with `--ref`).
- `rig_character.py`: landmarks from mesh slices (crotch, knees, hocks for digitigrade legs, shoulders, elbows, wrists,
  neck, head, ear tips, fingers), standard skeleton + chains + `prop.R` socket, bone-heat weights per mesh group,
  clothes by data transfer, fill gaps, ≤ 4 influences, GLB export, report. Config per character (`rig-config-example.json`).
- `render_sheet.py --pose`: stress poses (stride, deep squat, arms up, twist) on the clay mesh; compare with any
  reference rig. Budget: `scenewright-models` `budget-optimize.md`.
- Characters made by Claude (no model file): model them **in Blender from a script** (`templates/blender/build_codefox.py`
  is a full example: skin-modifier body, metaball head, swept hair, garment shells, hard-surface prop), export, then rig
  with `rig_character.py` like any model (`references/rigging.md` §7). Tubes and spheres assembled in Three.js scored
  2/10 ("a child's clay figure"); the Blender-built version reads as a character. If the page must stay pure code
  (no file at all), build a blended SDF at load and skin it by construction (`rigging.md` §7b); it reads well small on
  screen but toy-like up close (2–3/10 at 550 px in demo 06), so say so.

**Step 3 — Clips** (`references/clips.md`). Stand pose first, then cycles (idle, walk, run), then actions. Hard poses
(two-handed prop overhead) by hand targets or a numeric FK search, never by guessing angles.

**Step 4 — Runtime** (`templates/rig.js`, `references/runtime.md`): `CharacterRig` (character-space poses),
`Animator` (locomotion blend on a shared phase, air and sit states, one-shot layer with masks and fades), stride
calibration, foot locking, prop grip, hand targets, second-hand IK, then springs and cloth, then events → sound.

**Step 5 — Secondary motion** (`references/secondary.md`): chains per body part with their colliders; scarf/cape
strips anchored on a chest bone; wind.

**Step 6 — Sound** (`references/sound.md`): every footstep, whoosh, impact, cloth sound fired from clip events; a
continuous cloth flutter layer driven by cloth speed.

**Step 7 — Verify** (`references/verify.md`) and hand the scene to `scenewright-director` for review rounds.

## Where to look

| Task | Read |
|---|---|
| Industry recipe, what each template does | `references/pipeline.md` |
| Source check, landmarks, skeleton names, chains, skin weights, answer key, code-built skinning | `references/rigging.md` |
| Axes and signs, mirroring, cycles vs actions, digitigrade legs, timing tables, events, hard poses | `references/clips.md` |
| Animator layers, stride matching, foot locking, props and sockets, hand targets, camera; rate vs stride, blend matrix, the simulation→animation contract, crowds at scale | `references/runtime.md` |
| Spring chains, Verlet cloth, colliders, fixed step, wind; settle spring, hanging-prop pendulum | `references/secondary.md` |
| Sounds from events, flutter, levels | `references/sound.md` |
| Metrics, frame sheets, scripted demos, A/B code vs model | `references/verify.md` |
| Motion styles (action anime, cartoon, heavy, calm diorama), exaggeration, graded hit-stop and time-scale stack, landing tiers, hinge springs, shake, trails, dust, jump feel; drawn styles posed on twos, faces reacting to events | `references/game-feel.md` (§7 for poses on twos and expression moments) |
| One specific cheap deformer (a bending page, a waving cloth card): read the index, open only the matching recipe | `references/recipes/README.md` |

## Common traps

- **Clip numbers from bone space:** they only fit the rig they were written on. Use character space.
- **Mirror signs:** left → right keeps X rotations, negates Y and Z; chain names `ear.L_1` must mirror too.
- **Signs from a hanging limb reused on a raised one:** X < 0 swings a raised arm backward (a wave behind the head).
  Solve raised poses by FK or a hand target.
- **Smoothstep on cycles** → stuttering feet and surging body. Spline them.
- **Lock on height** → flicker. Lock on phase windows; release over ~0.1 s.
- **Walk phase driven by time** (`φ = t·speed`) → feet slide whenever the character is blocked or accelerates. Drive it by
  the distance actually moved (`motion-feel.js` `gaitAdvance`).
- **One global blend time** → attacks feel late or landings pop. Use a per-transition table (`runtime.md` §7).
- **Gameplay and animation writing each other's variables** → every fix breaks the other side. One-way contract
  (`runtime.md` §8); input timing and AI live in `scenewright-gameplay`.
- **Guessing that a hand is "modeled closed"** and leaving out its finger bones: compare it with the mirrored other hand
  and with the source rig first. A hand that holds a prop needs fingers and a grip pose in every clip.
- **Bodies under clothes are hollow** (VRChat models): slice scans see holes; require a persistent gap (crotch).
- **Hair weighted to the neck** stretches into loops when the head turns: hair follows head + its own chain only.
- **Vertex colors in sRGB**: three.js expects linear vertex colors; convert, or the character looks washed out.
- **Reversed winding** on generated spheres: the inside shows, the face goes dark. Check one normal by hand.
- **SkinnedMesh culled at the screen edge**: `frustumCulled = false` (`scenewright-models` threejs-loading §4).
- **Test scripts with camera-relative input** while the camera follows the character: it walks in circles.
- **Props read in the posed state** (an import's action applied): bone-parented props float away from the rest-pose
  hand. Set the armature to REST before reading transforms.
- **Blender metaballs at meter scale** barely appear (radius 0.1 gives a 4.5 mm blob): build at 10× and scale down.
- **Joining objects keeps the active object's UV layers and origin**: join with the textured part active, apply
  transforms before editing mesh data in world space.
- **Swept strands come out inside-out**: Cycles hides it (two-sided), three.js draws them dark. Recalculate normals.

## Templates

- `templates/anim-core.js` — pure math, tested (`tests/anim-core.test.mjs`): character-space Euler quaternions, clip
  sampling (spline / eased), events, mirroring, two-bone IK, spring chains, Verlet cloth and penetration count.
- `templates/motion-feel.js` — pure math, tested (`tests/motion-feel.test.mjs`): distance-driven gait phase with footstep
  events, two-regime hinge spring and its CSS `linear()` easing, settle spring, hanging-prop pendulum, time-scale stack
  (graded hit-stop, slow-mo), stable quaternion blending.
- `templates/rig.js` — Three.js: `CharacterRig`, `Animator`, `MASKS`, `SpringChains`, `solveArmIK`, `solveLegIK`,
  `boneCapsules`, `capsuleSpheres`, props: `boneVertexCenter`, `propFrame`, `regripProp`.
- `templates/cloth.js` — `Scarf` (collar on a chest bone + simulated tails, knitted sheen material in code).
- `templates/character.js` — one character wiring everything (pose, prop hand targets, two-hand grip, foot locking,
  stride calibration, springs, scarf, metrics). Adapt names and colliders per character.
- `templates/blender/prepare_model.py`, `rig_character.py` (also writes `skeleton.json`: bone heads/tails for the
  runtime), `measure_shape.py`, `render_sheet.py`, `rig-config-example.json`, `build_codefox.py` (a stylized anthro
  character modeled entirely from code, with its rig config `codefox.rig.json`). Run with `blender -b --factory-startup --disable-autoexec -P <script> -- ...`.

Reference implementation: `demos/08-character-control/` (README lists every file).

## Not covered yet

Facial animation (visemes, blend shapes), full-body IK beyond two-bone chains, motion matching, retargeting from mocap
files, ragdolls, cloth that is part of the skinned mesh (skirts simulated per vertex), quadrupeds on four legs.
