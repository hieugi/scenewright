---
name: scenewright-procedural
description: Builds web scenes, worlds, games and effects entirely in code (WebGPU, WebGL/Three.js, Canvas 2D) with no image or model files. Use when someone wants terrain, sky, water, plants, a city, creatures, an endless or tile world, a 2D, pixel or hand-drawn-style game, a camera that follows the player, a single-file demo, a scene rendered to MP4, or a generated scene made faster or given variants (time of day, weather), even without saying "procedural". Whole scenes start at scenewright-director; sound, lights, surfaces, 3D model files and motion of characters have their own scenewright skills.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Output runs in a modern browser (Canvas 2D, WebGL2, WebGPU, Web Audio). Templates are plain ES modules, tested with Node 20+; ffmpeg optional for video.
metadata:
  suite: "scenewright"
  version: "0.46.0"
---

# scenewright-procedural: content generated in code, minimal assets

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

> For a **whole scene** (shape, light, materials, models, sound) start at `scenewright-director`: it settles purpose and profile
> (`light` / `showcase` / `video`), writes the scene brief and hands the generated parts here. The shared workflow, three
> habits, verification, page contract (URL parameters, HUD, check API, NOTES) and test tooling live there.

The recipe comes from two independent AI-written projects that reached high quality with almost no asset files:
**abyssal-garden** (free-swim underwater scene, hand-written WebGPU, one 96 KB HTML file, ~2 million kelp blades, synthesized
audio; MIT, original author Noniv) and a **harbor FPS** (Three.js, asset-free, ~25 GPU-baked PBR materials, ~60 DSP sounds,
intensity-driven music). Different genres converged on the same recipe, which is why it transfers.
Details, what to take and what to avoid: `references/case-studies.md`.

## Five core principles

1. **Everything has a seed.** Hash a name (FNV-1a) into a mulberry32 RNG; each system (terrain, trees, rocks, sound) gets its
   own stream. *Why:* the world rebuilds identically so bugs reproduce; a new seed is a new variant with no new file; changing
   one system does not reshuffle the others.
2. **Hands place the layout, noise supplies the detail.** A few dozen hand-placed primitives as data (cliffs, arches,
   exclusion zones, level coordinates), then noise, domain warp and Voronoi on top. *Why:* pure noise is fine up close but
   lifeless at layout scale (no focal point, leading line or breathing room); an array of coordinates is the cheapest art
   direction.
3. **Stage the scene around the camera.** Define the path and viewpoints first; the generator keeps them clear and frames each
   shot. *Why:* quality only has to exist where someone looks. **With a user-driven camera** this becomes "detail and life
   follow the camera": LOD by screen size (all levels from one seed), creatures in a ring around the camera, constraints so the
   camera cannot see inside objects (`references/camera.md`).
4. **Bake at load, cheap at runtime.** Textures, normal maps, static shadow maps, sky-light/AO volumes and audio buffers are
   computed once; both projects stop updating shadows after the first frame. *Why:* load-time work is free next to 60 fps.
5. **Time is a parameter.** Motion is a pure `f(t, seed, instance params)` in the vertex shader: sway, orbits, life cycles
   `fract(t*v + seed)`, particles wrapped around the camera. *Why:* stateless means any frame can be rendered, scrubbed or
   exported exactly, and the CPU does nothing.

## Habits and verification

The three habits (image-only critic, keep the approved look, observe the real thing first) and general verification are in
`scenewright-director` (`SKILL.md` "Three habits", `references/verify.md`) and apply here too. Generation-specific parts: observing
shapes and plants (`vegetation.md` §1–2); optimizing a ray-marched scene without changing its look, and the depth cues that
must survive (`raymarch.md` §7–8); extending approved content with variants (`variants.md`).

## Workflow

Purpose, profile, render style, references and content source are settled in `scenewright-director` stages 1–2 (`SCENE-BRIEF.md`).
Used directly, still ask briefly as in director stage 1 (purpose first, at most 4 questions); unstated profile defaults to
**light**, and say so.

