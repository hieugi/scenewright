// Lantern Hill: seeded layout (pure data, no THREE). Every module reads it; none changes it.
// The island is a round hill whose top sits at the back (-z); the camera looks from the front (+z).
// A sandy path winds up in an S from the front rim to the church square at the top and crosses a creek on a bridge.

export function hashSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return (h >>> 0) || 1;
}
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// Catmull-Rom through points, sampled densely; returns arc-length table.
function buildSpline(ctrl, samples = 400) {
  const pts = [];
  const n = ctrl.length;
  for (let i = 0; i < samples; i++) {
    const f = (i / (samples - 1)) * (n - 1);
    const k = Math.min(n - 2, Math.floor(f)), t = f - k;
    const p0 = ctrl[Math.max(0, k - 1)], p1 = ctrl[k], p2 = ctrl[k + 1], p3 = ctrl[Math.min(n - 1, k + 2)];
    const t2 = t * t, t3 = t2 * t;
    const c = (a, b, c2, d) => 0.5 * (2 * b + (-a + c2) * t + (2 * a - 5 * b + 4 * c2 - d) * t2 + (-a + 3 * b - 3 * c2 + d) * t3);
    pts.push({ x: c(p0[0], p1[0], p2[0], p3[0]), z: c(p0[1], p1[1], p2[1], p3[1]) });
  }
  let len = 0; pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); pts[i].s = len; }
  // resample to equal arc-length steps so that index fraction == arc-length fraction u
  const out = [];
  let k = 0;
  for (let i = 0; i < samples; i++) {
    const target = (i / (samples - 1)) * len;
    while (k < pts.length - 2 && pts[k + 1].s < target) k++;
    const a = pts[k], b = pts[k + 1], t = (target - a.s) / Math.max(1e-9, b.s - a.s);
    out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, s: target, u: target / len });
  }
  return { pts: out, length: len };
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-9;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  const x = ax + dx * t, z = az + dz * t;
  return { d: Math.hypot(px - x, pz - z), t };
}

