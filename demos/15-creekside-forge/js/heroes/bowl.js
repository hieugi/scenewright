// Crackle-glaze celadon tea bowl (13 cm across, 7 cm tall) with an unglazed iron foot ring. Owner: B4.
// Recipes: scenewright-materials recipes/hierarchical-cracks.md (2 generations, younger cracks stop on older ones,
// baked in Web Workers) and recipes/crackle-under-glaze.md (the same crack map sampled at K depths along the refracted
// view ray, composited front to back, so the network sits inside the glaze and slides with parallax; the clear coat
// itself stays smooth). Glaze: physical-values `porcelainGlaze` (clear coat over a satin body, IOR 1.5).
import { patchMaterial, lathe, smoothProfile } from './common.js';

const TILE = 0.045;            // metres per crack tile (5 primary cells → ~9 mm cells)
const PER = 5;

const GLAZE_GLSL = /* glsl */ `
uniform sampler2D uCrack;
uniform float uGlazeT, uRho0, uInside, uSlices;
uniform vec3 uCeladon, uPool;
varying vec2 vCrackUV; varying float vRho;
`;

function glazeMaterial(THREE, ctx, name, crackU, { rho0, inside }) {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, ior: 1.52, side: THREE.FrontSide });
  patchMaterial(m, 'crackle-glaze', {
    uniforms: {
      uCrack: crackU, uGlazeT: { value: 0.0012 }, uRho0: { value: rho0 }, uInside: { value: inside ? 1 : 0 },
      uSlices: { value: 4 },
      uCeladon: { value: new THREE.Color(0.33, 0.44, 0.335) },   // grey-green celadon (estimate, sRGB ~#9db59e)
      uPool: { value: new THREE.Color(0.17, 0.29, 0.21) },       // thicker glaze pooled in the well
    },
    vertexPars: `attribute float aS; uniform float uRho0, uInside, uSTot; varying vec2 vCrackUV; varying float vRho;`,
    vertexMain: /* glsl */ `
      float rho = uInside > 0.5 ? (uSTot - aS) : (aS + uRho0);   // azimuthal equidistant: inside from the well centre
      vec2 dir = length(position.xz) > 1e-5 ? normalize(position.xz) : vec2(1.0, 0.0);
      vCrackUV = dir * rho / ${TILE.toFixed(4)};
      vRho = rho;`,
    fragPars: GLAZE_GLSL,
    afterNormal: /* glsl */ `
    {
      vec3 P = -vViewPosition, Vv = normalize(vViewPosition), N = normal;
      // surface gradients of the crack UV (cotangent frame): uv per metre along any surface direction
      vec3 q0 = dFdx(P), q1 = dFdy(P); vec2 st0 = dFdx(vCrackUV), st1 = dFdy(vCrackUV);
      vec3 q1p = cross(q1, N), q0p = cross(N, q0);
      float det = dot(q0, q1p);
      vec3 Gu = (q1p * st0.x + q0p * st1.x) / (abs(det) > 1e-20 ? det : 1e-20);
      vec3 Gv = (q1p * st0.y + q0p * st1.y) / (abs(det) > 1e-20 ? det : 1e-20);
      vec3 t = refract(-Vv, N, 1.0 / 1.52);
      float cosT = max(abs(dot(t, N)), 0.26);
      vec3 tt = (t - dot(t, N) * N) / cosT;                    // sideways metres per metre of depth
      vec2 shift = vec2(dot(tt, Gu), dot(tt, Gv));
      float acc = 0.0; vec3 tint = vec3(0.0); float bub = 0.0;
      for (int k = 0; k < 4; k++) {
        float frac = (float(k) + 0.12) / 4.0, z = frac * uGlazeT * 1.55;
        vec2 o = vec2(0.37, 0.61) * float(k) * 0.004;            // tiny per-slice offset: no echo
        vec4 c = texture2D(uCrack, vCrackUV + shift * z + o);
        float a = clamp(0.95 * c.r + 0.7 * c.g, 0.0, 1.0);
        vec3 col = mix(vec3(0.30, 0.21, 0.11), vec3(0.075, 0.062, 0.05), c.r / max(c.r + c.g, 1e-4));
        float add = (1.0 - acc) * a * exp(-1.25 * frac) * 0.62;
        tint += col * add; acc += add;
        if (k == 1 || k == 2) bub += c.b * 0.5;
      }
      // body colour by absorption over the path: thicker in the well, a little at grazing view
      float pool = uInside > 0.5 ? (1.0 - smoothstep(0.012, 0.045, vRho)) : 0.0;
      vec3 body = mix(uCeladon, uPool, clamp(pool * 0.8 + (1.0 / cosT - 1.0) * 0.12, 0.0, 0.9));
      body *= 0.96 + 0.08 * b4fbm(vObjPos * 90.0);
      body = mix(body, body * 1.25 + 0.03, bub * 0.6);
      diffuseColor.rgb = mix(body, tint / max(acc, 1e-4), acc);
      roughnessFactor = 0.32;
    }`,
  });
  m.defines = { USE_B4_STOT: '' };
  m.userData.b4uniforms.uSTot = { value: 0 };
  ctx.materials.register(name, m, ['glaze', 'ceramic']);
  return m;
}

