// Tests for the dungeon template of scenewright-procedural (templates/dungeon.js): determinism, no overlapping rooms, every
// room reachable from the entrance, boss and hoard chosen by their scores, pools off the room centres, caves open.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDungeon, ROCK, OPEN, POOL } from '../plugin/scenewright/skills/scenewright-procedural/templates/dungeon.js';

const SEEDS = Array.from({ length: 40 }, (_, i) => 1000 + i * 37);

test('same seed gives the same dungeon, another seed a different one', () => {
  const a = generateDungeon(1234, 30, 30, { pools: 2 }), b = generateDungeon(1234, 30, 30, { pools: 2 });
  assert.deepEqual([...a.tiles], [...b.tiles]);
  assert.deepEqual(a.rooms, b.rooms);
  assert.equal(a.boss, b.boss);
  const c = generateDungeon(1235, 30, 30, { pools: 2 });
  assert.notDeepEqual([...a.tiles], [...c.tiles]);
});

test('rooms never overlap and keep the margin between them', () => {
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30);
    assert.ok(d.rooms.length >= 4, `seed ${s}: only ${d.rooms.length} rooms`);
    for (let i = 0; i < d.rooms.length; i++) for (let j = i + 1; j < d.rooms.length; j++) {
      const a = d.rooms[i], b = d.rooms[j];
      const apart = a.x + a.w + 1 <= b.x || b.x + b.w + 1 <= a.x || a.z + a.h + 1 <= b.z || b.z + b.h + 1 <= a.z;
      assert.ok(apart, `seed ${s}: rooms ${i} and ${j} overlap or touch`);
    }
    for (const r of d.rooms) assert.ok(r.x >= 1 && r.z >= 1 && r.x + r.w < 30 && r.z + r.h < 30, 'room touches the map edge');
  }
});

test('every room is reachable from the entrance by flood fill (pools block)', () => {
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30, { pools: 3 });
    const e = d.rooms[d.entrance], seen = new Uint8Array(d.w * d.h), q = [e.cz * d.w + e.cx];
    seen[q[0]] = 1;
    while (q.length) {
      const c = q.pop(), x = c % d.w, z = (c / d.w) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz, n = nz * d.w + nx;
        if (d.at(nx, nz) === OPEN && !seen[n]) { seen[n] = 1; q.push(n); }
      }
    }
    d.rooms.forEach((r, i) => assert.ok(seen[r.cz * d.w + r.cx], `seed ${s}: room ${i} unreachable`));
    for (let i = 0; i < d.tiles.length; i++) if (d.tiles[i] === OPEN) assert.ok(seen[i], `seed ${s}: open tile ${i} cut off`);
  }
});

test('the corridor tree has rooms - 1 edges and every room has a link', () => {
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30, { loops: 0 });
    assert.equal(d.edges.length, d.rooms.length - 1);
    for (const r of d.rooms) assert.ok(r.links >= 1);
  }
});

test('entrance is the southmost room; boss and hoard have the maximum score', () => {
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30);
    const bottom = (r) => r.z + r.h;
    for (const r of d.rooms) assert.ok(bottom(r) <= bottom(d.rooms[d.entrance]));
    assert.notEqual(d.boss, d.entrance);
    assert.notEqual(d.hoard, d.boss);
    assert.notEqual(d.hoard, d.entrance);
    d.rooms.forEach((_, i) => {
      if (i !== d.entrance) assert.ok(d.score.boss(i) <= d.score.boss(d.boss), `seed ${s}: room ${i} beats the boss`);
      if (i !== d.entrance && i !== d.boss) assert.ok(d.score.hoard(i) <= d.score.hoard(d.hoard));
    });
    assert.equal(d.rooms.filter((r) => r.kind === 'boss').length, 1);
    assert.equal(d.rooms[d.entrance].kind, 'entrance');
  }
});

test('pools only in large hall rooms and never on a room centre', () => {
  let total = 0;
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30, { pools: 2 });
    for (const r of d.rooms) {
      assert.notEqual(d.tiles[r.cz * d.w + r.cx], POOL);
      let n = 0;
      for (let j = r.z; j < r.z + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) if (d.tiles[j * d.w + i] === POOL) n++;
      if (n) assert.ok(r.kind === 'hall' && r.w >= 5 && r.h >= 4, `seed ${s}: pool in a ${r.kind} room`);
      total += n;
    }
  }
  assert.ok(total > 0, 'no pool was ever placed');
});

test('cave lookup with a small wobble keeps every room centre open and the outside rock', () => {
  const T = 4;
  for (const s of SEEDS) {
    const d = generateDungeon(s, 30, 30);
    for (const r of d.rooms) assert.equal(d.tileAtWorld((r.cx + 0.5) * T, (r.cz + 0.5) * T, T, 0.42 * T), OPEN);
    assert.equal(d.tileAtWorld(-20, -20, T, 0.42 * T), ROCK);
    assert.equal(d.tileAtWorld((d.rooms[0].cx + 0.5) * T, (d.rooms[0].cz + 0.5) * T, T, 0), OPEN);
  }
});
