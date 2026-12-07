// Lantern posts, paper lanterns, their ignition and the fireflies of the celebration (used by lights.js).
// - Each layout.lanterns entry: a wooden post (postHeight), an arm pointing over the path (armDir), a round paper lantern
//   hanging from the arm end by a short cord. The hook is the swing pivot, so it never leaves the arm.
// - Dark paper until ctx.state.lit has the id. Ignition is one timeline per lantern (recipe vfx-timeline-loop): the
//   paper lifts to bare warm paper, the pool wash blooms out past its final size and settles, painted sparks fly.
// - Light is paint: the pool lives in the shared paint uniforms (paint.uniforms.uLanterns); lights.js adds ≤ 4 real
//   point lights at the nearest lit lanterns.
// - Fireflies after 'all:lit': stateless f(t) on a seamless loop (integer frequencies over the loop period).
// Everything (sparks, fireflies) is drawn from load with zero size so no program compiles later (perf-scale.md §9).
import * as THREE from 'three';
import { uniforms as paintU, MAX_LANTERNS } from './paint.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const ARM_LEN = 0.62, CORD = 0.26, LR = 0.17, LH = 0.3;   // metres; round 3: longer arm + cord so the lantern visibly hangs
const SPARKS = 14;
const IGNITE_SEC = 1.6;

