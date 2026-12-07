// Creekside Forge: a mallard drake on the creek (B2 Water). Small on screen, so a simple but true-to-species body in
// code: chestnut breast, pale grey vermiculated flanks, grey-brown back, black rear with the curled tail feathers, white
// tail fringe, white neck ring, glossy green head, yellow bill with a dark nail, blue speculum. It swims the
// layout.duckPath loop at a slow cruise (pose shared with the wake in water.js), bobs and pitches gently with the paddle
// stroke, and quacks now and then (`duck:quack`). Floats with its waterline at creek.waterY (draft ~6 cm).
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { makeDuckPath, duckSpeed } from './water/common.js';

const lin = (hex) => { const c = parseInt(hex.slice(1), 16); const s = [(c >> 16) & 255, (c >> 8) & 255, c & 255].map((v) => v / 255);
  return s.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// albedo (linear), from typical mallard drake plumage
const COL = {
  breast: lin('#5a2e1c'), flank: lin('#a8a49a'), back: lin('#6b6255'), rear: lin('#141414'), tailWhite: lin('#d9d6cc'),
  neckRing: lin('#e4e2dc'), head: lin('#0e3a22'), bill: lin('#c8b23e'), nail: lin('#2a2418'), eye: lin('#120c08'),
  speculum: lin('#2b2f86'), belly: lin('#b9b4a8'), foot: lin('#d46a1e'),
};

function colorize(geo, fn) {
  const p = geo.attributes.position, n = p.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const c = fn(p.getX(i), p.getY(i), p.getZ(i)); col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2]; }
  geo.setAttribute('color', new THREE_ref.BufferAttribute(col, 3));
  return geo;
}
let THREE_ref = null;

function buildDuckGeometry(THREE) {
  THREE_ref = THREE;
  const parts = [];
  const strip = (g) => { g.deleteAttribute('uv'); return g; };
  // body: ellipsoid, length 0.40 (local +z forward), width 0.20, height 0.17; centre 3 cm above the waterline
  {
    const g = strip(new THREE.SphereGeometry(1, 28, 18));
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const front = z > 0 ? 1 : 0;
      // fuller breast, tapering stern that lifts a little to the tail
      const w = 0.1 * (1 - 0.18 * Math.max(0, -z) ** 2) * (1 + 0.06 * front * (1 - z));
      const h = 0.085 * (1 - 0.2 * Math.max(0, -z) ** 3);
      x *= w; y = y * h + (z < -0.5 ? (-z - 0.5) * 0.05 : 0); z *= 0.2;
      p.setXYZ(i, x, y + 0.03, z);
    }
    g.computeVertexNormals();
    colorize(g, (x, y, z) => {
      const yy = y - 0.03;
      let c = COL.flank;
      // fine vermiculation on the flanks
      const verm = 0.5 + 0.5 * Math.sin(z * 260 + Math.sin(y * 300) * 2.0);
      c = mixc(c, COL.back, 0.18 * verm);
      if (yy > 0.045) c = mixc(c, COL.back, smooth(0.045, 0.07, yy));
      if (z > 0.08) c = mixc(c, COL.breast, smooth(0.08, 0.13, z) * smooth(-0.04, 0.0, yy));
      if (yy < -0.035) c = mixc(c, COL.belly, smooth(-0.035, -0.06, yy));
      if (z < -0.12) c = mixc(c, COL.rear, smooth(-0.12, -0.15, z));
      if (z < -0.175) c = mixc(c, COL.tailWhite, smooth(-0.175, -0.195, z) * smooth(0.0, 0.03, yy));
      // speculum: a small blue band on the folded wing, upper side towards the rear
      if (Math.abs(x) > 0.055 && yy > 0.038 && yy < 0.05 && z < -0.05 && z > -0.085) c = COL.speculum;
      return c;
    });
    parts.push(g);
  }
  // neck: tapered cylinder from the breast top up to the head
  {
    const g = strip(new THREE.CylinderGeometry(0.03, 0.038, 0.1, 14, 4, true));
    g.rotateX(-0.35); g.translate(0, 0.115, 0.125);
    colorize(g, (x, y) => (y < 0.098 && y > 0.088 ? COL.neckRing : y < 0.088 ? COL.breast : COL.head));
    parts.push(g);
  }
  // head
  {
    const g = strip(new THREE.SphereGeometry(0.042, 18, 12));
    g.scale(0.9, 0.95, 1.15); g.translate(0, 0.175, 0.15);
    colorize(g, () => COL.head);
    parts.push(g);
  }
  // bill: flattened, tapering wedge
  {
    const g = strip(new THREE.CylinderGeometry(0.012, 0.02, 0.055, 10, 1));
    g.rotateX(Math.PI / 2); g.scale(1.35, 0.55, 1); g.rotateX(0.25); g.translate(0, 0.162, 0.212);
    colorize(g, (x, y, z) => (z > 0.232 ? COL.nail : COL.bill));
    parts.push(g);
  }
  // eyes
  for (const s of [-1, 1]) {
    const g = strip(new THREE.SphereGeometry(0.006, 8, 6));
    g.translate(s * 0.033, 0.185, 0.17);
    colorize(g, () => COL.eye);
    parts.push(g);
  }
  // curled black tail feathers (drake curl) and the tail fan
  {
    const g = strip(new THREE.TorusGeometry(0.014, 0.004, 6, 10, Math.PI * 1.3));
    g.rotateY(Math.PI / 2); g.translate(0, 0.1, -0.17);
    colorize(g, () => COL.rear);
    parts.push(g);
    const fan = strip(new THREE.SphereGeometry(1, 10, 6));
    fan.scale(0.045, 0.012, 0.05); fan.rotateX(-0.35); fan.translate(0, 0.072, -0.205);
    colorize(fan, (x, y, z) => (z < -0.22 ? COL.tailWhite : COL.rear));
    parts.push(fan);
  }
  const geo = BufferGeometryUtils.mergeGeometries(parts, false);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  return geo;
}

