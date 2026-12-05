// Boot, robust frame loop, URL parameters, page lifecycle and the check API (scenewright-director conventions.md §1–4, §9).
// Game logic runs in fixed steps of 1/120 s (game-core fixedStepper); rendering once per animation frame.
// Maps (?map=): none = level 1 "Sunset Pass" (a normal run goes on into level 2 on the same page: a pixel title card
// "Moonlit Garden" covers the swap; coins, skills, power, deaths and the clock carry over, HP refills), `level2` =
// "Moonlit Garden" alone with the starting kit, `sandbox2` = the level-2 object sandbox. Level 2 comes from
// js/l2/l2-level.js `buildLevel2(scene)`; if that module or export is missing the level-1 road is used under the
// night light (console warning), so the game flow still runs.
import * as THREE from 'three';
import { G, bus, clamp } from './state.js';
import { clampDt, fixedStepper } from './lib/game-core.js';
import { initLook, SH } from './look.js';
import { R, CAM, initRenderer, resizeRenderer, applyCamera, renderFrame, updateShake, worldToScreen, setZoom } from './render.js';
import { buildWorld } from './world.js';
import { buildWorldMeshes } from './worldmesh.js';
import { initFX, updateFX, addLightSource, LT, fxCount } from './fx.js';
import { initKits, setActorScene, beginParts, endParts, poseHero, updateDebris, debrisCount, PartBatch, clearDebris } from './actors.js';
import { initProjectiles, updateProjectiles, drawProjectiles } from './projectiles.js';
import { initGame, createHero, gameStep, updateCamera, drawPickups, TS, INPUT, inputKey, inputPointer, inputButton, clearInput, gainSkill, SKILLS, damageHero, spawnPickup } from './game.js';
import { updateMonsters, drawMonsters, spawnEncounter, MONSTERS, monsterCounts, resetMonstersForLevel, brambleInfo } from './monsters.js';
import { initTraps, updateTraps, drawTraps } from './traps.js';
import { updateBossRoom, drawBossRoom, bossRoomInfo } from './bossroom.js';
import { initHUD, drawHUD, hudInfo } from './hud.js';
import { initAudio, updateAudio, setPaused, audioInfo } from './audio.js';
import { wantTitle } from './screens.js';
import { lightInfo } from './fx.js';
import { startReel } from './reels.js';
import { startL2Reel } from './reels-l2.js';
import { buildSandbox, drawL2Hud } from './l2/l2-sandbox.js';
import { applyNightLight } from './l2/l2-light.js';
import { moonCentre } from './l2/l2-water.js';

// Level 2 object sandbox (?map=sandbox2): its own world (l2/), night light, minimal HUD; level 1 is untouched without it.
const MAP = G.params.map === 'sandbox2' ? 'sandbox2' : G.params.map === 'level2' ? 'level2' : 'level1';
const L2 = MAP === 'sandbox2';
// Campaign: level 1 leads into level 2 in a normal run and in ?reel=campaign; level-1 reels, views and ?campaign=0 end
// at the temple gate as before.
const CAMPAIGN = MAP === 'level1' && (G.flags.reel === 'campaign' || (!G.flags.reel && !G.flags.view && G.params.campaign !== '0'));
G.level = MAP === 'level2' ? 2 : 1; G.map = MAP; G.levelTimes = [];
const L2STATE = { mod: null, error: '', stub: false, checks: null };
async function loadLevel2Module() {
  try {
    const m = await import('./l2/l2-level.js');
    if (typeof m.buildLevel2 !== 'function') throw new Error('js/l2/l2-level.js does not export buildLevel2');
    L2STATE.mod = m;
  } catch (e) {
    L2STATE.error = String(e && e.message || e);
    console.warn(`[level2] export buildLevel2 from js/l2/l2-level.js is not available (${L2STATE.error}); using the level-1 road under the night light`);
  }
}

