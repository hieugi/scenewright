# Light rigs by situation

Read this when: you place lights: product and food, three-point, interior day, outdoor by hour, night, a night city without real lights, the standard lookdev rigs.

Each rig lists sources and placement, ratios (stops), colour temperature, metering targets, and how to build it per
profile (light / showcase / video, `scenewright-director` `references/profiles.md`). Numbers are starting points; adjust by
moving or resizing lights or by exposure compensation, not by tuning each light "until it looks nice"
(`units-exposure.md` §1).

Contents
1. Product and food photography
2. Three-point: characters, portraits, display objects
3. Interior by day
4. Outdoor by time of day
5. Night with practical lights (5b. a night city at scale without real lights)
6. Standard rigs for viewing materials
7. Special environments: underwater, dense fog, space

---

## 1. Product and food photography

Advertising imagery is something viewers know by eye, so every deviation shows; the pizza-studio demo was marked
down for "lighting not good, shadows not good".

**Sources:**
- **Key:** a large softbox (0.6–1.2 m), placed **close**, behind and to the side about 30–45° off the camera axis, 30–60°
  above the subject. Closer and larger means softer shadows (`penumbraWidth`); typical distance is 1–2× the softbox
  diagonal. Back-side light brings out texture (bubbling cheese, crust), puts highlights on glossy surfaces and leaves
  the front slightly darker.
- **Fill:** a white or silver bounce opposite the key; weak, no shadow, so the dark side isn't black. Key:fill 1–2
  stops; food usually about 1.5.
- **Rim:** behind, lights the edges of crust, glasses and bottles, separating them from the background.
- **Background 1–2 stops below the product.** The product is the brightest, sharpest area of the frame.
- **Reflections match the visible lights:** glossy things (tomato, oil, porcelain, glass) must reflect the softbox's
  rectangle; that is the mark of a professional photo.
- **Give glossy objects and glass something to reflect:** a large white bounce, a narrow vertical strip light behind
  and to the side for a highlight along bottle and glass edges, black flags for dark edges that separate the form. Small
  lights give small, weak highlights. In Three.js just add panels to `envFromPanels` (affects reflections only, adds no
  shadow). Glass and liquid need back or rim light.
- Colour temperature: studio flash 5 500 K. For an appetising warm look, grade; don't switch lights to 3 000 K, or
  white plates and napkins turn orange.

**In Three.js:**
1. Key = shadow-casting `SpotLight` at the softbox centre, aimed at the product centre; intensity from the wanted
   illuminance at the product (500–3 000 lux): `cd = lux × d²`, then pre-expose. Tighten with `fitShadow`
   (`shadows.md` §4).
2. Env = `envFromPanels`: softbox panel (luminance `luminanceFromCandela(cd, area)`), bounce, rim, in a dark room. Then
   `patchEnvDiffuse(..., 0.2–0.4)` so light isn't counted twice.
3. Fill: a weak shadowless `PointLight` or `RectAreaLight` at the bounce, 1/3–1/2 of the key.
4. Visible softbox and bounce panels: bright `MeshBasicMaterial`, `userData.noShadow`.
5. `castAllShadows`, `bakeContactShadow` under the product group, `supportAO` for objects on the table.
6. Exposure and tone mapping **for presentation** (`units-exposure.md` §6, §8): expose for the subject (usually
   0.5–1.5 EV above incident), Neutral to keep product colour plus contrast after tone mapping, then meter the product
   region (p95 ≥ 0.75, p05 ≤ 0.15). Example: `example-product-studio.html` (default `?look=present`; `?look=eval` for
   evaluation).

| | Light | Showcase | Video |
|---|---|---|---|
| Key shadow | 2048, PCF `radius` 2–4; antialias at rest (no light jitter) | Bake the softbox's soft shadow onto table, floor, backdrop (`shadows.md` §7c); PCF on objects | Jitter the light, accumulate 128–256 samples per frame |
| Bounce | Env from panels + fake fill | + GTAO with a radius of a few cm | + path tracing if needed |

**Meter** (`?check=1`): product/background 1–2 stops; lit/dark side of the product 1–2 stops; clipped product area
≤ 2 %. In the helper test (clay studio, r170) a 60 % grey background 1.1 m behind the subject measured 1.4 stops below
the product.

## 2. Three-point: characters, portraits, display objects

- **Key:** 30–45° off the camera axis, 30–45° above eye level. The nose shadow falls diagonally onto the cheek
  ("Rembrandt" when far off-axis).
- **Fill:** opposite side, near the camera axis, lower than the key. Key:fill 1 stop (2:1, soft, commercial), 2 stops
  (4:1, some drama), 3 stops (8:1, low-key).
