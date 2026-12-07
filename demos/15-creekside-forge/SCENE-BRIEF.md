# Scene brief — 15 · Creekside Forge

> Every builder reads this file before doing its part. **Precedence when sources disagree:** the user's explicit word >
> standing decisions (§6b) > written look target (§2) > critics > metrics.

## 1. Purpose and profile

- **Purpose:** a scene to look at and inspect. A small, empty blacksmith's shed on a forest creek at dusk in light rain,
  the forge still glowing; the viewer orbits, walks along the bank and clicks an object to inspect it up close.
- **Why this demo:** it tests the v0.42 additions of the skills (lessons from glsl-studies), mostly **materials**, on a
  physically lit scene. Every row of §5b must be visible and checked.
- **Profile:** `light` — integrated-GPU laptop, 1080p, Chrome. **Speed target: ≥ 30 fps** in the overview and in
  inspect mode (measured by the user on the real device; the dev VM renders with SwiftShader, images only).

## 2. Style, look target and observed features

- **Style:** realistic, physically lit. Not stylized, not painterly. No reference photos: features below are listed
  from knowledge (habit 3), critics judge against them.
- **Mood (default, user did not specify):** quiet, damp, warm-against-cool. Cool blue-grey dusk sky and rain; the only
  warm light is the forge (and its spill); the shed interior is darker than the sky except near the forge.
- **Written target palette (linear-ish sRGB hexes, for `measure.mjs --target` notes):** dusk sky `#5d6b7a`→`#2f3a48`;
  forge glow `#ff7a2a` core `#ffb35c`; weathered wet wood `#5b4c3e`; wet slate/stone `#4a4d50`; copper `#b8734a`;
  wet moss and reeds `#4f5a3a`; creek water reflects sky, dark under banks `#1e2a30`.
- **Exposure:** dusk mid key, nothing clipped except the forge core and specular glints; sky never brighter than the
  forge core.

Observed features (what the real thing has):
- **Shed:** timber frame, vertical plank walls weathered grey where rain hits, darker and browner under the eave;
  corrugated or plank roof with drips falling off the eave line; a packed earth floor, darker and wet near the open front;
  soot darkening above the forge hood; one plank door, its paint peeling in bands of constant width along the edges and
  around nail heads.
- **Forge:** brick or stone hearth waist-high, charcoal bed with a glowing core, a hood and chimney; heat haze rises
  above it; a quench bucket that steams when the forge is lit.
- **Anvil:** dark steel body, the face polished by use with fine scratches in many directions; rust only where nothing
  rubs (feet, horn underside).
- **Bench:** thick, oiled planks; cup rings (pinned dark rims, paler centres, a few nested rings); scattered tools
  (tongs, hammers) with rust spreading from joints and rivets.
- **Hammered copper kettle:** overlapping round facets, ridges where blows meet, warm specular broken into one glint
  per facet; patina darker in recesses; never rust.
- **Damascus knife:** blade with flowing light/dark layers following the forging (twist and ladder), etched so dark
  layers are matte and light layers bright; wooden handle.
- **Crackle-glaze tea bowl:** celadon or grey-green glaze, a crack network of large cells with T-junctions and finer
  cells inside, cracks visible slightly below the glossy surface (depth), unglazed foot ring.
- **Opal ring:** small cabochon in a metal band; play of colour as discrete patches that flash and change with angle, on a
  milky or dark body; not a rainbow gradient.
- **Vintage motorbike fuel tank** (the one modern-ish object, leaning in a corner): deep coloured metallic flake paint
  under clear coat, flakes visible as sparkle up close, smooth deep reflection far away; chipped edges show primer then
  metal.
- **Creek:** 2–3 m wide, slow; reflections of sky and bank, dark water under the banks; rain makes expanding rings that
  overlap; a duck swimming leaves a V wake (Kelvin, ~19.5° half-angle); reeds along the banks bend in gusts and recoil.
- **Mud bank:** dried crust on the higher bank (cracks in generations, curled plates) turning to wet dark mud near water.
- **Stone trough** fed by a wooden spout from upstream: clear shallow water, caustic light network on its floor.
- **Boulder** (raymarched): a large mossy granite boulder at the bank, rough and pitted, moss on top and the shaded side.
- **Forest backdrop:** dark conifers and alders, fading into rain haze.

## 3. Technical choices

