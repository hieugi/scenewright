# Systems: event bus, save game, invariants, progression, scripted runs

Read this when: the game has more than one system that reacts to another (pickups → sound → HUD → save), needs to
remember anything between visits, or needs reproducible runs for review shots and video.

Contents: 1 Event bus · 2 Save game · 3 Invariants · 4 Progression and collectibles · 5 Scripted runs ("reels")

## 1. Event bus

- One synchronous bus (`createBus` in `templates/game-core.js`, adapted from papertrails `src/core/events.js`, MIT):
  `on / once / off / emit`; every handler runs in its own `try/catch` and errors go to `__check().errors`.
  *Why:* one broken listener (a HUD bug) must not stop the save or the sound of the same pickup.
- Keep the **event catalogue** in one comment block at the top of the bus module: name, payload, who emits, when.
  Emit only when something *new* happens (`game:collect` on the first pickup of a key, not every frame in range).
- Namespaces: `input:*`, `game:*` (explore, collect, activate, reset), `combat:*` (hit, parry, kill), `flow:*` (mode
  changes), `save:*`. Audio and HUD subscribe; they never poll game state.
- Don't route per-frame data through the bus (positions, speeds): systems read the shared state object; the
  simulation → animation hand-off is a semantic state struct (`scenewright-animation` `references/runtime.md`).

## 2. Save game

`createSaveStore` (`templates/game-core.js`; idea from papertrails `src/game/progress.js`, MIT):

| Rule | Why |
|---|---|
| One JSON value per world: key `<game>:<seed>:v<version>` | different seeds don't overwrite each other; a version bump starts clean when the format really changes |
| `blank()` defines the sections; loading copies **only known sections of the right type** | this is the migration: removed features drop out, new ones get defaults, no version ladder needed for small changes |
| Corrupt JSON, blocked or private-mode storage ⇒ start fresh, never throw | a save bug must not stop the page |
| `touch()` debounces one write (~1.5 s); `flush()` on `pagehide` and `visibilitychange` (hidden) | writing every pickup stalls; the tab may close at any time |
| Quota error ⇒ drop heavy sections first (photo thumbnails, replays), then give up and report `save:failed` | the core progress survives |
| `?newgame` wipes the save; under `?shot`, `?manual` or `?capture` saves stay **in memory** unless `?save=1` | review runs and screenshots must start from the same state and must not touch the player's progress |

Also save: settings (volume, sensitivity, run toggle, reduced motion) in their own key, so "new game" keeps them.

## 3. Invariants

Write the rules the game must never break as asserts checked on every mode change, e.g. "the web is released only by
letting go of the button", "a held prop is always parented to a hand socket", "at most one melee attacker holds a
token", "the player is never inside a collider after a step". In dev builds and under `?check=1`, log loudly and
list violations in `__check().gameplay.invariants` (count + first 5 with time and mode).
*Why:* a browser city game case study kept a handful of these; each caught a regression the moment a new move was
added, long before a reviewer saw a glitch.

## 4. Progression and collectibles

- Placement is a **pure function of the cell**: `hashCell(seed, cx, cz)` picks whether a cell holds an item, which,
  and where (on free ground from the walk field). Streaming a cell in again recreates the same items; the save stores
  only collected keys (`"cx,cz,i"`).
- Explored cells are stored as a set of cell keys (with the biome if the map colours them); a map page draws them
  (`references/feedback.md` §4).
- Counters per kind derive from the save, not separate variables.
- Difficulty: scale enemy count, token cooldowns and telegraph length (`references/creatures-ai.md` §3), never damage
  alone. Ask the user which levels exist; default one "normal".

## 5. Scripted runs ("reels")

Drive the **real game** through synthetic input (the same action map as the player: `input.inject({ move, jump, ... }, t)`)
from a shot list: start state, input track, camera keys, time of day, slow-mo marks. Use it for:
- review shots and frame runs (`scenewright-director` `references/verify.md` §1): fixed seed, `?manual=1`, `__renderAt(t)`;
- regression checks: the same reel must end in the same state (position within a few cm, same collected keys);
- trailers in the video profile.

*Why:* a test script that steered the character directly, bypassing input and collision, passed while the real
controls were broken. A reel that bypasses the controller tests nothing.
