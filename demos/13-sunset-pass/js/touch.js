// Touch controls (scenewright-gameplay loop-input.md §6): a floating virtual stick on the left half, the three skill slots as
// buttons bottom-right (round 2: press = fire THAT slot's skill, auto-aimed, hold = repeat; game.fireSlot), a TAKE
// button over the roll button while a skill orb is in reach (game.takeSkill, else the F key), a roll button, zoom + / −
// and pause.
// Everything goes through the game's one input path (inputKey / inputPointer / inputButton), like the reels.
// Auto-aim: while a skill button is held, the aim tracks the nearest live monster in front of the hero (±75° of the
// stick or facing direction, within the skill's reach, line of sight preferred), else anything within 3 u, else ahead.
// The page owns zoom: browser pinch / double-tap zoom is off (viewport meta + touch-action: none); two fingers on the
// play area pinch the game zoom; the buttons give a way back. Wake lock while playing on touch.
// Shown on coarse pointers, after the first touch, or with ?touch=1.
import { G, bus, clamp, angDiff } from './state.js';
import * as GM from './game.js';
import { inputKey, inputPointer, inputButton, selectSlot, clearInput, SKILLS } from './game.js';
import { currentPrompt } from './pickups.js';
import { worldToScreen, CAM, setZoom } from './render.js';
import { initAudio } from './audio.js';

export const TOUCH = { on: false, layout: null, stick: { id: null, active: false, ox: 0, oy: 0, kx: 0, ky: 0 }, pressed: -1, pressId: null, rollDown: false, rollId: null, takeDown: false, takeId: null,
  pinch: null, target: null, held: new Set(), lock: null, aimInfo: null };
const SQ = Math.SQRT1_2;

export function initTouch() {
  const P = G.params || {};
  TOUCH.on = P.touch === '1' || (P.touch !== '0' && !!(window.matchMedia && matchMedia('(pointer: coarse)').matches));
  const opts = { capture: true, passive: false };
  window.addEventListener('pointerdown', down, opts);
  window.addEventListener('pointermove', move, opts);
  window.addEventListener('pointerup', up, opts);
  window.addEventListener('pointercancel', up, opts);
  window.addEventListener('blur', releaseAll);
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });   // iOS page pinch
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  if (window.visualViewport) visualViewport.addEventListener('resize', () => {
    if (Math.abs(visualViewport.scale - 1) > 0.01) { const m = document.querySelector('meta[name=viewport]'); if (m) { const c = m.content; m.content = c + ' '; m.content = c; } }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); else if (TOUCH.on && G.phase === 'play') wake(); });
  bus.on('start', () => { if (TOUCH.on) wake(); });
  bus.on('death', releaseAll);
}
let wakeLock = null;
function wake() { try { if (navigator.wakeLock && !wakeLock) navigator.wakeLock.request('screen').then((l) => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {}); } catch (e) { /* not supported */ } }

/** Button rectangles in device px, from the HUD scale and the safe box. Called by the HUD every frame. */
export function layoutTouch(W, H, s, box) {
  if (!TOUCH.on) { TOUCH.layout = null; return; }
  const sz = 26 * s, gap = 4 * s, roll = { x: box.R - 30 * s, y: box.B - 30 * s, w: 30 * s, h: 30 * s };
  const slots = [0, 1, 2].map((i) => ({ x: roll.x - 6 * s - (3 - i) * sz - (2 - i) * gap, y: box.B - sz, w: sz, h: sz }));
  const sm = 14 * s, small = [
    { id: 'zoomIn', label: '+', x: box.R - sm, y: box.T + 22 * s, w: sm, h: sm },
    { id: 'zoomOut', label: '-', x: box.R - sm, y: box.T + 22 * s + sm + 3 * s, w: sm, h: sm },
    { id: 'pause', label: 'II', x: box.R - sm, y: box.T + 22 * s + 2 * (sm + 3 * s), w: sm, h: sm },
  ];
  const take = { x: roll.x - 6 * s, y: roll.y - 22 * s, w: 36 * s, h: 18 * s };
  TOUCH.layout = { s, W, H, slots, roll, take, small, stick: { x: box.L + 32 * s, y: box.B - 32 * s, r: 24 * s }, stickZone: { x: 0, y: H * 0.35, w: slots[0].x - 4 * s, h: H * 0.65 } };
}
const inR = (b, x, y, pad = 0) => b && x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad;
const devXY = (e) => { const d = Math.min(window.devicePixelRatio || 1, 3); return [e.clientX * d, e.clientY * d]; };

