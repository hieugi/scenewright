---
name: scenewright-lighting
description: Lights 3D web scenes (Three.js, WebGL2, WebGPU) in real units: exposure and tone mapping, shadows, bounce light and AO, rigs for products, rooms and outdoor scenes, sun, sky and time of day, checked with clay renders and metering. Use whenever the user wants to place or fix lights, shadows, time of day or exposure, or says the scene looks dark and harsh, flat, dull, blown out, that shadows don't touch, light leaks, corners are black or night looks like day. Materials are scenewright-materials; geometry, fog and water are scenewright-procedural.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Three.js / WebGL2 / WebGPU in a modern browser; templates tested with Node 20+.
metadata:
  suite: "scenewright"
  version: "0.44.0"
---

# scenewright-lighting: light for web scenes

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

A sub-skill of the `scenewright` set. For a **whole scene**, start from `scenewright-director`: it picks the profile (light / showcase /
video), writes `SCENE-BRIEF.md` and hands lighting to this skill in the order layout → **lighting (checked on clay)** →
materials → detail. Read `SCENE-BRIEF.md` first if it exists; its profile decides the technique (decision table below).

Boundaries:
- What a surface looks like → `scenewright-materials`.
- Geometry, raymarched fog, caustics, god rays, water, clouds → `scenewright-procedural` (`lighting-post.md`, `gaps.md`,
  `raymarch.md`).
- Making a loaded model match the scene's light → `scenewright-models` (`integrate.md`), using this skill's lights and env.

## Five core principles

1. **Light before materials, checked on clay** (`?clay=1`: the whole scene in grey clay).
   *Why:* in the pizza-studio demo viewers said "lighting not good, shadows not good, materials OK", and lighting
   faults couldn't be told apart from material faults. A vine shadow falling through the table onto the floor is
   something one clay image catches immediately.
2. **Set lights in real units, then pick one exposure for the whole scene.** Sun in lux, softbox in candela, sky in lux;
   one EV like a camera; artistic changes by ±EV and by moving and resizing lights, never by nudging each light.
   *Why:* the eye reads a scene through ratios: indoors is 4–6 stops below the window, shade under noon sun about 2.5
   stops below sun. Hand-tuned lights get the ratios wrong; in the sky-flight time-of-day variants the night preset
   came out with mean luma 0.42, as bright as noon.
3. **Sources have size, and visible sources must reflect.** Shadows are sharp at the foot and soften with distance by
   source size; glossy objects reflect the actual softbox or window in the scene.
   *Why:* uniformly sharp or blurred shadows look fake; a softbox-shaped highlight marks a professional photo.
4. **There is always bounce, and cheap bounce always comes with occlusion.** Env, hemisphere and light probes know
   nothing about occlusion: add AO, contact shadows, support AO.
   *Why:* indoors most light is bounce, so without it corners go black; conversely, in the helper test the env lit
   objects through the table from below, which a contact shadow (it only darkens the table) couldn't fix.
5. **Measure before calling a critic.** `?check=1` → `__check().light`: brightness per region, stop ratios between
   subject and background, contact shadows, clipping.
   *Why:* numbers catch errors on the first pass; they told a grounded shadow (foot 3.6 stops darker than the support)
   from a detached one. Eyes and critics are for what numbers can't measure.

## Workflow

**Step 0: read the brief, pick a lighting scenario.** Profile from `SCENE-BRIEF.md`; if none, default to **light**
(integrated-GPU laptop, ≥ 30 fps at 1080p) and say so. Write the profile's lighting budget into NOTES before building
and check it against `renderer.info` before delivery. Light profile: one sun shadow ≤ 2048, 1–2 shadowed secondary
lights, MSAA or bloom only when needed, terrain mesh density by on-screen size (`scenewright-director` `references/profiles.md`).
Pick a rig in `references/rigs.md` and write down the
**metering targets** (`tonemapping-post.md` §10).

**Step 1: choose the technical path** by rendering style and profile (decision table). Three.js mesh scenes use the
helpers in `templates/`. Hand-written raymarched scenes keep the principles, implement them in the shader, and also
read procedural `lighting-post.md`, `raymarch.md`.

**Step 2: build sources in real units** (`units-exposure.md`, `rigs.md`, `sky-sun.md`): illuminance, intensity, colour
temperature; choose the EV and **pre-expose** every source. Choose tone mapping now.

**Step 3: shadows** (`shadows.md`):
- every solid object casts (`castAllShadows`), except the light sources themselves;
- occluders are closed volumes;
- tight shadow frustum (`fitShadow`), small bias;
- contact shadow (`bakeContactShadow`) and support AO (`supportAO`);
- softness from source size (`Accumulator` for static scenes).

