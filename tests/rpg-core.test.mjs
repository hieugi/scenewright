// Tests for scenewright-gameplay rpg-core.js: hit pipeline, stat buckets, level curves, loot rolls, skill tree refunds,
// build compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHit, armorMitigation, statTotals, buckets, HIT, xpToNext, xpFactor, levelAtDistance, scaleMonster,
  rarityOdds, rollRarity, rollAffixes, resolveAffix, RARITIES, canAllocate, canRefund, refundCost, compileBuild,
  totalsDelta, weightedPick,
} from '../plugin/scenewright/skills/scenewright-gameplay/templates/rpg-core.js';
import { mulberry32 } from '../plugin/scenewright/skills/scenewright-gameplay/templates/game-core.js';

const always = () => 0; // every chance succeeds
const never = () => 0.999999; // every chance fails

test('computeHit: factors come in pipeline order and multiply to the amount', () => {
  const totals = statTotals([{ stat: 'damage', value: 0.3 }, { stat: 'dmgFire', value: 0.2 }, { stat: 'damage', value: 0.5, more: true }]);
  const r = computeHit(
    { level: 5, attribute: 1.1, critChance: 1, critMult: 2, totals },
    { resist: { fire: 0.25 }, taken: 1.1, block: 1, vulnerable: true },
    { base: 100, element: 'fire', stats: ['damage', 'dmgFire'] }, always);
  assert.deepEqual(r.factors.map(([n]) => n), ['base', 'inc', 'more', 'attribute', 'vulnerable', 'crit', 'mitigation', 'taken', 'block']);
  const f = Object.fromEntries(r.factors);
  assert.ok(Math.abs(f.inc - 1.5) < 1e-12, 'adds sum: 1 + 0.3 + 0.2');
  assert.equal(f.more, 1.5);
  assert.equal(f.vulnerable, 1.2);
  assert.equal(f.crit, 2);
  assert.equal(f.mitigation, 0.75);
  assert.equal(f.block, HIT.blockKeep);
  assert.ok(r.crit && r.blocked && !r.dodged);
  assert.equal(r.amount, Math.round(100 * 1.5 * 1.5 * 1.1 * 1.2 * 2 * 0.75 * 1.1 * 0.6));
});

test('computeHit: resistance and armor are capped, damage is at least 1, a dodge deals 0', () => {
  const f = (r) => Object.fromEntries(r.factors);
  const res = computeHit({ level: 1 }, { resist: { frost: 5 } }, { base: 50, element: 'frost', canCrit: false }, never);
  assert.ok(Math.abs(f(res).mitigation - (1 - HIT.resistCap)) < 1e-12);
  const arm = computeHit({ level: 1 }, { armor: 1e9 }, { base: 50, canCrit: false }, never);
  assert.ok(Math.abs(f(arm).mitigation - (1 - HIT.armorCap)) < 1e-12);
  assert.equal(computeHit({ level: 1 }, { taken: 0.001 }, { base: 3, canCrit: false }, never).amount, 1);
  const dodged = computeHit({ level: 1, critChance: 1 }, { dodge: 1 }, { base: 50 }, always);
  assert.equal(dodged.amount, 0);
  assert.ok(dodged.dodged);
});

test('computeHit: damage over time never crits, dodges or is blocked', () => {
  for (let i = 0; i < 50; i++) {
    const r = computeHit({ level: 3, critChance: 1, critMult: 3 }, { dodge: 1, block: 1 }, { base: 10, element: 'poison', dot: true }, always);
    assert.ok(!r.crit && !r.dodged && !r.blocked);
    assert.equal(r.amount, 10);
  }
});

test('armorMitigation: capped, never negative, falls as the attacker levels', () => {
  assert.equal(armorMitigation(0, 10), 0);
  assert.equal(armorMitigation(1e9, 1), HIT.armorCap);
  assert.ok(armorMitigation(200, 1) > armorMitigation(200, 30));
  assert.ok(Math.abs(armorMitigation(49, 1) - 0.5) < 1e-12, '49 / (49 + 40 + 9)');
});

test('statTotals: adds sum, mores multiply, scale counts ranks', () => {
  const t = statTotals([{ stat: 'life', value: 10 }, { stat: 'life', value: 5, scale: 2 }, { stat: 'life', value: 0.1, more: true }, { stat: 'life', value: 0.2, more: true }]);
  assert.equal(t.add.life, 20);
  assert.ok(Math.abs(t.more.life - 1.32) < 1e-12);
  assert.deepEqual(buckets(t, ['life', 'missing']), { inc: 20, more: t.more.life });
});

