# Pipeline: from a mesh to a controllable character

Read this when: you start any character-motion job and need the industry recipe and what each template in this skill does.

## 1. The industry recipe and where each step lives here

| Step | Studio practice | Here |
|---|---|---|
| Mesh prep | T/A-pose, meters, applied transforms, props separate | `scenewright-models` intake; `templates/blender/prepare_model.py` |
| Skeleton | Humanoid standard (Unity Humanoid, UE Mannequin, Mixamo, VRM) + chains + sockets | `rig_character.py`, VRM 1.0 bone names (`rigging.md` §3) |
| Skin weights | Auto (heat diffusion, voxel/geodesic, ML such as UniRig, SIGGRAPH 2025), then manual fixes; ≤ 4 influences | Bone heat per mesh group + data transfer for clothes + gap fill (`rigging.md` §5) |
| Control rig | IK/FK controls for animators (not exported) | Not needed: clips are written as data in character space |
| Clips | Keyframes (pose-to-pose), mocap + retarget, procedural | `clips.md`; data clips shared by every skeleton with the same names |
| Runtime | State machine, blend trees, layers/masks, root motion or in-place, motion matching (AAA) | `templates/rig.js` `Animator`, `runtime.md` |
| Post-process | Foot IK/locking, hand IK on props, look-at; spring bones; cloth | `runtime.md`, `secondary.md` |
| Events | Anim notifies on contact frames | `clips.md` §7, `sound.md` |

Auto-riggers compared (2025 figures, authors' own): AccuRIG semi-automatic, minutes per model; Meshy about 2 minutes;
UniRig about 5 seconds and predicts skeleton + weights for diverse shapes. This skill stays with headless Blender and
measured landmarks: no cloud service, no install beyond Blender, deterministic, and good enough for game characters
seen at game distance (demo 08: joints within 6 cm of a hand-made rig, 69 % same dominant bone).

## 2. Choose the path

| Situation | Path |
|---|---|
| Unrigged humanoid/animal model (official file) | `prepare_model.py` → `rig_character.py` → GLB; unusual anatomy: ask the user to confirm the skeleton first (`rigging.md` §2) |
| Model already rigged, rig fits the standard and works | Keep it; map bone names to the standard (a name table), add missing chains/sockets in Blender; clips must drive every bone they need (fingers of a holding hand) — `rigging.md` §2 |
| Model rigged but odd names, broken weights, or you want one convention | Rebuild with `rig_character.py` against the old rig (`--ref`): same bone list, joints, the author's poses — `rigging.md` §2 |
| Character made by Claude (no model file) | Modeled by a Blender script (`build_codefox.py`), then rigged like any model (`rigging.md` §7) |
| Creature without a human skeleton (fish, snake, bird) | `scenewright-procedural` `characters.md` §3 (wave along the body in the shader) |

## 3. Deliverables of a character

- `character.glb` (skinned, no clips) or a code builder; `rig_report.json` (landmarks, weight checks, comparison).
- The shared clip library (`clips.js`), the runtime (`rig.js`, `anim-core.js`), the character wiring (`character.js`).
- A config per model (`rig-config-example.json`): mesh roles, materials, budget, chains, overrides.
- README section "Model" when the model cannot be redistributed: link, download choice, build command
  (`scenewright-models` `packaging.md`).
