# Bounce light (GI) and AO

Read this when: corners are black or shading is flat: hemisphere light, env built in code, fake bounce lights, sky-light volume, AO (tinted for stylized looks), lightmaps.

§6 is derived from abyssal-garden (`world.js` volume bake, original author Noniv, MIT). Sections marked "untested" are
common techniques not yet validated in a test scene: tell the user when you use them and check carefully on a clay
render.

Contents
1. Why a scene without bounce is dark and hard
2. Technique ladder by profile
3. Sky light with HemisphereLight
4. Environment built in code
5. Fake "bounce lights"
6. Sky-light volume + openness (terrain, caves)
7. AO
8. Baking light for static scenes
9. Checks
10. Studio environment as a data texture (no meshes)

---

## 1. Why a scene without bounce is dark and hard

- **Indoors most light is bounce:** sun through the window hits the floor, the floor lights ceiling and walls, the walls
  light every corner. With direct light only, anything that can't see a lamp is black: corners, ceiling.
- Outdoors, sky light (the sky is one huge source) and ground bounce give shade its colour and detail.

Env, hemisphere and light probes **know nothing about occlusion**. They light everything evenly, including under the
table, narrow gaps and the underside of objects resting on it. Cheap bounce always comes with AO (§7) or support AO
(`shadows.md` §6). *Why:* in the helper test the env lit objects through the table from below, and a contact shadow,
which only darkens the table, could not fix it.

## 2. Technique ladder by profile

| Technique | Cost | Profile | § |
|---|---|---|---|
| `HemisphereLight` from sky and ground colour | ~0 | Light | 3 |
| PMREM env built in code from sky, room or light panels | Once at load | Light | 4 |
| Fake "bounce lights": weak shadowless lights at the main bounce surfaces | 1–3 lights | Light | 5 |
| Baked AO (vertex colour or `aoMap`), support AO | Once at load | Light | 7 |
| Sky-light volume + openness | Once at load + one 3D texture read | Light (terrain, caves) | 6 |
| GTAO / SSAO pass | One full-screen pass | Showcase | 7 |
| Lightmap baked at load (direct + one bounce) | A few seconds at load | Showcase, static | 8 |
| Accumulated path tracing (static) | Very heavy, converges in seconds to tens of seconds | Showcase at rest, video | 8 |

## 3. Sky light with HemisphereLight

- Top colour = sky; bottom colour = ground **times the light it receives** (sunlit grass bounces warm green, snow nearly
  white).
- Intensity from sky illuminance `skyLux(sunElevation)`, pre-exposed (`units-exposure.md` §5).
- Indoors the hemisphere is only a very weak floor under the darks; the main bounce comes from §4 and §5.
- Weakness: flat, every surface facing the same way gets the same light. Without AO it shows at once in corners and
  under things.

## 4. Environment built in code

`PMREMGenerator.fromScene(envScene)` → `scene.environment`: diffuse ambient and reflections for PBR without an HDR image.

- **Outdoor:** the env scene is the sky sphere drawn by shader (`sky-sun.md` §3, §5), lower half in ground colour.
- **Studio:** `envFromPanels`: emissive panels at the real position and size of softboxes, windows and bounces, in a
  dark room. Glossy objects reflect exactly the lights in the room (`rigs.md` §1).
- **Room: cheap one-bounce.** Make the env scene the room itself, each wall and floor painted with **the luminance it
  emits after being lit**: `albedo × incidentIlluminance / π` (`diffuseLuminance`). The floor sun patch is a bright
  rectangle; the wall facing the window is brighter than the side walls. Capture the PMREM from mid-room. Dark areas
  then get bounce from the right direction and in the right colour (a wooden floor warms the ceiling).
- An env is captured from **one point** and is only right near it. Large or multiple rooms: split into zones, or move to
  lightmaps (§8).
- An env containing a softbox that the direct light also covers counts that light twice, and the env fills in the
  shadows. Use `patchEnvDiffuse(THREE, scene, 0.2–0.4)`: full reflections, reduced env diffuse.
- Units: env luminance is on the same (pre-exposed) scale as the lights. A uniform sky giving E on a horizontal surface
  has luminance about E/π.

## 5. Fake "bounce lights"

Put a weak, **shadowless** light at the main bounce surface, facing where it bounces:
- A surface of area A (m²), albedo ρ, receiving E lux emits about `ρ · E · A / π` candela along its normal. Use a wide
  spot (half-angle 70–80°) or a `RectAreaLight` of the same size (luminance `ρ·E/π` nit).
- Colour = surface colour × colour of the light hitting it. Example, a sun patch on a wooden floor: a `RectAreaLight`
  lying on the floor facing the ceiling, pale orange.
- In a studio, the silver bounce card is itself a fill light (`rigs.md` §1).
- Cheap and controllable, but no AO: pair with §7.

## 6. Sky-light volume + openness (terrain, caves)

Abyssal-garden bakes an `rg8` 3D texture at half the terrain grid resolution:
- **`r` = openness** = `clamp(0.5 - density/12)`, sampled at two distances along the normal (1.5 m and 4.5 m) for near
  and far AO.
