// Template of scenewright-animation (templates/character.js); demos/08-character-control/js/character.js is the same file. Free to use (MIT).
// character.js — one animated character: rig + animator + spring chains + left-hand IK on the wrench + scarf cloth.
// The same class runs the model (GLB) and the code-built fox; only the skeleton source differs.
import { CharacterRig, Animator, SpringChains, solveArmIK, solveLegIK, boneCapsules, capsuleSpheres } from './rig.js';
import { Scarf } from './cloth.js';
import { CLIPS } from './clips.js';
import { qEulerDeg, qMul } from './anim-core.js';

// collision shapes from bones (radii include clothes); names are used to filter per chain
const CAPS = [
  { name: 'torso', from: 'hips', to: 'upperChest', r: 0.125 },
  { name: 'chestTop', from: 'upperChest', to: 'neck', r: 0.1 },
  { name: 'head', from: 'head', r: 0.1 },
  { name: 'armL', from: 'leftUpperArm', to: 'leftLowerArm', r: 0.075 }, { name: 'armR', from: 'rightUpperArm', to: 'rightLowerArm', r: 0.075 },
  { name: 'foreL', from: 'leftLowerArm', to: 'leftHand', r: 0.085 }, { name: 'foreR', from: 'rightLowerArm', to: 'rightHand', r: 0.085 },
  { name: 'thighL', from: 'leftUpperLeg', to: 'leftLowerLeg', r: 0.08 }, { name: 'thighR', from: 'rightUpperLeg', to: 'rightLowerLeg', r: 0.08 },
  { name: 'shinL', from: 'leftLowerLeg', to: 'leftFoot', r: 0.055 }, { name: 'shinR', from: 'rightLowerLeg', to: 'rightFoot', r: 0.055 },
];
const HAIR_CAPS = [1, 2, 3, 4, 5].map(i => ({ name: 'hair', from: `hair_${i}`, r: 0.06 }));
const TAIL_CAPS = [1, 2, 3, 4, 5, 6].map(i => ({ name: 'tail', from: `tail_${i}`, r: 0.075 }));

export class Character {
  // src: {group (Object3D, character space), bones, tails, wrench (Object3D on the hand), gripAxisLocal (Vector3 in wrench space)}
  constructor(THREE, scene, src, opts = {}) {
    this.T = THREE; this.scene = scene; this.src = src; this.opts = opts;
    this.root = new THREE.Group(); this.root.name = opts.name || 'character';
    this.root.add(src.group); scene.add(this.root);
    this.rig = new CharacterRig(THREE, src.group, src.bones, src.tails);
    this.anim = new Animator(CLIPS);
    this.springs = new SpringChains(this.rig, [
      { bones: ['tail_1', 'tail_2', 'tail_3', 'tail_4', 'tail_5', 'tail_6'], stiffness: 0.22, drag: 0.22, gravity: [0, -0.5, 0], radius: 0.06,
        colliders: n => /thigh|shin|torso/.test(n) },
      { bones: ['hair_1', 'hair_2', 'hair_3', 'hair_4', 'hair_5'], stiffness: 0.3, drag: 0.28, gravity: [0, -0.9, 0], radius: 0.05,
        colliders: n => /torso|chestTop|arm/.test(n) },
      { bones: ['ear.L_1', 'ear.L_2'], stiffness: 0.85, drag: 0.45, gravity: [0, -0.1, 0], radius: 0.01, colliders: () => false },
      { bones: ['ear.R_1', 'ear.R_2'], stiffness: 0.85, drag: 0.45, gravity: [0, -0.1, 0], radius: 0.01, colliders: () => false },
    ]);
    // the wrench: its second grip (for the left hand) is a point along the handle, 11 cm from the right fist
    this.wrench = src.wrench;
    if (this.wrench) {
      const axis = (src.gripAxisLocal || new THREE.Vector3(0, -1, 0)).clone().normalize();
      this.grip2Local = axis.multiplyScalar(opts.grip2 ?? 0.11).add(src.gripOriginLocal || new THREE.Vector3());
      this.tipLocal = (src.gripAxisLocal || new THREE.Vector3(0, -1, 0)).clone().normalize().multiplyScalar(opts.propLength ?? 0.36).add(src.gripOriginLocal || new THREE.Vector3());
    }
    this.calibrateStrides();
    this.scarf = opts.scarf ? new Scarf(THREE, this.rig, scene, opts.scarf) : null;
    this.metrics = { ikError: 0, clothPen: 0, nanBones: 0, footSlide: 0, rawSlide: 0, footLockError: 0 };
    this._feet = null;
  }

