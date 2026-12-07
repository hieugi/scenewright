# Hammered metal: overlapping blows that meet on ridges

Read this when: a hand-raised copper pot, a planished silver bowl, a hammered brass tray, beaten tin or a dimpled
pewter cup needs facets that read as hammer blows.
Owner: scenewright-materials. Related: `families-hard.md` §1 (metal), `closeup.md` §3 (faceted reflections sparkle),
`noise-patterns.md` §2 (Voronoi).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`sculpt/lib/05_hammered.glsl` (facet as a pressed tool face, order statistics of the two lowest facets, courses,
defaults); code and the soft minimum written for scenewright.

## When to use
Any metal shaped by hand blows, seen close enough that the reflection breaks into facets. Far away a little roughness
variation is enough.

## Principle and why
- A blow presses a rigid tool face into the sheet; inside the contact patch the metal takes the face's shape:
  `f = −depth · max(0, 1 + tilt·x − shape(r))`, `r` in contact radii. Ball peen: `shape = r²` (bowl). Planishing:
  `shape = r²·(0.5 + 0.5·r²)` (crowned, flat in the middle).
- **Where two blows overlap, the deeper face wins**: height = the lowest facet, so neighbouring facets meet on a clean
  ridge where their surfaces cross. Applying blows one by one with a raised rim each leaves arcs of old rims across
  later dents; the minimum is **order-independent** and never does.
- Smooth only between the two lowest values `m1 ≤ m2` (order statistics, continuous) and put the displaced metal on the
  ridge: `h = softmin(m1, m2) + pile · depth · exp(−((m2 − m1) / (0.3·depth))²)`.
- Each facet is exactly 0 at its own contact edge, so blows outside the 3×3 neighbourhood add nothing: no cell seams.
- Blows follow **courses** like brickwork (alternate rows offset half a pitch); `course` 0 = random, 1 = regular.

## Minimal code
```glsl
float hammered(vec2 p, float depth) {             // p in blow pitches
  float m1 = 0.0, m2 = 0.0;                       // the unstruck sheet is a facet at 0
  float row = floor(p.y);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 cell = vec2(floor(p.x - 0.5 * mod(row + float(j), 2.0)) + float(i), row + float(j));
    vec4 h = hash42u(cell);                       // integer hash, closeup.md §10
    if (h.w > 0.97) continue;                     // density
    vec2 c = cell + vec2(0.5 + 0.5 * mod(cell.y, 2.0), 0.5) + (h.xy - 0.5) * 0.3;
    float R = 0.9 * (1.0 + 0.25 * (h.z - 0.5) * 2.0);
    vec2 d = (p - c) / R; float r2 = dot(d, d);
    float shape = mix(r2, r2 * (0.5 + 0.5 * r2), 0.5);
    float f = -depth * (1.0 - 0.4 * h.w) * max(0.0, 1.0 + 0.25 * (h.x - 0.5) * d.x - shape);
    if (f < m1) { m2 = m1; m1 = f; } else if (f < m2) m2 = f;
  }
  float k = 0.15 * depth;                         // ridge rounding
  float soft = m1 - k * log(1.0 + exp(-(m2 - m1) / k));   // log-sum-exp soft minimum
  return soft + 0.04 * depth * exp(-sq((m2 - m1) / (0.3 * depth)));
}
```
Bake it (tileable: wrap `cell.x` by the pitch count) or run it in the shader with the surface gradient for the normal
(`closeup.md` §9).

## Knobs
- Contact radius 0.6-1.0 pitch (± 25 %); depth ± 40 %; `face` 0 ball peen .. 1 planishing; tilt 0.25 elongates blows.
- Ridge rounding 0.1-0.3 of depth; pile 0.02-0.06; density 0.9-1; on a vessel lay courses by latitude.
- Roughness: facet floors polished by the hammer face (0.15-0.25), ridges and unstruck sheet as before (0.3-0.4).

## Cost
Low baked; low-medium live (9 cells, no sorting).

## Pitfalls
- Dents added one after another (sum or sequential min with rims): concentric arcs across facets.
- Equal size and depth: reads as a golf ball or a tiled texture.
- Mirror-smooth facets on fine pitch shimmer while orbiting: specular AA (`closeup.md` §3).

## How to verify
Product rig with strip lights: the reflected strip breaks into short segments, one per facet, with bright lines on the
ridges; no arcs inside a facet. Orbit: segments slide, no flicker.
