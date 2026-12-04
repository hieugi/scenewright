# Variants, modes and toggles for existing content

Read this when: you add variants or toggles to approved content (time of day, weather, modes), reveal things on approach, or blend looks by region.

Use when the user wants **several versions of the same content** with switching: time, season, weather, biome, difficulty, theme, style, world state, sound sets. Most lessons come from the time-of-day × weather test (6 times × 5 weathers added to an approved scene, eval case `add-variants-keep-baseline`) and apply to any variant.

Contents
1. The approved version is one point in parameter space
2. Separate axes, combine with one function
3. Derived parameters must be split out
4. Exposure and brightness per preset, checked in numbers
5. Occluded things must switch off fully, with a threshold
6. Transitions between variants
7. Random events are functions of time
8. Screen overlays: raindrops, dust, mist on glass, scratches
9. Toggle interface
10. Verifying many variants
11. Reveal on approach instead of popping in
12. Look blending between biomes and day/night
13. Build-up and scan reveals for a fixed scene

## 1. The approved version is one point in parameter space

- **The default variant reproduces the approved version exactly.** Turn the constants that vary into parameters (uniforms, config fields) defaulting to the old values; do not rewrite shared formulas. A/B check (`raymarch.md` §7): at the same `t`, brightness and contrast differ by exactly 0.
  - *Why:* at zero difference no other variant can break the old one, and the user does not have to re-approve what they already liked.
- **Shared formulas are out of scope.** If the critic faults something common to all variants (lighting model, materials, composition), fixing it changes the approved version: note it and tell the user instead.

## 2. Separate axes, combine with one function

- **Each independent axis is a small preset table**; one `combine(a, b, …)` produces the parameter vector. N + M tables instead of N × M presets; a new value gives every combination for free.
- **Axes act on each other through a few meaningful coefficients**, not overwrites. In the test, weather acted on time only via overhead cover, source blocking, darkening, cooling (toward cold grey) and haze, each set by physical or perceptual effect (blocking lowers direct light and raises scattered light).
- **Blend in parameter space**, not images: transitions, combinations and video export stay cheap.

## 3. Derived parameters must be split out

The original often has values *derived from others*: far haze colour from horizon colour, shadow colour from sun colour, lamp brightness from exposure. They are right for the original preset and wrong for others. *Example from the test:* at dusk the horizon was bright orange, so the whole distant ground turned bright orange.

Before adding variants, list "what is taken from what". Give each derived relation a per-preset multiplier, default 1 (or the old value).

## 4. Exposure and brightness per preset, checked in numbers

Moved to `scenewright-lighting` `references/units-exposure.md` §7: one exposure per preset, target mean-brightness table (night 0.15–0.2, dusk about 0.3, day 0.5–0.65) and how to measure, emissive normalisation by exposure (`exposure^-k`). When adding time or weather presets, read that section together with §3 here (exposure is a derived parameter and needs its own per-preset factor).

## 5. Occluded things must switch off fully, with a threshold

When a covering layer comes in (full overcast, thick fog, murky water, smoke, a large occluder), what is behind must disappear completely: light sources, stars, distant lamps, landmarks.

- Use a thresholded visibility function, for example `vis = clamp(1 - cover/0.75, 0, 1)^1.5`, reaching 0 *before* the layer is full. Not a linear `1 - cover`.
- *Why:* in the test, cover 0.8 still left 20 %, so moon, halo and stars showed through storm clouds. The critic rated this the worst fault: "a thunderstorm with stars".
- Keep a tiny share for things that *should* show faintly, such as a brighter patch toward the sun behind thin cloud.

**Wildlife and props that depend on the state get one explicit value per axis value**, and every row is checked:
rough-weather rows (strong wind with a rough sea, rain, storm) hide birds, crabs and fins entirely. *Why:* in the
desert-island demo strong wind kept gulls at 0.45 and crabs at 0.4 while the sea was rough; the user saw creatures out
in a storm-like sea. Read the table row by row against the brief, not just the calm and storm extremes.

