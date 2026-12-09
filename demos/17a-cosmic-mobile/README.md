# 17a · Cosmic Mobile

The hero section of the landing page of **Lullabet**, an invented English-learning app for children aged 4 to 7: a
handmade baby-room mobile of painted pale oak and felt (planets, a crescent moon, wooden stars) turning slowly in a
blue-violet nursery dusk, beside the headline "Little words, big dreams." Below it, three ordinary HTML/CSS sections
in the same felt-and-stitch style, a closing band that repeats the button, and a footer.

It is the first of three parts of demo 17 on the same scene (17a this hero, 17b a promo video, 17c a mini-game) and
the acceptance demo of skills v0.44.0: one scene written for three uses (an **embedded section** of a normal
page, a **recorded** video, light **interaction**), timing taken from size, and the DOM text captured at the canvas's
time. Everything is drawn in code: no image, model, texture or font files. The brief is `SCENE-BRIEF.md`.

While Three.js and the materials load, a felt moon is sewn with a running stitch where the mobile will hang; then
the mobile is lowered from the ceiling with its pieces wound up short, and each piece drops on its own string.

## What it tests

With `?check=1`, `window.__check().info.invariants` reports these, computed from the running page (each mode reports
only what it can evaluate):

| Invariant | Mode | How it is measured |
|---|---|---|
| `swingMatchesLength` | manual page | each piece's swing angle read from the scene graph (piece centre vs. its hanging point) for 12 s at 120 Hz, `measureOscillation`, within ±5 % of `hangingBallHz(L, r)` |
| `longerIsSlower` | manual page | pieces ordered by effective length L = string + radius have strictly falling measured frequencies |
| `barDecayMatchesZeta` | manual page | each bar's twist relative to its parent, minus its declared drift, 0–12 s: ζ within ±15 %, frequency within ±5 % of the declared torsion values |
| `headlineIsDom` | manual page, `?nogl=1` | headline, subline and button are HTML outside the canvas; `elementFromPoint` at the button's centre is the button |
| `piecesInFrame` | manual page | every piece and bar's projected bounding box lies inside the hero's box |
| `textClearOfMobile` | manual page | headline and button boxes overlap projected pieces by ≤ 4 % of their area |
| `fallbackWorks` | `?nogl=1` | fallback (an inline SVG drawing of the same mobile) visible, headline fully opaque, button hit by `elementFromPoint`, no page error |
| `reducedMotionStill` | live, reduced motion | loop never ran, the canvas shows the chosen pose (t = 8 s), headline, subline and button at opacity 1 with no CSS animation |
| `pausesOffscreen` | live, after the hero left the screen and came back | 0 frames drawn while off screen (after 0.5 s grace), frames resumed after coming back |
| `introSettles` | manual page | at the entrance's start every piece and bar projects above the hero's top edge; from t = 3.5 s the pose equals the pose without the entrance within 0.5 mm (piece centres, bar ends), sampled every 0.25 s to 12 s |
| `introKeepsPhysics` | manual page | the three motion checks above pass with the entrance on |

Measured by tools rather than the page: props change the image (`variants.mjs`), CSS and canvas in sync
(`frames.mjs`), no jumps in the gust and the entrance (`motion.mjs jumps`), the loader's timing (`info.loader` in
`__check()`: when it was shown, finished and hidden, in ms from navigation start), Three.js and GLSL lint, draw-call
and triangle budget.

## Motion (physical-timing.js)

| Part | Rule | Values |
|---|---|---|
| Each piece | 2-axis pendulum at `hangingBallHz(L, r)`, L = string + radius; ambient swing at that frequency, phase per piece | up to 9 pieces, L 0.076–0.65 m, about 1.73–0.62 Hz |
| Each bar | hangs from its weighted balance point (masses from size and material, so it moves when `pieces` changes); torsion pendulum released with a twist at t = 0, `dampedFree(t, hz, ζ, twist0)`, plus a slow drift from `spin` | top 0.24 Hz ζ 0.12; left 0.30 Hz ζ 0.10; right 0.27 Hz ζ 0.11 |
| Gust | pointer or touch sideways speed drives one spring per piece (`springStep`, its own frequency, ζ 0.07) | `?reel=gust`: scripted, eases in from t = 6 s |
| Entrance | the frame lowered from `lift` (a view height and a fifth) on the top string, decelerating, still moving on arrival, then bobbing on the string; each piece, wound to 2 cm, drops in free fall down its own string one after another and bounces on the stretch of the cotton; the wound twist unwinds | lowered in 1.35 s, catch 1.4 Hz ζ 0.32; pieces let go from 0.95 s every 0.12 s, bounce 3.2 Hz ζ 0.2; at rest by 3.5 s |

Only the string lengths and the turn about each string change during the entrance, never the swing angles, so the
measured physics holds from t = 0. In a recording (`?manual=1`) the headline's CSS entrance and the mobile's start
together at scene time 0. Live, the scene clock starts when the scene is first drawn, so the entrance plays however
long the load took.

## Measured

On the dev machine (software rendering, so speed is not measured there):

