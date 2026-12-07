// Lantern Hill: the little fish the cat picks up (layout.fish; game.js owns ctx.state.fish and emits 'fish:picked').
// Khitruk-style flat painted fish: a chubby leaf-shaped body, a dorsal fin, a forked tail, one dot eye, a few gouache
// marks, a pale cream rim and a dark-brown outline around it (a cut-out sticker), so they pop off the grass at dusk and
// at night. Round 5: 0.54 m long, turned side-on to the follow camera and propped up toward it (belly on the grass,
// back up) so the projected height reads on a phone too. Two instanced meshes (silver-blue / orange-pink), 2 draw calls.
// Motion is f(t): a gentle bob and, every few seconds, a little flip; on pick a quick hop-and-vanish (0.3 s).
import * as THREE from 'three';

const LEN = 0.54;                 // nose to tail tip, metres (round 4: 0.36, too small on a phone)
const LEAN = 0.8;                 // rad the flat fish is propped up toward the camera (round 4: 0.32)
const RIM_K = 1.13, INK_K = 1.22; // cream rim and dark outline, as scales of the body shape
const PALETTES = [
  { body: '#9fb6c6', belly: '#c9d6dc', fin: '#7f98ae' },   // silver-blue
  { body: '#e2a08a', belly: '#efc6ae', fin: '#cc8270' },   // orange-pink
];
const RIM = '#f4e7c8';           // pale warm rim (below the paper value)
const INK = '#3a2a22';           // dark-brown outline, the same ink as the set pieces

