# Changelog — 07a · Forest flight, anime painted-background style

Review rounds with a human reviewer, newest first (rounds 2 and 3 are reported together, as in the original notes). The
reviewer approved the final round. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 5 (final) — scenewright-director v0.21.3

### Changes
- Ambience by place: wind in leaves, water level by continuous distance to the stream or river edge, distant birdsong on
  the music's scale.

### Review
- "7a is OK." Approved.

### Skill updates
- `scenewright-procedural` `references/audio.md` §9 (v0.21.4): ambience level follows continuous distance to its source, not region
  labels (labels make the level jump).
- Test case `forest-dove-flight` in `scenewright-director` `evals/` updated in v0.21.4: `01-cartoon-style` asks for the style family,
  `09-music-and-wings` rewritten, new `11-camera-comfort`.

## Round 4 — scenewright-director v0.21.1–v0.21.2

### Changes
- Camera comfort: the bug only drifts slowly (5–11 s periods, nothing above ~0.2 Hz), long smoothed camera heading, roll
  only on long turns.
- Wing hum moved into harmonics 2–8, first −11 then −6 dB below the music.
- 5 bird species × 10 appearance patterns.

### Review
- "No more queasiness"; birds fine; wing sound fine at −6 dB.
- Measured comfort fix: bug position on screen σ 7.8–8.3 % → 0.87–0.93 % of the width horizontally, 4.1 % → 1.1 % of the
  height vertically; energy above 0.5 Hz in the vertical motion 92–94 % → ~1 %.

### Skill updates
- `scenewright-procedural` `references/audio.md` §10 (new in v0.21.3): a subject's own sound belongs inside the music — one
  continuous layer whose gain follows the subject's state, pitched on a note of the music's key, energy in harmonics 2–8
  (laptop speakers play little below ~150 Hz), about −6 dB under the music. The ladybug hum went −17 dB (inaudible) →
  −11 dB (barely) → −6 dB (approved); the round-1 pigeon flaps had been loud, abrupt and played while not flapping.

## Rounds 2–3 — scenewright-director v0.21.0

### Changes
- Painted look: soft terminator shifted by brush noise fixed to objects/world, blue-green shadows, fog layered per tree,
  parallel sunbeam sheets, painted clouds.
- Broadleaf forest instead of pines (that style rarely paints conifers): curved mossy trunks, buttress roots, vines,
  painted leaf clusters facing the camera, 8 variants in one draw call; scheduled shrines.
- Ladybug rebuilt in code from measured proportions (shape tables and a few curves; colour and material in code, no asset
  on the page), with an analytic motion-blurred wing fan.
- A-major waltz with a wing hum on the dominant note.

### Review
- Picture fine ("the other aspects look good"), about 51 fps on the target laptop.
- But the frame swaying with the bug was "extremely bad": queasy, felt laggy despite 51 fps. The bug wobbled 0.7–4 Hz by a
  few degrees of view and the camera was glued to a winding path.
- Wing sound inaudible. Passing birds too uniform.
- After the style change the reviewer said the music "obviously has to change too"; unprompted birdsong was praised.

### Skill updates
- `scenewright-procedural` `references/animation-video.md` §3 (v0.21.1, linked from `references/camera.md` §1): a follow camera must
  not shake the frame — two layers, a strongly smoothed camera and a subject that only drifts slowly in frame (nothing
  above ~0.5 Hz); amplitudes in degrees or percent of frame, not metres; a sway parameter; measure on-screen trajectory,
  horizon angle and camera angular velocity.
- `scenewright-procedural` `references/audio.md` §9 (v0.21.2): music follows the visual style; add fitting ambience even if not
  asked (birds, wind, water), below the music, seeded, on its own bus.
- `scenewright-models` `references/model-guided.md` §2: the ladybug is the "measurements only" form of using a model as a mould
  (the form exists since v0.19.0; no change to the skill).
- `scenewright-director` `references/styles.md` §3 lists brush strokes fixed to the screen as a trap (they swim when the camera
  moves; attach strokes to objects or the world). `styles.md` is in the skill since v0.21.0; the plugin changelog does not
  say when this trap was added.

## Round 1 — scenewright-director v0.20

### Changes
- White pigeon, pine forest, 3D toon low-poly, very light profile.
- Infinite seeded flight path with a ≥ 2 m corridor, region schedule (stream / river / lake / meadow about once a minute),
  floating origin, light atlas baked per tile.
- Pentatonic loop and wing flaps.

### Review
- "Cartoon" meant the famous painted-background style, 3D-as-2D; this was "a bit off-topic".
- The bird is the subject and looked "very fake": switch to a ladybug.
- Wing-flap sound "very bad".
- Noticed and liked the region schedule along the path.

### Skill updates
- `scenewright-director` `SKILL.md` stage 1 and `references/styles.md` §1–§3 (new in v0.21.0): when the user says "cartoon", ask for
  the style family — 3–4 named families with look and cost (painted anime backgrounds, cel shading, low-poly toon,
  Pixar-style 3D, watercolour), whether the subject shares the style, default low-poly toon; trees, props and music follow
  the chosen tradition. `SCENE-BRIEF` template updated.
