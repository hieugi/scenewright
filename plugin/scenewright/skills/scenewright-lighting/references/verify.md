# Checking light: clay render, numbers, critic

Read this when: you check lighting: clay render, fixed angles, `__check().light`, leak checks, the critic checklist.

URL parameters, `window.__check()` and the capture / grading / A/B tools are the shared contract of `scenewright-director`
(`references/conventions.md`, `scripts/README.md`). This file covers only the lighting part: `?clay=1` and
`__check().light`.

Contents
1. Why check light on clay
2. `?clay=1`: what changes, what stays
3. Fixed capture angles
4. `?check=1`: numbers in `__check().light`
5. Light-leak checks
6. Critic checklist for clay images
7. One check round

---

## 1. Why check light on clay

VFX splits two teams: lookdev views materials under fixed standard lights; lighting views light on a **scene entirely in
grey clay**. With colour and texture gone only light, shadow and form remain, so lighting errors show at once: shadows
not touching feet, light through a table top, corners without bounce, floating objects.

*Why:* in the pizza-studio demo viewers said "lighting not good, shadows not good, materials OK" but nobody could
separate material faults from lighting faults. The vine shadow passing through the table is something one clay image
catches on the first pass.

## 2. `?clay=1`: what changes, what stays

`applyClay(THREE, scene)` (template):
- Every material becomes **one fixed neutral grey**: linear albedo 0.45 (≈ sRGB 0.70, #b3b3b3), roughness 0.7,
  metalness 0. Light enough to read the darks, not glossy so highlights don't hide form.
- **Keeps what belongs to shape and light:** normal map, bump, displacement, `aoMap`, `lightMap`, alpha cutouts (leaves,
  fences), emissive, side. Baked contact shadows are light, so they stay too (`userData.keepInClay`).
- **Drops what belongs to the surface:** colour, colour maps, roughness/metalness maps, transmission.
- Leaves alone: `MeshBasicMaterial` (sky, light panels, HUD), Points, Line.
- Transparent objects become translucent clay (opacity 0.35) so things behind stay visible.
- Custom `ShaderMaterial` is replaced too and loses vertex-shader motion. To keep it, set `userData.keepInClay` and add a
  `uniform uClay` to that shader yourself.
- Call `applyClay` **before** shader patches (`patchEnvDiffuse`, `supportAO`), since clay materials are new materials.

Hand-written scenes (WebGL2 / WebGPU, raymarched): add `uniform float uClay`; when on, `albedo = vec3(0.45)`, roughness
0.7, lights, shadows, AO and fog unchanged.

**A custom-shaded object among meshes** (raymarched, or a hand-written `ShaderMaterial`) computes its own light, so it
can drift from the scene's. In clay, measure a shaded patch of it next to a shaded mesh in the same frame at every stop
of the time or weather slider: within about 20 % and in the same order, or it is lit by terms the scene does not have
(`scenewright-procedural` `references/raymarch-sdf.md` §11).

**Strict grey, `?diag=gray`:** clay keeps coloured light, which is right for judging the light but hides form behind
hue. The strict view also sets every light, the sky and fog to their luminance (`dot(c, vec3(0.2126, 0.7152, 0.0722))`)
and **mutes large emissive and additive effects** (fire, plasma, bloom) to a dim grey, so silhouette, self-shadowing and
contact read on their own. Output must be exactly `R == G == B`; in this view only, write a magenta marker where the
colour is not finite (`!(abs(c.r) < 1e30)`, which also catches NaN), so one number catches both faults: `measure.mjs
frame.png --json -` must report **`nonGrayPx` 0** (pixels whose channels differ by more than 2 levels; `grayMax` is the
largest spread). A non-zero count is a light, material or post pass that kept colour, or a NaN. Prove the check once by
leaving one coloured light in: the count must rise. Adapted from glsl-studies (Gökay Aydoğan, MIT,
https://github.com/gokayfem/glsl-studies), `AGENTS.md` §2–3 (neutral grayscale mode, checked as strict `R == G == B`).

## 3. Fixed capture angles

Clay renders and every evaluation image use the **evaluation** exposure (incident, Neutral, no grading;
`units-exposure.md` §6), even when the delivered scene uses a presentation exposure, so numbers compare across rounds.

Preset them via `?view=` or `window.__setView` so every round shoots the same angles:
1. **Overview:** light layout, consistent shadow directions.
2. **Eye level with the main object:** light/dark ratio on it, highlights.
3. **Contact close-up:** low camera, ≤ 10 cm from the foot. Catches lit gaps and detached shadows.
4. **Leak angle:** under the table, behind walls, in room corners (§5).
5. **While the camera moves:** a frame sequence while orbiting and right after release (director `scripts/flicker.mjs`,
   `sheet.mjs`). Shadows must not flicker, grain or alias while moving, nor jump at rest (`shadows-soft.md` §7). This was the
   first thing graders noticed in the lighting clay tests; stills don't catch it.
6. **Switching presets while running, on a real GPU:** software rendering (SwiftShader) doesn't reveal NaN from undefined
   math (`pow` of a negative base, reversed `smoothstep` edges). In the outdoor clay test, opening directly with
   `?mode=` was fine but switching modes while running on an integrated-GPU laptop went black. Ask the user to try it,
   or have a NaN filter (`tonemapping-post.md` §9). Before that, count: `?diag=gray` in every mode and at each knob's
   extremes must read `nonGrayPx` 0 (§2), and ray-marched solids report their counters (`scenewright-procedural`
   `references/raymarch-sdf.md` §10).

Shoot colour and clay at the same angles: `shot.sh <url> <out> <seconds> --query=clay=1&check=1` (director `scripts/`).
Pages using module imports are captured over HTTP (`http://127.0.0.1:<port>/...`). `check.json` is written next to the
image.

## 4. `?check=1`: numbers in `__check().light`

Extends the director contract: `window.__check()` gains a `light` key:

```js
light: {
  regions:  { frame: {...}, product: {...}, background: {...}, ... }, // per region: n, mean, meanLin, p05, p95, clipHi, clipLo
  ratios:   { 'product/background': 1.71 },                          // stops, on linear luminance
  contacts: { contact: { gap: false, contactStops: -5.3, profile: [...] } },
  warnings: [ '...' ],
}
```

How to produce it (see `templates/example-product-studio.html`):
- `meterCanvas(renderer.domElement, regions, { pairs })`: call **right after** `renderer.render(...)` to screen, in the
  same task (no `preserveDrawingBuffer` needed). With `Accumulator`, meter after it has converged.
- Regions: `screenRect(THREE, object, camera)` for objects; normalised rectangles for background, corners, sun patches.
- `pairs: [['product', 'background', 1, 2]]`: warns if the product is not 1–2 stops above the background.
- `contactProbes(THREE, object, camera, canvas, { planeY })`: probe points walk along the support from the object's
  foot toward the camera, skipping points the object hides. Two outputs:
  - `contactStops`: how many stops darker the foot is than the far support; near 0 means no contact shadow;
  - `gap`: a lit band between object and shadow.

  Don't probe along the bottom of the screen-space bounding box: it sits below the real contact, so the strip falls
  inside the shadow and misses the gap.

  Known false alarms: an object in sun whose shadow falls away from the camera (the strip toward the camera sees only
  lit floor); a region entirely inside another object's shadow (a tree canopy). On a warning, look at the close-up
  before fixing.
- Targets per scenario: `tonemapping-post.md` §10.
- **Clay and colour measure differently:** product/background 1–2 stops is a target for the **colour image**. On clay
  every object has the same albedo, so the number is the pure light ratio and usually larger (studio: 1.7 stops in
  colour, 2.6 on clay, because the real background is lighter in colour than the product). On clay read mostly
  `contacts`, darks and leaks.
- Numbers are secondary. The contact close-up and the viewer's eye remain the main check, and **fps is measured only on
  real hardware** (a machine without a GPU renders in software).

## 5. Light-leak checks

Light passing through occluders (a thin or non-casting table top, walls with open corners) is hard to see from normal
angles:
- Add a camera **under the table** looking at its underside and the floor beneath the objects, and one **behind a wall**
  or in a room corner.
- Under the table must be at least 3 stops darker than the lit table top (`pairs: [['tabletop', 'under', 3]]`). An
  object-shaped bright patch on the floor under the table is that object's shadow going through the table (the
  pizza-studio vine).
- Usual causes: table top not casting; a one-sided plane as table top; shadow frustum not covering the table; occluder
  outside the shadow camera's near/far (`shadows.md` §2–4).

## 6. Critic checklist for clay images

Give the critic subagent **images only** (clay and colour at the same angle, plus references if any), no code. Ask it to
go item by item and rank faults by priority:
1. Do shadows touch every object's foot; does anything look like it floats?
2. Does light leak through the table, walls, corners?
3. Are shadow directions consistent with the lights; any stray shadow with no clear source?
4. Does shadow softness fit the source size: sharp at the foot, softer away?
5. Banding, acne or aliasing in shadows; while orbiting and right after stopping, do shadows flicker, grain, alias or
   jump (frame sequence)?
6. Corners, under the table, object undersides: pitch black (missing bounce) or oddly bright (env leaking, missing AO)?
7. Do highlights on glossy objects match the visible lights (rectangular softbox, framed window)?
8. Tonal hierarchy: is the main object the brightest, sharpest area; is the background darker; any large clipped areas?

## 7. One check round

1. Lighting done (before materials): shoot clay at the four angles of §3, read `check.json`.
2. Fix by `warnings` and close-ups; repeat until no warnings and the close-ups are clean.
3. Call the critic with the §6 checklist, at most 2 rounds (keeps the loop short, as in the director workflow).
4. Do materials (`scenewright-materials`), then shoot colour and clay again. Clay must be **unchanged** from before materials; if
   it changed, a material altered the lighting (e.g. shadows baked into colour).
5. Record final numbers in NOTES (section 5 of NOTES per the director contract).
