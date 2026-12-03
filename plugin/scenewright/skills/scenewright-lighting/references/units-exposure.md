# Units, colour temperature, exposure, tone mapping, post

Read this when: you set intensities, exposure or tone mapping, build the post chain, meter a frame, or need an exact on-screen colour.

The math lives in `templates/light-units.js` (tested). The post chain in §9 is derived from abyssal-garden
(`shaders.js` W_POST, original author Noniv, MIT).

Contents
1. Why real units
2. Reference numbers: illuminance, luminous flux, colour temperature
3. EV100 and exposure
4. Light units in Three.js
5. Pre-exposure
6. Exposure by purpose: evaluation or presentation
7. Exposure per preset, checked by numbers
8. Tone mapping
9. Post chain
10. Metering targets per scenario
11. Exact on-screen colours: inverse tone

---

## 1. Why real units

Tuning each light "until it looks nice" makes each one right from one angle but gets the **ratios between sources**
wrong, and the eye reads a scene through those ratios: indoors is 4–6 stops darker than outside the window, shade under
noon sun is about 2.5 stops below the sunlit patch, a street lamp at night is thousands of times brighter than moonlight.
Wrong ratios read as "flat", "daytime tinted blue" or "blown out".

1. Set each source from real numbers (§2): sun in lux, softbox in candela, sky in lux.
2. Pick **one** exposure for the whole scene (§3), like a camera.
3. Make artistic changes only with exposure compensation (±EV), grading, or by moving and resizing lights, as a
   photographer would.

Stylised scenes (toon, low-poly) should keep these ratios too: shape and colour are stylised, light is not.

## 2. Reference numbers

Round numbers, enough to get the order of magnitude right. 20–30 % off is invisible; 10× off is obvious.

**Illuminance (lux) on a horizontal surface:**

| Situation | lux |
|---|---|
| Clear noon sun (direct, surface facing the sun) | 100 000 – 120 000 |
| Clear sky alone (no direct sun) | 10 000 – 20 000 |
| Overcast | 1 000 – 10 000 |
| Sunset | about 400 – 600 |
| End of civil twilight (sun −6°) | about 3 |
| Full moon | 0.1 – 0.3 |
| Moonless clear night | about 0.001 |
| Office, classroom | 300 – 500 |
| Living room in the evening | 50 – 150 |
| Product table under continuous studio light | 500 – 3 000 |
| Road under a street lamp | 10 – 30 |

Sun and sky by solar elevation: `sunLight(elev)` and `skyLux(elev)` (clear-sky approximation).

**Luminous flux (lumen):**

| Lamp | lm |
|---|---|
| Candle | about 12 (≈ 1 cd) |
| 60 W incandescent, or 8–10 W LED | about 800 |
| LED desk lamp | 300 – 600 |
| LED street lamp | 5 000 – 15 000 |
| Continuous studio light, softbox | 5 000 – 20 000 |

Lumen → candela: `candelaFromLumens(lm, halfConeAngle)`. Illuminance at `d` metres: `luxFromCandela(cd, d)` = cd / d².

**Colour temperature (K)** (`kelvinToRGB` returns linear colour):

| Source | K |
|---|---|
| Candle, fire | 1 800 – 1 900 |
| Incandescent, "warm" LED | 2 700 |
| Halogen | 3 000 |
| Sun at sunset, golden hour | 2 000 – 3 500 |
| Neutral LED | 4 000 |
| Noon sun, studio flash | 5 500 – 5 800 |
| Overcast | 6 500 – 7 500 |
| Shade under blue sky (sky light only) | 8 000 – 10 000 |

Warm sun / cool shade comes from two sources with different temperatures. Don't paint blue into shadows; set the sun and
sky colours correctly and it appears.

## 3. EV100 and exposure

