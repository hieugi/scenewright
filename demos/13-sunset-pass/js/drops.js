// Drop roller (brief §4): coin ~85 %, skill ~14 % with a pity rule (at least one skill in every 7 kills), power ~10 %,
// potion ~12 % (doubled while the hero is under 50 % HP). Skills are chosen among bow, fire, ice, wind and sword; 70 % of
// the time the roll avoids a skill the hero already holds (a duplicate only gives +3 coins, which reads as bad luck).
// scenewright-gameplay systems.md §8: plain rolls plus a pity timer, because skill drops are rare and change how the game plays,
// so a long dry streak would feel unfair; the rest stays uniform.
import { G } from './state.js';
import { setDropRoller } from './game.js';

export const DROPS = { coin: 0.85, skill: 0.14, pity: 7, power: 0.1, potion: 0.12, potionHurt: 0.24, avoidHeld: 0.7, pool: ['bow', 'fire', 'ice', 'wind', 'sword'] };
export const DROP_STATS = { rolls: 0, coin: 0, skill: 0, power: 0, potion: 0, pity: 0, sinceSkill: 0, maxGap: 0, skills: {} };

export function pickSkill(r = G.rng) {
  const held = new Set(G.slots), all = DROPS.pool, fresh = all.filter((s) => !held.has(s));
  const pool = fresh.length && r() < DROPS.avoidHeld ? fresh : all;
  return pool[Math.floor(r() * pool.length) % pool.length];
}

/** m → [[kind, opts], ...]. Summoned or split-off minions use the same table; m.noDrops skips it (game.js). */
export function rollDrops(m) {
  const out = [], r = G.rng, h = G.hero, S = DROP_STATS;
  S.rolls++;
  if (r() < DROPS.coin) { out.push(['coin', {}]); S.coin++; if (m && m.boss) for (let i = 0; i < 11; i++) out.push(['coin', {}]); }
  S.sinceSkill++;
  const pity = S.sinceSkill >= DROPS.pity;
  if (m && m.boss || pity || r() < DROPS.skill) {
    const id = pickSkill(r); out.push(['skill', { skill: id }]);
    S.skill++; if (pity) S.pity++; S.skills[id] = (S.skills[id] || 0) + 1; S.maxGap = Math.max(S.maxGap, S.sinceSkill); S.sinceSkill = 0;
  }
  if (r() < DROPS.power) { out.push(['power', {}]); S.power++; }
  if (r() < (h && h.hp < h.maxHp * 0.5 ? DROPS.potionHurt : DROPS.potion)) { out.push(['potion', {}]); S.potion++; }
  return out;
}
setDropRoller(rollDrops);
