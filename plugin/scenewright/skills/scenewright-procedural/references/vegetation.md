# Real vegetation and small creatures: fields, lawns, flower clumps, low woodland

Read this when: plants or creatures must look real: observing, branching and growth stages, clumps, canopy darkness, massed density, layered motion, close-up leaves, closed forest.

From the daisy-field demo (`demos/04-daisy-field`), graded blind A/B against a real photo. The no-skill version won:
the skill version read from afar as "separate flowers stuck into hard green tiles" (bright ground, sparse). Both shared the
root error, **one stem, one flower**, while a real daisy is a branching plant with many heads at different stages.

Contents
1. Observe the real thing before building
2. Plant structure: branching, stages, clumps, patches
3. Darkness under the canopy: a visual trick, no real shadows needed
4. Density and "mass" at mid and far range
5. Layered motion
6. Life: sound sells presence, moments must happen in frame
7. Close-up leaves: herbs, garnish, loose leaves
8. Realistic closed forest: closed canopy, grass carpet, sun through the canopy

---

## 1. Observe the real thing before building

Before building anything real (plant, food, animal, material), **list the real object's traits** instead of building the icon
in your head ("daisy = yellow disc + white petals on a stem"):
- **Structure:** how it grows and branches, heads per plant.
- **Variation and stages:** bud, half-open, open, wilted; size, height, lean.
- **Distribution:** clumps, patches, sparse and dense areas.
- **Colour by region:** the colour of *the whole field* from afar (white mixed with bud yellow-green, dark at the base).
- **Real light:** what is lit, what is dark, and why.

