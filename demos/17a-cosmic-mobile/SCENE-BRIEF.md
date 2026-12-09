# Scene brief — 17a · Cosmic Mobile (hero section of a landing page)

> Brief for the acceptance demo of skills v0.44.0 (three-use contract, DOM and CSS captured at the canvas's time,
> timing from size, gates declared before the data, Three.js API lint). Written before round 1; the acceptance section
> (§5) is not loosened later without the user.
>
> **Precedence when sources disagree:** the user's explicit word > standing decisions (§6b) > style line > target image >
> other references > critics > metrics.

## 1. Purpose and profile

- **Purpose:** the hero section of the landing page of **Lullabet**, an invented English-learning app for young children
  (ages 4–7). Not a real brand; no logo or name of a real company.
- **Uses** (`conventions.md` §10): **embedded section** of a normal page (main use), **recorded** (demo 18 reuses the
  scene for a promo video), **interactive** (light: pointer or touch blows a breeze).
  - Embedded: the hero is the first section of `index.html`; below it 3–4 ordinary sections (what children learn, how a
    lesson works, for parents, footer) in plain HTML/CSS. Fallback without WebGL: a still drawn by CSS (night gradient,
    a few CSS-drawn stars) with the same headline and button. Props (attributes or an options object), each with a
    default and range, each proven to change the image: `wind` (0–1, default 0.35), `spin` (bar drift speed, 0–1,
    default 0.4), `palette` (`warm` default, `dusk`), `pieces` (5–9, default 7). Reduced-motion pose at a chosen good `t`.
  - Recorded: 16:9 and 9:16 by `?size=` / `?aspect=`; headline and button are DOM layers captured at the same `t`.
  - Interactive: pointer and touch (a gust from the pointer's sideways speed); replayable with `?reel=gust` (a scripted
    gust at t = 6 s).
- **Profile:** light — integrated-GPU laptop and mid-range phone; the page must scroll smoothly while the scene runs.
- **Reference device for measuring:** the user's integrated-GPU laptop, Chrome, 1080p; a phone at 390 × 844 CSS px.
- **Speed target:** ≥ 50 fps on the laptop at 1080p with DPR capped at 1.5; ≤ 60 draw calls, ≤ 300 k triangles.

## 2. Style and references

- **Style line (user, 2026-12-09): painted wood + felt, warm pastels.** A handmade baby-room mobile: bars of pale
  oak or beech with visible grain and a soft satin finish; planets and a moon of **felt** (soft fibre, slightly fuzzy
  silhouette, visible running-stitch seams); stars of **painted wood** in butter yellow; thin cotton strings. Night
  background: a calm blue-violet nursery dusk, not black. Warm, gentle, safe; nothing neon, nothing glossy plastic.
- **Palette (written target):** night `#2B2F5E` → `#4A4380` (gradient), felt planets `#F2A7A0` (coral pink),
  `#9FD3C7` (mint), `#F6C88F` (apricot), `#B9A6E0` (lilac), moon `#F4ECD8` (cream felt), stars `#F7D774` (butter),
  wood `#D9B98C` (pale oak), string `#EDE4D3`, text cream `#FFF8EC`, button `#F7D774` with text `#2B2F5E`.
- **Reference photos:** none; features of the real thing listed here: a mobile is a tree of horizontal bars, each
  hanging from one point near its balance point, pieces on strings of different lengths; bars turn slowly and swing
  back (a torsion pendulum); pieces swing at different rates by length; felt shows soft fibre and seams, painted wood
  shows grain under the paint at the edges.
- **Type:** a rounded, friendly system stack (`ui-rounded, "SF Pro Rounded", "Nunito", system-ui, sans-serif`), no
  font files. Headline large (clamp 2.4–4.2 rem), short: "Little words, big dreams." Subline one sentence. One
  button: "Start the first lesson".

## 3. Technical choices

- **Content source:** code only (no images, models, textures or font files). Wood grain and felt fibre generated in
  code (canvas or shader).
- **Renderer:** Three.js **r170 pinned** via import map (`three@0.170.0`), `WebGLRenderer`, GLSL patches allowed.
- **Camera:** fixed, framing the mobile on one side of the hero so the headline has a calm area (desktop: mobile
  right, text left; phone: mobile top, text below). No user camera control.
- **Audio:** none.
- **Timing (`scenewright-procedural` `templates/physical-timing.js`, copied into `js/`):** each piece's swing frequency
  from its string length and size (`hangingBallHz`); each bar a torsion pendulum with a declared natural frequency and
  damping ratio ζ; free motion in closed form (`dampedFree`), the pointer gust through `springStep`. Intro: the mobile
  is released at t = 0 with a twist and settles over ~10 s while the headline fades in (CSS animation from scene t = 0).
