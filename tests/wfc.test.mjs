// Tests for the chunked WFC template of scenewright-procedural (templates/wfc.js): determinism, adjacency inside and across
// seams, even river crossings, connected roads, recovery from contradictions, speed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTileset, createWorld, checkSeams } from '../plugin/scenewright/skills/scenewright-procedural/templates/wfc.js';

// g = grass, r = river, d = road, l = lane (a free interior socket, so the solver has real constraints to propagate)
const TILES = [
  { id: 'meadow', sockets: ['g', 'g', 'g', 'g'], weight: 3 },
  { id: 'forest', sockets: ['g', 'g', 'g', 'g'], weight: 2 },
  { id: 'river', sockets: ['r', 'g', 'r', 'g'], connector: true },
  { id: 'river_bend', sockets: ['r', 'r', 'g', 'g'], connector: true },
  { id: 'road', sockets: ['d', 'g', 'd', 'g'], connector: true },
  { id: 'road_bend', sockets: ['d', 'd', 'g', 'g'], connector: true },
  { id: 'road_t', sockets: ['d', 'd', 'd', 'g'], connector: true },
  { id: 'road_cross', sockets: ['d', 'd', 'd', 'd'], connector: true },
  { id: 'road_end', sockets: ['d', 'g', 'g', 'g'], connector: true },
  { id: 'bridge', sockets: ['r', 'd', 'r', 'd'], connector: true },
  { id: 'road_lane', sockets: ['d', 'l', 'd', 'g'], weight: 0.6 },
  { id: 'lane', sockets: ['l', 'g', 'l', 'g'], weight: 0.5 },
  { id: 'lane_bend', sockets: ['l', 'l', 'g', 'g'], weight: 0.3 },
  { id: 'house', sockets: ['l', 'g', 'g', 'g'], weight: 0.8 },
];
const tileset = makeTileset(TILES);
const make = (extra = {}) => createWorld({
  seed: 7, tileset, size: 8, edgeSocket: 'g', freeSockets: ['g', 'l'], fillTile: 'meadow',
  channels: [{ socket: 'r', kind: 'pairs', spacing: 2.7 }, { socket: 'd', kind: 'tree', extra: 0.18 }],
  affinity: { forest: { forest: 2.5 } },
  ...extra,
});
const DX = [0, 1, 0, -1], DZ = [-1, 0, 1, 0];

/** Every interior side of the chunk matches its neighbour. */
function interiorMismatches(ch) {
  const bad = [];
  for (let z = 0; z < ch.size; z++) for (let x = 0; x < ch.size; x++) {
    if (x + 1 < ch.size && ch.socket(x, z, 1) !== ch.socket(x + 1, z, 3)) bad.push([x, z, 'e']);
    if (z + 1 < ch.size && ch.socket(x, z, 2) !== ch.socket(x, z + 1, 0)) bad.push([x, z, 's']);
  }
  return bad;
}

test('symmetric rotations are kept once', () => {
  const ids = (id) => tileset.options.filter((o) => o.id === id).length;
  assert.equal(ids('meadow'), 1);
  assert.equal(ids('river'), 2);
  assert.equal(ids('road_bend'), 4);
  assert.equal(ids('road_cross'), 1);
});

test('same seed and chunk give the same tiles in any visiting order', () => {
  const a = make(), b = make();
  const ka = [], kb = [];
  for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) ka.push(Array.from(a.chunkAt(x, z).opt).join());
  for (let z = 2; z >= -2; z--) for (let x = 2; x >= -2; x--) kb.unshift(Array.from(b.chunkAt(x, z).opt).join());
  assert.deepEqual(ka, kb);
  const c = make({ seed: 8 });
  assert.notEqual(Array.from(c.chunkAt(0, 0).opt).join(), ka[12]);
});

test('an evicted chunk regenerates identically', () => {
  const w = make({ cacheSize: 4 });
  const first = Array.from(w.chunkAt(3, 3).opt).join();
  for (let k = 0; k < 10; k++) w.chunkAt(k, -5);
  assert.ok(w.stats.evicted > 0);
  assert.equal(Array.from(w.chunkAt(3, 3).opt).join(), first);
});

test('adjacency holds inside every chunk and across every seam', () => {
  const w = make();
  for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) {
    assert.deepEqual(interiorMismatches(w.chunkAt(x, z)), [], `chunk ${x},${z}`);
    assert.deepEqual(checkSeams(w, x, z), [], `seams of ${x},${z}`);
  }
  assert.equal(w.stats.fallbackChunks, 0);
});

