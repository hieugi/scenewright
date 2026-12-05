# Shadows: large outdoor scenes, foliage, stylized

Read this when: large outdoor scenes and stable cascades, sun through foliage with one shared opacity map, stylized shadows tinted by the world.

Split from `shadows.md` (same section numbers; the other sections are there).

Contents
10. Large outdoor scenes
11. Sunlight through foliage: one shared opacity map
13. Stylized shadows: tinted by the world, not black

## 10. Large outdoor scenes

- **Shadows "swim" as the camera moves:** a frustum following the camera makes edges shimmer. Snap the frustum centre
  to the texel grid (move it in multiples of the texel size in light space) and keep its size fixed.
- **CSM** (cascaded shadow maps, `three/addons/csm/CSM.js`): 3–4 cascades, detailed near, coarse far. One extra shadow
  pass per cascade; suits showcase.
- Cheaper (light profile): one frustum around the camera (e.g. 60–100 m); beyond it no realtime shadow, use baked AO,
  terrain shadows baked for the sun, and fog (procedural `raymarch.md` §8, "long terrain shadows under a low sun").
- Dense vegetation: no shadow maps for grass or flowers (expensive, and they move). Darken by depth inside the canopy
  (procedural `vegetation.md` §3).
- Tall canopy with slanting sun and dappled light: use the shared opacity map in §11.

**Keeping cascades stable and cheap** (browser city game case study, ~5 cascades over several km on WebGL2):
- **Size cascades from a fixed maximum FOV** (e.g. ≥ 80° and ≥ 16:9), not the current one. A gameplay FOV kick (speed,
  dive) then never resizes a cascade, and resizing is what makes edges shimmer.
- **Snap** centres to texels (above) and also quantise light-space depth (a few metres) so the bias stays constant.
- **Stagger updates:** cascade i re-renders every 1, 2, 4, 8… frames, offset so at most one far cascade updates per frame;
  pad each stale cascade's radius by 6–15 % so the camera never outruns it. Re-render all on a camera cut.
- **Filter casters per cascade:** near cascades get everything; middle ones low-poly stand-ins; far ones only big casters
  (buildings, terrain). Cull large merged meshes per cascade with coarse per-cell boxes, not one box per mesh.
- **A small dedicated cascade for the hero** (e.g. 2048 over a ~1.5 m radius, hero only) gives crisp self and contact
  shadows that the city cascades can't.
- Blend between cascades with a world-anchored dither resolved by TAA; without TAA, a short linear blend.
*Why:* a cascade that tracks the live FOV or updates every frame is the usual cause of "swimming" shadows and of most
of the shadow cost; light profile: 1–2 cascades with staggering instead of 3–4 every frame.
- **Snap the shadow camera to texels in light space**, not in world axes: a world-axis step of 14/size against a texel of
  20/size let shadow edges crawl as the camera followed the hero (demo 09).

## 11. Sunlight through foliage: one shared opacity map

*Why:* from the realistic forest-flight test scene (broadleaf forest, early sun at 12°, light profile). The first two
rounds computed sunlight with several separate formulas: dappled spots from a gap function written separately in JS and
GLSL, leaves "translucent through several layers", ray sheets placed at the gaps, trunk shadows painted into an atlas.
The formulas disagreed, so sun came through closed canopy and light streaks cut across trunks where there was no gap.
Round 3 switched to one shared map and the viewer called it "much better: no more sun cutting across the trunks, and you
can see the sun lighting the canopy".

**Principle:** sunlight passes only through **real gaps** in the geometry being drawn. Everything that receives sun
reads **one** opacity map along the sun direction (opacity shadow map, Kim & Neumann 2001), generated from the very
meshes being drawn. No separately computed gap function, spots or rays.

**Building the map:**
- Project along the sun ray onto the ground: `g = p.xz − sun.xz / sun.y · p.y`. A half-float RGBA texture, e.g. 1024²
  over 160 m around the camera (texel about 16 cm), centre snapped to texels (§10).
- **Height slices:** each channel is one slice (e.g. 1, 8, 14, 20 m) accumulating the optical depth τ of everything
  **above** it, additive blending. Leaves contribute about `3 · alpha`, bark about 6 (solid). A point at height y
  interpolates between the two nearest slices.
- Draw with the scene's own meshes (near trees, mid trees, canopy ceiling), shadow-pass material without wind motion.
  Re-render only when the camera moves more than a few metres, on origin shifts, or when new tiles appear. In the test
  scene this pass cost 39–43 draw calls and 0.5–0.7 M triangles, not every frame.

**Reading the map:**
- Direct sun `T = exp(−τ)`. Blur the penumbra with a few samples (e.g. 4) over the sun's image ellipse, widening with
  occluder distance (`penumbraWidth`, `shadows-soft.md` §7).
- **Who reads it:** ground (sun spots), bark, leaves, shrubs, grass, loaded models, the subject and its wings, rays in
  fog (procedural `lighting-post.md` §6). Anything left out is lit inconsistently with the rest.
- **Leaf translucency** only where that leaf itself receives direct sun (Habel, Kusternig, Wimmer, EGSR 2007):
  transmission ≤ 10 %, yellow-green, only where about one layer thick; through two layers it is nearly gone. Drop
  "translucent through several canopy layers" entirely.
