# Changelog — 02 · Game sound-effect pack

One review round: the brief ran with and without the skill, and a listener compared the two blind (A = with skill).
Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 1 — scenewright-procedural v0.4.0

### Changes
- Six sounds synthesised with hand-written DSP at load time (recipes in the README), audition page with waveforms and
  `.wav` download, and the `GameSFX` library for use in a game.
- Every sound checked by numbers, since the development machine has no speakers: no DC offset, no clicks at buffer edges
  (second difference), spectrograms, A-weighted relative loudness (explosion ≈ −9, hit ≈ −12, coin/jump/step ≈ −17,
  rain ≈ −22 dB), seam RMS equal to the rest of the loop, rain kurtosis 7.7 (flat hiss is 3). Final balance still needs a
  human listener, hence a blind listening page.

### Review
- Coin, explosion, rain loop: **with skill**. The baseline's rain "starts quiet, gets louder, then quiet again — can't be
  used as a loop".
- Hit: **without skill** (shorter and harsher: 0.10 s with a distorted square layer vs the skill's soft 0.21 s).
- Jump, footstep, 20 coins in a row: tie.
- Total: with skill 3 wins, 1 loss, 3 ties. Automatic checks 9/9 vs 8/9, but before the listening test both scored 9/9;
  only the human ear separated them. The machine check had already seen the baseline's envelope dip of −31.5 dB below the
  median (with skill −21 dB), but no threshold existed yet.
- Cost: with skill 133k tokens / 9.5 min, without 84k / 6 min.

### Skill updates
- `scenewright-procedural` `references/audio.md` §4 (recipe book, v0.5.0): game impacts short and harsh (~60–120 ms, a strong
  transient in the first 5–10 ms, a short tail, a distorted layer); variants audibly different (pitch ±5–10 %, swapped
  noise layer, shifted layer timing; check the correlation between two plays after aligning onsets).
- `scenewright-procedural` `references/audio.md` §8 (levels and safety, v0.5.0): ambience loops flat in level — RMS over 0.5 s windows
  across several loops within about ±3 dB, lowest point no more than ~6 dB below the median; varying rain strength belongs
  in an `intensity` parameter, not in the loop.
- `scenewright-director` `scripts/record-sfx.mjs` (records Web Audio per button press as raw PCM, exports WAV and metrics, no
  speakers needed) and `scripts/listen-page.mjs` (blind A/B listening page from two recording folders), documented in
  `scripts/README.md`; part of the shared test toolkit that `scenewright-director` owns since v0.12.0.
- Test case `game2d-sfx-pack` (9 criteria) in `scenewright-procedural` `evals/`.