**Step 4: bounce and AO** (`indirect.md`): env built in code, fake bounce lights, AO; level by profile.

**Step 5: env and reflections match the lights** (`envFromPanels`, `sky-sun.md` §5). If the env contains a source the
direct light already covers, `patchEnvDiffuse`.

**Step 6: exposure, tone mapping, post** (`units-exposure.md` §6–7, `tonemapping-post.md` §8–9). Choose by purpose: **evaluation** images (clay,
lookdev) use incident exposure, Neutral, no grading; **presentation** images expose for the subject (usually
0.5–1.5 EV brighter), add contrast after tone mapping, and meter the subject's highlights and darks. One exposure and
one metering target per preset (hour, weather).

**Step 7: check on clay** (`verify.md`): `?clay=1` at four fixed angles (overview, eye level, contact close-up, leak
angle); `?check=1` and read `warnings`; the critic sees images only, with the checklist; after `scenewright-materials`, shoot clay
again: it must be **unchanged**.

**Step 8: precompute for static scenes:** render shadow maps once (`autoUpdate = false`), accumulate while the camera
rests, bake contact shadows and AO at load. Draggable lights update shadows sparsely while dragging.

Record in NOTES (director contract): chosen EV and tone mapping, the sources (lux/cd/K), final numbers, known limits.

## Decision table

| Situation | Light | Showcase | Read |
|---|---|---|---|
| Product, food, display object on a table | Shadowed spot with fitted frustum, PCF + env from softbox panels + `patchEnvDiffuse` + baked contact shadow + `supportAO`; antialias at rest | Bake the softbox's soft shadow onto table, floor, backdrop (`bakePlanarShadows`), light GTAO | `rigs.md` §1, `shadows.md` §1, §7c |
| Character, portrait (moving) | Three-point, PCF, foot shadow decal | PCSS, stronger rim | `rigs.md` §2 |
| Interior by day | Sun + sky through the window + fake bounce lights + env built from the room + baked AO | Bake sun shadows onto floor and walls (`bakePlanarShadows`), GTAO | `rigs.md` §3, `indirect.md` |
| Outdoor, changing time of day | `sunLight` + `skyLux`, env from the sky (rebuilt sparsely), one camera-following frustum, exposure per preset | PCSS for the sun (long golden-hour shadows soften), flat ground may be baked, CSM 3–4 cascades, LUT atmosphere | `sky-sun.md`, `units-exposure.md` §7, `shadows-soft.md` §7b |
| Night with practicals | ≤ 4–8 dynamic lights, 1–2 shadowed, baked light pools for the rest | 2–4 shadowed lights, fog around lamps | `rigs-night.md` §5 |
| Sunlit forest canopy, dappled light | One shared opacity map read by everything that receives sun | Same, more slices | `shadows-outdoor.md` §11 |
| Raymarched scene (clouds, terrain, underwater) | Shadows and AO baked into a volume or texture, analytic fog | Cloud self-shadowing, god rays | `indirect.md` §6, procedural `lighting-post.md`, `raymarch.md` |
| Material lookdev room (`scenewright-materials`) | Three fixed standard rigs | Same | `rigs.md` §6 |
| Stylized (painted, toon, paper diorama, toy town) | Wrap + leak shadows tinted by the world, tinted AO, no specular, tilt-shift with 14 taps | Same, tilt-shift 24–36 taps | `shadows-outdoor.md` §13, procedural `stylized-post.md` §10–11 |
| Night city, many lamps and windows | Ambient-term street fill, window hash, night-only meshes, hero ambient from nearby lamps, ≤ 4–8 real lights | Clustered lights near the camera, shadowed spots in an atlas | `rigs-night.md` §5b |
| Video profile (frame export) | Accumulate 128–256 samples per frame, path tracing for static scenes | — | `shadows-soft.md` §7, `indirect.md` §8 |

## Common traps

- **Shadows detached from the foot, or passing through objects** (pizza-studio demo): cast by default on every
  solid, closed occluders, fit the frustum before touching bias, add contact shadows (`shadows.md` §2–6).
- **A SpotLight's shadow frustum covers the whole cone:** small objects get open, blurry shadows at the foot. Tighten
  with `shadow.focus` (`fitShadow`); in the helper test texels went from 1.7 mm to 0.44 mm and the lit gap vanished.
- **Env and hemisphere shine through objects:** undersides of objects on a table light up, under the table is as bright
  as open areas. Needs AO or `supportAO` (`indirect.md` §1).
- **Light counted twice** (env holds the softbox panel the spot already covers) washes out shadows: `patchEnvDiffuse`.
  **Visible panels and lamp housings that cast** block their own light: `userData.noShadow`.
