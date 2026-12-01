# Light rigs by situation

Each rig lists sources and placement, ratios (stops), colour temperature, metering targets, and how to build it per
profile (light / showcase / video, `scenewright-director` `references/profiles.md`). Numbers are starting points; adjust by
moving or resizing lights or by exposure compensation, not by tuning each light "until it looks nice"
(`units-exposure.md` §1).

Contents
1. Product and food photography
2. Three-point: characters, portraits, display objects
3. Interior by day
4. Outdoor by time of day
5. Night with practical lights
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