  // ctl: {speed, grounded, vy, sitting}; wind [x,y,z]
  update(dt, ctl, wind) {
    const T = this.T;
    const a = this.anim.update(dt, ctl);
    // procedural layers on top of the clips: bank into turns and lean with acceleration (game feel), squash/stretch
    const bank = Math.max(-22, Math.min(22, -(ctl.yawRate || 0) * ctl.speed * 2.2)), lean = Math.max(-10, Math.min(14, (ctl.accel || 0) * 1.6));
    this._bank = (this._bank || 0) + (bank - (this._bank || 0)) * Math.min(1, dt * 8);
    this._lean = (this._lean || 0) + (lean - (this._lean || 0)) * Math.min(1, dt * 6);
    if (Math.abs(this._bank) + Math.abs(this._lean) > 0.05) {
      const add = qEulerDeg([this._lean * 0.6, 0, this._bank * 0.5]);
      a.pose.spine = qMul(add, a.pose.spine || [0, 0, 0, 1]);
      a.pose.hips = qMul(qEulerDeg([this._lean * 0.4, 0, this._bank * 0.5]), a.pose.hips || [0, 0, 0, 1]);
    }
    const sq = this.anim.squash || [1, 1];
    this.src.group.scale.set(sq[0], sq[1], sq[0]);
    this.rig.setPose(a.pose, a.root);
    // right hand to a target with the prop pointing a given way (clip "hand" track), before the left hand grabs it
    if (this.wrench && a.ik.hand && a.ik.hand.w > 0.001) {
      const h = a.ik.hand, q = this.root.getWorldQuaternion(new T.Quaternion());
      const tgt = this.root.localToWorld(new T.Vector3(...h.pos));
      const sh = this.rig.worldPos('rightUpperArm');
      const pole = sh.clone().add(new T.Vector3(-0.6, -0.6, -0.2).applyQuaternion(q));
      solveArmIK(this.rig, 'right', tgt, pole, h.w);
      // turn the hand so the prop axis points along dir (shortest arc keeps the jaw roughly facing forward)
      const grip = this.wrench.localToWorld(this.src.gripOriginLocal ? this.src.gripOriginLocal.clone() : new T.Vector3());
      const tip = this.wrench.localToWorld(this.tipLocal.clone());
      const cur = tip.sub(grip).normalize(), want = new T.Vector3(...h.dir).normalize().applyQuaternion(q);
      const full = new T.Quaternion().setFromUnitVectors(cur, want);
      this.rig.rotateWorld('rightHand', new T.Quaternion().slerp(full, h.w));
    }
    // left hand onto the wrench handle
    this.metrics.ikError = 0;
    if (this.wrench && a.ik.leftHand > 0) {
      const tgt = this.wrench.localToWorld(this.grip2Local.clone());
      const sh = this.rig.worldPos('leftUpperArm');
      const q = this.root.getWorldQuaternion(new T.Quaternion());
      const pole = sh.clone().add(new T.Vector3(0.6, -0.5, -0.5).applyQuaternion(q));
      this.metrics.ikError = solveArmIK(this.rig, 'left', tgt, pole, a.ik.leftHand) * (a.ik.leftHand > 0.98 ? 1 : 0);
    }
    // foot locking: a foot that touches down stays where it landed until it lifts
    this.lockFeet(dt, ctl);
    // collisions
    const caps = boneCapsules(this.rig, CAPS);
    this.lastCaps = caps;
    this.springs.update(dt, capsuleSpheres(caps));
    if (this.scarf) {
      const scarfCaps = caps.concat(boneCapsules(this.rig, HAIR_CAPS), boneCapsules(this.rig, TAIL_CAPS));
      this.lastCaps = scarfCaps;
      this.metrics.clothPen = this.scarf.update(dt, scarfCaps, 0, wind);
    }
    this.measureFeet(dt, ctl);
    let nan = 0; for (const n of this.rig.names) { const q = this.rig.bones[n].quaternion; if (!Number.isFinite(q.x + q.y + q.z + q.w)) nan++; }
    this.metrics.nanBones = nan;
    return a.events;
  }
  lockFeet(dt, ctl) {
    const T = this.T, gy = this.root.position.y;
    if (!this.locks) this.locks = { left: { w: 0, pos: null }, right: { w: 0, pos: null } };
    const walking = ctl.grounded && !ctl.sitting && this.anim.wWalk > 0.3 && !(this.anim.action && this.anim.action.clip.lockMove);
    let err = 0, raw = 0, after = 0, n = 0;
    for (const S of ['left', 'right']) {
      const L = this.locks[S], ball = this.rig.worldPos(`${S}Toes`);
      const down = walking && this.anim.footPlanted(S);
      if (down && !L.pos) L.pos = new T.Vector3(ball.x, Math.max(gy + 0.012, ball.y), ball.z);
      if (down && L.prevAnim && dt > 0) { raw += ball.distanceTo(L.prevAnim) / dt; n++; }
      L.prevAnim = down ? ball.clone() : null;
      L.w = down ? Math.min(1, L.w + dt / 0.05) : Math.max(0, L.w - dt / 0.1);
      if (!down && L.w === 0) L.pos = null;
      if (L.pos && L.w > 0) err = Math.max(err, solveLegIK(this.rig, S, L.pos, L.w));
      if (down && L.w >= 1) { const p = this.rig.worldPos(`${S}Toes`); if (L.prevLocked && dt > 0) after = Math.max(after, p.distanceTo(L.prevLocked) / dt); L.prevLocked = p; } else L.prevLocked = null;
    }
    if (!walking) for (const S of ['left', 'right']) Object.assign(this.locks[S], { pos: null, w: 0, prevAnim: null, prevLocked: null });
    this.metrics.footLockError = err;
    // slide of planted feet: raw = what the clip alone would do, footSlide = after locking (m/s, mean over ~1 s)
    const push = (k, v) => { const a = (this['_' + k] = this['_' + k] || []); a.push(v); if (a.length > 60) a.shift(); return a.reduce((x, y) => x + y, 0) / a.length; };
    if (n) this.metrics.rawSlide = push('raw', raw / n);
    if (walking) this.metrics.footSlide = push('after', after);
  }
  // Planted foot (lowest toe) in character space: its backward travel this frame is how far the character should
  // advance (root motion taken from the feet), and its world motion is the slide we measure.
  measureFeet(dt, ctl) {
    const T = this.T, inv = new T.Matrix4().copy(this.root.matrixWorld).invert();
    const Lw = this.rig.worldPos('leftToes'), Rw = this.rig.worldPos('rightToes');
    const L = Lw.clone().applyMatrix4(inv), R = Rw.clone().applyMatrix4(inv);
    const low = L.y < R.y ? 'L' : 'R';
    this.footAdvance = 0;
    if (this._feet && this._feet.low === low) {
      this.footAdvance = Math.max(0, this._feet[low].z - (low === 'L' ? L.z : R.z));

    }
    this._feet = { L, R, low, Lw: Lw.clone(), Rw: Rw.clone() };
  }
  // Stride matching: play each cycle in place, follow the planted (lowest) foot, and measure how far it travels
  // backward per cycle. Moving the character by exactly that distance per cycle keeps planted feet still.
  calibrateStrides() {
    const T = this.T, inv = new T.Matrix4();
    this.cycleMeters = {};
    for (const name of ['walk', 'run']) {
      // backward travel of each foot inside its planted window (clip.footLock), divided by the window length:
      // the body must cover that distance per cycle-fraction for the planted foot to stay still (runs have a
      // flight phase, so "lowest foot" sampling under-measures them)
      const clip = this.anim.clips[name], N = 120, est = [];
      for (const S of ['left', 'right']) {
        const [a, b] = clip.footLock[S]; let back = 0, prev = null;
        for (let i = 0; i <= N; i++) {
          const ph = a + (b - a) * i / N, pose = {}, root = [0, 0, 0];
          this.anim.sampleClip(clip, ph, true, pose, 1, null, root);
          this.rig.setPose(pose, root);
          inv.copy(this.rig.root.matrixWorld).invert();
          const z = this.rig.worldPos(`${S}Toes`).applyMatrix4(inv).z;
          if (prev != null) back += prev - z;
          prev = z;
        }
        est.push(back / (b - a));
      }
      this.cycleMeters[name] = (est[0] + est[1]) / 2;
    }
    this.anim.cycleOverride = this.cycleMeters;
    this.rig.setPose({}, [0, 0, 0]);
  }
  // white flash on hit (emissive pulse on every material of the character)
  flash(dur) { this._flashT = dur; this._flashD = dur; }
  updateFlash(dt) {
    if (!this._mats) { this._mats = []; this.src.group.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.emissive && !this._mats.includes(m)) this._mats.push(m); }); this._mats.forEach(m => m.userData.e0 = m.emissive.clone()); }
    const k = this._flashT > 0 ? Math.pow(this._flashT / this._flashD, 1.5) : 0;
    if (this._flashT > 0) this._flashT -= dt;
    for (const m of this._mats) m.emissive.copy(m.userData.e0).lerp(new this.T.Color(1, 0.95, 0.9), k * 0.85);
  }
  wrenchTip() { return this.wrench ? this.wrench.localToWorld(this.tipLocal.clone()) : this.rig.worldPos('rightHand'); }
  setVisible(v) { this.root.visible = v; if (this.scarf) for (const t of this.scarf.tails) t.mesh.visible = v; }
  resetSim() { this.locks = null; this.springs.reset(); if (this.scarf) this.scarf.reset(); this._feet = null; this._raw = []; this._after = []; this.footAdvance = 0; }
}
