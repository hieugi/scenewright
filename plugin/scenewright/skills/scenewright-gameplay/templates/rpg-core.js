// scenewright-gameplay — rpg-core.js: pure, DOM-free rules for action-RPG systems (tested in tests/rpg-core.test.mjs).
// Guide: references/rpg-systems.md. Adapted from a pencil action-RPG case study; free to use.
//
//   computeHit, armorMitigation        one hit pipeline for every source of damage (DoT never crits, dodges or blocks)
//   statTotals, buckets                additive ("increased") and multiplicative ("more") stat buckets
//   xpToNext, xpFactor, levelAtDistance, scaleMonster   level curves, xp by level gap, area level, monster scaling
//   rarityOdds, rollRarity, rollAffixes, resolveAffix   loot: rarity weights with magic-find lift, exclusive affix
//                                      groups, items that store only 0..1 rolls (values resolved from current ranges)
//   pointsAbove, clusterOpen, canAllocate, canRefund, refundCost   skill tree gating, exclusive picks, safe refunds
//   compileBuild, totalsDelta          base + items + tree -> totals (pure); compare with and without an item
//
// rng: any function returning a float in [0, 1) (e.g. mulberry32 from game-core.js). Every roll goes through it, so
// the same seed gives the same hits and drops.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const chance = (rng, p) => p > 0 && rng() < p;

/** Pick from [[value, weight], ...] by weight. Zero or negative weights never win. */
export function weightedPick(rng, pairs) {
  let sum = 0;
  for (const [, w] of pairs) if (w > 0) sum += w;
  let r = rng() * sum;
  for (const [v, w] of pairs) { if (w <= 0) continue; if ((r -= w) < 0) return v; }
  for (let i = pairs.length - 1; i >= 0; i--) if (pairs[i][1] > 0) return pairs[i][0];
  return undefined;
}

// ---------------------------------------------------------------- stats -------------------------------------------

/**
 * Sum modifiers into two buckets per stat: `add` (Σ value, "increased") and `more` (Π (1 + value), "more").
 * mods: [{ stat, value, more?, scale? }]. Returns a plain JSON object { add, more }.
 */
export function statTotals(mods = []) {
  const t = { add: {}, more: {} };
  for (const m of mods) {
    const v = m.value * (m.scale ?? 1);
    if (m.more) t.more[m.stat] = (t.more[m.stat] ?? 1) * (1 + v);
    else t.add[m.stat] = (t.add[m.stat] ?? 0) + v;
  }
  return t;
}

/** inc = Σ add over the stat ids that apply to this hit; more = Π more over the same ids. */
export function buckets(totals, ids) {
  let inc = 0, more = 1;
  for (const id of ids) { inc += totals?.add?.[id] ?? 0; more *= totals?.more?.[id] ?? 1; }
  return { inc, more };
}

// ---------------------------------------------------------------- hits --------------------------------------------

export const HIT = { armorK: 40, armorPerLevel: 9, armorCap: 0.8, resistCap: 0.7, blockKeep: 0.6, vulnerableMore: 0.2 };

/** Armor mitigation a / (a + 40 + 9 · attackerLevel), capped. Higher-level attackers punch through the same armor. */
export function armorMitigation(armor, attackerLevel, o = HIT) {
  return clamp(armor / (armor + o.armorK + o.armorPerLevel * attackerLevel), 0, o.armorCap);
}

/**
 * The one hit pipeline:
 *   base × (1 + Σinc) × Πmore × attribute × vulnerable × crit × (1 − mitigation) × taken × block
 * attacker: { level, attribute = 1, critChance = 0, critMult = 1.5, totals? }
 * defender: { armor = 0, resist = {}, taken = 1, dodge = 0, block = 0, vulnerable = false }
 * skill:    { base, element = 'physical', stats = ['damage'], more = 0, canCrit = true, critBonus = 0, dot = false }
 * Rolls, in this order, only for direct hits: dodge (if dodge > 0), crit (if canCrit), block (if block > 0).
 * Returns { amount, crit, dodged, blocked, element, factors: [[name, value], ...] in pipeline order }.
 */