## 6. Transitions between variants

- **Interpolate the parameter vector** over 2–3 s with smoothstep. If interrupted, start from the state *currently shown*. Renormalise interpolated directions.
- **Discrete things that cannot interpolate fade to 0 and back in**: sun ↔ moon, a different sprite, weapon type. "Morphing" in between looks broken.
- **Baked data that depends on a changed parameter** (static shadows by light direction, lightmaps, AO, navmesh, lookup tables):
  - re-bake into a **free buffer**, not the one on screen. Rotate 3 buffers (A showing, B target, C free) so an interrupted transition still has somewhere to write;
  - **split the bake into bands**, one per frame, so nothing stalls; start blending A → B only when it is done;
  - if the changed axis does not affect the baked data (weather changes, light direction does not), do not re-bake.
- **Baked data that only needs runtime adjustment is not re-baked.** For coverage or density of a baked map, apply cheap remaps (`x*a + b`) to the sampled value. Pack data for a new axis into a spare channel of an existing texture (for example alpha).

## 7. Random events are functions of time

Lightning, shooting stars, birdcalls, passing cars, spawning enemies: **do not generate them with a timer plus `Math.random()`**.
- Divide time into cells (for example 1.7 s).
- `hash(cell index, seed)` decides whether an event happens, when, where (relative to the camera at that moment) and what form.
- The state at `t` only needs the current and previous cell.

**Rare visitors are visits, not patrols.** Something that draws the eye (a shark fin, a ship, a big bird) should be
absent most of the time and come in scheduled visits: first one soon after load, then one every few minutes, each a
short pass kept inside the frame, mostly far away. Write the rate in the brief ("one visit every 2–3 min, 20–30 s"),
then measure it from the path function (fraction of time visible, fraction of that inside the frame). *Why:* in the
desert-island demo the shark patrolled in front of the camera most of the time and the user found it too frequent.
When the rate depends on the state (more often in calm sun, rarer in light wind, never in a rough sea), schedule visits
once at the **highest** rate and give each an evenly spread rank (`fract(0.15 + k·0.618)`); a visit shows while its
rank is under the current state's rate, fading over a narrow band. The path stays one deterministic function of `t`,
and a state change mid-visit fades the visitor instead of teleporting it or rebuilding the schedule.

Benefits (core principle 5, "time is a parameter"): every frame renders correctly, video export works, **verification can capture the event moment** via an API listing events in a `t` range, and sound triggers from the same function (delayed by distance where physical; thunder 343 m/s). Give overlaid events (bolts, tracers) depth so scene objects can occlude them.

## 8. Screen overlays: raindrops, dust, mist on glass, scratches

- **Aspect-corrected units** (height as reference), or circles become ellipses; in the test, drops came out squashed 8:1 from a stretched cell grid.
- **Skewed sizes:** many tiny, few large. One even size looks like soap bubbles or lens dust.
- **Transparent things only refract and darken their rim**; adding light makes bubbles.
- **Motion matches the viewer:** at speed, drops streak with the wind.
- **The atmosphere matters more than the overlay.** "Rain" reads from cold grey sky, short visibility, low contrast and loss of directional light; drops are a secondary cue. The first pass in the test had only drops, and the critic said "just a colour filter plus bubbles".

## 9. Toggle interface

- **One button per value per axis**, plus extras (sound, overlay, fps meter, hide panel) and keyboard shortcuts.
- **State on the URL** (`?time=…&weather=…`) so reloads and shared links keep the variant; wrap `history.replaceState` in try/catch (sandboxed iframes).
- **Verification API:** for example `window.__setVariant(a, b)` switches instantly, used with `__renderAt(t)`.
- **Buttons must not trigger global handlers.** In the test, a page-wide `pointerdown` turned sound on, then the "Sound" button turned it off again. Stop `pointerdown` on the panel.
- **Panel in a corner, translucent, hideable**, after the loading screen; HUD in another corner.

