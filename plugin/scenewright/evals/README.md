# Routing evals: does the right skill fire?

This suite checks the step before any work: for a given request, does Claude pick the right `scenewright` skill, and
does it leave requests that only sound related alone? Each skill's own `skills/<name>/evals/` suite judges the work
itself. All cases use the [`claude plugin eval`](https://code.claude.com/docs/en/plugin-evals) format.

> **Running it costs money or plan usage.** Every agent run and every judge call is a real model call. Checking the
> files is free: `node --test tests/plugin-evals.test.mjs`.

## Cases

| Case | Kind | Must fire | Must not fire |
|---|---|---|---|
| `route-director` | whole scene, several areas | director | |
| `route-procedural` | one code-generated area | procedural | |
| `route-audio` | footsteps all sound the same | audio | animation |
| `route-animation` | footsteps play after the foot lands | animation | audio |
| `route-lighting` | flat look, floating sofa, black corners | lighting | materials |
| `route-materials` | wood that looks like plastic | materials | lighting |
| `route-models` | a downloaded GLB lying down, too big | models | |
| `route-gameplay` | eaten jumps, stuck on corners | gameplay | |
| `job-hero-section` | animated 3D hero inside a normal landing page | director | |
| `job-scene-video` | 30 s promo MP4 from several web scenes, two aspect ratios | director | |
| `job-kids-word-game` | touch word game for young children on tablets | director or gameplay | |
| `neg-css-gradient` | shader-demo look in plain CSS | none | any scenewright skill |
| `neg-matplotlib-noise` | noise heatmap with matplotlib | none | any |
| `neg-unity-hlsl` | Unity compute shader | none | any |
| `neg-ffmpeg-loudness` | batch WAV to MP3 with loudness | none | any |
| `neg-blender-turntable` | offline Blender renders for a shop | none | any |

The `job-` cases phrase a whole job the way a user would (a web section, a video, a small app) rather than a
symptom of one area; their judges check that the plan fits that use (HTML that works without the canvas, a seekable
clock for video, touch targets for children).

The pairs `route-audio` / `route-animation` and `route-lighting` / `route-materials` test the boundaries the
descriptions draw between siblings. Negatives are near misses: they share words with a skill but ask for something
else, so they test that descriptions name triggers, not topics.

Routing cases allow only `Read`, `Glob`, `Grep` and `Skill` and stop after 8 turns: they judge the choice and the first
reply, not a finished scene. Negatives may write files, and two regex graders check that the requested file was made.

## Run

```sh
claude plugin eval plugin/scenewright --ablation none          # trigger rates (this suite)
claude plugin eval plugin/scenewright                          # with vs without the plugin: scores the replies only
claude plugin eval plugin/scenewright --eval-dir skills/scenewright-lighting/evals   # one skill's work suite
```

Under the default with/without comparison, `tool_used: Skill` graders that are not marked `arm: both` are indicators
of the with-plugin arm and do not count toward the score; the score then comes from the `on-topic` judge and, for
negatives, from `skill-not-fired` (`arm: both`) and the file checks. Use `--ablation none` to read the trigger rates
themselves.

Pattern (near-miss negatives that must not fire, with-plugin indicators kept out of the score, a free format check)
adapted from shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills), `evals/README.md`.
