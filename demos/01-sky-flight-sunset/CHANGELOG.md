# Changelog — 01 · Sky flight at sunset

Six review rounds, newest first. Rounds 1–4 ran the brief twice, with and without the skill, and a human compared the two
blind (labels A/B shuffled); rounds 5–6 were checked by the image-only critic. Plugin versions refer to the repo
[CHANGELOG.md](../../CHANGELOG.md).

## Round 6 — scenewright-director v0.23

### Changes
- New brief: ≥ 30 fps on weak machines; real-looking farmland instead of multicoloured polygons; city buildings as real
  volumes with street lights at night; HUD back on screen with the time and weather parameters.
- Farmland: field systems on a warped ~1.5 km Voronoi, each with its own orientation, strip width and crop mix; long
  strips in staggered rows, some split; narrow low-saturation palette; verges, hedgerows with long low-sun shadows, a track
  and tree line on block borders; villages strung along a street. All lines box-filtered by pixel footprint.
- City: one lot layout (150 m blocks, 3 × 3 cells of 50 m, an avenue every 6 blocks, at most one tower per block, towers
  packed downtown) shared by a ray walk through the lot grid (near), sun shadows from the same data, and a statistical far
  layer (roofs, view- and sun-dependent façades, shadowed ground, lights).
- Night: energy-conserving lamp points that turn into lines, then area averages, as they shrink below a pixel; lights
  follow the building footprint; per-segment street brightness, whiter avenues; sparse warm windows in towers.
- Speed: baked terrain slope, 2 light samples for far clouds, resolution controller aimed at ≥ 30 fps with two lower levels;
  frames slower than 500 ms no longer stall the controller.
- HUD on by default (top left) and a clickable control panel (top right) for time of day, weather, drops and sound;
  keys `T`/`W` cycle time and weather.

### Review
- Image-only critic, 2 rounds. Fixed after round 1: towers glowing grey at night, lights past the city edge, cross-shaped
  village glyphs, towers spread across the whole city, swirling field borders (a too-strong domain warp), purple soil.
- Still open after round 2 (critic): city roofs read as speckle at mid distance; tower heights and widths too uniform;
  Voronoi junctions visible in farmland; dark hedgerow streaks in the sunset foreground; village light dashes similar in
  shape; highways at night are continuous lines (kept from round 5).
- Sunset + sunny vs round 5: brightness difference ≤ 0.002, contrast ratio 1.000–1.005; sky and clouds unchanged.
- fps not yet measured on the reference laptop.

## Round 5 — scenewright-procedural v0.5.0

### Changes
- New brief: add 6 times of day × 5 weathers to the approved round-4 scene.
- Separate axes combined by one function, per-preset exposure, occluded lights fully off (no stars in a storm), 2.5 s
  parameter blends, terrain shadow re-baked in bands, lightning as a pure function of `t`, drops on the glass.
- Final packaging: random variant per load, no on-screen UI, hidden keys.

### Review
- Critic only (image-only reviewer, 2 rounds), single run.
- Default sunset + sunny vs round 4: brightness difference 0, contrast ratio 1.000.
- The first pass made night as bright as day (mean luma 0.42); fixed by per-preset exposure.

### Skill updates
- `scenewright-procedural` `references/variants.md` §1–§10 (new in v0.6.0): the approved build is one point in parameter space whose
  defaults are the old values (A/B difference must be zero), axes + combine, per-preset exposure checked in numbers,
  occluded things switched fully off by threshold, transitions, random events as functions of time, screen overlays such
  as drops on glass, switch UI, verifying many variants. New test case `add-variants-keep-baseline` (9 criteria) in
  `scenewright-procedural` `evals/`.
- `scenewright-director` `references/verify.md` §7 (extending approved content); this workflow moved from `scenewright-procedural` to
  `scenewright-director` in v0.18.0.
- `scenewright-procedural` `references/gaps.md` §5 (v0.12.1, from a later look at this page): buildings seen from above are real
  volumes, decided by viewing angle, not altitude; the city here read as squares painted on the terrain.
- `scenewright-lighting` (new skill, v0.14.0): this scene is one of the three named reasons for splitting lighting out of
  `scenewright-procedural` (lighting was the most repeated fault).

## Round 4 — scenewright-procedural v0.4.0

### Changes
- New brief: optimise the round-2 file while keeping its look.
- Bake cloud weather map, heightmap and terrain shadow on the GPU; march clouds first and skip covered ground;
  Karis-weighted TAA; quality tiers differ only in resolution, chosen during load and then locked.

### Review
- "v0.4 is OK, fps holds at 30."
- Brightness within 0.5 %, contrast within 1 % of the original. Flicker pixels in the far-cloud band −53 % (no-skill run
  −63 %).
- Auto-check 8/9 with skill vs 7/8 without. No clear gap vs the no-skill run, partly because the brief itself asked for
  before/after screenshots.

