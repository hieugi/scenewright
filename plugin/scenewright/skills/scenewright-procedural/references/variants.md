# Variants, modes and toggles for existing content

Read this when: you add variants or toggles to approved content (time of day, weather, modes), reveal things on approach, or blend looks by region.

Use when the user wants **several versions of the same content** with switching: time, season, weather, biome, difficulty, theme, style, world state, sound sets. Most lessons come from the time-of-day × weather test (6 times × 5 weathers added to an approved scene, eval case `add-variants-keep-baseline`) and apply to any variant.

Contents (section numbers are stable; moved sections keep their numbers: §11–13 in `reveals-blending.md`)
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
14. Content picked at random per load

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

## 14. Content picked at random per load

When the user expects code-made content to differ on every visit (which toys the rocket passes, which creature greets
the reader, a word of the day), the random pick is an axis like any other (§2), with a seed instead of a button.
- **A seeded generator, a fresh seed per load, `?seed=` to replay.** Draw the seed from `crypto.getRandomValues` when
  the URL has none; derive every pick from it (mulberry32 in `templates/procgen-core.js`), never from `Math.random()`
  at the place of use. *Why:* a reviewer who reports "the comet tag is cut off" can only be helped if that exact load
  can be opened again.
- **One module owns the pick**, with no renderer imports so the tools can load it in Node: the kinds per slot and
  their labels. The meshes, the words, the sound, the DOM text and the checks all read it. *Why:* a second copy of the
  choice (a hard-coded list in a DOM card, a chime table keyed by slot) drifts, and the page shows a star tagged "sun".
- **Expose the pick in the hooks**: `__film.seed` and the kinds, and `__check().info.pick` (`scenewright-director`
  `conventions.md` §1, §3), so every capture records which combination it shows.
- **Lay out per slot from each item's own size**, not per kind: an item's position, scale and its label's place follow
  its bounds and the label's length in that slot. *Why:* positions tuned for the two kinds of the first build
  overlapped or left the frame when a wider kind or a longer word landed in that slot.
- **Check the combinations, priced first**: find one seed per combination (search seeds until each ordered pick is
  found; 5 kinds in 2 slots is 20). When a run takes seconds, check them all; when it takes minutes, check a sample
  that holds every kind in every slot once plus the extremes (widest item, longest label), and the rest once before
  delivery (`scenewright-director` `verify.md` §1, §3). One lucky seed proves nothing.
- **An invariant that the parts agree**: the visible labels, the DOM text and the sound all name the pick, and two
  fresh loads without `?seed=` give different picks.
- **Fewer distinct results than combinations** (20 picks, 3 distinct tunes) is a design gap: count the distinct
  outputs of each dependent part, not only the inputs.
