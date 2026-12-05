// Monster part kits and pose functions (scenewright-procedural recipes/instanced-part-characters.md): one InstancedMesh per part
// kind shared by every unit of that kind, poses as matrix chains, tint per instance, shatter for free (actors.js).
// Toy-like blocks with clear silhouettes: goblin (long ears, club), skeleton archer (violet hood, long bow), imp (horns,
// little wings, tail), bat (wide wings), wisp (floating flame with eyes), stone golem (boss, mossy shoulders, glowing rune).
// Motion: action anime (scenewright-animation game-feel.md §2): short anticipation, very fast action, hold the end pose.
// Posers are pure (no sounds, no spawning): shatter runs them once with a capture hook.
// Markers ('!' alert, aim lines, telegraph rings, shockwave shards) are drawn by drawMarkers() OUTSIDE the posers, so a
// dying monster never turns its alert into debris.
import { G, PI, TAU, HPI, clamp, lerp, sat, smooth, easeOut, easeIn, easeInOut } from './state.js';
import { L, C, mulC, mixC, gDome } from './soup.js';
import { COL } from './look.js';
import { PartBatch, makeKit, registerPoser, xf, MS, KITS, flashK, hitShake } from './actors.js';
import { CAM } from './render.js';

export const MCOL = {
  gob: C(0x86ad46), gobD: C(0x5a7a2e), gobVest: C(0x7a4a2a), gobCloth: C(0xb0683a), gobEye: [1.8, 1.5, 0.3],
  bone: C(0xe6dcc2), boneD: C(0xb8ab8e), hood: C(0x5a3a78), hoodD: C(0x3e2856), skelEye: [2.2, 0.35, 0.25],
  imp: C(0xd0503a), impD: C(0x8a2a28), impWing: C(0x5a2038), horn: C(0x2a2028), impEye: [2.2, 1.8, 0.4],
  bat: C(0x5c4c7c), batD: C(0x3c3054), batWing: C(0x7a5a8c), batEye: [2.4, 0.4, 0.4],
  wisp: [0.75, 1.35, 1.6], wispF: C(0x5ccaff),
  stone: C(0xb4aca0), stoneD: C(0x8c8478), stoneL: C(0xd8cebe), stoneRim: C(0xefe4d0), moss: C(0x7fa24a), mossD: C(0x5e7e38), rune: [2.2, 1.0, 0.35],
};
// Moss Warden (level 2 boss) and night slimes: bark, moss, warm lantern eyes and heart, pale teal glow-caps.
export const WCOL = {
  bark: C(0x6a4c36), barkD: C(0x4a3426), barkL: C(0x8a6a4c), moss: C(0x5f8a3e), mossD: C(0x40622c), mossL: C(0x8fb45a),
  eye: [2.6, 1.7, 0.55], heart: [2.4, 1.45, 0.45], stem: C(0xcfc8b0), cap: [0.6, 1.5, 1.3], pod: C(0x22331a), thorn: C(0xe8dcb0),
  vine: C(0x3a4a26), vineL: C(0x56683a),
};
export const NCOL = { slime: C(0x5cc0a8), slimeD: C(0x2c7a70), core: [0.9, 1.9, 1.5] };
export let MK = null;            // all monster batches by name

const hang = (S, w, l, d, c, o = {}) => S.box(w, l, d, 0, -l / 2, 0, c, Object.assign({ jit: 0.03 }, o));