const H = 1 / 120;
const stepper = fixedStepper(H, 8);
const SUBS = {};                     // subsystem error counters; a subsystem that keeps failing is disabled alone
function guard(name, fn) {
  const s = SUBS[name] || (SUBS[name] = { errors: 0, off: false });
  if (s.off) return;
  try { fn(); } catch (e) {
    s.errors++; if (G.errors.length < 50) G.errors.push(`${name}: ${e && e.message || e}`); console.error(`[${name}]`, e);
    if (s.errors > 30) { s.off = true; console.warn(`${name} disabled after repeated errors`); }
  }
}
let reel = null;

// ------------------------------------------------------------------------------------------- simulation
let lastGameTime = 0;
function simStep(h) {
  G.realTime += h;
  const sc = G.phase === 'paused' || G.phase === 'boot' || G.phase === 'title' || G.phase === 'card' ? 0 : TS.value();
  guard('level', () => updateLevelCard(h));
  G.timeScale = sc;
  const dt = h * sc;
  G.time += dt; SH.uTime.value = G.time;
  if (reel) guard('reel', () => reel.update(h));
  if (dt > 0) {
    guard('game', () => gameStep(dt, h));
    guard('monsters', () => updateMonsters(dt));
    guard('projectiles', () => updateProjectiles(dt));
    guard('traps', () => updateTraps(dt));
    guard('bossroom', () => updateBossRoom(dt));
  }
  // the camera follows per step (real time), so pointer aim maps through the same camera the bot projected with
  guard('camera', () => { camFrame(h, false); updateShake(h); applyCamera(); });
}
// Level-2 framing (round 2): the follow target is pushed toward the screen bottom so the hero sits above centre and
// ~60 % of the visible road lies ahead when the road runs down-screen; the bottom band under the skill bar is dead
// space. The offset is removed before the follow and put back after it, so the damping in game.js never accumulates it.
const CAMOFF = { x: 0, z: 0 }, _rq = {};
function camFrame(rdt, snap) {
  CAM.x -= CAMOFF.x; CAM.z -= CAMOFF.z;
  updateCamera(rdt, snap);
  const h = G.hero, W = G.world;
  let tx = 0, tz = 0;
  if (G.level === 2 && h && W && !CAM.lock && !CAM.override && !L2 && G.params.camoff !== '0') {   // ?camoff=0: test A/B
    W.roadAtT(Math.min(1, W.roadT(h.x, h.z) + 0.012), _rq);
    let fx = _rq.x - h.x, fz = _rq.z - h.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
    const dx = Math.sin(CAM.yaw), dz = Math.cos(CAM.yaw);          // ground direction toward the screen bottom
    const d = fx * dx + fz * dz, k = (CAM.base || 22) / (CAM.zoom || 1.25) / 17.6;   // d: +1 road runs down-screen, −1 up
    // down-screen road: hero well above centre (the road ahead clears the skill bar); up-screen road: hero a little
    // below centre (more road ahead at the top, the passed road under the skill bar)
    const amt = (d >= 0 ? 0.6 + 2.8 * d : 0.6 + 1.8 * d) * k;
    tx = dx * amt; tz = dz * amt;
  }
  const a = snap ? 1 : 1 - Math.exp(-3 * rdt);
  CAMOFF.x += (tx - CAMOFF.x) * a; CAMOFF.z += (tz - CAMOFF.z) * a;
  if (!CAM.lock) { CAM.x += CAMOFF.x; CAM.z += CAMOFF.z; } else { CAMOFF.x = CAMOFF.z = 0; }
  // round 3 (L2): the hero never sinks into the bottom quarter (the skill bar): push the target down-screen if needed
  if (G.level === 2 && h && !CAM.lock && !CAM.override && !L2 && CAM.up && CAM.base) {
    const vh = CAM.base / (CAM.zoom || 1.25), v = (h.x - CAM.x) * CAM.up.x + (h.y + 0.8 - CAM.y) * CAM.up.y + (h.z - CAM.z) * CAM.up.z, lim = -0.22 * vh;
    if (v < lim) { const Lm = (lim - v) / Math.max(0.3, Math.sin(CAM.pitch)); CAM.x += Math.sin(CAM.yaw) * Lm; CAM.z += Math.cos(CAM.yaw) * Lm; CAMOFF.x += Math.sin(CAM.yaw) * Lm; CAMOFF.z += Math.cos(CAM.yaw) * Lm; }
  }
}
function renderAll(rdt) {
  const gdt = Math.max(0, G.time - lastGameTime); lastGameTime = G.time;
  guard('parts', () => {
    beginParts();
    if (G.hero) poseHero(G.hero);
    drawMonsters(); drawProjectiles(gdt); drawPickups(); drawTraps(); drawBossRoom();
    updateDebris(gdt, G.world.heightAt);
    endParts();
  });
  guard('fx', () => updateFX(gdt, CAM.x, CAM.z));
  guard('render', () => { R.fade = Math.min(1, R.fade + rdt * 2.5); applyCamera(); renderFrame(); });
  guard('hud', () => (L2 ? drawL2Hud(rdt) : drawHUD(rdt)));
  guard('audio', () => updateAudio(rdt));
  perfHUD(rdt);
}

