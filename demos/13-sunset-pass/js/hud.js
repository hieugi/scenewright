// Pixel HUD (scenewright-procedural recipes/pixel-font-hud.md, typewriter-text.md; scenewright-gameplay feedback.md §7–8).
// Drawn on the 2D canvas `hud` sized in device pixels, at one whole-number scale `s` (device px per font pixel) from
// PX.hudScale, inside the safe-area insets. Every animation moves position or alpha in whole font pixels; nothing is
// scaled by a fraction (bitmap glyphs would blur).
//   Top:     HP bar (damage trail, heal fill, low-HP pulse) · road progress strip (shrines, guardian, temple, hero) ·
//            coins (bump + rising "+n") · boss bar (name, phase, trail).
//   Bottom:  three skill slots in FIFO order (oldest marked, active raised and gold, keys 1–3, Q/E), slide animation when
//            the order changes, power pips with the effect named for the active weapon, cast bar. On touch the slots
//            become the skill buttons (touch.js) and the same marks are drawn on them.
//   Text:    first-sighting tips and skill notes in a typewriter box (bus 'tip', 'skillGained'); short pickup banners
//            ('pickup', 'skillLost', 'checkpoint', 'bossPhase', 'gateLocked').
//   World:   damage numbers on an arc (bus 'hit', 'hurt'), "!" over monsters (m.alert, or a short pop when a monster
//            becomes aware), hurt and low-HP screen frames.
//   Screens: title / pause / death cover / result card live in screens.js and draw on top.
import * as PX from './lib/pixel-font.js';
import { G, bus, clamp, sat } from './state.js';
import { R, worldToScreen } from './render.js';
import { SKILLS } from './game.js';
import { sfx } from './audio.js';
import { initScreens, drawScreens, SCR } from './screens.js';
import { initTouch, updateTouch, layoutTouch, TOUCH } from './touch.js';
import { pickupCentre, currentPrompt } from './pickups.js';

let ctx = null, cv = null;
export const HUD = { s: 2, W: 0, H: 0, safe: { l: 0, r: 0, t: 0, b: 0 }, rt: 0, narrow: false };
const OUT = '#0b0d14';

// ------------------------------------------------------------------------------------------- icons (12 × 12, outlined)
// Rows of palette keys, '.' transparent; an 'o' outline is added automatically around the ink.
const ICON_PAL = Object.assign({}, PX.PALETTE, { V: '#dfe6ee', v: '#8a94a4', T: '#c79a5e', t: '#7a5634', a: '#d9c7a0', F: '#e5553c',
  I: '#e8f6ff', i: '#8fc7ff', j: '#4f86c6', A: '#e2f6ea', N: '#8fd0b0', n: '#4d9a7c', K: '#e8b04a', X: '#9a8f86', x: '#5e5650' });
const SKILL_ICONS = {
  sword: ['...........V', '..........Vv', '.........Vv.', '........Vv..', '.......Vv...', '......Vv....', '.....Vv.....', '..K.Vv......', '...K........', '..t.K.......', '.t..........', 'Y...........'],
  bow: ['....WT......', '....W.T.....', '....W..T....', '....W...T...', '....W...T...', 'F...W....TS.', 'aaaaWaaaaTaS', 'F...W....TS.', '....W...T...', '....W...T...', '....W..T....', '....WT......'],
  fire: ['.....E......', '.....EE.....', '....EEE..E..', '....EEEE.E..', '...EEYEEEE..', '..EEEYYEEE..', '..EEYYYEEEe.', '.eEEYYYYEEe.', '.eEYYYYYYEe.', '.eeEYYYYEee.', '..eeEEEEee..', '...eeeeee...'],
  ice: ['.....I......', '....IIi.....', '....Iij.....', '.I..Iij..I..', 'IIi.Iij.Iij.', 'Iij.Iij.Iij.', 'Iij.Iij.Iij.', '.ij.Iij.ij..', '.ij.Iij.ij..', '..j.iij.j...', '....ijj.....', '............'],
  mouse: ['..KKvVV..', '.KKKvVVV.', '.KKKvVVV.', '.vvvvvvv.', '.VVVVVVV.', '.VVVVVVV.', '.VVVVVVV.', '..VVVVV..'],
  wind: ['............', '...AAAAA....', '..A.....N...', '........N...', 'AAAAAAAAn...', '............', 'NNNNNNNNNNA.', '..........A.', '...n.....N..', '....NNNNN...', '............', '............'],
  staff: ['.........EY.', '........EYYE', '........eEE.', '.......t.e..', '......t.....', '.....t......', '....t.......', '...t........', '..t.........', '.t..........', 't...........', '............'],
};
// small map icons (no outline added)
const MAP_ICONS = {
  shrineLit: ['.YYY.', 'GGGGG', '.G.G.', '.G.G.', 'GGGGG'],
  shrineOff: ['.....', 'sssss', '.s.s.', '.s.s.', 'sssss'],
  temple: ['...R...', '.RRRRR.', 'RRRRRRR', '.B.B.B.', '.B.B.B.', 'BBBBBBB'],
  hero: ['RRR', 'RRR', '.R.'],
  skullS: ['.BBB.', 'BoBoB', 'BBBBB', '.B.B.'],
};
const iconCache = new Map();
function iconCanvas(rows, outline) {
  const h0 = rows.length, w0 = Math.max(...rows.map((r) => r.length)), p = outline ? 1 : 0, w = w0 + 2 * p, h = h0 + 2 * p;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  const ink = (x, y) => { const r = rows[y - p]; if (!r) return false; const k = r[x - p]; return k && k !== '.' && ICON_PAL[k]; };
  if (outline) { g.fillStyle = OUT; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (ink(x, y)) continue; let n = false; for (let dy = -1; dy <= 1 && !n; dy++) for (let dx = -1; dx <= 1; dx++) if (ink(x + dx, y + dy)) { n = true; break; } if (n) g.fillRect(x, y, 1, 1); } }
  for (let y = 0; y < h0; y++) for (let x = 0; x < rows[y].length; x++) { const col = ICON_PAL[rows[y][x]]; if (col && rows[y][x] !== '.') { g.fillStyle = col; g.fillRect(x + p, y + p, 1, 1); } }
  return c;
}
/** Draw a skill icon (14 × 14 with its outline) at whole-number scale s. */
export function drawSkillIcon(g, name, x, y, s, alpha = 1) {
  const key = 'skill:' + name; let c = iconCache.get(key);
  if (!c) { c = iconCanvas(SKILL_ICONS[name] || SKILL_ICONS.sword, true); iconCache.set(key, c); }
  blit(g, c, x, y, s, alpha);
}
function drawMapIcon(g, name, x, y, s, alpha = 1) {
  let c = iconCache.get(name); if (!c) { c = iconCanvas(MAP_ICONS[name], false); iconCache.set(name, c); }
  blit(g, c, x, y, s, alpha);
}
function blit(g, c, x, y, s, alpha) {
  if (alpha <= 0) return; g.imageSmoothingEnabled = false; const ga = g.globalAlpha; if (alpha < 1) g.globalAlpha = ga * alpha;
  g.drawImage(c, Math.round(x), Math.round(y), c.width * s, c.height * s); if (alpha < 1) g.globalAlpha = ga;
}
const ICON_PX = 14;   // skill icon size with outline, font px

// ------------------------------------------------------------------------------------------- data
// slot helpers (round 2: S may keep ids in G.slots or turn them into {id, cd, cdMax}; G.slotCd[i] is the other form)
const sid = (v) => (v && typeof v === 'object' ? v.id : v);
const slotIds = () => (G.slots || []).map(sid);
const PMAX = 4;
/** Cooldown left on slot i as a fraction 0..1 (0 when ready or unknown). */
function slotCdFrac(i) {
  const v = (G.slots || [])[i], id = sid(v), sk = SKILLS[id] || {};
  let cd = 0, mx = 0;
  if (v && typeof v === 'object') { cd = v.cd || 0; mx = v.cdMax || v.max || 0; }
  else if (G.slotCd) { const c = G.slotCd[i]; if (c && typeof c === 'object') { cd = c.cd || c.t || 0; mx = c.cdMax || c.max || 0; } else cd = +c || 0; }
  if (!mx) mx = (G.slotCdMax && G.slotCdMax[i]) || sk.cdMax || sk.cooldown || sk.cd || 0.6;
  return cd > 0 ? sat(cd / mx) : 0;
}
function skillNote(id) {
  const sk = SKILLS[id] || {}, ct = sk.castTime ? `${+(+sk.castTime).toFixed(2)} s cast, ` : '';
  return { sword: 'Sword: strongest, short reach. Hold to chain swings.', bow: 'Bow: arrows fly far, then drop and stick in the ground.',
    fire: `Fire ball: ${ct}splashes; monsters burn 2 s. Roll cancels.`, ice: `Ice ball: ${ct}slows monsters (not bosses).`, wind: `Whirlwind: ${ct}pierces, pushes monsters back.` }[id];
}
const ELEM_COL = { fire: '#ff8a3c', ice: '#8fc7ff', wind: '#a8e6c4', sword: '#fff3d6', arrow: '#f2e6cf', slash: '#cfe2ff' };
// first-sighting tips name the weakness (round 2 weakness table, brief §4)
const SIGHT_TIPS = {
  slime: 'Slime: weak to fire, arrows do less. Big ones split.',
  goblin: 'Goblin: winds up, then swings. Roll away! Weak to arrows.',
  archer: 'Skeleton archer: red line = aim, take cover. Weak to the sword.',
  imp: 'Imp: weak to ice, shrugs off fire. Cover blocks its orbs.',
  bat: 'Bat: screeches, then dives. Weak to arrows and whirlwind.',
  wisp: 'Wisp: fires a 3-orb fan. Weak to whirlwind, resists arrows.',
  golem: 'Stone golem: roll through the ring. Hit hard after a slam; ice cracks its skin.',
  warden: 'Moss Warden: roll through the ring, step out of brambles. Hit after a slam; ice cracks its bark.',
  spikes: 'Spike plates rise in rhythm. Wait, or roll across.',
  fire: 'Fire vents: roll through the jet, or wait it out.',
  log: 'Swinging log: time it, or roll under.',
  boulders: 'Boulders roll down the hill: watch for shadows.',
};
export function powerText(n, weapon) {
  if (n <= 0) return '';
  if (n >= PMAX) return weapon === 'sword' ? 'Ring: 8 slashes' : weapon === 'bow' ? 'Ring: 8 arrows' : 'Ring: 6 spells';
  if (weapon === 'sword') return `Wind slash ×${n}`;
  const bonus = n > 1 ? ` +${(n - 1) * 25}%` : '';
  return (weapon === 'bow' ? 'Triple arrows' : 'Triple cast') + bonus;
}

