// Textures drawn with Canvas 2D at load (no image files): fern frond, grass tuft, flower (alpha + brightness channels only),
// seamless noise for ground detail and water streaks. Reference images are never used as textures.
import * as THREE from 'three';
import { mulberry32, vnoise2 } from './core.js';

function canvasTex(c, { repeat = false, mip = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 2; t.colorSpace = THREE.NoColorSpace;
  return t;
}

// fern frond: central stalk + leaflets tapering toward the tip, slightly curved. R = brightness (darker veins), A = shape.
export function fernTexture() {
  const W = 64, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.clearRect(0, 0, W, H);
  const r = mulberry32(77);
  g.fillStyle = '#fff';
  const N = 22;
  for (let i = 0; i < N; i++) {
    const v = i / N, y = H * (0.97 - v * 0.93);
    const len = (W * 0.47) * Math.sin(Math.PI * Math.min(1, (1 - v) * 1.08 + 0.05)) * (0.88 + 0.12 * r());
    const wdt = 5.5 * (1 - v * 0.7) + 1;
    for (const sd of [-1, 1]) {
      g.save(); g.translate(W / 2, y); g.rotate(sd * (1.15 - 0.25 * v));
      g.beginPath(); g.ellipse(0, -len / 2, wdt * 0.55, len / 2, 0, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }
  g.fillRect(W / 2 - 1.5, 4, 3, H - 6);
  // faint dark vein along the middle of each leaflet for a little close-up detail
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4, a = d[o + 3]; const dx = Math.abs(x - W / 2) / (W / 2);
    const shade = 0.72 + 0.28 * Math.min(1, dx * 2.2) * (0.85 + 0.15 * vnoise2(x / 5, y / 5, 3));
    d[o] = d[o + 1] = d[o + 2] = Math.round(255 * shade); d[o + 3] = a;
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}

// grass tuft: 9–12 curved blades, bases bunched. R = brightness by height (dark base, bright tip) is computed in the shader, so here only shape.
export function grassTexture() {
  const W = 128, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const r = mulberry32(91);
  g.fillStyle = '#fff';
  for (let i = 0; i < 13; i++) {
    const x0 = W * (0.3 + 0.4 * r()), lean = (r() - 0.5) * W * 0.6, h = H * (0.55 + 0.43 * r()), w = 2.2 + 2.2 * r();
    g.beginPath(); g.moveTo(x0 - w, H); g.quadraticCurveTo(x0 - w * 0.6 + lean * 0.3, H - h * 0.55, x0 + lean, H - h);
    g.quadraticCurveTo(x0 + w * 0.6 + lean * 0.3, H - h * 0.55, x0 + w, H); g.closePath(); g.fill();
  }
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; const sh = 0.8 + 0.2 * vnoise2(x / 3, y / 9, 5); d[o] = d[o + 1] = d[o + 2] = Math.round(255 * sh); }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}

// flower seen from above: 5–6 round petals + center. R = petal (1) / center (0), A = shape
export function flowerTexture() {
  const S = 64, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d'); g.translate(S / 2, S / 2);
  g.fillStyle = '#fff';
  for (let i = 0; i < 6; i++) { g.save(); g.rotate(i * Math.PI / 3); g.beginPath(); g.ellipse(0, -S * 0.24, S * 0.12, S * 0.22, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  g.fillStyle = 'rgb(0,0,0)'; g.beginPath(); g.arc(0, 0, S * 0.11, 0, Math.PI * 2); g.fill();
  return canvasTex(c);
}

// seamless 256² noise (R, G channels at two frequencies): one period = 32 m on the ground (divides 1024 ⇒ invisible when the origin shifts)
export function noiseTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data;
  const tile = (x, y, p, seed) => { // seamless value noise with a period of p grid cells
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const h = (i, j) => { i = ((i % p) + p) % p; j = ((j % p) + p) % p; return (vnoise2(i * 1.37 + 0.5, j * 1.91 + 0.5, seed) + 1) / 2; };
    const a = h(xi, yi), b = h(xi + 1, yi), cc = h(xi, yi + 1), dd = h(xi + 1, yi + 1);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + dd) * ux * uy;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const o = (y * S + x) * 4;
    let n1 = 0, n2 = 0;
    n1 += 0.55 * tile(x / 32, y / 32, 8, 1) + 0.3 * tile(x / 16, y / 16, 16, 2) + 0.15 * tile(x / 8, y / 8, 32, 3);
    n2 += 0.5 * tile(x / 4, y / 4, 64, 4) + 0.5 * tile(x / 2, y / 2, 128, 5);
    d[o] = Math.round(n1 * 255); d[o + 1] = Math.round(n2 * 255); d[o + 2] = Math.round(tile(x / 64, y / 64, 4, 6) * 255); d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c, { repeat: true });
}

// ---------- round 2: hand-painted background-style foliage
// 2-cell atlas (256 × 128): left = large broad leaf clump (edge of pointed leaves sticking out), right = round leaf cluster (wavy leaf-shaped edge). R = tone within the mass (bright center, darker lower edge: "painted leaf mass"), G = inner brush strokes, A = shape.
// Edges are brush strokes (many short radiating strokes), not a smooth circle ⇒ when layered, the canopy edge breaks up like a painting.
export function foliageTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = S * 2; c.height = S;
  const g = c.getContext('2d'); const r = mulberry32(203);
  g.clearRect(0, 0, S * 2, S); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
  // large broad leaf clump: flat mass with a wavy edge, rimmed by pointed oval leaves sticking out (leaf shapes only at the edge, a flat area inside)
  g.save(); g.translate(S / 2, S * 0.5);
  g.beginPath(); g.ellipse(0, 0, S * 0.33, S * 0.27, 0, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 60; i++) {
    const a = r() * Math.PI * 2, x = Math.cos(a) * S * (0.3 + 0.08 * r()), y = Math.sin(a) * S * (0.24 + 0.07 * r());
    g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 0.9); g.beginPath(); g.moveTo(-S * 0.02, 0); g.quadraticCurveTo(S * 0.05, -S * 0.04, S * 0.13, 0); g.quadraticCurveTo(S * 0.05, S * 0.04, -S * 0.02, 0); g.fill(); g.restore();
  }
  g.restore();
  // broad leaf cluster: round mass with a wavy edge built from large oval leaves
  g.save(); g.translate(S * 1.5, S * 0.5);
  g.beginPath(); g.arc(0, 0, S * 0.3, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2, d = S * (0.26 + 0.1 * r()), x = Math.cos(a) * d, y = Math.sin(a) * d * 0.95;
    g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 0.8); g.beginPath(); g.ellipse(S * 0.02, 0, S * 0.095, S * 0.055, 0, 0, Math.PI * 2); g.fill(); g.restore();
  }
  g.restore();
  // channel B = LEAF STROKES: separately drawn oval leaf marks (dense at the clump edge and upper half), shown only where sun hits (shader)
  const mc = document.createElement('canvas'); mc.width = S * 2; mc.height = S; const mg = mc.getContext('2d'); mg.fillStyle = '#fff';
  for (let col = 0; col < 2; col++) for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2, rad = Math.pow(r(), 0.45), up = Math.sin(a) < 0.2; if (!up && r() < 0.6) continue;
    const x = S * (col + 0.5) + Math.cos(a) * rad * S * 0.36, y = S * 0.5 + Math.sin(a) * rad * S * 0.29;
    mg.save(); mg.translate(x, y); mg.rotate(a + (r() - 0.5) * 1.2); mg.beginPath(); mg.ellipse(0, 0, S * (0.03 + 0.02 * r()), S * (0.013 + 0.008 * r()), 0, 0, Math.PI * 2); mg.fill(); mg.restore();
  }
  const md = mg.getImageData(0, 0, S * 2, S).data;
  const img = g.getImageData(0, 0, S * 2, S), d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S * 2; x++) {
    const o = (y * S * 2 + x) * 4, lx = (x % S) / S - 0.5, ly = y / S - 0.5;
    const shade = 0.6 + 0.4 * (1 - Math.min(1, Math.hypot(lx, ly + 0.08) * 2.4));
    const st = 0.5 + 0.5 * vnoise2(x / 3.2, y / 3.2, 211); // small leaf strokes (shown only on sunlit faces)
    d[o] = Math.round(255 * shade); d[o + 1] = Math.round(255 * st); d[o + 2] = md[o + 3];
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}

