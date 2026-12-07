// Creekside Forge — the shed: timber frame, board-and-batten walls, corrugated galvanised roof, packed earth floor.
// Owner: B3 "Shed and wear" (SCENE-BRIEF.md §3b, §4). Layout from ctx.layout.shed / forge / door; nothing else is moved.
// Wear by cause (scenewright-materials weathering.md §1, §3, §6):
// - walls: silver-grey where rain reaches (shelter from the overhang computed per fragment), brown under the eaves and
//   inside, splash dirt at the foot, darker when wet with rain (ctx.env.rain), soot above the forge hood;
// - roof: zinc spangle, white-rust bloom, red rust spreading from fasteners, laps and the eave edge (distance to sources −
//   spread(t) + noise), streaks running downslope; material tagged ferrous with userData.rustMask;
// - floor: packed earth, damp at the open front (wet with rain), black scale and charcoal dust round the forge and anvil.
// The forge hearth, hood and chimney are B5's (forge.js): the roof leaves a hole for the chimney (exported as chimneyHole).
import { Builder, patch } from './shed/common.js';
import { getBaker, SHED_WOOD, EARTH, GALV } from './shed/bakes.js';

export async function create(ctx) {
  const { THREE, layout, scene } = ctx;
  const S = layout.shed, F = layout.forge, D = layout.door;
  const rng = ctx.rng('b3-shed');
  const group = new THREE.Group(); group.name = 'shed';
  scene.add(group);

  // ---- roof line ----------------------------------------------------------------------------------------------
  const zFront = S.d / 2 + S.overhang;                 // 2.20: drip edge of the front eave, at y = eaveY
  const zBack = -S.d / 2 - 0.2;                        // -1.95: back eave
  const slope = (S.backEaveY - S.eaveY) / (zFront - zBack);
  const yR = (z) => S.eaveY + (zFront - z) * slope;    // underside of the sheets (corrugation troughs)
  const xSide = S.w / 2 + 0.15;                        // 2.40: verge overhang
  const purlinH = 0.05, rafterH = 0.12;
  const rafterBot = (z) => yR(z) - purlinH - rafterH;
  const chimneyHole = { x: F.x, z: F.z - 0.2, half: 0.17 };   // B5 chimney (0.3 m square) passes here

  // ---- materials ----------------------------------------------------------------------------------------------
  const baker = getBaker(ctx);
  baker.define('b3ShedWood', { surf: SHED_WOOD, tile: [1, 1], bump: 3, seed: 3, size: 512 });
  baker.define('b3Earth', { surf: EARTH, tile: [1.5, 1.5], bump: 4, seed: 5, size: 512 });
  baker.define('b3Galv', { surf: GALV, tile: [0.5, 0.5], bump: 1.5, seed: 7, size: 512 });

  const U = {
    uRain: { value: ctx.env.rain },
    uSoot: { value: new THREE.Vector3(F.x, F.hoodTop + 0.15, F.z - 0.15) },
    uSpread: { value: 0.035 },
  };
  const roofFn = /* glsl */ `
    float yRoof(float z) { return ${S.eaveY.toFixed(4)} + (${zFront.toFixed(4)} - z) * ${slope.toFixed(5)}; }
    float sootAt(vec3 p, float inside) {
      vec3 sd = (p - uSoot) / vec3(0.8, 0.85, 0.75);
      float s = exp(-dot(sd, sd)) * smoothstep(${(F.hoodBottom - 0.1).toFixed(3)}, ${(F.hoodTop + 0.1).toFixed(3)}, p.y);
      return clamp(s * (0.7 + 0.6 * b3fbm(p * 7.0)) * 1.35, 0.0, 0.93) * inside;
    }`;

  // walls and frame
  const wood = baker.material('b3ShedWood', { physical: false, roughness: 1, metalness: 0, color: 0xffffff });
  wood.metalness = 0;
  patch(wood, 'shedWood', {
    aux: true,
    uniforms: { uRain: U.uRain, uSoot: U.uSoot },
    decl: `uniform float uRain; uniform vec3 uSoot;\n${roofFn}`,
    afterMap: /* glsl */ `
      vec3 nW = normalize(vWn);
      float outside = 0.0;
      if (abs(vWp.x) > ${(S.inner.x1 + 0.012).toFixed(3)} && nW.x * sign(vWp.x) > 0.5) outside = 1.0;
      if (vWp.z < ${(S.inner.z0 - 0.03).toFixed(3)} && nW.z < -0.5) outside = 1.0;
      if (vWp.z > ${(S.d / 2 - 0.09).toFixed(3)} && nW.z > 0.5) outside = 1.0;
      if (abs(vWp.x) > ${(S.inner.x1 + 0.0262).toFixed(4)} || vWp.z < ${(S.inner.z0 - 0.0262).toFixed(4)}) outside = 1.0;      // battens, barge boards
      float over = abs(vWp.x) > ${(S.inner.x1).toFixed(3)} ? 0.15 : (vWp.z < 0.0 ? 0.2 : ${S.overhang.toFixed(3)});
      float drop = max(0.0, yRoof(vWp.z) - vWp.y);
      float expo = smoothstep(0.0, 0.4, drop * 0.7 - over) * outside;           // rain ~35 deg off vertical
      float bnoise = b3fbm(vec3(vAux.x * 23.0, vWp.y * 1.7, vAux.x * 5.0));
      expo = clamp(expo * (0.7 + 0.55 * bnoise), 0.0, 1.0);
      float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      vec3 grey = vec3(lum) * vec3(1.0, 0.97, 0.92) * 1.9;
      diffuseColor.rgb *= 0.82 + 0.36 * vAux.x;
      diffuseColor.rgb = mix(diffuseColor.rgb, grey, expo * 0.92);
      // under the eave and inside: browner, a little darker (no bleaching, old dust)
      diffuseColor.rgb *= mix(0.78, 1.0, expo + 0.3 * outside);
      float splash = outside * (1.0 - smoothstep(0.04, 0.32 + 0.12 * bnoise, vWp.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.45), splash);
      float wet = uRain * clamp(max(expo, splash), 0.0, 1.0);
      diffuseColor.rgb *= 1.0 - 0.4 * wet;
      float soot = sootAt(vWp, 1.0 - outside);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.016, 0.014, 0.012), soot);`,
    afterRough: `roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.6, wet); roughnessFactor = mix(roughnessFactor, 0.97, soot);`,
  });
  ctx.materials.register('b3.shedWood', wood, ['wood', 'weathered']);

  // roof: galvanised corrugated sheets
  const roofMat = baker.material('b3Galv', { physical: false, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  const purlinZ = [2.12, 1.05, -0.05, -1.55, -1.9];
  const P = 0.076, A = 0.018;
  const sheetW = P * 10, lapZ = 0.3;
  patch(roofMat, 'roofSheet', {
    uniforms: { uRain: U.uRain, uSoot: U.uSoot, uSpread: U.uSpread, uRough: { value: 0.03 } },
    decl: `uniform float uRain; uniform vec3 uSoot; uniform float uSpread; uniform float uRough;\n${roofFn}
      float b3src(vec3 p) {
        // fasteners through every third crest on each purlin
        float x0 = ${(-xSide + 1.5 * P).toFixed(4)}, pitch = ${(3 * P).toFixed(4)};
        float dx = p.x - (x0 + pitch * floor((p.x - x0) / pitch + 0.5));
        float d = 9.0;
        ${purlinZ.map((z) => `{ float dz = p.z - ${z.toFixed(3)}; d = min(d, length(vec2(dx, dz > 0.0 ? dz * 0.22 : dz))); }`).join('\n        ')}
        // laps between sheets (side laps and the end lap), eave and back edges, verges
        float xs = p.x + ${xSide.toFixed(4)};
        float side = abs(xs - ${sheetW.toFixed(4)} * floor(xs / ${sheetW.toFixed(4)} + 0.5));
        d = min(d, side * 1.3 + 0.01);
        d = min(d, abs(p.z - ${lapZ.toFixed(3)}) * 1.2 + 0.008);
        d = min(d, (${zFront.toFixed(4)} - p.z) * 0.55);
        d = min(d, (p.z - ${zBack.toFixed(4)}) * 0.9 + 0.01);
        d = min(d, (${xSide.toFixed(4)} - abs(p.x)) * 0.9 + 0.01);
        return d;
      }`,
    afterMap: /* glsl */ `
      if (abs(vWp.x - ${chimneyHole.x.toFixed(3)}) < ${chimneyHole.half.toFixed(3)} && abs(vWp.z - ${chimneyHole.z.toFixed(3)}) < ${chimneyHole.half.toFixed(3)}) discard;
      float rustLine = 0.0;
      float zoneR = smoothstep(0.25, 0.75, b3fbm(vWp * 0.9 + 3.0));
      float spread = uSpread * (0.55 + 0.9 * zoneR) + 0.05 * smoothstep(1.2, 2.2, vWp.z);   // water lingers at the eave
      float rustC = b3rustFront(b3src(vWp), vWp, spread, uRough, rustLine);
      {
        float g = b3vn(vWp * 220.0), old = b3fbm(vWp * 9.0 + 4.0);
        vec3 rustCol = mix(b3L(0.60, 0.31, 0.13), b3L(0.30, 0.13, 0.06), smoothstep(0.35, 0.7, old)) * (0.8 + 0.35 * g);
        diffuseColor.rgb = mix(diffuseColor.rgb, rustCol, rustC);
        diffuseColor.rgb *= 1.0 - 0.4 * rustLine * (1.0 - rustC);
      }
      float inside = gl_FrontFacing ? 0.0 : 1.0;
      float soot = sootAt(vWp, inside);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.018, 0.016), soot);
      float wetR = uRain * (1.0 - inside);`,
    afterRough: `roughnessFactor = mix(roughnessFactor, 0.88 + 0.08 * b3vn(vWp * 300.0), rustC); roughnessFactor = mix(roughnessFactor, 0.95, soot); roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, wetR * (1.0 - rustC * 0.5));`,
    afterMetal: `metalnessFactor = mix(metalnessFactor, 0.0, max(rustC, soot));`,
  });
  roofMat.userData.rustMask = true;
  ctx.materials.register('b3.roofSheet', roofMat, ['steel', 'galvanised', 'ferrous']);

  // earth floor
  const earth = baker.material('b3Earth', { physical: false, roughness: 1, metalness: 0 });
  earth.metalness = 0;
  patch(earth, 'earthFloor', {
    uniforms: { uRain: U.uRain },
    decl: `uniform float uRain;`,
    afterMap: /* glsl */ `
      float edgeN = b3fbm(vWp * 3.0) - 0.5;
      float front = smoothstep(${(S.d / 2 - 0.75).toFixed(3)}, ${(S.d / 2).toFixed(3)}, vWp.z + 0.25 * edgeN);
      float fd = length((vWp.xz - vec2(${(F.x + 0.2).toFixed(3)}, ${(F.z + 0.45).toFixed(3)})) / vec2(1.25, 0.95));
      float ad = length(vWp.xz - vec2(${layout.anvil.x.toFixed(3)}, ${layout.anvil.z.toFixed(3)}));
      float scaleZ = max(1.0 - smoothstep(0.35, 1.05, fd), 1.0 - smoothstep(0.25, 0.75, ad));
      scaleZ *= 0.55 + 0.45 * b3fbm(vWp * 8.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.028, 0.025, 0.022), scaleZ * 0.75);
      float path = exp(-pow((vWp.x - 0.3) / 1.1, 2.0)) * smoothstep(-1.0, 1.0, vWp.z);       // trodden from the front
      float wet = front * (0.35 + 0.65 * uRain);
      diffuseColor.rgb *= 1.0 - 0.5 * wet;
      diffuseColor.rgb *= 1.0 - 0.12 * path;`,
    afterRough: `roughnessFactor = mix(roughnessFactor, 0.38, wet * 0.85); roughnessFactor -= 0.12 * path * (1.0 - wet);`,
  });
  ctx.materials.register('b3.earthFloor', earth, ['earth', 'soil']);

  // ---- geometry: frame and walls (one merged mesh) ------------------------------------------------------------
  const B = new Builder();
  const aux = () => [rng(), 0];
  const off = () => [rng() * 7, rng() * 7];
  const box = (x0, y0, z0, x1, y1, z1, o = {}) => B.box(x0, y0, z0, x1, y1, z1, { aux: aux(), off: off(), ...o });
  const hexa = (c, grain, flip = false) => B.hexa(c, { grain, aux: aux(), off: off(), flip });
  const X1 = S.inner.x1, X0 = S.inner.x0, Z0 = S.inner.z0, ZF = S.d / 2;   // 2.2, -2.2, -1.7, 1.75
  const PT = 0.1;          // post section
  const plankT = 0.025, battenT = 0.018, battenW = 0.045;
  const yG = 0.02;         // boards stop just above the ground
  // corner posts
  for (const sx of [-1, 1]) {
    const xa = sx > 0 ? X1 - PT : X0, xb = sx > 0 ? X1 : X0 + PT;
    box(xa, 0, ZF - PT, xb, 2.05, ZF);                                     // front posts up to the header
    box(xa, 0, Z0, xb, rafterBot(Z0 + PT) - 0.1, Z0 + PT);                 // back posts up to the back plate
  }
  // door posts and head (left wall)
  const dz0 = D.z - D.w / 2, dz1 = D.z + D.w / 2, dTop = D.y + D.h;
  box(X0, 0, dz0 - PT, X0 + PT, dTop + 0.1, dz0);
  box(X0, 0, dz1, X0 + PT, dTop + 0.1, dz1 + PT);
  box(X0, dTop, dz0 - PT, X0 + PT, dTop + 0.1, dz1 + PT);
  // front header and back plate
  box(X0, 2.05, ZF - PT, X1, rafterBot(ZF - PT / 2), ZF);
  box(X0, rafterBot(Z0 + PT / 2) - 0.1, Z0, X1, rafterBot(Z0 + PT / 2), Z0 + PT);
  // girts (mid rails) on the three walls, behind the boards
  box(X1 - 0.06, 1.2, Z0 + PT, X1, 1.28, ZF - PT);
  box(X0, 1.2, Z0 + PT, X0 + 0.06, 1.28, dz0 - PT);
  box(X0 + PT, 1.2, Z0, X1 - PT, 1.28, Z0 + 0.06);
  // knee braces at the open front
  for (const sx of [-1, 1]) {
    const xp = sx > 0 ? X1 - PT : X0 + PT, L = 0.55;
    const c = (dx, y, z) => [xp - sx * dx, y, z];
    const z0 = ZF - PT + 0.02, z1 = ZF - 0.02;
    hexa([c(0, 1.5, z0), c(0.06, 1.5 + 0.0, z0), c(L, 2.05, z0), c(L - 0.085, 2.05, z0), c(0, 1.5, z1), c(0.06, 1.5, z1), c(L, 2.05, z1), c(L - 0.085, 2.05, z1)], [1, 1, 0], sx > 0);
  }
  // rafters (sloped boxes): positions keep clear of the chimney
  const rafterX = [-2.175, -1.65, -0.95, -0.3, 0.35, 1.0, 1.6, 2.175];
  for (const x of rafterX) {
    const za = zBack + 0.02, zb = zFront - 0.04, hw = 0.025;
    const top = (z) => yR(z) - purlinH;
    hexa([[x - hw, top(za) - rafterH, za], [x + hw, top(za) - rafterH, za], [x + hw, top(za), za], [x - hw, top(za), za],
      [x - hw, top(zb) - rafterH, zb], [x + hw, top(zb) - rafterH, zb], [x + hw, top(zb), zb], [x - hw, top(zb), zb]], [0, -slope, 1]);
  }
  // purlins
  for (const z of purlinZ) {
    const za = z - 0.025, zb = z + 0.025;
    hexa([[-xSide, yR(za) - purlinH, za], [xSide, yR(za) - purlinH, za], [xSide, yR(za), za], [-xSide, yR(za), za],
      [-xSide, yR(zb) - purlinH, zb], [xSide, yR(zb) - purlinH, zb], [xSide, yR(zb), zb], [-xSide, yR(zb), zb]], [1, 0, 0]);
  }
  // barge boards along the verges (cover the wall/roof junction)
  for (const sx of [-1, 1]) {
    const xa = sx > 0 ? S.w / 2 + battenT : -S.w / 2 - battenT - 0.022, xb = xa + 0.022;
    const za = zBack, zb = zFront;
    hexa([[xa, yR(za) - 0.2, za], [xb, yR(za) - 0.2, za], [xb, yR(za) + 0.01, za], [xa, yR(za) + 0.01, za],
      [xa, yR(zb) - 0.2, zb], [xb, yR(zb) - 0.2, zb], [xb, yR(zb) + 0.01, zb], [xa, yR(zb) + 0.01, zb]], [0, -slope, 1]);
  }
  // wall boards with battens over the joints
  function wallRun(axis, fixed, a0, a1, yTop, outSign, skip = null) {
    // axis 'z': side wall at x = fixed (inner face), boards along z; axis 'x': back wall at z = fixed
    let a = a0;
    const joints = [];
    while (a < a1 - 0.02) {
      const w = Math.min(a1 - a, 0.15 + rng() * 0.08);
      const b0 = a + w - 0.004;
      // boards are cut back at an opening (door): keep the pieces either side
      const pieces = skip && a < skip[1] && b0 > skip[0] ? [[a, Math.min(b0, skip[0])], [Math.max(a, skip[1]), b0]].filter(([p, q]) => q - p > 0.01) : [[a, b0]];
      for (const [a, b] of pieces) {
        const t0 = fixed, t1 = fixed + outSign * plankT;
        const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
        if (axis === 'z') {
          const ya = yTop(a), yb = yTop(b);
          hexa([[lo, yG, a], [hi, yG, a], [hi, ya, a], [lo, ya, a], [lo, yG, b], [hi, yG, b], [hi, yb, b], [lo, yb, b]], [0, 1, 0]);
        } else {
          const y = yTop(0);
          hexa([[a, yG, lo], [b, yG, lo], [b, y, lo], [a, y, lo], [a, yG, hi], [b, yG, hi], [b, y, hi], [a, y, hi]], [0, 1, 0]);
        }
      }
      joints.push(b0 + 0.002);
      a += w;
    }
    joints.pop();
    for (const j of joints) {
      if (skip && j > skip[0] - 0.03 && j < skip[1] + 0.03) continue;
      const t0 = fixed + outSign * plankT, t1 = t0 + outSign * battenT;
      const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
      const ja = j - battenW / 2, jb = j + battenW / 2;
      if (axis === 'z') {
        hexa([[lo, yG + 0.01, ja], [hi, yG + 0.01, ja], [hi, yTop(ja), ja], [lo, yTop(ja), ja], [lo, yG + 0.01, jb], [hi, yG + 0.01, jb], [hi, yTop(jb), jb], [lo, yTop(jb), jb]], [0, 1, 0]);
      } else {
        const y = yTop(0);
        hexa([[ja, yG + 0.01, lo], [jb, yG + 0.01, lo], [jb, y, lo], [ja, y, lo], [ja, yG + 0.01, hi], [jb, yG + 0.01, hi], [jb, y, hi], [ja, y, hi]], [0, 1, 0]);
      }
    }
  }
  const sideTop = (z) => rafterBot(z) + 0.005;
  wallRun('z', X1, -S.d / 2, S.d / 2, sideTop, +1);
  wallRun('z', X0, -S.d / 2, S.d / 2, sideTop, -1, [dz0, dz1]);
  // boards above the door
  {
    let a = dz0;
    while (a < dz1 - 0.01) {
      const b = Math.min(dz1, a + 0.17) - 0.004;
      hexa([[X0 - plankT, dTop + 0.1, a], [X0, dTop + 0.1, a], [X0, sideTop(a), a], [X0 - plankT, sideTop(a), a],
        [X0 - plankT, dTop + 0.1, b], [X0, dTop + 0.1, b], [X0, sideTop(b), b], [X0 - plankT, sideTop(b), b]], [0, 1, 0]);
      a = b + 0.004;
    }
  }
  wallRun('x', Z0, -S.w / 2, S.w / 2, () => rafterBot(Z0 + PT / 2), -1);
  // timber kerb along the open front, holding the raised earth floor
  box(-S.w / 2, 0, ZF, S.w / 2, S.floorY + 0.01, ZF + 0.06, { grain: [1, 0, 0] });

  const frameGeo = B.geometry(THREE);
  const frame = new THREE.Mesh(frameGeo, wood);
  frame.name = 'shedFrame'; frame.castShadow = frame.receiveShadow = true; frame.userData.solid = false;
  group.add(frame);

  // solid proxies for the camera check (walls are thin; the whole frame bbox would swallow the interior)
  const solidMat = new THREE.MeshBasicMaterial({ visible: false });
  const solids = [
    [X1, 0, -S.d / 2, S.w / 2 + 0.05, 2.7, S.d / 2], [-S.w / 2 - 0.05, 0, -S.d / 2, X0, 2.7, S.d / 2], [-S.w / 2, 0, -S.d / 2 - 0.05, S.w / 2, 2.7, Z0],
  ];
  for (const [x0, y0, z0, x1, y1, z1] of solids) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), solidMat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.userData.solid = true; m.userData.noWarmup = true; m.visible = true; m.name = 'shedWallSolid';
    m.raycast = () => {};
    group.add(m);
  }

  // ---- roof sheets -------------------------------------------------------------------------------------------------
  {
    const nx = Math.round((2 * xSide) / P) * 8, nz = 10;
    const pos = [], nor = [], uv = [], idx = [];
    for (let j = 0; j <= nz; j++) {
      const z = zBack + (zFront - zBack) * (j / nz);
      // the end lap: the upper sheet sits a few mm higher over the lower one
      const lapLift = z < lapZ ? 0.004 : 0;
      for (let i = 0; i <= nx; i++) {
        const x = -xSide + (2 * xSide) * (i / nx);
        const ph = (2 * Math.PI * (x + xSide)) / P;
        const h = A * (0.5 - 0.5 * Math.cos(ph)), dh = A * 0.5 * Math.sin(ph) * (2 * Math.PI / P);
        pos.push(x, yR(z) + h + lapLift, z);
        const n = [-dh, 1, slope], l = Math.hypot(...n);
        nor.push(n[0] / l, n[1] / l, n[2] / l);
        uv.push((x + xSide) / 0.5, (z - zBack) / 0.5);
      }
    }
    const W = nx + 1;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * W + i; idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingBox(); g.computeBoundingSphere();
    const roof = new THREE.Mesh(g, roofMat);
    roof.name = 'shedRoof'; roof.castShadow = roof.receiveShadow = true;
    group.add(roof);
    ctx.claim('shed', roof);
  }

  // ---- floor --------------------------------------------------------------------------------------------------------
  {
    const fz0 = S.inner.z0, fz1 = S.d / 2;
    const g = new THREE.BoxGeometry(S.inner.x1 - S.inner.x0, S.floorY + 0.12, fz1 - fz0);
    const uvA = g.attributes.uv, pA = g.attributes.position;
    // planar uv in metres from x/z (top) and x/y or z/y (sides), then ÷ tile 1.5 m
    for (let i = 0; i < uvA.count; i++) {
      const x = pA.getX(i), y = pA.getY(i), z = pA.getZ(i), n = g.attributes.normal;
      const ny = Math.abs(n.getY(i)) > 0.5, nx = Math.abs(n.getX(i)) > 0.5;
      uvA.setXY(i, (ny ? x : nx ? z : x) / 1.5, (ny ? z : y) / 1.5);
    }
    const floor = new THREE.Mesh(g, earth);
    floor.position.set(S.x, (S.floorY - 0.12) / 2, S.z + (fz0 + fz1) / 2);
    floor.name = 'shedFloor'; floor.receiveShadow = true;
    group.add(floor);
    ctx.claim('shed', floor);
  }
  ctx.claim('shed', frame);

  // ---- bake (shared baker: shedprops adds its own definitions and bakes them in its create) --------------------------------
  const st = await baker.bake({ previewFirst: false });

  ctx.registerWarmup((state) => { U.uRain.value = state.rain; });

  const tris = (frameGeo.index.count + group.children.find((c) => c.name === 'shedRoof').geometry.index.count) / 3;
  // exact roof planes for other owners (B2 rain clip and drips, B5 sky visibility): underside = corrugation troughs,
  // top = crests (+A); one plane, slope down towards +z; the end lap lifts the upper sheet 4 mm for z < lapZ
  const roofPlanes = {
    underside: { y: S.eaveY, atZ: zFront, slope: -slope, formula: `y = ${S.eaveY} + (${zFront.toFixed(2)} - z) * ${slope.toFixed(6)}` },
    corrugation: A, x: [-xSide, xSide], z: [zBack, zFront],
    eave: { z: zFront, y: S.eaveY, x: [-xSide, xSide] }, back: { z: zBack, y: S.backEaveY },
    atWalls: { front: +yR(S.d / 2).toFixed(4), back: +yR(S.inner.z0).toFixed(4) },
  };
  return {
    chimneyHole,
    roofY: yR,
    roofPlanes,
    update() { U.uRain.value = ctx.env.rain; },
    check() {
      return {
        invariants: [],
        info: { triangles: Math.round(tris), bake: st, chimneyHole, roofPlanes, eave: { front: { z: zFront, y: S.eaveY }, back: { z: zBack, y: S.backEaveY } } },
      };
    },
    dispose() { group.removeFromParent(); },
  };
}
