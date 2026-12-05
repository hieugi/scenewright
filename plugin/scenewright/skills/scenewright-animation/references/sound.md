# Sound from motion

Read this when: a moving character needs sounds tied to its motion: footsteps from gait events, flutter, levels, crowds.

Every action sound is fired by a clip event so it lands on the contact frame (anim notify); continuous layers follow a
measured quantity. Synthesis recipes and levels: `scenewright-audio` (`references/synthesis.md`).

| Event | Recipe (Web Audio) |
|---|---|
| footstep (paw pad) | sine thump 110 → 60 Hz, 60 ms + band-passed noise 1.3 kHz → 500 Hz, 50 ms; stone adds a 5 kHz claw tick, grass a longer, brighter noise; louder when running |
| launch (jump) | noise sweep 350 → 1400 Hz, 0.28 s + low effort thump |
| land | sine 85 → 42 Hz, 0.22 s + low-passed noise; gain from the fall speed; a soft cloth settle after |
| swing | band-passed noise sweep 300 → 2600 Hz, 0.22 s, slow attack |
| impact (prop on target) | straw thud (low-passed noise + 140 Hz sine) + metal ring (inharmonic partials 523, 1381, 2316, 3511 Hz) |
| hurt | thump + short formant noise "huff" around 600 Hz + cloth |
| cast charge / cast | rising triangle sweep with sparkle noise; bell chord (E5 B5 E6 B6) + a few high sparkles + low boom |
| wave, bow, sit, stand | cloth rustle (band-passed noise ~1.6 kHz, slow attack; grain-based foley sounds more real: `scenewright-audio` `references/music-events.md` §12); sit adds a soft thump |
| scarf flutter (continuous) | band-passed noise 0.9–2.5 kHz, gain ∝ (cloth speed)², from the free ends of the strips |
| wind bed | low band-passed noise, tiny level |

- Pan each character's sounds by its screen position; in an A/B scene lower each footstep (both characters step at once).
- A short generated impulse reverb (0.9 s) places sounds in an open courtyard.
- Unlock the AudioContext on the first click or key; the scene must work silently before.
- Check with `scenewright-director` `scripts/record-sfx.mjs` (per-button recording) and the event log in `__check().events`.
- Footsteps come from the distance-driven gait phase (`scenewright-procedural` `characters.md` §1, `templates/motion-feel.js`), so
  a blocked character makes no steps and stopping makes no extra step.
- Many characters or fast repeats (a crowd, a herd, a combo): send every event through the sound governor (`scenewright-audio` `references/music-events.md` §11) — gesture keys per landing or per footfall pair, no-repeat variants, 3–5 % pitch jitter.
- Landing and hit sounds scale with the same severity value that drives the camera and hit-stop (`game-feel.md` §5–6);
  big events may duck the music (`scenewright-audio` `references/music-events.md` §13).
- Calm styles: one soft sound per gesture, low-passed, footsteps ~16 dB under the main event sounds (`game-feel.md` §4).