- **Shadows change shape while the camera moves** ("goes dark into one block, then redraws later"): interactive scenes
  don't jitter lights when accumulating (`lights: []`); showcase bakes (`shadows.md` §1, §7c). PCSS is for small
  sources only; with a nearby softbox it gave "box shadows a smeared mess".
- **Shadows flicker, grain or alias while the camera moves** (lighting clay tests): while moving draw one stable MSAA
  image; accumulate only at rest, then fade in; sampling noise is tied to surface position, not frame. `Accumulator`
  handles this; wire `controls` 'change' → `acc.motion()`. For soft shadows during motion use PCSS (`shadows-soft.md`
  §7–7b).
- **Hand-written per-pixel soft shadows:** no noise (grain), no fixed samples compared within one texel (rings). Each
  sample is a tent filter whose grid step equals the sample spacing, steps in powers of 2 (no ripples). Prevent
  self-shadowing with an oriented receiver plane and a small threshold (a wide one leaves a bright ring at the foot).
  No `dFdx` in the shadow function (`shadows-soft.md` §7b).
- **Sun through a closed canopy, light streaks across trunks** (realistic forest-flight test scene): each element
  computed sun with its own formula. Everything that receives sun (ground, trunks, leaves, grass, subject, rays in fog)
  reads **one** opacity map along the sun direction built from the geometry itself; leaves transmit only where that leaf
  is sunlit. Under a low sun, measure the sunlit-ground fraction before opening gaps (`shadows-outdoor.md` §11).
- **Time of day doesn't read** (interior clay test: "morning sun" looked like noon or like sunset): a correct sun
  elevation isn't enough; make the cues clear (shadow length, sun colour, sky brightness), avoid ACES for daytime unless
  you want the yellow shift, show the hour on the HUD (`sky-sun.md` §6).
- **Light leaking along wall corners and skirting** in room shells: `shadowSide = FrontSide` on the shell boxes
  (`shadows.md` §3).
- **Banding in accumulated soft shadows:** raise `shadow.radius` (with `PCFShadowMap`, which honours it) or the
  sample count (`shadows-soft.md` §7).
- **`RectAreaLight` casts no shadow:** use it for broad emitters; take shadows from a spot or directional light.
- **Light units changed across Three.js versions** (physical lights since r155, legacy removed in r165). "Familiar"
  intensities (1–3) from old examples are off by hundreds. Check with `diffuseLuminance` and metering
  (`units-exposure.md` §4).
- **Whole screen black after a preset change on a real GPU** (outdoor clay test): one NaN pixel from `pow` of a negative
  base or a reversed `smoothstep`, smeared by bloom. Software rendering doesn't show it. Clamp math inputs, filter NaN
  before bloom (`tonemapping-post.md` §9).
- **Prettier but heavier than the baseline** (outdoor clay test): the skill's run used 4096² shadows, gentle hills of
  157 k triangles, MSAA 4× on HDR plus bloom, and nine night lights all casting. Every "correct" technique added must fit
  the profile budget; check at step 0 and before delivery.
- **Long golden-hour shadows sharp to the distance:** soften with occluder distance (`shadows-soft.md` §7).
- **Dull presentation images without highlights** (materials lookdev tests: highlight p95 0.36–0.55 against 0.41–0.84
  for the baseline in all four scenes): evaluation exposure and lights were shipped as the final image. Expose
  presentation images for the subject, add a bounce and strip lights for glossy objects, add contrast after tone
  mapping, meter p95 ≥ 0.75 (`units-exposure.md` §6, §8, §10; `rigs.md` §1, §6).
- **Broad bright areas bloom** (night windows with "too much halo"): the bloom threshold must sit above the exposed
  luminance of every broad bright area; only bulbs get halos.
- **Dark preset using a bright preset's exposure:** night looks like tinted day. One EV and one luma target per preset
  (`units-exposure.md` §7).
- **An untuned physical sky loses to a hand-tuned one** (sky-flight demo). Start with a tuned gradient, magnitude
  from physics (`sky-sun.md` §3).
- **Tonemap or grading crushes the tonal range:** "flat like a cartoon". Keep real darks (procedural `raymarch.md` §8).
- **Changing tone mapping between rounds** shifts everything approved; **auto exposure** in a viewing scene makes the
  image "breathe". Choose tone mapping at step 2, lock EV (`units-exposure.md` §6, §8).
- **Shadows "swim"** with a camera-following frustum: snap its centre to the texel grid (`shadows-outdoor.md` §10). With cascades, size
  them from a fixed maximum FOV so a speed FOV kick doesn't resize them, and stagger their updates (`shadows-outdoor.md` §10).
- **Grey or black CG shadows in a stylized scene:** multiply-to-black shadows and grey AO read as CG next to painted or
  paper surfaces. Fade the key toward a leak colour of the world; target broad shadow 0.7–0.87 of lit (`shadows-outdoor.md` §13).