- `ev100FromLux(lux) = log₂(lux / 2.5)`: incident-light meter at ISO 100. Noon sun ≈ EV 15.3; 300 lux indoors ≈ EV 7.
- `exposureFromEV100(ev) = 1 / (1.2 · 2^ev)`: multiplier on luminance (Lagarde & de Rousiers 2014, "Moving Frostbite
  to PBR"). An 18 % grey under the metered source then lands around 0.1–0.2 before tone mapping, i.e. mid grey.
- +1 EV halves the image brightness.

**Reference EV100 for a whole frame:**

| Scene | EV100 |
|---|---|
| Sun on snow, sand | 16 |
| Noon sun | 15 |
| Overcast | 12 – 13 |
| Sunset (looking toward the sun) | 12 – 14 |
| Indoors by day, near a window | 9 – 11 |
| Well-lit room | 7 – 8 |
| Lit street at night | 5 – 8 |
| Dark room with candles | 3 – 5 |
| Moonlit scene | −3 – −2 |

## 4. Light units in Three.js

Physical lights are the default since r155 (`useLegacyLights` removed in r165). **Check against the version in use.**

| Light | `intensity` is in |
|---|---|
| `DirectionalLight` | lux (on a surface facing the light) |
| `PointLight`, `SpotLight` | candela; `power` in lumen |
| `RectAreaLight` | nit (luminance of the panel); `power` in lumen. **Casts no shadow.** Needs `RectAreaLightUniformsLib.init()` |
| `HemisphereLight`, `AmbientLight` | treat as lux; verify on the image |
| `scene.environment` | env pixel values are luminance; `scene.environmentIntensity` (r163+) scales them |

A diffuse surface of albedo ρ under E lux has luminance ρ·E/π: `diffuseLuminance(lux, ρ)`. That is also what Three.js
computes before tone mapping, so it can be measured. "Familiar" intensities from old examples (1–3) are off by hundreds.

Use `decay = 2` for point and spot lights (1/d² falloff). `distance = 0` means no cutoff. Other falloffs are for
stylisation only.

## 5. Pre-exposure

A half-float render target holds at most 65 504. A 100 000 lux sun makes specular highlights exceed that, they become
`Infinity` and then NaN in bloom, and whole regions turn black or white. Large values also lose precision in the darks.

Multiply `exposureFromEV100(EV)` into **every** source (`preExpose(physicalValue, EV)`): light intensities, emissive
panel luminance in the env, emissive materials and the sky. Keep `renderer.toneMappingExposure = 1` and use it as the
±EV compensation knob. Render-target values then sit around 0–10.

Visible emitters (bulbs, screens) also get real luminance, pre-exposed. A bare incandescent bulb naturally clips to
white and blooms; a laptop screen does not.

## 6. Exposure by purpose: evaluation or presentation

One scene, **one** exposure, but how it is chosen depends on what the image is for:

| | **Evaluation** (clay render, material lookdev, technical A/B) | **Presentation** (the page or image handed to viewers) |
|---|---|---|
| Exposure | Incident: `ev100FromLux(illuminanceAtSubject)`, 18 % grey → mid grey. No compensation | **Subject-based:** the lit side of the main object is high, glossy highlights reach the tone-mapping shoulder, real darks remain. Usually 0.5–1.5 EV brighter than incident |
| Tone mapping | `NeutralToneMapping`, no grading | Neutral or AgX **plus deliberate contrast** (§8) |
| Lights | Fixed standard rigs (`rigs.md` §6) | Lights designed for the scene (`rigs.md` §1–5): large bounce, strip lights, rim |
| Checked by | Light ratios, contact shadows (`verify.md`) | Also the subject's highlights and darks (§10) |

*Why:* in the materials lookdev tests the skill's pages had p95 of only 0.36–0.55 against 0.41–0.84 for the baseline,
in all four scenes; numerically correct but "dull". They shipped the evaluation exposure and lights as the final image.
Photography and VFX keep these apart: lookdev under fixed neutral lights to catch errors, final images with their own
lights and exposure. Their rule is to fix the lights, not bend the material to the scene.

Setting a presentation exposure:
1. Start from the incident EV.
2. Meter the subject with `meterCanvas(..., { targets: { product: { p95Min: 0.75, p05Max: 0.15 } } })`.
3. Compensate by `stopsToTarget(measuredP95, 0.8)` (light-units.js); measure once more, since tone mapping is curved.

Example, clay studio: incident gives p95 = 0.59; +1 EV and contrast 0.35 give p95 = 0.87 with p05 still 0.09.

- High-key (bright, airy): −0.5 to −1 EV; low-key (dark, dramatic): +0.5 to +1 EV. An artistic decision; record it in
  NOTES.
- **No auto exposure** in a scene meant for looking at or product shots: the image "breathes" as the camera turns. Use it
  only when moving between very different light zones (cave to sunlight), and then adapt slowly (time constant
  0.5–2 s), clamp to an EV range, and meter with log-average luminance (`exposureFromAverage`).
  A sturdier meter for games that move through very different areas (city by day and night, interiors): a **32-bin log
  histogram** of ~40×24 centre-weighted taps, average of the **40–60 % band** (a median, so a bright sky or one lamp
  can't swing it), and **partial compensation** (`histogramExposure(..., { strength: 0.6 })`): bright places stay
  brighter than dark ones. Tune the shoulder against percentile targets on real frames (p95 0.45–0.8, p99 ≤ 0.85, under
  1 % clipped) (browser city game case study).

## 7. Exposure per preset, checked by numbers

Taught by the time-of-day variants of the sky-flight demo, where the first night pass had mean luma 0.42 and dusk
0.67, as bright as noon:
- **Each preset has its own exposure.** One shared exposure makes dark presets look like tinted daytime.
- Set a mean-luma and contrast target per preset, **then measure** (luma 0–1 on the tone-mapped image):

  | Preset | Mean luma |
  |---|---|
  | night | about 0.15–0.2 |
  | dusk | about 0.3 |
  | day | about 0.5–0.65 |
  | rain, overcast | below day, low contrast |

  Measuring is faster than waiting for a critic and catches the error on the first pass.
- With real units (§1) each preset's exposure follows from the real EV of that hour; compensation to hit the luma target
  is usually within ±1 EV. Night must still be **darker** than day: the eye sees night as dark, a long camera exposure
  does not. Aim for what the eye sees.
- **Emitters normalised to exposure** (lamps, lightning, sparks, screens) when *not* using real units: multiply by
  `exposure^-k`, k ≈ 0.5–0.6, or they clip in dark presets and vanish in bright ones. Thin emissive lines (roads, wires,
  rims) turn into "lasers" at high exposure: damp that term with a conditional factor that equals 1 for the base preset.
  Broad distant emissive areas need damping too, or they become "spreading lava".
- **Thin emitters keep a minimum on-screen width.** A neon tube or wire that shrinks under ~0.6 px with distance shimmers;
  widen its radius with distance so it stays ≥ 0.6 px and lower its radiance to keep the flux. Compress very bright
  screens with `m/(1+m)` before exposure so whites don't clip into flat patches.

Smooth transitions between presets, and keeping the base preset identical to the approved version: procedural
`variants.md`.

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
and vignette in a small `ShaderPass`. With `Accumulator` (`shadows.md` §7), accumulate in HDR and tone map once at the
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