// ------------------------------------------------------------------------------------------- typewriter (recipe)
const FACTOR = { '.': 5, '!': 5, '?': 5, '…': 5, ',': 2, ';': 2, ':': 2 };
function makeTyper(text, maxW, speed = 42) {
  const lines = PX.wrap(text, maxW), glyphs = [], LH = PX.LINE + 2;
  lines.forEach((ln, li) => { let x = 0; for (const ch of ln) { glyphs.push({ ch, x, y: li * LH, li, t: -1 }); x += PX.glyphOf(ch).w + PX.GAP; } });
  const widths = lines.map((l) => PX.measure(l)), w = Math.max(1, ...widths), h = lines.length * LH - 2;
  let shown = 0, acc = 0;
  const delayAfter = (i) => { const ch = glyphs[i].ch, nx = glyphs[i + 1] ? glyphs[i + 1].ch : ' '; const f = /[.?!]/.test(ch) && /[0-9a-z.]/i.test(nx) ? 0 : FACTOR[ch] || 0; return (1 + f) / speed; };
  return {
    lines, glyphs, widths, w, h,
    update(dt, onGlyph) { acc += dt; while (shown < glyphs.length && acc >= 0) { const g = glyphs[shown]; g.t = 0; if (onGlyph) onGlyph(g, shown); acc -= delayAfter(shown++); } for (let i = 0; i < shown; i++) glyphs[i].t += dt; },
    skip() { for (let i = shown; i < glyphs.length; i++) glyphs[i].t = 1; shown = glyphs.length; },
    done: () => shown >= glyphs.length,
  };
}
function drawTyper(g, ty, x, y, s, col, alpha, center = true) {
  for (const gl of ty.glyphs) {
    if (gl.t < 0 || gl.ch === ' ') continue;
    const k = sat(gl.t / 0.09), rise = Math.round(3 * (1 - k)), lx = center ? (ty.w - ty.widths[gl.li]) / 2 : 0;
    PX.text(g, gl.ch, x + (lx + gl.x) * s, y + (gl.y + rise) * s, s, col, { outline: OUT, alpha: alpha * k });
  }
}

// ------------------------------------------------------------------------------------------- message channels
const tipQ = [], tip = { cur: null, hold: 0, fade: 1 };
const ban = { cur: null, hold: 0, q: [] };
let seen = new Set();
function loadSeen() {
  if (G.flags.newgame) return new Set();
  try { return new Set(JSON.parse(localStorage.getItem('sunsetPass.tips') || '[]')); } catch (e) { return new Set(); }
}
function saveSeen() { if (G.flags.manual || G.flags.reel) return; try { localStorage.setItem('sunsetPass.tips', JSON.stringify([...seen])); } catch (e) { /* storage blocked */ } }
/** Queue a tip (typewriter box). key: show once per save (null = always). */
export function showTip(text, key = null, o = {}) {
  if (key && (seen.has(key) || tipQ.some((t) => t.key === key) || (tip.cur && tip.cur.key === key))) return false;
  if (key && o.persist !== false) { seen.add(key); saveSeen(); }
  const q = { text, key, col: o.col || '#f2e6cf', dur: o.dur || 3.6, icon: o.icon, prio: o.prio || 0, instant: !!o.instant };
  let i = tipQ.findIndex((t) => t.prio < q.prio); if (i < 0) i = tipQ.length; tipQ.splice(i, 0, q);
  // a hazard outranks a tutorial line: the one on screen fades now (an instant hazard tip replaces it at once) and the
  // controls line comes back after
  if (tip.cur && tip.cur.prio < q.prio && !tip.cur.cut) {
    if (!tip.cur.key || tip.cur.key.startsWith('controls')) tipQ.push(Object.assign({}, tip.cur, { cut: false }));
    if (q.instant) tip.cur = null; else { tip.cur.cut = true; tip.hold = Math.min(tip.hold, 0); }
  }
  return true;
}
/** Drop every queued and showing tip, banner and floater (level card, boss arena entry). keep(tip) keeps a queued tip. */
export function flushMessages(keep = null) {
  for (let i = tipQ.length - 1; i >= 0; i--) if (!keep || !keep(tipQ[i])) tipQ.splice(i, 1);
  if (tip.cur && (!keep || !keep(tip.cur))) tip.cur = null;
  ban.q.length = 0; ban.cur = null; nums.length = 0; coins.plus.length = 0;
}
/** Short banner line (pickups, checkpoints). Kept for the foundation API. */
export function showBanner(text, dur = 1.8, col = '#ffe2a0') { ban.q.push({ text, dur, col }); if (ban.q.length > 3) ban.q.shift(); }

// ------------------------------------------------------------------------------------------- live state
const hp = { shown: 100, trail: 100, hold: 0, heal: 0, shake: 0 };
const coins = { shown: 0, bump: 0, plus: [], last: -9 };
const nums = [];                 // damage numbers
const slotAnim = { prev: ['sword'], items: new Map(), ghost: null };   // id → {from, t}
const fx = { hurt: 0, cast: 0, power: 0 };
const boss = { trail: 1, hold: 0, phase: 1, ref: null, shownT: 0 };
const alertT = new WeakMap(), awareSeen = new WeakSet(), taught = new Set();
const sightCd = { t: 0 };
let roadMarks = null, fifoTaught = false;   // the "oldest leaves next" line goes once a skill has left (round 2, L2)

