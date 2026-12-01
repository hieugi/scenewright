// Shark swim path as a deterministic function of t (no Three.js: Node can load it to plot and check the path).
// Round 4 (user feedback "the shark is in front of the camera too often"): the shark is no longer patrolling the frame.
// It is away (submerged, out of sight) most of the time and surfaces in VISITS:
//   - first visit ~45 s after t = 0, then one every 80–110 s at noon in sunny or clear weather (every ~2.5 min in light
//     wind, none otherwise: see SHARK_VISITS), each 20–30 s at the surface;
//   - ~70 % of visits far offshore beside the island (48–105 m, never hidden behind it; the open sea left in the frame
//     there is a narrow band, so they swim obliquely along it), ~30 % in front of the island (18–25 m), across the view;
//   - each visit crosses part of the frame on a gently curved line (both directions), sometimes circles once,
//     surfaces over 2 s and dives over 2.5 s; it never comes close to the island (deep water, >= 24 m from its centre).
// Between visits the fin is fully under water (surf = 0), so moving to the next start point is never visible.
// Lookup: linear interpolation in a table sampled every 0.1 s, period 30 min (the wrap point lies inside an away gap).
import { mulberry32 } from './procgen-core.js';
import { CAM } from './config.js';

export const SHARK = { dt: 0.1, period: 1800, maxYawRate: 0.32, maxYawAcc: 0.25 };
// Visits are scheduled at the highest rate (noon, sunny or clear: one every 80–110 s). Each visit has a rank in [0, 1)
// spread evenly (golden-ratio sequence); a visit is shown only while rank < the current shark rate (variants.js), so
// noon + light wind (rate 0.6) sees about 3 visits in 5, i.e. one every ~2.5 min, and the rest none.
export const SHARK_VISITS = { first: 45, gapMin: 80, gapMax: 110, durMin: 20, durMax: 30 };
const ISL = [0, -45];
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// --- the fixed camera's horizontal frame: is a sea point inside the picture (with a margin)?
const camYaw = Math.atan2(CAM.target[0] - CAM.pos[0], -(CAM.target[2] - CAM.pos[2]));
const halfH = Math.atan(Math.tan((CAM.fov * Math.PI / 180) / 2) * 16 / 9); // horizontal half-FOV at 16:9
function inFrame(x, z, margin = 0.8) {
  const dx = x - CAM.pos[0], dz = z - CAM.pos[2];
  const a = wrap(Math.atan2(dx, -dz) - camYaw);
  return Math.abs(a) < halfH * margin;
}
const camDist = (x, z) => Math.hypot(x - CAM.pos[0], z - CAM.pos[2]);
const deep = (x, z) => Math.hypot(x - ISL[0], z - ISL[1]) >= 24;
// beyond the island the sea is hidden behind it: keep far visits out of its angular span (island radius ~12.6 m + margin)
const islYaw = Math.atan2(ISL[0] - CAM.pos[0], -(ISL[1] - CAM.pos[2])), islHalf = Math.asin(15 / Math.hypot(ISL[0] - CAM.pos[0], ISL[1] - CAM.pos[2]));
const visible = (x, z) => camDist(x, z) < camDist(ISL[0], ISL[1]) - 10 || Math.abs(wrap(Math.atan2(x - CAM.pos[0], -(z - CAM.pos[2])) - islYaw)) > islHalf;

function pickVisit(rnd) {
  const near = rnd() < 0.3;
  // the island's deep-water ring (24 m) covers most of the frame between 22 and 70 m, so visits are either beyond
  // the island (far) or in front of it (near, where the old patrol swam all the time)
  const [d0, d1] = near ? [18, 25] : [48, 105];
  for (let tries = 0; tries < 3000; tries++) {
    const a = camYaw + (rnd() * 2 - 1) * halfH * 0.75, d = d0 + rnd() * (d1 - d0);
    const x0 = CAM.pos[0] + Math.sin(a) * d, z0 = CAM.pos[2] - Math.cos(a) * d;
    if (!deep(x0, z0)) continue;
    // swim roughly across the view (perpendicular to the line of sight), either way, 18–28 m
    // near: across the view; far: the open sea left beside the island is a narrow band, so swim obliquely along it
    const side = rnd() < 0.5 ? 1 : -1;
    const len = near ? 18 + rnd() * 10 : 14 + rnd() * 10;
    const h = near ? a + side * Math.PI / 2 + (rnd() - 0.5) * 0.6 : a + (rnd() < 0.5 ? 0 : Math.PI) + side * (0.25 + rnd() * 0.45);
    const x1 = x0 + Math.sin(h) * len, z1 = z0 - Math.cos(h) * len;
    const xm = (x0 + x1) / 2 + Math.cos(h) * (rnd() - 0.5) * 6, zm = (z0 + z1) / 2 + Math.sin(h) * (rnd() - 0.5) * 6;
    if (!deep(x1, z1) || !deep(xm, zm) || z1 > -12 || camDist(x1, z1) < d0 - 6) continue;
    // the whole visit stays in the picture (start, middle and end; a circle needs room around the middle)
    const circle = rnd() < 0.25;
    if (!inFrame(x0, z0, 0.85) || !inFrame(xm, zm, circle ? 0.6 : 0.85) || !inFrame(x1, z1, 0.85)) continue;
    if (!visible(x0, z0) || !visible(xm, zm) || !visible(x1, z1)) continue;
    return { near, from: [x0, z0], via: [xm, zm], to: [x1, z1], circle };
  }
  return { near: false, from: [23, -73], via: [23.5, -64], to: [24, -55], circle: false };   // a known pass in the band right of the island
}

