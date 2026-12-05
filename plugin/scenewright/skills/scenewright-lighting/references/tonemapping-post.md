# Tone mapping, post chain, metering targets, exact colours

Read this when: you choose a tone mapper, build the post chain, set metering targets per scenario, or need an exact on-screen colour (inverse tone mapping).

Split from `units-exposure.md` (same section numbers; the other sections are there). The post chain in §9 is derived from abyssal-garden (`shaders.js` W_POST, original author Noniv, MIT). The math lives in `templates/light-units.js` (tested).

Contents
8. Tone mapping
9. Post chain
10. Metering targets per scenario
11. Exact on-screen colours: inverse tone

## 8. Tone mapping

Tone mapping sets the overall look. **Choose early, record in NOTES, don't change it between rounds**: everything
already approved shifts with it.

| Tonemap (Three.js) | Character | Suits |
|---|---|---|
| `NeutralToneMapping` (r162+, Khronos PBR Neutral) | Keeps base colour nearly exact up to fairly bright, compresses only the top | Products, commerce, brand colours, food that must look right |
| `AgXToneMapping` (r160+) | Highlights desaturate gracefully to white without hue shift; a bit flat, wants contrast or saturation in grading | Cinematic scenes, many strong sources, sunsets |
| `ACESFilmicToneMapping` | High contrast, highlights shift yellow and saturate | Deliberately "filmic" looks; avoid when colour must be right |
| Hand-written ACES fit (`(x(2.51x+0.03))/(x(2.43x+0.59)+0.14)`) | Like ACES, cheap | Custom WebGL2/WebGPU pipelines |

**Neutral deliberately adds no contrast.** Khronos built PBR Neutral to keep product colour 1:1 (up to about 0.8)
under neutral light, with no S-curve in the mid tones, and itself recommends ACES or AgX for a "look". So:
- **evaluation** (lookdev, clay): Neutral, no grading;
- **presentation:** Neutral (keeps product and food colour) **plus deliberate contrast** after tone mapping:
  `GRADE_SHADER` (after `OutputPass`) or `Accumulator({ grade: { contrast: 0.3–0.5, saturation: 1–1.1 } })`. For a
  cinematic look, AgX plus contrast. ACES only on purpose: its yellow shift turns daytime into sunset (`sky-sun.md` §6).
- **Re-measure after changing tonemap:** in the outdoor clay test AgX compressed the noon sun/shade difference from
  about 2.6 to 1.6 stops and the scene went grey.
- **Dark scene with AgX: measure p05 on the first pass.** AgX lifts the toe: a 0.02 linear shadow becomes about 0.19
  sRGB, so the image looks milky even with correct light units. Fix with pivoted contrast in grading, keep saturation,
  re-measure p05/p95. *Why:* in the realistic forest-flight test scene the critic called it "dull" for two rounds before
  the cause was measured.
- **Saturated subject in sun** (red, orange) while the shared exposure is set for the shade: the red channel passes the
  shoulder and AgX bleaches it to pink. Compress only the subject's diffuse layer (keep channel ratios, as a camera
  exposing for the subject would), leave coat highlights alone; or raise EV if the scene allows. *Why:* the ladybird
  went pink in sunlight in the realistic forest-flight test scene.

Don't lift darks or crush highlights too hard in tonemap or grading; a scene without tonal range looks "flat like a
cartoon" (procedural `raymarch.md` §8).

## 9. Post chain

Order in abyssal-garden (hand-written WebGPU):
1. Scene into a 16f HDR target, MSAA 4×.
2. Add upsampled god rays (procedural `lighting-post.md`).
3. **Bloom:** 6-level down chain, then up with accumulation. The first down pass uses a **Karis average**
   (`w = 1/(1 + max(rgb))`) so lone bright pixels don't flicker. Mix lightly: `mix(c, bloom, 0.06) + bloom*0.03`.
4. **Exposure** (abyssal: by camera depth, opening up slightly deeper down).
5. Vignette: `1 - dot(q, q)*0.55`.
6. **Tonemap** (§8).
7. **Grading:** S-curve contrast on luminance, desaturate highlights, global −7 % saturation, very slight warm tint in
   the darks.
8. Gamma 1/2.2 (or proper sRGB encoding).
9. **Triangular dither ±1/255:** `n = ign(px) + ign(px + 37) - 1`, removes banding in fog gradients and studio
   backdrops.

The harbor FPS case study uses a similar idea: energy-preserving bloom mix, lens dirt, anamorphic streaks, tone mapping, fog.

