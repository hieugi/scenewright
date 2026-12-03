// Flight path, zone schedule (stream / river / lake / meadow), terrain and ladybug + camera pose: everything is a pure function of (seed, s) or
// (seed, t), so __renderAt(t) gives exactly one image and a 10-hour run looks like the first minute. No Three.js dependency (runs in Node).
//
// Main design (procedural/camera.md, animation-video.md, scene-assembly.md):
// - Base path B(s) integrated from an analytic heading θ(s), |θ| ≤ ~74° around +X ⇒ x(s) increases monotonically: the path never returns
//   to old ground, so a chunk only needs the path segment with x near it (binary search) ⇒ chunk content is a pure function of (seed, chunk).
// - Actual path P(s) = B(s) + normal · small weave (threading between trunks). Trees are generated AFTER, leaving a corridor around P.
// - Zones are "events" placed along s on a guaranteed schedule (shuffled bag of 4 kinds), not pure noise ⇒ all are met within a few minutes.
// - Speed v(t) is a sum of cosines ⇒ s(t) has a closed-form integral (no error accumulation, no phase jumps).
import { mulberry32, hashI, rand01, vnoise2, fbm2, vnoise1, clamp, mix, smoothstep, TAU } from './core.js';

export const SUN_AZ = 68 * Math.PI / 180;   // sun azimuth in the same convention as the flight heading: dir(θ) = (cos θ, 0, sin θ)
export const SUN_EL = 12 * Math.PI / 180;   // early morning, low sun
export const SUN_DIR = [Math.cos(SUN_EL) * Math.cos(SUN_AZ), Math.sin(SUN_EL), Math.cos(SUN_EL) * Math.sin(SUN_AZ)];
export const SHADOW_DIR = [-Math.cos(SUN_AZ), -Math.sin(SUN_AZ)]; // ground shadow direction (xz)
export const CHUNK = 64;                     // ground chunk size (m)
export const CORRIDOR = 2.0;                 // minimum clearance from trunk surface to flight path center (m)
const BLOCK = 1024, STEP = 2, NSTEP = BLOCK / STEP;
const S0 = 60;                               // t = 0 starts at s = 60 m (the camera behind is still at s > 0)
const V0 = 8.5;                              // mean speed (m/s); varies 7.1–9.9

// ladybug wingbeat frequency (real ladybugs 75–90 Hz) set exactly on E2 = the dominant of the music's key (A major): the image (bug.js, blur fan) and
// the wing sound (audio.js) both use this constant
export const WING_HZ = 82.40689;
export const KINDS = ['stream', 'river', 'lake', 'meadow'];
export const KIND_VI = { forest: 'forest', stream: 'stream', river: 'river', lake: 'lake', meadow: 'meadow' };

export class Flight {
  constructor(seed) {
    this.seed = seed >>> 0;
    const r = mulberry32(hashI(11, 0, 0, this.seed));
    // base heading: sum of 3 sines with non-commensurate wavelengths ⇒ no repetition, then tanh for soft clamping
    this.th = { l1: 1250 + 450 * r(), l2: 650 + 250 * r(), l3: 2800 + 800 * r(), p1: TAU * r(), p2: TAU * r(), p3: TAU * r() };
    this.wg = { la: 55 + 15 * r(), lb: 40 + 9 * r(), pa: TAU * r(), pb: TAU * r() };
    this.al = { p1: TAU * r(), p2: TAU * r(), p3: TAU * r() };
    this.sp = { a1: TAU * r(), a2: TAU * r() };
    { const w = mulberry32(hashI(12, 0, 0, this.seed)); this.wb = { p1: TAU * w(), p2: TAU * w(), p3: TAU * w(), p4: TAU * w(), p5: TAU * w(), p6: TAU * w() }; }
    this.tSeed = hashI(13, 0, 0, this.seed);       // terrain
    this.cp = [[0, 0]];                            // anchor points every 1024 m of the base path (1 entry / km: 10 hours ≈ 300)
    this.blocks = new Map();                       // LRU of dense sample blocks
    this.events = []; this.evNext = { k: 0, s: 0, bagPrev: null }; this.evCheckpoints = [];
    this.creatures = []; this.crNext = { k: 0, s: 0 };
      this.shrines = []; this.shNext = { k: 0, s: 0 };
    this._p = [0, 0];
  }

