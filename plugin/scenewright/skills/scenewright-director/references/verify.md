# Verification: critics, measured gates, frame runs, keeping the look

Read this when: you verify anything: stills and frame runs, determinism, focused critics and the regression judge, passes with budgets and stopping rules, fps on the real device, optimising without losing the look, praised items, measured gates, gaps pass, which target to judge against.

The shared verification loop for every sibling skill. Siblings add their own checks (clay render and `__check().light` in
`scenewright-lighting`, the lookdev room in `scenewright-materials`, silhouette IoU in `scenewright-models`); this file is the shell around them.

Contents
1. What to capture: stills and frame runs
2. Image-only critic
3. Keep verification rounds lean: passes, budgets, stopping rules
4. Speed is measured on the real device
5. Optimise without losing the look
6. Keep what was praised
7. Extending approved content
8. Measured gates: a gate, not proof
9. Gaps pass against a target
10. Which target to judge against
11. Lifecycle checks before handing over
12. Checks a still frame cannot make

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

Add a **blind regression judge every round**: `scripts/ab-sheet.mjs old.png new.png` → "A, B or same?". It is cheap and
catches regressions that the focused critics, looking forward, miss. Paste the **standing decisions** block
(`SCENE-BRIEF.md` §6b) into every critic and fixer prompt.

With a **real reference photo**, place it next to the render (similar angle if possible) and ask: "where does this differ
from the photo in structure, density, colour, darkness?" (a lens critic, not blind: §10). Add the siblings' questions:
`scenewright-lighting` `references/verify.md` §6 (clay checklist), `scenewright-materials` `references/lookdev.md` §8, `scenewright-procedural`
`references/variants.md`.

**Measure before calling the critic** when a number exists (`__check()`, `scripts/measure.mjs`, §8): numbers catch bugs on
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

## 8. Measured gates: a gate, not proof

`scripts/measure.mjs` measures a frame (exposure percentiles, clipping, saturation and chroma, colour of the darkest and
brightest 20 %, corner/centre falloff, sharp band and depth-of-field spread, grain on flat areas, bare flat share, edge
density, local contrast, palette in CIELAB) and prints PASS/WARN with a fix hint per WARN.
- **Profiles** `day`, `night`, `flat` gate only what is wrong in every style (crushed blacks, clipping, everything soft,
  black corners). Style-dependent numbers are info until you **calibrate from approved frames**:
  `measure.mjs approved/*.png --calibrate > SCENE-RANGES.json`, then `--ranges SCENE-RANGES.json` on later rounds. A WARN
  then means "further off than anything the user approved", never "bad".
- **Measure against the look target from the first capture**, not only against your previous round. *Why:* in demo 09
  round 1, measuring each pass against the previous one showed no problem, while `--target` on the style reference
  flagged at once what two fresh critics later named as the top tells: bare flat area 72 % vs 36 %, edge density 0.05 vs
  0.10, local contrast 0.06 vs 0.09 (a sparse world without printed detail). The critics scored it 3/10 against 8/10.
- **Regression:** `--target baseline.png` adds tolerance checks against the approved frame and lists palette colours that
  went missing. `--strict` exits 1 on any WARN (a loop gate, never proof).
- **A PASS means "not obviously off".** Metrics see grading, light balance and lens; they do not see shapes, construction,
  density or composition, which decided every verdict in the papercraft source project (an early build passed 19 of 20
  gates while blind critics scored it 3.5 against 7.5–8).
- **Prove a metric responds to its knob before tuning against it.** Change the knob, re-measure, see it move. *Why:* in
  that project a shadow-depth metric never moved while fill and ambient changed, and lighting time went into chasing it.
  The reverse also happens: the detail metrics (`flatPct`, `edgeDensity`) use absolute gradient thresholds, so an exposure
  or contrast change moves them too (demo 09: lifting shadows raised `flatPct` from 32 to 41 with no content change).
  Re-read them after any grade change before concluding that density regressed. `edgeDensity` also rewards speckle:
  larger, legible motifs lower it while reading better, so judge print legibility on enlarged crops, not on that number.
- **In scripted edits, append comments as `/* */`, never `//`.** A `//` comment inserted mid-line swallows the rest of the
  line; when the rest is a complete statement the file stays valid, so `node --check` passes and the code silently stops
  running. Also grep the edited files for comments that contain code, e.g. `grep -nE '//[^\n]*[a-zA-Z_.]+ *= *[^=]' *.js`,
  and read every hit. *Why:* in demo 09 it happened three times: twice a syntax error (caught by `node --check`), once two
  swallowed statements that set every sound's gain and pan, so each footstep played at full, unducked level and the user
  heard an echo.
- **Parse edited files as ES modules, and boot every page variant.** A plain `node --check file.js` reads a `.js` file
  as a script and can pass code that fails as a module (`import`/`export` placement, a stray token after a swallowed
  comment); check with a module parser or `node --input-type=module --check < file`, then load each variant
  (`?map=...`, `?manual=1`) and wait for `__ready`. *Why:* in demo 13 a module syntax error passed `node --check` and
  every capture in that batch timed out on page load.
- **Capture every mode in the first pass** (day and night, each area or biome): a night-only bug (an undefined `dt` in a
  night-only path) slipped past a day-only capture and broke every night frame in demo 09 round 5.

## 9. Gaps pass against a target

