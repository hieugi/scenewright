# 16 · Spiral Plaza

![The twisted spire at blue hour, lanterns lit along the cypress avenues](screenshot.jpg)

A wide sandstone plaza at dusk with a twisted brass-and-stone spire at its centre, and two straight avenues of Italian
cypresses and iron lanterns running to the horizon. A slider moves from golden hour through sunset and blue hour to
night; the lanterns light after sunset. Everything is generated in code: no images, models, textures or font files.

## What it tests

The v0.43 lessons of the suite, each reported by the page itself (`?check=1`, `window.__check().info.invariants`):

| Invariant | What the page measures |
|---|---|
| `spireMarchClean` | The spire is ray-marched on a cylinder proxy with depth written. Counters `nonFiniteDist`, `exhaustedNear`, `exhaustedHole`, `overshoot`, `nonFiniteShade` in the hero, grazing and close views are read back from a diagnostic target (`?diag=march` adds them for the current view in `info.march`). |
| `twistCorrected` | The twisted shaft is divided by its Lipschitz constant `L = (kr + sqrt(k²r² + 4)) / 2` at the bounding radius; the page reports `k`, `rMax`, `L`, checks the shader source and probes the slope of the field with and without the correction. |
| `skyRampEven` | Sky lightness (Oklab L) at the zenith and the horizon at 9 slider positions must fall monotonically, and the middle of every blend (each sky key between neighbouring time stops, each segment of the vertical sky row at every stop) must neither dip in lightness below both ends nor lose chroma (C ≥ 0.75 × the mean of the ends). The page reports every blend and the same numbers for the other mixing space; the OkLCh ramp passes, a linear RGB mix (`?mix=rgb`) fails (the warm-to-blue blends grey out). |
| `lodByPixels` | Trees and lanterns switch level by projected pixel error; the page reports the tree switch distance for the current viewport and for half its height (must be half). `?lod=m` uses a fixed distance in metres instead. |
| `hexOn` | The paving's baked sandstone tile is sampled with hex-tiling by default (`?hex=0` samples it plainly). |
| `lanternsByTime` | Lanterns emit only after sunset, all of them; none floats or stands inside a tree. Each light has a range of about a third of the avenue spacing (decay 2), so the pools never merge. |
| `noOverlaps` | No overlap between trees, lanterns, the spire base and the plaza edge. |

The spire's own distance functions are also checked on the GPU (signs, exact projection, Lipschitz bound of the
corrected twist with the spire's `k` and bounding radius, each with a negative control that must fail).

## How to run

```bash
python3 -m http.server 8000 --directory demos/16-spiral-plaza
# then open http://127.0.0.1:8000/
```

Drag to orbit (the camera also orbits slowly by itself), ← → or `[` `]` to change the time of day, Space toggles the
orbit, H shows the stats.

## URL parameters

| Parameter | Meaning |
|---|---|
| `?t=0..1` | Time of day: 0 golden hour, 0.36 sunset (the disc is below the horizon from about 0.465, when the lanterns light), 0.68 blue hour, 1 night (default 0.2) |
| `?view=hero\|grazing\|close\|avenue\|high` | Start viewpoint |
| `?q=auto\|low\|med\|high\|ultra` | Quality tier (`auto` picks `med`, `low` on small touch screens); `?qset=marchSteps:128,shadow:4096` overrides single fields |
| `?hud=1` | Stats: fps, p95 and longest frame, hitches, resolution, tier, draw calls, triangles, LOD counts, GPU |
| `?hud=0` | Clean frame: hides the time-of-day panel and the hint (the panel also folds with its – button) |
| `?check=1` | In-page invariants in `window.__check()` |
| `?diag=march` | March counters for the current view in `__check().info.march`; `&diagbreak=nan\|step` forces a NaN or an over-long step to prove the counters can fire |
| `?mix=oklch\|rgb` | Mixing space of the sky, fog and light ramps |
| `?hex=1\|0` | Hex-tiled or plain sampling of the paving tile |
| `?lod=px\|m` | Level of detail by pixel error or by fixed metres |
| `?clay=1` | Neutral grey clay materials, lights kept |
| `?orbit=0\|1` | Slow automatic orbit (off with `prefers-reduced-motion`) |
| `?manual=1` | No running loop; frames come from `window.__renderAt(t)` |

Hooks: `window.__ready`, `__renderAt(t, warm)`, `__setView(name)`, `__setCamera({ pos, target, fov })`,
`__setTime(x)` (time of day), `__check()`, `__ctx`.

## Files

| File | Contents |
|---|---|
| `index.html` | Page, importmap (`three@0.170.0`), start card, HUD |
| `js/main.js` | Renderer, quality tiers, views, time of day, frame loop, `__check()` invariants |
| `js/sky.js` | Time-of-day stops mixed in OkLCh: sky, sun disc, height fog, light colours, exposure |
| `js/spire-sdf.js` | Spire distance functions (labelled exact / bound / approx), corrected twist, march and diagnostics |
| `js/spire.js` | Spire proxy, shading (limestone, brass), lantern light on the spire |
| `js/plaza.js` | Plaza, baked sandstone tile with hex-tiling, steps, plinth, fields, hedgerows, hills |
| `js/avenues.js` | Cypresses and lanterns (instanced, two levels by pixel error), roads, gates, contact shadows |
| `js/common.js` | Shared constants, hash, lantern light term, material patching |
| `js/oklab.js` | Oklab / OkLCh conversions and gradients (suite template) |
| `js/loading.js` | Loading bar on the start card; start buttons stay disabled until the scene is ready |

## Measurements (dev machine: software rendering, images only)

| | Value |
|---|---|
| Draw calls | 19 at the default view (budget 250) |
| Triangles | 294k at the default view (budget 800k) |
| In-page invariants | 7 of 7 passing; each negative control fails as it should (`?diagbreak=step`, `?diagbreak=nan`, `?mix=rgb`) |
| Spire march counters (non-finite, exhausted, overshoot) | 0 in the hero, grazing and close views |
| GPU property check of the spire field | signs, exact projection, twist bound, whole-field bound: 100 % each, every negative control fails |
| Sky ramp, OkLCh | 0 of 24 blends dip; with `?mix=rgb` 3 fail (worst chroma ratio about 0.5) |
| `glsl-lint` | 0 errors, 0 warnings |
| Night frame (t = 1) | luma P50 0.05, P95 0.16: dark by design, lantern pools separate |

The frame rate on the reference laptop has not been measured; open with `?hud=1` to read it.

## Credits

- [Three.js](https://threejs.org/) r170 (MIT), loaded from the jsDelivr CDN; `OrbitControls` and
  `BufferGeometryUtils` from its examples (MIT).
- Ideas from [shader-skills](https://github.com/gokayfem/shader-skills) by Gökay Aydoğan (MIT): exact / bound /
  approximate labels on distance functions and the corrected twist, Oklab as the default gradient space, squared
  hex-tiling weights with joints kept apart, LOD by pixel error with the same wind on every level.
- Oklab and OkLCh by Björn Ottosson ("A perceptual color space for image processing", 2020); `js/oklab.js` is copied
  unchanged from the suite's template (`scenewright-procedural` `templates/oklab.js`).
- Hex-tiling method: Morten S. Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 11(3), 2022.
- Tetrahedral SDF normals: technique by Inigo Quilez ("Normals for an SDF"), written from the description.
- PCG integer hash: Jarzynski and Olano, "Hash Functions for GPU Rendering", JCGT 2020.
- No fonts, images, models or sounds from anyone else; the page uses the system font.