1. **Read the brief.** The profile sets ray-march budget, distance LOD, instance counts and audio voices (`scenewright-director`
   `references/profiles.md`); render style follows `scenewright-director` `references/runtime.md` (Three.js → `references/threejs.md`).
   Model-based objects belong to `scenewright-models`; this skill draws the rest.
2. **Map each item to a technique** from the table below; read only the references those rows need.
3. **Skeleton before beauty.** RNG, hash, noise and DSP from `templates/procgen-core.js` (original code, free to use).
   Preallocated state and one time uniform `t`; keep the director page contract (`?manual=1` + `__renderAt`, HUD, a frame loop
   that survives subsystem errors). The loading bar animates on the compositor so it moves while the main thread generates.
4. **Build in the director's build order:** layout/terrain → (light, shadow, exposure: `scenewright-lighting`; ray-marched fog, god
   rays, caustics: `lighting-post.md`) → hero objects → scattered detail → motion → (post: `scenewright-lighting`) → audio (`scenewright-audio`). Capture the
   fixed viewpoints after each layer and compare.
5. **Verify** per `scenewright-director` `references/verify.md`: stills **and** consecutive frames, image-only critic, fps on real
   hardware; log GPU timestamps and mean, p99, max frame time. Typical failures are in "Common traps".
6. **Export video if needed:** fixed time step, locked resolution, frame-by-frame encoding (`animation-video.md`).

## Technique table