**In Three.js:** `EffectComposer` → `RenderPass` → `UnrealBloomPass` (high threshold, so only truly bright HDR blooms)
→ `OutputPass` (tone mapping and output colour space). Set `renderer.toneMapping` and `toneMappingExposure`. Add dither
and vignette in a small `ShaderPass`. With `Accumulator` (`shadows-soft.md` §7), accumulate in HDR and tone map once at the
end, as the template does.

Clamp every shading result (abyssal clamps to `[0, 40]`) so a NaN or huge value cannot spread through bloom.

**One NaN pixel turns the whole screen black.** Bloom smears it across levels, and an accumulation buffer keeps it
forever (NaN × 0 is NaN). In the outdoor clay test the scene went black on preset change on an integrated-GPU laptop but
rendered fine under software rendering (SwiftShader). The cause is operations GLSL leaves undefined, which each GPU
handles differently:
- `pow(x, y)` with x < 0 (even −1e−7 from rounding), `sqrt`/`log` of negatives, `normalize` of a zero vector: clamp
  inputs (`pow(max(x, 0.), y)`, `normalize(v + 1e-5)`);
- `smoothstep(a, b, x)` with a ≥ b: write `1.0 - smoothstep(b, a, x)`;
- `acos`/`asin` outside [−1, 1]; division by zero.

Add a filter right after the scene render, before bloom and accumulation:
```glsl
vec4 c = texture2D(tDiffuse, vUv);
if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
gl_FragColor = vec4(min(c.rgb, vec3(64.0)), c.a);
```
`UnrealBloomPass` does not do this (template: `NAN_GUARD_SHADER` for a `ShaderPass`; `Accumulator` filters already).
Test preset switching while running **on a real GPU** (`verify.md` §3).

**Only small, very bright sources glow.** Put the bloom threshold **above** the exposed luminance of every broad bright
area: windows, screens, sky, sunlit walls. Only bulbs, the sun disc and glints should exceed it. In the outdoor clay test
night windows of 25 nit came out at about 2.4 after exposure, above a 2.0 threshold, so every window glowed ("too much
halo on the windows"). Compute `preExpose(luminance, EV)` for each kind of emitter and compare with the threshold.
- **Contrast about a pivot before a dark lift pushes darks below zero:** `c = (c − p)·k + p` with k > 1 maps darks under
  `p·(k−1)/k` to negative values, which clip to black. Lift the darks first, or make the lift larger than `p·(k − 1)`
  (≈ 0.04 in demo 09's night grade, where night shadows went pure black).

## 10. Metering targets per scenario

Measured on the tone-mapped image with `?check=1` (`verify.md`). Stops are on linear luminance.

| Scenario | Targets |
|---|---|
| Product, food | Product 1–2 stops above the background; key:fill on the product 1–2 stops; clipped product area ≤ 2 % (excluding specular highlights). **Presentation:** product region p95 ≥ 0.75 (real highlights) and p05 ≤ 0.15 (real darks); glossy objects and glass p99 ≥ 0.85, p05 ≤ 0.1 (same standard as `scenewright-materials` `presentation.md`) |
| Interior by day | Sun patch on the floor 2–4 stops above mid-room; corners no more than 3–4 stops below mid-room (not pitch black); window may clip but its frame stays readable |
| Outdoor noon | Mean luma 0.5–0.65; on the ground, shade 2–3 stops below sun |
| Golden hour | Luma 0.35–0.5; long shadows; on the ground shade only about 1 stop below sun, sun-facing verticals glow |
| Night with practicals | Mean luma 0.12–0.2; bright pools under lamps, real darkness between them; sky near black but horizon still visible |

## 11. Exact on-screen colours: inverse tone

A background, sky card or page surround often has to **equal a design hex** (brand colour, a page colour the scene sits
in, the paper colour of a diorama). After exposure, tone mapping and grading, the authored colour never lands there, and
it drifts again whenever the grade changes.

- Write the page's whole colour pipeline as a function (exposure → tone map → grade → sRGB encode) and solve backwards
  for the linear input: `inverseTone(hexToSrgb('#f3e6cf'), pipeline)` (`templates/stylized-look.js`, multiplicative
  fixed-point iteration, ~60 steps, error < 1/255 for monotonic pipelines).
- Re-solve when exposure or grade change (per preset), not per frame.
- Only for surfaces that must match a design value; lit content keeps real units.

*Why:* papertrails solves its page and table colours this way so the surround stays the designed cream in every biome
grade and at night (papertrails `src/render/post.js` `inverseTone`, MIT); without it, every grade change shifts the
backdrop and breaks the match with the HTML page around the canvas.
