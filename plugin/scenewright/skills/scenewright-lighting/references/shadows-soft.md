# Shadows: soft, static and transparent

Read this when: soft shadows by source size (PCSS, accumulation, baked planar), static shadows rendered once, draggable lights, proxy casters, transparent objects and liquids.

Split from `shadows.md` (same section numbers; the other sections are there). §8 is derived from abyssal-garden (original author Noniv, MIT) and from the harbor FPS case study (`scenewright-procedural` `references/case-studies.md`).

Contents
7. Soft shadows by source size
8. Static shadows rendered once, draggable lights, proxies
9. Transparent objects and liquids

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
- Look of glass and liquid (Fresnel, refraction, colour by thickness): `scenewright-materials` `glass-liquid.md` (its `shadows.md` §6 says
  how a transparent object declares its shadow needs via `userData.shadowTint`, `shadowOpacity`, `caustic`).