  // ---------------- base heading θ(s)
  theta(s) {
    const T = this.th;
    const n = 0.55 * Math.sin(TAU * s / T.l1 + T.p1) + 0.38 * Math.sin(TAU * s / T.l2 + T.p2) + 0.27 * Math.sin(TAU * s / T.l3 + T.p3);
    return 1.29 * Math.tanh(1.45 * n); // ≤ 74°
  }
  _block(k) {
    if (this._lastK === k) return this._lastB;
    let b = this.blocks.get(k);
    if (b) { this.blocks.delete(k); this.blocks.set(k, b); this._lastK = k; this._lastB = b; return b; }
    while (this.cp.length <= k) {           // sequential integration for anchor points (only once per km)
      const j = this.cp.length - 1; const e = this._integrate(j, this.cp[j], null);
      this.cp.push(e);
    }
    const xs = new Float64Array(NSTEP + 1), zs = new Float64Array(NSTEP + 1), ths = new Float64Array(NSTEP + 1);
    this._integrate(k, this.cp[k], { xs, zs, ths });
    b = { xs, zs, ths };
    this.blocks.set(k, b);
    if (this.blocks.size > 12) this.blocks.delete(this.blocks.keys().next().value);
    this._lastK = k; this._lastB = b;
    return b;
  }
  _integrate(k, start, out) {
    let x = start[0], z = start[1], s = k * BLOCK, th = this.theta(s);
    let c = Math.cos(th), sn = Math.sin(th);
    if (out) { out.xs[0] = x; out.zs[0] = z; out.ths[0] = th; }
    for (let i = 1; i <= NSTEP; i++) {
      const th2 = this.theta(s + STEP), c2 = Math.cos(th2), s2 = Math.sin(th2);
      // Simpson on half steps (midpoint) for high accuracy: accumulated error ~1e-9 m / km
      const thm = this.theta(s + STEP / 2);
      x += STEP * (c + 4 * Math.cos(thm) + c2) / 6; z += STEP * (sn + 4 * Math.sin(thm) + s2) / 6;
      s += STEP; th = th2; c = c2; sn = s2;
      if (out) { out.xs[i] = x; out.zs[i] = z; out.ths[i] = th; }
    }
    return [x, z];
  }
  // base path B(s), Hermite interpolation with analytic tangents ⇒ C1 continuous
  base(s, out = this._p) {
    if (s < 0) { const th = this.theta(0); out[0] = s * Math.cos(th); out[1] = s * Math.sin(th); return out; }
    const k = Math.floor(s / BLOCK), b = this._block(k);
    const u = (s - k * BLOCK) / STEP, i = Math.min(NSTEP - 1, Math.floor(u)), f = u - i;
    const f2 = f * f, f3 = f2 * f, h00 = 2 * f3 - 3 * f2 + 1, h10 = f3 - 2 * f2 + f, h01 = -2 * f3 + 3 * f2, h11 = f3 - f2;
    out[0] = h00 * b.xs[i] + h10 * STEP * Math.cos(b.ths[i]) + h01 * b.xs[i + 1] + h11 * STEP * Math.cos(b.ths[i + 1]);
    out[1] = h00 * b.zs[i] + h10 * STEP * Math.sin(b.ths[i]) + h01 * b.zs[i + 1] + h11 * STEP * Math.sin(b.ths[i + 1]);
    return out;
  }
  // smallest s with B.x(s) ≥ x (B.x increases monotonically)
  sOfX(x) {
    if (x <= 0) return x;
    let lo = 0, hi = Math.max(64, x * 4.2);
    for (let i = 0; i < 48 && hi - lo > 0.05; i++) { const m = (lo + hi) / 2; if (this.base(m)[0] < x) lo = m; else hi = m; }
    return hi;
  }

  // ---------------- sideways weave (threading between trunks), smaller in open areas
  wiggle(s) {
    const W = this.wg, A = 2.6 * (1 - 0.75 * this.openness(s));
    return A * (0.6 * Math.sin(TAU * s / W.la + W.pa) + 0.4 * Math.sin(TAU * s / W.lb + W.pb));
  }
  // actual position in the plane P(s)
  pathXZ(s, out = [0, 0]) {
    const b = this.base(s, out), th = this.theta(s), w = this.wiggle(s);
    out[0] = b[0] - Math.sin(th) * w; out[1] = b[1] + Math.cos(th) * w;
    return out;
  }

