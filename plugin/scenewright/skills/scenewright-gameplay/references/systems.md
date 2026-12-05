# Systems: event bus, save game, invariants, progression, scripted runs, attract mode, rooms, fair randomness

Read this when: the game has more than one system that reacts to another (pickups → sound → HUD → save), needs to
remember anything between visits, or needs reproducible runs for review shots and video.

Contents: 1 Event bus · 2 Save game · 3 Invariants · 4 Progression and collectibles · 5 Scripted runs ("reels") ·
6 Attract mode and handing control · 7 Room transitions and checkpoints · 8 Randomness that reads fair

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
- **Give every "can't happen" check a positive control:** break the rule on purpose in the check itself (open a gap
  of hero width along each trap's verge, move a lamp off the path) and require the check to report it; a check that
  never fires may be measuring the wrong thing. *Why:* in demo 13 `trapBypassable` read 0 while a critic could see a
  walkable gap at the boulder band, because the trap footprint left the band out; with the control, 16 of 16 opened
  gutters were caught.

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
- **Bots are not deterministic across page loads** (timers, pooled effects, frame timing): gate deaths or time on the
  **median of 3 runs** per seed, and give the bot a stall breaker (no road progress for ~6 s while waiting at a hazard:
  act, e.g. roll through the next safe window) so a reel cannot hang the loop. *Why:* in demo 13 the same seed gave
  0 to 7 deaths, and one campaign run in four stood idle between two fire vents until the 600 s cap.

## 6. Attract mode and handing control

A game that plays itself from page load (attract mode, self-playing showcase, idle game) needs one clear owner of
command at any moment:
- An **AI commander** issues the same commands the player can (build, upgrade, call a wave), through the same action
  path, so it can never do something the player cannot.
- The player's **first command takes over**; the AI stops and **never resumes on its own**, even after long idle.
  A visible plate ("AI commander — click a pad to take over" / "You are in command") hands command back on a click or
  a key (`C`).
- The camera follows the action while nobody steers it; the first drag or zoom hands the camera to the player, and a
  **"Follow the fight"** button (`F`) gives it back (framing: `scenewright-procedural` `references/game-camera.md` §12).
- Audio stays off until the first gesture (browser rule); say so on the sound plate ("Click for sound").
*Why:* in an isometric tower-defense case study the AI at first took over again after the player's commands and undid
their plans; the rule that stuck was "first command wins, hand back only by choice".

## 7. Room transitions and checkpoints

Rooms or screens joined by doors (top-down action, cave explorers):
- **Cover, swap, uncover.** Iris: a circle closing to radius 0 from `0.65 · max(w, h)` (quad-out, ~1 s total), a
  directional wipe (~0.5 s: quad-out to cover, quad-in to open) or a fade (~0.4 s linear). Swap the map **at full
  cover**, freeze the player during the whole transition, switch camera smoothing off for the swap (snap to the new
  room) and back on after. Draw the cover in code (`arc` + `evenodd` fill or a full-screen rect), no image.
- **Door data:** each transition names its destination room and a spawn point; a coordinate measured **from an edge**
  (negative = from the far edge) keeps one door definition valid when a room is resized. Keep the player's offset along
  the door (relative x or y) so wide doors don't snap the player to the middle.
- **Checkpoints:** invisible numbered markers that trigger once when the player is near (`|dx| < ~1 tile`); passing one
  saves and **heals**; markers below the saved number never trigger again. Death: short burst, ~2 s wait, ~1 s fade,
  reload the last checkpoint.
- **Remember the world by name:** broken walls, opened chests, defeated bosses are stored as names or keys in the save
  (§2) and are simply not spawned again. Save JSON only, never code that is evaluated on load.
- **A boss keeps its damage when the hero respawns** (heal at most ~15 %, clear its summons, wake it from idle, not
  from the full intro): a full reset turns one mistake late in the fight into the whole fight again. *Why:* in demo 13
  the full reset stretched the bot's boss fight from 50 s to 138–406 s.
- **Flush every banner, tip and floater queue when a level transition starts**, and clear area tips when a boss wakes
  and when it dies: messages from the last level or fight ("boss falls!", "2 bats swarm in!") otherwise linger.
- **Seal the boss room.** The boss does not exist until the hero is inside the room; on entry every exit closes with a
  visible barrier that blocks movement and projectiles both ways, the boss and its summons are leashed to the room,
  and the barrier opens when the boss dies (or the hero dies, with the boss removed until the next entry). Assert it:
  boss present before entry, boss outside the room, shots through the barrier, all 0. *Why:* in demo 13 the boss
  walked out to meet the hero on the road, and a hero standing outside could wear it down with spells (user note).
*Why:* a top-down action case study and a jetpack explorer case study both used these four pieces; together they make
rooms feel persistent with almost no state.

## 8. Randomness that reads fair

Random abilities, loot or rolls feel fair when the player can **see the odds and steer around bad luck**, not when the
dice are rigged. From a dice auto-battler case study (each unit's "core" is a six-faced table rolled every ~1.5 s):
- **Show every face** on hover, the bad ones in red. Odds are expressed by **duplicate faces** (three "aim" + three
  "double shot" = 50/50), which players read at a glance.
- The **bad face is cheap** (a malfunction costs ~0.5 s, not a turn) and has a **counter** (an item that turns it into
  a good face for a while; another that rolls twice as often).
- The player chooses **which core goes where**: the choice is the skill, the roll is the texture.
- Plain uniform rolls are fine once the above holds; reach for shuffle bags or pity timers only when playtests show
  streaks feel unfair.