| Content | Technique | Read |
|---|---|---|
| Organic terrain with caves, arches, overhangs | SDF density in a compute shader → Surface Nets | `geometry.md` |
| Terrain seen from above, no caves | fbm heightmap + distance LOD | `geometry.md`, `gaps.md` |
| Rocks, pebbles | fbm-displaced icosphere, a few faces cut flat | `geometry.md` |
| Man-made objects (crates, ships, houses, fences) | Matrix-stack builder (box/cyl/bar/sweep), merged by material | `geometry.md` |
| Real objects seen up close (food, people, animals, products), user accepts assets | A model for that object only, the rest in code; ask first | `scenewright-models` |
| Designed objects a builder handles badly (lathed curves, tapering handles, holes, many parts: kettle, vintage camera, lamp) | Built in Blender from reference photos, silhouette IoU, GLB | `scenewright-models` source C1 |
| Trees, grass, kelp, coral | Ribbons bent in the vertex shader; recursive branching tubes | `geometry.md`, `animation-video.md` |
| Creatures (fish, birds, rays) | Simple parametric mesh, motion in the shader | `geometry.md`, `animation-video.md` |
| 2D/3D characters, seed-generated characters | Skeleton + phase-based cycles; Canvas + sprite atlas, or rigid parts / skinning | `characters.md` (untested in a scene) |
| Mesh scene on Three.js | Merge by material, `onBeforeCompile`, non-blocking PBR bake, instancing | `threejs.md`; light/env/shadow/post: `scenewright-lighting` |
| Thousands to millions of objects | Rejection sampling on a density function + instancing + grid culling; instance pools with a shadow-caster prefix and dithered LOD | `geometry.md`, `perf-scale.md` §12–13, `templates/pool.js` |
| How a surface looks (PBR, weathering, close-ups, food, fabric, wood, metal) | Physical values, GPU bake, layers, cause-driven damage, lookdev room | `scenewright-materials` |
| Small objects seen up close (toppings, perched creatures) | Real shape sunk into its support; surface and contact AO elsewhere | `geometry.md`, `scene-assembly.md`; `scenewright-materials` `closeup.md` |
| Many objects in a room or on a table | Collision shape per object, computed placement, automatic overlap check, odd-numbered prop groups | `scene-assembly.md` |
| Big walkable worlds; dense top-down or diorama worlds | Collision primitives emitted with the triangles in a grid + DDA; counted density (pieces, groups, repeats, bare share) | `scene-assembly.md` §5–7 |
| Indoor or product lighting and shadows | Every solid casts, tight frustum, contact and soft shadows, softbox/bounce/rim, real units | `scenewright-lighting` `rigs.md`, `shadows.md` |
| Glass, liquids | Shell with real thickness, liquid as its own volume (shape here) | `scenewright-materials` `glass-liquid.md`; `scenewright-lighting` `shadows-soft.md` §9 |
| User-driven camera (free, orbit, walk) | Sphere sized by the near plane, soft bounds, collision from build data, boom, soft objects bend, random tests | `camera.md` |
| Leaves seen up close (herbs, garnish) | Leaf as a solid: species outline, sunken veins, puffing, curled edges, stem; clusters touching the support | `vegetation.md` §7; `scenewright-materials` `families-organic.md` |
| Real vegetation (flower field, lawn, shrubs) | Multi-headed plants at several growth stages from seeded parts; darken by canopy depth; fill layer hides the ground | `vegetation.md` |
| Realistic closed forest | LAI 4–6 measured as 85–90 % sky occlusion; branch cards, layered canopy; three-layer grass; sun only through real gaps from one opacity map | `forest.md` §8; `scenewright-lighting` `shadows-outdoor.md` §11 |
| Very many simple objects, wide view, free camera | LOD geometry → quad → dot → ground shader, same seed; creatures in a ring | `camera.md` §8, `perf.md` |
| Text, logos, signs, decals | Canvas 2D, aged with `destination-out` | `scenewright-materials` `bake-and-shade.md` §5 |
| Water, haze, fog, light shafts, caustics | Analytic fog integral, half-res ray march, animated water texture | `lighting-post.md` |
| Volumetric clouds | **Not in either source project** | `gaps.md` |
| Sky, sun, time of day | Hand-painted sky by sun direction; Rayleigh/Mie when the hour changes continuously | `scenewright-lighting` `sky-sun.md` |
| Cities, houses seen from above (flights, panoramas) | Roads/fields in the ground map; instanced houses merged via depth, fading into a same-seed colour layer; flat vs solid by view angle | `cities-fields.md` §5 |
| Endless tile worlds (villages, roads, rivers, dungeons, diorama tiles) | Chunked WFC: seam sockets from stateless hashes, paths planned first, bitmask WFC with backtracking, guaranteed fill | `wfc.md`, `templates/wfc.js` |
| A walkable city (districts, skyline, horizon) | Layout as one data module, district fields → massing archetypes, floor-snapped heights, instanced-box horizon | `cities-fields.md` §5 |
| Streamed content arriving near the player; looks per region | Rise on approach with ripple delay, budgets, hysteresis, a flat baked twin; region weights blend day/night look tables | `reveals-blending.md` §11–12 |
| Sound effects, ambience, music, many sound events per second | Offline DSP + live graph, recipes, governor | `scenewright-audio` |
| Performance tiers (mesh scenes) | Grid culling, LOD, dynamic resolution, no per-frame allocation; shader warm-up of every variant, WebGL2 per-pass timers, `?qset` ablation, work spread over frames | `perf-scale.md` §9–11 |
| Third-person game camera | SmoothDamp on every framing value, still/soft/hard window, delayed look-ahead, FOV with speed, punch/kick springs, sight assist that rotates around blockers | `game-camera.md` §10, `templates/follow-camera.js` |
| Isometric / orthographic game camera, pixel-rendered 3D | Fixed yaw and pitch, fit by aspect, zoom toward the pointer, follow the action's weighted centre; texel-snapped render | `game-camera.md` §12, `recipes/pixel-diorama-render.md` |
| Classic 2D pixel game (top-down or side view) | Draw order and y-sort, blob shadows, darkness with light holes, hit flash, frame timing, pixel particles; parallax, autotile, pixel font, typewriter text | `characters.md` §1, recipes `parallax-layers-2d`, `autotile-2d`, `pixel-font-hud`, `typewriter-text` |
| Endless seeded overworld (safe start, biomes, roads, towns, finds, names, difficulty by distance) | Stateless fields gated by distance from home; softmax biomes dithered per cell; sites on lattice crossings | `worldgen.md`, `templates/worldgen.js` |
| Seeded dungeon or cave with entrance, boss and treasure rooms | Rejection rooms, Prim corridors with loops, BFS step map | `recipes/dungeon-rooms.md`, `templates/dungeon.js` |
| Pencil / ballpoint / sketch look, hatching, pen outlines, hand-drawn item icons | Constant-width strokes by detail level held in paper space, one-sided ink edges, seeded pen runs | recipes `pencil-hatching`, `ink-edges-one-sided`, `pencil-icons-canvas` |
| Anything that swings, bobs or sways (hanging toys, lanterns, waves, trees, poles) | Frequency from size (pendulum, wave dispersion, cantilever), closed-form damped motion, measured frequency and damping | `animation-video.md` §2, `templates/physical-timing.js` |
| Variants / modes / toggles (hour, season, weather, biome, difficulty) | Preset table per axis → `combine()` → interpolate; banded re-bake into a spare buffer; events as `f(t)`; state in the URL | `variants.md` |
| Optimizing an existing or approved scene | Baseline captures at fixed `t` → one step at a time → A/B on contrast, brightness, side by side → real-hardware fps | `raymarch.md` §7–8 |
| Full-screen ray-marched scenes (clouds, fog, sky, heightmap) | Bake the static, clouds at ¼ pixels, detail by distance, skip empty space, staggered updates, anti-firefly | `raymarch.md` |

