# What the two source projects do not teach

Read this when: the setting is new to the source projects: clouds, far terrain, cities from above or walkable, sea from above, sense of speed.

Nothing below exists in either case study: these are common real-time techniques, cited by paper. Tell the
user which parts are unvalidated and budget critic rounds. Lessons marked "sky-flight demo" are graded results from
`demos/01-sky-flight-sunset`; the rest is unvalidated.

Contents
1. Atmosphere (moved to `scenewright-lighting`)
2. Volumetric clouds
3. Cheap clouds for top-down views: parallax 2D layers
4. Terrain seen from high altitude
5. Cities, fields, roads; flat paint or real volume
6. Ocean seen from above
7. Sense of flight and speed

**Worked mapping: underwater scene → sky seen from high above** (the five-axis analysis in `SKILL.md`, "Moving to a new setting").

| Underwater (exists) | Sky from above (to build) |
|---|---|
| Per-channel absorption `exp(-σ·d)`, turquoise → deep blue | Rayleigh + Mie: distance turns blue and pale, a halo near the sun → `scenewright-lighting` `sky-sun.md` |
| Caustics projected on the floor along the sun | Drifting cloud shadows on the ground (same projection `p.xz - sun.xz * p.y/sun.y`) |
| God rays through the water surface | Shafts through cloud gaps (same half-res ray march + shadow) |
| SDF terrain with caves | Very wide heightmap + LOD; the far ground is just a texture (§4) |
| Kelp and coral scattered by density | Forests, fields, roofs, roads, towns scattered by density (§5) |
| Schools of fish, rays on `f(t)` orbits | Flocks of birds, planes, drifting clouds on `f(t)` |
| Bubbles and motes wrapped around the camera | Vapour and wind streaks around the camera for speed (§7) |
| Water surface from below (Snell's window) | Sea from above: Fresnel sky reflection, sun glint (§6) |
| Sound: murmur, bubbles, whale calls | Sound: wind by speed, whoosh through clouds, birds, distant engines |

---

## 1. Atmosphere

Moved to `scenewright-lighting` `references/sky-sun.md`:
- the hand-tuned sky praised in the sky-flight demo (§3, with `skyCol` code);
- cheap physically based and fully physical models: Rayleigh, Mie, Nishita, Hillaire 2020 LUTs (§4);
- sun and sky as light sources: illuminance, color by time of day, env from the sky (§1, 2, 5).

Fog and horizon haze in raymarched scenes still use `lighting-post.md` §1, taking color from `skyCol` along the horizontal
direction.

## 2. Volumetric clouds

After Schneider, "The Real-time Volumetric Cloudscapes of Horizon Zero Dawn" (SIGGRAPH 2015), and Hillaire, "Physically
Based Sky, Atmosphere and Cloud Rendering in Frostbite" (2016).

**Shape:**
- **2D weather map** (seeded fbm/Worley): coverage, type, density; the hand-placed layout of cloudy and clear regions.
- **3D base noise** ~128³ (Perlin-Worley + 3 Worley octaves) and **detail noise** ~32³ (Worley), baked once by compute
  into tiling 3D textures.
- **Height gradient per type** (stratus flat, cumulus flat base / round top):
  `density = remap(base, 1 - coverage, 1, 0, 1) * heightGradient`, edges eroded by detail noise.
- Wind: offset samples by `t`, detail faster than base.

**Lighting:**
- Beer `T = exp(-σ·d)`; "powder" (dark edges against the light) `1 - exp(-2σd)`.
- Two-lobe HG, **normalized**, g ≈ 0.6 and −0.2. g = 0.8 or a missing `1/(4π)` made far sun-side clouds sparkle in the
  sky-flight demo (`raymarch.md` §5).
- 6 steps toward the sun; ambient from sky color, rising with height in the cloud.

**Performance:** 64–128 jittered primary steps (`ign`); ¼ resolution with temporal reprojection (1/16 of pixels per
frame); early exit at transmittance < 0.01.

**Grain and blockiness control, needed for every raymarch** (clouds, fog, smoke, shafts); grainy clouds in the sky-flight
example were called "like an 8-bit image":
1. **Per-frame jitter:** `jit = fract(ign(fragCoord) + frame * 0.618034)`. Per-pixel fixed jitter (`hash(fragCoord)`)
   leaves a very visible static grain.
2. **Temporal accumulation with reprojection:**
   - Get the pixel's world point: cloud depth if the cloud is nearly opaque, else the ground, else infinity.
   - Project it with the *previous frame's* camera to get the old UV and read the old color.
   - Blend with a weight that falls as the colors diverge, so fast motion does not ghost:
   ```glsl
   vec3 prev = texture(uPrev, prevUV).rgb;
   float diff = max(max(abs(prev.r-col.r), abs(prev.g-col.g)), abs(prev.b-col.b));
   col = mix(col, prev, uHist * (1. - smoothstep(.18, .45, diff)));   // uHist ≈ 0.85–0.9; 0 on the first frame or after a camera cut
   ```
   Needs two ping-pong render targets and the previous frame's camera matrix.
3. **No temporal pass** (e.g. frame-by-frame video export): more steps, then a depth-weighted 3×3 blur like abyssal's god
   rays (`lighting-post.md` §6).
4. **Smooth upsampling:** upscale small targets with linear filtering (`LINEAR`; on a CSS canvas `image-rendering: auto`),
   never `NEAREST`. Floor cloud resolution at ~0.5×; below that, cut march steps before pixels.
5. 3D noise textures need trilinear filtering + mipmaps, or cloud edges turn into cubes.

**Cloud shadows on the ground:** bake cloud density projected along the sun direction into a 2D texture (or sample the
weather map at `p.xz - sun.xz*(cloudY - p.y)/sun.y`). The same projection as abyssal's caustics.

**Video export:** jitter and reprojection smear in frame-by-frame export. Turn reprojection off and raise the step count;
offline render time does not matter.

## 3. Cheap clouds for top-down views

When the camera is **above the cloud layer**, looking down and not flying through, there is a far cheaper route that still
looks good:
- 3–6 **flat alpha layers** at different heights. Each is fbm/Worley with `smoothstep` on coverage, casting shadows on the
  layer below and on the ground.
- Normals from the density gradient; "cotton" shading with wrap lighting plus sun-side back-scatter. Brighter edges
  (silver lining) against the light.
- Parallax between layers gives depth as the camera moves.
- Flying through a layer: fade it and add full-screen white fog by distance to it.

Build this first and judge it with the critic before going volumetric.

**Cirrus and other high layers must stay still** (sky-flight viewer: "bobbing and stretching"). Avoid:
- **LOD from dynamic resolution:** compute it from the fixed display resolution.
- **Time-varying distortion** (domain warp with `t`): only *translate* slowly with the wind (a few m/s).
- **Anisotropic sampling near the horizon:** at grazing angles (small |rd.y|) a slight camera tilt slides the plane
  intersection by tens of km, stretching the noise. Fade the layer with `smoothstep(0.02, 0.12, rd.y)` (looking up) and by
  distance, replacing the horizon band with fog color.
- **Camera-tied coordinates:** clouds are world planes at fixed height, `t = (H - ro.y)/rd.y`.

## 4. Terrain seen from high altitude

- **Heightmap:** fbm + **ridged multifractal** + domain warp; "erosion noise" (gradient-weighted fbm) or a few hundred GPU
  hydraulic-erosion steps at load for natural valleys.
- **LOD:** clipmaps (Losasso & Hoppe 2004) or CDLOD (Strugar 2009): concentric rings, morphing between levels.
- **Coloring:** at altitude, a **large-scale color map** (biome, moisture, height, slope → forest, grass, rock, snow, sand)
  matters more than detail texture. Use an abyssal-style ground map (`scenewright-materials` `references/bake-and-shade.md` §6),
  with each texel covering tens of meters.
- **Earth curvature** for the horizon: `y -= d²/(2R)`. At high altitude you can exaggerate with a smaller R.
- Distant trees: do not draw individual trees; use color, a lumpy normal and shader shadows. Instance trees only when the
  camera is low.

**So the ground does not look like a flat photo** (if baked for speed, see also `raymarch.md` §8). In the sky-flight
example the version called "a picture laid out flat" had only color, pattern and soft hill shading; the praised one had:
- **Long terrain shadows from a low sun** (short heightmap march toward the sun): the strongest relief cue at dusk.
- **Cloud shadows** moving with the clouds.
- **Distance and height fog** fading to the horizon color.
- **Reflective water:** Fresnel + a glittering sun path; reflections make water read as water.
- **Multi-scale detail:** biome regions (km), fields and lots (hundreds of m), grain (m). A missing scale reads as
  "repeating" or "blurry" at that scale.
- **City at dusk:** buildings **really rising** (§5) with long shadows, warm lights denser downtown; these read far better
  than roof color.

## 5. Cities, fields, roads; flat paint or real volume

**Lesson (sky-flight demo, every round, with and without the skill):** the city was a grid of squares with roofs and
shadows *painted into* the ground ("squares drawn on the terrain, not blocks of buildings rising up"). The scene was one
raymarch shader with no geometry, following the old advice "no mesh needed from altitude". Wrong: the camera flew at
3.7 km but **looked obliquely toward the horizon**, seeing more façade than roof.

### Flat paint or real volume: decide by viewing angle, not flight height

For an object of height `h`, width `w`, at distance `d`, seen at depression angle `θ` (from horizontal):
- on-screen façade/roof ratio ≈ `h·cos θ / (w·sin θ)`;
- on-screen façade height ≈ `h·cos θ / d × H_px / (2·tan(fovY/2))` pixels.

**A façade taller than ~2 px, or a façade/roof ratio above ~0.3, must be real volume** (geometry, or a raymarch with
parallax); flat paint shows missing side walls and buildings "sliding" with the ground. Example (camera 3.7 km, fovY 60°,
1080 px, buildings 40 × 120 m): at 6 km (θ ≈ 36°) façade ~5 px, ratio ~0.5; at 11 km (θ ≈ 20°) ~3 px, ratio ~0.9 — both
need volume. Flat paint is fine only near straight down (θ > ~60°) or below 1–2 px. Applies to buildings, towers, single
trees, cliffs, dikes, bridges, nearby walls.

**Performance is not a reason to paint flat:** a few thousand instanced boxes are one draw call, far cheaper than the
clouds (`raymarch.md` §3 step 1, §8).

### Rising buildings in a raymarched scene: the hybrid (recommended)

Mesh first, raymarch second, with mesh depth as the ray limit. Not yet graded by a viewer.
1. **Mesh pass:** instanced boxes into a target (color + depth, or depth + lot id). Bottoms at the lot's terrain height,
   sunk slightly so slopes show no gap.
2. **Raymarch pass:** the ground ray stops at `min(terrain hit, building depth)`; clouds and fog integrate only **up to**
   that depth, so clouds still hide buildings and buildings get the same fog. The low-res cloud pass uses `min`-downsampled
   depth and depth-aware upsampling (`raymarch.md` §3 step 2).
3. **Light buildings with the ground's functions** (sun, sky, cloud and terrain shadow) so they never look lit differently.
4. **Building shadows:** a small shadow map over the visible city (once for a fixed sun), or analytic per-lot shadows in
   the ground shader using the **same lot data** as the boxes.
5. **Façades:** windows via `fract(uv × (columns, floors))`; sunlit faces warm and bright, shaded faces dark; at dusk
   windows light randomly by `hash(lot, floor, cell)`, more toward downtown.
6. **Detail levels from one seed** (`camera.md` §8): near boxes with roof detail (steps, water tanks), mid plain boxes, far
   (façade < 1–2 px) fading into **the same city color layer** on the ground (same lot grid, roof colors, lights), so no
   seam shows.

Single-shader alternative: in the city, **DDA through the lot grid** with a ray–box test per cell. Correct volume and
parallax, but façades, lights and LOD are harder, and cost grows with cells crossed at oblique angles.

### Roads, lots, buildings, fields

- **Roads:** warped grid or L-system / tensor-field graph (Chen et al. 2008). Truly flat: paint into the ground map.
- **Lots:** recursive splits along the long side, with randomness. One record per lot (position, size, height, seed)
  shared by box, shadow, lights and far color layer.
- **Buildings:** instanced boxes from lots (hybrid above); height from a density function (tall downtown) × noise, with a
  few accent towers.
- **Fields:** truly flat, painted into the ground map. Warped Voronoi, each cell its own crop and furrow direction
  (`sin` stripes at a random angle), borders from small `F2 - F1`. **One flat color per cell reads as colored polygons**
  (sky-flight demo): keep cells small, irregular, terrain-following (`raymarch.md` §8), varied inside. Surface work
  belongs to `scenewright-materials`.

### A whole city you can move through: layout as data, districts, horizon

From a browser city game case study (a large walkable island city in Three.js), restated as general rules; untested
in this suite.
- **The layout is a pure-data module.** Avenue and street tables (position, width class), closed segments for
  T-junctions and plazas, and **authored replacement regions**: inside a set rectangle the grid is swapped for a
  hand-drawn street polyline map (an old quarter, a crooked downtown). Resample the shoreline at street-row
  boundaries so each row's land is a simple shape (exact clipping, analytic ground height). Buildings, roads, traffic,
  crowds, collision and the minimap all **read the same tables**. *Why:* one source of truth; nothing can disagree
  about where a street is.
- **Districts as fields, buildings as archetypes.** Sum a few Gaussian "district" fields (downtown, old town, harbour,
  residential) to get, per lot, tower probability, height range and palette. Pick a massing shape from a small
  catalogue (podium + tower, twin towers, notched, setback top, slab, U-shaped court, L, slender, drum, cantilever,
  asymmetric...) with ~a dozen parameters each. **Snap heights to whole floors.** Landmarks enter the same generator as
  reserved lots or forced overrides, never pasted on top. *Why:* variety costs nothing on the GPU; a dozen shapes ×
  district fields read as a real city, while random boxes read as a bar chart.
- **Windows, night lights, interiors:** lit-window occupancy and fake interiors are shader work, see `scenewright-materials`
  `references/closeup.md` (periodic patterns, interior mapping) and `scenewright-lighting` `references/rigs.md` (night city
  without real lights).
- **Horizon for almost nothing.** Past the playable area, one InstancedMesh of bottomless boxes (no shadows, no
  collision) whose cell size grows with distance, heights flattened far out, empty patches (parks, rail yards) left by a
  coarse hash, and the floor-band pattern faded to an average colour with distance: about one draw call for a skyline
  to the horizon.
- **Far shore in two bands:** near (to ~1.5 km) real facade boxes with collision; mid (to ~4 km) one massed box per
  block; beyond, only a baked ground map. Distant trees as ~20-triangle blobs in one InstancedMesh.
- Scale every budget down for the light profile (the case study recommends a discrete GPU): fewer tiles in range,
  fewer LOD tiers, shadows only near. Tiling, batching and streaming rules: `perf.md`.

## 6. Ocean seen from above

- **Waves:** 8–16 Gerstner waves (as in the harbor FPS, code generated from a parameter table), or an **FFT ocean**
  (Tessendorf, "Simulating Ocean Water") in compute for a wide realistic sea.
- **Shading:** Schlick Fresnel F0 ≈ 0.02; sky LUT along the reflected ray; deep-water color at steep angles; **sun glint**
  with roughness rising with distance (folding in unrenderable small waves); crest foam from the FFT Jacobian or Gerstner
  slope.
- **Shore:** shallow color from depth (heightmap), breaking waves as foam bands `sin(distance_to_shore - t)`.
- **Surf that displaces the mesh must stay wider than the mesh can draw.** Keep every crest's front face at least ~2 mesh
  cells wide (`width >= k * distance` on a camera-centred fan whose ring spacing grows with distance), keep crests long
  along the shore (slow, shallow variation; never short segments), soft-cap the height, and fade the open-sea swell out
  in the surf zone instead of adding both. *Why:* in the desert-island demo, storm surf with a 0.75 m front, ~9 m
  segments and up to ~2.9 m height on a ~1 m mesh made single vertices shoot up; the user saw "sharp stakes sticking out
  of the sea" and a blind critic "glass walls" and "a teal slab". The same rule holds for any displaced feature (dunes,
  ripples, footprints): narrower than the vertex spacing means spikes, not detail. Check with frame runs, not one still.

## 7. Sense of flight and speed

- **Bank** the camera with angular velocity, `atan(v·ω/g)`, changing very slowly; widen FOV slightly with speed.
- **No camera shake:** fake 6–10 Hz turbulence made the sky-flight viewer dizzy. Speed comes from parallax and things
  passing by (`animation-video.md` §3).
- Wind streaks or vapor wrapped around the camera (`animation-video.md` §2), stretched by velocity.
- Velocity motion blur (8–12 samples along per-pixel motion); for video export, accumulate sub-frames.
- Several height-fog layers for parallax.
- Sound: wind with bandpass and gain by speed, a whoosh when crossing clouds, Doppler for passing objects (`audio.md`).
