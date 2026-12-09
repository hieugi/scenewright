// checks.js — the acceptance checks of SCENE-BRIEF.md §5 that the page can evaluate itself (`?check=1`), computed
// from the running page: the scene graph's real placements, projections, the DOM and the lifecycle counters.
// Each mode reports only what it can evaluate (manual page, `?nogl=1`, live page, live page under reduced motion).
import { measureOscillation, hangingBallHz, dampedHz } from './physical-timing.js';
import { BARS, barDrift, INTRO } from './motion.js';

const SAMPLE_HZ = 120, SAMPLE_S = 12;
const r3 = (x) => Math.round(x * 1000) / 1000;

function dom() {
  const hero = document.getElementById('sw-mobile-hero');
  return {
    hero, h1: document.getElementById('sw-mobile-title'), sub: document.getElementById('sw-mobile-sub'),
    btn: document.getElementById('sw-mobile-start'), fallback: hero && hero.querySelector('.sw-mobile-fallback'),
    canvas: hero && hero.querySelector('canvas'),
  };
}
const area = (r) => Math.max(0, r.width) * Math.max(0, r.height);
const inter = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const opacityOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };

/** headlineIsDom: real HTML outside the canvas, and the button centre hits the button. */
export function headlineIsDom() {
  const d = dom(), parts = { headline: d.h1, subline: d.sub, button: d.btn };
  const details = {};
  let ok = true;
  for (const [k, e] of Object.entries(parts)) {
    const fine = !!e && !(d.canvas && d.canvas.contains(e)) && e.textContent.trim().length > 0 && area(e.getBoundingClientRect()) > 0;
    details[k] = fine ? `${e.tagName.toLowerCase()}: "${e.textContent.trim().slice(0, 40)}"` : 'missing or empty';
    ok = ok && fine;
  }
  const r = d.btn.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const hit = document.elementFromPoint(cx, cy), hitOk = !!hit && (hit === d.btn || d.btn.contains(hit));
  return { name: 'headlineIsDom', ok: ok && hitOk, ...details, buttonCentre: [Math.round(cx), Math.round(cy)], hit: hit ? hit.tagName.toLowerCase() + (hit.id ? `#${hit.id}` : '') : null };
}

/** Projected screen rect (viewport px) of an object's world bounding box. */
function screenRect(I, obj, canvasRect) {
  const { THREE, camera } = I, box = new THREE.Box3().setFromObject(obj), v = new THREE.Vector3();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    v.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).project(camera);
    const x = canvasRect.left + (v.x + 1) / 2 * canvasRect.width, y = canvasRect.top + (1 - v.y) / 2 * canvasRect.height;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { left: x0, top: y0, right: x1, bottom: y1, width: x1 - x0, height: y1 - y0 };
}

export function runChecks(I, mode, pageErrors) {
  const out = [];
  if (mode.nogl || !I) {
    const d = dom(), cs = d.fallback && getComputedStyle(d.fallback), fr = d.fallback && d.fallback.getBoundingClientRect();
    const hr = d.hero.getBoundingClientRect();
    const visible = !!d.fallback && cs.display !== 'none' && cs.visibility !== 'hidden' && opacityOf(d.fallback) > 0.9 && area(fr) >= 0.95 * area(hr);
    const hOp = opacityOf(d.h1), readable = hOp > 0.99 && area(d.h1.getBoundingClientRect()) > 0 && getComputedStyle(d.h1).visibility !== 'hidden';
    const hd = headlineIsDom();
    out.push({ name: 'fallbackWorks', ok: visible && readable && hd.ok && pageErrors === 0, fallbackVisible: visible, headlineOpacity: r3(hOp),
      buttonHit: hd.hit, pageErrors, webgl: I ? 'mounted' : 'not mounted (CSS still)' });
    out.push(hd);
    return out;
  }
  if (mode.manual) {
    const motion = motionChecks(I); // sampled with the entrance on (SCENE-BRIEF.md §5b)
    out.push(...motion, headlineIsDom(), ...frameChecks(I), ...introChecks(I, motion));
    return out;
  }
  // live page
  const L = I.life;
  if (I.reduced) {
    const d = dom(), ops = [d.h1, d.sub, d.btn].map(opacityOf), anims = [d.h1, d.sub, d.btn].reduce((n, e) => n + e.getAnimations().length, 0);
    out.push({ name: 'reducedMotionStill', ok: !I.running && L.loopFrames === 0 && ops.every((o) => o > 0.99) && anims === 0 && I.t === mode.reducedT,
      running: I.running, loopFrames: L.loopFrames, poseT: I.t, chosenT: mode.reducedT, opacities: ops.map(r3), cssAnimations: anims });
  }
  if (L.wasOffscreen && L.cameBack) {
    out.push({ name: 'pausesOffscreen', ok: L.framesWhileOff === 0 && L.framesAfterBack > 0, framesWhileOff: L.framesWhileOff,
      framesAfterBack: L.framesAfterBack, graceMs: 500, loopFrames: L.loopFrames });
  }
  return out;
}

