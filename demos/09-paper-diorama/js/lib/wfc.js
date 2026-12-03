// Copied unchanged from plugin/scenewright/skills/scenewright-procedural/templates/wfc.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// wfc.js: chunked wave function collapse for endless tile worlds. Pure JS, no dependencies, deterministic.
// Adapted from papertrails (src/world/wfc.js, (c) 2026 Shikhar, MIT; see THIRD_PARTY_NOTICES.md): stateless seam
// sockets decided before solving, bitmask domains, snapshot backtracking, attempts ladder, guaranteed fill, chunk cache.
// Guide: references/wfc.md.
//
// HOW IT WORKS
//  * The infinite grid is cut into N x N chunks. A chunk depends on (seed, cx, cz) only, so visiting order does not
//    matter and an evicted chunk regenerates identically.
//  * Channels (rivers, roads...) cross chunk borders. Their crossings are decided by stateless hash fields BEFORE any
//    solving, so both chunks of a border agree without talking to each other:
//      - kind 'pairs' (rivers): every chunk CORNER gets a 0/1 label from a warped stripe field; a border carries the
//        channel when its two corners differ. Around any chunk the label changes an even number of times, so every
//        chunk has 0, 2 or 4 crossings and a river never dead-ends at a seam.
//      - kind 'tree' (roads): every chunk owns one edge to its north OR east neighbour (hash) => one connected network;
//        `extra` adds more edges (loops, junctions).
//  * Inside the chunk a planner routes each channel between its crossings (shortest paths over noisy costs with a
//    turn cost); roads may cross a river only straight and perpendicular (a bridge). Routed sides become fixed sockets.
//  * Then a real WFC fills the chunk: bitmask domains, lowest-entropy cell first (+ tiny noise for ties), weighted pick,
//    propagation to a fixpoint, snapshot stack to undo and ban a pick on contradiction. A blown backtrack budget
//    restarts with a new plan; the last `strictAttempts` drop the soft weights; after `maxAttempts` a guaranteed fill
//    is used (crossings terminated in place), so chunkAt() always returns a seam-valid chunk.
//
// Directions: 0 = north (-z), 1 = east (+x), 2 = south (+z), 3 = west (-x). Cell index i = z * N + x inside a chunk.

const DX = [0, 1, 0, -1];
const DZ = [-1, 0, 1, 0];
const opp = (d) => (d + 2) & 3;
const bit = (d) => 1 << d;

