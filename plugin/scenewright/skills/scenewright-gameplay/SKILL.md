---
name: scenewright-gameplay
description: Makes web scenes playable (Three.js, Canvas, WebGPU): the game loop, keyboard, mouse, touch and gamepad input, responsive controls, a character controller with collision, creatures and enemy AI, pickups and rewards, save games and scripted test runs. Use whenever a scene becomes a game or the user can walk, explore, collect or fight; also when controls feel laggy, a jump gets eaten, the player gets stuck or walks through walls, enemies all attack at once, or progress is lost. How motion looks is scenewright-animation; camera is scenewright-procedural; sound is scenewright-audio; whole games start at scenewright-director.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Runs in a modern browser (keyboard, mouse, touch, gamepad); templates are plain ES modules tested with Node 20+.
metadata:
  suite: "scenewright"
  version: "0.46.0"
---

# scenewright-gameplay — loop, input, movement, creatures, systems

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

Sibling of `scenewright-animation` (how the character looks while moving), `scenewright-procedural` (world, camera, audio) and
`scenewright-director` (brief, profile, verification). This skill owns **what the player can do and how the world answers**:
the loop, controls, collision response, AI decisions, progress and the game's own checks.
Written from papertrails (MIT), a browser city game case study
and common game practice.

## Boundaries

| Question | Owner |
|---|---|
| Which button does what, when a press counts, what state the player is in | **scenewright-gameplay** |
| Where the body goes (velocity, collision, ground snap) | **scenewright-gameplay** `references/movement-collision.md` |
| How the body looks doing it (clips, blend, foot lock, squash, hit-stop amount) | `scenewright-animation` (`references/game-feel.md`, `runtime.md`) |
| Where the camera looks | `scenewright-procedural` `references/camera.md` |
| What it sounds like, sound rate limits, music states | `scenewright-audio` (`references/synthesis.md`), `scenewright-animation` `references/sound.md` |
| Profile, page contract, review rounds | `scenewright-director` |

The hand-off to animation is a **semantic state** published every step (mode, sub-state, time in state, grounded,
landing severity, contact normals, target): the animator only reads it (`scenewright-animation` `references/runtime.md`).

## Workflow