// ------------------------------------------------------------------------------------------- loop + lifecycle
let rafId = 0, last = 0;
function frame(now) {
  rafId = requestAnimationFrame(frame);
  const rdt = clampDt((now - last) / 1000); last = now;
  stepper.step(rdt, simStep);
  renderAll(rdt);
  autoQuality(rdt);
}
function syncLoop() {
  const run = !document.hidden && !G.flags.manual;
  if (run && !rafId) { last = performance.now(); rafId = requestAnimationFrame(frame); }
  if (!run && rafId) { cancelAnimationFrame(rafId); rafId = 0; if (G.world) renderAll(0); }
}

// ------------------------------------------------------------------------------------------- perf HUD + quality
const PERF = { frames: [], hitches: 0, longest: 0, gpu: '', el: null, on: false, acc: 0 };
function perfHUD(rdt) {
  if (rdt > 0) { PERF.frames.push(rdt); if (rdt > 0.1) PERF.hitches++; PERF.longest = Math.max(PERF.longest, rdt); }
  let sum = 0; while (PERF.frames.length > 1) { sum = PERF.frames.reduce((a, b) => a + b, 0); if (sum > 4) PERF.frames.shift(); else break; }
  if (!PERF.on || !PERF.el) return;
  PERF.acc += rdt; if (PERF.acc < 0.25) return; PERF.acc = 0;
  const n = PERF.frames.length, avg = n ? sum / n : 0, sorted = PERF.frames.slice().sort((a, b) => a - b), p95 = sorted[Math.floor(n * 0.95)] || 0;
  PERF.el.textContent = `${avg ? (1 / avg).toFixed(0) : '--'} fps  p95 ${(p95 * 1000).toFixed(1)} ms  max ${(PERF.longest * 1000).toFixed(0)} ms  hitches ${PERF.hitches}\n` +
    `internal ${R.iw}x${R.ih}  display ${R.dw}x${R.dh}  q ${R.quality.toFixed(2)}${G.flags.q !== 'auto' ? ' (locked)' : ''}\n` +
    `calls ${R.info.calls}  tris ${(R.info.triangles / 1000).toFixed(1)}k  programs ${R.info.programs}\n` +
    `monsters ${G.monsters.length}  proj ${G.projectiles.length}  fx ${fxCount()}  debris ${debrisCount()}\n${PERF.gpu}`;
}
let qAcc = 0, qFrames = 0, qSlow = 0, qFast = 0;
function autoQuality(rdt) {
  if (G.flags.q !== 'auto' || document.hidden || rdt <= 0) return;
  qAcc += rdt; qFrames++;
  if (qAcc < 2) return;
  const ms = qAcc / qFrames * 1000; qAcc = 0; qFrames = 0;
  if (ms > 22) { qSlow++; qFast = 0; } else { qSlow = 0; qFast = ms < 17.5 ? qFast + 1 : 0; }
  if (qSlow >= 2 && R.quality > 0.6) { R.quality = Math.max(0.6, R.quality - 0.15); resizeRenderer(true); qSlow = 0; }
  else if (qFast >= 4 && R.quality < 1) { R.quality = Math.min(1, R.quality + 0.15); resizeRenderer(true); qFast = 0; }
}

