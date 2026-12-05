// Screens and transitions in pixel style (scenewright-gameplay systems.md §6–7, loop-input.md §6):
//   title card   the world is frozen behind it; a click / tap / key starts the run, and that gesture starts audio.
//   pause        Esc (main.js) or the tab being hidden; click, tap or Esc resumes; R restarts, M mutes.
//   death        cover, swap, uncover: slow-mo (game.js), a dithered cover in blocks of whole font pixels closes,
//                the hero is moved to the shrine at full cover (game.js respawn), the cover opens again.
//   result card  coins counted up with chord-tuned ticks, time, deaths, kills, best run (localStorage, game.js writes it);
//                after level 2 it is the whole run (both levels' times as splits), a level-2-only run is a practice run.
//   level card   level 1's gate → the cover closes, "Moonlit Garden" in big pixel letters on a night plate while level 2
//                is built (main.js G.levelCard, real-time clock), the cover opens.
// No rooms: every transition is a full-screen cover drawn in code (Bayer-ordered blocks), no images.
import * as PX from './lib/pixel-font.js';
import { G, bus, sat, clamp } from './state.js';
import { initAudio, sfx, toggleMute, AU } from './audio.js';
import { clearInput } from './game.js';

export const SCR = { name: 'none', cover: 0, t: 0, deathT: -1, uncoverT: -1, titleOut: -1, winT: -1, toast: null, toastT: 0 };
const OUT = '#0b0d14';
const DEATH_DELAY = 2.2;   // real seconds from death to respawn (game.js gameStep)

/** Whether the run starts on the title card (not for reels, views, frame captures or ?title=0). */
export function wantTitle() {
  const P = G.params || {};
  if (P.title === '1') return true;
  if (P.title === '0' || G.flags.reel || G.flags.view || G.flags.manual || G.flags.check) return false;
  return true;
}
function startRun() {
  if (G.phase !== 'title') return;
  initAudio();
  G.phase = 'play'; G.runStart = G.time; SCR.titleOut = 0;
  clearInput(); sfx('uiClick', 0, 0, { ui: true });
  bus.emit('start', {});
}
function resume() { if (G.phase === 'paused') { G.phase = 'play'; clearInput(); sfx('uiClick', 0, 0, { ui: true }); } }
function toast(text) { SCR.toast = text; SCR.toastT = 1.6; }

export function initScreens() {
  // capture phase on window: the gesture that starts or resumes never reaches the game as an attack
  window.addEventListener('pointerdown', (e) => {
    if (G.phase === 'title') { e.stopImmediatePropagation(); e.preventDefault(); startRun(); }
    else if (G.phase === 'paused') { e.stopImmediatePropagation(); e.preventDefault(); initAudio(); resume(); }
    else if (G.phase === 'win' && SCR.winT > 2.5) { e.stopImmediatePropagation(); location.reload(); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (e.code === 'KeyM') { initAudio(); const m = toggleMute(); toast(m ? 'Sound off (M)' : 'Sound on (M)'); return; }
    if (G.phase === 'title' && e.code !== 'Escape' && e.code !== 'KeyH') { startRun(); return; }
    if ((G.phase === 'paused' || G.phase === 'win') && e.code === 'KeyR') { location.reload(); return; }
    if (e.code === 'Escape' && G.phase === 'paused') sfx('uiClick', 0, 0, { ui: true });
  }, true);
  bus.on('death', () => { SCR.deathT = 0; SCR.uncoverT = -1; });
  bus.on('respawn', () => { SCR.deathT = -1; SCR.uncoverT = 0; sfx('respawn', 0, 0, { ui: true }); });
  bus.on('win', () => { SCR.winT = 0; });
  // auto-pause when the tab is hidden (an action game should not run on unseen)
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.phase === 'play' && !G.flags.reel && !G.flags.manual) G.phase = 'paused'; });
}