export function initMonsterKits() {
  if (MK) return MK;
  const W = [1, 1, 1];
  // round 4 (draw calls): heads, bat wings and the Warden's head and arms cast no shadow (one shadow-pass call per
  // batch; from above their shadow merges into the body's)
  MK = makeKit('mon', {
    // shared unit limb (hangs down from the joint; scaled per instance, tinted per kind)
    limb: { cap: 140, rad: 0.07, shadow: false, build: (S) => { S.box(1, 1, 1, 0, -0.5, 0, W, { jit: 0 }); S.box(1.15, 0.16, 1.15, 0, -0.96, 0, mulC(W, 0.78), { jit: 0 }); } },
    // ---------------- goblin
    gobBody: { cap: 18, rad: 0.2, build: (S) => {
      S.box(0.36, 0.2, 0.26, 0, 0, 0, MCOL.gobCloth, { l: L.cloth });                                   // loincloth / hips
      S.box(0.3, 0.22, 0.05, 0, -0.16, 0.12, mulC(MCOL.gobCloth, 0.8), { l: L.cloth, r: [0.15, 0, 0] });
      S.sph(0.25, 0, 0.27, 0.04, MCOL.gob, { w: 8, h: 6, sc: [1, 0.95, 0.9], rough: 0.7 });               // pot belly
      S.box(0.46, 0.26, 0.3, 0, 0.36, -0.03, MCOL.gobVest, { l: L.cloth });                              // leather vest
      S.box(0.12, 0.28, 0.06, 0, 0.33, 0.13, MCOL.gob, {});                                              // open front
      S.box(0.48, 0.06, 0.32, 0, 0.13, 0, COL.leather, {}); S.box(0.08, 0.07, 0.04, 0, 0.13, 0.16, COL.gold, { l: L.metal, rough: 0.4 });
      for (const s of [-1, 1]) S.box(0.16, 0.1, 0.2, s * 0.24, 0.49, -0.02, mulC(MCOL.gobVest, 0.8), { r: [0, 0, s * -0.4] });
    } },
    gobHead: { cap: 18, rad: 0.2, shadow: false, build: (S) => {
      S.box(0.44, 0.34, 0.38, 0, 0.17, 0.02, MCOL.gob, { jit: 0.03 });
      S.box(0.46, 0.1, 0.4, 0, 0.36, 0, mulC(MCOL.gobD, 0.9), {});                                        // brow ridge / scalp
      S.cone(0.075, 0.24, 0, 0.14, 0.3, MCOL.gobD, { n: 4, r: [HPI, 0, 0] });                            // long nose
      for (const s of [-1, 1]) {
        S.box(0.34, 0.05, 0.15, s * 0.36, 0.24, -0.02, MCOL.gob, { r: [0, s * 0.2, s * 0.42] });          // long ears
        S.box(0.18, 0.04, 0.08, s * 0.44, 0.28, -0.02, MCOL.gobD, { r: [0, s * 0.2, s * 0.42] });
        S.box(0.09, 0.07, 0.03, s * 0.1, 0.22, 0.215, MCOL.gobEye, { jit: 0, emis: 0.25 });
        S.box(0.04, 0.05, 0.02, s * 0.1, 0.22, 0.228, COL.black, { jit: 0 });
        S.box(0.04, 0.07, 0.04, s * 0.08, 0.04, 0.2, COL.white, { jit: 0, r: [0, 0, s * 0.2] });         // tusks
      }
      S.box(0.22, 0.04, 0.02, 0, 0.06, 0.212, mulC(MCOL.gobD, 0.4), { jit: 0 });
    } },
    gobClub: { cap: 18, rad: 0.1, shadow: false, build: (S) => {
      S.seg([0, -0.08, 0], [0, 0.5, 0], 0.035, 0.05, COL.woodD, { n: 5, l: L.wood });
      S.cyl(0.11, 0.36, 0, 0.66, 0, COL.wood, { n: 6, l: L.wood, rt: 1.25 });
      for (let k = 0; k < 6; k++) { const a = k / 6 * TAU, y = 0.58 + (k % 2) * 0.14; S.cone(0.025, 0.1, Math.cos(a) * 0.14, y, Math.sin(a) * 0.14, COL.iron, { n: 3, l: L.metal, r: [Math.sin(a) * HPI, 0, -Math.cos(a) * HPI] }); }
      S.box(0.06, 0.1, 0.06, 0, -0.06, 0, COL.leather, {});
    } },
    // ---------------- skeleton archer
    skelBody: { cap: 14, rad: 0.18, build: (S) => {
      S.box(0.3, 0.1, 0.18, 0, 0, 0, MCOL.bone, { l: L.bone });                                          // pelvis
      S.seg([0, 0.02, -0.04], [0, 0.56, -0.05], 0.04, 0.035, MCOL.boneD, { n: 5, l: L.bone });              // spine
      for (const [y, w] of [[0.27, 0.3], [0.36, 0.34], [0.45, 0.36]]) S.box(w, 0.045, 0.2, 0, y, 0, MCOL.bone, { l: L.bone });
      S.box(0.05, 0.22, 0.04, 0, 0.37, 0.1, MCOL.bone, { l: L.bone });
      S.box(0.42, 0.07, 0.16, 0, 0.54, -0.02, MCOL.bone, { l: L.bone });                                  // collar bones
      S.box(0.46, 0.5, 0.05, 0, 0.32, -0.15, MCOL.hood, { l: L.cloth });                                   // tattered cape
      for (let k = 0; k < 4; k++) S.box(0.1, 0.12 + (k % 2) * 0.08, 0.05, -0.17 + k * 0.115, 0.04, -0.15, MCOL.hoodD, { l: L.cloth });
      S.box(0.12, 0.42, 0.1, 0.12, 0.38, -0.21, COL.leather, { r: [0, 0, -0.35] });                       // quiver
      for (let k = 0; k < 3; k++) S.box(0.015, 0.14, 0.05, 0.16 + k * 0.03, 0.64 + k * 0.01, -0.21, COL.white, { jit: 0, r: [0, 0, -0.35] });
    } },
    skelSkull: { cap: 14, rad: 0.17, shadow: false, build: (S) => {
      S.box(0.28, 0.26, 0.28, 0, 0.17, 0.01, MCOL.bone, { l: L.bone });
      S.box(0.22, 0.08, 0.2, 0, 0.03, 0.04, MCOL.boneD, { l: L.bone });                                   // jaw
      for (const s of [-1, 1]) { S.box(0.08, 0.08, 0.03, s * 0.065, 0.17, 0.145, COL.black, { jit: 0 }); S.box(0.03, 0.03, 0.02, s * 0.065, 0.17, 0.158, MCOL.skelEye, { jit: 0, emis: 0.4 }); }
      for (let k = 0; k < 4; k++) S.box(0.03, 0.04, 0.02, -0.06 + k * 0.04, 0.06, 0.145, COL.white, { jit: 0 });
      S.box(0.36, 0.2, 0.36, 0, 0.3, -0.03, MCOL.hood, { l: L.cloth });                                    // hood
      S.box(0.36, 0.28, 0.1, 0, 0.18, -0.16, MCOL.hood, { l: L.cloth });
      S.cone(0.13, 0.22, 0, 0.42, -0.1, MCOL.hoodD, { n: 4, r: [-0.6, 0, 0] });                            // hood point
    } },
    skelBow: { cap: 14, rad: 0.08, shadow: false, build: (S) => {
      let p = [0, -0.7, 0];
      for (let i = 1; i <= 8; i++) { const t = i / 8 * 2 - 1, q = [0, t * 0.7, (1 - t * t) * 0.24 - (Math.abs(t) > 0.85 ? 0.05 : 0)]; S.seg(p, q, 0.03, 0.03, COL.woodD, { n: 4, l: L.wood }); p = q; }
      S.box(0.06, 0.18, 0.08, 0, 0, 0.24, MCOL.hoodD, { l: L.cloth });
      S.seg([0, -0.7, 0], [0, 0.7, 0], 0.008, 0.008, COL.white, { n: 3, jit: 0 });
    } },
    // ---------------- imp
    impBody: { cap: 10, rad: 0.18, build: (S) => {
      S.sph(0.22, 0, 0.2, 0.02, MCOL.imp, { w: 8, h: 6, sc: [1, 1.05, 0.95], rough: 0.6 });
      S.box(0.3, 0.12, 0.22, 0, 0.0, 0, MCOL.impD, {});
      S.box(0.34, 0.06, 0.24, 0, 0.06, 0, COL.gold, { l: L.metal, rough: 0.4 });                           // gold sash
      S.box(0.14, 0.14, 0.04, 0, 0.26, 0.2, mulC(MCOL.imp, 1.15), {});
      let p = [0, 0.02, -0.16];                                                                              // tail
      for (let i = 1; i <= 5; i++) { const q = [Math.sin(i * 0.9) * 0.08, 0.02 + Math.sin(i / 5 * PI) * 0.18 - i * 0.02, -0.16 - i * 0.1]; S.seg(p, q, 0.035 - i * 0.004, 0.03 - i * 0.004, MCOL.impD, { n: 4 }); p = q; }
      S.cone(0.07, 0.12, p[0], p[1], p[2] - 0.05, MCOL.horn, { n: 3, r: [-HPI, 0, 0] });
    } },
    impHead: { cap: 10, rad: 0.17, shadow: false, build: (S) => {
      S.box(0.32, 0.28, 0.28, 0, 0.14, 0.02, MCOL.imp, {});
      S.box(0.3, 0.06, 0.06, 0, 0.23, 0.15, MCOL.impD, { r: [0, 0, 0] });
      for (const s of [-1, 1]) {
        S.seg([s * 0.1, 0.27, 0], [s * 0.18, 0.42, -0.04], 0.05, 0.035, MCOL.horn, { n: 4 }); S.seg([s * 0.18, 0.42, -0.04], [s * 0.14, 0.52, -0.1], 0.035, 0.015, MCOL.horn, { n: 4 });
        S.box(0.18, 0.04, 0.1, s * 0.22, 0.17, -0.02, MCOL.imp, { r: [0, s * 0.3, s * 0.5] });           // pointed ears
        S.box(0.08, 0.05, 0.03, s * 0.075, 0.17, 0.165, MCOL.impEye, { jit: 0, emis: 0.35, r: [0, 0, s * -0.25] });
      }
      S.box(0.16, 0.03, 0.02, 0, 0.07, 0.165, COL.black, { jit: 0 }); for (const s of [-1, 1]) S.box(0.03, 0.04, 0.02, s * 0.05, 0.06, 0.17, COL.white, { jit: 0 });
    } },
    impWing: { cap: 20, rad: 0.12, shadow: false, build: (S) => {
      // extends along +x from the root, membrane in the x-y plane
      S.seg([0, 0, 0], [0.32, 0.18, 0], 0.025, 0.02, MCOL.horn, { n: 4 });
      for (const [x, y, w, h] of [[0.12, 0.0, 0.2, 0.2], [0.24, 0.02, 0.16, 0.24], [0.33, 0.06, 0.08, 0.2]]) S.box(w, h, 0.02, x, y, 0, MCOL.impWing, { jit: 0.05 });
    } },
    // ---------------- bat
    batBody: { cap: 16, rad: 0.16, build: (S) => {
      S.ico(0.2, 0, 0, 0, MCOL.bat, { d: 1, sc: [1, 0.95, 1.1], rough: 0.95 });
      S.box(0.26, 0.2, 0.22, 0, -0.02, -0.04, MCOL.batD, { r: [0.3, 0, 0] });
      for (const s of [-1, 1]) {
        S.cone(0.07, 0.2, s * 0.1, 0.22, 0.02, MCOL.batD, { n: 4, r: [0, 0, s * -0.25] });                 // ears
        S.box(0.06, 0.05, 0.03, s * 0.065, 0.05, 0.18, MCOL.batEye, { jit: 0, emis: 0.45 });
        S.cone(0.02, 0.06, s * 0.04, -0.06, 0.17, COL.white, { n: 3, r: [PI, 0, 0] });                       // fangs
      }
      S.box(0.08, 0.08, 0.06, 0, 0.0, 0.2, mulC(MCOL.batD, 0.8), {});
    } },
    batWing: { cap: 32, rad: 0.14, shadow: false, build: (S) => {
      S.seg([0, 0, 0], [0.3, 0.06, -0.02], 0.028, 0.022, MCOL.batD, { n: 4 });
      for (const [x, y] of [[0.62, 0.12], [0.58, -0.08], [0.42, -0.18]]) S.seg([0.3, 0.06, -0.02], [x, y, -0.05], 0.018, 0.01, MCOL.batD, { n: 3 });
      S.box(0.3, 0.24, 0.02, 0.17, -0.04, -0.01, MCOL.batWing, { jit: 0.04 });
      S.box(0.26, 0.22, 0.02, 0.45, -0.02, -0.03, MCOL.batWing, { jit: 0.04, r: [0, 0, -0.1] });
    } },
    // ---------------- wisp
    wispCore: { cap: 10, rad: 0.18, build: (S) => {
      S.ico(0.22, 0, 0, 0, MCOL.wisp, { d: 1, emis: 0.5, jit: 0, rough: 0.2 });
      for (const s of [-1, 1]) S.box(0.06, 0.09, 0.03, s * 0.07, 0.03, 0.2, COL.black, { jit: 0 });
    } },
    wispFlame: { cap: 60, rad: 0.08, shadow: false, build: (S) => { S.cone(0.12, 0.42, 0, 0.2, 0, MCOL.wispF, { n: 4, emis: 0.45, jit: 0 }); } },
    // ---------------- stone golem (boss)
    golTorso: { cap: 2, rad: 0.7, build: (S) => {
      S.rock(0.55, 0, 0.05, 0, MCOL.stoneD, { s: [0.62, 0.42, 0.5], sq: 1 });                               // pelvis block
      S.rock(0.9, 0, 0.95, 0, MCOL.stone, { sq: 0.85 });                                                     // chest
      S.box(1.6, 0.3, 1.1, 0, 1.55, -0.05, MCOL.moss, { l: L.rock, r: [0, 0, 0.04] });                        // mossy shoulders
      S.box(1.0, 0.18, 0.8, 0.2, 1.72, -0.1, MCOL.mossD, { l: L.rock });
      for (const [x, y, z] of [[-0.55, 1.4, 0.48], [0.4, 1.5, 0.5], [0.7, 1.36, -0.4], [-0.3, 1.45, -0.55]]) S.box(0.1, 0.32, 0.1, x, y - 0.16, z, MCOL.mossD, { l: L.rock });  // hanging moss
      S.rock(0.32, 0.55, 1.75, -0.2, MCOL.stoneL, {}); S.rock(0.26, -0.6, 1.72, 0.1, MCOL.stoneD, {});
      S.box(1.64, 0.05, 0.1, 0, 1.38, 0.5, MCOL.stoneRim, { l: L.rock, jit: 0 }); S.box(0.1, 0.05, 1.0, 0.8, 1.38, 0, MCOL.stoneRim, { l: L.rock, jit: 0 }); S.box(0.1, 0.05, 1.0, -0.8, 1.38, 0, MCOL.stoneRim, { l: L.rock, jit: 0 });   // rim under the shoulders
    } },
    golRune: { cap: 2, rad: 0.2, shadow: false, build: (S) => {
      S.box(0.08, 0.5, 0.06, 0, 0, 0, W, { jit: 0, emis: 0.55 }); S.box(0.4, 0.08, 0.06, 0, 0.1, 0, W, { jit: 0, emis: 0.55 });
      S.box(0.08, 0.2, 0.06, 0.14, -0.18, 0, W, { jit: 0, emis: 0.55, r: [0, 0, 0.6] }); S.box(0.08, 0.2, 0.06, -0.14, -0.18, 0, W, { jit: 0, emis: 0.55, r: [0, 0, -0.6] });
      for (const [x, y, rz] of [[0.42, 0.3, 0.9], [-0.38, -0.32, 0.4], [0.3, -0.5, -0.5]]) S.box(0.05, 0.32, 0.05, x, y, 0, W, { jit: 0, emis: 0.45, r: [0, 0, rz] }); // cracks
    } },
    golHead: { cap: 2, rad: 0.3, build: (S) => {
      S.box(0.62, 0.52, 0.56, 0, 0.24, 0.06, MCOL.stone, { l: L.rock });
      S.box(0.7, 0.14, 0.2, 0, 0.42, 0.28, MCOL.stoneD, { l: L.rock });                                     // brow
      for (const s of [-1, 1]) S.box(0.14, 0.08, 0.04, s * 0.15, 0.3, 0.35, MCOL.rune, { jit: 0, emis: 0.6 });
      S.box(0.34, 0.06, 0.04, 0, 0.1, 0.35, mulC(MCOL.stoneD, 0.5), { jit: 0 });
      S.box(0.66, 0.12, 0.6, 0, 0.53, 0.0, MCOL.moss, { l: L.rock });
      S.box(0.72, 0.05, 0.08, 0, 0.5, 0.33, MCOL.stoneRim, { l: L.rock, jit: 0 });                                // pale rim on the brow
    } },
    golArm: { cap: 4, rad: 0.35, build: (S) => { S.rock(0.42, 0, -0.1, 0, MCOL.stoneL, { sq: 0.9 }); S.box(0.42, 0.7, 0.42, 0, -0.5, 0, MCOL.stone, { l: L.rock }); } },
    golFist: { cap: 8, rad: 0.4, build: (S) => {
      S.box(0.44, 0.6, 0.44, 0, -0.3, 0, MCOL.stoneD, { l: L.rock });
      S.rock(0.42, 0, -0.85, 0.04, MCOL.stone, { sq: 1 }); S.box(0.62, 0.3, 0.6, 0, -0.85, 0.04, MCOL.stone, { l: L.rock });
      for (let k = 0; k < 3; k++) S.box(0.14, 0.12, 0.12, -0.18 + k * 0.18, -1.0, 0.3, MCOL.stoneRim, { l: L.rock });  // knuckles (rim tone)
      S.box(0.64, 0.06, 0.62, 0, -0.69, 0.04, MCOL.stoneRim, { l: L.rock, jit: 0 });                                  // pale top edge of the fist
    } },
    golLeg: { cap: 4, rad: 0.35, build: (S) => { S.box(0.5, 0.9, 0.52, 0, -0.45, 0, MCOL.stoneD, { l: L.rock }); S.box(0.62, 0.32, 0.8, 0, -1.02, 0.1, MCOL.stone, { l: L.rock }); S.box(0.56, 0.14, 0.56, 0, -0.05, 0, MCOL.moss, { l: L.rock }); } },
    golRock: { cap: 8, rad: 0.45, build: (S) => { S.rock(0.55, 0, 0, 0, MCOL.stone, { sq: 0.95 }); S.box(0.5, 0.14, 0.4, 0.05, 0.38, 0.05, MCOL.moss, { l: L.rock, r: [0.2, 0.4, 0.1] }); } },
    // ---------------- markers (drawn by drawMarkers, never by a poser)
    alert: { cap: 24, rad: 0.05, shadow: false, build: (S) => {
      S.box(0.17, 0.5, 0.09, 0, 0.36, -0.02, COL.black, { jit: 0 }); S.box(0.17, 0.17, 0.09, 0, -0.02, -0.02, COL.black, { jit: 0 });
      S.box(0.1, 0.42, 0.08, 0, 0.36, 0.02, [1.6, 1.25, 0.3], { jit: 0, emis: 0.4 }); S.box(0.1, 0.1, 0.08, 0, -0.02, 0.02, [1.6, 1.25, 0.3], { jit: 0, emis: 0.4 });
    } },
    glow: { cap: 260, rad: 0.04, shadow: false, build: (S) => { S.box(1, 1, 1, 0, 0, 0, W, { jit: 0, emis: 0.5 }); } },
    shard: { cap: 160, rad: 0.12, build: (S) => { S.cone(0.5, 1, 0, 0.5, 0, MCOL.stone, { n: 4, l: L.rock, jit: 0.1 }); S.box(0.6, 0.12, 0.6, 0, 0.02, 0, MCOL.stoneD, { l: L.rock, jit: 0.1 }); } },
    // ---------------- level 2 boss: the Moss Warden (the golem's body plan in bark and moss, lantern eyes, a lantern
    // heart, glow-caps on the shoulders), its thorn pod and the bramble patch the pod leaves. Built after every level-1
    // part so the level-1 kits come out of the soup unchanged; empty batches draw nothing.
    wTorso: { cap: 2, rad: 0.7, build: (S) => {
      const c = WCOL;
      S.rock(0.55, 0, 0.05, 0, c.barkD, { s: [0.62, 0.42, 0.5], sq: 1 });
      S.rock(0.9, 0, 0.95, 0, c.bark, { sq: 0.8 });
      for (const [x, z, rz] of [[-0.42, 0.62, 0.12], [0.1, 0.7, -0.05], [0.5, 0.58, -0.14]]) S.box(0.12, 1.1, 0.08, x, 0.95, z, c.barkL, { l: L.wood, r: [0.08, 0, rz] });   // bark ridges
      S.box(1.7, 0.36, 1.16, 0, 1.56, -0.05, c.moss, { l: L.thatch, r: [0, 0, 0.05] });                         // mossy shoulders
      S.box(1.1, 0.22, 0.86, 0.15, 1.78, -0.1, c.mossL, { l: L.thatch });
      for (const [x, y, z, h] of [[-0.6, 1.42, 0.5, 0.5], [-0.2, 1.46, 0.56, 0.34], [0.42, 1.5, 0.52, 0.44], [0.75, 1.36, -0.42, 0.4], [-0.32, 1.45, -0.58, 0.55]]) S.box(0.1, h, 0.1, x, y - h / 2, z, c.mossD, { l: L.thatch });   // hanging moss
      for (const [x, z, s] of [[0.62, 0.1, 1], [0.78, -0.25, 0.7], [-0.7, 0.18, 0.85]]) {                     // glow-caps
        S.box(0.06 * s, 0.16 * s, 0.06 * s, x, 1.82, z, c.stem, { jit: 0 }); S.box(0.24 * s, 0.09 * s, 0.24 * s, x, 1.92 + 0.05 * s, z, c.cap, { jit: 0, emis: 0.35 });
      }
      S.box(1.7, 0.05, 0.1, 0, 1.38, 0.52, c.mossL, { l: L.thatch, jit: 0 });
    } },
    wHeart: { cap: 2, rad: 0.2, shadow: false, build: (S) => {           // lantern heart in a cage of roots
      S.box(0.36, 0.42, 0.2, 0, 0, 0, W, { jit: 0, emis: 0.6 });
      for (const x of [-0.22, 0, 0.22]) S.box(0.06, 0.56, 0.06, x, 0, 0.1, WCOL.barkD, { jit: 0 });
      S.box(0.56, 0.07, 0.07, 0, 0.26, 0.1, WCOL.barkD, { jit: 0 }); S.box(0.56, 0.07, 0.07, 0, -0.26, 0.1, WCOL.barkD, { jit: 0 });
    } },
    wHead: { cap: 2, rad: 0.3, shadow: false, build: (S) => {
      const c = WCOL;
      S.box(0.64, 0.54, 0.58, 0, 0.24, 0.06, c.bark, { l: L.wood });
      S.box(0.74, 0.16, 0.22, 0, 0.43, 0.28, c.barkD, { l: L.wood });                                       // brow
      for (const s of [-1, 1]) { S.box(0.17, 0.12, 0.05, s * 0.16, 0.3, 0.36, c.eye, { jit: 0, emis: 0.75 }); S.box(0.21, 0.04, 0.06, s * 0.16, 0.37, 0.37, c.barkD, { jit: 0 }); }   // lantern eyes under the brow
      S.box(0.36, 0.07, 0.04, 0, 0.1, 0.36, mulC(c.barkD, 0.5), { jit: 0 });
      S.box(0.7, 0.16, 0.64, 0, 0.55, 0.0, c.moss, { l: L.thatch });
      for (const [x, z, rz] of [[-0.24, -0.05, 0.5], [0.26, 0.02, -0.55], [0.05, -0.2, 0.1]]) S.seg([x, 0.6, z], [x * 1.8, 0.95, z - 0.1], 0.05, 0.02, c.barkL, { n: 4, r: [0, 0, rz] });   // twig antlers
    } },
    wArm: { cap: 4, rad: 0.35, shadow: false, build: (S) => { S.rock(0.42, 0, -0.1, 0, WCOL.barkL, { sq: 0.85 }); S.box(0.4, 0.72, 0.4, 0, -0.5, 0, WCOL.bark, { l: L.wood }); S.box(0.44, 0.12, 0.44, 0, -0.2, 0, WCOL.moss, { l: L.thatch }); } },
    wFist: { cap: 8, rad: 0.4, build: (S) => {
      const c = WCOL;
      S.box(0.42, 0.6, 0.42, 0, -0.3, 0, c.barkD, { l: L.wood });
      S.rock(0.42, 0, -0.85, 0.04, c.bark, { sq: 1 }); S.box(0.62, 0.3, 0.6, 0, -0.85, 0.04, c.bark, { l: L.wood });
      for (let k = 0; k < 3; k++) S.cone(0.06, 0.26, -0.18 + k * 0.18, -1.08, 0.3, c.barkL, { n: 4, r: [PI, 0, 0] });   // root claws
      S.box(0.64, 0.08, 0.62, 0, -0.69, 0.04, c.mossL, { l: L.thatch, jit: 0 });
    } },
    wLeg: { cap: 4, rad: 0.35, build: (S) => { S.box(0.5, 0.9, 0.52, 0, -0.45, 0, WCOL.barkD, { l: L.wood }); S.box(0.66, 0.32, 0.84, 0, -1.02, 0.1, WCOL.bark, { l: L.wood }); S.box(0.58, 0.16, 0.58, 0, -0.05, 0, WCOL.moss, { l: L.thatch }); } },
    wPod: { cap: 8, rad: 0.45, build: (S) => {
      S.ico(0.42, 0, 0, 0, WCOL.pod, { d: 1, rough: 0.8 });
      for (let k = 0; k < 10; k++) { const a = k * 2.39, y = Math.cos(k * 1.7) * 0.8; S.cone(0.07, 0.3, Math.sin(a) * 0.36 * Math.sqrt(1 - y * y), y * 0.36, Math.cos(a) * 0.36 * Math.sqrt(1 - y * y), WCOL.thorn, { n: 3, r: [Math.acos(y), a, 0] }); }
      S.box(0.12, 0.12, 0.12, 0, 0.42, 0, WCOL.cap, { jit: 0, emis: 0.3 });
    } },
    bramble: { cap: 96, rad: 0.3, build: (S) => {                         // one tangled stem with thorns; a patch is ~9 of them
      const c = WCOL;
      S.seg([0, 0, 0], [0.2, 0.42, 0.1], 0.07, 0.05, c.vine, { n: 4 }); S.seg([0.2, 0.42, 0.1], [0.05, 0.7, -0.12], 0.05, 0.025, c.vineL, { n: 4 });
      S.seg([0, 0.1, 0], [-0.3, 0.32, 0.05], 0.05, 0.03, c.vine, { n: 4 });
      for (const [x, y, z, rz] of [[0.14, 0.3, 0.1, -1.2], [0.15, 0.55, 0, 1.1], [-0.18, 0.24, 0.05, 1.3], [0.06, 0.66, -0.1, -0.9]]) S.cone(0.035, 0.16, x, y, z, c.thorn, { n: 3, r: [0, 0, rz] });
    } },
  });
  // night slimes (level 2): the same body, a faint inner glow (emissive) so they read in the dark
  makeKit('slimeGlow', {
    body: { cap: 40, rad: 0.32, build: (S) => {
      S.add(gDome(10, 5), { s: [0.5, 0.48, 0.5], p: [0, 0, 0], c: NCOL.slime, smooth: true, rough: 0.28, jit: 0, emis: 0.09, c2: [NCOL.slimeD[0], NCOL.slimeD[1], NCOL.slimeD[2], (v) => smooth(0.25, 0, v.y)] });
      S.cyl(0.5, 0.05, 0, 0, 0, NCOL.slimeD, { n: 10, rough: 0.3, rt: 0.96, emis: 0.05 });
      S.ico(0.16, 0.05, 0.18, -0.04, NCOL.core, { d: 1, rough: 0.4, sc: [1, 0.8, 1], emis: 0.5 });
      for (const s of [-1, 1]) { S.box(0.08, 0.11, 0.03, s * 0.13, 0.24, 0.43, COL.black, { jit: 0, r: [-0.35, 0, 0] }); S.box(0.03, 0.03, 0.02, s * 0.12 + 0.015, 0.27, 0.452, COL.white, { jit: 0, r: [-0.35, 0, 0], emis: 0.3 }); }
      S.box(0.12, 0.03, 0.02, 0, 0.13, 0.47, mulC(NCOL.slimeD, 0.4), { jit: 0, r: [-0.6, 0, 0] });
    } },
  });
  registerPoser('goblin', poseGoblin);
  registerPoser('archer', poseArcher);
  registerPoser('imp', poseImp);
  registerPoser('bat', poseBat);
  registerPoser('wisp', poseWisp);
  registerPoser('golem', poseGolem);
  return MK;
}