// ------------------------------------------------------------------------------------------- check API
function inView(x, y, z) { const s = worldToScreen(x, y, z); return s.inView; }
function gameplayCheck() {
  const W = G.world, h = G.hero;
  const ranged = W.encounters.filter((e) => e.ranged && !e.boss).map((e) => ({ id: e.id, cover: e.cover.map((id) => { const o = W.obstacles[id]; return +Math.hypot(o.x - e.x, o.z - e.z).toFixed(2); }) }));
  return {
    phase: G.phase, t: +G.time.toFixed(2), slots: G.slots.slice(), activeSlot: G.activeSlot, active: G.slots[G.activeSlot], power: G.power,
    hp: h ? Math.round(h.hp) : 0, coins: G.coins, deaths: G.deaths, checkpoint: G.checkpoint, roadT: h ? +W.roadT(h.x, h.z).toFixed(4) : 0,
    heroOutsideCorridor: G.stats.heroOutsideCorridor, monstersInsideObstacles: G.stats.monstersInsideObstacles,
    projectilesThroughObstacles: G.stats.projectilesThroughObstacles, trapHitsWhileRolling: G.stats.trapHitsWhileRolling, trapBlockedByRoll: G.stats.trapBlockedByRoll,
    // boss room and staff effects (user notes 2026-11-27): all must stay 0
    bossBeforeEntry: G.stats.bossBeforeEntry, bossOutsideRoom: G.stats.bossOutsideRoom, shotsThroughBarrier: G.stats.shotsThroughBarrier, heroLeftRoomDuringFight: G.stats.heroLeftRoomDuringFight,
    statusStacked: G.stats.statusStacked, bossStatusApplied: G.stats.bossStatusApplied,
    bossRoom: { ...bossRoomInfo(), barrierBlocks: G.stats.barrierBlocks || 0 }, effects: { burns: G.stats.burns || 0, burnTicks: G.stats.burnTicks || 0, pushes: G.stats.pushes || 0 },
    checkpointInView: W.checkpoints.some((c) => inView(c.x, c.y + 1, c.z)), bossArenaInView: inView(W.arena.x, W.arena.y, W.arena.z), goalInView: inView(W.goal.x, W.goal.y + 3, W.goal.z),
    level: G.level, map: MAP, ...(G.level === 2 ? { ...level2Checks(), moonInView: moonInView(), brambles: brambleInfo(), levelTimes: G.levelTimes.slice() } : {}),   // live values after the cached ones (they win)
    monsters: monsterCounts(), kills: G.stats.kills, hits: G.stats.hits, hurts: G.stats.hurts, swings: G.stats.swings, rolls: G.stats.rolls,
    encountersDone: W.encounters.filter((e) => e.done).length, encounters: W.encounters.length, bossDefeated: G.bossDefeated,
    rangedCover: ranged, placeholderKinds: [...new Set(G.monsters.filter((m) => m.placeholder).map((m) => m.wanted))],
    implementedMonsters: Object.keys(MONSTERS), skills: Object.keys(SKILLS).map((k) => (SKILLS[k].placeholder ? k + '*' : k)),
    partOverflow: PartBatch.overflow, reel: reel ? { name: reel.name, status: reel.status, t: +reel.t.toFixed(1), log: reel.log.slice(-30), result: reel.result } : null,
    input: { keys: [...INPUT.keys], pointer: INPUT.pointer },
  };
}
// level 2: where the moon is (A's world.moon, else the moon mesh, else B's sandbox layout) and A's layout checks
function moonPos() {
  const W = G.world; if (W.moon && Number.isFinite(W.moon.x)) return W.moon;
  const [x, y, z] = typeof W.moonCentre === 'function' ? W.moonCentre() : moonCentre(); return { x, y, z };
}
function moonInView() { const m = moonPos(); return inView(m.x, m.y, m.z); }
/** A's checks (trapBypassable, plantsOnRoad, lampsOffPaths, floatingProps, spiralObjects): world.checks values, or
 * functions of the world, or the module's level2Checks(world); computed once (flood fills are not cheap). */