/** 32-bit integer hash of (x, z, s). Stateless: the same inputs give the same value on every machine. */
export function hash2(x, z, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul((z | 0) + 0x632be5ab, 0x165667b1) ^ Math.imul((s | 0) + 0x3c6ef372, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Small seeded PRNG in [0, 1). */
export function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const popcnt32 = (v) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

/**
 * Expand a tile list into solver options (one per distinct rotation).
 * tiles: [{ id, sockets: [n, e, s, w] (socket names), weight = 1, rotate = true, connector = false }]
 * Rotation r turns the tile r quarter-turns clockwise. Rotations that give the same socket signature are kept once
 * (a symmetric tile is not over-weighted); the tile weight is split over its distinct rotations.
 */
export function makeTileset(tiles) {
  const sockets = [];
  const sid = (s) => { let i = sockets.indexOf(s); if (i < 0) { i = sockets.length; sockets.push(s); } return i; };
  const options = [];
  tiles.forEach((t, ti) => {
    if (!t || !Array.isArray(t.sockets) || t.sockets.length !== 4) throw new Error(`wfc: tile ${ti} needs 4 sockets`);
    const seen = new Set();
    const mine = [];
    for (const r of t.rotate === false ? [0] : [0, 1, 2, 3]) {
      const sig = [0, 1, 2, 3].map((d) => sid(t.sockets[(d - r + 4) & 3]));
      const key = sig.join(',');
      if (seen.has(key)) continue;
      seen.add(key);
      mine.push({ tile: ti, id: t.id, rot: r, sig, connector: !!t.connector });
    }
    for (const o of mine) { o.weight = (t.weight ?? 1) / mine.length; o.index = options.length; options.push(o); }
  });
  const S = sockets.length;
  const words = Math.max(1, Math.ceil(options.length / 32));
  const masks = new Int32Array(4 * S * words); // [(d * S + s) * words + w] = options with socket s on side d
  for (const o of options) for (let d = 0; d < 4; d++) masks[(d * S + o.sig[d]) * words + (o.index >> 5)] |= 1 << (o.index & 31);
  const bySig = new Map(); // "tile:sig" lookups for fills
  for (const o of options) bySig.set(o.id + ':' + o.sig.join(','), o.index);
  return { tiles, options, sockets, sid, S, words, masks, bySig };
}

/**
 * Create an endless world.
 * opts: {
 *   seed, tileset (makeTileset), size = 8,
 *   channels: [{ socket, kind: 'pairs' | 'tree', spacing = 3 (chunks between stripes, pairs), tilt = 0.75 (rad),
 *                warp = 1.2, warpPeriod = 4.5, extra = 0.18 (tree), noise = 2, turnCost = 0.9 }]  (list 'pairs' first),
 *   edgeSocket: socket on chunk borders where no channel crosses (e.g. 'grass'),
 *   freeSockets: sockets allowed on interior sides that no channel uses (e.g. ['grass', 'lane']),
 *   weight(wx, wz, option) -> multiplier (biome fields; 0 bans, except connector tiles),
 *   affinity: { tileId: { neighbourTileId: multiplier } } soft clumping between collapsed orthogonal neighbours,
 *   validate(chunk) -> bool (extra rules; false = next attempt),
 *   fillTile: tile id with edgeSocket on all sides (guaranteed fill),
 *   maxBacktracks = 48, maxAttempts = 10, strictAttempts = 3, cacheSize = 2048,
 *   _fault = 0 (test hook: probability that a successful pick is treated as a contradiction)
 * }
 */
export function createWorld(opts) {
  const ts = opts.tileset;
  const N = opts.size ?? 8;
  const NN = N * N;
  const seed = (Number(opts.seed) || 0) | 0;
  const { options, S, words: WD, masks } = ts;
  const NO = options.length;
  const maxBacktracks = opts.maxBacktracks ?? 48;
  const maxAttempts = opts.maxAttempts ?? 10;
  const strictAttempts = opts.strictAttempts ?? 3;
  const cacheSize = opts.cacheSize ?? 2048;
  const fault = opts._fault ?? 0;
  const edge = ts.sid(opts.edgeSocket);
  const free = (opts.freeSockets ?? [opts.edgeSocket]).map(ts.sid);
  const channels = (opts.channels ?? []).map((c, ci) => ({
    kind: c.kind, socket: ts.sid(c.socket), salt: 1009 * (ci + 1),
    spacing: c.spacing ?? 3, tilt: c.tilt ?? 0.75, warp: c.warp ?? 1.2, warpPeriod: c.warpPeriod ?? 4.5,
    extra: c.extra ?? 0.18, noise: c.noise ?? 2, turnCost: c.turnCost ?? 0.9,
  }));
  const CH = channels.length;
  const fillOpt = ts.bySig.get(opts.fillTile + ':' + [edge, edge, edge, edge].join(','));
  if (fillOpt === undefined) throw new Error('wfc: fillTile must have edgeSocket on all four sides');
  const stats = { chunks: 0, attempts: 0, backtracks: 0, restarts: 0, planFails: 0, validateFails: 0, strictChunks: 0, fallbackChunks: 0, evicted: 0 };

  // ------------------------------------------------------------------ stateless border fields
  const u01 = (x, z, s) => hash2(x, z, seed + s) / 4294967296;
  function vnoise(x, z, period, s) {
    const gx = x / period, gz = z / period, x0 = Math.floor(gx), z0 = Math.floor(gz);
    let fx = gx - x0, fz = gz - z0;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    const a = u01(x0, z0, s), b = u01(x0 + 1, z0, s), c = u01(x0, z0 + 1, s), d = u01(x0 + 1, z0 + 1, s);
    const top = a + (b - a) * fx;
    return top + (c + (d - c) * fx - top) * fz;
  }
  for (const c of channels) {
    if (c.kind !== 'pairs') continue;
    const phi = (u01(11, 23, c.salt) - 0.5) * 2 * c.tilt;
    c.na = Math.sin(phi); c.nb = Math.cos(phi);
  }
  /** Corner label of a 'pairs' channel: warped stripes, so rivers meander across many chunks. */
  function label(c, kx, kz) {
    const w = (vnoise(kx, kz, c.warpPeriod, c.salt + 1) - 0.5) * 2 + (vnoise(kx, kz, c.warpPeriod * 0.5, c.salt + 2) - 0.5) * 0.8;
    return Math.floor(((kx - 0.5) * c.na + (kz - 0.5) * c.nb + c.warp * w) / c.spacing) & 1;
  }
  const treeChoice = (c, cx, cz) => hash2(cx, cz, seed + c.salt + 3) & 1; // 0 = owns its north edge, 1 = east edge
  // H(kx,kz) = north border of chunk (kx,kz); V(kx,kz) = west border of chunk (kx,kz)
  function hasH(c, kx, kz) {
    if (c.kind === 'pairs') return label(c, kx, kz) !== label(c, kx + 1, kz);
    return treeChoice(c, kx, kz) === 0 || u01(kx, kz, c.salt + 4) < c.extra;
  }
  function hasV(c, kx, kz) {
    if (c.kind === 'pairs') return label(c, kx, kz) !== label(c, kx, kz + 1);
    return treeChoice(c, kx - 1, kz) === 1 || u01(kx - 1, kz, c.salt + 5) < c.extra;
  }
  /** Cell offset (1..N-2) of channel ci on a border; later channels keep 2 cells away from earlier ones. */
  function pos(ci, horizontal, kx, kz) {
    let p = 1 + (hash2(kx, kz, seed + channels[ci].salt + (horizontal ? 6 : 7)) % (N - 2));
    for (let k = 0; k < ci; k++) {
      const c = channels[k];
      if (!(horizontal ? hasH(c, kx, kz) : hasV(c, kx, kz))) continue;
      const q = pos(k, horizontal, kx, kz);
      if (Math.abs(p - q) < 2) p = q + 2 <= N - 2 ? q + 2 : q - 2;
    }
    return p;
  }
  /** Border crossings of chunk (cx, cz): per channel, [{ cell, side }] in order n, e, s, w. */
  function crossings(cx, cz) {
    return channels.map((c, ci) => {
      const out = [];
      if (hasH(c, cx, cz)) out.push({ cell: pos(ci, true, cx, cz), side: 0 });
      if (hasV(c, cx + 1, cz)) out.push({ cell: pos(ci, false, cx + 1, cz) * N + N - 1, side: 1 });
      if (hasH(c, cx, cz + 1)) out.push({ cell: (N - 1) * N + pos(ci, true, cx, cz + 1), side: 2 });
      if (hasV(c, cx, cz)) out.push({ cell: pos(ci, false, cx, cz) * N, side: 3 });
      return out;
    });
  }

  // ------------------------------------------------------------------ planner
  const chMask = Array.from({ length: CH }, () => new Uint8Array(NN)); // routed sides per channel per cell
  const S4 = NN * 4;
  const dist = new Float64Array(S4);
  const prev = new Int32Array(S4);
  const done = new Uint8Array(S4);
  const cost = new Float64Array(NN);
  const perim = (cell, side) => { const x = cell % N, z = (cell / N) | 0; return side === 0 ? x : side === 1 ? N + z : side === 2 ? 3 * N - 1 - x : 4 * N - 1 - z; };

  /**
   * Shortest path over (cell, travel direction) states. start = { cell, dir }. isTarget(cell) ends the search.
   * canEnter(from, d, to) / canLeave(cell, dIn, dOut) filter moves. Returns the list of [cell, dirIn] or null.
   */
  function route(start, isTarget, canEnter, canLeave, turnCost) {
    dist.fill(Infinity); done.fill(0); prev.fill(-1);
    const s0 = start.cell * 4 + start.dir;
    dist[s0] = 0;
    for (;;) {
      let best = -1, bd = Infinity;
      for (let s = 0; s < S4; s++) if (!done[s] && dist[s] < bd) { bd = dist[s]; best = s; }
      if (best < 0) return null;
      done[best] = 1;
      const c = best >> 2, d = best & 3;
      if (best !== s0 && isTarget(c)) {
        const path = [];
        for (let s = best; s >= 0; s = prev[s]) path.push([s >> 2, s & 3]);
        return path.reverse();
      }
      for (let d2 = 0; d2 < 4; d2++) {
        if (d2 === opp(d) || !canLeave(c, d, d2)) continue;
        const x = (c % N) + DX[d2], z = ((c / N) | 0) + DZ[d2];
        if (x < 0 || z < 0 || x >= N || z >= N) continue;
        const n = z * N + x;
        if (!canEnter(c, d2, n)) continue;
        const nd = bd + cost[n] + (d2 !== d ? turnCost : 0);
        const s = n * 4 + d2;
        if (nd < dist[s]) { dist[s] = nd; prev[s] = best; }
      }
    }
  }

  function plan(cx, cz, X, attempt, rng) {
    for (const m of chMask) m.fill(0);
    const crossCell = new Int8Array(NN).fill(-1); // channel that crosses the border at this cell
    X.forEach((list, ci) => { for (const k of list) crossCell[k.cell] = ci; });
    const other = new Uint8Array(NN); // sides used by channels routed so far
    for (let ci = 0; ci < CH; ci++) {
      const c = channels[ci], m = chMask[ci], list = X[ci].slice().sort((a, b) => perim(a.cell, a.side) - perim(b.cell, b.side));
      for (let i = 0; i < NN; i++) cost[i] = 1 + c.noise * u01(cx * N + (i % N), cz * N + ((i / N) | 0), c.salt + 31 * attempt + 8);
      if (c.kind === 'pairs') {
        if (list.length & 1) return false; // cannot happen with corner labels; kept as a guard
        const k0 = list.length === 4 && attempt & 1 ? 1 : 0; // alternate pairing on odd attempts
        for (let k = 0; k < list.length; k += 2) {
          const a = list[(k + k0) % list.length], b = list[(k + k0 + 1) % list.length];
          const blocked = (n) => (other[n] || m[n] || (crossCell[n] >= 0 && n !== b.cell)) ? 1 : 0;
          if (other[a.cell]) return false;
          const p = route({ cell: a.cell, dir: opp(a.side) }, (n) => n === b.cell, (_, __, n) => !blocked(n), () => true, c.turnCost);
          if (!p) return false;
          m[a.cell] |= bit(a.side);
          for (let j = 1; j < p.length; j++) { const [n, d] = p[j]; m[p[j - 1][0]] |= bit(d); m[n] |= bit(opp(d)); }
          m[b.cell] |= bit(b.side);
        }
      } else {
        if (!list.length) continue;
        const inSet = new Uint8Array(NN);
        const straightAcross = (n, d) => other[n] === (bit((d + 1) & 3) | bit((d + 3) & 3)); // a bridge
        const canEnter = (_, d, n) => (!other[n] || (straightAcross(n, d) && !inSet[n])) && (crossCell[n] < 0 || crossCell[n] === ci);
        const canLeave = (cell, dIn, dOut) => !other[cell] || dIn === dOut; // keep straight over a bridge
        const join = (start, isTarget) => {
          const p = route(start, isTarget, canEnter, canLeave, c.turnCost);
          if (!p) return false;
          for (let j = 1; j < p.length; j++) { const [n, d] = p[j]; m[p[j - 1][0]] |= bit(d); m[n] |= bit(opp(d)); inSet[p[j - 1][0]] = 1; inSet[n] = 1; }
          return true;
        };
        const first = list[0];
        if (other[first.cell]) return false;
        m[first.cell] |= bit(first.side); inSet[first.cell] = 1;
        if (list.length === 1) { // a dead end: lead the road to an interior cell
          const cand = [];
          for (let i = 0; i < NN; i++) { const x = i % N, z = (i / N) | 0; if (x > 0 && z > 0 && x < N - 1 && z < N - 1 && !other[i] && i !== first.cell) cand.push(i); }
          if (!cand.length) return false;
          const t = cand[(rng() * cand.length) | 0];
          if (!join({ cell: first.cell, dir: opp(first.side) }, (n) => n === t)) return false;
        }
        for (let k = 1; k < list.length; k++) {
          const a = list[k];
          if (other[a.cell]) return false;
          m[a.cell] |= bit(a.side);
          if (inSet[a.cell]) continue;
          inSet[a.cell] = 1;
          // join the existing network at a cell that is not a bridge
          if (!join({ cell: a.cell, dir: opp(a.side) }, (n) => inSet[n] && !other[n] && n !== a.cell)) return false;
        }
      }
      for (let i = 0; i < NN; i++) other[i] |= m[i];
    }
    return true;
  }

  // ------------------------------------------------------------------ WFC core
  const dom = new Int32Array(NN * WD);
  const res = new Int16Array(NN);
  const W = new Float64Array(NN * NO);
  const WL = new Float64Array(NN * NO);
  const ent = new Float64Array(NN);
  const entOk = new Uint8Array(NN);
  const st = new Int32Array((NN + 1) * NN * WD);
  const stRes = new Int16Array((NN + 1) * NN);
  const stCell = new Int16Array(NN + 1);
  const stOpt = new Int16Array(NN + 1);
  const queue = new Int16Array(NN * 8);
  const inQ = new Uint8Array(NN);
  const req = new Int8Array(NN * 4); // required socket per side, -1 = free
  const tmp = new Int32Array(WD);
  let qh = 0, qt = 0;
  const has = (i, o) => (dom[i * WD + (o >> 5)] >>> (o & 31)) & 1;
  const count = (i) => { let n = 0; for (let w = 0; w < WD; w++) n += popcnt32(dom[i * WD + w]); return n; };
  const enqueue = (i) => { if (!inQ[i]) { inQ[i] = 1; queue[qt++ % queue.length] = i; } };
  const setSingle = (i, o) => { for (let w = 0; w < WD; w++) dom[i * WD + w] = 0; dom[i * WD + (o >> 5)] = 1 << (o & 31); entOk[i] = 0; };
  function single(i) { for (let w = 0; w < WD; w++) { const v = dom[i * WD + w]; if (v) return w * 32 + 31 - Math.clz32(v & -v); } return -1; }

  function propagate() {
    while (qh < qt) {
      const i = queue[qh++ % queue.length];
      inQ[i] = 0;
      const x = i % N, z = (i / N) | 0;
      for (let d = 0; d < 4; d++) {
        const x2 = x + DX[d], z2 = z + DZ[d];
        if (x2 < 0 || z2 < 0 || x2 >= N || z2 >= N) continue;
        const j = z2 * N + x2, od = opp(d);
        tmp.fill(0);
        for (let s = 0; s < S; s++) {
          let any = 0;
          for (let w = 0; w < WD; w++) any |= dom[i * WD + w] & masks[(d * S + s) * WD + w];
          if (any) for (let w = 0; w < WD; w++) tmp[w] |= masks[(od * S + s) * WD + w];
        }
        let changed = 0, left = 0;
        for (let w = 0; w < WD; w++) {
          const v = dom[j * WD + w] & tmp[w];
          if (v !== dom[j * WD + w]) { dom[j * WD + w] = v; changed = 1; }
          left |= v;
        }
        if (changed) {
          entOk[j] = 0;
          if (!left) { qh = qt = 0; inQ.fill(0); return false; }
          enqueue(j);
        }
      }
    }
    qh = qt = 0;
    return true;
  }

  function entropy(i, rng) {
    let sum = 0, sl = 0;
    for (let o = 0; o < NO; o++) if (has(i, o)) { sum += W[i * NO + o]; sl += WL[i * NO + o]; }
    return Math.log(sum) - sl / sum + rng() * 1e-4;
  }

  function pick(i, rng, strict) {
    const x = i % N, z = (i / N) | 0;
    const pw = [];
    let sum = 0;
    for (let o = 0; o < NO; o++) {
      let w = has(i, o) ? W[i * NO + o] : 0;
      if (w > 0 && opts.affinity && !strict) {
        const row = opts.affinity[options[o].id];
        if (row) for (let d = 0; d < 4; d++) {
          const x2 = x + DX[d], z2 = z + DZ[d];
          if (x2 < 0 || z2 < 0 || x2 >= N || z2 >= N || res[z2 * N + x2] < 0) continue;
          w *= row[options[res[z2 * N + x2]].id] ?? 1;
        }
      }
      pw.push(w); sum += w;
    }
    if (!(sum > 0)) { sum = 0; for (let o = 0; o < NO; o++) { pw[o] = has(i, o) ? 1 : 0; sum += pw[o]; } }
    let r = rng() * sum, last = -1;
    for (let o = 0; o < NO; o++) { if (pw[o] <= 0) continue; last = o; r -= pw[o]; if (r < 0) return o; }
    return last;
  }

  function computeRequired() {
    req.fill(-1);
    for (let i = 0; i < NN; i++) {
      const x = i % N, z = (i / N) | 0;
      for (let d = 0; d < 4; d++) {
        for (let ci = 0; ci < CH; ci++) if (chMask[ci][i] & bit(d)) req[i * 4 + d] = channels[ci].socket;
        const border = (d === 0 && z === 0) || (d === 1 && x === N - 1) || (d === 2 && z === N - 1) || (d === 3 && x === 0);
        if (req[i * 4 + d] < 0 && border) req[i * 4 + d] = edge;
      }
    }
  }
  const sideOk = (i, d, s) => { const q = req[i * 4 + d]; return q >= 0 ? s === q : free.includes(s); };

  function computeWeights(cx, cz, strict) {
    for (let i = 0; i < NN; i++) {
      const wx = cx * N + (i % N), wz = cz * N + ((i / N) | 0);
      for (let o = 0; o < NO; o++) {
        const op = options[o];
        let w = op.weight;
        if (!strict && opts.weight) w *= Math.max(0, opts.weight(wx, wz, op) ?? 1);
        if (!(w > 0) && op.connector) w = op.weight * 1e-3; // connectors are never banned: the chunk stays solvable
        W[i * NO + o] = w;
        WL[i * NO + o] = w > 0 ? w * Math.log(w) : 0;
      }
    }
  }

  function solve(rng, strict) {
    qh = qt = 0; inQ.fill(0);
    for (let i = 0; i < NN; i++) {
      let any = 0;
      for (let w = 0; w < WD; w++) dom[i * WD + w] = 0;
      for (let o = 0; o < NO; o++) {
        const sg = options[o].sig;
        if (W[i * NO + o] > 0 && sideOk(i, 0, sg[0]) && sideOk(i, 1, sg[1]) && sideOk(i, 2, sg[2]) && sideOk(i, 3, sg[3])) { dom[i * WD + (o >> 5)] |= 1 << (o & 31); any = 1; }
      }
      if (!any) return false; // a routed mask with no tile: needs a new plan
      res[i] = -1; entOk[i] = 0;
      enqueue(i);
    }
    if (!propagate()) return false;
    let depth = 0, backtracks = 0;
    for (;;) {
      let best = -1, bestE = Infinity;
      for (let i = 0; i < NN; i++) {
        if (res[i] >= 0) continue;
        if (count(i) === 1) { res[i] = single(i); continue; }
        if (!entOk[i]) { ent[i] = entropy(i, rng); entOk[i] = 1; }
        if (ent[i] < bestE) { bestE = ent[i]; best = i; }
      }
      if (best < 0) return true;
      st.set(dom, depth * NN * WD); stRes.set(res, depth * NN);
      const o = pick(best, rng, strict);
      stCell[depth] = best; stOpt[depth] = o; depth++;
      setSingle(best, o); res[best] = o; enqueue(best);
      let ok = propagate();
      if (fault && ok && rng() < fault) ok = false;
      while (!ok) { // undo the newest decision, ban it, continue from there
        stats.backtracks++;
        if (++backtracks > maxBacktracks || depth === 0) return false;
        depth--;
        dom.set(st.subarray(depth * NN * WD, (depth + 1) * NN * WD)); res.set(stRes.subarray(depth * NN, (depth + 1) * NN));
        entOk.fill(0);
        const c = stCell[depth], b = stOpt[depth];
        dom[c * WD + (b >> 5)] &= ~(1 << (b & 31));
        let left = 0; for (let w = 0; w < WD; w++) left |= dom[c * WD + w];
        if (!left) { ok = false; continue; }
        enqueue(c); ok = propagate();
      }
    }
  }

  /** Last resort, always seam-valid: exact tiles for the routed masks, else terminate each crossing in place. */
  function guaranteedFill(X, planned) {
    res.fill(fillOpt);
    const exact = (i) => {
      const sig = [0, 1, 2, 3].map((d) => (req[i * 4 + d] >= 0 ? req[i * 4 + d] : edge)).join(',');
      for (const o of options) if (o.sig.join(',') === sig) return o.index;
      return -1;
    };
    if (planned) {
      computeRequired();
      let all = true;
      const tmpRes = new Int16Array(NN);
      for (let i = 0; i < NN; i++) { const o = exact(i); if (o < 0) { all = false; break; } tmpRes[i] = o; }
      if (all) { res.set(tmpRes); return; }
    }
    req.fill(-1);
    X.forEach((list, ci) => { for (const k of list) req[k.cell * 4 + k.side] = channels[ci].socket; });
    for (const list of X) for (const k of list) { const o = exact(k.cell); if (o >= 0) res[k.cell] = o; }
  }

  // ------------------------------------------------------------------ chunks
  function makeChunk(cx, cz, X, attempts, fallback) {
    const opt = Int16Array.from(res);
    const ch = {
      cx, cz, size: N, opt, attempts, fallback, crossings: X,
      tile(x, z) { const o = options[opt[z * N + x]]; return { id: o.id, rot: o.rot }; },
      socket(x, z, d) { return ts.sockets[options[opt[z * N + x]].sig[d]]; },
    };
    return ch;
  }

  function generate(cx, cz) {
    const X = crossings(cx, cz);
    let ok = false, attempt = 0, planned = false;
    for (; attempt < maxAttempts && !ok; attempt++) {
      stats.attempts++;
      const rng = mulberry32(hash2(cx, cz, (seed * 31 + attempt * 7919 + 17) | 0));
      const strict = attempt >= maxAttempts - strictAttempts;
      if (!plan(cx, cz, X, attempt, rng)) { stats.planFails++; continue; }
      planned = true;
      computeRequired();
      computeWeights(cx, cz, strict);
      if (!solve(rng, strict)) { stats.restarts++; continue; }
      const ch = makeChunk(cx, cz, X, attempt + 1, false);
      if (opts.validate && !opts.validate(ch)) { stats.validateFails++; continue; }
      ok = true;
      if (strict) stats.strictChunks++;
      stats.chunks++;
      return ch;
    }
    guaranteedFill(X, planned);
    stats.fallbackChunks++; stats.chunks++;
    return makeChunk(cx, cz, X, attempt, true);
  }

  const cache = new Map();
  const keyOf = (cx, cz) => cx + ',' + cz;
  /** The chunk at (cx, cz), generated on demand. Least recently used chunks are evicted past cacheSize. */
  function chunkAt(cx, cz) {
    const k = keyOf(cx, cz);
    let ch = cache.get(k);
    if (ch) { cache.delete(k); cache.set(k, ch); return ch; } // refresh: true LRU
    ch = generate(cx, cz);
    cache.set(k, ch);
    if (cache.size > cacheSize) { cache.delete(cache.keys().next().value); stats.evicted++; }
    return ch;
  }
  const cdiv = (v) => Math.floor(v / N);
  return {
    seed, size: N, stats, crossings, chunkAt,
    /** Tile at world cell (wx, wz): { id, rot }. */
    tileAt(wx, wz) { const ch = chunkAt(cdiv(wx), cdiv(wz)); return ch.tile(wx - ch.cx * N, wz - ch.cz * N); },
    /** Socket name on side d of world cell (wx, wz). */
    socketAt(wx, wz, d) { const ch = chunkAt(cdiv(wx), cdiv(wz)); return ch.socket(wx - ch.cx * N, wz - ch.cz * N, d); },
    get cached() { return cache.size; },
  };
}

/** Seam check between chunk (cx, cz) and its east and south neighbours: list of mismatching sides (empty = valid). */
export function checkSeams(world, cx, cz) {
  const N = world.size, bad = [];
  for (let k = 0; k < N; k++) {
    const e1 = world.socketAt(cx * N + N - 1, cz * N + k, 1), e2 = world.socketAt(cx * N + N, cz * N + k, 3);
    if (e1 !== e2) bad.push({ side: 'east', k, a: e1, b: e2 });
    const s1 = world.socketAt(cx * N + k, cz * N + N - 1, 2), s2 = world.socketAt(cx * N + k, cz * N + N, 0);
    if (s1 !== s2) bad.push({ side: 'south', k, a: s1, b: s2 });
  }
  return bad;
}