  // ---------------- zone schedule: events along s
  ensureEvents(sMax) {
    const N = this.evNext;
    while (N.s <= sMax + 2000) {
      const k = N.k;
      if (k % 32 === 0) this.evCheckpoints.push({ k, s: N.s, bagPrev: N.bagPrev, len: this.events.length });
      const rr = mulberry32(hashI(21, k, 0, this.seed));
      // shuffled bag of 4 kinds per group of 4 events; no repeated kind at the join of two bags
      const g = Math.floor(k / 4);
      const bag = KINDS.slice(); const rb = mulberry32(hashI(22, g, 0, this.seed));
      for (let i = 3; i > 0; i--) { const j = Math.floor(rb() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (g > 0) { const pb = KINDS.slice(); const rp = mulberry32(hashI(22, g - 1, 0, this.seed)); for (let i = 3; i > 0; i--) { const j = Math.floor(rp() * (i + 1)); [pb[i], pb[j]] = [pb[j], pb[i]]; } if (bag[0] === pb[3]) [bag[0], bag[1]] = [bag[1], bag[0]]; }
      const type = bag[k % 4];
      let s = k === 0 ? 330 + 120 * rr() : N.s + 400 + 180 * rr();
      // separate zones along x so they do not overlap (rivers run along z, up to ~70 m wide on each side)
      if (this.events.length) { const pe = this.events[this.events.length - 1]; while (this.base(s)[0] < pe.xMax + 95) s += 10; }
      const ev = this._makeEvent(k, type, s, rr);
      this.events.push(ev);
      N.k = k + 1; N.s = s;
    }
  }
  _makeEvent(k, type, s, rr) {
    const b = this.base(s, [0, 0]), th = this.theta(s), nx = -Math.sin(th), nz = Math.cos(th);
    const ev = { k, type, s, th, x: b[0], z: b[1] };
    if (type === 'meadow') {
      const off = (rr() * 2 - 1) * 14;
      ev.x += nx * off; ev.z += nz * off;
      ev.a = 62 + 26 * rr(); ev.b = 48 + 22 * rr(); ev.rot = th + (rr() - 0.5) * 0.4;
      ev.edge = 24; ev.flowerSeed = hashI(31, k, 0, this.seed);
      const R = Math.max(ev.a, ev.b) + ev.edge;
      ev.xMin = ev.x - R; ev.xMax = ev.x + R;
    } else if (type === 'lake') {
      ev.b = 30 + 16 * rr(); ev.a = ev.b * (1.15 + 0.35 * rr());
      const off = (rr() * 2 - 1) * 0.22 * ev.b;
      ev.x += nx * off; ev.z += nz * off; ev.rot = th + (rr() - 0.5) * 0.6;
      ev.level = this.groundBase(ev.x, ev.z) - 0.45;
      const R = Math.max(ev.a, ev.b) + 26;
      ev.xMin = ev.x - R; ev.xMax = ev.x + R;
    } else { // river / stream: flows along z, meandering in x, passing exactly through B(s)
      const river = type === 'river';
      ev.w = river ? 11 + 5 * rr() : 2.4 + 1.3 * rr();
      ev.A1 = river ? 18 + 10 * rr() : 9 + 6 * rr(); ev.L1 = river ? 170 + 60 * rr() : 85 + 40 * rr();
      ev.A2 = river ? 5 + 4 * rr() : 3 + 2 * rr(); ev.L2 = river ? 60 + 20 * rr() : 30 + 12 * rr();
      ev.p1 = TAU * rr(); ev.p2 = TAU * rr();
      ev.m0 = ev.A1 * Math.sin(ev.p1) + ev.A2 * Math.sin(ev.p2);
      ev.flow = rr() < 0.5 ? 1 : -1; ev.len = 1200;
      ev.depth = river ? 1.3 : 0.4;
      ev.bank = river ? 22 : 9;
      ev.level = this.groundBase(ev.x, ev.z) - (river ? 0.6 : 0.3);
      const R = ev.A1 + ev.A2 + ev.w / 2 + ev.bank + 4;
      ev.xMin = ev.x - R; ev.xMax = ev.x + R;
    }
    return ev;
  }
  // flow axis: x = x0 + M(z - z0)
  riverX(ev, z) { const u = z - ev.z; return ev.x + ev.A1 * Math.sin(TAU * u / ev.L1 + ev.p1) + ev.A2 * Math.sin(TAU * u / ev.L2 + ev.p2) - ev.m0; }
  riverSlope(ev, z) { const u = z - ev.z; return ev.A1 * TAU / ev.L1 * Math.cos(TAU * u / ev.L1 + ev.p1) + ev.A2 * TAU / ev.L2 * Math.cos(TAU * u / ev.L2 + ev.p2); }
  riverDist(ev, x, z) { if (Math.abs(z - ev.z) > ev.len) return 1e9; const m = this.riverSlope(ev, z); return Math.abs(x - this.riverX(ev, z)) / Math.sqrt(1 + m * m); }
  streamLevel(ev, z) { // streams follow the terrain (smoothly), rivers and lakes are flat
    if (ev.type !== 'stream') return ev.level;
    const g = (zz) => this.groundBase(this.riverX(ev, zz), zz);
    return 0.25 * (g(z - 14) + 2 * g(z) + g(z + 14)) - 0.3;
  }
  // events affecting the range x ∈ [x0, x1]
  eventsNear(x0, x1, out = []) {
    out.length = 0;
    const sHi = this.sOfX(x1 + 220); this.ensureEvents(sHi);
    const E = this.events;
    // binary search on xMax (increases with k since x increases)
    let lo = 0, hi = E.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (E[m].xMax < x0) lo = m + 1; else hi = m; }
    for (let i = lo; i < E.length && E[i].xMin <= x1; i++) if (E[i].xMax >= x0) out.push(E[i]);
    return out;
  }
  // drop events far behind (memory does not grow with run time); can be regenerated from a checkpoint when rewinding
  pruneEvents(sNow) {
    const E = this.events; let cut = 0;
    while (cut < E.length - 8 && E[cut].s < sNow - 4000) cut++;
    if (cut > 32) { E.splice(0, cut); for (const cp of this.evCheckpoints) cp.len -= cut; this.evCheckpoints = this.evCheckpoints.filter((c) => c.len >= 0); }
    const C = this.creatures; let cc = 0; while (cc < C.length - 4 && C[cc].s < sNow - 3000) cc++;
    if (cc > 16) C.splice(0, cc);
    const SH = this.shrines; let ck = 0; while (ck < SH.length - 3 && SH[ck].s < sNow - 3000) ck++;
    if (ck > 8) SH.splice(0, ck);
  }
  rewindIfNeeded(s) { // rewinding beyond the kept window: regenerate from the start (deterministic, so the result is the same)
    if (this.events.length && this.events[0].s > s - 2500 && this.events[0].k > 0) {
      this.events = []; this.evNext = { k: 0, s: 0, bagPrev: null }; this.evCheckpoints = [];
      this.creatures = []; this.crNext = { k: 0, s: 0 };
      this.shrines = []; this.shNext = { k: 0, s: 0 };
    }
  }

  // ---------------- "openness" field by position (0 dense forest, 1 fully open) and zone kind
  openField(x, z, evs) {
    evs = evs || this.eventsNear(x - 1, x + 1, this._evTmp || (this._evTmp = []));
    let o = 0;
    for (const e of evs) {
      if (x < e.xMin || x > e.xMax) continue;
      if (e.type === 'meadow' || e.type === 'lake') {
        const c = Math.cos(e.rot), sn = Math.sin(e.rot), dx = x - e.x, dz = z - e.z;
        const u = (dx * c + dz * sn) / e.a, v = (-dx * sn + dz * c) / e.b;
        let ed = Math.sqrt(u * u + v * v);
        if (e.type === 'meadow') { ed += 0.1 * vnoise2(x / 19, z / 19, e.k); o = Math.max(o, 1 - smoothstep(0.82, 1 + e.edge / e.a, ed)); }
        else { const dd = (ed - 1) * Math.min(e.a, e.b); o = Math.max(o, 1 - smoothstep(6, 20, dd)); }
      } else {
        const d = this.riverDist(e, x, z) - e.w / 2;
        o = Math.max(o, e.type === 'river' ? 0.85 * (1 - smoothstep(5, 17, d)) : 1 - smoothstep(1.4, 4.5, d));
      }
    }
    return o;
  }
  // openness along the flight path (averaged over ±30 m of the base path ⇒ smooth), used for flight height and weave amplitude
  openness(s) { const u = s / 2, k = Math.floor(u); return mix(this._openAt(k), this._openAt(k + 1), u - k); }
  _openAt(k) {
    const cache = this._openC || (this._openC = new Map()); const hit = cache.get(k); if (hit !== undefined) return hit;
    const s = k * 2, p = [0, 0]; let o = 0, w = 0;
    for (let i = -3; i <= 3; i++) { const ww = 1 - Math.abs(i) / 4; this.base(s + i * 10, p); o += ww * this.openField(p[0], p[1]); w += ww; }
    const v = o / w; cache.set(k, v); if (cache.size > 4096) cache.delete(cache.keys().next().value); return v;
  }

  // ---------------- terrain
  groundBase(x, z) { return 2.4 * fbm2(x / 150, z / 150, 3, this.tSeed) + 0.7 * vnoise2(x / 38, z / 38, this.tSeed + 5); }
  // height with lakes, river beds, stream beds carved out; water(x,z) returns the water level (or -Infinity)
  ground(x, z, evs) {
    evs = evs || this.eventsNear(x - 1, x + 1, this._evTmp2 || (this._evTmp2 = []));
    let h = this.groundBase(x, z);
    for (const e of evs) {
      if (x < e.xMin || x > e.xMax) continue;
      if (e.type === 'lake') {
        const c = Math.cos(e.rot), sn = Math.sin(e.rot), dx = x - e.x, dz = z - e.z;
        const u = (dx * c + dz * sn) / e.a, v = (-dx * sn + dz * c) / e.b;
        const dd = (Math.sqrt(u * u + v * v) - 1) * Math.min(e.a, e.b) + 1.2 * vnoise2(x / 9, z / 9, e.k + 3);
        const tgt = dd < 0 ? e.level - Math.min(1.9, 0.35 + -dd * 0.12) : e.level + 0.22 + dd * 0.07;
        h = mix(h, tgt, 1 - smoothstep(4, 22, dd));
      } else if (e.type === 'river' || e.type === 'stream') {
        const d = this.riverDist(e, x, z); if (d > e.w / 2 + e.bank + 2) continue;
        const L = this.streamLevel(e, z), hw = e.w / 2, dd = d - hw;
        const tgt = dd < 0 ? L - 0.12 - e.depth * (1 - (d / hw) * (d / hw)) : L + 0.18 + dd * (e.type === 'river' ? 0.09 : 0.14);
        h = mix(h, tgt, 1 - smoothstep(e.bank * 0.3, e.bank, dd));
      }
    }
    return h;
  }
  water(x, z, evs) {
    evs = evs || this.eventsNear(x - 1, x + 1, this._evTmp3 || (this._evTmp3 = []));
    for (const e of evs) {
      if (x < e.xMin || x > e.xMax) continue;
      if (e.type === 'lake') {
        const c = Math.cos(e.rot), sn = Math.sin(e.rot), dx = x - e.x, dz = z - e.z;
        const u = (dx * c + dz * sn) / e.a, v = (-dx * sn + dz * c) / e.b;
        if (u * u + v * v < 1.25) return { level: e.level, ev: e };
      } else if (e.type === 'river' || e.type === 'stream') {
        const d = this.riverDist(e, x, z); if (d < e.w / 2 + 0.6) return { level: this.streamLevel(e, z), ev: e };
      }
    }
    return null;
  }
  groundEff(x, z) { const h = this.ground(x, z), w = this.water(x, z); return w ? Math.max(h, w.level) : h; }

  // ---------------- flight height: 2–4 m in forest, 5–7 m over open ground; smooth along s
  altitude(s) {
    const A = this.al;
    const f = 2.25 + 0.75 * Math.sin(TAU * s / 97 + A.p1) + 0.45 * Math.sin(TAU * s / 41 + A.p2); // round 3: fly low in the forest (~1–3.5 m), insect scale
    const o = 6.0 + 0.7 * Math.sin(TAU * s / 150 + A.p3);
    return mix(f, o, smoothstep(0.05, 0.75, this.openness(s)));
  }
  pathY(s) {
    // round 4: Catmull–Rom interpolation through 0.5 m nodes (C1 continuous). Round 3 interpolated linearly ⇒ vertical velocity stepped at every node (~17 times/s
    // at 8.5 m/s) ⇒ tiny camera up-down jitter
    const key = Math.floor(s * 2), u = s * 2 - key;
    if (!this._yC) this._yC = new Map();
    const a = this._yAt(key - 1), b = this._yAt(key), c = this._yAt(key + 1), d = this._yAt(key + 2), u2 = u * u, u3 = u2 * u;
    return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (3 * b - a - 3 * c + d) * u3);
  }
  _yAt(key) {
    const c = this._yC; const hit = c.get(key); if (hit !== undefined) return hit;
    const s = key / 2, p = [0, 0];
    let g = 0, w = 0, gmax = -1e9;
    for (let i = -6; i <= 6; i++) { const ww = Math.exp(-(i * i) / 12); this.pathXZ(s + i * 4, p); const h = this.groundEff(p[0], p[1]); g += ww * h; w += ww; if (Math.abs(i) <= 1) gmax = Math.max(gmax, h); }
    const y = Math.max(g / w + this.altitude(s), gmax + 1.0);
    c.set(key, y); if (c.size > 8192) c.delete(c.keys().next().value);
    return y;
  }