- **Content source:** all code. Shapes from code (lathe, extrude, procedural geometry); a Blender script only if the fuel
  tank or kettle cannot reach the look in code (`scenewright-models` C1 rules). No models, images or scanned textures.
- **Renderer:** Three.js r170 from a pinned CDN (importmap), WebGL2. Textures baked at load (`pbr-bake.js`, `matcore.js`).
  The boulder is raymarched in its own bounding box at half resolution and composited with depth.
- **Camera:** orbit + walk along the bank (constrained to a navigable area), click an object → inspect mode (macro orbit
  around that object, own small light rig taken from `scenewright-lighting`, Esc to leave).
- **Audio:** yes, light: rain on roof and water, creek, forge roar when lit, a distant hammer now and then, duck
  occasionally; one master level, loudness measured.
- **Constraints:** static files only (GitHub Pages under `/scenewright/15-creekside-forge/`), relative paths, Three.js
  pinned, code copied from `templates/` into `js/lib/`.
- **Review loop:** autopilot — 5 rounds max, 180 min, **checkpoint after round 1** (the user agreed to five rounds, 180
  minutes, stop after round 1). State in `director-workspace/demo15/LOOP.json`.
- **Target:** written target (§2) for round 1; gates calibrated from the round the critics/user accept.

### 3b. Module contract (several builders at once, disjoint files)

- **Foundation** (built first): `index.html`, `js/main.js`, `js/core.js`, `js/layout.js`, `js/lib/*` (copied
  templates), stubs for every module below.
- Every module: `export function create(ctx) → { update(dt, t), check() → { invariants: [{name, ok, value?}], info: {} },
  dispose() }` (each optional). `main.js` creates them in order: terrain, vegetation, boulder, water, trough, duck, shed,
  shedprops, heroes, lights, sky, forge, post, camera, inspect, ui, audio.
- **One WebGL context.** `ctx = { THREE, renderer, scene, camera, params (URLSearchParams), seed, rng(stream) (a
  separate seeded stream per name, so moving one prop never reshuffles another), quality: { tier, dpr, shadowSize },
  events (on/off/emit), layout, time: { t, dt }, env: { rain 0..1, forge 0..1, dusk 0..1 (0 dusk, 1 night) }, lib
  (matcore, pbrBake, windField, lightUnits, lightingRig, physicalValues), modules, registerWarmup(fn), materials: {
  register(name, material, tags) } }`.
- `ctx.layout` (pure data from `js/layout.js`, built before any module; nobody changes it): `terrain.height(x,z)`,
  `terrain.normal(x,z)`, `creek = { centerline points, width(u), bedDepth(u), waterY, sample(u), nearest(x,z) }`,
  `shed = { x, z, rot, w, d, eaveY, floorY, openSide }`, `forge = { x, y, z, hoodTop }`, `anvil`, `bench`, `door`,
  `quenchBucket`, `heroes[] = { id: 'kettle'|'knife'|'bowl'|'ring'|'tank', x, y, z, rot, support }`,
  `tools[]`, `trough = { x, z, rot, w, d, depth, spout }`, `boulder = { x, z, r }`, `mudbank = { polygon }`,
  `reeds[]`, `trees[]`, `duckPath = { loop on creek }`, `walkArea = { polygon }`, `views = { hero, shed, creek,
  boulder, trough, inspect: { <id>: { target, distance, minDist, maxDist } } }`.
  **Camera reach:** every object a check or critic needs must be visible from a declared view, and every `views` entry
  must lie inside `walkArea` or the orbit range (demo 11 lesson).
- `ctx.env` owned by `ui.js` (panel), smoothed transitions; others read it. URL overrides: `?rain=0|1`, `?forge=0|1`,
  `?dusk=0..1`, `?view=<name>`, `?inspect=<id>`, `?t=<s>`, `?q=low|med|high`, `?clay=1`, `?diag=gray|march`,
  `?check=1`, `?seed=`.
- **Events:** `env:changed {rain, forge, dusk}`, `inspect:enter {id}`, `inspect:leave`, `audio:start` (user gesture),
  `duck:quack`, `hammer:distant`, `quality:changed`.
- **Materials:** every material is created through `ctx.materials.register(name, material, tags)` with tags such as
  `['copper']`, `['steel','ferrous']`, `['wood','painted']`, `['glaze']`, `['stone']` so `__check()` can verify rules
  (no rust mask on non-ferrous). Each `onBeforeCompile` patch sets its own `customProgramCacheKey` (demo 14 lesson).