### Skill updates
- `scenewright-procedural` `references/raymarch.md` §5 (fireflies and distant flicker): longer history for distant clouds, a trick
  found by the no-skill run in this round (the plugin changelog does not give the version).

### Not yet in the skills
- Brief design lesson: this brief asked for before/after screenshots, i.e. it handed the baseline the very A/B procedure
  the skill teaches. Test briefs should not contain the method under test (noted in the plugin changelog under v0.4.0;
  not a skill rule).

## Round 3 — scenewright-procedural v0.3.0

### Changes
- Optimisation ladder: bake static parts, cheaper distant clouds, adaptive quality tiers.

### Review
- ~50 fps, but "the only advantage is fps; every other aspect is far worse than v0.2": clouds re-drawn differently on every
  tier switch (each tier changed march steps, 20–56, and so the cloud shape), clouds like 2D stickers, ground like flat
  polygons.
- Measured contrast (luma std) fell from 0.17–0.19 to 0.10–0.115. The run had skipped the critic for time, so nobody
  caught it before the human review.

### Skill updates
- `scenewright-procedural` `references/raymarch.md` §4 (v0.4.0): quality tiers may differ only in resolution (and update rate);
  calibrate during load, then lock; only step down after sustained overload.
- `scenewright-procedural` `references/raymarch.md` §7 (new in v0.4.0): A/B each optimisation step against the baseline;
  §8 (new in v0.4.0): depth cues you must not sacrifice (self-shadowed clouds, fading distant clouds, detailed near clouds,
  ground with real relief and darker than the sky, small irregular fields); measured contrast as a cheap alarm.
- `scenewright-director` `SKILL.md` "Three habits" 2 (keep the approved look) and `references/verify.md` §5 (look-preserving
  optimisation); moved from `scenewright-procedural` to `scenewright-director` in v0.18.0.
- New test case `optimize-sky-flight-keep-look` (9 criteria) in `scenewright-procedural` `evals/` (v0.4.0).

## Round 2 — scenewright-procedural v0.2.0

### Changes
- Per-frame jitter + reprojected temporal accumulation; cirrus fixed in world space; slow, physically banked camera; long
  sun shadows, cloud shadows, water glints, city lights.

### Review
- Grain and stretching gone.
- New issues: bright points flickering in distant clouds; stutter (~12 fps on an integrated-GPU laptop).
- Auto-check 12/12 with skill vs 11/12 without (the no-skill run failed "camera does not shake").

### Skill updates
- `scenewright-procedural` `references/raymarch.md` (new in v0.3.0): §1 cost model, §2 measure with HUD and per-part switches,
  §3 optimisation ladder, §5 fireflies (normalised phase function: HG without `1/(4π)` and g = 0.75 peaks ~28×; soft-clamp
  energy, blend in tone-compressed space), §6 budget for integrated GPUs.
- Default target an integrated-GPU laptop at ≥ 30 fps at 1080p (v0.3.0); now the profile table in `scenewright-director`
  `references/profiles.md` (WebGL2 first, WebGPU only with a fallback).
- `scenewright-director` `references/verify.md` §4 (fps measured on the real device).

## Round 1 — scenewright-procedural v0.1.0

### Changes
- First build: raymarched cumulus layer, hand-placed ground map, synthesised cabin sound.

### Review
- With skill: camera and ground good, but clouds grainy "like old 8-bit images" and high cirrus wobbling and stretching.
- Without skill: better sky and soft clouds, but a shaking camera that caused dizziness and a ground "like a flat printed
  photo".
- Split: skill wins below the horizon, baseline above. Auto-check 9/9 both, so the criteria did not separate them. The
  critic only saw stills and missed the wobbling cirrus and shimmering grain.

### Skill updates
All shipped in v0.2.0:
- `scenewright-director` `SKILL.md` "Three habits" 1 and `references/verify.md` §1: verification includes consecutive-frame sheets
  and a frame-difference metric, not only stills (moved from `scenewright-procedural` to `scenewright-director` in v0.18.0).
- `scenewright-procedural` `references/gaps.md` §2 (volumetric clouds: per-frame jitter + reprojected accumulation instead of a fixed
  per-pixel jitter; dynamic resolution that does not "breathe"), §3 (cheap cirrus fixed in world space), §4 (terrain seen
  from altitude: ground with volume), §7 (sense of flight from parallax, no camera shake).
- `scenewright-procedural` `references/animation-video.md` §3 (camera comfort: no 6–10 Hz turbulence, rotate below ~0.1 Hz, bank only
  in turns with `atan(v·ω/g)`).
- Test case `sky-flight-sunset-view` (now 14 criteria, incl. ≥ 30 fps on an integrated GPU and no distant-cloud flicker);
  moved to `scenewright-director` `evals/` in v0.18.1.
