// Template of scenewright-animation (templates/cloth.js); demos/08-character-control/js/cloth.js is the same file. Free to use (MIT).
// cloth.js — a long knitted scarf: a rigid collar on the chest bone plus two simulated tails (Verlet strips) that
// collide with capsules built from the skeleton. Fixed 120 Hz substeps so the result does not depend on frame rate.
import { makeCloth, clothStep, clothPenetrations } from './anim-core.js';

export class Scarf {
  // rig: CharacterRig; opts: {colors: [a, b], neckY, radius, tails: [{len, width, anchor:[x,y,z] (character space)}]}
  constructor(THREE, rig, scene, opts) {
    this.T = THREE; this.rig = rig; this.opts = opts;
    const bone = rig.bones.upperChest;
    // collar: a squashed torus, child of the chest bone, placed from character-space numbers at bind time
    const collarGeo = new THREE.TorusGeometry(opts.radius, opts.tube, 10, 28);
    collarGeo.rotateX(Math.PI / 2);
    collarGeo.scale(1, 1, opts.squashZ ?? 0.9);
    this.mat = makeKnitMaterial(THREE, opts.colors);
    this.collar = new THREE.Mesh(collarGeo, this.mat);
    this.collar.castShadow = true;
    const c = new THREE.Vector3(0, opts.neckY, opts.neckZ ?? -0.04);
    attachAt(THREE, rig, bone, this.collar, c, new THREE.Euler(opts.tilt ?? 0.18, 0, 0));
    // tails
    this.tails = opts.tails.map(t => this.makeTail(t, bone));
    this.acc = 0; this.wind = [0, 0, 0]; this.penetrations = 0; this.bad = 0;
    for (const t of this.tails) scene.add(t.mesh);
  }
  makeTail(t, bone) {
    const T = this.T, w = t.cols ?? 4, h = t.rows ?? 16;
    const cl = makeCloth(w, h, t.width / (w - 1), t.len / (h - 1));
    // anchor points: a short row across the collar, in the chest bone's local frame
    const anchorsLocal = [];
    for (let i = 0; i < w; i++) {
      const p = new T.Vector3(...t.anchor).add(new T.Vector3(...(t.across || [1, 0, 0])).multiplyScalar((i / (w - 1) - 0.5) * t.width));
      anchorsLocal.push(toBoneLocal(T, this.rig, bone, p));
    }
    const geo = new T.BufferGeometry();
    const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2), idx = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { uv[(j * w + i) * 2] = i / (w - 1); uv[(j * w + i) * 2 + 1] = j / (h - 1) * t.len / 0.15; }
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1; idx.push(a, c, b, b, c, d);
    }
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mesh = new T.Mesh(geo, this.mat); mesh.castShadow = true; mesh.frustumCulled = false;
    return { cl, w, h, anchorsLocal, geo, mesh, bone, started: false };
  }
  anchorsWorld(tail) {
    const m = tail.bone.matrixWorld;
    return tail.anchorsLocal.map(p => p.clone().applyMatrix4(m).toArray());
  }
  reset() { for (const t of this.tails) t.started = false; }
  // capsules: [{a,b,r}] world space; groundY world; wind [x,y,z] m/s^2
  update(dt, capsules, groundY, wind) {
    const step = 1 / 120; this.acc = Math.min(this.acc + dt, 0.1);
    for (const t of this.tails) {
      const anchors = this.anchorsWorld(t);
      if (!t.started) {
        // drape straight down from the anchors
        for (let j = 0; j < t.h; j++) for (let i = 0; i < t.w; i++) {
          const k = (j * t.w + i) * 3, a = anchors[i];
          t.cl.pos[k] = t.cl.prev[k] = a[0]; t.cl.pos[k + 1] = t.cl.prev[k + 1] = a[1] - j * (t.cl.cons[0] ? 0.05 : 0.05); t.cl.pos[k + 2] = t.cl.prev[k + 2] = a[2] - 0.02 * j;
        }
        t.started = true; t.prevAnchors = anchors;
      }
      t.cur = anchors;
    }
    let bad = 0;
    while (this.acc >= step) {
      this.acc -= step;
      const f = 1 - this.acc / Math.max(dt, step);         // interpolate anchors inside the frame
      for (const t of this.tails) {
        const an = t.cur.map((a, i) => a.map((v, c) => t.prevAnchors[i][c] + (v - t.prevAnchors[i][c]) * Math.min(1, f)));
        bad += clothStep(t.cl, an, { iterations: 6, groundY, wind, damping: 0.02, thickness: 0.014 }, capsules, step);
      }
    }
    let pen = 0;
    for (const t of this.tails) {
      t.prevAnchors = t.cur;
      t.geo.attributes.position.array.set(t.cl.pos);
      t.geo.attributes.position.needsUpdate = true;
      t.geo.computeVertexNormals();
      pen += clothPenetrations(t.cl, capsules, 0.004);
    }
    this.penetrations = pen; this.bad += bad;
    return pen;
  }
  // average particle speed (m/s) of the free ends, for the flutter sound
  speed(dt) {
    let s = 0, n = 0;
    for (const t of this.tails) {
      const { pos, prev, w, h } = t.cl;
      for (let k = w * (h - 4); k < w * h; k++) { s += Math.hypot(pos[k * 3] - prev[k * 3], pos[k * 3 + 1] - prev[k * 3 + 1], pos[k * 3 + 2] - prev[k * 3 + 2]) / (1 / 120); n++; }
    }
    return n ? s / n : 0;
  }
}

function toBoneLocal(T, rig, bone, pChar) {
  rig.root.updateMatrixWorld(true);
  const w = pChar.clone().applyMatrix4(rig.root.matrixWorld);
  return w.applyMatrix4(new T.Matrix4().copy(bone.matrixWorld).invert());
}
function attachAt(T, rig, bone, obj, pChar, eulerChar) {
  // place obj so that in the rest pose it sits at pChar with rotation eulerChar (character space)
  rig.root.updateMatrixWorld(true);
  const want = new T.Matrix4().compose(pChar, new T.Quaternion().setFromEuler(eulerChar), new T.Vector3(1, 1, 1));
  const world = new T.Matrix4().multiplyMatrices(rig.root.matrixWorld, want);
  const local = new T.Matrix4().copy(bone.matrixWorld).invert().multiply(world);
  local.decompose(obj.position, obj.quaternion, obj.scale);
  bone.add(obj);
}
export { attachAt, toBoneLocal };

// knitted stripes, generated in code: ribbed knit bump in the color, stripes along the length, sheen for fabric
export function makeKnitMaterial(T, colors) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  const [a, b] = colors;
  for (let y = 0; y < 256; y++) {
    const stripe = Math.floor(y / 32) % 2 ? b : a;
    for (let x = 0; x < 64; x++) {
      const rib = 0.86 + 0.14 * Math.abs(Math.sin((x / 64) * Math.PI * 8));
      const st = 0.93 + 0.07 * Math.abs(Math.sin((y / 256) * Math.PI * 64 + (x % 8 < 4 ? 0 : 1.6)));
      const k = rib * st;
      g.fillStyle = `rgb(${stripe[0] * k | 0},${stripe[1] * k | 0},${stripe[2] * k | 0})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  const tex = new T.CanvasTexture(c); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return new T.MeshPhysicalMaterial({ map: tex, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.55, sheenColor: new T.Color(1, 0.95, 0.9), side: T.DoubleSide });
}
