# Hard materials: metal, stone, brick, concrete, wood, ceramics, plastic

Read this when: the surface is metal, brick, stone, concrete, wood, porcelain or plastic.

Contents
1. Bare, brushed, painted and rusty metal
2. Brick and mortar
3. Stone and concrete
4. Wood (planks, cutting boards, furniture)
5. Ceramics (glazed porcelain, terracotta)
6. Plastic and rubber
7. Workshop floor paint (epoxy)
8. Recipes for hard materials

Each section: layers, physical values (numbers in `templates/physical-values.js`), patterns (`noise-patterns.md`),
damage (`weathering.md`), and "looks fake when". These are **easy** in code; in the moss-brick/rusted-steel demo the
with-skill version won clearly.

---

## 1. Metal

- **Bare:** metalness 1, albedo = F0 (iron ~0.53 grey, aluminium 0.91, copper red-orange, gold warm yellow). With no
  diffuse, metal goes dark in a dark env: **it needs an env with lights** (`scenewright-lighting` `envFromPanels`).
- **Varying roughness** (wipes, fingerprints, dull patches, scratches) decides realism; one value looks like CGI metal.
- **Brushed:** anisotropy (`layered.md` §5) plus one-direction scratches.
- **Painted:** paint is dielectric (metalness 0), roughness 0.3-0.6, a clear layer for car paint; chips show metal or
  primer (grey, red lead) via `weathering.md` §3; plate edges, rivet heads and hole rims chip first.
- **Rust:** dielectric, red-brown to orange, roughness 0.8-0.95, height **builds up** (swelling, flakes), grainy, streaks
  running down; young (orange, thin) and old (dark brown, scaly) mixed by noise.
- **Copper, brass:** brown tarnish with age, green patina (dielectric, turquoise, rough) in crevices and on upward faces,
  handled spots polished.
- **Hammered:** each blow is a tool face pressed in; where blows overlap the deeper one wins, so facets meet on ridges.
  Take the minimum over blows (order-independent), never blow-by-blow dents with rims: `recipes/hammered-metal.md`.
- **Pattern-welded (Damascus):** a 3D layer field built from the forging steps, sliced by every face:
  `recipes/damascus-steel.md`. **Metallic car paint:** `recipes/metallic-flake-paint.md`.

*Looks fake when:* metal has a diffuse colour; rust is shiny; paint chips evenly over the plate; rust streaks do not run
down.

## 2. Brick and mortar

1. Grid `rows × cols`, odd rows offset half a brick, size in metres (common 220 × 105 × 60 mm, UK 215 × 102.5 × 65 mm)
   (`noise-patterns.md` §4).
2. `id = hash(cell)` per brick: 3 red-brown tones, an occasional dark overfired or faded brick.
3. Mortar width wobbles with fbm; joints recessed 2-5 mm.
4. Large soft colour variation, pits `smoothstep(0.7, 0.8, fbm)`, soot patches, efflorescence near the foot of the wall;
   chipped edges and corners **show a fresher, brighter orange-red core**.
5. Height: mortar low, bricks high with per-id variation; small Voronoi chips at corners.
6. Roughness: mortar 0.95, brick 0.8-0.9, glazed brick much lower.
7. **Moss** in joints, on ledges and upward faces, at the foot of the wall, with real volume (`weathering.md` §8).

*Looks fake when:* every brick one colour; ruler-straight joints; moss spread evenly over faces; flush joints (no shadow
in them under raking light).

## 3. Stone and concrete

- **Stone:** layered rock (`noise-patterns.md` §6); granite as small multicoloured Voronoi grains, roughness 0.5-0.8,
  polished 0.1-0.2; marble veins as strongly warped fbm thresholded thin, with **slight translucency** (`layered.md` §4).
- **Pebbles, gravel:** real shapes (procedural `geometry.md`), material with mottling and cavity.
- **Concrete:** grey 0.25-0.4 linear; small air holes (thresholded Voronoi F1); formwork stripes and seams; dark streaks
  from edges; hairline cracks (very thin thresholded Voronoi F2 − F1, warped); roughness 0.85-0.95.
- **Asphalt:** very dark (0.04-0.08 new, lighter with age), lighter exposed aggregate, rough; oil stains, tyre tracks.