## Moving to a new setting

Do not copy the source scene and recolour it. Analyse the new setting on five axes and map each to a base technique:
(1) light-carrying medium (water, air, vacuum, dust); (2) light sources and shadow; (3) scale and viewpoint (close-up, walk,
high flight, orbit); (4) what moves and by what rule; (5) ambient and event sound. A worked mapping (underwater → sky seen
from above) and the techniques the sources lack are in `references/gaps.md`. Mark which techniques are proven in the case
studies and which are unverified additions.

## Common traps

The first three drew the most viewer complaints in the first test rounds. **Temporal stability beats detail:** a slightly soft
image goes unnoticed; shimmer, sparkle or pulsing is seen at once.

**Layout and contact**
- **Houses, cliffs, lone trees painted flat on the ground** while the camera looks obliquely: viewers see "squares painted on
  the terrain". Decide flat vs solid by view angle and façade pixel size, not altitude; instancing is cheap, so performance is
  no excuse. Ray-marched scenes merge meshes via depth (`cities-fields.md` §5).
- **Overlapping or floating objects** (lamp through a chair): collision shape per object, computed placement on supports,
  automatic overlap check before delivery (`scene-assembly.md`).
- **Shadows not touching the object, or leaking through it**: casting on for every solid, closed occluders, tight frustum,
  small bias, contact shadows; check with a clay render (`scenewright-lighting` `shadows.md`).
- **Fake glass and liquid**: Fresnel reflections, refraction, liquid volume tinted by thickness, faint coloured shadow
  (`scenewright-materials` `glass-liquid.md`).
- **Seeing inside objects** with a user camera: usually the near plane clips in, not the camera centre. Make the camera a
  sphere enclosing the near plane, collide in steps shorter than its radius, slide along surfaces, test with random cameras
  (`camera.md` §2, 4, 9).

**Living things**
- **Creatures or small objects fake up close** (butterflies, bees, toppings): anything resting in view gets zoomed, so it needs
  species-true shape, material and pose (`vegetation.md` §6).
