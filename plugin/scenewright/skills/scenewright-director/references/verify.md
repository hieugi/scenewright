# Verification: critics, measured gates, frame runs, keeping the look

Read this when: you verify anything: stills and frame runs, determinism, focused critics and the regression judge, passes with budgets and stopping rules, fps on the real device, optimising without losing the look, praised items, measured gates, gaps pass, which target to judge against.

The shared verification loop for every sibling skill. Siblings add their own checks (clay render and `__check().light` in
`scenewright-lighting`, the lookdev room in `scenewright-materials`, silhouette IoU in `scenewright-models`); this file is the shell around them.

Contents (section numbers are stable; moved sections keep their numbers: §8–10 in `verify-gates.md`, §11–12 in `verify-live.md`)
1. What to capture: stills and frame runs
2. Image-only critic
3. Keep verification rounds lean: passes, budgets, stopping rules
4. Speed is measured on the real device
5. Optimise without losing the look
6. Keep what was praised
7. Extending approved content

## 1. What to capture: stills and frame runs

- **Stills** from 4–6 fixed poses (`?view=` or `__setCamera`) at the same `t` via `?manual=1` + `__renderAt`, so passes are
  comparable. Re-capture the same poses after each layer (stage 3).
- **Frame runs:** 6–8 consecutive frames 0.1–0.25 s apart tiled into one sheet (`scripts/sheet.mjs`), plus a short clip if
  the camera follows a path. Order frames numerically by `t` and print `t` on the labels.
- **Flicker in numbers:** `scripts/flicker.mjs` (per-pixel standard deviation over time).
- Anything seen up close gets at least one pose right next to it.
- **Determinism gate:** two runs of the same pose and `t` give identical stills. Seed per object, step a fixed clock,
  clamp `dt` to [0, 0.05] s (a negative first `dt` once ran every spring backwards). Without this, A/B and measurements
  compare noise.
- Record draw calls and triangles with each shot (`__check().info.render`; `shot.sh` prints them).
- **Scenes that move by themselves or are played** (a walking character, a scripted run): capture with
  `scripts/frames.mjs` (page clock via `__renderAt`, `--query=reel=<name>`), not `shot.sh`. *Why:* `shot.sh` waits in
  real time; under software rendering at < 1 fps the demo 09 traveller had barely left the start after 20 s.
- A shot run that logged page errors exits non-zero (`shot.sh`, code 3): fix the page before any critic sees it.
- **Run the size matrix before delivery, not every round.** Small captures (960×540) are for iteration, plus the one
  target size most at risk (the phone for a layout); before delivery, layout and "stays on screen" checks also run at
  the real target sizes: 1920×1080, 2560×1080 (21:9), 1080×1920 and a 390 px phone, plus the brief's own
  (`formats.md` §2, §8). *Why:* a check that passes at the capture size is not a pass at 1080p; two did
  exactly that in a film page, because a block kept a px height and a word had zero margin.
- **Captures a critic or judge will see run one at a time**, on a page loaded fresh for them (not the page a check pass
  just drove), never in parallel with other captures or checks. Before judging, look at each frame for anything the
  live page does not show at that `t` (a caption, a fade, a hint left over) and re-capture it. *Why:* under CPU load a
  DOM fade left over from a check pass leaked into the first frame of a sheet, and the blind judge marked the round
  down for it; the recapture was clean.
- **Content picked at random per load** (`scenewright-procedural` `variants.md` §14): one lucky seed proves nothing.
  Check every combination when there are few and a run takes seconds; otherwise a seeded sample that covers every
  value of every axis once, plus the extremes (the widest item, the longest word).

*Why frame runs:* in the sky-flight demo a critic shown only stills missed constantly stretching cirrus and sparkling
grain, which a viewer saw at once.

## 2. Image-only critic

A critic subagent **sees only the images, never the code**. Run **2–3 critics in parallel, each with one focus area**
(shapes and surfaces; composition and life; light and atmosphere; motion from frame runs), fresh context, at most ~25
tool calls, and a **JSON reply** (`tells`, `wow`, `defects[{what, where, severity 1–10, fix}]`) with "be stingy".
Templates: `critic-prompts.md`. Ask for:
- **static bugs:** aliasing, banding, grain, overlapping or floating objects, shadows not touching their objects;
- **motion bugs:** shimmer, clouds or objects stretching or "breathing", LOD popping, crawling noise, camera shake.

**Critics must be fresh and spawned by the session that coordinates.** A subagent that builds the scene often cannot
spawn subagents itself, and a builder grading its own frames is generous: demo 09's builder, following the self-review
fallback, scored its round 5–6/10; two fresh critics on the same frames gave 3/10. When the build is delegated, the lead
runs the critic round on the delivered frames.

**A client without subagents** (this suite is tested with Claude Code; elsewhere it may be missing): run each focus area as
its own pass, with only the images in view and the same JSON reply, written before reading any code or notes; start a
fresh conversation for the critic when the client allows it. Say in the report that the critics were not independent,
score conservatively, and lean on the measured gates (`verify-gates.md` §8) and the user's own review.

Add a **blind regression judge every round**: `scripts/ab-sheet.mjs old.png new.png` → "A, B or same?". It is cheap and
catches regressions that the focused critics, looking forward, miss. Paste the **standing decisions** block
(`SCENE-BRIEF.md` §6b) into every critic and fixer prompt.

