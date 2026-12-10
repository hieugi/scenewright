# Scene transitions between two shots (gl-transitions)

Read this when: a video, a promo, an intro or a scroll page cuts from one scene or camera to another and a hard cut or
a plain cross-fade looks cheap; or a transition shader shows black, the wrong image, or a squashed circle.
Owner: scenewright-procedural. Template: `templates/gl-transition.js` (tested in `tests/gl-transition.test.mjs`).
Check: `scenewright-director` `scripts/glsl-check.mjs --transition` (`references/verify-gates.md` §8). Related:
`scenewright-director` `references/formats.md` §6–7 (video), `animation-video.md` (camera and timing).
Source: gl-transitions (MIT collection, https://github.com/gl-transitions/gl-transitions); load one transition from
the pinned npm package, do not copy the collection; each file names its own author and licence.

## When to use
Two shots in one canvas: scene A to scene B, a camera cut inside one scene, the last shot to a title card. Not for
DOM page navigation (use the View Transitions API) and not for a fade to black (one uniform does that).

## Principle and why
- **The contract is small**: `vec4 transition(vec2 uv)` reads `getFromColor(uv)`, `getToColor(uv)`, `progress`
  (0 = only A, 1 = only B) and `ratio`. The template wraps it in a GLSL ES 3.00 `RawShaderMaterial`; any of the ~480
  files drops in unchanged, so the choice of look stays a one-word change.
- **Draw every frame of the film through the targets**, not only the transition: a direct render tone-maps each
  material but not `scene.background`, and blends transparent objects after tone mapping; through a linear target
  both differ (measured up to 91/255 on a 45 % glass plane), which shows as a jump on the first frame of the
  transition. Through targets the whole time, progress 0 and 1 match the shot exactly; the pass costs ~0.1 ms.
- **Every parameter is set**: an unset uniform reads 0 and breaks the look silently (a wipe with no direction, a
  zoom of 0). `paramValues` fills defaults and throws on a missing or misspelt one.
- **Ease the clock, not the shader**: the files are linear in `progress`; pass `easeInOut(t / dur)`.
- **Credit per transition**: `parseTransition(src)` gives `author` and `license`; list each one used in the
  credits. Two files in the collection are BSD, not MIT (`InvertedPageCurl` is BSD 3-Clause).

## Minimal code
```js
import { gltUrl, createTransitionPass, easeInOut } from './gl-transition.js';
const src = await (await fetch(gltUrl('DirectionalWipe'))).text();   // pinned 3.7.0, GLSL ES 3.00
const pass = createTransitionPass(THREE, src, { params: { smoothness: 0.3 } });
const opts = { type: THREE.HalfFloatType, samples: 4 };              // linear HDR; the pass tone-maps like a direct render
const rtA = new THREE.WebGLRenderTarget(w, h, opts), rtB = new THREE.WebGLRenderTarget(w, h, opts);
function frame(t) {                                                   // t: the scene clock, seekable
  const k = Math.min(1, Math.max(0, (t - cutAt) / dur));
  if (k < 1) { renderer.setRenderTarget(rtA); renderer.render(sceneA, camA); }
  if (k > 0) { renderer.setRenderTarget(rtB); renderer.render(sceneB, camB); }
  const a = k < 1 ? rtA : rtB, b = k > 0 ? rtB : rtA;                 // one scene outside the transition
  renderer.setRenderTarget(null); pass.render(renderer, a.texture, b.texture, easeInOut(k), null);
}
```
The pass leaves the renderer on the target that was current before it; set it to `null` before reading pixels.
Size the targets in drawing-buffer pixels and resize them with the canvas.

## Knobs
- `dur` 0.6–1.2 s for a promo; the eye needs ~0.3 s to read the new shot after it settles.
- The transition's own parameters (see its `// @param` lines): direction, smoothness, centre, count.
- Pick by motion: carry the shot's movement on (a wipe in the camera's pan direction, a zoom on a push-in).

## Cost
The pass is one full-screen quad: 0.07–0.11 ms at 1080p for `Fade` on a laptop RTX-class GPU. The real cost is two
scenes for `dur` seconds; on a light-profile laptop keep both scenes inside half the frame budget, or freeze shot A
into its target at the cut and render only B. Targets with `samples: 4` replace canvas MSAA (`antialias` off).

## Pitfalls
- **Ratio ignored by the file**: `CircleOpen` draws an ellipse at 16:9 because it measures in `uv`. Read the strip
  from the check before choosing, or pick one that uses `ratio`.
- **Alpha below 1**: page curls output transparent pixels (minimum alpha 0.06 measured); clear to an opaque colour or
  composite on the page background.
- **Names are case-sensitive** in the URL (`Fade`, not `fade`); a 404 gives text the compiler rejects.
- **Black frame at the cut**: a target not rendered this frame still holds the last frame or nothing; render both
  targets every frame of the transition, also when seeking.
- **Seeking**: the pass depends only on `t`, so frame-by-frame recording works; never advance progress by `dt`.

## How to verify
1. `glsl-check.mjs --transition <Name>.glsl --out=dir`: progress 0 equals A and 1 equals B on 99.5 % of pixels, 0.5
   differs from both; look at `<Name>-strip.png` for the shape (squashed circles, alpha).
2. In the scene: the frames at `cutAt` and `cutAt + dur` must match the shot alone at the same `t` (mean difference
   < 1/255, measured 0.002 with opaque materials), and the middle one must differ from both.
3. Frame time on the target device during the transition stays under budget (two scenes).
