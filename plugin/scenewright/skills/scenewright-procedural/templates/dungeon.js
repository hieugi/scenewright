// dungeon.js: seeded room-and-corridor dungeons (crypts) and caves from the same grid. Pure JS, no dependencies.
// Adapted from a pencil action-RPG case study; free to use. Runs in the browser (ES module) and in Node 22+.
// Guide: references/recipes/dungeon-rooms.md. Tests: tests/dungeon.test.mjs.
//
// generateDungeon(seed, w, h, opts) → { w, h, tiles, rooms, edges, entrance, boss, hoard, steps, score, tileAtWorld }
//   tiles     Uint8Array w·h, ROCK 0 / OPEN 1 / POOL 2, row-major (index = z·w + x); +z is south
//   rooms     [{ x, z, w, h, cx, cz, links, kind }] with kind 'entrance' | 'boss' | 'hoard' | 'hall'
//   edges     [[a, b]] room pairs joined by an L corridor (spanning tree first, then the extra loops)
//   entrance, boss, hoard   room indices (-1 when there are too few rooms)
//   steps     Int32Array w·h, BFS steps from the entrance centre (-1 = unreachable or rock)
//   score     { boss(i), hoard(i) } the scores used to choose them (exposed so tests and tools can check)
//   tileAtWorld(x, z, tile, wobble)  domain-warped lookup: wobble 0 = crisp crypt, ~0.4 tile = cave walls
import { mulberry32, noise2 } from './worldgen.js';

export const ROCK = 0, OPEN = 1, POOL = 2;

const DEFAULTS = {
  maxRooms: 9, tries: 400, minSize: 3, maxSize: 6, margin: 1, // rooms 3..6 tiles, ≥ 1 rock tile between rooms
  loops: 2, loopMaxDist: 14,                                    // extra corridors only between near rooms
  bossArea: 0.4, hoardDeadEnd: 20,                              // boss: far + big; hoard: far + dead end
  pools: 0, poolMinW: 5, poolMinH: 4,
};

