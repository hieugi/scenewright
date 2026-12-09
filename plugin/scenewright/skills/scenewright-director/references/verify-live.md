# Verification on the running page: lifecycle, motion, interaction

Read this when: you check the page's lifecycle before handing over, or check what a still frame cannot show (motion,
interaction, sound, time, a page section with DOM and canvas together).

Split from `verify.md` (same section numbers): §1–7 are there, §8–10 in `verify-gates.md`.

Contents
11. Lifecycle checks before handing over
12. Checks a still frame cannot make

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
| No WebGL (embedded section) | Launch with `--disable-webgl` / `--disable-3d-apis`, or make `getContext` return null | The fallback shows; headline readable, button clickable (a scripted click lands); no page error breaks the layout |
| Scroll with the scene running | Scroll the host page through the section on the reference device | No long frames from the page itself; the section's canvas follows its element with no lag or offset |
| Props (embedded section) | `scripts/variants.mjs` at each prop's min, default and max | Every prop changes the image; one that does not is removed |
| Two instances | Mount the component twice on one page | Both run, share one WebGL context, no clash of ids, classes or events |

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

| Text and buttons over the canvas caught at another moment than the canvas (CSS animations run in wall time; a fake JS clock does not move them) | `frames.mjs` / `compare-look.mjs` pause every CSS animation and set it to the canvas's `t` (default; `--css-offset` when the CSS starts later) | the same `t` captured twice, in either order, is identical (`compare-look.mjs` `maxDiff 0`); a `--css=off` run differs (the control) |
| A one-frame pop at a change of state (a layer a frame early, a spring that snaps, a text handing over to the next animation, a transition's first frame) | `frames.mjs <url> <out> --dense=<from>:<to>` (every 1/120 s across the change), then `node motion.mjs jumps <out>` (`--ref <dir>` against an approved build) | no flagged step outside the cuts declared with `--expect`. Before calling a flag a pop, localise it: a lone spike over its neighbours in one region is a pop; a smooth ramp is fast motion (an entrance or a fall is flagged against a window of slow frames), and seeked CSS text can snap a pixel row in a capture only. Diff on a coarse tile grid or rerun per subject with `--crop` (in the frames' own pixel size) |
| A dark seam or a bright halo along an edge (text over the canvas, an object on the ground, a mask border) | `node motion.mjs profile <frame.png> x0,y0,x1,y1` across the edge | `dip` and `halo` under a few levels, a `width` that matches the edge's intended softness |
| A defect pixel whose cause is unclear (a seam that the ground, the fog pass or the object could all make) | `attribute.mjs <url> <t> x,y ...`: hides each named group (`--groups`, `--root`, or the scene's children; `--dom=<selector>` for DOM layers) and re-renders at `t` | fix the owner it names; a control render with nothing hidden must not differ (exit 4 otherwise), and a point on a known object must name that object |

*Why:* each of these looked fine on every frame the loop captured; each took one cheap check to catch once named. Add the
row's gate to the brief's acceptance checks as soon as the scene has the feature (a movable camera, a hover, a named
place, a non-Latin language, DOM text over the canvas, a transition), not after the user finds it.
The CSS seek, the jump rule (a step above 3× the sequence's median and 2× the reference's step), the 1/120 s runs,
line profiles and layer attribution follow video-to-css (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-css).
