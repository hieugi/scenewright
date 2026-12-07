# World generation for endless seeded overworlds

Read this when: a game or explorable scene needs an overworld that goes on forever from one seed: a safe start,
continents, mountains, rivers, lakes, roads, biomes with soft borders, props, towns and camps on the roads, hidden
finds, place names, and a difficulty that grows with distance from home.

The method and numbers come from a pencil action-RPG case study (a top-down world rendered by ray marching one prop
per cell). The template `templates/worldgen.js` holds the stateless pieces and is tested (`tests/worldgen.test.mjs`);
dungeons are in `recipes/dungeon-rooms.md`, the renderer in `recipes/raymarch-cell-props.md`.

Contents
1. Fields or WFC
2. Home and distance gates
3. Height: one function, separate fields
4. Roads on a lattice
5. Climate, biome scores, soft borders
6. Props: one per cell
7. Sites on road crossings
8. Finds, names, monsters
9. Chunks and stamping
10. Verification
11. Using the template

---

## 1. Fields or WFC

- **Fields** (this file): every quantity is a function `f(seed, x, z)`. No state, no neighbours, no solver: any point
  can be asked in any order, a chunk is a loop over its texels, and two chunks always agree on their border because
  both just sample the same function. Suits **continuous** worlds: height, moisture, biome blends, scattered props,
  sites at known spots.
- **WFC** (`wfc.md`): discrete tiles whose **edges must match** (road tiles meeting road tiles, house doors facing
  lanes). Costs a solver per chunk and needs seams decided up front.
- Use fields for the open world, WFC or `recipes/dungeon-rooms.md` for parts built of pieces (a village interior, a
  dungeon). WFC weights can read the same climate fields; a WFC village can be placed as a site (§7).
*Why:* fields stream for free and cannot contradict; WFC buys exact adjacency with a solver. Use it only when
adjacency is the point.

## 2. Home and distance gates

The world has a **home**: the origin, where the player starts and respawns. Every field that adds danger or
strangeness is multiplied by a **ring gate** `smoothstep(inner, outer, |xz|)` (`ring()` in the template):

| Field | Gate (m, case study) | Effect near home |
|---|---|---|
| Home land bump | `+0.75·exp(−r²/300²)`, floor 0.3 inside ~150 m | start is always an island |
| Mountains | 150 → 330 | rolling hills only |
| Rivers | 70 → 150 | no channel cuts the start |
| Lake basins | 170 → 300 | no holes in the start |
| Marsh flattening | 130 → 250 | dry ground |
| Climate fields | pulled to neutral within 110 → 250 | the plain biome |
| Strange biomes (`far`) | 150 → 330 | cannot score |
| Monster level, loot tier | grows with r | easy first steps |

*Why:* a seed can put the origin in a lake or on a cliff. Gating makes every seed start safe and turns distance into
the difficulty axis with no extra map. Stagger the gates (rivers, then marsh, mountains, lakes) so the first walk out
meets one new thing at a time.

## 3. Height: one function, separate fields

`height(x, z)` is built by stages, each from its **own seeded field**, so one can be tuned without moving the others:
1. **Continent:** fbm of a **domain-warped** position (warp 60 m at 0.003 /m, continent 0.0019 /m, 4 octaves, gain
   1.6, bias 0.2). Below zero is sea (`e·14`, clamped at −7); above, `7·(1 − e^{−3e})` saturates so plains stay low.
   *Why:* warp breaks the round blobs of plain fbm into bays and peninsulas.
2. **Hills:** fbm at 0.011 /m with amplitude 1–3.6, itself chosen by a slow noise; only on land.
3. **Mountains:** a **mask** field (smoothstep of a slow fbm) times the continent interior times the ring gate,
   squared, times ridged fbm × 38 m + 4. *Why:* ridged noise everywhere gives a wrinkled planet; masked, it gives
   ranges with foothills, and squaring the mask softens their edges.
4. **Rivers:** `|fbm|` at 0.0027 /m is near zero along winding lines. Carve where it is below a narrow band
   (0.008–0.04) **and the ground is below 5–10 m**, lerping the height to a bed at −0.55. *Why:* the zero set of
   noise is a connected network of lines; the height limit stops rivers climbing mountains (they end in highland
   instead of cutting a canyon over a peak).