// ============================================================================================ generic biped
// P (pose): hipY lean twist roll headX headY | shL shZL shYL elL | shR shZR shYR elR | thL knL thZL | thR knR thZR | rootY
function P0() { return { bz: 0, hipY: 0, lean: 0, twist: 0, roll: 0, headX: 0, headY: 0, shL: 0.1, shZL: 0.2, shYL: 0, elL: -0.4, shR: 0.1, shZR: -0.2, shYR: 0, elR: -0.4, thL: 0, knL: 0.1, thZL: 0.04, thR: 0, knR: 0.1, thZR: -0.04, rootY: 0, wRX: 0, wRY: 0, wRZ: 0, sq: 1 }; }
const PP = P0();
function resetP() { const d = P0(); for (const k in d) PP[k] = d[k]; return PP; }
/** Walk / run cycle (action-anime exaggeration: high knees, counter-swing, bounce). k = 0..1 blend, amp scale. */
function cycle(P, ph, k, amp = 1) {
  if (k < 0.01) return;
  const sw = Math.sin(ph), cw = Math.cos(ph);
  P.rootY += Math.abs(cw) * 0.06 * k * amp; P.lean += 0.22 * k; P.twist += sw * 0.15 * k;
  P.thL = lerp(P.thL, -sw * 0.9 * amp - 0.12, k); P.thR = lerp(P.thR, sw * 0.9 * amp - 0.12, k);
  P.knL = lerp(P.knL, Math.max(0, sw) * 1.3 * amp + 0.2, k); P.knR = lerp(P.knR, Math.max(0, -sw) * 1.3 * amp + 0.2, k);
  P.shL = lerp(P.shL, sw * 0.8 * amp, k); P.shR = lerp(P.shR, -sw * 0.8 * amp, k); P.elL = lerp(P.elL, -0.9, k); P.elR = lerp(P.elR, -0.9, k);
}
/**
 * Draw a biped from a config: body batch (hips+torso in one piece, origin at the hips), head batch, limbs (shared limb
 * batch scaled, or kind batches), weapon callback on the right/left hand. Returns { M0, Mb, Mh, hR, hL }.
 */