/** Sample the scene graph itself (pose only, no render) for 12 s at 120 Hz, then put the frame back. */
function motionChecks(I) {
  const objs = I.mobile.pieceObj.filter((o) => o.p.index < I.props.pieces), props = I.props, n = SAMPLE_S * SAMPLE_HZ;
  const swing = objs.map(() => new Float64Array(n)), barYaw = BARS.map(() => new Float64Array(n));
  const yawOf = (m) => Math.atan2(m.elements[8], m.elements[0]);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_HZ;
    I.pose(t, null); // without any gust: the free motion
    objs.forEach((o, j) => { const dx = o.centre.x - o.attach.x, dy = o.centre.y - o.attach.y; swing[j][i] = Math.atan2(dx, -dy); });
    BARS.forEach((b, j) => { barYaw[j][i] = yawOf(I.mobile.barMesh[b.id].matrix); });
  }
  I.restore();
  const unwrap = (a) => { for (let i = 1; i < a.length; i++) { let d = a[i] - a[i - 1]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; a[i] = a[i - 1] + d; } return a; };
  BARS.forEach((b, j) => unwrap(barYaw[j]));

  const per = objs.map((o, j) => {
    const m = measureOscillation(swing[j], 1 / SAMPLE_HZ), want = hangingBallHz(o.p.L, o.p.r);
    return { piece: o.p.name, L: r3(o.p.L), r: r3(o.p.r), formulaHz: r3(want), measuredHz: m ? r3(m.hz) : null, errPct: m ? Math.round((m.hz / want - 1) * 1000) / 10 : null };
  });
  const swingOk = per.every((x) => x.measuredHz !== null && Math.abs(x.errPct) <= 5);
  const sorted = [...per].sort((a, b) => a.L - b.L);
  // strict order on unrounded measurements: longer effective length, lower frequency
  const raw = objs.map((o, j) => ({ L: o.p.L, hz: (measureOscillation(swing[j], 1 / SAMPLE_HZ) || { hz: NaN }).hz })).sort((a, b) => a.L - b.L);
  const strict = raw.every((x, k) => Number.isFinite(x.hz) && (k === 0 || (x.L > raw[k - 1].L && x.hz < raw[k - 1].hz)));

  const bars = BARS.map((b, j) => {
    const parent = b.parent ? BARS.findIndex((q) => q.id === b.parent) : -1, s = new Float64Array(n);
    for (let i = 0; i < n; i++) { const t = i / SAMPLE_HZ, local = barYaw[j][i] - (parent >= 0 ? barYaw[parent][i] : 0); s[i] = local - b.yaw0 - barDrift(b, t, props); }
    const m = measureOscillation(s, 1 / SAMPLE_HZ);
    const hzErr = m ? m.hz / b.hz - 1 : null, zErr = m ? m.zeta / b.zeta - 1 : null;
    return { bar: b.name, declaredHz: b.hz, declaredZeta: b.zeta, measuredHz: m ? r3(m.hz) : null, dampedHz: r3(dampedHz(b.hz, b.zeta)),
      measuredZeta: m ? r3(m.zeta) : null, hzErrPct: m ? Math.round(hzErr * 1000) / 10 : null, zetaErrPct: m ? Math.round(zErr * 1000) / 10 : null,
      ok: !!m && Math.abs(hzErr) <= 0.05 && Math.abs(zErr) <= 0.15 };
  });
  return [
    { name: 'swingMatchesLength', ok: swingOk, tolerancePct: 5, sampled: `${SAMPLE_S} s at ${SAMPLE_HZ} Hz from the scene graph`, pieces: per },
    { name: 'longerIsSlower', ok: strict, order: sorted.map((x) => `${x.piece} L=${x.L} ${x.measuredHz} Hz`) },
    { name: 'barDecayMatchesZeta', ok: bars.every((x) => x.ok), detrend: 'declared drift term removed (yaw0 + spin drift)', window: '0-12 s', bars },
  ];
}

