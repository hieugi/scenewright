// cloth.js: the hanging shop banner and the awning flaps as height-field cloth stepped by the wave equation (wind gusts,
// pointer brush), the ledger on the counter that turns a page on click (two springs drive a length-preserving bend in
// the vertex shader), and optional lantern sway springs when town.js exposes lantern pivots.
// Recipes: scenewright-animation wave-equation-cloth-card, page-bend; secondary.md §5–6 (springs, 120 Hz fixed sub-steps).

const STEP = 1 / 120;                    // fixed sub-step: same motion at 60 and 120 Hz

function anchorPoint(THREE, a, fallback) {
  if (!a) return fallback.clone();
  if (a.isVector3) return a.clone();
  if (a.isBox3) { const c = new THREE.Vector3(); a.getCenter(c); c.y = a.max.y; return c; }
  if (a.isObject3D) { a.updateWorldMatrix(true, false); return a.getWorldPosition(new THREE.Vector3()); }
  if (Array.isArray(a) && a.length >= 3) return new THREE.Vector3(a[0], a[1], a[2]);
  if (a.position) return anchorPoint(THREE, a.position, fallback);
  if (a.top) return anchorPoint(THREE, a.top, fallback);
  if (a.box) return anchorPoint(THREE, a.box, fallback);
  if (typeof a.x === 'number') return new THREE.Vector3(a.x, a.y ?? fallback.y, a.z ?? fallback.z);
  return fallback.clone();
}
function anchorFacing(THREE, a, fallback) {
  const n = a && (a.normal || a.facing || a.dir);
  if (n && typeof n.x === 'number') return new THREE.Vector3(n.x, 0, n.z).normalize();
  return fallback.clone();
}
function pickAll(ctx, objs) {
  const p = ctx.pointer; if (!p) return null;
  let h = null;
  try { h = p.hit ? p.hit(objs) : null; } catch { h = null; }
  if (h == null && p.ray && p.ray.intersectObjects) { try { h = p.ray.intersectObjects(objs, true); } catch { h = null; } }
  if (Array.isArray(h)) h = h[0] || null;
  return h && h.object ? h : null;
}

