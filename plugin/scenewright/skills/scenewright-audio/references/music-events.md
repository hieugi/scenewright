# Music and sound events: style, adaptive music, many events, foley

Read this when: music must follow a style or the game state, many sound events fire per second, foley must sound
physical, or rewards must sound in key. Synthesis, recipes, buses and levels: `synthesis.md` (§1–8; numbering continues
here). The event governor (rate limit, ducking, voice stealing, no-repeat variants) is `templates/sfx-governor.js` (§11).

Contents
9. Scenes to watch: music follows the style, ambience follows the place
10. The subject's own sound woven into the music
11. Many events per second: the sound governor
12. Grain-based foley: paper, cloth, leaves, debris
13. Adaptive music, ducking and rewards in key
14. A soft felt piano in code

## 9. Scenes to watch: music follows the style, ambience follows the place

- **Music follows the visual style.** When the visual style changes (anime painted background, realistic, low-poly...), change the musical language too: instruments, harmony, rhythm. Style table: `scenewright-director` `references/styles.md`.
  - *Why:* in the stylized forest-flight demo, once the picture moved to an anime painted-background look, the user said the music "obviously has to change too"; the first round's pentatonic bells no longer fit.
- **Add ambience that fits the place, even when the brief does not mention it:** forest = sparse distant birdsong and wind in leaves; near water = a stream; sea = waves; city = distant traffic.
  - Keep it **below the music**, on its own bus (muting music leaves ambience).
  - **Drive it by continuous distance:** water sound from the real distance between subject (or camera) and the stream edge, via `setTargetAtTime`. Zone labels sampled at a few points change piecewise, so the level steps. **Measure** the level curve along the actual flight path in an `OfflineAudioContext`: in the stylized forest-flight demo the river rises over about 6 s, falls over about 8 s, ≤ 3 dB change per 0.5 s.
  - **Sparse and seeded:** a different variant per birdcall, irregular gaps, no audible rhythm.
  - *Why:* in the realistic forest-flight test scene the brief only said "birds fly past"; the build added distant birdsong, wind and a stream unprompted, and the user called it a plus.

## 10. The subject's own sound woven into the music

For a continuously active subject (wing beats, engine, footsteps) under background music: a **small but audible bed** that says the subject is active, not an effect on top.

- **Match the picture.** No activity, no sound; state drives the level like an RTPC (flap intensity, climbing, turning).
- **One continuous layer, gain only**, no per-beat start/stop. `setTargetAtTime` in slowly (τ ≈ 0.3 s), out faster (τ ≈ 0.1 s): no pops or clicks.
- **Tune pitch to the key** (tonic or dominant) so a buzz or engine reads as a drone under the music, not a clash. If the picture shares the frequency (wing-beat rate), use **one constant** for both.
- **Laptop speakers drop below about 150 Hz.** Put a low fundamental's energy (80 Hz insect, engine) into harmonics 2–8; the missing-fundamental effect keeps the pitch. Highpassing without adding harmonics makes the sound vanish on laptops.
- **Level:** about 6 dB RMS below the music. Notch the band the bass shares instead of turning the music down; share the music's reverb.
- **Separate controls:** a "Music" button apart from master mute, and a toggle for the subject layer.
- **Measure before delivery** in an `OfflineAudioContext` with the page's exact graph: layer RMS vs music; energy share above 150 Hz; pitch vs the constant; entry/exit sample jumps no larger than steady state; silence at rest.

*Why:* in the stylized forest-flight demo the pigeon's wing sound was called "very bad": sound while the bird was not flapping, too loud, abrupt. The ladybug redo (buzz on E2 82.4 Hz, the dominant of A major) went through three steps on a laptop: −17 dB with a 120 Hz highpass was inaudible; −11 dB with harmonics 2–8 barely audible; −6 dB approved. Practice behind it: tuning SFX to the score (Splinter Cell; Audiokinetic talk by Vincent Gagnon) and state-driven continuous layers (Wwise RTPC).

## 11. Many events per second: the sound governor

Crowds stepping, tiles flapping, bullets, rain on props, pickups in a row: dozens of identical events per second turn into
a noise bed and a 60 Hz rattle (events fired on the same frame start in lockstep). Put a governor between game events and
the player: `templates/sfx-governor.js` (`SfxGovernor`, `SpacedQueue`, tested). Ideas from papertrails' paper sound engine
(MIT) and a browser city game case study.
- **Token bucket** for starts (e.g. 24/s, burst 8). Small "detail" sounds cost more and cannot take the last few tokens, so
  important sounds always get through.
