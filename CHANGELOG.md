# Changelog

What changed in each version of the `scenewright` skills, why, and which demo it came from. Versions are those of the
plugin (`plugin/scenewright/.claude-plugin/plugin.json`). The review rounds of a demo are in its own `CHANGELOG.md`.
"Laptop" means an integrated-GPU laptop. Skill files are cited as `file.md §N`.

## v0.46.0

What a one-page product showcase taught, and what it cost. The test was one scroll page: a hero with a small word
game grows into a full-screen film, then shrinks into a later section. It ran for over 15 hours in three milestones
without a finished page, most of it in automated check matrices on a CPU, and was stopped: a user on an ordinary plan
could never finish a page that way. The techniques that worked go into the skills; the page and the earlier hero demo
built for it (Cosmic Mobile) are withdrawn from the public demos.

### Added
- **Size the job before building** (`scenewright-director` `SKILL.md` stage 1): estimate rounds and time, plan rounds
  that each end in something the user can open within about an hour, and start with the smallest version that shows
  the idea.
- **Price a check run before starting it** (`verify.md` §3): pages × sizes × variants × minutes per run; about 20–30
  minutes of automated checking per round, the full matrix once before delivery; what software rendering cannot
  measure (latency, fps, hidden-tab pausing) goes to the list for the user's device.
- **One canvas for a scroll page** (`scenewright-procedural` `recipes/one-canvas-scroll-page.md`): one WebGL context
  over a sticky stage, a view rect that follows DOM placeholders from hero to full screen to section, equal handover
  frames, a subject that never shrinks while the frame grows, section text that enters only where the frame has left,
  rects snapped to device pixels.
- **A game inside a scrolling page** (`scenewright-gameplay` `loop-input.md` §8): only the playable pieces take the
  touch (DOM hit proxies with `touch-action: none`), pointer capture once picked, drag on a plane with a snap within
  reach and a calm drift home, the same move by drag, tap-tap and keyboard, hit areas that do not overlap.
- **Games for young children** (`feedback.md` §10): touch areas ≥ 48 px and visible targets ≥ about 28 px measured on
  screen, no penalty, timer or score, response within 100 ms measured on the real device, saves that survive a reload.

### Changed
- **The size matrix runs before delivery, not every round** (`verify.md` §1): iterate at a small size plus the one
  target size most at risk.
- **Random combinations are priced first** (`scenewright-procedural` `variants.md` §14, `verify.md` §1): check all of
  them when a run takes seconds, otherwise a sample with every kind in every slot once plus the extremes.
- **Touch trap** (`scenewright-gameplay` `SKILL.md`): `touch-action: none` on the whole canvas is for full-screen games
  only.

## v0.45.0

Films made of several shots: scene transitions in the gl-transitions format, checked at both ends, a public recorder
for MP4, and a film that is also a scroll page. Built while making the promo film of a test page (eight manual
rounds; the page was stopped before it was finished, see v0.46.0, and is not published).

### Added
- **Scene transitions** (`scenewright-procedural` `recipes/scene-transition.md`, `templates/gl-transition.js` with a
  test): the GL Transition Specification v1 (progress 0 is only the outgoing shot, 1 only the incoming one; `uv` and
  `ratio` only, so it holds at any frame shape); shots render to targets and a full-screen pass mixes them; effects load
  from the pinned `gl-transitions` package on a CDN, each credited with its author and licence. Two files of the
  collection are BSD, not MIT.
- **Both ends of a transition checked** (`scenewright-director` `scripts/glsl-check.mjs --transition`,
  `verify-gates.md` §8): progress 0 and 1 must give the outgoing and incoming image, 0.5 must differ from both, every
  parameter is set; `--self-test` proves the check catches a transition that ignores progress, swaps the images or
  cuts hard.
- **Films** (`formats.md` §6a): storyboard in the brief and in `window.__film`, DOM captions on the same `t`, sound
  rendered on video time through `window.__renderAudio`, and `scripts/record.mjs` (with `lib/record-core.mjs` and a
  test), which draws each frame with `__renderAt`, sets the CSS, encodes the MP4 with the page's sound and checks the
  first frame and the loudness.