export function buildLayout(seedStr = 'lantern-hill') {
  const rng = mulberry32(hashSeed(seedStr));
  const R = (a, b) => lerp(a, b, rng());

  // ---- island outline and terrain -------------------------------------------------------------
  const ph = [R(0, 6.28), R(0, 6.28), R(0, 6.28)];
  const baseR = 14;
  const radius = (ang) => baseR + 0.9 * Math.sin(3 * ang + ph[0]) + 0.5 * Math.sin(5 * ang + ph[1]) + 0.3 * Math.sin(8 * ang + ph[2]);
  const inside = (x, z, margin = 0) => Math.hypot(x, z) < radius(Math.atan2(z, x)) - margin;

  // creek: a gentle curve across the lower slope, from the left rim to the right rim
  const creek = buildSpline([[-16, 3.2], [-9, 5.2], [-3, 4.4], [3, 5.6], [9, 4.6], [16, 6.0]], 200);
  const creekDist = (x, z) => {
    let best = 1e9, bi = 0;
    const P = creek.pts;
    for (let i = 0; i < P.length - 1; i += 1) {
      const r = segDist(x, z, P[i].x, P[i].z, P[i + 1].x, P[i + 1].z);
      if (r.d < best) { best = r.d; bi = i; }
    }
    return { d: best, i: bi };
  };
  const creekHalf = 0.75;

  const hillRaw = (x, z) => {
    const r = Math.hypot(x, z), ang = Math.atan2(z, x);
    const rim = radius(ang);
    const edge = smooth(rim, rim - 2.2, r);                       // 0 at the rim, 1 inside
    const top = 4.2 * Math.exp(-((x + 0.5) ** 2 + (z + 5.5) ** 2) / (2 * 6.2 * 6.2));
    const swell = 0.55 * Math.sin(x * 0.45 + ph[0]) * Math.cos(z * 0.38 + ph[1]);
    return (0.35 + top + swell * 0.35) * edge + 0.05 * edge;
  };
  const height = (x, z) => {
    let h = hillRaw(x, z);
    const c = creekDist(x, z).d;
    if (c < creekHalf + 0.9) h -= 0.42 * smooth(creekHalf + 0.9, creekHalf * 0.4, c);   // creek bed
    return h;
  };
  const normal = (x, z) => {
    const e = 0.15;
    const dx = height(x + e, z) - height(x - e, z), dz = height(x, z + e) - height(x, z - e);
    const nx = -dx, ny = 2 * e, nz = -dz, l = Math.hypot(nx, ny, nz);
    return { x: nx / l, y: ny / l, z: nz / l };
  };

  // ---- path -----------------------------------------------------------------------------------
  const j = () => R(-0.5, 0.5);
  const path = buildSpline([
    [0.5 + j(), 13.6], [4.6 + j(), 10.2], [2.0 + j(), 6.6], [-4.2 + j(), 4.3], [-5.0 + j(), 0.6],
    [0.2 + j(), -1.4], [4.6 + j(), -3.6], [3.2 + j(), -7.0], [-1.0 + j(), -8.6],
  ], 500);
  path.width = 1.6;
  const P = path.pts;
  path.sample = (u) => {
    const s = Math.max(0, Math.min(1, u)) * (P.length - 1), i = Math.min(P.length - 2, Math.floor(s)), t = s - i;
    const x = lerp(P[i].x, P[i + 1].x, t), z = lerp(P[i].z, P[i + 1].z, t);
    const tx = P[i + 1].x - P[i].x, tz = P[i + 1].z - P[i].z, l = Math.hypot(tx, tz) || 1;
    return { x, z, tx: tx / l, tz: tz / l, nx: -tz / l, nz: tx / l };
  };
  path.nearest = (x, z) => {
    let best = 1e9, bu = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const r = segDist(x, z, P[i].x, P[i].z, P[i + 1].x, P[i + 1].z);
      if (r.d < best) { best = r.d; bu = lerp(P[i].u, P[i + 1].u, r.t); }
    }
    return { u: bu, dist: best };
  };

  // ---- bridge where the path crosses the creek --------------------------------------------------
  let bridge = null;
  {
    let best = 1e9, bu = 0;
    for (let i = 0; i < P.length; i++) { const d = creekDist(P[i].x, P[i].z).d; if (d < best) { best = d; bu = P[i].u; } }
    const s = path.sample(bu);
    const length = 2 * (creekHalf + 0.9) + 0.4, width = 1.5;
    const y0 = height(s.x - s.tx * length / 2, s.z - s.tz * length / 2) + 0.06, y1 = height(s.x + s.tx * length / 2, s.z + s.tz * length / 2) + 0.06;
    // deck rises slightly in the middle (an arched plank bridge) and meets the bank at both ends without a step
    const deckAt = (along) => { const t = along / length + 0.5; return y0 + (y1 - y0) * t + 0.28 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))); };
    bridge = { x: s.x, z: s.z, u: bu, rot: Math.atan2(s.tx, s.tz), tx: s.tx, tz: s.tz, length, width, deckY: deckAt(0), y0, y1, deckAt };
  }
  const onBridge = (x, z, margin = 0) => {
    const dx = x - bridge.x, dz = z - bridge.z;
    const along = dx * bridge.tx + dz * bridge.tz, across = -dx * bridge.tz + dz * bridge.tx;
    return Math.abs(along) <= bridge.length / 2 + margin && Math.abs(across) <= bridge.width / 2 + margin;
  };
  const groundY = (x, z) => {
    if (!onBridge(x, z)) return height(x, z);
    const along = (x - bridge.x) * bridge.tx + (z - bridge.z) * bridge.tz;
    return Math.max(height(x, z), bridge.deckAt(along));
  };
  const surfaceAt = (x, z) => (onBridge(x, z) ? 'wood' : path.nearest(x, z).dist <= path.width / 2 ? 'path' : 'grass');

  // ---- placement helpers ----------------------------------------------------------------------
  const colliders = [];
  const footprints = [];   // {x, z, r} used for overlap rejection (houses, trees, lanterns)
  const clearOfPath = (x, z, r, extra = 0.25) => path.nearest(x, z).dist > path.width / 2 + r + extra;
  const clearOfCreek = (x, z, r) => creekDist(x, z).d > creekHalf + r + 0.2;
  const clearOfOthers = (x, z, r) => footprints.every((f) => Math.hypot(f.x - x, f.z - z) > f.r + r);
  const clearOfBridge = (x, z, r) => !onBridge(x, z, r + 0.4);

  // ---- lanterns: along the path, alternating sides ---------------------------------------------
  const lanterns = [];
  const lanternU = [0.07, 0.17, 0.27, 0.37, 0.47, 0.56, 0.65, 0.74, 0.83, 0.93];
  lanternU.forEach((u, i) => {
    for (let tries = 0; tries < 12; tries++) {
      const uu = u + (tries ? R(-0.03, 0.03) : 0);
      const s = path.sample(uu), side = (i % 2 ? 1 : -1) * (tries > 5 ? -1 : 1);
      const off = path.width / 2 + 0.35;
      const x = s.x + s.nx * off * side, z = s.z + s.nz * off * side;
      if (!inside(x, z, 1.2) || !clearOfCreek(x, z, 0.3) || !clearOfBridge(x, z, 0.3) || !clearOfOthers(x, z, 0.4)) continue;
      const id = `lantern-${i}`;
      // the arm points over the path so the lantern hangs beside it
      lanterns.push({ id, x, z, y: height(x, z), postHeight: 1.55, armDir: Math.atan2(-s.nx * side, -s.nz * side), side });
      footprints.push({ x, z, r: 0.4 });
      colliders.push({ kind: 'circle', x, z, r: 0.14, ownerId: id });
      break;
    }
  });

  // ---- houses: church first, then along the path, doors facing the path ---------------------------
  const wallColors = ['#f2a0b4', '#ec8a7a', '#f6cf5c', '#8fb3d6', '#a8a0c6', '#b9b2ad', '#f6cf5c', '#f2a0b4'];
  const roofColors = ['#e0804e', '#e0804e', '#e88a58', '#b8573e', '#e0804e'];
  const houses = [];
  {
    // church on the top square, left of the path end
    const s = path.sample(0.985);
    const x = s.x - 3.6, z = s.z - 0.9;
    const rot = Math.atan2(s.x - x, s.z - z);
    houses.push({ id: 'church', kind: 'church', x, z, rot, w: 2.6, d: 3.4, floors: 2, wallColor: '#f2a0b4', roofColor: '#b8573e', spireColor: '#2f5a3e' });
    footprints.push({ x, z, r: 2.3 });
  }
  const targetHouses = 15;
  const houseTries = 3000;
  for (let k = 0; k < houseTries && houses.length < targetHouses + 1; k++) {
    const u = R(0.12, 0.97), side = rng() < 0.5 ? -1 : 1;
    const w = R(1.7, 2.5), d = R(1.8, 2.6), floors = rng() < 0.25 ? 3 : rng() < 0.6 ? 2 : 1;
    const r = Math.hypot(w, d) / 2;
    const s = path.sample(u);
    const off = path.width / 2 + 0.4 + d / 2 + (rng() < 0.65 ? R(0, 0.6) : R(1.2, 3.0));
    const x = s.x + s.nx * off * side, z = s.z + s.nz * off * side;
    if (!inside(x, z, r + 1.0) || !clearOfPath(x, z, r * 0.92, 0.2) || !clearOfCreek(x, z, r) || !clearOfBridge(x, z, r) || !clearOfOthers(x, z, r + 0.15)) continue;
    // keep the front slope low so the follow camera sees over it
    if (z > 9.5) continue;
    const rot = Math.atan2(-s.nx * side, -s.nz * side) + R(-0.12, 0.12);   // front (+local z) toward the path
    const i = houses.length;
    houses.push({ id: `house-${i}`, kind: 'house', x, z, rot, w, d, floors, wallColor: wallColors[Math.floor(rng() * wallColors.length)], roofColor: roofColors[Math.floor(rng() * roofColors.length)] });
    footprints.push({ x, z, r: r + 0.15 });
  }
  for (const h of houses) colliders.push({ kind: 'box', x: h.x, z: h.z, w: h.w + 0.1, d: h.d + 0.1, rot: h.rot, ownerId: h.id });

  // ---- trees and bushes: fill the rest; low bushes only on the front slope ----------------------
  const trees = [];
  for (let k = 0; k < 2500 && trees.length < 52; k++) {
    const ang = R(0, Math.PI * 2), rr = Math.sqrt(rng()) * 13.6;
    const x = Math.cos(ang) * rr, z = Math.sin(ang) * rr;
    const front = z > 8;
    const roll = rng();
    const kind = front ? (roll < 0.7 ? 'bush' : 'shrub') : roll < 0.34 ? 'round' : roll < 0.56 ? 'pine' : roll < 0.68 ? 'orange' : roll < 0.86 ? 'bush' : 'shrub';
    const r = { round: R(0.9, 1.3), pine: R(0.7, 1.0), orange: R(0.55, 0.75), bush: R(0.7, 1.15), shrub: R(0.45, 0.7) }[kind];
    const h = { round: R(3.0, 4.2), pine: R(3.6, 5.4), orange: R(2.6, 3.4), bush: r * 1.5, shrub: r * 1.2 }[kind];
    if (!inside(x, z, 0.6 + r * 0.5) || !clearOfPath(x, z, r * 0.7, 0.35) || !clearOfCreek(x, z, r * 0.5) || !clearOfBridge(x, z, r) || !clearOfOthers(x, z, r * 0.8)) continue;
    const id = `tree-${trees.length}`;
    trees.push({ id, x, z, kind, r, h });
    footprints.push({ x, z, r: r * 0.8 });
    colliders.push({ kind: 'circle', x, z, r: kind === 'bush' || kind === 'shrub' ? r * 0.75 : 0.28, ownerId: id });
  }

  // creek water blocks walking except at the bridge: chain of circles along the creek
  for (let i = 0; i < creek.pts.length; i += 4) {
    const c = creek.pts[i];
    if (!inside(c.x, c.z, -0.5) || onBridge(c.x, c.z, 0.5)) continue;
    colliders.push({ kind: 'circle', x: c.x, z: c.z, r: creekHalf * 0.9, ownerId: 'creek' });
  }

  // ---- fish: on the grass near the path, reachable ----------------------------------------------
  const fish = [];
  for (let k = 0; k < 4000 && fish.length < 12; k++) {
    const u = R(0.03, 0.98), s = path.sample(u), side = rng() < 0.5 ? -1 : 1;
    const off = path.width / 2 + R(0.6, 2.6);
    const x = s.x + s.nx * off * side, z = s.z + s.nz * off * side;
    if (!inside(x, z, 1.0) || !clearOfCreek(x, z, 0.4) || !clearOfBridge(x, z, 0.3) || !clearOfOthers(x, z, 0.5)) continue;
    if (fish.some((f) => Math.hypot(f.x - x, f.z - z) < 1.8)) continue;
    fish.push({ id: `fish-${fish.length}`, x, z, y: height(x, z) });
  }

  const s0 = path.sample(0.015);
  const spawn = { x: s0.x, z: s0.z, heading: Math.atan2(s0.tx, s0.tz) };

  const layout = {
    seed: seedStr,
    terrain: { height, normal, hillRaw }, groundY,
    island: { radius, inside, baseRadius: baseR },
    path, bridge, onBridge, surfaceAt,
    stream: { pts: creek.pts, half: creekHalf, dist: creekDist },
    houses, trees, lanterns, fish, colliders, spawn,
  };
  layout.validate = () => validateLayout(layout);
  return layout;
}