function biped(m, cfg, P, fl, tint) {
  const K = MK, M = MS, s = (m.scale || 1) * (cfg.s || 1);
  const [rx, rz] = recoil(m), wq = 1 + (1 - (P.sq || 1)) * 0.5;                // squash keeps the volume (wider)
  const bx = -Math.sin(m.yaw || 0) * (P.bz || 0), bzz = -Math.cos(m.yaw || 0) * (P.bz || 0);   // pose step back (recoil)
  const M0 = xf(M[0], null, m.x + rx + bx, m.y + (m.yOff || 0) + P.rootY * s, m.z + rz + bzz, 0, m.yaw, 0, s * wq, s * (P.sq || 1), s * wq);
  const Mb = xf(M[1], M0, 0, cfg.hip + P.hipY, 0, P.lean, P.twist, P.roll); K[cfg.body].put(Mb, fl, tint);
  const Mh = xf(M[2], Mb, 0, cfg.neck, cfg.neckZ || 0, P.headX, P.headY, 0); K[cfg.head].put(Mh, fl, tint);
  const out = { M0, Mb, Mh, hR: null, hL: null };
  const [ua, fa] = cfg.arm, [th, sh] = cfg.leg;
  for (const [side, shX, shZ, shY, el, mi] of [[1, P.shL, P.shZL, P.shYL, P.elL, 3], [-1, P.shR, P.shZR, P.shYR, P.elR, 7]]) {
    const Mu = xf(M[mi], Mb, side * cfg.shoulderX, cfg.shoulderY, cfg.shoulderZ || 0, shX, shY, shZ);
    if (ua.b) K[ua.b].put(xf(M[mi + 1], Mu, 0, 0, 0, 0, 0, side < 0 ? PI : 0), fl, tint); else K.limb.put(xf(M[mi + 1], Mu, 0, 0, 0, 0, 0, 0, ua.w, ua.l, ua.w), fl, ua.c);
    const Mf = xf(M[mi + 2], Mu, 0, -ua.l, 0, el, 0, 0);
    if (fa.b) K[fa.b].put(Mf, fl, tint); else K.limb.put(xf(M[mi + 3], Mf, 0, 0, 0, 0, 0, 0, fa.w, fa.l, fa.w), fl, fa.c);
    const Mhand = xf(M[side > 0 ? 11 : 12], Mf, 0, -fa.l, 0, 0, 0, 0);
    if (side > 0) out.hL = Mhand; else out.hR = Mhand;
  }
  for (const [side, t, k, tz, mi] of [[1, P.thL, P.knL, P.thZL, 13], [-1, P.thR, P.knR, P.thZR, 16]]) {
    const Mt = xf(M[mi], Mb, side * cfg.hipX, -0.04, 0, t, 0, tz);
    if (th.b) K[th.b].put(Mt, fl, tint); else K.limb.put(xf(M[mi + 1], Mt, 0, 0, 0, 0, 0, 0, th.w, th.l, th.w * 1.05), fl, th.c);
    const Ms = xf(M[mi + 2], Mt, 0, -th.l, 0, k, 0, 0);
    if (sh.b) K[sh.b].put(Ms, fl, tint); else K.limb.put(xf(M[19 + (side > 0 ? 0 : 1)], Ms, 0, 0, 0, 0, 0, 0, sh.w, sh.l, sh.w * 1.15), fl, sh.c);
  }
  return out;
}
const mulT = (c, t) => (t ? [c[0] * t[0], c[1] * t[1], c[2] * t[2]] : c);
const stAt = (m, name) => m.st === name;
/** Hit flinch: quick snap back, recover (light units). */
function flinch(P, m) {
  const k = m.flinch || 0; if (k <= 0) return;
  P.lean -= 0.6 * k; P.headX -= 0.5 * k; P.shL -= 0.9 * k; P.shR -= 0.9 * k; P.shZL += 0.5 * k; P.shZR -= 0.5 * k;
  // round 3 (M2b): squash to ~70 % height on the hit frame, a small stretch overshoot as it springs back (0.2 s)
  const q = Math.sqrt(k); P.sq *= 1 - 0.3 * q + (q < 0.5 ? 0.08 * Math.sin((0.5 - q) / 0.5 * PI) : 0);   // sqrt: holds longer
}
/** Pose-level recoil along the blow (m.rcx/rcz set on the hit, monsters.js): up to 0.3 u (~8 px), on top of the knock-back. */
// round 3 (M2b): 0.5 u (~12 texels at play zoom), plus the hit-stop shake (actors.js hitShake, real time)
const recoil = (m, amt = 0.5) => { const k = (m.flinch || 0) * amt, hs = hitShake(m, 0.07 * amt / 0.5); return [(m.rcx || 0) * k + hs, (m.rcz || 0) * k - hs * 0.5]; };
/** Appear posing: stepping out (run), rising (crouch → stand). */
function appearPose(P, m) { if (m.st !== 'appear') return; const u = sat(m.stT / (m.appearDur || 1)); if (m.appearType === 'rise') { P.sq = lerp(0.55, 1, easeOut(u)); P.lean += 0.4 * (1 - u); } }