- **Constraints:** static files for GitHub Pages under `/scenewright/17a-cosmic-mobile/`, relative paths, CDN pinned.

## 4. Content table and hand-off

| Part | Owner | Notes |
|---|---|---|
| Page layout, hero DOM, sections, CSS animation, fallback | builder (director conventions §10) | DOM first; canvas follows the hero element |
| Mobile geometry, felt and wood materials | builder (`scenewright-procedural`, `scenewright-materials` code-only) | felt fibre and seams; wood grain under satin paint |
| Light | builder (`scenewright-lighting`) | warm key from upper left, cool fill from the night, soft contact feel; no hard black shadows |
| Motion | builder (`physical-timing.js`) | timing from size; closed-form free motion; pointer gust |

## 5. Acceptance criteria

Each check: name, threshold, why. Reported by the page in `__check().info.invariants` with `?check=1` unless marked
"tool" (measured by a script; passed to `loop.mjs gates --also`).

- [ ] `swingMatchesLength`: every hanging piece's swing frequency, measured in the page by sampling its own angle for
  12 s at 120 Hz with `measureOscillation`, is within ±5 % of `hangingBallHz(L, r)` for its string length L and radius r.
  Why: the point of this demo is timing from size (skills v0.44.0); a fixed rate makes the mobile read as fake.
- [ ] `longerIsSlower`: ordering the pieces by effective length orders their measured frequencies the other way
  (strictly). Why: the eye reads this directly; a check on each piece alone can pass with swapped lengths.
- [ ] `barDecayMatchesZeta`: each bar's intro twist, measured in the page (detrended, 0–12 s), has a damping ratio within
  ±15 % of the declared ζ and a frequency within ±5 % of the declared torsion frequency. Why: "bars turn slowly with
  damping" must be the declared physics, not an eased tween.
- [ ] `headlineIsDom`: the headline, subline and button are HTML elements outside the canvas; `elementFromPoint` at the
  button's centre returns the button. Why: embed contract: text must be readable, selectable and clickable.
- [ ] `fallbackWorks` (mode `?nogl=1`, which forces the no-WebGL path): the fallback is visible, the headline readable,
  the button clickable, no page error. Why: a blank hero on a machine without WebGL loses the visitor.
- [ ] `pausesOffscreen`: after scrolling the hero out of view the frame counter stops within 0.5 s and resumes when it
  comes back. Why: a background loop drains laptop batteries and makes the rest of the page stutter.
- [ ] `reducedMotionStill` (emulated `prefers-reduced-motion: reduce`): the loop does not run, the canvas shows the
  chosen pose, the headline is fully visible without its animation. Why: accessibility setting, embed contract.
- [ ] `piecesInFrame`: every piece and bar projects fully inside the hero's box at 1440 × 900 and at 390 × 844. Why: a
  cut-off planet looks like a layout bug.
- [ ] `textClearOfMobile`: the headline's and button's boxes overlap no projected piece by more than 4 % of their area,
  at both sizes. Why: text over a busy object is hard to read for parents skimming the page.
- [ ] `propsChangeImage` (tool, `variants.mjs` over `wind`, `spin`, `palette`, `pieces` min/default/max): each changes the
  captured image (pctGt3 > 0.5 %). Why: a prop that changes nothing is a broken promise to whoever embeds it.
- [ ] `cssCanvasSync` (tool): `frames.mjs` at t = 0.6 twice in different orders gives byte-identical frames; with
  `--css=off` it differs. Why: the hero's text animation and the canvas must be captured at the same time for video.
- [ ] `noJumps` (tool): `frames.mjs --dense=5.9:6.4` with `?reel=gust`, then `motion.mjs jumps`: no flagged step. Why:
  the gust must ease in, not pop.
- [ ] `threeLintClean` (tool): `three-lint.mjs demos/17a-cosmic-mobile` 0 errors, 0 warnings. Why: API from memory.
- [ ] `glslLintClean` (tool): `glsl-lint.mjs` 0 errors. Why: undefined GLSL ranges render differently per GPU.
- [ ] Budget (tool, `--max`): `calls ≤ 60`, `triangles ≤ 300000`. Why: light profile, integrated GPU, page must scroll.
- [ ] No page errors (`pageErrors = 0`) in every captured mode. Why: a hero that throws breaks the page under it.
- [ ] Speed target met on the user's laptop (the user measures with `?hud=1`).

### 5b. Loading and entrance (added 2026-12-09 after publication, the user's request; declared before the code)