5. **Lake basins:** a separate field above a threshold, lerped toward −2.4, multiplied by `1 − mountainMask`.
6. **Marsh:** where the moisture field is high and the ground low, lerp the height to 0.32 m plus a little noise.
   *Why:* marsh is "flat and just above water": flattening is what makes it read as marsh before any colour.

A site (§7) flattens the result with a fade ring; that is the only stage that is not a pure noise field.
Dune seas and eroded badlands need shaped profiles, not more noise: `gaps.md` §4.

## 4. Roads on a lattice

Roads are the lines `x = k·L`, `z = k·L` (L = 256 m) seen through a domain warp, and the road distance is
`min(|ax − round(ax/L)·L|, |az − round(az/L)·L|)` of the warped point. The warp amplitude (26 m) is multiplied by a
ramp `smoothstep(24, 96, distance to the nearest crossing)`: **zero at every crossing**, full between them.
*Why:* the network is stateless (one formula, any point, any order), always connected, and every crossing lies
exactly on two roads, so a town placed at a crossing is always on the road and its plaza lines up with straight
approaches. The warp makes the roads wander between towns. Use the distance for path colour
(`1 − smoothstep(1.3, 2.6, d)`, dimmed on steep slopes) and to reject props (`d < 4.2`).

## 5. Climate, biome scores, soft borders

- **Climate fields:** temperature, moisture, "magic", "wildness", each a slow 2-octave fbm (0.0013–0.0024 /m) mapped
  to 0..1, then **lerped toward a neutral value by the home gate**. Plus `elev` (the height) and `far` (a ring gate).
- **Biomes are score functions**, not ranges: the plain biome scores a constant 0.62; others score
  `0.5 + (field − threshold)·k`, or a product of `band(v, lo, hi)` windows times `far`. A strange biome multiplies by
  `far`, so it cannot win near home. *Why:* adding a biome is one function; there is no global table of ranges to
  keep consistent, and overlapping claims are resolved by the softmax.
- **Softmax weights:** `w_i = exp(k·(s_i − s_max)) / Σ`, k = 9. Subtracting the max keeps `exp` in range.
  - The **argmax** gives the biome id map (music, particles, the name on screen).
  - **Ground colour** is the weight blend of every biome's ground colours (skip `w < 0.004`), so colour borders are
    smooth gradients.
  - **Props** pick their biome per cell with a **hash roll** against the cumulative weights. *Why:* near a border
    neighbouring cells pick different biomes in proportion, so pines and palms **dither** into each other over a band
    instead of stopping on a line, and the same cell always picks the same biome.
- On top, in order: beach by height, rock by slope, snow, roads, plazas; each a lerp by its own mask.

## 6. Props: one per cell

The ground is cut into cells (4 m). Each cell holds **at most one prop**, decided by hashes of the cell coordinates:
1. **Reject** first (cheapest tests first): inside a site's or find's clear radius, under water, near a road, then
   after placing, on too steep a slope (0.62, rocks 1.1) or above the tree line (23 m + hash·3).
2. Biome by hash roll (§5).
3. **Prop table** rows `[id, sparse, dense, palette?]`: the chance of each row is `lerp(sparse, dense, forest)`, where
   `forest` is its own fbm field (0.009 /m). Walk the rows subtracting chances from a second hash; the remainder is
   "no prop". *Why:* one table describes both the open meadow and the deep wood of a biome; the forest field makes
   clearings and thickets that cross biome borders.
4. Scale and rotation by hash; **jitter inside the cell only by the room the prop leaves**:
   `room = cell/2 − reach·scale`. *Why:* the renderer marches one prop per cell; a prop poking out of its cell is cut
   off. Big structures go through stamping (§9) instead.
5. **Palette by district:** a slow field picks the leaf colour from the biome's set, so a valley shares a colour; 22 %
   of cells are **strays** that pick any colour. *Why:* per-prop random colour is confetti; district-only colour is
   flat. Strays keep the district readable and alive.

## 7. Sites on road crossings

- Candidate spots are the **crossings** `(i·L, j·L)`, so every site is on the road (§4).
- The origin is the **home town** (hand-laid layout). **One crossing per 5 × 5 block** is chosen by hash for a
  guaranteed kind (a market town); the home block is skipped. *Why:* a fixed density of services whatever the seed,
  without a global search.
