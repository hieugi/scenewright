# 02 · Game sound-effect pack

**Brief.** "I'm making a 2D web game. Make six sound effects: jump, coin pickup, hit, explosion, footstep on grass, and a
background rain loop that repeats seamlessly. Everything generated in code, no audio files. Put it in one HTML file with a
button to audition each sound, and let me call them from my game's code." Profile: **light** (any browser with Web Audio).
Skill under test: `scenewright-procedural` (audio).

The page in this folder is the with-skill result, which won the blind listening test. One HTML file (~35 KB), no audio files,
no network. Every sound is synthesised with hand-written DSP into a `Float32Array` (44.1 kHz) at load time, spread over small
chunks (longest chunk ~28 ms, ~0.55 s of CPU in total), then played through Web Audio. The seed is fixed, so every load
produces the same sounds.

Review rounds and the skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder
# open http://localhost:8000/index.html
```

It also opens straight from disk. Click or press a key once to unlock audio (browser autoplay rule).

- Six cards with a waveform each; keys `1`–`6` play them, `M` mutes; each card can download its sound as `.wav`.
- **Use in a game:** press "Download gamesfx.js" and include it with `<script src=gamesfx.js>`, or copy
  the `<script id="gamesfx-lib">` block. It defines `window.GameSFX` (and `module.exports` for bundlers):

```js
GameSFX.jump();  GameSFX.coin({ pitch: 1 + combo * 0.06 });  GameSFX.hit({ pan: -0.4 });
GameSFX.explosion({ volume: 0.7 });  GameSFX.step();                 // step rotates variants
GameSFX.rain.start({ volume: 0.6, fade: 2 });  GameSFX.rain.setVolume(0.3);  GameSFX.rain.stop(1);
GameSFX.play(name, { volume, pitch, pan, variant });   // jump | coin | hit | explosion | step | rain
GameSFX.setVolume(0.8);  GameSFX.mute(true);  GameSFX.unlock();  await GameSFX.ready;  GameSFX.wav('hit', 0);
```

Changing `WORLD_SEED` in the library gives a different set of variants; the recipes (`genJump`, `genCoin`, …) and the table
`R` (`gain`, `jitter`, `max`, `n`) are commented for tuning.

## How each sound is made

| Sound | Recipe | Variants |
|---|---|---|
| Jump | 30 % pulse built from additive harmonics (no aliasing), pitch sweeps up fast from ~210 Hz to ~2.7×, soft-clipped top, a little rising "air" noise | 4 |
| Coin | Two notes B5 → E6, near-square with few harmonics, modal sparkle on the second note | 2 (+ `pitch` for combos) |
| Hit | Sine thump 170→50 Hz + noise "pop" 700–1300 Hz + 3 kHz crackle + lowpassed noise body, `tanh` saturation | 4 |
| Explosion | Highpassed crack, 24 dB/oct lowpassed noise mass with cutoff falling 5 kHz → 110 Hz, sub sweep 85→28 Hz, thinning debris, brown-noise rumble; 2.6 s | 3 |
| Footstep on grass | Heel then toe (45–75 ms apart); each a cluster of 3–6 very short bandpassed rustles, twig snaps, a soft thud below 220 Hz | 8, never the same twice in a row |
| Rain (loop) | Stereo pink-noise bed with slow gain drift, ~700 fine and ~90 large drops per second (power-law amplitudes), ~2 puddle plinks per second; 12 s loop with an equal-power 2 s crossfade; played as two layers of different speed so the combined period almost never repeats | 1 loop |

Per-play pitch jitter ±3–6 % (except coin), a voice limit per sound with oldest-voice stealing and fades, and a master limiter.

## Files

- `index.html` — the audition page plus the `GameSFX` library (the `<script id="gamesfx-lib">` block), in one file. No
  `js/` or `assets/`; `gamesfx.js` and the `.wav` files are generated in the browser when you press the download buttons.
- `README.md`, `CHANGELOG.md`.

## Measurements

- Synthesis at load: ~0.55 s CPU in chunks, longest ~28 ms (no frozen page).
- Memory: ~6 MB, mostly the stereo rain loop.
- Rain seam: RMS around the seam −25.7 dB vs −25.1 dB average.
- Known limits: rain has one fixed intensity (use `setVolume`); mono sounds panned left/right, no 3D or room reverb; jump and
  coin lean classic-platformer chiptune while hit, explosion, grass and rain lean natural.

## Credits

No library or audio file: every sound is synthesized in this demo's code.