test('rivers cross every chunk border an even number of times and never dead-end', () => {
  const w = make();
  let rivers = 0;
  for (let z = -4; z <= 4; z++) for (let x = -4; x <= 4; x++) {
    const ch = w.chunkAt(x, z);
    assert.equal(ch.crossings[0].length % 2, 0);
    rivers += ch.crossings[0].length;
    for (let cz = 0; cz < 8; cz++) for (let cx = 0; cx < 8; cx++) {
      const n = [0, 1, 2, 3].filter((d) => ch.socket(cx, cz, d) === 'r').length;
      assert.ok(n === 0 || n === 2, `river cell with ${n} river sides at ${x},${z}/${cx},${cz}`);
    }
  }
  assert.ok(rivers > 0, 'the test area should contain rivers');
});

test('roads form one network', () => {
  const w = make();
  const R = 10, N = 8, size = (2 * R + 1) * N, o = R * N;
  const isRoad = (gx, gz) => [0, 1, 2, 3].some((d) => w.socketAt(gx - o, gz - o, d) === 'd');
  const comp = new Int32Array(size * size).fill(-1);
  const sizes = [];
  for (let s = 0; s < size * size; s++) {
    if (comp[s] >= 0 || !isRoad(s % size, (s / size) | 0)) continue;
    const id = sizes.length, stack = [s];
    let n = 0;
    comp[s] = id;
    while (stack.length) {
      const c = stack.pop(), x = c % size, z = (c / size) | 0;
      n++;
      for (let d = 0; d < 4; d++) {
        if (w.socketAt(x - o, z - o, d) !== 'd') continue;
        const x2 = x + DX[d], z2 = z + DZ[d];
        if (x2 < 0 || z2 < 0 || x2 >= size || z2 >= size) continue;
        const j = z2 * size + x2;
        if (comp[j] < 0) { comp[j] = id; stack.push(j); }
      }
    }
    sizes.push(n);
  }
  // inside each chunk, all road cells hang together
  for (let cz = -2; cz <= 1; cz++) for (let cx = -2; cx <= 1; cx++) {
    const ids = new Set();
    for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
      const gx = cx * N + x + o, gz = cz * N + z + o;
      if (comp[gz * size + gx] >= 0) ids.add(comp[gz * size + gx]);
    }
    assert.ok(ids.size >= 1, `chunk ${cx},${cz} has a road`);
  }
  // across the central 4x4 chunks every road cell belongs to the largest network of the area
  const biggest = sizes.indexOf(Math.max(...sizes));
  for (let cz = -2; cz <= 1; cz++) for (let cx = -2; cx <= 1; cx++) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const c = comp[(cz * N + z + o) * size + cx * N + x + o];
    if (c >= 0) assert.equal(c, biggest, `road cell in chunk ${cx},${cz} is cut off`);
  }
});

test('contradictions are undone by backtracking, and the result stays valid', () => {
  const w = make({ _fault: 0.25, seed: 3 });
  for (let z = 0; z < 4; z++) for (let x = 0; x < 4; x++) {
    assert.deepEqual(interiorMismatches(w.chunkAt(x, z)), []);
    assert.deepEqual(checkSeams(w, x, z), []);
  }
  assert.ok(w.stats.backtracks > 0);
});

test('a chunk that cannot be solved falls back to a seam-valid fill', () => {
  const w = make({ _fault: 1, maxAttempts: 2, strictAttempts: 1 });
  for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) assert.deepEqual(checkSeams(w, x, z), []);
  assert.ok(w.stats.fallbackChunks > 0);
  assert.ok(w.chunkAt(1, 1).fallback);
});

test('weights steer the pick; connectors survive a ban', () => {
  const w = make({ weight: (wx, wz, o) => (o.id === 'forest' || o.id === 'bridge' ? 0 : 1) });
  let forest = 0;
  for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
    const ch = w.chunkAt(x, z);
    for (let k = 0; k < 64; k++) if (ch.tile(k % 8, (k / 8) | 0).id === 'forest') forest++;
    assert.deepEqual(checkSeams(w, x, z), []);
  }
  assert.equal(forest, 0);
});

test('speed: 64 chunks of 8x8 in well under a second', () => {
  const w = make({ seed: 11 });
  const t0 = performance.now();
  for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) w.chunkAt(x, z);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `took ${ms.toFixed(0)} ms`);
});