export function buildSharkPath(seed = 4242) {
  const rnd = mulberry32(seed), { dt, period } = SHARK, N = Math.round(period / dt) + 1;
  const X = new Float32Array(N), Z = new Float32Array(N), H = new Float32Array(N), V = new Float32Array(N), S = new Float32Array(N), MODE = new Uint8Array(N), RK = new Float32Array(N);
  // visit schedule (start times and plans), keep the wrap point (t = period) inside a gap
  const visits = [];
  for (let t0 = SHARK_VISITS.first; t0 < period - 60;) {
    const dur = SHARK_VISITS.durMin + rnd() * (SHARK_VISITS.durMax - SHARK_VISITS.durMin);
    visits.push({ t0, dur, rank: (0.15 + visits.length * 0.6180339887) % 1, ...pickVisit(rnd) });
    t0 += SHARK_VISITS.gapMin + rnd() * (SHARK_VISITS.gapMax - SHARK_VISITS.gapMin);
  }
  let vi = 0, x = visits[0].from[0], z = visits[0].from[1], h = 0, v = 0.9, w = 0, surf = 0, leg = 0, turned = 0;
  const startVisit = (V0) => {
    x = V0.from[0]; z = V0.from[1]; h = Math.atan2(V0.via[1] - z, V0.via[0] - x); w = 0; v = 0.9; leg = 0; turned = 0;
  };
  startVisit(visits[0]);
  for (let i = 0; i < N; i++) {
    const t = i * dt;
    while (vi < visits.length - 1 && t >= visits[vi].t0 + visits[vi].dur + 3) { vi++; startVisit(visits[vi]); }
    const vis = visits[vi];
    const active = t >= vis.t0 && t <= vis.t0 + vis.dur + 3;
    if (active) {
      // legs: from → via → (optional circle) → to, then keep heading
      const tgt = leg === 0 ? vis.via : vis.to;
      let hTarget = Math.atan2(tgt[1] - z, tgt[0] - x);
      if (leg === 1 && vis.circle) { hTarget = h + 1.0; if (turned >= Math.PI * 2) leg = 2; }
      if (leg === 0 && Math.hypot(tgt[0] - x, tgt[1] - z) < 3) { leg = 1; turned = 0; }
      if (leg >= 2 || (leg === 1 && !vis.circle && Math.hypot(tgt[0] - x, tgt[1] - z) < 2)) hTarget = h;
      // keep off the island's shallows
      const ix = x - ISL[0], iz = z - ISL[1], id = Math.hypot(ix, iz);
      if (id < 26) { const away = Math.atan2(iz, ix), k = Math.min(1, (26 - id) / 3); hTarget = Math.atan2(Math.sin(hTarget) * (1 - k) + Math.sin(away) * k, Math.cos(hTarget) * (1 - k) + Math.cos(away) * k); }
      const wWant = Math.max(-SHARK.maxYawRate, Math.min(SHARK.maxYawRate, wrap(hTarget - h) * 0.8));
      w += Math.max(-SHARK.maxYawAcc * dt, Math.min(SHARK.maxYawAcc * dt, wWant - w));
      h += w * dt; turned += Math.abs(w * dt);
      const vT = vis.near ? 1.1 : 1.0;
      v += Math.max(-0.25 * dt, Math.min(0.25 * dt, vT - v));
      x += Math.cos(h) * v * dt; z += Math.sin(h) * v * dt;
    }
    // surface for the visit (2 s up), dive at its end (2.5 s down); away = fully submerged
    const up = active && t < vis.t0 + vis.dur ? Math.min(1, Math.max(0, (t - vis.t0) / 2)) : 0;
    const sTarget = up;
    surf += Math.max(-dt / 2.5, Math.min(dt / 2.0, sTarget - surf));
    if (!active) surf = 0;
    X[i] = x; Z[i] = z; H[i] = h; V[i] = v; S[i] = surf; MODE[i] = active ? (vis.near ? 2 : 1) : 0; RK[i] = vis.rank;
  }
  return { X, Z, H, V, S, MODE, RK, N, visits };
}

/** State at t: { x, z, h (heading, rad), v, surf (0 under water … 1 fin up), mode (0 away, 1 far visit, 2 near visit),
 *  rank (of the current visit; shown while rank < the shark rate of the current time and weather) }. */
export function sharkAt(path, t) {
  const { dt, period } = SHARK;
  const tt = ((t % period) + period) % period;
  const f = tt / dt, i = Math.min(path.N - 2, Math.floor(f)), u = f - i;
  const L = (A) => A[i] + (A[i + 1] - A[i]) * u;
  return { x: L(path.X), z: L(path.Z), h: path.H[i] + wrap(path.H[i + 1] - path.H[i]) * u, v: L(path.V), surf: L(path.S), mode: path.MODE[i], rank: path.RK[i] };
}