  // ---------------- time → distance (closed-form integral of speed)
  sAt(t) {
    const a = this.sp, w1 = TAU / 53, w2 = TAU / 131;
    return S0 + V0 * t + (0.9 / w1) * (Math.sin(w1 * t + a.a1) - Math.sin(a.a1)) + (0.5 / w2) * (Math.sin(w2 * t + a.a2) - Math.sin(a.a2));
  }
  vAt(t) { const a = this.sp; return V0 + 0.9 * Math.cos(TAU * t / 53 + a.a1) + 0.5 * Math.cos(TAU * t / 131 + a.a2); }
  tAtS(s) { let t = (s - S0) / V0; for (let i = 0; i < 8; i++) t -= (this.sAt(t) - s) / this.vAt(t); return t; }

  // actual tangent direction of P and curvature (for banking when turning)
  heading(s) { const a = this.pathXZ(s - 0.6, [0, 0]), b = this.pathXZ(s + 0.6, [0, 0]); return Math.atan2(b[1] - a[1], b[0] - a[0]); }
  curvature(s) {
    let k = 0, w = 0;
    for (let i = -2; i <= 2; i++) { const ss = s + i * 3, ww = 3 - Math.abs(i); let d = this.heading(ss + 2) - this.heading(ss - 2); d = Math.atan2(Math.sin(d), Math.cos(d)); k += ww * d / 4; w += ww; }
    return k / w;
  }

