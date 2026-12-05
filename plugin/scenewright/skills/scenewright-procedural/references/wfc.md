# Wave function collapse for endless tile worlds

Read this when: the world is built from discrete tiles (villages, roads, rivers, dungeon rooms, a paper diorama, a city
block grid) and must go on forever, or local "this fits next to that" rules matter more than smooth noise fields.

The method and numbers come from **papertrails** (an endless paper world, MIT, by Shikhar; `src/world/wfc.js`). The
template `templates/wfc.js` is adapted from it and tested (`tests/wfc.test.mjs`).

Contents
1. When WFC, when noise
2. Chunks and seams decided before solving
3. Plan the long structures first, then collapse
4. The solver: domains, entropy, propagation, backtracking, attempts ladder
5. Authoring the tile set
6. Soft rules: biome weights, clumping, composition
7. Verification
8. Streaming and cost
9. Using the template

---

## 1. When WFC, when noise

- **Noise fields** (`geometry.md`, `vegetation.md`) suit continuous things: terrain height, forest density, colour; a
  whole endless overworld built only from stateless fields (biomes, roads, sites) is `worldgen.md`.
- **WFC** suits discrete pieces whose **edges must match**: a road tile must meet a road, a river must not stop at a
  wall, a house door faces a lane. Use both: noise sets the weights (where forests are likely), WFC places the tiles.
- WFC alone does **not** give global structure. Pure WFC roads dead-end, rivers form small loops, and a chunk can
  contradict its neighbour. §2–3 fix this; skipping them is the usual failure.

## 2. Chunks and seams decided before solving

Cut the infinite grid into fixed chunks (8 × 8 cells in papertrails). A chunk depends only on `(seed, cx, cz)`: the
world is the same whatever order the player visits it in, and an evicted chunk regenerates identically.

The sockets on chunk **borders** are decided by **stateless hash fields before any collapse**, so two chunks agree on
their shared border without ever talking to each other:
- **Rivers (channels that flow through):** give every chunk **corner** a 0/1 label from a warped stripe field
  (`floor((x·sin φ + z·cos φ + warp(x, z)) / spacing) & 1`). A border carries a river when its two corners differ.
  *Why:* around any chunk the label must return to its start, so it changes an even number of times: every chunk has
  0, 2 or 4 river crossings, and a river can never dead-end at a seam. The stripes make rivers that meander across many
  chunks; spacing ~2.7 chunks and a seeded tilt (≤ 0.75 rad) gave endless, varied rivers.
- **Roads (networks):** every chunk **owns one edge**, to its north or east neighbour, chosen by hash. *Why:* every
  chunk is then joined to the network, and the edges form one connected tree over the plane. About **18 %** extra
  edges add loops and junctions so the map is not a pure tree.
- **Crossing position** along a border: a hash in `[1, N-2]` (never a corner cell). When a road and a river cross the
  same border, move the road 2 cells away, so the two never meet in the border cell.
- Any **hand-laid start area** is forced through the same fields (labels and owned edges fixed around the origin), not
  painted over the result.

## 3. Plan the long structures first, then collapse

Inside the chunk, route each channel **before** the WFC runs:
1. **Rivers:** pair the crossings in border order (with 4 crossings, try the other pairing on the next attempt) and
   connect each pair with a shortest path over noisy cell costs plus a turn cost (papertrails: noise 3.0, turn 0.9,
   straight runs ≤ 4 cells). Rivers avoid every road crossing cell.
2. **Roads:** start at one crossing, join each other crossing to the nearest road cell already laid (T-junctions and
   crossroads appear naturally). A chunk with a single crossing leads the road to an interior dead end (a village, a
   signpost). A road may enter a river cell **only straight across it** (a bridge) and must leave it on the same line.
3. The routed sides become **fixed sockets**; everything else is left to the WFC.

*Why:* connectivity is a global property that local tile rules cannot see. Planning it as paths keeps the guarantee and
leaves WFC to do what it is good at: varied local detail that always fits.

## 4. The solver: domains, entropy, propagation, backtracking, attempts ladder

- **Domains as bitmasks:** each cell holds the set of options still possible (a few 32-bit words). Per (side, socket)
  precompute the mask of options with that socket on that side; propagation is then a handful of AND/OR operations.
- **Observe:** collapse the undecided cell with the **lowest Shannon entropy** `log Σw − Σ(w log w)/Σw`, plus noise of
  1e-4 to break ties deterministically. Pick an option by weight.
- **Propagate** to a fixpoint: for each changed cell, the sockets it can still show on each side restrict the
  neighbour's domain. An empty domain is a contradiction.
- **Backtrack:** before each pick, push a snapshot of all domains; on contradiction pop it, **ban** the pick, propagate
  again. Budget: 48 backtracks per attempt.
- **Attempts ladder:** a blown budget restarts the chunk with a **new plan** (new cost noise, other river pairing):
  up to 10 attempts; the **last 3 drop the soft weights** (strict) so the hard rules alone decide. After that a
  **guaranteed fill** (crossings terminated in place, fill tile elsewhere) keeps the seams valid. In papertrails the
  fallback was never observed in its checks; keep it anyway, so `chunkAt()` can never throw or return a broken border.
- Everything comes from the seeded hash: **no `Math.random`, no clock** in generation code.

## 5. Authoring the tile set