export function buildBowl(ctx, h) {
  const { THREE } = ctx;
  const g = new THREE.Group(); g.name = 'bowl';
  // one profile: foot underside → foot ring → outer wall → rim → inner wall → well centre
  const prof = smoothProfile(THREE, [[0.0, 0.0045], [0.014, 0.0045], [0.0205, 0.0038], [0.0215, 0.0006], [0.023, 0.0], [0.028, 0.0], [0.0293, 0.002],
    [0.0298, 0.0068], [0.0322, 0.0092], [0.042, 0.0145], [0.053, 0.026], [0.06, 0.041], [0.0635, 0.057], [0.0648, 0.0675],
    [0.0638, 0.0705], [0.0615, 0.0695], [0.0602, 0.058], [0.0565, 0.043], [0.049, 0.029], [0.038, 0.0195], [0.022, 0.0135], [0.0, 0.0122]], 110);
  // split: glaze line on the outside where r first exceeds 3.15 cm going up; rim top = max y
  let iGlaze = prof.findIndex((p, i) => i > 10 && p[0] > 0.0315 && p[1] > 0.008);
  let iRim = 0; prof.forEach((p, i) => { if (p[1] > prof[iRim][1]) iRim = i; });
  const footProf = prof.slice(0, iGlaze + 1), outProf = prof.slice(iGlaze, iRim + 1), inProf = prof.slice(iRim);
  const footGeo = lathe(THREE, footProf, 72), outGeo = lathe(THREE, outProf, 96), inGeo = lathe(THREE, inProf, 96);
  const crackU = { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1) };
  crackU.value.needsUpdate = true;
  const rho0 = Math.hypot(outProf[0][0], 0) ;   // the glaze line starts at r ≈ its radius
  const outMat = glazeMaterial(THREE, ctx, 'bowlGlazeOutside', crackU, { rho0, inside: false });
  const inMat = glazeMaterial(THREE, ctx, 'bowlGlazeInside', crackU, { rho0: 0, inside: true });
  inMat.userData.b4uniforms.uSTot.value = inGeo.userData.sTotal;
  outMat.userData.b4uniforms.uSTot.value = outGeo.userData.sTotal;
  // unglazed foot: iron-rich stoneware, rough, a little grit
  const foot = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
  patchMaterial(foot, 'stoneware-foot', {
    afterNormal: /* glsl */ `
    {
      float n = b4fbm(vObjPos * 400.0), grit = b4vnoise(vObjPos * 2600.0);
      diffuseColor.rgb = mix(vec3(0.19, 0.11, 0.07), vec3(0.3, 0.2, 0.14), n) * (0.85 + 0.3 * grit);
      normal = b4bump(-vViewPosition, normal, 0.00004 * grit + 0.00006 * n);
      roughnessFactor = 0.85;
    }`,
  });
  ctx.materials.register('bowlFootStoneware', foot, ['ceramic', 'stoneware']);
  for (const [geo, mat] of [[footGeo, foot], [outGeo, outMat], [inGeo, inMat]]) {
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; g.add(m);
  }
  g.rotation.y = h.rot;
  g.position.set(h.x, h.y, h.z);
  ctx.scene.add(g);
  g.updateWorldMatrix(true, true);

  // bake the crack map in workers (rows split), then swap the texture (same uniform: no recompile)
  const size = Math.min(1024, ctx.quality.bakeSize || 512);
  const nW = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
  const t0 = performance.now();
  const data = new Uint8Array(size * size * 4);
  const bake = { size, workers: nW, ms: null, done: false, error: null };
  const jobs = [];
  for (let k = 0; k < nW; k++) {
    const y0 = Math.floor((k * size) / nW), y1 = Math.floor(((k + 1) * size) / nW);
    jobs.push(new Promise((res, rej) => {
      let w;
      try { w = new Worker(new URL('./crack-worker.js', import.meta.url), { type: 'module' }); } catch (e) { rej(e); return; }
      w.onmessage = (ev) => { data.set(ev.data.data, ev.data.y0 * size * 4); w.terminate(); res(); };
      w.onerror = (ev) => { w.terminate(); rej(new Error(`crack worker: ${ev.message || 'error'}`)); };
      w.postMessage({ size, y0, y1, seed: 17, per: PER });
    }));
  }
  bake.promise = Promise.all(jobs).then(() => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true;
    tex.anisotropy = 4; tex.needsUpdate = true;
    const old = crackU.value; crackU.value = tex; old.dispose();
    bake.ms = Math.round(performance.now() - t0); bake.done = true;
    ctx.requestRender();
  }).catch((e) => { bake.error = String(e && e.message || e); ctx.logError('bowl crack bake', e); });
  return { group: g, materials: [outMat, inMat, foot], bake, crackU };
}
