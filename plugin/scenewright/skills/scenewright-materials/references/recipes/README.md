# Recipes — scenewright-materials

Read this when: you are building one specific object or effect and want a proven recipe for it. Open only the recipe
whose keywords match; general principles stay in the topic files under `references/`.

Each recipe is one file of at most 80 lines with the same sections: **When to use**, **Principle and why**,
**Minimal code**, **Knobs**, **Cost**, **Pitfalls**, **How to verify**. Numbers in a recipe are starting points: tune
them in the scene's own check rounds, never treat them as a fixed look. Cost is for an integrated-GPU laptop at
DPR ≤ 1.5: low (well under 1 ms), medium (1–3 ms), high (more; small screen areas only).

| Recipe | Keywords | What it gives | Cost |
|---|---|---|---|
| [brushed-anisotropic-fake](brushed-anisotropic-fake.md) | brushed metal, turned knob, dial, coin, impostor, SDF UI, stretched highlight | Brushed or turned metal on made-up normals by squashing one normal component | low |
| [liquid-metal-bands](liquid-metal-bands.md) | chrome button, liquid metal UI, molten metal, hero strip, pointer dent, ripple | Chrome as a reflected code-built environment through capsule normals with a slow drift and a pointer dent (stylized 2D, not lit 3D metal) | high |
| [moss-on-limbs](moss-on-limbs.md) | moss, branch, root, log, trunk, tube, damp edge, drips | Moss cover by facing with a steep-side fallback, torn rim, drips, bald patches, damp band, volume | medium |
| [satin-weave](satin-weave.md) | satin, silk, ribbon, lining, kimono, glossy fabric, weave | N-end satin tie layout, float bulge, anisotropic shine along the warp | low |
| [sawn-plank-wood](sawn-plank-wood.md) | plank, floorboard, deck, beam, table top, timber, wood grain, cathedral | Flat-sawn grain from a plane cutting concentric rings, one log cut per plank | low |
| [stylized-dispersion-glass](stylized-dispersion-glass.md) | stylized glass, beads, crystals, glass particles, glass UI, prism fringes | Screen-space refraction with three IORs, Fresnel rim, haze; for stylized scenes only | low |
| [texel-art-textures](texel-art-textures.md) | texel art, pixel 3D, isometric diorama, low-res textures, retro 3D, voxel look, one material | Tileable 64×64 code layers in one array texture, nearest albedo with linear-height bump, one world material by vertex attributes | low |