- **Warm-up:** modules register shader variants with `ctx.registerWarmup`; `core.js` compiles them **into the real render
  target and colour space** before the first frame, for every env state (rain/forge on and off) (demo 14 lesson).
- `__check().info.invariants` merges every module's `check()`; `__check().info.render` reports calls and triangles;
  `__check().info.march` is filled by the boulder in `?diag=march`.
- Owners and files:

| Builder | Skills to load | Files |
|---|---|---|
| B1 World | `scenewright-procedural` (incl. `raymarch-sdf.md`), `scenewright-materials` (recipe `hierarchical-cracks`) | `js/terrain.js`, `js/vegetation.js`, `js/boulder.js`, `js/mudbank.js` |
| B2 Water | `scenewright-procedural` (recipes `rain-rings-stateless`, `kelvin-wake`, `caustic-photon-splat`), `scenewright-animation` light use for the duck | `js/water.js`, `js/rain.js`, `js/trough.js`, `js/duck.js` |
| B3 Shed and wear | `scenewright-materials` (`weathering.md` §3, recipes `drying-ring-stains`, `closeup.md` §12 thin lines), `scenewright-procedural` (`scene-assembly.md`) | `js/shed.js`, `js/shedprops.js` (bench, anvil, door, tools, bucket) |
| B4 Hero objects | `scenewright-materials` (recipes `hammered-metal`, `damascus-steel`, `crackle-under-glaze`, `opal-play-of-colour`, `metallic-flake-paint`) | `js/heroes.js`, `js/heroes/*.js` |
| B5 Light and look | `scenewright-lighting`, `scenewright-procedural` (recipes `heat-haze-distortion`, `vfx-timeline-loop`; `gaps.md` §2 volumes) | `js/lights.js`, `js/sky.js`, `js/forge.js`, `js/post.js` |
| B6 Camera, UI, audio | `scenewright-procedural` (camera), `scenewright-gameplay` (input), `scenewright-audio` | `js/camera.js`, `js/inspect.js`, `js/ui.js`, `js/audio.js` |

- Ports for builder captures (127.0.0.1): foundation 7000, B1 7001, B2 7002, B3 7003, B4 7004, B5 7005, B6 7006,
  lead 7007.
- Builders write requests to other owners in `director-workspace/demo15/notes/<builder>.md`; the lead relays them.

## 4. Content table and hand-off

| Item | Owner | Technique / reference | Budget (light) |
|---|---|---|---|
| Terrain, creek bed, banks, walk area | B1 | `worldgen.md`, `scene-assembly.md` | 1 mesh, ≤ 60k tris |
| Dried mud bank, crack generations, wet gradient to water | B1 | recipe `hierarchical-cracks`, `matcore.hierCracks` bake ≤ 512² in a worker | bake ≤ 3 s |
| Reeds, grasses, ferns, backdrop trees; gusts with recoil | B1 | `vegetation.md` §9, `wind-field.js` | instanced, ≤ 150k tris |
| Raymarched mossy boulder with march diagnostics | B1 | `raymarch-sdf.md` §10–13, `glsl-check.mjs` | half-res box, ≤ 3 ms |
| Creek surface: reflections, rain rings, flow | B2 | recipe `rain-rings-stateless`, `ripple-water-reflection` | ≤ 2 ms |
| Duck with Kelvin wake | B2 | recipe `kelvin-wake`; simple code duck (small on screen) | ≤ 5k tris |
| Stone trough with spout and caustics | B2 | recipe `caustic-photon-splat` | map ≤ 256², rebuild ≤ 15 Hz |
| Rain streaks, eave drips, splashes | B2 | particles | ≤ 1 ms |
| Shed frame, walls, roof, floor, soot | B3 | `scene-assembly.md`, `weathering.md` | ≤ 40k tris |
| Door with peeling paint (width in metres), rusty hinges and nails (rust from sources) | B3 | `weathering.md` §3 | — |
| Bench with drying rings; tools with rust spreading from joints; anvil with thin scratches | B3 | recipe `drying-ring-stains`, `closeup.md` §12 | — |
| Hammered copper kettle | B4 | recipe `hammered-metal` | — |
| Damascus knife | B4 | recipe `damascus-steel` | — |
| Crackle-glaze tea bowl | B4 | recipes `crackle-under-glaze`, `hierarchical-cracks` | — |
| Opal ring | B4 | recipe `opal-play-of-colour` | — |
| Motorbike fuel tank, flake paint, chipped edges | B4 | recipe `metallic-flake-paint`, `weathering.md` §3 | — |
| Dusk sky, rain haze, fog, exposure, tone mapping | B5 | `sky-sun.md`, `units-exposure.md`, `tonemapping-post.md` | — |
| Forge fire, glow, light spill on floor and anvil, heat haze, quench steam (emissive volume) | B5 | recipes `heat-haze-distortion`, `light-beam-laser`/`lightning-arc` spill notes, `gaps.md` §2 | ≤ 2 ms |
| Clay `?clay=1` and strict grayscale `?diag=gray` | B5 | lighting `verify.md` §2 | — |
| Orbit / walk camera, inspect mode with macro orbit and its small rig | B6 | `camera.md`, `game-camera.md`, lighting `rigs.md` | — |
| Panel (rain, forge, dusk, quality, sound), HUD, Start card, lifecycle | B6 | `conventions.md`, `runtime.md` | — |
| Rain, creek, forge, distant hammer, duck; governor; measured loudness | B6 | `synthesis.md`, `music-events.md` | — |

