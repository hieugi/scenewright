# Rain rings on water, stateless (pond, puddle, lake in rain)

Read this when: rain falls on open water or puddles and needs many expanding rings with no CPU list of drops,
scrubbable for video, from close-up to mid distance.
Owner: scenewright-procedural. Related: `recipes/ripple-water-reflection.md` (reflection, Fresnel, a few hand-placed
ripples), `references/animation-video.md` §8 (rain streaks), `scenewright-materials` `weathering.md` (wet ground).
Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`liquids/lib/14_rain_rings_on_a_pond.glsl` (drop scheme, ring and splash constants) and
`liquids/lib/02_expanding_capillary_wave_packet.glsl` (dispersive packet); the hash is ours.

## When to use
Dozens to thousands of drops on a water plane. For a few ripples from touches or fish keep the uniform list of
`ripple-water-reflection.md`; for the lit falling streaks see `animation-video.md` §8. This only bends the normal.

## Principle and why
- **Drops as a pure function of time:** split the water into cells; each cell owns one drop at a time with
  `tick = rate·t + hash(cell)`. `floor(tick)` numbers the drop (new random centre each time), `fract(tick)` is its
  age 0–1. No spawn list, any frame renders on its own, rain density is just `rate` / cell area.
- **Visit the 3×3 neighbours,** keep centres inside a cell margin and fade each ring out before its radius passes
  about 1.1 cells, so no ring is ever cut at a cell border.
- **Ring = a wave packet on the moving front** `r − c·age`: a Gaussian envelope that widens with age times
  `cos(k·w + chirp·w²)`. The chirp makes waves shorter at the leading edge, as capillary waves do: their speed
  rises with wavenumber (`ω = √(g·k + (σ/ρ)·k³)`, σ/ρ = 7.3·10⁻⁵ m³/s² for water; shortest-slowest at λ ≈ 1.7 cm,
  0.23 m/s). Equal spacing reads as a target, not water.
- **Splash impulse:** a short, fast-decaying bump near the centre in the first tenth of life sells the hit.
- **Fade by pixel footprint:** rings are a few mm–cm; once a pixel covers about a third of a ring wavelength they
  only alias. `dFdx/dFdy` of the water coordinate gives the footprint; fade the ring term to zero, keep the base slope.
- Hero drop variant: sum 10–15 wavenumbers, each advanced with its own ω; the packet spreads by itself (costlier).

## Minimal code
```glsl
float h21(vec2 c){ uvec2 q = uvec2(c + 65536.0); uint h = q.x*374761393u + q.y*668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u; h ^= h >> 16u; return float(h >> 8u) / 16777216.0; }
vec2 rainSlope(vec2 p, float t, float rate) {             // p in cell units (cell ≈ 0.3–1 m)
  float fp = max(length(dFdx(p)), length(dFdy(p))), fade = exp(-pow(fp * 36.0, 2.0));
  vec2 g = vec2(0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 id = floor(p) + vec2(i, j);
    float tick = rate * t + h21(id), age = fract(tick);
    vec2 ev = id + floor(tick) * 13.0;                     // new drop, new centre
    vec2 d = p - id - 0.13 - 0.74 * vec2(h21(ev + 1.0), h21(ev + 7.0));
    float r = length(d), w = r - 1.26 * age;
    float env = exp(-pow((w + 0.09) / (0.08 + 0.07 * age), 2.0));
    float ph = (59.0 + 12.0 * h21(ev)) * w + 24.0 * w * w;
    float life = smoothstep(0.0, 0.09, age) * (1.0 - smoothstep(0.5, 0.97, age));
    float splash = 0.33 * exp(-pow((r - 0.48 * age) / 0.035, 2.0)) * exp(-21.0 * age);
    g += d / max(r, 1e-3) * (0.15 * life * env * cos(ph) + splash) * fade;
  }
  return g;                                                // add to the base slope; N = normalize(vec3(-g, 1)).xzy
}
```

## Knobs
`rate` 0.2–1 drops per cell per second (drizzle → downpour), cell size 0.3–1 m, ring speed 1–1.5 cells per life,
wavenumber 50–70 per cell with ±10 % per drop, chirp 15–30, life envelope ends 0.5–0.97, splash 0–0.4.

## Cost
Low to medium: 9 cells × ~4 hashes and 3 exp per pixel. Shade it only on the water mesh; the footprint fade
lets distant water skip the loop entirely (branch when `fade < 0.01`).

## Pitfalls
- A 2×2 neighbourhood, or a life that outlasts ~1.1 cells of travel, cuts rings along straight cell borders.
- `uvec2(negative float)` is undefined: offset coordinates positive (as above) or hash an integer cell index.
- Drops all start at `t = 0` without the per-cell hash offset: the first second rains in sync.
- Rings stronger than the reflection detail turn the pond into a pattern; let them break reflections, keep contrast low.
- Without the footprint fade the far water fills with moire; with it set too strong the near rings vanish too.
- Rain with no rings, or rings with no falling streaks, reads as a screen overlay; show both, same rate.

## How to verify
Frames 50 ms apart (`frames.mjs`): each ring starts with a splash, expands and fades; shorter waves lead; no ring
is cut at a straight line; `flicker.mjs` on the far half shows no shimmer; the frame at `t` renders the same when
rendered alone.