export function initHUD() {
  cv = document.getElementById('hud'); ctx = cv.getContext('2d');
  seen = loadSeen();
  slotAnim.prev = slotIds();
  bus.on('hit', (e) => {
    if (!e || !e.amount) return;
    // round 2: weak hits gold and larger, resisted ones grey and smaller (mult from the weakness table), weave tagged;
    // the boss's numbers start at the body (not above its head) in a warm colour (G-h)
    const m = e.m || {}, boss = !!m.boss, hgt = (m.h || 1) * (m.scale || 1);
    const y = e.y !== undefined ? e.y + 0.3 : boss ? (m.y || 0) + hgt * 0.6 : (m.y || 0) + (m.fly || 0) + hgt + 0.25;
    const mult = Number.isFinite(e.mult) ? e.mult : 1, tag = mult >= 1.3 ? 'weak' : mult <= 0.7 ? 'resist' : null;
    let col = ELEM_COL[e.element] || ELEM_COL[e.kind] || '#fff3d6';
    if (tag === 'weak') col = '#ffd23a'; else if (tag === 'resist') col = boss ? '#c4ad90' : '#b4aea6'; else if (boss) col = '#ffb45a';
    const label = tag && !taught.has(tag + ':' + (m.kind || '')) ? (taught.add(tag + ':' + (m.kind || '')), tag === 'weak' ? 'WEAK' : 'RESIST') : null;
    addNumber(Math.round(e.amount), e.x !== undefined ? e.x : m.x, y, e.z !== undefined ? e.z : m.z, col, e.amount >= 25 || (m.hp !== undefined && m.hp <= 0), false, e.m, { tag, weave: !!e.weave, boss, label });
  });
  bus.on('burnTick', (e) => { const m = e && e.m; if (!m) return; addNumber(Math.max(1, Math.round(e.amount)), m.x, (m.y || 0) + (m.fly || 0) + (m.h || 1) * (m.scale || 1) + 0.25, m.z, '#ff8a3c', false, false, m, {}); });
  bus.on('hurt', (e) => { const h = G.hero; if (!h) return; addNumber(-Math.round(e.amount), h.x, h.y + 2.0, h.z, '#ff5a46', false, true); fx.hurt = 0.35; hp.shake = 0.2; });
  bus.on('kill', (e) => { if (e && e.m) { const n = nums.findLast ? nums.findLast((q) => q.m === e.m) : null; if (n) n.big = true; } });
  bus.on('pickup', (e) => {
    const k = e.kind;
    if (k === 'coin' && e.p) addNumber(1, e.p.x, (e.p.y || 0) + 0.7, e.p.z, '#ffe2a0', false, false, 'coin', { plus: true });
    if (k === 'coin') { coins.bump = 0.22; const now = HUD.rt; const p = coins.plus[coins.plus.length - 1]; if (p && now - coins.last < 0.5 && p.t < 0.35) { p.n++; p.t = Math.min(p.t, 0.1); } else coins.plus.push({ n: 1, t: 0 }); coins.last = now; }
    else if (k === 'potion') { const h = G.hero; if (h) addNumber(35, h.x, h.y + 2.1, h.z, '#9be38a', true, true, null, { plus: true, label: 'HP', follow: true }); hp.heal = 0.6; }
    else if (k === 'power') { const w = (SKILLS[slotIds()[G.activeSlot]] || {}).weapon || 'sword'; showBanner(G.power >= PMAX ? `Power ${PMAX}: every attack rings around you` : `Power ${G.power}: ${powerText(G.power, w)}`, 2.2, '#ffb070'); fx.power = 0.8; }
    else if (k === 'dupSkill') { showBanner('Known skill: +3 coins', 1.6, '#ffe2a0'); coins.bump = 0.3; coins.plus.push({ n: 3, t: 0 }); }
  });
  bus.on('skillGained', (e) => {
    const sk = SKILLS[e.id] || {}, name = sk.name || e.id;
    if (!showTip(skillNote(e.id) || `New skill: ${name}`, 'skill:' + e.id, { col: '#ffe2a0', icon: sk.icon || e.id })) showBanner(`Skill: ${name}`, 1.6, '#ffe2a0');
    if (slotIds().length >= 2) showTip('Weave: hit with another skill within 2 s for +30%.', 'tip:weave', { col: '#d6b8ff', dur: 4 });
  });
  bus.on('skillLost', (e) => { fifoTaught = true; const sk = SKILLS[e.id] || {}; showBanner(`${sk.name || e.id} left (oldest out)`, 2.0, '#c9bea6'); slotAnim.ghost = { id: e.id, t: 0 }; });
  bus.on('checkpoint', (e) => { if (e.i > 0) showBanner('Shrine lit: checkpoint, HP full', 2.0, '#ffe2a0'); });
  bus.on('gateLocked', () => showTip('The gate is sealed: defeat the guardian.', null, { col: '#ffd0a0', prio: 2 }));
  bus.on('bossPhase', (e) => {
    // the fight is over: drop its leftovers ("2 bats swarm in!", the arena tip) before the closing banner
    if (e.phase === 'dead') { flushMessages(); showBanner(`${e.name || 'The guardian'} falls!`, 2.6, '#ffe2a0'); return; }
    if (e.phase === 'intro') { boss.phase = 1; flushMessages((q) => q.prio >= 3); showBanner(`${e.name || 'The guardian'} awakens`, 2.4, '#ff9a7a'); return; }
    const p = +e.phase; if (p) { const up = p > boss.phase; boss.phase = p; if (up && p >= 2) showBanner(`${e.name && e.name !== 'Stone Golem' ? 'The ' + e.name : 'The golem'} rages!`, 2.2, '#ff9a7a'); }
  });
  bus.on('bossSummon', (e) => showBanner(`${e && e.n ? e.n + ' bats' : 'Bats'} swarm in!`, 1.8, '#c9b8ff'));
  // monster builder tips carry {kind, text}: keyed per kind so the HUD's own first-sighting line never repeats it
  // trait tips (imp ember skin, wisp static) carry e.trait or e.key, so they are not swallowed by the kind's sighting tip
  bus.on('tip', (e) => { if (e && e.text) showTip(e.text, e.key || (e.trait ? 'trait:' + e.trait : e.kind ? 'see:' + e.kind : null), Object.assign({ prio: e.trait ? 2 : 1 }, e)); });
  bus.on('cast', (e) => { if (e && (e.phase === 'release' || e.phase === 'cancel')) fx.castEnded = 0.12; else if (e && e.phase === 'start') fx.castEnded = 0; });
  bus.on('respawn', () => { hp.trail = hp.shown = G.hero ? G.hero.hp : 100; nums.length = 0; });
  bus.on('levelCard', () => flushMessages());              // nothing from level 1 carries over the card
  bus.on('level', () => { flushMessages(); roadMarks = null; boss.ref = null; boss.shownT = 0; boss.phase = 1; hp.trail = hp.shown = G.hero ? G.hero.hp : 100; nums.length = 0; });   // level 2 (main.js): new road, new boss
  bus.on('start', () => {
    const touch = TOUCH.on;
    showTip(touch ? 'Left thumb: move. Each skill button fires that skill (auto-aim). ROLL dodges, TAKE picks up skills.' : 'WASD move, Space rolls. Click: gold skill to the cursor. 1-3: that skill ahead. Q/E pick gold, F takes.', 'controls:' + (touch ? 't' : 'k'), { persist: false, dur: 6 });
  });
  initScreens();
  initTouch();
}

function addNumber(v, x, y, z, col, big, hero = false, mon = null, o = {}) {
  if (!Number.isFinite(v) || v === 0) return;
  const r = Math.random(), now = G.realTime;
  // G-i: hits on one target within 0.15 s (coins within 0.35 s) merge into one number instead of two that look duplicated
  if (mon) {
    const win = mon === 'coin' ? 0.35 : 0.15, q = nums.find((n) => n.m === mon && now - n.born < win && Math.sign(n.v) === Math.sign(v));
    if (q) { q.v += v; q.big = q.big || big; q.weave = q.weave || o.weave; q.label = q.label || o.label; if (o.tag === 'weak' || (o.tag && !q.tag)) { q.tag = o.tag; q.col = col; } return; }
  }
  // stack: numbers still rising on the same target take the next row up and alternate sides, so they never overprint
  let k = 0; for (const n of nums) if (now - n.born < 0.6 && ((mon && n.m === mon) || Math.hypot(n.x - x, n.z - z) < 1.3)) k = Math.max(k, n.stack + 1);
  k %= 4;
  nums.push({ v, x, y, z, col, big, hero, m: mon, t: 0, born: now, stack: k, vx: (k ? (k % 2 ? 1 : -1) * (8 + 4 * k) : (r - 0.5) * 16), seed: r, tag: o.tag, weave: o.weave, boss: o.boss, label: o.label, plus: o.plus, follow: !!o.follow });
  if (nums.length > 40) nums.shift();
}

