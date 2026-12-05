# Sound and music in code

Read this when: a scene needs sound: live graph vs offline DSP, recipes, buses, reverb, music, ambience, many events per second, foley, adaptive music, reward sounds.

Basic DSP helpers (seeded noise, biquad, envelopes, modal, loop crossfade, WAV) are in `templates/procgen-core.js`; the
event governor (rate limit, ducking, voice stealing, no-repeat variants) is in `templates/sfx-governor.js` (§11).

Contents
1. Choose a model
2. Model A: abyssal-garden
3. Model B: the harbor FPS
4. Recipe book
5. Buses, reverb, 3D sound
6. Music layered by intensity
7. Splitting synthesis
8. Levels and safety
9. Scenes to watch: music follows the style, ambience follows the place
10. The subject's own sound woven into the music
11. Many events per second: the sound governor
12. Grain-based foley: paper, cloth, leaves, debris
13. Adaptive music, ducking and rewards in key
14. A soft felt piano in code

---

## 1. Choose a model

| | A. Live Web Audio graph | B. Offline DSP into `Float32Array` |
|---|---|---|
| Fits | Continuous ambience, drones, real-time parameters | Short SFX, many variants, complex timbre |
| How | Oscillators, noise buffers, filters, LFO/automated gains | Compute samples in JS, play via `AudioBufferSourceNode` |
| Pros | No load time, smooth parameters | Full DSP control, instant playback, cheap voices |
| Cons | Complex sounds need many nodes | Synthesis time at load, memory |

Games usually use both: B for SFX and ambience loops, A for buses, reverb and music.

## 2. Model A: abyssal-garden (`audio.js`, MIT, author Noniv)

Start on the first click or key (autoplay policy); a 10 Hz timer drives it, **not the frame loop**.

- **Noise:** 11 s brown noise `b = (b + 0.02*(rnd()*2 - 1))/1.02`, last 4096 samples crossfaded into the start.
- **Reverb IR (5 s, generated):** noise through a lowpass that darkens over time, attack `1 - exp(-t*30)`, decay `exp(-t*1.5)`, into a `ConvolverNode`.
- **Rumble:** noise → lowpass 150 Hz, gain from two non-commensurate LFOs (0.07, 0.113 Hz), so it never repeats.
- **Waves + rush:** the *same* buffer at `playbackRate 0.63` (loops never align). Waves: bandpass 420 Hz, louder near the surface. Rush: bandpass `220 + v*14`, gain by **camera speed**.
- **Drone:** stacked fifths on D (73.4 / 110 / 164.8 / 246.9 / 370 Hz), each **two sines detuned 0.03–0.11 Hz** for a slow "breathing" beat, heavy reverb.
- **Voice pool:** oscillator → envelope gain → `StereoPannerNode` → dry + reverb; `play(pool, t, f0, f1, dur, vol, attack)` with exponential glide, linear attack, `setTargetAtTime` decay, random pan, round-robin reuse. Bubbles: 1–6 blips gliding **up** ×1.4–2.2, length `0.05 + 40/f`. Bells: D-major pentatonic, 5 s, 2.5–9 s apart. Whale: triangle, 2–3 slow 1.6–3.2 s glides, 20–50 s apart, very wet.
- **Master:** compressor as limiter (−6, ratio 20), slow fade-in, about −18.5 LUFS, mute via `setTargetAtTime`, suspend the context when the tab is hidden.

## 3. Model B: the harbor FPS

**DSP blocks** (each takes and returns `Float32Array`):

| Block | Role |
|---|---|
| `noise(sec, sr, rng)` | Seeded white noise |
| `biquad(buf, type, f, Q, sr)` | RBJ Audio EQ Cookbook coefficients (lp, hp, bp) |
| Time-varying biquad | Recompute coefficients every 32 samples from `f(t)`: swishes, hisses, falling booms |
| Exponential envelope | `exp(-t/decay)` with attack `(1 - exp(-t/a))` |
| **Modal synthesis** | Sum modes `[freq, decay, amp]`: `sin(2πf·n/sr + φ) * amp * exp(-n/(τ·sr))`. Drop modes above 0.46·sr; 0.4 ms fade-in against clicks. Use for every **metal, wood, glass** sound. |
| Chirp / swept sine | Kick-like booms, whines, lasers |
| Crackle | Sparse random impulses: rain, fire, electric crackle |
| `tanh` saturation | `tanh(x*k)/tanh(k)`: weight, warmth, soft peak clipping |
| `mixAt(dst, src, timeSec, gain)` | Place a layer at a time |
| Head–tail crossfade | Seamless loops for rain, wind, sea |
| Normalise to `peak` | Level |

