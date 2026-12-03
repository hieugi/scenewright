# Changelog — 06 · Desert island

Four review rounds, newest first. Rounds 1–3 used a person impostor baked from a user-supplied scan and stayed local;
round 4 rebuilt the person in code and published the demo. Plugin versions refer to the repo `CHANGELOG.md`.

## Round 4b — user feedback on round 4 (v0.25.1)

### Changes
- Shark rate by weather (user): noon + sunny or clear a bit more often (one visit every 80–110 s, fin up ~27 % of the
  time, was ~17 %), noon + light wind as before (~3 visits in 5, one every ~2.3 min), every other time and weather none
  (overcast noon had 0.4 before). Visits are scheduled at the highest rate with an evenly spread rank per visit; a visit
  shows while its rank is under the current rate (0.1-wide fade, so a weather change mid-visit fades instead of popping).

### Review
- The person: "ugly, but with the fixed, distant camera it does not matter much; fine for this case".

### Skill updates
- `scenewright-procedural` `references/variants.md` §7: a visit rate that depends on the state = one schedule at the highest
  rate + a rank per visit (v0.25.1).

## Round 4 — scenewright-director v0.25 (100 % code, light-profile pass)

### Changes
- **The castaway is built in code at page load** (the user chose this over a Blender-built file): a signed distance
  field of ~70 primitives in the seated pose, clothes and hair as shells of the full body field cut at hems (region =
  nearest primitive group + hem lines, so no skin shows where blended parts meet), surface nets on a narrow band,
  vertices projected onto the surface, field-gradient normals, ambient occlusion from the field, colour and roughness
  from region rules, a fabric/hair bump in the fragment shader that fades below pixel size. Three skinned meshes (body,
  two arms) on one VRM-named skeleton; weights from per-bone primitive distance. Built in a Web Worker (~1.2 s on the dev
  VM's CPU) while the island loads. The impostor, its maps and the shadow proxy (~430 KB) are gone.
- **Light motion**, a pure function of (t, time, weather): breathing, sway, held glances spread over spine, chest, neck
  and head (at most ~30°), warming the hands over the knees while the fire burns (two-bone IK on an arc, palms to the
  flames), hunched with the head down and a light shiver in rain and storm, wind ripples on shirt and hair.
- **Creatures were out in rough weather** (user report): strong wind still had gulls 0.45 and crabs 0.4. Strong wind,
  rain and storm now hide gulls, crabs and the shark (sound follows the same table).
- **The shark was in front of the camera too often** (user report): it no longer patrols the frame. It surfaces in
  visits — first ~45 s after load, then every 2–3 min, 20–30 s each, the whole pass inside the frame, ~70 % far beyond
  the island (in the band of open sea beside it, never hidden behind it) and ~30 % in front of it; surfaced ~17 % of the
  time, 89 % of that inside the frame, instead of patrolling in view most of the noon.
- **Storm surf looked like stakes sticking out of the sea** (user report): crests were ~9 m segments along the shore,
  up to ~2.9 m high, with a 0.75 m front on a ~1 m mesh. Now long continuous crests, a soft height cap, a front never
  narrower than ~2 mesh cells (`0.06 × distance`), the open-sea swell fading out in the surf zone.
- **Light profile:** sea fan mesh 77 k → 41 k vertices (same ring spacing up to 2.5 km, 6 coarse rings beyond, 25 %
  fewer segments), fog colour per vertex, glints skipped when there is no sun, moon or fire, rain ripples and caustics
  only near the camera; automatic render scale in steps (1.0 → 0.85 → 0.72 → 0.6 while frames take over 34 ms, then
  locks). Dev-VM frame time at the same `t`: 2.4 s → 2.0 s (relative only).
- Smooth rocks (merged-vertex icospheres with pits, flats and per-vertex shade instead of flat-shaded icosahedra), seat
  log with closed, splintered ends settled into the sloping sand, tapered and charred firewood. Random draws were kept
  identical, so nothing placed after them moved.

### Review
- Blind A/B against round 3 (image-only critic, 13 pairs, then 10): **the sea in rough weather now wins** — round 3 had
  "a teal slab", "glass walls", "an ice-cube block" of water near the shore; the new surf reads as rolling swells.
- **The code-built person loses up close:** 2/10 in the first round ("football-pad shoulders", "no neck", "jagged
  hems", "clay figure", "the yellow shirt glows at night"), 2–3/10 after anatomy fixes against 5–6/10 for the scan
  impostor. A final pass (one shoulder form owned by the torso, trapezius rising into the neck, fuller arms, trousers to
  the ankle, drape folds, glances ≤ 30°) was checked by eye only. At the main framing (~58 px) both read as a person.
- Shared faults the critic named, partly fixed: firewood as clean cylinders (now tapered and charred), seat log with flat
  ends floating on the slope (closed ends, settled into the sand), rocks (smooth stones with shade now; a checkerboard
  glow on them removed). Left as they were: the marbled small-wave texture on the sea, the hard wet-sand line, the
  billboard-like flame.
- Not measured here: fps on the laptop (HUD), the person in motion, the shark rate.

### Skill updates
- `scenewright-animation` `references/rigging.md` §7b (new) and SKILL.md step 2: pure-code characters built at load as a
  blended SDF, the anatomy traps above, and the expected score up close (v0.25.0).
- `scenewright-procedural` `references/gaps.md` §6 (surf wider than the mesh), `variants.md` §5 (wildlife per weather row) and §7
  (rare visitors as visits), `perf.md` §4 (stepped auto scale) and §7 (finding the expensive part), `geometry.md` §2
  (non-indexed primitives, keeping random draws) (v0.25.0).

### Not yet in the skills
- Distribute a glance over the spine also for walking characters (`scenewright-animation` runtime has look-at only on the head).
- The marbled look of a tiled small-wave normal map at grazing angles (needs a fix in the sea shading first).

## Round 3 — scenewright-director v0.19

### Changes
- Fixes requested before this round: the shark always swam left to right; palm leaves blowing off in a storm was wrong.
- The shark becomes a patrolling animal on a deterministic path (patrol, arc turns, circling, drifting, diving, rare
  crossings both ways).
- Storm debris comes from bushes and dry sand instead of palm leaves.
- A round-2 regression in the palm crowns (RNG call count) fixed. It was caught by re-rendering the praised views at the
  same `t` each round and comparing them: keep praised parts byte-stable.

### Review
- The requested fixes were the input of this round; the original notes record no further verdict.

### Skill updates
- None.

## Round 2 — scenewright-director v0.18 → v0.19

### Changes
- Fire as a pure function of the current (time, weather), weather taking priority; goes fully out in 2.6 s. Checked over
  1,225 transition pairs and 2,000 random button sequences, 0 errors.
- Fire light 42 → 7.5 cd (lights sized to the visible source).
- Every wind-driven oscillation uses an integrated phase instead of `frequency × t` (leaf phase rate jumped to 26.7 rad/s
  during a wind change; 2.8 rad/s after the fix).
- Submerged shark body, shipwreck debris, a coconut bunch.
- Person colour generated in code from region labels: shape from the scan, colour from code ("model as a mould"). Fog
  matched to the engine's built-in formula (the person had turned ghostly in rain).

### Review
- The reviewer chose code colour as the default: "no problem in practice" at the main framing.
- Blind A/B on the person (scan colour vs code colour, 6 pairs, critic and SSIM): at the main framing (person about 58 px
  tall) SSIM 0.92–0.99 and a draw at sunset and night; at a 550 px close-up the code version looks fake (plain shirt,
  uniform hair, no beard).
- A 206 MB user scan became a ~440 KB impostor; the code-coloured variant adds 22 KB.

### Skill updates
- `scenewright-models` `references/model-guided.md` §1–§3 (new in v0.19.0): when to offer the mould option, three forms by camera
  freedom (relightable impostor, simplified mesh, measurements only), the impostor workflow; §3 also says fog must use the
  engine materials' formula. `scenewright-models` `SKILL.md` step 1b.
- `scenewright-director` `SKILL.md` stage 1 (ask about the mould option) and `scenewright-materials` `references/approach.md` §5 (v0.19.0).
- `scenewright-models` `templates/blender/impostor_*.py` (v0.20.0): the one-off script of this scene generalized into a reusable
  Blender pipeline with tests.
- Test case `desert-island` in `scenewright-director` `evals/`.

### Not yet in the skills
- State that depends on button order is a bug: make state a pure function of the current combination.
- Integrate phase over time instead of `frequency × t`, so oscillations do not jolt when the rate changes.

## Round 1 — scenewright-director v0.18

### Changes
- Full scene: 8-wave Gerstner sea plus shore waves from a precomputed shore texture, palms with layered wind, bushes,
  creatures, fire, rain, lightning, sound, 35 time × weather combinations.
- Person as a relightable impostor plus an invisible shadow proxy.

### Review
- Praised: waves and water colour (turquoise near the island, deep blue offshore), sun and fire reflections, sky and
  weather, palms ("very good"), the shark's V wake.
- Bugs: fire depended on button order (rain → Night relit it), embers still glowing in a storm, fire light far too strong
  (a tiny campfire lit the beach like a floodlight), palms and waves jolted when the wind changed, the shark was only a fin.
- Missing: shipwreck debris, coconuts.

### Skill updates
- None; the fixes and lessons came in round 2.