1. **Ask through the brief** (`scenewright-director` stage 1): genre and core verb (explore, collect, fight, race), **motion
   style** (snappy action anime is this suite's default; calm toy/diorama; bouncy cartoon; heavy action), devices
   (touch? gamepad?), whether progress must persist. Write the core loop in one line in `SCENE-BRIEF.md`
   ("walk → discover cells → collect scraps → light lamps → map fills").
2. **Loop and input** (`references/loop-input.md`): fixed-step simulation, flow modes, action map, timing windows.
3. **Movement and collision** (`references/movement-collision.md`): controller, sliding, walk field, wall/pole.
4. **Creatures and AI** (`references/creatures-ai.md`) if the world is alive or has enemies.
5. **Feedback** (`references/feedback.md`): pickups, activation, rewards, targeting helpers.
6. **Systems** (`references/systems.md`): event bus, save, invariants, progression, scripted runs.
   **RPG systems** (`references/rpg-systems.md`) if the game has levels, gear or a skill tree.
7. **Verify** with scripted runs and `__check().gameplay`, then hand to `scenewright-director` for review rounds.

## Principles

1. **Simulate in fixed steps; clamp dt.** *Why:* springs and controllers tuned at 60 fps behaved differently at 144;
   a negative first dt ran springs backwards; a stall teleported the player through walls.
2. **Forgive the input, not the physics.** Coyote time, jump and action buffers, generous pickup radii. *Why:* without
   buffers, presses during hit-stop were dropped and players read it as lag; the world's rules stay strict.
3. **Buffers run in game time; hold thresholds in real time.** *Why:* slow-mo must stretch the combo window with the
   world, while "how long did I hold the button" is a fact about the player's finger.
4. **Blocked is not stuck.** Slide along obstacles keeping most of the speed, follow the outline when held, route
   round only when the straight line fails. *Why:* stopping dead against a fence read as "stuck where there is room".
5. **One spec drives rendering and collision.** Every walkable or blocking piece answers `heightAt` / collision from
   the same data that draws it. *Why:* separate collision data drifted: players walked through houses and stuck in
   the open; one spec fixed both (stalls 12 → 1 in a scripted walk).
6. **Enemies take turns and announce themselves.** Attack tokens, surround slots, telegraphs. *Why:* everyone swinging
   at once reads as noise; one token plus a visible wind-up makes every hit readable and counterable.
7. **Behaviour is data.** Creature archetypes and species rows, difficulty tables, timing windows: numbers in one
   config, read live, tunable from the console. *Why:* tuning by playtest is the work; code edits per tweak are too slow.
8. **Deterministic by seed and cell; saves store only what the player changed.** *Why:* streamed cells rebuild the
   same items; the save stays small and survives content changes.
9. **The game checks itself.** Invariants on mode changes, scripted reels through the real input path, probes after
   every content change, all in `__check().gameplay`. *Why:* content changes broke walking more often than code did.
10. **Ask before adding "game" to a calm piece.** Counters, confetti, followers and HUD chrome were removed by the
    owner of a calm explorer. Default to diegetic feedback (in-world marks, a map page).

## Page contract additions

Follow `scenewright-director` `references/conventions.md`, plus:

| Parameter / API | Meaning |
|---|---|
| `?newgame` | wipe the save for this world |
| `?save=1` | allow saving under `?shot` / `?manual` / `?capture` (otherwise in memory only) |
| `?god=1` | no damage, for review runs |
| `?reel=<name>` | play a scripted run through the input path |
| `__check().gameplay` | `{ invariants, input, probes, ai, save, rpg }` (see each reference's Checks section) |
| `__game.inject(actions, t)` | synthetic input for scripted runs and tests |

## Templates

`templates/game-core.js` — pure, DOM-free, tested in `tests/gameplay-core.test.mjs`: `clampDt`, `fixedStepper`,
`createBus`, `createSaveStore`, `createActionBuffer`, `createJumpTimers`, `createAttackTokens`, `surroundSlots`,
`pickTarget`, `ARCHETYPES`, `creatureReact`, `fleeTarget`, `gridAStar`, `stringPull`, `hashCell`, `mulberry32`.
Parts are adapted from papertrails (MIT, © 2026 Shikhar; see `THIRD_PARTY_NOTICES.md`).

`templates/rpg-core.js` — pure, tested in `tests/rpg-core.test.mjs`: `computeHit` (factors in pipeline order),
`armorMitigation`, `statTotals`, `buckets`, `xpToNext`, `xpFactor`, `levelAtDistance`, `scaleMonster`, `rollRarity`,
`rollAffixes`, `resolveAffix`, `canAllocate`, `canRefund`, `refundCost`, `compileBuild`, `totalsDelta`; read with
`references/rpg-systems.md`.

## Files

| Task | Read |
|---|---|
| Frame loop, pause and flow modes, input map per device, coyote / buffers / hold / cancel, click-to-walk, touch zoom and page life, a game inside a scrolling page (pick, drag, snap) | `references/loop-input.md` |
| Event bus, save game, invariants, progression, collectibles placement, scripted runs, attract mode, room transitions and checkpoints, fair randomness | `references/systems.md` |
| Character controller, sliding, walk field for decks and stairs, wall vs pole, collision data | `references/movement-collision.md` |
| Ambient creature archetypes, spawning, enemy turn-taking, targeting, gap closing, difficulty, noticing the player, 2D telegraphs | `references/creatures-ai.md` |
| Pickups, activation curve, momentum rewards, map page, grapple / lock-on picking, 2D hit feedback, first-sighting tips, visible interactive spots, accessibility settings, games for young children | `references/feedback.md` |
| Hit pipeline, stat buckets, level curves, monster and difficulty scaling, loot rarity and affixes, skill trees and refunds, build compiler and item comparison, errands, death and night stakes, hero saves | `references/rpg-systems.md` |

## Common traps

- **Keyup swallowed by a menu** → the hero walks off on resume. Track keys globally, gate actions only.
- **Buffer in real time** → slow-mo shortens the combo window. Use the game clock.
- **Test scripts that move the character directly** pass while the controls are broken. Drive the input path.
- **Saving under screenshots** overwrites the player's progress and makes shots depend on the last session.
- **`Math.random` in spawns** → streamed cells change on revisit. Hash the cell.
- **Collision from a separate, hand-made mesh** drifts from what is drawn. Emit it from the same build step.
- **Touch scrolls or zooms the page** → a full-screen game: `touch-action: none` on the canvas, one active pointer; a
  game inside a page that must still scroll: only the playable pieces take the touch (`references/loop-input.md` §8).
- **Pointer lock lost without pausing** → the camera spins on the next mouse move.
- **Everything bold in a calm piece**: one-off events may be bold; anything seen for minutes stays quiet
  (`scenewright-animation` `references/game-feel.md`).

## Not covered yet

Physics engines (rigid-body stacks, vehicles), networking and multiplayer, level editors, authored quests and dialogue. Use a
library (Rapier, cannon-es) for real rigid bodies; keep the player kinematic.
