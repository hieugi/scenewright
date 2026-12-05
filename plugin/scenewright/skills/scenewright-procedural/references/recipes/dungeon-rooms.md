# Dungeon rooms: rooms, spanning-tree corridors, boss and hoard by walking distance, caves from the same grid

Read this when: a game needs seeded dungeons (crypts, caves, vaults) with an entrance, a boss room far in, a treasure
room off the main path, and the same data format as the overworld so one renderer draws both.
Owner: scenewright-procedural. Template: `templates/dungeon.js` (tested). Related: `worldgen.md` §7 (the door is a site),
`raymarch-cell-props.md`, `autotile-2d.md` (2D drawing), `wfc.md` (when rooms must be built of fitted pieces).

## When to use
Any room-and-corridor level from a seed. Not for open caverns with no rooms (use a noise field) or for levels made of
fitted tiles (WFC).

## Principle and why
- **Rejection-sampled rooms:** up to 400 tries for 9 rooms, sizes 3–6 tiles on a 30 × 30 grid; reject a candidate
  that, grown by a 1-tile **margin**, touches an accepted room. *Why:* the margin keeps a wall between rooms, so rooms
  only connect where a corridor is carved.
- **Prim's tree over Manhattan centre distance**, each edge carved as an **L** (two straight runs, corner side by
  coin flip). *Why:* a spanning tree guarantees every room is reachable; Manhattan distance matches L corridors, so
  the tree picks short corridors.
- **Extra loops:** 2 more random pairs, carved only if their distance is < 14. *Why:* a pure tree forces backtracking
  through every dead end; near-only loops add circuits without corridors across the whole map.
- **Entrance = southmost room** (largest bottom edge), where the overworld door leads.
- **BFS step map** from the entrance centre over open tiles. **Boss** = max of `steps + 0.4·area` (far and big);
  **hoard** = max of `steps + (links ≤ 1 ? 20 : 0)` among the rest (far, preferably a dead end). *Why:* walking
  distance, not straight distance, is what the player feels; the area term keeps the boss out of a closet; the
  dead-end bonus rewards exploring a side branch.
- **Pools** (2 × 2 water) only in plain halls ≥ 5 × 4, inside the room ring and never on the centre tile, where
  markers (waystone, chest) go. A room ring with a 2 × 2 hole stays connected.
- **Caves from the same grid:** look up the tile through a **domain warp** (wobble ≈ 0.4 tile). Straight walls become
  ragged cave walls with no second generator.
- **Same chunk format as the overworld:** height (floor 2, wall 6.2, pool −0.55), colour, material masks, prop cells
  (torches on walls, pillars at boss-room corners, decor by hash). *Why:* one renderer, one collision code.

## Minimal code
```js
import { generateDungeon, ROCK, POOL } from './dungeon.js';
const d = generateDungeon(seed, 30, 30, { pools: theme === 'cave' ? 2 : 0 });
const TILE = 4, wobble = theme === 'cave' ? 1.7 : 0;
function height(x, z) {                                   // world metres, same contract as the overworld
  const t = d.tileAtWorld(x, z, TILE, wobble);
  return t === ROCK ? 6.2 + 0.35 * noise2(x * 0.3, z * 0.3, seed) : t === POOL ? -0.55 : 2;
}
const room = (k) => d.rooms[d[k]];                         // d.entrance, d.boss, d.hoard are indices
spawnPlayer(room('entrance').cx, room('entrance').cz);
placeBoss(room('boss')); placeChest(room('hoard'));
// a key that opens the hoard can depend on d.seed: `d${seed}:hoard` in the save
```

## Knobs
Grid 24–40; rooms 6–12; sizes 3–6 (crypt) or 4–8 (cave); margin 1–2; loops 0–3 with max distance ~half the grid;
boss area weight 0.2–0.6; dead-end bonus 10–30; wobble 0 (crypt) to 0.45 tile (cave); torch chance per wall tile.

## Cost
Low: a 30 × 30 dungeon generates in well under 1 ms; Prim is O(rooms³) here, fine below ~50 rooms (use a heap above).

## Pitfalls
- Wobble above ~0.45 tile pinches a 1-tile corridor shut: test reachability **through the warped lookup**.
- BFS before pools are placed, or treat pools as open, else a pool across a corridor turns the boss unreachable.
- Corridors cut through other rooms: count links only on the pair carved, or dead-end detection lies.
- Fewer rooms than 3 (tiny grid, big rooms): entrance, boss and hoard must be allowed to be -1; handle it.
- Picking the boss by straight distance puts it behind a wall next to the entrance on long winding maps.
- `Math.random` in generation makes saves and "same seed" bug reports useless: one seeded RNG for the layout.

## How to verify
For 40+ seeds: rooms never overlap and keep the margin; flood fill from the entrance reaches every room centre and
every open tile; tree edges = rooms − 1; boss and hoard hold the maximum score; pools never on a centre; the warped
cave lookup keeps every room centre open (`tests/dungeon.test.mjs`). Then walk one dungeon of each theme on screen.