test('levels: xp curve rises monotonically, xp by gap stays in [0.1, 1.2], area level grows with distance', () => {
  let prev = 0;
  for (let l = 1; l <= 99; l++) { const x = xpToNext(l); assert.ok(x > prev, `level ${l}`); prev = x; }
  assert.equal(xpFactor(10, 8), 1);
  assert.equal(xpFactor(10, 30), 1.2);
  assert.equal(xpFactor(30, 1), 0.1);
  assert.ok(xpFactor(10, 6) < xpFactor(10, 7));
  assert.equal(levelAtDistance(0), 1);
  assert.equal(levelAtDistance(60), 1);
  assert.equal(levelAtDistance(60 + 95), 2);
});

test('scaleMonster: grows by level and rank; easier difficulty warns longer', () => {
  const def = { hp: 20, atk: 4, xp: 5 };
  assert.ok(scaleMonster(def, 10).maxHp > scaleMonster(def, 1).maxHp);
  assert.ok(scaleMonster(def, 5, 'boss').maxHp > scaleMonster(def, 5, 'elite').maxHp);
  assert.ok(scaleMonster(def, 1, 'normal', 'story').telegraph > scaleMonster(def, 1, 'normal', 'nightmare').telegraph);
});

test('rarity: odds sum to 1 and magic find shifts weight toward higher ranks', () => {
  const higher = (odds) => odds.filter(([r]) => RARITIES.indexOf(r) >= 2).reduce((s, [, p]) => s + p, 0);
  for (const rank of ['normal', 'elite', 'boss', 'chest']) {
    const o = rarityOdds({ rank, ilvl: 10 });
    assert.ok(Math.abs(o.reduce((s, [, p]) => s + p, 0) - 1) < 1e-12, rank);
  }
  const base = rarityOdds({ magicFind: 1, ilvl: 10 }), lucky = rarityOdds({ magicFind: 2, ilvl: 10 });
  assert.ok(higher(lucky) > higher(base));
  assert.ok(higher(rarityOdds({ rank: 'boss', ilvl: 10 })) > higher(base));
  assert.equal(rarityOdds({ ilvl: 1 }).find(([r]) => r === 'unique')[1], 0, 'no uniques below item level 5');
  const rng = mulberry32(7);
  for (let i = 0; i < 200; i++) assert.ok(RARITIES.includes(rollRarity(rng, { ilvl: 10 })));
});

test('rollAffixes: an id or an exclusive group is never taken twice; rolls in [0, 1)', () => {
  const pool = [
    { id: 'lifeFlat', group: 'life', weight: 5 }, { id: 'lifePct', group: 'life', weight: 5 },
    { id: 'fireRes', group: 'res', weight: 3 }, { id: 'allRes', group: 'res', weight: 1 },
    { id: 'crit', weight: 2, slots: ['ring'] }, { id: 'armor', weight: 4, slots: ['chest'] }, { id: 'speed', weight: 2, minIlvl: 20 },
  ];
  const rng = mulberry32(42);
  for (let i = 0; i < 300; i++) {
    const got = rollAffixes(rng, pool, 6, { slot: 'ring', ilvl: 10 });
    const ids = got.map((a) => a.id);
    assert.equal(new Set(ids).size, ids.length);
    const groups = ids.map((id) => pool.find((a) => a.id === id).group).filter(Boolean);
    assert.equal(new Set(groups).size, groups.length);
    assert.ok(!ids.includes('armor') && !ids.includes('speed'), 'slot and item level filters');
    for (const a of got) assert.ok(a.roll >= 0 && a.roll < 1);
    assert.ok(got.length <= 3, 'pool runs out: life, res, crit');
  }
});

test('resolveAffix: rolls stay in range and rescale when the range changes', () => {
  const rng = mulberry32(3);
  for (let i = 0; i < 200; i++) {
    const v = resolveAffix(rng(), [10, 20]);
    assert.ok(v >= 10 && v <= 20);
  }
  assert.equal(resolveAffix(0.5, [10, 20]), 15);
  assert.equal(resolveAffix(0.5, [20, 40]), 30, 'the same stored roll after a balance change');
  assert.equal(resolveAffix(2, [10, 20]), 20, 'out-of-range rolls are clamped');
  assert.ok(Math.abs(resolveAffix(0, [10, 20], { ilvl: 6, scale: 'flat' }) - 20) < 1e-9, '+20 % per item level');
  assert.equal(resolveAffix(0, [0.2, 0.4], { whole: true }), 1, 'whole values are at least 1');
});

const TREE = {
  clusters: [{ id: 'basic', req: 0 }, { id: 'core', req: 2 }, { id: 'ultimate', req: 4 }],
  nodes: {
    strike: { cluster: 'basic', max: 5, mods: [{ stat: 'damage', value: 0.05 }] },
    guard: { cluster: 'basic', max: 3, mods: [{ stat: 'armor', value: 10 }] },
    'strike+': { cluster: 'basic', max: 1, requires: 'strike' },
    bolt: { cluster: 'core', max: 5, mods: [{ stat: 'dmgFire', value: 0.1 }] },
    meteor: { cluster: 'ultimate', max: 1, exclusive: 'ult' },
    storm: { cluster: 'ultimate', max: 1, exclusive: 'ult' },
  },
};

