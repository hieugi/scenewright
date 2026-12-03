// Template of scenewright-animation (templates/rig.js); demos/08-character-control/js/rig.js is the same file. Free to use (MIT).
// rig.js — Three.js glue for anim-core: apply character-space poses to any skeleton with standard bone names,
// layer clips (locomotion blend + one-shot actions with body masks), spring chains, two-bone IK, colliders.
import {
  qMul, qSlerp, Q_ID, sampleRot, sampleVec, eventsBetween, springStep, twoBoneIK, v3,
} from './anim-core.js';

// ---------------------------------------------------------------------------------------------------- CharacterRig
// root: the Object3D whose local space is character space (X left, Y up, Z forward). bones: {stdName: THREE.Bone}.
// tails: {stdName: [x,y,z]} rest tail positions in character space (for leaf bones; glTF has no bone tails).
export class CharacterRig {
  constructor(THREE, root, bones, tails = {}) {
    this.T = THREE; this.root = root; this.bones = bones; this.names = Object.keys(bones);
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Quaternion(); root.getWorldQuaternion(rootInv).invert();
    const rootInvM = new THREE.Matrix4().copy(root.matrixWorld).invert();
    this.rest = {};
    for (const n of this.names) {
      const b = bones[n];
      const wq = new THREE.Quaternion(); b.getWorldQuaternion(wq);
      const rw = rootInv.clone().multiply(wq);                       // rest orientation in character space
      const head = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(rootInvM);
      const pwq = new THREE.Quaternion(); (b.parent || root).getWorldQuaternion(pwq);
      const pws = new THREE.Vector3(); (b.parent || root).getWorldScale(pws);
      this.rest[n] = {
        local: b.quaternion.clone(), pos: b.position.clone(), rw, rwInv: rw.clone().invert(),
        head, parentRw: rootInv.clone().multiply(pwq), parentScale: pws.divide(new THREE.Vector3().setFromMatrixScale(root.matrixWorld)),
      };
    }
    // tail per bone: child head when there is one (first std child), else the given tail, else extend the parent direction
    this.tail = {};
    const childOf = {};
    for (const n of this.names) {
      const p = bones[n].parent; const pn = this.names.find(m => bones[m] === p);
      if (pn && !childOf[pn]) childOf[pn] = n;
    }
    for (const n of this.names) {
      if (tails[n]) this.tail[n] = new THREE.Vector3(...tails[n]);
      else if (childOf[n]) this.tail[n] = this.rest[childOf[n]].head.clone();
      else {
        const p = this.names.find(m => bones[m] === bones[n].parent);
        const dir = p ? this.rest[n].head.clone().sub(this.rest[p].head) : new THREE.Vector3(0, 0.05, 0);
        this.tail[n] = this.rest[n].head.clone().add(dir.multiplyScalar(0.6));
      }
    }
    this._q = new THREE.Quaternion(); this._v = new THREE.Vector3();
    bindTails(this);
  }

  // pose: {name: [x,y,z,w] delta in character space}; rootOffset: [x,y,z] hips offset in character space
  setPose(pose, rootOffset) {
    const T = this.T, q = this._q;
    for (const n of this.names) {
      const r = this.rest[n], b = this.bones[n], d = pose[n];
      if (!d) { b.quaternion.copy(r.local); continue; }
      q.set(d[0], d[1], d[2], d[3]);
      b.quaternion.copy(r.local).multiply(r.rwInv.clone().multiply(q).multiply(r.rw));
    }
    const h = this.bones.hips;
    if (h) {
      const r = this.rest.hips; h.position.copy(r.pos);
      if (rootOffset) {
        const o = new T.Vector3(...rootOffset).applyQuaternion(r.parentRw.clone().invert());
        o.divide(r.parentScale); h.position.add(o);
      }
    }
    this.root.updateMatrixWorld(true);
  }

