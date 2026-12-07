// Creekside Forge: the forge (owner B5): brick hearth with a stone top and fire hole, sheet-iron hood, brick chimney,
// charcoal bed with a glowing core, the forge lights (the only warm source, the one shadow map), sparks, quench steam and
// the hot-air plumes the post pass turns into heat haze.
// Light: the fire seen through the hood mouth is modelled as one shadowed SpotLight at the mouth (bed + glowing hood
// interior, candela) aimed at the floor and anvil, plus a small unshadowed PointLight on the bed for the hood, slab and
// kettle. Both userData.source = 'forge' (not electric). A real waist-high hearth hides the floor right in front of it
// from the coals; the hood-mouth position is what lets the spill reach the floor from ~0.6 m out (documented deviation).
// Timing: one function of time (forgeAnim) returns every envelope (draft build, flare, sparks, light, haze), procedural
// recipe vfx-timeline-loop; sparks launch at the flare on their own wrapped phase. Colour and brightness of every hot thing
// come from one temperature (look/glsl.js). Steam: a small ray-marched volume with RGB extinction and an emission term
// (light scattered from the forge and the sky, gaps.md §2 step weight (1 − e^{−σΔ})/σ).
// Public: forge.anim, forge.plumes, forge.hazeStrength, forge.coreNits, forge.spot, forge.glow, forge.spill(probe).
import { BLACKBODY_GLSL, NOISE_GLSL } from './look/glsl.js';
import { skyLux } from './look/skymodel.js';
import { forgeReachJS, BOUNCE_K } from './look/skyvis.js';

const LOOP = 6.5;                    // s, idle draft cycle of a smouldering forge
const CORE_NITS = 6000;              // glowing charcoal ~1550 K (Planck: a few thousand cd/m²)
const SPOT_CD = 700, GLOW_CD = 60;   // forge key (hood mouth) and bed glow, candela at full fire (r2: key 400 → 700: a
                                     // 0.2 m² bed at ~3000 nits is ~600 cd; the spill must outshine the dusk sky near the opening)
const BED_CD = 450;                  // upward intensity of the bed (Lambertian disc), lights the hood underside analytically
const FORGE_K = 2000;                // r2: 1850 K read red on the apron; 1800–2200 K orange
const SPARK_NITS = 30000;
// r3: the bounce is a soft wrapped fill (look/skyvis.js): BOUNCE_LUX is the irradiance at its source (above the lit floor in
// front of the hearth), falling as 1 / (1 + K d²) (look/skyvis.js BOUNCE_K); r4 values below.
// Its colour is 2600 K, not the fire's 2000 K: bounced off grey wood, ash and earth, mixed with the cool sky light coming in
// (run 1 at 2000 K turned the whole interior one orange-brown).
// A forge throws ~2 400 lm into a 47 m² box of grey wood and earth: 10–20 lux of interreflection is plausible.
// r2 used a 25 cd point light with a 3.2 m cutoff: the bench and the tank corner were near black (materials critic).
// r4: 90 → 130 lux with the falloff 1 / (1 + d²) (was 1 / (1 + d²/4)) from a source low at the hearth front (−1.15, 0.6, −0.2),
// was (−0.5, 0.9, 0): hearth-front floor 62 → 93 lux, wall behind the forge (with the bed glow) 154 → 142, bench top 20 → 6,
// right / back walls 31 → 10 (light critic: the room read evenly lit). Eye adaptation (lights.js) now exposes the interior.
const BOUNCE_LUX = 130;
export const BOUNCE_DIST = 3.217;   // marker distance, see look/skyvis.js
export const GLOW_DIST = 2.4173, KEY_DIST = 6.0127;   // marker distances: these two reach outside only through the open front
// r5: light pouring out of the opening (light critic: "the spill stops at the shed edge, one small blob on the wet ground").
// Seen from the bank, the open front is a large warm source: the fire under the hood plus the lit floor, hearth and walls.
// Modelled as one unshadowed SpotLight just inside the front plane at 1.5 m, aimed out and down onto the apron (physical
// decay 2, range 5.5 m), clipped to the opening by tbForgeReach (look/skyvis.js, marker distance), so nothing passes the
// closed walls (warmLeakOutside) and the interior floor behind it stays outside its cone. 200 cd ≈ 8 m² of opening at
// ~25 nits mean (hood mouth + bed glow + lit floor seen from outside at full fire): ~70 lux at the threshold, ~9 lux on the
// ground 3 m out (2.5× the night sky), a small warm lift at dusk.
const OUT_CD = 200;
export const OUT_DIST = 5.5137;

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const fract = (x) => x - Math.floor(x);
const hash1 = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/** every envelope of the forge from one clock (vfx-timeline-loop) */
export function forgeAnim(t, forge = 1) {
  const p = fract(t / LOOP), loop = Math.floor(t / LOOP);
  const charge = ss(0.0, 0.3, p) * (1 - ss(0.3, 0.36, p));
  const hero = Math.exp(-(((p - 0.38) / 0.08) ** 2));
  const flare = Math.min(1, Math.max(0, ss(0.3, 0.38, p) * (1 - ss(0.42, 0.95, p)) * 0.8 + 0.3 * hero));
  const gate = hash1(loop) > 0.3 ? 1 : 0;                      // not every cycle throws sparks
  const sparkAge = fract(p - 0.34) * LOOP;                     // seconds since the snap, wraps with the loop
  const fast = 0.03 * Math.sin(t * 7.3) + 0.02 * Math.sin(t * 13.1 + 1.3) + 0.015 * Math.sin(t * 23.7 + 0.4);
  const on = Math.pow(Math.min(1, Math.max(0, forge)), 1.2);
  return {
    p, loop, charge, flare, gate, sparkAge, on,
    heat: on * (0.86 + 0.06 * charge + 0.12 * flare),
    light: on * (0.9 + 0.05 * charge + 0.12 * flare + fast),
    haze: ss(0.02, 0.35, forge) * (0.85 + 0.15 * flare),      // exactly 0 when the forge is cold
    steam: ss(0.1, 0.6, forge) * 0.8,
  };
}

