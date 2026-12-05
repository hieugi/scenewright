# Changelog — demo 13, Sunset Pass

Newest first. Level 1 ran as manual rounds; level 2's object sandbox was a manual step and its map ran as a closed
autopilot loop (4 rounds). Skill updates from this demo shipped in scenewright v0.38.0.

## Both levels — sealed boss rooms, staff effects (scenewright v0.38.0)

- **User:** the boss should appear only when the hero enters its room, and the exits should close at once, so the
  boss cannot walk out early and the hero cannot wear it down with spells from outside. Staff spells also need effects
  on monsters only, never on bosses, none stacking: fire burns for 2 s (a small tick each second), ice slows, whirlwind
  pushes back a little.
- **Changes:** `js/bossroom.js`: the boss spawns once the hero is 1 u inside the room; level 1 seals with rising stone
  slabs with amber runes, level 2 with an iron gate wound with bramble; barriers block movement and every projectile
  both ways (lobs too); boss and summons leashed; barriers sink when the boss dies; on the hero's death they open and
  the boss leaves with its damage, to return on re-entry; boss bar only while present; "The way out is sealed" tip.
  Fire 2 ticks of 3 over 2 s (restarts, never doubles), ice 45 % slow (refreshes), whirlwind one 1.25 u push (none
  while one runs); freeze and the golem's wind-up slow removed. New checks `bossBeforeEntry`, `bossOutsideRoom`,
  `shotsThroughBarrier`, `heroLeftRoomDuringFight`, `statusStacked`, `bossStatusApplied` (all 0) and a `bossroom` reel
  per level (fire from outside first, enter, die once, return, win). Leftover banners ("2 bats swarm in!") are flushed
  when the boss dies.
- **Review:** reels pass on both levels; one level-2 walk batch on seed 1 had a median of 4 deaths (others 1–2): the
  sealed room is harder.
- **Skill updates (scenewright v0.38.0):** `scenewright-gameplay` `systems.md` §7 (seal the boss room; flush messages when a boss dies),
  `creatures-ai.md` §3 (status effects refresh, never stack, and spare bosses).

## Level 2, autopilot rounds 1–4 — Moonlit Garden (scenewright v0.37.0 → v0.38.0)

- **User:** remove the spiral trees and bushes; build level 2 from the other sandbox objects; make it harder than
  level 1: bushes and rocks hug the road at every trap so it cannot be walked around; free hand on layout, monsters and
  boss; run it as a closed loop, 4 rounds without a checkpoint.
- **Round 1:** three builders on disjoint files (layout, look, game flow). Ferry landing → meadow with plume bands →
  reed causeway along a pond with the moon → Hedge Walk with 8 traps → lavender terraces → garden island courtyard
  (boss) → cottage door. Level 1 → level 2 transition card; night tints; the Moss Warden (recoloured golem) throws
  thorn pods that grow into bramble patches. Checks `trapBypassable`, `plantsOnRoad`, `lampsOffPaths`,
  `floatingProps`, `spiralObjects`. Gates passed; critics: look vs references 4/10, traps and readability 5/10. Main
  defects: hedge gaps at the boulder band (walk-around looked possible while `trapBypassable` read 0), the moon drawn
  as a disc on the pond ("a giant ball half-sunk in the water"), mid-teal water, no warm lamp pools, plumes like white
  frost, an unreadable thorn pod, tips and banners left over from level 1.
- **Round 2:** stone walls close the boulder band; `trapBypassable` rewritten and `vergeGaps` added; walled chutes with
  a real drop; vents set in stone walls; a stone quay with jetty and boats; the moon only as a reflection; near-black
  water with a shoreline; lamp pools; cream plumes at half the triangles; stronger edge blur (render.js got a band
  mask); a readable pod and bramble; queues flushed at the level card; three spike states; the hero framed above the
  skill bar. Blind judge: round 2 better in 8/8 views. Gates: a 1-in-4 campaign bot stall in level 1, triangles 407k.
- **Round 3:** the moon reflection broken into wavering fragments; lamp streaks and glints on the water; edge blur
  reduced; forest beside the lane instead of a black void; spillways for the boulders; worn roads with grass spill and
  puddles; petals on the plazas; hero x-ray silhouette through the boss; tips docked away from the hero and boss; a
  round log with bark; vent warning as a floor strip; shockwave damage 16 → 12 in level 2; a stall breaker for the
  bot. Judge: 8/8 better. Gate: 125 draw calls in one frame of 333.
- **Round 4:** a critic saw a dark gutter beside each fire vent that read as a way round; it was drawn only (the jet's
  hit zone spanned the lane), but the nozzles now sit inside the walls and `trapBypassable` gained a positive control
  (a 1.2 u gap opened along each verge must be caught: 16 of 16). The screen-door grid over dark water came from 28
  quantise levels with an ordered dither: level 2 uses 56 levels and noise dithers. Puddles instead of black discs;
  vent warning as glowing grate slits; boss and fx parts that do not cast shadows. Judge: 7/8 better. Gates: 28/30
  (triangles 404k at the combo spike row, a 1-in-16 campaign bot stall).
