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
  copies in `demos/13-sunset-pass/js/lib/`.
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