test('canAllocate: branches open by points spent above, prerequisites, exclusive groups', () => {
  assert.equal(canAllocate(TREE, { strike: 1 }, 'bolt', 1).reason, 'branch-closed');
  assert.ok(canAllocate(TREE, { strike: 2 }, 'bolt', 1).ok);
  assert.equal(canAllocate(TREE, {}, 'strike+', 1).reason, 'requires');
  assert.equal(canAllocate(TREE, { strike: 2, bolt: 2, meteor: 1 }, 'storm', 1).reason, 'exclusive');
  assert.equal(canAllocate(TREE, { strike: 1 }, 'guard', 0).reason, 'no-points');
});

test('canRefund: refunds that strand a node are refused', () => {
  const alloc = { strike: 2, bolt: 1 };
  assert.equal(canRefund(TREE, alloc, 'strike').reason, 'strands', 'bolt would lose its points above');
  assert.ok(canRefund(TREE, { ...alloc, guard: 1 }, 'strike').ok, 'another point above keeps the branch open');
  assert.equal(canRefund(TREE, { strike: 1, 'strike+': 1 }, 'strike').reason, 'required-by');
  assert.equal(canRefund(TREE, { strike: 1 }, 'strike', ['strike']).reason, 'locked');
  assert.equal(canRefund(TREE, {}, 'guard').reason, 'nothing');
  assert.equal(refundCost(3), 0);
  assert.ok(refundCost(20) > refundCost(10));
});

const AFFIXES = {
  lifeFlat: { stat: 'life', range: [10, 20], scale: 'flat' },
  fireDmg: { stat: 'dmgFire', range: [0.1, 0.2] },
  rage: { stat: 'damage', range: [0.2, 0.2], more: true, when: 'injured' },
};

test('compileBuild: pure (same input gives the same output, inputs untouched) and order-independent', () => {
  const base = [{ stat: 'life', value: 60 }];
  const items = [{ ilvl: 3, affixes: [{ id: 'lifeFlat', roll: 0.5 }, { id: 'fireDmg', roll: 1 }] }, { ilvl: 1, affixes: [{ id: 'rage', roll: 0 }] }];
  const alloc = { strike: 3, bolt: 1, strike$: 0 };
  const snapshot = structuredClone({ base, items, alloc });
  const a = compileBuild(base, items, TREE, alloc, { affixes: AFFIXES });
  const b = compileBuild(base, items, TREE, alloc, { affixes: AFFIXES });
  assert.deepEqual(a, b);
  assert.deepEqual({ base, items, alloc }, snapshot);
  const shuffled = compileBuild(base, [items[1], items[0]], TREE, { bolt: 1, strike: 3 }, { affixes: AFFIXES });
  for (const k of ['life', 'damage', 'dmgFire']) assert.ok(Math.abs((shuffled.totals.add[k] ?? 0) - (a.totals.add[k] ?? 0)) < 1e-12, k);
  assert.ok(Math.abs(a.totals.add.life - (60 + 15 * 1.4)) < 1e-9);
  assert.ok(Math.abs(a.totals.add.damage - 0.15) < 1e-12, 'tree mods scale with rank');
  assert.deepEqual(a.conds, ['injured']);
  assert.equal(a.totals.more.damage, undefined, 'conditional mod is off while its condition is false');
  const hurt = compileBuild(base, items, TREE, alloc, { affixes: AFFIXES, when: { injured: true } });
  assert.equal(hurt.totals.more.damage, 1.2);
});

test('totalsDelta: an item comparison compiles with and without the item', () => {
  const ring = { ilvl: 1, affixes: [{ id: 'fireDmg', roll: 0 }] };
  const without = compileBuild([], [], TREE, { strike: 1 }, { affixes: AFFIXES });
  const withRing = compileBuild([], [ring], TREE, { strike: 1 }, { affixes: AFFIXES });
  const rows = totalsDelta(without, withRing);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stat, 'dmgFire');
  assert.ok(Math.abs(rows[0].after - 0.1) < 1e-12 && rows[0].before === 0);
  assert.deepEqual(totalsDelta(withRing, withRing), []);
});

test('weightedPick: zero weights never win', () => {
  const rng = mulberry32(1);
  for (let i = 0; i < 500; i++) assert.notEqual(weightedPick(rng, [['a', 1], ['b', 0], ['c', 2]]), 'b');
  assert.equal(weightedPick(() => 0.9999999, [['a', 1], ['b', 0]]), 'a');
});