## 10. Verifying many variants

- **Representative combinations:** every value of every axis once, plus extremes (darkest × densest, brightest × emptiest, original × new axis), not all N × M.
- **Labelled contact sheet** with mean brightness and contrast per cell; small shots (480×270) for iteration, large (≥ 960×540) for overlays and fine detail, where shape faults show.
- **Ask the critic variant-specific questions:** can the label be read from the image; which variants are confused with which; does anything show that should be hidden.
- **Sort motion frame sequences numerically.** Alphabetical order puts `t120.2` before `t120`, and the critic reads it as a jump. Put `t` on the labels.
- **Check the live mode too:** click every button through an automated browser, check page errors, URL, HUD, and re-baking when an axis changes.

## 11. Reveal on approach instead of popping in (streamed worlds)

For endless or streamed worlds (WFC tiles, `wfc.md`; terrain chunks; city tiles), new content should **arrive**, not
appear. The pattern below is from papertrails (MIT, by Shikhar), where tiles fold up out of a printed page; the same
schedule works for plants growing, buildings rising out of the ground, or props dropping in.
- **Where:** content rises inside a reveal circle centred **ahead of the player** along the movement direction (1.35
  tiles ahead), plus a small circle around the player. Allow a grace distance before anything changes, so standing
  still and turning do not ripple the world.
- **Size the reveal from what the camera sees:** compute the ground area in frame at the default camera and keep the
  rising ring inside it (a third or so of the far frame still flat, shown as the printed plan), so the reveal is seen
  in full. *Why:* in demo 09 round 2 the radius was widened to 4.4 tiles for the wider view and every tile in frame was
  already up; the user noticed the effect had disappeared. 2.3 tiles around a centre 1 tile ahead fixed it. Check
  with a frame run while walking.
- **When:** each cell waits `distance × 0.055 s ± 0.035 s` (seeded jitter) so a ring ripples outward from the player
  instead of the whole circle jumping at once; the pieces of one cell start over ~0.34 s.
- **Budgets per frame:** at most ~4 new cells spawned and ~6 rises started; the rest wait their turn. *Why:* spawning
  and rising cost CPU (matrices, batching) and the ripple hides the queue.
- **Motion:** a spring, not a tween: rises in ~0.25 s, overshoots by 8–15 %, settles in 0.6–1.1 s; folding away is
  softer and ends with a small bounce. Integrate at a fixed step (1/240 s) with an accumulator and interpolation, so it is
  identical at any frame rate. The spring itself: `scenewright-animation` `references/game-feel.md` (calm style, hinge spring).
- **Hysteresis everywhere:** fold back only past the reveal radius + ~0.35 tiles, rows behind the heading close at 2.6
  rows and reopen only under 2.1, and a cell may not flip again within a minimum interval. *Why:* without it, cells on
  the boundary flicker up and down as the player wobbles.
- **Nothing pops:** the distance shows a **flat printed twin** of every cell: render each tile type top-down once at
  load into a texture array (layer per tile and per folded state), and draw the ground as one quad whose shader picks the
  layer per cell from a small data texture (tile, rotation, state). A tile then rises from exactly the picture that was
  already there. Bake size 256 px per tile on the light profile (512 px costs ~115 MB with mips). Cells not yet
  "inked" can show a faint plan that fills in over ~0.45 s just before the rise.
- **Never rise through the player:** a cell the player is standing on waits (up to a short maximum) before rising.
- **Pop-up pieces fold flat, not over.** Folded, every face lies in the page plane, printed side up; a box piece (a
  house) collapses as a parallel fold: front and back walls hinge about their base edges and stay parallel, the sides
  and gables shear, the roof rides on top. That is one affine map in the instance matrix (`y' = y·cos φ`,
  `z' = z − y·sin φ`) driven by the hinge spring. Layer the flat faces by their risen height (ε ≈ 0.005) so folded
  pieces never z-fight. *Why:* the user saw round-6 houses "just lying down" (demo 09); papercraft `mechanisms.md`
  §4, §7 (MIT). Use the same shear for **every** standing card: a hinge rotation leaves the crossing card of a slotted
  tree standing like a fin, while the shear lays both flat and keeps them touching only along the slot (the user saw
  "folded" trees that were not flat, demo 09 round 8b); nudge the two crossing halves above and below the front card.

