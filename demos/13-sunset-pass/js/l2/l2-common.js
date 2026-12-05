// Level 2 sandbox: layout, palette and shared helpers.
// Road space as in level 1: a = up the screen (away from the camera), b = to the right; world x = (b - a)/√2,
// z = (-a - b)/√2 (the camera has a fixed 45° yaw).
import * as THREE from 'three';
import { C } from '../soup.js';
import { mulberry32 } from '../lib/game-core.js';

const SQ = Math.SQRT1_2;
export const toW = (a, b) => [(b - a) * SQ, (-a - b) * SQ];
export const toAB = (x, z) => [-(x + z) * SQ, (x - z) * SQ];
/** Yaw (about +y) that turns local +z toward road direction (da, db). */
export const yawAB = (da, db) => { const [x, z] = toW(da, db); return Math.atan2(x, z); };

// Layout (road space). Land is a flat island at y = 0 in dark water; the garden platform stands in the water behind it.
export const LAY = {
  land: { a0: -18, a1: 5.5, b0: -20, b1: 20 },
  water: -0.7,                                        // still water surface
  island: { a0: 9, a1: 21, b0: -18, b1: -4, top: 1.4 },
  stairs: { a0: 5.2, a1: 9, b0: -12.6, b1: -9.4 },    // from the shore up to the gate
  spawn: { a: -4, b: 0 },
  meadow: { a: -7, b: -11, r: 3.6 },                  // the clearing framed by plume bands
  trees: { a: -7, b: 11 },
  moon: { a: 12.5, b: 13, lift: 0.42, R: 3.4 },      // centre lift·R above the water: the disc is cut by the waterline
};

// Night palette (sRGB hex → linear). Values are dark on purpose: warmth lives in the lamps (scenewright-lighting rigs.md §5).
export const P2 = {
  // r2-B: near-black blue-green moss (open ground ~10 % value; teal comes from the lamp pools and the plants), a dark
  // green for the ground under plants, earthy brown rims
  mossA: C(0x2a5448), mossB: C(0x1f4038), mossC: C(0x345e40), mossD: C(0x10221e), mossE: C(0x14301e), mossF: C(0x2e5852),
  rim: C(0x342c22), rimD: C(0x1e1a14),
  clover: C(0x8ada58), cloverD: C(0x4a9a3a), plume: C(0xefe6c4), plumeB: C(0xb89c76), plumeT: C(0xf4ecd0), stem: C(0x3d6a3a),
  gold: C(0xd2d24e), goldD: C(0x7e9a34), goldL: C(0xf0f080), stone: C(0x8ea2ac), stoneD: C(0x63747f),
  hedge: C(0x2e5a34), hedgeL: C(0x6a9a4a), hedgeD: C(0x0e2218), leafy: C(0x3a7a3e), leafyL: C(0x8ac25a),
  rockW: C(0x86908e), rockWD: C(0x4a5250), rockWL: C(0xb2b8b2), mossTop: C(0x5a8a48),
  pink: C(0xf07aa8), purple: C(0xb07ae0), orange: C(0xf0a050), yellow: C(0xf0e070),
  spiral: C(0x2a6a4a), spiralL: C(0x6eb27c), spiralD: C(0x10301e), pine: C(0x3a8a6c), pineL: C(0x9ad4a0), pineD: C(0x163e38),
  bark: C(0x4a3a30), barkD: C(0x2e241e), leaf: C(0x3e6a34), leafL: C(0xa0bc54), leafD: C(0x16301c),
  block: C(0x55606a), blockD: C(0x3a434c), blockL: C(0x7c8890), cope: C(0x9aa2a4), wallL: C(0x8f979c),
  iron: C(0x1a1e26), flag: C(0x5a6368), flagD: C(0x394247), soil: C(0x2a2018),
  tile: C(0xba6e42), tileD: C(0x7c4426), tileL: C(0xd8945e), cwall: C(0x77736c), cwallD: C(0x55524c),
  door: C(0x6a4a9a), doorD: C(0x463070), frame: C(0x8a8478), banner: C(0x2a4a9a), crescent: C(0xf0d070),
  lamp: C(0xffc070), lampHot: C(0xffe0a0), wood: C(0x7a5434), woodD: C(0x4e3422),
  boat: C(0x5c4432), boatD: C(0x30231a), boatL: C(0x94785a), boatPaint: C(0x46606a), goldT: C(0xe8b04a),
  lavender: C(0x8a6ad0), lavenderD: C(0x5a4a96), lily: C(0xf4f2ea), lilyC: C(0xe8d080), grassT: C(0x5a8a4a), grassTL: C(0x9ac070),
  reed: C(0x4a6a44), reedH: C(0x6a4a30), mushR: C(0xd0302a), mushW: C(0xf2ece0), pole: C(0x2a3640),
  earth: C(0x161e20), earthD: C(0x0c1214),
  puddle: C(0x22384a), puddleSky: C(0x5a7488),
};

export const rngOf = (s) => mulberry32(s >>> 0);

/**
 * One InstancedMesh from a Soup template and a list of instances { x, y, z, ry, s | [sx, sy, sz], c?: [r, g, b] }.
 * Material: MAT.plant (world material, wind phase per instance). Plants receive shadows, cast none (cheap, and at night
 * a moon shadow per blade only adds noise).
 */
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
export function instanced(name, soup, list, mat, o = {}) {
  const g = soup.build(), mesh = new THREE.InstancedMesh(g, mat, Math.max(1, list.length));
  const anyC = list.some((it) => it.c);
  list.forEach((it, i) => {
    if (anyC && !it.c) mesh.setColorAt(i, _c.setRGB(1, 1, 1));         // mixed lists: untinted instances stay white
    _q.setFromEuler(_e.set(it.rx || 0, it.ry || 0, it.rz || 0, 'YXZ'));
    const s = it.s === undefined ? 1 : it.s; if (Array.isArray(s)) _s.set(s[0], s[1], s[2]); else _s.set(s, s, s);
    mesh.setMatrixAt(i, _m.compose(_p.set(it.x, it.y, it.z), _q, _s));
    if (it.c) mesh.setColorAt(i, _c.setRGB(it.c[0], it.c[1], it.c[2]));
  });
  mesh.count = list.length;
  if (!anyC) for (let i = 0; i < list.length; i++) mesh.setColorAt(i, _c.setRGB(1, 1, 1));
  mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = !!o.cast; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.name = name;
  return mesh;
}

/** Set every normal of a soup (from index v0) to straight up: small plants lit like the ground they grow from. */
export function normalsUp(S, v0 = 0) { for (let k = v0 * 3; k < S.N.length; k += 3) { S.N[k] = 0; S.N[k + 1] = 1; S.N[k + 2] = 0; } }
