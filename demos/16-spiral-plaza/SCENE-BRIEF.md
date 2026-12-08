# Scene brief — 16 Spiral Plaza

Demo that tests the v0.43.0 skills (lessons from shader-skills): GLSL lint, exact/bound/approximate SDFs with a
corrected twist, Oklab / OkLCh ramps, hex-tiling of a baked tile, LOD chosen by pixel error, the slow-scene diagnosis
table. Built with the closed autopilot loop (the user agreed in advance; this run also measures its token use).

## 1. Purpose and profile
- To look at, in a browser. Profile **light**: integrated-GPU laptop, 1080p, ≥ 30 fps. Higher tiers only add.
- Deliverable `demos/16-spiral-plaza/index.html` + `js/`, static files only, runs on GitHub Pages under
  `/scenewright/16-spiral-plaza/` (relative paths, importmap with `three@0.170.0` pinned on a CDN).

## 2. Style and references
- Quiet, realistic dusk with a slightly painterly calm. A wide paved stone plaza, warm sandstone flags; at its centre a
  tall **twisted spire** of brass bands and pale stone (about 18 m), slowly catching the last light.
- Two straight avenues leave the plaza at right angles, each lined by **Italian cypresses** and **iron lanterns** running
  to the horizon (rows long enough that LOD matters: hundreds of trees, far ones a few pixels tall).
- Low hills or a flat horizon with haze; sky and fog are one ramp per time of day.
- Observed features (habit 3): cypress = narrow flame-shaped dark green column, dense, slightly irregular tip, dark
  trunk barely visible at the foot, crowns sway as one mass; dusk sky = warm band at the horizon fading through peach
  to blue overhead, no grey middle; sandstone flags = irregular rectangles in running courses, thin dark joints, worn
  edges, colour varies flag to flag, a repeating stain is the tell of a tiled texture.

## 3. Technical choices
- Three.js r170, WebGL2. Plaza, trees, lanterns as meshes; **the spire is raymarched** in a fragment shader on a
  bounding volume (box or cylinder proxy) with depth written, so it sits in the mesh scene.
- Spire SDF: banded twisted column. Twist divided by its Lipschitz constant `L = (kr + sqrt(k²r² + 4)) / 2` at the
  largest radius, inside a bounding cylinder (`scenewright-procedural` `raymarch-sdf.md` §11); every distance function
  labelled exact / bound / approx in a comment. `?diag=march` counters (`raymarch-sdf.md` §10).
- Paving: one tile baked in code (canvas or GPU bake), sampled with hex-tiling (`scenewright-materials`
  `recipes/hex-tiling.md`), joints and the plaza border kept in their own coordinates. `?hex=0|1`.
- Sky, fog and light colour: stops per time of day mixed in OkLCh (`scenewright-procedural` `templates/oklab.js`,
  `recipes/oklab-gradients.md`). `?mix=oklch|rgb`.
- Trees and lanterns: instanced, two levels each, level chosen by projected pixel error (`perf.md` §3), same wind on
  both levels. `?lod=px|m`.
- Time slider: golden hour → sunset → blue hour → night (`?t=0..1`), lanterns light up after sunset.

## 4. Content table and hand-off
| Item | Owner skill |
|---|---|
| Layout, plaza, avenues, scattering, LOD, wind, camera (slow orbit + free orbit controls) | scenewright-procedural |
| Raymarched spire (SDF, march, diag) | scenewright-procedural (`raymarch-sdf.md`) |
| Sun, sky, fog, exposure, lantern lights, clay `?clay=1` | scenewright-lighting (+ Oklab ramp, procedural) |
| Sandstone paving (hex-tiled), brass and stone of the spire, iron lanterns, cypress foliage | scenewright-materials |
| Ambience (light wind, distant evening birds, quiet) — optional, after round 1 | scenewright-audio |

## 5. Acceptance criteria (each a `__check().info.invariants` entry or a measured gate)
1. `pageErrors` 0; `glsl-lint` 0 errors and 0 warnings over `demos/16-spiral-plaza`.
2. `spireMarchClean`: in hero, grazing and close views, `nonFiniteDist`, `overshoot`, `nonFiniteShade` = 0.
3. `twistCorrected`: the spire shader divides its twist by L computed from k and the bounding radius (page reports k,
   rMax, L).
4. `skyRampEven`: sky lightness (Oklab L, sampled by the page at 9 slider positions at the zenith and the horizon) is
   monotone across the slider; with `?mix=rgb` the page reports the same samples for comparison.
5. `lodByPixels`: the page reports the switch distance of the tree LOD for the current viewport; at half the viewport
   height it must be half (± 5 %) — distance scales with pixels, not fixed metres.
6. `hexOn`: `?hex=1` is the default; the page reports which sampling is active.
7. `lanternsByTime`: lanterns emit only after sunset (slider > sunset point), all of them, none floating or inside a tree.
8. `noOverlaps`: `?check=1` reports 0 overlaps between trees, lanterns, spire base and plaza edge.
9. Budget (light): draw calls ≤ 250, triangles ≤ 800 k at the default view.
10. Measured: night is readable (not crushed), dusk not clipped; calibrate ranges from round 1.

## 6. Praised (kept across rounds)
- The sunset avenue with the gate at its end (`avenue_t04`) and the night avenue line of lantern pools (`avenue_t09`).
- Long low-sun cypress shadows across the plaza at golden hour and sunset.
- Smooth sky change across the slider; the pink-to-lilac blue-hour sky; no grey middle.
- Lanterns light after sunset, separate warm pools at blue hour and night.
- The radial ring of flags round the plinth; limestone ashlar on the spire; the spire's silhouette and finial.
- Haze over the distant hills; field parcels with hedgerows.

## 6b. Standing decisions and vetoes (paste into every critic and fixer prompt)
- Everything in code: no images, no models, no texture files, no fonts files; materials only generated in code.
- No `fract(sin(...))` hashes; GLSL must pass `glsl-lint` with no error and no warning.
- Light profile is the baseline; nothing may assume a discrete GPU.
- On-page text in English. README has `## Credits` (Three.js MIT; techniques credited: shader-skills ideas, Oklab by
  Björn Ottosson, hex-tiling by Mikkelsen).
- Relative paths only, every file inside `js/` (Pages).

## 7. Round log
- **Round 1:** first build. 14 of 14 gates pass. Night luma P50 0.43 (too bright). Wow 3.5. Main defects: night, empty world,
  plaza edge, sky, materials. CONTINUE.
- **Round 2:** night, sky, steps, spire bands and finial, lantern layout, `skyRampEven` strengthened (fails with RGB). Night
  P50 0.05. Wow 5; judge better 5/5. CONTINUE.
- **Round 3:** limestone ashlar, thicker brass, field parcels, hedgerows, gates, lanterns after the full sunset. Wow 6; judge
  better 5/6 (regressions: flat brass, self-lit spire). CONTINUE.
- **Round 4:** golden hour, lamp pools on the spire's foot only, metal brass, high view as a V, sun disc. Wow 6; judge better
  4/6. STOP at the round cap; best round 4.
- **After the loop:** the GPU property check of the final field failed on the rounded band edges (not a bound next to the
  twist); fixed by dividing the outer term by √2. All checks pass.
- **User review:**
  - Note: the spire's wall at sunset was darker than at blue hour or night. The shaft used its own fill and lamp
    terms; it now uses the meshes' hemisphere and `lanternIrr`, and clay matches the plinth at every time.
  - Note: the twisted brass did not reach the collar; it now runs from the collar up and under each band.