The published page showed the empty night sky while Three.js and the materials loaded, then the mobile popped in.
The user asked for a loading effect in the page's own style (no progress bar), then an entrance of the mobile.
Design: while loading, a felt crescent is sewn with a running stitch in the place the mobile will hang (the stitch
grows with real load stages); when the scene is ready the loader lifts away and the mobile is lowered from the ceiling
on its top string, its pieces wound up short; once it arrives each piece drops on its own string, one after another,
and bounces on the stretch of the cotton. Scene time of the entrance starts when the scene is ready (live) and at
t = 0 when recorded (`?manual=1`), so a recording starts with the drop. `?intro=0` skips it.

- [ ] `introSettles`: at the intro's start every piece and bar projects above the hero's top edge (nothing pops in);
  from t = 3.5 s the pose equals the pose without intro within 0.5 mm for every piece centre and bar end. Why: the
  entrance must start out of frame and end in exactly the mobile whose physics is measured above.
- [ ] `introKeepsPhysics`: `swingMatchesLength`, `longerIsSlower` and `barDecayMatchesZeta` still pass with the intro on
  (the drop changes string length along the swing direction only, not the angles). Why: the entrance must not be paid
  for with the measured motion.
- [ ] `introNoJumps` (tool): `frames.mjs --dense=1.2:2.4` (1/120 s across the pieces' landings), then `motion.mjs
  jumps`: no flagged step. Why: a falling piece is fast; a teleport or a one-frame snap at the catch must still show.
- [ ] `loaderShows` (tool, Three.js held back 3 s by a route delay, live page): 0.6 s after load the loader is visible
  (opacity > 0.9) inside the mobile's region and clear of the headline; within 1.0 s of `__ready` it is gone
  (`hidden` or opacity 0); no loader in `?manual=1` captures or under `?nogl=1`. Why: the wait must be readable in the
  page's own language, and must never sit in a recording or over the fallback drawing.
- [ ] `loaderNoFlash` (tool, cached load): when the scene is ready within 0.25 s of load, the loader never reaches
  opacity > 0.1. Why: a loader that flashes for one frame on a fast load reads as a glitch.

## 6. Praised (kept across rounds)

- (none yet)

## 6b. Standing decisions and vetoes (paste into every critic and fixer prompt)

```
STANDING DECISIONS (the user's; do not undo; they override critics, references and metrics):
- Theme "cosmic baby mobile" for an invented kids' learning app; no lanterns anywhere (2026-12-08).
- Painted wood + felt, warm pastels (2026-12-09).
- Code only: no image, model, texture or font files (suite rule, materials code-only since 2026-11-21).
- Three.js r170 pinned; light profile.
VETOED:
- Lantern theme (2026-12-08: used in demos 11, 14, 16).
```

## 7. Round log

- **Round 1** (builder, autopilot): wow 4 (shapes 4, layout 4, light 4). Gates: all page invariants pass, budget 28
  calls / 55 k triangles, lints clean, CSS/canvas sync and no jumps pass; `propsChangeImage` fails on `pieces=9`
  (0.20 %). Top defects: moon reads as plaster, no shadow or contact, no nursery cue, key/fill not separable, printed
  seams, template sections below the hero, 'For parents' grid bug, fake balance. Decision: continue.
- **Round 2** (fixer): wow 5 (shapes 5, layout 5, light 4); regression judge: hero better. All gates pass (props
  7/7: pieces=9 10 %, 28 calls / 63 k triangles). Fixed: moon as a stitched felt pillow, soft wall shadow, warm key /
  cool fill, balance points from masses, beads and wraps, SVG fallback of the same mobile, felt-styled sections and a
  closing band. Top defects left: bar shadows read as ghost bands, no room cue and a muddy top, mustard flat stars,
  decal seams, clay-like felt shading, blotchy grain. Decision: continue.
- **Round 3** (fixer, last): wow 4 (shapes 4, layout 5, light 4); regression judge on five section sheets: better in
  4 of 5 (hero, learn, how, closing band; 'For parents' worse). All gates pass (28 calls / 116 k triangles). Fixed: no
  more ghost shadow bands, blue-violet top with a local lamp pool, brand bar, full-width parents grid, felt motifs,
  dotted thread across the steps, sheen and wrapped diffuse on felt. New defect: stars, bars, strings and moon drifted
  to one beige. Loop stopped at the round cap; the script names round 2 best by wow, the judge prefers round 3.
- **Round 4** (manual, after publication, v0.44.1): the user's request, a loader in the page's style and an entrance.
  §5b declared first. A felt moon sewn by load stages; the mobile lowered from the ceiling, pieces dropping on their
  strings. 24 checks, all pass but `introNoJumps` (one step flagged: seeked headline text snapping a pixel row, also
  in the `?intro=0` control, on the fastest frame of a falling planet; the mobile's region is a smooth ramp). RTX 3070:
  ready at 0.81 s first load, 0.32 s cached with no loader, 60 fps.