// ---------------------------------------------------------------- canvas textures (code only)
function bannerTexture(THREE) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 584; const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, c.height); grd.addColorStop(0, '#9e2a22'); grd.addColorStop(1, '#7d1f1a');
  g.fillStyle = grd; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#d8aa3c'; g.lineWidth = 5; g.strokeRect(14, 14, c.width - 28, c.height - 28);
  g.lineWidth = 1.5; g.strokeRect(24, 24, c.width - 48, c.height - 48);
  g.fillStyle = '#f1c65a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '700 76px "Times New Roman", Cambria, "Palatino Linotype", "Noto Serif", serif';
  g.fillText('ĐÈN', 128, 128); g.fillText('LỒNG', 128, 236);
  g.font = '600 38px "Times New Roman", Cambria, "Palatino Linotype", "Noto Serif", serif';
  g.fillText('HOÀI PHỐ', 128, 350);
  g.beginPath(); g.arc(128, 452, 34, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = '#f1c65a'; g.stroke();
  g.beginPath(); g.ellipse(128, 452, 18, 24, 0, 0, Math.PI * 2); g.fill();
  for (let x = 30; x < 236; x += 12) { g.fillRect(x, 548, 6, 22); }             // fringe stitches
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
// round 3: each awning in its house's own canvas colour (town: flapAnchors[i].color), a cream binding stripe near the
// top, faint weave streaks and a damp, darker hem; falls back to the old cream/teal stripes when no colour is given
function flapTexture(THREE, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  if (color == null) {
    const cols = ['#c9b892', '#3b6f73'];
    for (let i = 0; i < 8; i++) { g.fillStyle = cols[i & 1]; g.fillRect(i * 32, 0, 32, 128); }
  } else {
    const col = new THREE.Color(color), hex = '#' + col.getHexString();
    g.fillStyle = hex; g.fillRect(0, 0, 256, 128);
    for (let x = 0; x < 256; x += 4) { g.fillStyle = `rgba(${(x * 37) % 3 ? '255,240,220' : '20,12,8'},${0.035 + ((x * 13) % 7) * 0.006})`; g.fillRect(x, 0, 2, 128); }
    g.fillStyle = '#d9c9a2'; g.fillRect(0, 14, 256, 7); g.fillStyle = 'rgba(30,20,12,0.35)'; g.fillRect(0, 21, 256, 1);
  }
  g.fillStyle = 'rgba(40,30,20,0.25)'; g.fillRect(0, 96, 256, 32);                // damp, darker hem
  g.strokeStyle = 'rgba(255,240,210,0.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 8); g.lineTo(256, 8); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}
function ledgerTexture(THREE, rng) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 384; const g = c.getContext('2d');
  g.fillStyle = '#e8dcbc'; g.fillRect(0, 0, 256, 384);
  g.strokeStyle = 'rgba(70,90,140,0.45)'; g.lineWidth = 1;
  for (let y = 40; y < 372; y += 14) { g.beginPath(); g.moveTo(10, y); g.lineTo(246, y); g.stroke(); }
  g.strokeStyle = 'rgba(170,50,40,0.55)';
  for (const x of [52, 190]) { g.beginPath(); g.moveTo(x, 20); g.lineTo(x, 376); g.stroke(); }
  g.strokeStyle = 'rgba(40,30,30,0.75)'; g.lineWidth = 1.3;
  for (let y = 52; y < 372; y += 14) {                                            // hand-written entries as strokes
    if (rng() < 0.15) continue;
    let x = 58; const end = 120 + rng() * 60; g.beginPath(); g.moveTo(x, y);
    while (x < end) { x += 3 + rng() * 4; g.lineTo(x, y - 2 - rng() * 5); x += 2 + rng() * 3; g.lineTo(x, y); }
    g.stroke();
    g.beginPath(); let x2 = 198; g.moveTo(x2, y);
    for (let k = 0; k < 4; k++) { x2 += 6; g.lineTo(x2, y - 6); g.lineTo(x2 + 3, y); } g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------------------------------------------------------------- height-field cloth panel
class ClothPanel {
  constructor(THREE, { width, height, nx, ny, material, name, what }) {
    Object.assign(this, { width, height, nx, ny, what });
    const N = nx * ny;
    this.h = new Float32Array(N); this.hp = new Float32Array(N); this.F = new Float32Array(N);
    this.brush = new Float32Array(N);
    this.w = new Float32Array(ny);                            // response grows away from the pinned top edge
    for (let y = 0; y < ny; y++) this.w[y] = Math.pow((ny - 1 - y) / (ny - 1), 1.3);
    this.dx = width / (nx - 1);
    this.geo = new THREE.PlaneGeometry(width, height, nx - 1, ny - 1);
    this.geo.translate(0, -height / 2, 0);                      // origin at the top centre (the pin line)
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -height / 2, 0), Math.hypot(width, height) * 0.6);
    this.geo.boundingBox = new THREE.Box3(new THREE.Vector3(-width / 2, -height, -0.2), new THREE.Vector3(width / 2, 0, 0.2));
    this.mesh = new THREE.Mesh(this.geo, material); this.mesh.name = name;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.H = 0.08 * Math.max(width, height);                    // soft clamp of the displacement (round 3: was 0.07·width,
                                                                // which held the narrow banner to 3 cm)
    this.cool = 0; this.hover = false;
    // stiffness of the lowest mode in grid units (tension of the pinned column + the spring k = 4): the wind is given as a
    // displacement in metres and turned into force with it, so a short 9-row flap moves as visibly as the 40-row banner
    this.kEff = 4 + 0.3 / (STEP * STEP) * (Math.PI / (2 * (ny - 1))) ** 2;
  }
  // index of PlaneGeometry vertex (row 0 = top) ↔ grid (y = 0 bottom): grid y = ny-1-row
  step(windAt, p) {
    const { nx, ny, h, hp, F, w, brush } = this;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = y * nx + x; F[i] = windAt(x / (nx - 1), y / (ny - 1)) * w[y] + brush[i];
    }
    const r2 = p.r2, dt2 = STEP * STEP, k = p.k, d = p.d;
    for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const i = y * nx + x, lap = h[i - 1] + h[i + 1] + h[i - nx] + h[i + nx] - 4 * h[i];
      hp[i] = 2 * h[i] - hp[i] + r2 * lap + dt2 * (F[i] - k * h[i]) - d * (h[i] - hp[i]);
    }
    // free sides and bottom (Neumann: copy the neighbour), pinned top row stays flat
    for (let y = 1; y < ny - 1; y++) { hp[y * nx] = hp[y * nx + 1]; hp[y * nx + nx - 1] = hp[y * nx + nx - 2]; }
    for (let x = 0; x < nx; x++) { hp[x] = hp[nx + x]; hp[(ny - 1) * nx + x] = 0; }
    this.h = hp; this.hp = h;
    for (let i = 0; i < brush.length; i++) brush[i] *= 0.82;   // brush impulse fades within ~0.1 s
  }
  addBrush(u, v, amount, radius = 0.12) {
    const { nx, ny, brush } = this, r2 = radius * radius;
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const du = (x / (nx - 1) - u) * this.width, dv = (y / (ny - 1) - v) * this.height;
      brush[y * nx + x] += amount * Math.exp(-(du * du + dv * dv) / r2);
    }
  }
  upload() {
    const { nx, ny, h, H } = this, pa = this.geo.attributes.position, na = this.geo.attributes.normal;
    const z = this._z || (this._z = new Float32Array(nx * ny));
    for (let i = 0; i < nx * ny; i++) z[i] = H * Math.tanh(h[i] / H);
    for (let row = 0; row < ny; row++) {
      const y = ny - 1 - row;
      for (let x = 0; x < nx; x++) {
        const i = y * nx + x, vi = row * nx + x;
        pa.setZ(vi, z[i]);
        const zx = (z[y * nx + Math.min(nx - 1, x + 1)] - z[y * nx + Math.max(0, x - 1)]) / (2 * this.dx);
        const zy = (z[Math.min(ny - 1, y + 1) * nx + x] - z[Math.max(0, y - 1) * nx + x]) / (2 * this.dx);
        const l = Math.hypot(zx, zy, 1); na.setXYZ(vi, -zx / l, -zy / l, 1 / l);
      }
    }
    pa.needsUpdate = true; na.needsUpdate = true;
  }
  probe() { const { nx, ny } = this; return this.h[Math.floor(ny / 4) * nx + Math.floor(nx / 2)]; }
}

