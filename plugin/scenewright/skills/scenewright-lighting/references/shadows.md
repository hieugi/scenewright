# Shadows

Read this when: any shadow work: casting, occluders, frustum fit, bias, contact and soft shadows, transparent objects, outdoor and stable cascades, sun through foliage, stylized shadows tinted by the world.

Helpers: `templates/lighting-rig.js` (`castAllShadows`, `fitShadow`, `supportAO`, `bakeContactShadow`, `Accumulator`,
`installPCSS`, `bakePlanarShadows`); math: `templates/light-units.js` (`penumbraWidth`, `shadowTexelSize`,
`fitDirectionalShadow`, `contactGap`); stylized terms: `templates/stylized-look.js` (`wrapDiffuse`, `leakIrradiance`,
`shadowRatios`, `WRAP_LEAK_GLSL`). §8 is derived from abyssal-garden (original author Noniv, MIT) and from the harbor FPS
case study (`scenewright-procedural` `references/case-studies.md`).

Contents
1. Shadow type by profile
2. Every solid object casts
3. Occluders are closed volumes
4. Fit the shadow frustum to the subject
5. Bias: fit the frustum first, bias second
6. Contact shadows and support AO
7. Soft shadows by source size (7b. PCSS, 7c. baked planar shadows)
8. Static shadows rendered once, draggable lights, proxies
9. Transparent objects and liquids
10. Large outdoor scenes
11. Sunlight through foliage: one shared opacity map
12. Checking shadows
13. Stylized shadows: tinted by the world, not black

---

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
| Soft shadow | PCF `radius` 2–4 (uniform blur). Long outdoor shadows: PCSS on the sun (small source) if fps allows | **Static scene: bake soft shadows onto flat receivers** (`bakePlanarShadows`, §7c); PCF on the objects themselves | Jitter the light and accumulate 128–256 samples per frame |
| Antialiasing | `Accumulator` with `lights: []`: sub-pixel camera jitter at rest only, **no light jitter** | As light | Per frame |
| Contact shadow | Bake once (`bakeContactShadow`) + `supportAO` | As light + GTAO | As showcase |
| Large outdoor | 1 frustum around the camera, snapped to texels | CSM 3–4 cascades; flat ground may be baked | CSM or one frustum per shot |
| Fill lights | No shadows | At most 2–4 shadowed lights | As needed |

**Not for interactive scenes** (both seen by viewers on an integrated-GPU laptop, §7, §7b):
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

## 7. Soft shadows by source size

Real shadows are **sharp at the foot and soften with distance**: `penumbraWidth(sourceSize, distToOccluder,
distToReceiver)`. A 1 m softbox 1.5 m away gives a 10 cm object a penumbra of about 7 cm at the tip, sharp at the foot.
Uniform blur everywhere (large PCF) looks fake; uniformly sharp shadows (a sun in a studio) read as CG.

| Method | Character | When |
|---|---|---|
| PCF `shadow.radius` (with `PCFShadowMap`) | Uniform blur, cheap | Small sources, or as the base for accumulation |
| PCSS (patched shadow chunk: blocker search, penumbra estimate, filter) | Distance-dependent, one frame | Dynamic scenes needing correct soft shadows; expensive, showcase |
| **Accumulation** (`Accumulator`) | Physically right for area sources, plus antialiasing | Static scenes or a resting camera: product shots, viewing scenes |

**Light-jitter accumulation** (each frame moves the light to a point on the source and averages) is only correct when
every frame is still: use it for the **video profile** and as the source for baking (§7c). In interactive scenes use
`Accumulator` with `lights: []`, antialiasing only.

**Camera motion is when viewers look hardest.** From the lighting clay tests:
- Accumulated shadows were called "flickering for a while before settling": the old helper showed the average of the
  first 2–3 samples immediately, and inertial camera controls fired "change" for many frames after release, resetting
  the accumulation repeatedly.
- The same run showed "visible shadow aliasing while moving": the renderer had antialiasing off, relying on
  accumulation, so nothing antialiased during motion.
- A hand-written per-pixel soft shadow with random noise **changing every frame** looked better at rest but "instantly
  broke into crumbling grain" while moving.

Rules:
1. While moving: draw **one stable image** with MSAA, light at its centre. No accumulation, no per-frame noise.
2. Accumulate only after resting for a while (about 250 ms after the last "change"), accumulate in the background, then
   **fade** from the motion image to the accumulated one (no faster than about 0.4 s). `Accumulator` does all three
   (`settleMs`, `showAfter`, `fadeMs`).