The most actionable measurement when there is a target image: shoot the build at the target's pose, cut equal-height
target|build crops per object class (hero, ground, sky, the main prop families), and take medians and ratios: subject
height / frame height, shadow / lit luma, ground / object luma and saturation, corner / centre luma, count of pieces in the
sharp area. Rank the gaps by visibility; give each **one owner and a measured "Do:" line** ("cast shadow 0.45 of lit →
0.7–0.85: lift fill, tint shadow"); end with **what already matches (do not break)**, which goes into the praised list.

## 10. Which target to judge against

In order of preference: (1) an image the user picks; (2) if the user asked for image generation, an image generated from
the build's own screenshots ("this scene, same visual language, better"), so it stays reachable; (3) real photos for
**material truth only** (edge width, penumbra, density); (4) no image: a **written target** (the style line, palette hexes
for `measure.mjs --palette`, numbers from the brief).
- Never use a real photo as the blind A/B reference: critics spot it from context (hands, labels, lens artefacts), so the
  verdict says nothing about the render.
- Targets generated from words alone could not be matched in the papercraft source project (critics picked the build as
  the imitation in 25 of 26 trials, and the loop could not end on its own).
- A reference that already shows the style sets the **look**; a collage of the subject sets the **content**, rebuilt in the
  scene's style. Sort a mixed board before using it.
- **A reference seen through another camera** (a perspective or side view for a top-down orthographic build): take its
  objects, materials, palette and mood; reinterpret what the build's camera cannot show (no sky or horizon from above:
  a moon over water becomes its reflection only, a skyline becomes edge silhouettes). *Why:* in demo 13 a moon disc
  copied onto the pond read as "a giant ball half-sunk in the water" to two critics until it was drawn as a broken
  reflection.
- **Spec self-audit** before building: "would I write this exact spec for any similar prompt?" If yes, push it toward this
  subject (its own landmarks, materials, motion).

## 11. Lifecycle checks before handing over

Bugs in this list don't show in stills, and a software-rendering build machine hides most of them. Run each once per
deliverable and note the result in NOTES (rules: `runtime.md` "Page lifecycle").

| Check | How | Pass |
|---|---|---|
| Resize | Drag the window narrow and wide; rotate a phone | No stretch, no blur after resize, buffer matches CSS size × capped DPR |
| High DPI | DPR 2 device or emulation | Patterns keep their size; uniforms in buffer pixels (`gl_FragCoord` is in buffer pixels, not CSS pixels) |
| Coarse pointer | Touch emulation | Hover-only effects have a tap or idle fallback; targets ≥ 44 CSS px |
| Reduced motion | Emulate `prefers-reduced-motion: reduce` | The chosen policy applies (frozen good frame, stiffer springs, or effect dropped) |
| Hidden tab | Switch tab for 30 s, come back | Loop paused while hidden (`__check()` frame count stops), resumes, no time jump |
| Off screen | Scroll the component out of view | Loop stops; one still frame remains |
| Context loss | `gl.getExtension('WEBGL_lose_context').loseContext()`, then `restoreContext()` | Page survives and redraws, or shows a clear message |
| Teardown | Mount and unmount 10 times (or reload the view) | GPU memory and listener count back to the start (`renderer.info.memory`, DevTools) |
| 120 Hz | A 120 Hz screen, or step the update twice per frame with half `dt` | Motion speed identical to 60 Hz |

## 12. Checks a still frame cannot make

Critics judge stills and contact sheets; some defects only exist when the camera moves, the pointer hovers, the view
changes or the page runs on another machine. In demo 11 the user found seven defects after five autopilot rounds had passed
every gate, and none of them could be seen on a still. Run these for every scene with a movable camera or a UI, and turn
each into a gated number:

| Defect | Run | Gate |
|---|---|---|
| Content glued to the screen (a layer parented to the camera) | `scripts/screen-lock.mjs <url>` | `screenLockedObjects = 0` (undeclared objects keep their screen place while the camera turns 15°) |
| A place, sign or event in the brief the camera can never see (the far bank sat behind a ±35° orbit) | open every view, read `__check()` | `<thing>InView = true` in at least one view for each named thing |
| A UI state that only appears on hover or press (a hover that drew running bands across a "metal" button) | capture frames with the pointer on the element (a short Playwright move) and after a click | a critic sees the hover and press frames, not only the idle one |
| Close-up materials never seen close (moss, silk weave at 1–3 m) | place the camera at the minimum orbit distance (`__setCamera`) next to each close-up material | `minOrbitDistance` small enough for the closest material the brief names; a frame of each |
| Painted details that glow at night (decals with unlit materials) | `__check()` count | `selfLitDecals = 0`: only real light sources (lamps, windows, screens, signs) may be unlit or emissive |
| Light volumes seen from the wrong side (a window shaft toward the camera lies over its own facade as a sourceless band) | frames from the viewer's actual positions | `beamsWithoutSource = 0` and no shaft drawn over the facade it leaves (`beamsCrossingFacade = 0`) |
| Water inside a floating hull (the hull bottom sits below the water plane, so the river surface shows inside the boat) | frames looking into each boat with and without the water mesh; diff them | no pixel inside a hull changes; `waterInsideHulls = 0` read from the uniforms the shader uses (a count of inputs passed in stays green while the cut is off) |
| Text in the page's languages with missing glyphs (Vietnamese letters with two diacritics, such as o with circumflex and grave, in a font without them: the browser composed the marks from a fallback and they split off) | render on the target OS fonts, or list the font stack per language; split text by grapheme (`Intl.Segmenter`) after NFC | fonts with full coverage first in every stack used for that language; no glyph-by-glyph drawing of code points |

*Why:* each of these looked fine on every frame the loop captured; each took one cheap check to catch once named. Add the
row's gate to the brief's acceptance checks as soon as the scene has the feature (a movable camera, a hover, a named
place, a non-Latin language), not after the user finds it.