## 5. Acceptance criteria

- [ ] Reads at once as a real, quiet blacksmith's shed on a forest creek at dusk in rain; the forge is the warm focus.
- [ ] Each hero object, inspected up close, reads as its real material (§2 features) under the inspect rig.
- [ ] Rain on/off, forge lit/cold and dusk→night change smoothly (no pops), with no first-time hitch.
- Acceptance checks for the loop (named invariants in `__check().info.invariants`, `?check=1`):
  - [ ] `layoutWithoutMesh = 0` — every object the layout places has a visible mesh (demo 14 lesson).
  - [ ] `floatingProps = 0` — every prop rests on its support (bottom within 1 cm).
  - [ ] `propOverlaps = 0` — no interpenetrating props.
  - [ ] `rustOnNonFerrous = 0` — rust masks only on materials tagged `ferrous`.
  - [ ] `electricLights = 0`, `modernObjects ≤ 1` (the tank).
  - [ ] `march.nonFiniteDist = march.exhaustedNear = march.exhaustedHole = march.overshoot = march.nonFiniteShade = 0` in
        the five boulder views (`?diag=march&view=boulder|boulderClose|boulderGraze|boulderKnob0|boulderKnobMax`).
  - [ ] `nonGrayPx = 0` and `nanPx = 0` in `?diag=gray`.
  - [ ] `ringsOutsideWater = 0`; `duckOnWater = true`; `wakeHalfAngleDeg` in 17–22.
  - [ ] `forgeSpillRatio ≥ 3` (floor luminance near forge, lit vs cold); `hazeWhenCold = 0`.
  - [ ] `<id>InView = true` for every hero, the boulder, trough, door, bench, anvil from its declared view.
  - [ ] `screenLockedObjects = 0` (`screen-lock.mjs`), camera never inside geometry (`cameraInsideGeometry = 0`).
  - [ ] Render budget (light): `calls ≤ 250`, `triangles ≤ 600000`.
- [ ] `glsl-check.mjs --compile-only` passes on every custom shader; one known-answer check of the boulder's normal and
      the water's Fresnel with negative controls.