3. Noise used to sample per-pixel soft shadows must be **fixed in time** (Poisson disc rotated by a hash of position,
   not of frame), or come with temporal filtering (TAA).
4. A shadow that changes shape with the camera (goes into "one dark block" while orbiting, softens at rest) is a
   **logic error**. Interactive scenes don't jitter lights when accumulating; showcase bakes (§7c). If soft shadows
   must be distance-correct while the camera moves, use PCSS, small sources only (§7b). The grader's verdict:
   accumulation is "lighter, suits large scenes and game-like camera motion"; per-pixel soft shadows "give better
   light, suit tight scenes like a room".

### 7b. PCSS: per-pixel soft shadows, stable under camera motion

**Small sources only** (sun 0.5°, a small distant lamp). With a large nearby source (0.9 m softbox at 1.3 m, about
30°) the penumbra is many times the object and the blocker-distance estimate breaks at object edges; viewers saw "box
shadows a smeared mess, cylinder shadows almost gone", and three fixes only changed the kind of error (grain → rings →
smear). Bake large sources instead (§7c).

Helpers: `installPCSS`, `setPCSS`, `pcssAttachSeed`; example `templates/example-product-studio.html?shadow=pcss`.

```js
const pcss = R.installPCSS(THREE, { samples: 9, blocker: 9, maxUV: 0.1 }); // BEFORE the first render
const key = new THREE.DirectionalLight(color, U.preExpose(luxAtSubject, EV)); // PCSS is DirectionalLight only
key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
R.setPCSS(key, sourceAngle);           // sun 0.0093 rad; softbox: mean edge / distance
R.fitShadow(THREE, key, objectGroup, { farExtra }); // fitShadow updates the PCSS parameters
R.pcssAttachSeed(scene, pcss.seed);    // after applyClay, if used
const acc = new R.Accumulator(THREE, renderer, scene, camera, { lights: [], maxSamples: 16, showAfter: 2,
  onSample: (i) => { pcss.seed.value = i; }, onMotion: () => { pcss.seed.value = 0; } });
```

Method: search blockers around the point and take their mean depth zB; penumbra = (zR − zB) × source angle; filter at
that width. The result is sharp at contact and softer with distance (a 76 m shadow from a 6° sun fades toward its tail;
plain PCF stays uniformly sharp).

Traps hit while writing it and in viewer tests, valid for any per-pixel soft shadow:
1. **Don't use random noise to hide banding.** Per-pixel random rotation gives grain (worst near contact, where few
   samples hit the occluder). Fixed samples each compared within one texel draw a contour line as the edge slides past,
   i.e. **rings around the shadow** ("huge errors on the boxes, rings around the shadows"). The fix is a **tent filter
   per sample whose grid step equals the sample spacing**, so contributions blend smoothly from one sample to the next
   without noise.
2. **Grid steps are powers of 2, blending the two nearest levels** (like mipmaps). A step that varies continuously with
   each pixel's penumbra stretches the grid across space and produces **ripples** parallel to the edge while moving.
3. **Fight self-shadowing with an oriented receiver plane**, not a "worst case" offset by sample distance. Offsetting by
   |o| misses occluders right on the receiver and leaks light into the middle of the shadow under the object. Compare
   each sample with the receiver depth at that sample's position (depth gradient over UV, Isidoro 2006).
4. **Keep the self-shadow threshold small** (about 0.5 texel by slope). 1.5 texels missed the bottom of a sphere just
   above the table and left a **bright ring around the contact** ("the ball's foot still has a light ring").
5. **No `dFdx`/`dFdy` inside the shadow function.** It runs in divergent branches where derivatives are undefined.
   Compute gradients at the top of the lighting block, where control flow is still uniform, and pass them in (the
   helper patches this).

Cost per shadow-receiving pixel: blocker samples × 8 texture reads (2×2 tent at two levels), plus filter samples × 8
**only near occluders**; fully lit areas stop after the search. 9 + 9 is about 72–144 reads, several times PCF, so use
it for **one** key light and **measure fps on real hardware** (`example-product-studio.html?shadow=pcss&hud=1` against
the default). A first version (16 + 24 samples, 4 reads each) ran at about 25 fps on an integrated-GPU laptop. Light
profile: 9 + 9, or stay with accumulation if still under 30 fps.