// ============================================================================================ goblin
const GOB = { body: 'gobBody', head: 'gobHead', hip: 0.5, neck: 0.5, neckZ: 0.02, shoulderX: 0.27, shoulderY: 0.44, hipX: 0.11, arm: [{ w: 0.1, l: 0.26, c: MCOL.gob }, { w: 0.1, l: 0.26, c: MCOL.gob }], leg: [{ w: 0.12, l: 0.24, c: MCOL.gobD }, { w: 0.12, l: 0.26, c: MCOL.gob }] };
/** goblin m: st idle|chase|wind|swing|recover|hurt|appear, stT, phase, speedK */
export function poseGoblin(K, m) {
  const P = resetP(), t = m.stT || 0, fl = flashK(m.flash || 0);
  P.lean = 0.12; P.headX = -0.1; P.hipY = Math.sin(G.time * 3 + m.id) * 0.012; P.shL = 0.2; P.shR = -0.1; P.elR = -0.9; P.knL = P.knR = 0.25; P.thL = P.thR = -0.12;   // hunched
  let wRX = 0.5, wRZ = 0;
  cycle(P, m.phase || 0, sat(m.speedK || 0), 1.15);
  if (stAt(m, 'wind')) {
    // anticipation: club up behind the head, torso coiled back, weight on the back leg (the 0.35 s telegraph)
    const u = easeOut(sat(t / 0.12)), shake = Math.sin(G.time * 60) * 0.03 * sat(t / 0.2);
    P.lean = 0.12 - 0.3 * u; P.twist = -0.55 * u + shake; P.headX = -0.2; P.shR = lerp(-0.1, -2.8, u); P.shZR = -0.3; P.elR = -0.5 * u; wRX = lerp(0.5, 0.2, u);
    P.thL = -0.5 * u; P.knL = 0.4; P.thR = 0.3 * u; P.knR = 0.5; P.shL = -0.6 * u; P.shZL = 0.6;
  } else if (stAt(m, 'swing') || stAt(m, 'recover')) {
    // snap down and across (0.1 s), hold the end pose
    const u = stAt(m, 'swing') ? 1 - Math.pow(1 - sat(t / 0.1), 4) : 1;
    P.lean = lerp(-0.18, 0.55, u); P.twist = lerp(-0.55, 0.45, u); P.shR = lerp(-2.8, -0.55, u); P.shZR = -0.3 + 0.2 * u; P.elR = lerp(-0.5, -0.1, u); wRX = lerp(0.2, 1.3, u);
    P.thL = -0.7; P.knL = 0.7; P.thR = 0.45; P.knR = 0.3; P.shL = 0.5; P.shZL = 0.7; P.headX = 0.1;
    if (stAt(m, 'recover')) { const r = smooth(0.2, 0.45, t); P.lean = lerp(0.55, 0.12, r); P.twist = lerp(0.45, 0, r); P.shR = lerp(-0.55, -0.1, r); }
  }
  flinch(P, m); appearPose(P, m);
  const o = biped(m, GOB, P, fl, m.tint);
  if (o.hR) MK.gobClub.put(xf(MS[21], o.hR, 0, -0.02, 0.02, wRX + HPI * 0.6, 0, wRZ), fl, null);
  return o.M0;
}

