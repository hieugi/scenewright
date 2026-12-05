# Fog, water, light shafts, render targets, stylized post

Read this when: you add ray-marched fog, sun by depth, caustics, god rays, water, a tilt-shift lens, cut-edge or depth outlines, or render targets.

Lights, shadows, bounce, exposure, tone mapping and post live in **`scenewright-lighting`**. This file keeps what belongs to
raymarching and participating media, plus stylized post passes (tilt-shift, edges, toon water, §10–12). Source: abyssal-garden (`shaders.js`: S_G, S_B, W_WATER, W_SURF, W_RAYS, W_RBLUR,
W_POST; `world.js`: volume bakes); quoted code is abyssal-garden's (author Noniv, MIT license).

Contents
1. Fog / absorbing medium: analytic integral
2. Sun by depth, sky light, side light
3. Caustics and animated water texture
4. (moved) Static shadow baked once → `scenewright-lighting` `references/shadows.md` §8
5. (moved) Sky-light + openness volume → `scenewright-lighting` `references/indirect.md` §6
6. Half-resolution god rays
7. Water surface seen from below; background at infinity
8. (moved) Post chain → `scenewright-lighting` `references/units-exposure.md` §9
9. Render targets, anti-aliasing, reverse depth
10. Tilt-shift: the miniature / diorama lens
11. Edges for stylized looks: cut edge, depth-silhouette line
12. Stylized water that is cheap (toon, paper, painted)
13. Hand-written post filters: downsample, blur, split-tone, fringes; recipes for screen looks

§10–12 come from papertrails (`src/render/post.js`, `water.js`) and papercraft (`references/look.md` §3, §6, §9),
© 2026 Shikhar, MIT; quoted constants are theirs.

---

## 1. Fog: analytic integral

Extinction `σ` per channel (red dies fastest, so distance turns blue), light falling with depth as `exp(k*y)` (y < 0 below).
In-scatter over distance `d` has a **closed form**, no raymarch:

```wgsl
fn fogIn(ro: vec3f, rd: vec3f, d: f32, sun: vec3f) -> vec3f {
  let a = SIG - KD * rd.y;                 // extinction along the ray + depth change along the ray
  let I = (1. - exp(-a * d)) / a;          // closed-form integral
  let mu = max(dot(rd, sun), 0.);
  return WCOL * SIG * exp(KD * ro.y) * I * (1.22 + .3 * mu*mu*mu*mu);  // + phase lobe toward the sun
}
fn fog(c: vec3f, wp: vec3f) -> vec3f {
  let v = wp - cam; let d = length(v);
  return c * exp(-SIG * d) + fogIn(cam, v / d, d, sun);
}
```

abyssal constants: `SIG = (.058, .0235, .0195)`, `KD = (.056, .0245, .017)`, `WCOL = (.16, .58, .90)`.

These constants set the medium's character (murky or clear water, smoke, mountain haze). For air see Rayleigh/Mie in
`scenewright-lighting` `references/sky-sun.md` §4: same form, σ hundreds of times smaller, biased to blue.
- Multiply in-scatter by **sky light from the volume** at a point on the ray, so fog darkens in caves.
- Fade objects out before max draw distance (`ss(230, 185, d)`) so **the end of the world never shows**.
- Air fog in realistic scenes: **clear near the camera** (fog from 1–2 m makes the foreground murky), and **clamp the
  sun-side lobe in open areas** (Mie g ≈ 0.8 + unoccluded sun blows a meadow to white). *Why:* the critic flagged both in
  the realistic forest-flight test scene.

## 2. Sun, sky light, side light

- **Sun at p:** `SUNC * exp(KD * y / sun.y)` (longer slanted path when the sun is low).
- **Sky light:** top/bottom colors by `n.y`, falling with depth, × volume sky light × AO.
- **Side light** (`side`): medium color on vertical faces × openness; without it cliffs go unnaturally black.
- **Leaf translucency:** `max(-n·L, 0)` + transmission lobe `pow(dot(-V, L), 3)`, warmer than albedo.
- **Fluorescence / faint glow:** add `alb * k * luminance(light)` for coral, magenta grass.