Limits:
- `DirectionalLight` only. A softbox at product distance counts as a source of angle = mean edge / distance, intensity
  from lux at the subject.
- `SpotLight` and `PointLight` stay on PCF.
- Written for Three.js r170; `installPCSS` throws if the shader chunk differs.
- Each sample must be blurred enough to bridge the gap between neighbouring light positions, or the penumbra shows
  **banding**: 16 samples with `radius` 1 banded clearly, `radius` 4 was nearly smooth, 48 samples with `radius` 2 was
  smooth.
- `PCFSoftShadowMap` ignores `radius`; use `PCFShadowMap`.
- The sun has a size too (0.53°): `size ≈ 0.0093 × distance`. A 3 m pole has a penumbra of about 3 cm.
- **Long low-sun shadows must soften toward the tail.** A 6° sun and an 8 m building give a shadow of about 76 m; at the
  tail the penumbra is about 0.7 m (`penumbraWidth`) while it stays sharp at the wall. In the outdoor clay test fixed
  PCF (about 10 cm along the whole length) drew "the long shadow should fade but stays crisp all the way out".
  - Resting camera: `Accumulator` with the sun's `size`.
  - Moving camera: PCSS (softens with occluder distance).
  - Light profile without PCSS: raise PCF with shadow length for low-sun presets and let fog fade distant shadows
    (aerial perspective), so the tail isn't printed sharp to the horizon.

### 7c. Baked soft shadows on flat receivers (showcase, static scenes)

In a static scene shadows don't depend on the camera. Compute soft shadows **once** into textures on the large
receivers (table, floor, walls, backdrop) by the same accumulation (jitter the light over the source, average), but in
the plane's space. At runtime that surface reads the key light's shadow from the texture; objects keep the regular
shadow map. Nothing changes with the camera and runtime cost is near zero. Example:
`example-product-studio.html?shadow=bake` (`&dbg=bake` shows the baked texture).

```js
R.installShadowBake(THREE);                       // before the first render
// ... build the scene, applyClay, patches ...
await R.bakePlanarShadows(THREE, renderer, scene, camera, {
  light: key, size: [0.9, 0.6], samples: 128,     // size: source extent (m); sun ≈ 0.0093 × distance
  planes: [{ mesh: tableTop, origin: [-0.7, TOP, 0.4], u: [1, 0, 0], v: [0, 0, -1], size: [1.4, 0.8], res: [1024, 585] }],
  onProgress: (f) => {},                          // spreads over frames so the page doesn't freeze; pause scene drawing while baking
});
```

Pitfalls met while writing it:
- The renderer clears the target before each draw, leaving only the last sample: turn `autoClear` off while summing.
- Three.js writes **back faces** into the shadow map. A sphere's bottom sits a few mm above the table, so a light spot
  appears inside its shadow. Bake with both sides (`shadowSide = DoubleSide`). The runtime "light ring at the ball's
  foot" has the same root.
- A frustum fitted tightly to the objects doesn't reach the floor, so the table's shadow never lands there. Widen it
  for the bake (spot: `focus = 1`; directional: `bakeCamera`), then restore.
- Few samples turn the shadow tail of tall objects into a fan. The bake runs once, so use 128 samples, PCF 3 texels each.

Limits:
- **Flat** receivers only; hilly terrain is not covered.
- Objects or lights change ⇒ re-bake (time-of-day change: about 1–3 s, keep the old shadow meanwhile).
- The key light must be the first shadowed light of its type.
- Each receiver needs its own material.

## 8. Static shadows rendered once, draggable lights, proxies

- Lights that don't change: **render the shadow map once at load**: `renderer.shadowMap.autoUpdate = false`, then
  `renderer.shadowMap.needsUpdate = true` after building or when a light changes. The harbor FPS case study does exactly this.
  Abyssal bakes the sun shadow once (4096² on High, 2048² on Medium/Low, an orthographic matrix over the whole world).
- Moving objects (fish, characters) only **receive**; if one must cast, give it a separate light or shadow map
  re-rendered each frame for that object alone.
- Filter by importance (abyssal): 9 taps on large objects, 4 on medium, 1 for leaves, particles, fish. Soft shadows only
  pay off where the eye looks closely. At low quality small objects don't cast.
- **Draggable lights: don't re-render shadows every frame.** While dragging, update sparsely (every 3–4 frames, or with
  a temporarily smaller `shadow.mapSize`), then fully on release.