// Machine checks of the layout itself (brief §5): nothing over the path or the bridge, no overlapping footprints.
export function validateLayout(L) {
  const housesOnPath = [];
  for (const h of L.houses) {
    // sample the house rectangle edges
    const c = Math.cos(h.rot), s = Math.sin(h.rot);
    for (let a = -1; a <= 1; a += 0.25) for (const b of [-1, 1]) for (const swap of [0, 1]) {
      const lx = (swap ? a : b) * h.w / 2, lz = (swap ? b : a) * h.d / 2;
      const x = h.x + lx * c + lz * s, z = h.z - lx * s + lz * c;
      if (L.path.nearest(x, z).dist < L.path.width / 2 || L.onBridge(x, z)) { housesOnPath.push(h.id); a = 2; break; }
    }
  }
  for (const t of L.trees) if (L.path.nearest(t.x, t.z).dist < L.path.width / 2 + 0.2) housesOnPath.push(t.id);
  for (const l of L.lanterns) if (L.path.nearest(l.x, l.z).dist < L.path.width / 2) housesOnPath.push(l.id);
  const overlaps = [];
  const items = [...L.houses.map((h) => ({ id: h.id, x: h.x, z: h.z, r: Math.min(h.w, h.d) / 2 })), ...L.trees.map((t) => ({ id: t.id, x: t.x, z: t.z, r: t.kind === 'bush' || t.kind === 'shrub' ? t.r * 0.6 : 0.3 }))];
  for (let i = 0; i < items.length; i++) for (let k = i + 1; k < items.length; k++) {
    const a = items[i], b = items[k];
    if (Math.hypot(a.x - b.x, a.z - b.z) < a.r + b.r) overlaps.push([a.id, b.id]);
  }
  return { housesOnPath, overlaps };
}