function down(e) {
  if (e.pointerType !== 'touch' && !(G.params && G.params.touch === '1' && e.pointerType === 'pen')) return;
  if (!TOUCH.on) { TOUCH.on = true; }
  e.stopPropagation(); e.preventDefault();
  initAudio();
  if (G.phase !== 'play') return;
  const L = TOUCH.layout; if (!L) return;
  const [x, y] = devXY(e), pad = 3 * L.s;
  for (const b of L.small) if (inR(b, x, y, pad)) { if (b.id === 'zoomIn') setZoom(CAM.zoomT * 1.12); else if (b.id === 'zoomOut') setZoom(CAM.zoomT / 1.12); else if (b.id === 'pause') { releaseAll(); G.phase = 'paused'; } return; }
  if (currentPrompt() && inR(L.take, x, y, pad)) { TOUCH.takeDown = true; TOUCH.takeId = e.pointerId; take(); return; }
  if (inR(L.roll, x, y, pad)) { TOUCH.rollDown = true; TOUCH.rollId = e.pointerId; inputKey('Space', true); inputKey('Space', false); return; }
  for (let i = 0; i < 3; i++) if (inR(L.slots[i], x, y, pad)) {
    if (!G.slots[i]) return;
    TOUCH.pressed = i; TOUCH.pressId = e.pointerId; TOUCH.target = null; TOUCH.repeatT = 0;
    if (typeof GM.holdSlot === 'function' || typeof GM.fireSlot === 'function') { fireNow(i, true); return; }
    if (G.activeSlot !== i) selectSlot(i);                                   // before round 2's fireSlot: pick and attack
    aimNow(); inputButton(true); return;
  }
  const st = TOUCH.stick;
  if (!st.active && inR(L.stickZone, x, y)) { st.active = true; st.id = e.pointerId; st.ox = x; st.oy = y; st.kx = st.ky = 0; return; }
  // a second finger on the play area: pinch zoom
  if (!TOUCH.pinch) TOUCH.pinch = { a: { id: e.pointerId, x, y }, b: null, z0: CAM.zoomT };
  else if (!TOUCH.pinch.b) { TOUCH.pinch.b = { id: e.pointerId, x, y }; TOUCH.pinch.d0 = Math.hypot(x - TOUCH.pinch.a.x, y - TOUCH.pinch.a.y); TOUCH.pinch.z0 = CAM.zoomT; }
}
function move(e) {
  if (e.pointerType !== 'touch') return;
  e.stopPropagation(); e.preventDefault();
  const [x, y] = devXY(e), st = TOUCH.stick, L = TOUCH.layout;
  if (st.active && e.pointerId === st.id && L) {
    let dx = x - st.ox, dy = y - st.oy; const r = L.stick.r, d = Math.hypot(dx, dy);
    if (d > r) { st.ox += dx / d * (d - r); st.oy += dy / d * (d - r); dx = x - st.ox; dy = y - st.oy; }   // the base follows the thumb
    st.kx = clamp(dx / r, -1, 1); st.ky = clamp(dy / r, -1, 1); steerFromStick();
    return;
  }
  const p = TOUCH.pinch;
  if (p) {
    if (p.a && p.a.id === e.pointerId) { p.a.x = x; p.a.y = y; } else if (p.b && p.b.id === e.pointerId) { p.b.x = x; p.b.y = y; }
    if (p.a && p.b && p.d0 > 10) setZoom(p.z0 * Math.hypot(p.a.x - p.b.x, p.a.y - p.b.y) / p.d0);
  }
}
function up(e) {
  if (e.pointerType !== 'touch') return;
  e.stopPropagation();
  const st = TOUCH.stick;
  if (st.active && e.pointerId === st.id) { st.active = false; st.id = null; st.kx = st.ky = 0; setKeys(new Set()); }
  if (e.pointerId === TOUCH.pressId) { if (typeof GM.holdSlot === 'function') GM.holdSlot(TOUCH.pressed, false); TOUCH.pressed = -1; TOUCH.pressId = null; TOUCH.target = null; inputButton(false); }
  if (e.pointerId === TOUCH.rollId) { TOUCH.rollDown = false; TOUCH.rollId = null; }
  if (e.pointerId === TOUCH.takeId) { TOUCH.takeDown = false; TOUCH.takeId = null; if (typeof GM.takeSkill !== 'function') inputKey('KeyF', false); }
  const p = TOUCH.pinch; if (p) { if (p.a && p.a.id === e.pointerId) p.a = p.b, p.b = null; else if (p.b && p.b.id === e.pointerId) p.b = null; if (!p.a) TOUCH.pinch = null; }
}
function releaseAll() {
  const st = TOUCH.stick; st.active = false; st.id = null; st.kx = st.ky = 0; setKeys(new Set());
  if (TOUCH.pressed >= 0) { inputButton(false); if (typeof GM.holdSlot === 'function') GM.holdSlot(TOUCH.pressed, false); }
  TOUCH.pressed = -1; TOUCH.pressId = null; TOUCH.rollDown = false; TOUCH.pinch = null; TOUCH.target = null;
  if (TOUCH.takeDown && typeof GM.takeSkill !== 'function') inputKey('KeyF', false);
  TOUCH.takeDown = false; TOUCH.takeId = null;
}
function take() { if (typeof GM.takeSkill === 'function') GM.takeSkill(); else inputKey('KeyF', true); }
/** Fire slot i toward the auto-aim target (or the facing when nothing is in reach: dir null). */
function fireNow(i, first = false) {
  const h = G.hero; if (!h) return;
  const r = pickTarget(i); TOUCH.target = r && r.m;
  let dir = null;
  if (TOUCH.target) { const dx = TOUCH.target.x - h.x, dz = TOUCH.target.z - h.z, l = Math.hypot(dx, dz) || 1; dir = { x: dx / l, z: dz / l }; }
  else if (r && TOUCH.stick.active) dir = { x: Math.sin(r.yaw), z: Math.cos(r.yaw) };
  TOUCH.aimInfo = { target: TOUCH.target ? TOUCH.target.kind : null, slot: i };
  try {
    if (typeof GM.holdSlot === 'function') GM.holdSlot(i, true, dir);     // press fires once, held repeats, dir follows the target
    else if (first) GM.fireSlot(i, dir);
  } catch (e) { console.warn('[touch] fire', e); }
}
function setKeys(want) {
  for (const k of [...TOUCH.held]) if (!want.has(k)) { inputKey(k, false); TOUCH.held.delete(k); }
  for (const k of want) if (!TOUCH.held.has(k)) { inputKey(k, true); TOUCH.held.add(k); }
}
/** 8-way keys from the stick (screen up = W), with a dead zone. */
function steerFromStick() {
  const st = TOUCH.stick, d = Math.hypot(st.kx, st.ky), want = new Set();
  if (d > 0.25) { const nx = st.kx / d, ny = st.ky / d; if (-ny > 0.38) want.add('KeyW'); if (ny > 0.38) want.add('KeyS'); if (nx > 0.38) want.add('KeyD'); if (nx < -0.38) want.add('KeyA'); }
  setKeys(want);
}
// ------------------------------------------------------------------------------------------- auto-aim
const REACH = { sword: 3.6, bow: 15, staff: 24 };
function pickTarget(slot = G.activeSlot) {
  const h = G.hero, W = G.world; if (!h) return null;
  const v = G.slots[slot], sk = SKILLS[v && typeof v === 'object' ? v.id : v] || {}, reach = REACH[sk.weapon] || 4;
  // "front": the stick direction if the thumb is on it, else the facing
  const st = TOUCH.stick; let fy = h.yaw;
  if (st.active && Math.hypot(st.kx, st.ky) > 0.25) { const up = -st.ky, right = st.kx; fy = Math.atan2(-SQ * up + SQ * right, -SQ * up - SQ * right); }
  let best = null, bs = 1e9;
  for (const m of G.monsters) {
    if (m.dead) continue;
    const dx = m.x - h.x, dz = m.z - h.z, d = Math.hypot(dx, dz); if (d > reach + (m.r || 0.5)) continue;
    const ang = Math.abs(angDiff(fy, Math.atan2(dx, dz))), front = ang < 1.31, close = d < 3;
    if (!front && !close) continue;
    const los = W.lineOfSight ? W.lineOfSight(h.x, h.z, m.x, m.z, h.y + 1.1) : true;
    const sc = d * (front ? 1 : 1.8) + ang * 2 + (los ? 0 : 8) + (TOUCH.target === m ? -1.5 : 0);   // the current target wins near ties
    if (sc < bs) { bs = sc; best = m; }
  }
  return { m: best, yaw: fy };
}
const _s = {};
function aimNow() {
  const h = G.hero; if (!h) return;
  const r = pickTarget(); TOUCH.target = r && r.m;
  let x, z;
  if (TOUCH.target) { x = TOUCH.target.x; z = TOUCH.target.z; }
  else { const y = r ? r.yaw : h.yaw; x = h.x + Math.sin(y) * 4; z = h.z + Math.cos(y) * 4; }
  worldToScreen(x, h.y + 0.6, z, _s); inputPointer(_s.x, _s.y);
  TOUCH.aimInfo = { target: TOUCH.target ? TOUCH.target.kind : null };
}
/** Per frame (from the HUD): keep the aim on the target while a skill button is held. */
export function updateTouch() {
  if (!TOUCH.on) return;
  if (G.phase !== 'play' && (TOUCH.pressed >= 0 || TOUCH.stick.active)) { releaseAll(); clearInput(); return; }
  if (TOUCH.pressed >= 0) {
    if (TOUCH.target && TOUCH.target.dead) TOUCH.target = null;
    if (typeof GM.holdSlot === 'function') fireNow(TOUCH.pressed);      // held: keep the aim on the target (holdSlot repeats)
    else aimNow();
  }
}
export function touchInfo() { return { on: TOUCH.on, pressed: TOUCH.pressed, stick: { ...TOUCH.stick }, keys: [...TOUCH.held], aim: TOUCH.aimInfo }; }
if (typeof window !== 'undefined') window.__touch = { TOUCH, touchInfo, aimNow, pickTarget };