  // ---------------- ladybug: light insect-like wobble around the flight path (pure function of t; sum of sines at odd frequencies ⇒ no visible repetition)
  // ox: sideways (m, positive = left), oy: vertical (m), yaw / roll / pitch: body sway (rad)
  // round 4 (user: the swaying frame causes nausea): slow drift only, periods 5–11 s (no position component above ~0.2 Hz);
  // sway amount K = ?sway= (0–1, default 0.5). At K = 0.5: sideways ≤ ~1.7 mm (~1.5 % of frame width at 5.6 cm distance), vertical ≤ ~1.2 mm,
  // roll ≤ ~2.4°, yaw ≤ ~1.4°, pitch ≤ ~1.1°; plus a very small wingbeat-rate tremor (0.06 mm ≈ 0.05 % of the frame) to look "alive"
  setSway(k) { this.swayK = clamp(k, 0, 1); }
  wander(t, out = {}) {
    const w = this.wb, S = Math.sin, K = this.swayK === undefined ? 0.5 : this.swayK, vib = 0.00012 * K;
    out.ox = K * (0.0024 * S(TAU * t / 6.3 + w.p1) + 0.0010 * S(TAU * t / 8.9 + w.p2)) + vib * 0.6 * S(TAU * WING_HZ * t + w.p3);
    out.oy = K * (0.0016 * S(TAU * t / 5.1 + w.p4) + 0.0007 * S(TAU * t / 9.7 + w.p5)) + vib * S(TAU * WING_HZ * t);
    out.yaw = K * 0.05 * S(TAU * t / 7.3 + w.p6);
    out.roll = K * (0.065 * S(TAU * t / 5.7 + w.p2) + 0.02 * S(TAU * t / 11.3 + w.p4));
    out.pitch = K * 0.04 * S(TAU * t / 6.7 + w.p5);
    out.amp = 1 + 0.035 * S(TAU * t / 1.7 + w.p3); // wingbeat amplitude breathes slightly (slowly)
    return out;
  }

  // ---------------- ladybug and camera pose at t (world coordinates, double)
  // Close camera, insect scale (details where the camera is placed below). Camera heading is smoothed along the flight path (mean heading over s − 4 … s + 2 m) while the bug body follows the exact tangent ⇒ on
  // curves the bug is seen turning in frame while the camera moves smoothly.
  pose(t, P = {}) {
    const s = this.sAt(t), v = this.vAt(t);
    const p = this.pathXZ(s, [0, 0]), y = this.pathY(s);
    const hd = this.heading(s), pitch = Math.atan2(this.pathY(s + 1.5) - this.pathY(s - 1.5), 3);
    const kap = this.curvature(s);
    // curvature smoothed over a long window (±12 m) ⇒ banks in / out over a few seconds
    let ks = 0; for (let j = -3; j <= 3; j++) ks += this.curvature(s + j * 4); ks /= 7;
    const bankS = Math.atan(v * v * ks / 9.81);
    const bank = clamp(0.5 * bankS, -0.26, 0.26); // bug body banks when turning ≤ 15°
    // round 4: camera heading is a long weighted average biased backward (window s − 14 … s + 4 m, center s − 3): yaw keeps only the slow
    // component; slight lag when turning ⇒ the bug is seen turning in frame. Camera position still tied to the flight path point (bug 5.6 cm from the camera)
    let sx = 0, sz = 0;
    for (let i = -14; i <= 4; i++) { const w = Math.exp(-((i + 3) * (i + 3)) / 50), h = this.heading(s + i); sx += w * Math.cos(h); sz += w * Math.sin(h); }
    const pc = clamp(Math.atan2(this.pathY(s + 6) - this.pathY(s - 6), 12), -0.17, 0.17);
    // side offset: rotate the camera position around the bug by a slow angle φ (±8°, period 71 s) and the view direction by the same angle ⇒ the bug stays centered
    const phi = 0.14 * Math.sin(TAU * t / 71 + this.wb.p3), hc = Math.atan2(sz, sx) + phi;
    const W = this.wander(t, P.wob || {});
    const fx = Math.cos(hc) * Math.cos(pc), fy = Math.sin(pc), fz = Math.sin(hc) * Math.cos(pc);
    const lx = -Math.sin(hc), lz = Math.cos(hc); // left (sideways)
    P.s = s; P.v = v; P.heading = hd; P.pitch = pitch; P.bank = bank; P.kappa = kap; P.wob = W;
    P.camHeading = hc; P.camPitch = pc;
    P.bug = [p[0] + lx * W.ox, y + W.oy, p[1] + lz * W.ox];
    // camera high behind, looking down ~25°, 5.6 cm away; view pitched 12° down ⇒ bug below frame center (~70 % of height)
    const D = 0.056, el = 25 * Math.PI / 180, back = D * Math.cos(el), up = D * Math.sin(el), dn = 12 * Math.PI / 180;
    P.cam = [p[0] - fx * back, y - fy * back + up, p[1] - fz * back];
    const tf = Math.cos(dn), tu = -Math.sin(dn);
    P.target = [P.cam[0] + fx * tf, P.cam[1] + fy * tf + tu, P.cam[2] + fz * tf];
    P.camRoll = clamp(0.25 * bankS, -0.044, 0.044); // horizon nearly still: tilts only ≤ 2.5° on long turns
    P.open = this.openness(s);
    return P;
  }

