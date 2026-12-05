# Sun and sky as light sources

Read this when: the sun or sky is a light source: hand-tuned sky, atmosphere, env from the sky, time of day, night.

Functions: `templates/light-units.js` (`sunDirection`, `sunLight`, `skyLux`, `airMass`, `kelvinToRGB`). §3–4 moved here
from procedural `gaps.md` (common techniques, sources cited). Drawing clouds, raymarched fog, water, caustics and god
rays stays in `scenewright-procedural` (`gaps.md`, `lighting-post.md`).

Contents
1. Sun: direction, illuminance, colour, size
2. Sky: illuminance, colour, ratio to sun
3. Hand-tuned sky gradient
4. Atmosphere: cheap and physically based
5. Env and sky light from the sky
6. Time of day and weather
7. Night

---

## 1. Sun: direction, illuminance, colour, size

- **Direction:** `sunDirection(elevation, azimuth)` returns the direction TO the sun. Place the `DirectionalLight` at
  `centre + direction × distance`, looking at the centre of the main area. Frustum: `fitShadow` (`shadows.md` §4).
- **Illuminance and colour by elevation:** `sunLight(elevation)` → `{ lux, kelvin }`, clear-sky approximation
  128 000 · e^(−0.21·m) with m the air mass (Kasten & Young 1989).

  | Elevation | Sun (lux, surface facing the sun) | Colour temperature |
  |---|---|---|
  | 70° (tropical noon) | about 100 000 | about 5 700 K |
  | 30° | about 85 000 | about 4 900 K |
  | 10° | about 40 000 | about 3 300 K |
  | 3° | a few thousand | about 2 400 K |
  | below horizon | 0 | — |

  Assign `light.color = kelvinToRGB(K)`, `light.intensity = preExpose(lux, EV)`.
- **Size:** 0.53° angular diameter. Sun shadows are not razor sharp: the penumbra is about 0.0093 × the distance from
  occluder to receiver (a 3 m pole gives about 3 cm). Use `Accumulator` or small PCF.
- **A low sun crosses more air:** redder, weaker, longer shadows. The same formula works underwater:
  `SUNC * exp(KD * y / sun.y)` (procedural `lighting-post.md` §2).

## 2. Sky: illuminance, colour, ratio to sun

- **Sky illuminance on a horizontal surface:** `skyLux(elevation)`, clear sky: about 18 000 lux with a high sun, about
  600 lux at sunset, about 3 lux at −6°. Overcast: drop direct sun, multiply the sky by 0.3–0.6.
- **The sun/sky ratio on the ground sets shadow contrast** (`sunLight` × sin(elevation) against `skyLux`):
  - noon (70°): sun about 5× sky, shade about 2.5 stops below sun;
  - 30°: about 3×, about 2 stops;
  - golden hour (8–10°): slanting sun only matches the sky on horizontal ground, so ground shadows are only about 1
    stop darker and blue. But **verticals facing the sun** still get about 5× the sky: walls, trunks, faces glow orange
    over soft ground;
  - overcast: no direct sun, shadows are just AO.
- **Colour:** clear zenith about 8 000–12 000 K (blue), paler at the horizon. Shade sees only sky, so it goes blue; that
  is why "warm sun, cool shade" appears by itself once both sources are right.

## 3. Hand-tuned sky gradient

**Start with a hand-tuned gradient.** In the sky-flight demo (sunset flight above clouds) viewers rated the
hand-tuned sky *better* than a physical scattering LUT: the physical model only looks good with multiple scattering and
correct exposure and tone mapping, while a tuned gradient gives the intended colours at once. The formula that was
praised:

```glsl
vec3 skyCol(vec3 rd){                       // uSun: normalised sun direction
  float mu = dot(rd, uSun);
  float hy = max(rd.y + 0.025, 0.);         // height above horizon (horizon lowered slightly)
  float w  = pow(clamp(dot(normalize(rd.xz + 1e-5), normalize(uSun.xz + 1e-5)) * .5 + .5, 0., 1.), 2.2);  // 1 = sun side, 0 = opposite
  vec3 hor = mix(vec3(.34,.26,.36), vec3(1.10,.52,.20), w);   // horizon: mauve → orange
  vec3 mid = mix(vec3(.24,.28,.50), vec3(.95,.60,.30), w*w);  // mid sky
  vec3 zen = mix(vec3(.09,.18,.46), vec3(.22,.32,.62), w);    // zenith: deep blue
  vec3 c = mix(hor, mid, smoothstep(0., .10, hy));
  c = mix(c, zen, smoothstep(.06, .65, hy));
  float m = max(mu, 0.);
  c += SUNC * (.10*pow(m,5.) + .30*pow(m,48.) + 1.4*pow(m,900.));   // wide halo + tight halo + sun disc
  return c;
}
```

