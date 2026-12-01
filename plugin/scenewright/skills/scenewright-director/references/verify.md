# Verification: image-only critic, frame runs, keeping the look

The shared verification loop for every sibling skill. Siblings add their own checks (clay render and `__check().light` in
`scenewright-lighting`, the lookdev room in `scenewright-materials`, silhouette IoU in `scenewright-models`); this file is the shell around them.

## 1. What to capture: stills and frame runs

- **Stills** from 4–6 fixed poses (`?view=` or `__setCamera`) at the same `t` via `?manual=1` + `__renderAt`, so passes are
  comparable. Re-capture the same poses after each layer (stage 3).
- **Frame runs:** 6–8 consecutive frames 0.1–0.25 s apart tiled into one sheet (`scripts/sheet.mjs`), plus a short clip if
  the camera follows a path. Order frames numerically by `t` and print `t` on the labels.
- **Flicker in numbers:** `scripts/flicker.mjs` (per-pixel standard deviation over time).
- Anything seen up close gets at least one pose right next to it.

*Why frame runs:* in the sky-flight demo a critic shown only stills missed constantly stretching cirrus and sparkling
grain, which a viewer saw at once.

## 2. Image-only critic

A critic subagent **sees only the images, never the code**, and lists problems by priority; fix and repeat. Ask it for:
- **static bugs:** aliasing, banding, grain, overlapping or floating objects, shadows not touching their objects;
- **motion bugs:** shimmer, clouds or objects stretching or "breathing", LOD popping, crawling noise, camera shake.

With a **real reference photo**, place it next to the render (similar angle if possible) and ask: "where does this differ
from the photo in structure, density, colour, darkness?". Add the siblings' questions: `scenewright-lighting` `references/verify.md` §6
(clay checklist), `scenewright-materials` `references/lookdev.md` §8, `scenewright-procedural` `references/variants.md`.

**Measure before calling the critic** when `__check()` has a number for it: numbers catch bugs on the first pass; eyes are for
what numbers can't see. Stop when nothing above "minor" remains, within §3.

## 3. Keep verification rounds lean

Especially with software rendering (no GPU, under 1 fps):
- intermediate shots at 480×270, only final shots large;
- warm temporal smoothing with about 3 frames (`__renderAt(t, 3)`);
- **at most 2 critic rounds**, each changing one main variable.

*Why:* in an unbounded test round one pass took 52 minutes. Shorten the critic, but **never drop it**: keep at least one
side-by-side against the baseline at the end. In a test round where the critic was skipped for time, nobody caught a visual
regression.

## 4. Speed is measured on the real device

fps comes from the HUD (`?hud=1`) on the **profile's reference device** over a LAN link (`conventions.md` §7), never from a
software-rendering machine. In NOTES, separate "checked on the build machine" (image, page errors, measurements) from "needs
the user" (fps, feel of motion, bugs that only show on a real GPU).

## 5. Optimise without losing the look

The approved look is the spec:
1. Capture a baseline at fixed `t` and poses.
2. One optimisation step at a time; after each, compare with the baseline (`scripts/compare-look.mjs`): luma std (contrast),
   mean brightness, and a side-by-side for the critic: "has the right image lost depth, contrast, detail or relief?".
3. Rework or drop any step that loses depth.
4. Measure fps on the real device (§4).

*Why:* in the sky-flight demo a pass went from 12 to 50 fps and was judged "only better in fps, far worse in everything
else". Optimisation ladder and depth cues that must survive: `scenewright-procedural` `references/raymarch.md` §7–8; mesh scenes:
`scenewright-procedural` `references/perf.md`; models: `scenewright-models`.

## 6. Keep what was praised

Keep a short "praised" list in `SCENE-BRIEF.md` §6 and NOTES, each item with how to re-check it (frame runs for anything that
moves). Re-check the whole list before delivery. Edit the existing version; don't rewrite from scratch.

*Why:* in the daisy-field demo the swaying petals praised in round 1 were gone after a round-2 rewrite.

## 7. Extending approved content

When adding variants, modes or toggles: turn constants into parameters whose defaults are the old values, so the default
render matches the approved one (A/B difference 0). A bug the critic finds in the shared part goes to the user, not into a
silent fix. Details: `scenewright-procedural` `references/variants.md`.