// ------------------------------------------------------------------------------------------- layout helpers
let safeEl = null;
function readSafe(dpr) {
  if (!safeEl) { safeEl = document.createElement('div'); safeEl.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'; document.body.appendChild(safeEl); }
  const st = getComputedStyle(safeEl), f = (k) => (parseFloat(st[k]) || 0) * dpr;
  return { t: f('paddingTop'), r: f('paddingRight'), b: f('paddingBottom'), l: f('paddingLeft') };
}
let safeAcc = 99;

// ------------------------------------------------------------------------------------------- draw
let lastRT = -1;
export function drawHUD(rdt, forced = false) {
  if (!ctx) return;
  // frame captures (?manual=1) advance the game with __renderAt and render a few frames of 1/60 s: the HUD then follows
  // the game clock (real time of the simulated steps), so a shot shows what a player would see at that moment
  if (G.flags.manual && !forced) rdt = lastRT < 0 ? rdt : clamp(G.realTime - lastRT, 0, 30);
  lastRT = G.realTime;
  const W = cv.width, H = cv.height, dpr = R.dpr || 1;
  ctx.clearRect(0, 0, W, H); ctx.imageSmoothingEnabled = false;
  if ((safeAcc += rdt) > 1) { safeAcc = 0; HUD.safe = readSafe(dpr); }
  const sf = HUD.safe, s = PX.hudScale({ cssW: W / dpr, cssH: H / dpr, dpr, needW: 210, safeL: sf.l, safeR: sf.r });
  HUD.s = s; HUD.W = W; HUD.H = H; HUD.rt += rdt; HUD.narrow = W / s < 300;
  const m = 6 * s, L = Math.round(sf.l + m), Rt = Math.round(W - sf.r - m), T = Math.round(sf.t + m), B = Math.round(H - sf.b - m);
  layoutTouch(W, H, s, { L, R: Rt, T, B });
  updateTouch(rdt);
  const h = G.hero;
  if (h && G.world && G.phase !== 'title') {
    hazardTips();                                            // before the messages: a hazard clears the tip box this frame
    if (G.phase !== 'win') drawWorldMarks(rdt, s, W, H);
    drawFrames(rdt, s, W, H, h);
    const hudA = G.phase === 'dead' ? Math.max(0, 1 - SCR.cover * 1.5) : G.phase === 'win' ? 1 - sat(SCR.winT / 0.5) : 1;
    if (hudA > 0) {
      ctx.globalAlpha = hudA;
      const topY = drawTop(rdt, s, L, Rt, T, h); HUD.topBottom = topY + 3 * s;
      drawBottom(rdt, s, L, Rt, B, W, h);
      drawMessages(rdt, s, W, H, topY, B);
      ctx.globalAlpha = 1;
    }
    sightings(rdt);
  }
  drawScreens(ctx, W, H, s, rdt, { L, R: Rt, T, B });
}

// ---- world-anchored: damage numbers and alerts
const _p = {}, _c = {};
function drawWorldMarks(rdt, s, W, H) {
  HUD.prompt = null;
  for (let i = nums.length - 1; i >= 0; i--) {
    const n = nums[i]; n.t = G.realTime - n.born;
    const life = n.follow ? 0.8 : 0.6;   // round 3: 0.6 s, rise and fade (no fall back)
    if (n.t > life) { nums.splice(i, 1); continue; }
    // round 2 (L2): a floater on the hero (+35 HP) rides with the hero, rises and fades out within 0.8 s
    if (n.follow && G.hero) { n.x = G.hero.x; n.y = G.hero.y + 2.1; n.z = G.hero.z; n.vx = 0; }
    worldToScreen(n.x, n.y, n.z, _p); if (!_p.inView) continue;
    // arc: rise (quad-out) then fall (quad-in), sideways drift, in whole font pixels
    const u = n.t, rise = 1 - (1 - u / life) ** 2;
    // round 2b: one line per number ("42 WEAVE", suffix in its own colour), rows as tall as the largest scale so stacked
    // numbers never touch; resisted numbers stay at the base size (grey, dark outline) so the outline survives
    const up = Math.max(1, Math.round(s / 2)), rowH = (PX.LINE + 3) * (s + 2 * up);
    const dy = -Math.round((n.big ? 22 : 18) * clamp(rise, -0.4, 1)) * s - n.stack * rowH, dx = Math.round(n.vx * Math.min(u, life) * 0.7);
    let sc = n.big ? s + up : s;
    if (n.tag === 'weak') sc += up;
    if (n.boss) sc = Math.max(sc, s + 1);
    const a = clamp((life - u) / (n.follow ? 0.35 : 0.25), 0, 1);
    const txt = n.plus ? '+' + n.v : String(n.v), suf = [n.weave ? 'WEAVE' : null, n.label].filter(Boolean).join(' ');
    const nw = PX.measure(txt) * sc, sw = suf ? (PX.measure(suf) + 3) * s : 0;
    const cx = Math.round(_p.x / s) * s + dx * s, x0 = cx - Math.round((nw + sw) / 2 / s) * s, ty = Math.max(HUD.topBottom || 0, Math.round(_p.y / s) * s + dy - PX.LINE * sc);   // round 4: never into the boss bar
    PX.text(ctx, txt, x0, ty, sc, n.col, { outline: OUT, alpha: a });
    if (suf) PX.text(ctx, suf, x0 + nw + 3 * s, ty + (sc - s) * PX.LINE, s, n.weave ? '#d6b8ff' : n.col, { outline: OUT, alpha: a });
  }
  // pickups: the weapon icon on each skill orb; a short name when the hero is near
  const h = G.hero, q = G.phase === 'play' ? currentPrompt() : null;
  for (const p of G.pickups) {
    if (p.kind === 'coin') continue;
    pickupCentre(p, _c); worldToScreen(_c.x, _c.y, _c.z, _p); if (!_p.inView) continue;
    const px = Math.round(_p.x / s) * s, py = Math.round(_p.y / s) * s, fade = sat(p.t * 4);
    if (p.kind === 'skill') { const sk = SKILLS[p.skill] || {}; drawSkillIcon(ctx, sk.icon || p.skill, px - ICON_PX * s / 2, py - ICON_PX * s / 2, s, fade); }
    if (!h || Math.hypot(h.x - p.x, h.z - p.z) > 3.2) continue;
    if (q && Math.abs(q.x - p.x) < 0.05 && Math.abs(q.z - p.z) < 0.05) continue;          // the take prompt names it
    const name = p.kind === 'skill' ? ((SKILLS[p.skill] || {}).name || p.skill) : p.kind === 'power' ? (G.power >= PMAX ? 'Power (max)' : 'Power +1') : 'Potion +35';
    const col = p.kind === 'skill' ? '#ffe2a0' : p.kind === 'power' ? '#d8b0ff' : '#ff9a8a';
    PX.text(ctx, name, px, py - (ICON_PX / 2 + PX.LINE + 3) * s, s, col, { align: 'c', outline: OUT, alpha: fade });
  }
  if (q) drawPrompt(q, s);
  // "!" alerts
  for (const m of G.monsters) {
    if (m.dead) continue;
    let show = false;
    if (m.alert !== undefined) show = !!m.alert && (typeof m.alert !== 'number' || m.alert > 0);
    else {
      if (m.aware && !awareSeen.has(m)) { awareSeen.add(m); alertT.set(m, 0.8); }
      const t = alertT.get(m); if (t > 0) { alertT.set(m, t - rdt); show = true; }
    }
    if (!show) continue;
    const y = (m.y || 0) + (m.fly || 0) + (m.h || 1) * (m.scale || 1) + 0.55;
    worldToScreen(m.x, y, m.z, _p); if (!_p.inView) continue;
    const bob = Math.round(Math.abs(Math.sin(HUD.rt * 9 + m.id)) * 2);
    PX.text(ctx, '!', Math.round(_p.x / s) * s, Math.round(_p.y / s) * s - (PX.LINE + bob) * (s + 1), s + 1, '#ffd23a', { align: 'c', outline: OUT });
  }
}

// ---- take prompt (round 2, U2): "[F] Take Ice ball → replaces Bow" over the orb, lifted above the hero's head when
// they would meet, kept on screen. Touch shows the same line without the key (the TAKE button does it).
function drawPrompt(q, s) {
  const h = G.hero, sk = SKILLS[q.id] || {}, name = q.name || sk.name || q.id;
  const ids = slotIds(), dup = q.dup || (ids.includes(q.id) && !q.replacesId);
  const rep = q.replacesName || (SKILLS[q.replacesId] || {}).name || q.replacesId;
  const tail = dup ? 'known: +3 coins' : rep ? `→ replaces ${rep}` : `→ slot ${(Number.isFinite(q.slot) ? q.slot : ids.length) + 1}`;
  const tailCol = dup ? '#ffe2a0' : rep ? '#ffa070' : '#9be38a';
  const head = `Take ${name}`, key = !TOUCH.on, kw = key ? 13 : 0;
  const w = (kw + PX.measure(head) + 5 + PX.measure(tail) + 10) * s, ph = 15 * s;
  const gy = G.world.heightAt(q.x, q.z);
  worldToScreen(q.x, gy + 0.9, q.z, _p);
  let x = Math.round(_p.x / s) * s - Math.round(w / 2 / s) * s, y = Math.round(_p.y / s) * s - ph - 10 * s;
  if (h) {                                                     // the hero's screen box: put the plate above the head instead
    worldToScreen(h.x, h.y + 2.1, h.z, _c); const hx = _c.x, hy = _c.y; worldToScreen(h.x, h.y, h.z, _p);
    const halfW = Math.abs(_p.y - hy) * 0.45;
    if (x < hx + halfW && x + w > hx - halfW && y < _p.y && y + ph > hy) y = Math.round(hy / s) * s - ph - 4 * s;
  }
  x = clamp(x, 4 * s, HUD.W - w - 4 * s); y = clamp(y, 4 * s, HUD.H - ph - 40 * s);
  const pulse = Math.floor(HUD.rt * 3) % 2 === 0;
  PX.plate(ctx, x, y, w, ph, s, { border: pulse ? '#e8b04a' : '#a8742a', fill: 'rgba(9,11,17,0.9)', hi: '#ffe2a0' });
  let cx = x + 5 * s;
  if (key) { PX.plate(ctx, cx - s, y + 2 * s, 11 * s, 11 * s, s, { border: '#e9dfc8', fill: 'rgba(70,46,16,0.95)' }); PX.text(ctx, 'F', cx + 4 * s, y + 4 * s, s, '#ffe2a0', { align: 'c' }); cx += kw * s; }
  PX.text(ctx, head, cx, y + 4 * s, s, '#f2e6cf', { shadow: OUT }); cx += (PX.measure(head) + 5) * s;
  PX.text(ctx, tail, cx, y + 4 * s, s, tailCol, { shadow: OUT });
  HUD.prompt = { x, y, w, h: ph, text: `${key ? 'F ' : ''}${head} ${tail}` };
}

// ---- hurt flash and low-HP frame (stepped bands, pixel style)
function drawFrames(rdt, s, W, H, h) {
  fx.hurt = Math.max(0, fx.hurt - rdt);
  const low = h.hp > 0 && h.hp / h.maxHp < 0.3 && G.phase === 'play';
  let a = fx.hurt / 0.35 * 0.45;
  if (low) a = Math.max(a, 0.12 + 0.1 * (0.5 + 0.5 * Math.sin(HUD.rt * 6.3)));
  if (a <= 0.01) return;
  const b = 3 * s;
  for (let k = 0; k < 3; k++) {
    ctx.fillStyle = `rgba(200,40,30,${(a * (1 - k / 3)).toFixed(3)})`;
    const o = k * b;
    ctx.fillRect(o, o, W - 2 * o, b); ctx.fillRect(o, H - o - b, W - 2 * o, b); ctx.fillRect(o, o + b, b, H - 2 * o - 2 * b); ctx.fillRect(W - o - b, o + b, b, H - 2 * o - 2 * b);
  }
}

// ---- top row: HP, progress, coins, boss
function bar(x, y, w, hh, s, frac, trail, col, colTrail, bg = '#2a1a18') {
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, hh);
  const tw = Math.round(w * sat(trail) / s) * s, fw = Math.round(w * sat(frac) / s) * s;
  if (tw > fw) { ctx.fillStyle = colTrail; ctx.fillRect(x + fw, y, tw - fw, hh); }
  ctx.fillStyle = col; ctx.fillRect(x, y, fw, hh);
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(x, y, fw, s);
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x, y + hh - s, fw, s);
}
function drawTop(rdt, s, L, Rt, T, h) {
  // HP
  const frac = clamp(h.hp / h.maxHp, 0, 1) * h.maxHp;
  if (h.hp < hp.shown) { hp.shown = h.hp; hp.hold = 0.45; }
  else if (h.hp > hp.shown) { hp.shown = Math.min(h.hp, hp.shown + rdt * 90); }
  if (hp.trail < hp.shown) hp.trail = hp.shown;
  if ((hp.hold -= rdt) <= 0) hp.trail = Math.max(hp.shown, hp.trail - rdt * 60);
  hp.shake = Math.max(0, hp.shake - rdt);
  const low = h.hp / h.maxHp < 0.3, pulse = low ? 0.5 + 0.5 * Math.sin(HUD.rt * 6.3) : 0;
  const shx = hp.shake > 0 ? (Math.floor(HUD.rt * 40) % 2 ? s : -s) : 0;
  const bw = 72 * s, bh = 7 * s, pw = bw + 37 * s, ph = bh + 8 * s, x0 = L + shx, y0 = T;
  PX.plate(ctx, x0, y0, pw, ph, s, { border: low && pulse > 0.5 ? '#a8322a' : '#5d4c35', fill: 'rgba(9,11,17,0.84)' });
  const beat = low && Math.sin(HUD.rt * 6.3) > 0.6 ? -s : 0;
  PX.icon(ctx, 'heart', x0 + 4 * s, y0 + 4 * s + beat, s);
  const fx0 = x0 + 15 * s, fy0 = y0 + 4 * s;
  const fillCol = low ? (pulse > 0.5 ? '#ff4a32' : '#d8382a') : h.hp / h.maxHp > 0.5 ? '#c8483a' : '#e07a3a';
  bar(fx0, fy0, bw, bh, s, hp.shown / h.maxHp, hp.trail / h.maxHp, fillCol, '#f2d6a8');
  if (hp.heal > 0) { hp.heal -= rdt; ctx.fillStyle = `rgba(155,227,138,${(hp.heal / 0.6 * 0.6).toFixed(3)})`; ctx.fillRect(fx0, fy0, Math.round(bw * sat(hp.shown / h.maxHp) / s) * s, bh); }
  PX.text(ctx, `${Math.ceil(h.hp)}`, x0 + pw - 4 * s, fy0 - s, s, low ? '#ff8a7a' : '#ffffff', { align: 'r', shadow: OUT });
  void frac;
  // coins (top right)
  const cw = Math.max(34, PX.measure(String(G.coins)) + 20) * s, cx = Rt - cw;
  if (G.coins !== coins.shown) coins.shown = G.coins;
  coins.bump = Math.max(0, coins.bump - rdt);
  const by = coins.bump > 0 ? -Math.round(Math.sin(Math.PI * coins.bump / 0.22) * 2) * s : 0;
  PX.plate(ctx, cx, y0, cw, ph, s, { border: coins.bump > 0 ? '#e8b04a' : '#5d4c35', fill: 'rgba(9,11,17,0.84)', hi: '#e8b04a' });
  PX.icon(ctx, 'coin', cx + 4 * s, y0 + 4 * s + by, s);
  PX.text(ctx, `${G.coins}`, cx + cw - 4 * s, y0 + 4 * s + by, s, coins.bump > 0.1 ? '#ffffff' : '#ffe2a0', { align: 'r', shadow: OUT });
  for (let i = coins.plus.length - 1; i >= 0; i--) {
    const p = coins.plus[i]; p.t += rdt; if (p.t > 0.8) { coins.plus.splice(i, 1); continue; }
    PX.text(ctx, `+${p.n}`, cx + cw / 2, y0 + ph + (2 + Math.round(6 * (1 - p.t / 0.8))) * s - 6 * s, s, '#ffe2a0', { align: 'c', outline: OUT, alpha: sat((0.8 - p.t) / 0.3) });
  }
  // road progress strip (centre; second row on narrow screens)
  // between the HP and coin plates when there is room (≥ 90 font px), else on a second row
  const W0 = Rt - L, a0 = L + pw + 8 * s, a1 = Rt - cw - 8 * s, inRow = a1 - a0 >= 90 * s;
  const sw = inRow ? Math.min(150 * s, a1 - a0) : Math.min(150 * s, W0 - 16 * s);
  const sx = inRow ? Math.round(a0 + (a1 - a0 - sw) / 2) : Math.round((L + Rt) / 2 - sw / 2), sy = inRow ? y0 : y0 + ph + 4 * s;
  let bottom = y0 + ph;
  // boss bar (round 2, L2): in the boss fight it takes the progress strip's place in the top row (the strip has nothing
  // left to show there), so it never hangs over the arena
  const bossRow = boss.shownT > 0 && boss.ref && inRow;
  if (sw > 50 * s && !bossRow) { drawStrip(s, sx, sy, sw, h); bottom = Math.max(bottom, sy + 14 * s); }
  const b = G.boss && !G.boss.dead ? G.boss : G.boss === undefined ? G.monsters.find((q) => q.boss && !q.dead) : null;   // G.boss is set on wake
  if (b && h && (G.boss || G.bossActive || Math.hypot(b.x - h.x, b.z - h.z) < 24)) boss.shownT = Math.min(1, boss.shownT + rdt * 3); else boss.shownT = Math.max(0, boss.shownT - rdt * 2);
  if (b) { if (boss.ref !== b) { boss.ref = b; boss.trail = b.hp / b.maxHp; } }
  if (boss.shownT > 0 && boss.ref) {
    const q = boss.ref, fr = sat(q.hp / q.maxHp);
    if (fr < boss.lastFr) boss.hold = 0.5; boss.lastFr = fr;
    if ((boss.hold -= rdt) <= 0) boss.trail = Math.max(fr, boss.trail - rdt * 0.25);
    if (boss.trail < fr) boss.trail = fr;
    const bw2 = bossRow ? Math.min(170 * s, a1 - a0) : Math.min(170 * s, W0 - 8 * s), bx = bossRow ? Math.round(a0 + (a1 - a0 - bw2) / 2) : Math.round((L + Rt) / 2 - bw2 / 2), byy = bossRow ? y0 : bottom + 4 * s, phase = q.phaseN || (typeof q.phase === 'number' ? q.phase : 0) || boss.phase || 1;
    const al = boss.shownT, slide = Math.round((1 - al) * 6) * s;
    ctx.save(); ctx.globalAlpha *= al;
    PX.plate(ctx, bx, byy - slide, bw2, 21 * s, s, { border: '#7a3a2a', fill: 'rgba(9,11,17,0.88)', hi: '#c8483a' });
    PX.icon(ctx, 'skull', bx + 3 * s, byy + 3 * s - slide, s);
    const name = q.name || (q.def && q.def.name) || 'Stone Golem';
    PX.text(ctx, name, bx + 15 * s, byy + 3 * s - slide, s, '#ffe2a0', { shadow: OUT });
    PX.text(ctx, `Phase ${phase === 2 ? 'II' : phase === 3 ? 'III' : 'I'}`, bx + bw2 - 4 * s, byy + 3 * s - slide, s, phase >= 2 ? '#ff9a7a' : '#b9ad93', { align: 'r', shadow: OUT });
    bar(bx + 15 * s, byy + 13 * s - slide, bw2 - 19 * s, 4 * s, s, fr, boss.trail, '#c8483a', '#f2d6a8');
    ctx.restore();
    bottom = Math.max(bottom, byy + 21 * s);
  }
  return bottom;
}
function drawStrip(s, x, y, w, h) {
  const W = G.world;
  if (!roadMarks) {
    const gT = W.goal.t || 1;
    roadMarks = { gT, cps: W.checkpoints.map((c) => ({ c, t: W.roadT(c.x, c.z) / gT })), arena: W.arena ? W.roadT(W.arena.x, W.arena.z) / gT : null };
  }
  const t = sat(W.roadT(h.x, h.z) / roadMarks.gT), ly = y + 8 * s, lx0 = x + 3 * s, lw = w - 13 * s;
  ctx.fillStyle = OUT; ctx.fillRect(lx0 - s, ly - s, lw + 2 * s, 4 * s);
  ctx.fillStyle = '#6a5a44'; ctx.fillRect(lx0, ly, lw, 2 * s);
  ctx.fillStyle = '#e8b04a'; ctx.fillRect(lx0, ly, Math.round(lw * t / s) * s, 2 * s);
  for (const k of roadMarks.cps) { const px = lx0 + Math.round(lw * k.t / s) * s; drawMapIcon(ctx, k.c.lit ? 'shrineLit' : 'shrineOff', px - 2 * s, ly - 6 * s, s); }
  if (roadMarks.arena !== null && !G.bossDefeated) { const px = lx0 + Math.round(lw * roadMarks.arena / s) * s; drawMapIcon(ctx, 'skullS', px - 2 * s, ly - 5 * s, s); }
  drawMapIcon(ctx, 'temple', lx0 + lw + 2 * s, ly - 5 * s, s);
  const hx = lx0 + Math.round(lw * t / s) * s, bob = Math.round(Math.abs(Math.sin(HUD.rt * 4)));
  drawMapIcon(ctx, 'hero', hx - s, ly + 3 * s + bob * s, s);
}