const L2CHECKS = ['trapBypassable', 'plantsOnRoad', 'lampsOffPaths', 'floatingProps', 'spiralObjects', 'vergeGaps', 'chuteDrop'];
function level2Checks() {
  if (L2STATE.checks) return L2STATE.checks;
  const W = G.world, out = {};
  let src = W.checks || {};
  try { if (L2STATE.mod && typeof L2STATE.mod.level2Checks === 'function') src = Object.assign({}, src, L2STATE.mod.level2Checks(W)); } catch (e) { out.checkError = String(e && e.message || e); }
  for (const k of L2CHECKS) {
    let v = src[k];
    try { if (typeof v === 'function') v = v(W); } catch (e) { v = 'error: ' + (e && e.message || e); }
    out[k] = v === undefined ? (L2STATE.stub ? 'stub world' : 'not provided') : (v && typeof v === 'object' && 'count' in v ? v.count : v);
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k + 'Detail'] = v;
  }
  if (L2STATE.stub) out.stubReason = L2STATE.error || 'buildLevel2 failed';
  return (L2STATE.checks = out);
}
function installAPI() {
  window.__ctx = { scene: R.scene, camera: R.cam, THREE, renderer: R.renderer };
  window.__check = () => ({
    errors: G.errors.slice(), overlaps: [], fuzz: [],
    info: { audio: audioInfo(), hud: hudInfo(), lights: lightInfo(), render: { ...R.info }, internal: [R.iw, R.ih], display: [R.dw, R.dh], quality: R.quality, texelPx: +(R.dh / R.ih).toFixed(2), worldPerTexel: +R.px.toFixed(4), sub: [+R.sub.x.toFixed(3), +R.sub.y.toFixed(3)], subsystems: SUBS, length: +G.world.road.length.toFixed(1), level: { map: MAP, level: G.level, campaign: CAMPAIGN, stubWorld: L2STATE.stub, l2Module: !!L2STATE.mod, l2Error: L2STATE.error || null, ...(G.level === 2 ? level2Checks() : {}) }, ...(L2 ? { sandbox: { plants: G.world.plantCounts, obstacles: G.world.obstacles.length, lights: G.world.lights.length } } : {}) },
    gameplay: gameplayCheck(),
  });
  window.__setView = (name) => setView(name);
  window.__setCamera = ({ pos, target, zoom } = {}) => { if (pos && target) CAM.override = { pos, target }; else CAM.override = null; if (zoom) { CAM.zoom = CAM.zoomT = zoom; } applyCamera(); };
  window.__renderAt = async (t, warm = 3) => {
    let guardN = 0;
    while (G.time < t && guardN++ < 120 * 900) simStep(H);
    R.fade = 1;
    for (let i = 0; i <= warm; i++) { simStep(0); renderAll(1 / 60); }
    return true;
  };
  window.__game = {
    G, R, CAM,
    /** Advance the simulation by `sec` seconds of real time without rendering (tests). */
    advance(sec) { const n = Math.round(sec / H); for (let i = 0; i < n; i++) simStep(H); return gameplayCheck(); },
    inject(actions = {}) {
      for (const [k, v] of Object.entries(actions.keys || {})) inputKey(k, !!v);
      if (actions.pointer) inputPointer(actions.pointer[0], actions.pointer[1]);
      if (actions.button !== undefined) inputButton(!!actions.button);
    },
    /** Jump to level 2 now (campaign test): runs the same swap the goal card runs. */
    toLevel2() { if (G.level !== 2) { startLevelCard(); } return G.phase; },
    camShift(du, dv) { CAM.lock = [CAM.x + CAM.right.x * du + CAM.up.x * dv, CAM.y + CAM.right.y * du + CAM.up.y * dv, CAM.z + CAM.right.z * du + CAM.up.z * dv]; applyCamera(); },
    unlock() { CAM.lock = null; }, gainSkill, spawnEncounter, damageHero, spawnPickup, reel: () => reel,
  };
}

