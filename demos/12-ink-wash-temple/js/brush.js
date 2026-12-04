// Brush strokes drawn in Canvas 2D for the 2D cards (bamboo, shrubs, grass).
// Encoding: the red channel is ink density (0 = paper, 1 = black ink), alpha is coverage. Strokes drawn later sit on
// top (source-over), which is how a painter lays darker ink over a lighter wash.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
export const ink = (d, a = 1) => {
  const v = Math.round(clamp01(d) * 255);
  return `rgba(${v},${v},${v},${clamp01(a)})`;
};

/** Resample a polyline [[x,y],...] every `step` px; each sample has its normal and t in [0,1]. */
function resample(pts, step) {
  const seg = [];
  let L = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(l);
    L += l;
  }
  const n = Math.max(2, Math.ceil(L / step));
  const out = [];
  let si = 0, acc = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * L;
    while (si < seg.length - 1 && acc + seg[si] < s) { acc += seg[si]; si++; }
    const l = seg[si] || 1;
    const f = Math.min(1, (s - acc) / l);
    const a = pts[si], b = pts[si + 1];
    const tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l;
    out.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, nx: -ty, ny: tx, t: k / n, s });
  }
  return out;
}

/** Points on a quadratic Bezier. */
export function quad(p0, c, p1, n = 12) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
  return out;
}

/** A filled stroke whose width follows wf(t): leaves, blades, twigs, node marks. */
export function taper(ctx, pts, wf, style) {
  const P = resample(pts, 1.5);
  ctx.beginPath();
  P.forEach((p, i) => {
    const h = wf(p.t) / 2;
    if (i === 0) ctx.moveTo(p.x + p.nx * h, p.y + p.ny * h);
    else ctx.lineTo(p.x + p.nx * h, p.y + p.ny * h);
  });
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i], h = wf(p.t) / 2;
    ctx.lineTo(p.x - p.nx * h, p.y - p.ny * h);
  }
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

/**
 * A stroke made of separate bristles: each bristle carries its own ink load that runs out toward the end, and leaves
 * gaps where the brush is dry ("flying white"). dry 0 = wet even stroke, 1 = very dry.
 */
export function bristle(ctx, pts, wf, dens, dry, r, n = 7) {
  const P = resample(pts, 2);
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (let k = 0; k < n; k++) {
    const off = (((k + 0.5) / n) * 2 - 1) * (0.8 + 0.3 * r());
    const load = 0.7 + 0.3 * r();
    const fade = dry * (0.3 + 0.7 * r());
    const gf = 0.015 + 0.04 * r(), gp = r() * 100;
    const CH = 4;
    for (let i = 0; i < P.length - 1; i += CH) {
      const j = Math.min(P.length - 1, i + CH);
      const t = P[i].t;
      const g = Math.sin(P[i].s * gf + gp) * 0.5 + 0.5;
      if (g < dry * (0.25 + t) * 0.7) continue;
      const a = load * (1 - fade * t * t);
      ctx.strokeStyle = ink(dens, a);
      ctx.lineWidth = Math.max(0.8, (wf(t) / n) * 1.9);
      ctx.beginPath();
      for (let m = i; m <= j; m++) {
        const p = P[m], h = (wf(p.t) / 2) * off;
        if (m === i) ctx.moveTo(p.x + p.nx * h, p.y + p.ny * h);
        else ctx.lineTo(p.x + p.nx * h, p.y + p.ny * h);
      }
      ctx.stroke();
    }
  }
}

