# Third-party notices

Parts of the `scenewright` skills (techniques, shader and audio recipes, and code excerpts in `scenewright-procedural`,
`scenewright-audio`, `scenewright-lighting` and `scenewright-materials` marked "abyssal-garden") are derived from **abyssal-garden** by Maksymilian Dendura (Noniv),
https://github.com/Noniv/abyssal-garden, used under the MIT License:

```
MIT License

Copyright (c) 2026 Maksymilian Dendura

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Parts of the `scenewright` skills are derived from two projects by Shikhar, both used under the MIT License (licence text below,
which applies to both):

- **papertrails**, https://github.com/xikhar/papertrails: adapted code in `scenewright-procedural` `templates/wfc.js` (chunked
  WFC), `scenewright-materials` `templates/paper.js` (paper fibre), `scenewright-lighting` `templates/stylized-look.js` (wrap / shadow
  leak / back-light terms), `scenewright-gameplay` `templates/game-core.js` (event bus, grid A* and string pull); designs and
  numbers in `scenewright-procedural` (`templates/follow-camera.js`, `references/wfc.md`, `camera.md`, `game-camera.md`,
  `characters.md`, `reveals-blending.md`, `stylized-post.md`, `perf-scale.md`), `scenewright-audio`
  (`templates/sfx-governor.js`, `references/synthesis.md`, `music-events.md`), `scenewright-lighting` (`rigs-night.md`,
  `shadows-outdoor.md`, `tonemapping-post.md`), `scenewright-animation` (`templates/motion-feel.js`,
  `references/secondary.md`) and `scenewright-gameplay` references. Marked "papertrails" where used.
  Demos: copies of these templates and adapted code in `demos/09-paper-diorama/js/` (`lib/`, `actors.js`, `life.js`,
  `look.js`, `waterlife.js`, `world.js`), template
  copies in `demos/13-sunset-pass/js/lib/`; ideas re-implemented in `demos/14-lantern-hill/js/audio-governor.js`,
  `demos/14-lantern-hill/js/camera.js` and `demos/15-creekside-forge/js/audio/sfx-governor.js`.
- **papercraft**, https://github.com/xikhar/papercraft: the structure of the critique loop and prompt templates
  (`scenewright-director` `references/critic-prompts.md`, `verify.md` §2–3, `verify-gates.md` §8–10), metric definitions in
  `scenewright-director` `scripts/lib/measure-core.mjs`, the blind sheet layout of `scripts/ab-sheet.mjs`, `references/formats.md`,
  and numbers in `scenewright-director` `references/styles.md`, `scenewright-lighting` (`shadows-outdoor.md`,
  `templates/stylized-look.js`), `scenewright-materials` `references/families-paper.md`, `scenewright-audio`
  (`synthesis.md`, `music-events.md`), `scenewright-animation` `references/game-feel.md`, `scenewright-gameplay`
  `movement-collision.md`, `scenewright-procedural` (`scene-assembly.md`, `camera.md`, `game-camera.md`, `characters.md`,
  `reveals-blending.md`, `stylized-post.md`). Marked "papercraft" where used.

```
MIT License

Copyright (c) 2026 Shikhar

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Parts of the `scenewright` skills (v0.42.0 and later) are derived from **glsl-studies** by Gökay Aydoğan,
https://github.com/gokayfem/glsl-studies, used under the MIT License (licence text below). Code is rewritten for
scenewright; designs, rules and numbers are adapted. Snippets that glsl-studies itself takes from other authors are
not used. Marked "glsl-studies" where used:

- `scenewright-procedural`: `templates/wind-field.js` (from `common/wind.glsl`, `common/WIND.md`); `references/raymarch-sdf.md`
  §10–13 (from `prompt.md` and `sculpt/lib/01_terrace.glsl`); `vegetation.md` §9, `animation-video.md` §9, `gaps.md`
  §2 and §4; recipes `rain-rings-stateless`, `vfx-timeline-loop`, `caustic-photon-splat`, `heat-haze-distortion`,
  `kelvin-wake` (from `liquids/`, `vfx_animated/`, `vfx_palette/`, `interfaces/examples/`, `thermal/`, `terrain/`).
- `scenewright-materials`: `hierCracks()` in `templates/matcore.js` (from `sculpt/lib/04_mudcrack.glsl`);
  `noise-patterns.md` §2 and §5, `closeup.md` §8 and §12, `weathering.md` §3, `layered.md`, `families-hard.md`; recipes
  `hierarchical-cracks`, `drying-ring-stains`, `metallic-flake-paint`, `hammered-metal`, `crackle-under-glaze`,
  `damascus-steel`, `opal-play-of-colour` (from `sculpt/`, `materials/`, `wear/`, `print/`, `metals/`, `ceramics/`,
  `minerals/`).