// ============================================================================================ skeleton archer
const SKEL = { body: 'skelBody', head: 'skelSkull', hip: 0.78, neck: 0.58, neckZ: 0.0, shoulderX: 0.22, shoulderY: 0.54, hipX: 0.1, arm: [{ w: 0.06, l: 0.3, c: MCOL.bone }, { w: 0.05, l: 0.28, c: MCOL.boneD }], leg: [{ w: 0.07, l: 0.38, c: MCOL.bone }, { w: 0.06, l: 0.4, c: MCOL.boneD }] };
/** archer m: st idle|move|aim|loose|recover|hurt|appear, aimK (0..1 draw) */
export function poseArcher(K, m) {
  const P = resetP(), t = m.stT || 0, fl = flashK(m.flash || 0);
  P.hipY = Math.sin(G.time * 2.4 + m.id) * 0.01; P.headY = Math.sin(G.time * 0.9 + m.id) * 0.25; P.shL = 0.15; P.elL = -0.6; P.shR = 0.05; P.elR = -0.3;
  let bowAim = 0;
  cycle(P, m.phase || 0, sat(m.speedK || 0), 0.9);
  if (stAt(m, 'aim') || stAt(m, 'loose')) {
    // side-on stance: bow arm straight at the target, string hand drawn back to the jaw; the 0.6 s aim telegraph
    const dk = stAt(m, 'aim') ? easeOut(sat(t / 0.25)) : 1, rel = stAt(m, 'loose') ? easeOut(sat(t / 0.04)) : 0;
    P.twist = 0.6 * dk; P.headY = -0.75 * dk; P.lean = -0.04; bowAim = dk;
    P.shL = lerp(0.15, -1.57, dk) + (m.aimPitch || 0); P.shZL = lerp(0.2, 0.05, dk); P.shYL = -0.55 * dk; P.elL = lerp(-0.6, -0.02, dk);
    // M-c: at full draw the string elbow rides high and the torso leans back a touch; the loose snaps in 40 ms: string
    // hand flies back past the skull, bow arm kicks up, the body recoils a small step back, settling over 0.25 s
    const kick = rel * (1 - smooth(0.06, 0.3, t));
    P.shL -= 0.4 * kick; P.elL -= 0.2 * kick; P.lean = -0.04 - 0.06 * dk - 0.25 * kick; P.headX = -0.15 * kick; P.twist += 0.15 * kick; P.bz = 0.14 * kick;
    P.shR = lerp(lerp(0.05, -1.6, dk), -1.0, rel); P.shZR = lerp(0.45 * dk, 0.95, rel); P.shYR = lerp(0.55 * dk, 1.05, rel); P.elR = lerp(lerp(-0.3, -2.4, dk), -0.3, rel);
    P.thL = -0.3; P.knL = 0.2; P.thR = 0.32 + 0.2 * kick; P.knR = 0.15; P.thZL = 0.15; P.thZR = -0.15;
    if (stAt(m, 'aim') && t > 0.45) P.shR += Math.sin(G.time * 70) * 0.02;                     // the string trembles before release
  } else if (stAt(m, 'recover')) {
    // continues the loose recoil (it ends at 0.12 s with the kick still high), then eases back to the guard
    const r = smooth(0, 0.35, t), kk = 0.85 * (1 - smooth(0, 0.22, t));
    P.twist = 0.6 * (1 - r) + 0.15 * kk; P.shL = lerp(-1.57, 0.15, r) - 0.4 * kk; P.shYL = -0.55 * (1 - r); P.elL = lerp(-0.02, -0.6, r) - 0.2 * kk;
    P.lean = -0.1 * (1 - r) - 0.25 * kk; P.headX = -0.15 * kk; P.headY = -0.75 * (1 - r); P.bz = 0.14 * kk;
    P.shR = lerp(-1.0, 0.05, r); P.shZR = lerp(0.95, -0.2, r); P.shYR = 1.05 * (1 - r); P.elR = -0.3;
  }
  flinch(P, m); appearPose(P, m);
  const o = biped(m, SKEL, P, fl, m.tint);
  if (o.hL) MK.skelBow.put(bowAim > 0.2 ? xf(MS[21], o.hL, 0, -0.03, 0, HPI, 0, HPI * 0.15) : xf(MS[21], o.hL, 0, -0.03, 0, HPI * 0.35, 0, 0.25), fl, null);
  return o.M0;
}

// ============================================================================================ imp
const IMP = { body: 'impBody', head: 'impHead', hip: 0.42, neck: 0.42, neckZ: 0.02, shoulderX: 0.22, shoulderY: 0.34, hipX: 0.09, arm: [{ w: 0.08, l: 0.2, c: MCOL.imp }, { w: 0.08, l: 0.2, c: MCOL.impD }], leg: [{ w: 0.09, l: 0.2, c: MCOL.impD }, { w: 0.08, l: 0.2, c: MCOL.imp }] };
/** imp m: st idle|move|charge|throw|recover|hurt|appear, chargeK */
export function poseImp(K, m) {
  const P = resetP(), t = m.stT || 0, fl = flashK(m.flash || 0);
  const hop = Math.abs(Math.sin(G.time * 5 + m.id)) * 0.05; P.rootY = hop; P.lean = 0.1;
  P.shL = -0.2; P.shR = -0.2; P.elL = -1.2; P.elR = -1.2; P.shZL = 0.5; P.shZR = -0.5;
  let flap = Math.sin(G.time * 18 + m.id) * 0.5;
  cycle(P, m.phase || 0, sat(m.speedK || 0), 1.2);
  if (stAt(m, 'charge')) {
    // both hands up over the head, the orb grows between them; body leans back
    const u = easeOut(sat(t / 0.2));
    P.lean = -0.3 * u; P.headX = -0.3 * u; P.shL = P.shR = lerp(-0.2, -2.9, u); P.shZL = 0.3; P.shZR = -0.3; P.elL = P.elR = -0.5 * u; flap = Math.sin(G.time * 30) * 0.7;
    P.rootY += 0.1 * u + Math.sin(G.time * 40) * 0.01;
  } else if (stAt(m, 'throw') || stAt(m, 'recover')) {
    const u = stAt(m, 'throw') ? 1 - Math.pow(1 - sat(t / 0.1), 3) : 1;
    P.lean = lerp(-0.3, 0.5, u); P.shL = P.shR = lerp(-2.9, -1.3, u); P.elL = P.elR = -0.1; P.headX = 0.1;
    if (stAt(m, 'recover')) { const r = smooth(0.1, 0.4, t); P.lean = lerp(0.5, 0.1, r); P.shL = P.shR = lerp(-1.3, -0.2, r); P.elL = P.elR = lerp(-0.1, -1.2, r); }
  }
  flinch(P, m); appearPose(P, m);
  const o = biped(m, IMP, P, fl, m.tint);
  for (const side of [1, -1]) MK.impWing.put(xf(MS[22], o.Mb, side * 0.1, 0.3, -0.16, 0, side > 0 ? -0.5 - flap * 0.6 : PI + 0.5 + flap * 0.6, side * 0.35), fl, null);
  return o.M0;
}

// ============================================================================================ bat
/** bat m: fly (hover height), st idle|hover|tele|dive|climb|hurt|appear, flapK */
export function poseBat(K, m) {
  const M = MS, s = m.scale || 1, fl = flashK(m.flash || 0), t = m.stT || 0;
  let flapRate = 16, flapAmp = 0.9, wingFold = 0, pitch = 0.15, rollZ = m.bank || 0, shake = 0;
  if (stAt(m, 'tele')) { flapRate = 26; flapAmp = 0.6; wingFold = -0.5 * sat(t / 0.15); pitch = -0.4; shake = Math.sin(G.time * 70) * 0.05; }   // wings up, body tilted back
  else if (stAt(m, 'dive')) { flapRate = 0; wingFold = 1.25; pitch = 0.9; }                                                                     // wings swept back
  else if (stAt(m, 'climb')) { flapRate = 22; pitch = -0.2; }
  const ph = G.time * flapRate + m.id * 1.7, flap = flapRate ? Math.sin(ph) * flapAmp : 0;
  const bob = flapRate ? -Math.sin(ph) * 0.05 : 0;
  const [rx, rz] = recoil(m, 0.55), fq = 1 - 0.3 * (m.flinch || 0);
  const M0 = xf(M[0], null, m.x + shake + rx, m.y + (m.yOff || 0) + (m.fly || 0) + bob, m.z + rz, 0, m.yaw, 0, s, s * fq, s);
  const Mb = xf(M[1], M0, 0, 0, 0, pitch - (m.flinch || 0) * 0.6, 0, rollZ); MK.batBody.put(Mb, fl, m.tint);
  for (const side of [1, -1]) {
    const fold = wingFold, ang = flap + (fold > 0 ? 0 : fold);
    const Mw = xf(M[2], Mb, side * 0.14, 0.04, -0.02, 0, side > 0 ? fold * 0.9 : PI - fold * 0.9, side * ang);
    MK.batWing.put(Mw, fl, m.tint);
  }
  return M0;
}

