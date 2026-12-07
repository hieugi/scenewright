# Fog, water, light shafts, render targets, stylized post

Read this when: you add ray-marched fog, sun by depth, caustics, god rays, water, a tilt-shift lens, cut-edge or depth outlines, or render targets.

Lights, shadows, bounce, exposure, tone mapping and post live in **`scenewright-lighting`**. This file keeps what belongs to
raymarching and participating media, (stylized post passes: `stylized-post.md` §10–13). Source: abyssal-garden (`shaders.js`: S_G, S_B, W_WATER, W_SURF, W_RAYS, W_RBLUR,
W_POST; `world.js`: volume bakes); quoted code is abyssal-garden's (author Noniv, MIT license).

Contents (section numbers are stable; moved sections keep their numbers: §10–13 in `stylized-post.md`)
1. Fog: analytic integral
2. Sun, sky light, side light
3. Caustics and animated water texture
4. Static shadow baked once
5. Sky-light + openness volume (cheap GI/AO)
6. Half-resolution god rays
7. Water surface from below; background at infinity
8. Post chain
9. Render targets and depth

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
- Caustics that must follow the visible waves on a near floor (pool, shallow sea bed): splat refracted light packets
  into a world-space map instead (`recipes/caustic-photon-splat.md`).

## 4. Static shadow baked once

Moved to `scenewright-lighting` `references/shadows-soft.md` §8.

## 5. Sky-light + openness volume (cheap GI/AO)

Moved to `scenewright-lighting` `references/indirect.md` §6. Shaders here still read that volume: fog multiplies by its sky light
(§1), god rays by its fog density (§6).

## 6. Half-resolution god rays

Full-screen pass at **½ × ½ resolution**:
1. Ray from camera to the depth point (capped at 120 m or the water surface).
2. **N steps** (34 High, 12 Low), jittered by **interleaved gradient noise** (Jimenez, SIGGRAPH 2014) `fract(52.98*fract(dot(px, (.0671, .00584))))`.
3. Per step: shadow-map sun visibility × **large-scale caustic sample** (streaks) × volume fog density ×
   `exp(-σ*t + k*y/sun.y)`; phase `0.2 + 2*mu³`; linear distance in alpha.
4. **Depth-weighted 3×3 blur** (`w = 1/(0.03 + |Δz|/z)`), then 4-tap bilinear **depth-weighted** upsample, so jitter goes
   without bleeding across edges.

Works as is for shafts through cloud gaps, windows or a misty forest.

Shafts in forest fog (realistic forest-flight test scene):
- **Sun visibility from the same opacity map** as ground, leaves and subject (`scenewright-lighting` `references/shadows-outdoor.md` §11),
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

Moved to `scenewright-lighting` `references/tonemapping-post.md` §9. God rays (§6) are added to HDR before bloom.

## 9. Render targets and depth

- **Reverse-Z** (`depthCompare: 'greater'`, clear to 0, infinite far) against z-fighting over hundreds of meters;
  `depth32float`, color `rgba16float`; MSAA 4× on High, none on Low.
- Clamp shading to `[0, 40]` (`fin()`) so a NaN or huge value cannot spread through bloom.
- **Post passes that read depth** (shafts, fog, DOF) must run **before** any pass that clears depth, such as a subject
  drawn on top of the scene. *Why:* in the realistic forest-flight test scene the ladybug pass cleared depth before the
  shaft pass, so every pixel read as infinitely far and shafts painted checkered bright blocks over near trunks.
