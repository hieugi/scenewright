# Looping charge-and-release effect on one timeline (spell, power-up, energy nova)

Read this when: a VFX loop must charge up, snap and recover (spell cast, power-up, shockwave, portal pulse,
animated wallpaper, UI hero effect) and loop without a visible seam.
Owner: scenewright-procedural. Related: `references/animation-video.md` §9 (principle), `recipes/lightning-arc.md`,
`recipes/stateless-vortex-particles.md`, `scenewright-audio` (cues on the same timeline).
Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies): the timeline struct and
wrap-safe event phase follow `vfx_animated/lib/01_charge_and_release_energy_nova.glsl` (`evalAnim`), the looping
noise `vfx_palette/lib/01_arcane_slash_arc.glsl` (`periodicTurb3`); the contrast fix is ours.

## When to use
Any effect with several layers (core, rings, sparks, floor light, sound) that must hit one beat together and loop.
One-shot effects use the same struct with `phase = clamp(t / duration, 0, 1)`.

## Principle and why
- **One function of phase returns every envelope.** Layers never own a clock; they read the struct. Separate
  `sin(t)` per layer drift apart and the snap smears over several frames.
- **Anticipation → snap → recovery** (animation timing): a slow build over ~30 % of the loop, a snap in 5–10 %, a long
  recovery. The build sells the release; equal thirds read as a pulse.
- **Envelopes are windows:** `smoothstep(a, b, p) · (1 − smoothstep(c, d, p))`, plus a short Gaussian "hero" spike
  on the snap. Each must have equal values at phase 0 and 1, or the loop pops.
- **Events that cross the loop end** (a shockwave launched at 0.3 that is still fading at 1.0) use their own phase
  `fract(p − start)`: continuous across the wrap, so the ring never jumps back.
- **Looping noise** for plasma and smoke: two scrolled copies, triangle-weighted, contrast restored (code below).

## Minimal code
```glsl
struct Anim { float charge, burst, shock, ringR, light; };
Anim anim(float t, float loopSec) {
  float p = fract(t / loopSec); Anim a;
  a.charge = smoothstep(0.0, 0.30, p) * (1.0 - smoothstep(0.30, 0.36, p));
  float hero = exp(-pow((p - 0.40) / 0.10, 2.0));
  a.burst = clamp(smoothstep(0.30, 0.39, p) * (1.0 - smoothstep(0.42, 0.94, p)) * 0.8 + 0.3 * hero, 0.0, 1.0);
  float s = fract(p - 0.31);                            // event phase, wraps with the loop
  a.ringR = mix(0.8, 3.2, 1.0 - pow(1.0 - clamp(s / 0.72, 0.0, 1.0), 2.3));
  a.shock = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.28, 0.68, s));
  a.light = max(0.3 * a.charge, a.burst);               // drives the floor spill light
  return a;
}
float loopNoise(vec3 q, vec3 drift, float p) {           // p = fract(t / loopSec); noise3 in 0..1
  float p0 = fract(p), p1 = fract(p + 0.5), w0 = 1.0 - abs(2.0 * p0 - 1.0), w1 = 1.0 - w0;
  float n0 = noise3(q + drift * p0) - 0.5, n1 = noise3(q + drift * p1 + vec3(19.3, 7.7, 13.1)) - 0.5;
  return 0.5 + (n0 * w0 + n1 * w1) / sqrt(w0 * w0 + w1 * w1);   // same contrast at every phase
}
```

## Knobs
Loop 2–4 s; build 0.25–0.35, snap 0.05–0.10, hero spike width 0.08–0.12; ring ease exponent 2–3 (fast start, slow
end); noise drift ≤ one feature size per loop. Something that cools (embers, molten core) should take colour AND
brightness from one temperature: by Planck's law red radiance at 650 nm rises about 10⁴× from 800 K to 1200 K, so a
colour-only kelvin ramp at fixed brightness looks painted.

## Cost
Low: the struct is a dozen ALU ops, computed once per frame on the CPU as uniforms when every layer shares it.
Looping noise costs two noise evaluations instead of one.

## Pitfalls
- Equal values at 0 and 1 are not enough if slopes differ: a ramp that ends steep still kinks; end on a flat
  smoothstep.
- Without the `sqrt(w0² + w1²)` division the noise loses ~30 % contrast twice per loop and visibly breathes.
- Event phase measured from `p` directly (not `fract(p − start)`) makes the shockwave snap back at the wrap.
- A layer with its own time offset "for variety" breaks the beat; vary per particle inside the envelope instead.
- Sound cues fired from wall-clock timers drift; trigger them when the phase crosses the snap.

## How to verify
Render `t = 0` and `t = loopSec` (`frames.mjs`): identical pixels. Plot the struct over one loop (log 100 samples):
every curve continuous, the snap on the same frame for all layers. Frame grid around the snap at 1/60 s steps.
