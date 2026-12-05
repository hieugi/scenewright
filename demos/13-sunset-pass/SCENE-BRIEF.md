# Scene brief — 13 · Sunset Pass

> Precedence when sources disagree: the user's explicit word > standing decisions (§6b) > style line > target >
> other references > critics > metrics.

## 1. Purpose and profile
- **Purpose:** a small playable 2.5D action game (about 3–4 minutes): one road leads from a valley gate to a hill
  temple; the hero fights ground and flying monsters with up to three skills picked up along the way. Built to test the
  scenewright v0.37.0 pixel-diorama line (`scenewright-procedural` `recipes/pixel-diorama-render.md`, `game-camera.md` §12,
  `recipes/instanced-part-characters.md`, `recipes/pixel-font-hud.md`, `scenewright-materials` `recipes/texel-art-textures.md`)
  and the new gameplay sections (`scenewright-gameplay` `feedback.md` §7–8, `creatures-ai.md` §4, `systems.md` §7–8,
  `loop-input.md` §6).
- **Profile:** light (integrated-GPU laptop, 1080p, Chrome).
- **Reference device:** the user's laptop over the LAN; the dev machine (SwiftShader) checks images only.
- **Speed target:** ≥ 50 fps at 1080p during a full fight on the laptop (pixel budget keeps the internal target small);
  ≥ 30 fps is the hard floor.

## 2. Style and references
- **Style line:** pixel-rendered 3D diorama (2.5D isometric), `scenewright-director` `styles.md` §2: orthographic camera snapped to
  texels, internal target about 640×360 at 1080p (texel 3 device px; round 2, chunkier texels so bodies and faces
  read), sharp-bilinear upscale, mild Bayer quantise
  (~28 levels), texel-art textures (64×64, nearest), soft tilt-shift that **never** blurs the play area, film grain
  after the upscale. Characters and monsters are toy-like blocks (instanced parts), same style as the world.
- **Not a copy** of the studied isometric tower-defense case study: different place (daylight valley, not a night
  keep), different game (an action road, not tower defense), own palette, own models. Only techniques are shared.
- **Mood:** late golden hour. Low warm sun from the left-back, long soft shadows across the road, cool blue-violet sky
  fill in the shadows, a little low mist in the valley, warm dust motes. Readable, inviting, not dark.
- **Motion style (user): action anime** (`scenewright-animation` `game-feel.md` §2): snappy, posed, short
  anticipation, very fast action, hold the end pose, hit-stop graded by weight (§6), trails on swings, dust on rolls.
- **Reference photos:** none needed (imaginary place, stylized). Features listed from general knowledge:
  - Mountain road: packed earth with flagstone stretches, worn ruts, grass verges, low dry-stone walls, wooden
    fences, mile stones, a wooden bridge over a rocky stream, switchbacks up the final hill.
  - Valley: terraced meadow, scattered pines and birches (trunks + chunky crowns), boulders, wild flowers in clumps,
    a ruined watchtower half way, a temple gate (torii-like posts are **not** wanted: make it a stone arch with a
    tiled roof and lanterns, generic fantasy) at the goal.
  - Colour at distance: valley floor warm ochre-green, far cliffs violet-grey, sky gradient peach to blue.

## 3. Technical choices
- **Content source:** code only, no asset files (geometry, textures, sound, font all generated).
- **Renderer:** Three.js r170 (import map from jsDelivr, same as demos 09–11), WebGL2. Hand-written post chain.
- **Camera:** orthographic, fixed yaw 45°, pitch 38° (`game-camera.md` §12; round-2 A/B of 34/38/42°), default zoom 1.25
  (round 2, closer so characters read); follows the hero with look-ahead toward the road ahead and toward the aim;
  wheel zoom 0.8–1.4× toward the pointer; texel-snapped (recipe). Test params: `czoom`, `pitch`, `ih`.
- **Controls (user):** WASD move, mouse aims, left click uses the active skill, 1–3 or Q/E pick the active
  slot, **Space rolls** (dodge with i-frames), Esc pauses. Touch: virtual stick + auto-aim (stretch goal for round 1).
- **Audio:** yes, all synthesized (Web Audio): sword whoosh and hit, bow twang and arrow thunk, spell charge and three
  element impacts, roll whoosh, footsteps, coin chime, potion, power-up, skill pickup, enemy hurt and death per kind,
  player hurt, traps (spike rattle, fire roar, log creak, boulder rumble), ambience (wind, birds, stream near the
  bridge), a light pentatonic loop that builds during fights and the boss.