// ============================================================================================ wisp
/** wisp m: fly, st idle|hover|inflate|fire|recover|hurt|appear, inflateK */
export function poseWisp(K, m) {
  const M = MS, fl = flashK(m.flash || 0), t = m.stT || 0;
  let sc = (m.scale || 1) * (1 + Math.sin(G.time * 4 + m.id) * 0.05);
  // static discharge (m.staticT > 0, set by monsters.js after a sword hit, 0.45 s): swells and jitters as it charges
  const stK = m.staticT > 0 ? sat(1 - m.staticT / 0.45) : 0;
  if (stK > 0) sc *= 1 + 0.3 * stK + Math.sin(G.time * 90) * 0.04 * stK;
  if (stAt(m, 'inflate')) sc *= 1 + 0.4 * easeInOut(sat(t / 0.8));                  // inflate telegraph (creatures-ai §4)
  else if (stAt(m, 'fire')) { const u = sat(t / 0.16); sc *= 1.4 - 0.4 * (1 - Math.pow(1 - u, 2)) - Math.sin(u * PI) * 0.15; }  // snap back
  sc *= 1 - (m.flinch || 0) * 0.28;
  const y = m.y + (m.yOff || 0) + (m.fly || 0) + Math.sin(G.time * 2.2 + m.id) * 0.08;
  const [rx, rz] = recoil(m, 0.5);
  const M0 = xf(M[0], null, m.x + rx, y, m.z + rz, 0, m.yaw, 0, sc, sc, sc);
  MK.wispCore.put(M0, Math.max(fl, stK > 0 ? 0.45 + 0.55 * stK * (Math.sin(G.time * 70) > 0 ? 1 : 0.5) : 0), stK > 0 ? [1.5, 1.8, 2.4] : m.tint);
  if (stK > 0) {
    // electric arcs: 3 jagged 3-segment bolts from the core, re-rolled every 50 ms, longer as the charge builds
    const seed = Math.floor(G.time * 20) * 7.13 + (m.id || 0), len = 0.45 + 0.6 * stK, cy = y;
    const rnd = (k) => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    for (let b = 0; b < 3; b++) {
      let px = m.x + rx, py = cy, pz = m.z + rz; const a0 = rnd(b) * TAU, e0 = (rnd(b + 9) - 0.4) * 1.2;
      for (let k = 1; k <= 3; k++) {
        const a = a0 + (rnd(b * 5 + k) - 0.5) * 1.4, e = e0 + (rnd(b * 7 + k) - 0.5) * 1.2, d = len / 3;
        const qx = px + Math.cos(a) * Math.cos(e) * d, qy = py + Math.sin(e) * d, qz = pz + Math.sin(a) * Math.cos(e) * d;
        drawLine(px, py, pz, qx, qy, qz, 0.045, [1.8, 2.2, 2.8]); px = qx; py = qy; pz = qz;
      }
    }
  }
  const n = 5, spin = G.time * 2.2 + m.id;
  for (let k = 0; k < n; k++) {
    const a = spin + k / n * TAU, flick = 0.8 + 0.35 * Math.sin(G.time * 13 + k * 2.1 + m.id);
    MK.wispFlame.put(xf(M[1 + k], M0, Math.cos(a) * 0.12, 0.02, Math.sin(a) * 0.12, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35, 1, flick, 1), fl, m.tint);
  }
  MK.wispFlame.put(xf(M[7], M0, 0, 0.12, -0.02, -0.2, 0, 0, 1.3, 1.25 + 0.25 * Math.sin(G.time * 9 + m.id), 1.3), fl, m.tint);
  return M0;
}