- **Ducking by overlap:** each new voice's gain × `1/√(1 + k·active)` (k ≈ 0.35): overlaps sum to a steady level.
- **Voice stealing:** when full, steal the **quietest** voice with a short fade (~15 ms); a request quieter than every
  playing voice is dropped instead.
- **Onset jitter** up to one frame (1/60 s): breaks the lockstep rattle.
- **One gesture = one sound:** events sharing a gesture key (the 6–8 parts of one tile, the feet of one landing) within
  ~0.15 s play once.
- **Minimum spacing per sound name** (~30 ms); **variants never repeat twice in a row**; **pitch jitter 3–5 %**
  (`pickVariant`, `pitch`). *Why:* the same sample twice in a row is the "machine gun" effect; more than ~5 % pitch
  changes the object's identity.
- **Voice caps per bus and repeat gaps per sound id** (a pencil action-RPG case study): separate pools (sfx 24, chimes 16,
  music 48, ambience 16) and a default gap of ~35 ms with longer ones per id (footsteps ~0.13 s); a start inside the gap
  is delayed to its end, or dropped if that is more than ~0.12 s away. *Why:* one global cap lets a dense fight steal
  the music's notes, and a late footstep sounds worse than a missing one.
- **Spaced queue** for sounds that must never overlap (folds, page turns): one start per ~0.55 s, the loudest waiting
  goes next and loses gain the longer it waited, stale ones drop.
- Distance: gain falls steeply (papertrails used the 4th power of a normalised distance) and pan is halved, so the world
  stays behind the hero's own sounds.

## 12. Grain-based foley: paper, cloth, leaves, debris

Paper is not a smooth hiss but many tiny clicks; the same holds for cloth, dry leaves, gravel, snow. Model B (offline DSP),
from papercraft and papertrails (MIT):
- **Grains:** dozens of noise bursts of 0.1–1.5 ms (3-sample fade-in, exponential decay), denser at the start of the
  gesture, random levels from a heavy-tailed distribution (`0.35 + 3.25·r⁴`).
- **Gated bed:** a soft noise bed whose level jumps to a new heavy-tailed target every ~0.35 ms (crackle, not hiss).
- **Body:** grains and bed through three short resonances of the object (card: ~1.35, 2.75, 4.9 kHz, scaled by one size
  factor; cloth lower and broader; leaves brighter).
- **Onset snap:** the loudest sample within the first ~5 ms (a crisp start); a tick at the stop; an optional low thump
  for heavy pieces.
- **Per surface:** grain count, resonances and knock per material (grass, path, wood bridge) from one table.
- Band-limit gently (papercraft's approved paper sounds sit under ~2.6 kHz) and keep levels low (§8).
- Starting points: fold/flap = 0.1–0.25 s, 20–60 grains; crumple = 0.4–1 s, several hundred grains in bursts; slide =
  a long gated bed with few grains; tear = a fast grain train with a rising resonance.

## 13. Adaptive music, ducking and rewards in key

- **Switch cues on the bar line:** all stems start at one `AudioContext` time; a new state (explore → combat → hero) is
  applied at the next bar with short time constants (~0.1–0.15 s) between orchestral cues and long ones (~1 s) into and out
  of them. **Linger:** a brief stop keeps the current cue for several seconds; **earned states:** e.g. long fast travel
  unlocks a hero theme (browser city game case study). *Why:* switching on the event makes the music jump with every input.
- **Day/night (or calm/tense) beds** crossfade at equal power by a continuous value, not a switch.
- **Ducking per event:** big moments duck the music by an amount, hold, release (level-up −0.45 for 1.8 s / release 1.4 s;
  heavy landing −0.3 for 0.5 s). Duck with gain automation on the music bus, never by stopping stems.
- **Reward sounds in the current chord** (papertrails, papercraft, MIT): a pickup or discovery plays a note chosen from the
  current bar's chord within the sound's range (small pickup: high, single; big one: low, warm; achievement: a rising
  pair), through the music bus's reverb, at most one per ~0.25 s. *Why:* a fixed "ding" clashes with half the bars; a note
  of the chord sounds like the music answering. Extends §10 (tuning continuous layers) to one-shots.

## 14. A soft felt piano in code

For calm pieces (papertrails, MIT), per note: partials `k = 1..N` at `f·k·√(1 + B·k²)` (string stiffness stretches the
partials, B ≈ 1e-4–4e-4), amplitude `∝ k^−2.4` shaped by the hammer position (a comb that dips partials near
multiples of ~8.3), two strings detuned ±(0.5 + 0.12k) cents, a two-stage decay that is faster for higher partials, and a
low-pass that opens with velocity (~350 → 1900 Hz). Synthesise a few notes per timer tick (Model B) so loading never
hitches; keep it low-passed and soft.