- Other crossings: with chance 0.82, a kind picked by **weight among the kinds that suit the biome** there
  (shrine 3, camp 2, ruin 2, farm 2 in meadow-like biomes only, dungeon 1.6). Each kind's `build(ctx)` gets the
  crossing, natural height, biome, name and a seeded `rand(k)`, and **may decline** (too wet, too high): the crossing
  stays empty. *Why:* rules live with the kind, and declining is simpler and safer than re-rolling.
- A site declares `r` (flat radius), `fade` (ring), `h` (flat height, usually the natural height clamped), `clear`
  (no wild props), `plaza` (paved or dirt yard) and its structure list. The height is lerped to `h` inside `r` and
  back over `fade` (`flattenToSite`).
- The biome decides the variant: a dungeon in a pine, frost, marsh or volcanic biome is a cave; elsewhere a crypt.

## 8. Finds, names, monsters

- **Finds** (caches, standing stones, beacons) sit on a **coarse grid** (96 m), present with chance 0.62, placed in
  the middle 60 % of their grid cell and snapped to a prop-cell centre. *Why:* the occupancy chance sets density, the
  middle-60 % rule guarantees spacing (≥ 0.4·F apart), the snap puts the centre piece in exactly one cell. Reject when
  wet, steep or within a site's clear radius + 16 m.
- **Names:** root syllable + ending by hash (`Ald|Bram|…` + `wick|stead|mere|…`). Guard the joins: no doubled letter
  between root and ending, and when a title adds a word the base already ends in ("Ashhollow Hollow"), use the other
  pattern ("Caves of Ashhollow"). *Why:* a few dozen syllables give hundreds of names; the guard removes the ones
  that read as typos. Finds use the same function at offset coordinates, so they never share a site's name.
- **Monster variants:** each biome lists weighted monster ids and a variant (a name prefix and a tint): "Frost
  sproutling" is the base creature recoloured. *Why:* one rig and one behaviour make a dozen regional creatures; the
  level comes from distance (§2), not from the biome.

## 9. Chunks and stamping

A chunk (32 m) is fields only: height (1-texel border for normals), colour, material masks, biome ids and an 8 × 8
prop grid. Climate is sampled every 4 m and interpolated: it is slow and costs 4 fbm per sample.

**Structures** (houses, walls, a windmill) are larger than a cell. Write each one into **every cell its footprint
overlaps** (nearest point of the cell within its reach), including cells of the neighbouring chunks' borders.
*Why:* the per-cell renderer only looks in the cell the ray is in; without stamping, half a house vanishes as the
ray leaves its centre cell. A cell already holding another structure is a **conflict**: warn with the site name and
skip it, never overwrite silently. Stamp structures before wild props. Darken a soft disc under each prop into the
ground texture (cheap contact shadow).

## 10. Verification

- Determinism: same seed → bitwise same chunk, in any order. Safety: for 50+ seeds the home ring is dry, no peaks.
- Gates: log the share of water, mountain and each biome in rings at 100, 200, 400, 800 m.
- Roads: distance exactly 0 at every crossing; sites always on a road.
- Biomes: weights sum to 1; dithered picks match the weights over many cells.
- A top-down **map render** of a few km² (height, roads, biome argmax, sites as dots) is the fastest review: look
  for seams, round blobs, rivers on peaks, empty quadrants.

## 11. Using the template

```js
import { createTerrain, createClimate, softmaxBiomeWeights, pickBiomeByHash, latticeRoadDistance,
  createSites, flattenToSite, hash01 } from './worldgen.js';
const terrain = createTerrain(seed), climate = createClimate(seed), w = new Float32Array(BIOMES.length);
const scores = new Float32Array(BIOMES.length);
function biomeAt(x, z, h) { const c = climate(x, z, h); BIOMES.forEach((b, i) => (scores[i] = b.score(c)));
  return softmaxBiomeWeights(scores, 9, w); }               // index; weights in w
const sites = createSites({ seed, kinds: SITE_KINDS, naturalHeight: terrain.height,
  biomeAt: (x, z, h) => BIOMES[biomeAt(x, z, h)].id, homeKind: 'town', blockKind: 'market' });
const height = (x, z) => flattenToSite(terrain.height(x, z), sites.near(x, z), x, z);
// per prop cell: biomeAt(cx, cz, h); const b = pickBiomeByHash(w, hash01(ci, cj, seed + 21));
```
Keep each system on its own seed offset (`seed + 21` for the biome roll, `+ 22` for the prop pick...), so adding a
field never reshuffles the others.
