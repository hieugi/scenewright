// Creekside Forge — the shed's props: plank door with peeling paint and strap hinges, oiled bench with cup rings and knife
// marks, anvil on its stump (polished face with sub-pixel scratches), hammers and tongs, quench bucket, knife rack, ring
// tray. Owner: B3 "Shed and wear" (SCENE-BRIEF.md §3b, §4). Positions from ctx.layout; every prop rests on its support.
// Wear (scenewright-materials): weathering.md §3 (paint bands of a width in metres, rust spreading from sources), §6 and
// recipe drying-ring-stains (cup rings), closeup.md §12 (scratches below a pixel keep their energy), families-hard.md
// §1 (metal), §4 (wood). Rust lives only on materials tagged ferrous (userData.rustMask); iron stain on the door wood is
// a stain colour, not a rust layer.
import { Builder, loftRoundRect, merge, patch, RUST_AFTER_MAP, RUST_AFTER_ROUGH, RUST_AFTER_METAL } from './shed/common.js';
import { getBaker, HARD_WOOD, STEEL, DOOR, BENCH_TOP } from './shed/bakes.js';

export async function create(ctx) {
  const { THREE, layout, scene } = ctx;
  const L = layout;
  const rng = ctx.rng('b3-props');
  const { scaleUV } = ctx.lib.pbrBake;
  const root = new THREE.Group(); root.name = 'shedprops';
  scene.add(root);
  const meshes = [];
  const mesh = (geo, mat, name, parent) => {
    const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = true;
    parent.add(m); meshes.push(m); return m;
  };

  // invisible box proxy flagged solid (walk mode, camera collision): one box per prop, like the shed wall proxies
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const solidProxy = (parent, name, x0, y0, z0, x1, y1, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), proxyMat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.name = name; m.userData.solid = true; m.userData.noWarmup = true; m.castShadow = m.receiveShadow = false;
    m.raycast = () => {};                     // never picked, never hides the real meshes from inspect
    parent.add(m);
    return m;
  };

  // ---- materials -------------------------------------------------------------------------------------------------------
  const baker = getBaker(ctx);
  baker.define('b3Hard', { surf: HARD_WOOD, tile: [0.5, 0.5], bump: 2, seed: 11, size: 512 });
  baker.define('b3Steel', { surf: STEEL, tile: [0.25, 0.25], bump: 1.5, seed: 13, size: 512 });
  baker.define('b3Door', { surf: DOOR, bump: 2.5, seed: 17, size: 1024, uniforms: { uSize: [L.door.w, L.door.h], uPlankW: L.door.w / 5 } });
  const benchLen = L.bench.len, benchDep = L.bench.depth;
  // cup rings in bench-top metres (x along the length from the left end, y across from the front edge)
  const cups = [[0.30, 0.37, 0.044, 1.3], [0.335, 0.33, 0.041, 4.1], [0.56, 0.43, 0.040, 2.2], [0.96, 0.46, 0.050, 5.7],
    [0.63, 0.15, 0.034, 3.3], [1.26, 0.45, 0.045, 0.6], [1.29, 0.41, 0.043, 6.4]];
  baker.define('b3BenchTop', { surf: BENCH_TOP(cups), bump: 2, seed: 19, size: 1024, uniforms: { uSize: [benchLen, benchDep], uPlankW: benchDep / 3 } });

  const hard = (name, color, tags = ['wood']) => {
    const m = baker.material('b3Hard', { physical: false, roughness: 1, metalness: 0, color });
    m.metalness = 0;
    return ctx.materials.register(name, m, tags);
  };
  const benchWood = hard('b3.benchWood', new THREE.Color(0.72, 0.6, 0.5), ['wood', 'oiled']);
  const handleWood = hard('b3.handleWood', new THREE.Color(0.95, 0.85, 0.7), ['wood']);
  const stumpWood = hard('b3.stumpWood', new THREE.Color(0.55, 0.46, 0.38), ['wood']);
  const bucketWood = hard('b3.bucketWood', new THREE.Color(0.5, 0.42, 0.34), ['wood']);
  const trayWood = hard('b3.trayWood', new THREE.Color(0.42, 0.3, 0.22), ['wood']);
  const rackWood = hard('b3.rackWood', new THREE.Color(0.7, 0.58, 0.46), ['wood']);

  /** ferrous material with rust spreading from the sources in `src` (GLSL body returning a distance in metres) */
  const rusty = (name, src, { spread = 0.015, rough = 0.006, extraMap = '', extraRough = '', extraDecl = '' } = {}) => {
    const m = baker.material('b3Steel', { physical: false, roughness: 1, metalness: 1 });
    const uniforms = { uSpread: { value: spread }, uRough: { value: rough } };
    patch(m, name, {
      uniforms,
      decl: `uniform float uSpread; uniform float uRough;\n${extraDecl}\nfloat b3src(vec3 lp) { ${src} }`,
      afterMap: RUST_AFTER_MAP + extraMap,
      afterRough: RUST_AFTER_ROUGH + extraRough,
      afterMetal: RUST_AFTER_METAL,
    });
    m.userData.rustMask = true;
    return ctx.materials.register(name, m, ['steel', 'iron', 'ferrous']);
  };

  // =====================================================================================================================
  // DOOR (left wall, closed, outer face towards -x; hinges on the front edge)
  // =====================================================================================================================
  const D = L.door;
  const door = new THREE.Group(); door.name = 'door';
  door.position.set(D.x, D.y, D.z); door.rotation.y = D.rot;
  root.add(door);
  {
    const zOut = 0.005, zIn = -0.025;            // local +z = world -x (outside)
    const shedWood = ctx.materials.get('b3.shedWood');
    // planks (sides and inner face; the painted outer face is one plane with the one-off door map)
    const Bp = new Builder();
    const pw = D.w / 5;
    for (let i = 0; i < 5; i++) {
      const x0 = -D.w / 2 + i * pw + 0.0015, x1 = x0 + pw - 0.003;
      Bp.box(x0, 0, zIn, x1, D.h, zOut - 0.001, { grain: [0, 1, 0], aux: [rng(), 0], off: [rng() * 5, rng() * 5] }, ['pz']);
    }
    // ledges and a Z brace on the inside
    for (const y of [0.25, 1.0, 1.65]) Bp.box(-D.w / 2 + 0.03, y - 0.05, zIn - 0.022, D.w / 2 - 0.03, y + 0.05, zIn, { grain: [1, 0, 0], aux: [rng(), 0] });
    for (const [ya, yb] of [[0.31, 0.94], [1.06, 1.59]]) {
      const xa = -D.w / 2 + 0.06, xb = D.w / 2 - 0.06, t = 0.045;
      Bp.hexa([[xa, ya, zIn - 0.022], [xa + 0.08, ya, zIn - 0.022], [xb, yb - t, zIn - 0.022], [xb - 0.08, yb, zIn - 0.022],
        [xa, ya, zIn - 0.001], [xa + 0.08, ya, zIn - 0.001], [xb, yb - t, zIn - 0.001], [xb - 0.08, yb, zIn - 0.001]], { grain: [1, 1, 0], aux: [rng(), 0] });
    }
    const pg = Bp.geometry(THREE);
    mesh(pg, shedWood || benchWood, 'doorPlanks', door);
    // painted face
    const faceMat = baker.material('b3Door', { physical: false, roughness: 1, metalness: 0 });
    faceMat.metalness = 0;
    ctx.materials.register('b3.doorPaint', faceMat, ['wood', 'painted']);
    const fg = new THREE.PlaneGeometry(D.w, D.h);
    fg.translate(0, D.h / 2, zOut);
    mesh(fg, faceMat, 'doorFace', door);

    // strap hinges, knuckles, pintle plates, nail heads (iron)
    const nails = [];
    for (let i = 0; i < 5; i++) for (const y of [0.25, 1.0, 1.65]) for (const dx of [-0.045, 0.045]) nails.push([-0.34 + i * pw + dx, y]);
    const strapY = [0.32, 1.58];
    const strapNails = [];
    for (const cy of strapY) for (const x of [-0.2, 0.02, 0.24, 0.38]) strapNails.push([x, cy]);
    const glslPts = (pts) => pts.map(([x, y]) => `d = min(d, length(lp.xy - vec2(${x.toFixed(4)}, ${y.toFixed(4)})) - 0.004);`).join('\n');
    const ironMat = rusty('b3.doorIron', `
      float d = 9.0;
      ${glslPts(strapNails)}
      ${glslPts(nails)}            // every nail head rusts (its runs on the paint are in the door bake)
      // strap edges and the tip collect water; the knuckle (hinge pin) is where it rusts first
      for (int j = 0; j < 2; j++) {
        float cy = j == 0 ? ${strapY[0].toFixed(3)} : ${strapY[1].toFixed(3)};
        float hw = mix(0.012, 0.024, clamp((lp.x + 0.25) / 0.675, 0.0, 1.0));
        if (abs(lp.y - cy) < 0.04 && lp.x > -0.27) d = min(d, (hw - abs(lp.y - cy)) * 1.6 + 0.003);
        d = min(d, abs(lp.x + 0.25) * 1.2 + 0.002);
      }
      d = min(d, max(0.0, ${(D.w / 2 - 0.01).toFixed(3)} - lp.x));
      return d;`, { spread: 0.011, rough: 0.005 });
    const Bi = new Builder();
    for (const cy of strapY) {
      const x0 = -0.25, x1 = D.w / 2 + 0.005, z0 = zOut + 0.0005, z1 = zOut + 0.0055;
      const hw0 = 0.012, hw1 = 0.024;
      Bi.hexa([[x0, cy - hw0, z0], [x1, cy - hw1, z0], [x1, cy + hw1, z0], [x0, cy + hw0, z0],
        [x0, cy - hw0, z1], [x1, cy - hw1, z1], [x1, cy + hw1, z1], [x0, cy + hw0, z1]], { grain: [1, 0, 0] });
      // pintle plate on the frame post beyond the door edge
      Bi.box(D.w / 2 + 0.02, cy - 0.03, zOut - 0.02, D.w / 2 + 0.085, cy + 0.03, zOut - 0.014, { grain: [0, 1, 0] });
    }
    const ig = Bi.geometry(THREE);
    const parts = [ig];
    for (const cy of strapY) {
      const k = new THREE.CylinderGeometry(0.011, 0.011, 0.075, 12); k.translate(D.w / 2 + 0.012, cy, zOut + 0.004); parts.push(k);
    }
    // nail heads: low domes
    for (const [x, y] of nails.concat(strapNails)) {
      const onStrap = strapNails.some((n) => n[0] === x && n[1] === y);
      const h = new THREE.SphereGeometry(0.0065, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
      h.scale(1, 0.45, 1); h.rotateX(Math.PI / 2); h.translate(x, y, zOut + (onStrap ? 0.0055 : 0.0005));
      parts.push(h);
    }
    for (const p of parts) if (!p.attributes.uv) p.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(p.attributes.position.count * 2), 2));
    const irong = merge(THREE, parts.map((p) => (p.attributes.aux ? (p.deleteAttribute('aux'), p) : p)));
    scaleUV(irong, 4);
    mesh(irong, ironMat, 'doorIron', door);
  }
  ctx.claim('door', door);

  // =====================================================================================================================
  // BENCH (against the right wall; local x = length, local z = depth, +z towards the wall)
  // =====================================================================================================================
  const Bn = L.bench;
  const bench = new THREE.Group(); bench.name = 'bench';
  bench.position.set(Bn.x, Bn.y, Bn.z); bench.rotation.y = Bn.rot;
  root.add(bench);
  {
    const H = Bn.topY - Bn.y, T = Bn.thick, hl = benchLen / 2, hd = benchDep / 2;
    const Bb = new Builder();
    const o = () => ({ aux: [rng(), 0], off: [rng() * 3, rng() * 3] });
    // top planks (top face is the one-off map plane)
    for (let i = 0; i < 3; i++) {
      const z0 = -hd + i * (benchDep / 3) + 0.001, z1 = z0 + benchDep / 3 - 0.002;
      Bb.box(-hl, H - T, z0, hl, H - 0.0005, z1, { grain: [1, 0, 0], ...o() }, ['py']);
    }
    // legs, aprons, stretchers, a low shelf
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (hl - 0.1), z = sz * (hd - 0.07);
      Bb.box(x - 0.04, 0, z - 0.04, x + 0.04, H - T, z + 0.04, { grain: [0, 1, 0], ...o() });
    }
    for (const sz of [-1, 1]) Bb.box(-hl + 0.06, H - T - 0.11, sz * (hd - 0.07) - 0.015, hl - 0.06, H - T, sz * (hd - 0.07) + 0.015, { grain: [1, 0, 0], ...o() });
    for (const sx of [-1, 1]) Bb.box(sx * (hl - 0.1) - 0.015, H - T - 0.11, -hd + 0.07, sx * (hl - 0.1) + 0.015, H - T, hd - 0.07, { grain: [0, 0, 1], ...o() });
    for (let i = 0; i < 3; i++) {
      const z0 = -hd + 0.03 + i * 0.18, z1 = z0 + 0.17;
      Bb.box(-hl + 0.06, 0.16, z0, hl - 0.06, 0.185, z1, { grain: [1, 0, 0], ...o() });
    }
    for (const sx of [-1, 1]) Bb.box(sx * (hl - 0.1) - 0.02, 0.12, -hd + 0.03, sx * (hl - 0.1) + 0.02, 0.16, hd - 0.03, { grain: [0, 0, 1], ...o() });
    const bg = Bb.geometry(THREE); scaleUV(bg, 2);
    mesh(bg, benchWood, 'benchFrame', bench);
    const topMat = baker.material('b3BenchTop', { physical: false, roughness: 1, metalness: 0 });
    topMat.metalness = 0;
    ctx.materials.register('b3.benchTop', topMat, ['wood', 'oiled']);
    // plane: uv.x along the length from the left end (-x), uv.y from the front edge (-z) to the wall (+z)
    const tg = new THREE.PlaneGeometry(benchLen, benchDep);
    tg.rotateX(-Math.PI / 2);                // plane normal +y; its uv.v now runs from +z (v=1)... flip below
    const uv = tg.attributes.uv, p = tg.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + hl) / benchLen, (p.getZ(i) + hd) / benchDep);
    tg.translate(0, H, 0);
    mesh(tg, topMat, 'benchTop', bench);
    solidProxy(bench, 'benchSolid', -hl, 0, -hd, hl, H - 0.005, hd);
  }
  ctx.claim('bench', bench);

  // =====================================================================================================================
  // ANVIL on a wooden stump
  // =====================================================================================================================
  const A = L.anvil;
  const anvil = new THREE.Group(); anvil.name = 'anvil';
  anvil.position.set(A.x, A.y, A.z); anvil.rotation.y = A.rot;
  root.add(anvil);
  const stumpH = A.faceY - A.y - 0.30;      // body is 0.30 m tall
  {
    const sg = new THREE.CylinderGeometry(0.2, 0.225, stumpH, 22, 1);
    sg.translate(0, stumpH / 2, 0); scaleUV(sg, 2.6, 1);
    const st = mesh(sg, stumpWood, 'anvilStump', anvil); st.userData.solid = true;
    // iron bands holding the anvil down: two staples are enough at this scale; keep the stump plain
    const body = new THREE.Group(); body.position.y = stumpH; anvil.add(body);
    const sh = -0.085;                       // centre the 0.62 m length (heel -0.225 .. horn tip 0.395)
    const lv = (y, x0, x1, hw, r) => ({ y, x0: x0 + sh, x1: x1 + sh, hw, r });
    const levels = [
      lv(0.0, -0.215, 0.175, 0.105, 0.02), lv(0.012, -0.212, 0.172, 0.103, 0.02), lv(0.035, -0.19, 0.15, 0.09, 0.018),
      lv(0.065, -0.14, 0.105, 0.064, 0.015), lv(0.1, -0.115, 0.085, 0.052, 0.012), lv(0.14, -0.135, 0.11, 0.056, 0.012),
      lv(0.17, -0.19, 0.17, 0.07, 0.01), lv(0.19, -0.222, 0.2, 0.079, 0.008), lv(0.2, -0.225, 0.205, 0.08, 0.006),
      lv(0.296, -0.225, 0.205, 0.08, 0.006), lv(0.3, -0.222, 0.202, 0.077, 0.005),
    ];
    const parts = loftRoundRect(THREE, levels, { seg: 4, caps: ['bottom'] });
    // horn: tapered round cone from the body to the tip
    const hb = 0.18 + sh, ht = 0.395 + sh, rb = 0.066, rt = 0.008;
    const horn = new THREE.CylinderGeometry(rt, rb, ht - hb, 24, 6);
    // bend the cone so its top line falls from the face to just below it
    const hp = horn.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const y = hp.getY(i), f = (y + (ht - hb) / 2) / (ht - hb);        // 0 base .. 1 tip
      hp.setY(i, y); hp.setX(i, hp.getX(i));
      hp.setZ(i, hp.getZ(i) * (1 - 0.15 * f));
    }
    horn.computeVertexNormals();
    horn.rotateZ(-Math.PI / 2);
    horn.translate((hb + ht) / 2, 0.3 - rb, 0);
    const hp2 = horn.attributes.position;
    for (let i = 0; i < hp2.count; i++) { const f = (hp2.getX(i) - hb) / (ht - hb); hp2.setY(i, hp2.getY(i) + 0.022 * f * f); }
    horn.computeVertexNormals();
    parts.push(horn);
    const bodyGeo = merge(THREE, parts); scaleUV(bodyGeo, 4);
    const bodyMat = rusty('b3.anvilBody', `
      // rust only where nothing rubs: the feet (standing in damp scale), under the horn, inside the waist
      float feet = lp.y - 0.004;
      float hornU = lp.x > ${(0.17 + sh).toFixed(3)} ? max(0.0, lp.y - (0.18 + 0.02 * (lp.x - ${(0.17 + sh).toFixed(3)}))) * 1.4 + 0.004 : 9.0;
      float waist = abs(lp.y - 0.1) * 2.2 + 0.03;
      float top = smoothstep(0.17, 0.26, lp.y) * 9.0;
      return min(min(feet, hornU), waist) + top;`, { spread: 0.035, rough: 0.012,
      extraMap: `
        float rub = smoothstep(0.255, 0.296, vLp.y);          // edges of the face polished by the work
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.5, 0.49), rub * 0.7);`,
      extraRough: `roughnessFactor = mix(roughnessFactor, 0.28, rub * (1.0 - rustC));`,
    });
    const bm = mesh(bodyGeo, bodyMat, 'anvilBody', body); bm.userData.solid = true;

    // face: polished steel with fine scratches in many directions, energy kept below a pixel (closeup.md §12)
    const faceLv = levels[levels.length - 1];
    const fparts = loftRoundRect(THREE, [faceLv, faceLv], { seg: 4, caps: ['top'] });
    const fg = fparts[1];
    const faceMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.56, 0.56, 0.57), metalness: 1, roughness: 0.18 });
    patch(faceMat, 'anvilFace', {
      decl: /* glsl */ `
        float scratchLayer(vec2 q, float cell, float wBase, float seed, float px) {
          vec2 c = floor(q / cell);
          float cov = 0.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 cc = c + vec2(float(i), float(j));
            for (int k = 0; k < 3; k++) {
              vec2 h = b3h22(cc * 1.37 + float(k) * 17.1 + seed);
              vec2 h2 = b3h22(cc * 2.71 - float(k) * 9.3 + seed * 1.7);
              vec2 ctr = (cc + h) * cell;
              float a = h2.x * 3.14159265;
              vec2 dir = vec2(cos(a), sin(a));
              float hl = cell * (0.35 + 0.9 * h2.y);
              vec2 d = q - ctr;
              float al = dot(d, dir), ac = dot(d, vec2(-dir.y, dir.x));
              float t = clamp(al / hl, -1.0, 1.0);
              float w = wBase * (0.4 + 1.2 * h.x) * (1.0 - t * t);
              float fp = max(w, 0.8 * px);
              float dd = length(vec2(max(abs(al) - hl, 0.0), ac));
              cov += exp(-(dd / fp) * (dd / fp)) * (w / fp) * (0.5 + 0.5 * h.y);
            }
          }
          return cov;
        }`,
      afterMap: /* glsl */ `
        vec2 q = vLp.xz;
        float px = max(length(fwidth(q)), 1e-6);
        float scr = scratchLayer(q, 0.006, 0.00006, 1.0, px) + 0.8 * scratchLayer(q + 0.31, 0.018, 0.00012, 7.0, px);
        scr = clamp(scr, 0.0, 1.0);
        // hammer dings and old pits (rounded, rougher), the hardy and pritchel holes near the heel
        vec2 cd = floor(q / 0.03); float ding = 0.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 cc = cd + vec2(float(i), float(j)); vec2 h = b3h22(cc + 41.0);
          if (h.x < 0.12) { float r = 0.002 + 0.004 * h.y; float dd = length(q - (cc + b3h22(cc + 9.0)) * 0.03); ding = max(ding, 1.0 - smoothstep(r * 0.6, r + px, dd)); }
        }
        float hx = ${(-0.185 + sh).toFixed(3)};
        float hardy = 1.0 - smoothstep(0.0125, 0.0125 + px, max(abs(q.x - hx), abs(q.y)));
        float pritchel = 1.0 - smoothstep(0.0065, 0.0065 + px, length(q - vec2(hx + 0.045, 0.0)));
        float edge = smoothstep(0.06, 0.077, abs(q.y)) + smoothstep(${(0.18 + sh).toFixed(3)}, ${(0.2 + sh).toFixed(3)}, q.x);
        float polish = 1.0 - smoothstep(0.02, 0.09, length((q - vec2(${(-0.03 + sh).toFixed(3)}, 0.0)) / vec2(1.8, 1.0)) * 0.6);
        diffuseColor.rgb *= 1.0 - 0.08 * scr - 0.1 * ding;
        float hole = max(hardy, pritchel);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), hole);`,
      afterRough: `roughnessFactor = 0.2 - 0.07 * polish + 0.08 * b3fbm(vLp * 25.0) + 0.45 * scr + 0.1 * ding + 0.15 * clamp(edge, 0.0, 1.0); roughnessFactor = mix(roughnessFactor, 0.9, hole);`,
      afterMetal: `metalnessFactor = mix(metalnessFactor, 0.0, hole);`,
    });
    ctx.materials.register('b3.anvilFace', faceMat, ['steel', 'ferrous', 'polished']);
    mesh(fg, faceMat, 'anvilFace', body);
  }
  ctx.claim('anvil', anvil);

  // =====================================================================================================================
  // TOOLS: hammers (head on its cheek, handle along local +x) and tongs (flat, centred)
  // =====================================================================================================================
  const hammerHead = (() => {
    const lv = (y, hx, hw, r) => ({ y, x0: -hx, x1: hx, hw, r });
    const parts = loftRoundRect(THREE, [lv(-0.05, 0.0155, 0.0155, 0.005), lv(-0.046, 0.0168, 0.0168, 0.006), lv(-0.038, 0.0162, 0.0162, 0.005),
      lv(-0.015, 0.0148, 0.0152, 0.004), lv(0.012, 0.016, 0.016, 0.004), lv(0.03, 0.011, 0.0158, 0.004), lv(0.045, 0.004, 0.0152, 0.003), lv(0.05, 0.0022, 0.0148, 0.002)],
    { seg: 3, caps: ['bottom', 'top'] });
    const g = merge(THREE, parts);
    g.rotateX(Math.PI / 2);                 // loft y (face → peen) becomes tool z; lying on its cheek
    g.translate(0, 0.0168, 0);
    scaleUV(g, 4);
    return g;
  })();
  const hammerHandle = (() => {
    const lv = (y, a, b) => ({ y, x0: -a, x1: a, hw: b, r: Math.min(a, b) });
    const parts = loftRoundRect(THREE, [lv(-0.028, 0.0125, 0.0095), lv(0.02, 0.0128, 0.0098), lv(0.12, 0.0135, 0.0105), lv(0.22, 0.0158, 0.0118), lv(0.262, 0.0165, 0.012), lv(0.27, 0.014, 0.0105)],
    { seg: 4, caps: ['bottom', 'top'] });
    const g = merge(THREE, parts);
    g.rotateZ(-Math.PI / 2);                // loft y → tool x; loft x (0.0165 at the grip) → tool y
    g.translate(0, 0.0168, 0);
    scaleUV(g, 2);
    return g;
  })();
  const hammerMat = rusty('b3.hammerSteel', `
    // the eye (where the handle and its wedge sit) holds water; the striking face is kept bright by use
    float eye = max(length(vec2(lp.y - 0.0168, lp.z)) - 0.0105, 0.0) + max(0.0, 0.0162 - abs(lp.x)) * 0.8;
    float face = (1.0 - smoothstep(-0.05, -0.047, lp.z)) * 9.0;
    float edges = (0.0168 - max(abs(lp.x), abs(lp.y - 0.0168))) * 2.5 + 0.004;
    return min(eye, edges) + face;`, { spread: 0.007, rough: 0.0035,
    extraMap: `float bright = 1.0 - smoothstep(-0.0495, -0.046, vLp.z); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55), bright * (1.0 - rustC));`,
    extraRough: `roughnessFactor = mix(roughnessFactor, 0.3, bright * (1.0 - rustC));` });
  const tongsMat = rusty('b3.tongsSteel', `
    // rust spreads from the rivet joint and from between the closed jaws
    float riv = length(lp.xz - vec2(-0.135, 0.0)) - 0.007;
    float jaw = lp.x < -0.135 ? abs(lp.z) * 1.5 + 0.004 : 9.0;
    float tips = length(vec2(max(lp.x - 0.21, 0.0), 0.0)) + (lp.x > 0.2 ? 0.006 : 9.0);
    return min(min(riv, jaw), tips);`, { spread: 0.02, rough: 0.006 });

  const tongsGeo = (() => {
    const parts = [];
    const Bt = new Builder();
    const rv = -0.135;
    Bt.box(-0.225, 0, 0.0, rv + 0.01, 0.0105, 0.011, { grain: [1, 0, 0] });
    Bt.box(-0.225, 0, -0.011, rv + 0.01, 0.0105, 0.0, { grain: [1, 0, 0] });
    const bg = Bt.geometry(THREE); bg.deleteAttribute('aux'); parts.push(bg);
    const boss = new THREE.CylinderGeometry(0.019, 0.019, 0.011, 18); boss.translate(rv, 0.0055, 0); parts.push(boss);
    const head = new THREE.SphereGeometry(0.0075, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2); head.scale(1, 0.5, 1); head.translate(rv, 0.011, 0); parts.push(head);
    for (const s of [1, -1]) {
      const pts = [[rv + 0.01, s * 0.006], [rv + 0.06, s * 0.012], [0.05, s * 0.02], [0.15, s * 0.024], [0.215, s * 0.025]].map(([x, z]) => new THREE.Vector3(x, 0.0055, z));
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0055, 7, false);
      parts.push(tube);
      const cap = new THREE.SphereGeometry(0.0055, 7, 5); cap.translate(pts[4].x, 0.0055, pts[4].z); parts.push(cap);
    }
    const g = merge(THREE, parts); scaleUV(g, 4);
    return g;
  })();

  for (const t of L.tools) {
    const g = new THREE.Group(); g.name = t.id;
    g.position.set(t.x, t.y, t.z); g.rotation.y = t.rot;
    if (t.kind === 'hammer') {
      mesh(hammerHead, hammerMat, `${t.id}Head`, g);
      mesh(hammerHandle, handleWood, `${t.id}Handle`, g);
    } else {
      mesh(tongsGeo, tongsMat, `${t.id}Steel`, g);
    }
    root.add(g);
    ctx.claim(t.id, g);
  }

  // =====================================================================================================================
  // QUENCH BUCKET: staves, two iron hoops, water
  // =====================================================================================================================
  const Q = L.quenchBucket;
  const bucket = new THREE.Group(); bucket.name = 'quenchBucket';
  bucket.position.set(Q.x, Q.y, Q.z);
  root.add(bucket);
  {
    const H = Q.h, n = 18, rB = Q.r - 0.022, rT = Q.r - 0.01, th = 0.014;
    const rAt = (y) => rB + (rT - rB) * (y / H);
    const Bs = new Builder();
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + 0.002, a1 = ((i + 1) / n) * Math.PI * 2 - 0.002;
      const P = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r];
      // corners: 0 (a0 inner bottom) ... ordered so that +x ~ a1, +y up, +z outward
      Bs.hexa([P(a0, rAt(0) - th, 0), P(a1, rAt(0) - th, 0), P(a1, rAt(H) - th, H), P(a0, rAt(H) - th, H),
        P(a0, rAt(0), 0), P(a1, rAt(0), 0), P(a1, rAt(H), H), P(a0, rAt(H), H)], { grain: [0, 1, 0], aux: [rng(), 0], off: [rng() * 3, rng() * 3], flip: true });
    }
    const sg = Bs.geometry(THREE); sg.deleteAttribute('aux'); scaleUV(sg, 2);
    const bottom = new THREE.CylinderGeometry(rAt(0.03) - th + 0.001, rAt(0.01) - th + 0.001, 0.025, n);
    bottom.translate(0, 0.0225, 0); scaleUV(bottom, 0.6);
    mesh(merge(THREE, [sg, bottom]), bucketWood, 'bucketStaves', bucket);
    // hoops (lathe of a flat band)
    const hoopY = [[0.03, 0.062], [0.285, 0.317]];
    const hoopParts = hoopY.map(([y0, y1]) => {
      const ri0 = rAt(y0) + 0.0003, ri1 = rAt(y1) + 0.0003, t = 0.0035;
      const prof = [new THREE.Vector2(ri0, y0), new THREE.Vector2(ri0 + t, y0), new THREE.Vector2(ri1 + t, y1), new THREE.Vector2(ri1, y1), new THREE.Vector2(ri0, y0)];
      return new THREE.LatheGeometry(prof, 48);
    });
    const hg = merge(THREE, hoopParts); scaleUV(hg, 2, 0.3);
    const hoopMat = rusty('b3.bucketHoop', `
      float d = 9.0;
      ${hoopY.map(([y0, y1]) => `d = min(d, min(abs(lp.y - ${y0.toFixed(3)}), abs(lp.y - ${y1.toFixed(3)})) * 1.3);`).join('\n      ')}
      d = min(d, length(vec2(atan(lp.z, lp.x) - 0.4, 0.0)) * 0.16 - 0.002);    // the riveted joint of each hoop
      return d + 0.001;`, { spread: 0.006, rough: 0.003 });
    mesh(hg, hoopMat, 'bucketHoops', bucket);
    // water: dark, still, a skin of scale in patches
    const water = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.018, 0.022, 0.022), roughness: 0.05, metalness: 0 });
    patch(water, 'quenchWater', {
      afterMap: `float skin = smoothstep(0.55, 0.75, b3fbm(vLp * 60.0)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.048, 0.045), skin);`,
      afterRough: `roughnessFactor = mix(roughnessFactor, 0.45, skin);`,
    });
    ctx.materials.register('b3.quenchWater', water, ['water']);
    const wg = new THREE.CircleGeometry(rAt(H - 0.07) - th + 0.001, 36); wg.rotateX(-Math.PI / 2); wg.translate(0, H - 0.07, 0);
    const wm = mesh(wg, water, 'quenchWater', bucket); wm.castShadow = false;
    solidProxy(bucket, 'quenchBucketSolid', -rT, 0, -rT, rT, H, rT);
  }
  ctx.claim('quenchBucket', bucket);

  // =====================================================================================================================
  // RACK (knife rail on the right wall) and TRAY (for the ring, on the bench)
  // =====================================================================================================================
  const R = L.rack;
  const rack = new THREE.Group(); rack.name = 'rack';
  rack.position.set(R.x, R.y, R.z); rack.rotation.y = R.rot;
  root.add(rack);
  {
    const Br = new Builder();
    Br.box(-R.w / 2, -R.h, -R.d / 2, R.w / 2, 0, R.d / 2, { grain: [1, 0, 0] });
    const g = Br.geometry(THREE); g.deleteAttribute('aux'); scaleUV(g, 2);
    mesh(g, rackWood, 'rackRail', rack);
    // two square-headed screws into the wall
    const sp = [];
    for (const x of [-R.w / 2 + 0.04, R.w / 2 - 0.04]) { const s = new THREE.CylinderGeometry(0.005, 0.005, 0.002, 8); s.rotateX(Math.PI / 2); s.translate(x, -R.h / 2, -R.d / 2 - 0.001); sp.push(s); }
    mesh(merge(THREE, sp), ctx.materials.get('b3.doorIron'), 'rackScrews', rack);
  }
  ctx.claim('rack', rack);

  const Tr = L.tray;
  const tray = new THREE.Group(); tray.name = 'tray';
  tray.position.set(Tr.x, Tr.y, Tr.z); tray.rotation.y = Tr.rot;
  root.add(tray);
  {
    const Bt = new Builder(), w = Tr.w / 2, d = Tr.d / 2, h = Tr.h, t = 0.006, f = Tr.floorT;
    Bt.box(-w, 0, -d, w, f, d, { grain: [1, 0, 0] });
    Bt.box(-w, f, -d, w, h, -d + t, { grain: [1, 0, 0] });
    Bt.box(-w, f, d - t, w, h, d, { grain: [1, 0, 0] });
    Bt.box(-w, f, -d + t, -w + t, h, d - t, { grain: [0, 0, 1] });
    Bt.box(w - t, f, -d + t, w, h, d - t, { grain: [0, 0, 1] });
    const g = Bt.geometry(THREE); g.deleteAttribute('aux'); scaleUV(g, 2);
    mesh(g, trayWood, 'trayWood', tray);
  }
  ctx.claim('tray', tray);

  // ---- debug lights for builder captures only (?b3light=1), never in the delivered page -----------------------------
  if (ctx.flag('b3light')) {
    const hemi = new THREE.HemisphereLight(0xbfd0e0, 0x3a3020, 1.2); hemi.userData.source = 'b3debug';
    const sun = new THREE.DirectionalLight(0xfff2e0, 2.2); sun.position.set(-6, 9, 8); sun.userData.source = 'b3debug';
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 30 });
    sun.shadow.bias = -0.0005;
    scene.add(hemi, sun);
    if (!scene.environment) {
      const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
      const pm = new THREE.PMREMGenerator(ctx.renderer);
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environmentIntensity = 0.35;
    }
    if (!scene.background) scene.background = new THREE.Color(0x5d6b7a);
  }

  const bakeStats = await baker.bake({ previewFirst: false });

  // ---- checks ------------------------------------------------------------------------------------------------------------
  const box = new THREE.Box3();
  const bottomOf = (o) => { o.updateWorldMatrix(true, true); box.makeEmpty().expandByObject(o, true); return box.min.y; };
  return {
    update() {},
    check() {
      const rest = {};
      for (const [id, o, y] of [['anvil', anvil, A.y], ['bench', bench, Bn.y], ['quenchBucket', bucket, Q.y], ['tray', tray, Tr.y],
        ...L.tools.map((t) => [t.id, root.getObjectByName(t.id), t.y])]) rest[id] = +(bottomOf(o) - y).toFixed(4);
      const ferrousOnly = ctx.materials.list().filter((m) => m.name.startsWith('b3.') && m.material.userData.rustMask && !m.tags.includes('ferrous')).length;
      return {
        invariants: [
          { name: 'b3RestGapMax', ok: Object.values(rest).every((g) => Math.abs(g) <= 0.01), value: Math.max(...Object.values(rest).map(Math.abs)) },
          { name: 'b3RustOnNonFerrous', ok: ferrousOnly === 0, value: ferrousOnly },
        ],
        info: { restGap: rest, bake: bakeStats, meshes: meshes.length },
      };
    },
    dispose() { root.removeFromParent(); },
  };
}
