# Organic materials: food, plants, fabric, skin

Read this when: the surface is food, leaves, fabric or skin, or you need the limits of code for organic materials.

Contents
1. Food: general principles
2. Food table: each item differs by physical parameters
3. Recipes: tomato, cheese, crust, sausage, herbs
4. Leaves and plants
5. Fabric
6. Human and animal skin
7. Limits of code and how to tell the user

From **medium** (fabric, leaves) to **hard** (close-up food, skin). In the pizza-studio demo both versions of the food
were graded "passable but not yet usable". The eval cases `food-closeup-tomato-cheese` and
`studio-props-porcelain-wood-linen` exercise these recipes.

---

## 1. Food: general principles

- **Food nearly always lets light in** (fruit, cheese, dough, meat); without translucency it reads as plastic or wax
  (`layered.md` §4).
- **Wetness is reflection, not specular.** A wet or oily film is a separate **coat** (clearcoat through a mask, F0 2-4 %,
  low roughness) laid **in patches** (oil pools, wet cut faces); the base keeps high roughness and lower
  `specularIntensity` (about 0.3-0.5). Raising the whole surface's specular gives rubber or plastic.
  *Why:* Pixar's Ratatouille team found raised specular made food "rubbery, plastic" and food without inner light "hard"
  (beforesandafters.com, "Retro RenderMan: shading food for Ratatouille"); the with-skill food in the materials lookdev
  tests was faulted as "too glossy", "like plastic", "like cardboard".
- **Wetness and translucency must not wash out colour.** Flesh, cut faces and sauce keep the deep colour shown by
  `?debug=albedo`; wet highlights are small patches, translucency only lights thin edges.
  *Why:* in the lookdev tests the with-skill tomato slices washed out to pale pink "like sausage"; the no-skill run kept
  them deep red with clear seeds and won the food case.
- **Shape and distribution follow how the dish is really made**: mozzarella on pizza is torn melted pieces with sauce
  showing between, toppings uneven, every slice different. Shape is `scenewright-procedural`'s, but it decides whether the dish is
  recognised, so note it in the observation table (`observe-reference.md` §2).
  *Why:* the no-skill run's torn cheese read instantly as margherita; the with-skill run made one round disc.
- **Each piece shifts hue and value a few percent** by per-piece seed (Pixar did it for every grape).
- **Cooking varies colour:** spots near the heat (high points, edges) brown and char; hidden spots stay raw. Browning is
  a mask from height, convexity and noise.
- **"Appetising" comes from presentation lighting:** key from back-side or side, rim or backlight for oil and thin
  edges, slightly warm (`presentation.md` §3). The lookdev **backlight** rig is the decisive check.
- Small items sink into the base with AO at contact (`closeup.md` §4).

## 2. Food table

| Material | Roughness | What to build |
|---|---|---|
| Tomato (skin) | Very low (coat) | Glossy `clearcoat`, translucent red flesh, sharp highlight, fine wrinkles |
| Tomato (cut face) | Low, wet | Seed cavities with clear gel, opaque walls, pale seeds, juice |
| Onion | Medium | Slightly clear, rings, milky edges, strong translucency |
| Pineapple | Medium, wet | One-direction fibres (anisotropic normal), juicy |
| Sausage, grilled meat | Low in oil pools, high at charred edges | Curled edges, char, oil through a mask |
| Melted cheese | Medium, oily in places | Translucency, blisters, brown spots, strands |
| Herb leaves | Medium, waxy | Veins, backlit glow, slightly wilted edges |
| Crust, bread | High, matte | Flour dusting, char spots, air holes, browner toward the rim |
| Porcelain, wooden board | | `families-hard.md` §4-5 |

## 3. Recipes

**Tomato:**
- skin: `clearcoat` 0.5-0.8, `clearcoatRoughness` 0.12-0.25, `clearcoatNormalMap` from fine noise. Glossy but **not a
  mirror**: sharp yet slightly soft highlight, speckled at its rim.
  *Why:* `clearcoat` 1 with `clearcoatRoughness` 0.05 was graded "too glossy"; the moderate no-skill version "more real";
- flesh: red albedo (`physical-values.js`), roughness 0.4-0.5, strong red translucency (wrap 0.4-0.5 plus bright
  red-orange fast translucency);
- shoulder near the stem may keep some yellow-green; stem and calyx a separate rough green mesh with sheen;
- slice (separate mesh): gel with low `transmission` or strong scattering, roughness 0.05, slightly yellow-green; opaque
  red walls; small pale seeds **inside** the gel; wet only in patches; **real height** (seeds raised, gel sunk, walls
  above the gel), since a flat face reads as a print. The slice was the **worst part of both versions**: borders looked
  printed, jagged or dark-outlined. Make borders soft (gel blending into walls), seeds seen through the gel, and add fine
  cell texture; this is where the effort goes.