// ---- bottom: slots, power, cast
function slotPositions(n, s, W, B) {
  const box = 22 * s, gap = 5 * s, total = 3 * box + 2 * gap, x0 = Math.round((W - total) / 2), y0 = B - box - 9 * s;
  return { box, gap, total, x0, y0, xs: [0, 1, 2].map((i) => x0 + i * (box + gap)) };
}
function updateSlotAnim(rdt) {
  const cur = slotIds();
  if (cur.join() !== slotAnim.prev.join()) {
    cur.forEach((id, i) => { const j = slotAnim.prev.indexOf(id); slotAnim.items.set(id, { from: j < 0 ? i + 1 : j, to: i, t: 0, fresh: j < 0 }); });
    slotAnim.prev = cur.slice();
  }
  for (const [, a] of slotAnim.items) a.t += rdt;
  if (slotAnim.ghost) { slotAnim.ghost.t += rdt; if (slotAnim.ghost.t > 0.6) slotAnim.ghost = null; }
}
function drawBottom(rdt, s, L, Rt, B, W, h) {
  updateSlotAnim(rdt);
  const ids = slotIds(), active = ids[G.activeSlot], sk = SKILLS[active] || {};
  let topOfBar, P = null;
  if (TOUCH.on) topOfBar = drawTouchControls(s, h);
  else {
    P = slotPositions(3, s, W, B);
    if (ids.length === 3 && !fifoTaught && G.level !== 2) PX.text(ctx, '← oldest leaves next', P.xs[0] - 4 * s, P.y0 - 18 * s, s, '#b9ad93', { outline: OUT });
    for (let i = 0; i < 3; i++) drawSlot(s, P.xs[i], P.y0, P.box, i, rdt, true);
    // ghost of the skill that just left, dropping out of slot 1
    if (slotAnim.ghost) { const g = slotAnim.ghost, k = g.t / 0.6; drawSkillIcon(ctx, SKILLS[g.id] ? SKILLS[g.id].icon : g.id, P.xs[0] - Math.round(14 * k) * s + (P.box - ICON_PX * s) / 2, P.y0 + Math.round(10 * k * k) * s + (P.box - ICON_PX * s) / 2, s, 1 - k); }
    if (!HUD.narrow) { keyTab(s, P.x0 - 17 * s, P.y0 + P.box / 2 - 6 * s, 'Q', -1); keyTab(s, P.x0 + P.total + 3 * s, P.y0 + P.box / 2 - 6 * s, 'E', 1); }
    topOfBar = P.y0 - 12 * s;
    // name + power plate right of the slots; when it would leave the screen (narrow, G-f) it sits above the slot row,
    // over the "oldest" line, right-aligned to the slots
    let rx = P.x0 + P.total + (HUD.narrow ? 4 : 22) * s, ry = P.y0 - 2 * s;
    const pw = (Math.max(PX.measure(sk.name || ''), 38 + PX.measure(powerText(G.power, sk.weapon || 'sword') || 'power')) + 8) * s, phh = P.box + 2 * s;
    if (rx - 4 * s + pw > Rt) { rx = Math.max(L + 4 * s, P.x0 + P.total - pw + 4 * s); ry = P.y0 - 18 * s - 4 * s - phh; topOfBar = ry - 2 * s; }
    PX.plate(ctx, rx - 4 * s, ry, pw, phh, s, { border: '#5d4c35', fill: 'rgba(9,11,17,0.8)' });
    if (sk.name) PX.text(ctx, sk.name, rx, ry + 3 * s, s, '#ffe2a0', { outline: OUT });
    drawPower(s, rx, ry + 13 * s, sk.weapon || 'sword', rdt);
    drawWeave(s, rx - 4 * s + pw - 62 * s, ry - 14 * s);                 // right-aligned: clear of the "oldest" line
  }
  drawCast(s, P, topOfBar - (ids.length === 3 && !TOUCH.on && !fifoTaught && G.level !== 2 ? 4 * s : 0), h, rdt, L, Rt);
}
/** Weave window (round 2): after a hit, a different skill's first hit within 2 s deals +30 %. A violet chip with the time left. */
function weaveState() {
  const w = G.weave; if (!w || !w.active) return null;
  if (!slotIds().some((id) => id && id !== w.skill)) return null;          // no other skill held: nothing to weave into
  const left = Number.isFinite(w.t) ? w.t : Number.isFinite(w.left) ? w.left : 1;
  return { k: sat(left / (w.max || 2)), from: w.skill || w.from || w.id || null, flash: w.flash || 0 };
}
function drawWeave(s, x, y) {
  const ws = weaveState(); if (!ws) return;
  const w = 62 * s;
  PX.plate(ctx, x, y, w, 12 * s, s, { border: ws.flash > 0 && Math.floor(HUD.rt * 12) % 2 ? '#ffffff' : '#8a5ac8', fill: 'rgba(24,12,40,0.9)' });
  PX.text(ctx, 'WEAVE +30%', x + 4 * s, y + 2 * s, s, '#e2c8ff', { shadow: OUT });
  ctx.fillStyle = '#d6b8ff'; ctx.fillRect(x + 2 * s, y + 10 * s, Math.round((w - 4 * s) * ws.k / s) * s, s);
}
function drawSlot(s, x, y, box, i, rdt, keys) {
  const ids = slotIds(), id = ids[i], act = i === G.activeSlot && id, full = ids.length === 3;
  const a = id ? slotAnim.items.get(id) : null;
  let off = 0, alpha = 1;
  if (a && a.t < 0.28) { const k = 1 - (1 - a.t / 0.28) ** 3; off = Math.round((a.from - a.to) * (box + 5 * s) / s * (1 - k)) * s; if (a.fresh) alpha = k; }
  const lift = act ? 2 * s : 0;
  PX.plate(ctx, x, y - lift, box, box, s, { border: act ? '#e8b04a' : full && i === 0 ? '#4a3c2c' : '#5d4c35', fill: act ? 'rgba(70,46,16,0.92)' : 'rgba(9,11,17,0.8)', hi: act ? '#ffe2a0' : undefined });
  if (id) {
    const sk = SKILLS[id] || {};
    drawSkillIcon(ctx, sk.icon || id, x + off + (box - ICON_PX * s) / 2, y - lift + (box - ICON_PX * s) / 2, s, (full && i === 0 && !act ? 0.75 : 1) * alpha);
    if (sk.placeholder) { ctx.fillStyle = '#b9ad93'; ctx.fillRect(x + box - 4 * s, y - lift + 2 * s, s, s); }
    // cooldown: a dark shutter from the top, in whole font pixels (round 2: keys 1–3 fire each slot on its own)
    const cd = slotCdFrac(i);
    const busy = G.slotCd && G.slotCd[i] && G.slotCd[i].busy;
    if (cd > 0) { const hh = Math.round((box - 2 * s) * cd / s) * s; ctx.fillStyle = busy ? 'rgba(9,11,17,0.72)' : 'rgba(9,11,17,0.42)'; ctx.fillRect(x + s, y - lift + s, box - 2 * s, hh); }
    // weave corner marks: removed in round 2b
    void weaveState;
    // (round 2b: the violet '+' corner on weave-ready slots is dropped; the WEAVE chip says it)
  }
  if (full && i === 0) {                                     // "oldest" tag: an hourglass on the top-left corner, apart from the active frame
    PX.plate(ctx, x - 4 * s, y - lift - 5 * s, 11 * s, 13 * s, s, { border: '#8f846e', fill: 'rgba(9,11,17,0.92)' });
    PX.icon(ctx, 'hourglass', x - 2 * s, y - lift - 3 * s, s);
  }
  if (false) {                                               // round 2b: the pips say the level; no second badge on the slot
    const bx = x + box - 7 * s, by = y - lift - 4 * s;
    PX.plate(ctx, bx, by, 10 * s, 11 * s, s, { border: '#e8b04a', fill: 'rgba(70,46,16,0.95)' });
    PX.text(ctx, String(G.power), bx + 5 * s, by + s, s, '#ffe2a0', { align: 'c' });
  }
  // key labels (round 2, U3): each slot's key fires it toward the facing; the mouse icon marks the slot a click fires
  if (keys) {
    const kx = x + box / 2 - 5 * s, ky = y + box + s;
    PX.plate(ctx, kx, ky, 10 * s, 10 * s, s, { border: id ? (act ? '#e8b04a' : '#8f846e') : '#4a3c2c', fill: 'rgba(9,11,17,0.9)' });
    PX.text(ctx, `${i + 1}`, kx + 5 * s, ky + s, s, id ? (act ? '#ffe2a0' : '#e9dfc8') : '#6a5f58', { align: 'c' });
    if (act) drawSkillIcon(ctx, 'mouse', kx - 12 * s, ky - s, s);
  }
}
function drawPower(s, x, y, weapon, rdt) {
  fx.power = Math.max(0, fx.power - rdt);
  const maxed = G.power >= PMAX;
  for (let i = 0; i < PMAX; i++) {
    const on = i < G.power, px = x + i * 9 * s, flash = on && fx.power > 0 && i === G.power - 1 && Math.floor(fx.power * 12) % 2 === 0;
    ctx.fillStyle = OUT; ctx.fillRect(px + s, y, 5 * s, 7 * s); ctx.fillRect(px, y + s, 7 * s, 5 * s);
    ctx.fillStyle = on ? '#a8742a' : '#6a5a44'; ctx.fillRect(px + 2 * s, y + s, 3 * s, 5 * s); ctx.fillRect(px + s, y + 2 * s, 5 * s, 3 * s);
    if (on) { const glow = maxed && Math.floor(HUD.rt * 5 + i) % 4 === 0; ctx.fillStyle = flash || glow ? '#ffffff' : maxed ? '#ff9a3c' : '#e8b04a'; ctx.fillRect(px + 2 * s, y + 2 * s, 3 * s, 3 * s); ctx.fillStyle = flash ? '#ffffff' : '#ffe2a0'; ctx.fillRect(px + 2 * s, y + 2 * s, s, s); }
    else { ctx.fillStyle = '#15121a'; ctx.fillRect(px + 2 * s, y + 2 * s, 3 * s, 3 * s); }
  }
  const txt = TOUCH.on ? (G.power >= PMAX ? 'Ring' : G.power ? `×${G.power}` : '') : powerText(G.power, weapon), tx = x + 38 * s, ty = y - s;   // touch: short, the TAKE button sits right of it
  if (txt) PX.text(ctx, txt, tx, ty, s, maxed ? '#ffd23a' : '#ffb070', { outline: OUT });
  else PX.text(ctx, 'power', tx, ty, s, '#6a5f58', { outline: OUT });
}
/** ◀Q / E▶ key tab beside the slots (12 × 12 font px): the arrow says which way the selection moves. */
function keyTab(s, x, y, key, dir) {
  PX.plate(ctx, x, y, 14 * s, 12 * s, s, { border: '#5d4c35', fill: 'rgba(9,11,17,0.8)' });
  ctx.fillStyle = '#b9ad93';
  const tipX = dir < 0 ? x + 2 * s : x + 11 * s, cy = y + 6 * s;
  for (let c = 0; c < 3; c++) ctx.fillRect(tipX - dir * c * s, cy - c * s - s, s, (2 * c + 1) * s);
  PX.text(ctx, key, dir < 0 ? x + 9 * s : x + 5 * s, y + 2 * s, s, '#e9dfc8', { align: 'c' });
}
// skills.js: h.cast = { id, t, total } while a staff spell charges, else null (the cast fires by itself at 2 s)
function castState(h) {
  if (fx.castEnded > 0 || h.dead) return null;
  if (h.cast) { const id = h.cast.id || (h.action && h.action.id), tot = h.cast.total || (SKILLS[id] || {}).castTime || 0.7; return { k: sat(h.cast.k !== undefined ? h.cast.k : h.cast.t / tot), id, total: tot }; }
  if (h.cast === undefined && h.state === 'cast' && h.castK !== undefined) return { k: sat(h.castK), id: h.action && h.action.id, total: (h.action && h.action.castTime) || 0.7 };
  return null;
}
/**
 * Cast bar (round 2: it sat over the hero in some frames). Wide screens: a plate LEFT of the slot row, level with the
 * slots, so it never reaches the middle of the screen where the camera keeps the hero. Narrow screens and touch: above
 * the slots, pushed to the screen side away from the hero, and lifted over the hero's screen box if they still meet.
 */