- **A film that is also a scroll page plays one segment per gesture** (`recipes/scroll-segment-player.md`,
  `templates/scroll-segments.js` with a test): one wheel burst, swipe or key plays at real speed to the next rest point
  with the scroll bar driven from `t`; a gesture mid-play extends or reverses; dragging the bar scrubs and releasing
  plays to the nearest rest; Home and End cross-fade; reduced motion cross-fades. A free scrub stalls the film half-way
  and loses its timing and sound.
- **Content picked at random per load** (`scenewright-procedural` `variants.md` §14, `conventions.md` §1): a seeded
  generator with `?seed=` to replay, the pick in the hooks, one module that everything reads, layout per slot from each
  item's size, an invariant that labels, DOM text and pick agree, and the checks run for every combination.
- **Felt toys** (`recipes/felt-toys.md`): a silhouette that names the object at phone size (rounded rays read as a
  flower, pointed ones as a sun), stitches along the outline and never across a stroke, letters as one smooth-union
  piece so overlapping strokes show no seams, details flush with the felt.
- **A review server that does not cache** (`scripts/serve.py`, `conventions.md` §7): `Cache-Control: no-store`; a
  plain static server let the browser mix cached modules of the previous round with new ones.

### Changed
- **Lay out by aspect ratio and check at real sizes** (`formats.md` §2 and §8, `verify.md` §1): every block is a
  fraction of the frame, recomputed per size; layout checks run at 1920×1080, 2560×1080, 1080×1920 and 390×844, not
  only at the capture size. Two checks passed at 960×540 and failed at 1080p.
- **Nothing pops at the frame edges at wide aspects** (`formats.md` §2): place the world for 21:9 and wider, and check
  the projected bounds at 4:3, 16:9, 21:9, 32:9 and 9:16.
- **The safe box is for social video only** (`formats.md` §4): on a web page, captions sit at the bottom and an end
  card is centred.
- **The first frame of a video is complete** (`formats.md` §4): no fade-in; fade out if wanted, sound ramped in over
  20 ms.
- **Open the AudioContext at load, suspended, and resume it on the gesture** (`scenewright-audio` `synthesis.md` §8,
  SKILL.md step 3): creating it at the click put a visible hitch in the first frames.
- **Captures a judge will see run one at a time** (`verify.md` §1): under load, a caption left from the check pass
  leaked into a first frame and the blind judge marked the build down for it; re-capture any frame that shows what the
  live page does not, before judging.

## v0.44.1

The wait and the entrance of an embedded scene. From demo 17a, round 4: the published page showed an empty night sky
while Three.js and the materials loaded, then the mobile popped in.

### Added
- **The wait and the entrance** (`scenewright-director` `conventions.md` §10, embedded checklist): a waiting state in
  the scene's own language where the subject will be, not a bar or a spinner; shown only if the wait passes ~0.25 s
  from navigation start, driven by the real load stages with a slow creep between them, never in recordings or over
  the fallback; then an entrance that starts out of frame, ends exactly in the rest pose by a declared `t`, leaves the
  measured motion alone and can be skipped.

### Changed
- **Live scene clock** (`conventions.md` §10, Time): live, the clock starts when the scene first runs, not at page
  load, so a slow load does not skip the entrance. Recordings still start at `t = 0` with the CSS.
- **Reading `motion.mjs jumps`** (`verify-live.md` §12): localise a flag before calling it a pop. A lone spike in one
  region is a pop; a smooth ramp is fast motion, and seeked CSS text can snap a pixel row in a capture only.

### Fixed (pitfalls written down)
- An exponential approach to a target never arrives, so a "go to the next stage when reached" test never fires: treat
  "within 0.5 %" as arrived.
- A CSS `filter` on an SVG that is redrawn every frame repaints the whole layer each frame (the loader nearly stopped
  on a software renderer).

## v0.44.0

One scene for three uses (an embedded section of a page, a recorded video, light interaction), DOM and canvas captured
at the same time, timing from size, gates declared before the data, and a Three.js API lint. Built and tested with demo
17a (Cosmic Mobile), a closed autopilot loop of three rounds.

