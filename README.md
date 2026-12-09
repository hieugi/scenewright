# scenewright

[![CI](https://github.com/hieugi/scenewright/actions/workflows/ci.yml/badge.svg)](https://github.com/hieugi/scenewright/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Skills that teach Claude Code to build web 3D scenes, games, audio and video, and to check its own work.

`scenewright` plans a whole scene, generates geometry, light, materials and sound **in code**, brings in existing 3D
models where code does not hold up, and verifies the result with screenshots, critics and measured numbers. Every rule
in the skills carries the reason it exists, usually a demo below that a person reviewed. Several demos were also compared
blind: a person judged runs with and without the skills, or a judge that had not built the scene compared each round
with the one before.

**[Live demos](https://hieugi.github.io/scenewright/)** · [Demo notes](demos/) · [Changelog](CHANGELOG.md) ·
[Install](#install)

## Gallery

Every picture is a screenshot of a demo in this repository, taken from the page itself. Click one to open it. The scenes
run in the browser; a laptop with an integrated GPU is the target.

<table>
<tr>
<td width="50%"><a href="https://hieugi.github.io/scenewright/01-sky-flight-sunset/"><img src="demos/01-sky-flight-sunset/screenshot.jpg" alt="Flying above a sea of clouds at sunset"></a><br><b>01 · Sky flight at sunset</b><br>Ray-marched clouds, six times of day, five weathers. <a href="demos/01-sky-flight-sunset/">notes</a></td>
<td width="50%"><a href="https://hieugi.github.io/scenewright/02-game-sfx-pack/"><img src="demos/02-game-sfx-pack/screenshot.jpg" alt="Six sound cards with waveforms"></a><br><b>02 · Game sound effects</b><br>Six effects synthesized with Web Audio. <a href="demos/02-game-sfx-pack/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/03-moss-brick-rusted-steel/"><img src="demos/03-moss-brick-rusted-steel/screenshot.jpg" alt="Mossy brick wall and rusted painted steel"></a><br><b>03 · Mossy brick and rusted steel</b><br>Procedural materials with moss and rust. <a href="demos/03-moss-brick-rusted-steel/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/04-daisy-field/"><img src="demos/04-daisy-field/screenshot.jpg" alt="A field of daisies in the wind"></a><br><b>04 · Daisy field</b><br>Plants, wind and insects. <a href="demos/04-daisy-field/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/05-pizza-studio/"><img src="demos/05-pizza-studio/screenshot.jpg" alt="A pizza on a board in a photo studio"></a><br><b>05 · Pizza studio</b><br>An advertising set to orbit and zoom into. <a href="demos/05-pizza-studio/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/06-desert-island/"><img src="demos/06-desert-island/screenshot.jpg" alt="A small island with a castaway by a campfire"></a><br><b>06 · Desert island</b><br>Five times of day, seven weathers, one castaway. <a href="demos/06-desert-island/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/07a-forest-flight-anime/"><img src="demos/07a-forest-flight-anime/screenshot.jpg" alt="Following a ladybug over a painted forest"></a><br><b>07a · Anime forest flight</b><br>Endless flight behind a ladybug. <a href="demos/07a-forest-flight-anime/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/08-character-control/"><img src="demos/08-character-control/screenshot.jpg" alt="A fox character in a courtyard"></a><br><b>08 · Character control</b><br>A fox modeled and rigged by script. <a href="demos/08-character-control/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/09-paper-diorama/"><img src="demos/09-paper-diorama/screenshot.jpg" alt="A pop-up paper world seen from above"></a><br><b>09 · Paper diorama</b><br>An endless pop-up paper world in six lands. <a href="demos/09-paper-diorama/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/11-rain-lantern-shop/"><img src="demos/11-rain-lantern-shop/screenshot.jpg" alt="A riverside street with lanterns on a rainy night"></a><br><b>11 · Rain and lanterns</b><br>A riverside town on a rainy night. <a href="demos/11-rain-lantern-shop/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/12-ink-wash-temple/"><img src="demos/12-ink-wash-temple/screenshot.jpg" alt="A temple and bamboo painted in ink wash"></a><br><b>12 · Ink wash temple</b><br>Walk through a painting. <a href="demos/12-ink-wash-temple/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/13-sunset-pass/"><img src="demos/13-sunset-pass/screenshot.jpg" alt="A pixel-art mountain road at golden hour"></a><br><b>13 · Sunset Pass</b><br>A two-level pixel-diorama action game. <a href="demos/13-sunset-pass/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/14-lantern-hill/"><img src="demos/14-lantern-hill/screenshot.jpg" alt="A hill village at night with paper lanterns lit"></a><br><b>14 · Lantern Hill</b><br>A cat lights lanterns in a cut-out cartoon village. <a href="demos/14-lantern-hill/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/15-creekside-forge/"><img src="demos/15-creekside-forge/screenshot.jpg" alt="A blacksmith's shed by a creek at dusk in the rain, the forge glowing"></a><br><b>15 · Creekside Forge</b><br>A physically lit forge to inspect up close. <a href="demos/15-creekside-forge/">notes</a></td>
</tr>
<tr>
<td><a href="https://hieugi.github.io/scenewright/16-spiral-plaza/"><img src="demos/16-spiral-plaza/screenshot.jpg" alt="A twisted brass-and-stone spire in a paved plaza at blue hour, lanterns lit along cypress avenues"></a><br><b>16 · Spiral Plaza</b><br>A ray-marched spire from golden hour to night. <a href="demos/16-spiral-plaza/">notes</a></td>
<td><a href="https://hieugi.github.io/scenewright/17a-cosmic-mobile/"><img src="demos/17a-cosmic-mobile/screenshot.jpg" alt="A felt-and-wood baby mobile of planets, a crescent moon and stars hanging beside a landing-page headline at night"></a><br><b>17a · Cosmic Mobile</b><br>A landing-page hero: a felt mobile that swings by its string lengths. <a href="demos/17a-cosmic-mobile/">notes</a></td>
</tr>
</table>

[Demo 10, a painted cottage](demos/10-painted-house/), has no picture or live page: its model imitates a reference
picture that is not redistributed, so you build it locally with the Blender script.

## Skills

| Skill | Use it for |
|---|---|
| `scenewright-director` | A whole scene or experience. Asks the purpose, performance profile (`light`, `showcase`, `video`) and style, writes a scene brief, delegates to the other skills, then runs the checks: screenshots, critics, flicker, audio. |
| `scenewright-procedural` | Everything generated in code without asset files: geometry, terrain, vegetation, scattering, camera, ray marching, performance, video. |
| `scenewright-models` | Existing 3D models in Three.js scenes: source and license, real size and orientation, optimizing, blending with code-drawn parts, credits. |
| `scenewright-lighting` | Lights in real units, exposure and tone mapping, shadows, bounce light and AO, sun and sky, checked with clay renders and metering. |
| `scenewright-materials` | Physically based materials generated in code: measured values, layers, weathering, glass and liquids, food, fabric, wood, porcelain. |
| `scenewright-animation` | Characters that move: rigging in headless Blender or in code, shared clips, foot locking, props in the hand, hair, tails and cloth. |
| `scenewright-gameplay` | Making a scene playable: game loop, input, character controller and collision, creatures and enemy AI, feedback, save games. |
| `scenewright-audio` | Sound made in code: effects, ambience, music that follows the style and the game state, foley, measured loudness. |

In Claude Code each skill is `/scenewright:<name>`, for example `/scenewright:scenewright-director`. Start there for a
whole scene; for one area (only a material, a model, a light) use that skill directly.

## Install

```bash
git clone https://github.com/hieugi/scenewright.git && cd scenewright
claude plugin marketplace add ./plugin
claude plugin install scenewright@scenewright --scope user
```

Restart Claude Code to load the skills. To update later: `git pull`, then
`claude plugin marketplace update scenewright && claude plugin update scenewright@scenewright`.

The skills follow the [Agent Skills](https://agentskills.io) format, so the
[`skills` CLI](https://github.com/vercel-labs/skills) can install them into other clients, where they are untested:

```bash
npx skills add hieugi/scenewright --list
npx skills add hieugi/scenewright
```

## Try it

Ask Claude Code for a scene in your own words, for example:

> Build a small harbor at dusk I can look around in, light profile, no asset files.

The director asks about purpose, device and style when they change the result, writes `SCENE-BRIEF.md`, builds the
scene and checks it before handing it over.

### Review loop: you steer, or it runs on its own

For a whole scene the director offers two ways to get from the first build to delivery:

- **Manual rounds.** It shows you each round and waits for your notes.
- **Autopilot.** Build, verify and fix rounds run on their own: hard checks, measured gates, fresh critics who see only
  the images, and a blind judge that compares each round with the one before. A script decides whether to continue, stop
  or ask you, with a cap on rounds and on time.

Autopilot uses a lot: each round is a build agent plus 3–4 critics. Before it starts, the director is told to show you an
estimate in tokens and minutes, with the caps, and to wait for your answer; its script does not start a loop without a
quoted yes. The estimate is rough and counts toward the usage limits of your plan. If you want it as money, ask: that
depends on your model and billing. Autopilot cannot judge speed on your device, the feel of controls, whether a sound is
pleasant, or taste.

Autopilot has not been shown yet to give better results than manual rounds: no blind A/B between the two modes has been
run, and in a test run the judge preferred the build the loop started from. Use it to save your time, not to get a
better scene.

## How the skills are organised

Each skill lives in `plugin/scenewright/skills/<name>/`:

```
SKILL.md        workflow, rules, common traps, map of the references
references/     detailed notes, read on demand (numbered sections, cited as file §N)
templates/      reusable code, tested where it has logic
scripts/        director only: the shared test toolkit (Node + Playwright)
evals/          test cases in the `claude plugin eval` format
```

`references/recipes/` holds one short file per object or effect, read only when that object is asked for.
`plugin/scenewright/evals/` checks the step before: that each kind of request fires the right skill, and that near
misses (a CSS gradient, a Unity shader) fire none (`plugin/scenewright/evals/README.md`).
A new skill is made only when requests need it on its own; a new style or genre goes into an existing skill.
Descriptions say when to use a skill and never list techniques. `tests/skills-structure.test.mjs` checks the limits.
The suite is built and tested with Claude Code and Claude models.

## Requirements

- A browser with WebGL2 (WebGPU for some procedural scenes).
- Node.js 24 for the tests and the test toolkit; the toolkit also needs `playwright-core` and a Chromium (see
  `plugin/scenewright/skills/scenewright-director/scripts/README.md`).
- Blender (LTS) on `PATH` for the model and rigging templates. Optional: those tests are skipped without it.

```bash
node --test "tests/*.test.mjs"
```

## Credits

Parts of the skills are derived from [abyssal-garden](https://github.com/Noniv/abyssal-garden) by Maksymilian Dendura
(Noniv) and from [papercraft](https://github.com/xikhar/papercraft) and [papertrails](https://github.com/xikhar/papertrails) by Shikhar, and from
[glsl-studies](https://github.com/gokayfem/glsl-studies) and [shader-skills](https://github.com/gokayfem/shader-skills) by Gökay
Aydoğan, MIT License. Full notices:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)
