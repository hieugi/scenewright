---
name: scenewright-audio
description: Makes sound for web scenes and games entirely in code (Web Audio): sound effects, ambience loops, music that follows the style or the game state, foley, reward sounds and many sound events at once, with measured loudness. Use whenever a scene or game needs sound or music, or the user says it is silent, too loud, harsh, repetitive, clicks or crackles, the loop has a seam, the music clashes, or footsteps and hits all sound the same; also for a pack of game SFX or one specific sound. Contact timing of character sounds is scenewright-animation; whole scenes start at scenewright-director.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Runs in a modern browser (Web Audio); the governor template is a plain ES module tested with Node 20+; offline checks use an OfflineAudioContext.
metadata:
  suite: "scenewright"
  version: "0.46.0"
---

# scenewright-audio: sound and music generated in code

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

> For a **whole scene** start at `scenewright-director`: it settles purpose and profile (`light` / `showcase` / `video`), the
> sound budget and the style, and hands the sound here. The three habits, verification and page contract live there.

Sound is synthesized, never loaded from files: seeded DSP into buffers for effects, a live Web Audio graph for ambience,
buses and music. The recipe comes from two independent projects that reached high quality with no audio files (an
underwater WebGPU scene, abyssal-garden, MIT, author Noniv; and a harbor FPS case study with about 60 DSP sounds), refined
by blind A/B listening in the test demos. Seeded noise, biquads, envelopes, modal synthesis, loop crossfade and WAV export
are shared with the other generated content: `scenewright-procedural` `templates/procgen-core.js`.

## Core principles

1. **Two models, used together.** Offline DSP into `Float32Array` buffers for short effects and many variants; a live graph
   for continuous ambience, buses, reverb and music (`synthesis.md` §1–3).
2. **Everything has a seed and variants that sound different.** Each sound is a recipe entry with `n` seeded variants;
   variants differ audibly (pitch, layers, timing), not only in noise samples (§3–4).
3. **Levels are measured, not guessed.** Normalize every sound to its peak, limit the master, target −16 to −19 LUFS with
   peaks below −1 dBFS, and record the numbers per sound (§8). Owners almost always want quieter and lower: start there.
4. **Music answers the picture and the game.** The musical language follows the visual style; cues change on the bar
   line; continuous layers and reward sounds are tuned to the current key or chord (`music-events.md` §9–10, §13).
5. **Density is managed before the mix.** Many events per second go through a governor (rate limit, ducking by overlap,
   quietest-voice steal, one sound per gesture, onset jitter), not through a harder compressor (§11).

## Workflow

1. **Read the brief** (`scenewright-director`): profile, style, platform (laptop speakers drop below ~150 Hz), which
   events exist and how often they fire.
2. **List the sounds** as a recipe table: name, generator, variants, sample rate, peak, bus, voice cap, priority, boot or
   deferred (§3). Add ambience that fits the place even when the brief does not ask (§9).
3. **Synthesize** boot sounds at start and the rest in time slices of about 6 ms so loading never hitches (§7); open the
   context at load and resume it on the first user gesture (§8), with a mute key and a separate music toggle.
4. **Wire buses** (world, near, ambience, music → lowpass → gentle or no compressor → soft clip → out) and reverb (§5).
5. **Route events** through `templates/sfx-governor.js` when anything can fire more than a few times per second (§11).
6. **Measure and listen**: loudness, peaks, loop seams, variant similarity, the subject layer vs the music; then let the
   user listen early, one change per round.

## Technique table