- `scenewright-director`: `scripts/glsl-check.mjs` (from `common/checks/README.md`), the orbit and grayscale measures in
  `scripts/flicker.mjs` and `scripts/lib/measure-core.mjs` (from `fur/FUR_REPORT.md`, `fibres/README.md`, `AGENTS.md`),
  `references/verify.md` §5 and `verify-gates.md` §8 and §12 (from `prompt.md` §4).
- `scenewright-lighting`: `references/verify.md` §2 (strict grayscale clay, from `AGENTS.md` §2–3).
- Demos: template copies `demos/14-lantern-hill/js/wind-field.js`, `demos/15-creekside-forge/js/lib/wind-field.js` and
  `demos/15-creekside-forge/js/lib/matcore.js` (`hierCracks()`); code following the recipes above in
  `demos/14-lantern-hill/js/plants.js` and `demos/15-creekside-forge/js/` (`water/common.js`, `world/boulder-shader.js`,
  `world/ground-layers.js`).

```
MIT License

Copyright (c) 2026 Gökay Aydoğan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Parts of the `scenewright` skills (v0.43.0 and later) are derived from **shader-skills** by Gökay Aydoğan (gokayfem),
https://github.com/gokayfem/shader-skills, used under the MIT License (licence text below). Code is newly written for
scenewright; rules, check designs and the eval pattern are adapted. Material that shader-skills itself credits to other
authors (papers, SmartImposter, three-mesh-bvh and others) is not used. Marked "shader-skills" where used:

- `scenewright-director`: `scripts/glsl-lint.mjs` and `scripts/lib/glsl-lint-core.mjs` (rules from
  `skills/shader-art-coding/scripts/glsl_tools.py`); `references/verify-gates.md` §8 (lint).
- `scenewright-procedural`: `templates/sdf-props.glsl` and `references/raymarch-sdf.md` §11 (exactness labels and property
  tests, from `AGENTS.md`); `perf-scale.md` §10 (diagnosis table, from `references/frame-budgets.md`); `perf.md` §3
  (pixel-error LOD, from `references/forest-lod-temporal.md`); `templates/oklab.js` and `recipes/oklab-gradients.md`.
- `scenewright-materials`: `recipes/hex-tiling.md` (from `references/material-sampling.md`; the method itself is
  Mikkelsen, JCGT 2022).
- `plugin/scenewright/evals/` and `tests/plugin-evals.test.mjs` (from `evals/README.md` and `tests/check_evals.py`).

```
MIT License

Copyright (c) 2026 gokayfem

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Parts of the `scenewright` skills (v0.44.0 and later) are derived from **video-to-css** by Gökay Aydoğan (gokayfem),
https://github.com/gokayfem/video-to-css, used under the MIT License (licence text below). Code is newly written for
scenewright pages (canvas and DOM together); the capture method and the check rules are adapted. Its example clips,
gallery and anything it credits to other authors are not used. Marked "video-to-css" where used:

- `scenewright-director`: `scripts/lib/css-seek.mjs` (pausing and seeking every CSS animation, warm-up; from
  `scripts/lib/capture.mjs`), used by `scripts/frames.mjs`, `scripts/compare-look.mjs` and `scripts/attribute.mjs`;
  `scripts/lib/motion-core.mjs` and `scripts/motion.mjs` (jump rule, 1/120 s runs, line profiles) and
  `scripts/attribute.mjs` (hide one layer at a time), from `scripts/lib/diagnose.mjs`; `references/verify-live.md` §12.

```
MIT License

Copyright (c) 2026 gokayfem

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

Parts of the `scenewright` skills (v0.44.0 and later) are derived from **threejs-skills** by CloudAI-X,
https://github.com/CloudAI-X/threejs-skills, used under the MIT License (licence text below). The list of outdated or
misused Three.js APIs is adapted from its "Common Mistakes" sections; the lint code is newly written for scenewright,
and release numbers were checked against the three.js changelog. Marked "threejs-skills" where used:

- `scenewright-director`: `scripts/three-lint.mjs` and `scripts/lib/three-lint-core.mjs`; `references/verify-gates.md` §8.

```
MIT License

Copyright (c) 2026 CloudAI-X

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
