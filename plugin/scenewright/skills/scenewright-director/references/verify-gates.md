# Verification: measured gates and targets

Read this when: you turn a criterion into a measured gate, run a gaps pass, or choose which target to judge against.

Split from `verify.md` (same section numbers): §1–7 are there, §11–12 in `verify-live.md`.

Contents
8. Measured gates: a gate, not proof
9. Gaps pass against a target
10. Which target to judge against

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
- **Declare every gate before the data, with its reason, and never lower it to pass.** Write each acceptance check in
  the brief (§5) before round 1: name, threshold, and one line of why ("calls ≤ 200: integrated-GPU laptops").
  `loop.mjs init` keeps a hash of that section and the first round's `--max` budgets; a later change is refused in
  autopilot until the user agrees (`record --gates-changed "<their words>"`) and every change is listed by `show`.
  A gate that fails is a finding: fix the scene, or ask the user whether the gate was wrong, and say which. *Why:* a
  threshold moved after seeing the numbers always moves toward a pass, so the gate stops measuring anything; the
  physics and sculpt pipelines this rule comes from (video-to-physics, image-to-sculpt, Gökay Aydoğan, MIT) write
  every acceptance line before the first run for that reason.
- **Every acceptance check needs a switch that must make it fail** (`?mix=rgb` for an Oklab ramp, `?diagbreak=step` for
  march counters, a removed `1/L` for a twist bound). Run both; a check that passes both ways measures nothing. *Why:* a
  first sky-ramp check passed with linear RGB as well, so it could not show what Oklab added.
  Where one switch is not enough, run **n broken variants and one known-good control**, and report "caught k of n,
  good control passes" in the round log: a check that catches 2 of 6 breaks is a partial check and is named so, and a
  check whose good control fails is broken itself, not the scene.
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
- **Lint shaders before compiling:** `node scripts/glsl-lint.mjs <page dir>` reads `.glsl` files, GLSL template
  literals in `.js`/`.html` and `glsl` fences in Markdown, without a browser. Errors: `smoothstep` with literal edges
  not increasing (write `1.0 - smoothstep(lo, hi, x)`), `clamp` with literal bounds reversed, `pow` of a negative
  literal; warning: `fract(sin(...) * 43758.5453)` hashes (use an integer hash). *Why:* the spec leaves these undefined
  or GPU-dependent, so every compiler accepts them and software rendering usually draws the expected pixel; the lint
  found reversed edges in three recipes the skills themselves shipped. CI runs it over the skills
  (`tests/glsl-lint.test.mjs`). Rules adapted from shader-skills (Gökay Aydoğan, MIT,
  https://github.com/gokayfem/shader-skills), `glsl_tools.py check`.
- **Lint Three.js code against the release it pins:** `node scripts/three-lint.mjs <page dir>` reads the page and its
  modules without a browser and reports APIs removed, renamed or misused, each with the release where it changed:
  the encoding API and `physicallyCorrectLights` (gone), `three/examples/jsm` paths (do not resolve under the import
  map), GLSL materials or `EffectComposer` under `WebGPURenderer` (do not run), FXAA before `OutputPass`, a half-size
  bloom that the composer resizes, `renderer.info` read after the post passes, and more. The pinned release comes from
  the page (import map, CDN URL, `package.json`); changes after it are notes, and `--target=<release>` lists what an
  upgrade breaks. *Why:* code written from memory mixes releases; each of these runs without an error message or with
  one warning and looks almost right. CI runs it over the demos and the skills (`tests/three-lint.test.mjs`). Rule list
  adapted from threejs-skills (CloudAI-X, MIT, https://github.com/CloudAI-X/threejs-skills), "Common Mistakes".
- **Compile every hand-written shader before any capture.** `glslangValidator -S frag file.glsl` when it is installed
  (strict GLSL ES; exit 0 and no errors), otherwise `scripts/glsl-check.mjs --compile-only file.glsl` (the browser's
  WebGL2 compiler; prints the log with warnings, such as `pow` of a constant negative, exit 2 on errors). Join shared
  chunks in the order the page joins them. *Why:* a shader that fails to link draws nothing, and a capture loop on
  software rendering spends minutes per frame before anyone reads the console.
- **Known-answer checks for shader maths** that a picture cannot judge (a phase function, absorption, Fresnel, an SDF
  operator, an inverse deformation): a tiny fragment shader computes each group of tests at every pixel of a small
  RGBA8 target (inputs vary with `gl_FragCoord`) and writes 1.0 per channel where the group passes; all white = pass, and
  a failing channel names its group. **Every channel needs a negative control** that must fail: the expected value is
  shifted when `CHECK_BREAK` equals that channel. Run with `scripts/glsl-check.mjs check.glsl [shared.glsl ...]`;
  `--self-test` runs four such groups (phase function normalised to 1, Beer–Lambert sub-steps, Fresnel at normal
  incidence and total internal reflection, tetrahedral SDF normal) with their controls. Build test inputs exactly (a
  normalised direction) and set tolerances above the implementation's error for `sin`, `sqrt` and `length` (about
  1e-4 relative under software rendering), or the check fails on its own inputs. Pattern adapted from glsl-studies
  (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), `common/checks/README.md`; their checks also cover
  wind deformation, engraving and coating SDFs, and a reflection path. *Why:* a constant missing from a phase function
  (`scenewright-procedural` `references/raymarch.md` §5) shows only as fireflies far away; a known answer finds it in
  one run, and a check whose negative control still passes tests nothing.
- **A scene transition is checked at both ends before it is shown.** `scripts/glsl-check.mjs --transition
  Name.glsl [--param=k=v] --out=dir` draws a file in the gl-transitions format between two test images that differ at
  every pixel: progress 0 must give the outgoing image and 1 the incoming one (99.5 % of pixels within 3/255), and 0.5
  must differ from both; every parameter is set from its default or `--param`, and a missing one is an error, as it
  would read 0. The strip (`progress` 0, .25, .5, .75, 1) shows the shape: `CircleOpen` is an ellipse at 16:9, page
  curls leave alpha near 0. `--transition --self-test` proves the checks catch a transition that ignores progress, one
  that swaps the images and a hard cut. *Why:* a swapped or unfinished transition flashes the wrong shot for one
  frame, which a still from the middle never shows (`scenewright-procedural` `recipes/scene-transition.md`).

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