export function computeHit(attacker, defender, skill, rng, o = HIT) {
  const element = skill.element ?? 'physical';
  const dot = !!skill.dot;
  if (!dot && chance(rng, defender.dodge ?? 0)) {
    return { amount: 0, crit: false, dodged: true, blocked: false, element, factors: [] };
  }
  const { inc, more } = buckets(attacker.totals, [...(skill.stats ?? ['damage']), ...(dot ? ['dmgDot'] : [])]);
  const crit = !dot && skill.canCrit !== false && chance(rng, (attacker.critChance ?? 0) + (skill.critBonus ?? 0));
  const mit = element === 'physical'
    ? armorMitigation(defender.armor ?? 0, attacker.level ?? 1, o)
    : clamp(defender.resist?.[element] ?? 0, 0, o.resistCap);
  const blocked = !dot && chance(rng, defender.block ?? 0);
  const factors = [
    ['base', skill.base],
    ['inc', 1 + inc],
    ['more', more * (1 + (skill.more ?? 0))],
    ['attribute', attacker.attribute ?? 1],
    ['vulnerable', defender.vulnerable ? 1 + o.vulnerableMore : 1],
    ['crit', crit ? attacker.critMult ?? 1.5 : 1],
    ['mitigation', 1 - mit],
    ['taken', defender.taken ?? 1],
    ['block', blocked ? o.blockKeep : 1],
  ];
  const raw = factors.reduce((p, [, f]) => p * f, 1);
  return { amount: raw > 0 ? Math.max(1, Math.round(raw)) : 0, crit, dodged: false, blocked, element, factors };
}

// ---------------------------------------------------------------- levels ------------------------------------------

/** XP to go from `level` to the next: a power law, so each level takes a little longer than the last. */
export const xpToNext = (level, a = 36, p = 1.55) => Math.round(a * Math.pow(level, p));

/** XP multiplier by level gap: full up to 2 levels below the player, −20 % per level beyond, 0.1 floor, 1.2 ceiling. */
export const xpFactor = (playerLevel, monsterLevel) =>
  clamp(1 - (playerLevel - monsterLevel - 2) * 0.2, 0.1, 1.2);

/** Area level from distance to the start: a safe ring, then +1 level per `step` world units. */
export const levelAtDistance = (dist, safe = 60, step = 95) => 1 + Math.floor(Math.max(0, dist - safe) / step);

export const RANK_SCALE = {
  normal: { hp: 1, atk: 1, xp: 1 },
  elite: { hp: 2.8, atk: 1.45, xp: 4 },
  boss: { hp: 6.5, atk: 1.7, xp: 14 },
};
export const DIFFICULTY = {
  story: { hp: 0.6, atk: 0.5, xp: 0.8, find: 0.8, telegraph: 1.35 },
  normal: { hp: 1, atk: 1, xp: 1, find: 1, telegraph: 1 },
  veteran: { hp: 1.6, atk: 1.45, xp: 1.3, find: 1.3, telegraph: 1 },
  nightmare: { hp: 2.8, atk: 2.1, xp: 1.7, find: 1.8, telegraph: 0.9 },
};

/** Per-level growth (hp +32 %, attack +21 %, xp +38 % per level), then rank and difficulty multipliers. */
export function scaleMonster(def, level, rank = 'normal', diff = 'normal') {
  const k = level - 1, r = RANK_SCALE[rank], d = DIFFICULTY[diff];
  return {
    maxHp: Math.round(def.hp * (1 + 0.32 * k) * r.hp * d.hp),
    atk: def.atk * (1 + 0.21 * k) * r.atk * d.atk,
    xp: Math.round(def.xp * (1 + 0.38 * k) * r.xp * d.xp),
    armor: level * 1.5,
    telegraph: d.telegraph,
  };
}

// ---------------------------------------------------------------- loot --------------------------------------------

export const RARITIES = ['common', 'magic', 'rare', 'legendary', 'unique'];
export const RARITY_AFFIXES = { common: [0, 0], magic: [1, 2], rare: [3, 4], legendary: [3, 3], unique: [3, 3] };
const RANK_LIFT = { normal: 1, elite: 1.8, chest: 2, boss: 3 };

