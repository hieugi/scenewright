# Real vegetation and small creatures: fields, lawns, flower clumps, low woodland

Read this when: plants or creatures must look real: observing, branching and growth stages, clumps, canopy darkness, massed density, layered motion, close-up leaves, closed forest.

From the daisy-field demo (`demos/04-daisy-field`), graded blind A/B against a real photo. The no-skill version won:
the skill version read from afar as "separate flowers stuck into hard green tiles" (bright ground, sparse). Both shared the
root error, **one stem, one flower**, while a real daisy is a branching plant with many heads at different stages.

Contents (section numbers are stable; moved sections keep their numbers: §8 in `forest.md`)
1. Observe the real thing before building
2. Plant structure: branching, stages, clumps, patches
3. Darkness under the canopy: a visual trick, no real shadows needed
4. Density and "mass" at mid and far range
5. Layered motion
6. Life: sound sells presence, moments must happen in frame
7. Close-up leaves: herbs, garnish, loose leaves
9. Gust response: lag, recoil, travelling fronts (`templates/wind-field.js`)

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
needs more than depth darkening (viewers instantly see sun leaking through closed canopy); use one shared opacity map (`forest.md` §8.3).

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
| Whole clump or plant, gusts | low (0.2–0.6 Hz) | large | One shared wind field travelling across the field (`geometry.md` §5; gusts with lag and recoil §9) |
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
  past". Pan by position, fall off with distance, Doppler on fly-by, slight pitch wobble with the wingbeat (`scenewright-audio` `references/synthesis.md`).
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

## 9. Gust response: lag, recoil, travelling fronts

Adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), `common/wind.glsl` and
`common/WIND.md`; code in `templates/wind-field.js` (GLSL chunk + tested JS mirror).

*Why:* summed sines (§5, `animation-video.md` §2) sway forever at the same strength. Real wind comes in **gusts**: the
plant leans after the gust arrives, overshoots, then **swings back past upright** when it drops, and a gust visibly
rolls across a field. Without lag and recoil a gust reads as the whole field being pushed by a hand.
- **Response without state:** the gust load over one period is a smooth pulse, `((1 − cos φ)/2)⁴`, which is exactly
  five cosine harmonics. A damped spring's settled response to each harmonic is a closed formula (gain and phase lag
  per harmonic), so their sum is the spring's motion: lag, overshoot and recoil from `t` alone. Frames render in any
  order, scrub and loop (`animation-video.md` §1). Natural frequency (default 3.35 × the gust rate) and damping (0.24)
  set the character: a ratio of 10 or more = stiff trunk that follows the load; 2–4 = flexible stems that overshoot
  and ring. The ratio is relative to the gust rate, so scale it with size: a tree twice as tall (and thick) sways at
  half the frequency (`templates/physical-timing.js` `cantileverHz`, `scaleHz`).
- **Travelling fronts:** sample the gust at each instance's **rest anchor in world space** with phase
  `t/period − dot(anchor, windDir)/frontSpacing`; the front moves at spacing / period (12 m every 5 s = 2.4 m/s).
  Every vertex of one plant uses that one sample, so a plant never shears against itself.
- **Per-ID traits:** a persistent integer ID hashes to bend gain (±18 %), roll gain, flutter phase and a small delay.
  Keep IDs stable across culling, sorting and LOD (an instance attribute, not the draw index), or plants jump.
- **Deform:** bend along a cantilever profile `u²(3 − u)/2` (root slope zero, tip leans) plus a twist growing to the
  tip; normals by the inverse-transpose Jacobian (`windDeformNormal`), so lighting follows the bend without recomputing.
  For SDF plants, evaluate the field at `windRestPoint(p)` and multiply each march step by `windMarchScale`.
- **Particles and dust** use the same field: `windVelocity` (mean flow + travelling gust + two eddy scales, mean kept)
  and `windAdvect` (midpoint step; negative `dt` traces a density grid back).
- Layer it under §5: gust drives clump and branch bend; petals keep their own fast tremble, scaled by the gust load.

**Cost:** the gust is about 15 trig calls per vertex (or once per instance: on the CPU for a few hundred plants,
or in a small pass into an instance attribute); deform + normal add about 6 more; nothing per fragment.
**Pitfalls:** the bend is a shear, so long blades stretch past ~30 % tip displacement (use the arc bend of
`geometry.md` §5 for those); a front spacing smaller than the plant spacing reads as noise; normals must be computed
from the rest position and rest normal, before the instance and model matrices.
**Verify:** frames 0.25 s apart (`frames.mjs`): a visible lean wave crosses
the field, plants swing past upright after it, frame `t` and `t + 3·period` are identical.