With a **real reference photo**, place it next to the render (similar angle if possible) and ask: "where does this differ
from the photo in structure, density, colour, darkness?" (a lens critic, not blind: `verify-gates.md` §10). Add the siblings' questions:
`scenewright-lighting` `references/verify.md` §6 (clay checklist), `scenewright-materials` `references/lookdev.md` §8, `scenewright-procedural`
`references/variants.md`.

**Measure before calling the critic** when a number exists (`__check()`, `scripts/measure.mjs`, `verify-gates.md` §8): numbers catch bugs on
the first pass; eyes are for what numbers can't see.

*Why focused critics and JSON:* one critic asked "what is wrong" returns a long free-form list that mixes taste with bugs
and drifts between rounds; one focus per critic, a fixed schema and "same scale as last round" make rounds comparable.
The structure comes from papercraft's process (MIT), where the `tells` field ("what gave the imitation away") was the most
useful output.

## 3. Keep verification rounds lean: passes, budgets, stopping rules

A **pass** = one critic round (§2) + **one fixer** (or one per owner on disjoint files) inside a time box. At most **3
passes**; the default for a feedback round is 2.
- **Fixer budget**, written into its prompt: about 12 edits, at most 3 capture runs, about 30 minutes; most severe
  first; skip what contradicts a standing decision; re-shoot only the affected shots, re-measure, **revert anything not
  clearly better**; log changed / reverted / numbers before → after.
- **Stop** at whichever comes first: (a) gates PASS or each WARN is explained, the regression judge prefers the new
  build or says "same", and no defect of severity ≥ 7 has a cheap fix; (b) the time box is used; (c) 3 passes.
- **Never "until the critics can't tell the difference"**: against an idealised target that never happens. Critics are a
  direction finder, not a ship gate; the user's eyes decide.
- **No unattended critic loops**, no parallel heavy captures: a cap on rounds is not a cap on time. An autopilot loop is
  attended by rule instead: the user agreed its cost, it has a round cap and a time budget, and every round is recorded
  and decided by `scripts/loop.mjs` (`autopilot.md` §4).

- **Price a check run before starting it**: pages × sizes × variants × minutes per run. Keep a round's automated
  checking within about 20–30 minutes; the full matrix runs once, before delivery. Checks that software rendering
  cannot measure (input latency, fps, pausing in a hidden tab) are not run there: they go on the list for the user's
  device. *Why:* in the merged scroll-page build each page check took 3–9 minutes on a CPU, and one milestone's
  matrix (47 checks × 8 sizes × 5 words × seeds) took about 1.5 hours of a 2.5-hour milestone; latency measured on
  the CPU (300–1000 ms) said nothing about the real device.

With software rendering (no GPU, under 1 fps): intermediate shots at 480×270, only final shots large; warm temporal
smoothing with about 3 frames (`__renderAt(t, 3)`).

*Why:* in an unbounded test round of this suite one pass took 52 minutes; in the papercraft source project a loop of 46
agents ran 7.7 hours before it was killed (fixers ignored their time boxes, eight heavy captures ran at once), and the
33-minute content pass after it improved the look more. Shorten the critic, but **never drop it**: keep at least one
side-by-side against the baseline at the end. In a test round where the critic was skipped for time, nobody caught a
visual regression.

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
5. **A change meant only for speed must leave the picture unchanged.** Capture base and new at the same seed, `t` and
   camera, and require SSIM ≥ 0.995 on every captured frame, plus draw calls and triangles from `renderer.info` before and
   after. SSIM: `ffmpeg -i base.png -i new.png -lavfi ssim -f null -` (the `All:` value; needs ffmpeg on the machine that
   runs it) on the PNGs `compare-look.mjs` saves. Below 0.995, find the frame region that moved before accepting the gain.
   *Why:* an isometric tower-defense case study cut shadow and blur work (draw calls 326 → 190, triangles 1.05 M → 0.41 M)
   and proved the look held with SSIM 0.996, so the speed-up could ship without another critic round.
6. **Shaders that compute the same image another way** (a ray-marched or SDF shader, a rewritten noise): parity is
   stricter than SSIM. `compare-look.mjs` writes `maxDiff`, PSNR and `pctGt3` (% of pixels off by more than 3 levels)
   per frame: keep bit-exact (`maxDiff` 0) or rounding only (`pctGt3` ≤ 0.004 %, PSNR ≥ 65 dB); inspect every frame with
   `maxDiff` > 10 side by side before keeping the change. Ray-marched solids also keep their march counters identical in
   every view (`scenewright-procedural` `references/raymarch-sdf.md` §10).
7. **Timing protocol** (on the real device, §4): one warm-up run, then the median of at least 3 timed runs at the
   delivered resolution; one GPU job at a time (another tab, capture or benchmark running at once invalidates both);
   time the parts separately when they can be (scene pass, post). **Revert a change that is neutral, noisy or slower**,
   even when it reads cleaner or does fewer operations on paper.
   *Why (6–7):* adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), `prompt.md`
   §1, §3–4: on 39 raymarched studies, folding runner-up distances into an early exit looked like a pure speed-up and
   produced `maxDiff` 219; rewrites of already-fast shading math were neutral or slower and drifted to PSNR 38–50 dB.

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