## 3. Caustics and animated water texture

Each frame renders a 512² HDR texture (5 mips):

```wgsl
fn caus(uv: vec2f, t: f32) -> f32 {      // tiling caustic pattern, 5 trig iterations
  let p = uv * 6.2831853; var i = p; var c = 0.;
  for (var n = 1; n <= 5; n++) {
    let tt = t * (1. - 3.5 / f32(n));
    i = p + vec2f(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    let s = sin(i.x + tt); let k = cos(i.y + tt);
    c += abs(s * k) / (1.25 * sqrt(s*s + k*k) + 1e-4);
  }
  c = 1.17 - pow(c / 5., 1.4);
  return pow(abs(c), 8.);
}
```
(A variant of the well-known Shadertoy caustic shader.)

- Channels `ba` hold water slope: 10 directional cosine waves, falling amplitude, alternating rotation.
- **Project along the sun:** `q = p.xz - sun.xz * (p.y / sun.y)`; three offset samples for R, G, B give **dispersion**; a
  second scale breaks repetition; blend to a constant at 35–100 m against flicker.
- Only on sun-facing surfaces, × shadow.
- The same projection gives **cloud shadows on the ground** in sky scenes.

## 4. Static shadow baked once

Moved to `scenewright-lighting` `references/shadows.md` §8.

## 5. Sky-light + openness volume (cheap GI/AO)

Moved to `scenewright-lighting` `references/indirect.md` §6. Shaders here still read that volume: fog multiplies by its sky light
(§1), god rays by its fog density (§6).

## 6. Half-resolution god rays

Full-screen pass at **½ × ½ resolution**:
1. Ray from camera to the depth point (capped at 120 m or the water surface).
2. **N steps** (34 High, 12 Low), jittered by **interleaved gradient noise** `fract(52.98*fract(dot(px, (.0671, .00584))))`.
3. Per step: shadow-map sun visibility × **large-scale caustic sample** (streaks) × volume fog density ×
   `exp(-σ*t + k*y/sun.y)`; phase `0.2 + 2*mu³`; linear distance in alpha.
4. **Depth-weighted 3×3 blur** (`w = 1/(0.03 + |Δz|/z)`), then 4-tap bilinear **depth-weighted** upsample, so jitter goes
   without bleeding across edges.

Works as is for shafts through cloud gaps, windows or a misty forest.

Shafts in forest fog (realistic forest-flight test scene):
- **Sun visibility from the same opacity map** as ground, leaves and subject (`scenewright-lighting` `references/shadows.md` §11),
  not separate shaft cards; shafts then land in the real gaps.
- **Fixed sample positions by distance** for every ray (e.g. 20 geometric steps ×3 → 70 m), cut at scene depth. Dividing
  [0, depth] evenly makes bright regions follow near objects, giving light columns hugging trunks.
- A ¼-res shaft image **must be upsampled depth-aware**, or trunk edges crossing a shaft are jagged.

## 7. Water surface from below; background at infinity

- **Water surface:** an 1800 m camera-following quad at `y = 0`, normal from 3 slope scales, flattening with distance.
  **Snell's window** `k = 1 - 1.769*(1 - cos²)`: inside, refracted sky (bright blue, sun disk `pow(sd, 500)`); outside,
  total internal reflection.
- **Background:** a near-zero-depth quad (reverse-Z) in fog color at 240 m, so empty regions look like distant water.

For a sea seen **from above**, invert the logic: Fresnel sky reflection + sun glint + deep-water color at steep angles.

## 8. Post chain

Moved to `scenewright-lighting` `references/units-exposure.md` §9. God rays (§6) are added to HDR before bloom.

## 9. Render targets and depth

- **Reverse-Z** (`depthCompare: 'greater'`, clear to 0, infinite far) against z-fighting over hundreds of meters;
  `depth32float`, color `rgba16float`; MSAA 4× on High, none on Low.