- **Fake normals** (from canopy volume) are for shading only; they never decide shadowing.

**Low sun: measure first, then choose how to open gaps.**
- At elevation h a sun ray travels `1 / sin h` times the vertical path through the canopy: about 4.8× at 12°. Closure
  along the sun direction is therefore far higher than looking straight up. In the test scene the canopy covered 86 % of
  the sky looking up, yet only **0.3 % of the ground was sunlit** on the map: random gaps never line up along a slanted
  ray about 100 m long.
- Measure the **sunlit-ground fraction on the map itself** in a few views before tuning. If too low, pick one and let
  the user decide when it affects the look:
  - open a **sun lane**: a narrow clear strip (a few metres) along the sun direction, since shadows only shift along it.
    Trees and canopy avoid the strip. The gap is real geometry, so the map sees it; spots, rays and lit leaves land in
    the right place by themselves;
  - raise the sun (15–20°): more spots, less early-morning character;
  - thin the canopy: loses the closed-forest feel.
- A closed forest under low sun is much darker inside: that is physically right. Tell the user up front rather than
  quietly adding fake sun.

**Curved objects smaller than a sun spot** (round trunks, branches): a physically correct spot printed on a curved
surface becomes a hard rectangular band the critic called a "sticker". Average transmission over an area the size of the
object and multiply by a soft leaf-shadow mottle instead of printing the spot.

**Checking by numbers:**
- Closed canopy (τ > 3): direct sun p95 ≤ 5 %. High values only at penumbra edges.
- The sunlit-ground fraction in the image must **match** the gap fraction read from the map (test scene: 16.8/16.4 %,
  1.3/1.4 %, 0.2/0.2 % across 5 views).
- Capture the map seen from the sun and a clay render (`?clay=1`): sun spots on the ground sit right under the gaps.

## 13. Stylized shadows: tinted by the world, not black

For stylized lines (painted anime backgrounds, toon, paper diorama, `scenewright-director` `references/styles.md`) a shadow that
multiplies the key to black reads as CG. Real miniatures and painted sets show shadows **lit by bounce from the world
around them**, so they carry the world's colour and are more saturated than the lit ground.

- **Wrap diffuse:** `front = clamp((N·L + wrap)/(1 + wrap))`, wrap 0.16–0.3 by day, ~0.4 at night (one global value).
  Soft terminator with no extra light.
- **Leak instead of zero:** `irradiance = front · key · mix(leak, 1, shadowLit)`. The leak is a colour per light preset:
  warm amber on warm ground by day (papercraft uses `#a0602c`), violet at dusk, navy at night; never grey. A leak that is
  too light looks "floaty, washed": pick it per preset and measure.
- **Back light for thin things** (paper, leaves, cloth, fur tips): `back = clamp((−N·L + 0.1)/1.1)`, × 0.3 warm by day,
  × 0.12 cool at night, gated by a second shadow test that ignores blockers within one sheet thickness.
- **Tinted AO:** contact darkening in the world's dark colour (a warm umber), not grey; grey AO reads as dirt
  (`indirect.md` §7). Lift the darkest tones slightly toward the same tint: `col += tint · 0.03 · (1 − smoothstep(0, 0.45, luma))`.
- **No specular, no env reflection** on paper-like and painted surfaces: diffuse only (`scenewright-materials` `families-paper.md`).
- **A frontal fill** from the camera side at ~0.3 of the key keeps camera-facing upright surfaces from going grey.
- **Targets** (`shadowRatios`, on the tone-mapped image): broad cast shadow 0.7–0.87 of the lit ground next to it,
  contact shadow 0.6–0.7, penumbra 25–30 % of the caster's height; darkest 20 % of pixels in the world's shadow hue.
  Add them to `__check().light` (`verify.md` §4) as `stylized: { broadRatio, contactRatio }`.
- **`?diag=key`:** render the key light only (no fill, no ambient) to see that every shadow exists and points the same
  way before the leak hides it.
- Cheap contact AO on the light profile: bake 10–14 % darkening into the bottom ~11 % of each upright piece instead of
  a screen-space AO pass.

Template: `WRAP_LEAK_GLSL` is a drop-in for a custom `RE_Direct` (Three.js `onBeforeCompile`); papertrails keeps the
shadow's lit fraction in a global and returns 1 from the shadow lookup so the stock multiply becomes a no-op (papertrails,
MIT, `src/render/materials.js` `RE_Direct_Paper`). Cost: same as Lambert; every profile.
On `MeshLambertMaterial` (r170) the direct term lives in two chunks: `lights_lambert_pars_fragment` (`RE_Direct_Lambert`)
and the directional-light line in `lights_fragment_begin`; patch both, and **`console.warn` when a `.replace()` finds
nothing** (naming this section), because a silent miss leaves stock black shadows and looks like a tuning problem
(demo 09). Check the chunk names on your three version.
*Why:* in papercraft's development the brief's cool fill gave "grey-blue CG shadows"; tinting the leak with the world's
shadow colour fixed it, and the shipped frames measure broad shadows at 0.7–0.87 of lit against 0.35–0.59 in the first
builds (papercraft `references/process.md` §2, MIT).