function buildFeet(THREE) {
  // two orange webbed feet under the water, paddling (seen through shallow clear water only)
  const g = new THREE.ConeGeometry(0.025, 0.05, 3, 1);
  g.rotateX(Math.PI / 2); g.scale(1, 0.15, 1);
  const p = g.attributes.position, col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) col.set(COL.foot, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function create(ctx) {
  const { THREE, layout } = ctx;
  const C = layout.creek;
  const geo = buildDuckGeometry(THREE);
  const mat = ctx.materials.register('duckPlumage', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 }), ['feather', 'organic']);
  // head gloss: a feather surface with structural green sheen is glossier than the body
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.38, step(0.5, vColor.g / max(vColor.r + vColor.b, 0.002) * 0.25));');
  };
  mat.customProgramCacheKey = () => 'duckPlumage-v1';

  const root = new THREE.Group(); root.name = 'duck';
  const body = new THREE.Mesh(geo, mat); body.castShadow = true; body.receiveShadow = true;
  root.add(body);
  const footGeo = buildFeet(THREE);
  const footMat = ctx.materials.register('duckFeet', new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), ['organic']);
  const feet = [-1, 1].map((s) => { const m = new THREE.Mesh(footGeo, footMat); m.position.set(s * 0.04, -0.06, -0.03); root.add(m); return m; });
  ctx.scene.add(root);
  ctx.claim('duck', root);

  const U = duckSpeed(layout);
  const path = makeDuckPath(layout, U);
  // quack schedule: a fixed, seeded list of times (stateless: the same seed quacks at the same moments)
  const rq = ctx.rng('duck-quack');
  const quacks = []; for (let t = 6 + rq() * 10; t < 3600; t += 18 + rq() * 30) quacks.push(t);
  let qi = 0, lastT = -1, quackCount = 0;
  let lean = 0;

  function place(t) {
    const d = path.pose(t);
    const stroke = Math.sin(t * 2 * Math.PI * 1.3);              // paddle cadence ~1.3 Hz
    const bob = 0.0035 * Math.sin(t * 2 * Math.PI * 0.55 + 0.7) + 0.0012 * stroke;
    root.position.set(d.x, C.waterY + bob, d.z);
    lean = d.turn * 0.12;
    root.rotation.set(0.025 * stroke * 0.3 + 0.01 * Math.sin(t * 1.9), d.heading, -lean, 'YXZ');
    // the head bobs forward and back a little with each stroke; feet paddle in opposition
    feet[0].rotation.x = 0.6 * stroke; feet[1].rotation.x = -0.6 * stroke;
    return d;
  }
  place(ctx.time.t);

  return {
    root,
    update(dt, t) {
      place(t);
      // quacks: only when time moves forward in small steps (no burst when a test jumps the clock)
      if (t < lastT) { qi = quacks.findIndex((q) => q > t); if (qi < 0) qi = quacks.length; }
      else if (t - lastT < 0.5) {
        while (qi < quacks.length && quacks[qi] <= t) {
          ctx.events.emit('duck:quack', { x: root.position.x, y: root.position.y + 0.15, z: root.position.z, count: 1 + ((qi * 7) % 3) });
          quackCount++; qi++;
        }
      } else { while (qi < quacks.length && quacks[qi] <= t) qi++; }
      lastT = t;
    },
    check() {
      const p = root.position, n = C.nearest(p.x, p.z);
      const dy = p.y - C.waterY;
      const on = Math.abs(dy) <= 0.02 && n.edge < -0.1;
      return {
        invariants: [{ name: 'duckOnWater', ok: on, value: on }],
        info: { pos: [+p.x.toFixed(2), +p.y.toFixed(3), +p.z.toFixed(2)], dyFromWater: +dy.toFixed(4), edgeM: +n.edge.toFixed(2), speed: U, quacks: quackCount, tris: geo.attributes.position.count / 3 },
      };
    },
    dispose() { ctx.scene.remove(root); geo.dispose(); footGeo.dispose(); mat.dispose(); footMat.dispose(); },
  };
}