- **A background that must match a design colour drifts** after tone mapping and grading: solve it backwards per preset
  (`inverseTone`, `tonemapping-post.md` §11).
- **Re-rendering shadow maps every frame** for a static scene or while dragging a light over heavy geometry stutters.
  Render once, update sparsely while dragging, cast from a low-poly proxy (`shadows-soft.md` §8).

## Templates

| File | Contents |
|---|---|
| `templates/light-units.js` | Pure math, tested (`tests/light-units.test.mjs`): colour spaces, kelvin, lux/EV100/exposure, pre-exposure, `stopsToTarget`, `gradeCurve`, candela/lumen/lux, sun and sky by elevation, penumbra, shadow fit, region stats, foot-gap detection, Halton |
| `templates/lighting-rig.js` | Three.js helpers (take `THREE` as a parameter; written for r170): `castAllShadows`, `applyClay`, `fitShadow`, `envFromPanels`, `patchEnvDiffuse`, `supportAO`, `Accumulator` (with `grade`), `bakeContactShadow`, `installShadowBake`, `bakePlanarShadows`, `installPCSS`, `setPCSS`, `pcssAttachSeed`, `GRADE_SHADER`, `NAN_GUARD_SHADER`, `meterCanvas` (with per-region `targets`), `screenRect`, `contactProbes` |
| `templates/stylized-look.js` | Pure math + GLSL, tested (`tests/stylized-look.test.mjs`): `wrapDiffuse`, `leakIrradiance`, `backLight`, `shadowRatios`, `acesFit`, `inverseTone`, `tiltShiftCoC`, `tiltDepthScale`, `periodicBox`, `subpixelFade`, `histogramExposure`; `WRAP_LEAK_GLSL`, `TILT_SHIFT_COC_GLSL`, `PERIODIC_BOX_GLSL`, `IGN_GLSL` |
| `templates/example-product-studio.html` | Every helper wired into a product studio in real units: `?shadow=pcf\|bake\|pcss`, `?clay=1`, `?check=1`, `?hud=1`, `?look=present\|eval`, `?view=`; open over HTTP |

Single HTML file: paste `light-units.js` and `lighting-rig.js` into one `<script type="module">` and drop the import
lines. The helpers went through a human-graded A/B round (the three clay cases in `evals/`).

## References

| File | Read when |
|---|---|
| `references/units-exposure.md` | Setting intensities: why real units, reference numbers, EV100, Three.js light units, pre-exposure, exposure by purpose (evaluation vs presentation) and per preset |
| `references/tonemapping-post.md` | Tone mapping, the post chain, metering targets per scenario, exact on-screen colours (§8–11) |
| `references/rigs.md` | Placing lights: product and food, three-point, interior day, outdoor by hour, standard lookdev rigs (§6), special environments |
| `references/rigs-night.md` | Night with practical lights, a night city without real lights (§5) |
| `references/shadows.md` | Shadow basics: type by profile, every solid casts, closed occluders, frustum fit, bias, contact shadows and support AO, checking shadows |
| `references/shadows-soft.md` | Soft shadows by source size (accumulation, PCSS, baked planar), static shadows rendered once, draggable lights, transparent objects (§7–9) |
| `references/shadows-outdoor.md` | Large outdoor scenes and stable cascades, sun through foliage, stylized shadows tinted by the world (§10–11, §13) |
| `references/indirect.md` | Dark corners, flat shade: hemisphere, env built in code, fake bounce lights, sky-light volume, AO, lightmaps |
| `references/sky-sun.md` | Sun and sky as sources, hand-tuned sky, atmosphere, env from sky, time of day, night; a game day/night cycle whose shadows never graze (§6) |
| `references/verify.md` | Checking: clay render, fixed angles, `__check().light`, leak checks, critic checklist |

## Licence

- Parts derived from abyssal-garden (post chain, sky-light volume, static shadows) are MIT, original author Noniv;
  attribution is at the top of each file and the license text is in the repo's `THIRD_PARTY_NOTICES.md`.
- papertrails and papercraft (© 2026 Shikhar, MIT): the wrap/leak/back-light terms, tilt-shift CoC and inverse tone in
  `templates/stylized-look.js` and `shadows-outdoor.md` §13 follow them; credited in place, licence text in
  `THIRD_PARTY_NOTICES.md`.
- glsl-studies (© 2026 Gökay Aydoğan, MIT): the strict grayscale clay check in `verify.md` §2 follows its QA contract;
  credited in place, licence text in `THIRD_PARTY_NOTICES.md`.
- Code in `templates/` was written new for this project and may be used freely. Common techniques cite their sources
  (Lagarde & de Rousiers 2014, Hillaire 2020, Kasten & Young 1989, Reinhard 2002).