- **`g` = sky light:** march down from the water surface (or sky top) layer by layer in y. Each layer multiplies the
  layer above by the voxel's transparency, subtracts vegetation absorption, then **blurs 1-2-1 in x and z**. Light
  "spreads" under overhangs and into gaps like one-bounce GI, for one loop at load.

Every shader (rock, leaves, fish, fog, light shafts) reads this volume; it is what gives the scene real depth. Works for
caves, dense forest, cities seen from above (dark street canyons). Fog is multiplied by the volume's sky light so fog in
a cave is dark (procedural `lighting-post.md` §1).

Side light (abyssal `side`): ambient colour hitting vertical faces, multiplied by openness. Without it rock walls go
unnaturally black.

## 7. AO

- **AO baked at load:**
  - Builder-made objects: compute from position and height (inner corners, wall feet, gaps between blocks) and write to
    **`aoMap`** or a separate attribute, **not into colour**, so the clay render keeps the AO (AO is light, not colour).
  - The harbor FPS case study writes AO together with dirt into vertex colour: cheap, but the clay render loses the AO.
- In Three.js `aoMap` darkens only **indirect light** (env, hemisphere, light probe, lightmap), not direct lights; that
  is physically right.
- **Support AO** for objects on a table or floor: `supportAO` (`shadows.md` §6).
- **GTAO / SSAO pass** (`three/addons`, showcase): catches occlusion between all objects, including moving ones. But a
  full-screen pass also darkens **direct sunlit areas**, which is wrong: keep intensity low and radius small (a few cm
  for a tabletop, tens of cm for a room), as a complement to baked AO.
- Dense vegetation: darken by depth in the canopy (procedural `vegetation.md` §3).
- **Stylized looks:** tint AO with the world's dark colour (warm umber on a warm ground, navy at night), never grey;
  grey AO reads as dirt. Cheap version for upright cut-outs and cards: bake 10–14 % darkening into the bottom ~11 % of
  each piece. Full recipe: `shadows-outdoor.md` §13.

## 8. Baking light for static scenes

Untested.
- **Direct lightmap + soft shadows:** each object needs non-overlapping `uv2`. At load, accumulate many shadowed
  lighting renders (light jittered over the source, as in `Accumulator`) into a texture in `uv2` space and assign
  `lightMap`. `ProgressiveLightMap` in `three/addons` does the direct part. Then turn off shadowed lights for static
  objects, keeping them only for moving ones.
- **One bounce:** from the direct lightmap, each texel samples the hemisphere (small cube render or CPU ray casting over
  a BVH) to add light from other surfaces. A box room can be done coarsely on the CPU: walls in 20–30 cm patches,
  8–16 radiosity iterations, written to vertex colour or a lightmap.
- **Accumulated path tracing** for static scenes (showcase at rest, video): `three-gpu-pathtracer` (MIT; check licence
  and version before use). It converges toward a near-photographic image while the camera rests and falls back to
  normal rendering while orbiting. GPU-heavy, so showcase or video only.

## 9. Checks

On a clay render (`verify.md`):
- Corners, ceiling, under the table are **not pitch black**: no more than 3–4 stops below mid-room, unless low-key is
  intended.
- Under the table, narrow gaps and object undersides are **darker** than open surfaces; if they are as bright, env or
  hemisphere is leaking in and AO is missing.
- Bounce carries the bounce surface's colour (wooden floor → warm ceiling), not oversaturated.

## 10. Studio environment as a data texture (no meshes)

`envFromPanels` (§4) places emissive meshes and renders them. For a small product, UI object or glass piece a cheaper and
fully controlled variant is to **write the equirect image directly**: a `Float32Array` of about 512×256 RGB, wrapped in a
`DataTexture` (`FloatType` or `HalfFloatType`, `EquirectangularReflectionMapping`), then `PMREMGenerator.fromEquirectangular`.
- Each softbox is an **ellipse** in (longitude, latitude): `k = 1 − smoothstep(0.8, 1, length((Δlon/rx, Δlat/ry)))`. A
  product of two 1D falloffs makes rectangles whose corners show as sharp marks in round, glossy objects.
- Intensities in HDR: a backdrop around 0.05–0.2 and softboxes 6–70× brighter, so highlights clip into tone mapping like a
  real studio and reflections read as crisp shapes, not grey smears.
- **A softbox behind the subject** (opposite the camera's longitude) draws the rim on glass and chrome, separating it
  from a dark background.
- Generate once at load (well under 50 ms for 512×256 on a laptop CPU); keep the generator a pure function so context
  restore can rebuild it (`scenewright-director` `runtime.md` "Page lifecycle").
- **Resize by moving the camera, not by scaling the mesh**, when the object uses transmission or thickness: scaling changes
  the optical thickness and the glass turns clearer or darker as the window resizes.
- This is a presentation environment: evaluation still uses the standard rigs (`rigs.md` §6).