## 4. Wood

- Grain: `noise-patterns.md` §5. Species colour: oak yellow-brown, walnut dark brown, pine pale yellow with knots.
- **Knots:** rings bend around a point (an attractor field offsetting `r`); dark core, possibly cracked.
- **Cutting board** (pizza-studio demo): flat-sawn light wood (oak, teak, acacia), roughness 0.6-0.8, mild
  **anisotropic grain**; **knife marks** as thin short straight grooves in many directions, concentrated in the middle and
  darker (water and food soak in). They are the board's **identifying feature** and must read at zoom 1, which takes
  **thousands** of marks (old faint, new lighter), not a few dozen deep ones; in the materials lookdev tests a board with
  about 2,600 visible marks was graded "more detailed". Add **rounded, lighter worn edges**, water and food stains, and
  end grain at both ends that shows rings and is more porous and darker than the face.
- **Varnished or oiled:** clearcoat (`layered.md` §2), worn at edges and touch points.
- **Outdoor:** silver-grey, cracks along the grain, raised grain.

*Looks fake when:* grain is straight even stripes; end grain matches face grain; wood shines like plastic.

## 5. Ceramics

- **Glazed porcelain:** the glaze is a clear coat (clearcoat 1, roughness 0-0.05) over an off-white diffuse body
  (albedo ~0.8, roughness 0.3-0.5); crisp env reflections showing the softbox; glaze pools in hollows (foot, inner rim),
  slightly darker and bluish; a thin glaze ring at the rim or an unglazed rough foot ring.
  - **Very faint glaze ripple:** a real highlight is never a perfect dot, yet the glaze is **smooth**. The ripple should
    show only as a slight wobble in the reflected light shape, never as bumps in diffuse light or at zoom 1. Start below
    about 0.5° of normal deviation, wavelength a few cm, on `clearcoatNormalMap` only.
  - **Three.js clearcoat ignores the body `normalMap`** (without `clearcoatNormalMap` the glaze is perfectly flat;
    three.js issue #12867). A "bumpy" plate therefore almost always comes from a **normal or bump on the body**, or body
    specular not reduced under the glaze. Body: normal ≈ 0, roughness ~0.4, `specularIntensity` 0.3-0.5 so the sharp
    highlight comes only from the glaze.
    *Why:* in the materials lookdev tests the with-skill plate was "not smooth, a bit bumpy" and lost to one with no
    ripple; with the ripple moved to `clearcoatNormalMap` only, the complaint went away.
  - Thin porcelain glows slightly in backlight.
- **Terracotta (unglazed):** orange-red, very rough (0.85-0.95), porous, much darker when wet.

*Looks fake when:* porcelain is uniformly glossy white plastic; no separate coat (blurry instead of sharp highlight); a
dark env leaves nothing to reflect.

## 6. Plastic and rubber

- Plastic: dielectric, F0 ~0.04, moderate saturation (maximum "toy" saturation looks fake). Glossy 0.1-0.3; matte housings
  0.5-0.7 with mould texture (fine even noise); thin translucent plastic (milk bottles, caps): `layered.md` §4.
- Rubber: very dark (0.02-0.05), roughness 0.7-0.9; dust fades upward faces.

## 7. Workshop floor paint (epoxy)

Patches with the glossy coat intact and patches worn matte; matte "walking lanes" (fbm stretched along one axis);
scratches in many directions; lines bent gently by sin (`noise-patterns.md` §4); black tyre marks; spreading oil stains
with light iridescence (`layered.md` §7).

## 8. Recipes for hard materials

Sawn planks whose grain comes from tree rings cut by a plane, one pith per plank: `recipes/sawn-plank-wood.md`.
Brushed metal streaks on a fake (2D) sphere or knob: `recipes/brushed-anisotropic-fake.md`. Hammered metal:
`recipes/hammered-metal.md`. Damascus steel: `recipes/damascus-steel.md`. Flake car paint: `recipes/metallic-flake-paint.md`.
Crackle glaze and crazing: `recipes/crackle-under-glaze.md`, `recipes/hierarchical-cracks.md`. Index: `recipes/README.md`.

