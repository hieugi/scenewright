# Shadows

Read this when: any shadow work: casting, occluders, frustum fit, bias, contact and soft shadows, transparent objects, outdoor and stable cascades, sun through foliage, stylized shadows tinted by the world.

Helpers: `templates/lighting-rig.js` (`castAllShadows`, `fitShadow`, `supportAO`, `bakeContactShadow`, `Accumulator`,
`installPCSS`, `bakePlanarShadows`); math: `templates/light-units.js` (`penumbraWidth`, `shadowTexelSize`,
`fitDirectionalShadow`, `contactGap`); stylized terms: `templates/stylized-look.js` (`wrapDiffuse`, `leakIrradiance`,
`shadowRatios`, `WRAP_LEAK_GLSL`).

Contents (section numbers are stable; moved sections keep their numbers: §7–9 in `shadows-soft.md`; §10, §11, §13 in `shadows-outdoor.md`)
1. Shadow type by profile
2. Every solid object casts
3. Occluders are closed volumes
4. Fit the shadow frustum to the subject
5. Bias: fit the frustum first, bias second
6. Contact shadows and support AO
12. Checking shadows

Most lessons here come from the pizza-studio demo, where viewers said "the shadows don't stick to the objects on the
table", "the tomato-vine shadow goes through the table onto the floor" and "the wine has colour but casts no shadow",
plus the lighting clay tests.

## 1. Shadow type by profile

The **light** profile needs shadows that follow the lights correctly and soften on long throws; slight aliasing while
moving with antialiasing at rest is acceptable. **Showcase** wants maximum realism, and at minimum the shadows must be
**logical**: they don't change shape as the camera moves and match the object.

| | Light | Showcase | Video |
|---|---|---|---|
| Key light | 1 shadow map ≤ 2048, tightly fitted, re-rendered only when light or objects change | As light, 2048–4096 | Max |
| Soft shadow | PCF `radius` 2–4 (uniform blur). Long outdoor shadows: PCSS on the sun (small source) if fps allows | **Static scene: bake soft shadows onto flat receivers** (`bakePlanarShadows`, `shadows-soft.md` §7c); PCF on the objects themselves | Jitter the light and accumulate 128–256 samples per frame |
| Antialiasing | `Accumulator` with `lights: []`: sub-pixel camera jitter at rest only, **no light jitter** | As light | Per frame |
| Contact shadow | Bake once (`bakeContactShadow`) + `supportAO` | As light + GTAO | As showcase |
| Large outdoor | 1 frustum around the camera, snapped to texels | CSM 3–4 cascades; flat ground may be baked | CSM or one frustum per shot |
| Fill lights | No shadows | At most 2–4 shadowed lights | As needed |

**Not for interactive scenes** (both seen by viewers on an integrated-GPU laptop, `shadows-soft.md` §7, `shadows-soft.md` §7b):
- Jittering the light and accumulating every frame: the shadow changes shape while the camera moves ("goes dark into
  one block, then redraws a while later").
- PCSS with a large nearby source (softbox): "box shadows a smeared mess, cylinder shadows almost gone".

## 2. Every solid object casts

- Turn on `castShadow = receiveShadow = true` for **everything** (`castAllShadows`), then switch it off deliberately
  for very small objects or ones that never occlude. *Why:* opting in object by object forgets exactly the important
  one; in the pizza-studio demo the table top built by a helper cast no shadow, so light passed through it and the
  vine's shadow landed on the floor.
- **Switch off casting on visible light sources themselves**: softbox panels, lamp housings, bulbs placed at the light
  (`userData.noShadow`). Otherwise they block their own light and the scene goes dark.
- Meshes merged by material share one shadow flag; merge solids separately from decoration that needs no shadow.

## 3. Occluders are closed volumes

- A table top is a box with thickness, not a plane. Walls are volumes. Unavoidably thin surfaces (leaves, paper,
  cloth): `material.shadowSide = THREE.DoubleSide`.
- Objects with an inside (cut pizza, halved fruit) must close the cut face too, or light leaks out from inside.
- A one-sided surface casts according to the side the light sees; light hitting its back side gives no shadow.
- **Room shells seen from inside** (box walls, ceiling): thin light streaks along wall corners, skirting or ceiling
  edges mean you need `shadowSide = THREE.FrontSide` on the shell boxes. By default Three.js writes back faces into the
  shadow map (the inner face of a wall sits right at the corner), so light leaks through the joints. *Why:* in the
  interior clay test both the skill and baseline runs hit exactly this on the first pass and fixed it the same way.

## 4. Fit the shadow frustum to the subject

Shadow sharpness at an object's foot depends on **texel size**: `shadowTexelSize(frustumWidth, mapSize)`. Aim for a
texel under about 1/50 of the smallest object that needs a crisp shadow (a 4 cm sausage slice → texel ≤ 0.8 mm).

- **DirectionalLight:** an orthographic frustum fitted to the product group, not the whole room:
  `fitShadow(THREE, light, productGroup)`.
- **SpotLight:** the default shadow frustum covers **the whole cone**. Tighten with `light.shadow.focus`
  (shadow fov = 2·angle·focus) and near/far around the object; `fitShadow` does both. Aim the light axis at the object.
  *Why:* a 45° spot at 1.8 m had a 3.6 m frustum, 1.7 mm texels on a 2048 map, and a lit gap right under a sphere's
  foot. Tightening to 0.9 m (0.44 mm texels) removed the gap with nothing else changed.
- Need crisp product shadows and room shadows: two shadowed lights (a tight frustum on the product, a coarse one on the
  room), or a tight frustum plus AO and contact shadows elsewhere.

## 5. Bias: fit the frustum first, bias second

- Large bias detaches the shadow from the foot ("peter-panning"), exactly the "shadow doesn't stick" complaint. Too
  little bias gives acne.
- **Order:** fit the frustum (§4) → `normalBias` about 1–2 texels (0.0005 for 0.44 mm texels) → `bias` near 0
  (−0.0001). Raise bias only when acne shows, in small steps.
- Custom shaders: render terrain shadow passes with `cull: 'front'` plus depth bias (abyssal) to reduce acne without
  large bias.
- Check with a close-up of the contact (low camera, ≤ 10 cm from the foot) and with `contactGap` on a brightness strip
  leaving the foot (`verify.md`).

## 6. Contact shadows and support AO

The key light's shadow map is almost always too coarse where an object touches a surface. Add two layers:

1. **Contact shadow on the support:** a soft dark patch at the foot, darkest at the touch point, fading within a few
   cm. `bakeContactShadow` renders from under the support looking up, darkness by height above it, blurs, and applies
   it to a plane just above the support. Bake once for static scenes; re-bake when objects move. Alternatives: a blurred
   decal under each object, or AO baked into the table texture from the objects' footprints at load.
2. **AO on the object, from the support:** env and `HemisphereLight` **know nothing about occlusion**. The underside
   of an object on a table still receives light "from below" through the table, leaving a bright rim at the foot. The
   contact shadow cannot fix that because it only darkens the table. `supportAO(THREE, [productGroup], { planeY,
   radius })` reduces indirect light by height above the support and normal direction. Apply to objects resting on the
   support, not to the support itself.

Together these make the object "sit" on the table; without them it looks pasted onto a photo.

## 12. Checking shadows

Do every check on a **clay render** first (`verify.md`):
- Low close-up of the contact: no lit gap between object and shadow.
- Camera under the table and behind walls: no light leaking through.
- Shadow directions agree with light positions; softness fits the source size (sharp at the foot, softer away).
- No banding in penumbrae; shadows don't flicker while orbiting.