export function createFish(ctx, root, kit) {
  const { layout } = ctx;
  const { Builder, lin, mat, canvas, toTex, rgba, mulberry32, hashSeed } = kit;
  const R = mulberry32(hashSeed(ctx.seed + ':fish'));
  const group = new THREE.Group(); group.name = 'fish'; root.add(group);

  // ---- painted marks: grey-scale texture (white = the vertex colour), eye, gill arc, scale ticks, fin lines --------
  const tex = (() => {
    const W = 256, H = 128, c = canvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    // u: 0 = tail tip, 1 = nose; v: 0 = belly side, 1 = back side (shape coords mapped below)
    const X = (u) => u * W, Y = (v) => (1 - v) * H;
    for (let i = 0; i < 14; i++) {        // scale ticks: small arcs in rows
      const u = 0.38 + R() * 0.38, v = 0.3 + R() * 0.45;
      g.strokeStyle = rgba(70, 70, 90, 0.5); g.lineWidth = 2;
      g.beginPath(); g.arc(X(u), Y(v), 5, -0.9, 0.9); g.stroke();
    }
    g.strokeStyle = rgba(60, 50, 60, 0.7); g.lineWidth = 3;          // gill arc
    g.beginPath(); g.arc(X(0.8), Y(0.5), 15, -1.1, 1.1); g.stroke();
    for (let i = 0; i < 4; i++) {          // tail fin lines
      g.strokeStyle = rgba(70, 70, 90, 0.45); g.lineWidth = 2;
      g.beginPath(); g.moveTo(X(0.22), Y(0.5)); g.lineTo(X(0.02), Y(0.2 + i * 0.2)); g.stroke();
    }
    g.fillStyle = rgba(250, 245, 230, 1); g.beginPath(); g.arc(X(0.88), Y(0.6), 9, 0, Math.PI * 2); g.fill();   // eye white
    g.fillStyle = rgba(30, 24, 30, 1); g.beginPath(); g.arc(X(0.89), Y(0.6), 5.5, 0, Math.PI * 2); g.fill();    // eye dot
    return toTex(c);
  })();

  // ---- shape (xy plane, nose +x, back +y), laid flat later ------------------------------------------------------
  const bodyShape = (k = 1) => {
    const s = new THREE.Shape(), L = LEN * k, nose = L * 0.5, joint = -L * 0.22, tail = -L * 0.5, hh = L * 0.22;
    s.moveTo(nose, 0);
    s.quadraticCurveTo(nose * 0.7, hh * 1.1, L * 0.12, hh * 1.02);    // back
    s.quadraticCurveTo(L * 0.04, hh * 1.6, -L * 0.06, hh * 1.5);       // dorsal fin
    s.quadraticCurveTo(-L * 0.08, hh * 1.1, -L * 0.12, hh * 0.85);
    s.quadraticCurveTo(joint * 0.8, hh * 0.6, joint, hh * 0.18);
    s.lineTo(tail, hh * 0.95);                                          // upper tail lobe
    s.quadraticCurveTo(tail + L * 0.06, 0, tail, -hh * 0.95);           // forked tail edge
    s.lineTo(joint, -hh * 0.18);
    s.quadraticCurveTo(joint * 0.6, -hh * 0.8, 0, -hh * 0.9);          // belly
    s.quadraticCurveTo(nose * 0.6, -hh * 1.1, nose, 0);
    return s;
  };
  const uvOf = (x, y) => [x / LEN + 0.5, y / (LEN * 0.56) + 0.5];
  const HH = LEN * 0.22;
  const lay = new THREE.Matrix4().makeRotationX(-Math.PI / 2);          // xy → lying on the ground, back toward -z
  const geos = PALETTES.map((p) => {
    const b = new Builder();
    // dark ink outline, then a pale cream rim, then the body: three flat layers stacked along the plane's normal
    b.add(new THREE.ShapeGeometry(bodyShape(INK_K), 8), new THREE.Matrix4().makeTranslation(0, -0.012, 0).multiply(lay), lin(INK), (gu, gv, x, y) => [0.5, 0.95]);
    b.add(new THREE.ShapeGeometry(bodyShape(RIM_K), 8), new THREE.Matrix4().makeTranslation(0, -0.006, 0).multiply(lay), lin(RIM), (gu, gv, x, y) => [0.5, 0.95]);
    // body: flat fill, a lighter belly band and darker fins (flat steps, not ramps)
    b.add(new THREE.ShapeGeometry(bodyShape(1), 12), lay, (x, y) => (x < -LEN * 0.22 || y > HH * 1.08 ? lin(p.fin) : y < -LEN * 0.05 ? lin(p.belly) : lin(p.body)), (gu, gv, x, y) => uvOf(x, y));
    return b.build();
  });
  // outline points of the ink layer in the fish's local frame (lying flat, before yaw / lean): measurement and grounding
  const OUTLINE = bodyShape(INK_K).getPoints(6).map((pt) => [pt.x, 0, -pt.y]);   // lay: (x, y) → (x, 0, -y)
  const camYaw = ctx.params.has('camyaw') && !Number.isNaN(+ctx.params.get('camyaw')) ? +ctx.params.get('camyaw') : 0.18;
  // lean axis = the follow camera's right vector; the fish's back (local -z) faces away from the camera, so the lean
  // lifts the back and keeps the belly on the grass
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw)), LEAN);
  const rq = new THREE.Quaternion(), re = new THREE.Euler(), v = new THREE.Vector3();
  const restQuat = (x, out) => { re.set(0, x.yaw, 0, 'YXZ'); return out.setFromEuler(re).premultiply(tilt); };
  const mats = PALETTES.map(() => {
    const m = mat(ctx, { color: '#ffffff', kind: 'flower', vertexColors: true, side: THREE.DoubleSide }, tex);
    return m;
  });

  const fish = layout.fish.map((f, i) => ({
    f, i, pal: i % 2, yaw: camYaw + (R() - 0.5) * 0.7, mirror: R() < 0.5 ? -1 : 1, phase: R() * 10, period: 2.8 + R() * 1.6,
    y: layout.terrain.height(f.x, f.z), pickT: -1, gone: ctx.state.fish.has(f.id),
  }));
  // rest pose (no bob / flip): find the lift that sets the lowest outline point 1 cm above the terrain under it
  for (const x of fish) {
    restQuat(x, rq);
    let lift = -1e9;
    for (const [px, , pz] of OUTLINE) {
      v.set(px * x.mirror, 0, pz).applyQuaternion(rq);
      lift = Math.max(lift, layout.terrain.height(x.f.x + v.x, x.f.z + v.z) - v.y);
    }
    x.y = lift + 0.01;
  }
  const ims = PALETTES.map((_, k) => {
    const list = fish.filter((x) => x.pal === k);
    const im = new THREE.InstancedMesh(geos[k], mats[k], Math.max(1, list.length));
    im.name = `fish:${k}`; im.count = list.length; im.frustumCulled = false;
    im.userData.noShadow = true;
    list.forEach((x, j) => { x.im = im; x.slot = j; });
    group.add(im);
    return im;
  });

  const offPick = ctx.events.on('fish:picked', ({ id }) => { const x = fish.find((q) => q.f.id === id); if (x && x.pickT < 0 && !x.gone) x.pickT = 0; });

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function pose(x, t) {
    // a picked fish (from the save) that never animated is simply hidden
    if (ctx.state.fish.has(x.f.id) && x.pickT < 0 && !x.gone) x.gone = true;
    if (x.gone) { x.im.setMatrixAt(x.slot, ZERO); return; }
    const c = ((t + x.phase) % x.period) / x.period;
    let hop = 0, roll = 0, sc = 1;
    if (c < 0.16) { const k = c / 0.16; hop = Math.sin(Math.PI * k) * 0.1; roll = Math.sin(2 * Math.PI * k) * 0.7; }   // a little flip
    const bob = 0.012 * Math.sin(t * 2.4 + x.phase);
    let yaw = x.yaw + 0.12 * Math.sin(t * 1.3 + x.phase);
    if (x.pickT >= 0) {                     // hop-and-vanish
      const k = Math.min(1, x.pickT / 0.3);
      hop = Math.sin(Math.PI * Math.min(1, k * 1.2)) * 0.35; roll = k * 4; yaw += k * 3; sc = 1 - k * k;
      if (k >= 1) { x.gone = true; x.im.setMatrixAt(x.slot, ZERO); return; }
    }
    e.set(0, yaw, roll, 'YXZ'); q.setFromEuler(e);
    q.premultiply(tilt);                    // lean the flat fish a little toward the diorama camera so it reads
    m4.compose(p.set(x.f.x, x.y + Math.max(0, bob) + hop, x.f.z), q, s.set(sc * x.mirror, sc, sc));
    x.im.setMatrixAt(x.slot, m4);
  }
  for (const x of fish) pose(x, 0);

  // fish in view from the default follow camera at ready
  let inViewAtStart = -1;
  const offReady = ctx.events.on('ready', () => { inViewAtStart = fish.filter((x) => !x.gone && ctx.inView?.(x.f.x, x.y + 0.08, x.f.z)).length; });

  function screenHeightPx(x) {
    // projected height of the real outline (ink layer) of the fish in its rest pose (no bob, no flip), scaled to 1080p
    const H = ctx.renderer.domElement.clientHeight || 1080, scale = 1080 / H;
    let lo = 1e9, hi = -1e9;
    restQuat(x, rq);
    for (const [px, py0, pz] of OUTLINE) {
      v.set(px * x.mirror, py0, pz).applyQuaternion(rq).add(p.set(x.f.x, x.y, x.f.z)).project(ctx.camera);
      const py = (1 - v.y) * 0.5 * H; lo = Math.min(lo, py); hi = Math.max(hi, py);
    }
    return (hi - lo) * scale;
  }
  function groundGap(x) {
    // lowest outline point above the terrain under it, rest pose (negative = sunk)
    restQuat(x, rq);
    let gap = 1e9;
    for (const [px, py0, pz] of OUTLINE) {
      v.set(px * x.mirror, py0, pz).applyQuaternion(rq);
      gap = Math.min(gap, x.y + v.y - layout.terrain.height(x.f.x + v.x, x.f.z + v.z));
    }
    return gap;
  }

  return {
    update(dt, t) {
      for (const x of fish) { if (x.pickT >= 0 && !x.gone) x.pickT += dt; pose(x, t); }
      for (const im of ims) im.instanceMatrix.needsUpdate = true;
    },
    check() {
      const picked = fish.filter((x) => ctx.state.fish.has(x.f.id)).length;
      const animating = fish.filter((x) => x.pickT >= 0 && !x.gone).length;
      const drawn = fish.filter((x) => !x.gone).length;
      const inView = fish.filter((x) => !x.gone && ctx.inView?.(x.f.x, x.y + 0.08, x.f.z));
      // brief §5: ≥ 8 px at 1080p in the FOLLOW view, for the fish near the cat (the ones the player is looking for);
      // the top / front / close views and far fish are not held to it
      const followView = !ctx.cameraOverride && (ctx.params.get('view') || 'hero') === 'hero';
      const c = ctx.state.cat;
      const near = followView ? inView.filter((x) => Math.hypot(x.f.x - c.x, x.f.z - c.z) <= 8) : [];
      const heights = near.map(screenHeightPx);
      const minH = heights.length ? Math.min(...heights) : null;
      const floating = fish.filter((x) => !x.gone && x.pickT < 0 && groundGap(x) > 0.05).map((x) => x.f.id);
      return {
        invariants: [
          { name: 'fishVisible', ok: drawn - animating === layout.fish.length - picked, value: drawn },
          { name: 'fishInFrustumAtStart', ok: inViewAtStart >= 1, value: inViewAtStart },
          { name: 'fishScreenHeightPx', ok: minH === null || minH >= 8, value: minH === null ? null : +minH.toFixed(1) },
          { name: 'floating:fish', ok: floating.length === 0, value: floating },
        ],
        info: { fish: { total: layout.fish.length, drawn, picked, inView: inView.length, lengthM: LEN, nearHeightsPx: heights.map((h) => +h.toFixed(1)) } },
      };
    },
    dispose() { offPick(); offReady(); tex.dispose(); for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); },
  };
}