// ---------------------------------------------------------------- page bend shader patch
function patchPage(mat, U) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTheta, uCurl, uTwist, uW;
vec3 bendPage(vec3 p, out vec3 nrm){
  float u = clamp(p.x / uW, 0.0, 1.0), a = uCurl * u;
  float R = uW / (abs(uCurl) < 1e-4 ? 1e-4 : uCurl);
  vec3 spine = abs(uCurl) < 1e-4 ? vec3(p.x, 0.0, 0.0) : vec3(R * sin(a), 0.0, R * (1.0 - cos(a)));
  vec3 T = vec3(cos(a), 0.0, sin(a)), N0 = vec3(-sin(a), 0.0, cos(a)), B0 = vec3(0.0, 1.0, 0.0);
  float phi = uTwist * u;
  vec3 B = cos(phi) * B0 + sin(phi) * N0;
  nrm = normalize(cross(T, B));
  vec3 q = spine + B * p.y;
  float c = cos(uTheta), s = sin(uTheta);                       // hinge: lift +x over the spine toward -x
  nrm = vec3(nrm.x * c - nrm.z * s, nrm.y, nrm.x * s + nrm.z * c);
  return vec3(q.x * c - q.z * s, q.y, q.x * s + q.z * c);
}`)
      .replace('#include <beginnormal_vertex>', `vec3 bentN; vec3 bentP = bendPage(position, bentN); vec3 objectNormal = bentN;
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = bentP;');
  };
  mat.customProgramCacheKey = () => 'tb-ledger-page-bend';
}
function springStep(s, target, k, c, dt) { s.v += (k * (target - s.x) - c * s.v) * dt; s.x += s.v * dt; }

