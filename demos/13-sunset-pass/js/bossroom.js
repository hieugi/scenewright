// Boss room (user notes 2026-11-27, both levels). world.arena.room = { a0, a1, b0, b1, style, gates: [{ a, b0, b1, side,
// y, o }] } in road space (a up the screen, b to the right; world.js / l2-level.js lay it out, the gate boxes `o` start
// off). Rules:
//   - the boss is not in the world (not drawn, no AI, no collider) until the hero is 1 u inside the room; then it rises
//     (the golem's intro, short) and every exit closes AT ONCE: the gate boxes become solid for movement and projectiles,
//     and projectiles.js stops anything that crosses the room's edge while it is sealed (lobs over a gate, shots over
//     the low garden walls), so nothing is fired in or out;
//   - the boss and its summons are held inside the room (a clamp after every step; the gates and walls already do it);
//   - the boss dies → the gates sink (animation, sound) and the goal is open;
//   - the hero dies → the gates open; at the respawn the boss leaves the world keeping its damage (monsters.js heals it at
//     most 15 %), its summons vanish, and it comes back when the hero re-enters.
// Look: level 1 a line of stone slabs with glowing runes rising out of the paving (their tops lie flush in the paving
// while open); level 2 an iron gate wound with bramble rising out of a slot in the flagstones, two lamps on top. One
// PartBatch per part (≤ 3 draw calls a level), one light per gate while closed.
// Checks (G.stats, steps or events, must stay 0): bossBeforeEntry, bossOutsideRoom, shotsThroughBarrier,
// heroLeftRoomDuringFight; info in G.bossRoom (state, seals, opens, entries).
import { G, bus, clamp, sat, smooth, lerp } from './state.js';
import { PartBatch, xf, MS } from './actors.js';
import { COL } from './look.js';
import { L, mulC, mixC } from './soup.js';
import { P2 } from './l2/l2-common.js';
import { fxDust, fxSparks, fxGlow, addLightSource, removeLightSource } from './fx.js';
import { addTrauma } from './render.js';
import { sfx } from './audio.js';
import { spawnEncounter } from './monsters.js';

const SQ = Math.SQRT1_2;
const toAB = (x, z) => [-(x + z) * SQ, (x - z) * SQ];
const toW = (a, b) => [(b - a) * SQ, (-a - b) * SQ];
export const ROOM = { enter: 1.0, close: 0.3, open: 1.1 };

const BR = G.bossRoom = {
  W: null, room: null, state: 'none', sealed: false, k: 0, entered: false, owned: false, disabled: false, boss: null, stash: null,
  seals: 0, opens: 0, entries: 0, lights: [], t: 0,
  edge: { kind: 'bossEdge', id: -1, y0: -99, y1: 99, proj: true, move: false },
  inside(x, z, m = 0) { const r = BR.room; if (!r) return false; const [a, b] = toAB(x, z); return a >= r.a0 + m && a <= r.a1 - m && b >= r.b0 + m && b <= r.b1 - m; },
};

function init(W) {
  for (const l of BR.lights) removeLightSource(l);
  Object.assign(BR, { W, room: (W.arena && W.arena.room) || null, state: 'open', sealed: false, k: 0, entered: false, owned: false, disabled: false, boss: null, stash: null, lights: [], t: 0 });
  if (!BR.room) { BR.state = 'none'; return; }
  for (const g of BR.room.gates) {
    setSolid(g, false);
    const [x, z] = toW(g.a, (g.b0 + g.b1) / 2), st = BR.room.style === 'bramble';
    g.cx = x; g.cz = z;
    const l = addLightSource({ x, y: g.y + (st ? 2.7 : 2.2), z, color: st ? 0xffb868 : 0xff9a48, intensity: 0, range: st ? 7 : 9, flicker: 1, kind: 'bossGate' });
    BR.lights.push(l); g.light = l;
    // per-piece rise delays (stagger), fixed per gate
    const w = st ? 0.95 : 0.98, n = Math.max(1, Math.round((g.b1 - g.b0) / w));
    g.n = n; g.w = (g.b1 - g.b0) / n; g.d = []; g.sy = [];
    for (let i = 0; i < n; i++) { const h = Math.abs(Math.sin(i * 12.9898 + g.a * 78.233)) % 1; g.d.push(h * 0.35); g.sy.push(st ? 1 : 0.9 + 0.15 * ((i * 7 + 3) % 5) / 4); }
  }
}
function setSolid(g, on) { g.o.move = on; g.o.proj = on; }
const bossEnc = () => BR.W.encounters.find((e) => e.boss);