/** The entrance (§5b): starts above the hero's top edge, ends exactly in the rest pose, keeps the measured physics. */
function introChecks(I, motion) {
  if (!I.intro.on) return [{ name: 'introSettles', ok: false, reason: 'entrance switched off (?intro=0)' }];
  const d = dom(), hr = d.hero.getBoundingClientRect(), cr = I.canvas.getBoundingClientRect(), { THREE } = I;
  const objs = I.mobile.pieceObj.filter((o) => o.p.index < I.props.pieces);
  const items = [...objs.map((o) => ({ name: o.p.name, obj: o.g })), ...Object.values(I.mobile.barMesh).map((m) => ({ name: m.name, obj: m }))];
  I.pose(0, null, true);
  let lowest = -Infinity, lowestName = '';
  for (const it of items) { const r = screenRect(I, it.obj, cr), below = r.bottom - hr.top; if (below > lowest) { lowest = below; lowestName = it.name; } }
  // the pose with and without the entrance, from INTRO.end to 12 s every 0.25 s: piece centres and bar ends
  const snap = () => [...objs.map((o) => o.centre.clone()),
    ...BARS.flatMap((b) => [-b.half, b.half].map((x) => new THREE.Vector3(x, 0, 0).applyMatrix4(I.mobile.barWorld[b.id])))];
  let maxMm = 0, worstT = null;
  for (let t = INTRO.end; t <= 12 + 1e-9; t += 0.25) {
    I.pose(t, null, true); const a = snap();
    I.pose(t, null, false); const b = snap();
    a.forEach((v, k) => { const mm = v.distanceTo(b[k]) * 1000; if (mm > maxMm) { maxMm = mm; worstT = t; } });
  }
  I.restore();
  const keep = motion.filter((m) => ['swingMatchesLength', 'longerIsSlower', 'barDecayMatchesZeta'].includes(m.name));
  return [
    { name: 'introSettles', ok: lowest < 0 && maxMm <= 0.5, startLowestPxBelowTop: Math.round(lowest), lowestAtStart: lowestName,
      settledFromS: INTRO.end, maxDiffMm: r3(maxMm), worstT, liftM: I.intro.liftM },
    { name: 'introKeepsPhysics', ok: keep.length === 3 && keep.every((m) => m.ok), checks: keep.map((m) => `${m.name}: ${m.ok ? 'pass' : 'FAIL'}`) },
  ];
}

function frameChecks(I) {
  const d = dom(), hr = d.hero.getBoundingClientRect(), cr = I.canvas.getBoundingClientRect();
  const items = [...I.mobile.pieceObj.filter((o) => o.p.index < I.props.pieces).map((o) => ({ name: o.p.name, obj: o.g, piece: true })),
    ...Object.values(I.mobile.barMesh).map((m) => ({ name: m.name, obj: m, piece: false }))];
  const rects = items.map((it) => ({ ...it, rect: screenRect(I, it.obj, cr) }));
  const outside = [];
  let minMargin = Infinity;
  for (const it of rects) {
    const m = Math.min(it.rect.left - hr.left, hr.right - it.rect.right, it.rect.top - hr.top, hr.bottom - it.rect.bottom);
    minMargin = Math.min(minMargin, m);
    if (m < -0.5) outside.push(`${it.name} (${Math.round(m)} px)`);
  }
  const pieceRects = rects.filter((x) => x.piece).map((x) => x.rect);
  const frac = (el) => { const r = el.getBoundingClientRect(); return pieceRects.reduce((s, p) => s + inter(r, p), 0) / Math.max(1, area(r)); };
  const fh = frac(d.h1), fb = frac(d.btn);
  return [
    { name: 'piecesInFrame', ok: outside.length === 0, viewport: [innerWidth, innerHeight], hero: [Math.round(hr.width), Math.round(hr.height)], checked: rects.length,
      minMarginPx: Math.round(minMargin), outside },
    { name: 'textClearOfMobile', ok: fh <= 0.04 && fb <= 0.04, headlineOverlapPct: r3(fh * 100), buttonOverlapPct: r3(fb * 100), limitPct: 4 },
  ];
}

/** Pairs of pieces whose bounding spheres intersect at the current pose. */
export function overlaps(I) {
  const objs = I.mobile.pieceObj.filter((o) => o.p.index < I.props.pieces), out = [];
  for (let i = 0; i < objs.length; i++) for (let j = i + 1; j < objs.length; j++) {
    const a = objs[i], b = objs[j], d = a.centre.distanceTo(b.centre);
    if (d < a.bound + b.bound) out.push({ a: a.p.name, b: b.p.name, distance: r3(d), minimum: r3(a.bound + b.bound) });
  }
  return out;
}