- Clamp shading to `[0, 40]` (`fin()`) so a NaN or huge value cannot spread through bloom.
- **Post passes that read depth** (shafts, fog, DOF) must run **before** any pass that clears depth, such as a subject
  drawn on top of the scene. *Why:* in the realistic forest-flight test scene the ladybug pass cleared depth before the
  shaft pass, so every pixel read as infinitely far and shafts painted checkered bright blocks over near trunks.

## 10. Tilt-shift: the miniature / diorama lens

A shallow, tilted band of focus is what makes a scene read as a **small model photographed up close**. It is the core of
the diorama, papercraft and "toy town" looks; any low-poly or toon scene seen from above gains from it.

**Framing first** (`camera.md`): a long lens (vertical FOV 24–32°) looking down 40–55°, no horizon in frame, ground past
every edge, large blurred pieces along the bottom edge. Without the framing the blur alone reads as a smeared game.

**Circle of confusion** (`scenewright-lighting` `templates/stylized-look.js` `tiltShiftCoC`, `TILT_SHIFT_COC_GLSL`):
- `c = mix(y − focusY, (z − zFocus)/zFocus · kD, 0.8)` with `kD = 1/(fovY · cot(pitch))` (`tiltDepthScale`): mostly
  depth (so close-ups still focus correctly), partly screen height (so the band stays a band).
- Zero inside a **focus band** (half-width ~0.15 of the frame; the part that looks crisp is ~36–45 % of the frame
  height), then a smooth ramp (~0.3) to **max blur 12–18 px at 1080p**, scaled with the frame's short side. The near
  side blurs ~1.6× sooner. **Never a step**: a hard switch draws a visible line.
- **Debug view** `?diag=coc`: near red, far green, sharp black. Check the band covers the subject in every pose.