// ------------------------------------------------------------------------------------------- views
function setView(name) {
  const W = G.world, v = W.views[name]; if (!v) { console.warn(`unknown view "${name}" (${Object.keys(W.views).join(', ')})`); return false; }
  if (v.zoom && !G.params.czoom) { CAM.zoom = CAM.zoomT = v.zoom; }   // level-2 views may set their own zoom
  const h = G.hero; h.x = v.x; h.z = v.z; h.y = W.heightAt(v.x, v.z); h.vx = h.vz = 0; h.yaw = Math.atan2(v.tx, v.tz);
  h.aimX = h.x + v.tx * 3; h.aimZ = h.z + v.tz * 3;
  // checkpoints passed on the way count as lit, so the view shows the state a player would see
  const t = W.roadT(h.x, h.z); for (const c of W.checkpoints) if (W.roadT(c.x, c.z) <= t + 0.005) { c.lit = true; G.checkpoint = Math.max(G.checkpoint, c.i); const s = W.lights.find((l) => l.kind === 'shrine' && l.cp === c.i); if (s) s.intensity = 6; }
  // mark encounters behind the hero as done so a view does not spawn the whole level at once
  for (const e of W.encounters) if (e.t < t - 0.01) e.done = true;
  camFrame(0, true); applyCamera();
  return true;
}

// ------------------------------------------------------------------------------------------- worlds
/** Level 2 world: A's buildLevel2(scene), else (missing module, missing export or a build error) the level-1 road. */
function buildLevel2World() {
  let W = null;
  if (L2STATE.mod) {
    try { W = L2STATE.mod.buildLevel2(R.scene); if (!W || !W.road) throw new Error('buildLevel2 returned no world'); }
    catch (e) { console.error('[level2] buildLevel2 failed', e); G.errors.push(`level2 build: ${e && e.message || e}`); L2STATE.error = String(e && e.message || e); W = null; }
  }
  if (!W) { L2STATE.stub = true; W = buildWorld(); buildWorldMeshes(W, R.scene); W.stub = true; }
  if (W.group && !W.group.parent) R.scene.add(W.group);
  G.world = W;
  return W;
}
function buildCurrentWorld() {
  if (L2) return buildSandbox(R.scene);
  if (G.level === 2) return buildLevel2World();
  const W = buildWorld(); buildWorldMeshes(W, R.scene); return W;
}
/** Everything a world brings besides its meshes: tilt-shift field, light preset, practical lights, traps. */
function prepareWorld(W) {
  R.corridor = W.corridorTex;
  if (L2 || G.level === 2) applyNightLight(W);
  for (const l of W.lights) addLightSource(l);
  initTraps(W);
  // level 2: a view on checkpoint 1 (start of the causeway) when the layout gives none, so checkpointInView covers it
  if (G.level === 2 && !L2 && W.views && !W.views.causeway && W.checkpoints[1]) {
    const c = W.checkpoints[1], t = W.roadT(c.spawnX, c.spawnZ), p = W.roadAtT(Math.min(1, t + 0.004), {}), q = W.roadAtT(Math.max(0, t - 0.006), {});
    const tl = Math.hypot(p.x - c.spawnX, p.z - c.spawnZ) || 1;
    W.views.causeway = { x: q.x, z: q.z, tx: (p.x - c.spawnX) / tl, tz: (p.z - c.spawnZ) / tl };
  }
}
/** Hero at checkpoint `cp` (or the first one); checkpoints up to it lit, encounters behind it done. */
function placeHero(W, cp) {
  cp = clamp(cp | 0, 0, W.checkpoints.length - 1); const c = W.checkpoints[cp];
  createHero(c.spawnX, c.spawnZ);
  G.checkpoint = cp; for (const k of W.checkpoints) if (k.i <= cp) { k.lit = true; const s = W.lights.find((l) => l.kind === 'shrine' && l.cp === k.i); if (s) s.intensity = 6; }
  for (const e of W.encounters) if (e.t < W.roadT(c.spawnX, c.spawnZ) - 0.005) e.done = true;
  { const p = W.roadAtT(W.roadT(c.spawnX, c.spawnZ) + 0.01); G.hero.yaw = Math.atan2(p.x - c.spawnX, p.z - c.spawnZ); G.hero.aimX = p.x; G.hero.aimZ = p.z; }
}