| Need | Technique | Read |
|---|---|---|
| Choosing live graph vs offline DSP | Both: DSP buffers for SFX, graph for ambience, buses, music | `synthesis.md` §1–3 |
| Gunshots, clicks, footsteps, rain, wind, sea, thunder, UI | Recipe book: transient + body + tail, modal for metal, wood, glass | `synthesis.md` §4 |
| Game SFX pack (jump, coin, hit, explosion) | Short harsh impacts, audibly different variants, praised shapes | `synthesis.md` §4 |
| Buses, reverb, 3D sound, voice limits, no Web Audio | Bus chain, generated IRs, HRTF near / equalpower far, silent stub | `synthesis.md` §5 |
| Music that thickens with intensity | One beat clock, always-playing layers, gains move | `synthesis.md` §6 |
| Loudness, loop flatness, NaN safety | Peak normalize, master limit, flat loops measured in RMS windows | `synthesis.md` §8 |
| Music and ambience for a scene to watch | Musical language follows the style; ambience by continuous distance | `music-events.md` §9 |
| A subject's own sound (wings, engine, steps) under music | One continuous layer, gain only, tuned to the key, harmonics for laptops | `music-events.md` §10 |
| Many events per second (crowds, tiles, bullets, pickups) | Governor: token bucket, ducking, voice steal, gestures, spacing | `music-events.md` §11 |
| Paper, cloth, leaves, gravel, snow | Grain-based foley, gated bed, object resonances | `music-events.md` §12 |
| Adaptive music, ducking, pickups and rewards | Cues on the bar line, duck by automation, reward notes from the chord | `music-events.md` §13 |
| Calm piano | Stretched partials, hammer comb, detuned strings, two-stage decay | `music-events.md` §14 |
| Sounds fired by character motion (steps, landings) | Contact frames and events | `scenewright-animation` `references/sound.md` |

## Verification

- Record each sound or the page's graph offline (`OfflineAudioContext`, or `scenewright-director` `scripts/record-sfx.mjs`)
  and check: integrated LUFS, true peak, loop-seam level step, RMS over 0.5 s windows across loops (±3 dB), band energies,
  correlation between two variants after aligning onsets (about 0.5 or more = nearly identical).
- Rapid triggering of every event must not distort or rattle; the governor keeps the summed level steady.
- The user's ears overrule spectral targets: report the numbers, then ask them to listen.

## Common traps

- **Web Audio given NaN or Infinity throws**, and inside the frame loop that freezes the scene: guard every value (§8).
- **Driving audio from the frame loop:** schedule ahead on `ctx.currentTime` from a timer (§2, §6).
- **A fade inside an ambience loop** ("starts quiet, gets loud, so it can't loop"): loops are flat; intensity is a parameter.
- **A fast bus compressor on transient sounds** flattens paper, footsteps and clicks: keep it gentle or remove it (§5).
- **Smooth band-passed noise for paper or leaves** sounds like hiss: use grains (§12).
- **A fixed "ding" for rewards** clashes with half the bars: pick a note of the current chord (§13).
- **Sound when the subject is not acting**, or abrupt starts and stops: state drives the level with time constants (§10).

## Licensing for reuse

Model A follows abyssal-garden's `audio.js` (MIT, author Noniv); the governor, grain foley, composed variation, rewards in
key and the felt piano follow papertrails and papercraft (MIT); notices in `THIRD_PARTY_NOTICES.md`. Everything else was
written for scenewright and can be reused freely.

## Reference map

| File | Read when |
|---|---|
| `references/synthesis.md` | §1–8: choosing a model, the two source models, recipe book, game SFX rules, buses, reverb, 3D, layered music, splitting synthesis, levels and safety |
| `references/music-events.md` | §9–14: music and ambience that follow style and place, the subject's sound in the music, the event governor, grain foley, adaptive music and rewards, felt piano |
| `templates/sfx-governor.js` | Event governor (`SfxGovernor`, `SpacedQueue`): rate limit, ducking, voice steal, gesture grouping, spaced queue; tested in `tests/sfx-governor.test.mjs` |
| `scenewright-procedural` `templates/procgen-core.js` | Seeded RNG and noise, basic DSP (biquad, envelopes, modal, loop crossfade), WAV export |
| `evals/game2d-sfx-pack/` | Test case: a 2D game SFX pack with preview buttons and an API |
