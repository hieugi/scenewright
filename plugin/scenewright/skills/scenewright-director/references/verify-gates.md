# Verification: measured gates, targets, lifecycle checks

Read this when: you turn a criterion into a measured gate, run a gaps pass, choose which target to judge against, check the page's lifecycle before handing over, or check what a still frame cannot show (motion, interaction, sound, time).

Split from `verify.md` (same section numbers; the other sections are there).

Contents
8. Measured gates: a gate, not proof
9. Gaps pass against a target
10. Which target to judge against
11. Lifecycle checks before handing over
12. Checks a still frame cannot make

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
- **Every acceptance check needs a switch that must make it fail** (`?mix=rgb` for an Oklab ramp, `?diagbreak=step` for
  march counters, a removed `1/L` for a twist bound). Run both; a check that passes both ways measures nothing. *Why:* a
  first sky-ramp check passed with linear RGB as well, so it could not show what Oklab added.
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
| Thin features that shimmer when the camera moves (wires, hair tips, grass, fine SDF detail) | `scripts/flicker.mjs <url> <t> 7 --orbit=2`: the camera steps 2° per frame at a fixed `t` | `mad2` (second difference: flips from frame to frame, unlike parallax, which slides) no higher than the baseline or than the scene with the feature off; `mad2` above `mad1` means aliasing, pixel snapping or unsettled temporal smoothing (raise `--warm`). For scale: at 1.5° steps a visibly shimmering wire read 22, stable studies 2–10 (method and numbers adapted from glsl-studies, Gökay Aydoğan, MIT, `fibres/README.md`, `fur/FUR_REPORT.md`) |
| Light that changes in the wrong order across a slider (a shaded wall brighter at night than at sunset) | sweep the time or weather slider at a fixed camera; measure fixed shaded patches, in clay | each patch dims and brightens in the order its light does; a custom-shaded object tracks a mesh of the same albedo (`scenewright-lighting` `references/verify.md` §2) |
| Text in the page's languages with missing glyphs (Vietnamese letters with two diacritics, such as o with circumflex and grave, in a font without them: the browser composed the marks from a fallback and they split off) | render on the target OS fonts, or list the font stack per language; split text by grapheme (`Intl.Segmenter`) after NFC | fonts with full coverage first in every stack used for that language; no glyph-by-glyph drawing of code points |

*Why:* each of these looked fine on every frame the loop captured; each took one cheap check to catch once named. Add the
row's gate to the brief's acceptance checks as soon as the scene has the feature (a movable camera, a hover, a named
place, a non-Latin language), not after the user finds it.
