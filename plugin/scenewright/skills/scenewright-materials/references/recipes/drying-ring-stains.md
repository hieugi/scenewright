# Drying rings: water marks, coffee rings, tide lines

Read this when: dried drops on glaze, glass or a dark car, hard-water spots around a tap, a coffee ring on a table, a
tide line on plaster under a leak, or a watercolour wash with a dark edge.
Owner: scenewright-materials. Related: `weathering.md` §6 (wetness), `closeup.md` §12 (rims under a pixel),
`noise-patterns.md` §1 (noise).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`wear/lib/07_hard_water_rings.glsl` (rim, terraces, crystals and their numbers), `wear/lib/16_water_staining.glsl`
(spreading tide line), `print/lib/07_watercolor_pigment_gathering_at_a_drying_edge.glsl` (edge bead).

## When to use
Any residue left by evaporating liquid. Not for wet surfaces (`weathering.md` §6) or runs (§7).

## Principle and why
- **The deposit sits at the rim, not over the disc.** The edge of a drying drop is pinned; evaporation is fastest there,
  so liquid flows outward and carries solute to the contact line. Draw a narrow Gaussian of the signed distance to the
  rim; the centre keeps only a faint veil (~5 %). A filled disc reads as a printed dot.
- **One noisy distance field per stain.** `d = r − 1 + 0.12·(fbm(q·4) − 0.5) + 0.02·cos(3a)` (r, a polar in drop radii):
  every ring below is an offset of the same `d`, so nested rings stay parallel like real ones.
- **Rim strength varies along the rim:** the side where the drop settled (downhill) is wider and denser:
  `settled = 0.5 + 0.5·cos(a − a0)`, width `0.02 + 0.06·settled`.
- **Receding steps:** the contact line jumps inward and pins again (stick-slip), leaving 2-4 fainter rings at
  `d + k·Δ` (Δ ≈ 0.05 radius), each present only on part of the circumference (patchy mask).
- **Crystals at the inner edge:** precipitate rafts form just inside the rim: thresholded fine noise × `inner` mask.
- **Porous surfaces (plaster, paper, wood):** the wet front spreads and slows, `reach = R + s·(1 − exp(−k·t))`; the
  stain fills the inside lightly and the **tide line** at the front is darker; salt blooms just outside it. Watercolour
  is the same: pigment beads at the drying edge, `exp(−|d − 0.004| / w)` inside the wash.
- Colour by absorption, not by mixing to grey: `c · exp(−σ_rgb · density)` darkens and saturates a dense rim correctly.

## Minimal code
```glsl
float ringStain(vec2 q, float key) {                 // q in drop radii; 0..1 deposit
  float r = length(q), a = atan(q.y, q.x), aa = max(length(fwidth(q)), 1e-3);
  if (r > 1.2) return 0.0;
  float lo = fbm(q * 4.0 + key);
  float d = r - 1.0 + 0.12 * (lo - 0.5) + 0.02 * cos(3.0 * a + key);
  float settled = 0.5 + 0.5 * cos(a - 2.2 + key);
  float w = 0.02 + 0.06 * settled;
  float fw = w + 0.4 * aa;                                                // widen under a pixel,
  float dep = exp(-sq(d / fw)) * (0.4 + 0.5 * settled) * w / fw;          // keep the energy
  for (int k = 1; k <= 4; k++) {                                          // receding steps
    float dk = d + float(k) * (0.046 + 0.012 * sin(2.0 * a + key));
    dep += 0.35 * exp(-sq(dk / (0.006 + 0.4 * aa))) * smoothstep(0.35 + 0.03 * float(k), 0.64, lo);
  }
  float inner = 1.0 - smoothstep(-0.04, 0.0, d);
  float xtal = smoothstep(0.56, 0.85, noise(q * 87.0 + key)) * inner;     // crystal rafts
  return clamp(dep + 0.3 * xtal + 0.05 * inner, 0.0, 1.0);
}
// hard water on dark glaze: albedo mix(base, chalk 0.75, dep); roughness mix(0.08, 0.5, dep)
```

## Knobs
- Rim width 0.02-0.08 radius; ring count 0-4; Δ 0.03-0.06; veil 0.03-0.08; crystal threshold.
- A splash = one main stain, 2-3 neighbours and 10-15 small satellites scattered along one lane.
- Hard water: chalky white deposit, rougher. Coffee and tea: brown, darker rim via absorption. Plaster leak: ochre fill,
  dark tide line, white salt beyond.

## Cost
Low: two noise calls and a short loop per pixel, skipped outside 1.2 radii; bake many stains into one texture for a
whole surface.

## Pitfalls
- Filled discs or perfect circles; the same strength all round.
- Albedo only: on glossy dark surfaces the mark shows mostly as **roughness** (dull ring in the reflection).
- Rims thinner than a pixel flicker; widen by the footprint and scale by `w / fw` (`closeup.md` §12).

## How to verify
Under the lookdev rig with a bright reflection: the rim reads dull in the highlight, the centre stays glossy. Orbit:
no shimmer on the rims. A viewer should name it "dried water", not "spots".