**Gather pass** (half resolution, CoC in the prefilter's alpha, signed: negative = near):
- Golden-angle (Vogel) disc rotated per pixel by IGN; taps denser at the centre, weighted back by `r^(2/3)`.
- A tap counts only if **its own** blur reaches the centre (scatter-as-gather), and a tap behind the centre may not
  spread further than the centre's own blur: no halos of sharp objects onto the background.
- Weight bright taps up a little (`1 + k·min(luma, 6)`) so lit windows become bokeh discs.
- A 1/8-res **tile of max near CoC** lets foreground blur bleed over the sharp band; dilate only at a real foreground
  silhouette, or smooth ramps go blocky.
- Composite: sharp full-res layer mixed with the half-res blur by CoC; push the blur lookup away from sharp silhouettes;
  a slight unsharp mask inside the band gives the "bite" of a macro lens.

| | Light | Showcase | Video |
|---|---|---|---|
| Taps (`TILT_TAPS`) | 14, half res, no tile pass (or 1/8 tile only) | 24–36, half res + tile + fill | 40+, full res allowed |
| DPR | 1 | up to 2 | as rendered |

**In games, never blur the play area** (isometric tower-defense case study): start the far ramp beyond the board's
back edge and the near ramp only past the board's front edge, so every unit and pad stays sharp; keep the near blur
gentle. **Early-out:** a pixel whose own CoC is under the threshold checks 8 neighbours for a nearer blurred one and
returns unblurred if none, which skips the gather for most of a board seen from above.

*Why:* papertrails' low tier (DPR 1, 1024 shadow, no AO or bloom, 14 taps) keeps the look on integrated GPUs; its high
tier (36 taps, 4096 shadow, MSAA 4) is far over the light budget. Critics called a hard blur switch "a line across the
frame" and an unblurred bottom third "mush" in papercraft's rounds.
- **Without TAA the gather pattern must not change per frame:** a per-frame rotation of the sample disc (and of the output
  dither) made the blurred near and far bands boil; use a fixed per-pixel pattern and clamp bright samples (a few hot
  samples turned distant window bokeh into sparkles). Demo 09: still-camera day σ 0.0038 → 0.0003.

## 11. Edges for stylized looks: cut edge, depth-silhouette line

Black inverted-hull outlines suit cel shading (`scenewright-director` `references/styles.md`). Paper, toy and diorama looks need a
**cut edge** instead: the visible thickness of a real piece.

- **Printed into the surface, once per silhouette** (best; `scenewright-materials` `families-paper.md` §3): a thin dark-brown line
  at the silhouette (1.5–2.5 px) plus a pale highlight just inside it **only on edges facing the key**, both colours
  derived from the surface's own mean colour (light warm tone, dark warm brown, never black). Folds and joins get none.
- **Post depth-silhouette line** (when edges can't be printed): mark pixels that are the front side of a depth step,
  with the step threshold **relative to distance** (`zfar − z > 0.0035·z`, two tap rings for a 2–3 px band), fade it
  where the tilt-shift blur is above ~1.5 px, and **darken** toward a warm brown (multiply the pixel's own colour)
  rather than paint a pale band.
- **Never both.** A shader rim plus a pale post line plus pale side faces read as a "white sticker halo" round every
  piece; papertrails switched its post line from cream to a darker multiply for exactly that reason.
Cost: the post line is ~8 depth taps at full res; light profile OK, or skip it when edges are printed.

## 12. Stylized water that is cheap (toon, paper, painted)

For rivers, ponds and coasts in a stylized scene, water is **printed**, not simulated: one flat quad per tile with a
shader. Realistic water stays in §3, §7 and `scenewright-lighting`.

- **Shore mask in the alpha:** bake a blurred land/water mask into the ground texture's alpha, with 0.5 = the
  shoreline. One fetch then gives coverage, a pale rim at the waterline, a darker band just inside it and depth steps.
- **Flow without seams:** compute the flow direction analytically per tile from how the river enters and leaves
  (its sockets in a tiled world, `wfc.md`), project world motion onto it, and make the dash pattern repeat per tile and
  mirror-symmetric, so it continues across tile seams. Flow ~0.17 units/s; cross-fade two phases so dashes never shear.
- **Reflections of what stands at the bank** are the strongest "alive" cue: a planar mirror at **half resolution
  (≤ 1024 px wide), no MSAA**, rendered only when water is inside the frustum, clipped with an oblique near plane
  (no clip-plane shader variants), reusing last frame's shadow maps; ripple-distort and fade it with distance. Off on the
  light profile's lowest tier.
- Living detail: drifting dashes, a slow sparkle on the lit side only, ripples around anything that touches the water.

| | Light | Showcase |
|---|---|---|
| Shore mask, flow dashes, rim | Yes | Yes |
| Planar mirror | Off on low; half-res on med if fps allows | Half res, all big objects |

*Why:* papertrails' water (shore mask, socket flow, gated mirror) reads as alive and costs one fetch plus an optional
half-res pass; papercraft lists mirrored reflections at the bank as "the strongest alive cue" for water.
- **Ripple rings from footfalls:** one pooled instanced quad mesh (≈ 28 rings, each with an age attribute, ~1.1 s
  life), spawned by the footstep events and a slow ring while standing in water; one draw call. Draw them brighter than
  the grade expects (a first try at 0.8 white and 0.32 units was invisible after tone mapping and tilt-shift).
- **Draw the current as short pale ripple strokes moving along the flow**, sparse and staggered, never a line down the
  middle: a centre dash reads as a road marking (the user took a demo 09 river for a road). Run the strokes in the
  channel's flow frame, tile the pattern a whole number of times per tile so it survives seams whatever the neighbour's
  rotation, take the flow sign from a projection on a fixed world axis so a river flows one way, and fade strokes
  thinner than a pixel. Floating bits (leaves, snowflakes) follow the same `flowAt` field.
- **Reflections of what stands at the bank:** a half-res planar mirror on its own layer, enabled only when water is in
  range (here 6 tiles) and refreshed every other frame, sampled by the water print with a ripple wobble and masked to
  water pixels. Enable that layer on the lights too (three filters lights by the camera's layers), and check the mirror
  alone (`?diag=refl`) before tuning its strength: a correct but faint mirror looks like no mirror. Demo 09: +6–8 draw
  calls on average at a quarter of the pixels; the hero wading, ducks and reeds read in the water.
- **Rain that reads:** streaks as ribbons of a fixed screen width (~1.8 px) joining their two ends along the fall, drawn
  double-sided (the facing flips with the streak's screen direction), light blue-white at 0.5–0.85 opacity, enough of
  them (~700) to show in the sharp band; splashes from one shared instanced pool at a measured rate (~320 drops/s): rings
  on water (0.2–0.32 units, 0.8 s), small crowns on the ground. Place spawns with a real hash (`hash2`), not an integer
  multiply: consecutive drops landed on the same spot and 60 rings read as one (demo 09).
- **Petals vs leaves:** a cherry petal is a wide rounded tip with a small notch and a narrow claw, pale with a deeper pink
  base, tumbling on two axes so the paler back flashes; leaves keep a leaf outline. The user read rounded leaf-like
  cards as "leaves, not petals" (demo 09).

## 13. Hand-written post filters: downsample, blur, split-tone, fringes; recipes for screen looks

The order of the chain is `scenewright-lighting` `units-exposure.md` §9. This section is about writing the filters by hand
(WebGL2, WebGPU, a small `ShaderPass`) without the artefacts that make them look cheap.

- **Downsample with taps at source-texel centres.** A 2× downsample samples at ±¼ of a *destination* texel, which lands on
  the centres of the four source texels and with linear filtering averages exactly them. Taps one source texel apart skip
  texels and alias: moire on fine lines and shimmering stripes on thin glowing strokes.
- **Separable Gaussian with linear taps:** a 9-tap kernel needs only 5 fetches when pairs of taps are merged into one
  bilinear fetch at the weighted offset (`o = (o₁w₁ + o₂w₂)/(w₁ + w₂)`, weight `w₁ + w₂`). Blur horizontally, then
  vertically, at half or quarter resolution.
- **Blur premultiplied, then normalize.** A glow layer with transparent surroundings blurred as straight RGB pulls black
  into the edges (dark halos). Blur `rgb·a` and `a`, then divide `rgb/a` where needed. Apply contrast or `pow` *after* the
  blur, not before, or the soft edge turns into a band.
- **Split-tone by luminance:** tint shadows cool and highlights warm with weights from `smoothstep` on luminance; keep the
  mid-tones neutral so skin, paper and signage colours stay recognisable. Small amounts (a few percent) read as "graded";
  large amounts read as a filter.
- **Chromatic fringes grow with r²** from the screen centre: offset R outward and B inward by `k · r²`. A constant offset
  looks like a broken monitor, not a lens. Keep it off in UI areas and text.
- **Contrast around a pivot** in display space (after encoding): `c' = (c − p)·k + p` with p ≈ 0.3 keeps the darks from
  crushing as fast as a pivot at 0.5 would.
- Cost: each pass at half resolution is under 0.3 ms on an integrated GPU; the full-resolution passes (final composite)
  are what to count.
- **Low mist lit by the scene's lights, in post** (isometric tower-defense case study): reconstruct the world position
  from depth, add height-falloff mist modulated by drifting 2D noise, and light the mist with the same N point lights
  the scene uses (`L = ambient + Σ colour_i / (|p_i − P|² + 2)`, N = 12 as uniform arrays). Fires then tint the mist
  around them with no volumetric pass. In the same pass, reconstruct the normal from depth by taking, per axis, the
  neighbour with the **smaller** depth step (no halo at silhouettes) and add a 10-tap golden-angle AO rotated by a
  4×4 Bayer value; both are cheap at the low internal resolution of `recipes/pixel-diorama-render.md`.

Screen-wide looks and glowing effects that are one specific thing are recipes (`recipes/README.md`): `crt-screen.md`
(curved tube, phosphor mask, tape glitches), `pixel-art-dither.md` (low-resolution buffer, ordered dither, palette),
`light-beam-laser.md` (beam core, smoky tail, spokes), `lightning-arc.md`, `ripple-water-reflection.md` (ring ripples
with a planar mirror camera).