- **Constraints:** offline after the first load of Three.js; split code under `js/`, copies of templates under `js/lib/`.
- **Review loop (user): manual rounds.**
- **Target:** written target (style line above + palette below); gates: `measure.mjs` day profile.
  Palette anchors: sky top `#6f8fc4`, horizon `#f2c99a`, sun key `#ffd8a8`, shadow fill `#4a5a8a`, road `#b39a78`,
  grass `#84914c` (round 2: terrain uses three macro tones `#66773f` / `#84914c` / `#969c57`, about 15 % less
  saturated and warmer than round 1's `#7f9a4e`; blue-violet only in shadow), pine `#3f5a3a`, stone `#8e8a94`, hero cloak `#c8483a`, gold `#e8b04a`.

## 4. Game design (user's brief, plus defaults marked *assumed*)
- **Map:** one road (about 260 world units long, 4–6 wide) through a corridor bounded by cliffs, trees, walls and
  water; the hero can walk anywhere inside the corridor but the way forward is the road. Sections:
  1. Valley gate (start, checkpoint 0) → meadow with fences (tutorial monsters).
  2. Wooden bridge over the stream (checkpoint 1 before it) → pine wood with boulders.
  3. Ruined watchtower and walls (checkpoint 2) → switchbacks up the hill.
  4. Temple courtyard: **boss** → temple gate = goal.
- **Obstacles** (crates, boulders, broken pillars, low walls, barrels, stumps) block movement **and every projectile
  from either side** (enemy arrows, orbs, boulders; the hero's arrows and spells too). Each encounter with ranged
  monsters has cover within 4–6 units.
- **Traps on the road** (user, mid-turn note): must be avoided by walking around or **rolling through** (roll i-frames
  ignore trap damage, not knock-back walls). Against traps the **whole roll** (0–0.32 s) counts as i-frames, not
  only the 0.05–0.28 s window that blows respect (round 2: a roll started at a jet's edge took the hit in its first
  0.05 s, so `trapHitsWhileRolling` read 7 in a walk run). All telegraphed (sound + visual ≥ 0.5 s before):
  - spike plates: rise on a rhythm (0.6 s rattle and glow in the holes, 0.8 s up), 12 damage;
  - fire vents in the verge walls: jet across the road in a line every 3 s, 1.2 s burn, 15 damage + short burn;
  - swinging log on a frame over the road (pendulum, period 2.4 s): knock-back + 10 damage, rolling under it is safe;
  - rolling boulders down the switchbacks (released every 4 s from the top, shadow and rumble first): 20 damage.
- **Hero:** 100 HP, speed 5.2 u/s (hero ~1.7 u tall), roll 0.32 s, 6.5 u/s, i-frames 0.05–0.28 s, cooldown 0.55 s.
  Hurt: 1 s invincibility with flicker, knock-back, small hit-stop.
- **Skills (max 3 slots, FIFO):** a new skill picked up enters the slots; when full, **the oldest one leaves**
  (FIFO). *Assumed:* picking up a skill the hero already holds gives +3 coins instead and does not reorder.
  The active slot stays on the same skill if it remains; if it left, the new skill becomes active.
  - **Sword** (start skill, melee): biggest damage (30), arc 150° radius 1.9 u in front, 0.32 s per swing, combo of
    alternating swings, instant.
  - **Bow** (ranged): 14 damage, instant release, arrow 24 u/s; after ~11 u it loses force: drops in an arc and lands
    (no damage once it touches the ground; stuck arrows fade).
  - **Staff** (spell): smallest damage, **longest range** (~26 u), **2 s cast** (hero walks at 40 % while casting,
    rolling cancels the cast). Variants as separate drops: **fire ball** (8 + burn 6 over 2 s, small splash),
    **ice ball** (8 + slow 45 % for 2.5 s), **whirlwind** (6, pierces, pushes back, slow travel).
- **Round 2 changes (user), these override the lines above where they differ:**
  - **Balance so the player does not lean on one skill** (per-hit order kept: sword > bow > staff; range order kept:
    staff > bow > slash > sword):
    - staff cast **0.7 s** (fire, ice), **0.5 s** (whirlwind), walk 60 % while casting; fire 10 + burn 6 + splash 6,
      ice 10 + slow 45 % (third chill in 3 s freezes small monsters 0.6 s), whirlwind 8 per tick, pierces, pushes;
    - bow 14, sword 30 unchanged;
    - **weakness table** (multiplier on hits): slime fire 1.6, bow 0.8; goblin bow 1.2; skeleton archer sword 1.3,
      bow 0.6; imp fire 0.25, ice 1.6; bat sword 0.7, bow 1.5, whirlwind 1.6; wisp bow 0.5, whirlwind 1.8, ice 1.2;
      golem stone skin outside the punish windows sword 0.5, bow 0.4, fire 0.5, ice 1.2, whirlwind 0.3, all 1.0 in the
      windows (replaces the ×8 spell factor); ~~ice slows the golem's wind-ups by 25 %~~ (removed). First-sighting tips name the
      weakness; damage numbers show weak (≥ 1.3, gold, larger) and resist (≤ 0.7, grey, smaller);
    - **weave bonus:** the first hit of a different skill within 2 s after another skill's hit deals +30 % ("weave").
  - **Skill pickup by button:** skill orbs are no longer taken by touch. Near an orb (≤ 1.6 u) a prompt shows
    "F  Take <skill> → replaces <oldest>" (or "→ slot N" while a slot is free); **F** takes it. Orbs stay 25 s (blink
    in the last 5 s). Coins, power and potions are still collected by touch. Touch: a "Take" button.
  - **Two ways to fire:** left click fires the active slot toward the cursor (as before); **keys 1, 2, 3 fire that
    slot's skill toward the hero's facing** (holding repeats). Facing = movement direction (last one when idle); a
    mouse attack turns the hero to the cursor for that action. Key casts get a soft aim assist (nearest monster within
    ±20° and in range). Keys 1–3 do not change the active slot; Q/E still pick it. A small chevron on the ground shows
    the facing.
  - **Power level 4** (max 4 now): level 1–3 as before; at **level 4 every attack radiates around the hero**: sword
    8 wind slashes in a ring per swing, bow 8 arrows in a ring, staff 6 spells in a ring; damage ×0.8 per projectile.
  - **Balance pass 2 (director), as built:**
    - sword: combo A-B-C = 30, 30, finisher 40 (more knock-back), 0.36 s per swing, then 0.6 s recovery (a press in
      it is kept), about 60 damage per second in reach; vertical reach 1.8 u;
    - staff: cast 0.6 s (fire, ice), 0.45 s (whirlwind), release window 0.2 s; fire 10 + splash 8 in 2.0 u + burn 10
      over 2.5 s (burn × the fire multiplier); ice 10 + slow + chill freeze; whirlwind 8 per tick (every 0.35 s, up to
      3 per monster), 8 u/s; spell speeds fire 16, ice 18 u/s;
    - bow 14, recovery 0.46 s (chain at 0.40);
    - melee-risk traits: imp **ember skin** (a sword hit burns the hero 4 over 1 s), wisp **static** (a sword hit
      charges a 0.45 s telegraphed discharge, 8 damage in 2 u), bats hover at about 2.35 u, out of sword reach,
      hittable while diving or stunned (they drop to 1 u for 0.5 s when hit), skeleton archers back off ×1.4 inside
      3 u; the first time each trait matters a tip explains it;
    - power 4 = the level-3 forward attack (3 in a row at +50 %, or 3 wind slashes) plus a ring of 5 more round the
      hero at ×0.8 of that, so single-target damage at 4 ≥ 3;
    - weave = only the first hit of the new skill; key casts lead a moving target by 70 % of the flight time;
    - fixed bug: a large push out of an obstacle was read as speed, so the hero could run away (18 u/s, then 480 u off
      the map); this was why the bow landed only 17 hits on the golem in 150 s (now 156 hits, killed in 95 s).
  - **Staff effects, as built (user notes, override the effect numbers above):** on monsters only, never on
    a boss, none stacking. Fire: burn 2 s after the hit, a tick of 3 each second (2 ticks, × the fire multiplier); a new
    hit restarts the 2 s, never a second burn. Ice: 45 % slower for 2.5 s; a new hit refreshes the time, never deeper;
    no freeze. Whirlwind: push-back 1.25 u over 0.25 s, eased out; none while a push runs; only a whirlwind's first tick
    pushes. Bosses take the spell's direct damage only (stone-skin row still applies). Shown: flames and embers while
    burning, cool tint and a 45 % animation clock while slowed, dust at the feet while pushed. Checks `statusStacked`,
    `bossStatusApplied` = 0 (`?reel=skills`).
  - **Balance table (`?reel=balance`, 3 of a kind per encounter, the golem alone; the bot dodges rings, slams,
    boulders, clubs, dives, static and shots; hero with 10 000 HP; time-to-kill in game seconds / HP lost;
    `~` = not finished in 150 s, extrapolated; best = lowest time + HP/10):**

    | kind | sword | bow | fire | ice | whirlwind | best |
    |---|---|---|---|---|---|---|
    | slime | 2.5 / 8 | 5.5 / 0 | 3.5 / 0 | 10.0 / 0 | 7.6 / 0 | sword |
    | goblin | 3.2 / 0 | 5.4 / 0 | 5.8 / 0 | 17.5 / 0 | 7.3 / 0 | sword |
    | archer | 13.6 / 9 | 12.1 / 0 | 7.1 / 0 | 16.4 / 0 | 10.8 / 9 | fire |
    | imp | 13.9 / 31 | 5.7 / 0 | 26.2 / 14 | 11.5 / 0 | 8.2 / 0 | bow |
    | bat | 22.2 / 0 | 2.5 / 0 | 3.3 / 0 | 7.4 / 0 | 4.3 / 0 | bow |
    | wisp | 11.8 / 0 | 11.8 / 7 | 6.6 / 7 | 13.2 / 7 | 3.7 / 0 | whirlwind |
    | golem | 40.0 / 66 | 90.4 / 148 | ~167 / 159 | 132 / 94 | ~180 / 8 | sword |

    `?reel=balance` passes: each family is the best choice somewhere (sword 3 of 7, bow 2, staff 2). Ice is never the fastest; its value is
    the slow, freeze and safety, which this score does not count. Against the golem the staff is still slow:
    staff-only is about 3 minutes.
- **Power (stacks 0–3, lost on death):**
  - sword: each swing also launches N wind slashes (N = stack), reach ~5 u (more than melee, less than the bow),
    in a narrow fan;
  - bow: three arrows side by side in a row at once (*assumed:* stack 1 = 3 arrows; stacks 2–3 add +25 % damage each);
  - staff: three spells side by side in a row at once (same *assumed* rule).
- **Drops from monsters:** coin (frequent, ~85 %, 1 coin = 1 point), skill (sometimes, ~14 %, with a pity rule: at
  least one skill in every 7 kills), power (sometimes, ~10 %), health potion (sometimes, ~12 %, more likely when the
  hero is under 50 % HP; heals 35). Pickups pop out and are collected by touch (coins magnet within 1.5 u).
- **Monsters** (blocky toys, tinted per kind):
  - ground: **slime** (hops, contact damage, splits once when big), **goblin** (rushes, short swing with a wind-up),
    **skeleton archer** (keeps distance, aims 0.6 s with a visible line, shoots arrows: cover blocks them),
    **imp caster** (slow fire orb with a long trail, kites);
  - flying: **bat** (erratic swoop, telegraphed dive), **wisp** (hovers, fires a 3-orb spread).
  - **Boss: stone golem** at the temple: **1150 HP** (round 2, B1: the bot fight was 33 s), bar at the top. Slam and
    throw **alternate**; the slam only targets a hero within 8 u (a farther hero always gets the throw). Slam:
    shrinking ring telegraph 1.2 s, shockwave ring (reach 10.5 u) to roll through; phase 2 (≤ 50 % HP) adds a second
    ring 0.55 s behind. Boulder throw: landing circle during the 0.9 s wind-up, blocked by pillars. Summons 3 bats at
    50 % HP and 2 more at 25 %. **Stone skin:** outside the punish windows it takes sword ×0.4, bow ×0.7, staff ×0.7;
    in the windows (slam recovery, the throw, the end of a roar) full damage. As built, spells also get a ×8 factor
    against the golem in both cases (staff ×5.6 outside, ×8 inside), so a hero holding only staff skills can win
    (fixer M's choice; the staff-only bot takes about 2 minutes).
  - **Boss room (user notes, both levels):** the boss is not in the world until the hero is 1 u inside the
    room (level 1: the plaza between a 169 and a 202; level 2: the walled courtyard); then it rises (intro 1.6 s, 0.8 s
    on a return) and every exit closes at once (level 1: stone slabs with glowing runes rise from the paving; level 2:
    an iron gate wound with bramble rises from a slot, two lamps on top), solid for movement and for every projectile
    both ways (also lobs over a gate). Boss and summons are held in the room. Boss dies → the gates sink, the goal opens.
    Hero dies → the gates open, the boss leaves keeping its damage (heals ≤ 15 %), summons vanish; it returns on
    re-entry. Boss bar only while it is present. Checks `bossBeforeEntry`, `bossOutsideRoom`, `shotsThroughBarrier`,
    `heroLeftRoomDuringFight` = 0 (`?reel=bossroom`, both maps).
  - Senses and turns: `creatures-ai.md` §3–4 (attack tokens: at most 2 melee and 2 ranged attacking at once).
- **Death and checkpoints:** HP 0 → short slow-mo, fade, respawn at the last checkpoint with full HP; coins kept,
  power stacks lost, killed monsters stay dead. Checkpoints are shrines that light up and heal when touched.
- **End:** passing the temple gate after the boss → result card (coins, time, deaths), best score in localStorage.

## 5. Content table and hand-off

| Item | Description | Owning skill | Technique / reference | Budget (light) |
|---|---|---|---|---|
| Render pipeline | Pixel budget target, texel snap, AO + lit mist, tilt-shift (play area sharp), bloom, quantise, sharp-bilinear + grain | `scenewright-procedural` + `scenewright-lighting` | `recipes/pixel-diorama-render.md`, `stylized-post.md` §10, §13 | ≤ 4 ms post |
| Layout, terrain, road | Spline road, corridor, chunked terrain slab with strata sides, stream, bridge | `scenewright-procedural` | `terrain.md`, `scene-assembly.md`, chunks as in `recipes/crumble-rebuild-board.md` | ≤ 120 draw calls total |
| Props, obstacles, traps | Rocks, crates, walls, pillars, fences, trees, tower, temple; traps | `scenewright-procedural` | geometry soup, merged per chunk | |
| Light, shadows, sky | Golden-hour sun + hemisphere, one shadow map following the camera, pool of 8 point lights (spells, lanterns) | `scenewright-lighting` | `rigs-night.md` §5, `shadows-soft.md` §8 rota | 1 × 2048 map |
| Materials | Texel-art layers, one world material with per-vertex layer/roughness/sway/emissive | `scenewright-materials` | `recipes/texel-art-textures.md`, `templates/texel-textures.js` | 1 array texture |
| Characters | Hero + 6 monster kinds + boss from instanced parts; weapons as parts; shatter on death | `scenewright-procedural` + `scenewright-animation` | `recipes/instanced-part-characters.md`, `game-feel.md` §2, §6 | ~8 calls per style |
| Effects | Swing trails, wind slashes, arrows, spell orbs, sparks, dust, coins, decals | `scenewright-procedural` | instanced quads, additive | |
| Camera | Ortho iso, follow + look-ahead, zoom to pointer | `scenewright-procedural` | `game-camera.md` §12 | |
| Gameplay | Loop, input, roll, skills FIFO, power, drops, AI, traps, checkpoints, boss, end | `scenewright-gameplay` | `game-core.js`, `feedback.md` §7–8, `creatures-ai.md` §3–4, `systems.md` §5, §7–8, `loop-input.md` §4, §6 | |
| HUD | Pixel font: HP bar, 3 skill slots (active highlighted, FIFO order shown), power pips, coins, progress strip, boss bar, tips | `scenewright-procedural` | `recipes/pixel-font-hud.md`, `templates/pixel-font.js` | |
| Audio | SFX + ambience + music loop | `scenewright-audio` | `references/synthesis.md`, `templates/sfx-governor.js` | |

### Module contract (for parallel builders)
- `js/main.js` boot, loop (`fixedStepper` 1/120 s for game logic, render per rAF), URL params, check API, HUD hookup.
- `js/render.js` renderer, targets, post chain, texel-snapped camera (`R`, `applyCamera`, `renderFrame`).
- `js/world.js` road spline, terrain chunks, props, obstacles (`world.obstacles`: circles/boxes for collision and
  projectile blocking), traps placement, checkpoints, encounter zones; `segmentBlocked(x0,z0,x1,z1,r)`.
- `js/look.js` world material, texel textures, colours.
- `js/actors.js` part kits, `PartBatch`, pose functions for hero and monsters, debris/shatter.
- `js/game.js` state, hero controller, skills/power/FIFO, projectiles, drops, damage, checkpoints, end.
- `js/monsters.js` monster defs, AI, spawning per encounter, boss.
- `js/traps.js` trap logic + visuals; `js/fx.js` particles, trails, decals, lights pool.
- `js/hud.js` pixel HUD (uses `js/lib/pixel-font.js`); `js/audio.js` synth + governor.
- Shared state lives in one exported `G` object from `js/state.js`; events through one bus (`game-core.js`
  `createBus`): `hit`, `kill`, `drop`, `pickup`, `skillGained`, `skillLost`, `hurt`, `roll`, `cast`, `checkpoint`,
  `trap`, `bossPhase`, `win`, `death`.

## 6. Acceptance criteria
- [ ] Reads as a pixel-art diorama at 1080p and on a phone: no shimmering edges while the camera follows; texel blocks
      even at every zoom.
- [ ] The play area is always sharp (tilt-shift only outside the corridor).
- [ ] FIFO slots: picking a 4th skill removes the oldest; HUD shows the order and the active slot.
- [ ] Sword > bow > staff in damage; staff > bow > sword wind slash > sword in range; staff cast 2 s; arrows drop after
      ~11 u and do no damage once grounded.
- [ ] Obstacles stop every projectile from both sides; ranged encounters always have cover nearby.
- [ ] Traps are telegraphed ≥ 0.5 s, avoidable by walking around and by rolling.
- [ ] Power: sword wind slashes = stack count; bow and staff fire three in a row.
- [ ] A full run takes 3–4 minutes for a decent player; respawn at checkpoints works; the boss can be beaten.
- Acceptance checks (`__check().gameplay`):
  - [ ] `slots.length ≤ 3`, FIFO order verified by a reel (`?reel=fifo`)
  - [ ] `projectilesThroughObstacles = 0` over `?reel=cover`
  - [ ] `monstersInsideObstacles = 0`, `heroOutsideCorridor = 0`
  - [ ] `trapHitsWhileRolling = 0` over `?reel=traps` and every walk run
  - Reels (`?manual=1&reel=<name>`, `__check().gameplay.reel`): `walk` (bot, gate → goal, any `&seed=`; it steps
    round skill pickups that would push the sword out, and out of trap zones while fighting), `walk&cp=3&forceSkills=fire,ice,wind`
    (staff-only boss fight: kites at 9–12 u, casts between the golem's attacks, walks out of boulder landings and bat
    dives, rolls rings early), `fifo`, `skills`, `cover`, `traps`, `boss&cp=3` (sword), `skillshow&sk=<id>`,
    `trapshow&trap=<kind>`, `hurtshow` (capture reels).
  - [ ] `screenLockedObjects = 0` (`scripts/screen-lock.mjs`)
  - [ ] `checkpointInView`, `bossArenaInView`, `goalInView` true at their views
- [ ] No page errors in a long run of 120 s (`?reel=auto` lets a bot walk and fight)
- [ ] ≥ 50 fps on the laptop during the boss (user measures with `?hud=1`)
- [ ] Clay render (`?clay=1`) shows grounded shadows, no leaks

## 6a. Praised (kept across rounds)
- (none yet)

## 6b. Standing decisions and vetoes
- Pixel diorama 2.5D, manual review rounds.
- Action anime motion; WASD + mouse aim; characters from instanced block parts; 3–4 minute level with checkpoints and a
  boss at the goal.
- Roll to dodge besides taking cover; traps on the road that must be avoided by stepping around or rolling
 .
- Skills: max 3, FIFO; start with the sword; sword strongest/short, bow medium with falling arrows, staff weakest/longest
  with a 2 s cast (fire, ice, whirlwind); drops: coin (frequent, 1 point), skill, power (max 3 stacks), potion
 .
- Assets: none; everything drawn in code. Do not recreate the studied case study's game, place or look.
- Round 2: balance the three skill families so the player does not rely on one; staff cast shorter than
  2 s; skills are taken with a button (F), not by touch; keys 1–3 fire that slot toward the hero's facing while the
  mouse fires the active slot toward the cursor; power goes to level 4, where attacks radiate around the hero.

## 7. Round log

| Round | Changes (built / assumptions) | Measured (target, value, status) | User feedback | Next |
|---|---|---|---|---|
| 1 | Built the whole game (road, 4 sections, 6 monster kinds + golem, 4 trap kinds, FIFO skills, power, drops, HUD, audio). Critics: look 4/10, motion 5/10, readability 6/10. Fix pass (`director-workspace/demo13/r1-defects.md`): **W** stream (teal, Fresnel sky, banks, falls), strata cliff, grass −15 % sat + 3 macro tones, cobble variation, ruined tower, tree/fence variants, no tilt-shift on the play area, brighter court, texel 3 px + zoom 1.25 + pitch 38°, character outline + x-ray; **M** 3× projectiles with trails/impact rings, hit flash/squash/knock-back, golem slam weight + 1150 HP stone skin, roll turn + tuck, cast wind-up, sword crescent, run cycle, hurt pose, block sparks; **G** pickups by kind, vent lane paint, log sweep fan, boulder streaks, throw landing circles, stacked damage numbers, power pips, oldest tag, result/death plates, ◀Q E▶, HUD on the game clock. Integration: traps ignore the whole roll (invariant bug), walk bot keeps the sword / leaves trap zones in fights / staff tactics, cast bar beside the slots. | `trapHitsWhileRolling` 0 in every reel (was 7 at seed 7); walk bot passes seeds 1–5 and 7; staff-only boss (`forceSkills`) passes 5/6 seeds, boss time 116–150 s; measure day: only palette WARNs (paletteDE 12.5–16.8, as in round 1); long run 120 s game clock + 120 s real clock: 0 page errors, draw calls 33–77, ≤ 228k triangles, 16 programs, internal 640×360 at 1080p (texel 3) | | Round-2 critics on `director-workspace/demo13/r2-verify/` |

Round 1 critics after the fix pass (fresh critics, per defect code): look 4 → 6/10 (W9 gone, the other 11 better),
motion 5 → 6/10 (M3 gone; M7 run cycle and M9 reaction to blocked shots still open), gameplay readability 6 → 7/10
(G1, G2, G9, G10, G11 gone; G5 not seen in the still set, G8 hazard tips arrive late). Blind A/B round 1 vs after the
fix pass: the new version wins 7 of 7 views. Open for round 2 unless the user overrides: live vs warned vent lanes
look alike, flat yellow lane paint, cliff texel density coarser than the rest, fire and ice orbs look alike, sword
hit-stop hard to see, unshadowed bright strip at the right edge of the boss and goal views (shadow-map edge),
banners across the hero, skill plate clipped at 390 px.

Round 2 (user notes: balance, F to take skills, keys 1–3 fire toward the facing, power level 4 rings) plus
the open items: built by four fixers, a second balance pass (sword combo with recovery, melee-risk traits on imp,
wisp, bat and archer, staff 0.6/0.45 s casts, power 4 = level-3 attack + ring) and a 2b pass after the verification.
`balance` reel: sword best against 3 of 7 kinds, bow 2, staff 2 (ice never fastest: its slow/freeze is not scored).
Bow-vs-golem bug found (a push out of an obstacle read as speed, hero ran off the map). Golem keeps its damage when the
hero dies (heals ≤ 15 %). Reels: boss 68.5 s / 1 death; walk default and seeds 1–5, 7 all under 300 s; staff-only
143 s. Critics after round 2: look 6, motion 6, readability 7; the first round-2 look lost a blind A/B to round 1
(hazy, desaturated: valley haze, grass desaturation, gate fill); after 2b the new look wins 5 of 6 views (bridge still
loses: pale patches on the cliff top and by the bridge).

---

# Level 2 — Moonlit garden (user)

## L2.1 Purpose and scope
- The demo ends at level 2. Level 2 reuses level 1's monsters, skills and boss (recoloured); its point is **building
  a map from reference images**. Review loop: manual.
- **Step 1 (this round): an object sandbox** — a small test area (`?map=sandbox2`) holding every object observed in
  the references, grouped so each one can be checked up close and at play zoom, under the level-2 night light. No
  monsters, no traps; the hero walks around it with the normal controls.
- References: two screenshots of a published game, kept local only in `director-workspace/demo13/l2/refs/` (never
  committed). They are used to understand objects, structure and mood, **not** copied: no character, UI, logo, title,
  level layout or exact silhouettes from that game; our own pixel-diorama style and palette.

## L2.2 Features observed in the references (habit 3)
- **Mood and light:** night, cool blue-teal ambient and moonlight, small warm points (lanterns, windows, a chest
  lamp); fog over water; strong miniature blur at the frame edges; pixel texture everywhere; values mostly dark, with
  white flowers and warm lamps as the brightest accents.
- **Meadow ground:** blue-teal grass/moss with darker mottling; scattered bright green sprouts (clover-like, 2–3
  leaves) in loose drifts; dark earthy rims with tiny pink, purple and orange specks (wild flowers); pale blue flat
  stepping stones.
- **White plume flowers:** tall feathery spikes (astilbe / plume-grass like), dense clumps forming **curved bands**
  that frame clearings; cream-white heads on thin green stems; slight variation in height.
- **Golden grass clumps:** yellow-green tufts (wheat / foxtail like), denser, lower than the plumes.
- **Spiral trees:** round flat crowns showing a **concentric spiral** (like a rolled leaf or a lollipop swirl), dark
  green with lighter ridges; some as ground bushes in clusters, some on a curved trunk; plus **tiered cone pines**
  (stacked teal-green cones).
- **Garden island:** a raised square platform of stone blocks rising from dark water; front stairs; low stone walls
  topped by a dark iron fence with a gate; stone pillars with lamp tops at the gate; a stone-paved central path;
  raised beds with lavender (purple spikes), white lilies, tall grass, a red-capped white-spotted mushroom, a small
  chest; stone lamp posts.
- **Cottage:** stone walls, a terracotta roof of curved tiles in rows, an arched door (purple), a small window glowing
  warm, a hanging blue banner with a crescent emblem, lanterns beside the door.
- **Big tree:** trunk with several stacked blob crowns (lighter on top), beside the cottage.
- **Water edge:** dark still water, reeds and tall grass in clumps lit faintly, mist on the surface, thin poles in the
  far fog; a **huge low full moon** over the water, dithered pixel disc with soft craters, reflected in the water.

## L2.3 Content table (step 1)
| Item | Owner | Notes |
|---|---|---|
| Night light preset (moon key, blue fill, warm point lights, fog) | `scenewright-lighting` | `rigs-night.md` §5 stylized night |
| Ground: night moss, sprouts, speck flowers, stepping stones | `scenewright-procedural` + `scenewright-materials` | texel layers |
| Plume flower clumps, golden grass, lavender, lilies, reeds | `scenewright-procedural` (`vegetation.md`) | instanced, sway |
| Spiral trees (bush and trunk forms), cone pines, big layered tree | `scenewright-procedural` | spiral crown in geometry/texture |
| Garden platform: stone blocks, stairs, wall, iron fence, gate, lamp pillars, paved path, beds | `scenewright-procedural` (`scene-assembly.md`) | |
| Cottage: stone wall, curved tile roof, arched door, glowing window, banner, lanterns | `scenewright-procedural` (`recipes/asian-curved-roof.md` for tile ideas only) | |
| Props: mushroom, chest with lamp, lamp posts | `scenewright-procedural` | |
| Water, mist, giant moon with reflection | `scenewright-procedural` + `scenewright-lighting` | moon as dithered pixel disc |

## L2.4 Level 2 map — decisions and loop (user)
- **User decisions:** remove the spiral trees and spiral bushes entirely; build the level-2 map from the remaining
  objects (meadow moss and sprouts, plume bands, golden grass, lavender, lilies, reeds, cone pines, the big layered
  tree, stepping stones, the garden island with cottage, fences, lamps, mushrooms, chests, dark water, mist, the moon).
  **Harder than level 1:** at every trap the verges (dense bushes, hedges, rocks, walls, water) hug the road so the hero
  cannot walk around the trap; traps must be passed by timing or rolling. The rest (layout, monsters, boss) is mine to
  design, including new or customised monsters/boss when cheap.
- **Review loop: autopilot**, cap 4 rounds, about 240 min, no checkpoint (user). State in `LOOP.json` (kept in the local workspace).
- **Design (director):** "Moonlit Garden" at night. A ferry landing (start, checkpoint 0) → moss meadow framed by
  curved plume bands → a reed-lined causeway along the pond with the low moon and its reflection (checkpoint 1) →
  "Hedge Walk": a narrow lane between dense hedges/rock walls with the traps (spikes, vents in stone walls, a swinging
  log, boulders on a slope down to the water) → lavender terraces with lamps (checkpoint 2) → the garden island:
  stairs, gate, courtyard before the cottage = boss arena → the cottage door = goal (result card for the whole run).
  Level 1's goal leads into level 2 (short transition card "Moonlit Garden"); `?map=level2` starts there directly.
- **Monsters:** level-1 kinds reused with a night tint; wisps and bats more common at night; slimes glow faintly.
  **Boss:** the golem recoloured as a "Moss Warden" (moss, bark, lantern-eyes) with the same moves; optional cheap
  variation: its boulder throw becomes a thrown thorn pod that leaves a short-lived bramble patch (a trap-like hazard).
- **Look target:** the two local references for mood and objects (never copied) + written: deep blue-green night,
  warm lamp pools, cream plume bands as the brightest accents, garden beds overflowing with green, warm-beige dithered
  moon with a fading reflection and mist strips, near-black still water, stronger miniature blur at the frame edges but
  never on the play area; pixel diorama pipeline as level 1.
- **Acceptance checks (level 2, `__check().gameplay`/`info`):** `spiralObjects = 0`; `trapBypassable = 0` (flood fill
  over walkable cells around every trap finds no path from before to after the trap that avoids the trap's cells);
  `heroOutsideCorridor = 0`; `monstersInsideObstacles = 0`; `projectilesThroughObstacles = 0`;
  `trapHitsWhileRolling = 0`; `plantsOnRoad = 0`; `lampsOffPaths = 0` (lamps only on paths, garden and landing);
  `floatingProps = 0`; `screenLockedObjects = 0`; `checkpointInView`, `bossArenaInView`, `goalInView`, `moonInView`
  true at their views; `?map=level2&reel=walk` passes for seeds default, 1, 2 with ≤ 3 deaths; `?reel=campaign`
  (level 1 → level 2) reaches the end; level-1 `?reel=walk` still passes; ≤ 120 draw calls and ≤ 400k triangles in a
  busy level-2 frame; no page errors over a 120 s run.

### Module contract (level 2, parallel builders)
- **A — layout** owns `js/l2/l2-level.js` (new) and `js/l2/l2-sandbox.js`: road spline, corridor and tight verges at
  traps, obstacle placement (via `attachObstacles`), dressing placement (calls B's builders), `encounters`,
  `trapSlots`, `checkpoints`, `arena`, `goal`, `lights`, `views` (landing, meadow, pond, hedge, terraces, garden, boss,
  goal, overview), and the checks `trapBypassable`, `plantsOnRoad`, `lampsOffPaths`, `floatingProps`,
  `spiralObjects`. Exports `buildLevel2()` returning the same world API as level 1.
- **B — look** owns `js/l2/l2-light.js`, `l2-plants.js`, `l2-trees.js`, `l2-garden.js`, `l2-water.js`, `l2-ground.js`,
  `l2-texels.js`, `l2-common.js`: removes the spiral pieces, improves every object toward the look target; never
  changes an existing builder signature (adds only), so A's calls keep working.
- **C — game and flow** owns `js/main.js` (map selection, level transition L1 → L2, check wiring), `js/monsters.js`
  and `js/kits-monsters.js` (night tints, Moss Warden recolour/variant), `js/screens.js` (level card, final result),
  `js/reels-l2.js` (new: level-2 walk, campaign) and minimal hooks in `js/reels.js`, `js/traps.js` (only if a trap
  needs a parameter per map).
- Ports for captures: A 7031, B 7032, C 7033. Requests between builders go in their reports; the lead relays them.

### L2 autopilot log (4 rounds, cap reached)
| Round | Built | Gates | Critics (look / traps) | Blind judge vs previous |
|---|---|---|---|---|
| 1 | layout A, look B, game C from the sandbox | all pass | 4 / 5 | — |
| 2 | walled boulder lane, quay, moon as reflection, near-black water, lamp pools, pod/bramble, tip flush | campaign bot stall, tris 407k | 5 / 6 | 8/8 better |
| 3 | moon broken bars, water life, plumes, forest beside the lane, x-ray, stall breaker | draw calls 125 (1 frame) | 5 / 6 | 8/8 better |
| 4 | vent jets wall to wall + gutter control in `trapBypassable`, no screen-door dither (56 levels in L2), puddles, vent grate slits | tris 404k at the combo spike row, campaign 1/16 bot stall | — | 7/8 better |
Delivered: round 4 (`loop.mjs` names round 1 "best" only because it is the last round with no failing gate; the
blind judge preferred every later round). Snapshots: director-workspace/demo13/l2/snap/round0–4.tgz.

## Round after the loop — user notes, both levels
- **Boss room:** the boss appears only when the hero enters the boss room; at that moment the room's exits close (a
  barrier that blocks movement and every projectile) and open again only when the boss dies. The boss never leaves the
  room. *Why (user):* the boss walked out before the hero reached the room, and a hero standing outside could wear the
  boss down with spells from behind the door. If the hero dies: the exits open, the boss is removed (keeping its
  damage, healing at most 15 %), and it appears again when the hero re-enters.
- **Staff effects on monsters only, never on bosses, none stacking:** fire burns for 2 s after the hit (one small
  damage tick per second, 2 ticks; a new hit only restarts the 2 s); ice slows the monster (a new hit only refreshes
  the duration, never slows further; the freeze-on-third-chill is removed); whirlwind pushes the monster back a little
  (no extra push while a push is still running). Bosses take the spell's direct damage only (weakness table still
  applies); the ice slow on the golem's wind-ups is removed.
