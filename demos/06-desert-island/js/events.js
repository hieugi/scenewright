// Random events are functions of time (procedural/variants.md section 7): split t into cells, hash(cell) decides whether
// there is an event, when and where. Visuals, sound and verification shots call the same function, so they always match.
import { ihash3 } from './procgen-core.js';

const CELL = 2.4;
export function boltEvent(k, bolt) {
  const h = (i) => ihash3(k, i, 0, 9001);
  if (h(0) > 0.40 * bolt) return null;
  const t0 = k * CELL + h(1) * CELL * 0.85;
  return {
    k, t0,
    strength: 0.55 + 0.75 * h(2),
    cg: h(3) < 0.6,                           // lightning strikes the sea (bolt visible) or only flashes inside the clouds
    az: (h(4) * 2 - 1) * 34,                  // degrees, relative to the view axis
    dist: 1300 + h(5) * 3400,                 // m
    strokes: [0, 0.06 + 0.07 * h(6), 0.17 + 0.16 * h(7)].slice(0, 2 + (h(8) < 0.6 ? 1 : 0)),
    seed: (h(9) * 1e6) | 0,
  };
}
function strokeEnv(dt, strokes) {
  let f = 0;
  for (let i = 0; i < strokes.length; i++) {
    const x = dt - strokes[i];
    if (x >= 0) f = Math.max(f, Math.exp(-x / (i === 0 ? 0.05 : 0.035)) * (i === 0 ? 1 : 0.8));
  }
  return f;
}
/** Lightning state at t: global flash level, flash direction, active event (to draw the bolt and trigger thunder). */
export function lightningAt(t, bolt, viewYaw) {
  const out = { flash: 0, dir: null, ev: null, env: 0 };
  if (bolt < 0.01) return out;
  const k = Math.floor(t / CELL);
  for (let j = k - 1; j <= k; j++) {
    const e = boltEvent(j, bolt);
    if (!e || t < e.t0 || t > e.t0 + 0.9) continue;
    const env = strokeEnv(t - e.t0, e.strokes);
    const f = env * e.strength * Math.min(1, bolt) * (e.cg ? 1 : 0.6) * (2600 / e.dist) ** 0.5;
    if (f > out.flash) {
      const a = viewYaw + e.az * Math.PI / 180, el = 0.14;
      out.flash = f; out.env = env; out.ev = e; out.dir = [Math.sin(a) * Math.cos(el), Math.sin(el), -Math.cos(a) * Math.cos(el)];
    }
  }
  return out;
}
export function listFlashes(a, b, bolt) {
  const r = [];
  for (let k = Math.floor(a / CELL); k <= Math.floor(b / CELL); k++) { const e = boltEvent(k, bolt); if (e && e.t0 >= a && e.t0 <= b) r.push(e); }
  return r;
}
export const BOLT_CELL = CELL;