- **Building the icon, not the real thing** ("one stem, one flower"): list the real object's traits first (`vegetation.md` §1–2).
- **Bright ground under dense vegetation** reads as "flowers stuck into floor tiles": darken by canopy depth, very dark ground,
  fill layer (`vegetation.md` §3–4).
- **A canopy that looks dense but is sparse; sun through a closed canopy** (realistic forest-flight test scene: 27 % sky
  occlusion, sunlight across trunks with no gap): measure sky occlusion; every sun receiver reads one shared opacity map
  instead of separate formulas for flecks, shafts and translucency (`forest.md` §8).

**Camera and stability**
- **Camera shake causes nausea.** No turbulence, handheld shake or fast bobbing on a viewing camera; every rotation slow
  (under 0.1 Hz), small and physically motivated (banking in a turn) (`animation-video.md` §3 "Comfortable camera").
- **Grainy or 8-bit-looking ray marching**: jitter that **changes every frame** plus **temporal smoothing** (reprojected
  accumulation) or depth-weighted blur; smooth upscaling and a high enough resolution floor (`gaps.md` §2).
- **Dynamic resolution makes the scene "breathe"**: texture LOD, line width and detail density follow the fixed *display*
  resolution; change render resolution rarely, with hysteresis (`perf.md`).
- **Tier switches mid-view "redraw" the clouds**: tiers differ only in resolution and update rate, never in lighting;
  calibrate at load, then lock (`raymarch.md` §4).
- **Fireflies in distant clouds**: unnormalized phase function, sparse far sampling, no energy clamp (`raymarch.md` §5).
- **Thin distant objects flicker** (leaves, wires): narrow with distance, soften edges with `fwidth`.
- **LOD popping**: each level shrinks or fades over a distance band, never a hard cut.

**Ray-marched scenes and optimization**
- **Slow on real hardware**: cost is pixels × steps × fetches. Real wins: bake the static (ground from above is one image),
  clouds at ¼ pixels, less detail with distance. Always ship a HUD (`?hud=1`) and per-part toggles (`raymarch.md`).
- **Optimized scene goes "flat as a cartoon"** (clouds lose self-shadowing, ground becomes a flat image, contrast drops): the
  list of what must survive is `raymarch.md` §8.
- **Untuned physical sky loses to a hand-painted one**: for viewing scenes start from a hand-tuned gradient by sun angle; go
  physical only when the hour changes continuously (`scenewright-lighting` `sky-sun.md` §3).
- **Ground like a flat photo**: terrain shadows from a low sun, cloud shadows, distance haze, multi-scale detail, reflective
  water (`gaps.md` §4).

**Variants**
- **Dark preset with the bright preset's exposure** looks like tinted daytime: per-preset exposure and a numeric
  mean-brightness target (`scenewright-lighting` `units-exposure.md` §7); derived values (fog colour from the horizon) get per-preset
  factors (`variants.md` §3).
- **Hidden things still showing** through overcast, fog or smoke: a thresholded presence function that reaches 0 before the
  occluder is full, not a linear fade (`variants.md` §5).

**Surfaces and detail**
- **Uniform noise is boring**: zone masks so detail clusters ("most of a panel stays clean").
- **Tiling visible at distance**: low-frequency macro variation, or several triplanar scales.
- **Banding in fog and gradients**: 16-bit HDR and ±1/255 dither at the last step.
- **Floating SDF fragments**: flood-fill from the ground; unconnected pieces become empty space.

**Robustness and loading**
- **One subsystem error freezes the scene** (e.g. Web Audio given NaN before `requestAnimationFrame`): schedule the frame
  first, wrap each subsystem in `try/catch`, block NaN, test with a long run (`perf.md` §1).
- **GC stutter**: allocate nothing per frame; state lives in preallocated typed arrays.
- **Freezing during load**: chunk generation (`function*`, ~6 ms per slice); the progress bar animates on the compositor.
- **No WebGPU**: check `navigator.gpu` and show a clear message. No Web Audio: run silent, do not crash.