// distant tree cards (detail level 3): 4 pre-drawn broadleaf tree shapes (256 × 256, one 64 px column each): curved trunk + canopy of round masses
// stacked. R = sun-facing side (1 on the right half and top of each mass), G = trunk (1) / canopy (0), A = shape. The shader flips by sun side.
export function farTreeTexture() {
  const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const r = mulberry32(307);
  const prof = [[0.42, 1.0], [0.5, 0.8], [0.36, 1.1], [0.55, 0.9]]; // [fork height (ratio), canopy width]
  for (let v = 0; v < 4; v++) {
    const cx = v * 64 + 32, [fk, wid] = prof[v], yF = H * (1 - fk);
    g.fillStyle = 'rgb(0,255,0)'; g.beginPath(); g.moveTo(cx - 5, H); g.quadraticCurveTo(cx + 3, H * 0.75, cx - 2, yF); g.lineTo(cx + 2, yF); g.quadraticCurveTo(cx + 7, H * 0.75, cx + 5, H); g.fill();
    for (let q = 0; q < 34; q++) {
      const a = r() * Math.PI, rad = Math.sqrt(r()), x = cx + Math.cos(a) * 26 * wid * rad * (r() < 0.5 ? -1 : 1), y = yF - 8 - Math.sin(a) * (yF - 10) * 0.85 * rad;
      const R = 7 + 6 * r();
      const grd = g.createLinearGradient(x - R, y - R, x + R, y + R * 0.3); grd.addColorStop(0, 'rgb(0,0,0)'); grd.addColorStop(0.55, 'rgb(255,0,0)'); g.fillStyle = grd;
      g.beginPath(); g.ellipse(x, y, R, R * 0.8, 0, 0, Math.PI * 2); g.fill();
    }
  }
  return canvasTex(c);
}
