# Glass and liquids

Read this when: the object is glass or a liquid: labels, the cheap path, transparent shadows.

Contents
1. What makes glass look real
2. Three.js parameters for glass
3. Liquids
4. Labels, corks, necks, bases
5. Cheap path for the light profile and moving scenes
6. Shadows of transparent objects (with `scenewright-lighting`)
7. Traps
8. Verification
9. Stylized glass with dispersion (cheap screen-space)

---

In the pizza-studio demo the viewer called glass and liquid "quite bad (the bottle is the worst object in the
scene)": one version used fixed transparency with no refraction, the other faked glass with an additive reflection layer
and its coloured liquid cast no shadow. The `glass-bottle-olive-oil` eval case checks the rules below.

## 1. What makes glass look real, in order

1. **Fresnel reflection:** grazing edges reflect strongly, the face-on middle is nearly clear (F0 about 0.04). The
   reflections must show **the room's actual lights**: an env built from softbox panels with `envFromPanels`
   (`scenewright-lighting` `rigs.md` §1). Long vertical highlights down the body are how glass is recognised.
2. **Refraction:** the background bends, shrinks and flips through the round body; edges go very dark or bright from total
   internal reflection.
3. **Wall thickness:** walls 2-4 mm, base 5-10 mm; grazing edges show a denser-coloured band. Tinted glass is dark at the
   edges, light in the middle.
4. **The liquid is a separate volume**, coloured by thickness (§3).
5. **A faint coloured shadow** with a caustic spot (§6).

## 2. Three.js parameters for glass

`MeshPhysicalMaterial`: `transmission: 1`, `ior: 1.5`; `thickness` = **path length through the glass** in metres (about
2 × wall for a hollow bottle, the diameter for solid glass); `roughness` 0-0.05 new, 0.1-0.3 frosted;
`attenuationColor`/`attenuationDistance` for tinted glass; `color` white (it tints regardless of thickness, so looks
flat); `specularIntensity` 1; `envMapIntensity` matching the other objects.

Mesh: a **shell with real thickness** (two-sided lathe or closed mesh), not a thin cylinder; `side: FrontSide` for a
closed shell; ≥ 64 segments around so highlights do not kink.

**The approach that survived testing** (both runs in the materials lookdev tests found it; the viewer liked the
with-skill bottle):
- **glass as two blended layers** on one closed shell: a **multiply** layer that darkens and tints what is behind
  (stronger at the edges) and an **additive** layer that only reflects the softbox env. Each draws back faces, then front
  faces; one multiplies and one adds, so order does not matter;
- **the liquid uses standard `transmission`** (`ior`, `thickness` about the inner diameter, attenuation over a few cm).

Reason (r170 `WebGLRenderer.renderTransmissionPass`): a transmission object refracts an image containing only **the
background, opaque objects and back faces of `DoubleSide` transmission objects**; `transparent` objects and front faces
of other transmission objects are missing. So thin glass (which barely bends light) is a reflection-only blend layer, and
thick volumes (the oil) use `transmission`.
- Below the liquid level the **inner wall barely reflects** (glass and liquid IOR 1.5 vs 1.33-1.47): drop it where
  submerged, keep it above.
- `renderer.transmissionResolutionScale` exists only from r172; in r170 the transmission image is screen-sized.

**Do not hand-write the refraction ray** (patching `transmissionRay` into a "lens"). The with-skill run that did was
graded "the oil's refraction is wrong, it wouldn't be that strong and clear, you can see the whole label on the outside";
the standard-`transmission` run was praised for its oil. Through oil the background should **blur and tint**, slightly
distorted; the front label must not appear large and sharp inside the oil.

If the liquid does not show through the wall (draw order varies by version), **check in the lookdev room**, then make the
liquid partly opaque (absorbing colour, low or zero `transmission`, low roughness) or draw it opaque and let the glass
refract it.

## 3. Liquids

- **Separate volume:** a closed mesh about 0.5 mm inside the inner wall (no z-fighting); flat top with a **meniscus**
  climbing 1-2 mm at the wall, mirror-like from above.
- **IOR:** water 1.33, olive oil ~1.47, wine ~1.34, honey ~1.49 (`physical-values.js`).
- **Colour from absorption by thickness:** olive oil yellow-green, deeper in the middle; red wine near black in the
  middle, purple-red at the edge. A flat colour is the first sign of fake liquid.
- **Opaque liquids** (milk, juice, sauces): approximate scattering instead of `transmission` (`layered.md` §4); soft glow,
  slightly clear edges.