export function create(ctx) {
  const { THREE, scene, layout, lib } = ctx;
  const LU = lib.lightUnits, M = lib.matcore;
  const L = ctx.modules.lights;
  const F = layout.forge, S = layout.shed, Q = layout.quenchBucket;
  const unit = L.unit;
  const gray = ctx.diag === 'gray';
  const rng = ctx.rng('forge');
  const g = new THREE.Group(); g.name = 'forge';

  // ---- textures: brick and stone, baked once on the CPU (256² / 128²) -------------------------------------------------
  const tex = (data, size, srgb) => {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    return t;
  };
  const brickBase = lib.physicalValues.MATERIALS.brickRed.albedo;     // measured fired brick
  const brick = M.bakeSurface((u, v) => {
    const rows = 4, cols = 2;
    const y = v * rows, row = Math.floor(y), fy = y - row;
    const x = u * cols + (row % 2) * 0.5, col = Math.floor(x), fx = x - col;
    const mx = 0.022, my = 0.067;                                      // 1 cm mortar joints on 21.5 × 6.5 cm bricks
    const e = Math.min(Math.min(fx, 1 - fx) / mx, Math.min(fy, 1 - fy) / my);
    const inB = M.smoothstep(0.7, 1.3, e);
    const id = M.hash2(((col % cols) + cols) % cols, row, 7);
    const n = M.fbm(u, v, { per: 8, octaves: 4, seed: 3 });
    const tone = 0.7 + 0.55 * id + 0.25 * (n - 0.5);
    const burnt = M.smoothstep(0.75, 0.95, M.hash2(((col % cols) + cols) % cols, row, 11)) * 0.5;   // a few dark clinker bricks
    const b = brickBase.map((c) => c * tone * (1 - burnt));
    const mort = [0.24, 0.23, 0.21].map((c) => c * (0.85 + 0.3 * n));
    return { albedo: M.mix3(mort, b, inB), height: 0.35 + 0.4 * inB + 0.08 * n, rough: M.mix(0.95, 0.82, inB) };
  }, 256, { bumpStrength: 3 });
  const stone = M.bakeSurface((u, v) => {
    // a forge top is covered in coal dust and clinker: dark, with a few paler ash smears (keeps the slab next to the fire
    // from reading cream / near-clipped under the 1/d² of the nearby forge light)
    const n = M.fbm(u, v, { per: 4, octaves: 5, seed: 21 }), ash = M.smoothstep(0.62, 0.8, M.fbm(u, v, { per: 3, octaves: 3, seed: 5 }));
    const s = 0.045 + 0.03 * n + 0.07 * ash;
    return { albedo: [s, s * 0.98, s * 0.96], height: n, rough: 0.82 + 0.12 * n };
  }, 128, { bumpStrength: 2 });
  const mkMat = (b, name, tags, extra = {}) => ctx.materials.register(name, new THREE.MeshStandardMaterial({
    map: tex(b.albedo, b.size, true), normalMap: tex(b.normal, b.size, false), roughnessMap: tex(b.orm, b.size, false),
    aoMap: tex(b.orm, b.size, false), roughness: 1, metalness: 0, ...extra }), tags);
  const brickMat = mkMat(brick, 'forgeBrick', ['brick', 'masonry']);
  const stoneMat = mkMat(stone, 'forgeStone', ['stone']);
  // r2: soot on sheet iron, albedo ~0.03 (r1 0.004 was a black hole the coals could not light)
  const sootMat = ctx.materials.register('forgeHoodSoot', new THREE.MeshStandardMaterial({ color: 0x33302d, roughness: 0.85, metalness: 0,
    side: THREE.DoubleSide }), ['steel', 'ferrous', 'soot']);
  sootMat.shadowSide = THREE.DoubleSide;
  // the coal bed lights the hood underside: a Lambertian disc facing up (cos at the emitter × cos at the receiver / d²),
  // evaluated in the hood's own shader (one extra light for every material in the scene would cost more on a laptop GPU)
  const BU = { uBedPos: { value: new THREE.Vector3() }, uBedCol: { value: new THREE.Color() } };
  sootMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, BU);
    sh.fragmentShader = 'uniform vec3 uBedPos, uBedCol;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    vec3 bp = (viewMatrix * vec4(uBedPos, 1.0)).xyz, bn = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 dv = -vViewPosition - bp; float d2 = max(dot(dv, dv), 0.04); vec3 dir = dv * inversesqrt(d2);
    reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * uBedCol * (max(dot(bn, dir), 0.0) * max(dot(normal, -dir), 0.0) / d2);
  }`);
  };
  sootMat.customProgramCacheKey = () => 'b5-hood-v2';
  const flueMat = ctx.materials.register('forgeFlueIron', new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: 0.7, metalness: 0 }),
    ['steel', 'ferrous', 'soot']);

  // metre-based UVs by box projection (tile 0.46 m × 0.30 m for brick, 0.5 m for stone)
  function boxUV(geo, tw, th) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let u, v;
      if (ay >= ax && ay >= az) { u = x; v = z; } else if (ax >= az) { u = z; v = y; } else { u = x; v = y; }
      uv[i * 2] = u / tw; uv[i * 2 + 1] = v / th;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }
  const mesh = (geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };

  // ---- hearth: brick body, stone top with the fire hole ----------------------------------------------------------------
  const slabT = 0.08, bodyTop = F.y - slabT;
  const body = mesh(boxUV(new THREE.BoxGeometry(F.w, bodyTop - F.contactY, F.d).translate(F.x, (F.contactY + bodyTop) / 2, F.z), 0.46, 0.3), brickMat, 'hearthBody');
  body.userData.solid = true;
  const shape = new THREE.Shape();
  const hw = F.w / 2 + 0.03, hd = F.d / 2 + 0.03;
  shape.moveTo(-hw, -hd); shape.lineTo(hw, -hd); shape.lineTo(hw, hd); shape.lineTo(-hw, hd); shape.lineTo(-hw, -hd);
  const hole = new THREE.Path(); hole.absarc(F.fire.x - F.x, -(F.fire.z - F.z), F.fire.r + 0.02, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: slabT, bevelEnabled: false, curveSegments: 32 });
  slabGeo.rotateX(-Math.PI / 2); slabGeo.translate(F.x, bodyTop, F.z); slabGeo.computeVertexNormals();
  const slab = mesh(boxUV(slabGeo, 0.5, 0.5), stoneMat, 'hearthTop');
  slab.userData.solid = true;

  // ---- hood (sheet iron, sooty) and chimney (brick) ---------------------------------------------------------------------
  const hb = { x0: F.x - F.w * 0.45, x1: F.x + F.w * 0.45, z0: F.z - F.d * 0.45, z1: F.z + F.d * 0.25, y: F.hoodBottom };
  const cz = F.z - 0.2, cs = 0.12;                        // chimney 0.30 m square (B3's roof hole)
  const ht = { x0: F.x - cs, x1: F.x + cs, z0: cz - cs, z1: cz + cs, y: F.hoodTop };
  const quad = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d];
  const B = (x, z) => [x, hb.y, z], T = (x, z) => [x, ht.y, z];
  const hv = [
    ...quad(B(hb.x0, hb.z1), B(hb.x1, hb.z1), T(ht.x1, ht.z1), T(ht.x0, ht.z1)),   // front
    ...quad(B(hb.x1, hb.z0), B(hb.x0, hb.z0), T(ht.x0, ht.z0), T(ht.x1, ht.z0)),   // back
    ...quad(B(hb.x0, hb.z0), B(hb.x0, hb.z1), T(ht.x0, ht.z1), T(ht.x0, ht.z0)),   // left
    ...quad(B(hb.x1, hb.z1), B(hb.x1, hb.z0), T(ht.x1, ht.z0), T(ht.x1, ht.z1)),   // right
  ];
  const hoodGeo = new THREE.BufferGeometry(); hoodGeo.setAttribute('position', new THREE.Float32BufferAttribute(hv, 3)); hoodGeo.computeVertexNormals();
  const hood = mesh(hoodGeo, sootMat, 'hood');
  // rolled lip around the hood mouth (gives the sheet a thickness when seen edge-on)
  const lipR = 0.012;
  for (const [x0, z0, x1, z1] of [[hb.x0, hb.z1, hb.x1, hb.z1], [hb.x0, hb.z0, hb.x1, hb.z0], [hb.x0, hb.z0, hb.x0, hb.z1], [hb.x1, hb.z0, hb.x1, hb.z1]]) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const c = new THREE.CylinderGeometry(lipR, lipR, len + lipR * 2, 8);
    c.rotateZ(Math.PI / 2); if (Math.abs(z1 - z0) > 1e-3) c.rotateY(Math.PI / 2);
    c.translate((x0 + x1) / 2, hb.y, (z0 + z1) / 2);
    mesh(c, sootMat, 'hoodLip');
  }
  // r2: the chimney is a sheet-iron flue carried by the hood (a brick stack cannot start in mid-air above the fire): flue from
  // the hood top up through B3's roof hole (0.34 m square at x −1.30, z −1.25), a flashing collar on the roof, a rain cap.
  const chimney = mesh(new THREE.BoxGeometry(cs * 2, F.chimneyTop - F.hoodTop, cs * 2).translate(F.x, (F.hoodTop + F.chimneyTop) / 2, cz), flueMat, 'chimney');
  chimney.userData.solid = true;
  mesh(new THREE.BoxGeometry(cs * 2 + 0.03, 0.05, cs * 2 + 0.03).translate(F.x, F.hoodTop + 0.02, cz), flueMat, 'flueCollarHood');
  // roof line as B3 builds it (shed.js: underside of the sheets yR(z), purlins 0.05, rafters 0.12 below)
  const zFrontR = S.d / 2 + (S.overhang ?? 0.45), zBackR = -S.d / 2 - 0.2, slopeR = (S.backEaveY - S.eaveY) / (zFrontR - zBackR);
  const yR = (z) => S.eaveY + (zFrontR - z) * slopeR;
  mesh(new THREE.BoxGeometry(cs * 2 + 0.1, 0.13, cs * 2 + 0.1).translate(F.x, yR(cz) + 0.04, cz), flueMat, 'flueFlashing');
  mesh(new THREE.BoxGeometry(cs * 2 + 0.16, 0.012, cs * 2 + 0.16).translate(F.x, F.chimneyTop + 0.12, cz), flueMat, 'flueCap');
  for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
    mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.13, 5).translate(F.x + dx * (cs - 0.01), F.chimneyTop + 0.055, cz + dz * (cs - 0.01)), flueMat, 'flueCapLeg');
  }
  // the hood hangs from two rafters (iron rods from its front lip) and is strapped to the back wall
  const rafterBottom = (z) => yR(z) - 0.05 - 0.12;
  for (const x of [-1.65, -0.95]) {
    if (x < hb.x0 || x > hb.x1) continue;
    const top = rafterBottom(hb.z1) + 0.02, len = top - hb.y;
    mesh(new THREE.BoxGeometry(0.03, len, 0.008).translate(x, hb.y + len / 2, hb.z1 + 0.004), flueMat, 'hoodHanger');   // flat iron strap
  }
  for (const x of [hb.x0 + 0.06, hb.x1 - 0.06]) {
    const z0 = S.inner.z0, z1 = hb.z0 + 0.03;
    mesh(new THREE.BoxGeometry(0.035, 0.006, z1 - z0).translate(x, hb.y + 0.01, (z0 + z1) / 2), flueMat, 'hoodStrap');
  }

  // ---- charcoal bed: instanced lumps with per-lump heat, glowing core below ----------------------------------------------
  const U = {
    uFire: { value: 1 }, uTime: { value: 0 }, uEmit: { value: CORE_NITS * unit }, uGray: { value: gray ? 1 : 0 },
    uClay: { value: ctx.clay || gray ? 1 : 0 }, uC: { value: new THREE.Vector3(F.fire.x, bodyTop, F.fire.z) },
  };
  const lumps = [];
  const R = F.fire.r;
  for (let i = 0; i < 170; i++) {
    const r = R * 0.97 * Math.sqrt(rng()), a = rng() * Math.PI * 2, s = 0.02 + 0.022 * rng();
    const top = rng() < 0.45;
    const heapY = bodyTop + 0.13 * (1 - (r / (R + 0.02)) ** 2) - (top ? 0 : 0.03);
    // r2: a wider hot centre (r1 read as a few dots): heat falls off as (r/R)^1.6, top lumps only a little cooler
    const heat = Math.min(1, Math.max(0, (1 - Math.pow(r / (R + 0.03), 1.6)) * 1.4 * (0.6 + 0.4 * rng()) * (top ? 0.85 : 1)));
    lumps.push({ x: F.fire.x + Math.cos(a) * r, y: heapY - s * 0.25, z: F.fire.z + Math.sin(a) * r, s, heat });
  }
  const ketA = layout.heroes.find((h) => h.id === 'kettle');
  for (let i = 0; i < 26; i++) {                  // cold coal banked on the slab around the hole
    const r = R + 0.05 + 0.16 * rng(), a = rng() * Math.PI * 2, s = 0.018 + 0.02 * rng();
    const x = F.fire.x + Math.cos(a) * r, z = F.fire.z + Math.sin(a) * r;
    if (ketA && Math.hypot(x - ketA.x, z - ketA.z) < ketA.size.r + 0.08) continue;
    if (Math.abs(x - F.x) > hw - 0.05 || Math.abs(z - F.z) > hd - 0.05) continue;
    lumps.push({ x, y: F.y + s * 0.3, z, s, heat: 0 });
  }
  // r3: rounded, irregular lumps (lead: dodecahedra read as low-poly at the kettle inspect): icosphere detail 1 (80 tris),
  // radial noise by direction (shared positions move together), smooth normals from the undisplaced sphere
  const lumpGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const pa = lumpGeo.attributes.position, na = lumpGeo.attributes.normal;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const k = 0.86 * (1 + 0.16 * Math.sin(x * 5.1 + y * 2.3) * Math.cos(z * 4.7 - x * 1.9) + 0.08 * Math.sin(y * 9.3 + z * 7.1));   // ~ the old lump volume
      pa.setXYZ(i, x * k, y * k, z * k);
      na.setXYZ(i, x, y, z);
    }
  }
  const coalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.028, 0.027, 0.026), roughness: 0.88, metalness: 0 });
  coalMat.userData.keepInClay = true;
  coalMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uFire: U.uFire, uTime: U.uTime, uEmit: U.uEmit, uGray: U.uGray, uClay: U.uClay });
    sh.vertexShader = 'attribute vec2 aHeat;\nvarying vec2 vHeat;\nvarying vec3 vObj;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vHeat = aHeat; vObj = position;');
    sh.fragmentShader = 'varying vec2 vHeat;\nvarying vec3 vObj;\nuniform float uFire, uTime, uEmit, uGray, uClay;\n' + BLACKBODY_GLSL + NOISE_GLSL + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n if (uClay > 0.5) diffuseColor.rgb = vec3(0.45);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float fl = 0.9 + 0.1 * sin(uTime * (1.1 + 2.3 * vHeat.y) + vHeat.y * 40.0);
    float h = clamp(vHeat.x * uFire * fl, 0.0, 1.0);
    float T = mix(700.0, 1700.0, h);
    // r3: glowing cracks (isolines of a noise on the lump) over a dimmer surface glow; only the hottest lumps glow all over
    float cn = tbVnoise3(vObj * 2.6 + vHeat.y * 17.0) * 0.65 + tbVnoise3(vObj * 6.1 + vHeat.y * 5.0) * 0.35;
    float crack = 1.0 - smoothstep(0.01, 0.04, abs(cn - 0.5));
    float cover = mix(0.3 + 0.7 * crack, 1.0, smoothstep(0.6, 0.9, h));
    float Tc = T * mix(0.93, 1.0, crack);                      // the skin between cracks is a little cooler (ash film)
    vec3 e = tbBlackbody(Tc) * tbGlow(Tc, 1700.0) * smoothstep(0.02, 0.08, h) * cover;
    if (uGray > 0.5) e = vec3(dot(e, vec3(0.2126, 0.7152, 0.0722))) * 0.05;
    totalEmissiveRadiance += e * uEmit;
  }`);
  };
  coalMat.customProgramCacheKey = () => 'b5-coal-v2';
  ctx.materials.register('forgeCoal', coalMat, ['charcoal', 'emissive']);
  const coal = new THREE.InstancedMesh(lumpGeo, coalMat, lumps.length);
  coal.name = 'coalBed'; coal.castShadow = true; coal.receiveShadow = true;
  const heatAttr = new Float32Array(lumps.length * 2);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e3 = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  lumps.forEach((l, i) => {
    e3.set(rng() * 6.3, rng() * 6.3, rng() * 6.3); q.setFromEuler(e3);
    sc.set(l.s, l.s * (0.6 + 0.3 * rng()), l.s * (0.75 + 0.3 * rng())); ps.set(l.x, l.y, l.z);
    coal.setMatrixAt(i, m4.compose(ps, q, sc));
    heatAttr[i * 2] = l.heat; heatAttr[i * 2 + 1] = rng();
  });
  lumpGeo.setAttribute('aHeat', new THREE.InstancedBufferAttribute(heatAttr, 2));
  g.add(coal);

  const coreMat = new THREE.ShaderMaterial({
    uniforms: U, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uFire, uTime, uEmit, uGray; uniform vec3 uC; varying vec3 vW;
${BLACKBODY_GLSL}${NOISE_GLSL}
void main() {
  vec2 q = (vW.xz - uC.xz) / ${(R * 0.85).toFixed(3)};
  float r2 = dot(q, q);
  float n = tbVnoise3(vec3(vW.xz * 14.0, uTime * 0.35)) * 0.6 + tbVnoise3(vec3(vW.xz * 31.0, uTime * 0.7 + 3.0)) * 0.4;
  float h = clamp((1.0 - 0.7 * r2) * (0.72 + 0.42 * n) * uFire, 0.0, 1.0);
  float T = mix(700.0, 1750.0, h);
  vec3 e = tbBlackbody(T) * tbGlow(T, 1700.0) * smoothstep(0.0, 0.08, h);
  if (uGray > 0.5) e = vec3(dot(e, vec3(0.2126, 0.7152, 0.0722))) * 0.05;
  gl_FragColor = vec4(e * uEmit, 1.0);
}` });
  coreMat.userData.keepInClay = true;
  ctx.materials.register('forgeCore', coreMat, ['emissive', 'fire']);
  const core = new THREE.Mesh(new THREE.SphereGeometry(R * 0.85, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2), coreMat);
  core.scale.set(1, 0.55, 1);                     // r2: the glowing core shows between the lumps
  core.position.set(F.fire.x, bodyTop - 0.005, F.fire.z);
  core.name = 'forgeCore'; core.userData.noShadow = true;
  g.add(core);

  // ---- forge lights ------------------------------------------------------------------------------------------------------
  const kCol = LU.kelvinToRGB(FORGE_K);
  const lightCol = gray ? new THREE.Color().setScalar(LU.luminance(kCol) / Math.max(...kCol)) : new THREE.Color(...kCol);
  // r2: range 7 → 6 m. Three's range window (1 − (d/range)^4)^2 fades the key over the far apron (4 m, × 0.63) while the
  // interior (anvil 1.4 m, floor probe 1.7 m) keeps ~99 %. 5 m (tried) killed the wet-ground reflection on the apron.
  const spot = new THREE.SpotLight(lightCol, 0, KEY_DIST, 1.1, 0.6, 2);
  spot.name = 'forgeKey'; spot.userData.source = 'forge';
  spot.position.set(F.fire.x, F.hoodBottom - 0.05, F.z + F.d * 0.25 - 0.06);
  spot.target.position.set(F.fire.x + 0.3, S.floorY, 1.2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(ctx.quality.shadowSize, ctx.quality.shadowSize);
  spot.shadow.camera.near = 0.05; spot.shadow.camera.far = 7;
  spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.02;
  const glow = new THREE.PointLight(lightCol, 0, GLOW_DIST, 2);
  glow.name = 'forgeBedGlow'; glow.userData.source = 'forge';
  // r2: at the bed surface (was 0.15 m above): a flat bed lights the hearth top at grazing angles only; higher, it washed
  // the dark slab next to the fire to cream (B6, kettle inspect)
  glow.position.set(F.fire.x, F.y + 0.06, F.fire.z);
  // forge light bounced off the lit floor, hearth, hood and walls: a soft warm fill for the whole interior. Its distance is a
  // marker: look/skyvis.js turns this one light into a wrapped area-like fill inside the shed only (never through the walls).
  const bCol = LU.kelvinToRGB(2600);
  const bounce = new THREE.PointLight(gray ? lightCol : new THREE.Color(...bCol), 0, BOUNCE_DIST, 2);
  bounce.name = 'forgeBounce'; bounce.userData.source = 'forge';
  bounce.position.set(F.fire.x + 0.23, S.floorY + 0.45, F.z + 0.85);   // r4: low at the hearth front (was −0.5, 0.9, 0)
  // aimed 45° down: the threshold just outside (under the eave) sits inside the cone, so the pool is brightest at the opening
  // and falls off with distance (run 1 aimed 27° down: the near apron fell in the penumbra, apronFalloff 8.4 → 2.27)
  const outSpot = new THREE.SpotLight(lightCol, 0, OUT_DIST, 1.05, 0.6, 2);
  outSpot.name = 'forgeSpillOut'; outSpot.userData.source = 'forge';
  outSpot.castShadow = false;                   // the one shadow map stays the key's; tbForgeReach is the occluder
  outSpot.position.set(-0.9, S.floorY + 1.5, S.inner.z1 - 0.12);
  outSpot.target.position.set(-0.6, S.floorY - 0.1, S.inner.z1 + 1.5);
  g.add(spot, spot.target, glow, bounce, outSpot, outSpot.target);

  // ---- sparks: stateless f(t) points, launched at the flare --------------------------------------------------------------
  const NS = 64;
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NS * 3), 3));
  sg.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: NS }, (_, i) => i * 1.618), 1));
  const SU = {
    uAge: { value: 99 }, uLoop: { value: 0 }, uGate: { value: 0 }, uScale: { value: 800 }, uEmit: { value: SPARK_NITS * unit },
    uFloor: { value: S.floorY + 0.01 }, uGray: { value: gray ? 1 : 0 }, uOrigin: { value: new THREE.Vector3(F.fire.x, F.y + 0.03, F.fire.z) },
  };
  const sparkMat = new THREE.ShaderMaterial({
    uniforms: SU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
    vertexShader: `attribute float aSeed; uniform float uAge, uLoop, uGate, uScale, uEmit, uFloor, uGray; uniform vec3 uOrigin; varying vec3 vCol;
${BLACKBODY_GLSL}
float h11(float n) { return fract(sin(n * 127.1 + uLoop * 311.7) * 43758.5453); }
void main() {
  float s = aSeed;
  float delay = h11(s) * 0.35, life = 0.35 + 0.65 * h11(s + 1.7);
  float tau = uAge - delay;
  float alive = step(0.0, tau) * step(tau, life) * uGate * step(h11(s + 9.1), 0.55);
  vec3 v = vec3((h11(s + 2.3) - 0.5) * 1.1, 1.0 + 1.5 * h11(s + 3.1), (h11(s + 4.7) - 0.25) * 1.2);
  vec3 p0 = uOrigin + vec3(h11(s + 5.3) - 0.5, 0.0, h11(s + 6.1) - 0.5) * 0.22;
  vec3 p = p0 + v * tau + vec3(0.0, -4.9 * tau * tau, 0.0);
  p.y = max(p.y, uFloor);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = 0.004 * uScale / max(-mv.z, 0.05);
  float size = max(px, 1.5);
  float T = mix(1900.0, 1000.0, clamp(tau / life, 0.0, 1.0));
  vCol = tbBlackbody(T) * tbGlow(T, 1700.0) * uEmit * (px * px) / (size * size) * alive;
  if (uGray > 0.5) vCol = vec3(0.0);
  gl_PointSize = alive > 0.5 ? size : 0.0;
}`,
    fragmentShader: `varying vec3 vCol; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = 1.0 - smoothstep(0.3, 1.0, d); gl_FragColor = vec4(vCol, a); }`,
  });
  sparkMat.userData.keepInClay = true;
  ctx.materials.register('forgeSparks', sparkMat, ['emissive', 'fire']);
  const sparks = new THREE.Points(sg, sparkMat);
  sparks.name = 'forgeSparks'; sparks.frustumCulled = false; sparks.userData.noShadow = true;
  const fx = new THREE.Group(); fx.name = 'forgeFx';   // sparks and steam: not part of the claimed forge (prop boxes)
  fx.add(sparks);

  // ---- quench steam: small ray-marched volume above the bucket ------------------------------------------------------------
  const waterY = Q.y + Q.h - 0.04;
  const vb = { min: new THREE.Vector3(Q.x - 0.42, waterY, Q.z - 0.42), max: new THREE.Vector3(Q.x + 0.42, waterY + 0.95, Q.z + 0.42) };
  const VU = {
    uMin: { value: vb.min }, uMax: { value: vb.max }, uBase: { value: new THREE.Vector3(Q.x, waterY, Q.z) }, uTime: { value: 0 },
    uAmount: { value: 1 }, uAmb: { value: new THREE.Color() }, uForgeCol: { value: new THREE.Color() }, uForgePos: { value: glow.position.clone() },
    uFrame: { value: 0 }, uGray: { value: gray ? 1 : 0 },
  };
  const steamMat = new THREE.ShaderMaterial({
    uniforms: VU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uMin, uMax, uBase, uForgePos; uniform vec3 uAmb, uForgeCol; uniform float uTime, uAmount, uFrame, uGray; varying vec3 vW;
${NOISE_GLSL}
float dens(vec3 p) {
  vec3 q = p - uBase;
  if (q.y < 0.0) return 0.0;
  q.x -= 0.05 * sin(uTime * 0.7 + q.y * 5.0) * q.y * 3.0;          // a slow lean as it rises
  float R = 0.08 + 0.22 * q.y;
  float prof = exp(-dot(q.xz, q.xz) / (R * R)) * exp(-q.y / 0.22) * smoothstep(0.0, 0.03, q.y);
  vec3 e = min(p - uMin, uMax - p);                                 // fade to zero before the box faces: no visible box
  prof *= smoothstep(0.0, 0.12, min(min(e.x, e.z), e.y));
  vec3 np = p * 11.0 - vec3(0.0, uTime * 0.32 * 11.0, 0.0);
  float n = tbVnoise3(np) * 0.6 + tbVnoise3(np * 2.3 + 3.1) * 0.4;
  return prof * smoothstep(0.38, 0.78, n) * uAmount;
}
void main() {
  vec3 ro = cameraPosition, rd = normalize(vW - cameraPosition);
  vec3 inv = 1.0 / (rd + vec3(1e-6));
  vec3 t0 = (uMin - ro) * inv, t1 = (uMax - ro) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  float a = max(max(tn.x, tn.y), max(tn.z, 0.0)), b = min(min(tf.x, tf.y), tf.z);
  if (b <= a || uAmount <= 0.0) discard;
  const int N = 12;
  float dt = (b - a) / float(N);
  float t = a + dt * fract(tbIgn(gl_FragCoord.xy) + uFrame * 0.618034);
  vec3 T = vec3(1.0), Lsum = vec3(0.0);
  vec3 sigmaRGB = vec3(0.92, 1.0, 1.1) * 9.0;                     // RGB extinction per metre at density 1 (fine droplets)
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * t;
    float d = dens(p);
    if (d > 1e-4) {
      vec3 sig = sigmaRGB * d;
      vec3 x = sig * dt;
      vec3 w = mix((1.0 - exp(-x)) / max(sig, vec3(1e-5)), dt * (1.0 - x * 0.5), vec3(lessThan(x, vec3(0.002))));
      vec3 dl = uForgePos - p;
      vec3 emission = 0.95 * sig * (uAmb + uForgeCol / max(dot(dl, dl), 0.04)) / (4.0 * 3.14159265);   // scattered light as emission
      Lsum += T * w * emission;
      T *= exp(-x);
    }
    t += dt;
  }
  float alpha = 1.0 - (T.r + T.g + T.b) / 3.0;
  if (uGray > 0.5) Lsum = vec3(dot(Lsum, vec3(0.2126, 0.7152, 0.0722)));
  gl_FragColor = vec4(Lsum, alpha);
}`,
  });
  steamMat.userData.keepInClay = true;
  ctx.materials.register('quenchSteam', steamMat, ['volume']);
  const steamBox = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), steamMat);
  steamBox.scale.subVectors(vb.max, vb.min); steamBox.position.addVectors(vb.max, vb.min).multiplyScalar(0.5);
  steamBox.name = 'quenchSteam'; steamBox.renderOrder = 10; steamBox.userData.noShadow = true;
  fx.add(steamBox);

  scene.add(g, fx);
  // r2 (B3): claim only the hearth, the hood and the flue, not the whole group (its box overlapped the bucket and hammer2)
  for (const o of [body, slab, hood, chimney]) ctx.claim('forge', o);

  // ---- shadows for what stands in the forge light: cast + receive for objects inside the shed, receive for big meshes ------
  let shadowsSet = false, shadowStats = { cast: 0, receive: 0 };
  function setShadows() {
    if (shadowsSet) return; shadowsSet = true;
    const region = new THREE.Box3(new THREE.Vector3(S.inner.x0 - 0.3, S.floorY - 0.5, S.inner.z0 - 0.3), new THREE.Vector3(S.inner.x1 + 0.3, S.backEaveY + 0.3, S.inner.z1 + 1.5));
    const bb = new THREE.Box3(), size = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      if (!o.isMesh || o.userData.noShadow || o === core || o === steamBox) return;
      const mats = [].concat(o.material);
      if (mats.some((m) => !m || m.transparent || m.isShaderMaterial && !m.userData.castShadow)) return;
      if (o.userData.followsCamera) return;
      bb.setFromObject(o);
      if (bb.isEmpty() || !bb.intersectsBox(region)) return;
      bb.getSize(size);
      o.receiveShadow = true; shadowStats.receive++;
      if (Math.max(size.x, size.y, size.z) < 6) { o.castShadow = true; shadowStats.cast++; }
    });
  }
  ctx.registerWarmup(() => setShadows());

  // ---- state ----------------------------------------------------------------------------------------------------------------
  let anim = forgeAnim(ctx.time.t, ctx.env.forge), lastLoop = -1, lastP = 0;
  const amb = new THREE.Color();
  const api = {
    get anim() { return anim; },
    plumes: [
      { x: F.fire.x, z: F.fire.z, y0: F.y + 0.02, y1: F.hoodBottom + 0.05, r: R * 0.55 },
      { x: F.x, z: cz, y0: F.chimneyTop, y1: F.chimneyTop + 1.6, r: 0.16 },
    ],
    hazeStrength: 0,
    coreNits: CORE_NITS,
    spot, glow,
    bed: { x: F.fire.x, z: F.fire.z, r: R, y0: bodyTop - 0.01, y1: bodyTop + 0.14 },        // for post's pixel meter
  };
  // apron probes on the forge key's axis (x −1.2, left of the anvil's shadow, which falls toward x ≈ 0.2–0.8): just outside
  // the floor kerb (near) and at the far edge of the trampled strip (far); post meters them on pixels, apronMath gives the
  // light-math ratio at night
  const TH = layout.terrain?.height;
  const apronY = (x, z) => (TH ? TH(x, z) : S.floorY - 0.1) + 0.01;
  // near = the eave drip line (just past the raised floor's own shadow band), far = the end of the trampled strip
  const AX = -1.2, ZN = S.d / 2 + (S.overhang ?? 0.45), ZF = S.d / 2 + 1.35;
  api.apronPoints = { near: [AX, apronY(AX, ZN), ZN], far: [AX, apronY(AX, ZF), ZF] };
  // r3: ground samples on the key axis from just past the front wall outward (post meters them on pixels: apronFalloff)
  api.apronProfile = Array.from({ length: 9 }, (_, i) => { const z = S.inner.z1 + 0.25 + 0.3 * i; return [AX, apronY(AX, z), z]; });
  function apply(t) {
    anim = forgeAnim(t, ctx.env.forge);
    U.uFire.value = anim.heat; U.uTime.value = t;
    spot.intensity = SPOT_CD * unit * anim.light;
    glow.intensity = GLOW_CD * unit * anim.light;
    bounce.intensity = BOUNCE_LUX * unit * anim.light;
    outSpot.intensity = OUT_CD * unit * anim.light;
    // lights stay in the scene at intensity 0 when cold: a constant light count means no recompiles on toggling
    api.hazeStrength = anim.haze;
    api.coreNits = CORE_NITS * anim.heat;
    SU.uAge.value = anim.sparkAge; SU.uLoop.value = anim.loop; SU.uGate.value = anim.gate * (ctx.env.forge > 0.5 ? 1 : 0);
    VU.uTime.value = t; VU.uAmount.value = anim.steam; VU.uFrame.value = ctx.time.frame % 64;
    // sky light reaching the bucket (scalar irradiance ≈ 2 × horizontal, × visibility in the shed) and the forge light
    const vis = L.skyVis([Q.x, waterY + 0.2, Q.z], [0, 0, 1]);
    amb.copy(L.sky.irradiance).multiplyScalar(2 * vis);
    VU.uAmb.value.copy(amb);
    VU.uForgeCol.value.copy(lightCol).multiplyScalar((SPOT_CD * 0.5 + GLOW_CD) * unit * anim.light);
    BU.uBedCol.value.copy(lightCol).multiplyScalar(BED_CD * unit * anim.light);
    if (gray) { const l = VU.uAmb.value; l.setScalar(l.r * 0.2126 + l.g * 0.7152 + l.b * 0.0722); }
  }
  apply(ctx.time.t);
  ctx.registerWarmup((st) => { apply(ctx.time.t); });
  BU.uBedPos.value.set(F.fire.x, bodyTop + 0.08, F.fire.z);

  // ---- spill: light math (Three.js r170 formulas: candela / d², cutoff window, spot cone smoothstep), unshadowed ------------
  const probe = [F.fire.x + 0.18, S.floorY, F.z + F.d / 2 + 0.9];   // floor 0.9 m in front of the hearth, clear of hearth and anvil
  function lightLux(light, cd, p, n) {
    const lp = light.position, d = [lp.x - p[0], lp.y - p[1], lp.z - p[2]], dist = Math.hypot(...d);
    const cos = Math.max(0, (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / dist);
    let att = 1 / Math.max(dist ** 2, 0.01);
    if (light.distance > 0) att *= Math.max(0, 1 - (dist / light.distance) ** 4) ** 2;
    if (light.isSpotLight) {
      const tp = light.target.position, ax = [tp.x - lp.x, tp.y - lp.y, tp.z - lp.z], al = Math.hypot(...ax);
      const ang = -(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / (dist * al);
      att *= ss(Math.cos(light.angle), Math.cos(light.angle * (1 - light.penumbra)), ang);
    }
    return cd * cos * att * forgeReachJS(S, p, [lp.x, lp.y, lp.z]);
  }
  // the bounce fill as look/skyvis.js evaluates it (wrapped, 1 / (1 + K d²), inside the shed only)
  function bounceLux(p, n) {
    const lp = bounce.position, d = [lp.x - p[0], lp.y - p[1], lp.z - p[2]], d2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, dl = Math.sqrt(d2) || 1;
    const inside = L.skyVis(p, n) < 0.999 ? 1 : 0;
    return BOUNCE_LUX * (0.55 + 0.45 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2]) / dl) / (1 + BOUNCE_K * d2) * inside;
  }
  const spillAt = (p) => api.spill(p, 1);
  api.spill = (p = probe, forgeLevel = 1) => {
    const a = forgeAnim(0, forgeLevel), lvl = forgeLevel > 0 ? a.on * 0.95 : 0;   // mean light of the cycle ≈ 0.95
    const n = [0, 1, 0];
    const forgeLux = lvl * (lightLux(spot, SPOT_CD, p, n) + lightLux(glow, GLOW_CD, p, n) + lightLux(outSpot, OUT_CD, p, n) + bounceLux(p, n));
    const ambLux = L.ambientLuxAt(p, n);
    return { forgeLux, ambLux, lum: forgeLux + ambLux };
  };
  // light math at night (dusk 1, current rain): luminance ratio near / far apron probe, same albedo assumed
  api.apronMath = () => {
    const s = L.state, kNight = s && s.E > 0 ? skyLux(1) / s.E : 1;
    const at = (p) => { const f = spillAt(p); return f.forgeLux + f.ambLux * kNight; };
    const pr = api.apronProfile.map(at);
    const n = Math.max(...pr.slice(0, 3)), fa = pr.slice(-3).sort((a, b) => a - b)[1];
    return { near: n, far: fa, ratio: n / Math.max(fa, 1e-6) };
  };

  return {
    ...api,
    get anim() { return anim; },
    group: g,
    update(dt, t) {
      apply(t);
      this.hazeStrength = api.hazeStrength; this.coreNits = api.coreNits;
      const h = ctx.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
      SU.uScale.value = h / (2 * Math.tan((ctx.camera.fov * Math.PI) / 360));
      if (lastP < 0.34 && anim.p >= 0.34 && anim.gate && ctx.env.forge > 0.5) ctx.events.emit('forge:flare', { loop: anim.loop });
      lastP = anim.p; lastLoop = anim.loop;
    },
    check() {
      const lit = api.spill(probe, 1), cold = api.spill(probe, 0);
      const ratio = lit.lum / Math.max(cold.lum, 1e-6);
      const hazeCold = forgeAnim(ctx.time.t, 0).haze;
      const hazeNow = ctx.env.forge < 1e-3 ? (ctx.modules.post?.hazeUniform ?? api.hazeStrength) : 0;
      return {
        invariants: [
          { name: 'forgeSpillRatio', ok: ratio >= 3, value: +ratio.toFixed(2) },
          { name: 'hazeWhenCold', ok: hazeCold === 0 && hazeNow === 0, value: Math.max(hazeCold, hazeNow) },
          // apronFalloff is reported by post.js (pixels at night, this light math otherwise)
        ],
        info: {
          spillMethod: 'light math at a floor probe 0.9 m in front of the hearth (r170 formulas, unshadowed, flicker mean 0.95), lit vs cold at the current dusk/rain',
          probe, forgeLux: +lit.forgeLux.toFixed(1), ambientLux: +cold.ambLux.toFixed(2),
          spotCd: SPOT_CD, glowCd: GLOW_CD, openingSpillCd: OUT_CD, coreNits: Math.round(api.coreNits), anim: { p: +anim.p.toFixed(3), flare: +anim.flare.toFixed(2), gate: anim.gate },
          shadowMap: ctx.quality.shadowSize, shadowObjects: shadowStats,
        },
      };
    },
    dispose() { scene.remove(g, fx); },
  };
}