**Sauces, melted cheese, soft layers: avoid "plastic" and "cardboard"** (test comments: "the meat sauce can't reflect
like plastic"; "both sauces look like magazine cardboard"):
- matte base (roughness 0.5-0.8); gloss as **small separate oil spots** (Voronoi mask, a few mm) pooled in dips, not a
  clearcoat over everything;
- real thickness (a few mm), slumped edges, filling the base's dips, uneven cover;
- ingredient grain: meat sauce as irregular lumps (Voronoi + warp) each with its own darkness and roughness; tomato sauce
  with pulp; cheese with strands and bubbles;
- thick parts darker and more saturated, thin parts showing the base.

**Melted mozzarella:** off-white to pale yellow, translucent (wrap 0.3-0.4, warm yellow scatter); **blisters** in height
(inverted Voronoi F1, radius 3-15 mm) with **browned** tops (height mask → golden → dark brown), more browning near the
crust; roughness 0.35-0.5 with orange-tinted **oil** patches (0.1-0.2) in dips; flows partly over topping bases; strands
are separate geometry.

**Crust and bread:** air holes in the puffed rim (Voronoi); pale gold to brown with small black **char spots** on high
points (wood-fired leopard spotting); white **flour dusting** (pale sheen plus speckled light albedo), roughness 0.7-0.9;
porous, light, slightly translucent crumb.

**Sausage, pepperoni:** dark red with white fat specks (small Voronoi); edges **curl up** (geometry) and char black; the
cup pools oil (roughness 0.05-0.15 through a cavity mask, clearcoat through an oil mask).

**Basil, herbs:** deep green, waxy top (roughness 0.3-0.45), paler rougher underside; veins sunk on top, raised below.
**Veins, puffing between them and curled edges belong in the shape** (procedural `vegetation.md` §7); the normal map adds
only fine veins. In the pizza-studio demo a flat leaf with normal-map veins was "a fake leaf". Yellow-green backlit
glow; baked leaves darker, wilted, shrunk, oily.

## 4. Leaves and plants

- Top and underside differ (colour, roughness); veins; the **strongest translucency** of natural materials; edges may
  dry yellow. Shape, structure, density, canopy darkness: procedural `vegetation.md`.
- Bark: deep vertical cracks (stretched Voronoi), moss and lichen on the damp side (`weathering.md` §8).
- Petals: thin, strongly translucent, fine veins, light sheen.
- **Alpha-cut leaf and grass cards:** mipmaps must **preserve coverage** (rescale alpha per level so the fraction above
  the cutoff matches the base level). *Why:* ordinary mips drop alpha below the cutoff and distant canopy vanishes; in the
  realistic forest-flight test scene this was first blamed on the shader and took many captures to find.
- **Kill sun specular on cards with fake normals when looking toward the sun** (e.g. fade out when dot(V, H) < 0.45) and
  keep roughness high (~0.85). *Why:* grazing Fresnel on an "upward" fake normal reflects about 6× the sun; in the same
  scene whole grass clumps turned cream-white when flying into the sun.
- **Translucency only where that leaf gets direct sun**, read from the scene's shared opacity map (`scenewright-lighting`
  `shadows-outdoor.md` §11), not through several canopy layers.

## 5. Fabric

- Weave at the right scale (`noise-patterns.md` §5): linen coarse plain weave with irregular slubby threads; cotton finer.
- **Sheen** makes it read as fabric (`layered.md` §3); without it, paper or matte plastic. Roughness 0.7-1, metalness 0.
- Folds are geometry (procedural); linen creases into many small sharp folds. Frayed cut edges; seams as thin raised bands
  with needle holes.
- Wet fabric: much darker, no sheen, maybe slightly see-through. Prints and embroidery follow the weave, not printed flat.

**Linen** (eval case `studio-props-porcelain-wood-linen`): grey-beige or off-white, irregular threads visible close up,
creases, warm faint sheen, frayed edges.

## 6. Human and animal skin

**Hard**: stylised or at a distance is fine; up close, state the limits (§7).
- Human skin: strong red translucency (red radius 1-3 mm); a thin oily layer (two-lobe specular, sharp and soft); pores and
  fine wrinkles in the normal; redder cheeks, nose, ears, knuckles; albedo in the real range for the tone
  (`physical-values.js`), **not saturated**.
- Leather: moderate roughness, grain (warped Voronoi), polished at folds.
- Fur and hair: strong two-lobe anisotropy (simplified Marschner), separate geometry; out of scope for now.

## 7. Limits of code and how to tell the user

Materials are code only (`approach.md` §1). For hard materials, push as far as possible and **be honest** before starting
and at delivery: what works, what still looks fake very close up. For food, spend effort on slices (soft borders, seeds
in the gel), sauce and cheese (thickness, grain, patchy oil) and presentation lighting (`presentation.md`). When shape and
surface are both hard (a cake, an animal), the user may choose a model through `scenewright-models`; its materials are fixed in
code per `approach.md` §5.
