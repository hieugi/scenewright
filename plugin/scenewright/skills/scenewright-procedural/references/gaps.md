# What the two source projects do not teach

Read this when: the setting is new to the source projects: clouds, far terrain, cities from above or walkable, sea from above, sense of speed.

Nothing below exists in either case study: these are common real-time techniques, cited by paper. Tell the
user which parts are unvalidated and budget critic rounds. Lessons marked "sky-flight demo" are graded results from
`demos/01-sky-flight-sunset`; the rest is unvalidated.

Contents (section numbers are stable; moved sections keep their numbers: §5 in `cities-fields.md`)
1. Atmosphere
2. Volumetric clouds
3. Cheap clouds for top-down views
4. Terrain seen from high altitude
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

**Integrator details** (ideas seen in glsl-studies, Gökay Aydoğan, MIT, `volumes/lib/00_common.glsl`,
`volumes/examples/components.glsl`, `render.glsl`; the step weight is Hillaire's, Frostbite 2015):
- Weight light gathered in a step by the transmittance integral over the step, `(1 − e^{−σΔ})/σ`, not by `Δ`: the
  result stops depending on the step count. Below `x = σΔ ≈ 0.002` use the series `Δ(1 − x/2 + x²/6)`; the exact form
  is 0/0 in clear air and flickers.
- **RGB extinction** (`vec3 σ`): smoke and dust redden what is behind them; one scalar cannot.
- **Emission as its own term,** radiance per unit length (`L += T · weight · emission`), not tied to density: fire,
  lava glow, neon in fog stay visible where the medium is thin.
- **Debug views** behind a URL flag: transmittance only, direct scattering only, emission only. They split "too dark"
  into wrong density or wrong light in one look.
- **Sky fill:** ambient × (0.2 + 0.8·T_up), `T_up` from 2–3 coarse steps toward the zenith (the source uses 6), or from
  the height inside the cloud layer: dense cores darken, tops stay bright.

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

**Landforms noise does not give** (adapted from glsl-studies, Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies,
`terrain/lib/02_dune_sea.glsl` `dune()` and `terrain/lib/04_clay_badlands.glsl` `network()`, `height()`):
- **Dunes are asymmetric.** Along the wind, phase `s = fract(…)`: a long convex windward slope `(s/0.76)^1.38`, a short
  lee face `L²(1.85 − 0.85L)` with `L = (1 − s)/0.24`, a narrow blend at the crest so it stays sharp and splits light
  from shadow. Warp the phase slowly; sum two or three scales (dunes, mega-dunes). The lee's steepest slope is about
  `6·H/λ`; keep it under the angle of repose (tan 33° ≈ 0.65, so `H ≤ 0.11λ`) or the slip face is steeper than sand
  stands. Ripples across the wind on the windward side only, faded by pixel footprint; the slip face stays smooth.
  *Why:* symmetric sine dunes read as hills or waves.
- **Badlands from a drainage network:** height from the distance `d` to the nearest channel, not from noise. Channels:
  a warped trunk line plus side branches meeting it at an angle (chevrons `v = y − 0.62|x|` in trunk coordinates,
  repeated along the trunk, offset per branch by hash). Then `h = H·(1 − e^{−d/H})` + a slope along the trunk + fine
  ridged noise near channels. Valleys come out concave and every ridge sits between two channels: the dendritic look of
  erosion for one distance function. It is not a flow simulation; only the trunk's slope guarantees downhill.
  *Why:* fbm ridges and valleys lead nowhere; eroded land is read by its drainage.

**So the ground does not look like a flat photo** (if baked for speed, see also `raymarch.md` §8). In the sky-flight
example the version called "a picture laid out flat" had only color, pattern and soft hill shading; the praised one had:
- **Long terrain shadows from a low sun** (short heightmap march toward the sun): the strongest relief cue at dusk.
- **Cloud shadows** moving with the clouds.
- **Distance and height fog** fading to the horizon color.
- **Reflective water:** Fresnel + a glittering sun path; reflections make water read as water.
- **Multi-scale detail:** biome regions (km), fields and lots (hundreds of m), grain (m). A missing scale reads as
  "repeating" or "blurry" at that scale.
- **City at dusk:** buildings **really rising** (`cities-fields.md` §5) with long shadows, warm lights denser downtown; these read far better
  than roof color.

## 6. Ocean seen from above

- **Waves:** 8–16 Gerstner waves (as in the harbor FPS, code generated from a parameter table), or an **FFT ocean**
  (Tessendorf, "Simulating Ocean Water") in compute for a wide realistic sea.
- **Timing from wavelength:** deep water ω² = gk (a 10 m wave has a 2.5 s period, a 1 m ripple 0.8 s); shallow water
  slows waves (ω² = gk·tanh kh), so crests bunch near the shore. Give each wave its speed from its length
  (`templates/physical-timing.js` `waveSpeed`) instead of one speed for all, or small and large waves slide together.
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
- Sound: wind with bandpass and gain by speed, a whoosh when crossing clouds, Doppler for passing objects (`scenewright-audio` `references/synthesis.md`).
