// Lantern Hill: island ground, painted rim and earth skirt, sandy path ribbon, creek water and the arched plank bridge.
// Reads ctx.layout only (never changes it). Colours follow SCENE-BRIEF.md §2.
import * as THREE from 'three';

const PAPER = '#f6f0e2';

export function createGround(ctx, root, kit) {
  const { layout } = ctx;
  const { lin, fbm2, vnoise, mat, canvas, toTex, rgba, mulberry32, hashSeed } = kit;
  const T = layout.terrain, isl = layout.island, path = layout.path, br = layout.bridge, st = layout.stream;
  const R = mulberry32(hashSeed(ctx.seed + ':ground'));
  const low = ctx.quality.tier === 'low';
  const group = new THREE.Group(); group.name = 'ground'; root.add(group);
  const owned = [];   // textures to dispose

  // ---- painted textures -------------------------------------------------------------------------
  // grass: flat near-white fill (multiplied by the vertex fill) with dry-brush streaks, crayon hatching and grass ticks
  const { dryBrush, hatch, scratches } = kit;
  const wrapDraw = (S, fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) fn(ox, oy); };
  const grassTex = (() => {
    const S = 512, c = canvas(S, S), g = c.getContext('2d');
    g.fillStyle = '#eeece6'; g.fillRect(0, 0, S, S);
    dryBrush(g, R, -60, -20, S + 60, S + 20, 60, [190, 195, 180], [255, 255, 245]);
    hatch(g, R, 0, 0, S, S, 26, [120, 130, 110], 0.3);
    for (let i = 0; i < 260; i++) {             // grass ticks: short dark strokes, tiled
      const x = R() * S, y = R() * S, l = 5 + R() * 9, a = -Math.PI / 2 + (R() - 0.5) * 0.8, v = 90 + R() * 50;
      wrapDraw(S, (ox, oy) => {
        g.strokeStyle = rgba(v * 0.9, v, v * 0.8, 0.45); g.lineWidth = 1.2 + R();
        g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke();
      });
    }
    scratches(g, R, 0, 0, S, S, 200, [255, 255, 240], 0.5);
    const t = toTex(c, true); owned.push(t); return t;
  })();

  // path: full colour — flat ochre/mustard fill, dry-brush streaks, flat pebble dabs with a few ink marks, and a flat
  // dusty-teal edge band with a broken dry-brush inner edge (no gradient); 256 px across 1.6 m, repeats along
  const pathTex = (() => {
    const W = 256, H = 1024, c = canvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#d8b464'; g.fillRect(0, 0, W, H);
    dryBrush(g, R, 0, -40, W, H + 40, 70, [190, 150, 80], [236, 212, 150], [30, 110]);
    for (let i = 0; i < 60; i++) {
      const x = 40 + R() * (W - 80), y = R() * H, rx = 5 + R() * 7, ry = rx * (0.5 + R() * 0.35), a = (R() - 0.5) * 0.8;
      for (const oy of [-H, 0, H]) {
        g.fillStyle = 'rgba(166,124,66,0.9)'; g.beginPath(); g.ellipse(x, y + oy, rx, ry, a, 0, Math.PI * 2); g.fill();
        if (R() < 0.4) { g.strokeStyle = 'rgba(92,62,44,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y + oy, rx, ry, a, 0.3, Math.PI * 1.1); g.stroke(); }
      }
    }
    scratches(g, R, 0, 0, W, H, 300, [120, 90, 50], 0.45);
    for (const side of [0, 1]) {
      g.fillStyle = '#5e8580';
      g.beginPath(); g.moveTo(side ? W : 0, 0);
      for (let y = 0; y <= H; y += 8) { const wob = 22 + 7 * Math.sin(y * 0.021 + side * 3) + 4 * Math.sin(y * 0.09 + side); g.lineTo(side ? W - wob : wob, y); }
      g.lineTo(side ? W : 0, H); g.closePath(); g.fill();
      // dry-brush bristles dragged inward from the band
      for (let y = 0; y < H; y += 2.5) if (R() < 0.6) {
        const wob = 22 + 7 * Math.sin(y * 0.021 + side * 3) + 4 * Math.sin(y * 0.09 + side), l = 3 + R() * 14;
        g.strokeStyle = 'rgba(94,133,128,0.8)'; g.lineWidth = 1 + R();
        g.beginPath(); g.moveTo(side ? W - wob : wob, y); g.lineTo(side ? W - wob - l : wob + l, y + (R() - 0.5) * 2); g.stroke();
      }
    }
    const t = toTex(c, true); owned.push(t); return t;
  })();

  // creek water: flat dusty blue with drawn ripple marks (light arcs, dark ticks); nothing brighter than paper
  const waterTex = (() => {
    const S = 256, c = canvas(S, S), g = c.getContext('2d');
    g.fillStyle = '#5f8796'; g.fillRect(0, 0, S, S);
    dryBrush(g, R, -30, 0, S + 30, S, 18, [80, 115, 130], [130, 165, 172], [30, 80]);
    for (let i = 0; i < 40; i++) {
      const x = R() * S, y = R() * S, l = 14 + R() * 26, light = R() < 0.6;
      wrapDraw(S, (ox, oy) => {
        g.strokeStyle = light ? 'rgba(190,210,205,0.85)' : 'rgba(52,80,95,0.7)'; g.lineWidth = 2 + R() * 1.5;
        g.beginPath(); g.moveTo(x - l / 2 + ox, y + oy); g.quadraticCurveTo(x + ox, y + oy - 5, x + l / 2 + ox, y + oy); g.stroke();
      });
    }
    const t = toTex(c, true); owned.push(t); return t;
  })();

  // ---- terrain: polar mesh that ends exactly at a ragged painted rim ---------------------------------
  const rings = low ? 40 : 56, segs = low ? 144 : 200;
  const rimJ = (a) => 0.1 * Math.sin(a * 23 + 1.3) + 0.07 * Math.sin(a * 41 + 0.4) + 0.06 * (vnoise(a * 9, 0.5, 3) - 0.5);
  const rimVis = (a) => isl.radius(a) + rimJ(a);
  // flat fills: a few discrete tones (no smooth gradients), one flat shadow shape (dusty teal)
  const C = {
    sage: lin('#9aa66c'), olive: lin('#879855'), light: lin('#aab47c'), shadow: lin('#5f8679'),
    edge: lin('#557c76'), bank: lin('#5b8290'), rim: lin('#5a5c40'), under: lin('#5a7f72'),   // round 5: rim warm moss-umber, not grey
  };
  const L = new THREE.Vector3(-0.55, 0.45, 0.7).normalize();
  const houseNear = (x, z) => {
    let best = 9;
    for (const h of layout.houses) {
      const dx = x - h.x, dz = z - h.z, c = Math.cos(h.rot), s = Math.sin(h.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const ex = Math.max(0, Math.abs(lx) - h.w / 2), ez = Math.max(0, Math.abs(lz) - h.d / 2);
      best = Math.min(best, Math.hypot(ex, ez));
    }
    return best;
  };
  const tmp = new THREE.Color();
  function grassColor(x, z, rEdge) {
    const h = T.height(x, z), n = T.normal(x, z);
    const avg = (T.height(x + 1.2, z) + T.height(x - 1.2, z) + T.height(x, z + 1.2) + T.height(x, z - 1.2)) / 4;
    const hollow = avg - h, lam = n.x * L.x + n.y * L.y + n.z * L.z;
    const big = fbm2(x * 0.16, z * 0.16, 11), jag = (vnoise(x * 1.3, z * 1.3, 4) - 0.5) * 0.12;   // ragged patch edges
    const c = tmp.copy(C.sage);
    if (big + jag > 0.6) c.copy(C.olive); else if (big + jag < 0.36) c.copy(C.light);
    if (lam + jag < 0.28 || hollow > 0.25) c.copy(C.shadow);
    const pd = path.nearest(x, z).dist - path.width / 2;
    if (pd < 0.32 + jag) c.copy(C.edge);
    if (houseNear(x, z) < 0.4 + jag) c.copy(C.under);
    for (const t of layout.trees) if (Math.hypot(x - t.x, z - t.z) < t.r * 0.85 + jag) { c.copy(C.under); break; }
    const cd = st.dist(x, z).d;
    if (cd < st.half + 0.3 + jag) c.copy(C.bank);
    if (rEdge < 0.14 + 0.16 * vnoise(x * 1.7, z * 1.7, 9) + jag) c.copy(C.rim);   // ragged painted band, not a ruled grey line
    return c;
  }
  {
    const pos = [], col = [], uv = [], idx = [];
    pos.push(0, T.height(0, 0), 0); { const c = grassColor(0, 0, 20); col.push(c.r, c.g, c.b); uv.push(0, 0); }
    for (let i = 1; i <= rings; i++) {
      const s = i / rings, f = 1 - Math.pow(1 - s, 1.35);   // rings crowd toward the rim
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * Math.PI * 2, rv = rimVis(a), r = rv * f;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const y = i === rings ? 0.0 : T.height(x, z);
        pos.push(x, y, z);
        const c = grassColor(x, z, rv - r); col.push(c.r, c.g, c.b);
        uv.push(x / 3.5, z / 3.5);
      }
    }
    const ring = (i, k) => (i === 0 ? 0 : 1 + (i - 1) * segs + (k % segs));
    for (let k = 0; k < segs; k++) idx.push(0, ring(1, k + 1), ring(1, k));
    for (let i = 1; i < rings; i++) for (let k = 0; k < segs; k++) {
      const a = ring(i, k), b = ring(i, k + 1), c2 = ring(i + 1, k), d = ring(i + 1, k + 1);
      idx.push(a, b, d, a, d, c2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat(ctx, { color: '#ffffff', kind: 'ground', vertexColors: true }, grassTex));
    m.name = 'terrain'; m.receiveShadow = true; group.add(m);
  }

  // ---- earth skirt under the rim: a short painted band that fades into the paper (vertex alpha) -----------
  {
    const pos = [], col = [], uv = [], idx = [];
    const rows = 4, earth = lin('#7a5e44'), earth2 = lin('#a08260'), pool = lin('#5a5c40');   // round 5: warm, no grey
    for (let j = 0; j <= rows; j++) for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2, rv = rimVis(a), t = j / rows;
      const depth = 0.75 + 0.55 * vnoise(a * 7, 2.5, 5) + 0.2 * Math.sin(a * 17);
      const r = rv * (1 - 0.035 * t * t) - 0.01;
      pos.push(Math.cos(a) * r, -depth * t, Math.sin(a) * r);
      const c = new THREE.Color().copy(t < 0.45 ? earth : earth2);   // two flat bands
      if (j === 0) c.lerp(pool, 0.5);
      const alpha = j === 0 ? 0.95 : Math.max(0, 0.9 * (1 - Math.pow(t, 1.6)) - (j === rows ? 1 : 0));
      col.push(c.r, c.g, c.b, alpha);
      uv.push(a * 3, t);
    }
    for (let j = 0; j < rows; j++) for (let k = 0; k < segs; k++) {
      const a = j * (segs + 1) + k, b = a + 1, c2 = a + segs + 1, d = c2 + 1;
      idx.push(a, b, c2, b, d, c2);   // outward-facing
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat(ctx, { color: '#ffffff', kind: 'ground', vertexColors: true, transparent: true }, grassTex));
    m.material.depthWrite = false;
    m.name = 'earthSkirt'; m.renderOrder = -1; m.userData.noShadow = true; group.add(m);
  }

  // ---- path ribbon on the terrain (cut where the bridge carries it) ----------------------------------
  {
    const pos = [], uv = [], col = [], idx = [];
    const cols = 7, step = 0.2, len = path.length || 40, n = Math.ceil(len / step);
    const white = new THREE.Color(1, 1, 1);
    let prevRow = -1;
    for (let i = 0; i <= n; i++) {
      const u = i / n, s = path.sample(u), sArc = u * len;
      const wob = 1 + 0.05 * Math.sin(sArc * 1.7) + 0.04 * Math.sin(sArc * 4.3 + 1);
      const half = (path.width / 2) * 1.08 * wob;
      if (layout.onBridge(s.x, s.z, 0.15)) { prevRow = -1; continue; }
      const row = pos.length / 3;
      for (let k = 0; k < cols; k++) {
        const a = (k / (cols - 1)) * 2 - 1, x = s.x + s.nx * a * half, z = s.z + s.nz * a * half;
        pos.push(x, T.height(x, z) + 0.035, z);
        uv.push(k / (cols - 1), sArc / 6.4);
        col.push(white.r, white.g, white.b);
      }
      if (prevRow >= 0) for (let k = 0; k < cols - 1; k++) {
        const a = prevRow + k, b = a + 1, c2 = row + k, d = c2 + 1;
        idx.push(a, c2, b, b, c2, d);
      }
      prevRow = row;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    // normals face up whichever way the strip was wound
    const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    const m = new THREE.Mesh(g, mat(ctx, { color: '#ffffff', kind: 'path', vertexColors: true, side: THREE.DoubleSide }, pathTex));
    m.material.polygonOffset = true; m.material.polygonOffsetFactor = -2; m.material.polygonOffsetUnits = -2;
    m.name = 'path'; m.receiveShadow = true; group.add(m);
  }

  // ---- creek water strip in its bed --------------------------------------------------------------------
  let water = null;
  {
    const P = st.pts, pos = [], uv = [], idx = [], col = [], COLS = [-1, -0.5, 0, 0.5, 1];
    let prev = -1, sArc = 0;
    for (let i = 0; i < P.length; i++) {
      if (i > 0) sArc += Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z);
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l;
      const x = P[i].x, z = P[i].z;
      // the strip stays in the bed inside the island: it narrows to a rounded end before the rim (no flat slab past
      // the bank), and every vertex outside the bed or under the path ribbon sinks below the ground (no z-fight)
      const edge = isl.radius(Math.atan2(z, x)) - Math.hypot(x, z);
      if (edge < 0.45) { prev = -1; continue; }
      const taper = Math.min(1, Math.max(0, (edge - 0.45) / 1.4)), tw = taper * taper * (3 - 2 * taper);
      const level = T.height(x, z) + 0.16;
      const row = pos.length / 3;
      for (const k of COLS) {
        const half = (st.half + 0.2) * Math.max(0.05, tw);
        const vx = x + nx * k * half, vz = z + nz * k * half, tv = T.height(vx, vz);
        let y = level;
        const nearPath = path.nearest(vx, vz).dist < path.width / 2 + 0.25 && !layout.onBridge(vx, vz, 0.05);
        if (nearPath || st.dist(vx, vz).d > st.half + 0.1) y = Math.min(level, tv - 0.06);
        pos.push(vx, y, vz);
        uv.push((k + 1) / 2, sArc / 3);
        col.push(1, 1, 1);
      }
      if (prev >= 0) for (let k = 0; k < COLS.length - 1; k++) { const a0 = prev + k, b0 = a0 + 1, c0 = row + k, d0 = c0 + 1; idx.push(a0, c0, b0, b0, c0, d0); }
      prev = row;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
    water = new THREE.Mesh(g, mat(ctx, { color: '#ffffff', kind: 'water', vertexColors: true, side: THREE.DoubleSide }, waterTex));
    water.name = 'creek'; water.receiveShadow = true; group.add(water);
  }

  // ---- arched plank bridge (deck top = layout.bridge.deckAt(along)) ---------------------------------
  let bridgeInfo = null;
  {
    const B = new kit.Builder();
    const woodA = lin('#9a7450'), woodB = lin('#7e5a40'), rail = lin('#6a4a36');
    const L0 = br.length, half = br.width / 2;
    const planks = Math.round(L0 / 0.21);
    const slope = (al) => (br.deckAt(al + 0.01) - br.deckAt(al - 0.01)) / 0.02;
    const box = new THREE.BoxGeometry(1, 1, 1);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    // local frame: z along the bridge, x across; world = rotate by br.rot about y, then translate
    const place = (al, ac, y, sx, sy, sz, tilt) => {
      e.set(-Math.atan(tilt), 0, 0); q.setFromEuler(e);
      p.set(ac, y, al); sc.set(sx, sy, sz);
      return m4.compose(p, q, sc).clone();
    };
    for (let i = 0; i < planks; i++) {
      const al = -L0 / 2 + (i + 0.5) * (L0 / planks), y = br.deckAt(al) - 0.03;
      const c = new THREE.Color().copy(woodA).lerp(woodB, R() * 0.7);
      B.add(box, place(al, (R() - 0.5) * 0.04, y, br.width * (0.96 + R() * 0.06), 0.06, L0 / planks - 0.03, slope(al)), c, kit.inset(kit.REG.wood));
    }
    // two stringers under the deck following the arch (segmented)
    const segN = 8;
    for (const sx of [-0.5, 0.5]) for (let i = 0; i < segN; i++) {
      const a0 = -L0 / 2 + (i / segN) * L0, a1 = a0 + L0 / segN, am = (a0 + a1) / 2;
      B.add(box, place(am, sx * (br.width - 0.2), br.deckAt(am) - 0.11, 0.1, 0.1, L0 / segN + 0.02, slope(am)), woodB, kit.inset(kit.REG.wood));
    }
    // rails both sides: posts + top rail
    const posts = 5;
    for (const side of [-1, 1]) {
      for (let i = 0; i < posts; i++) {
        const al = -L0 / 2 + 0.08 + (i / (posts - 1)) * (L0 - 0.16), y0 = br.deckAt(al);
        B.add(box, place(al, side * (half - 0.05), y0 + 0.27, 0.07, 0.6, 0.07, 0), rail, kit.WHITE_UV);
      }
      for (let i = 0; i < segN; i++) {
        const a0 = -L0 / 2 + 0.05 + (i / segN) * (L0 - 0.1), a1 = a0 + (L0 - 0.1) / segN, am = (a0 + a1) / 2;
        B.add(box, place(am, side * (half - 0.05), br.deckAt(am) + 0.56, 0.06, 0.06, (L0 - 0.1) / segN + 0.02, slope(am)), rail, kit.WHITE_UV);
        B.add(box, place(am, side * (half - 0.05), br.deckAt(am) + 0.3, 0.04, 0.04, (L0 - 0.1) / segN + 0.02, slope(am)), woodB, kit.WHITE_UV);
      }
    }
    const g = B.build();
    const mesh = new THREE.Mesh(g, mat(ctx, { color: '#ffffff', kind: 'wood', vertexColors: true }, kit.atlas));
    mesh.position.set(br.x, 0, br.z); mesh.rotation.y = br.rot;
    mesh.name = 'bridge'; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    box.dispose();
    bridgeInfo = mesh;
  }

  return {
    update(dt) {
      if (water) { waterTex.offset.y -= dt * 0.12; waterTex.offset.x = 0.02 * Math.sin(ctx.time.t * 0.7); }
    },
    check() {
      // deck top must meet layout.bridge.deckAt (the cat walks on groundY)
      let worst = 0;
      for (let i = 0; i <= 10; i++) {
        const al = -br.length / 2 + (i / 10) * br.length * 0.98 + br.length * 0.01;
        const x = br.x + br.tx * al, z = br.z + br.tz * al;
        worst = Math.max(worst, Math.abs(layout.groundY(x, z) - br.deckAt(al)));
      }
      return {
        invariants: [{ name: 'bridgeDeckMatchesLayout', ok: worst < 0.02, value: +worst.toFixed(3) }],
        info: { ground: { terrainTris: group.children[0]?.geometry.index.count / 3 } },
      };
    },
    dispose() { for (const t of owned) t.dispose(); },
  };
}