### Added
- **One scene, three uses** (`scenewright-director` `conventions.md` §10):
  - the time contract;
  - an embedded checklist, DOM first: real HTML text, a fallback, paused off screen, reduced motion, props proven to
    change the image, two instances on one page;
  - `mount(element, props)` → `{ update, renderAt, dispose }` and the `sw-` prefix;
  - the recorded and interactive uses.
  - The director asks "how is it used" at stage 1, and `scene-brief.md` has a Uses block.
  - Checks in `verify-live.md` §11–12 (new file, split from `verify-gates.md`).
- **DOM and canvas at the same t** (`scripts/lib/css-seek.mjs`):
  - every CSS animation and transition is paused and set to the scene time, after a warm-up seek;
  - `frames.mjs` and `compare-look.mjs` use it by default (`--css=off`, `--css-offset`, `--css-only`);
  - `frames.mjs --dense=from:to[:step]` captures every 1/120 s across a state change.
- **`motion.mjs`:**
  - `jumps` flags a one-frame pop: a step above 3× the median, a floor, and 2× a reference run;
  - `profile` measures a line across a seam or halo.
- **`attribute.mjs`:** names the scene object that owns a pixel, with a control render (exit 4 when the page is not
  deterministic).
- **`three-lint.mjs`:**
  - a static Three.js API lint judged against the release the page pins;
  - an API removed by then is an error, a deprecated one a warning, one that changes in a later release a note;
  - `--target` shows what breaks before an upgrade;
  - page rules for GLSL or EffectComposer under WebGPU, pass order and renderer counters.
- **Physical timing** (`scenewright-procedural` `templates/physical-timing.js`, tested):
  - frequencies from size: pendulums, a hanging ball, a rod, deep and shallow water waves, a cantilever;
  - closed-form damped motion, a sub-stepped spring, `measureOscillation` (zero crossings and log decrement);
  - rules in `animation-video.md` §2, `vegetation.md`, `gaps.md` §6 and `scenewright-animation` `secondary.md` §5.
- **Gates declared before the data** (`loop.mjs`):
  - autopilot needs `--brief` and hashes its acceptance section;
  - a changed check or a looser budget is refused without `--gates-changed "<the user's words>"`;
  - `verify-gates.md` §8, `autopilot.md` §2.
- **Critics tag findings** `[obs]` (pointed at in an image) or `[hyp]` (a guess); the fixer acts on `[obs]`.
- **Renderer choice** (`threejs.md` §11): WebGL with GLSL or WebGPU with TSL, and the official llms.txt docs, keeping
  the pinned release.
- **Use-case eval cases** (`evals/job-*`): a hero section, a scene video, a kids' word game.

### Changed
- `autopilot.md` §7–8 moved to the new `autopilot-mechanics.md`. §8 is now "Mechanics and agent rules":
  - a wait is at most 10 minutes;
  - another agent's message is never the user's approval.
- `loop.mjs gates`:
  - a mode with no GPU renderer (a no-WebGL fallback) reports `info.render: null` and is skipped by `--max`; a missing
    value is still an error;
  - a budget first given in a later round becomes its baseline.
- A fallback draws the same subject in the same place, for example an inline SVG from the scene's layout data
  (`conventions.md` §10). From demo 17a.
- A long page gets one judge sheet per section (`critic-prompts.md` §3). From demo 17a: a whole page shrank to a 578 px
  strip and the judge read it the wrong way.

### Fixed
- **`compare-look.mjs` and `flicker.mjs` captured too early.**
  - Both accepted a page as soon as `__renderAt` existed. A page that builds its scene after an `await` was captured at
    its first frame for every variant, so working props read "changes nothing".
  - They now wait for `__ready === true` (`scripts/lib/ready.mjs`, tested). A page without it is accepted 3 s after
    load, with a warning.
  - `conventions.md` §3: set `window.__ready = false` first.
- Blender templates set `use_nodes` only when a material has no node tree (`render_sheet.py`, `prepare_model.py`,
  `build_codefox.py`).

## v0.43.1

Lessons from demo 16 (Spiral Plaza), the closed autopilot test of v0.43.0.

### Added
- **Combinators and the bound** (`scenewright-procedural` `raymarch-sdf.md` §11):
  - the rounded intersection keeps the bound only where the two gradients are orthogonal; next to a twist it can grow
    √2 times faster than the distance;
  - run the Lipschitz pair test on the whole field, after every shape change.
  - Found by the GPU property check while the march counters and every image looked right.
