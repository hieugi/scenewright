# Opal play of colour: Bragg domains that flash one by one

Read this when: precious opal, opal inlay, labradorite, moonstone-like flashes or a "gem with flashing colour patches"
must show colour that switches patch by patch as the stone tilts, not a rainbow film.
Owner: scenewright-materials. Related: `layered.md` §7 (iridescence: thin films, not this),
`crackle-under-glaze.md` (the depth-slice loop), `glass-liquid.md` (refraction, absorption).
Source: adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies),
`materials/lib/10_opal.glsl` (domain model, Bragg law with the in-stone half vector, spacing and width values) and
`minerals/lib/14_labradorite.glsl` (three-Gaussian wavelength-to-RGB, depth samples); code written for scenewright.

## When to use
Stones and inlays seen close, with a key light. Thin-film colour (oil, soap, heat tint) is `iridescence` instead.

## Principle and why
- Precious opal is packed silica spheres; where they crystallised, a **domain** (0.1-10 mm) acts as a stack of lattice
  planes with spacing `d`. It reflects one narrow band, `λ = 2 · n · d · cosθ` (n ≈ 1.45), and only in the **mirror
  direction of its planes**. So per domain: a plane normal `g`, a spacing `d`, and it lights up only when the in-stone
  half vector of light and view lies within a few degrees of `g`.
- Each domain has its own `g`, so at one view most domains are dark and a few flash; tilting switches them and shifts
  hue toward blue (cosθ falls). A uniform rainbow over the stone is the classic fake.
- Use the **in-stone** directions: refract view and light at the dome (`refract(−V, N, 1/n)`, `refract(−L, N, 1/n)`)
  before the half vector; outside directions put flashes at the wrong angles.
- Domains are 3D cells in object space, seen at several depths through the dome: sample K depths along the refracted
  view ray (`crackle-under-glaze.md`). Thin dark seams (potch) between domains.
- Labradorite: the same law with larger packets of parallel lamellae (blue-green dominant, broad sheets of flash).

## Minimal code
```glsl
vec3 bandRGB(float nm) {                       // rough three-Gaussian band -> linear RGB
  vec3 d = (nm - vec3(607.0, 532.0, 457.0)) / vec3(43.0, 35.0, 33.0);
  return exp(-0.5 * d * d);
}
vec3 opalFire(vec3 p, vec3 N, vec3 V, vec3 L, float size) {
  vec3 vi = refract(-V, N, 1.0 / 1.45), li = -refract(-L, N, 1.0 / 1.45);
  vec3 h = normalize(li - vi);
  vec3 fire = vec3(0.0);
  for (int k = 0; k < 3; k++) {                         // depth samples
    float z = (float(k) + 0.5) / 3.0 * 0.1 * size;
    vec3 q = (p + vi * z / max(-dot(vi, N), 0.26)) / size;
    vec4 cell = cell3D(q);                              // nearest cell: xyz hash, w = border distance
    vec3 g = normalize(vec3(0, 1, 0) + 0.42 * (cell.xyz * 2.0 - 1.0));  // plane normal near bedding
    float d = mix(150.0, 215.0, fract(cell.x * 7.13));  // spacing, nm
    float ang = acos(clamp(dot(h, g), -1.0, 1.0));
    float flash = exp(-sq(ang / 0.13)) * smoothstep(0.02, 0.05, cell.w);  // 0.13 rad width; potch seam
    fire += bandRGB(2.0 * 1.45 * d * max(dot(li, g), 0.0)) * flash * (1.0 - 0.25 * float(k)); // cos of incidence
  }
  return fire;                                          // x light radiance; add to the emissive term
}
```

## Knobs
- Domain size 1-5 mm; spacing range 150-215 nm (blue-green common, red rare), 200-245 nm (red-orange fire).
- Flash width 0.08-0.2 rad; plane spread 0.3-0.5; K 2-5; seam width; body colour (black potch 0.035, white 0.6).
- Light: multiply by the key light's radiance and shadow; with only an environment, use its brightest direction.

## Cost
Medium (K = 2) to high (K = 5): a 3D cell search per depth sample. Keep to small screen areas (jewellery, inlays).

## Pitfalls
- Outside half vector instead of the in-stone one: flashes at wrong angles, too wide.
- `cosθ` is the light's incidence on the planes (`dot(li, g)`), not `dot(h, g)`, which is ≈ 1 during every flash.
- Flash on every domain: neon mosaic. Most must be dark at any view.
- `bandRGB` is a rough approximation of a narrow spectral band; fine for looks, not for colour science.

## How to verify
Turntable under one key light: patches switch on and off independently and hue drifts blue as they tilt away; no
patch shows a smooth rainbow. Under a moving light the same happens without moving the stone.