function drawCast(s, P, top, h, rdt = 1 / 60, L = 0, Rt = HUD.W) {
  fx.castEnded = Math.max(0, (fx.castEnded || 0) - rdt);
  const c = castState(h); fx.cast = c ? Math.min(1, fx.cast + 0.25) : 0;      // hidden at once when the cast ends
  if (!c) return;
  const k = c.k, id = c.id, sk = SKILLS[id] || {};
  const col = ELEM_COL[sk.element || id] || '#8fc7ff', w = 76 * s, pw = w + 8 * s, ph = 31 * s;   // G-f: room for the second line
  let px, py;
  const besideRight = P ? P.x0 - 23 * s : 0;                                  // left of the ◀Q tab
  if (P && besideRight - pw >= L) { px = besideRight - pw; py = P.y0 + P.box - ph + s; }
  else {
    worldToScreen(h.x, h.y + 0.9, h.z, _p);
    const heroRight = _p.x > (L + Rt) / 2;
    px = heroRight ? L : Rt - pw; py = top - ph - 14 * s;
    // the hero's screen box (about 1.9 u tall, 1.2 u wide): lift the plate above it if they still meet
    worldToScreen(h.x, h.y + 2.0, h.z, _c); const upx = (R.dw / (R.iw || R.dw)) / (R.px || 0.05), hx0 = _p.x - 0.6 * upx, hx1 = _p.x + 0.6 * upx;
    if (px < hx1 && px + pw > hx0 && py < _p.y + (_p.y - _c.y) && py + ph > _c.y) py = Math.max(s, _c.y - ph - 4 * s);
  }
  const x = px + 4 * s, yy = py + 4 * s;
  ctx.globalAlpha = fx.cast;
  PX.plate(ctx, px, py, pw, ph, s, { border: '#5d4c35', fill: 'rgba(9,11,17,0.86)' });
  PX.text(ctx, `${sk.name || 'Casting'}…`, x, yy - s, s, col, { shadow: OUT });
  PX.text(ctx, `${(k * c.total).toFixed(1)} s`, x + w, yy - s, s, '#b9ad93', { align: 'r', shadow: OUT });
  const by = yy + 9 * s;
  ctx.fillStyle = '#20242e'; ctx.fillRect(x, by, w, 4 * s);
  ctx.fillStyle = col; ctx.fillRect(x, by, Math.round(w * k / s) * s, 4 * s);
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x, by, Math.round(w * k / s) * s, s);
  for (let i = 1; i < 4; i++) { ctx.fillStyle = OUT; ctx.fillRect(x + Math.round(w * i / 4 / s) * s, by, s, 4 * s); }
  PX.text(ctx, 'roll cancels', x, by + 6 * s, s, '#8f846e', { shadow: OUT });
  ctx.globalAlpha = 1;
}
// Touch: the slot buttons and the roll button (rects from touch.js), drawn in the same pixel style.
function drawTouchControls(s, h) {
  const Lb = TOUCH.layout; if (!Lb) return 0;
  // stick
  const st = TOUCH.stick, bx = st.active ? st.ox : Lb.stick.x, byy = st.active ? st.oy : Lb.stick.y, rr = Lb.stick.r;
  ctx.globalAlpha = st.active ? 0.85 : 0.45;
  ring(bx, byy, rr, s, '#e9dfc8'); ring(bx, byy, rr - 3 * s, s, OUT);
  const kx = st.active ? st.kx : 0, ky = st.active ? st.ky : 0, nx = bx + Math.round(kx * rr * 0.6 / s) * s, ny = byy + Math.round(ky * rr * 0.6 / s) * s;
  ctx.fillStyle = OUT; ctx.fillRect(nx - 7 * s, ny - 6 * s, 14 * s, 12 * s); ctx.fillRect(nx - 6 * s, ny - 7 * s, 12 * s, 14 * s);
  ctx.fillStyle = '#e9dfc8'; ctx.fillRect(nx - 6 * s, ny - 5 * s, 12 * s, 10 * s); ctx.fillRect(nx - 5 * s, ny - 6 * s, 10 * s, 12 * s);
  ctx.globalAlpha = 1;
  // slot buttons: each fires its own skill (round 2), numbered like the keys
  const full = slotIds().length === 3;
  Lb.slots.forEach((b, i) => {
    const pressed = TOUCH.pressed === i; drawSlot(s, b.x, b.y + (pressed ? s : 0), b.w, i, 0, false);
    PX.text(ctx, `${i + 1}`, b.x + 3 * s, b.y + b.h - 10 * s + (pressed ? s : 0), s, '#8f846e', { outline: OUT });
  });
  // TAKE button while a skill orb is in reach
  const tb = Lb.take;
  if (tb && currentPrompt() && G.phase === 'play') {
    const tp = TOUCH.takeDown, pulse = Math.floor(HUD.rt * 3) % 2 === 0;
    PX.plate(ctx, tb.x, tb.y + (tp ? s : 0), tb.w, tb.h, s, { border: tp || pulse ? '#e8b04a' : '#a8742a', fill: 'rgba(70,46,16,0.92)', hi: '#ffe2a0' });
    PX.text(ctx, 'TAKE', tb.x + tb.w / 2, tb.y + tb.h / 2 - 4 * s + (tp ? s : 0), s, '#ffe2a0', { align: 'c' });
  }

  if (slotAnim.ghost) { const g = slotAnim.ghost, k = g.t / 0.6, b = Lb.slots[0]; drawSkillIcon(ctx, SKILLS[g.id] ? SKILLS[g.id].icon : g.id, b.x - Math.round(10 * k) * s + (b.w - ICON_PX * s) / 2, b.y + Math.round(10 * k * k) * s + (b.w - ICON_PX * s) / 2, s, 1 - k); }
  // roll button
  const rb = Lb.roll, rp = TOUCH.rollDown;
  PX.plate(ctx, rb.x, rb.y + (rp ? s : 0), rb.w, rb.h, s, { border: rp ? '#e8b04a' : '#5d4c35', fill: 'rgba(9,11,17,0.78)' });
  PX.text(ctx, 'ROLL', rb.x + rb.w / 2, rb.y + rb.h / 2 - 4 * s + (rp ? s : 0), s, h.rollCd > 0 ? '#6a5f58' : '#e9dfc8', { align: 'c' });
  // small buttons: zoom and pause
  for (const b of Lb.small) { PX.plate(ctx, b.x, b.y, b.w, b.h, s, { border: '#5d4c35', fill: 'rgba(9,11,17,0.7)' }); PX.text(ctx, b.label, b.x + b.w / 2, b.y + b.h / 2 - 4 * s, s, '#e9dfc8', { align: 'c' }); }
  const sk = SKILLS[slotIds()[G.activeSlot]] || {};
  // phones (round 2b): the column over slot 1 keeps only the hourglass; pips and the WEAVE chip sit left of TAKE
  const pxR = (tb ? tb.x : Lb.roll.x) - 4 * s, pwid = 38 + PX.measure(G.power >= PMAX ? 'Ring' : G.power ? `×${G.power}` : '');
  const py = (tb ? tb.y : Lb.roll.y - 22 * s) + 5 * s;
  drawPower(s, pxR - pwid * s, py, sk.weapon || 'sword', 1 / 60);
  drawWeave(s, pxR - 62 * s, py - 16 * s);
  return py - (weaveState() ? 20 : 4) * s;
}
function ring(cx, cy, r, s, col) {                     // pixel circle outline in whole font pixels
  ctx.fillStyle = col; const R0 = Math.round(r / s), n = Math.ceil(R0 * 7);
  for (let a = 0; a < n; a++) { const t = a / n * Math.PI * 2; ctx.fillRect(cx + Math.round(Math.cos(t) * R0) * s, cy + Math.round(Math.sin(t) * R0) * s, s, s); }
}

