# Light rig: night with practical lights

Read this when: a night scene lit by practical lights (lamps, windows, signs), or a night city without real lights.

Split from `rigs.md` (same section numbers; the other sections are there).

Contents
5. Night with practical lights

## 5. Night with practical lights

- **The main sources are lights visible in the scene** (practicals): street lamps, lit windows, signs, car lights.
  - Each makes a pool of light on the ground, falling off 1/d² (`decay = 2`).
  - **Between two lamps it must be truly dark.** A 5 000–15 000 lm LED street lamp at 6–8 m gives 10–30 lux on the road
    below.
  - Mixed colour temperatures: sodium 2 000 K orange, LED 4 000 K cool white, windows 2 700 K warm.
- **Moon and sky:** very weak (0.1 lux), pale blue, only to separate forms from the background (`sky-sun.md` §7).
- **Expose for the lit areas** (EV about 3–6). Sky near black; distant things outside lamp range sink into darkness.
- Visible bulbs: emissive at real luminance (very bright), clipping white in the core, small bloom. A fog halo around
  them if there is fog.
- Lit windows seen from outside: warm, even areas that **don't glow** (exposed luminance below the bloom threshold,
  `tonemapping-post.md` §9). Only street-lamp bulbs get halos.
- **Performance:** each dynamic light costs by the pixels it covers. Light profile: at most 4–8 dynamic lights, 1–2
  shadowed. Draw the rest as baked "light pools": additive decals on the ground plus emissive bulbs. Showcase: more
  lights, 2–4 shadowed.
- Target: mean luma 0.12–0.2; clear lamp pools; no large pitch-black area unless intended.

### 5b. A night city at scale without real lights

From a browser city game case study (thousands of buildings and street lamps on WebGL2). A city has far more lamps and
windows than any light budget; most of the night look can come from **terms added to the ambient light**, which cost one
uniform branch and no lights or textures.

- **Street fill in the ambient (irradiance) term.** Patch the env/irradiance chunk (Three.js
  `envmap_physical_pars_fragment` or the hemisphere term) to add a sodium-coloured fill that falls with height above
  the street (`exp(−y/4.5) + 0.12·exp(−y/18)`, metres), favours up-facing normals, and is modulated by a lamp rhythm
  (product of sines at the lamp spacing, ~30 m) that fades out with distance (1–2.5 km) so it never aliases. Add a
  coloured spill field inside known bright districts (screens, signs). Everything under the eaves now "sits" in lamplight.
- **Day canyon bounce in the same place:** add warm bounce near street level and dim sky light at the bottom of deep
  street canyons, so the same patch serves day and night.
- **Night-only meshes cost nothing by day:** one shared `nightK` uniform (0–1); meshes that only exist at night (bulb
  halos, light-pool decals, lit signs) set `layers.mask = 0` by day. Warm their shaders at load (`scenewright-procedural`
  `references/perf.md`) or the first sunset hitches.
- **Lit windows:** a hash of building, floor and bay decides lit or dark (offices light whole floors or one tenant's
  bays, ~45–60 % lit, mostly cool; homes a sparse warm scatter with ~10 % blue TV glow; rooms switch every 1–2 min).
  When a window is smaller than ~1.5 px, blend to the floor's or building's **expected** emission (`subpixelFade`), so the
  far city averages instead of sparkling. The same hash in JS tells the CPU which near windows may get a real rect light.
  Window rooms with depth: `scenewright-materials` `references/closeup.md` §8.
- **Hero ambient from nearby lamps:** sum flux/(d² + 6²) of lamps within ~70 m into an upper and a lower hemisphere
  colour, smoothed over 0.5 s, as uniforms. Keeps the character from going black between pools, no extra lights.
- **Thin neon tubes:** widen the tube radius with distance so it never falls under ~0.6 px, or it shimmers.
- **Real lights only near the camera.** Showcase can go further with a camera-centred grid of light cells (clustered
  forward shading), but keep two of its rules on any profile: **sum diffuse from all lights and shade once**; compute
  specular per light **only where roughness < ~0.75**.

| | Light | Showcase |
|---|---|---|
| Street fill, canyon bounce, window hash, hero ambient | Yes (all in shaders and uniforms) | Yes |
| Real lights | ≤ 4–8 near the camera, 1 shadowed | Clustered, a few shadowed spots in an atlas, re-rendered 2 per frame |

