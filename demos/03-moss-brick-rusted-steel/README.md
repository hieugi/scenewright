# 03 · Mossy brick and rusted, peeling steel

**Brief.** "I'm building a Three.js scene. Make two materials: an old brick wall covered in moss, and a rusted steel plate
with peeling paint. No image files — every texture generated in code. Build an HTML page that shows both materials on a few
shapes (a wall section, a steel plate, a sphere or box), lets me rotate the light to see how the surfaces respond, and lets
me reuse the two materials in my own scene." Profile: **showcase** (a material presentation page). Skill under test:
`scenewright-procedural` (its materials section, which later became `scenewright-materials`).

The page in this folder is the with-skill result of the first round, which the reviewer preferred by a wide margin. One HTML
file (~44 KB). Three.js **0.170.0** is pinned through an import map pointing at jsDelivr, so the page needs a network
connection; there are no image files — every texture is baked on the GPU at load time.

The later re-runs with `scenewright-materials` (rounds 2 and 3) did not beat this page, so it stays the demo. Review rounds and the
skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder
# open http://localhost:8000/index.html
```

- Drag to orbit the camera; **Shift + drag** to move the light.
- Sliders: light azimuth, elevation, intensity, environment, exposure; "auto-rotate light" checkbox.
- Keys `1`–`4`: camera presets.
- "Channel view": albedo, normal, roughness, metalness, AO or height on every shape.
- Material sliders: moss, age, damage, rust, seed, paint colour, bake resolution (re-bakes on change).
- URL: `?az=&el=` (light), `?cam=0..3`, `?res=512|1024|2048`, `?view=…` (channel), `?spin=1`, `?ui=0`.

**Reuse in your scene:** press "Download procedural-materials.js" or copy the `<script type="text/plain"
id="procmat-src">` block into a `.js` file. It is an ES module that depends only on `three` (r163+):

```js
import { createMossyBrickMaterial, createRustyPaintedSteelMaterial, withRepeat, repeatFor } from './procedural-materials.js';
const brick = createMossyBrickMaterial(renderer, { moss: 0.6, dirt: 0.5, seed: 7 });
const steel = createRustyPaintedSteelMaterial(renderer, { damage: 0.6, rust: 0.7, paint: '#2e4e4b' });
wall.material  = withRepeat(brick, ...repeatFor(brick, 2.7, 1.8), 0.02);   // 2 cm displacement (needs a dense mesh)
plate.material = withRepeat(steel, ...repeatFor(steel, 1.5, 1.1));
```

Also exported: `bakeTextures(renderer, 'brick'|'steel', params)` for raw textures, `disposeMaterial`, `disposeAll`.

## How it is made

Each material is a GLSL function `surf(uv)` run on a full-screen quad, returning colour, height, AO, roughness and
metalness, baked into four textures: 16-bit height split over two 8-bit channels, sRGB albedo, ORM, and a Sobel normal.
Every noise (gradient, fbm, Voronoi, PCG3D hash) is periodic over exactly one tile, so the textures repeat without seams.
The result is a plain `MeshStandardMaterial`.

- **Mossy brick** (one 1.8 m tile = 8 bricks × 24 courses): staggered rounded-box SDF bricks in metres with chipped edges,
  three red-brown tones plus rare burnt or faded bricks, recessed coarse mortar, soot patches, water streaks, efflorescence
  bleeding from the joints. Moss gathers in clumps (domain-warped zone mask) favouring joints and brick tops, grows as small
  Voronoi cushions from dark green to olive with dry brown edges, and stands above the brick surface. A few lichen spots.
- **Rusted painted steel** (one 1 m tile), four layers: bare rolled steel → rust → red-oxide primer → top coat. Damage clusters
  by a zone mask; two thresholds give two peel steps (top coat gone, then primer gone); small paint flakes, broken scratches,
  stains and blisters around peels, slightly lifted paint edges, and rust streaks running down (the peel field is probed at
  10 points above each pixel). Metalness 1 only on bare steel and scratches.

## Files

- `index.html` — the presentation page, the two material recipes (GLSL bake) and the reusable module (the
  `<script type="text/plain" id="procmat-src">` block), in one file. No `js/` or `assets/`: every texture is baked at load
  time, and `procedural-materials.js` is generated in the browser by the download button.
- `README.md`, `CHANGELOG.md`.

## Measurements

- 7 draw calls, ~160k triangles; the wall plane is subdivided 324×216 for displacement.
- Bake on the development VM (software rendering): ~4.3 s brick, ~7 s steel at 1024²; on a real GPU expected in the tens of
  milliseconds but not measured.
- GPU memory: ~21 MB per material at 1024² (four RGBA8 textures with mips); 4× that at 2048², so avoid 2048² on integrated GPUs.
- The page still reads each bake pass back to the CPU synchronously, which makes loading heavier; the fix went into the
  skill, not into this archived result (see the changelog, round 1).
- Known limits: UV-mapped (box tops stretched, sphere poles pinched); no triplanar or world-space large-scale variation, so
  a very wide wall can show repetition; moss and streaks live in texture space (streaks follow +v).

## Credits

Both materials are generated in code; no texture or photo is used. Three.js r170 (MIT) is loaded from jsDelivr.