- **Many shadowed lights that move or flicker: refresh on a rota.** Spread the shadow maps over three frames: the sun
  every third frame (every frame while the ground itself moves, e.g. a board crumbling), the point light on frame 1,
  the spots on frames 0 and 2. Skip any light whose intensity is 0, and leave below-ground rock and grass out of the
  shadow pass. *Why:* in an isometric tower-defense case study ten shadow maps redrawn every frame were ~60 % of the
  frame; with the rota draw calls fell 326 → 190 and triangles 1.05 M → 0.41 M, picture unchanged (SSIM > 0.996).
  ```js
  let tick = 0;
  function scheduleShadows(sun, point, spots, busy) {        // call once per frame, before render
    tick = (tick + 1) % 3;
    const set = (l, on) => { l.shadow.autoUpdate = false; l.shadow.needsUpdate = on && l.intensity > 0; };
    set(sun, busy || tick === 0);
    set(point, tick === 1);
    spots.forEach((s, i) => set(s, tick === (i === 0 ? 0 : 2)));
  }
  ```
  A light that moves fast (a thrown torch) shows its shadow lagging by up to two frames; give such lights no shadow.
- **Heavy geometry** (a 300×200 displaced wall) casts via a **low-poly proxy**: `castShadow` on the coarse mesh, the
  detailed one only receives. *Why:* in the moss-brick/rusted-steel demo a 2048² shadow plus a wall of about 140 k
  triangles re-rendered every frame while rotating the light, and it stuttered.
- **Flat ground never casts.** Split terrain, paths, paving, decals and water beds into their own per-chunk meshes that
  receive shadows with `castShadow` off; only things that rise above the ground cast. *Why:* in demo 13 this roughly
  halved the shadow pass of a densely dressed level (boss view 422 k → 286 k triangles) with no visible change.

## 9. Transparent objects and liquids

Three.js shadow maps are binary: a transparent object casts either solid black or nothing. In the pizza-studio demo
the liquid in the bottle cast no shadow and viewers noticed at once.
- **Liquid and thick glass still cast**, but a lighter, tinted shadow with a focused bright spot (caustic) on the table.
- **Lighter shadow:** a `customDepthMaterial` with `alphaHash` (r154+) or dither by transparency. Each frame is
  speckled, but after PCF and accumulation (§7) it becomes a soft shadow of the right density.
- **Tint and caustic:** a multiply decal under the object along the light direction, in the liquid's colour, plus a
  small additive bright decal in the middle of the shadow, offset away from the light.
- Thin hollow glass (empty glass): very faint shadow, mostly the edges. You can turn off casting on the body and keep
  rim and base.
- Look of glass and liquid (Fresnel, refraction, colour by thickness): `scenewright-materials` `glass-liquid.md` (its §6 says
  how a transparent object declares its shadow needs via `userData.shadowTint`, `shadowOpacity`, `caustic`).

## 10. Large outdoor scenes

- **Shadows "swim" as the camera moves:** a frustum following the camera makes edges shimmer. Snap the frustum centre
  to the texel grid (move it in multiples of the texel size in light space) and keep its size fixed.
- **CSM** (cascaded shadow maps, `three/addons/csm/CSM.js`): 3–4 cascades, detailed near, coarse far. One extra shadow
  pass per cascade; suits showcase.
- Cheaper (light profile): one frustum around the camera (e.g. 60–100 m); beyond it no realtime shadow, use baked AO,
  terrain shadows baked for the sun, and fog (procedural `raymarch.md` §8, "long terrain shadows under a low sun").
- Dense vegetation: no shadow maps for grass or flowers (expensive, and they move). Darken by depth inside the canopy
  (procedural `vegetation.md` §3).
- Tall canopy with slanting sun and dappled light: use the shared opacity map in §11.

**Keeping cascades stable and cheap** (browser city game case study, ~5 cascades over several km on WebGL2):
- **Size cascades from a fixed maximum FOV** (e.g. ≥ 80° and ≥ 16:9), not the current one. A gameplay FOV kick (speed,
  dive) then never resizes a cascade, and resizing is what makes edges shimmer.
- **Snap** centres to texels (above) and also quantise light-space depth (a few metres) so the bias stays constant.
- **Stagger updates:** cascade i re-renders every 1, 2, 4, 8… frames, offset so at most one far cascade updates per frame;
  pad each stale cascade's radius by 6–15 % so the camera never outruns it. Re-render all on a camera cut.