function seal() {
  const h = G.hero;
  BR.state = 'sealed'; BR.sealed = true; BR.entered = true; BR.seals++; BR.entries++; BR.t = 0;
  for (const g of BR.room.gates) {
    setSolid(g, true);
    fxDust(g.cx, g.y, g.cz, 14, { size: 0.6, speed: 3 });
    sfx(BR.room.style === 'bramble' ? 'spikeUp' : 'boulderImpact', g.cx, g.cz);
  }
  sfx('boulderRumble', h.x, h.z); addTrauma(0.4);
  // anything standing in a gate line is pushed to its side by the next resolve; the boss comes in now
  let m = BR.stash;
  if (m) { BR.stash = null; G.monsters.push(m); }
  else {
    const e = bossEnc(); e.done = false;
    m = spawnEncounter(e).find((q) => q.boss) || null; BR.owned = true;
  }
  if (m) { BR.boss = m; m.forceWake = true; m.st = 'dormant'; m.stT = 0; m.yOff = -(m.h * (m.scale || 1)) * 0.95; m.vx = m.vz = m.kx = m.kz = 0; m.dead = false; }
  bus.emit('bossRoom', { state: 'sealed', entries: BR.entries });
  bus.emit('tip', { text: 'The way out is sealed.', key: 'bossroom:sealed', dur: 2.6, prio: 3 });
}
function openGates(why) {
  BR.state = why === 'win' ? 'cleared' : 'opening'; BR.sealed = false; BR.opens++; BR.t = 0;
  for (const g of BR.room.gates) { setSolid(g, false); fxDust(g.cx, g.y, g.cz, 12, { size: 0.55, speed: 2.4 }); }
  // arrows stuck in a gate drop with it
  for (const p of G.projectiles) if (p.onGate && (p.grounded || p.blocked)) p.stuckT = 99;
  const g0 = BR.room.gates[BR.room.gates.length - 1];
  sfx('boulderRumble', g0.cx, g0.cz, { pitch: 0.8 }); if (why === 'win') sfx('checkpoint', g0.cx, g0.cz);
  bus.emit('bossRoom', { state: BR.state, why });
}
bus.on('death', () => { if (BR.sealed) openGates('death'); });
// after monsters.js has reset the boss (respawn listener registered first): out of the world until the next entry
bus.on('respawn', () => {
  if (!BR.room) return;
  const m = BR.boss, i = m ? G.monsters.indexOf(m) : -1;
  if (i >= 0 && !G.bossDefeated) { G.monsters.splice(i, 1); BR.stash = m; m.forceWake = false; m.burn = null; m.slowT = 0; m.pushT = 0; }
  if (G.boss === m) G.boss = null;
  BR.entered = false; if (BR.state !== 'cleared') { BR.state = 'open'; BR.sealed = false; for (const g of BR.room.gates) setSolid(g, false); }
});

