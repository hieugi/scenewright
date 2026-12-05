// Shared state of Sunset Pass: one exported `G` object and one event bus. Every module reads and writes G; events go
// through `bus` (game-core createBus). Bus events used across modules:
//   hit {m, amount, element, x, z}        kill {m, x, z, kind}           drop {kind, x, z}      pickup {kind, p}
//   skillGained {id, slots}               skillLost {id, slots}          hurt {amount, source, x, z}
//   roll {x, z}   cast {id, phase:'start'|'release'|'cancel'}          checkpoint {i}          trap {kind, x, z}
//   bossPhase {phase}   win {coins, time, deaths}   death {}   respawn {i}   swing {combo}   step {x, z}
import { createBus, mulberry32 } from './lib/game-core.js';

export const PI = Math.PI, TAU = Math.PI * 2, HPI = Math.PI / 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, l, dt) => b + (a - b) * Math.exp(-l * dt);
export const easeOut = (t) => 1 - Math.pow(1 - sat(t), 3);
export const easeIn = (t) => { t = sat(t); return t * t * t; };
export const easeInOut = (t) => { t = sat(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export function angDiff(a, b) { let d = (b - a) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; }
export function dist2(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; }
export function swapRemove(arr, i) { const last = arr.pop(); if (i < arr.length) arr[i] = last; }

// URL parameters (query string; `#k=v` also accepted so a page can be re-opened with the same flags).
function readParams() {
  const o = {};
  try {
    const src = [location.search.replace(/^\?/, ''), location.hash.replace(/^#/, '')].join('&');
    for (const kv of src.split('&')) { if (!kv) continue; const i = kv.indexOf('='); const k = i < 0 ? kv : kv.slice(0, i); o[k] = i < 0 ? '1' : decodeURIComponent(kv.slice(i + 1)); }
  } catch (e) { /* no location in tests */ }
  return o;
}
const P = readParams();
const seedStr = P.seed || '13';
let seedNum = 0; for (const ch of seedStr) seedNum = (Math.imul(seedNum, 31) + ch.charCodeAt(0)) | 0;

export const bus = createBus({ onError: (name, err) => { G.errors.push(`bus ${name}: ${err && err.message || err}`); console.error('[bus]', name, err); } });

export const G = {
  phase: 'boot',          // boot | play | dead | win | paused
  time: 0,                // game clock (scaled by the time-scale stack)
  realTime: 0,
  timeScale: 1,
  hero: null,             // set by game.js
  monsters: [],           // live monsters (monsters.js); each { kind, x, y, z, yaw, hp, maxHp, r, h, dead, flash, ... }
  projectiles: [],        // projectiles.js
  pickups: [],            // pickups (game.js)
  traps: [],              // traps.js
  slots: ['sword'],       // skill ids, oldest first (FIFO); max 3
  activeSlot: 0,          // index into slots
  power: 0,               // 0..3 stacks, lost on death
  coins: 0,
  deaths: 0,
  checkpoint: 0,
  runStart: 0,
  bossDefeated: false,
  bus,
  rng: mulberry32(seedNum >>> 0),
  seed: seedNum >>> 0,
  flags: {
    hud: P.hud === '1', manual: P.manual === '1', check: P.check === '1', clay: P.clay === '1', nodof: P.nodof === '1',
    god: P.god === '1', view: P.view || '', cp: P.cp !== undefined ? clamp(+P.cp | 0, 0, 3) : -1, reel: P.reel || '',
    audio: P.audio !== '0', newgame: P.newgame !== undefined, save: P.save === '1', q: P.q || 'auto', seed: seedStr,
  },
  params: P,
  errors: [],
  stats: {                // counters read by __check().gameplay
    projectilesThroughObstacles: 0, trapHitsWhileRolling: 0, trapBlockedByRoll: 0, heroOutsideCorridor: 0,
    monstersInsideObstacles: 0, kills: 0, hits: 0, hurts: 0, swings: 0, rolls: 0,
    // boss room and staff effects (user notes 2026-11-27): steps / events that must stay 0
    bossBeforeEntry: 0, bossOutsideRoom: 0, shotsThroughBarrier: 0, heroLeftRoomDuringFight: 0, statusStacked: 0, bossStatusApplied: 0,
  },
  world: null,            // world.js result
};
