# Recipes — scenewright-materials

Read this when: you are building one specific object or effect and want a proven recipe for it. Open only the recipe
whose keywords match; general principles stay in the topic files under `references/`.

Each recipe is one file of at most 80 lines with the same sections: **When to use**, **Principle and why**,
**Minimal code**, **Knobs**, **Cost**, **Pitfalls**, **How to verify**. Numbers in a recipe are starting points: tune
them in the scene's own check rounds, never treat them as a fixed look. Cost is for an integrated-GPU laptop at
DPR ≤ 1.5: low (well under 1 ms), medium (1–3 ms), high (more; small screen areas only).

Helpers that recipes call without defining: `sq(x)` is `x * x`; `hashNM(p)` / `hashNMu(p)` take N components and
return M values in [0, 1), from any `sin`-free hash (`u` = integer-based such as PCG; see `closeup.md` §10).

| Recipe | Keywords | What it gives | Cost |
|---|---|---|---|
| [brushed-anisotropic-fake](brushed-anisotropic-fake.md) | brushed metal, turned knob, dial, coin, impostor, SDF UI, stretched highlight | Brushed or turned metal on made-up normals by squashing one normal component | low |
| [crackle-under-glaze](crackle-under-glaze.md) | crackle glaze, celadon, crazed resin, epoxy, bubbles in glaze, cracked ice, parallax depth | Baked cracks and bubbles sampled at several depths along the refracted view ray, front-to-back, deeper fainter | low |
| [damascus-steel](damascus-steel.md) | Damascus, pattern-welded, knife blade, sword, twist, ladder, raindrop, etched steel | Layer field from the forging steps as inverse maps, sliced by every face, box-filtered by footprint | medium |
| [drying-ring-stains](drying-ring-stains.md) | water marks, hard water, coffee ring, tide line, dried drops, limescale, watercolour edge | Deposit at the pinned rim of a noisy drop outline, receding rings, crystals inside the rim, tide line on porous | low |
| [hammered-metal](hammered-metal.md) | hammered, planished, beaten copper, raised bowl, dimpled metal, peen marks | Blows as pressed tool faces, minimum of the two lowest with ridges where facets meet, laid in courses | low |
| [hex-tiling](hex-tiling.md) | tiling, visible repeat, texture repetition, floor, wall, terrain, stone, sand, plaster, large surface | One baked tile sampled on a random triangle lattice: three rotated, offset samples blended without seams or repeat | medium |
| [hierarchical-cracks](hierarchical-cracks.md) | mud cracks, dry lake bed, crazing, alligator paint, cracked varnish, crème brûlée, T-junctions | Crack generations reseeded per older cell and clamped by its border, narrower and shallower each time (CPU bake) | low |
| [liquid-metal-bands](liquid-metal-bands.md) | chrome button, liquid metal UI, molten metal, hero strip, pointer dent, ripple | Chrome as a reflected code-built environment through capsule normals with a slow drift and a pointer dent (stylized 2D, not lit 3D metal) | high |
| [metallic-flake-paint](metallic-flake-paint.md) | car paint, metallic paint, flakes, glitter, sparkle, clearcoat, pearl | Object-space 3D flake cells with tilted normals under a smooth clear coat, fading to the mean below a pixel | medium |
| [moss-on-limbs](moss-on-limbs.md) | moss, branch, root, log, trunk, tube, damp edge, drips | Moss cover by facing with a steep-side fallback, torn rim, drips, bald patches, damp band, volume | medium |
| [opal-play-of-colour](opal-play-of-colour.md) | opal, labradorite, play of colour, gemstone flash, Bragg, fire opal | Domains with their own lattice planes flashing one hue near their mirror angle, seen at several depths | high |
| [satin-weave](satin-weave.md) | satin, silk, ribbon, lining, kimono, glossy fabric, weave | N-end satin tie layout, float bulge, anisotropic shine along the warp | low |
| [sawn-plank-wood](sawn-plank-wood.md) | plank, floorboard, deck, beam, table top, timber, wood grain, cathedral | Flat-sawn grain from a plane cutting concentric rings, one log cut per plank | low |
| [stylized-dispersion-glass](stylized-dispersion-glass.md) | stylized glass, beads, crystals, glass particles, glass UI, prism fringes | Screen-space refraction with three IORs, Fresnel rim, haze; for stylized scenes only | low |
| [texel-art-textures](texel-art-textures.md) | texel art, pixel 3D, isometric diorama, low-res textures, retro 3D, voxel look, one material | Tileable 64×64 code layers in one array texture, nearest albedo with linear-height bump, one world material by vertex attributes | low |