  worldPos(name, out = new this.T.Vector3()) { return out.setFromMatrixPosition(this.bones[name].matrixWorld); }
  // rotate a bone so it points its tail along worldDir (spring chains). Keeps children attached.
  aimBone(name, fromWorld, toWorld) {
    const T = this.T;
    const a = fromWorld.clone().normalize(), c = toWorld.clone().normalize();
    if (a.lengthSq() < 1e-10 || c.lengthSq() < 1e-10) return;
    const dq = new T.Quaternion().setFromUnitVectors(a, c);
    this.rotateWorld(name, dq);
  }
  // pre-multiply a world-space rotation onto a bone, then refresh its subtree
  rotateWorld(name, dq) {
    const T = this.T, b = this.bones[name];
    const wq = new T.Quaternion(); b.getWorldQuaternion(wq);
    const pq = new T.Quaternion(); b.parent.getWorldQuaternion(pq);
    b.quaternion.copy(pq.invert().multiply(dq.multiply(wq)));
    b.updateMatrixWorld(true);
  }
}

// ---------------------------------------------------------------------------------------------------- tail helper
// Simpler, exact tail: rest tail offset expressed in the bone's local frame at bind time, transformed by matrixWorld.
export function bindTails(rig) {
  const T = rig.T; rig.root.updateMatrixWorld(true);
  rig.tailLocal = {};
  // at bind time the pose is rest: local offset = boneWorld^-1 * tailWorld
  for (const n of rig.names) {
    const b = rig.bones[n];
    const tw = rig.tail[n].clone().applyMatrix4(rig.root.matrixWorld);
    rig.tailLocal[n] = tw.applyMatrix4(new T.Matrix4().copy(b.matrixWorld).invert());
  }
  rig.worldTail = (name, out = new T.Vector3()) => out.copy(rig.tailLocal[name]).applyMatrix4(rig.bones[name].matrixWorld);
}

