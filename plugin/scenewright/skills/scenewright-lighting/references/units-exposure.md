# Units, colour temperature, exposure, tone mapping, post

Read this when: you set intensities, exposure or tone mapping, build the post chain, meter a frame, or need an exact on-screen colour.

The math lives in `templates/light-units.js` (tested).

Contents (section numbers are stable; moved sections keep their numbers: §8–11 in `tonemapping-post.md`)
1. Why real units
2. Reference numbers
3. EV100 and exposure
4. Light units in Three.js
5. Pre-exposure
6. Exposure by purpose: evaluation or presentation
7. Exposure per preset, checked by numbers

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
| Tone mapping | `NeutralToneMapping`, no grading | Neutral or AgX **plus deliberate contrast** (`tonemapping-post.md` §8) |
| Lights | Fixed standard rigs (`rigs.md` §6) | Lights designed for the scene (`rigs.md` §1–4, `rigs-night.md` §5): large bounce, strip lights, rim |
| Checked by | Light ratios, contact shadows (`verify.md`) | Also the subject's highlights and darks (`tonemapping-post.md` §10) |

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