| Check | Result |
|---|---|
| Budget | 28 draw calls, 115.5 k triangles, 12 shader programs (light profile: ≤ 60, ≤ 300 k) |
| Swing frequency vs `hangingBallHz` | 0 % error on every piece |
| Bar torsion | frequency −0.5 to −0.7 %, ζ 0 % error |
| Props, pixels changed vs default at t = 8 s (`compare-look.mjs`) | `wind` 0 / 1: 2.0 / 2.7 %; `spin` 0 / 1: 3.8 / 4.3 %; `pieces` 5 / 9: 8.0 / 10.5 %; `palette=dusk`: 95.8 % |
| CSS and canvas in sync | t = 0.6 and t = 3 byte-identical in either capture order; differs with `--css=off` |
| Gust, 5.9–6.4 s every 1/120 s | no jumps (`motion.mjs jumps`) |
| Lint | `three-lint.mjs` 0 / 0, `glsl-lint.mjs` 0 / 0 |
| Text over the mobile | 0 % for headline and button at 1440 × 900 and 390 × 844 |
| Entrance | starts 517 px (desktop) / 682 px (phone) above the hero's top; 0 mm from the rest pose from t = 3.5 s |
| Entrance, 1.2–2.4 s every 1/120 s | one step flagged at 1.258 → 1.267 s, by the headline's CSS (seeked text snapping a pixel row, also there with `?intro=0`) on top of the fastest frame of a falling planet; the mobile's own region is a smooth ramp with no lone spike |
| Loader, Three.js held back 4 s (software rendering) | visible at 0.6 s, clear of the headline, gone 0.86 s after the scene is ready; never in `?manual=1` or `?nogl=1` |

On an RTX 3070 laptop GPU: first load ready at 0.81 s (loader shown at 0.25 s, gone 0.83 s after ready); reloads
ready at 0.32–0.33 s with the loader never shown; after the entrance 60 fps, p95 17 ms.

Speed on an integrated-GPU laptop (target ≥ 50 fps at 1080p, DPR 1.5): measure with `?hud=1`.

## How to run

Serve the folder over HTTP and open `index.html` (ES modules do not load from `file://`):

```bash
cd demos/17a-cosmic-mobile
python3 -m http.server 8000
# open http://localhost:8000/
```

Three.js r170 is loaded from jsDelivr with an import map, so the page needs the network; without it (or without
WebGL) the hero shows its fallback, an inline SVG drawing of the same mobile from the same layout data, with the same
headline and button.

## URL parameters

| Parameter | Meaning |
|---|---|
| `?wind=0..1` | strength of the ambient swing and of the gust (default 0.35) |
| `?spin=0..1` | slow drift of the bars and pieces (default 0.4) |
| `?palette=warm\|dusk` | lighting and sky (default `warm`) |
| `?pieces=5..9` | number of hanging pieces (default 7) |
| `?manual=1` | no self-running loop; frames come from `window.__renderAt(t)` |
| `?t=<s>` | start time |
| `?intro=0` | no entrance: the mobile hangs in place from the first frame |
| `?reel=gust` | scripted gust from t = 6 s instead of the pointer |
| `?nogl=1` | force the no-WebGL fallback |
| `?check=1` | acceptance checks in `window.__check()` |
| `?hud=1` | HUD top left (fps average, p95 frame time, draw calls, triangles, pixel ratio); key **H** toggles |
| `?size=WxH`, `?aspect=W:H` | exact hero frame for recording (the rest of the page is hidden) |

Test hooks: `window.__ready`, `window.__renderAt(t, warm)`, `window.__setProps({ wind, spin, palette, pieces })`,
`window.__check()`, `window.__ctx = { scene, camera, THREE, renderer }` (groups `bars`, `pieces`, `strings`,
`background`; pieces named `piece-mint-planet`, `piece-cream-moon`...).

## Embedding

```js
import { mount } from './js/component.js';
const hero = mount(document.querySelector('.sw-mobile-hero'), { wind: 0.35, spin: 0.4, palette: 'warm', pieces: 7 },
  { intro: true });               // options: intro (the entrance), autoplay, startT, onFail
hero.update({ palette: 'dusk' });   // redraws, also while paused
hero.renderAt(6.5);                 // draw exactly the frame at t = 6.5 s
hero.dispose();                     // frees the loop, observers, listeners, GPU resources and the canvas
```

The section decides size and position with CSS; the canvas follows it (`ResizeObserver`), is `aria-hidden` and takes
no pointer events. Classes, ids and custom properties of the component carry the prefix `sw-mobile-`. The loop runs
only while the hero is on screen, the tab is visible and reduced motion is off; otherwise one still frame stays.
Device pixel ratio is capped at 1.5. A lost WebGL context shows the SVG fallback until it is restored. The page sets
`window.__ready = false` before its hooks, so capture tools wait until the scene is built.

## Files

```
index.html          the landing page: hero (DOM first) and the sections below, CSS, import map
js/main.js          page wiring: URL parameters, fallback, mounting, test hooks, HUD
js/component.js     mount(element, props): renderer, camera fitted to the free area, sky, light, lifecycle, pointer gust
js/mobile.js        geometry (bars, felt planets and moon with stitched seams, wooden stars, strings, beads and wraps) and the pose at t
js/fallback.js      the no-WebGL hero: an inline SVG of the same mobile, drawn from the layout in motion.js
js/loader.js        the wait: a felt moon sewn by real load stages, shown only after 0.25 s, never in recordings
js/motion.js        layout in metres, props, motion as pure functions of t, the entrance, the scripted gust
js/materials.js     felt, satin oak, painted stars, cotton: Canvas 2D textures from a seeded generator
js/checks.js        the in-page acceptance checks
js/physical-timing.js  copied from scenewright-procedural templates/physical-timing.js
```

## Credits

- [Three.js](https://threejs.org/) r170 (MIT), loaded from jsDelivr; `BufferGeometryUtils` from its addons.
- `js/physical-timing.js` is the scenewright template; its formulas (pendulum, damped oscillator, log decrement) are
  textbook mechanics (its header notes that the idea of measuring frequency and damping comes from video-to-physics,
  Gökay Aydoğan, MIT).
- No other third-party material: the mobile, the felt, the wood, the sky and the page are drawn in code; type uses the
  system's rounded font stack, no font files.