- **Review:** delivered round 4. `loop.mjs` named round 1 "best" because it was the last round without a failing gate,
  while the blind judge preferred every later round; that led to the marginal-gate rule below.
- **Skill updates (scenewright v0.38.0):** `scenewright-director` `verify.md` §8 (parse edited files as ES modules and boot every page
  variant; `node --check` missed a module error) and §10 (a reference seen through another camera: no sky from
  above, the moon becomes its reflection); `autopilot.md` §4 and `scripts/loop.mjs` (marginal gates: a near miss stays
  a fix item but does not disqualify a round the judge preferred; tested); `scenewright-gameplay` `systems.md` §3 (a positive
  control for every "can't happen" check), §5 (bots are not deterministic: median of 3 runs, a stall breaker), §7 (a
  boss keeps its damage when the hero respawns; flush message queues at a level transition); `feedback.md` §8
  (telegraphs as world objects with three states; tips yield to danger); `scenewright-procedural`
  `recipes/pixel-diorama-render.md` (texel 3 px at 1080p with zoom ~1.25, ~56 levels at night, no ordered dither in
  dark effects, haze washes the look out, no sky from above); `scenewright-lighting` `shadows.md` §8 (flat ground never casts:
  the shadow pass halved).
- **Not yet in the skills:** composite the hero x-ray after bloom so warm glows do not hide it; a typed "decal" kind
  for checks such as `plantsOnRoad` (petals lie on paving by design).

## Level 2, step 1 — object sandbox (manual, scenewright v0.37.0)

- **User:** read two reference screenshots of a night garden game and build the objects they show in one small test
  area before any map.
- **Changes:** `?map=sandbox2` with four groups under a new night preset: meadow (moss ground, clover drifts, plume
  bands, golden grass, stepping stones, a chest with a lamp), trees (spiral bushes, a spiral-crowned tree, cone pines,
  a big layered tree), the garden island (stone platform, stairs, iron fence and gate, lamp pillars, beds, a mushroom,
  the cottage with a curved-tile roof, arched door, lit window and a crescent banner), the water edge (reeds, mist,
  poles and a dithered moon with its reflection). 35 draw calls, ~290k triangles.
- **Review:** the user dropped the spiral trees and bushes ("weird") and kept the rest as material for the map.
- **Skill updates:** none from this step.

## Level 1, round 2 — balance, F to take, keys 1–3, power 4 (scenewright v0.37.0)

- **User:** the 2 s cast is too long; balance the three skill families so the player does not lean on one; taking a
  skill by touch disturbs a set the player wants to keep, so take it with a button; keys 1–3 should fire that slot
  toward the hero's facing, besides the mouse; add power level 4, where attacks radiate around the hero.
- **Changes:** casts 0.6 / 0.45 s; a weakness table per monster kind with weak / resist numbers; a weave bonus for
  switching skills; a sword combo with recovery; contact risks (an imp's burning skin, a wisp's static discharge, bats
  hovering out of sword reach, archers backing off); a `balance` reel (sword best against 3 of 7 kinds, bow 2, staff 2,
  was 6 / 1 / 0); F with a prompt naming the slot it replaces; keys 1–3 toward the facing with a soft aim assist and a
  facing marker; power 4 = the level-3 attack plus a ring; distinct fire, ice and whirlwind projectiles and impacts; a
  game bug found by the balance reel (a push out of an obstacle read as speed and flung the hero off the map). Plus
  the open items from round 1 (vent states, shadow edge, cliffs, run cycle, hit-stop, x-ray, tips).
- **Review:** after a first fix pass the blind judge preferred the round-1 frames in 4 of 7 views ("hazy, washed out":
  valley haze, desaturated grass, a strong gate fill light); a 2b pass removed them and won 5 of 6. The user then
  played it: "quite ok, enough for the demo".
- **Skill updates:** the balance-by-table lesson and the haze lesson shipped later in v0.38.0 (`creatures-ai.md` §3,
  `recipes/pixel-diorama-render.md`).

## Level 1, round 1 — first build (scenewright v0.37.0)

- **Brief:** pixel diorama 2.5D, action anime motion, WASD + mouse aim, characters from instanced block parts, a 3–4
  minute level with checkpoints and a boss, roll and cover, traps on the road, skills FIFO (max 3), drops.
- **Changes:** a foundation builder (pixel pipeline, world, hero, sword, camera, HUD) then three parallel builders
  (monsters and boss; skills, projectiles and traps; audio, HUD and screens), then one fix pass on 33 coded defects from
  four critics.
- **Review:** critics before → after the fix pass: look 4 → 6/10, motion 5 → 6/10, readability 6 → 7/10; blind judge
  7/7 for the fixed build. A bug found by the checks: a roll started at a vent's edge took the hit in its first 0.05 s,
  so against traps the whole roll now counts as i-frames.
- **Skill updates:** none at the time; the round's lessons (texel 3 px with zoom 1.25, the screen-door dither, positive
  controls) were folded in with level 2's in v0.38.0.
