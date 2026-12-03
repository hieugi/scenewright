# Rigging: source check, landmarks, skeleton, skin weights, answer key, code-built skinning

Read this when: a model has no rig, a bad rig or a rig you must rebuild, or a code-built character needs a skeleton: source check, landmarks, bone names, chains, skin weights, the answer key.

Contents
1. Check the source first
2. Which rig: keep it, rebuild it against the original, or build one
3. Skeleton convention
4. Landmarks from the mesh
5. Skin weights
6. Answer key and stress poses
7. Characters made by Claude

## 1. Check the source first

Rig only an official download: the author's FBX / GLB / .blend with every texture. Signs that a file was pulled out of a
web 3D viewer instead (incomplete, often unlicensed):
- meshes named `model_0.obj … model_N.obj`, each pointing to a `model_N.mtl` that is not there;
- textures named `name.tga.png`, or a color map simply missing (a mask where the body color should be);
- a huge floor quad (thousands of units), duplicates of each mesh without UVs (outline/shadow passes), wireframe-only
  or point-only copies, a single "bone" mesh of unit length (the viewer's bone gizmo);
- props sitting at the origin instead of in the hand (their bone parent was lost).
*Why:* in demo 08 two such zips cost a full intake pass each; neither could be rigged as delivered. Tell the user what
the file shows and ask for the official download or another model (`scenewright-models` source A/B). OBJ never carries a
skeleton, whatever the source page says.

**Props and the rest pose.** Read every transform with the armature in REST (an import may apply an action: skinned
meshes ignore it once their modifier is gone, bone-parented props do not). When the source rig keeps a prop on its
own bone (holstered at the hip at rest, moved into the hand only by the author's pose), set `hold_with: <source hand
bone>` in the config: `prepare_model.py` carries the hand→prop relation from the pose onto the rest hand, so the prop
sits in the fist modeled around it (demo 08: 3.7 cm from the fist center to the handle axis).

## 2. Which rig: keep it, rebuild it against the original, or build one

Decide with the user (one question) and follow the matching rules:

| Case | What can go wrong | Rule |
|---|---|---|
| **Keep the author's rig** (it exists and works) | Clips that forget bones the rig has: fingers left straight on a hand that holds a prop, a tail or skirt chain never driven | Map every author bone to the standard names; list the bones the clips do not drive and decide for each (grip pose for the prop hand, springs for chains). Retarget the author's own poses when they exist (their grip, their idle). |
| **Rebuild, following the author's rig** | The rebuild drops or misplaces what the original has (finger bones, sockets, chains) | Compare with the original before skinning: bone list (fingers on both hands, chains, sockets), joint positions (`--ref`), the author's pose (where the prop sits, how the hand closes). Never conclude that a part is "modeled posed" without checking it against the original and against its mirror. |
| **No rig in the source** | Unusual anatomy (monsters, extra limbs, wings, tentacles, hands fused with weapons, digitigrade or quadruped bodies) gets a wrong skeleton without anyone noticing | Detect what the standard covers; for anything you cannot place with confidence, **show the user a landmark/skeleton render and ask them to confirm** (limbs, joints, which parts move, which are rigid) before skinning. |

*Why:* demo 08's rebuild left the right hand without finger bones on a guess that it was modeled closed around the
wrench. It was open (an exact mirror of the left hand) and the author's rig had all 15 finger bones, closed by their
pose. The reviewer saw an open hand beside the wrench.

## 3. Skeleton convention

- Names: VRM 1.0 humanoid — `hips, spine, chest, upperChest, neck, head, leftShoulder, leftUpperArm, leftLowerArm,
  leftHand, left{Thumb Metacarpal|Proximal|Distal}, left{Index|Middle|Ring|Little}{Proximal|Intermediate|Distal},
  leftUpperLeg, leftLowerLeg, leftFoot, leftToes` and the `right…` mirror.
- Chains: `<name>_1.._n` (`tail_1`, `hair_1`, `ear.L_1`). Sockets: `prop.R` (child of `rightHand`, non-deforming).
- Character space: Y up, facing +Z, character's left = +X, meters, feet at the origin (Blender: Z up, facing −Y; the glTF
  exporter converts).
- Digitigrade legs (anthro animals) use the same names: `UpperLeg` thigh, `LowerLeg` shin, `Foot` the long metatarsus
  (its head is the hock, the "backward knee"), `Toes` from the ball.
- Bone rolls do not matter to clips (they are written in character space), so set them simply (local Z forward).

## 4. Landmarks from the mesh (no clicking)

`rig_character.py` slices the body mesh (role `body` only):
- **Shoulder height** = the band where the silhouette is widest (arms out); **torso half-width** just below the armpit.
- **Arms:** columns along X; wrist = thinnest column in the outer 55–90 % (the hand widens after it); elbow at 0.44 of
  shoulder→wrist, nudged 6 mm back; shoulder joint at 1.1 × torso half-width.
- **Crotch:** scan **down from the waist**; the first band with no vertex near x = 0, *and the gap persists for 8 % of
  the height below*. *Why:* scanning up from the feet stops where the knees touch; bodies under clothes are hollow or
  sparse (VRChat models delete hidden skin), which makes empty bands at the belly.
- **Hip joint** 7 % of the height above the crotch; hips bone from there to the spine start (≈ 9.5 % higher), so the
  pelvis gets its own weights (agreement with the reference rig 9 % → 78 %).
- **Legs:** side profile of the leg centerline; knee = most forward point, hock = most backward point below it;
  digitigrade if the hock sits ≥ 2.5 % of the height behind. Ball of the foot from the front-most low vertices.
- **Neck / head:** narrowest band above the shoulders, head where the width grows 25 %.
- **Fingers:** thumb = most forward hand vertex; four fingers by clustering the outer hand by depth.
  On a symmetric character, mirror the clean hand's landmarks **and fingers** to the other hand (`mirror_from`): a hand
  posed around a prop or half hidden detects badly. Leave a hand without fingers (`finger_hands`) only when the model
  really has none (mittens, hooves) — check the mirror and the source rig first.
- **Chains** (tail, hair, ears): geodesic distance over the mesh from a root point, vertices binned by distance →
  centroids. Loose parts (hair strands, cards) must be **bridged** to nearby vertices or the path stops at the first
  strand; ear tips use the highest point (`tip: high`), ponytails the lowest (`tip: low`).
- Every landmark can be overridden in the config. Print the landmarks and look at a stress-pose render before trusting
  them.

## 5. Skin weights

1. **Bone heat per mesh group, with only the bones that group may follow:** body (all but chains, ears allowed), tail
   mesh (hips + tail chain), hair (head + hair chain, **not the neck**: hair weighted to the neck stretched into a loop
   when the head turned), small head parts (eyes, whiskers) 100 % head.
2. **Clothes copy weights from the body** (Data Transfer, nearest face interpolated), as studios skin clothing.
3. **Fill** vertices the heat solver left empty (teeth, claws, lashes: 1.5 k of 13.5 k body vertices in demo 08) from
   the nearest weighted vertex.
4. Keep ≤ 4 influences, drop < 0.01, normalize. Report per mesh: unweighted (must be 0), max influences.
5. Rigid props: parented to the socket, not skinned.

## 6. Answer key and stress poses

- If the source had a rig, keep it as a reference: `prepare_model.py --ref name-map.json` stores its joints and merges
  its weights into standard names; `rig_character.py --ref` reports joint distance (cm) and dominant-bone agreement per
  bone. Differences of convention (where the hips bone starts) are not errors: read them before "fixing".
- `render_sheet.py --pose poses.json --clay`: stride, deep squat, arms overhead, chest twist with head turn, tail bent.
  Look for collapsing elbows/knees, sleeves tearing, hair loops, props detached.

## 7. Characters made by Claude (no model file)

Model them in **Blender from a script**, export, rig with `rig_character.py`; never assemble tubes and spheres in
Three.js for a character that has to look good (demo 08 round 1: 2/10, "a child's clay figure").
`templates/blender/build_codefox.py` is a complete example (stylized anthro fox, ~50 k triangles, 2 MB GLB):
- **Body:** a skin-modifier skeleton (ZSphere-like) on the joint positions with radii per vertex (side, front), then
  subdivision ×2: one continuous, soft surface with clean joints.
- **Head:** metaballs (cranium, a chain of shrinking ellipsoids for the muzzle, cheeks, jaw) built at 10× scale,
  voxel remesh 3.5 mm, smooth, decimate; flat pointed blades for cheek fluff; nose; eyes as flattened spheres with an
  anime eye texture painted in numpy (iris gradient, pupil, two highlights, upper lash line) and planar UVs, texture
  set to clamp; brows as thin strands.
- **Hair:** a cap over the cranium and flat, pointed clumps swept along Catmull-Rom paths (bangs ending above the
  eyes, side locks, a ponytail of clumps along the hair chain), oriented by the head normal.
- **Clothes:** shells taken from the body surface inside the garment region and pushed out along the normals, with
  deliberate bagginess (sleeves puff toward the forearm, gather at the cuff), soft folds, rib rings (cuffs, waistband,
  turtleneck) and painted stripes.
- **Hands:** fingers on both hands (skin chains from the palm, open at rest), so the rig gives them bones and the grip
  pose closes the holding hand. A sculpted closed fist cannot follow a different prop or a two-hand grip.
- **Prop:** hard-surface parts with bevels, placed in the reference model's grip frame (handle→head direction, jaw
  side, grip point under the closing fingers, measured at rest) so the shared grip pose closes on it.
- **Color:** vertex colors from position and normal (cream belly, socks with a jagged edge, tail tip), linearized.
- Rig config: the main landmarks are given (the skeleton is known by construction: slice detection would trip over
  a tail inside the body mesh), chains found on the mesh, `body_chains` lets tail and ear chains share the body weights.
- Same build as the reference (proportions measured on it), own design: palette, markings, face, hair style.

### 7b. Built in the browser at page load (no file at all)

When the user wants the page to stay pure code (no GLB, even one generated by a script), build the character as a
**signed distance field → surface nets → skinned meshes** at load, in a Web Worker (`demos/06-desert-island/js/person-sdf.js`
is a complete example: a seated castaway, ~70 primitives, ~1.2 s on a laptop-class CPU, 43–58 k triangles).
- **Blend, don't assemble:** round cones and ellipsoids joined with a smooth minimum, modelled in the actual pose (contact
  shapes such as a seat or knees pressed together are then right by construction). Parts that must separate later (arms
  that leave the knees) are **separate meshes** on the same skeleton; a single blended surface stretches a web between them.
- **Clothes are shells of the full skin field**, offset outward and cut by region: which primitive group is nearest
  (torso / leg / foot / neck / head) plus hem lines in metres. Shells of a subset of primitives leave skin showing where
  two blended parts meet (a band at the waist). Round the cut with a smooth max; keep fray amplitude **well above the
  voxel size or leave it out** (1.2 cm fray on 6–11 mm voxels read as stair-stepped paper edges).
- **Surface quality:** evaluate only blocks near the surface, project each vertex onto the field (two Newton steps),
  normals from the field gradient, AO from sampling a cheap version of the field along the normal (arms shade the knees),
  colour and roughness from region rules, a fabric/hair bump in the fragment shader faded below pixel size.
- **Rig by construction:** the skeleton is known (bones at the joint centres, identity rest rotations, so character space
  = bone space); skin weights `exp(-(d_bone - d_min)/σ)` from each bone's primitive distance, σ ≈ 1.4 cm, top 4; hair
  100 % head.
- **Anatomy traps seen by a blind critic:** one owner per form (a deltoid on the torso *and* on the arm made "football
  pads"; let the torso shape the shoulder and hide the arm's top inside it), the trapezius rises into the neck (a low one
  leaves a "tube neck"), limbs at real thickness (forearm r ≈ 4 / 2.7 cm), knees apart enough to show beside the body
  from behind, glances spread over spine, chest, neck and head and kept within ~30° (a head-only 45° turn read as "owl"),
  muted garment albedo (a saturated mustard shirt glowed at night).
- **Expect toy-like at close range.** Demo 06: blind critic 2/10 → 2–3/10 after two rounds of anatomy fixes, against
  5–6/10 for a scan-based impostor of the same pose; fine at ~58 px on screen. Tell the user this when they choose it,
  and offer the Blender route (§7) for anything seen up close.

Quick rigid-part creatures and 2D characters stay in `scenewright-procedural` `characters.md`.