export function createLanterns(ctx) {
  const { THREE: T, layout, scene, paint, quality } = ctx;
  const group = new T.Group(); group.name = 'lanterns';
  scene.add(group);

  // Draw-call budget (round 2): every post + arm + brace of every lantern is ONE merged static mesh; each lantern's
  // hanging part (cord, paper body, caps) is ONE mesh (vertex colours: paper 1, ribs ~0.72, caps/cord dark) so it can
  // swing and keep its own glow uniform: 1 + N draw calls instead of 7 N.
  const wood = paint.make({ color: '#6e5240', kind: 'wood', vertexColors: true });
  const withColor = (geo, v) => {
    const n = geo.attributes.position.count, c = new Float32Array(n * 3).fill(v);
    geo.setAttribute('color', new T.BufferAttribute(c, 3));
    return geo;
  };
  const postGeo = new T.CylinderGeometry(0.05, 0.066, 1, 7); postGeo.translate(0, 0.5, 0);
  // round 4: thicker arm so it reads at follow distance. Round 5 bug fix: the translate below had been swallowed by a
  // comment, so the arm sat centred on the post and the lantern hung 0.27 m past its end (the "detached" lantern).
  const armGeo = new T.BoxGeometry(0.075, 0.08, ARM_LEN + 0.05);
  armGeo.translate(0, 0, (ARM_LEN + 0.05) / 2 - 0.02);             // from just behind the post to 3 cm past the hook
  const braceGeo = new T.BoxGeometry(0.05, 0.05, 0.34);
  // round 5: a paper lantern, not a fruit: fuller sides with flatter top and bottom (superellipse profile), dark
  // hoops pinching the paper (they ink as creases in post.js), wide dark caps, a hook ring and a small tassel.
  const prof = [];
  const ROWS = 43, HOOPS = 6;
  const hoopAt = (y) => Math.abs(Math.sin((y + 1) * Math.PI * HOOPS / 2));   // 0 on a hoop (y = -1..1)
  for (let i = 0; i < ROWS; i++) {
    const a = -Math.PI / 2 + (i / (ROWS - 1)) * Math.PI;
    const y = Math.sin(a);
    const pinch = 1 - 0.07 * (1 - Math.min(1, hoopAt(y) / 0.3));
    prof.push(new T.Vector2(Math.max(0.06, Math.pow(Math.cos(a), 0.5) * LR * pinch), y * LH / 2));
  }
  const bodyGeo = new T.LatheGeometry(prof, 16).toNonIndexed();
  {
    const pos = bodyGeo.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / (LH / 2);              // -1..1
      const rib = hoopAt(y) < 0.3 && Math.abs(y) < 0.93 ? 0.42 : 1.0;   // dark hoops stay unlit (paint paperMask)
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = rib;
    }
    bodyGeo.setAttribute('color', new T.BufferAttribute(col, 3));
    bodyGeo.translate(0, -CORD - LH / 2, 0);
  }
  // cord from 2 cm inside the arm down into the top cap (the translate was also lost to a comment in round 4)
  const cordGeo = withColor(new T.CylinderGeometry(0.014, 0.014, CORD + 0.04, 5).toNonIndexed(), 0.16);   // ≥ 2 px at follow distance
  cordGeo.translate(0, -CORD / 2 + 0.01, 0);
  const capT = withColor(new T.CylinderGeometry(0.075, 0.1, 0.05, 12).toNonIndexed(), 0.2); capT.translate(0, -CORD - 0.005, 0);
  const capB = withColor(new T.CylinderGeometry(0.1, 0.075, 0.05, 12).toNonIndexed(), 0.2); capB.translate(0, -CORD - LH + 0.005, 0);
  const ring = withColor(new T.TorusGeometry(0.03, 0.009, 4, 8).toNonIndexed(), 0.16); ring.translate(0, -CORD + 0.035, 0);
  const tassel = withColor(new T.ConeGeometry(0.028, 0.11, 6).toNonIndexed(), 0.3); tassel.rotateX(Math.PI); tassel.translate(0, -CORD - LH - 0.07, 0);
  const hangGeo = mergeGeometries([cordGeo, bodyGeo, capT, capB, ring, tassel]);
  // geometry gaps of the hanging chain (metres), measured on the built geometry: arm end past the hook, cord top into
  // the arm, cord bottom into the top cap (lanternGeomGap invariant in lights.js)
  const bb = (g) => { g.computeBoundingBox(); return g.boundingBox; };
  const geomGap = Math.max(0,
    ARM_LEN - bb(armGeo).max.z,                       // arm reaches the hook
    0.01 - bb(cordGeo).max.y,                         // pivot = underside of the arm: cord reaches ≥ 1 cm into the arm
    bb(cordGeo).min.y - bb(capT).max.y,               // cord reaches the cap
    bb(capT).min.y - bb(bodyGeo).max.y,               // cap sits on the paper
  );

  const staticParts = [];
  const mtx = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), sc = new T.Vector3(), tp = new T.Vector3();
  const items = [];
  layout.lanterns.slice(0, MAX_LANTERNS).forEach((l, i) => {
    const g = new T.Group();
    g.position.set(l.x, l.y - 0.04, l.z);          // sunk 4 cm into the ground
    g.rotation.y = l.armDir;                         // local +z points along the arm (atan2(x, z) convention)
    g.updateMatrix();
    const H = l.postHeight + 0.04;
    const put = (geo, x, y, z, rx, sy, shade = 1) => {
      const gg = withColor(geo.clone().toNonIndexed(), shade);
      mtx.compose(tp.set(x, y, z), q.setFromEuler(e.set(rx, 0, 0)), sc.set(1, sy, 1));
      gg.applyMatrix4(mtx); gg.applyMatrix4(g.matrix);
      staticParts.push(gg);
    };
    put(postGeo, 0, 0, 0, 0, H);
    put(armGeo, 0, H - 0.07, 0, 0, 1, 0.5);           // darker than the post: the arm is the line the lantern hangs from
    put(braceGeo, 0, H - 0.2, 0.12, Math.PI / 4, 1, 0.5);
    const arm = new T.Object3D(); arm.position.set(0, H - 0.07, 0); g.add(arm);   // marker for the hook check
    const pivot = new T.Group(); pivot.position.set(0, H - 0.07 - 0.04, ARM_LEN); g.add(pivot);
    const red = i % 3 !== 1;
    const paperMat = paint.make({ color: red ? '#d9784f' : '#ead6aa', kind: 'lantern', vertexColors: true, glow: 0 });
    const body = new T.Mesh(hangGeo, paperMat); body.name = 'lantern-' + i; pivot.add(body);
    const centre = new T.Object3D(); centre.position.y = -CORD - LH / 2; pivot.add(centre);
    group.add(g);
    items.push({
      l, i, g, pivot, arm, body: centre, paperMat,
      lit: false, tLit: -1, phase: -1,
      ax: 0, az: 0, vx: 0, vz: 0,             // swing angles (rad) and rates
      seed: (i * 0.6180339) % 1,
      world: new T.Vector3(),                  // paper centre, world
    });
  });
  const posts = new T.Mesh(mergeGeometries(staticParts), wood); posts.name = 'lantern-posts';
  group.add(posts);

  // ---- flat painted halos: one mesh of 3 N camera-facing quads, centres from paint.uniforms.uLanterns ------------
  // Round 5: overlapping halos must not add up into pale blotches (max, not sum). Each lantern has one quad per ring
  // level; the mesh is ordered all inner discs, then all middle rings, then all outer rings, and every fragment writes
  // the stencil and only draws where no halo drew yet (post.js gives the scene target a stencil). Blending and stencil
  // follow primitive order within one draw, so each pixel gets exactly the strongest ring over it: one draw call.
  // Halos also keep a minimum screen size (top view) and leave a hole over the cat when it stands behind one.
  const pxScale = { value: 1 };
  const catV = { value: new T.Vector4(0, 0, 1e4, 0.5) };     // cat centre in view space, radius (m)
  const haloH = { value: 1080 };
  {
    const N = MAX_LANTERNS, Q = N * 3, corner = new Float32Array(Q * 6 * 2), idx = new Float32Array(Q * 6), lev = new Float32Array(Q * 6), pos = new Float32Array(Q * 6 * 3);
    const C = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (let L = 0; L < 3; L++) for (let i = 0; i < N; i++) for (let k = 0; k < 6; k++) {
      const v = (L * N + i) * 6 + k;
      corner[v * 2] = C[k][0]; corner[v * 2 + 1] = C[k][1]; idx[v] = i; lev[v] = L;
    }
    const hg = new T.BufferGeometry();
    hg.setAttribute('position', new T.BufferAttribute(pos, 3));
    hg.setAttribute('aCorner', new T.BufferAttribute(corner, 2));
    hg.setAttribute('aIdx', new T.BufferAttribute(idx, 1));
    hg.setAttribute('aLevel', new T.BufferAttribute(lev, 1));
    const hm = new T.ShaderMaterial({
      uniforms: { uL: paintU.uLanterns, uNight: paintU.uNight, uPx: pxScale, uCatV: catV, uH: haloH },
      vertexShader: /* glsl */`
        attribute vec2 aCorner; attribute float aIdx; attribute float aLevel;
        uniform vec4 uL[${MAX_LANTERNS}];
        uniform float uNight, uPx, uH;
        varying vec2 vC; varying float vAmt; varying float vSeed; varying float vLevel; varying vec3 vV;
        void main() {
          vec4 L = uL[int(aIdx + 0.5)];
          float amt = clamp(L.w, 0.0, 1.3);
          float outer = aLevel < 0.5 ? 0.42 : (aLevel < 1.5 ? 0.72 : 1.05);   // quad just covers its ring
          vC = aCorner * outer; vAmt = amt; vSeed = aIdx * 7.31; vLevel = aLevel;
          vec4 mv = viewMatrix * vec4(L.xyz, 1.0);
          // round 2 size (0.95 m) near the cat; never smaller than 4 % of the screen height (top view: still a glow)
          float R = max(0.95, 0.04 * uH * max(0.1, -mv.z) / max(uPx, 1.0)) * min(amt, 1.0) + 0.95 * max(amt - 1.0, 0.0);
          mv.xy += vC * R;
          mv.z -= 0.22;                                   // just behind the lantern, so the lit paper, cord and arm stay on top
          vV = mv.xyz;
          gl_Position = amt > 0.001 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vC; varying float vAmt; varying float vSeed; varying float vLevel; varying vec3 vV;
        uniform float uNight;
        uniform vec4 uCatV;
        float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
        float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
        float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          float r = length(vC);
          float ang = atan(vC.y, vC.x) * 3.0 + vSeed;
          // round 2 look (restored in round 4): three flat warm rings with dry-brush ragged edges, no gradient
          float e1 = 0.36 + (n1(ang * 1.7) - 0.5) * 0.06, e2 = 0.62 + (n1(ang * 2.3 + 5.0) - 0.5) * 0.08, e3 = 0.94 + (n1(ang * 3.1 + 9.0) - 0.5) * 0.1;
          float ring = r < e1 ? 0.0 : (r < e2 ? 1.0 : (r < e3 ? 2.0 : 3.0));
          if (abs(ring - vLevel) > 0.5) discard;        // this quad draws only its own ring
          vec3 c; float a;
          if (ring < 0.5) { c = vec3(0.95, 0.60, 0.22); a = 0.6; }
          else if (ring < 1.5) { c = vec3(0.86, 0.50, 0.17); a = 0.42; }
          else { c = vec3(0.72, 0.40, 0.16); a = 0.26; }
          // dry brush: streaks across the ring let the night colour through
          float streak = h2(floor(vec2(vC.x * 3.0 + vSeed, vC.y * 26.0)));
          a *= 0.8 + 0.2 * step(0.35, streak);
          a *= min(1.0, vAmt) * mix(0.75, 1.0, uNight);  // round 5: a lit lantern also glows visibly at dusk (was 0.35)
          // keep the cat readable: a ragged hole over it when it stands up to 3 m behind the halo
          float behind = step(uCatV.z, vV.z + 0.3) * step(vV.z - 3.0, uCatV.z);
          float dc = length(vV.xy - uCatV.xy) + (n1(ang * 2.0 + 3.0) - 0.5) * 0.06;
          a *= 1.0 - 0.85 * behind * (1.0 - smoothstep(uCatV.w * 0.85, uCatV.w, dc));
          gl_FragColor = vec4(c, a);
        }`,
      transparent: true, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: T.NotEqualStencilFunc,
      stencilFail: T.KeepStencilOp, stencilZFail: T.KeepStencilOp, stencilZPass: T.ReplaceStencilOp,
    });
    const halos = new T.Mesh(hg, hm); halos.frustumCulled = false; halos.renderOrder = 4; halos.name = 'lantern-halos';
    halos.userData.noShadow = true;
    scene.add(halos);
    group.userData.halos = halos;
  }

  // ---- sparks: one Points for all lanterns, stateless per ignition phase -------------------------
  const sparkPhase = { value: new Float32Array(MAX_LANTERNS).fill(-1) };
  const sparkPos = { value: Array.from({ length: MAX_LANTERNS }, () => new T.Vector3()) };
  const nS = MAX_LANTERNS * SPARKS;
  const sGeo = new T.BufferGeometry();
  const sIdx = new Float32Array(nS), sSeed = new Float32Array(nS * 3), sDummy = new Float32Array(nS * 3);
  const r = ctx.rng;
  for (let k = 0; k < nS; k++) { sIdx[k] = Math.floor(k / SPARKS); sSeed[k * 3] = r(); sSeed[k * 3 + 1] = r(); sSeed[k * 3 + 2] = r(); }
  sGeo.setAttribute('position', new T.BufferAttribute(sDummy, 3));
  sGeo.setAttribute('aIdx', new T.BufferAttribute(sIdx, 1));
  sGeo.setAttribute('aSeed', new T.BufferAttribute(sSeed, 3));
  const sMat = new T.ShaderMaterial({
    uniforms: { uPhase: sparkPhase, uPos: sparkPos, uPx: pxScale },
    vertexShader: /* glsl */`
      attribute float aIdx; attribute vec3 aSeed;
      uniform float uPhase[${MAX_LANTERNS}]; uniform vec3 uPos[${MAX_LANTERNS}]; uniform float uPx;
      varying float vA; varying float vTone;
      void main() {
        int i = int(aIdx + 0.5);
        float p = uPhase[i];
        float live = step(0.0, p) * step(p, 1.0);
        float q = clamp(p * (0.8 + 0.4 * aSeed.z), 0.0, 1.0);
        float ang = aSeed.x * 6.2831853, up = 0.6 + 1.1 * aSeed.y;
        vec3 dir = vec3(cos(ang) * 0.9, up, sin(ang) * 0.9);
        vec3 wp = uPos[i] + dir * 0.75 * (1.0 - pow(1.0 - q, 2.0)) - vec3(0.0, 1.3 * q * q, 0.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vA = live * (1.0 - smoothstep(0.55, 1.0, q)) * smoothstep(0.0, 0.04, q);
        vTone = aSeed.z;
        gl_PointSize = live * uPx * (0.05 + 0.04 * aSeed.y) * (1.0 - 0.5 * q) / max(0.1, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying float vA; varying float vTone;
      void main() {
        vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
        if (r > 1.0 || vA <= 0.001) discard;
        // painted fleck: warm pigment with a darker pooled rim (not additive light)
        vec3 c = mix(vec3(0.95, 0.52, 0.22), vec3(0.98, 0.74, 0.34), vTone);
        c *= 1.0 - 0.25 * smoothstep(0.55, 0.95, r);
        gl_FragColor = vec4(c, vA * (1.0 - smoothstep(0.8, 1.0, r)));
      }`,
    transparent: true, depthWrite: false,
  });
  const sparks = new T.Points(sGeo, sMat); sparks.frustumCulled = false; sparks.renderOrder = 5; sparks.name = 'lantern-sparks';
  scene.add(sparks);

  // ---- fireflies ---------------------------------------------------------------------------------
  const nF = Math.max(8, quality.fireflies | 0);
  const fGeo = new T.BufferGeometry();
  const fPos = new Float32Array(nF * 3), fSeed = new Float32Array(nF * 4);
  for (let k = 0; k < nF; k++) {
    let x = 0, z = 0;
    for (let t = 0; t < 40; t++) { x = (r() * 2 - 1) * 12; z = (r() * 2 - 1) * 12; if (layout.island.inside(x, z, 1.5)) break; }
    fPos[k * 3] = x; fPos[k * 3 + 1] = layout.terrain.height(x, z) + 0.5 + r() * 1.8; fPos[k * 3 + 2] = z;
    fSeed[k * 4] = r(); fSeed[k * 4 + 1] = r(); fSeed[k * 4 + 2] = r(); fSeed[k * 4 + 3] = r();
  }
  fGeo.setAttribute('position', new T.BufferAttribute(fPos, 3));
  fGeo.setAttribute('aSeed', new T.BufferAttribute(fSeed, 4));
  const ffAmount = { value: 0 }, ffPhase = { value: 0 };
  const fMat = new T.ShaderMaterial({
    uniforms: { uAmount: ffAmount, uP: ffPhase, uPx: pxScale },
    vertexShader: /* glsl */`
      attribute vec4 aSeed; uniform float uAmount, uP, uPx; varying float vA;
      const float TAU = 6.2831853;
      void main() {
        // integer frequencies over one loop: position and blink are periodic in uP (seamless loop)
        float k1 = 1.0 + floor(aSeed.x * 2.0), k2 = 1.0 + floor(aSeed.y * 3.0), kb = 2.0 + floor(aSeed.z * 3.0);
        vec3 off = vec3(sin(TAU * (k1 * uP + aSeed.y)) * 0.6, sin(TAU * (k2 * uP + aSeed.w)) * 0.25, cos(TAU * (k1 * uP + aSeed.z)) * 0.6);
        vec4 mv = viewMatrix * vec4(position + off, 1.0);
        gl_Position = projectionMatrix * mv;
        float blink = pow(0.5 + 0.5 * sin(TAU * (kb * uP + aSeed.x)), 3.0);
        vA = uAmount * (0.25 + 0.75 * blink);
        gl_PointSize = step(0.001, uAmount) * uPx * 0.2 / max(0.1, -mv.z);
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0 || vA <= 0.001) discard;
        // lifted pigment: a soft dot of bare warm paper (never brighter than the paper)
        gl_FragColor = vec4(vec3(1.0, 0.95, 0.66), vA * (1.0 - smoothstep(0.3, 1.0, r)));
      }`,
    transparent: true, depthWrite: false,
  });
  const fireflies = new T.Points(fGeo, fMat); fireflies.frustumCulled = false; fireflies.renderOrder = 6; fireflies.name = 'fireflies';
  scene.add(fireflies);
  const loopSec = ctx.reducedMotion ? 32 : 16;
  let ffOn = false, ffT = 0;

  const ignite = (it, t, burst = true) => {
    if (it.lit) return;
    it.lit = true; it.tLit = burst ? t : t - 10;
    if (burst) { const a = it.seed * 6.283; it.vx += Math.cos(a) * 1.6; it.vz += Math.sin(a) * 1.6; }
  };
  const byId = new Map(items.map((it) => [it.l.id, it]));
  let now = 0;
  const offLit = ctx.events.on('lantern:lit', (e) => { const it = byId.get(e.id); if (it) ignite(it, now, true); });
  const offAll = ctx.events.on('all:lit', () => { ffOn = true; });

  // test hook for look checks only (does not touch the game state): ?lanterns=lit lights every lantern visually,
  // ?lanterns=lit,ff also shows the fireflies
  const testLit = (ctx.params.get('lanterns') || '').split(',');
  const tmp = new T.Vector3();
  function update(dt, t) {
    now = t;
    if (testLit.includes('lit')) for (const it of items) if (!it.lit) ignite(it, t, true);
    if (testLit.includes('ff')) ffOn = true;
    // lit set may also be restored from a save without events
    for (const it of items) if (!it.lit && ctx.state.lit.has(it.l.id)) ignite(it, t, false);
    if (!ffOn && ctx.state.allLit) ffOn = true;
    const h = ctx.renderer.getDrawingBufferSize(tmp2);
    pxScale.value = h.y / (2 * Math.tan(ctx.camera.fov * Math.PI / 360));
    haloH.value = h.y;
    {
      const c = ctx.state.cat;
      tmp.set(c.x, (c.y || 0) + 0.3, c.z).applyMatrix4(ctx.camera.matrixWorldInverse);
      catV.value.set(tmp.x, tmp.y, tmp.z, 0.5);
    }
    const wind = ctx.reducedMotion ? 0 : 1;
    for (const it of items) {
      // swing: damped spring around the hook, a slow breeze, an impulse on ignition (bouncy cartoon, settles)
      const breeze = wind * 0.05 * Math.sin(t * 0.9 + it.seed * 9) * (0.6 + 0.4 * Math.sin(t * 0.23 + it.seed * 4));
      const k = 26, c = 2.2, sdt = Math.min(dt, 1 / 30);
      it.vx += (-k * it.ax - c * it.vx + breeze * 4) * sdt; it.ax += it.vx * sdt;
      it.vz += (-k * it.az - c * it.vz) * sdt; it.az += it.vz * sdt;
      it.pivot.rotation.set(it.ax * 0.35, 0, it.az * 0.35);
      // ignition timeline
      const p = it.lit ? (t - it.tLit) / IGNITE_SEC : -1;
      const pp = Math.max(0, Math.min(1, p));
      const glow = it.lit ? smooth(0, 0.3, pp) : 0;
      const bloom = it.lit ? smooth(0, 0.55, pp) * (1 + 0.3 * Math.exp(-(((pp - 0.45) / 0.18) ** 2))) : 0;
      it.paperMat.userData.uGlow.value = glow;
      it.body.getWorldPosition(it.world);
      const u = paintU.uLanterns.value[it.i];
      u.set(it.world.x, it.world.y, it.world.z, bloom);
      sparkPhase.value[it.i] = p >= 0 && p <= 1 ? p : -1;
      sparkPos.value[it.i].copy(it.world);
    }
    if (ffOn) { ffT += dt; ffAmount.value = Math.min(1, ffAmount.value + dt / 2.5); }
    ffPhase.value = (ffT / loopSec) % 1;
  }
  const tmp2 = new T.Vector2();

  function lantern(i) { return items[i]; }
  function check() {
    // hook within 0.1 m of the arm end, measured from the live matrices
    let unattached = 0;
    const armEnd = new T.Vector3(), hook = new T.Vector3();
    for (const it of items) {
      it.arm.updateWorldMatrix(true, false);
      armEnd.set(0, -0.03, ARM_LEN).applyMatrix4(it.arm.matrixWorld);
      it.pivot.updateWorldMatrix(true, false);
      hook.set(0, 0, 0).applyMatrix4(it.pivot.matrixWorld);
      if (hook.distanceTo(armEnd) > 0.1) unattached++;
      // the post stands on the ground
      const gy = layout.terrain.height(it.l.x, it.l.z);
      if (Math.abs(it.g.position.y + 0.04 - gy) > 0.05) unattached++;
    }
    tmp.set(0, 0, 0);
    return { unattached, geomGap: +geomGap.toFixed(3), count: items.length, litPaper: items.filter((it) => it.paperMat.userData.uGlow.value > 0.5).length, fireflies: ffAmount.value };
  }
  function dispose() { offLit(); offAll(); scene.remove(group, sparks, fireflies, group.userData.halos); }
  return { group, items, lantern, update, check, dispose, fireflies, sparks };
}

function smooth(a, b, x) { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