// ------------------------------------------------------------------------------------------- level 1 → level 2
// Card timeline (real seconds; the game clock is frozen while G.phase === 'card'): the dithered cover closes
// (0–0.7 s), level 2 is built under the full cover, the title card holds, then the cover opens and play resumes.
export const CARD = { close: 0.7, open: 2.9, end: 3.5, title: 'Moonlit Garden', sub: 'Level 2  -  night falls over the garden' };
let cardT = -1, cardBuilt = false;
function startLevelCard() {
  if (cardT >= 0 || G.level === 2) return;
  G.levelTimes = [+(G.time - G.runStart).toFixed(2)];
  G.phase = 'card'; cardT = 0; cardBuilt = false; clearInput();
  G.levelCard = { t: 0, title: CARD.title, sub: CARD.sub, close: CARD.close, open: CARD.open, end: CARD.end };
  bus.emit('levelCard', { level: 2 });
}
function updateLevelCard(h) {
  if (cardT < 0) return;
  cardT += h; G.levelCard.t = cardT;
  if (!cardBuilt && cardT >= CARD.close) { cardBuilt = true; swapToLevel2(); }
  if (cardT >= CARD.open && G.phase === 'card') { G.phase = 'play'; clearInput(); }
  if (cardT >= CARD.end) { cardT = -1; G.levelCard = null; }
}
function disposeTree(o) { o.traverse((n) => { if (n.geometry) n.geometry.dispose(); }); }
/** Tear level 1 down (meshes, lights, traps, monsters, projectiles, pickups, debris) and build level 2 in its place.
 * Kept: coins, skill slots and the active slot, power, deaths, kills, the run clock. HP refills (new hero). */
function swapToLevel2() {
  const W1 = G.world;
  resetMonstersForLevel();
  G.projectiles.length = 0; G.pickups.length = 0; G.traps = []; clearDebris();
  LT.sources.length = 0; LT.flashes.length = 0; LT.timer = 0; for (const p of LT.pool) { p.src = null; p.release = false; p.k = 0; p.l.intensity = 0; }
  if (W1 && W1.group) { R.scene.remove(W1.group); disposeTree(W1.group); }
  if (W1 && W1.corridorTex && W1.corridorTex.tex) W1.corridorTex.tex.dispose();
  for (const k of ['uTexA', 'uTexH']) if (SH[k].value && SH[k].value.dispose) SH[k].value.dispose();
  G.level = 2;
  initLook({ l2: true });                           // level-1 layers keep their indices; the level-2 layers are appended
  const W = buildLevel2World();
  prepareWorld(W);
  placeHero(W, 0);
  G.checkpoint = 0; G.pickPrompt = null;
  CAMOFF.x = CAMOFF.z = 0; camFrame(0, true); applyCamera(); R.fade = 1;
  L2STATE.checks = null;
  bus.emit('level', { level: 2, stub: L2STATE.stub });
  bus.emit('tip', { text: 'Moonlit Garden: hedges hug the traps. Time them or roll through.', key: 'level2', dur: 5 });
}
// the level-1 gate in a campaign opens onto the card (game.js has saved the level-1 result as the best run: put the
// previous best back, the whole run is saved at the cottage door); a level-2-only run is a practice run, not ranked
bus.on('win', () => {
  const restore = (CAMPAIGN && G.level === 1) || MAP === 'level2';
  if (restore && !G.flags.manual) { try { if (G.best) localStorage.setItem('sunsetPass.best', JSON.stringify(G.best)); else localStorage.removeItem('sunsetPass.best'); } catch (e) { /* storage blocked */ } }
  if (CAMPAIGN && G.level === 1) startLevelCard();
});

