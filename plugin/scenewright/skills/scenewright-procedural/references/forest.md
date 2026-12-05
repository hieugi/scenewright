# Realistic closed forest: canopy, grass carpet, sun through the canopy

Read this when: a realistic closed forest: closed canopy measured as sky occlusion, branch cards, layered canopy, grass carpet, sun only through real gaps.

Split from `vegetation.md` (same section numbers; the other sections are there). Observation, plant structure, canopy darkness, density and motion: `vegetation.md` §1–7.

Contents
8. Realistic closed forest: closed canopy, grass carpet, sun through the canopy

## 8. Realistic closed forest: closed canopy, grass carpet, sun through the canopy

*Why:* from the realistic forest-flight test scene (broadleaf forest, light profile). An early round was criticised as "sparse,
stubby canopy, fat trunks, small crowns" and "grass is just ground with scattered tufts"; the canopy covered only 27 % of the
sky. The round built on the rules below was accepted, with praise for sun that lit the canopy instead of slicing across trunks.

### 8.1 Canopy: set a numeric target, measure sky occlusion

- **Target a leaf area index (LAI)** before building: closed broadleaf forest about 4–6, open woodland 1–3. Light relation
  (Beer–Lambert, randomly distributed leaves): gap fraction at zenith angle θ is `P(θ) = exp(−G · LAI / cos θ)`, G ≈ 0.5. LAI 4
  gives about 86 % of sky covered looking up.
- **Measure in the scene:** at 20+ points in the forest, point the camera up, take the fraction of sky pixels in a 30° cone,
  derive LAI. Target **85–90 %** cover for a closed forest. *Why:* at eye level a canopy "looks dense" while covering only 27 %;
  only the number exposes it.
- **Branch cards on a visible branch frame:** each card is a twig carrying leaves (with petioles), attached to a 2–3 level
  branch frame. *Why:* dense fan cards become dark blobs; sparse floating cards look like winter trees.
- **Continuous, layered canopy ceiling:** in a closed forest, beyond each tree's crown add a 2–3 layer ceiling at staggered
  heights (e.g. 15–25 m) of large leaf-cluster cards (3–4 m) plus a few drooping cards at the lower edge, so crowns interweave.
  Place holes with one noise shared by all layers so gaps run through instead of being plugged by the layer below. No ceiling
  at the forest edge (low cover), or it becomes a flat roof jutting over the meadow.
- **Normals from the crown volume** (copied from the bounding volume of the leaf cluster) so the canopy shades as a mass with lit
  and dark sides. These normals are **for shading only**; they do not decide where sun lands (§8.3).
- **Budget:** `renderer.info` counts triangles for every instance in the cell, including trees the shader scaled to 0
  (`perf.md` §7). To cut triangles, reduce small cards or view distance in favour of fewer larger cards.
- **Still weak** (critic noted, unfixed): seen from outside (meadow, lake) the ceiling shows flat horizontal cards; the
  understory is evenly spread like a park. Untested directions: octahedral impostors for far trees; a 1–3 m shrub layer grown
  in clusters.

### 8.2 Grass carpet: three layers by distance

Grass becomes a **carpet** when the eye no longer sees ground between blades. Cover from n blades per m², each covering area a
(projected along the view): `cover = 1 − exp(−n · a)`. At grazing angles a grows, so the same density looks denser far away.

| Layer | Range | How |
|---|---|---|
| Base | all | Ground under grass **painted the grass colour**, blended by grass density; mud and gravel only where density is low. *Why:* grass over grey soil reads as a dot grid |
| Stacked shells (Lengyel et al. 2001) | mid, about 7–45 m | 8–12 thin mesh layers stacked in height, each alpha-cut by a blade-cell noise; fade at both ends of the range |
| GPU-generated blades (Ghost of Tsushima, GDC 2021) | near, under about 10 m | Each blade a 3–4 point Bézier curve, grid snapped to absolute world cells; clumping by Voronoi cell; beyond a threshold keep half the blades at double width to keep cover |

- Where density is low, **drop all three layers**; no lone stubby blades like hairs on forest soil.
- Check with the image-only critic: "does the grass read as a carpet?" The realistic forest scene went from 3 to 6.5/10 with
  these three layers.
- GPU blades at the waterline raised flicker (35 → 88 px/frame): re-measure flicker after adding them.

### 8.3 Sun through the canopy: one source of truth

In reality sun only passes through **gaps between crowns**. A single thin leaf layer lets some green light through; two layers
almost none. Method and checks: `scenewright-lighting` `references/shadows-outdoor.md` §11: one opacity map along the sun direction, generated
from the things actually drawn, and everything that receives sun (ground, trunks, leaves, grass, subject, shafts in fog) reads
from it.

*Why:* when each element had its own sun formula (gap-function flecks, multi-layer translucency, shaft cards at gaps), sun
shone through closed canopy and sliced across trunks with no gap above; the viewer caught it at once.