// ---------------------------------------------------------------- module
export async function create(ctx) {
  const { THREE, scene } = ctx;
  const L = ctx.layout || {};
  const disposables = []; const keep = o => (disposables.push(o), o);
  const root = new THREE.Group(); root.name = 'ui-cloth'; scene.add(root);

  // ---------- banner
  const bannerMat = keep(new THREE.MeshPhysicalMaterial({ map: keep(bannerTexture(THREE)), roughness: 0.62, sheen: 0.6,
    sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffc0a0), side: THREE.DoubleSide }));
  const bAnchor = anchorPoint(THREE, L.bannerAnchor, new THREE.Vector3(1.55, 3.05, -3.55));
  const bFace = anchorFacing(THREE, L.bannerAnchor, new THREE.Vector3(0, 0, 1));
  const bW = L.bannerAnchor?.width || 0.62, bH = L.bannerAnchor?.height || 1.45;
  const banner = new ClothPanel(THREE, { width: bW, height: bH, nx: 18, ny: 40, material: bannerMat, name: 'shop-banner', what: 'banner' });
  banner.mesh.position.copy(bAnchor); banner.mesh.rotation.y = Math.atan2(bFace.x, bFace.z);
  const rodMat = ctx.materials?.get?.('timberDark') || keep(new THREE.MeshStandardMaterial({ color: 0x4f3320, roughness: 0.6 }));
  const rodGeo = keep(new THREE.CylinderGeometry(0.014, 0.014, bW + 0.1, 8)); rodGeo.rotateZ(Math.PI / 2);
  const rod = new THREE.Mesh(rodGeo, rodMat); rod.position.set(0, 0.008, 0); banner.mesh.add(rod);
  root.add(banner.mesh);

  // ---------- awning flaps
  const flapMats = new Map();                                  // one material per awning colour (each flap is its own mesh anyway)
  const flapMatFor = color => {
    const key = color == null ? 'default' : new THREE.Color(color).getHex();
    if (!flapMats.has(key)) flapMats.set(key, keep(new THREE.MeshStandardMaterial({ map: keep(flapTexture(THREE, color)), roughness: 0.85,
      side: THREE.DoubleSide })));
    return flapMats.get(key);
  };
  let fAnchors = Array.isArray(L.flapAnchors) && L.flapAnchors.length ? L.flapAnchors : null;
  if (!fAnchors) fAnchors = [-2.25, -1.08, 0.08, 1.25].map(x => new THREE.Vector3(x, 2.55, -3.05));
  const flaps = fAnchors.map((a, i) => {
    const p = anchorPoint(THREE, a, new THREE.Vector3(-2 + i, 2.55, -3.05));
    const f = anchorFacing(THREE, a, new THREE.Vector3(0, 0, 1));
    const W = a?.width || 1.1, H = a?.height || 0.42;
    const c = new ClothPanel(THREE, { width: W, height: H, nx: 20, ny: 9, material: flapMatFor(a?.color), name: `awning-flap-${i}`, what: 'flap' });
    c.mesh.position.copy(p); c.mesh.rotation.y = Math.atan2(f.x, f.z);
    root.add(c.mesh); return c;
  });
  const cloths = [banner, ...flaps];
  for (const c of cloths) c.mesh.updateMatrixWorld(true);

  // ---------- ledger on the counter
  const counter = L.interior?.counter;
  const lPos = anchorPoint(THREE, counter, new THREE.Vector3(-0.4, 1.0, -6.2));
  const PW = 0.15, PH = 0.22, STACK = 0.018, COVER = 0.005;
  const ledger = new THREE.Group(); ledger.name = 'ledger'; ledger.position.copy(lPos); ledger.position.y += 0.001;
  ledger.rotation.y = 0.18;                                    // a little askew on the counter
  const coverMat = keep(new THREE.MeshStandardMaterial({ color: 0x5a2a1e, roughness: 0.55 }));
  let rs = ((ctx.seed ?? 11) | 0) * 151 + 3;
  const rng = () => { let a = (rs++) | 0; a = a + 0x6D2B79F5 | 0; let q = Math.imul(a ^ a >>> 15, 1 | a);
    q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
  const pageTex = keep(ledgerTexture(THREE, rng));
  const stackMat = keep(new THREE.MeshStandardMaterial({ color: 0xe3d6b4, roughness: 0.9 }));
  const topMat = keep(new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.88 }));
  const coverGeo = keep(new THREE.BoxGeometry(PW * 2 + 0.012, COVER, PH + 0.012));
  const cover = new THREE.Mesh(coverGeo, coverMat); cover.position.y = COVER / 2; ledger.add(cover);
  const stackGeo = keep(new THREE.BoxGeometry(PW - 0.004, STACK, PH));
  const stackMats = [stackMat, stackMat, topMat, stackMat, stackMat, stackMat];
  const stacks = [-1, 1].map(s => { const m = new THREE.Mesh(stackGeo, stackMats);
    m.position.set(s * (PW / 2 + 0.001), COVER + STACK / 2, 0); m.castShadow = m.receiveShadow = true; ledger.add(m); return m; });
  const pageU = { uTheta: { value: 0 }, uCurl: { value: 0.08 }, uTwist: { value: 0 }, uW: { value: PW } };
  const pageMat = keep(new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.88, side: THREE.DoubleSide }));
  patchPage(pageMat, pageU);
  const pageGeo = keep(new THREE.PlaneGeometry(PW, PH, 16, 6)); pageGeo.translate(PW / 2, 0, 0);
  const page = new THREE.Mesh(pageGeo, pageMat); page.name = 'ledger-page';
  page.rotation.x = -Math.PI / 2; page.position.y = COVER + STACK + 0.0015; page.frustumCulled = false;
  ledger.add(page);
  root.add(ledger);
  const ledgerObjs = [page, cover, ...stacks];
  const theta = { x: 0, v: 0 }, curl = { x: 0.08, v: 0 }, twist = { x: 0, v: 0 };
  let turning = false, pagesTurned = 0;

  // ---------- optional lantern sway (only when town exposes pivots: layout.swayLanterns = [Object3D])
  const swayList = Array.isArray(L.swayLanterns) ? L.swayLanterns.filter(o => o && o.isObject3D) : [];
  const sway = swayList.map((o, i) => ({ o, ax: { x: 0, v: 0 }, az: { x: 0, v: 0 }, rx: o.rotation.x, rz: o.rotation.z,
    ph: i * 0.77, len: 0.4 }));

  // ---------- wind: separable gusts travelling along +x in world space
  let steps = 0, acc = 0;
  const tmpV = new THREE.Vector3();
  const gust = ts => 0.55 + 0.3 * Math.sin(ts * 0.31 * 6.2832) + 0.25 * Math.max(0, Math.sin(ts * 0.083 * 6.2832 + 1.3)) ** 3
    + 0.12 * Math.sin(ts * 1.7 + 0.5);
  // round 3: cloth wind follows the rain's gust (same slow terms as rain.js streak slant) plus a strong gust every ~12 s,
  // and scales with rain intensity (ctx.fx.rain); round 2's 0.16 force with a 3 cm clamp barely moved the cloth
  const WIND_DISP = 0.16;                                      // metres of push at gust 1 (before the spatial terms)
  const windGust = ts => 0.7 * (1 + 0.35 * Math.sin(ts * 0.37) + 0.2 * Math.sin(ts * 1.13))
    + 0.75 * Math.max(0, Math.sin(ts * 0.083 * 6.2832 + 1.3)) ** 3 + 0.12 * Math.sin(ts * 1.7 + 0.5);
  let windNow = 0;
  function windFor(c) {
    const ox = c.mesh.position.x, ts = steps * STEP, W = c.width;
    const rain = Number.isFinite(ctx.fx?.rain) ? ctx.fx.rain : 1;
    const A = windGust(ts - ox * 0.12) * (ctx.reduced ? 0.4 : 1) * WIND_DISP * (c.what === 'flap' ? 0.75 : 1.25) * c.kEff * (0.55 + 0.45 * rain);   // gust front travels along +x
    if (c === banner) windNow = A / c.kEff;
    return (u, v) => A * (0.55 + 0.45 * Math.sin(6.0 * v - ts * 2.6 + ox)) * (0.7 + 0.3 * Math.sin(1.3 * (ox + (u - 0.5) * W) - ts * 1.6));
  }

  // pointer state
  let lastNdc = null, ndcSpeed = 0;

  return {
    update(dt) {
      const reduced = !!ctx.reduced;
      const P = reduced ? { r2: 0.3, k: 16, d: 0.08 } : { r2: 0.3, k: 4, d: 0.03 };
      // ---- pointer brush
      const ptr = ctx.pointer;
      if (ptr?.ndc) {
        if (lastNdc) { const s = Math.hypot(ptr.ndc.x - lastNdc.x, ptr.ndc.y - lastNdc.y) / Math.max(1e-3, dt); ndcSpeed += (s - ndcSpeed) * (1 - Math.pow(0.001, dt)); }
        lastNdc = (lastNdc || new THREE.Vector2()).copy(ptr.ndc);
      }
      const hit = pickAll(ctx, cloths.map(c => c.mesh));
      for (const c of cloths) {
        c.cool = Math.max(0, c.cool - dt);
        const mine = hit && hit.object === c.mesh;
        if (mine && hit.uv) {
          const strength = Math.min(3, ndcSpeed * 1.2) + (ptr.clicked ? 6 : 0);
          if (strength > 0.05) c.addBrush(hit.uv.x, hit.uv.y, strength * (reduced ? 0.5 : 1) * dt * 60);
          const enter = !c.hover && ndcSpeed > 0.4;
          if ((ptr.clicked || enter) && c.cool <= 0) {
            ctx.events?.emit?.('interact', { what: c.what, point: hit.point.clone() }); c.cool = 0.9;
          }
        }
        c.hover = !!mine;
      }
      // ---- ledger click
      if (ptr?.clicked && !turning) {
        const h = pickAll(ctx, ledgerObjs);
        if (h) { turning = true; ctx.events?.emit?.('interact', { what: 'ledger', point: h.point.clone() }); }
      }
      // ---- fixed sub-steps
      acc += Math.min(dt, 0.05);
      let n = Math.floor(acc / STEP + 1e-6); acc -= n * STEP; n = Math.min(n, 8);
      const kT = reduced ? 140 : 46, cT = 2 * Math.sqrt(kT) * (reduced ? 1 : 0.92);
      for (let s = 0; s < n; s++) {
        steps++;
        for (const c of cloths) c.step(windFor(c), P);
        const tTarget = turning ? Math.PI : 0;
        springStep(theta, tTarget, kT, cT, STEP);
        if (theta.x > Math.PI) { theta.x = Math.PI; theta.v = Math.min(0, theta.v); }
        const curlT = 0.08 + Math.max(-1.0, Math.min(1.0, -0.3 * theta.v));    // trailing edge lags while turning
        springStep(curl, curlT, reduced ? 200 : 90, reduced ? 28 : 11, STEP);
        springStep(twist, turning ? 0.18 * Math.sin(theta.x) : 0, reduced ? 200 : 70, reduced ? 28 : 9, STEP);
        if (turning && Math.PI - theta.x < 0.01 && Math.abs(theta.v) < 0.08) {  // landed: it is now the left page
          turning = false; pagesTurned++; theta.x = 0; theta.v = 0; curl.x = 0.08; curl.v = 0; twist.x = 0; twist.v = 0;
        }
        for (const S of sway) {                                   // 2-axis pendulum, ~1.5 Hz, ζ ~0.22, wind-driven
          const ts = steps * STEP, w0 = 2 * Math.PI * 1.5, k = w0 * w0 * (reduced ? 2 : 1), c = 2 * (reduced ? 0.7 : 0.22) * Math.sqrt(k);
          const drive = (reduced ? 0.3 : 1) * 0.06 * gust(ts + S.ph);
          springStep(S.ax, drive * Math.sin(ts * 0.9 + S.ph), k, c, STEP);
          springStep(S.az, drive * 0.6 * Math.sin(ts * 1.3 + S.ph * 1.7), k, c, STEP);
        }
      }
      if (n > 0) for (const c of cloths) c.upload();
      pageU.uTheta.value = theta.x; pageU.uCurl.value = curl.x; pageU.uTwist.value = twist.x;
      for (const S of sway) { S.o.rotation.x = S.rx + S.az.x; S.o.rotation.z = S.rz + S.ax.x; }
      tmpV.set(0, 0, 0);
    },
    check() {
      const ts = steps * STEP;
      return {
        clothPhase: +(ts * 0.31 * 2 * Math.PI).toFixed(4),        // phase of the main gust (rad), from fixed steps
        clothSimTime: +ts.toFixed(4), clothProbe: +banner.probe().toFixed(5), clothWind: +windNow.toFixed(3),
        swayPhase: sway.length ? +(ts * 0.9).toFixed(4) : null, swayLanterns: sway.length,
        ledgerPagesTurned: pagesTurned, ledgerTheta: +theta.x.toFixed(3), cloths: cloths.length,
      };
    },
    dispose() {
      scene.remove(root);
      for (const c of cloths) c.geo.dispose();
      for (const d of disposables) d.dispose?.();
      for (const S of sway) { S.o.rotation.x = S.rx; S.o.rotation.z = S.rz; }
    },
  };
}
