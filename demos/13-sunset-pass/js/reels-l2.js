// Level-2 reels (?reel=..., scenewright-gameplay systems.md: scripted runs drive the real input path):
//   ?map=level2&reel=walk — the level-1 walk bot on the Moonlit Garden road: takes skill orbs with F by its rule, fires
//          with keys 1–3 toward the facing (the mouse only when the 8-way facing cannot point there), waits for a gap or
//          rolls through the traps the hedges no longer let it walk round, fights the Moss Warden. The result adds the
//          level-2 acceptance bound (≤ 3 deaths) as `deathsOk`.
//   ?reel=campaign — level 1 → title card "Moonlit Garden" → level 2 → result card, one bot per level; passes when the
//          whole-run result card shows (phase 'win' on level 2). The result lists each leg and the whole run.
// Other reels on ?map=level2 (boss, traps...) fall through to reels.js and run on whatever world is loaded.
import { G } from './state.js';
import { walkReel, resetBotInput, botSteer, botTap } from './reels.js';

const MAX_DEATHS_L2 = 3;

/**
 * Roll through a spike row or a fire jet that is warning or up instead of waiting for it (the hedges leave no way
 * round): the whole roll ignores traps and the 0.3 s grace after it carries a walking hero off a 2 u plate. Only out
 * of a fight, with the roll ready, when the next step would enter the zone. → true when it rolled.
 */
function rollThrough(st) {
  const h = G.hero, W = G.world; if (!h || h.dead || h.state === 'roll' || h.rollCd > 0 || G.phase !== 'play') return false;
  if (G.monsters.some((m) => !m.dead && m.aware && Math.hypot(m.x - h.x, m.z - h.z) < 7)) return false;
  const p = W.roadAtT(Math.min(1, W.roadT(h.x, h.z) + 3 / W.road.length)); let ix = p.x - h.x, iz = p.z - h.z; const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
  for (const t of G.traps) {
    const s = t.slot; if ((t.kind !== 'spikes' && t.kind !== 'fire') || t.state === 'idle' || Math.hypot(s.x - h.x, s.z - h.z) > 5) continue;
    let inside;
    if (t.kind === 'spikes') { const c = Math.cos(s.rot), sn = Math.sin(s.rot); inside = (x, z) => { const dx = x - s.x, dz = z - s.z; return Math.abs(dx * c - dz * sn) < s.w / 2 + 0.5 && Math.abs(dx * sn + dz * c) < s.d / 2 + 0.5; }; }
    else inside = (x, z) => { const dx = x - s.x, dz = z - s.z, al = Math.max(0, Math.min(s.length, dx * s.dirX + dz * s.dirZ)); return Math.hypot(x - (s.x + s.dirX * al), z - (s.z + s.dirZ * al)) < 0.55 + h.r + 0.2; };
    if (inside(h.x, h.z) || !inside(h.x + ix * 0.9, h.z + iz * 0.9)) continue;
    botSteer(ix, iz, 0.3); botTap('Space'); st.rollThroughs = (st.rollThroughs || 0) + 1; return true;
  }
  return false;
}

function level2Walk() {
  const st = walkReel(); st.map = 'level2';
  const inner = st.update;
  st.update = (dt) => {
    inner(dt);
    if (st.status === 'running') rollThrough(st);
    if (st.status === 'pass' && st.result && st.result.deathsOk === undefined) { st.result.deathsOk = G.deaths <= MAX_DEATHS_L2; st.result.rollThroughs = st.rollThroughs || 0; st.result.level = G.level; st.result.stubWorld = !!G.world.stub; }
  };
  return st;
}

function campaignReel() {
  const st = { name: 'campaign', status: 'running', log: [], t: 0, result: null, legs: [] };
  let inner = walkReel(), lvl = G.level, card = false, d0 = 0, k0 = 0;
  const leg = (status) => ({ level: lvl, status, reelT: +inner.t.toFixed(1), gameTime: +(G.time - G.runStart).toFixed(1), deaths: G.deaths - d0, kills: G.stats.kills - k0, coins: G.coins, slots: G.slots.join(','), taken: (inner.taken || []).join(','), keyShots: inner.keyShots, mouseShots: inner.mouseShots });
  st.update = (dt) => {
    if (st.status !== 'running') return;
    st.t += dt;
    if (G.phase === 'card') {
      if (!card) { card = true; resetBotInput(); st.legs.push(leg('goal')); st.log.push(`level ${lvl} goal at ${G.levelTimes[0]} s game time, card shown`); }
      return;
    }
    if (G.level !== lvl) {
      lvl = G.level; card = false; d0 = G.deaths; k0 = G.stats.kills; inner = walkReel();
      st.log.push(`level ${lvl} start: slots ${G.slots.join(',')}, power ${G.power}, coins ${G.coins}, hp ${G.hero ? Math.round(G.hero.hp) : 0}${G.world.stub ? ' (stub world)' : ''}`);
    }
    inner.update(dt);
    if (lvl === 2 && inner.status === 'running') rollThrough(st);
    for (const l of inner.log.splice(0)) st.log.push(`L${lvl} ${l}`);
    if (st.log.length > 60) st.log.splice(0, st.log.length - 60);
    if (inner.status === 'fail') { st.status = 'fail'; st.legs.push(leg('fail')); st.result = { legs: st.legs }; return; }
    if (inner.status === 'pass' && lvl === 2) {
      st.status = 'pass'; st.legs.push(leg('goal'));
      st.result = { legs: st.legs, total: { time: +(G.winTime || 0).toFixed(1), coins: G.coins, deaths: G.deaths, kills: G.stats.kills }, levelTimes: G.levelTimes.slice(), rollThroughs: st.rollThroughs || 0, resultCard: G.phase === 'win', deathsL2Ok: st.legs[st.legs.length - 1].deaths <= MAX_DEATHS_L2, stubWorld: !!G.world.stub };
    } else if (inner.status === 'pass' && lvl === 1) { st.status = 'fail'; st.log.push('level 1 ended on a result card: no campaign transition'); st.result = { legs: st.legs }; }
  };
  return st;
}

/** The reel for `name` on this map, or null to let reels.js start it. */
export function startL2Reel(name, map) {
  if (name === 'campaign') return campaignReel();
  if (name === 'walk' && map === 'level2') return level2Walk();
  return null;
}