## Licensing for reuse

abyssal-garden is MIT: code taken from it keeps the copyright notice (repo `THIRD_PARTY_NOTICES.md`); techniques from the
harbor FPS can be reused freely. `templates/wfc.js` is adapted from papertrails, and `follow-camera.js` follows papertrails' designs (MIT, notice in `THIRD_PARTY_NOTICES.md`);
`wind-field.js` follows glsl-studies' `common/wind.glsl` (Gökay Aydoğan, MIT, notice in `THIRD_PARTY_NOTICES.md`), as do
the rules and recipes marked "glsl-studies" (`raymarch-sdf.md`, water, terrain, VFX loops). The sections marked
"shader-skills" (SDF exactness and `templates/sdf-props.glsl`, the diagnosis table in `perf-scale.md` §10, pixel-error LOD in
`perf.md` §3, `recipes/oklab-gradients.md`) follow shader-skills (Gökay Aydoğan, MIT, notice in `THIRD_PARTY_NOTICES.md`);
code is newly written, like the rest of `templates/`. Ready-made models, images and
audio are outside this skill; their sources, licences and attribution belong to `scenewright-models`.

## Reference map

| File | Read when |
|---|---|
| `references/geometry.md` | Terrain (SDF + Surface Nets, heightmap), mathematical meshes, hard-surface builder, density scattering, leaf ribbons |
| `references/vegetation.md` | Plants and creatures that must look real: observing, branching and growth stages, clumps, canopy darkness, massed density, layered motion, life and sound, close-up leaves |
| `references/forest.md` | Realistic closed forest: canopy as sky occlusion, branch cards, grass carpet, sun through real gaps (§8) |
| `references/scene-assembly.md` | Placing objects without overlap or floating; prop composition; collision for large worlds, density of top-down worlds, seeded streams that survive edits |
| `references/camera.md` | User-driven cameras: types, near-plane radius, bounds, collision, orbit, soft objects, closed models, detail that follows the camera, random tests |
| `references/game-camera.md` | Game cameras: follow camera (window, look-ahead, springs, speed cues, sight assist), diorama framing, orthographic / isometric (§10–12) |
| `references/worldgen.md` | Endless seeded overworlds from stateless fields: home and distance gates, height, lattice roads, climate and biomes, props, sites, finds, names, chunks and stamping; when to use fields vs WFC |
| `references/lighting-post.md` | Ray-marched fog, sun by depth, caustics, god rays, water surface from below, render targets (lights and post: `scenewright-lighting`) |
| `references/stylized-post.md` | Tilt-shift lens, cut-edge and depth-silhouette lines, cheap stylized water, hand-written post filters (§10–13) |
| `references/animation-video.md` | `f(t)` motion, camera splines, comfortable and subject-following cameras, video export (WebCodecs / Puppeteer) |
| `references/perf.md` | Mesh scenes: no allocation, culling, LOD, dynamic resolution, tiers, page loading, merging and instancing, one-file packaging |
| `references/perf-scale.md` | Shader warm-up, WebGL2 per-pass timers and ablation, spreading work over frames, big streamed worlds, instance pools, silent costs (§9–14) |
| `references/raymarch.md` | Ray-marched performance: cost model, HUD, optimization ladder, look-preserving tiers, anti-firefly, integrated-GPU budget, **A/B optimization** (§7), depth cues that must survive (§8) |
| `references/raymarch-sdf.md` | Solid SDF shaders (§10–13): march diagnostic counters (`?diag=march`), tetrahedral normals, step and hit rules, soft shadows, NaN sources, volumes next to solids, measured speed patterns and their traps |
| `references/case-studies.md` | The two source projects: numbers, structure, what to take and avoid |
| `references/gaps.md` | What neither source teaches: atmosphere, volumetric and cheap clouds, far terrain, sea from above, sense of speed |
| `references/cities-fields.md` | Cities, fields and roads from above or walkable: flat paint vs real volume (§5) |
| `references/wfc.md` | Endless tile worlds: chunked wave function collapse with seamless borders, planned rivers and roads, soft composition rules, tests |
| `references/variants.md` | Variants and toggles on approved content: axes + `combine`, derived parameters, hidden things off, transitions, events as `f(t)`, overlays, toggles, checking many variants; content picked at random per load (§14) |
| `references/reveals-blending.md` | Streamed content rising in on approach, look blending between biomes and day/night, build-up and scan reveals (§11–13) |
| `references/threejs.md` | Three.js: when to use, packaging, builder + merge, PBR bake, shader patches, instancing, skeletons, performance |
| `references/characters.md` | Characters: 2D Canvas skeletons and cycles driven by distance walked, IK, sprite atlas, seeded generation, 3D parts and skinning, lifelike motion, flat cards in 3D, card puppets, crowds |
| `references/canvas-type.md` | Canvas 2D and type: text along a path, glyph caching, text to points and dust, point-cloud morphs, glyph atlas, 2D particles (curl field, mask-edge emitters, batched strokes), baked glow with dirty rects |
| `references/recipes/README.md` | Building one specific object or effect (curved roof, CRT screen, pixel-art dither, pixel diorama, pencil hatching, ink edges, dungeon rooms, ray-marched cell props, pixel font and HUD, typewriter text, 2D parallax, autotile, sprite to voxels, instanced-part units, crumbling board, light beam, lightning, neon sign, ripple water...): read the index, open only the matching recipe |
| `templates/procgen-core.js` | RNG, hash, noise, fbm, basic DSP, WAV export; runs in browser and Node |
| `templates/wfc.js` | Chunked WFC for endless tile worlds (adapted from papertrails, MIT); tested in `tests/wfc.test.mjs` |
| `templates/pool.js` | Instance pool logic (buckets, view wedge, shadow-caster prefix, LOD weight with hysteresis); tested |
| `templates/wind-field.js` | Stateless gusts for plants and particles: lag and recoil in closed form, travelling fronts, bend + twist with exact normals, wind velocity (adapted from glsl-studies, MIT); tested |
| `templates/follow-camera.js` | Game follow camera (SmoothDamp, window, look-ahead, springs, sight assist); read with `game-camera.md` §10; tested |
| `templates/pixel-font.js` | Bitmap font and icons as strings, cached whole-scale drawing, clipped-corner plates, HUD scale; read with `recipes/pixel-font-hud.md`; tested |
| `templates/worldgen.js` | Seeded overworld fields: terrain with a home floor, lattice roads, climate and softmax biomes, prop rows, sites per block, finds, place names, stamping; read with `worldgen.md`; tested |
| `templates/oklab.js` | Oklab / OkLCh mixing for gradients, sky and palette ramps, gamut clamp, baked lookup row, GLSL version; read with `recipes/oklab-gradients.md`; tested |
| `templates/gl-transition.js` | Scene transitions in the gl-transitions format for Three.js: parse parameters and credits, wrap the shader, a pass that tone-maps like a direct render; read with `recipes/scene-transition.md`; tested |
| `templates/scroll-segments.js` | A film that is also a scroll page: rest points, a player that plays one segment per gesture at 1x and drives the scroll bar from `t`, wheel-burst grouping, swipes, keys, scroll map, DOM wiring; read with `recipes/scroll-segment-player.md`; tested |
| `templates/sdf-props.glsl` | GPU property checks for SDF blocks (exact projection, signs, Lipschitz of a twist, smooth-union band) with negative controls; run with `scenewright-director` `scripts/glsl-check.mjs`; read with `raymarch-sdf.md` §11 |
| `templates/dungeon.js` | `generateDungeon(seed, w, h)`: rooms, Prim corridors and loops, entrance, boss and hoard by BFS, caves; read with `recipes/dungeon-rooms.md`; tested |