**Example: dry-fire trigger click** (4 layers, about 130 ms):
1. Modal `[2840 Hz, 4 ms, 1], [4130, 4 ms, 0.7], [6320, 3 ms, 0.5], [1210, 8 ms, 0.4]`: metallic "tick".
2. Very short noise through highpass 2 kHz, at the same time.
3. Low modal `[930 Hz, 18 ms], [1870, 12 ms]`, 16 ms later: the mechanism landing.
4. Short noise through highpass 3 kHz, 18 ms later.

**Recipe table** (about 60 sounds), one entry each:
```
rifle_shot: { gen, n: 4, sr: 44100, peak: .97, bus: "near", max: 5, pri: 9, boot: 1 }
```
`n` seeded variants (repeats never identical); `sr` per content (22–32 kHz for low and ambient sounds); `peak`; `bus`; `max` voices; `pri` steal priority; `boot` = synthesise at startup. Generators are `function*` so they can be split (§7).

## 4. Recipe book

| Sound | Recipe |
|---|---|
| Gunshot | Transient: very short highpassed noise. Body: noise bandpass 200–800 Hz + low sine sweep 120→50 Hz, tanh saturation. Tail: long lowpassed noise into outdoor reverb (indoor tail is a separate, shorter version). 4 variants. |
| Clicks, latches, casings | Modal, 3–5 high modes, 3–20 ms decay; a falling casing = modal hits with shrinking gaps and levels. |
| Footstep on concrete | Very short noise bandpass 1–3 kHz + low thump 80–150 Hz. Metal: add modal 400–2000 Hz. Water: bubbles (upward sine glide) + lowpassed noise. |
| Rain (loop) | Dense highpassed crackle + lowpassed pink noise bed; head–tail crossfade. |
| Wind | Pink or brown noise through a bandpass whose **frequency drifts slowly** (LFO 0.05–0.2 Hz), varying Q, gain by speed. Howl: high-Q bandpass, drifting. |
| Sea, waves | Lowpassed noise with a slow asymmetric 6–10 s envelope (fast rise, slow retreat), crackle when waves break. |
| Thunder | Lowpassed noise with falling cutoff + a few crackle impulses at the start + very long tail into a large reverb. |
| Foghorn, distant engine | Low saw or pulse through lowpass, slow vibrato, stronger lowpass with distance. |
| Bubble | Sine gliding quickly *up*, 30–80 ms envelope. |
| Birds (sky scene) | Sine with fast pitch modulation (20–40 Hz trill) + glide; groups of 3–6 calls. |
| Passing cloud or aircraft | Bandpassed noise, frequency and gain by speed, Doppler (playbackRate) as it passes. |
| UI | Short sine or triangle, two notes a fifth apart, 50–150 ms envelope. |
| Paper, cloth, dry leaves, gravel, snow | Grain-based foley (§12), not smooth band-passed noise. |
| Pickup, reward | A note of the current chord (§13), not a fixed ding. |

**Game SFX rules** (from blind-labelled A/B listening in the game SFX demo):
- **Impacts (hit, punch, bullet hit) are short and harsh:** about 60–120 ms, strong transient in the first 5–10 ms, short tail, plus a distorted layer (square through `tanh`, or light bitcrush) for a sense of "hurt". A 0.10 s version with a distorted square layer beat a softer 0.21 s one; long tails feel slow and out of sync with the picture.
- **Variants must be audibly different**, not just different samples: pitch ±5–10 %, swap the noise layer, shift layer timings. Measure correlation between two plays (after aligning onsets): about 0.5 or more means they sound nearly identical.
- Sounds that were praised: coin = two rising notes (about B5 → E6) with a little sparkle; explosion = opening crack, darkening boom, sub-bass, falling debris, about 2–2.5 s; jump = upward pitch sweep, platformer style.

## 5. Buses, reverb, 3D sound

