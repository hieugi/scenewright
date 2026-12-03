# Changelog — 08 · Character control: code-built fox vs rigged 3D model

Review rounds with a human reviewer, newest first. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 4 — scenewright-animation v0.24.3

### Review of round 3
- The code-made fox did not hold the wrench (its right hand was a sculpted fist and the wrench sat where an old,
  wrong fist center had been measured). Both foxes waved with the hand behind the head. "Run" seemed missing (it was
  only on a held Shift, with no button).

### Changes
- Code-made fox: fingers on both hands (open at rest), 15 right finger bones from the rig (mirrored from the left), the
  wrench placed in the model's measured grip frame; the shared grip pose closes the hand on it, as on the model.
- Wave solved by forward kinematics on the measured joints: hand beside the head and in front of it, forearm upright,
  palm forward; the wave swings the forearm and hand around that pose.
- Run toggle: a "Run (R)" button next to the actions and the R key; holding Shift still inverts it.

### Skill updates
- `scenewright-animation` v0.24.3: `clips.md` §1 (signs flip on raised limbs; solve raised poses by FK or hand targets) and a
  trap in SKILL.md; `runtime.md` §5 (every way of moving has an on-screen control); `rigging.md` §7 (code-made
  characters get fingers on both hands and the prop in the reference grip frame).

## Round 3 — scenewright-animation v0.24.2

### Review of round 2
- "Basically good." Only the model's hand still did not close around the wrench. Asked whether the rebuilt rig or the
  author's rig lacked hand bones: measured on the source file, the author's rig has all 15 finger bones on each hand,
  the right hand is open at rest (an exact mirror of the left) and the author's pose closes it 38–47° per joint. The
  rebuilt rig had skipped the right fingers on the wrong guess that the hand was "modeled closed".
- The reviewer set the rule for the skills: keep the author's rig ⇒ clips must drive the hand bones; rebuild following
  the author's rig ⇒ compare with it; no rig ⇒ be careful and ask the user to confirm the skeleton when the anatomy is
  unusual (monsters).

### Changes
- `rig_character.py` mirrors the clean hand's fingers to the other hand on symmetric characters; the model now has 68
  bones, both hands with fingers.
- Grip pose `GRIP_R` in the stand pose (so in every clip), retargeted from the author's own pose: their finger rotations
  converted to character-space deltas. The hand closes around the handle in the stand, walk, run and every action.

### Skill updates
- `scenewright-animation` v0.24.2: `references/rigging.md` §2 (new: which rig — keep, rebuild against the original, build from
  nothing — with the rules for each, ask the user to confirm unusual anatomy) and §4 (mirror fingers, never leave a
  hand without fingers on a guess); `runtime.md` §4 (close the holding hand with a grip pose, retarget the author's grip,
  formula); `verify.md` §1 (same bone list as the reference, close-ups of every holding hand); SKILL.md principle 5,
  Step 2 and traps rewritten (the round-2 "modeled closed" rule was wrong and is gone).

## Round 2 — scenewright-animation v0.24.1

### Review of round 1
- Code-built fox: 2/10 for the modeling, "blocks stuck together like a child's clay figure"; expected 7–8.
- Model: "the hand does not hold the wrench" (the reviewer guessed decimation; it was a pipeline bug, see below).
- Scarf (added in code): good on both. Hair and cloth motion: 9/10.
- Motion: 7/10, "enough for a small game but hesitant, not decisive, like tiptoeing for fear of breaking something; game
  motion is exaggerated and very recognizable". Sound: acceptable.
- Decisions: rebuild the code character **with a Blender script**; motion style **action anime** (Genshin, Zelda); the
  skills must **ask the motion style** whenever characters move.

### Changes
- Code-made fox rebuilt in Blender from code (`tools/build_codefox.py`): skin-modifier body + subdivision, metaball
  head with a fox muzzle and cheek fluff, anime eyes painted in numpy, swept hair clumps (bangs, side locks, ponytail),
  sweater and shorts as shells of the body surface with puffy sleeves, folds and rib rings, turtleneck, hard-surface
  wrench. Rigged with the same `rig_character.py` as the model; committed as `assets/codefox/codefox.glb`. The old
  tube-built `js/code-fox.js` is gone.
- Wrench placement fixed at the source: `prepare_model.py` reads transforms in the rest pose and carries the author's
  hand→wrench relation onto the rest hand (`hold_with`); the runtime measures the prop's frame (`propFrame`,
  `boneVertexCenter`) instead of re-seating the wrench. (The hand itself stayed open: see round 3.)