*Why:* in the case study the ambient-term fill and window hash carried the whole city at night; real lights only
added pools near the player.
### Stylized night (diorama, paper, toy worlds)

A stylized night is **a different rig, not the day darkened**. What a shipped paper game does (papertrails, MIT,
`src/core/config/render.js`, `biomegrade.js`): the key becomes a cool moon (`#8fb0f0` at ~1.05 vs a warm day key ~2.9),
sky and ground light turn deep blue (not just dimmer), distance fades into navy (~5–11 units), vignette ~0.34, and
exposure stays near the day's (~1.16×). Warmth lives **only in the practicals** and the **pools they cast on the ground
and walls**.
- **Don't overshoot into a blue filter.** In demo 09 round 5 the first correction made the whole frame one cold hue with
  a milky lavender ground; a fresh critic scored it 4/10 against 6 and named the reference's warm lamp pools on paths and
  facades as the difference. Keep the ground albedo dark at night, put warm pools (2–4 units) under every window, lamp
  and lantern, and let only the frame edges fall to ~0.1 luma.
- **Raise exposure, not ambient:** an exposure of 2.1× the day's read as "a lit world" to the user; ~1.2–1.5× with a low
  ambient and bright practicals read as night.
- **Bright biomes need their own night values** (snow read median 0.42 under the shared night; its own values gave 0.19).
- **Darken the albedo, not the lamps:** at night multiply the ground and print albedo by ~0.5–0.7 so the warm pools
  stand out; pools climb the facing walls and fade with height, skip their own source, and cap so walls don't burn
  white; keep a per-area floor for moon and ambient. *Why:* one shared night set made the village hit the target median
  while the pine wood, snow and desert sat at ~0.09 (demo 09 round 6); floors brought them to 0.13–0.15. With dark albedo,
  warm pools on ground and walls and a deep edge falloff, a fresh critic took the demo's night for the reference (wow 7 vs 4).
- **A light the hero carries follows the prop:** place it at the lantern's world position every frame (pendulum
  included), in its own slot outside any nearest-N pool sort, with 3D falloff so it lights the hero, the ground under
  the lamp and nearby cards. Pooled lights update every few frames with a 0.5 s fade in and out, keeping fading slots.
  *Why:* the round-6 hero pool sat at the feet, refreshed every 8 frames and competed in the sort, so it flickered
  while walking and was centred wrong (the user's note).
- **Mystery = few pools with dark gaps:** thin lamps by blue-noise selection (keep a lamp only where its hash is the
  lowest within a radius, preferring junctions and entrances), not random dropping, so the survivors stay evenly spaced;
  shrink pools slightly and don't refill the gaps with ambient. Demo 09 kept 26 % of the lamps at the user's request
  ("I want a sense of mystery when night falls").
- More lamps never raise the pool budget: street lamps join the same nearest-N pool (12 in demo 09) with its hysteresis.
- **Firelit scenes (braziers, torches, a beacon)**, from an isometric tower-defense case study:
  - **Flicker** = `0.86 + 0.10·n1(t·6.3) + 0.06·n1(t·17)` with two 1D value noises and a per-source seed (about ±15 %).
    One sine looks mechanical; two incommensurate rates read as fire. Drive the bulb's emissive with the same value.
  - **Shadowed spots follow the action:** keep 3 shadowed spots; every 0.4 s give them to the 3 lit fire sources nearest
    the action centre, with a stickiness bonus (an owned source counts as ~12 units² nearer) so they don't swap back and
    forth. Fade a spot to 0 before it changes owner, then fade it in on the new one, and dim that source's unshadowed
    point light by the spot's share so the total stays the same.
  - **Carried torches** (monsters, soldiers, arrows in flight): rank by `intensity / (1 + 0.03·d²)` from the action centre,
    give the top 5 a light slot, and release a slot by fading it out (fast, ~20/s) rather than switching it off.
  - **Stylized falloff, no blow-out:** patch the Three.js chunk so objects touching a light don't burn white:
    `THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin.replace('max( pow( lightDistance,
    decayExponent ), 0.01 )', '( pow( lightDistance, decayExponent ) + 1.6 )')`. This **breaks physical units**
    (`units-exposure.md`): use it in stylized scenes only, and set intensities by eye afterwards.
- Measure against a night target with `measure.mjs --profile night --target <night frame>` (median, p95, shadow colour,
  corner/centre) and check every biome or area at night in the same pass as the day.
