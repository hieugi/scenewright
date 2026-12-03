# Verifying motion

Read this when: you check character motion: metrics, frame sheets, scripted demos, code-built vs model A/B.

Contents
1. Metrics in __check.anim
2. Scripted, deterministic runs
3. Numbers before eyes, eyes before the user
4. A/B: code-built vs model

## 1. Metrics in `__check().anim` (per character)

| Metric | Meaning | Target |
|---|---|---|
| `footSlide` | planted-foot world speed after locking, mean over ~1 s | < 0.03 m/s walking, < 0.15 m/s running |
| `rawSlide` | the same without locking (quality of the clip itself) | lower is better; tells whether to fix keys |
| `footLockError` | ball of foot to its lock point after IK | < 2 cm; > 5 cm = the leg cannot reach |
| `ikError` | second hand to its grip point | < 2 cm |
| `clothPen` | cloth particles inside a collider | 0–3 |
| `nanBones`, `clothBad` | non-finite bone rotations, cloth resets | 0 |
| events | the last events with sim time | each on its contact frame, once |

Rig checks (`rig_report.json`): 0 unweighted vertices, ≤ 4 influences, joint distances and agreement against a
reference rig when one exists, **the same bone list as the reference** (fingers on both hands, chains, sockets).
Look at a close-up of every hand that holds something, in the stand pose and in each prop action.

## 2. Scripted, deterministic runs

`?manual=1&demo=<name>` runs a scripted input (walk, run, turn, jump, runjump, cast, strike, hurt, wave, walkwave, bow,
sit) in **world space**; `__renderAt(t)` re-simulates from 0 at a fixed 60 Hz step and draws. Frame sheets: 8 frames
over one cycle or one action, side and 3/4 views, each character alone (side by side they hide each other in a side
view). Look for: feet sliding or sinking, knees snapping straight, props leaving the hand, hair or cloth through the
body, poses passing through the T-pose during fades, the scarf stiff as a board.

## 3. Numbers before eyes, eyes before the user

- Trace a few joints frame by frame when a metric is off (planted foot z, lock weight, phase): demo 08 found the
  smoothstep stutter and the lock flicker this way in two probes.
- The dev machine renders in software: real-time tests run at 1–2 fps, so time-based behaviour (queued actions,
  cloth at large steps) is only judged on the real device. fps, feel and sound are the reviewer's.

## 4. A/B: code-built vs model

Same clips, colliders, cloth and sounds; only the body differs. Ask the reviewer per action which reads better and why
(silhouette, deformation at joints, cloth contact, prop grip), not only "which looks nicer".