- **A marched object inside a mesh scene lights itself with the scene's own terms** (`raymarch-sdf.md` §11;
  `scenewright-lighting` `verify.md` §2):
  - the same hemisphere irradiance and the same local-light function as the meshes, no fill of its own;
  - checked in clay against a shaded mesh of the same albedo at every stop of the time slider.
  - A spire lit by its own terms got brighter at night than at sunset; critics on stills missed it over four rounds.
- **Every acceptance check needs a switch that must make it fail** (`scenewright-director` `verify-gates.md` §8).
- **A new row in `verify-gates.md` §12:** light that changes in the wrong order across a slider.
- **Fixer and judge** (`critic-prompts.md` §3, §5):
  - the fixer gets target ranges, not directions;
  - layout defects are checked in the code before a fixer gets them (one camera can fake them);
  - the judge is decoded by its `better` field and the key only.

### Fixed
- `templates/sdf-props.glsl` says why its sampling shell starts beyond the corner radius: a shell sized from a face
  reaches inside near the corners, where a correct SDF fails the `|∇d| = 1` test.

## v0.43.0

Lessons from [shader-skills](https://github.com/gokayfem/shader-skills) by Gökay Aydoğan (MIT), a GLSL skill built
around a tested function library, a checker and an eval suite. Most of its rendering advice was already in the skills
(the dynamic-resolution numbers came from the same underwater scene), so this release takes the parts that check work:
code is newly written, rules and designs are credited in place and in `THIRD_PARTY_NOTICES.md`.

### Added
- `scripts/glsl-lint.mjs`: a static GLSL lint that needs no browser. It reads `.glsl` files, GLSL template literals in
  JS and HTML, and `glsl` fences in Markdown, and flags what every compiler accepts but the spec leaves undefined or
  GPU-dependent: `smoothstep` edges or `clamp` bounds out of order, `pow` of a negative literal, sine hashes. CI runs it
  over the skills (`verify-gates.md` §8).
- **Routing evals** in `plugin/scenewright/evals/`: one case per skill, including the audio/animation and
  lighting/materials boundaries, and five near misses that must fire no skill (CSS gradient, matplotlib noise, a Unity
  compute shader, ffmpeg loudness, Blender renders for a shop). `tests/plugin-evals.test.mjs` checks every eval case of
  the plugin against the `claude plugin eval` format for free and runs each grader pattern on example inputs.
- **Exact, bound or approximate** labels for distance functions and the Lipschitz constant of a twist
  (`raymarch-sdf.md` §11), with `templates/sdf-props.glsl`: GPU property checks (projection onto the surface, signs,
  Lipschitz, smooth-union band), each with a negative control.
- A diagnosis table for slow scenes, "change one thing and read the answer" (`perf-scale.md` §10), and LOD chosen by
  the error in pixels instead of metres (`perf.md` §3).
- `templates/oklab.js` (tested) and the procedural recipe `oklab-gradients`: sky, fog and palette ramps mixed in Oklab
  or OkLCh, with measured reasons (mixing sRGB numbers dips darker than both ends; linear RGB runs bright).
- Materials recipe `hex-tiling`: one baked tile sampled on a random triangle lattice, without seams or repeat.

### Fixed
- The autopilot estimate (`loop.mjs estimate`) is recalibrated on a measured four-round loop (a medium scene, one
  builder, three critics and a judge): 2.76 M new tokens, 58 M processed, 87 minutes. The old ranges gave 0.9–2.1 M.
  A lone builder's fix round costs about as much as its first build, because it fixes the whole defect list; each
  critic or judge costs 0.05–0.07 M; processed tokens are 12–25 times the new ones, not 8–15. The medium range for that
  loop is now 1.9–3.6 M; `--critics` counts the judge too.
- Three recipes and one reference taught `smoothstep` with reversed edges, which `raymarch-sdf.md` §11 already lists as
  undefined: `lightning-arc`, `foreground-cutout`, `closeup.md` §2. The lint found the first two; the third was in prose.
- `glsl-check.mjs` left its render target bound to texture unit 0, so a check that sampled any `sampler2D` read the
  target itself: WebGL skipped the draw and every group failed with no error.

## v0.42.1

### Fixed
- The autopilot estimate (`loop.mjs estimate`) was far too low for scenes built by several agents: it priced every round
  like one builder. It now counts builders and critics, prices round 1 (a build from nothing, plus a foundation pass when
  builders share a page) apart from later rounds that only fix, and adds the lead's own work. In a test run, round 1 of
  a large scene with six builders used about as many tokens as the old estimate gave for five rounds.
- `flicker.mjs` and `compare-look.mjs` cut `--query=a=1&b=2` after the first `=`, and could start measuring before the
  page had built its content (`__ready`), so the frames came out black.

## v0.42.0

Lessons from [glsl-studies](https://github.com/gokayfem/glsl-studies) by Gökay Aydoğan (MIT): a large set of
code-only GLSL studies with a measured QA contract. Its shaders are full-screen raymarches, so the ideas are carried
over to meshes, baked textures, particles and cheap post; code is rewritten, designs and numbers are credited in place
and in `THIRD_PARTY_NOTICES.md`.

### Added
- **Checking raymarched shaders:** five march counters behind `?diag=march` that an optimised shader must reproduce;
  rules for correct solid SDFs (normals, step size and bisection, soft shadows, NaN sources) and measured speed-ups with
  their traps, in the new procedural `raymarch-sdf.md` §10–13.
- `scripts/glsl-check.mjs`: known-answer GLSL checks, one test group per colour channel, with a negative control that
  proves each channel can fail; also a compile-only gate.
- Pixel parity for A/B (maxDiff, PSNR, share of changed pixels) in `compare-look.mjs`, a timing protocol in
  `verify.md` §5, a camera-orbit stability measure in `flicker.mjs`, and a strict grayscale clay (`?diag=gray`, no
  colour left, NaN pixels flagged) in lighting `verify.md` §2.
- **Wind with gusts:** `templates/wind-field.js` (GLSL chunk and a tested JS mirror). Plants lag behind a gust, overshoot
  and recoil without per-frame state, gust fronts travel across the field, normals stay exact, particles drift with the
  same field (`vegetation.md` §9).
- Procedural recipes: stateless rain rings on water, a timeline for looping effects, caustics by splatting light
  packets, heat haze, a Kelvin ship wake. Seamless looping noise (`animation-video.md` §9), richer volume integration
  and dunes and badlands (`gaps.md` §2, §4).
- Materials recipes: hierarchical cracks (with `hierCracks()` in `matcore.js`), drying rings and water marks,
  metallic flake car paint, hammered metal, crackle under a glaze, Damascus steel, opal. Thin lines below one pixel
  that keep their energy (`closeup.md` §12), borders with a width in metres and rust spreading from its sources
  (`weathering.md` §3), bands between two boundaries (`noise-patterns.md` §5).

### Fixed
- Credits by name for techniques the skills already used: interleaved gradient noise (Jorge Jimenez, 2014) and the
  polynomial smooth minimum and tetrahedral SDF normals (Inigo Quilez).

## v0.41.3

### Changed
- The review loop (`autopilot.md`) now says it has not been compared with manual rounds in a blind A/B: it is offered
  to save the user's time, not as the way to a better scene. The page is a little shorter to stay under its size limit.

## v0.41.2

### Changed
- The review loop script needs the user's quoted agreement, reads the gates itself and times the rounds (as in v0.23.3).

### Fixed
- Demo 13 did not start since v0.40.0: the rename had changed a property name in its code. A test now parses the scripts
  of every demo.

## v0.41.1

Fixes after a check of every line and citation of v0.41.0.

### Fixed
- About 300 words lost when topic files were split (lighting `shadows.md`, procedural `gaps.md`).
- Ten citations that still pointed at the old file.

## v0.41.0

The suite is reorganised so it can keep growing without hitting size limits.

### Added
- **`scenewright-audio`**, split from `scenewright-procedural`: sound requests come on their own and read differently
  from every other skill.
- `tests/skills-structure.test.mjs`: name rules, descriptions of at most 700 characters, references of at most 2,500
  words.

### Changed
- Descriptions say when to use a skill instead of listing its techniques, so adding a technique no longer touches them.
- Ten long topic files are split by section. Section numbers stay, and each original file says where a section went.

## v0.39.0

Lessons from a pencil action-RPG case study.

### Added
- A style line drawn in **ballpoint and coloured pencil on paper**, with recipes for hatching, one-sided ink edges and
  pencil icons.
- **Endless worlds and dungeons**: procedural `worldgen.md`, `templates/worldgen.js`, `templates/dungeon.js`.
- **RPG systems**: gameplay `rpg-systems.md` and `templates/rpg-core.js` (hits, stats, loot, skill trees, saves).
- Accessibility settings (gameplay `feedback.md` §9).

### Changed
- The key light's height is clamped so shadows never graze, and the moon has its own arc (lighting `sky-sun.md` §6).

## v0.38.0

### Demos
- **13 Sunset Pass**: a 2.5D pixel-diorama action game in two levels. The second level was built by the autopilot loop.

### Added
- **Marginal gates** in `loop.mjs`: a near miss stays on the fix list but no longer disqualifies a round that the blind
  judge preferred. In demo 13 the judge preferred every later round while the script kept naming round 1.
- Positive controls: a "can't happen" check must also catch the rule being broken on purpose. One read 0 while a
  walkable gap existed.
- Balance of several attack families with a measured table; sealed boss rooms.

### Changed
- Pixel diorama: a texel of 3 px at 1080p with zoom 1.25, so characters read.
- Flat ground no longer casts shadows; the shadow pass of a dressed level halved.

## v0.37.0

### Added
- Three pixel style lines: **classic 2D**, **strict palette with dither**, **pixel-rendered 3D diorama**. Every sprite,
  tile and font is drawn in code.
- Eight procedural recipes, `templates/pixel-font.js` and `templates/texel-textures.js`.
- An orthographic game camera (procedural `camera.md` §12) and budgets for firelit scenes (lighting `rigs.md` §5).
- Gameplay: attract mode, room transitions and checkpoints, randomness that feels fair, senses of enemies.

## v0.36.2

### Demos
- **12 Ink wash temple**: walk through a Chinese ink wash painting in first person.

### Added
- What to do when notes arrive while a closed loop runs: say what a change in the middle can undo, then let the user
  choose. In demo 12 such notes mixed with the critics' fixes.
- For an unfamiliar subject, look for references first and ask for pictures when there are few. Four pictures fixed
  peach and pine trees that had been rejected twice.

## v0.36.1

### Fixed
- The cut-out of a floating hull is its waterline, checked by the pixels it changes. In demo 11 the first fix never
  switched on while its check stayed green.

## v0.36.0

### Demos
- **11 Rain and lanterns**: a riverside town on a rainy night, built by five autopilot rounds without user notes, then
  four manual rounds.

### Added
- Checks that a still frame cannot make (director `verify.md` §12): content locked to the screen, whether the camera can
  reach every named place, hover frames, close views. Each one is a fault found by hand after the loop had finished.
- `scripts/screen-lock.mjs`.

### Changed
- `loop.mjs` never picks a round that the blind judge rejected.
- The liquid metal recipe is rebuilt around a reflected environment; the old bands read as stripes.

## v0.35.1

### Demos
- **10 Painted cottage**: built by a Blender script from one picture (scored 7/10). The model is built locally.

### Added
- A see-through check for closed shells, and size error per axis when there is a single picture (models
  `blender-modeling.md` §6).

## v0.34.0

### Added
- **The recipe layer**: one file of at most 80 lines per object or effect, read only when it is asked for, so formulas
  for single objects do not swell the skills. The first 21 recipes.
- Canvas 2D and type (procedural `canvas-type.md`).
- An audit of what the repository publishes, run in CI.

## v0.33.2

### Demos
- **09 Paper diorama**: an endless pop-up paper world across six lands, in nine rounds. The idea comes from
  papertrails and papercraft by Shikhar.

### Added
- v0.33: more than four biomes, lands that declare what they do not have, perched creatures that move with their host,
  rain as ribbons with splashes at a measured rate.
- v0.32: installable as plain Agent Skills. A stylized night rig, water strokes and reflections, one size table against
  the hero, tiles that fold completely flat, and scripted runs of played scenes.
- v0.31: **`scenewright-gameplay`**. Chunked wave function collapse, paper in code, a game follow camera, a sound event governor.

### Fixed
- The walk cycle advances with distance, not time, so feet no longer slide.

## v0.25.1

### Demos
- **08 Character control**: walk, run, jump, cast and bow with a fox modeled by a Blender script; the same clips also
  drive a model you download.

### Added
- **`scenewright-animation`** (v0.24): rigs in headless Blender or in code, clips written once in character space,
  stride matching and foot locking, props in the hand, springs and cloth. Planted feet slid 0.67 m/s walking before foot
  locking and 0.016 m/s after.
- Ask for the motion style before writing clips. The first round, close to real motion, was judged "tiptoeing".
- Three cases for a rig: keep the author's, rebuild it after the author's, or confirm the skeleton with the user.
- Lessons of demo 06: a person built in the browser from a distance field, surf never narrower than the mesh can draw,
  wildlife that follows the weather, rare visitors as scheduled visits.

## v0.23.3

### Demos
- **07a Anime forest flight**: an endless flight behind a ladybug. Ask which style "cartoon" means; a follow camera must
  not shake the frame; the subject's sound is woven into the music.

### Added
- **The review loop** (director `autopilot.md`, `scripts/loop.mjs`): manual rounds, or a closed autopilot loop. A script
  decides to continue, stop or ask, with a cap on rounds and time.
- What the loop relies on is held by the script, not by text: the estimate in tokens and time, the user's quoted
  agreement, gates read from what the page reports, no dropped checks, its own clock. A test run had skipped all of
  these while the rules were only written down. Malformed or incomplete input is never counted as a pass.
- Critics with one focus area each, a blind judge that compares every round with the one before, a world-logic critic
  whose every issue comes with a check that can be measured (`critic-prompts.md`).
- Measured gates for a frame (`measure.mjs`), blind sheets (`ab-sheet.mjs`), captures at exact times (`frames.mjs`).

### Changed
- The limit of two critic rounds is replaced by passes with a budget and stop rules (`verify.md` §3).

### Known limits
- The loop has not been compared with manual rounds in a blind A/B yet; in a test run the judge preferred the build the
  loop started from. It saves the user's time; it is not shown to give a better scene.

## v0.23.2

### Demos
- **06 Desert island**: one view in five times of day and seven weathers, fully in code. Fire is a pure function of time
  and weather, and rare visitors come as visits.
- **05 Pizza studio**: shadows that stay attached, and the limits of food and glass in pure code.
- **04 Daisy field**: the run without the skill won the first round. Observe the real plant before building it.
- **03 Mossy brick and rusted steel**: weathering that has a cause, and why materials became their own skill.
- **02 Game sound effects**: short, harsh impacts, variants you can hear apart, loops without a seam.
- **01 Sky flight at sunset**: stability over time beats detail; keep the approved look while optimizing.

### Added
- Five skills: `scenewright-director`, `scenewright-procedural`, `scenewright-models`, `scenewright-lighting`,
  `scenewright-materials`.
- A shared test toolkit (screenshots, flicker, audio capture, blind A/B pages) and tests of the template code.

## Earlier versions

| Version | Main change |
|---|---|
| v0.22 | Sun through a forest canopy from one opacity map; grass in three layers |
| v0.21 | Style families, comfortable follow camera, music that fits the style |
| v0.19–0.20 | Model as mold: shape from a model, color from code |
| v0.18 | Shared workflow moved to the director |
| v0.16–0.17 | Materials skill; materials generated in code only; evaluation light kept apart from presentation light |
| v0.14–0.15 | Lighting skill; shadows by profile |
| v0.13 | Models built in Blender from reference pictures |
| v0.12 | Director skill and the shared test toolkit |
| v0.11 | Models skill |
| v0.10 | Scene assembly with overlap checks, indoor shadows, glass |
| v0.7–0.9 | Constrained camera, vegetation, a frame loop that survives errors |
| v0.5–0.6 | Three.js, sound effects, variants that keep the approved look |
| v0.3–0.4 | Ray-marching speed; optimizing without changing the look |
| v0.1–0.2 | Procedural skill; verification includes motion |