// ------------------------------------------------------------------------------------------- boot
async function boot() {
  const canvas = document.getElementById('gl');
  if (MAP === 'level2' || CAMPAIGN) await loadLevel2Module();
  initRenderer(canvas); initLook({ l2: L2 || G.level === 2 }); resizeRenderer(true);
  setActorScene(R.scene); initFX(R.scene);
  const W = buildCurrentWorld();
  initKits(); initProjectiles(); initGame();
  prepareWorld(W);
  initHUD();
  // start at a checkpoint (?cp=) or the gate
  placeHero(W, G.flags.cp >= 0 ? G.flags.cp : 0);
  if (G.flags.view) setView(G.flags.view);
  G.phase = !L2 && wantTitle() ? 'title' : 'play'; G.runStart = G.time;          // title card: screens.js starts the run on the first gesture
  if (G.phase === 'play') bus.emit('start', {});
  camFrame(0, true); applyCamera();
  installAPI();
  if (G.flags.reel && !L2) reel = startL2Reel(G.flags.reel, MAP) || startReel(G.flags.reel);
  PERF.on = G.flags.hud; PERF.el = document.getElementById('perf'); if (PERF.el) PERF.el.style.display = PERF.on ? 'block' : 'none';
  try { const gl = R.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); PERF.gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch (e) { /* ignore */ }
  bindInput(canvas);
  // first frame, then the loop
  simStep(0); renderAll(1 / 60);
  const ld = document.getElementById('load'); if (ld) ld.remove();
  window.__ready = true;
  syncLoop();
}

function bindInput(canvas) {
  const dpr = () => R.dpr || 1;
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyH') { PERF.on = !PERF.on; if (PERF.el) PERF.el.style.display = PERF.on ? 'block' : 'none'; return; }
    if (e.code === 'Escape') { if (G.phase === 'play') G.phase = 'paused'; else if (G.phase === 'paused') G.phase = 'play'; return; }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    initAudio();                                   // first user gesture starts audio (never from synthetic reel input)
    if (!e.repeat) inputKey(e.code, true);
  });
  window.addEventListener('keyup', (e) => inputKey(e.code, false));           // never swallowed, even when paused
  canvas.addEventListener('pointermove', (e) => inputPointer(e.clientX * dpr(), e.clientY * dpr()));
  canvas.addEventListener('pointerdown', (e) => { initAudio(); if (e.button === 0) { canvas.setPointerCapture(e.pointerId); inputPointer(e.clientX * dpr(), e.clientY * dpr()); inputButton(true); } });
  canvas.addEventListener('pointerup', (e) => { if (e.button === 0) inputButton(false); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); setZoom(CAM.zoomT * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
  window.addEventListener('blur', () => clearInput());
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); setPaused(document.hidden); syncLoop(); });
  window.addEventListener('resize', () => resizeRenderer());
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => location.reload());
}

function fail(e) {
  console.error(e); G.errors.push(String(e && e.message || e));
  const ld = document.getElementById('load'); if (ld) ld.innerHTML = 'Sunset Pass could not start.<br><small>It needs a browser with WebGL 2 turned on.</small>';
  window.__check = () => ({ errors: G.errors.slice(), info: {}, gameplay: {} });
}
boot().catch(fail);