- **Filter casters per cascade:** near cascades get everything; middle ones low-poly stand-ins; far ones only big casters
  (buildings, terrain). Cull large merged meshes per cascade with coarse per-cell boxes, not one box per mesh.
- **A small dedicated cascade for the hero** (e.g. 2048 over a ~1.5 m radius, hero only) gives crisp self and contact
  shadows that the city cascades can't.
- Blend between cascades with a world-anchored dither resolved by TAA; without TAA, a short linear blend.
*Why:* a cascade that tracks the live FOV or updates every frame is the usual cause of "swimming" shadows and of most
of the shadow cost; light profile: 1–2 cascades with staggering instead of 3–4 every frame.
- **Snap the shadow camera to texels in light space**, not in world axes: a world-axis step of 14/size against a texel of
  20/size let shadow edges crawl as the camera followed the hero (demo 09).

## 11. Sunlight through foliage: one shared opacity map

*Why:* from the realistic forest-flight test scene (broadleaf forest, early sun at 12°, light profile). The first two
rounds computed sunlight with several separate formulas: dappled spots from a gap function written separately in JS and
GLSL, leaves "translucent through several layers", ray sheets placed at the gaps, trunk shadows painted into an atlas.
The formulas disagreed, so sun came through closed canopy and light streaks cut across trunks where there was no gap.
Round 3 switched to one shared map and the viewer called it "much better: no more sun cutting across the trunks, and you
can see the sun lighting the canopy".

**Principle:** sunlight passes only through **real gaps** in the geometry being drawn. Everything that receives sun
reads **one** opacity map along the sun direction (opacity shadow map, Kim & Neumann 2001), generated from the very
meshes being drawn. No separately computed gap function, spots or rays.

**Building the map:**
- Project along the sun ray onto the ground: `g = p.xz − sun.xz / sun.y · p.y`. A half-float RGBA texture, e.g. 1024²
  over 160 m around the camera (texel about 16 cm), centre snapped to texels (§10).
- **Height slices:** each channel is one slice (e.g. 1, 8, 14, 20 m) accumulating the optical depth τ of everything
  **above** it, additive blending. Leaves contribute about `3 · alpha`, bark about 6 (solid). A point at height y
  interpolates between the two nearest slices.
- Draw with the scene's own meshes (near trees, mid trees, canopy ceiling), shadow-pass material without wind motion.
  Re-render only when the camera moves more than a few metres, on origin shifts, or when new tiles appear. In the test
  scene this pass cost 39–43 draw calls and 0.5–0.7 M triangles, not every frame.

**Reading the map:**
- Direct sun `T = exp(−τ)`. Blur the penumbra with a few samples (e.g. 4) over the sun's image ellipse, widening with
  occluder distance (`penumbraWidth`, §7).
- **Who reads it:** ground (sun spots), bark, leaves, shrubs, grass, loaded models, the subject and its wings, rays in
  fog (procedural `lighting-post.md` §6). Anything left out is lit inconsistently with the rest.
- **Leaf translucency** only where that leaf itself receives direct sun (Habel, Kusternig, Wimmer, EGSR 2007):
  transmission ≤ 10 %, yellow-green, only where about one layer thick; through two layers it is nearly gone. Drop
  "translucent through several canopy layers" entirely.
- **Fake normals** (from canopy volume) are for shading only; they never decide shadowing.

**Low sun: measure first, then choose how to open gaps.**
- At elevation h a sun ray travels `1 / sin h` times the vertical path through the canopy: about 4.8× at 12°. Closure
  along the sun direction is therefore far higher than looking straight up. In the test scene the canopy covered 86 % of
  the sky looking up, yet only **0.3 % of the ground was sunlit** on the map: random gaps never line up along a slanted
  ray about 100 m long.
- Measure the **sunlit-ground fraction on the map itself** in a few views before tuning. If too low, pick one and let
  the user decide when it affects the look:
  - open a **sun lane**: a narrow clear strip (a few metres) along the sun direction, since shadows only shift along it.
    Trees and canopy avoid the strip. The gap is real geometry, so the map sees it; spots, rays and lit leaves land in
    the right place by themselves;
  - raise the sun (15–20°): more spots, less early-morning character;
  - thin the canopy: loses the closed-forest feel.
- A closed forest under low sun is much darker inside: that is physically right. Tell the user up front rather than
  quietly adding fake sun.