**Ask for a reference photo at two moments only**, one short question, never blocking:
1. **Before starting**, when the result hinges on a real thing: a named species, dish, product or place; realism is the main
   goal; or your picture is vague or the thing varies by region, season, variety. ("Do you have a real photo of X? If not, I'll
   list its traits in NOTES for you to correct.") No photo → carry on.
2. **After delivery**, when the user says it looks fake, plastic, cartoony: ask for a photo or what differs **before fixing**;
   blind fixes of a misunderstood object take many rounds.

Skip for imagined or stylized scenes, or when the style is stated.

**Using the photo:** turn it into a trait list in NOTES and build from that. It is for understanding, not texture: never embed
or pixel-sample it (the scene stays asset-free, and the photo may be copyrighted); extract numbers (stage ratios, heads per m²,
top-vs-base brightness, palette). Show it to the image-only critic beside the render at a similar angle ("where does this
differ in structure, density, colour, darkness?"), and compare region brightness and contrast numerically when you can. No
photo → list traits from knowledge in NOTES.

## 2. Plant structure: branching, stages, clumps, patches

The scattering unit is the **plant**, and above that the **clump**, not the flower.
- **Plant = branching stem**, a very short L-system: main stem, 2–6 branches spreading upward, each may split once more. Each
  tip carries a flower or bud; tip heights differ, so heads do not lie in one plane.
- **Each tip has a stage** drawn from a seeded distribution, e.g. 25 % bud (small yellow-green ball), 25 % half-open (petals
  closed, pointing up), 50 % open (petals spread, some drooping). **One plant carries all stages**; the eye notices at once
  when this variety is missing.
- **Composable variants:** a small kit (bud, half, open, leaf, stem segment) assembled by seed into endless distinct plants.
  You need assembly rules, not many models.
- **Clump:** 3–12 plants close together forming a rounded, slightly domed mass. A field is overlapping clumps, not a grid.
- **Patches:** a low-frequency noise drives stage ratio by region (all yellow-green buds here, white bloom there), plus
  density and height. From afar these patches give the field its rhythm.
- A few heads turn toward the sun; wildflowers lean more randomly.

## 3. Darkness under the canopy: a visual trick, no real shadows needed

This section is for **low cover** (grass, flowers, knee-high shrubs). A forest with a tall canopy and slanting dappled sun
needs more than depth darkening (viewers instantly see sun leaking through closed canopy); use one shared opacity map (§8.3).

In dense vegetation **the space under the canopy is almost always dark**, and a bright ground glimpsed between plants reads as
fake. Skip shadow maps (expensive, and the plants move); use tricks:
- **Darken by depth in the canopy:** each point on stem, leaf, flower darkens with `(canopy_top − y) / canopy_height`, more
  where density is high (read from the density map). Base nearly blue-black, top fully lit.
- **Ground under plants is very dark** (dark green-brown, about 10–20 % of top-leaf brightness) and nearly invisible, because a
  **filler layer** (grass, low leaves) covers it at oblique angles.
- **Translucency only at the top:** translucency and highlights only on upper petals and leaves; lower parts get faint sky
  light only.
- **Cloud shadows** drifting over darken and relight whole regions, adding depth.
- Check numerically: at flower height, base and ground must be among the darkest pixels in the image, never as bright as
  leaves.

## 4. Density and "mass" at mid and far range

- **Real density is far higher than it feels:** a field in bloom has hundreds of heads per m², overlapping. At mid range the
  heads must **overlap** and hide the ground.
- **Mid and far range must read as one textured mass**, not separate objects on a flat base:
  - a dense filler layer of grass and leaves underneath, hiding the ground;
  - simplified heads (small quads or points) at high density with height variation, giving the mass a bumpy top;
  - further out, the ground shader paints **the texture of the flower mass** (white and yellow-green specks on a dark base,
    following the §2 patch map) with fake shading from the mass surface, not dots on flat green.
- The far colour is a **blend** (white, bud yellow-green, dark canopy green) by patch, fading into haze. Flat bright green turns
  into "tiles".
- Detail levels still come from the same seed (`camera.md` §8), but the **budget for mid-range count** matters more than the
  detail of a few near flowers.

## 5. Layered motion

A stiff flower bobbing on its stem looks "plastic". Motion needs several layers, each with its own frequency:

| Layer | Frequency | Amplitude | Notes |
|---|---|---|---|
| Whole clump or plant, gusts | low (0.2–0.6 Hz) | large | One shared wind field travelling across the field (`geometry.md` §5) |
| Branch | medium | medium | Phase lag behind the stem |
| Flower head nodding | medium–high | small | Phase lag behind the branch (overlap, follow-through) |
| **Each petal trembling** | high (3–8 Hz) | very small | Own phase per petal by seed. The skill version did this and was praised |

Amplitude per layer scales with local wind strength. Fade out the small layers with distance (cheaper, less flicker).

**Distant trees sway much less** (e.g. amplitude × 0.1 once leaves are under 1–2 px). *Why:* in the realistic forest-flight
test scene, sub-pixel alpha-cut leaves swaying in wind sparkled; the realistic version flickered about 7× more than the
stylized one on the same base. Cutting far wind cut flicker from about 700 to 300 px per frame. Measure with `scenewright-director`
`flicker.mjs`.

## 6. Life: sound sells presence, moments must happen in frame

- **Sound sells presence.** In the daisy-field test a buzzing bee, tiny on screen, made the viewer feel "a bee really flew
  past". Pan by position, fall off with distance, Doppler on fly-by, slight pitch wobble with the wingbeat (`audio.md`).
- **Story moments must happen in front of the viewer.** The skill version was praised because the viewer "saw a butterfly land
  in frame". A spawn ring (`camera.md` §8) is not enough; **guarantee the rhythm**: with the camera close and still, a landing
  or fly-by in the central frame within about 10–20 s. Pick a clearly visible target, fly in from off-frame, sound first; then
  land, leave, sound fading.

**A creature that lands in frame will be inspected up close, so it must survive close-up.** In the second daisy-field round the
butterfly landed on cue but "zoomed in, it's obviously fake" (flat wings, uniform colour). Same principle as `scenewright-materials`
`closeup.md` and `camera.md` §8:
- **Species-true form** (`scenewright-director` habit 3): butterfly with 2 wing pairs of the right outline, veins, graded colour,
  border and eyespots, segmented body, clubbed antennae, 6 legs gripping the petal; bee with fuzzy outline, stripes, clear
  veined wings.
- **Material:** wings translucent when backlit, scales slightly iridescent; bee wings clear with a faint rainbow sheen.
- **Pose and motion:** a resting butterfly holds wings closed upright, opening now and then; it flies at about 5–12 Hz on a
  bobbing path. A bee beats hundreds of Hz: draw the wing as a blur.
- **Detail by screen size:** a speck far away, full detail near. No budget for close-up quality → don't let it land that close.

## 7. Close-up leaves: herbs, garnish, loose leaves

*Why:* in the pizza-studio demo (`demos/05-pizza-studio`) the basil was graded "fake, missing veins and curl". The
normal-map veins were there, but the leaf was a flat sheet with a smooth outline; a normal map cannot rescue a flat shape,
which the eye catches first, especially at a low angle.

A close-up leaf is **structured geometry**, not a flat card with a material:
- **Species outline:** observe or list first (`scenewright-director` habit 3). Basil: elongated oval, pointed tip, sparse serration;
  mint: clear serration, wrinkled surface; parsley: lobed. Build the outline from a width-along-length function plus
  serration or lobes, not an even rhombus or ellipse.
- **Mesh dense enough to hold veins and puffing in the geometry:** about 12–20 rows × 8–12 columns for a close-up leaf. A few
  hundred triangles per leaf is still cheap.
- **Veins are shape, not just colour:**
  - midrib recessed on top, the leaf folded slightly along it (shallow V);
  - 4–7 pairs of secondary veins curving toward the tip;
  - the blade puffs up between veins (for basil this is the identifying trait), amplitude about 1–2 % of leaf length.
  The normal map only adds tertiary veins.
- **Curve and curl:** edges curl down or wave, tip curves, slight twist around the midrib. One seeded parameter set per leaf
  (cup, curl, twist); no two leaves alike.
- **Petiole and thickness:** a short petiole into the midrib; the edge has real thickness or a translucency rim, not
  zero-thickness paper.
- **Arrange as real leaves lie:** basil sprig with small pale leaves on top, larger below, opposite pairs; loose leaves 3–5 of
  different sizes, some underside up, some overlapping; touching the support at a few points (edge, midrib), never glued flat.
- **Surface** per `scenewright-materials` `families-organic.md` §3–4: waxy top, paler rougher underside, translucent when backlit.
- **Check:** close-ups at 3 zoom levels plus one low angle level with the support (exposes flatness); ask the critic "real or
  plastic leaf? What's missing: outline, veins, puffing, curl, how it lies?"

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
almost none. Method and checks: `scenewright-lighting` `references/shadows.md` §11: one opacity map along the sun direction, generated
from the things actually drawn, and everything that receives sun (ground, trunks, leaves, grass, subject, shafts in fog) reads
from it.

*Why:* when each element had its own sun formula (gap-function flecks, multi-layer translucency, shaft cards at gaps), sun
shone through closed canopy and sliced across trunks with no gap above; the viewer caught it at once.