export function generateDungeon(seed, w = 30, h = 30, opts = {}) {
  const o = { ...DEFAULTS, ...opts }, S = seed | 0, rnd = mulberry32(S);
  const tiles = new Uint8Array(w * h);
  const at = (x, z) => (x < 0 || z < 0 || x >= w || z >= h ? ROCK : tiles[z * w + x]);

  // 1. rejection-sampled rooms: a candidate grown by `margin` must not touch any accepted room
  const rooms = [];
  const span = o.maxSize - o.minSize + 1, m = o.margin;
  for (let t = 0; t < o.tries && rooms.length < o.maxRooms; t++) {
    const rw = o.minSize + Math.floor(rnd() * span), rh = o.minSize + Math.floor(rnd() * span);
    const x = 1 + Math.floor(rnd() * (w - rw - 2)), z = 1 + Math.floor(rnd() * (h - rh - 2));
    if (rooms.some((r) => x < r.x + r.w + m && x + rw + m > r.x && z < r.z + r.h + m && z + rh + m > r.z)) continue;
    rooms.push({ x, z, w: rw, h: rh, cx: x + (rw >> 1), cz: z + (rh >> 1), links: 0, kind: 'hall' });
  }
  for (const r of rooms) for (let j = r.z; j < r.z + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) tiles[j * w + i] = OPEN;

  // 2. corridors: Prim's tree over Manhattan centre distance, each edge an L of two straight runs
  const dist = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cz - b.cz);
  const run = (x0, z0, x1, z1) => {
    const dx = Math.sign(x1 - x0), dz = Math.sign(z1 - z0);
    for (let x = x0, z = z0; ; ) {
      if (tiles[z * w + x] === ROCK) tiles[z * w + x] = OPEN;
      if (x === x1 && z === z1) break;
      if (x !== x1) x += dx; else z += dz;
    }
  };
  const edges = [];
  const carve = (i, j) => {
    const a = rooms[i], b = rooms[j];
    if (rnd() < 0.5) { run(a.cx, a.cz, b.cx, a.cz); run(b.cx, a.cz, b.cx, b.cz); }
    else { run(a.cx, a.cz, a.cx, b.cz); run(a.cx, b.cz, b.cx, b.cz); }
    a.links++; b.links++; edges.push([i, j]);
  };
  const inTree = rooms.length ? [0] : [], tree = [];
  while (inTree.length < rooms.length) {
    let best = null;
    for (const i of inTree) for (let j = 0; j < rooms.length; j++) {
      if (inTree.includes(j)) continue;
      const d = dist(rooms[i], rooms[j]);
      if (!best || d < best.d) best = { i, j, d };
    }
    inTree.push(best.j); tree.push([best.i, best.j]);
  }
  for (const [i, j] of tree) carve(i, j);
  // 3. a few loops so the map is not a pure tree (backtracking every dead end is tedious); only between near rooms,
  //    so loops do not cut long corridors across the whole map
  for (let k = 0; k < o.loops && rooms.length > 4; k++) {
    const i = Math.floor(rnd() * rooms.length), j = Math.floor(rnd() * rooms.length);
    if (i !== j && dist(rooms[i], rooms[j]) < o.loopMaxDist) carve(i, j);
  }

  // 4. entrance = southmost room (largest bottom edge): the player arrives from the overworld door on the south side
  let entrance = -1;
  rooms.forEach((r, i) => { if (entrance < 0 || r.z + r.h > rooms[entrance].z + rooms[entrance].h) entrance = i; });

  // 5. BFS step map from the entrance centre; boss = far + big, hoard = far + dead end
  const steps = new Int32Array(w * h).fill(-1);
  if (entrance >= 0) {
    const e = rooms[entrance], q = [e.cz * w + e.cx];
    steps[q[0]] = 0;
    for (let k = 0; k < q.length; k++) {
      const c = q[k], x = c % w, z = (c / w) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz, n = nz * w + nx;
        if (at(nx, nz) !== ROCK && steps[n] < 0) { steps[n] = steps[c] + 1; q.push(n); }
      }
    }
  }
  const walk = (i) => steps[rooms[i].cz * w + rooms[i].cx];
  const score = {
    boss: (i) => walk(i) + rooms[i].w * rooms[i].h * o.bossArea,
    hoard: (i) => walk(i) + (rooms[i].links <= 1 ? o.hoardDeadEnd : 0),
  };
  let boss = -1, hoard = -1;
  rooms.forEach((_, i) => { if (i !== entrance && (boss < 0 || score.boss(i) > score.boss(boss))) boss = i; });
  rooms.forEach((_, i) => { if (i !== entrance && i !== boss && (hoard < 0 || score.hoard(i) > score.hoard(hoard))) hoard = i; });
  rooms.forEach((r, i) => { r.kind = i === entrance ? 'entrance' : i === boss ? 'boss' : i === hoard ? 'hoard' : 'hall'; });

  // 6. pools (2 × 2 water) only in big plain rooms, inside the room ring and never on the centre (markers go there)
  let pools = o.pools;
  for (const r of rooms) {
    if (pools <= 0 || r.kind !== 'hall' || r.w < o.poolMinW || r.h < o.poolMinH) continue;
    for (let t = 0; t < 4; t++) {
      const px = r.x + 1 + Math.floor(rnd() * (r.w - 3)), pz = r.z + 1 + Math.floor(rnd() * (r.h - 3));
      if (r.cx >= px && r.cx < px + 2 && r.cz >= pz && r.cz < pz + 2) continue;
      for (let j = pz; j < pz + 2; j++) for (let i = px; i < px + 2; i++) tiles[j * w + i] = POOL;
      pools--; break;
    }
  }

  // caves: same grid, looked up through a domain warp so straight walls wobble. Keep wobble ≤ ~0.45 tile, or a
  // 1-tile corridor can pinch shut.
  function tileAtWorld(x, z, tile = 4, wobble = 0) {
    let sx = x, sz = z;
    if (wobble) {
      sx += noise2(x * 0.19, z * 0.19, S + 3) * wobble;
      sz += noise2(x * 0.19 + 40, z * 0.19 - 17, S + 4) * wobble;
    }
    return at(Math.floor(sx / tile), Math.floor(sz / tile));
  }
  return { w, h, tiles, rooms, edges, entrance, boss, hoard, steps, score, at, tileAtWorld };
}