- Motion rewritten in action-anime style: confident stand, brisk walk (1.6 m/s), leaning anime run (5 m/s) with the
  wrench trailing, crouch-and-launch jump with hang time and fast fall, cast with a spin into an overhead thrust and a
  held pose, strike with a coil, an 80 ms swing arc, a lunge and a held follow-through, snap-back hit with knock-back
  and white flash, quick wave and bow; fades 0.03–0.08 s.
- Game-feel systems: hit-stop on impact, camera shake (trauma²), swing trails, dust on landing, run starts and run
  footsteps, squash and stretch on jump and land, banking into turns and leaning with acceleration.
- Sounds: shorter, brighter swing whoosh, heavier impact, thrust whoosh on the cast.
- Both characters load through one path (rigged GLB + `skeleton.json` written by the rig tool).
- Fix: clip events placed at t = 0 of an action (hit sound, shake, flash) now fire on its first frame.

### Skill updates
- `scenewright-animation` v0.24.1: new `references/game-feel.md` (motion styles to ask, action-anime toolkit with values);
  principles 5 (a prop sits where the hand was modeled around it) and 7 (ask the motion style) in SKILL.md;
  `rigging.md` §1 (props and the rest pose, `hold_with`) and §6 rewritten (characters made by Claude are modeled by a
  Blender script, with the method); `runtime.md` §4 (keep a closed fist's grip, `propFrame`, re-seat only open hands);
  `clips.md` §4–6 (anime walk/run tables, action timings, game-feel tracks); new traps (props read in the posed state,
  metaballs at meter scale, join keeps the active object's UVs and origin, swept strands inside-out); templates synced,
  `build_codefox.py` + `codefox.rig.json` added, `rig_character.py` writes `skeleton.json`.
- `scenewright-director` SKILL.md: ask the motion style when characters move or fight.

### Not yet in the skills
- The second hand targets the wrist bone, not the palm (a few cm short on the model during the cast).
- Running foot lock still loses reach on a few frames at 5 m/s: the run keys need a longer stance.
- Code-made fox: face markings and the eye area are still plain; hands are mittens with stubs.

## Round 1 — scenewright-animation v0.24.0

### Changes
- Brief: control a character and trigger actions from the HUD (walk, run, jump and land, cast with the wrench, strike,
  get hit, wave, bow, sit), each with its own sound; A/B between a character built in code and a 3D model, both rigged
  and animated here; accessories that move with the body (prop in hand, cloth).
- Model: the first two files offered were extracted from a web 3D viewer (OBJ parts, missing color map, lost rig) and
  were dropped. Final model: "Bonfire Fox Revamped" (SkylarFox.VR, Sketchfab Free Standard), downloaded by the user.
  It came rigged (187 bones); the reviewer chose to **rebuild the rig from the mesh** and keep the author's rig as an
  answer key.
- `tools/`: prepare (materials fixed — the FBX wired specular maps as base color —, 375 k → 56 k triangles, meters),
  rig from mesh slices (digitigrade legs detected, tail/hair/ear chains, `prop.R` socket), bone-heat weights per mesh
  group, clothes by data transfer, GLB export, comparison report, stress-pose renders, one-command build.
- Code-built fox with the model's measured proportions and its own design (reviewer's choice: same build, not a copy of
  the author's character).
- Shared clip library in character space; idle/walk/run on one phase; jump with anticipation, air poses and landing;
  cast with hand targets and a two-handed grip; strike with wind-up and impact on a training dummy; hit, wave (while
  walking), bow, sit.
- Long knitted scarf (reviewer's choice) simulated as Verlet strips on both characters; hair, tail and ears as spring
  chains; wrench re-gripped by the handle on the model.
- Courtyard in code, sun and sky in physical units, third-person camera with collision, A/B side by side.

### Review
- See round 2. Checked on the dev machine (software rendering): rig numbers, stress poses, frame sheets of every action,
  foot slide, IK and cloth metrics, live input with sounds (no errors). To check on the reviewer's laptop: fps, feel of
  the controls, timing of sounds, how the scarf reads in motion, which fox reads better per action.

### Skill updates
- New skill `scenewright-animation` v0.24.0: every reference and template comes from this round (see the repo CHANGELOG).
- `scenewright-models` `references/intake.md` §1: signs of viewer-extracted files.
- `scenewright-procedural` `references/characters.md`, `threejs.md` §7 and `scenewright-director` SKILL.md point to `scenewright-animation`.

### Not yet in the skills
- The second hand targets the wrist bone, not the palm (about 6 cm short on the model during the cast).
- Running foot lock still loses reach on a few frames (lock error up to 18 cm): the run keys need a longer stance.
- The code-built fox's silhouette (sweater shoulders, shorts) is rough.