// ============================================================================================ golem (boss)
const GOL = { s: 1, hip: 1.3, neck: 1.62, neckZ: 0.18, shoulderX: 0.98, shoulderY: 1.35, shoulderZ: 0, hipX: 0.38, arm: [{ b: 'golArm', l: 0.85 }, { b: 'golFist', l: 1.0 }], leg: [{ b: 'golLeg', l: 0.0 }, { b: null, l: 0.0, w: 0.001, c: MCOL.stone }] };
/** golem m: st dormant|wake|idle|walk|slamWind|slam|slamRec|throwWind|throw|roar|hurt, stT, phase, rageK (0..1 rune) */
/** Batches for the golem body plan: the stone golem (level 1) or the Moss Warden (level 2, m.warden). */
let GB = null, WB = null;
export function golemBatches(m) {
  if (!GB) {
    GB = { torso: MK.golTorso, rune: MK.golRune, head: MK.golHead, arm: MK.golArm, fist: MK.golFist, leg: MK.golLeg, rock: MK.golRock };
    WB = { torso: MK.wTorso, rune: MK.wHeart, head: MK.wHead, arm: MK.wArm, fist: MK.wFist, leg: MK.wLeg, rock: MK.wPod };
  }
  return m && m.warden ? WB : GB;
}
export function poseGolem(K, m) {
  // round 2b: the boss flash stays on its silhouette at low strength (a full white flash on a body this big bloomed
  // over the whole arena and hid the hero)
  // round 2 (L2): the Moss Warden flashes only its limbs and head (the silhouette's edge), weakly, for the first two
  // frames of a hit; the trunk never lights, so the dark body cannot white out over the hero
  const P = resetP(), t = m.stT || 0, st = m.st;
  // (no emissive at all: a brighter tint on the limbs, which stays bark-dark enough never to bloom; a ground rim ring is
  // drawn in monsters.js)
  const fl = m.warden ? 0 : Math.min(0.35, flashK(m.flash || 0) * 0.35), flE = fl;
  const hitE = m.warden && (m.flash || 0) > 0.18 - 2.4 * 0.034, tc = m.tint || [1, 1, 1], tE = hitE ? [tc[0] * 1.25, tc[1] * 1.22, tc[2] * 1.12] : m.tint;
  P.lean = 0.1; P.shL = 0.15; P.shR = 0.15; P.shZL = 0.28; P.shZR = -0.28; P.elL = -0.35; P.elR = -0.35; P.thL = P.thR = 0; P.knL = P.knR = 0;
  P.hipY = Math.sin(G.time * 1.6) * 0.03;                                     // heavy breathing
  let rockInHand = 0, smear = -1;
  const wk = sat(m.speedK || 0);
  if (wk > 0.01) {
    // heavy stomp: wide sway, little knee lift, shoulders roll
    const ph = m.phase || 0, sw = Math.sin(ph);
    P.roll = sw * 0.08 * wk; P.twist = sw * 0.12 * wk; P.thL = -sw * 0.4 * wk; P.thR = sw * 0.4 * wk; P.rootY = Math.abs(Math.cos(ph)) * 0.08 * wk;
    P.shL = 0.15 + sw * 0.35 * wk; P.shR = 0.15 - sw * 0.35 * wk; P.lean = 0.18 * wk + 0.1;
  }
  if (st === 'dormant') { P.hipY = -0.7; P.lean = 0.7; P.headX = 0.4; P.shL = P.shR = -0.4; P.elL = P.elR = -1.2; P.thL = P.thR = -1.3; P.knL = P.knR = 0; }
  else if (st === 'wake') {
    const u = easeInOut(sat(t / 1.6)), shake = Math.sin(G.time * 50) * 0.02 * (1 - u);
    P.hipY = lerp(-0.7, 0, u); P.lean = lerp(0.7, -0.15, u) + shake; P.headX = lerp(0.4, -0.35, u); P.shL = P.shR = lerp(-0.4, -0.9, u); P.shZL = lerp(0.28, 0.9, u); P.shZR = -P.shZL; P.elL = P.elR = lerp(-1.2, -0.4, u);
    P.thL = P.thR = lerp(-1.3, 0, u);
  } else if (st === 'slamWind') {
    // 1.2 s (M3): rise and coil over the first 60 % (fists up over the head, lean back, up on the toes), coil a
    // little further while trembling harder, then a dead-still hold over the last 0.12 s before the drop
    const r = easeInOut(sat(t / 0.72)), c2 = smooth(0.72, 1.08, t), tr = t >= 1.08 ? 0 : Math.sin(G.time * 55) * 0.035 * sat(t / 1.08);
    P.lean = -0.32 * r - 0.14 * c2 + tr; P.headX = -0.3 * r - 0.12 * c2; P.shL = P.shR = lerp(0.15, -2.9, r) - 0.18 * c2; P.shZL = 0.18; P.shZR = -0.18; P.elL = P.elR = lerp(-0.35, -0.65, r) - 0.25 * c2;
    P.thL = -0.25 * r; P.thR = 0.2 * r; P.hipY += 0.1 * r + 0.07 * c2; P.sq = 1 + 0.05 * r + 0.03 * c2;
  } else if (st === 'slam' || st === 'slamRec') {
    const u = st === 'slam' ? 1 - Math.pow(1 - sat(t / 0.08), 3) : 1;
    smear = st === 'slam' && u < 0.98 ? u : -1;                                            // ghost fists on the drop
    P.sq = st === 'slam' ? 1 - 0.1 * u : 1 - 0.1 * (1 - smooth(0, 0.2, t));            // squash on the impact, springs back
    P.lean = lerp(-0.46, 0.75, u); P.headX = lerp(-0.42, 0.25, u); P.shL = P.shR = lerp(-3.08, -0.9, u); P.elL = P.elR = lerp(-0.6, -0.15, u); P.hipY = -0.32 * u; P.thL = -0.6 * u; P.knL = 0.6 * u; P.thR = 0.3 * u; P.knR = 0.4 * u;
    if (st === 'slamRec') { const r = smooth(0.3, 0.8, t); P.lean = lerp(0.75, 0.1, r); P.shL = P.shR = lerp(-0.9, 0.15, r); P.hipY = lerp(-0.32, 0, r); P.thL = lerp(-0.6, 0, r); P.knL = lerp(0.6, 0, r); P.thR = P.knR = lerp(0.3, 0, r) * 0.5; }
  } else if (st === 'throwWind') {
    // reach down and rip a rock out of the ground (0–0.4 s), heave it over the right shoulder (0.4–0.9 s)
    const a = smooth(0, 0.35, t), b = smooth(0.4, 0.85, t);
    P.lean = 0.6 * a * (1 - b) - 0.25 * b; P.shR = lerp(lerp(0.15, -0.5, a), -2.7, b); P.elR = lerp(-0.35, -0.9, b); P.shZR = lerp(-0.28, -0.1, b);
    P.twist = -0.4 * b; P.hipY = -0.35 * a * (1 - b); P.thL = -0.4 * a; P.knL = 0.5 * a;
    rockInHand = t > 0.3 ? 1 : 0;
  } else if (st === 'throw') {
    const u = 1 - Math.pow(1 - sat(t / 0.12), 3);
    P.twist = lerp(-0.4, 0.5, u); P.lean = lerp(-0.25, 0.35, u); P.shR = lerp(-2.7, -1.2, u); P.elR = -0.1; P.thL = -0.4; P.knL = 0.3;
    if (t > 0.3) { const r = smooth(0.3, 0.8, t); P.twist = lerp(0.5, 0, r); P.lean = lerp(0.35, 0.1, r); P.shR = lerp(-1.2, 0.15, r); }
  } else if (st === 'roar') {
    const u = easeOut(sat(t / 0.25)), tr = Math.sin(G.time * 40) * 0.02;
    P.lean = -0.3 * u + tr; P.headX = -0.55 * u; P.shL = P.shR = -0.6 * u; P.shZL = 1.2 * u; P.shZR = -1.2 * u; P.elL = P.elR = -0.9 * u;
  }
  if (m.flinch) { P.lean -= 0.14 * m.flinch; P.sq *= 1 - 0.1 * m.flinch; }
  // draw: legs use the golLeg batch (no shin), arms golArm + golFist
  const s = m.scale || 1, M = MS, B = golemBatches(m);
  const [rx, rz] = recoil(m, 0.15), sq = P.sq || 1;
  const M0 = xf(M[0], null, m.x + rx, m.y + (m.yOff || 0) + P.rootY, m.z + rz, 0, m.yaw, 0, s * (1 + (1 - sq) * 0.5), s * sq, s * (1 + (1 - sq) * 0.5));
  const Mb = xf(M[1], M0, 0, GOL.hip + P.hipY, 0, P.lean, P.twist, P.roll); B.torso.put(Mb, fl, m.tint);
  const rk = m.rageK || 0, ek = m.exposeK || 0, rb = m.warden ? WCOL.heart : MCOL.rune, rc = [rb[0] * (1 + rk), rb[1] * (1 - 0.5 * rk), rb[2] * (1 - 0.6 * rk)];
  B.rune.put(xf(M[2], Mb, 0, 1.0, 0.66, -0.15, 0, 0, 1 + 0.25 * ek, 1 + 0.25 * ek, 1), 0, mulC(rc, (0.8 + 0.25 * Math.sin(G.time * (4 + rk * 8))) * (1 + 1.6 * ek)));   // flares in the punish window
  const Mh = xf(M[3], Mb, 0, GOL.neck, GOL.neckZ, P.headX, P.headY, 0); B.head.put(Mh, flE, tE);
  let handR = null;
  for (const [side, shX, shZ, el, mi] of [[1, P.shL, P.shZL, P.elL, 4], [-1, P.shR, P.shZR, P.elR, 7]]) {
    const Mu = xf(M[mi], Mb, side * GOL.shoulderX, GOL.shoulderY, 0, shX, 0, shZ); B.arm.put(Mu, flE, tE);
    const Mf = xf(M[mi + 1], Mu, 0, -0.85, 0, el, 0, 0); B.fist.put(Mf, flE, tE);
    if (smear >= 0) for (let g = 1; g <= 2; g++) {
      // smear frame: two stretched, pale afterimages of the fist further back along the drop arc
      const ua = Math.max(0, smear - 0.16 * g), Mg = xf(M[12 + g * 2 + (side > 0 ? 0 : 1)], Mb, side * GOL.shoulderX, GOL.shoulderY, 0, lerp(-3.08, -0.9, ua), 0, shZ);
      B.fist.put(xf(M[13 + g * 2 + (side > 0 ? 0 : 1)], Mg, 0, -0.85, 0, el, 0, 0, 1 - 0.15 * g, 1.25 + 0.15 * g, 1 - 0.15 * g), 0.12, [1.12, 1.08, 1.02]);
    }
    if (side < 0) handR = xf(M[mi + 2], Mf, 0, -1.05, 0.15, 0, 0, 0);
  }
  for (const [side, th, kn, mi] of [[1, P.thL, P.knL, 10], [-1, P.thR, P.knR, 11]]) B.leg.put(xf(M[mi], Mb, side * GOL.hipX, -0.12, 0, th + kn * 0.5, 0, side * 0.05), flE, tE);
  if (rockInHand && handR) B.rock.put(xf(M[12], handR, 0, -0.3, 0.2, 0.3, G.time, 0, 0.9, 0.9, 0.9), fl, null);
  m._handR = handR ? [handR.elements[12], handR.elements[13], handR.elements[14]] : null;
  return M0;
}

// ============================================================================================ markers
/** '!' above a monster, facing the camera; k = 0..1 pop. */
export function drawAlert(x, y, z, k) {
  const pop = k < 0.25 ? easeOut(k / 0.25) * 1.25 : 1.25 - 0.25 * sat((k - 0.25) / 0.15), bob = Math.sin(G.time * 12) * 0.03;
  MK.alert.put(xf(MS[34], null, x, y + 0.2 + bob, z, 0, CAM.yaw, 0, pop, pop, pop), 0, null);
}
/** Thin glowing line between two points (aim lines); width w, colour tint. */
export function drawLine(x0, y0, z0, x1, y1, z1, w, col) {
  const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dx, dy, dz); if (len < 0.05) return;
  const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, Math.hypot(dx, dz));
  const Myaw = xf(MS[35], null, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, yaw, 0);      // yaw first, then pitch in its frame
  MK.glow.put(xf(MS[36], Myaw, 0, 0, 0, pitch, 0, 0, w, w, len), 0, col);
}
/** Ring of flat glowing tiles on the ground (telegraphs) or of rock shards (shockwave). */
export function drawRing(x, y, z, r, col, o = {}) {
  const n = Math.max(10, Math.min(48, Math.round(r * 5))), tileL = TAU * r / n * (o.fill || 0.62), wid = o.width || 0.14;
  const lit = o.arc === undefined ? n : Math.round(n * Math.max(0, Math.min(1, o.arc)));   // o.arc 0..1: a partial ring (timers)
  for (let i = 0; i < lit; i++) {
    const a = i / n * TAU + (o.spin || 0), px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, py = (o.yAt ? o.yAt(px, pz) : y) + (o.lift || 0.05);
    if (o.shard) { const h = o.shard * (0.6 + 0.5 * Math.abs(Math.sin(i * 7.31))); MK.shard.put(xf(MS[37], null, px, py - 0.05, pz, (Math.sin(i * 3.1) * 0.25), a, Math.cos(i * 5.7) * 0.25, tileL * 0.7, h, wid * 2.2), 0, null); }
    else MK.glow.put(xf(MS[37], null, px, py, pz, 0, a + HPI, 0, tileL, o.thick || 0.03, wid), 0, col);
  }
}
export { KITS };