- **Buses (harbor FPS):** world / near / amb / dry / music → lowpass (closes indoors) → compressor → oversampled soft-clip `WaveShaper` → out.
- **Compressor: gentle or none for transient-rich sounds.** A fast bus compressor flattens onsets, and paper, cloth,
  footsteps and clicks live in their first milliseconds: papercraft (MIT) removed it and kept a `tanh` soft limiter only.
  For dense action mixes keep it gentle (ratio ≤ 4, attack ≥ 10 ms) and limit the peaks after it; manage density before
  the bus instead (§11).
- **Reverb:** generated IRs, outdoor and warehouse, mixed by whether the player is indoors.
- **3D:** `PannerNode` HRTF for near sounds, equalpower for far (HRTF costs CPU).
- **Voice limits:** per-sound maximum; when full, steal the lowest-priority or oldest voice. Many identical events per
  second need more than that: §11.
- **Fallback:** without Web Audio, a stub with the same API; the game runs silent instead of crashing.

## 6. Music layered by intensity

Harbor FPS: 100 BPM, 8 bars, 4 chords; pad of 3 detuned saws through a sweeping filter; 5 layers (drone / ostinato / percussion / brass / motif); `setIntensity(x)` moves layer gains toward targets, so combat thickens the music and calm leaves the drone.

- All layers run on **one beat clock** and always play; only gains change, so nothing enters off-beat.
- Varying layers draw scale notes from an RNG seeded by bar number, so repeats still sound familiar.
- For scenes to watch, a drone plus random pentatonic bells (abyssal) is enough: pentatonic has no dissonant notes.
- **Composed pieces that vary on every repeat** (papertrails, MIT): a written 16-bar piece where the variation is a seeded
  rule per pass, not random notes: thin the left hand every third pass, drop the right hand an octave on alternate passes,
  drop ~20 % of melody notes by seed; humanise timing ±0.02 beat; slow the last bar of each 8-bar phrase slightly
  (a breath). Schedule ~1.2 s ahead on `ctx.currentTime` from a 60 ms timer, never from the frame loop. Adaptive cues:
  §13.

## 7. Splitting synthesis

Sixty sounds × variants can take seconds of CPU. Synthesise `boot` sounds immediately; the rest are `function*` generators that `yield` between blocks, run by a scheduler for **about 6 ms per slice** (`performance.now()`), then `setTimeout(next, 12)`. A sound needed before it is ready jumps **to the front** and finishes now. Alternative: a `Worker` or `AudioWorklet`, transferring (not copying) the buffers.

## 8. Levels and safety

- **Web Audio throws on non-finite values:** `setValueAtTime`, `setTargetAtTime`, ramps and `.value =` all throw `TypeError` on NaN/Infinity; inside the frame loop that can freeze the whole scene (`perf.md` §1). Route through a guard, `const fin = (x, d = 0) => Number.isFinite(x) ? x : d`, then clamp to a valid range (20–20000 Hz, gain ≥ 0).
- **Ambience loops (rain, wind, sea, machine room) must be flat in level over time:** no fade-in or fade-out *inside* the loop, no swelling and shrinking. Listeners notice at once ("starts quiet, gets loud, goes quiet again, so it can't loop" — game SFX demo). Varying rain strength is an `intensity` parameter driven by the game, not part of the loop.
  - **Measure:** RMS over 0.5 s windows across several consecutive loops stays within about ±3 dB, and the lowest point is no more than about 6 dB below the median. A start-of-playback fade (a few hundred ms) is fine but lives outside the loop buffer.
  - Two loops of different lengths layered (for example 10 s and 7.37 s) hide the period, but each must still be flat.
- Normalise each sound to its `peak` and limit the master; raw signal never reaches the speakers (a DSP bug can be very loud).
- Change gains with `setTargetAtTime` or ramps (no clicks). Target −16 to −19 LUFS, peaks below −1 dBFS.
- Start silent, enable on user interaction, provide a mute key.
- **Loudness QA per file or generated sound:** record integrated LUFS, true peak, the level step at the loop seam, band
  energies and spectral centroid in the recipe table or manifest; check them like any other number before delivery
  (`scenewright-director` `scripts/record-sfx.mjs` gives the raw recording).
- **Owners keep asking for "quieter, lower, fewer":** in papercraft's shipped game every listening round lowered the effects
  (gain −15 dB overall, footsteps ~16 dB under a fold, band limit down to ~2.6 kHz) and the owner's ears overruled
  spectral targets five times. Start quiet and low, get the user listening early.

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
