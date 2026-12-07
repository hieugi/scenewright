// Damascus knife (26 cm: 15 cm blade, 11 cm handle) hanging by a leather thong from a forged nail in the rack. Owner: B4.
// Recipe: scenewright-materials recipes/damascus-steel.md — the layer coordinate L(p) is a 3D field from the forging
// history applied as inverse maps (undo flattening → bar → undo twist → stack), so the bands run on over bevel, spine
// and tang; the nickel pulse train is box-filtered over the footprint fwidth(L) (closeup.md §7), so far or grazing
// layers fade to the mean grey instead of moiré. Etch: carbon layers dark, rougher, 18 µm lower; nickel proud and bright.
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { patchMaterial, floorRayFix, woodMaterial, taperedTube } from './common.js';

const LB = 0.15, LH = 0.11;

// blade outline in the local frame: x along (0 heel .. LB tip), z across (0 edge line .. spine)
const spineZ = (x) => (x < 0.088 ? 0.033 : 0.033 - 0.029 * Math.pow((x - 0.088) / (LB - 0.088), 1.6));
const edgeZ = (x) => (x < 0.07 ? 0 : 0.004 * Math.pow((x - 0.07) / (LB - 0.07), 2.2));
// round 5: a distinct ground edge bevel. The main flat grind runs from the spine shoulder (b = 0.5) down to BEV at a
// shallow ~3°; the edge bevel from BEV to the edge is ~9°, so the two faces meet on a crisp crease that catches the key
// light differently (the old single grind blended into the edge and no bevel read).
const BEV = 0.13;
const halfT = (b, x) => {                               // b: 0 edge .. 1 spine
  const taper = 1 - 0.65 * Math.pow(x / LB, 2);
  const spine = 0.0015 * taper, shoulder = 0.55 * spine;
  if (b >= 0.5) return spine;
  if (b >= BEV) return shoulder + (spine - shoulder) * (b - BEV) / (0.5 - BEV);
  return 0.00012 + (shoulder - 0.00012) * (b / BEV);
};

