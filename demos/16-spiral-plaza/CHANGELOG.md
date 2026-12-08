# Changelog — demo 16, Spiral Plaza

Newest first. Built with scenewright v0.43.0 to test what that version added, all ideas from shader-skills:
- GLSL lint;
- exact / bound / approximate labels on distance functions and the corrected twist;
- Oklab / OkLCh ramps;
- hex-tiling;
- level of detail chosen by pixel error.

All four rounds ran as one closed autopilot loop (`scenewright-director` `autopilot.md`, `loop.mjs`) with no stop for
the user. The user agreed to the cost in advance; the run also measured the loop's token use.

Each round:
- one builder subagent fixed the merged defect list;
- the lead captured 11 views at four times of day;
- `loop.mjs gates` read the in-page invariants, the budget and the lint;
- `measure.mjs` checked the frames under day and night profiles;
- three image-only critics scored the round: light, materials and construction, composition and world logic;
- a blind judge compared the new round with the previous one on 5–6 views;
- `loop.mjs record` and `decide` closed the round.

The loop stopped at its round cap (4), with round 4 the best.

| Round | Median wow | Judge vs previous | Gates failing | Loop minutes |
|---|---|---|---|---|
| 1 | 3.5 | — | 0 of 14 | 26.5 |
| 2 | 5 | better, 5 of 5 views | 0 of 14 | 21.9 |
| 3 | 6 | better, 5 of 6 views | 0 of 14 | 19.8 |
| 4 | 6 | better, 4 of 6 views | 0 of 14 | 18.3 |

Its lessons went into the skills in v0.43.1 (and the estimate in v0.43.0): see "Skill updates" at the end.

## Review on the user's screen — the spire's wall at sunset, the twisted brass at the foot

- **User:**
  - at sunset the spire's brass edges are bright but its stone wall is dark, darker than at blue hour or at night;
  - the twisted brass does not reach the brass collar on the base: a gap is left.
- **Measured:**
  - In clay (every material grey), the shaded wall of the raymarched shaft read 0.15 at sunset, 0.25 at blue hour and
    0.19 at night, the wrong order.
  - The shaded steps of the plinth, a mesh in the same frame with the same stone, read 0.21, 0.15 and 0.10.
- **Cause:** the spire's own shader had drifted from the scene's light model over the rounds:
  - a cool "night fill", keyed to the lanterns being on and growing as the zenith darkened, lifted the wall after
    sunset;
  - the lanterns lit the spire through a formula of their own;
  - the ambient at the foot was darkened to 0.55.
- **Fix:**
  - **Light:** the spire now uses the meshes' exact light terms:
    - the same hemisphere irradiance (`mix(ground, sky, 0.5 + 0.5 n.y)` times 1/π);
    - the same `lanternIrr`, kept off the upper spire by the lanterns' shades.
  - **Removed:** the extra fill.
  - **Foot:** its occlusion is gentler.
  - **Result:** in clay the shaft now reads 0.18, 0.13 and 0.11 against the plinth's 0.21, 0.15 and 0.10.
  - **Brass:** the edges still glow at sunset, because polished brass mirrors the bright sunset sky while the wall
    facing the hero camera is in shadow: the sun sets behind the spire from that viewpoint.
- **Foot of the spire:**
  - the twisted brass inlays stopped above the first band, a choice from round 3 against tangling at the foot;
  - they now run from the brass collar up, and under each band instead of stopping short of it.
- **Review:** all 7 invariants pass; negative controls fail as they should; lint 0 / 0; screenshot updated.

## After the loop — the GPU property check of the spire

- **Changes:** the lead ran the GPU property check again on the final distance field. The check covers signs, exact
  projection, the bound of the corrected twist and the bound of the whole field.
  - **Whole field:** it failed in 2.5 % of the sample pairs. The rounded edges of the brass bands use
    `length(max(side, slab, 0))`, which is a bound only when the two gradients are orthogonal. The twisted side has a
    vertical gradient part, so the term can grow up to √2 times faster than the distance. It is now divided by √2,
    and the check passes. The image is unchanged (same luma percentiles, side-by-side check in the close view).
  - **Exact-projection group:** one sample failed. The check's own sampling shell around the collar started at the
    collar's radius plus 5 cm, which put a few points inside the cylinder's corner. It now starts beyond the corner
    radius `sqrt(r² + (h/2)²)`, and all four groups pass.