  // ---------------- passing creatures: schedule along s (own random stream)
  ensureCreatures(sMax) {
    const N = this.crNext;
    while (N.s <= sMax + 600) {
      const k = N.k, r = mulberry32(hashI(41, k, 0, this.seed));
      const s = (k === 0 ? 120 : N.s) + 140 + 220 * r();
      const kindR = r();
      // deer sparser than small birds; guarantee a deer at least every ~6 times
      const kind = (kindR < 0.3 || k % 6 === 3) ? 'deer' : 'birds';
      const side = r() < 0.5 ? -1 : 1;
      const c = { k, s, kind, side, n: kind === 'deer' ? 1 + Math.floor(r() * 2.4) : 2 + Math.floor(r() * 4), lat: kind === 'deer' ? 6.5 + 4 * r() : 0, ahead: kind === 'deer' ? 0 : 6 + 5 * r(), h: 6.0 + 2 * r(), rnd: hashI(42, k, 0, this.seed) };
      if (kind === 'birds') { this._birdPlan(c, N.prevPat); N.prevPat = c.pattern; }
      this.creatures.push(c);
      N.k = k + 1; N.s = s;
    }
  }
  // ---------------- birds (round 4: variety): species by zone, appearance pattern drawn from its own stream, never the same pattern twice in a row
  // species: 0 brown sparrow (flap – fold, bobbing), 1 large dark bird (slow flaps), 2 white heron (slow glide over water), 3 blue kingfisher (straight, skimming the
  // stream), 4 swallow (circling over meadows). Patterns: cross (crossing), pair (two chasing), arc (flock in an arc), overtake (overtaking
  // from behind the camera), toward (toward the camera then turning), perch (perched on the ground, taking off as the bug arrives), high (high through canopy gaps), circle
  // (swallow circling), glide (heron gliding), skim (kingfisher skimming the water).
  _birdPlan(c, prev) {
    const r = mulberry32(hashI(43, c.k, 0, this.seed)), biome = this.biomeAtS(c.s + 12);
    const opts = biome === 'meadow' ? [[4, 'circle'], [4, 'overtake'], [4, 'pair'], [0, 'arc'], [0, 'cross']]
      : biome === 'lake' || biome === 'river' ? [[2, 'glide'], [2, 'glide'], [1, 'high'], [4, 'circle'], [0, 'cross']]
      : biome === 'stream' ? [[3, 'skim'], [3, 'skim'], [0, 'pair'], [0, 'perch']]
      : [[0, 'cross'], [0, 'pair'], [0, 'arc'], [0, 'overtake'], [0, 'toward'], [0, 'perch'], [1, 'high'], [1, 'single'], [1, 'toward']];
    let j = Math.floor(r() * opts.length); if (opts[j][1] === prev) j = (j + 1) % opts.length;
    const [sp, pat] = opts[j];
    c.species = sp; c.pattern = pat;
    c.n = pat === 'arc' ? 4 + Math.floor(r() * 4) : pat === 'pair' ? 2 : pat === 'circle' ? 2 + Math.floor(r() * 3) : pat === 'cross' ? 2 + Math.floor(r() * 3) : 1;
    c.speed = [11, 8, 6.5, 15, 10][sp] * (0.9 + 0.2 * r());
    c.hOff = r(); c.ahead = 7 + 9 * r(); c.bR = r();
  }
  creaturesNear(s0, s1, out = []) { this.ensureCreatures(s1); out.length = 0; for (const c of this.creatures) if (c.s >= s0 && c.s <= s1) { this.creatureLane(c); out.push(c); } return out; }
  // creature paths (deterministic): deer stand beside the flight path then run away; small birds fly across ahead
  creatureLane(c) {
    if (c.lane) return c.lane;
    const r = mulberry32(c.rnd);
    if (c.kind === 'deer') {
      let side = c.side, lat = c.lat, p = [0, 0], hd = this.heading(c.s);
      for (let tries = 0; tries < 6; tries++) {
        this.pathXZ(c.s, p);
        const x = p[0] - Math.sin(hd) * side * lat, z = p[1] + Math.cos(hd) * side * lat;
        if (!this.water(x, z) && !this.water(x + Math.cos(hd) * 4, z + Math.sin(hd) * 4)) { p = [x, z]; break; }
        if (tries % 2) lat += 7; else side = -side;
        if (tries === 5) p = [x, z];
      }
      const away = 0.55 + 0.35 * r(), ux = -Math.sin(hd) * side * away + Math.cos(hd) * (1 - away), uz = Math.cos(hd) * side * away + Math.sin(hd) * (1 - away), L = Math.hypot(ux, uz);
      c.lane = { x0: p[0], z0: p[1], dx: ux / L, dz: uz / L, len: 42, face: Math.atan2(uz, ux) + (r() - 0.5) * 2.2, rad: 1.6 };
      // sightline: from the flight path point 28 m before the deer to where the deer stands has no trunks (the deer is not hidden as the ladybug approaches)
      const q = this.pathXZ(c.s - 28, [0, 0]), vx = p[0] - q[0], vz = p[1] - q[1], vl = Math.hypot(vx, vz);
      c.sight = { x0: q[0], z0: q[1], dx: vx / vl, dz: vz / vl, len: vl, rad: 1.3, y: -1 };
    } else {
      this._birdPath(c);
      // lane = the bird's path segments (no trees grow on lanes ⇒ birds never pass through trunks)
      c.lanes = []; const P = c.pts, rad = c.n > 2 ? 2.2 : 1.2;
      for (let i = 0; i + 1 < P.length; i++) { const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][2] - P[i][2], L = Math.hypot(dx, dz) || 1e-3; c.lanes.push({ x0: P[i][0], z0: P[i][2], dx: dx / L, dz: dz / L, len: L, y: P[i][1], rad }); }
      if (c.perchAt) c.lanes.push({ x0: c.perchAt[0], z0: c.perchAt[2], dx: 1, dz: 0, len: 0.01, y: c.perchAt[1], rad: 1.5 });
      c.lane = c.lanes[0];
    }
    return c.lane;
  }

  // ---------------- Japanese objects along the path (guaranteed schedule, own stream): torii gate placed for the flight path to pass through (posts 2.75 m from the
  // path center ⇒ post surface ≥ 2.5 m away; lower beam ≥ 2.3 m above the flight path), a pair of stone tōrō lanterns before the gate, stone path under the gate, mossy standing stone
  // off to the side. One site every 560–1000 m of path (~65–120 s); pick a forest stretch, no water, no sharp turns.
  ensureShrines(sMax) {
    const N = this.shNext;
    while (N.s <= sMax + 800) {
      const k = N.k, r = mulberry32(hashI(61, k, 0, this.seed));
      let s = (k === 0 ? 260 : N.s) + 560 + 440 * r(); const s0 = s;
      for (; s < s0 + 400; s += 6) { // find a valid stretch
        if (this.openness(s) > 0.06 || this.openness(s - 25) > 0.12) continue;
        if (Math.abs(this.curvature(s)) > 0.012) continue;
        const p = this.pathXZ(s, [0, 0]), hd = this.heading(s), nx = -Math.sin(hd), nz = Math.cos(hd); let wet = false;
        for (const [u, v] of [[0, 0], [0, 6], [0, -6], [-10, 0], [6, 0], [-10, 5], [-10, -5]]) if (this.water(p[0] + Math.cos(hd) * u + nx * v, p[1] + Math.sin(hd) * u + nz * v)) wet = true;
        if (!wet) break;
      }
      const p = this.pathXZ(s, [0, 0]), hd = this.heading(s), gy = this.ground(p[0], p[1]), py = this.pathY(s);
      // H = bottom of the upper beam (relative to the ground at the center). Lower beam at H − 1.1; shimenawa rope sags lowest to H − 1.45; shide paper lowest H − 1.9
      // ⇒ H ≥ flight height + 4.1 keeps everything hanging ≥ 2.2 m from the flight path (rechecked in pathstats)
      const H = Math.max(5.0, py - gy + 4.1);
      const side = r() < 0.5 ? -1 : 1;
      const sh = { k, s, x: p[0], z: p[1], y: gy, hd, H, half: 2.75, side, stoneOff: [ -6 - 6 * r(), side * (5 + 3 * r()) ], stoneH: 1.4 + 0.8 * r(), rnd: hashI(62, k, 0, this.seed) };
      this.shrines.push(sh); N.k = k + 1; N.s = s;
    }
  }
  shrinesNear(s0, s1, out = []) { this.ensureShrines(s1); out.length = 0; for (const c of this.shrines) if (c.s >= s0 && c.s <= s1) out.push(c); return out; }
  // a shrine site's objects as tree-exclusion circles (xz center, radius) + posts (for corridor checks)
  shrineParts(sh) {
    const c = Math.cos(sh.hd), s = Math.sin(sh.hd), nx = -s, nz = c, P = (u, v) => [sh.x + c * u + nx * v, sh.z + s * u + nz * v];
    const posts = [P(0, sh.half), P(0, -sh.half)];
    const lanterns = [P(-4.5, 3.6), P(-4.5, -3.6)];
    const stone = P(sh.stoneOff[0], sh.stoneOff[1]);
    const keepOut = [[...P(0, 0), 5.5], [...lanterns[0], 1.6], [...lanterns[1], 1.6], [...stone, 1.8], [...P(-9, 0), 4]];
    return { posts, lanterns, stone, keepOut, P };
  }

  // path of one bird encounter (world polyline) + time marks; pure in (seed, k)
  _birdPath(c) {
    const r = mulberry32(c.rnd ^ 0x2b7), side = c.side, tc = this.tAtS(c.s), q = [0, 0];
    const at = (s, v, h, abs) => { this.pathXZ(s, q); const hd = this.heading(s), y = abs ? this.ground(q[0], q[1]) + h : this.pathY(s) + h; return [q[0] - Math.sin(hd) * v, y, q[1] + Math.cos(hd) * v]; };
    const frame = (sa) => { this.pathXZ(sa, q); const hd = this.heading(sa), b = [q[0], this.pathY(sa), q[1]]; return (u, v, h) => [b[0] + Math.cos(hd) * u - Math.sin(hd) * v, b[1] + h, b[2] + Math.sin(hd) * u + Math.cos(hd) * v]; };
    const pat = c.pattern; let pts, tStart;
    if (pat === 'cross' || pat === 'single' || pat === 'pair' || pat === 'glide' || pat === 'skim' || pat === 'high') {
      const sa = c.s + c.ahead, Fm = frame(sa), tilt = (r() - 0.5) * 0.6, py = this.pathY(sa);
      this.pathXZ(sa, q); const g0 = this.ground(q[0], q[1]), w0 = this.groundEff(q[0], q[1]);
      const hgt = pat === 'high' ? g0 + 30 - py : pat === 'skim' ? w0 + 0.7 - py : pat === 'glide' ? 3 + 3 * c.hOff : 1.2 + 2.5 * c.hOff;
      pts = [Fm(-45 * Math.sin(tilt), -side * 45, hgt), Fm(45 * Math.sin(tilt), side * 45, hgt)]; tStart = tc - 45 / c.speed;
    } else if (pat === 'arc') {
      const sa = c.s + c.ahead + 14, Fm = frame(sa); pts = [];
      for (let i = 0; i <= 12; i++) { const a = (-0.55 + 1.1 * i / 12) * Math.PI * side; pts.push(Fm(Math.cos(a) * 16 - 16 * 0.2, Math.sin(a) * 16, 6 + 2 * c.hOff + 1.5 * Math.sin(i / 12 * Math.PI))); }
      tStart = tc - 1.2;
    } else if (pat === 'overtake') {
      pts = []; for (let u = -22; u <= 70; u += 6) pts.push(at(c.s + u, side * (2.7 + 0.8 * Math.max(0, u) / 70), 0.8 + 3.2 * Math.max(0, u) / 70)); tStart = tc - 2.3; c.speed = 13.5;
    } else if (pat === 'toward') {
      pts = [at(c.s + 55, side * 1.8, 3.5), at(c.s + 14, side * 2.0, 2.0), at(c.s + 8, side * 7, 3.0), at(c.s + 6, side * 18, 5.5)]; tStart = tc - 41 / (c.speed + 8.5);
    } else if (pat === 'perch') {
      const pa = at(c.s + 4, side * 1.9, 0.02, true); c.perchAt = pa; c.tTake = tc - 0.6;
      pts = [pa, at(c.s + 8, side * 4.5, 2.2), at(c.s + 14, side * 16, 5)]; tStart = c.tTake;
    } else { // circle (swallow)
      const Fm = frame(c.s + c.ahead + 16), R = 7 + 4 * c.bR; pts = [];
      for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI * 2; pts.push(Fm(Math.cos(a) * R, side * 5 + Math.sin(a) * R, 3.5 + 2 * c.hOff)); }
      c.circle = true; tStart = tc - 9;
    }
    let L = 0; c.cum = [0]; for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); c.cum.push(L); }
    c.pts = pts; c.len = L; c.tStart = tStart; c.tEnd = tStart + (c.circle ? 15 : L / c.speed) + 2;
  }
  // position of bird i of encounter c at t (null if not shown). Returns { x, y, z, yaw, pitch, fold }
  birdAt(c, i, t, out = {}) {
    if (!c.pts) this.creatureLane(c);
    const r = mulberry32(c.rnd ^ (0x51ab + i * 977)), lag = i === 0 ? 0 : (c.pattern === 'pair' ? 0.32 : 0.15 + 0.5 * r()), offV = i === 0 ? 0 : (r() - 0.5) * 3, offH = i === 0 ? 0 : (r() - 0.5) * 1.5;
    if (c.perchAt && t < c.tTake) { if (t < c.tTake - 9) return null; out.x = c.perchAt[0]; out.y = c.perchAt[1]; out.z = c.perchAt[2]; out.yaw = c.side * 1.2 + 0.3 * Math.sin(t * 0.9); out.pitch = 0; out.fold = 1; return out; }
    let d = (t - c.tStart - lag) * c.speed;
    if (c.circle) d = ((d % c.len) + c.len) % c.len; else if (d < 0 || d > c.len) return null;
    let k = 1; while (k < c.cum.length - 1 && c.cum[k] < d) k++;
    const a = c.pts[k - 1], b = c.pts[k], u = (d - c.cum[k - 1]) / Math.max(1e-6, c.cum[k] - c.cum[k - 1]);
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], Lh = Math.hypot(dx, dz) || 1e-3;
    const chase = c.pattern === 'pair' && i > 0 ? Math.sin((t - c.tStart) * 2.3) * 1.2 : 0, bob = c.species === 0 ? 0.35 * Math.sin(d * 0.45 + i) : c.species === 4 ? 0.8 * Math.sin(d * 0.3 + i * 2) : 0;
    out.x = a[0] + dx * u - dz / Lh * (offV + chase); out.y = a[1] + dy * u + offH + bob; out.z = a[2] + dz * u + dx / Lh * (offV + chase);
    out.yaw = Math.atan2(dx, dz); out.pitch = -Math.atan2(dy, Lh) * 0.7; out.fold = 0;
    return out;
  }

  // ---------------- find times to capture or jump to (?view= / __jumpTo)
  biomeAtS(s) {
    const p = this.pathXZ(s, [0, 0]); const evs = this.eventsNear(p[0] - 1, p[0] + 1, []);
    let best = 'forest', bo = 0.05;
    for (const e of evs) { const o = this.openField(p[0], p[1], [e]); if (o > bo) { bo = o; best = e.type; } }
    return best;
  }
  nextTime(kind, t) {
    const s0 = this.sAt(t);
    const sunRel = (s) => { let d = this.heading(s) - SUN_AZ; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    if (kind === 'sun' || kind === 'away' || kind === 'forest') {
      for (let s = s0 + 30; s < s0 + 40000; s += 8) {
        if (this.openness(s) > 0.04 || this.openness(s + 60) > 0.04) continue;
        const a = sunRel(s), a2 = sunRel(s + 25);
        if (kind === 'sun' && a < 0.22 && a2 < 0.3) return this.tAtS(s);
        if (kind === 'away' && a > 2.2 && a2 > 2.1) return this.tAtS(s);
        if (kind === 'forest' && a > 0.9 && a < 1.6) return this.tAtS(s);
      }
      return t;
    }
    if (KINDS.includes(kind)) {
      this.ensureEvents(s0 + 30000);
      for (const e of this.events) if (e.type === kind && e.s > s0 + 40) {
        const back = kind === 'lake' ? e.a * 0.55 : kind === 'meadow' ? e.a * 0.55 : 22;
        return this.tAtS(e.s - back);
      }
      return t;
    }
    if (kind === 'deer' || kind === 'birds') {
      this.ensureCreatures(s0 + 20000);
      for (const c of this.creatures) if (c.kind === kind && c.s > s0 + 50) return this.tAtS(c.s - (kind === 'deer' ? 34 : 4));
      return t;
    }
    if (kind === 'shrine') {
      this.ensureShrines(s0 + 20000);
      for (const c of this.shrines) if (c.s > s0 + 30) return this.tAtS(c.s - 30);
      return t;
    }
    if (kind === 'turn') {
      let best = s0 + 30, bk = 0;
      for (let s = s0 + 30; s < s0 + 1500; s += 3) { const k = Math.abs(this.curvature(s)); if (k > bk) { bk = k; best = s; } }
      return this.tAtS(best);
    }
    return t;
  }
}

// multi-point polyline of P(s) around an x range (for corridor checks when scattering trees)
export function pathPolyline(F, x0, x1, step = 1.5) {
  const sA = Math.max(0, F.sOfX(x0) - 12), sB = F.sOfX(x1) + 12;
  const n = Math.max(2, Math.ceil((sB - sA) / step) + 1), pts = new Float64Array(n * 2), q = [0, 0];
  for (let i = 0; i < n; i++) { F.pathXZ(sA + i * step, q); pts[i * 2] = q[0]; pts[i * 2 + 1] = q[1]; }
  return pts;
}
export function distToPolyline(pts, x, z) {
  let best = 1e18; const n = pts.length / 2;
  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i * 2], az = pts[i * 2 + 1], bx = pts[i * 2 + 2], bz = pts[i * 2 + 3];
    const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    let u = L > 0 ? ((x - ax) * dx + (z - az) * dz) / L : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const ex = ax + dx * u - x, ez = az + dz * u - z, d = ex * ex + ez * ez;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}
