# Kelvin ship wake behind a moving boat (deep water)

Read this when: a boat, ship, swimming creature or anything moving on water needs the V-shaped wake with its
feathered side waves and curved cross waves, seen from above or from a following camera.
Owner: scenewright-procedural. Related: `references/gaps.md` §6 (ocean from above), `recipes/ripple-water-reflection.md`,
`references/scene-assembly.md` §8 (cutting the hull out of the water plane).
Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`liquids/lib/07_kelvin_ship_wake_behind_a_moving_point.glsl` (the two-root form and footprint filter); the
stationary-phase result itself is textbook (Kelvin 1887; Lamb, *Hydrodynamics*).

## When to use
A single moving point source on deep water (depth more than about half the transverse wavelength). Rendered as a
height or slope added to the ocean in boat-local coordinates; stateless, so the boat can move along any path.

## Principle and why
- Deep-water waves that keep pace with the boat form a pattern fixed to it. Stationary phase gives, for a point
  `X` behind and `Y` to the side (`r = |Y|/X`), two crests through it with slopes `k = (1 ± √(1 − 8r²)) / (4r)`:
  **transverse** waves (minus root, across the track) and **divergent** waves (plus root, the feathered edges).
- Both exist only for `8r² ≤ 1`: a wedge of **19.47°** half-angle at any speed. Phase `κ·√(1 + k²)·(X − |Y|·k)`
  with `κ = g / U²`; the transverse wavelength is `2πU²/g` (16 m at 5 m/s, 64 m at 10 m/s). Wrong spacing for the
  boat's speed reads as a toy.
- Write the minus root as `2r / (1 + √(1 − 8r²))`: same value, no 0/0 on the centreline.
- **Filter by pixel footprint:** divergent waves get short near the edge (local wavenumber grows as `κ(1 + k²)`);
  fade each family when its wavelength nears a few pixels, or the wedge edge turns to moire.
- Fade in behind the stern, fade out at the cusp line (theory gives a spike there) and with distance.
- Fast hulls (high Froude number) show a narrower apparent wedge than 19.47° (Rabaud and Moisy, 2013); for speedboats
  narrow it by eye. Add a foamy turbulent centre strip and bow waves separately; they sell the hull.

## Minimal code
```glsl
// q: boat-local metres, q.y forward (wake at q.y < 0). U: speed m/s. px: metres per pixel here.
float kelvin(vec2 q, float U, float px) {
  float X = max(-q.y, 0.01), Y = abs(q.x), r = Y / X;
  float s = 1.0 - 8.0 * r * r; if (s <= 0.0) return 0.0;
  float root = sqrt(s), kappa = 9.81 / (U * U);
  float kt = 2.0 * r / (1.0 + root), kd = min(4.0, (1.0 + root) / max(4.0 * r, 1e-3));
  float pt = kappa * sqrt(1.0 + kt * kt) * (X - Y * kt), pd = kappa * sqrt(1.0 + kd * kd) * (X - Y * kd);
  float ft = exp(-pow(kappa * px * (1.0 + kt * kt), 2.0)), fd = exp(-pow(kappa * px * (1.0 + kd * kd), 2.0));
  float lam = 6.2832 / kappa;                                  // transverse wavelength
  float env = smoothstep(0.1, 0.8, X / lam) * (1.0 - smoothstep(0.30, 0.35, r)) / sqrt(1.0 + X / lam);
  return env * (0.6 * sin(pt) * ft + 0.4 * sin(pd) * fd * smoothstep(0.05, 0.3, r));
}
// height = amplitude · kelvin(...); normal from central differences one footprint apart.
```

## Knobs
Amplitude 0.05–0.3 m for small boats (scale with hull size), transverse : divergent 0.6 : 0.4, decay length a few
wavelengths, cusp fade 0.30–0.35 (r = tan of the angle), divergent cap `kd ≤ 4`.

## Cost
Low: one sqrt pair and two sines per sample; four samples for a finite-difference normal. Evaluate only inside
the wedge's bounding box around each boat.

## Pitfalls
- Using `U` in the wrong units (km/h) or forgetting `U²` gives a wake 10× too fine or too coarse.
- Without the footprint filter the feathered edge flickers in motion; with too strong a filter the far wake vanishes.
- Turning boats: the pattern assumes a straight course; for gentle turns evaluate along the boat's recent heading,
  for sharp turns sum a few wakes from past positions with decaying weights.
- Shallow water changes the angle; this is deep water only.

## How to verify
Top view: wedge half-angle 19.5° (measure the cusp line), transverse crest spacing `2πU²/g`; frames while the boat
moves: crests stay fixed to the boat; `flicker.mjs` on the wedge edges.