- **Review:** all 7 invariants pass; the negative controls still fail; lint 0 / 0.

## Round 4 (autopilot, last) — golden hour, the spire at night, metal brass, the high view

- **Changes:**
  - **Golden hour:**
    - the sun is warmer and stronger, with lower exposure and thinner haze;
    - the zenith is deeper blue and the sky fill is less teal.
  - **Spire at blue hour and night:**
    - the four ring lanterns light only the foot of the spire: one pool per lamp, about a third as bright as on the
      paving, fading out within about 2 m above the lamp heads;
    - the upper spire is a cool silhouette lit by the sky.
  - **Brass:**
    - real metal again (F0 about 0.91, 0.78, 0.42; roughness 0.26–0.34);
    - it reflects the sky ramp by direction plus the sunlit plaza, with a warm tint only at grazing angles (round 2 had
      blue chrome rims, round 3 had flat paint).
  - **Spire stone:**
    - less ambient and bounce, so the sun direction reads;
    - buff albedo;
    - the plinth is now the same stone, with block joints.
  - **High view:** moved to the opposite diagonal, so both avenues fan out from the spire as a V. The avenues were on
    the spire's axes all along; the old camera made one of them look as if it left the plaza's corner.
  - **Plaza:** wider, darker flag joints; dark risers and lit nosings on the steps.
  - **Lanterns:**
    - grey cast iron with a sheen;
    - glass that reflects the sky in daytime;
    - the hero camera moved so two posts no longer line up.
  - **Sun:** a 2.2° disc that replaces the sky behind it, red-orange near the horizon.
  - **Cypresses:**
    - backlit cypresses lose their front fill and gain a rim;
    - less sideways jitter in the rows;
    - no pale ring at the foot.
  - **Night and blue hour:** a little more sky fill on the ground at night; the blue-hour zenith is less saturated.
  - **Lantern pools and bushes:** the pools fade towards their edges; the bushes shade smoothly.
- **Review:**
  - **Scores:** median wow 6 (light 6, materials 5, composition 6).
  - **Blind judge:** round 4 better in 4 of 6 views; round 3 kept the night hero and the high view.
  - **Critics, still open:**
    - the spire reads as stacked drums rather than one twisted shaft;
    - the brass still reads partly as copper or plastic;
    - the lantern pools have hard edges, and nearby posts and trunks get no lantern light;
    - in the hero view, the gate is pinned to the left edge;
    - the plaza seen from above looks like a rug.
  - **Measured:** the night frame stays very dark (luma P50 0.05, P95 0.16, the night profile flags it).
  - **Not done:** the continuous twisted shaft, which is too big a change for a last round.

## Round 3 (autopilot) — limestone and brass, fields, gates, lanterns after the full sunset

- **Changes:**
  - **Start card:** gone before the page reports ready, so the first capture is no longer dimmed.
  - **Spire:**
    - matte warm limestone ashlar with staggered joints;
    - thicker brass bands seated on the stone with rounded edges;
    - inlays that stop short of the bands;
    - lantern light on the spire from the ring lamps.
  - **Lanterns:**
    - bigger head with a plinth, rings and an amber glass gradient;
    - pools of different sizes;
    - light only after the whole sun disc has set.
  - **Fog and fields:**
    - height fog averaged along the ray;
    - field parcels (meadow, stubble, dry grass, ploughed land);
    - instanced hedgerows and field trees (2 draw calls).
  - **Gates:** about 60 m tall, so they read at the end of each avenue.
  - **Paths:** honey-stone paths from the lantern ring to each avenue.
  - **Sun:** a disc that reddens as it sets, with a glow lobe on the sun itself.
  - **Cypresses:** jitter, gaps and younger trees, so rows and shadows no longer fall as regular bands.
  - **Paving:** larger, paler flags.
  - **Shadows:** a wider shadow frustum, so the spire's shadow is no longer cut off.
- **Review:**
  - **Scores:** median wow 6 (light 6, materials 4, composition 6).
  - **Blind judge:** round 3 better in 5 of 6 views.
  - **Regressions:** the brass turned to flat orange paint, and the spire looked self-lit after sunset.
  - **Critics:** golden hour was washed out to cream.

## Round 2 (autopilot) — night, sky, plaza edge, spire structure, a stronger sky check