**Clamp the `pow` base.** The original wrote `pow(dot(...) * .5 + .5, 2.2)`. Looking exactly away from the sun, the dot
product of two unit vectors can be −1.0000001, a slightly negative base, and `pow` returns NaN on real GPUs (not under
SwiftShader). In the outdoor clay test the scene went black when switching to golden hour or night on an integrated-GPU
laptop, because bloom smeared one NaN pixel over the screen. See `tonemapping-post.md` §9.

Changing these six colours changes the time of day (noon, sunset, blue hour). Horizon fog and haze take their colour from
`skyCol` in the horizontal direction, so everything stays in tone.

With real units: scale the whole `skyCol` so the sky illuminance it produces (§5) equals the pre-exposed
`skyLux(elevation)`. Hands choose the colour, physics sets the magnitude.

## 4. Atmosphere: cheap and physically based

**Cheap but physically grounded:** reuse `fogIn` from procedural `lighting-post.md` §1 with different constants:
- σ weighted to blue, e.g. relative `(0.35, 0.6, 1.0) × factor`;
- density falling with height `exp(-h/H)`;
- a Mie lobe around the sun.

The result is **coloured height fog** with aerial perspective: distant mountains turn blue and pale.

**Physically based:**

| Component | Sea-level coefficient | Scale height | Phase |
|---|---|---|---|
| Rayleigh (molecules) | β_R ≈ (5.8, 13.5, 33.1) × 10⁻⁶ m⁻¹ | about 8 km | `3/(16π)·(1 + μ²)` |
| Mie (dust, vapour) | β_M ≈ 21 × 10⁻⁶ m⁻¹ (extinction about 1.1 × scattering) | about 1.2 km | Henyey-Greenstein, g ≈ 0.76–0.8 |

Henyey-Greenstein: `(1 - g²) / (4π(1 + g² - 2gμ)^1.5)`.

- **Single-scattering raymarch** (Nishita): 16–32 steps along the view ray, 4–8 toward the sun per step for
  transmittance. Enough for sky and sunsets.
- **LUTs** after Hillaire 2020, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique":
  transmittance 256×64; multiple scattering 32×32; sky-view about 192×108, updated per frame; aerial-perspective volume
  32×32×32 applied to objects. Cheap and correct at any altitude, even from orbit. Bruneton 2008 is a heavier
  precomputed variant.
- Sun disc: `smoothstep` on `dot(rd, sun)` plus limb darkening, multiplied by transmittance so sunsets turn red.
- Sunset exposure: the ground is **much darker than the sky**, only grazing sun, mostly in shadow (procedural
  `raymarch.md` §8: dark ground with hard-to-see detail was praised as "real, bumpy"; bright clear ground was called
  "like a drawing").

## 5. Env and sky light from the sky

- Build an env scene: a large sphere with the `skyCol` shader (or LUT), lower half painted ground colour × the light it
  receives. Then `PMREMGenerator.fromScene(envScene)` → `scene.environment`. That gives diffuse sky light and sky
  reflections on glossy objects without an HDR image.
- **Units:** a uniform sky of luminance L gives π·L on a horizontal surface. For illuminance `skyLux(elevation)` the
  mean upper-hemisphere luminance is ≈ `skyLux/π`, then pre-expose.
- **Don't** put the sun disc in the env when a `DirectionalLight` exists (double counting, and PMREM blurs it into a big
  bright smear). Keep only the halo.
- Continuous time of day: rebuild the PMREM sparsely (every 0.5–1 s, or when the sun moves more than 1°), not per
  frame. Smooth transitions and re-baking by band: procedural `variants.md` §6.
- **Spread each re-bake over frames.** Rendering six cube faces plus PMREM in one frame is a hitch on integrated GPUs.
  Render the env cube **one face per frame** into a `WebGLCubeRenderTarget` (a `CubeCamera` whose faces you render one by
  one), run PMREM from that cube on the 7th frame, then swap `scene.environment`; keep the previous env until the swap. In a
  browser city game case study a ~2.5 s preset blend re-bakes this way, so the cost is spread instead of landing in one
  frame. Same rule for every periodic heavy job:
  `scenewright-procedural` `perf-scale.md` §11.
