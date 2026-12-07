// Lantern Hill: trees, bushes, shrubs, flower clusters and grass tufts (SCENE-BRIEF.md §2), all instanced.
// Round 2 look (Soyuzmultfilm 1969 backgrounds): crowns are naive lumpy discs turned to the diorama camera (flat
// cut-outs with hatching and dots from the atlas), one flat fill plus one flat shadow shape, trunks as tapered strokes.
// Wind: stateless gusts from wind-field.js (glsl-studies design, MIT) travel across the island as fronts; trees tilt about
// their base, flowers bob on their stems. Flowers near the cat open from buds over ~0.6 s and stay open
// (reveals-blending.md §11: arrive, never pop). Tall trees have a fade proxy for the follow camera.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { instanceGust, gustResponse, windTrait } from './wind-field.js';

const WIND_DIR = new THREE.Vector3(1, 0, 0.35).normalize();
const WIND_PERIOD = 5.5, WIND_STRENGTH = 0.65, WIND_FRONT = 11;   // metres between gust fronts

export function createPlants(ctx, root, kit) {
  const { layout } = ctx;
  const { Builder, REG, inset, WHITE_UV, lin, vnoise, mat, atlas, mulberry32, hashSeed } = kit;
  const camYaw = ctx.params.has('camyaw') && !Number.isNaN(+ctx.params.get('camyaw')) ? +ctx.params.get('camyaw') : 0.18;   // camera.js default
  const R = mulberry32(hashSeed(ctx.seed + ':plants'));
  const group = new THREE.Group(); group.name = 'plants'; root.add(group);
  const gd = ctx.quality.grassDensity ?? 1;
  const wave = [WIND_DIR.x / WIND_FRONT, 0, WIND_DIR.z / WIND_FRONT];
  const axis = new THREE.Vector3(WIND_DIR.z, 0, -WIND_DIR.x);   // rotating about it tilts +y toward the wind
  const fol = inset(REG.foliage);
  const sphUV = (gu, gv, x, y, z) => {
    const u = 0.5 + Math.atan2(z, x) / (2 * Math.PI), v = Math.min(1, Math.max(0, 0.5 + y * 0.5));
    return [fol[0] + (fol[2] - fol[0]) * u, fol[1] + (fol[3] - fol[1]) * v];
  };
  const shadeCol = (lo, hi, y0, y1) => (x, y) => {
    const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
    return new THREE.Color().copy(lin(lo)).lerp(lin(hi), t);
  };

  // one flat fill + one flat shadow shape (lower part, ragged edge): a step, not a gradient
  // three flat tones: a light cap (upper left), the fill, and one flat shadow shape below — steps, never ramps
  const HI = new THREE.Color(1.16, 1.15, 1.08);
  const twoTone = (shadow, edge = -0.25) => (x, y, z) => {
    const j = 0.12 * (vnoise(x * 3 + 5, z * 3, 9) - 0.5);
    if (y < edge + j) return lin(shadow);
    if (y > 0.38 + j && x < 0.15) return HI;
    return lin('#ffffff');
  };
  // flat normals turned to the diorama camera: the paint shader sees one lit direction, so the crown reads as a flat
  // cut-out (no lit-side gradient, no rim darkening); the ink outline still comes from depth
  const flatNormals = (g) => { const N = g.attributes.normal, n = new THREE.Vector3(0, 0.35, 1).normalize(); for (let i = 0; i < N.count; i++) N.setXYZ(i, n.x, n.y, n.z); return g; };
  // lumpy blob: an icosphere pushed in and out by smooth noise of the direction -> irregular, hand-cut silhouette
  const blob = (detail, amp, seed) => {
    let g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    g = mergeVertices(g);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const f = 1 + amp * (vnoise(x * 1.7 + y * 0.9 + 3, z * 1.7 - y * 1.1, seed) - 0.5) * 2;
      P.setXYZ(i, x * f, y * f, z * f);
    }
    g.computeVertexNormals();
    return g;
  };

  // ---- geometries (unit size, base or centre at origin) ---------------------------------------------
  const trunkGeo = new Builder().add(new THREE.CylinderGeometry(0.16, 0.55, 1, 5, 1).translate(0, 0.5, 0), null, lin('#ffffff'), WHITE_UV).build();
  const roundGeo = (() => {
    const b = new Builder(), col = twoTone('#a8b4c8', -0.3);
    b.add(blob(3, 0.13, 21), new THREE.Matrix4().makeScale(1, 0.94, 1), col, sphUV);
    b.add(blob(2, 0.15, 22), new THREE.Matrix4().makeTranslation(0.5, 0.38, 0.05).multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5)), col, sphUV);
    return flatNormals(b.build());
  })();
  const pineGeo = (() => {
    const b = new Builder();
    for (let i = 0; i < 5; i++) {
      const r = 1 - i * 0.18, y = 0.12 + i * 0.18, sx = (i % 2 ? 1 : -1) * 0.04;
      b.add(new THREE.ConeGeometry(r, 0.34, 7, 1), new THREE.Matrix4().makeTranslation(sx, y + 0.17, 0).multiply(new THREE.Matrix4().makeRotationZ(sx * 1.5)),
        (x, yy) => (yy < -0.1 ? lin('#a8b8c0') : x < -0.2 && yy > 0.02 ? new THREE.Color(1.14, 1.14, 1.08) : lin('#ffffff')), sphUV);
    }
    return flatNormals(b.build());
  })();
  const orangeGeo = flatNormals(new Builder().add(blob(2, 0.12, 23), null, twoTone('#c8b0a0', -0.3), sphUV).build());
  const bushGeo = flatNormals(new Builder().add(blob(2, 0.12, 24), null, twoTone('#a6b0c4', -0.2), sphUV).build());
  const shrubGeo = (() => {
    const b = new Builder(), col = twoTone('#bcc4b0', -0.2);
    b.add(blob(1, 0.12, 25), new THREE.Matrix4().makeTranslation(-0.3, 0, 0).multiply(new THREE.Matrix4().makeScale(0.7, 0.7, 0.7)), col, sphUV);
    b.add(blob(1, 0.12, 26), new THREE.Matrix4().makeTranslation(0.35, -0.05, 0.15).multiply(new THREE.Matrix4().makeScale(0.6, 0.6, 0.6)), col, sphUV);
    b.add(blob(1, 0.12, 27), new THREE.Matrix4().makeTranslation(0, 0.25, -0.2).multiply(new THREE.Matrix4().makeScale(0.55, 0.55, 0.55)), col, sphUV);
    return flatNormals(b.build());
  })();
  const stemGeo = new Builder().add(new THREE.CylinderGeometry(1, 1, 1, 3, 1, true).translate(0, 0.5, 0), null, lin('#ffffff'), WHITE_UV).build();
  const HEAD = {
    daisy: new Builder().add(new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2), null, (x, y, z) => (Math.hypot(x, z) < 0.3 ? lin('#d8a838') : lin('#ffffff')), WHITE_UV).build(),
    rose: (() => {
      const b = new Builder();
      b.add(new THREE.IcosahedronGeometry(1, 1), null, twoTone('#c8a8b0', -0.35), WHITE_UV);
      b.add(new THREE.IcosahedronGeometry(0.45, 0), new THREE.Matrix4().makeTranslation(0, 0.72, 0), lin('#ffffff'), WHITE_UV);
      return b.build();
    })(),
    lavender: (() => {
      const b = new Builder();
      for (let i = 0; i < 3; i++) b.add(new THREE.IcosahedronGeometry(1, 0), new THREE.Matrix4().makeTranslation(0, 0.3 + i * 0.6, 0).multiply(new THREE.Matrix4().makeScale(0.42 - i * 0.07, 0.4, 0.42 - i * 0.07)), lin('#ffffff'), WHITE_UV);
      return b.build();
    })(),
    buttercup: new Builder().add(new THREE.IcosahedronGeometry(1, 0), new THREE.Matrix4().makeScale(1, 0.7, 1), lin('#ffffff'), WHITE_UV).build(),
  };
  const tuftGeo = (() => {
    const b = new Builder(), col = (x, y) => (y < 0.4 ? lin('#6f8656') : lin('#97a86a'));
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.05, 0, 0, 0.05, 0, 0, 0.02, 1, 0.12], 3));
      blade.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
      blade.computeVertexNormals();
      b.add(blade, new THREE.Matrix4().makeRotationY((i / 3) * Math.PI * 2 + 0.3), col, WHITE_UV);
    }
    return b.build();
  })();

  // ---- materials ----------------------------------------------------------------------------------------
  const M = {
    trunk: mat(ctx, { color: '#6b5040', kind: 'wood', vertexColors: true }, atlas),
    crown: mat(ctx, { color: '#ffffff', kind: 'foliage', vertexColors: true }, atlas),
    flower: mat(ctx, { color: '#ffffff', kind: 'flower', vertexColors: true }),
    stem: mat(ctx, { color: '#647f4e', kind: 'foliage', vertexColors: true }),
    tuft: mat(ctx, { color: '#ffffff', kind: 'foliage', vertexColors: true, side: THREE.DoubleSide }),
  };

  // ---- trees ----------------------------------------------------------------------------------------------
  const tall = layout.trees.filter((t) => t.kind === 'round' || t.kind === 'pine' || t.kind === 'orange');
  const low = layout.trees.filter((t) => t.kind === 'bush' || t.kind === 'shrub');
  const crownCol = { round: ['#5a9490', '#4a7c8e', '#60968e', '#507f8e'], pine: ['#46766a', '#507f6e', '#48786a'], orange: ['#d99a50', '#cf8c48'] };
  const crownGeo = { round: roundGeo, pine: pineGeo, orange: orangeGeo };
  const trees = tall.map((t, i) => {
    const g = layout.terrain.height(t.x, t.z);
    const yaw = camYaw + (R() - 0.5) * 0.35;   // flat crowns face the diorama camera
    let trunkH, trunkR, cy, sc;
    if (t.kind === 'round') { trunkH = t.h - t.r * 1.5; trunkR = 0.08 + t.r * 0.02; cy = trunkH + t.r * 0.8; sc = [t.r, t.r, t.r * 0.55]; }
    else if (t.kind === 'pine') { trunkH = 0.9; trunkR = 0.1; cy = 0.45; sc = [t.r, t.h - 0.45, t.r * 0.6]; }
    else { trunkH = t.h - t.r * 1.5; trunkR = 0.055; cy = trunkH + t.r * 0.8; sc = [t.r, t.r * 1.05, t.r * 0.6]; }
    const list = crownCol[t.kind];
    return { t, i, base: new THREE.Vector3(t.x, g - 0.08, t.z), yaw, trunkH: trunkH + 0.08, trunkR, cy: cy + 0.08, sc, color: lin(list[Math.floor(R() * list.length)]), fade: 0, wid: 1000 + i, angle: 0 };
  });
  const trunks = new THREE.InstancedMesh(trunkGeo, M.trunk, trees.length); trunks.name = 'trunks';
  const crowns = {};
  for (const k of ['round', 'pine', 'orange']) {
    const n = trees.filter((tr) => tr.t.kind === k).length; if (!n) continue;
    const im = new THREE.InstancedMesh(crownGeo[k], M.crown, n); im.name = `crowns:${k}`;
    crowns[k] = { im, list: trees.filter((tr) => tr.t.kind === k) };
    crowns[k].list.forEach((tr, j) => { tr.slot = j; im.setColorAt(j, tr.color); });
  }
  const bushes = low.map((t, i) => {
    const g = layout.terrain.height(t.x, t.z), ry = (t.kind === 'bush' ? t.h : t.h * 0.9) / 2 * 1.05;
    const list = t.kind === 'bush' ? ['#48708a', '#527a8a', '#4a6e84', '#44687e'] : ['#a3b072', '#93a866', '#a8b47a'];
    return { t, base: new THREE.Vector3(t.x, g, t.z), cy: ry * 0.82, sc: t.kind === 'bush' ? [t.r, ry, t.r * 0.7] : [t.r * 0.9, ry * 1.1, t.r * 0.65], yaw: camYaw + (R() - 0.5) * 0.4, color: lin(list[Math.floor(R() * list.length)]), wid: 3000 + i };
  });
  const bushIM = new THREE.InstancedMesh(bushGeo, M.crown, Math.max(1, bushes.filter((b) => b.t.kind === 'bush').length)); bushIM.name = 'bushes';
  const shrubIM = new THREE.InstancedMesh(shrubGeo, M.crown, Math.max(1, bushes.filter((b) => b.t.kind === 'shrub').length)); shrubIM.name = 'shrubs';
  { let a = 0, b = 0; for (const bu of bushes) { if (bu.t.kind === 'bush') { bu.im = bushIM; bu.slot = a++; } else { bu.im = shrubIM; bu.slot = b++; } bu.im.setColorAt(bu.slot, bu.color); } bushIM.count = a; shrubIM.count = b; }
  for (const im of [trunks, bushIM, shrubIM, ...Object.values(crowns).map((c) => c.im)]) {
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; group.add(im);
  }

  // fade proxies for tall trees: hidden, shown only while the camera fades that tree (own transparent materials)
  const proxies = trees.map((tr) => {
    const g = new THREE.Group(); g.name = `${tr.t.id}:fade`;
    const tm = mat(ctx, { color: '#6b5040', kind: 'wood', vertexColors: true, transparent: true, opacity: 1 }, atlas);
    const cm = mat(ctx, { color: tr.color.getStyle(), kind: 'foliage', vertexColors: true, transparent: true, opacity: 1 }, atlas);
    const trunk = new THREE.Mesh(trunkGeo, tm), crown = new THREE.Mesh(crownGeo[tr.t.kind], cm);
    trunk.scale.set(tr.trunkR * 2, tr.trunkH, tr.trunkR * 2);
    crown.position.y = tr.cy; crown.scale.set(...tr.sc); crown.rotation.y = tr.yaw;
    g.add(trunk, crown); g.position.copy(tr.base);
    group.add(g);           // visible during main.js's compile; hidden on the first update
    tr.proxy = g; tr.pm = [tm, cm];
    return g;
  });

  // ---- flowers and tufts ------------------------------------------------------------------------------------
  const houseBox = (x, z, pad) => layout.houses.some((h) => {
    const dx = x - h.x, dz = z - h.z, c = Math.cos(h.rot), s = Math.sin(h.rot);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    return Math.abs(lx) < h.w / 2 + pad && Math.abs(lz) < h.d / 2 + pad + (lz > 0 ? 0.35 : 0);   // keep door steps clear
  });
  const houseDist = (x, z) => {
    let best = 99;
    for (const h of layout.houses) {
      const dx = x - h.x, dz = z - h.z, c = Math.cos(h.rot), s = Math.sin(h.rot);
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      best = Math.min(best, Math.hypot(Math.max(0, Math.abs(lx) - h.w / 2), Math.max(0, Math.abs(lz) - h.d / 2)));
    }
    return best;
  };
  const valid = (x, z) => {
    if (!layout.island.inside(x, z, 0.08)) return false;
    if (layout.path.nearest(x, z).dist < layout.path.width / 2 + 0.1) return false;
    if (layout.onBridge(x, z, 0.35)) return false;
    if (layout.stream.dist(x, z).d < layout.stream.half + 0.1) return false;
    if (houseBox(x, z, 0.08)) return false;
    for (const t of layout.trees) {
      const d = Math.hypot(x - t.x, z - t.z);
      if ((t.kind === 'bush' || t.kind === 'shrub') ? d < t.r * 0.8 : d < 0.3) return false;
    }
    for (const l of layout.lanterns) if (Math.hypot(x - l.x, z - l.z) < 0.3) return false;
    for (const f of layout.fish) if (Math.hypot(x - f.x, z - f.z) < 0.35) return false;
    return true;
  };
  const edgeDist = (x, z) => layout.island.radius(Math.atan2(z, x)) - Math.hypot(x, z);
  const weight = (x, z) => {
    const pd = layout.path.nearest(x, z).dist - layout.path.width / 2;
    let w = 0.16;
    if (pd > 0.1 && pd < 2.6) w += 1.0 * Math.exp(-(pd - 0.5) * 0.9);
    if (houseDist(x, z) < 1.6) w += 0.7;
    if (edgeDist(x, z) < 1.0) w += 0.5;
    return w;
  };

  const TYPES = ['daisy', 'rose', 'lavender', 'buttercup'];
  const TYPE_P = [0.3, 0.22, 0.18, 0.3];
  const HEAD_SIZE = { daisy: 0.065, rose: 0.07, lavender: 0.11, buttercup: 0.042 };
  const STEM = { daisy: [0.1, 0.18], rose: [0.32, 0.58], lavender: [0.18, 0.3], buttercup: [0.12, 0.22] };
  const COLORS = { daisy: ['#ece4d2', '#e8dfcc'], rose: ['#d98a8e', '#c55a54', '#e3a0a4', '#c45a62'], lavender: ['#8a78a8', '#7c6aa0', '#9482b0'], buttercup: ['#e3bf4a', '#dcb43c'] };
  const BUD = lin('#7a9456');
  const flowers = [];
  const target = Math.round(1500 * gd);
  for (let k = 0; k < 9000 && flowers.length < target; k++) {
    const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * 14.6, cx = Math.cos(a) * rr, cz = Math.sin(a) * rr;
    if (R() * 2 > weight(cx, cz)) continue;
    const rim = edgeDist(cx, cz) < 1.0;
    let roll = R(), type = 'daisy';
    for (let i = 0, acc = 0; i < 4; i++) { acc += TYPE_P[i]; if (roll < acc) { type = TYPES[i]; break; } }
    if (rim && type === 'rose') type = 'daisy';
    const n = 4 + Math.floor(R() * 7), spread = 0.22 + R() * 0.3;
    for (let j = 0; j < n && flowers.length < target; j++) {
      const x = cx + (R() - 0.5) * 2 * spread, z = cz + (R() - 0.5) * 2 * spread;
      if (!valid(x, z)) continue;
      const id = flowers.length, list = COLORS[type];
      flowers.push({
        type, x, z, y: layout.terrain.height(x, z) - 0.02, stemH: STEM[type][0] + R() * (STEM[type][1] - STEM[type][0]),
        size: HEAD_SIZE[type] * (0.8 + R() * 0.4), color: lin(list[Math.floor(R() * list.length)]),
        bud: R() < 0.55, p: 0, opening: false,
        lag: 0.035 * (windTrait(id, 0) - 0.5), gain: 0.82 + 0.36 * windTrait(id, 2), ph: windTrait(id, 1) * 6.283,
      });
    }
  }
  for (const f of flowers) if (!f.bud) f.p = 1;
  const stems = new THREE.InstancedMesh(stemGeo, M.stem, Math.max(1, flowers.length)); stems.name = 'stems';
  stems.count = flowers.length;
  const heads = {};
  for (const type of TYPES) {
    const list = flowers.filter((f) => f.type === type);
    const im = new THREE.InstancedMesh(HEAD[type], M.flower, Math.max(1, list.length)); im.name = `flowers:${type}`; im.count = list.length;
    list.forEach((f, j) => { f.slot = j; f.im = im; });
    heads[type] = im;
  }
  for (const im of [stems, ...Object.values(heads)]) { im.frustumCulled = false; im.userData.noShadow = true; group.add(im); }   // small props: no shadow pass (draw-call budget)
  const cTmp = new THREE.Color();
  const easeBack = (p) => { const c1 = 1.4, c3 = c1 + 1, q = p - 1; return 1 + c3 * q * q * q + c1 * q * q; };
  const headScale = (f) => 0.38 + 0.62 * easeBack(Math.min(1, f.p));
  const setHeadColor = (f) => { const e = Math.min(1, f.p); cTmp.copy(BUD).lerp(f.color, 0.3 + 0.7 * e * e); f.im.setColorAt(f.slot, cTmp); };
  for (const f of flowers) setHeadColor(f);

  // grass tufts, denser near the path and houses, plus loose strokes along the rim
  const tufts = [];
  const tuftTarget = Math.round(2200 * gd);
  for (let k = 0; k < 12000 && tufts.length < tuftTarget; k++) {
    let x, z;
    if (R() < 0.18) { const a = R() * 6.283, r = layout.island.radius(a) - 0.1 - R() * 0.35; x = Math.cos(a) * r; z = Math.sin(a) * r; }
    else { const a = R() * 6.283, rr = Math.sqrt(R()) * 14.6; x = Math.cos(a) * rr; z = Math.sin(a) * rr; if (R() * 1.6 > weight(x, z)) continue; }
    if (!valid(x, z)) continue;
    tufts.push({ x, z, y: layout.terrain.height(x, z) - 0.02, h: 0.13 + R() * 0.18, yaw: R() * 6.283, c: 0.82 + R() * 0.3 });
  }
  const tuftIM = new THREE.InstancedMesh(tuftGeo, M.tuft, Math.max(1, tufts.length)); tuftIM.name = 'tufts'; tuftIM.count = tufts.length;
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    tufts.forEach((t, i) => {
      e.set((R() - 0.5) * 0.3, t.yaw, (R() - 0.5) * 0.3); q.setFromEuler(e);
      m.compose(p.set(t.x, t.y, t.z), q, s.set(1, t.h, 1)); tuftIM.setMatrixAt(i, m);
      tuftIM.setColorAt(i, cTmp.setRGB(t.c, t.c * (0.95 + R() * 0.1), t.c));
    });
    tuftIM.frustumCulled = false; tuftIM.userData.noShadow = true; group.add(tuftIM);
  }

  // ---- wind ------------------------------------------------------------------------------------------------
  // Flowers read a table of the template's gust response over one 3-gust envelope cycle (no allocation per frame).
  const TAB = 600, bendTab = new Float32Array(TAB);
  for (let i = 0; i < TAB; i++) {
    const c = (i / TAB) * 3, env = 0.84 + 0.16 * Math.cos((2 * Math.PI / 3) * c);
    bendTab[i] = gustResponse(c * WIND_PERIOD, WIND_PERIOD, WIND_STRENGTH * env).bend;
  }
  const bendAt = (cycles) => {
    let c = cycles % 3; if (c < 0) c += 3;
    const f = (c / 3) * TAB, i = Math.floor(f), t = f - i;
    return bendTab[i % TAB] * (1 - t) + bendTab[(i + 1) % TAB] * t;
  };

  const m4 = new THREE.Matrix4(), r4 = new THREE.Matrix4(), v3 = new THREE.Vector3(), sc3 = new THREE.Vector3();
  const anchor = [0, 0, 0];
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  let proxiesHidden = false;

  function treeAngle(tr, t, k) {
    anchor[0] = tr.base.x; anchor[1] = tr.base.y; anchor[2] = tr.base.z;
    const g = instanceGust(t, WIND_PERIOD, WIND_STRENGTH, anchor, wave, tr.wid);
    return g.bend * k + g.flex * 0.008;
  }
  function placeTree(tr, a) {
    // trunk
    r4.makeRotationAxis(axis, a);
    m4.makeScale(tr.trunkR * 2, tr.trunkH, tr.trunkR * 2).premultiply(r4).setPosition(tr.base);
    trunks.setMatrixAt(tr.i, tr.fade > 0.001 ? ZERO : m4);
    // crown: yaw, scale, lift, then tilt about the base
    m4.makeScale(tr.sc[0], tr.sc[1], tr.sc[2]).premultiply(r4.makeRotationY(tr.yaw)).premultiply(r4.makeTranslation(0, tr.cy, 0));
    m4.premultiply(r4.makeRotationAxis(axis, a)).premultiply(r4.makeTranslation(tr.base.x, tr.base.y, tr.base.z));
    crowns[tr.t.kind].im.setMatrixAt(tr.slot, tr.fade > 0.001 ? ZERO : m4);
    tr.proxy.position.copy(tr.base);
    tr.proxy.setRotationFromAxisAngle(axis, a);
  }
  const K_TREE = { round: 0.1, pine: 0.07, orange: 0.13 };

  function pose(dt, t) {
    for (const tr of trees) { tr.angle = treeAngle(tr, t, K_TREE[tr.t.kind]); placeTree(tr, tr.angle); }
    trunks.instanceMatrix.needsUpdate = true;
    for (const c of Object.values(crowns)) c.im.instanceMatrix.needsUpdate = true;
    for (const bu of bushes) {
      anchor[0] = bu.base.x; anchor[1] = bu.base.y; anchor[2] = bu.base.z;
      const a = instanceGust(t, WIND_PERIOD, WIND_STRENGTH, anchor, wave, bu.wid).bend * 0.035;
      m4.makeScale(bu.sc[0], bu.sc[1], bu.sc[2]).premultiply(r4.makeRotationY(bu.yaw)).premultiply(r4.makeTranslation(0, bu.cy, 0));
      m4.premultiply(r4.makeRotationAxis(axis, a)).premultiply(r4.makeTranslation(bu.base.x, bu.base.y, bu.base.z));
      bu.im.setMatrixAt(bu.slot, m4);
    }
    bushIM.instanceMatrix.needsUpdate = true; shrubIM.instanceMatrix.needsUpdate = true;

    // flowers: bloom near the cat, bob in the gusts
    const cat = ctx.state.cat, cyc0 = t / WIND_PERIOD;
    let colorsDirty = false;
    for (let i = 0; i < flowers.length; i++) {
      const f = flowers[i];
      if (f.bud && f.p < 1) {
        if (!f.opening && cat && Math.hypot(cat.x - f.x, cat.z - f.z) < 2.5) f.opening = true;
        if (f.opening) { f.p = Math.min(1, f.p + dt / 0.6); setHeadColor(f); colorsDirty = true; }
      }
      const cycles = cyc0 - (f.x * wave[0] + f.z * wave[2]) - f.lag;
      const a = bendAt(cycles) * f.gain * (0.25 + f.stemH * 1.1) + 0.025 * Math.sin(t * 2.3 + f.ph);
      r4.makeRotationAxis(axis, a);
      m4.copy(r4).scale(sc3.set(0.012, f.stemH, 0.012)).setPosition(f.x, f.y, f.z);
      stems.setMatrixAt(i, m4);
      const sa = Math.sin(a), ca = Math.cos(a);
      v3.set(f.x + WIND_DIR.x * sa * f.stemH, f.y + ca * f.stemH, f.z + WIND_DIR.z * sa * f.stemH);
      const s = f.size * headScale(f);
      m4.copy(r4).scale(sc3.set(s, s, s)).setPosition(v3);
      f.im.setMatrixAt(f.slot, m4);
    }
    stems.instanceMatrix.needsUpdate = true;
    for (const im of Object.values(heads)) { im.instanceMatrix.needsUpdate = true; if (colorsDirty && im.instanceColor) im.instanceColor.needsUpdate = true; }
  }
  pose(0, 0);     // proxies stay visible until the first real step (see update)
  function update(dt, t) {
    // keep the proxies drawn through main.js's ready frames (step(0) + renders), after lights.js has set the shadow
    // flags, so their final program is compiled before programsAtReady; hide them on the first real step
    if (!proxiesHidden && dt > 0) { for (const tr of trees) tr.proxy.visible = tr.fade > 0.001; proxiesHidden = true; }
    pose(dt, t);
  }

  // ---- occluders: one per tall tree ----------------------------------------------------------------------
  const occluders = trees.filter((tr) => tr.t.h >= 2.4).map((tr) => ({
    id: tr.t.id, object3d: tr.proxy,
    setFade(a) {
      a = Math.min(1, Math.max(0, +a || 0)); tr.fade = a;
      tr.proxy.visible = a > 0.001;
      for (const m of tr.pm) { m.opacity = 1 - 0.82 * a; m.depthWrite = a < 0.5; }
      placeTree(tr, tr.angle);
      trunks.instanceMatrix.needsUpdate = true; crowns[tr.t.kind].im.instanceMatrix.needsUpdate = true;
    },
  }));

  return {
    occluders,
    update,
    check() {
      const floating = [];
      for (const tr of trees) if (tr.base.y > layout.terrain.height(tr.t.x, tr.t.z) + 0.05) floating.push(tr.t.id);
      for (const bu of bushes) {
        const bottom = bu.base.y + bu.cy - bu.sc[1] * (bu.t.kind === 'bush' ? 1 : 0.75);
        if (bottom > layout.terrain.height(bu.t.x, bu.t.z) + 0.05) floating.push(bu.t.id);
      }
      let fl = 0; for (const f of flowers) if (f.y > layout.terrain.height(f.x, f.z) + 0.05) fl++;
      const opened = flowers.filter((f) => f.bud && f.p >= 1).length;
      return {
        invariants: [
          { name: 'floating:plants', ok: floating.length === 0 && fl === 0, value: fl ? [...floating, `${fl} flowers`] : floating },
          { name: 'flowersOnPath', ok: flowers.every((f) => layout.path.nearest(f.x, f.z).dist >= layout.path.width / 2), value: flowers.filter((f) => layout.path.nearest(f.x, f.z).dist < layout.path.width / 2).length },
        ],
        info: { plants: { tallTrees: trees.length, bushes: bushes.length, flowers: flowers.length, buds: flowers.filter((f) => f.bud).length, budsOpened: opened, tufts: tufts.length } },
      };
    },
    dispose() {
      for (const m of Object.values(M)) m.dispose();
      for (const tr of trees) for (const m of tr.pm) m.dispose();
    },
  };
}