// ---- messages: tip box (typewriter) and pickup banner
let blipN = 0, tipBottom = 0;
function drawMessages(rdt, s, W, H, topY, B) {
  tipBottom = topY;
  // tips
  if (!tip.cur && tipQ.length && G.phase === 'play' && !(hazardNear && tipQ[0].prio < 3) && !(tutorialHold && tipQ[0].key && tipQ[0].key.startsWith('controls'))) {
    const q = tipQ.shift(), maxW = Math.min(132, Math.floor((W / s) - 30 - (TOUCH.on ? 26 : 0)));   // round 3: narrow, docked
    tip.cur = q; tip.ty = makeTyper(q.text, maxW - (q.icon ? 18 : 0), 42); tip.hold = q.dur; tip.fade = 1; tip.age = 0; blipN = 0;
    tip.ty.skip(); tip.age = 0.1;                                          // round 2b: HUD information, whole line at once (G8)
    sfx('tip', 0, 0, { ui: true });
  }
  if (tip.cur) {
    const ty = tip.ty;
    if (G.phase === 'play') ty.update(rdt, (g) => { if (g.ch !== ' ' && (blipN++ % 2 === 0)) sfx('blip', 0, 0, { ui: true, gain: 0.5 }); });
    if ((ty.done() || tip.cur.cut) && G.phase === 'play') tip.hold -= rdt;
    tip.age += rdt;
    // the box (already sized to the whole text) fades in over 0.1 s with the first letters, so no frame shows it empty
    const a = (tip.hold < 0 ? Math.max(0, 1 + tip.hold / 0.4) : 1) * sat(tip.age / 0.1);
    if (tip.hold < 0 && a <= 0) tip.cur = null;
    else if (a <= 0) { /* first frame: nothing yet */ }
    else {
      const ic = tip.cur.icon ? 18 : 0, pw = (ty.w + 12 + ic) * s, ph = (ty.h + 9) * s;
      let x = Math.round(W / 2 - pw / 2), y = topY + 6 * s;
      // round 2 (L2): in the boss fight the box docks at the side edge away from the boss, under the HP plate, so it
      // never covers the boss or the arena middle
      const dock = tipDock(s, W, pw, ph, topY); if (dock) { x = dock.x; y = dock.y; }
      tipBottom = y + ph;
      ctx.globalAlpha = a;
      PX.plate(ctx, x, y, pw, ph, s, { border: '#5d4c35', fill: 'rgba(9,11,17,0.86)', hi: '#e8b04a' });
      if (tip.cur.icon) drawSkillIcon(ctx, tip.cur.icon, x + 5 * s, y + Math.round((ph / s - ICON_PX) / 2) * s, s);
      drawTyper(ctx, ty, x + (6 + ic) * s, y + 5 * s, s, tip.cur.col, a, true);
      ctx.globalAlpha = 1;
    }
  }
  // banner
  if (!ban.cur && ban.q.length) { const q = ban.q.shift(); ban.cur = q; ban.ty = makeTyper(q.text, 400, 70); ban.ty.skip(); ban.hold = q.dur; }
  if (ban.cur) {
    ban.ty.update(rdt); if (ban.ty.done()) ban.hold -= rdt;
    if (ban.q.length && ban.hold < ban.cur.dur - 0.6) ban.hold = Math.min(ban.hold, 0.2);   // a newer banner waits less
    const a = ban.hold < 0 ? Math.max(0, 1 + ban.hold / 0.35) : 1;
    if (a <= 0) ban.cur = null;
    else {
      // G-e: banners sit in the top third, under the tip box (the camera keeps the hero near the middle); in the boss
      // fight (round 2, L2) they sit just under the top row at base size, clear of the docked tip and the arena
      const bf = bossFight(), bs = HUD.narrow || bf ? s : s + Math.max(1, Math.round(s / 2)), y = Math.round((bf ? topY + 4 * s : Math.max(tipBottom + 6 * s, H * 0.2)) / s) * s;
      drawTyper(ctx, ban.ty, Math.round(W / 2 - ban.ty.w * bs / 2), y, bs, ban.cur.col, a, true);
    }
  }
}