/** Per step, after monsters and projectiles (main.js). */
export function updateBossRoom(dt) {
  if (G.world !== BR.W) init(G.world);
  if (!BR.room) return;
  BR.t += dt;
  const h = G.hero, alive = h && !h.dead && G.phase === 'play', e = bossEnc();
  // a reel that staged its own boss (encounters marked done, boss spawned directly) runs without the room
  BR.disabled = !BR.owned && !!(e && e.done);
  if (!e) BR.disabled = true;
  if (!BR.disabled && BR.state === 'open' && !G.bossDefeated && alive && BR.inside(h.x, h.z, ROOM.enter)) seal();
  if (G.bossDefeated && BR.state !== 'cleared') openGates('win');           // also a kill landing while the gates were opening
  // gate animation (k: 0 open, 1 closed)
  const want = BR.sealed ? 1 : 0;
  BR.k = want > BR.k ? Math.min(1, BR.k + dt / ROOM.close) : Math.max(0, BR.k - dt / ROOM.open);
  if (BR.state === 'opening' && BR.k <= 0) BR.state = 'open';
  if (BR.k > 0 && BR.k < 1 && Math.random() < 0.5) for (const g of BR.room.gates) { const [x, z] = toW(g.a, lerp(g.b0, g.b1, Math.random())); fxDust(x, g.y, z, 1, { size: 0.4, speed: 1.2 }); }
  for (const g of BR.room.gates) if (g.light) g.light.intensity = (BR.room.style === 'bramble' ? 5 : 6) * smooth(0, 1, BR.k) * (0.85 + 0.15 * Math.sin(G.time * 5 + g.a));
  if (BR.disabled) return;
  // the boss and its summons: checked against the room (before the clamp), then held inside it (margin 0.6 r, the
  // corridor's own push, so the clamp only acts where a gap would let a body through)
  const S = G.stats, r = BR.room;
  for (const m of G.monsters) {
    if (m.dead || !(m.boss || m.summoned)) continue;
    if (!BR.entered) { if (m.boss) S.bossBeforeEntry++; continue; }
    if (m.st === 'appear' && m.noCollide) continue;
    if (!BR.inside(m.x, m.z, 0)) S.bossOutsideRoom++;
    const [a, b] = toAB(m.x, m.z), mr = 0.6 * Math.min(m.r || 0.5, 1.6), ca = clamp(a, r.a0 + mr, r.a1 - mr), cb = clamp(b, r.b0 + mr, r.b1 - mr);
    if (ca !== a || cb !== b) { const [x, z] = toW(ca, cb); m.x = x; m.z = z; m.kx = m.kz = 0; m.pvx = m.pvz = 0; BR.leashed = (BR.leashed || 0) + 1; }
  }
  if (BR.sealed && alive && !BR.inside(h.x, h.z, 0)) S.heroLeftRoomDuringFight++;
  // independent watch on projectiles: a live one whose side of the room changed while sealed
  for (const p of G.projectiles) {
    if (p.delay > 0) continue;
    if (p._obs === undefined) p._obs = BR.inside(p.ox !== undefined ? p.ox : p.x, p.oz !== undefined ? p.oz : p.z);
    const s = BR.inside(p.x, p.z);
    if (s !== p._obs) { if (BR.sealed) { S.shotsThroughBarrier++; if (G.errors.length < 50) G.errors.push(`projectile ${p.kind} crossed the sealed boss room at ${p.x.toFixed(1)},${p.z.toFixed(1)}`); } p._obs = s; }
  }
}
export function bossRoomInfo() {
  return { state: BR.state, sealed: BR.sealed, entered: BR.entered, disabled: BR.disabled, seals: BR.seals, opens: BR.opens, entries: BR.entries, k: +BR.k.toFixed(2), stashed: !!BR.stash, leashed: BR.leashed || 0, room: BR.room ? { a0: BR.room.a0, a1: BR.room.a1, b0: BR.room.b0, b1: BR.room.b1, style: BR.room.style } : null };
}

