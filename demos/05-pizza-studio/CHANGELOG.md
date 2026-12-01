# Changelog — 05 · Pizza advertising studio

Two review rounds, newest first. The page in this folder is round 1 (pure code); round 2 used models the person supplied
and is not published. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 2 (not published) — scenewright-director v0.18 with scenewright-models, scenewright-lighting, scenewright-materials

### Changes
- Same brief rerun with the whole kit: a user-supplied scanned broccoli pizza plus scanned onions and tomatoes
  (`scenewright-models`, 189 MB of source OBJ/PNG → 6.1 MiB of GLB), a wine bottle and a poured glass added to retest glass and
  liquid, real-unit lighting, baked soft shadows, two-layer glass with coloured caustic decals.

### Review
- "Passable". Onion skin blotchy (the source model was not), basil looked fake (no veins, no curled edges), tomatoes
  clearly wrong and worse than the code-only tomato from a `scenewright-materials` A/B, wine bottle and glass only acceptable for a
  light scene.
- Using models made some objects worse than code and others only slightly better.
- No A/B; stopped after one round at the reviewer's request.

### Skill updates
- `scenewright-procedural` `references/vegetation.md` §7 (new in v0.18.2): leaves seen up close are geometry — outline per species,
  main and secondary veins sunk into the shape, the blade bulging between veins, curled edges, a stem, arranged in
  clusters.
- `scenewright-materials` `references/families-organic.md` §3 (v0.18.2): the basil recipe uses that geometry; the normal map adds only
  fine veins.
- Test case `pizza-studio-kit` in `scenewright-director` `evals/`.

## Round 1 — scenewright-procedural v0.9

### Changes
- Everything in code: 103k-vertex pizza top (sauce, cheese mask, Worley blisters with browning, cheese rising around
  toppings), instanced toppings sunk into the cheese, patched `MeshPhysicalMaterial` with per-material surface functions,
  static 2048² key shadow, PMREM environment built from the visible softbox/umbrella/reflector. This is the page in this
  folder.

### Review
- Blind A/B against a no-skill build. Food materials: with skill slightly better. Shadows and table styling: no-skill
  slightly better. Overlaps: fewer in the with-skill build (the no-skill build had objects interpenetrating and a camera
  that passed through the lamp).
- Overall "passable, not yet usable" for an ad shot; lighting and shadows weak; glass and liquid poor, the oil bottle was
  the worst object in the scene. Close-up food still read "CG" in both builds.
- Problems pointed at: shadows that did not stick to objects on the table; the shadow of the tomato vine fell through the
  tabletop onto the floor (the tabletop did not cast shadows); the pizza was not cut.
- Auto-graded 7/9 with skill vs 6/9 without; 202k vs 172k tokens, ~23 min each.

### Skill updates
- `scenewright-procedural` `references/scene-assembly.md` §1–§4 (new in v0.10.0): every object has a collision footprint recorded
  per part at build time, placement on supports is computed, automatic overlap check (`?check=1`), prop composition; the
  same data drives camera collision.
- `scenewright-procedural` `references/threejs.md` §5 (v0.10.0): indoor and product shadows; and the old `references/materials.md`
  §11 (v0.10.0): glass and liquid (that file moved to `scenewright-materials` in v0.16.0; see below).
- `scenewright-procedural` `references/camera.md` §7: anything you can look into needs real insides, e.g. a cut slice (the plugin
  changelog does not give the version).
- `scenewright-models` (new skill, v0.11.0) came out of this round, because code-drawn food and glass were not good enough for an ad
  shot; `SKILL.md` step 1 lets the person choose the model source.
- `scenewright-lighting` (new skill, v0.14.0; this scene is one of the three named reasons for the split):
  `references/shadows.md` §2–§7 and §9 (every solid object casts, occluders are closed volumes, tight frustum, bias,
  contact shadows and support AO, soft shadows by source size, shadows of transparent objects), `references/rigs.md` §1
  (product and food: large key softbox, fill, rim, darker background, reflections matching the lights visible in the
  room), `references/indirect.md` §1, `references/verify.md` §1 and §5 (clay render, light-leak check).
- `scenewright-materials` (new skill, v0.16.0; this scene is one of the two named reasons for the split, and the glass and liquid
  section moved there): `references/glass-liquid.md` §1–§6 (glass reads through Fresnel reflections of the lights,
  refraction and real thickness; liquid is its own volume with colour by thickness), `references/closeup.md` §1,
  `references/layered.md` §1, `references/families-organic.md` §1 and §3, `references/lookdev.md` §1 (a separate lookdev
  room, so material faults can be told from lighting faults).
- Test case `pizza-studio-procedural`, now in `scenewright-director` `evals/` (moved in v0.18.1).