- **Changes:**
  - **Night:** each lantern's range is a third of the spacing, decay 2; night exposure is 1.5 EV lower; the night
    ambient is cool and close to zero.
  - **Sky:**
    - four stops per row, with a blue zenith while the sun is up and a visible sun disc;
    - shadows last until the sun reaches the horizon.
  - **Fog and land:**
    - height fog coloured from the sky's horizon;
    - two hill ridges with aerial perspective;
    - gentle swells.
  - **Plaza edge:** two 14 cm steps of long kerb blocks.
  - **Spire:**
    - bands that follow the twisted section (bound, divided by L);
    - a base course, a collar and a finial.
  - **Lanterns:** about 4.2 m cast-iron lanterns, set out on a ring round the spire and along the avenue rows (no
    longer at random).
  - **Shadows and avenues:** instanced contact shadows; warm gravel roads; a stone gate at the end of each avenue.
  - **`skyRampEven`:** now also checks the middle of each of 24 blends: no lightness dip, and chroma at least 0.75 of
    the ends. OkLCh passes; `?mix=rgb` fails (3 blends, worst chroma ratio 0.498). In round 1 the check also passed
    with RGB, so it could not show what Oklab adds.
  - **HUD:** a compact, foldable panel in the corner.
- **Review:**
  - **Scores:** median wow 5 (light 5, materials 4, composition 5).
  - **Blind judge:** round 2 better in all 5 views.
  - **Measured:** night went from too bright (luma P50 0.43) to very dark (P50 0.05).

## Round 1 (autopilot) — first build

- **Built:**
  - the raymarched spire on a cylinder proxy with depth written, `?diag=march` counters and the corrected twist;
  - the baked sandstone tile with hex-tiling;
  - the OkLCh time-of-day ramp;
  - instanced cypresses and lanterns with two levels chosen by pixel error;
  - the in-page invariants and the GPU property check of the spire.
- **Review:**
  - **Scores:** median wow 3.5.
  - **Gates:** 14 of 14 passing.
  - **Critics:** the night was not dark, the world outside the plaza was empty, the plaza edge was a thin slab, the
    sky had no blue zenith before blue hour, the stone looked like plastic and the brass like cardboard.

## Token use of the loop

New tokens (input not read from the cache, plus output), from each agent's own usage records:

| Round | Builder | Critics | Judge | Subagents |
|---|---|---|---|---|
| 1 | 376k | 208k (4 critics) | — | 584k |
| 2 | 287k | 185k | 53k | 525k |
| 3 | 508k | 197k | 56k | 761k |
| 4 | 256k | 195k | 55k | 506k |

- **Totals:**
  - subagents: about 2.38 M;
  - the lead: 0.38 M;
  - the whole loop with the hand-over: 2.76 M new tokens and 58 M processed (cache reads included), in 87 minutes of
    loop time.
- **Estimate:** the estimate given before the loop was 0.9–2.1 M and 106–230 minutes. `loop.mjs estimate` was
  recalibrated on these figures in v0.43.0.
- **Round 3:** the builder cost more because it was resumed after a long capture.
- **Compaction:** the context was compacted three times during the run. Each time the loop resumed from `LOOP.json`
  and the lead's state notes without an error.

## Skill updates

All in v0.43.1 unless noted:
- `scenewright-procedural` `references/raymarch-sdf.md` §11:
  - the rounded intersection is a bound only where the gradients are orthogonal; divide its outer term by √2 next to
    a twist;
  - run the Lipschitz test on the whole field after every shape change;
  - a marched object inside a mesh scene lights itself with the scene's own terms, checked in clay against a mesh of
    the same albedo at every stop of the slider.
- `scenewright-procedural` `templates/sdf-props.glsl`: why the sampling shell starts beyond the corner radius.
- `scenewright-lighting` `references/verify.md` §2: the clay check for a custom-shaded object among meshes.
- `scenewright-director` `references/verify-gates.md` §8: every acceptance check needs a switch that must make it fail.
- `scenewright-director` `references/verify-gates.md` §12: a new row for light that changes in the wrong order across a
  slider.
- `scenewright-director` `references/critic-prompts.md` §3, §5:
  - decode the judge by `better` and the key only;
  - give fixers target ranges;
  - check layout defects in the code first.
- `scenewright-director` `scripts/loop.mjs` estimate (v0.43.0): recalibrated on this loop's measured tokens; a lone
  builder's fix round costs about as much as its first build.