// ============================================================================================ drawing
let B = null;
function build() {
  const st = COL.stone, sd = COL.stoneD;
  B = {
    // level 1: a stone slab 1 u wide, 3 u tall, base at y 0, with a chamfered cap and a rune socket on both faces
    slab: new PartBatch((S) => {
      S.box(0.9, 2.86, 0.56, 0, 1.43, 0, mixC(st, sd, 0.25), { l: L.mason, jit: 0.05 });
      for (const s of [-1, 1]) S.box(0.06, 2.6, 0.5, s * 0.46, 1.3, 0, sd, { l: L.mason, jit: 0.03 });
      S.box(0.96, 0.18, 0.62, 0, 2.95, 0, mulC(sd, 0.92), { l: L.mason, jit: 0.04 });
      for (const s of [-1, 1]) S.box(0.44, 0.9, 0.04, 0, 1.6, s * 0.29, mulC(sd, 0.7), { l: L.mason, jit: 0 });
    }, 48, { shadow: true, rad: 1.6, name: 'bossroom.slab' }),
    rune: new PartBatch((S) => {
      const c = [1, 0.62, 0.3];
      for (const s of [-1, 1]) {
        const zf = s * 0.315;
        S.box(0.07, 0.62, 0.03, 0, 1.6, zf, c, { emis: 1, jit: 0 });
        S.box(0.26, 0.06, 0.03, 0.05, 1.82, zf, c, { emis: 1, jit: 0, r: [0, 0, 0.55] });
        S.box(0.26, 0.06, 0.03, -0.05, 1.42, zf, c, { emis: 1, jit: 0, r: [0, 0, 0.55] });
        S.box(0.06, 0.06, 0.03, 0, 1.18, zf, c, { emis: 1, jit: 0 });
      }
    }, 48, { shadow: false, rad: 0.5, name: 'bossroom.rune' }),
    // level 2: one panel of an iron gate wound with bramble (1 u wide, base at y 0), the slot it rises from, a lamp
    gate: new PartBatch((S) => {
      const iron = P2.iron, vine = mixC(P2.hedge, P2.bark, 0.35), thorn = mixC(P2.plumeB, P2.bark, 0.3), leaf = P2.leafy;
      for (const x of [-0.25, 0.25]) { S.box(0.08, 2.5, 0.08, x, 1.25, 0, iron, { l: L.metal, jit: 0, rough: 0.5 }); S.cone(0.075, 0.26, x, 2.62, 0, iron, { n: 4, l: L.metal }); }
      for (const y of [0.45, 2.1]) S.box(1.0, 0.07, 0.1, 0, y, 0, iron, { l: L.metal, jit: 0 });
      const pts = [[-0.5, 0.15, 0.05], [-0.2, 0.75, -0.06], [0.15, 1.2, 0.07], [-0.1, 1.75, -0.05], [0.3, 2.25, 0.06], [0.5, 2.45, 0]];
      for (let i = 0; i < pts.length - 1; i++) {
        S.seg(pts[i], pts[i + 1], 0.07, 0.055, vine, { n: 4, l: L.wood });
        const [x0, y0, z0] = pts[i], [x1, y1, z1] = pts[i + 1], mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
        for (const s of [-1, 1]) S.cone(0.028, 0.13, mx + 0.03 * s, my, mz + s * 0.07, thorn, { n: 3, r: [s * 1.5708, 0, 0] });
        S.box(0.2, 0.04, 0.14, mx + 0.08, my + 0.06, mz - 0.08, leaf, { jit: 0.03, r: [0.3, 0.5, 0.2] }); S.box(0.16, 0.04, 0.12, mx - 0.1, my - 0.05, mz + 0.08, leaf, { jit: 0.03, r: [-0.3, 1.2, 0.3] });
      }
    }, 24, { shadow: true, rad: 1.4, name: 'bossroom.gate' }),
    slot: new PartBatch((S) => {
      S.box(0.98, 0.04, 0.3, 0, 0, 0, P2.iron, { l: L.metal, jit: 0 });
      for (const x of [-0.4, 0.4]) S.box(0.06, 0.02, 0.06, x, 0.025, 0, mulC(P2.iron, 2.2), { l: L.metal, jit: 0 });
    }, 24, { shadow: false, rad: 0.5, name: 'bossroom.slot' }),
    lamp: new PartBatch((S) => {
      S.box(0.22, 0.28, 0.22, 0, 0, 0, P2.lampHot, { emis: 0.8, jit: 0 });
      S.box(0.3, 0.06, 0.3, 0, 0.17, 0, P2.iron, { l: L.metal, jit: 0 }); S.box(0.3, 0.05, 0.3, 0, -0.16, 0, P2.iron, { l: L.metal, jit: 0 });
    }, 8, { shadow: false, rad: 0.2, name: 'bossroom.lamp' }),
  };
}
/** Draw the gates (main.js renderAll, between beginParts and endParts). */
export function drawBossRoom() {
  if (!BR.room || BR.W !== G.world) return;
  if (!B) build();
  const W = BR.W, h = G.hero, stone = BR.room.style !== 'bramble', yaw = Math.PI / 4;
  const pulse = 0.8 + 0.2 * Math.sin(G.time * 4), k = BR.k;
  for (const g of BR.room.gates) {
    if (h && Math.hypot(g.cx - h.x, g.cz - h.z) > 46) continue;
    for (let i = 0; i < g.n; i++) {
      const b = g.b0 + (i + 0.5) * g.w, [x, z] = toW(g.a, b), gy = W.heightAt(x, z);
      const ki = smooth(0, 1, (k * (1 + 0.35) - g.d[i]) / 1.0);         // staggered rise / sink
      const shake = ki > 0.02 && ki < 0.98 ? (Math.random() - 0.5) * 0.06 : 0;
      if (stone) {
        const H = 3.04 * g.sy[i], y = gy - (H - 0.08) * (1 - ki);
        B.slab.put(xf(MS[30], null, x + shake, y, z, 0, yaw, 0, g.w / 0.96, g.sy[i], 1), 0, null);
        const rk = ki * (BR.sealed ? pulse : 0.5);
        B.rune.put(xf(MS[31], null, x + shake, y, z, 0, yaw, 0, g.w / 0.96, g.sy[i], 1), 0, rk > 0.01 ? [0.25 + 2.3 * rk, 0.15 + 1.15 * rk, 0.08 + 0.4 * rk] : [0.18, 0.11, 0.06]);
      } else {
        const y = gy - 2.82 * (1 - ki);
        if (ki > 0.005) B.gate.put(xf(MS[30], null, x + shake, y, z, 0, yaw, 0, g.w, 1, 1), 0, null);
        B.slot.put(xf(MS[31], null, x, gy + 0.075, z, 0, yaw, 0, g.w, 1, 1), 0, null);
      }
    }
    if (!stone && k > 0.005) for (const s of [-1, 1]) {
      const [x, z] = toW(g.a, (g.b0 + g.b1) / 2 + s * (g.b1 - g.b0) * 0.28), y = W.heightAt(x, z) - 2.82 * (1 - smooth(0, 1, k)) + 2.72;
      const lk = smooth(0, 1, k) * pulse;
      B.lamp.put(xf(MS[32], null, x, y, z, 0, yaw, 0), 0, [0.3 + 2.2 * lk, 0.25 + 1.7 * lk, 0.15 + 0.9 * lk]);
    }
    if (BR.sealed && stone && Math.random() < 0.08) { const [x, z] = toW(g.a, lerp(g.b0, g.b1, Math.random())); fxGlow(x, g.y + 1.6, z, 0.35, [2.2, 1.1, 0.4], 0.4, { vy: 0.4 }); }
    if (BR.sealed && !stone && Math.random() < 0.05) { const [x, z] = toW(g.a, lerp(g.b0, g.b1, Math.random())); fxSparks(x, g.y + 2.5, z, 1, [2.2, 1.6, 0.8], { speed: 0.8, size: 0.05 }); }
  }
}
