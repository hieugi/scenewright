# Moss on limbs, roots and logs: cover by facing, ragged rim, damp edge

Read this when: branches, roots, fallen logs, tree trunks, pipes or any tube-like shape need moss that grows where it
would, with a torn rim, drips down the sides and real volume.
Owner: scenewright-materials. Related: `weathering.md` §1 (cause first) and §8 (moss tone, sheen, backlight),
`physical-values.md` (moss albedo is an **estimate**, linear ≈ 0.09 / 0.11 / 0.02), `closeup.md` §2 (detail layer);
moss fibres as instanced blades: `scenewright-procedural` `references/recipes/fur-parting.md`.

## When to use
Curved organic surfaces where "normal.y" alone fails: on a near-vertical trunk or the side of a root every point has
`n.y ≈ 0`, so a pure up-facing rule leaves the trunk bare or paints it in a uniform band.

## Principle and why
- **Cover by facing, with a fallback on steep parts.** Flat and gently sloped tops take moss by `n.y` (water and spores
  settle there). Where the surface is steep, blend to a **damp-side direction**: the side away from the sun by default
  (`weathering.md` §8). For a presentation shot you may choose the side toward the key light so the moss reads; say so in
  NOTES, it is a staging choice, not physics.
- **Shape the rim with world-space noise, three kinds:** fine fbm for a torn, fibrous rim; noise stretched vertically
  (low frequency in `y`) that adds cover on side faces only, giving **tongues that run down**; low-frequency noise that
  removes cover in places, giving **bald patches**. World space keeps the pattern continuous across separate meshes.
- **A dark damp band on the bark just outside the moss**: moss holds water and stains its neighbour. Without it the moss
  looks pasted on.
- **Volume:** push vertices out by cover × lump noise (millimetres to a couple of centimetres), so the silhouette bumps.

## Minimal code
```glsl
float mossCover(vec3 pw, vec3 n, vec3 dampDir, out float raw) {
  float steep = 1.0 - smoothstep(0.25, 0.65, abs(n.y));
  float face  = mix(n.y, dot(n, dampDir), steep);
  float rim   = fbm(pw * 22.0) - 0.5;                              // torn edge
  float drip  = max(fbm(pw * vec3(10.0, 1.2, 10.0)) - 0.45, 0.0) * steep; // runs down the sides
  float bald  = smoothstep(0.55, 0.72, fbm(pw * 1.7 + 4.0));
  raw = face + 0.22 * rim + 0.5 * drip - 0.7 * bald;
  return smoothstep(0.30, 0.42, raw);
}
// bark: col *= 1.0 - 0.3 * smoothstep(0.18, 0.30, raw) * (1.0 - cover);   // damp band at the rim
// moss: albedo and roughness by thickness and damp, weathering.md §8; vertex: pos += n * cover * lump * 0.012;
```

## Knobs
Threshold 0.3–0.45 (amount); rim frequency 15–40 per metre; drip strength 0.3–0.8; damp band 20–40 % darker; moss
roughness 0.8–0.9; displacement 2–20 mm by scale.

## Cost
Low to medium: four fbm calls per pixel. Bake the cover into a vertex attribute or a texture for static scenes.

## Pitfalls
- One uniform moss green: tone must vary with thickness and damp (`weathering.md` §8).
- Noise in UV space: seams at every mesh and UV cut. Use world (or object) space.
- Moss on the sunny top of a dry branch with no reason: cause first (`weathering.md` §1).
- Drips that run up: stretch the noise in `y`, and only on steep parts.

## How to verify
Clay plus moss under the outdoor rig: moss on tops and the damp side, tongues downward, bald patches, a darker band at
the rim; orbit around a vertical trunk: no band of constant width.