**Curved objects smaller than a sun spot** (round trunks, branches): a physically correct spot printed on a curved
surface becomes a hard rectangular band the critic called a "sticker". Average transmission over an area the size of the
object and multiply by a soft leaf-shadow mottle instead of printing the spot.

**Checking by numbers:**
- Closed canopy (τ > 3): direct sun p95 ≤ 5 %. High values only at penumbra edges.
- The sunlit-ground fraction in the image must **match** the gap fraction read from the map (test scene: 16.8/16.4 %,
  1.3/1.4 %, 0.2/0.2 % across 5 views).
- Capture the map seen from the sun and a clay render (`?clay=1`): sun spots on the ground sit right under the gaps.

## 12. Checking shadows

Do every check on a **clay render** first (`verify.md`):
- Low close-up of the contact: no lit gap between object and shadow.
- Camera under the table and behind walls: no light leaking through.
- Shadow directions agree with light positions; softness fits the source size (sharp at the foot, softer away).
- No banding in penumbrae; shadows don't flicker while orbiting.

## 13. Stylized shadows: tinted by the world, not black

For stylized lines (painted anime backgrounds, toon, paper diorama, `scenewright-director` `references/styles.md`) a shadow that
multiplies the key to black reads as CG. Real miniatures and painted sets show shadows **lit by bounce from the world
around them**, so they carry the world's colour and are more saturated than the lit ground.

- **Wrap diffuse:** `front = clamp((N·L + wrap)/(1 + wrap))`, wrap 0.16–0.3 by day, ~0.4 at night (one global value).
  Soft terminator with no extra light.
- **Leak instead of zero:** `irradiance = front · key · mix(leak, 1, shadowLit)`. The leak is a colour per light preset:
  warm amber on warm ground by day (papercraft uses `#a0602c`), violet at dusk, navy at night; never grey. A leak that is
  too light looks "floaty, washed": pick it per preset and measure.
- **Back light for thin things** (paper, leaves, cloth, fur tips): `back = clamp((−N·L + 0.1)/1.1)`, × 0.3 warm by day,
  × 0.12 cool at night, gated by a second shadow test that ignores blockers within one sheet thickness.
- **Tinted AO:** contact darkening in the world's dark colour (a warm umber), not grey; grey AO reads as dirt
  (`indirect.md` §7). Lift the darkest tones slightly toward the same tint: `col += tint · 0.03 · (1 − smoothstep(0, 0.45, luma))`.
- **No specular, no env reflection** on paper-like and painted surfaces: diffuse only (`scenewright-materials` `families-paper.md`).
- **A frontal fill** from the camera side at ~0.3 of the key keeps camera-facing upright surfaces from going grey.
- **Targets** (`shadowRatios`, on the tone-mapped image): broad cast shadow 0.7–0.87 of the lit ground next to it,
  contact shadow 0.6–0.7, penumbra 25–30 % of the caster's height; darkest 20 % of pixels in the world's shadow hue.
  Add them to `__check().light` (`verify.md` §4) as `stylized: { broadRatio, contactRatio }`.
- **`?diag=key`:** render the key light only (no fill, no ambient) to see that every shadow exists and points the same
  way before the leak hides it.
- Cheap contact AO on the light profile: bake 10–14 % darkening into the bottom ~11 % of each upright piece instead of
  a screen-space AO pass.

Template: `WRAP_LEAK_GLSL` is a drop-in for a custom `RE_Direct` (Three.js `onBeforeCompile`); papertrails keeps the
shadow's lit fraction in a global and returns 1 from the shadow lookup so the stock multiply becomes a no-op (papertrails,
MIT, `src/render/materials.js` `RE_Direct_Paper`). Cost: same as Lambert; every profile.
On `MeshLambertMaterial` (r170) the direct term lives in two chunks: `lights_lambert_pars_fragment` (`RE_Direct_Lambert`)
and the directional-light line in `lights_fragment_begin`; patch both, and **`console.warn` when a `.replace()` finds
nothing** (naming this section), because a silent miss leaves stock black shadows and looks like a tuning problem
(demo 09). Check the chunk names on your three version.
*Why:* in papercraft's development the brief's cool fill gave "grey-blue CG shadows"; tinting the leak with the world's
shadow colour fixed it, and the shipped frames measure broad shadows at 0.7–0.87 of lit against 0.35–0.59 in the first
builds (papercraft `references/process.md` §2, MIT).