// ------------------------------------------------------------------------------------------- dithered cover
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const patCache = new Map();
function coverPattern(g, level, cell, col) {
  const key = level + '|' + cell + '|' + col; let p = patCache.get(key);
  if (!p) {
    const c = document.createElement('canvas'); c.width = 4 * cell; c.height = 4 * cell; const x = c.getContext('2d'); x.fillStyle = col;
    for (let i = 0; i < 16; i++) if (BAYER4[i] < level) x.fillRect((i % 4) * cell, (i >> 2) * cell, cell, cell);
    p = g.createPattern(c, 'repeat'); patCache.set(key, p); if (patCache.size > 80) patCache.delete(patCache.keys().next().value);
  }
  return p;
}
/** Cover 0..1 as 17 dither levels of whole-pixel blocks (cell = 2 font px). */
export function drawCover(g, W, H, s, k, col = '#0d0a12') {
  const level = Math.round(sat(k) * 16); if (level <= 0) return;
  if (level >= 16) { g.fillStyle = col; g.fillRect(0, 0, W, H); return; }
  g.fillStyle = coverPattern(g, level, 2 * s, col); g.fillRect(0, 0, W, H);
}

// ------------------------------------------------------------------------------------------- drawing
function card(g, x, y, w, h, s, o = {}) { PX.plate(g, x, y, w, h, s, { border: o.border || '#e8b04a', fill: o.fill || 'rgba(9,11,17,0.92)', hi: o.hi || '#ffe2a0' }); }
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function drawScreens(g, W, H, s, rdt, box) {
  SCR.t += rdt;
  const cx = Math.round(W / 2), big = s * 3, mid = s + Math.max(1, Math.round(s / 2));
  SCR.name = G.phase === 'title' ? 'title' : G.phase === 'paused' ? 'pause' : G.phase === 'dead' ? 'death' : G.phase === 'win' ? 'result' : G.levelCard ? 'level' : 'none';
  if (G.levelCard) { drawLevelCard(g, W, H, s, cx, big, mid, G.levelCard); return; }
  // ---- death: cover closes from 0.5 s to 1.8 s (real time), opens 0.6 s after the respawn
  if (SCR.deathT >= 0) { SCR.deathT += rdt; SCR.cover = sat((SCR.deathT - 0.5) / 1.2); }
  else if (SCR.uncoverT >= 0) { SCR.uncoverT += rdt; SCR.cover = 1 - sat(SCR.uncoverT / 0.6); if (SCR.uncoverT > 0.6) SCR.uncoverT = -1; }
  else if (SCR.titleOut >= 0) { SCR.titleOut += rdt; SCR.cover = 0.55 * (1 - sat(SCR.titleOut / 0.5)); if (SCR.titleOut > 0.5) SCR.titleOut = -1; }
  else SCR.cover = 0;
  // static cards dim the world with a flat fill (readable); transitions use the dithered block cover
  const dim = G.phase === 'title' ? 0.5 : G.phase === 'paused' ? 0.45 : G.phase === 'win' ? 0.45 * sat(SCR.winT / 0.8) : 0;
  if (dim > 0) { g.fillStyle = `rgba(13,10,18,${dim.toFixed(3)})`; g.fillRect(0, 0, W, H); }
  if (SCR.titleOut >= 0 && G.phase !== 'title') { g.fillStyle = `rgba(13,10,18,${(SCR.cover * 0.9).toFixed(3)})`; g.fillRect(0, 0, W, H); }
  else drawCover(g, W, H, s, G.phase === 'title' ? 0 : SCR.cover);
  if (G.phase === 'dead' || SCR.deathT >= 0) {
    const a = sat((SCR.deathT - 0.35) / 0.3);
    if (a > 0) {
      // a solid plate under the words (the dithered cover alone makes them shimmer), and how long until the shrine
      const msg = 'Coins kept. Power lost. Back to the last shrine.', y0 = Math.round(H * 0.42);
      const w = Math.min(W - 8 * s, (Math.max(PX.measure(msg), PX.measure('You fell') * 3) + 20) * s), h = (PX.LINE + 4) * big + 2 * (PX.LINE + 3) * s + 16 * s;
      g.globalAlpha = a; card(g, Math.round(cx - w / 2), y0 - 8 * s, w, h, s, { border: '#7a3a2a', hi: '#c8483a', fill: 'rgba(9,11,17,0.95)' }); g.globalAlpha = 1;
      PX.text(g, 'You fell', cx, y0, big, '#e5553c', { align: 'c', outline: OUT, alpha: a });
      PX.text(g, msg, cx, y0 + (PX.LINE + 4) * big, s, '#e9dfc8', { align: 'c', outline: OUT, alpha: sat((SCR.deathT - 0.8) / 0.3) });
      const rem = Math.max(0, DEATH_DELAY - SCR.deathT);
      PX.text(g, rem > 0.05 ? `Respawning… ${rem.toFixed(1)} s` : 'Respawning…', cx, y0 + (PX.LINE + 4) * big + (PX.LINE + 3) * s, s, '#b9ad93', { align: 'c', alpha: sat((SCR.deathT - 0.8) / 0.3) });
    }
  }
  if (G.phase === 'title') drawTitle(g, W, H, s, cx, big, mid);
  else if (G.phase === 'paused') drawPause(g, W, H, s, cx, mid);
  else if (G.phase === 'win') drawResult(g, W, H, s, cx, mid, rdt);
  // mute toast
  if (SCR.toastT > 0) { SCR.toastT -= rdt; PX.text(g, SCR.toast, cx, box.B - 40 * s, s, '#ffe2a0', { align: 'c', outline: OUT, alpha: sat(SCR.toastT / 0.4) }); }
  if (AU.muted && G.phase === 'play') PX.icon(g, 'mute', box.R - 12 * s, box.B - 10 * s, s, 0.7);
}
function drawTitle(g, W, H, s, cx, big, mid) {
  const touch = (G.params && G.params.touch === '1') || (window.matchMedia && matchMedia('(pointer: coarse)').matches);
  const lines = touch
    ? [['Left thumb', 'move'], ['1 2 3', 'fire that skill, auto-aim'], ['ROLL', 'dodge, cancels a cast'], ['TAKE', 'pick up a skill orb'], ['+ / -', 'zoom']]
    : [['WASD', 'move'], ['Click', 'gold skill toward the mouse'], ['1 2 3', 'fire that skill ahead'], ['Q / E', 'choose the gold skill'], ['F', 'take a skill orb'], ['Space', 'roll: dodge traps and blows'], ['Esc / M', 'pause / sound']];
  const maxW = Math.floor(W / s) - 16, kw = Math.max(...lines.map((l) => PX.measure(l[0]))), vw = Math.max(...lines.map((l) => PX.measure(l[1])));
  const l2 = G.level === 2, TITLE = l2 ? 'MOONLIT GARDEN' : 'SUNSET PASS';
  let bs = big; while (bs > s && PX.measure(TITLE) * bs > (maxW - 8) * s) bs -= s;
  const sub = PX.wrap(l2 ? 'Level 2: through the night garden to the cottage door' : 'One road from the valley gate to the hill temple', maxW - 12), start = touch ? 'Tap to start' : 'Click or press a key to start';
  const ms = PX.measure(start) * mid > (maxW - 8) * s ? s : mid;
  const innerW = Math.max(PX.measure(TITLE) * bs / s, ...sub.map((l) => PX.measure(l)), kw + vw + 10, PX.measure(start) * ms / s);
  const w = Math.min(W - 8 * s, (innerW + 20) * s), LH = (PX.LINE + 2) * s;
  const h = 8 * s + (PX.LINE + 3) * bs + sub.length * LH + 8 * s + lines.length * LH + 10 * s + PX.LINE * ms + 10 * s;
  const x = Math.round(cx - w / 2), y = Math.round(H / 2 - h / 2);
  if (l2) card(g, x, y, w, h, s, NIGHT_PLATE); else card(g, x, y, w, h, s);
  PX.text(g, TITLE, cx, y + 8 * s, bs, l2 ? '#e8eefc' : '#ffd8a8', { align: 'c', shadow: l2 ? '#1a2a4a' : '#7a2a14' });
  let ly = y + 8 * s + (PX.LINE + 3) * bs;
  for (const l of sub) { PX.text(g, l, cx, ly, s, '#e9dfc8', { align: 'c' }); ly += LH; }
  ly += 8 * s;
  const kx = Math.round(cx - (kw + vw + 8) * s / 2 + kw * s);
  for (const [k, v] of lines) { PX.text(g, k, kx, ly, s, '#e8b04a', { align: 'r' }); PX.text(g, v, kx + 8 * s, ly, s, '#e9dfc8'); ly += LH; }
  const a = 0.55 + 0.45 * Math.sin(SCR.t * 3.2);
  PX.text(g, start, cx, ly + 8 * s, ms, '#ffe2a0', { align: 'c', outline: OUT, alpha: a });
  try { const best = JSON.parse(localStorage.getItem('sunsetPass.best') || 'null'); if (best) PX.text(g, `Best: ${best.coins} coins in ${fmtTime(best.time)}`, cx, y + h + 4 * s, s, '#b9ad93', { align: 'c', outline: OUT }); } catch (e) { /* storage blocked */ }
}
function drawPause(g, W, H, s, cx, mid) {
  const w = Math.min(W - 8 * s, 170 * s), h = 66 * s, x = Math.round(cx - w / 2), y = Math.round(H / 2 - h / 2);
  card(g, x, y, w, h, s, { border: '#5d4c35', hi: '#e8b04a' });
  PX.text(g, 'Paused', cx, y + 7 * s, mid + s, '#ffe2a0', { align: 'c', shadow: OUT });
  PX.text(g, 'Esc or click: resume', cx, y + 30 * s, s, '#e9dfc8', { align: 'c' });
  PX.text(g, `R: restart   M: sound ${AU.muted ? 'off' : 'on'}`, cx, y + 41 * s, s, '#b9ad93', { align: 'c' });
  const t = G.time - G.runStart; PX.text(g, `Time ${fmtTime(Math.max(0, t))}   Coins ${G.coins}   Deaths ${G.deaths}`, cx, y + 52 * s, s, '#8f846e', { align: 'c' });
}
let countShown = 0, countAcc = 0;
function drawResult(g, W, H, s, cx, mid, rdt) {
  SCR.winT += rdt;
  const l2 = G.level === 2, splits = l2 && G.levelTimes && G.levelTimes.length ? G.levelTimes : null, practice = l2 && G.map === 'level2';
  const t = SCR.winT, w = Math.min(W - 8 * s, 180 * s), h = (104 + (splits ? 2 * (PX.LINE + 2) : 0)) * s, x = Math.round(cx - w / 2), y = Math.round(H / 2 - h / 2);
  if (t < 0.6) return;
  const slide = Math.round(Math.max(0, 1 - (t - 0.6) / 0.25) * 8) * s;
  if (l2) card(g, x, y + slide, w, h, s, NIGHT_PLATE); else card(g, x, y + slide, w, h, s);
  const head = l2 ? (practice ? 'The cottage door opens' : 'Journey complete') : 'The temple gate opens';
  const ts = PX.measure(head) * mid > w - 8 * s ? s : mid;
  PX.text(g, head, cx, y + 7 * s + slide, ts, l2 ? '#e8eefc' : '#ffe2a0', { align: 'c', shadow: OUT });
  const res = { coins: G.coins, time: G.winTime || 0, deaths: G.deaths, kills: G.stats.kills };
  // coins count up with ticks (the coin sound climbs through the chord), then the rows appear one by one
  if (t > 0.9 && countShown < res.coins) { countAcc += rdt * Math.max(20, res.coins / 1.2); while (countAcc >= 1 && countShown < res.coins) { countAcc -= 1; countShown++; if (countShown % 3 === 0 || countShown === res.coins) sfx('coin', 0, 0, { ui: true, gain: 0.5 }); } }
  const rows = [['Coins', String(countShown), '#ffe2a0'], ['Time', fmtTime(res.time), '#e9dfc8'], ['Deaths', String(res.deaths), '#e9dfc8'], ['Monsters', String(res.kills), '#e9dfc8']];
  let ry = y + 26 * s + slide;
  rows.forEach(([k, v, c], i) => {
    const a = sat((t - 0.9 - i * 0.25) / 0.2); if (a <= 0) return;
    PX.text(g, k, x + 14 * s, ry, s, '#b9ad93', { alpha: a });
    PX.text(g, v, x + w - 14 * s, ry, s, c, { align: 'r', alpha: a });
    if (i === 0) PX.icon(g, 'coin', x + w - 14 * s - PX.measure(v) * s - 11 * s, ry, s, a);
    ry += (PX.LINE + 3) * s;
  });
  if (splits) {
    // the two legs of the run: level 1 to the temple gate, level 2 to the cottage door (smaller rows, indented)
    [['Sunset Pass', splits[0]], ['Moonlit Garden', Math.max(0, res.time - splits[0])]].forEach(([k, v], i) => {
      const a = sat((t - 1.9 - i * 0.15) / 0.2); if (a <= 0) return;
      PX.text(g, k, x + 22 * s, ry, s, '#7f90aa', { alpha: a }); PX.text(g, fmtTime(v), x + w - 14 * s, ry, s, '#93a6c0', { align: 'r', alpha: a });
      ry += (PX.LINE + 2) * s;
    });
  }
  const best = G.best, better = !best || res.coins > best.coins || (res.coins === best.coins && res.time < best.time);
  const a2 = sat((t - 2.0) / 0.3);
  if (a2 > 0 && practice) PX.text(g, 'Practice run: level 2 only', cx, ry + 2 * s, s, '#93a6c0', { align: 'c', alpha: a2 });
  else if (a2 > 0) {
    if (better) PX.text(g, best ? 'New best run!' : 'First run recorded', cx, ry + 2 * s, s, '#9be38a', { align: 'c', alpha: a2 });
    else PX.text(g, `Best: ${best.coins} coins in ${fmtTime(best.time)}`, cx, ry + 2 * s, s, '#b9ad93', { align: 'c', alpha: a2 });
  }
  if (t > 2.5) PX.text(g, 'R or click: play again', cx, y + h - 13 * s + slide, s, l2 ? '#e8eefc' : '#ffe2a0', { align: 'c', alpha: 0.55 + 0.45 * Math.sin(t * 3.2) });
  void clamp;
}
const NIGHT_PLATE = { border: '#6a86b8', fill: 'rgba(6,9,18,0.94)', hi: '#c8d8f4' };
/** Level card: dithered cover closes, the title plate (crescent, big letters, subtitle) holds, the cover opens. */
function drawLevelCard(g, W, H, s, cx, big, mid, c) {
  const t = c.t, k = t < c.close ? t / c.close : t < c.open ? 1 : 1 - (t - c.open) / (c.end - c.open);
  drawCover(g, W, H, s, k, '#060912');
  const a = sat((t - c.close - 0.15) / 0.3) * (1 - sat((t - c.open + 0.25) / 0.25));
  if (a <= 0) return;
  let bs = big + s; while (bs > s && PX.measure(c.title.toUpperCase()) * bs > W - 24 * s) bs -= s;
  const tw = PX.measure(c.title.toUpperCase()) * bs, w = Math.min(W - 8 * s, Math.max(tw, PX.measure(c.sub) * s) + 28 * s), h = (PX.LINE + 4) * bs + 34 * s;
  const x = Math.round(cx - w / 2), y = Math.round(H * 0.42 - h / 2), rise = Math.round((1 - sat((t - c.close - 0.15) / 0.3)) * 6) * s;
  g.globalAlpha = a; card(g, x, y + rise, w, h, s, NIGHT_PLATE); g.globalAlpha = 1;
  // a pixel crescent above the title (two discs of whole font pixels)
  const R0 = 5, mx = cx, my = y + rise + 9 * s;
  g.globalAlpha = a; g.fillStyle = '#f0e2b8';
  for (let j = -R0; j <= R0; j++) for (let i = -R0; i <= R0; i++) if (i * i + j * j <= R0 * R0 && (i - 3) * (i - 3) + (j + 1) * (j + 1) > (R0 - 1) * (R0 - 1)) g.fillRect(mx + (i - 1) * s, my + j * s, s, s);
  g.globalAlpha = 1;
  PX.text(g, c.title.toUpperCase(), cx, y + rise + 18 * s, bs, '#e8eefc', { align: 'c', shadow: '#1a2a4a', alpha: a });
  PX.text(g, c.sub, cx, y + rise + 18 * s + (PX.LINE + 3) * bs, s, '#93a6c0', { align: 'c', alpha: a });
  void mid;
}