/** Normalised odds per rarity. Magic find and the source's rank lift only the rare-and-above weights. */
export function rarityOdds({ magicFind = 1, rank = 'normal', ilvl = 1 } = {}) {
  const lift = magicFind * (RANK_LIFT[rank] ?? 1);
  const w = [
    ['common', rank === 'normal' ? 50 : 18],
    ['magic', 34],
    ['rare', 13 * lift],
    ['legendary', (ilvl >= 5 ? 2.2 : 0.8) * lift],
    ['unique', ilvl >= 5 ? 0.35 * lift : 0],
  ];
  const sum = w.reduce((s, [, x]) => s + x, 0);
  return w.map(([r, x]) => [r, x / sum]);
}

export const rollRarity = (rng, opts) => weightedPick(rng, rarityOdds(opts));

/**
 * Roll `count` affixes from pool [{ id, weight, group?, slots?, minIlvl?, classes? }] for ctx { slot, ilvl, classId }.
 * An id or a group is never taken twice. Each result stores only { id, roll } with roll in [0, 1).
 */
export function rollAffixes(rng, pool, count, { slot = null, ilvl = 1, classId = null } = {}) {
  const out = [], taken = new Set(), groups = new Set();
  for (let i = 0; i < count; i++) {
    const open = pool.filter((a) => !taken.has(a.id) && !(a.group && groups.has(a.group))
      && (!a.slots || !slot || a.slots.includes(slot) || a.slots.includes('any'))
      && (a.minIlvl ?? 0) <= ilvl && (!a.classes || !classId || a.classes.includes(classId)));
    if (!open.length) break;
    const a = weightedPick(rng, open.map((x) => [x, x.weight ?? 1]));
    taken.add(a.id);
    if (a.group) groups.add(a.group);
    out.push({ id: a.id, roll: rng() });
  }
  return out;
}

/**
 * Value of a stored roll against the affix's CURRENT range, so a balance change reaches items already owned.
 * scale: 'flat' (+20 % per item level), 'attr' (+12 %), 'pct' (+0.8 %), 'none'. whole: round, at least 1.
 */
export function resolveAffix(roll, [lo, hi], { ilvl = 1, scale = 'none', whole = false } = {}) {
  let v = lo + (hi - lo) * clamp(roll, 0, 1);
  const k = Math.max(0, ilvl - 1);
  if (scale === 'flat') v *= 1 + 0.2 * k;
  else if (scale === 'attr') v *= 1 + 0.12 * k;
  else if (scale === 'pct') v *= 1 + 0.008 * k;
  return whole ? Math.max(1, Math.round(v)) : v;
}

// ---------------------------------------------------------------- skill tree --------------------------------------
// tree: { clusters: [{ id, req }] (in order, top first), nodes: { id: { cluster, max, requires?, exclusive?, mods? } } }
// alloc: { nodeId: rank }

const rankOf = (alloc, id) => alloc[id] ?? 0;
const clusterIdx = (tree, id) => tree.clusters.findIndex((c) => c.id === id);

/** Points spent in clusters above `cluster`. */
export function pointsAbove(tree, alloc, cluster) {
  const k = clusterIdx(tree, cluster);
  let n = 0;
  for (const [id, r] of Object.entries(alloc)) {
    const node = tree.nodes[id];
    if (node && clusterIdx(tree, node.cluster) < k) n += r;
  }
  return n;
}

export const clusterOpen = (tree, alloc, cluster) =>
  pointsAbove(tree, alloc, cluster) >= tree.clusters[clusterIdx(tree, cluster)].req;