- [ ] `flicker.mjs --orbit=2` shows no shimmer on reeds, anvil scratches, Damascus layers, kettle facets.
- [ ] No page errors in a 120 s run; no frame > 100 ms after warm-up (on the user's device).

### 5b. v0.42 coverage (each row must be shown and checked)

| Package | Item | Where | Check |
|---|---|---|---|
| A | March counters `?diag=march` | boulder | invariants above, 5 views |
| A | Solid SDF rules (normals, steps, bisection, soft shadow, NaN) | boulder | critic on stills + counters |
| A | `glsl-check.mjs` | boulder, water | compile gate + known-answer check |
| A | Pixel parity A/B | any optimisation | `compare-look.mjs` maxDiff/PSNR |
| A | Strict grayscale clay | whole scene | `nonGrayPx = 0` |
| A | Orbit stability | reeds, scratches, Damascus, facets | `flicker.mjs --orbit=2` |
| C | Hierarchical cracks | mud bank, tea bowl | critic: T-junctions, no jumps |
| C | Drying rings, borders in metres, rust from sources | bench, door, hinges, tools | critic + `rustOnNonFerrous` |
| C | Hammered, Damascus, flake paint, opal, crackle glaze | hero objects | inspect stills under 3 lookdev rigs |
| C | Thin lines below one pixel | anvil scratches | orbit flicker at distance |
| B | Rain rings, caustics, Kelvin wake | creek, trough, duck | frame runs + invariants |
| B | Heat haze, effect light spill | forge | `forgeSpillRatio`, `hazeWhenCold` |
| B | Gust wind (already tested in demo 14) | reeds | reused only |

## 6. Praised list

Round 1, from the user (2026-12-07): **anvil reflections** (light on the face), **crackle-glaze tea bowl**, **wooden
bench**. Metal materials in general "acceptable". Keep these; a fix that touches them must A/B against round 1.

## 6b. Standing decisions and vetoes

- Realistic and physically lit; no stylisation. (user, 2026-12-07)
- No reference photos; features in §2 are the reference. (user)
- Keep the object list: kettle, knife, tea bowl, opal ring, fuel tank, plus shed, anvil, bench, door, tools, creek,
  duck, trough, boulder, mud bank, reeds. (user)
- No people, no characters (only the duck). (approved brief)
- Mood, never-happen list and sound level were not specified by the user: defaults in §2 and §3 (quiet, warm vs cool;
  no electric lights, nothing modern but the tank; light ambience with a distant hammer).
- All content in code; no images, models or scanned textures. Credits in the demo README.

## 7. Round log

### Round 1 (build, 6 builders + foundation)
- User notes (2026-12-07): kettle weaker than the other materials; door "acceptable"; moss on the boulder weaker than
  the moss on bark in demo 11 (`moss-on-limbs` look); trough water stains too uniform, one formula repeated, real ones
  are more random (low priority, user does not expect much).
- Hard gates: triangles 642k > 600k; `nanPx` 77k in clay/gray (water); `nonGrayPx` 4 051 in gray; boulder march
  counters non-zero in all five views.
- Critics (3: light, materials, world logic; half-scale SwiftShader stills): wow 2 / 2. Worst: default dusk sky brighter
  than the forge (flat grey wash); kettle white patch; trough water opaque white, glowing at night; tank floating and
  speckled; forge spill at night a hard red rectangle; creek halo band on the banks; boulder blob with cartoon moss.
  The critics scored the bowl, anvil and bench low; the user praised them on a real GPU: the user wins (§6).
- Loop: the autopilot clock counted the wait at the round-1 checkpoint (346 min recorded for round 1) and stopped on
  time. Round 2 runs in manual mode on the user's request (`LOOP.autopilot.json` keeps the autopilot record).
  Not yet in the skills: a checkpoint pause should stop the loop clock.

### Round 2 (fix, 6 fixers, captures queued one at a time)

(one entry per round: built / measured / defects / decision)
- Fixers (tokens as reported: B1 240k, B2 219k, B3 173k, B4 226k, B5 245k, B6 164k ≈ 1.27 M; round-1 critics 225k):
  - B1: boulder march counters 0 in all five views (step from the measured overshoot, ε ∝ t, ray clipped to the
    bulged ellipsoid); moss rebuilt after `moss-on-limbs`; granite three-mineral grain and planar fractures; vegetation
    LOD (108k → 80k tris); wet ground near water, puddles, pebbles darker; soft edge of the packed-earth apron. Trees not
    done.
  - B2: water NaN in clay/gray 77k → 0, rain gray; trough water dark and clear (the "lamp" was the caustic light never
    updated when dt = 0 during warm-up: night kept the dusk light); no drips when dry; rain clipped by the real roof;
    bank halo removed, wet line, rings ×2; mirror pass 260k → 119k tris; random trough marks and an open spout (not
    captured).
  - B3: bench and bucket solid proxies; door rebuilt (grey wood under paint, torn bands, primer line, chalky paint,
    splash, rust runs from 30 nails); exported `roofPlanes`.
  - B4: kettle white patch traced to `tbRayOut` (a reflected ray below the floor counted as leaving through the open
    front); hammered facets by normal only; tank grounded and leaning on the wall, chips at edges only; Damascus twist +
    ladder + bevel; opal discrete patches.
  - B5: sky darker and blue-grey, `skyBelowForgeCore` measured on pixels; forge spill 2000 K with falloff, no red rug;
    coal core and bloom; hood joined to a flue through the roof, hung on two straps; `tbRayOut` floor fix; forge claim
    narrowed.
  - B6: inspect framing (knife whole, ring 0.08 m, tank centred); inspect rig: spot + rect area key, large dim reflector
    fill, spot rim; roar swell on `forge:flare`.
- Lead captures (28 views, queued): gates fail only `skyBelowForgeCore` in views without the forge (a gate bug) and
  `apronFalloff` 1.02 at night; triangles 442k. Blind judge: round 2 better in 9/12 (worse: night crushed to black,
  creek a dark slab, Damascus a stamped tile). Critics wow 2/2; the materials critic copied round 1's per-object
  scores after being shown them: give critics no per-object scores of the last round. Not yet in the skills.

### Round 3 (fix, 4 fixers: B1 trees and ground, B2 creek / trough / spout, B4 tank / knife / opal, B5 night, haze, leaks, gates, coals)
- Fixers (tokens: B1 199k, B2 246k, B4 248k, B5 275k ≈ 0.97 M; judge + 3 critics 0.3 M):
  - B1: trees rebuilt (alpha-cut spruce branch cards drawn in code around a dark core, alder lobes of leaf cards, normals
    from the crown volume; 3 variants per species, scale CV ~0.2; vegetation ~80k tris); softer ground masks; mud wet
    gradient over ~1 m; granite mottling.
  - B2: creek Fresnel reflection back (probe: reflection ≈ 0.98 × horizon sky), rings as ripple normals; trough marks on
    the rim only, mineral band; spout slope 6 %, end inside the rim, falling stream with splash.
  - B4: tank pose (it had been turned out of its corner); the "salt" speckle was aliasing of the chip mask; Damascus
    layers flowing with irregular twist and ladder; nail and cord; opal smaller, softer patches.
  - B5: night readable (Neutral toe at 35 % at night: it crushed 0.02 to 0.0025); FogExp2 0.020; the orange smear left of
    the shed was the 0.5° sun reflected on wet ground, not the forge: sun off under the tree line; spill only through
    the open front; warm bounce inside with adaptation; gates fixed (`skyBelowForgeCore` n/a without a forge in view,
    `apronFalloff` from the forge's own contribution); coals smooth with glowing cracks.
- Lead captures: all 63 gates pass; 474k triangles. Blind judge: round 3 better in 10/12 (worse: tank — plain red,
  flake gone, framed too tight; bowl — very close, lighting only). Critics on an absolute scale: light closeness 4, light
  4, composition 3, wow 2; materials 4, closeness 3, wow 2 (kettle, bowl, boulder 5; tank 2, trough 2, anvil 3).
- Left for round 4: tank shape (no knee recesses or tunnel) and lost flake, inspect framing of the tank; trough reads as
  plastic, water opaque from its view; contact shadows (shed, trough, boulder look perched); forge light even over the
  whole interior (falloff from the coals); hero composition; night still close to dusk (critics) — after the judge
  preferred the brighter night: ask the user; anvil "blue painted" per critic vs praised by the user; rain streaks seen
  under the roof in the shed view (check says 0); bench rings faint; steam with no work going on.

### Round 4 (fix, 3 fixers: B1 boulder / contact / tree core, B5 eye adaptation / forge falloff, B4 tank)
- User notes on a real GPU (2026-12-07):
  - The boulder's pattern moves when the camera turns; it reads as metal or ore.
  - Walk mode, exposure is backwards: inside the shed the outside looks bright, outside it looks very dark. From a lit
    area (the forge) the unlit outside must look black; stepping out it is dark first and then clearer as the eye adapts
    (like auto brightness on a phone). User expects it to be hard.
  - Trees read as a cone trunk with sparse branches; low priority.
- Cause of the exposure fault: round 3 added a fixed +1.2 EV whenever the camera is inside the shed.
- Fixers (tokens: B1 184k, B4 224k, B5 210k ≈ 0.62 M):
  - B1: the boulder's pattern swam because the march stored `t` from the bulged ellipsoid entry while the composite
    rebuilt the hit from the box entry: the hit sat in front of the rock by a view-dependent amount (texture, moss and
    depth all slid; the base drew over the ground). Fixed (both from the box entry, 5 full-res SDF steps, normal at the
    shaded point): orbit change on the rock 1.43 % → 0.70 %. Granite now a rough dielectric (0.78–0.86, ~3 % mica
    grains 0.45), lower contrast. Contact darkening around 9 footprints from the layout plus a damp ring at the
    boulder. Tree core thinner and darker, extra drooping branches (vegetation 85–88k).
  - B4: tank lofted (teardrop plan, frame tunnel, knee recesses, weld seams, chrome cap, tabs, petcock; 38k tris);
    flake cells ≥ 2 px with a narrow glint per punctual light (round 3's flakes were below a pixel and filtered away;
    round 2's "sparkle" was mostly aliased chips); chips only at sharp curvature, seams, cap.
  - B5: eye adaptation replaces the inside-shed +1.2 EV: metered every ~5 frames on 64×36 (log, centre-weighted,
    35–95 % band, async PBO), calibrated to the hero view; down fast (τ 0.5 s), up slow (τ 5 s), −1.5…+3 EV, darker
    scenes compensated 30 %; snap at start / `?view=` / `__setCamera`; fixed in inspect, `?ae=0`, gray, clay. Night: at
    the forge 1.9 stops above hero; stepping out EV 5.67 → 4.81 over 4 s (target 3.83). At dusk 0.25 the outside (sky
    50–90 lux) is brighter than most of the interior, so the "black outside" effect is physical only from late dusk
    to night: user to decide. Forge bounce falls off 1/(1+d²) from a source in front of the hearth.
  - Lead: tank inspect was pulled in to 0.66 m by the bench's solid proxy on the camera path (check showed `dist` 1.2,
    the real distance 0.66): new inspect dir from the room centre, fit ×1.2; `shedOut` view added for the adaptation
    check. Not yet in the skills: report the real camera distance, not the goal, in check().
  - Tools fixed in the skills (v0.42.1, uncommitted): `flicker.mjs` / `compare-look.mjs` query split and `__ready` wait.
- Lead captures (31 views): all 64 gates pass. Blind judge: round 4 better in 8/12 (tank the widest gap; worse: night —
  round 3's forge glow stronger, the eye adaptation lifts the night; knife, ring, bowl by a hair — less bounce inside).
  Critics (light, materials; world critic skipped): wow 3 / 3 (first rise); materials bowl 6, ring 6, kettle 5,
  boulder 5, tank 2, trough 2. Tokens ≈ 0.62 M fixers + 0.23 M judge and critics.

### Round 5 (fix, last round of the cap; 4 fixers: B1 grass and wet ground, B2 creek and trough, B4 knife and kettle, B5 night and forge spill)
- User (2026-12-07): keep the dusk as it is (the "black outside" effect is physical only from late dusk to night);
  remove the eye adaptation's compensation at night (night must stay night); run round 5.
- Fixers: B5 removed the night exposure lift (fades out between dusk 0.45 and 0.85; night sky 4 → 3.5 lux; stepping
  out at night now dark first, then slowly clearer within the clamp), added a forge spill light at the opening clipped to
  the doorway (~57 lux at the sill, ~10 lux at 3 m), per-object inspect EV lift for knife, ring and bowl. B1 put grass,
  cattails and ferns through one lit, desaturated, base-darkened patch; wet zone and puddles in front of the shed when
  raining; wet mud sheen and crack generations. B2 sharper creek mirror distorted by ripples, a large rain-ring layer,
  darker under the banks; trough as one stone block (bevel, chips, grain, chisel marks), water 3 cm below the rim
  drawn by refraction with a lighter floor and caustics; rain under the roof checked: none. B4 Damascus to neutral grey
  steel with layer-driven roughness and a ground bevel; hammered copper facet normals per pixel (no stair steps).
- Gates: 64 checks, 0 failing; 515k triangles. Blind judge r4 vs r5: r5 better 4/12 (hero, hero-night, creek, door),
  same 8, worse 0. Judge and critics ran on a cheaper model this round, so scores are not directly comparable.
- Critics (absolute scale): light wow 4 (forge spill still reads as a few blobs, not a pool; dusk vs night sky still
  close; creek and trough water near-black; interior flat), materials wow 3 (fuel tank a glossy candy blob 2/10;
  trough stone and water unreadable in the dark; anvil flat; bench view dark).
- Tokens: 4 fixers ≈ 0.72 M, judge and 2 critics ≈ 0.2 M, plus the lead ≈ 1 M; 68 min.