/** One bamboo leaf: a single press-drag-lift stroke, widest near the base, sharp tip. */
function leaf(ctx, x, y, ang, len, wid, dens, r, W) {
  const dx = Math.cos(ang), dy = Math.sin(ang);
  const tipX = x + dx * len, tipY = y + dy * len;
  if (tipX < 6 || tipX > W - 6 || tipY < 6) return;
  const bend = (r() - 0.5) * 0.5;
  const pts = [];
  for (let k = 0; k <= 10; k++) {
    const t = k / 10;
    pts.push([x + dx * len * t - dy * bend * len * t * t, y + dy * len * t + dx * bend * len * t * t]);
  }
  const wf = (t) => wid * (t < 0.22 ? Math.pow(t / 0.22, 0.6) : Math.pow(1 - (t - 0.22) / 0.78, 1.15)) + 0.5;
  taper(ctx, pts, wf, ink(dens, 0.9 + 0.1 * r()));
  if (r() < 0.35) { // a dry streak inside the leaf lets the paper through
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = `rgba(0,0,0,${0.35 + 0.3 * r()})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const o = (r() - 0.5) * wid * 0.4;
    for (let k = 3; k <= 8; k++) {
      const p = pts[k];
      if (k === 3) ctx.moveTo(p[0] - dy * o, p[1] + dx * o); else ctx.lineTo(p[0] - dy * o, p[1] + dx * o);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function leafCluster(ctx, x, y, side, dens, r, W, PPM) {
  const k = 3 + Math.floor(r() * 3);
  const up = r() < 0.22;
  const base = up ? -0.5 + r() * 0.5 : 0.2 + r() * 1.0; // canvas angle, positive = downward
  for (let i = 0; i < k; i++) {
    let a = base + (i / Math.max(1, k - 1) - 0.5) * (0.6 + r() * 0.4);
    if (side < 0) a = Math.PI - a;
    const len = (0.28 + r() * 0.28) * PPM, wid = 7 + r() * 7;
    if (r() < 0.15) leaf(ctx, x + (r() - 0.5) * 6, y + (r() - 0.5) * 6, a + (r() - 0.5) * 0.5, len * 0.9, wid * 0.8, dens * 0.35, r, W);
    leaf(ctx, x, y, a, len, wid, dens * (0.7 + 0.4 * r()), r, W);
  }
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** A bamboo card: 2-4 culms with nodes, branches and hanging leaf clusters. Card size 3.2 x 9.6 m (160 px/m). */
export function drawBamboo(seed) {
  const W = 512, H = 1536, PPM = 160;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const nC = 2 + Math.floor(r() * 2.5);
  const culms = [];
  for (let i = 0; i < nC; i++) {
    const back = r() < 0.4;
    culms.push({
      bend: (r() < 0.5 ? -1 : 1) * (70 + r() * 110), s: (r() - 0.5) * 22, lean: (r() - 0.5) * 0.1,
      h: (6.2 + r() * 2.6) * PPM, w0: 13 + r() * 6, back,
      dens: back ? 0.4 + 0.12 * r() : 0.8 + 0.12 * r(),
    });
  }
  for (const cu of culms) cu.x0 = cu.bend > 0 ? 110 + r() * 140 : 260 + r() * 140; // room to bend into
  culms.sort((a, b) => Number(b.back) - Number(a.back));
  for (const cu of culms) {
    // a culm bends more towards its tip (it is not a ruler line), with a slight S on some
    const at = (hh) => [cu.x0 + Math.sin(cu.lean) * hh + cu.bend * (hh / cu.h) ** 2 + cu.s * Math.sin((hh / cu.h) * Math.PI * 2), H - 4 - hh];
    const width = (hh) => cu.w0 * (1 - 0.55 * (hh / cu.h));
    let hh = 0, sp = (0.3 + r() * 0.08) * PPM, side = r() < 0.5 ? -1 : 1;
    while (hh < cu.h - 8) {
      const hb = Math.min(cu.h, hh + sp);
      // each internode is its own stroke: slightly bowed, pressed harder at both ends ("bone" ends), its own ink
      const a0 = at(hh), a1 = at(hb - 3 - r() * 2);
      const jx = (r() - 0.5) * 2.5, bow = (r() - 0.5) * 5;
      const mid = [(a0[0] + a1[0]) / 2 + bow + jx, (a0[1] + a1[1]) / 2];
      const wa = width(hh), wb = width(hb), dn = cu.dens * (0.88 + 0.22 * r());
      bristle(ctx, quad([a0[0] + jx, a0[1]], mid, [a1[0] + jx * 0.5, a1[1]], 8),
        (t) => (wa + (wb - wa) * t) * (1 + 0.3 * (1 - Math.sin(t * Math.PI))), Math.min(1, dn), 0.38, r, 6);
      if (hb < cu.h - 4) {
        const p = at(hb), w = wb * (1.05 + r() * 0.35), tilt = (r() - 0.5) * 5;
        taper(ctx, [[p[0] - w, p[1] + 1 + tilt], [p[0] + (r() - 0.5) * 3, p[1] - 1.5 - r() * 2], [p[0] + w, p[1] + 1 - tilt]],
          (t) => 0.6 + (2 + r() * 1.6) * Math.sin(Math.PI * t), ink(Math.min(1, cu.dens * 1.12), 0.95));
        // branches with leaf clusters in the upper part
        if (hb > cu.h * 0.34 && r() < 0.85) {
          side = -side;
          const ang = -Math.PI / 2 + side * (0.55 + r() * 0.45);
          const len = (0.35 + r() * 0.7) * PPM * (1 - 0.35 * (hb / cu.h));
          const e = [p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len];
          const m = [p[0] + Math.cos(ang) * len * 0.5 + side * (6 + r() * 10), p[1] + Math.sin(ang) * len * 0.5 + 6];
          if (e[0] > 12 && e[0] < W - 12) {
            taper(ctx, quad(p, m, e, 10), (t) => (2.4 + r() * 1.6) * (1 - 0.7 * t), ink(cu.dens * (0.85 + 0.2 * r()), 0.95));
            leafCluster(ctx, e[0], e[1], side, cu.dens, r, W, PPM);
            if (r() < 0.6) leafCluster(ctx, m[0], m[1], side, cu.dens * 0.95, r, W, PPM);
          }
        }
      }
      hh = hb;
      sp *= 1.05;
    }
    const top = at(cu.h);
    leafCluster(ctx, top[0], top[1], -1, cu.dens, r, W, PPM);
    leafCluster(ctx, top[0], top[1], 1, cu.dens, r, W, PPM);
    strays(ctx, r, () => at(r() * cu.h), 14, W);
  }
  return c;
}

/** Stray marks a hand leaves: spatter dots, a few short flicks, a pale dry dab. */
export function strays(ctx, r, where, n, W) {
  for (let i = 0; i < n; i++) {
    const [x0, y0] = where();
    const x = x0 + (r() - 0.5) * 60, y = y0 + (r() - 0.5) * 60;
    if (x < 4 || x > W - 4 || y < 4) continue;
    const k = r();
    if (k < 0.6) {
      ctx.fillStyle = ink(0.75 + 0.25 * r(), 0.85);
      ctx.beginPath();
      ctx.arc(x, y, 0.8 + r() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (k < 0.85) {
      const a = r() * Math.PI * 2, l = 6 + r() * 16;
      taper(ctx, quad([x, y], [x + Math.cos(a + 0.4) * l * 0.5, y + Math.sin(a + 0.4) * l * 0.5], [x + Math.cos(a) * l, y + Math.sin(a) * l], 6),
        (t) => (1.6 + r() * 1.5) * (1 - t) + 0.3, ink(0.6 + 0.35 * r(), 0.8));
    } else {
      ctx.fillStyle = ink(0.35 + 0.2 * r(), 0.25);
      ctx.beginPath();
      ctx.ellipse(x, y, 4 + r() * 8, 2 + r() * 4, r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Ground marks: a few horizontal dry strokes and spatter, as painters lay at the foot of forms. 3 x 0.75 m. */
export function drawGroundMarks(seed) {
  const W = 1024, H = 256;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const y = 150 + r() * 95, x0 = 60 + r() * 300, x1 = x0 + 250 + r() * 500;
    const pts = quad([x0, y], [(x0 + x1) / 2, y + (r() - 0.5) * 30], [Math.min(W - 10, x1), y + (r() - 0.5) * 20], 14);
    const w = 6 + r() * 14;
    bristle(ctx, pts, (t) => w * (1 - 0.6 * t) * (0.7 + 0.3 * Math.sin(t * Math.PI + 0.5)), 0.35 + r() * 0.3, 0.8, r, 8);
  }
  strays(ctx, r, () => [100 + r() * 820, 160 + r() * 80], 22, W);
  return c;
}


/** A shrub card: overlapping wash dabs under darker dabs and dots, base fading into mist. 4 x 2 m (256 px/m). */
export function drawShrub(seed) {
  const W = 1024, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const cx = 512, by = 470, rx = 300 + r() * 120, ry = 240 + r() * 120;
  const lump = [r() * 6, r() * 6, r() * 6];
  const inside = () => {
    for (;;) {
      const u = r() * 2 - 1, v = r();
      const a = Math.atan2(v, u);
      const rad = 1 + 0.12 * Math.sin(a * 5 + lump[0]) + 0.08 * Math.sin(a * 9 + lump[1]);
      if (u * u + v * v < rad * rad) return [cx + u * rx, by - v * ry, v];
    }
  };
  const dab = (x, y, rad, d, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, ink(d, a));
    g.addColorStop(0.6, ink(d, a * 0.75));
    g.addColorStop(1, ink(d, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 170; i++) { const [x, y] = inside(); dab(x, y, 18 + r() * 40, 0.3 + r() * 0.2, 0.18 + r() * 0.2); }
  for (let i = 0; i < 120; i++) {
    const [x, y, v] = inside();
    if (v < 0.25) continue;
    dab(x, y, 14 + r() * 30, 0.5 + r() * 0.22, 0.22 + r() * 0.25);
  }
  for (let i = 0; i < 26; i++) { // dark dots near the top of the mass
    const [x, y, v] = inside();
    if (v < 0.45) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((r() - 0.5) * 1.2);
    ctx.fillStyle = ink(0.85 + 0.1 * r(), 0.75);
    ctx.beginPath();
    ctx.ellipse(0, 0, 3 + r() * 5, 1.5 + r() * 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  for (let i = 0; i < 18; i++) { // a few splashes around the mass
    const x = cx + (r() * 2 - 1) * rx * 1.15, y = by - r() * ry * 1.1;
    ctx.fillStyle = ink(0.9, 0.8);
    ctx.beginPath();
    ctx.arc(x, y, 1 + r() * 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.save(); // base fades out (mist under the shrub)
  ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createLinearGradient(0, by - ry * 0.35, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return c;
}

/** A grass tuft card: tapered blades fanning from one base. 1.4 x 0.7 m (366 px/m). */
export function drawGrass(seed) {
  const W = 512, H = 256;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const n = 6 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const bx = 256 + (r() - 0.5) * 40, by = 252;
    const ang = -Math.PI / 2 + (r() - 0.5) * 1.9;
    const len = 70 + r() * 150;
    const e = [bx + Math.cos(ang) * len, Math.max(8, by + Math.sin(ang) * len)];
    const bend = (r() - 0.5) * 80 + Math.cos(ang) * 50;
    const m = [bx + Math.cos(ang) * len * 0.5 + bend * 0.4, by + Math.sin(ang) * len * 0.5 - 10];
    const w0 = 3 + r() * 3;
    taper(ctx, quad([bx, by], m, [Math.min(W - 6, Math.max(6, e[0])), e[1]], 14), (t) => w0 * (1 - t) + 0.4,
      ink(0.5 + r() * 0.4, 0.92));
  }
  return c;
}

/**
 * Leaf atlas for 3D bamboo: four leaf strokes side by side, each drawn upright in a 128 x 512 cell (base at the
 * bottom, tip at the top), so a quad with u across and v along the leaf shows one brush leaf.
 */
export function drawLeafAtlas(seed) {
  const W = 512, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let k = 0; k < 4; k++) {
    const cx = 64 + k * 128, len = 470, wid = 52 + r() * 22, bend = (r() - 0.5) * 22;
    const pts = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([cx + bend * t * t, 500 - len * t]); }
    const wf = (t) => wid * (t < 0.2 ? Math.pow(t / 0.2, 0.55) : Math.pow(1 - (t - 0.2) / 0.8, 1.1)) + 2;
    taper(ctx, pts, wf, ink(0.92, 1));
    // pressure: the middle of the stroke carries more ink than its edges; one dry streak lets the paper through
    taper(ctx, pts.slice(1, 10), (t) => wf(t * 0.75 + 0.05) * 0.45, ink(1, 0.5));
    if (r() < 0.6) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = `rgba(0,0,0,${0.4 + 0.3 * r()})`;
      ctx.lineWidth = 3 + r() * 3;
      ctx.beginPath();
      const o = (r() - 0.5) * wid * 0.5;
      for (let i = 4; i <= 10; i++) { const p = pts[i]; if (i === 4) ctx.moveTo(p[0] + o, p[1]); else ctx.lineTo(p[0] + o, p[1]); }
      ctx.stroke();
      ctx.restore();
    }
  }
  return c;
}


/** Pine needle pads for 3D pines: four fans of needle strokes, each in a 256 x 256 cell, darker along the top edge. */
export function drawPineAtlas(seed) {
  const W = 512, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let k = 0; k < 4; k++) {
    const ox = (k % 2) * 256, oy = Math.floor(k / 2) * 256;
    const cx = ox + 128, cy = oy + 150;
    // a soft grey wash under the needles
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 110);
    g.addColorStop(0, ink(0.45, 0.35));
    g.addColorStop(1, ink(0.45, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 115, 60, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 26; i++) { // fans: groups of needles from one point
      const fx = cx + (r() - 0.5) * 180, fy = cy + (r() - 0.5) * 70;
      const n = 6 + Math.floor(r() * 6), base = -Math.PI / 2 + (r() - 0.5) * 0.6;
      const dens = 0.55 + 0.4 * (1 - (fy - oy) / 256);
      for (let j = 0; j < n; j++) {
        const a = base + (j / (n - 1) - 0.5) * 2.4, l = 18 + r() * 22;
        const ex = Math.min(ox + 250, Math.max(ox + 6, fx + Math.cos(a) * l)), ey = Math.min(oy + 250, Math.max(oy + 6, fy + Math.sin(a) * l));
        taper(ctx, [[fx, fy], [ex, ey]], (t) => 2.6 * (1 - t) + 0.5, ink(dens, 0.85));
      }
    }
  }
  return c;
}

/** Blades of grass and reed for 3D tufts: four strokes upright in 128 x 512 cells. */
export function drawBladeAtlas(seed) {
  const W = 512, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let k = 0; k < 4; k++) {
    const cx = 64 + k * 128, bend = (r() - 0.5) * 50, w0 = 16 + r() * 14;
    const pts = quad([cx - bend * 0.2, 508], [cx + bend * 0.3, 260], [cx + bend, 8], 14);
    taper(ctx, pts, (t) => w0 * (1 - t) * (0.8 + 0.2 * Math.sin(t * 3)) + 1.2, ink(0.8 + 0.18 * r(), 0.95));
    if (r() < 0.5) taper(ctx, pts.slice(2, 9), (t) => w0 * 0.25 * (1 - t), ink(1, 0.5));
  }
  return c;
}

/** Wild geese for the sky: three wing poses side by side (up, level, down), each a few quick strokes. 768 x 256. */
export function drawGooseAtlas() {
  const W = 768, H = 256;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const poses = [-0.75, -0.1, 0.45];
  poses.forEach((lift, k) => {
    const cx = 128 + k * 256, cy = 140;
    taper(ctx, quad([cx - 34, cy + 4], [cx, cy - 6], [cx + 40, cy - 2], 10), (t) => 9 * Math.sin(Math.PI * Math.min(1, t * 1.1)) + 1, ink(0.9, 1));
    for (const s of [-1, 1]) {
      const tip = [cx + s * 105, cy - 95 * lift - 10];
      taper(ctx, quad([cx + s * 6, cy - 2], [cx + s * 55, cy - 50 * lift - 22], tip, 12), (t) => 14 * (1 - t) + 1, ink(0.85, 0.95));
    }
    taper(ctx, [[cx + 38, cy - 3], [cx + 52, cy - 8]], () => 3, ink(0.95, 1));
  });
  return c;
}

/** A carp seen from above in the water: a pale wash body, darker spine, fins and tail. 256 x 128, head to the right. */
export function drawCarp(seed) {
  const W = 256, H = 128;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const body = quad([30, 64], [130, 60 + (r() - 0.5) * 10], [228, 64], 16);
  taper(ctx, body, (t) => 46 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.15 + t * 0.85)), 0.8) + 2, ink(0.38, 0.85));
  taper(ctx, body.slice(3, 15), (t) => 10 * Math.sin(Math.PI * t) + 1, ink(0.7, 0.8));
  for (const s of [-1, 1]) taper(ctx, quad([160, 64 + s * 14], [150, 64 + s * 34], [132, 64 + s * 40], 6), (t) => 9 * (1 - t) + 1, ink(0.55, 0.8));
  taper(ctx, quad([34, 64], [14, 64 - 22], [4, 64 - 34], 6), (t) => 10 * (1 - t) + 1, ink(0.6, 0.85));
  taper(ctx, quad([34, 64], [14, 64 + 22], [4, 64 + 34], 6), (t) => 10 * (1 - t) + 1, ink(0.6, 0.85));
  ctx.fillStyle = ink(0.95, 1);
  ctx.beginPath(); ctx.arc(214, 54, 3, 0, Math.PI * 2); ctx.arc(214, 74, 3, 0, Math.PI * 2); ctx.fill();
  return c;
}

/** A soft white mist card: alpha only (painted with tone 0, it lays bare paper over what is behind). */
export function drawMist(seed) {
  const W = 512, H = 256;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let i = 0; i < 40; i++) {
    const x = 60 + r() * 392, y = 90 + r() * 90, rad = 40 + r() * 70;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(0,0,0,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  return c;
}

/** One needle wheel (the pine's foliage unit in ink painting): needles radiating from a dark centre, denser upward. */
function wheel(ctx, cx, cy, R, dens, r) {
  const n = 30 + Math.floor(r() * 16);
  for (let k = 0; k < n; k++) {
    const up = r() < 0.72;
    const a = up ? -Math.PI / 2 + (r() - 0.5) * 3.0 : Math.PI / 2 + (r() - 0.5) * 2.2;
    const l = R * (up ? 0.65 + r() * 0.35 : 0.35 + r() * 0.3);
    const ex = cx + Math.cos(a) * l, ey = cy + Math.sin(a) * l;
    taper(ctx, [[cx + Math.cos(a) * R * 0.08, cy + Math.sin(a) * R * 0.08], [ex, ey]], (t) => Math.max(0.8, R * 0.075 * (1 - t)) + 0.6, ink(dens * (0.85 + 0.2 * r()), 0.95));
  }
  ctx.fillStyle = ink(Math.min(1, dens * 1.1), 0.9);
  ctx.beginPath(); ctx.arc(cx, cy, R * 0.09, 0, Math.PI * 2); ctx.fill();
}

/** Needle-wheel atlas for 3D pines: four wheels, one per 256 x 256 cell, with a faint grey wash behind. */
export function drawWheelAtlas(seed) {
  const W = 512, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let k = 0; k < 4; k++) {
    const cx = (k % 2) * 256 + 128, cy = Math.floor(k / 2) * 256 + 150;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 100);
    g.addColorStop(0, ink(0.4, 0.3)); g.addColorStop(1, ink(0.4, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy - 10, 105, 70, 0, 0, Math.PI * 2); ctx.fill();
    wheel(ctx, cx, cy, 108, 0.85 + 0.1 * r(), r);
  }
  return c;
}

/** A pine for the far layer: a leaning, crooked trunk with scaly bark, near-level limbs, tiers of needle wheels. */
export function drawPineCard(seed) {
  const W = 1024, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const lean = (r() < 0.5 ? -1 : 1) * (120 + r() * 220), top = 200 + r() * 160;
  const trunk = quad([512 - lean * 0.2, 1020], [512 + lean * 0.1 + (r() - 0.5) * 200, 620], [512 + lean, top], 18);
  bristle(ctx, trunk, (t) => 46 * (1 - 0.65 * t) * (1 + 0.15 * Math.sin(t * 17)) + 4, 0.8, 0.55, r, 10);
  for (let i = 0; i < 16; i++) { // bark scales and knots
    const p = trunk[2 + Math.floor(r() * (trunk.length - 4))];
    if (r() < 0.3) { ctx.fillStyle = ink(0.95, 0.9); ctx.beginPath(); ctx.ellipse(p[0] + (r() - 0.5) * 20, p[1], 4 + r() * 5, 3 + r() * 4, 0, 0, Math.PI * 2); ctx.fill(); }
    else taper(ctx, [[p[0] - 14, p[1] + (r() - 0.5) * 6], [p[0] + 14, p[1] + (r() - 0.5) * 6]], (t) => 3 * Math.sin(Math.PI * t) + 0.5, ink(0.95, 0.7));
  }
  const tiers = 4 + Math.floor(r() * 3);
  for (let i = 0; i < tiers; i++) {
    const t = 0.35 + (i / tiers) * 0.62, p = trunk[Math.round(t * (trunk.length - 1))];
    const side = i % 2 ? 1 : -1, len = (140 + r() * 210) * (1.15 - t * 0.6);
    const e = [p[0] + side * len, p[1] - 10 - r() * 40];
    taper(ctx, quad(p, [p[0] + side * len * 0.5, p[1] + 25], e, 10), (u) => 13 * (1 - u) + 2, ink(0.85, 0.95));
    const n = 4 + Math.floor(r() * 4);                       // a flat tier of wheels at the limb's end
    for (let k = 0; k < n; k++) wheel(ctx, e[0] + (r() - 0.5) * len * 0.7, e[1] + (r() - 0.6) * 40, 34 + r() * 18, 0.7 + 0.25 * r(), r);
  }
  const tp = trunk[trunk.length - 1];
  for (let k = 0; k < 6; k++) wheel(ctx, tp[0] + (r() - 0.5) * 160, tp[1] + (r() - 0.6) * 50, 36 + r() * 16, 0.85, r);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createLinearGradient(0, 800, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return c;
}

/**
 * A peach tree for the far grove, with red: here R = black ink and G = red ink (the card shader reads G as red when
 * asked to). A twisting trunk, a few limbs, a dense canopy of blossom dots in layers (pale behind, deep red in front).
 */
export function drawPeachCard(seed) {
  const W = 1024, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  const blk = (d, a) => `rgba(${Math.round(d * 255)},0,0,${a})`, red = (rd, d, a) => `rgba(${Math.round(d * 255)},${Math.round(rd * 255)},0,${a})`;
  const lean = (r() - 0.5) * 220;
  const trunk = [[512, 1015], [512 + lean * 0.5 - 60 + r() * 120, 840], [512 - lean * 0.3 + (r() - 0.5) * 80, 690], [512 + lean, 560]];
  const P = [];
  for (let i = 0; i < trunk.length - 1; i++) P.push(...quad(trunk[i], [(trunk[i][0] + trunk[i + 1][0]) / 2 + (r() - 0.5) * 70, (trunk[i][1] + trunk[i + 1][1]) / 2], trunk[i + 1], 8));
  taper(ctx, P, (t) => 70 * (1 - 0.55 * t) * (1 + 0.2 * Math.sin(t * 21)) + 6, blk(0.85, 1));
  const tips = [];
  for (let i = 0; i < 4; i++) {
    const a = -Math.PI / 2 + (i - 1.5) * 0.55 + (r() - 0.5) * 0.3, l = 220 + r() * 160;
    const s = P[P.length - 1], e = [s[0] + Math.cos(a) * l, s[1] + Math.sin(a) * l * 0.7];
    taper(ctx, quad(s, [(s[0] + e[0]) / 2 + (r() - 0.5) * 80, (s[1] + e[1]) / 2], e, 10), (t) => 22 * (1 - 0.7 * t) + 2, blk(0.85, 1));
    tips.push(e, [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2]);
  }
  for (const layer of [0, 1]) for (const [x, y] of tips) for (let k = 0; k < 160; k++) {
    const u = (r() + r() - 1) * 170, v = (r() + r() - 1) * 110;
    const rd = layer ? 0.75 + 0.25 * r() : 0.35 + 0.2 * r();
    ctx.fillStyle = red(rd, layer && r() < 0.12 ? 0.25 : 0.02, layer ? 0.9 : 0.6);
    ctx.beginPath(); ctx.arc(x + u, y + v, 4 + r() * 9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createLinearGradient(0, 860, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return c;
}

/**
 * Brush-stroke atlas for branches drawn as strokes in 3D: two columns, 256 px across each, 1024 px along (tiles along
 * the length). Column 0 = bark (a drier stroke, paler centre, dark ragged edges, scale ticks); column 1 = branch (a wetter,
 * darker stroke). R = ink density, A = coverage. Every variation along the stroke is periodic so it tiles.
 * This is the round-17 atlas (user, round 19: its hard bristles, flying white and dark / pale load read as a brush on
 * paper, for peach and pine alike; the smoothed and the even versions of rounds 18-19 read as tubes).
 */
export function drawStrokeAtlas(seed) {
  const W = 512, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const img = ctx.createImageData(W, H), d = img.data;
  const r = rng(seed);
  const NB = 16;
  for (let col = 0; col < 2; col++) {
    const bark = col === 0;
    const br = Array.from({ length: NB }, () => ({ f: 1 + Math.floor(r() * (bark ? 2 : 4)), g: bark ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 6), p: r() * 6.28, q: r() * 6.28, dry: r() }));
    const ef = [1 + Math.floor(r() * 3), 3 + Math.floor(r() * 4)], ep = [r() * 6.28, r() * 6.28];
    for (let y = 0; y < H; y++) {
      const v = y / H;
      // ragged edges: the stroke's half-width wanders along its length
      const eL = 0.06 + 0.05 * Math.sin(6.283 * ef[0] * v + ep[0]) + 0.03 * Math.sin(6.283 * ef[1] * v + ep[1]);
      const eR = 0.06 + 0.05 * Math.sin(6.283 * ef[1] * v + ep[0] * 2) + 0.03 * Math.sin(6.283 * ef[0] * 2 * v + ep[1]);
      for (let x = 0; x < 256; x++) {
        const u = x / 255;
        const inside = Math.min((u - eL) / 0.06, (1 - eR - u) / 0.06);
        let a = Math.max(0, Math.min(1, inside));
        const b = br[Math.min(NB - 1, Math.floor(u * NB))];
        const load = 0.5 + 0.5 * Math.sin(6.283 * b.f * v + b.p) * Math.sin(6.283 * b.g * v + b.q);
        const e = Math.min(u, 1 - u) * 2;                                  // 0 at the edges, 1 in the middle
        // bark: one side heavy with ink, fading across to a pale, dry side with a thin dark rim
        let dens = bark ? 0.62 + 0.36 * (1 - Math.min(1, u / 0.7)) ** 1.2 + 0.3 * Math.max(0, (u - 0.88) / 0.12) : 0.78 + 0.2 * Math.pow(1 - e, 2);
        // flying white: long dry streaks along the stroke, more on the pale side
        const gap = load < (bark ? 0.18 + 0.5 * u * b.dry : 0.12 * b.dry);
        if (gap) dens *= bark ? 0.55 : 0.6;   // softer streaks (critic: striped bark)
        dens *= 0.85 + 0.3 * load;
        d[(y * W + col * 256 + x) * 4] = d[(y * W + col * 256 + x) * 4 + 1] = d[(y * W + col * 256 + x) * 4 + 2] = Math.round(Math.min(1, dens) * 255);
        d[(y * W + col * 256 + x) * 4 + 3] = Math.round(a * 255);
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  // a few moss dots on the bark (column 0), wrapped so the column still tiles
  for (let i = 0; i < 9; i++) {
    const x = 30 + r() * 120, y = r() * H, rr = 5 + r() * 7;
    for (const yy of [y, y - H, y + H]) { ctx.fillStyle = ink(0.97, 0.95); ctx.beginPath(); ctx.ellipse(x, yy, rr, rr * 0.8, r(), 0, Math.PI * 2); ctx.fill(); }
  }
  return c;
}

/** A soft wet wash for the ground under trees and rocks: dark heart, blotchy rim, a few dry drags. 512 x 512. */
export function drawWashBlot(seed) {
  const W = 512, H = 512;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const r = rng(seed);
  for (let i = 0; i < 90; i++) {
    const a = r() * 6.28, rr = Math.sqrt(r()) * 170, x = 256 + Math.cos(a) * rr, y = 256 + Math.sin(a) * rr * 0.8;
    const rad = 30 + r() * 70, dn = 0.45 + 0.4 * (1 - rr / 170);
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, ink(dn, 0.22)); g.addColorStop(1, ink(dn, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  for (let i = 0; i < 5; i++) { const y = 200 + r() * 140, x0 = 90 + r() * 90; bristle(ctx, quad([x0, y], [256, y + (r() - 0.5) * 30], [x0 + 200 + r() * 90, y + (r() - 0.5) * 20], 12), (t) => 10 * (1 - 0.5 * t), 0.6, 0.85, r, 8); }
  ctx.save();                                                       // fade to nothing before the edge: no ruled cut on the ground
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createRadialGradient(256, 256, 120, 256, 256, 250);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.restore();
  return c;
}

// ---------- peach flowers painted as in the references ----------
// Atlas 1024 x 1024, 4 x 4 cells of 256 px; each cell is upright (the twig is below, the flower opens upwards).
// Encoding: R = black ink, G = red ink, A = coverage. Cells: 0-2 buds, 3-5 half open, 6-9 open face-on,
// 10-11 open from the side, 12-13 open from behind, 14-15 single petals.
const fcol = (b, rd, a) => `rgba(${Math.round(Math.min(1, b) * 255)},${Math.round(Math.min(1, rd) * 255)},0,${Math.min(1, a)})`;
function petalPath(ctx, len, wid) {                                   // base at (0, 0), pointing up, a soft notch at the tip
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-wid * 0.9, -len * 0.25, -wid * 1.05, -len * 0.85, -wid * 0.28, -len);
  ctx.quadraticCurveTo(0, -len * 0.88, wid * 0.28, -len);
  ctx.bezierCurveTo(wid * 1.05, -len * 0.85, wid * 0.9, -len * 0.25, 0, 0);
  ctx.closePath();
}
function petal(ctx, x, y, ang, len, wid, red) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  petalPath(ctx, len, wid);
  const g = ctx.createLinearGradient(0, 0, 0, -len);                  // deeper at the base, paler towards the edge
  g.addColorStop(0, fcol(0, red * 1.2, 0.97));
  g.addColorStop(0.55, fcol(0, red * 0.82, 0.93));
  g.addColorStop(1, fcol(0, red * 0.6, 0.9));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = fcol(0, red * 1.25, 0.6);                         // the wet edge where the pigment gathers
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();
}
function stamens(ctx, x, y, R, r, from = -Math.PI, to = Math.PI, n = 15) {
  for (let i = 0; i < n; i++) {
    const a = from + (to - from) * (i + r() * 0.6) / n, l = R * (0.36 + r() * 0.2);
    const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
    ctx.strokeStyle = fcol(0.3, 0.7, 0.7); ctx.lineWidth = 1.1;   // dark-red stamens, not a black star
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * R * 0.1, y + Math.sin(a) * R * 0.1); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.fillStyle = fcol(0.55, 0.6, 0.95); ctx.beginPath(); ctx.arc(ex, ey, 1.8 + r() * 1.2, 0, Math.PI * 2); ctx.fill();
  }
}
function calyx(ctx, x, y, R, stalk = true) {
  ctx.fillStyle = fcol(0.8, 0.35, 0.95);
  for (const a of [-0.6, 0, 0.6]) { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI + a); petalPath(ctx, R * 0.24, R * 0.12); ctx.fill(); ctx.restore(); }
  if (stalk) { ctx.strokeStyle = fcol(0.9, 0.1, 0.95); ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3, y + R * 0.4); ctx.stroke(); }
}
export function drawFlowerAtlas(seed) {
  const c = canvas(1024, 1024), ctx = c.getContext('2d');
  const r = rng(seed), R = 98;
  const at = (k) => [(k % 4) * 256 + 128, Math.floor(k / 4) * 256 + 128];
  for (let k = 0; k < 3; k++) {                                       // buds: a closed teardrop on its calyx
    const [x, y] = at(k), by = y + R * 0.42, h = R * (0.62 + r() * 0.12), w = R * (0.3 + r() * 0.06);
    ctx.beginPath(); ctx.moveTo(x, by);
    ctx.bezierCurveTo(x - w * 1.3, by - h * 0.4, x - w * 0.6, by - h * 0.95, x, by - h);
    ctx.bezierCurveTo(x + w * 0.6, by - h * 0.95, x + w * 1.3, by - h * 0.4, x, by); ctx.closePath();
    const g = ctx.createLinearGradient(x, by, x, by - h); g.addColorStop(0, fcol(0, 1, 1)); g.addColorStop(1, fcol(0, 0.85, 1));
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = fcol(0.1, 1, 0.7); ctx.lineWidth = 2; ctx.stroke();
    if (k > 0) petal(ctx, x + w * 0.2, by - 2, 0.25, h * 0.85, w * 0.7, 0.75);   // the first petal loosening
    calyx(ctx, x, by, R);
  }
  for (let k = 3; k < 6; k++) {                                       // half open: a cup of petals, stamen tips peeking
    const [x, y] = at(k), by = y + R * 0.4;
    for (const a of [-0.55, 0.55]) petal(ctx, x, by, a + (r() - 0.5) * 0.2, R * 0.72, R * 0.46, 0.62);
    stamens(ctx, x, by - R * 0.3, R * 0.8, r, -Math.PI * 0.8, -Math.PI * 0.2, 5);
    petal(ctx, x, by, (r() - 0.5) * 0.2, R * 0.78, R * 0.52, 0.85);
    calyx(ctx, x, by, R);
  }
  for (let k = 6; k < 10; k++) {                                      // open, face-on: five petals, heart and stamens
    const [x, y] = at(k), rot = r() * 6.28;
    for (let i = 0; i < 5; i++) petal(ctx, x, y, rot + (i / 5) * 6.283 + (r() - 0.5) * 0.25, R * (0.86 + r() * 0.12), R * 0.6, 0.62 + r() * 0.12);
    ctx.fillStyle = fcol(0.05, 1, 0.9); ctx.beginPath(); ctx.arc(x, y, R * 0.12, 0, Math.PI * 2); ctx.fill();   // a red heart, not a black star
    stamens(ctx, x, y, R, r);
  }
  for (let k = 10; k < 12; k++) {                                     // open, from the side: a fan, stamens rising
    const [x, y] = at(k), by = y + R * 0.38;
    for (const a of [-1.15, 1.15]) petal(ctx, x, by, a, R * 0.82, R * 0.5, 0.5);
    stamens(ctx, x, by - R * 0.12, R * 1.25, r, -Math.PI * 0.78, -Math.PI * 0.22, 9);
    for (const a of [-0.5, 0, 0.5]) petal(ctx, x, by, a + (r() - 0.5) * 0.15, R * 0.86, R * 0.5, 0.72);
    calyx(ctx, x, by, R);
  }
  for (let k = 12; k < 14; k++) {                                     // open, from behind: paler petals over a star calyx
    const [x, y] = at(k), rot = r() * 6.28;
    for (let i = 0; i < 5; i++) petal(ctx, x, y, rot + (i / 5) * 6.283, R * 0.86, R * 0.6, 0.42);
    ctx.fillStyle = fcol(0.8, 0.35, 0.97);
    for (let i = 0; i < 5; i++) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot + 0.63 + (i / 5) * 6.283); petalPath(ctx, R * 0.34, R * 0.13); ctx.fill(); ctx.restore(); }
    ctx.beginPath(); ctx.arc(x, y, R * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = fcol(0.9, 0.1, 0.95); ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 4, y + R * 0.75); ctx.stroke();
  }
  for (let k = 14; k < 16; k++) {                                     // single petals (fallen, falling, afloat)
    const [x, y] = at(k);
    petal(ctx, x, y + R * 0.55, (r() - 0.5) * 0.4, R * 1.1, R * 0.72, 0.6 + (k - 14) * 0.2);
  }
  return c;
}