- **Sun → moon handover** at about −3° elevation, where both are near zero, so the key light never jumps.

## 6. Time of day and weather

| Preset | Sun | Sun : sky (horizontal) | Shadows | Notes |
|---|---|---|---|---|
| Noon | 60–80°, 5 500–5 800 K | about 5 : 1 | Short, dark, nearly sharp | EV 15; flattens easily because shadows are short: use terrain and protruding forms |
| Mid-morning/afternoon | 30–45°, 4 900–5 300 K | 3–4 : 1 | Medium | Best angle for form |
| Golden hour | 4–10°, 2 700–3 500 K | about 1 : 1 (sun-facing verticals about 5 : 1) | Long, light, blue shade; **tails soften** (tens of cm of penumbra at the end of a shadow tens of metres long, `shadows-soft.md` §7) | Sun-facing verticals glow orange, the far side blue |
| Sunset | 0–3° | sky dominates | Very long, faint | Expose for the sky; ground dark |
| Blue hour | −4° to −8° | sky only | No hard shadows | Artificial lights start to read; deep blue sky |
| Overcast | sun not visible | sky only, 6 500–7 500 K | AO only, very soft | Low contrast, colours more saturated (no harsh highlights) |

- Clouds over the sun: multiply direct sun by cloud transmittance toward the sun. Drifting cloud shadows on the ground
  use the projection `q = p.xz - sun.xz * (p.y / sun.y)` (procedural `lighting-post.md` §3).
- Occluded things (sun behind solid cloud, lamps in dense fog) must **switch off** past a threshold, not just fade
  linearly (procedural `variants.md` §5).
- One exposure and luma target per preset (`units-exposure.md` §7).
- **Stylized and game day cycles:** draw the sun disc where it really is, but clamp the *key light's* elevation to
  ≥ ~0.34 rad (~20°); give the moon its own arc (not the sun's opposite) and switch the key to it at night; derive
  `night = 1 − smoothstep(−0.08, 0.12, sunY)` and dusk `gold = (1 − smoothstep(0.1, 0.5, sunY))·(1 − night)` from the
  sun height. *Why:* a grazing key stretches shadows across the whole map and acne flickers; one height drives every
  pigment and fog change, so they never disagree (pencil action-RPG case study).

**The scene must show what time it is.** In the interior clay test ("living room, morning sun") graders couldn't tell
the hour: one run looked "like noon", the other "yellowish like sunset", so colour and bounce couldn't be judged. Two
causes:
- The "noon" run placed the sun at 32° (about 8 a.m. in the tropics, **numerically right**), but a 4 950 K sun through
  AgX is nearly white, so the "morning" cue was too weak. Viewers read the hour from sun colour, patch length and sky
  brightness, not from numbers.
- The "sunset" run used ACES, which pushes highlights toward yellow-orange, so any sun looks like sunset.

How:
- Convert the stated hour to sun elevation (tropics near equinox: about 15° per hour, 7 a.m. ≈ 15°, 8 ≈ 30°, 9 ≈ 45°,
  10 ≈ 60°; recompute for other latitudes and seasons). Take both illuminance and colour from `sunLight(elevation)`.
- Make the time cue clear, not just the number:
  - morning and afternoon: **long** shadows and sun patches, visibly warm but not orange sun, blue shade;
  - noon: short dark shadows, white sun;
  - sunset: orange-red, bright sky around the sun, dark ground.
- Use a hue-neutral tone mapper (Neutral, AgX) for daytime. Warmth goes into grading, on purpose.
- Show the hour and sun elevation on the HUD and in NOTES so viewers can check.

## 7. Night

- A full moon gives only about 0.1–0.3 lux, and real moonlight is slightly warm (about 4 100 K). But the dark-adapted eye
  sees blue, so **paint moonlight pale blue and desaturated**. This film convention ("day for night") reads as night.
- Expose for the artificially lit areas (`rigs-night.md` §5). Sky near black but still separable from the horizon thanks to a
  very faint horizon glow (city light, twilight).
- Stars: tiny points normalised to exposure; switched off entirely when cloud or light pollution covers them
  (procedural `variants.md` §5).