/** { ok, reason }: points left, rank below max, branch open, prerequisite taken, no rival in the exclusive group. */
export function canAllocate(tree, alloc, id, available) {
  const n = tree.nodes[id];
  if (!n) return { ok: false, reason: 'unknown' };
  if (available <= 0) return { ok: false, reason: 'no-points' };
  if (rankOf(alloc, id) >= n.max) return { ok: false, reason: 'max-rank' };
  if (!clusterOpen(tree, alloc, n.cluster)) return { ok: false, reason: 'branch-closed' };
  if (n.requires && rankOf(alloc, n.requires) < 1) return { ok: false, reason: 'requires', node: n.requires };
  if (n.exclusive) {
    for (const [other, o] of Object.entries(tree.nodes)) {
      if (other !== id && o.exclusive === n.exclusive && rankOf(alloc, other) > 0) return { ok: false, reason: 'exclusive', node: other };
    }
  }
  return { ok: true };
}

/**
 * Refund one rank of `id` only if nothing is stranded: no taken node that requires it, no taken node whose branch
 * would close (points above drop below its requirement), not a locked node (e.g. the last basic skill).
 */
export function canRefund(tree, alloc, id, locked = []) {
  if (!tree.nodes[id] || rankOf(alloc, id) <= 0) return { ok: false, reason: 'nothing' };
  const after = { ...alloc, [id]: rankOf(alloc, id) - 1 };
  if (after[id] === 0) {
    delete after[id];
    if (locked.includes(id)) return { ok: false, reason: 'locked' };
    for (const [other, o] of Object.entries(tree.nodes)) {
      if (o.requires === id && rankOf(after, other) > 0) return { ok: false, reason: 'required-by', node: other };
    }
  }
  for (const [other, r] of Object.entries(after)) {
    const node = tree.nodes[other];
    if (r > 0 && node && !clusterOpen(tree, after, node.cluster)) return { ok: false, reason: 'strands', node: other };
  }
  return { ok: true };
}

/** Free respec early (before `freeUntil`), then a price growing with level. */
export const refundCost = (level, freeUntil = 8) => (level < freeUntil ? 0 : Math.round(4 + level * 2.5));

// ---------------------------------------------------------------- build compiler ----------------------------------

/**
 * Pure build compiler. base: [mod]; items: [{ ilvl, affixes: [{ id, roll }] }]; tree nodes carry mods (per rank);
 * alloc: { nodeId: rank }; opts.affixes: { id: { stat, range, scale?, whole?, more? } }; opts.when: { cond: bool }.
 * A mod with `when` applies only while that condition holds; `conds` lists every condition the build read, so the
 * caller recompiles when one of them flips (and on gear, tree, level or status changes), never per hit.
 * Returns { totals, conds }.
 */
export function compileBuild(base = [], items = [], tree = { clusters: [], nodes: {} }, alloc = {}, { affixes = {}, when = {} } = {}) {
  const mods = [];
  const conds = new Set();
  const take = (m, scale = 1) => {
    if (m.when) { conds.add(m.when); if (!when[m.when]) return; }
    mods.push({ stat: m.stat, value: m.value, more: !!m.more, scale });
  };
  for (const m of base) take(m);
  for (const id of Object.keys(alloc).sort()) {
    const node = tree.nodes[id], r = alloc[id];
    if (node && r > 0) for (const m of node.mods ?? []) take(m, r);
  }
  for (const it of items) {
    if (!it) continue;
    for (const a of it.affixes ?? []) {
      const def = affixes[a.id];
      if (def) take({ stat: def.stat, more: def.more, when: def.when, value: resolveAffix(a.roll, def.range, { ilvl: it.ilvl ?? 1, scale: def.scale, whole: def.whole }) });
    }
  }
  return { totals: statTotals(mods), conds: [...conds].sort() };
}

/** Exact differences between two compiled builds' totals (an item comparison: compile with and without it). */
export function totalsDelta(a, b, eps = 1e-9) {
  const rows = [];
  for (const bucket of ['add', 'more']) {
    const neutral = bucket === 'add' ? 0 : 1;
    const ids = new Set([...Object.keys(a.totals[bucket]), ...Object.keys(b.totals[bucket])]);
    for (const stat of [...ids].sort()) {
      const before = a.totals[bucket][stat] ?? neutral, after = b.totals[bucket][stat] ?? neutral;
      if (Math.abs(after - before) > eps) rows.push({ stat, bucket, before, after });
    }
  }
  return rows;
}