function patchGrid(THREE, na, nb, b0, b1, side) {
  const pos = [], aB = [], idx = [];
  for (let i = 0; i <= na; i++) {
    const x = (i / na) * LB;
    for (let j = 0; j <= nb; j++) {
      const b = b0 + (b1 - b0) * (j / nb);
      const z = edgeZ(x) + (spineZ(x) - edgeZ(x)) * b;
      pos.push(x, side * halfT(b, x), z); aB.push(b);
    }
  }
  for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) {
    const a = i * (nb + 1) + j, c = a + nb + 1;
    if (side > 0) idx.push(a, a + 1, c, a + 1, c + 1, c); else idx.push(a, c, a + 1, a + 1, c, c + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function strip(THREE, na, b, flip) {                    // closes spine (b=1) or edge (b=0) between the two faces
  const pos = [], aB = [], idx = [];
  for (let i = 0; i <= na; i++) {
    const x = (i / na) * LB, z = edgeZ(x) + (spineZ(x) - edgeZ(x)) * b, t = halfT(b, x);
    pos.push(x, t, z, x, -t, z); aB.push(b, b);
  }
  for (let i = 0; i < na; i++) { const a = i * 2; flip ? idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

const DAMASCUS_GLSL = /* glsl */ `
uniform float uLayer, uTwist, uBarW, uSeed, uLadder, uLadderP;
varying float vB;
// Round 3: a flowing forged field instead of the exact inverse-map chain (its constant twist rate and ladder pitch
// printed one star/rung cell every 12-16 mm: "a regular scale tile, stamped on"). Layers run as stripes ALONG the blade
// (the across coordinate z), every coordinate domain-warped by low-frequency noise (forging is never even); the twist is
// a rotating phase whose rate drifts along the blade; the ladder is a train of rungs at an irregular pitch; the flat
// grind (y) cuts through the stack so bands bend at the bevel. Nothing repeats over the 15 cm blade.
float damascusL(vec3 p) {
  vec3 wq = vec3(p.x / 0.05, p.z / 0.022, uSeed);
  vec2 q = vec2(p.x + 0.014 * (b4fbm(wq) - 0.5), p.z + 0.007 * (b4fbm(wq + vec3(5.2, 1.3, 2.7)) - 0.5));
  q.y += 0.0022 * (b4vnoise(vec3(q.x / 0.012, q.y / 0.005, uSeed + 9.0)) - 0.5);           // second, finer warp
  // twist: the stack rotates along the bar; seen on the face as a travelling ripple whose phase depends on the position
  // across the bar (S-curves), rate drifting by ±30 % along the blade
  float c = q.y / uBarW;
  float th = 6.2831853 * (uTwist * q.x + 1.2 * (b4vnoise(vec3(q.x / 0.05, 7.7, uSeed)) - 0.5));
  float twist = 0.45 * uBarW * sin(th + 2.6 * c) * (0.6 + 0.4 * b4vnoise(vec3(q.x / 0.025, c, uSeed + 3.0)));
  // ladder: rungs pressed across the bar, irregular pitch, uneven depth
  float lp = q.x / uLadderP + 1.4 * (b4vnoise(vec3(q.x / 0.04, 3.1, uSeed)) - 0.5);
  float rung = pow(0.5 + 0.5 * cos(6.2831853 * lp), 3.0) * (0.5 + b4hash3(vec3(floor(lp + 0.5), 1.0, uSeed)).x);   // depth changes between rungs, not on one
  return (q.y + twist + uLadder * rung + 2.2 * p.y) / uLayer;
}
`;

function damascusMaterial(THREE, ctx) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.3 });
  patchMaterial(m, 'damascus', {
    // 2.2 mm pairs (~15 bands across the 33 mm blade: 1.1 mm pairs were below a pixel at the inspect distance and the
    // filter turned most of the blade into the mean grey), twist ripple ~55 mm drifting, ladder rungs ~23 mm irregular
    uniforms: { uLayer: { value: 0.0022 }, uTwist: { value: 18 }, uBarW: { value: 0.011 }, uSeed: { value: 4 },
      uLadder: { value: 0.0016 }, uLadderP: { value: 0.023 } },
    floorRay: floorRayFix(THREE, ctx.layout.shed),
    vertexPars: 'attribute float aB; varying float vB;',
    vertexMain: 'vB = aB;',
    fragPars: DAMASCUS_GLSL,
    afterNormal: /* glsl */ `
    {
      vec3 pb = vec3(vObjPos.x, vObjPos.y, vObjPos.z - 0.0165);            // billet frame: x along, y thickness, z width
      float L = damascusL(pb);
      // footprint with the bar index fixed (no spike at bar seams): clamp the derivative
      float w = clamp(fwidth(L), 1e-4, 4.0);
      float nickel = b4periodicBox(L, w, 0.45);
      float far = smoothstep(0.6, 1.2, w);                                 // unresolved: the mean
      nickel = mix(nickel, 0.45, far);
      // ground edge bevel (b < BEV, its own geometric facet): honed bright, the etch mostly polished off (only a ghost
      // of the layers), smoother than the etched flats
      float bw = max(fwidth(vB), 1e-4);
      float edgePolish = 1.0 - smoothstep(${BEV.toFixed(3)} - bw, ${BEV.toFixed(3)} + bw, vB);
      // round 5 (critic: "brown wood grain, not steel"): neutral greys, no warm tint (the warmth is the walnut handle's);
      // the same layer mask drives gloss, so the etch reads as bright buffed nickel vs dark matte carbon steel
      vec3 cDark = vec3(0.25), cBright = vec3(0.62);
      vec3 cBevel = mix(vec3(0.55), vec3(0.6), nickel);
      diffuseColor.rgb = mix(mix(cDark, cBright, nickel), cBevel, edgePolish);
      metalnessFactor = mix(mix(0.75, 1.0, nickel), 1.0, edgePolish);
      float h = 0.000018 * nickel * (1.0 - edgePolish) + 0.0000015 * b4vnoise(vObjPos * 3000.0);
      normal = b4bump(-vViewPosition, normal, h);
      roughnessFactor = b4specAA(normal, mix(mix(0.6, 0.2, nickel), mix(0.11, 0.14, 1.0 - nickel), edgePolish));
    }`,
  });
  ctx.materials.register('knifeDamascus', m, ['steel', 'ferrous', 'damascus']);
  return m;
}

export function buildKnife(ctx, h) {
  const { THREE } = ctx;
  const PV = ctx.lib.physicalValues.MATERIALS;
  const local = new THREE.Group();                      // local frame: x along (handle −, tip +), y thickness, z width
  const steel = damascusMaterial(THREE, ctx);
  const na = 72;
  // separate patches per facet (flat, main grind, edge bevel): computeVertexNormals keeps the creases hard
  const blade = mergeGeometries([1, -1].flatMap((sd) => [patchGrid(THREE, na, 10, 0.5, 1, sd), patchGrid(THREE, na, 8, BEV, 0.5, sd),
    patchGrid(THREE, na, 3, 0, BEV, sd)]).concat([strip(THREE, na, 1, false), strip(THREE, na, 0, true)]));
  const bm = new THREE.Mesh(blade, steel); bm.castShadow = true; local.add(bm);
  // tang between the scales (same billet), wooden scales, brass pins, brass lanyard tube
  const tang = new RoundedBoxGeometry(LH, 0.003, 0.026, 2, 0.0008);
  tang.translate(-LH / 2, 0, 0.0165);
  tang.setAttribute('aB', new THREE.Float32BufferAttribute(new Float32Array(tang.attributes.position.count).fill(1), 1));
  const tm = new THREE.Mesh(tang, steel); local.add(tm);
  const wood = woodMaterial(THREE, ctx, 'knifeHandleWood', { axis: 'x', base: [0.12, 0.06, 0.032], dark: [0.05, 0.025, 0.015], rough: 0.42, ringsPerM: 1100 });
  for (const s of [1, -1]) {
    const sg = new RoundedBoxGeometry(LH, 0.0075, 0.0265, 3, 0.0032);
    sg.translate(-LH / 2, s * (0.0015 + 0.00375), 0.0165);
    const sc = new THREE.Mesh(sg, wood); sc.castShadow = true; local.add(sc);
  }
  const brassA = PV.brass.albedo;
  const brass = ctx.materials.register('knifeBrass', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(brassA[0], brassA[1], brassA[2]), metalness: 1, roughness: 0.32 }), ['brass', 'metal', 'nonferrous']);
  for (const px of [-0.022, -0.055, -0.088]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0024, 0.0024, 0.0182, 16), brass);
    pin.position.set(px, 0, 0.0165); local.add(pin);
  }
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.0184, 16, 1, true), brass);
  tube.position.set(-0.103, 0, 0.026); local.add(tube);
  // orient: tip down (local x → world −y), flat facing the room (local y → world x), width along world z
  local.rotation.set(0, 0, -Math.PI / 2);               // local x → −y, local y → +x
  const g = new THREE.Group(); g.name = 'knife';
  g.add(local);
  // the lanyard tube sits at local (−0.103, 0, 0.026) → after the turn at (0, 0.103, 0.026)
  // hang: tube 4 cm below the nail; the nail in the rack face
  const R = ctx.layout.rack;
  const nailY = R.y - 0.022, faceX = R.x - R.d / 2;
  const tubeY = nailY - 0.055;                        // butt hangs 1 cm below the rack
  local.position.set(0, tubeY - 0.103, -0.026);
  // leather thong: from the tube, up over the nail shank, back down
  const leatherA = PV.leather.albedo;
  const leather = ctx.materials.register('knifeLeather', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(leatherA[0] * 0.8, leatherA[1] * 0.8, leatherA[2] * 0.8), roughness: 0.6, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.3, 0.2, 0.15) }), ['leather']);
  const thong = new THREE.CatmullRomCurve3([[0, tubeY, 0.004], [0, tubeY + 0.012, 0.007], [-0.002, nailY - 0.01, 0.006], [-0.003, nailY + 0.0047, 0.0], [0, nailY - 0.01, -0.006], [0, tubeY + 0.012, -0.007], [0, tubeY, -0.004]].map((p) => new THREE.Vector3(...p)), true);
  const tm2 = new THREE.Mesh(taperedTube(THREE, thong, { segments: 64, radial: 8, radius: () => 0.0016, ovalY: 0.5 }), leather);
  g.add(tm2);
  // forged iron nail: square shank into the rack face, rosehead
  // round 3: the nail must read from the bench view (critic: "cord goes straight into the board"): a 5 mm shank standing
  // 3 cm out, a 13 mm rosehead, worn bare iron that catches the light (it was a 4 mm black stub)
  const iron = ctx.materials.register('knifeNailIron', new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.2, 0.19, 0.18), metalness: 1, roughness: 0.48 }), ['steel', 'ferrous']);
  const shank = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.005, 0.005), iron);
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, 0.004, 8), iron); head.rotation.z = Math.PI / 2;
  g.add(shank, head);
  g.position.set(h.x, 0, h.z);
  // nail: shank from the rack face out 2 cm toward the room (−x), head at its tip; thong hangs on the shank
  shank.position.set(faceX - h.x - 0.011, nailY, 0);       // 4 mm in the board, 26 mm out
  head.position.set(faceX - h.x - 0.028, nailY, 0);
  tm2.position.x = faceX - h.x - 0.016;                       // thong over the shank, between board and head
  local.position.x = faceX - h.x - 0.016;
  ctx.scene.add(g);
  g.rotation.y = 0;   // rack faces −x already; h.rot = −π/2 is the rack frame, the knife plane is the rack face
  g.updateWorldMatrix(true, true);
  // cord clearance: thong vertices behind the rack face (inside the board) and the thong's top vs the shank's top
  const tp = tm2.geometry.attributes.position, wv = new THREE.Vector3();
  let inBoard = 0, topY = -Infinity;
  for (let i = 0; i < tp.count; i++) { wv.fromBufferAttribute(tp, i).applyMatrix4(tm2.matrixWorld); if (wv.x > faceX - 0.0005) inBoard++; topY = Math.max(topY, wv.y); }
  const cord = { inBoard, overNail: +(topY - (nailY + 0.0025)).toFixed(4) };
  return { group: g, materials: [steel, wood, brass, leather, iron], cord };
}
