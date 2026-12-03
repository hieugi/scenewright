// Template of scenewright-animation (templates/anim-core.js); demos/08-character-control/js/anim-core.js is the same file. Free to use (MIT).
// anim-core.js — pure animation math, no Three.js, testable in Node.
// Character space: X = character's left, Y = up, Z = forward (glTF / three.js after a Y-up export of a -Y-facing model).
// Rotations in clips are Euler degrees about CHARACTER axes, measured at the rest pose ("rotate the forearm 30° about
// the vertical axis as seen in the T-pose"). The same clip then drives any skeleton with the same bone names, whatever
// the bone rolls are (see rig.js: local = restLocal * (restWorld^-1 * delta * restWorld)).

export const DEG = Math.PI / 180;

// ---------------------------------------------------------------- quaternions as [x, y, z, w]
export function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function qAxis(ax, ay, az, angle) {
  const s = Math.sin(angle / 2), l = Math.hypot(ax, ay, az) || 1;
  return [ax / l * s, ay / l * s, az / l * s, Math.cos(angle / 2)];
}
// Euler degrees, applied Z first, then Y, then X (three.js order 'XYZ': q = qx * qy * qz).
// For a limb in T-pose: Z = raise/lower, Y = swing in the horizontal plane, X = forward/back swing of a hanging limb.
export function qEulerDeg(e) {
  const qx = qAxis(1, 0, 0, e[0] * DEG), qy = qAxis(0, 1, 0, e[1] * DEG), qz = qAxis(0, 0, 1, e[2] * DEG);
  return qMul(qx, qMul(qy, qz));
}
export function qSlerp(a, b, t) {
  let [bx, by, bz, bw] = b;
  let c = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (c < 0) { c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  if (c > 0.9995) {
    const r = [a[0] + (bx - a[0]) * t, a[1] + (by - a[1]) * t, a[2] + (bz - a[2]) * t, a[3] + (bw - a[3]) * t];
    const l = Math.hypot(...r); return r.map(v => v / l);
  }
  const th = Math.acos(c), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return [a[0] * wa + bx * wb, a[1] * wa + by * wb, a[2] * wa + bz * wb, a[3] * wa + bw * wb];
}
export const Q_ID = [0, 0, 0, 1];

// ---------------------------------------------------------------- easing
export const ease = {
  linear: t => t,
  smooth: t => t * t * (3 - 2 * t),
  in: t => t * t,              // slow start (anticipation into a fast move)
  out: t => 1 - (1 - t) * (1 - t),
  snap: t => 1 - Math.pow(1 - t, 4),   // fast strike, long settle
};

// ---------------------------------------------------------------- clip sampling
// keys: [[t, [x,y,z], ease?], ...] sorted by t; t in clip seconds (or 0..1 phase for cycles).
// Values are interpolated as quaternions (no gimbal surprises), the ease of the key we move TOWARD shapes the segment.
// Cycles (walk, run, idle) interpolate with a time-aware Catmull-Rom spline: velocity stays continuous through the
// keys. Per-segment easing would stop every joint at every key, so a planted foot would move back in jerks and the
// body would surge. One-shot pose-to-pose clips keep per-key easing (holds, snaps).
export function splineVec(keys, t, duration, loop) {
  const n = keys.length;
  if (loop) t = ((t % duration) + duration) % duration; else t = Math.min(Math.max(t, keys[0][0]), keys[n - 1][0]);
  let i = keys.findIndex(k => k[0] > t); if (i === -1) i = loop ? n : n - 1; if (i === 0) i = loop ? 0 : 1;
  const K = j => {              // key j with wrap-around time shift for loops
    if (!loop) { const c = Math.min(n - 1, Math.max(0, j)); return [keys[c][0] + (j - c) * 1e-3, keys[c][1]]; }
    const c = ((j % n) + n) % n, cyc = Math.floor(j / n);
    return [keys[c][0] + cyc * duration, keys[c][1]];
  };
  const [t1, p1] = K(i - 1), [t2, p2] = K(i), [t0, p0] = K(i - 2), [t3, p3] = K(i + 1);
  let tt = t; if (loop && tt < t1) tt += duration;
  const h = t2 - t1 || 1e-6, u = Math.min(1, Math.max(0, (tt - t1) / h));
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return p1.map((v, k) => {
    const m1 = (p2[k] - p0[k]) / Math.max(1e-6, t2 - t0) * h, m2 = (p3[k] - p1[k]) / Math.max(1e-6, t3 - t1) * h;
    return h00 * v + h10 * m1 + h01 * p2[k] + h11 * m2;
  });
}

export function sampleRot(keys, t, duration, loop, spline = false) {
  if (!keys || !keys.length) return null;
  if (spline && keys.length > 2) return qEulerDeg(splineVec(keys, t, duration, loop));
  if (keys.length === 1) return qEulerDeg(keys[0][1]);
  if (loop) t = ((t % duration) + duration) % duration;
  else t = Math.min(Math.max(t, 0), duration);
  let i = keys.findIndex(k => k[0] > t);
  let a, b, span, u;
  if (i === -1) {             // past the last key
    if (!loop) return qEulerDeg(keys[keys.length - 1][1]);
    a = keys[keys.length - 1]; b = [keys[0][0] + duration, keys[0][1], keys[0][2]];
  } else if (i === 0) {
    if (!loop) return qEulerDeg(keys[0][1]);
    a = [keys[keys.length - 1][0] - duration, keys[keys.length - 1][1]]; b = keys[0];
  } else { a = keys[i - 1]; b = keys[i]; }
  span = b[0] - a[0]; u = span > 0 ? (t - a[0]) / span : 1;
  u = (ease[b[2] || 'smooth'] || ease.smooth)(u);
  return qSlerp(qEulerDeg(a[1]), qEulerDeg(b[1]), u);
}
export function sampleVec(keys, t, duration, loop, spline = false) {
  if (!keys || !keys.length) return null;
  if (spline && keys.length > 2) return splineVec(keys, t, duration, loop);
  if (loop) t = ((t % duration) + duration) % duration; else t = Math.min(Math.max(t, 0), duration);
  let i = keys.findIndex(k => k[0] > t);
  let a, b;
  if (i === -1) { if (!loop) return keys[keys.length - 1][1].slice(); a = keys[keys.length - 1]; b = [keys[0][0] + duration, keys[0][1], keys[0][2]]; }
  else if (i === 0) { if (!loop) return keys[0][1].slice(); a = [keys[keys.length - 1][0] - duration, keys[keys.length - 1][1]]; b = keys[0]; }
  else { a = keys[i - 1]; b = keys[i]; }
  const span = b[0] - a[0]; let u = span > 0 ? (t - a[0]) / span : 1;
  u = (ease[b[2] || 'smooth'] || ease.smooth)(u);
  return a[1].map((v, k) => v + (b[1][k] - v) * u);
}

// Events crossed when time moves from t0 to t1 (t1 >= t0). Loops wrap; each event fires once per crossing.
export function eventsBetween(events, t0, t1, duration, loop) {
  const out = [];
  if (!events || t1 <= t0) return out;
  if (!loop) {
    for (const [t, name, data] of events) if (t > t0 && t <= t1) out.push({ t, name, data });
    return out;
  }
  const c0 = Math.floor(t0 / duration), c1 = Math.floor(t1 / duration);
  for (let c = c0; c <= c1; c++) {
    for (const [t, name, data] of events) {
      const at = c * duration + t;
      if (at > t0 && at <= t1) out.push({ t: at, name, data });
    }
  }
  return out;
}

// Mirror a pose map left <-> right. Mirroring across the YZ plane keeps X rotations and negates Y and Z rotations.
export function mirrorPose(pose) {
  const out = {};
  for (const [k, v] of Object.entries(pose)) {
    const m = k.startsWith('left') ? 'right' + k.slice(4) : k.startsWith('right') ? 'left' + k.slice(5) :
      /\.L(_|$)/.test(k) ? k.replace(/\.L(_|$)/, '.R$1') : /\.R(_|$)/.test(k) ? k.replace(/\.R(_|$)/, '.L$1') : k;
    out[m] = [v[0], -v[1], -v[2]];
  }
  return out;
}

// ---------------------------------------------------------------- vectors as [x, y, z]
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

// Two-bone IK (shoulder a, elbow b, wrist c) toward target t, elbow bending toward the pole point.
// Returns world-space rotations [qA, qB] to PRE-multiply onto the current world rotations of the upper and lower bone.
// Analytic law of cosines; the target is clamped just short of full reach so the elbow never snaps straight.
export function twoBoneIK(a, b, c, t, pole) {
  const lab = v3.len(v3.sub(b, a)), lcb = v3.len(v3.sub(c, b));
  const at = v3.sub(t, a);
  const lat = Math.min(Math.max(v3.len(at), 1e-4), (lab + lcb) * 0.999);
  const clampAcos = x => Math.acos(Math.min(1, Math.max(-1, x)));
  const ac = v3.norm(v3.sub(c, a)), ab = v3.norm(v3.sub(b, a)), ba = v3.norm(v3.sub(a, b)), bc = v3.norm(v3.sub(c, b));
  const ac_ab0 = clampAcos(v3.dot(ac, ab));
  const ba_bc0 = clampAcos(v3.dot(ba, bc));
  const ac_ab1 = clampAcos((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat));
  const ba_bc1 = clampAcos((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb));
  // bend plane: contains the chain and the pole
  let axis0 = v3.cross(v3.sub(c, a), v3.sub(pole, a));
  if (v3.len(axis0) < 1e-8) axis0 = v3.cross(v3.sub(c, a), v3.sub(b, a));
  if (v3.len(axis0) < 1e-8) axis0 = [1, 0, 0];
  axis0 = v3.norm(axis0);
  // sign: rotate so that the elbow angle opens toward the pole side
  const r0 = qAxis(...axis0, ac_ab1 - ac_ab0);
  const r1 = qAxis(...axis0, ba_bc1 - ba_bc0);
  // after bending, swing the whole chain so a->c points at the target
  const cNew = rotateAround(c, b, r1);
  const cNew2 = rotateAround(cNew, a, r0);
  const from = v3.norm(v3.sub(cNew2, a)), to = v3.norm(at);
  const ax2 = v3.cross(from, to);
  const ang2 = clampAcos(v3.dot(from, to));
  const r2 = v3.len(ax2) > 1e-8 ? qAxis(...v3.norm(ax2), ang2) : Q_ID;
  return [qMul(r2, r0), r1];
}
export function qRotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
function rotateAround(p, pivot, q) { return v3.add(pivot, qRotate(q, v3.sub(p, pivot))); }

// ---------------------------------------------------------------- spring chain (hair, tail, ears)
// VRM SpringBone-style: each joint's tail point has inertia, is pulled toward where the animation puts it
// (stiffness), falls with gravity, keeps its bone length and is pushed out of sphere colliders.
// state: { p: [[x,y,z]...], prev: [[...]] } one entry per bone tail; heads come from the solved parent.
export function springStep(state, heads, animTails, lengths, params, colliders, dt) {
  const { stiffness = 0.6, drag = 0.35, gravity = [0, -1.2, 0] } = params;
  const out = [];
  for (let i = 0; i < animTails.length; i++) {
    const head = i === 0 ? heads[0] : out[i - 1];
    let p = state.p[i], q = state.prev[i];
    // animated tail is relative to the bone head; when the parent moved, follow it rigidly first
    const target = v3.add(head, v3.sub(animTails[i], heads[i]));
    let next = v3.add(p, v3.scale(v3.sub(p, q), 1 - drag));
    next = v3.add(next, v3.scale(v3.sub(target, p), stiffness * Math.min(1, dt * 60) * 0.5));
    next = v3.add(next, v3.scale(gravity, dt * dt * 60));
    // keep length
    let d = v3.sub(next, head); const L = v3.len(d) || 1e-6;
    next = v3.add(head, v3.scale(d, lengths[i] / L));
    // colliders last (spheres {c, r}): a point outside a body matters more than an exact bone length, and
    // re-applying the length after the push would pull it back inside
    for (const s of colliders) {
      const e = v3.sub(next, s.c), el = v3.len(e), r = s.r + (params.radius ?? 0.02);
      if (el < r && el > 1e-6) next = v3.add(s.c, v3.scale(e, r / el));
    }
    if (!Number.isFinite(next[0] + next[1] + next[2])) next = target.slice();
    state.prev[i] = p; state.p[i] = next; out.push(next);
  }
  return out;
}

// ---------------------------------------------------------------- cloth strip (Verlet, position based)
// A grid of w x h particles, row 0 pinned to animated anchors. Constraints: structural, shear and bending
// (2-apart) distances. Collisions: capsules {a, b, r} and the ground plane y = groundY.
export function makeCloth(w, h, spacingW, spacingH) {
  const n = w * h, pos = new Float32Array(n * 3), prev = new Float32Array(n * 3);
  const cons = [];
  const id = (i, j) => j * w + i;
  const add = (a, b, rest) => cons.push([a, b, rest]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    if (i + 1 < w) add(id(i, j), id(i + 1, j), spacingW);
    if (j + 1 < h) add(id(i, j), id(i, j + 1), spacingH);
    if (i + 1 < w && j + 1 < h) { const d = Math.hypot(spacingW, spacingH); add(id(i, j), id(i + 1, j + 1), d); add(id(i + 1, j), id(i, j + 1), d); }
    if (j + 2 < h) add(id(i, j), id(i, j + 2), spacingH * 2);
    if (i + 2 < w) add(id(i, j), id(i + 2, j), spacingW * 2);
  }
  return { w, h, pos, prev, cons, pinned: new Uint8Array(n).fill(0) };
}

export function clothStep(cl, anchors, params, capsules, dt) {
  const { gravity = -9.8, damping = 0.015, iterations = 6, wind = [0, 0, 0], groundY = 0, thickness = 0.012 } = params;
  const { w, pos, prev, cons } = cl;
  const n = pos.length / 3;
  // pin row 0 to anchors
  for (let i = 0; i < w; i++) {
    const a = anchors[i];
    pos[i * 3] = a[0]; pos[i * 3 + 1] = a[1]; pos[i * 3 + 2] = a[2];
    prev[i * 3] = a[0]; prev[i * 3 + 1] = a[1]; prev[i * 3 + 2] = a[2];
  }
  const dt2 = dt * dt;
  for (let k = w; k < n; k++) {
    const o = k * 3;
    for (let c = 0; c < 3; c++) {
      const x = pos[o + c], v = (x - prev[o + c]) * (1 - damping);
      const acc = (c === 1 ? gravity : 0) + wind[c];
      prev[o + c] = x; pos[o + c] = x + v + acc * dt2;
    }
  }
  for (let it = 0; it < iterations; it++) {
    for (const [a, b, rest] of cons) {
      const ao = a * 3, bo = b * 3;
      const dx = pos[bo] - pos[ao], dy = pos[bo + 1] - pos[ao + 1], dz = pos[bo + 2] - pos[ao + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-6, diff = (d - rest) / d;
      const pa = a < w ? 0 : 1, pb = b < w ? 0 : 1, sum = pa + pb;
      if (!sum) continue;
      const fa = diff * pa / sum, fb = diff * pb / sum;
      pos[ao] += dx * fa; pos[ao + 1] += dy * fa; pos[ao + 2] += dz * fa;
      pos[bo] -= dx * fb; pos[bo + 1] -= dy * fb; pos[bo + 2] -= dz * fb;
    }
    for (let k = w; k < n; k++) {
      const o = k * 3;
      for (const cap of capsules) pushOutCapsule(pos, o, cap, thickness);
      if (pos[o + 1] < groundY + thickness) pos[o + 1] = groundY + thickness;
    }
  }
  let bad = 0;
  for (let k = 0; k < pos.length; k++) if (!Number.isFinite(pos[k])) { bad++; pos[k] = prev[k] = 0; }
  return bad;
}

function pushOutCapsule(pos, o, cap, thick) {
  const { a, b, r } = cap;
  const px = pos[o] - a[0], py = pos[o + 1] - a[1], pz = pos[o + 2] - a[2];
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const bb = bx * bx + by * by + bz * bz || 1e-9;
  const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / bb));
  const cx = a[0] + bx * t, cy = a[1] + by * t, cz = a[2] + bz * t;
  const dx = pos[o] - cx, dy = pos[o + 1] - cy, dz = pos[o + 2] - cz;
  const d = Math.hypot(dx, dy, dz), R = r + thick;
  if (d < R && d > 1e-6) { const s = R / d; pos[o] = cx + dx * s; pos[o + 1] = cy + dy * s; pos[o + 2] = cz + dz * s; }
}

// How many particles are inside a capsule (for checks): should stay 0 after a step.
export function clothPenetrations(cl, capsules, margin = 0.002) {
  let n = 0; const { pos, w } = cl;
  for (let k = w; k < pos.length / 3; k++) {
    for (const { a, b, r } of capsules) {
      const o = k * 3, p = [pos[o], pos[o + 1], pos[o + 2]];
      const ab = v3.sub(b, a); const t = Math.min(1, Math.max(0, v3.dot(v3.sub(p, a), ab) / (v3.dot(ab, ab) || 1e-9)));
      const c = v3.add(a, v3.scale(ab, t));
      if (v3.len(v3.sub(p, c)) < r - margin) { n++; break; }
    }
  }
  return n;
}