- Each tile: four edge sockets (n, e, s, w), a weight, rotation allowed or not. Expand rotations and **keep each
  distinct socket signature once**, splitting the tile weight over its distinct rotations, so a symmetric tile (a
  crossroads, a meadow) is not four times as likely.
- **Coverage checklist:** every socket mask the planner can produce needs a tile, or that plan always fails. For a
  path channel: straight, bend, T, cross, dead end; for a river crossed by roads: a bridge (river straight + road
  straight across). For free interior sockets (lanes), give them ends (a house) so every lane can close.
- Mark channel tiles as **connectors: never banned** by weight fields (a biome may ban bridges' looks, not bridges).
  *Why:* a weight field that zeroes the only tile fitting a routed mask makes the chunk unsolvable.
- One **fill tile** with the border socket on all sides (meadow) for the guaranteed fill.
- Borders where no channel crosses carry one socket (grass), so interior-only features (lanes) never reach a seam.
- **Keep-clear filters apply to random scatter only**, never to the content a tile exists to hold (the house of a house
  tile, the bridge of a bridge tile). *Why:* in demo 09 a "keep paths clear" pass silently removed the houses that sat
  next to their lane; nothing errored, the village tiles just came out empty.

## 6. Soft rules: biome weights, clumping, composition

Multiply each option's weight per cell (all from stateless fields, so seams stay invisible):
- **Biome fields:** low-frequency value noise per feature (forest ~10 cells, hills ~12), each tile weighted by its
  biome affinity (`scenewright-procedural` `reveals-blending.md` §12 blends the look between biomes).
- **Structure:** distance to the road (houses near it), river banks, low tiles on the camera side of a road.
- **Clumping from collapsed neighbours:** forests and hills attract their own kind (×1 + 0.8 per neighbour) but are
  damped past 4 (so masses do not fill the chunk); village tiles line up along the road, at most 3 in a row.
- **Composition rules that read well** (papertrails' composition pass): a landmark is **one of a kind per chunk**,
  never touching another landmark, ≥ 3 cells from the next, and stands in a **clearing** (trees beside it ×0.03, open
  tiles ×(1 + 1.6 per landmark neighbour)); a one-layout tile (hills, dunes) is damped when it would repeat side by side
  so it never wallpapers; never a solid 2 × 2 block of one scenic tile.
- If every soft factor hits zero, fall back to the plain domain rather than failing.
- **Biome weights must be strong to show.** In demo 09 round 4 a pine wood weighted ×2.8 still read as farmland; ×4 for
  forest tiles and ×0.35 for meadows inside it made it read as a wood. Check by eye per biome, not by the weights.

## 7. Verification

The template's tests are the minimum for any tile world (`tests/wfc.test.mjs`):
- **Determinism:** same seed → same tiles in any visiting order; an evicted chunk regenerates identically.
- **Adjacency inside every chunk and across every seam** (`checkSeams`).
- **Rivers:** even crossings per chunk, no river cell with 1 or 3 river sides.
- **Roads:** all road cells of an area belong to one network.
- **Recovery:** the fault hook (`_fault`: treat a share of picks as contradictions) proves backtracking and the
  guaranteed fill keep everything valid.
- Read `world.stats` (attempts, backtracks, restarts, plan failures, fallback chunks): fallback above 0 in normal play
  means the tile set misses a mask (§5).
- For the look, capture a top-down map of 4 × 4 chunks and hand it to the critic: seams, repeated stamps, empty or
  overfull chunks show at once.

## 8. Streaming and cost

- Cost: 64 chunks of 8 × 8 with 14 tile types solve in ~50 ms on the GPU-less dev machine (~1 ms per chunk); papertrails
  solves up to 96 options with three 32-bit words per domain.
- Generate a **ring of chunks ahead** of the player and spread the work: at most a few chunks per frame (papertrails:
  at most 4 tile spawns and 6 rises per frame). Cache solved chunks (LRU, ~2048 chunks = 131 k cells) and evict the
  oldest; they regenerate identically.
- Far from the origin, re-centre the scene (floating origin, snap the shift to the chunk grid) so float precision holds.
- Never pop a chunk into view: rise or fade it in from a flat printed twin (`reveals-blending.md` §11).

## 9. Using the template

```js
import { makeTileset, createWorld, checkSeams } from './wfc.js';
const tileset = makeTileset([
  { id: 'meadow', sockets: ['g', 'g', 'g', 'g'], weight: 3 },
  { id: 'river', sockets: ['r', 'g', 'r', 'g'], connector: true },
  { id: 'road_t', sockets: ['d', 'd', 'd', 'g'], connector: true },
  { id: 'bridge', sockets: ['r', 'd', 'r', 'd'], connector: true },
  // ... bends, ends, crossroads, lanes and houses: see tests/wfc.test.mjs for a complete small set
]);
const world = createWorld({
  seed: 7, tileset, size: 8, edgeSocket: 'g', freeSockets: ['g', 'l'], fillTile: 'meadow',
  channels: [{ socket: 'r', kind: 'pairs', spacing: 2.7 }, { socket: 'd', kind: 'tree', extra: 0.18 }],
  weight: (wx, wz, option) => biomeWeight(wx, wz, option.id),   // optional
  affinity: { forest: { forest: 2.5 } },                         // optional
});
const { id, rot } = world.tileAt(12, -3);   // generates the chunk on demand
```

List `pairs` channels before `tree` channels (roads route around rivers already laid). `validate(chunk)` adds rules of
your own (one signpost per chunk, lanes joined to the road); returning false moves to the next attempt.