// ---------------------------------------------------------------------------------------------------- Animator
// clips: {name: {duration, loop, keys: {bone: [[t,[x,y,z],ease]]}, root: [[t,[x,y,z]]], events: [[t,name]], ...}}
// Cycles (walk, run) are authored in phase 0..1 with duration 1.
const UPPER = ['spine', 'chest', 'upperChest', 'neck', 'head', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand'];
export const MASKS = {
  full: null,
  upper: n => (UPPER.includes(n) || n.startsWith('left') && /Thumb|Index|Middle|Ring|Little/.test(n)) ? 1 : 0,
  leftArm: n => /^left(Shoulder|UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Little)/.test(n) ? 1 : (n === 'head' || n === 'neck') ? 0.5 : 0,
};

export class Animator {
  constructor(clips) {
    this.clips = clips; this.phase = 0; this.idleT = 0; this.speed = 0;
    this.action = null; this.air = null; this.sit = 0; this.sitClip = null;
    this.events = [];
  }
  play(name, opts = {}) {
    const c = this.clips[name]; if (!c) return false;
    this.action = { name, clip: c, t: 0, fadeIn: c.fadeIn ?? 0.12, fadeOut: c.fadeOut ?? 0.2, mask: MASKS[c.mask || 'full'], ...opts };
    return true;
  }
  // is this foot inside its planted window of the dominant cycle (walk or run)?
  footPlanted(side) {
    const c = this.wRun > 0.5 ? this.clips.run : this.clips.walk, w = c.footLock?.[side]; if (!w) return false;
    const ph = ((this.phase % 1) + 1) % 1, [a, b] = w;
    return b > 1 ? (ph >= a || ph <= b - 1) : (ph >= a && ph <= b);
  }
  busy() { return this.action && this.action.clip.lockMove && this.action.t < this.action.clip.duration - (this.action.clip.releaseEarly || 0); }

  sampleClip(c, t, loop, into, w, mask, rootAcc) {
    for (const [bone, keys] of Object.entries(c.keys)) {
      const q = sampleRot(keys, t, c.duration, loop, loop); if (!q) continue;
      const m = mask ? mask(bone) : 1; if (m <= 0) continue;
      const base = into[bone] || Q_ID;
      into[bone] = w * m >= 1 ? q : qSlerp(base, q, w * m);
    }
    if (c.root && rootAcc) {
      const r = sampleVec(c.root, t, c.duration, loop, loop);
      const m = mask ? 0 : 1;
      for (let k = 0; k < 3; k++) rootAcc[k] = rootAcc[k] * (1 - w * m) + r[k] * w * m;
    }
  }

  // ctl: {speed (m/s), grounded, vy, sitting}
  update(dt, ctl) {
    const C = this.clips, ev = [];
    const pose = {}, root = [0, 0, 0];
    // ---- base: idle / walk / run, phase-synced
    this.idleT += dt;
    const s = ctl.speed;
    const wWalk = Math.min(1, s / 0.6), wRun = Math.min(1, Math.max(0, (s - 1.8) / 2.4));
    this.wWalk = wWalk; this.wRun = wRun;
    const cm = this.cycleOverride || { walk: C.walk.cycleMeters, run: C.run.cycleMeters };
    const cyc = cm.walk * (1 - wRun) + cm.run * wRun;
    const prevPhase = this.phase;
    if (s > 0.02) this.phase += (s / cyc) * dt;
    this.sampleClip(C.idle, this.idleT, true, pose, 1, null, root);
    if (wWalk > 0) {
      const walkPose = {}, walkRoot = [0, 0, 0];
      this.sampleClip(C.walk, this.phase, true, walkPose, 1, null, walkRoot);
      if (wRun > 0) this.sampleClip(C.run, this.phase, true, walkPose, wRun, null, walkRoot);
      for (const [b, q] of Object.entries(walkPose)) pose[b] = qSlerp(pose[b] || Q_ID, q, wWalk);
      for (let k = 0; k < 3; k++) root[k] = root[k] * (1 - wWalk) + walkRoot[k] * wWalk;
      if (ctl.grounded) {
        const src = wRun > 0.5 ? C.run : C.walk;
        for (const e of eventsBetween(src.events, prevPhase, this.phase, 1, true)) ev.push({ ...e, name: e.name, gait: wRun > 0.5 ? 'run' : 'walk', speed: s });
      }
    }
    // ---- sitting (state, not one-shot): blend toward the sit pose
    this.sit += ((ctl.sitting ? 1 : 0) - this.sit) * Math.min(1, dt * 3.2);
    if (this.sit > 0.001) this.blendInto(C.sit, this.idleT, true, pose, root, ease3(this.sit));
    // ---- airborne: rise / fall poses by vertical speed
    const airW = ctl.grounded ? 0 : 1;
    this.air = this.air == null ? airW : this.air + (airW - this.air) * Math.min(1, dt * 14);
    if (this.air > 0.001) {
      const k = Math.min(1, Math.max(0, (1 - ctl.vy / 3) / 2));     // 0 rising .. 1 falling
      const airPose = {}, airRoot = [0, 0, 0];
      this.sampleClip(C.jumpRise, 0, false, airPose, 1, null, airRoot);
      this.sampleClip(C.jumpFall, 0, false, airPose, k, null, airRoot);
      for (const [b, q] of Object.entries(airPose)) pose[b] = qSlerp(pose[b] || Q_ID, q, this.air);
      for (let i = 0; i < 3; i++) root[i] = root[i] * (1 - this.air) + airRoot[i] * this.air;
    }
    // ---- one-shot action layer
    let ik = {};
    this.squash = [1, 1]; this.trail = false;
    if (this.action) {
      const a = this.action, c = a.clip, t0 = a.t === 0 ? -1e-6 : a.t;     // events at t = 0 fire on the first frame
      a.t += dt;
      const w = Math.min(1, a.t / a.fadeIn, Math.max(0, (c.duration - a.t) / a.fadeOut));
      if (w > 0) {
        const ap = {}, ar = [0, 0, 0];
        this.sampleClip(c, a.t, false, ap, 1, null, ar);
        for (const [b, q] of Object.entries(ap)) {
          const m = a.mask ? a.mask(b) : 1; if (m <= 0) continue;
          pose[b] = qSlerp(pose[b] || Q_ID, q, w * m);
        }
        if (!a.mask) for (let i = 0; i < 3; i++) root[i] = root[i] * (1 - w) + ar[i] * w;
        if (c.ik) for (const [k, keys] of Object.entries(c.ik)) ik[k] = (sampleVec(keys, a.t, c.duration, false)[0] || 0) * w;
        // prop-hand target: [t, [x,y,z] hand position, [dx,dy,dz] prop direction, weight] in character space
        if (c.hand) {
          const v = sampleVec(c.hand.map(([t, p, d, wt, ez]) => [t, [...p, ...d, wt ?? 1], ez]), a.t, c.duration, false);
          ik.hand = { pos: v.slice(0, 3), dir: v.slice(3, 6), w: v[6] * w };
        }
      }
      for (const e of eventsBetween(c.events, t0, a.t, c.duration, false)) ev.push({ ...e, action: a.name });
      // game-feel tracks: camera shake and flash as events, squash/stretch and swing trail as values
      for (const e of eventsBetween((c.shake || []).map(([t, amt]) => [t, 'shake', amt]), t0, a.t, c.duration, false)) ev.push(e);
      if (c.flash) for (const e of eventsBetween([[c.flash[0], 'flash', c.flash[1]]], t0 - 1e-4, a.t, c.duration, false)) ev.push(e);
      if (c.squash) { const q = sampleVec(c.squash, a.t, c.duration, false); this.squash = [1 + (q[0] - 1) * w, 1 + (q[1] - 1) * w]; }
      this.trail = c.trail ? a.t >= c.trail[0] && a.t <= c.trail[1] : false;
      if (a.t >= c.duration) this.action = null;
    }
    this.events = ev;
    return { pose, root, events: ev, ik };
  }
  blendInto(c, t, loop, pose, root, w) {
    const p = {}, r = [0, 0, 0];
    this.sampleClip(c, t, loop, p, 1, null, r);
    for (const [b, q] of Object.entries(p)) pose[b] = qSlerp(pose[b] || Q_ID, q, w);
    for (let i = 0; i < 3; i++) root[i] = root[i] * (1 - w) + r[i] * w;
  }
}
const ease3 = t => t * t * (3 - 2 * t);

// ---------------------------------------------------------------------------------------------------- springs
// chains: [{bones: [...], stiffness, drag, gravity, radius, colliders: (name) => bool}]
export class SpringChains {
  constructor(rig, chains) {
    this.rig = rig; this.chains = chains.map(c => ({ ...c, state: null }));
  }
  reset() { for (const c of this.chains) c.state = null; }
  update(dt, colliders) {
    const rig = this.rig, T = rig.T;
    for (const c of this.chains) {
      const bones = c.bones.filter(n => rig.bones[n]); if (!bones.length) continue;
      const heads = bones.map(n => rig.worldPos(n).toArray());
      const tails = bones.map(n => rig.worldTail(n).toArray());
      const lens = bones.map((n, i) => v3.len(v3.sub(tails[i], heads[i])));
      if (!c.state) c.state = { p: tails.map(t => t.slice()), prev: tails.map(t => t.slice()) };
      const col = colliders.filter(s => !c.colliders || c.colliders(s.name)).map(s => ({ c: s.c, r: s.r }));
      const sub = dt > 1 / 50 ? 2 : 1;
      let out;
      for (let k = 0; k < sub; k++) out = springStep(c.state, heads, tails, lens, c, col, dt / sub);
      // aim each bone at its simulated tail, root first (children follow)
      for (let i = 0; i < bones.length; i++) {
        const h = rig.worldPos(bones[i]), t = rig.worldTail(bones[i]);
        rig.aimBone(bones[i], t.sub(h), new T.Vector3(...out[i]).sub(h));
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------- IK
export function solveArmIK(rig, side, targetWorld, poleWorld, weight) {
  if (weight <= 0.001) return 0;
  const T = rig.T, S = side;
  const a = rig.worldPos(`${S}UpperArm`), b = rig.worldPos(`${S}LowerArm`), c = rig.worldPos(`${S}Hand`);
  const tgt = c.clone().lerp(targetWorld, weight);
  const [qa, qb] = twoBoneIK(a.toArray(), b.toArray(), c.toArray(), tgt.toArray(), poleWorld.toArray());
  rig.rotateWorld(`${S}LowerArm`, new T.Quaternion(...qb));
  rig.rotateWorld(`${S}UpperArm`, new T.Quaternion(...qa));
  return rig.worldPos(`${S}Hand`).distanceTo(tgt);
}

// Leg IK for foot locking (works for human and digitigrade legs): move the ankle/hock so the ball of the foot lands
// on targetBallWorld, solving thigh + shin with two-bone IK, then give the foot back its animated world rotation.
export function solveLegIK(rig, side, targetBallWorld, weight) {
  if (weight <= 0.001) return 0;
  const T = rig.T, S = side;
  const foot = rig.bones[`${S}Foot`];
  const footWq = foot.getWorldQuaternion(new T.Quaternion());
  const ball = rig.worldPos(`${S}Toes`), hock = rig.worldPos(`${S}Foot`);
  const tgtHock = hock.clone().add(targetBallWorld.clone().sub(ball).multiplyScalar(weight));
  const a = rig.worldPos(`${S}UpperLeg`), b = rig.worldPos(`${S}LowerLeg`);
  const fwd = new T.Vector3(0, 0, 1).applyQuaternion(rig.root.getWorldQuaternion(new T.Quaternion()));
  const pole = b.clone().addScaledVector(fwd, 0.5);
  const [qa, qb] = twoBoneIK(a.toArray(), b.toArray(), hock.toArray(), tgtHock.toArray(), pole.toArray());
  rig.rotateWorld(`${S}LowerLeg`, new T.Quaternion(...qb));
  rig.rotateWorld(`${S}UpperLeg`, new T.Quaternion(...qa));
  const pq = foot.parent.getWorldQuaternion(new T.Quaternion());
  foot.quaternion.copy(pq.invert().multiply(footWq)); foot.updateMatrixWorld(true);
  return rig.worldPos(`${S}Toes`).distanceTo(targetBallWorld);
}

// ---------------------------------------------------------------------------------------------------- colliders
// Capsules from bones, in world space. radii from the shape measurements; updated every frame.
export function boneCapsules(rig, spec) {
  const out = [];
  for (const s of spec) {
    if (!rig.bones[s.from]) continue;
    const a = rig.worldPos(s.from);
    const b = s.to ? (rig.bones[s.to] ? rig.worldPos(s.to) : rig.worldTail(s.from)) : rig.worldTail(s.from);
    if (s.offset) { const o = new rig.T.Vector3(...s.offset).applyQuaternion(rig.root.getWorldQuaternion(new rig.T.Quaternion())); a.add(o); b.add(o); }
    out.push({ name: s.name || s.from, a: a.toArray(), b: b.toArray(), r: s.r });
  }
  return out;
}
// spheres along capsules (for spring chains)
export function capsuleSpheres(caps, step = 0.06) {
  const out = [];
  for (const c of caps) {
    const L = v3.len(v3.sub(c.b, c.a)), n = Math.max(1, Math.ceil(L / step));
    for (let i = 0; i <= n; i++) out.push({ name: c.name, c: v3.add(c.a, v3.scale(v3.sub(c.b, c.a), i / n)), r: c.r });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- props
// Center of the vertices skinned mostly (> 0.6) to one bone, in world space at bind pose: where a closed fist really is.
export function boneVertexCenter(THREE, root, boneName) {
  const sum = new THREE.Vector3(); let n = 0; const v = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const bi = o.skeleton.bones.findIndex(b => b.name === boneName); if (bi < 0) return;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) for (let k = 0; k < 4; k++)
      if (si.getComponent(i, k) === bi && sw.getComponent(i, k) > 0.6) { sum.add(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld)); n++; }
  });
  return n ? sum.multiplyScalar(1 / n) : null;
}
// Standard grip for a one-handed tool (game "socket" convention): the fist holds the handle 5 cm from its end, the
// head points along -Y in the T-pose and its working side (jaw) faces forward (+Z). Models arrive held any way the
// author liked (this one by the head); normalizing the grip makes one set of clip poses fit every prop and character.
// Analyse a held prop without moving it: long axis, bulky end (head), handle end, and where the socket sits on it.
// Returns, in the prop's local space: origin (socket projected on the axis), axis (socket -> far end), far end point,
// head-at-far flag, length. Used when the hand was modeled closed around the prop: keep that grip, only learn its frame.
export function propFrame(THREE, prop, socket, gripWorld = null) {
  prop.updateMatrixWorld(true);
  const pts = []; const v = new THREE.Vector3();
  prop.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone()); });
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  let ax = new THREE.Vector3(1, 0.3, 0.2).normalize();
  for (let it = 0; it < 30; it++) { const n = new THREE.Vector3(); for (const p of pts) { const d = p.clone().sub(c); n.addScaledVector(d, d.dot(ax)); } ax = n.normalize(); }
  const proj = pts.map(p => p.clone().sub(c).dot(ax)); const lo = Math.min(...proj), hi = Math.max(...proj);
  const s = gripWorld ? gripWorld.clone() : new THREE.Vector3().setFromMatrixPosition(socket.matrixWorld);
  const sp = s.clone().sub(c).dot(ax);
  const farHi = Math.abs(hi - sp) > Math.abs(lo - sp);
  const dir = farHi ? ax.clone() : ax.clone().negate();
  const originW = c.clone().addScaledVector(ax, sp), farW = c.clone().addScaledVector(ax, farHi ? hi : lo);
  const inv = new THREE.Matrix4().copy(prop.matrixWorld).invert();
  const origin = originW.clone().applyMatrix4(inv), far = farW.clone().applyMatrix4(inv);
  return { origin, axis: far.clone().sub(origin).normalize(), far, length: hi - lo, axisWorld: dir, gripDistance: s.distanceTo(originW) };
}