## 12. Look blending between biomes and day/night

When a world has regions with their own look (desert, snow, forest; districts of a city), the look must blend by
**where the player is**, not switch at a border.
- **Regions:** a jittered Voronoi diagram on a coarse grid (sites every ~11 tiles, jitter ±0.35 of the pitch) with a
  gentle domain warp (amplitude ~3 tiles) for wobbly borders. Fix the start site and its four neighbours so every region
  lies within ~12 tiles of the start (the player sees the variety early).
- **Weights:** `w_b = exp(-(d_b - d_min) / soft)` over the distance `d_b` to each region's nearest site, normalised
  (soft ≈ 1.6 tiles); also expose "distance to the nearest border" for effects that should only appear deep inside.
  Smooth the weights over time around the player, so a teleport or a fast run does not snap the look.
- **One writer for the look:** every frame compute each look value (light colours and intensities, fog, grade,
  depth-of-field, background) as `lerp(Σ w_b · DAY[b], Σ w_b · NIGHT[b], night)`, blending colours in linear RGB, and
  write it into the shared config the renderer reads. The start region's day values are the pristine config (§1: the
  approved look is one point); other regions and night only **override** keys. *Why:* one function keeps every
  combination valid, and region × time-of-day stays N + M tables (§2), not N × M.
- **Printed or baked colours** (atlases, ground prints) get a per-region 3 × 4 affine colour matrix in the shader (hue
  rotation about the luma axis, saturation, tint), blended with the same weights; mask out colours that must not shift
  (near-black ink, water).
- **Feeding biome weights to shaders and placement:** a small texture (one texel per tile, re-centred on the player)
  carries the weights to the ground shader; each placed piece **draws its biome by weight at its own position**, so a
  border mixes pieces instead of drawing a line. Separate incompatible neighbours (desert next to pine wood) with a buffer biome (farmland) in the
  site layout or a border reads as a mistake (cacti at the edge of a pine wood in demo 09 round 4).
- **Past four biomes** pack weights into a second texture and normalise over all of them in the ground shader; keep the
  "must not border" rule as a list per biome (rainforest–snow, spring–desert, pine–desert in demo 09), each resolved
  with a buffer biome and counted in `__check()`.

## 13. Build-up and scan reveals for a fixed scene

§11 is for streamed worlds. A fixed scene (a landmark, a product, an intro) can show itself being made instead:
- **Construction by a clipping plane.** One `THREE.Plane` (normal pointing down, constant rising over time) shared by the
  `clippingPlanes` of **every** material of the object, `renderer.localClippingEnabled = true`. The object grows from the
  ground up; cut faces are open, so put an emissive or darker band just under the cut (`smoothstep` on world height in a
  shader patch) and, for buildings, show scaffolding that is removed above the cut. Shadows: give the depth material the
  same plane, or the shadow shows the finished object.
- **Scan pulse.** Discard fragments outside a sphere whose radius grows over time; make the front wavy with two slow
  sines on angle, and draw a thin bright rim (`1 − smoothstep(0, w, abs(d))`) at the front. Run a wireframe or point
  version slightly ahead and the solid surfaces a short lag behind, so the eye reads "scanned, then filled in".
- Both are functions of `t` (`?t=` and `__renderAt` work), both end in the exact approved scene (assert in `__check()`
  that the reveal parameter reached its end and no material still clips).
- Cost: clipping is per fragment and nearly free; discard disables early depth tests on some GPUs, so switch the scan
  shader variant off once the reveal has finished.