- **Rim (back):** behind, high, diagonal, as bright as the key or a little more, just touching hair and shoulders.
- Separate the figure from the background by brightness or colour (dark background ⇒ rim; bright background ⇒ figure a
  little darker than it).
- Moving characters can't use accumulation: soft shadows by PCF or PCSS (`shadows.md` §7). Contact AO at the feet via a
  shadow decal that follows the character.

## 3. Interior by day

**Sources:**
1. **Sun through the window:** `DirectionalLight` (`sunLight`), the window frame's shadow printed on the floor. Fit the
   frustum to the floor and wall area with sun patches.
2. **Sky through the opening:** a large area source at the window, shining in. `RectAreaLight` (luminance ≈
   `skyLux/π`, no shadow; the frame naturally bounds it) or a wide soft-shadowed spot. Cooler than the sun
   (7 000–9 000 K).
3. **Bounce:** the floor sun patch is the third source, lighting ceiling and walls. Use a "bounce light" at the patch
   (`indirect.md` §5), an env built from the room itself (`indirect.md` §4), or a lightmap (`indirect.md` §8).
4. Room lamps (if on) 2 700–3 000 K, far weaker than a daytime window.

**Ratios and exposure:**
- Outside the window is 4–6 stops above the room. Expose for mid-room: the window may clip, as in a real photo, but its
  frame stays readable.
- Floor sun patch 2–4 stops above mid-room.
- Corners far from the window no more than 3–4 stops below mid-room; pitch black means missing bounce.
- Warm sun, cool shade (lit by sky).
- The time of day must read from the image: sun elevation, length of the sun patch and its colour match the stated hour
  (`sky-sun.md` §6).

**Common faults:** light leaking at wall edges or corners assembled from planes (walls must be closed volumes that
overlap at corners, `shadows.md` §3); a room with only sun plus uniform ambient, so ceiling and corners are flat.

## 4. Outdoor by time of day

Detailed table in `sky-sun.md` §6. Build:
1. `sunDirection` + `sunLight(elevation)` → `DirectionalLight` (colour, pre-exposed intensity), shadow frustum around
   the camera (`shadows.md` §10).
2. Sky light: env from the sky (`sky-sun.md` §5) or a `HemisphereLight` from `skyLux`.
3. Exposure from the preset's EV; set a luma target and measure (`units-exposure.md` §7).
4. Distance fog coloured from the horizon (procedural `lighting-post.md` §1, `sky-sun.md` §4).

Golden hour is the "free" preset: long shadows model the forms, sun-facing verticals glow orange, shade goes blue. Noon
is the hard one: short shadows flatten the scene. It needs protruding forms (eaves, trees) to cast shadows, and AO.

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
  `units-exposure.md` §9). Only street-lamp bulbs get halos.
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

## 6. Standard rigs for viewing materials

`scenewright-materials` uses these three fixed rigs in its lookdev room so every material is seen under the same conditions.
They are not adjusted per material.

**Evaluation only, not for delivered images.** Incident exposure, Neutral with no grading and a dark background are
right for comparing materials fairly but make a showcase page dull and short of highlights; in the materials lookdev
tests that is why the skill's highlight p95 fell below the baseline in all four scenes. Delivered pages use
presentation lights (§1–5) and presentation exposure (`units-exposure.md` §6).

| Rig | Lights | Exposure | Purpose |
|---|---|---|---|
| **Studio** | Softbox 1 × 0.7 m, 1 500 lux at the subject, back-left 40°, 45° high, 5 500 K; bounce on the right 1.5 stops below; linear grey 0.18 background 1 m behind; env from the panels | EV from 1 500 lux | Rectangular highlights, gloss, surface detail |
| **Outdoor** | Sun at 45°, azimuth 30° (`sunLight(45)`); clear sky (`skyLux(45)`); grey 0.2 ground | EV from horizontal illuminance | Colour in sunlight, diffuse response, hard shadows |
| **Backlight** | Sun at 10° behind the subject, 20° off; sky and ground as above | EV for the subject's dark side | Translucency (leaves, wax, cheese, skin), Fresnel, rim light, glass and liquid |

All three use `NeutralToneMapping`, support `?clay=1` (clay to compare base brightness), and share camera angles.

## 7. Special environments: underwater, dense fog, space

These belong to `scenewright-procedural` because they are tied to raymarching and fog:
- Underwater (per-channel absorption, sun by depth, caustics, god rays, Snell's window): procedural `lighting-post.md`.
- Volumetric clouds, light shafts through clouds: procedural `gaps.md` §2, `raymarch.md`.
- Space (vacuum): no sky light, absolutely black shadows, only sunlight and bounce from a nearby planet. Expose for
  sunlit objects, so stars are barely visible.