export function regripProp(THREE, prop, socket) {
  prop.updateMatrixWorld(true);
  const pts = []; const v = new THREE.Vector3();
  prop.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone()); });
  const c = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / pts.length);
  // principal axis by power iteration on the covariance
  let ax = new THREE.Vector3(1, 0.3, 0.2).normalize();
  for (let it = 0; it < 30; it++) {
    const n = new THREE.Vector3();
    for (const p of pts) { const d = p.clone().sub(c); n.addScaledVector(d, d.dot(ax)); }
    ax = n.normalize();
  }
  const proj = pts.map(p => p.clone().sub(c).dot(ax)); const lo = Math.min(...proj), hi = Math.max(...proj);
  const spread = (sel) => { const q = pts.filter((p, i) => sel(proj[i])); const m = q.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / q.length);
    return { m, r: q.reduce((s, p) => s + p.clone().sub(m).sub(ax.clone().multiplyScalar(p.clone().sub(m).dot(ax))).length(), 0) / q.length }; };
  const end = 0.12 * (hi - lo), A = spread(x => x > hi - end), B = spread(x => x < lo + end);
  const headAtHi = A.r > B.r;                                                  // the head is the bulky end
  const dir = headAtHi ? ax.clone() : ax.clone().negate();                     // handle -> head
  const handleEnd = c.clone().addScaledVector(ax, headAtHi ? lo : hi);
  const head = headAtHi ? A : B;
  const G = handleEnd.clone().addScaledVector(dir, 0.05);
  const jaw = head.m.clone().sub(c); jaw.sub(dir.clone().multiplyScalar(jaw.dot(dir))).normalize();   // working side
  // rotation taking (dir, jaw) to (-Y, +Z)
  const from = new THREE.Matrix4().makeBasis(dir, jaw, dir.clone().cross(jaw));
  const to = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0).cross(new THREE.Vector3(0, 0, 1)));
  const R = to.multiply(from.transpose());
  const palm = new THREE.Vector3().setFromMatrixPosition(socket.matrixWorld);
  const M = new THREE.Matrix4().makeTranslation(palm.x, palm.y, palm.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-G.x, -G.y, -G.z)).multiply(prop.matrixWorld);
  const local = new THREE.Matrix4().copy(socket.matrixWorld).invert().multiply(M);
  local.decompose(prop.position, prop.quaternion, prop.scale);
  prop.updateMatrixWorld(true);
  return { length: hi - lo };
}