- **Foam:** a separate opaque off-white rough top volume with Voronoi `F1` bubbles in height. Rising bubbles: instanced
  small spheres with hollow-glass material (`ior` 1/1.33, or Fresnel reflection only).
- **Condensation:** instanced flattened hemispheres outside, refracting or reflecting, denser over the cold liquid; large
  drops run into streaks. Simpler: a Voronoi drop normal map plus low roughness over the liquid zone.
- **Ice cubes:** rounded boxes with bubbles and white cracks inside (3D Voronoi in local coordinates); melting rounds the
  edges.

## 4. Labels, corks, necks, bases

- The label is a **separate opaque mesh hugging the body** (0.2 mm out) with its own roughness (paper 0.6-0.8, glossy
  label 0.2-0.3); artwork from Canvas 2D (`bake-and-shade.md` §5); edges slightly wrinkled, a corner lifted.
- **Its inner face is plain paper** (or grey glue), and looking through the oil to the back shows exactly that face. Use
  **two meshes** (outer `FrontSide` with text; inner plain paper, `BackSide` or flipped normals, offset inward) or one
  material branching on `gl_FrontFacing`. A one-texture `DoubleSide` label shows mirrored text from behind.
  *Why:* both runs in the lookdev tests made this "fatal" mistake: the text on the inside of the back label showed
  through the oil, because the transmission pass draws opaque objects with their own `side` (§2).
- Corks and caps have real thickness: cork porous brown, roughness 0.9; metal caps metalness 1 with screw ridges.
- Neck ring; a punt in wine bottle bases. This thick glass refracts strongly and looks darker.

## 5. Cheap path for the light profile and moving scenes

`transmission` renders the scene an extra time per frame: fine for static scenes (redraw on camera change, with
accumulation), too heavy for moving scenes on an integrated GPU. Cheap path:
- hand-written Fresnel env reflection `F = F0 + (1 - F0)(1 - cosθ)^5`, plus light highlights;
- env refraction (`envMap` with `refractionRatio` on older materials, or `textureCube(refract(...))`): the real
  background does not bend, but it still feels like glass;
- Fresnel opacity `opacity = mix(0.1, 0.9, F)`, `transparent: true`, `depthWrite: false`, two meshes drawn `BackSide`
  then `FrontSide`;
- liquid: fake absorption by view thickness, approximated by `1 - |dot(n, v)|` on a cylinder (dark edges, light middle).

**Never a fixed transparency without reflection**: it looked the most fake in the pizza-studio demo.

## 6. Shadows of transparent objects (with `scenewright-lighting`)

Drawing them is `scenewright-lighting` `shadows-soft.md` §9; the material side states what is needed:
- **clear glass:** faint (about 10-30 % dark), darker at the rim than the middle, with a **caustic** spot in a round
  object's shadow;
- **coloured liquid:** shadow **tinted** by the liquid (olive oil casts yellow), darker with thickness, and the liquid
  **still casts a shadow** (the pizza-studio wine cast none);
- **opaque liquids, frosted glass:** nearly solid.

Hand over through `userData` and record in NOTES:
```
mesh.userData.shadowTint = [r, g, b]   // shadow colour (linear)
mesh.userData.shadowOpacity = 0.2      // darkness
mesh.userData.caustic = true
```

## 7. Traps

- Glass like clear plastic: roughness too high, no light reflections, no Fresnel.
- "Ghost" glass: correct transmission but an empty or dark env with nothing to reflect.
- Liquid with a flat colour, or coloured via `color` instead of absorption.
- Liquid touching or crossing the wall (z-fighting stripes).
- Bottle as a thin single cylinder: no dark rim, no thickness at the mouth.
- Label transparent like the glass, or poking into the body.
- Liquid invisible through the glass (§2).

## 8. Verification

In the lookdev room (`lookdev.md`): close-ups from 3 angles under all 3 rigs, **backlight** first for glass and liquid;
the grid floor shows refraction bending the lines. Ask the critic: are lights reflected down the body with edges brighter
than the middle; is the background bent; is the liquid darker where thick, lighter at the edges, with a meniscus; is the
shadow tinted with a bright spot; does the label read as paper?

## 9. Stylized glass with dispersion (cheap screen-space)

For stylized or UI glass (beads, pills, floating shapes), not realistic glass (§7 still applies there): sample the
background render target per colour channel through `refract` with slightly different IORs. Recipe:
`recipes/stylized-dispersion-glass.md`.

