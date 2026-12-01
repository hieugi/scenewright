# Changelog — 04 · Daisy field in the wind

Two review rounds, newest first. Each ran the brief with and without the skill, and a human compared the two blind. The
page in this folder is the with-skill result of round 2. Plugin versions refer to the repo
[CHANGELOG.md](../../CHANGELOG.md).

## Round 2 — scenewright-procedural v0.8.1

### Changes
- Same brief plus two real photos of daisy fields (used only as a checklist of traits, never as textures).
- New habit "observe the real thing first": branching plants with many heads at mixed stages, clumps and patches,
  dark-under-canopy trick, dense far "mass".
- After grading, one fix to this copy: the freeze came from a NaN in the bee sound (`setTargetAtTime` threw before the next
  `requestAnimationFrame`, so the render loop stopped); the audio update in `frame()` is now wrapped in `try/catch`.
  Nothing else was changed.

### Review
- **With skill better on many points** ("one plant with many flowers, many flower variants"); it won on plant structure,
  reversing round 1.
- Problems: the scene froze at one point; insects still worse than the baseline's, with a butterfly that looks fake when
  zoomed in. Both versions lost the petal flutter praised in round 1.
- Auto-check 10/12 both, which did not reflect the verdict.

### Skill updates
All shipped in v0.9.0:
- Keep what was praised: a short "already praised" list in the notes, re-checked before delivering every round. First in
  `scenewright-procedural` `SKILL.md`; now `scenewright-director` `SKILL.md` "Three habits" 2 and `references/verify.md` §6 (moved in
  v0.18.0).
- `scenewright-procedural` `references/perf.md` §1: a side system must never kill the frame loop — schedule the next frame first,
  wrap each subsystem (audio, creatures, HUD) in its own `try/catch` and disable it if it keeps failing, stop NaN at the
  source (distances, fresh velocities, `dt = 0`), run a 60–120 s soak test.
- `scenewright-procedural` `references/audio.md` §8: Web Audio throws on non-finite values; route them through a guard and clamp.
- `scenewright-procedural` `references/vegetation.md` §6: creatures that land in view will be inspected up close (body shape per real
  species, wing material, species-specific pose and wing-beat rhythm, detail by on-screen size).
- Test case `daisy-field-with-reference` (added in v0.8.1; 15 criteria, incl. close-up insects and no freeze on a long
  run), now in `scenewright-director` `evals/` (moved in v0.18.1).
- `scenewright-lighting` (new skill, v0.14.0): this scene is one of the three named reasons for splitting lighting out of
  `scenewright-procedural` (lighting was the most repeated fault).

## Round 1 — scenewright-procedural v0.7.0

### Changes
- First build. The camera rules of `references/camera.md` (new in v0.7.0, written while planning this brief) and the
  creature "belt" around the camera were new in this skill version.

### Review
- **Without skill won**, the first time the skill lost.
- Baseline better: dark stems and ground under the flowers (the skill's version "very sharply separated, looks fake"), a
  sense of bees flying past thanks to sound, and a dense field at distance (the skill's "like scattered flowers stuck into
  hard green tiles").
- Skill better: petals fluttering in the wind (baseline "stiff like plastic"); a butterfly visibly landing in frame.
- Both: one stem one flower, no buds or half-open heads, not dense enough, not dark enough under the canopy.
- Auto-check 7/8 both, which did not reflect the verdict.

### Skill updates
- Third habit, **observe the real thing before building** (v0.8.0): list structure, variants and stages, distribution,
  colour at distance, light and dark areas first. First in `scenewright-procedural` `SKILL.md`; now `scenewright-director` `SKILL.md`
  "Three habits" 3 (moved in v0.18.0).
- `scenewright-procedural` `references/vegetation.md` (new in v0.8.0): §2 plant structure (branching, heads at several stages,
  clumps, patches), §3 darkness under the canopy, §4 density and mass at mid and far range, §5 layered motion down to single
  petals.
- `scenewright-procedural` `references/vegetation.md` §1 (v0.8.1): ask for reference photos when realism is the goal, use them to
  understand, never as textures; let the critic compare renders with the photos. New test case
  `daisy-field-with-reference`.
- `scenewright-procedural` `references/vegetation.md` §6: sound sells presence, story moments must happen in frame (the baseline's
  bee was only heard, yet felt more alive); the plugin changelog does not give the version.
- `scenewright-procedural` `references/camera.md` §2 (camera sphere vs near plane), §6 (soft objects pushed aside), §8 (detail and
  life follow the camera): written in v0.7.0 before this round and tested here.
- Test case `daisy-field-wind-insects` (12 criteria), now in `scenewright-director` `evals/` (moved in v0.18.1).