function bossFight() { return boss.shownT > 0 && !!boss.ref && !boss.ref.dead; }
/** Tip box position (round 3): docked in the top-left or top-right corner under the top row, whichever box lies
 * further from what matters on screen: the hero, the road 4 and 8 u ahead, and the boss in its fight. */
const _dk = {}, _dr = {};
function tipDock(s, W, pw, ph, topY) {
  const h = G.hero, Wd = G.world; if (!h || !Wd) return null;
  const pts = [];
  const add = (x, y, z, wgt) => { worldToScreen(x, y, z, _dk); if (_dk.inView) pts.push([_dk.x, _dk.y, wgt]); };
  add(h.x, h.y + 1, h.z, 1.5);
  const t = Wd.roadT(h.x, h.z);
  for (const du of [4, 8]) { Wd.roadAtT(Math.min(1, t + du / Wd.road.length), _dr); add(_dr.x, (_dr.y || h.y) + 0.5, _dr.z, 1); }
  if (bossFight()) { const q = boss.ref; add(q.x, (q.y || 0) + (q.h || 4) * (q.scale || 1) * 0.5, q.z, 2); }
  const y = topY + 6 * s, L = Math.round(6 * s + HUD.safe.l), Rr = Math.round(W - HUD.safe.r - 6 * s - pw);
  const score = (x0) => { let sc = 1e9; for (const [px, py, wgt] of pts) { const dx = Math.max(x0 - px, 0, px - (x0 + pw)), dy = Math.max(y - py, 0, py - (y + ph)); sc = Math.min(sc, Math.hypot(dx, dy) / wgt); } return sc; };
  return { x: score(L) >= score(Rr) ? L : Rr, y };
}
// ---- first sightings (monsters by kind, traps by kind), once per save
function sightings(rdt) {
  if ((sightCd.t -= rdt) > 0 || G.phase !== 'play') return; sightCd.t = 0.25;
  const h = G.hero;
  for (const m of G.monsters) {
    if (m.dead) continue; const k = m.warden ? 'warden' : m.wanted || m.kind;
    if (!SIGHT_TIPS[k] || seen.has('see:' + k)) continue;
    if ((m.aware || m.boss) && Math.hypot(m.x - h.x, m.z - h.z) < 16) { showTip(SIGHT_TIPS[k], 'see:' + k, { col: '#f2e6cf', prio: 1 }); return; }
  }
}
// G-d: a trap kind's tip shows at once (no typewriter, outranking any other line) the first time the hero comes within
// 6 u of that kind while it is working (warning, live, or a boulder rolling)
// Round 2b: while the hero is inside any working trap's approach radius (6.5 u), no other tip is on screen: the one
// showing goes back to the front of the queue and waits, and the kind's own tip (first time) takes the box at once.
let hazardNear = false, tutorialHold = false;
function hazardTips() {
  hazardNear = false; if (G.phase !== 'play') return;
  const h = G.hero;
  let fresh = null;
  for (const t of G.traps || []) {
    const k = t.kind, sl = t.slot || t;
    const live = t.state === 'warn' || t.state === 'active' || (t.list && t.list.length) || t.warnK > 0; if (!live) continue;
    if (trapDist(t, sl, h) >= 6.5) continue;
    hazardNear = true; if (!fresh && SIGHT_TIPS[k] && !seen.has('see:' + k)) fresh = k;
  }
  // round 3 (L2): the controls tutorial waits while any trap is within 10 u (it hid the first vent)
  tutorialHold = (G.traps || []).some((t) => trapDist(t, t.slot || t, h) < 10);
  if (tutorialHold && tip.cur && tip.cur.key && tip.cur.key.startsWith('controls') && !tip.cur.cut) { tipQ.unshift(Object.assign({}, tip.cur, { cut: false })); tip.cur = null; }
  if (hazardNear && tip.cur && tip.cur.prio < 3) {           // park the line on screen behind any hazard line, unchanged
    let i = tipQ.findIndex((q) => q.prio < 3); if (i < 0) i = tipQ.length;
    tipQ.splice(i, 0, Object.assign({}, tip.cur, { cut: false })); tip.cur = null;
  }
  if (fresh) showTip(SIGHT_TIPS[fresh], 'see:' + fresh, { col: '#ffd0a0', prio: 3, instant: true, dur: 3.2 });
}
function segD(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, u = sat(((px - ax) * dx + (pz - az) * dz) / l2); return Math.hypot(px - ax - dx * u, pz - az - dz * u); }
function trapDist(t, sl, h) {
  if (t.kind === 'fire' && sl.dirX !== undefined) return segD(h.x, h.z, sl.x, sl.z, sl.x + sl.dirX * (sl.length || 6), sl.z + sl.dirZ * (sl.length || 6));
  if (sl.path) { let d = 1e9; for (let i = 1; i < sl.path.length; i++) d = Math.min(d, segD(h.x, h.z, sl.path[i - 1][0], sl.path[i - 1][2], sl.path[i][0], sl.path[i][2])); return d; }
  return Math.hypot(sl.x - h.x, sl.z - h.z);
}
export function hudInfo() { return { s: HUD.s, narrow: HUD.narrow, nums: nums.length, prompt: HUD.prompt ? HUD.prompt.text : null, tip: tip.cur ? tip.cur.text : null, tipQueue: tipQ.length, banner: ban.cur ? ban.cur.text : null, touch: TOUCH.on, screen: SCR.name }; }
if (typeof window !== 'undefined') window.__hud = { HUD, hudInfo, showTip, showBanner, nums, addNumber, finishText() { if (tip.ty) tip.ty.skip(); if (ban.ty) ban.ty.skip(); },
  /** Tests: advance HUD animations by sec of real time without rendering the scene. */ tick(sec, step = 1 / 30) { for (let t = 0; t < sec; t += step) drawHUD(step, true); } };
