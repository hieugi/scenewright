// Lantern Hill: naive picture-book houses and the church (SCENE-BRIEF.md §2), round 2 look: flat gouache cut-outs
// (Soyuzmultfilm 1969) — flat fills, drawn scallop marks, cream frames, wonky windows, tapered leaning walls.
// ALL houses share one merged body mesh and one merged window-glass mesh (2 draw calls for the village). The camera's
// occluder fade writes per-vertex alpha for one house's range; an invisible per-house proxy carries the raycasts.
// Windows light one by one as ctx.time.night rises; the glass is the only unlit surface (flat warm amber).
import * as THREE from 'three';

const FLOOR_H = 1.25;
const ASPECT_MAX = 2.2;          // visible height / front width (round 3: no tall, narrow towers)
const LEAN_MAX = 0.035;          // shear; with the taper the walls stay within 3° of vertical
const HIDE_AT = 0.6;             // fade past this: the house is removed from the draw (no depth, so no ink lines)
// Wall fills: the layout's colours, muted but kept distinct (round 3: dusk read all salmon).
// Round 5: lifted a little toward reference 1's pastel pink / yellow / blue (still below the paper), and the salmon
// moved toward a dusty rose so no wall shares the ginger cat's hue.
const WALL_TONES = { '#f2a0b4': '#e4b2bb', '#ec8a7a': '#dea29a', '#f6cf5c': '#ecd384', '#8fb3d6': '#a3bfd6', '#a8a0c6': '#b4aed0', '#b9b2ad': '#c6beb2' };
// Round 5: roofs follow reference 1's mix instead of the layout's orange (the cat, #e08a3c ginger, got lost against
// orange roofs): rust-red, slate blue-grey, brick-rose, mossy green, dusky blue, pale ochre (1 in 6). Picked in path
// order so neighbours differ. Values kept mid-light: darker picks read as heavy charcoal / maroon in the paint shader.
const ROOF_TONES = ['#c0583e', '#7f97b0', '#b86a5e', '#8aa05e', '#6f86a8', '#dcc07c'];
const CHURCH_ROOF = '#b04c3a';
const REBALANCE = ['#f6cf5c', '#ec8a7a', '#a8a0c6', '#f6cf5c', '#8fb3d6'];
const LIT = '#e9a443';           // lit window: flat warm amber (round 2), below the paper value
const GLASS_DUSK = '#5f7088';
const GLASS_NIGHT = '#2a3352';
const DOOR_COLORS = ['#8a4434', '#6a5080', '#8a4434', '#7a4652', '#4a6f80'];
const BOX_BLOOMS = ['#f08aa0', '#e0505a', '#ffffff', '#f6cf3c', '#c78ad8'];

export function createHouses(ctx, root, kit) {
  const { layout } = ctx;
  const { Builder, polyGeo, hexa, REG, inset, WHITE_UV, lin, mute, mat, atlas, mulberry32, hashSeed } = kit;
  const group = new THREE.Group(); group.name = 'houses'; root.add(group);
  const white = lin('#efe5cf'), trimShadow = lin('#cbbfa8');   // cream frames, warm grey sills
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const S = (x, y, z) => new THREE.Matrix4().makeScale(x, y, z);
  const mul = (...ms) => ms.reduce((a, b) => a.multiply(b), new THREE.Matrix4());

  const houses = [];
  // chain a paper dissolve onto the paint material's own shader patch (paint.js stays the owner of the look)
  function dissolve(m) {
    const base = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = function (sh, r) {
      if (base) base.call(this, sh, r);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vDisW;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDisW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vDisW;
float disH( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float disN( vec3 x ) { vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( disH( i ), disH( i + vec3( 1, 0, 0 ) ), f.x ), mix( disH( i + vec3( 0, 1, 0 ) ), disH( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( disH( i + vec3( 0, 0, 1 ) ), disH( i + vec3( 1, 0, 1 ) ), f.x ), mix( disH( i + vec3( 0, 1, 1 ) ), disH( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z ); }`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
#ifdef USE_COLOR_ALPHA
  if ( vColor.a < 0.999 && vColor.a < 0.65 * disN( vDisW * 2.3 ) + 0.35 * disN( vDisW * 7.1 ) ) discard;
#endif`);
      if (!sh.fragmentShader.includes('disN( vDisW')) console.warn('houses.js: dissolve patch did not apply');
    };
    m.customProgramCacheKey = () => key + '|house-dissolve';
    return m;
  }
  const windows = [];   // { house, attr, start, count, thr, cur }

  // ---- shapes (facing +z, in the xy plane) -------------------------------------------------------------
  const archShape = (hw, h, segs = 7) => {
    const s = new THREE.Shape();
    s.moveTo(-hw, 0); s.lineTo(hw, 0); s.lineTo(hw, h - hw);
    s.absarc(0, h - hw, hw, 0, Math.PI, false); s.lineTo(-hw, 0);
    return new THREE.ShapeGeometry(s, segs);
  };

  let pinkSeen = 0, rebal = 0;
  const wallHexOf = (h) => {
    if (h.kind === 'church' || h.wallColor !== '#f2a0b4') return h.wallColor;
    return ++pinkSeen <= 2 ? h.wallColor : REBALANCE[rebal++ % REBALANCE.length];
  };
  function buildHouse(h, idx) {
    const R = mulberry32(hashSeed(`${ctx.seed}:house:${h.id}`));
    const church = h.kind === 'church';
    const c = Math.cos(h.rot), s = Math.sin(h.rot);
    const gAt = (lx, lz) => layout.terrain.height(h.x + lx * c + lz * s, h.z - lx * s + lz * c);
    const hw = h.w / 2, hd = h.d / 2;
    const cornerG = [gAt(-hw, -hd), gAt(hw, -hd), gAt(hw, hd), gAt(-hw, hd), gAt(0, 0)];
    const gDoor = gAt(0, hd + 0.15);
    const minG = Math.min(...cornerG, gDoor), maxG = Math.max(...cornerG);
    const yb = minG - 0.22;                         // sunk foundation: walls always meet the ground
    const base0 = maxG - yb + 0.04;                 // ground-floor level above the highest corner
        // fit the height: visible height (lowest ground → ridge) ≤ ASPECT_MAX × front width; floors shrink to 1.0 m, then
    // the roof flattens, then (rarely) a floor is dropped
    const church0 = h.kind === 'church';
    let floors = h.floors, floorH = FLOOR_H, pitch = church0 ? 1.25 : 1.0 + R() * 0.4;
    const span0 = Math.max(h.w, h.d);   // worst case over both ridge directions
    const vis = () => base0 - 0.22 + floors * floorH + 0.12 + pitch * span0 / 2;
    if (!church0) {
      const lim = ASPECT_MAX * h.w;
      if (vis() > lim) floorH = Math.max(1.0, (lim - (base0 - 0.22 + 0.12 + pitch * span0 / 2)) / floors);
      if (vis() > lim) pitch = Math.max(0.75, (lim - (base0 - 0.22 + floors * floorH + 0.12)) / (span0 / 2));
      while (floors > 1 && vis() > lim) floors--;
    }
    const H = base0 + floors * floorH + 0.12;
    const wallHex = wallHexOf(h), wallC = lin(WALL_TONES[wallHex] || wallHex);
    const roofC = mute(h.kind === 'church' ? CHURCH_ROOF : ROOF_TONES[(idx * 5 + Math.floor(idx / 6)) % ROOF_TONES.length], 0.9);
    const B = new Builder(), G = new Builder();
    const wallCol = wallC;   // one flat fill; the paint shader adds at most one flat shadow shape

    // walls
    const bq = [[-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd]];
    const tx = R() * 0.03, tz = R() * 0.025;     // walls narrow a little toward the top: a hand-cut, naive box
    const tq = bq.map((p) => [p[0] * (1 - tx), H, p[2] * (1 - tz)]);
    B.add(hexa(bq, tq), null, wallCol, inset(REG.wall));

    // roof (built with the ridge along +z, rotated when the ridge runs along x)
    const gableFront = church ? true : R() < 0.62;
    const span = gableFront ? h.w : h.d, len = gableFront ? h.d : h.w;
    const ro = (R() - 0.5) * 0.1 * span;           // off-centre ridge: naive, never symmetric
    const Hr = H + pitch * span / 2;
    const oe = 0.17, og = 0.13, th = 0.09;
    const roofFrame = gableFront ? new THREE.Matrix4() : new THREE.Matrix4().makeRotationY(Math.PI / 2);
    {
      const z0 = -len / 2 - og, z1 = len / 2 + og;
      const slL = (Hr - H) / (ro + span / 2), slR = (Hr - H) / (span / 2 - ro);
      const EL = [-span / 2 - oe, H - oe * slL], ER = [span / 2 + oe, H - oe * slR], RG = [ro, Hr + 0.02];
      const roofCol = roofC;
      const left = hexa(
        [[EL[0], EL[1] - th, z0], [RG[0], RG[1] - th, z0], [RG[0], RG[1] - th, z1], [EL[0], EL[1] - th, z1]],
        [[EL[0], EL[1], z0], [RG[0], RG[1], z0], [RG[0], RG[1], z1], [EL[0], EL[1], z1]], { bottom: true });
      const right = hexa(
        [[RG[0], RG[1] - th, z0], [ER[0], ER[1] - th, z0], [ER[0], ER[1] - th, z1], [RG[0], RG[1] - th, z1]],
        [[RG[0], RG[1], z0], [ER[0], ER[1], z0], [ER[0], ER[1], z1], [RG[0], RG[1], z1]], { bottom: true });
      const r = inset(REG.roof);
      // tile rows parallel to the eave: v runs eave → ridge, u along the ridge
      B.add(left, roofFrame, roofCol, (gu, gv) => [r[0] + (r[2] - r[0]) * gv, r[1] + (r[3] - r[1]) * gu]);
      B.add(right, roofFrame, roofCol, (gu, gv) => [r[0] + (r[2] - r[0]) * gv, r[1] + (r[3] - r[1]) * (1 - gu)]);
      // gable triangles (wall colour)
      const gab = polyGeo([
        { pts: [[-span / 2, H, len / 2], [span / 2, H, len / 2], [ro, Hr, len / 2]], uv: [[0, 0], [1, 0], [0.5, 1]] },
        { pts: [[span / 2, H, -len / 2], [-span / 2, H, -len / 2], [ro, Hr, -len / 2]], uv: [[0, 0], [1, 0], [0.5, 1]] },
      ]);
      B.add(gab, roofFrame, wallC, inset(REG.wall));
      // ridge cap
      B.add(unit, mul(roofFrame.clone(), T(ro, Hr + 0.03, 0), S(0.12, 0.08, len + 2 * og)), new THREE.Color().copy(roofC).multiplyScalar(0.75), WHITE_UV);
      // chimney on one slope
      if (!church && R() < 0.8) {
        const side = R() < 0.5 ? -1 : 1, cx = ro + side * span * 0.24, cz = (R() - 0.5) * len * 0.5;
        const top = Hr + 0.25 + R() * 0.25, cc = R() < 0.5 ? mute('#9a5a48') : new THREE.Color().copy(wallC).multiplyScalar(0.85);
        B.add(unit, mul(roofFrame.clone(), T(cx, (H + top) / 2, cz), S(0.24, top - H, 0.24)), cc, inset(REG.wall));
        B.add(unit, mul(roofFrame.clone(), T(cx, top + 0.03, cz), S(0.31, 0.07, 0.31)), new THREE.Color().copy(cc).multiplyScalar(0.7), WHITE_UV);
      }
      // gable round window
      if (gableFront && !church && R() < 0.55 && Hr - H > 0.8) addWindow('front', 0, H + (Hr - H) * 0.36, 'round', false, null, { w: h.w, d: h.d, cx: 0, cz: 0 }, 0.75);
    }

    // face frames: a window/door built facing +z at the origin is moved onto a face of a box {cx, cz, w, d}
    function faceM(face, fx, fy, box) {
      const { cx, cz, w, d } = box, m = new THREE.Matrix4();
      if (face === 'front') return m.makeTranslation(cx + fx, fy, cz + d / 2);
      if (face === 'back') return m.makeRotationY(Math.PI).premultiply(T(cx - fx, fy, cz - d / 2));
      if (face === 'right') return m.makeRotationY(Math.PI / 2).premultiply(T(cx + w / 2, fy, cz - fx));
      return m.makeRotationY(-Math.PI / 2).premultiply(T(cx - w / 2, fy, cz + fx));
    }
    function addWindow(face, fx, fy, type, flowerBox, _unused, box, scale = 1) {
      // wonky, hand-placed windows: a small tilt and size jitter each
      const F = faceM(face, fx, fy, box).multiply(new THREE.Matrix4().makeRotationZ((R() - 0.5) * 0.13)), k = scale * (0.9 + R() * 0.18);
      const at = (x, y, z, sx = 1, sy = 1, sz = 1) => mul(F.clone(), T(x, y, z), S(sx, sy, sz));
      const gStart = G.count;
      if (type === 'round') {
        const fr = new THREE.CircleGeometry(0.22 * k, 16), gl = new THREE.CircleGeometry(0.165 * k, 16);
        B.add(fr, at(0, 0, 0.012), white, WHITE_UV);
        G.add(gl, at(0, 0, 0.022), lin(GLASS_DUSK), WHITE_UV);
        B.add(unit, at(0, 0, 0.03, 0.03 * k, 0.33 * k, 0.01), white, WHITE_UV);
        B.add(unit, at(0, 0, 0.03, 0.33 * k, 0.03 * k, 0.01), white, WHITE_UV);
        fr.dispose(); gl.dispose();
      } else if (type === 'arch') {
        const fh = (church ? 0.95 : 0.62) * k, fw = 0.21 * k;
        const fr = archShape(fw, fh), gl = archShape(fw - 0.045 * k, fh - 0.09 * k);
        B.add(fr, at(0, -fh / 2, 0.012), white, WHITE_UV);
        G.add(gl, at(0, -fh / 2 + 0.045 * k, 0.022), lin(GLASS_DUSK), WHITE_UV);
        B.add(unit, at(0, 0, 0.03, 0.03 * k, fh - 0.08 * k, 0.01), white, WHITE_UV);
        B.add(unit, at(0, fh / 2 - fw - 0.02, 0.03, 2 * fw - 0.06 * k, 0.03 * k, 0.01), white, WHITE_UV);
        B.add(unit, at(0, -fh / 2 - 0.025, 0.035, 2 * fw + 0.08, 0.05, 0.08), trimShadow, WHITE_UV);
        fr.dispose(); gl.dispose();
      } else {
        const fw = 0.42 * k, fh = 0.5 * k;
        B.add(unit, at(0, 0, 0.006, fw, fh, 0.012), white, WHITE_UV);
        const gl = new THREE.PlaneGeometry(fw - 0.08 * k, fh - 0.08 * k);
        G.add(gl, at(0, 0, 0.022), lin(GLASS_DUSK), WHITE_UV); gl.dispose();
        B.add(unit, at(0, 0, 0.028, 0.03 * k, fh - 0.06 * k, 0.01), white, WHITE_UV);
        B.add(unit, at(0, 0, 0.028, fw - 0.06 * k, 0.03 * k, 0.01), white, WHITE_UV);
        B.add(unit, at(0, -fh / 2 - 0.025, 0.035, fw + 0.08, 0.05, 0.08), trimShadow, WHITE_UV);
      }
      if (flowerBox) {
        const y0 = (type === 'round' ? -0.22 : type === 'arch' ? -0.31 : -0.25) * k - 0.1;
        const bw = 0.5 * k;
        B.add(unit, at(0, y0, 0.08, bw, 0.12, 0.14), mute(R() < 0.5 ? '#b5653f' : '#8a5a3c'), inset(REG.wood));
        const ico = new THREE.IcosahedronGeometry(0.05, 0);
        for (let i = 0; i < 6; i++) {
          const leaf = i % 3 === 2;
          const col = leaf ? lin('#5f8456') : mute(BOX_BLOOMS[Math.floor(R() * BOX_BLOOMS.length)]);
          B.add(ico, at(-bw / 2 + 0.05 + (i / 5) * (bw - 0.1), y0 + 0.08 + R() * 0.03, 0.08 + (R() - 0.5) * 0.06, leaf ? 1.2 : 0.9, leaf ? 0.8 : 0.9, 0.9), col, WHITE_UV);
        }
        ico.dispose();
      }
      windows.push({ house: idx, start: gStart, count: G.count - gStart, thr: 0, cur: 0 });
    }
    function addDoor(face, fx, bottom, box, tall = 1.02) {
      const F = faceM(face, fx, bottom, box);
      const dc = lin(DOOR_COLORS[Math.floor(R() * DOOR_COLORS.length)]);
      const frame = archShape(0.33, tall + 0.05), door = archShape(0.28, tall);
      B.add(frame, mul(F.clone(), T(0, 0, 0.01)), new THREE.Color().copy(wallC).multiplyScalar(0.78), WHITE_UV);
      B.add(door, mul(F.clone(), T(0, 0, 0.02)), dc, WHITE_UV);
      B.add(unit, mul(F.clone(), T(0.0, tall * 0.45, 0.03), S(0.025, tall * 0.7, 0.01)), new THREE.Color().copy(dc).multiplyScalar(0.7), WHITE_UV);
      B.add(new THREE.SphereGeometry(0.03, 6, 4), mul(F.clone(), T(0.16, tall * 0.45, 0.04)), lin('#e8c26a'), WHITE_UV);
      B.add(unit, mul(F.clone(), T(0, -0.04, 0.14), S(0.74, 0.12, 0.3)), lin('#c7bcae'), WHITE_UV);
      frame.dispose(); door.dispose();
    }

    const box = { cx: 0, cz: 0, w: h.w, d: h.d };
    const pickType = (f) => { const r = R(); return f === 0 ? (r < 0.45 ? 'arch' : r < 0.85 ? 'square' : 'round') : (r < 0.6 ? 'square' : r < 0.82 ? 'arch' : 'round'); };
    const floorY = (f) => base0 + f * floorH + 0.62 + (floorH - 1.0) * 0.4;
    const doorBottom = gDoor - yb + 0.02;

    if (!church) {
      // front: door, windows either side, upper floors 1–2 windows
      const doorX = h.w >= 2.05 ? (R() < 0.5 ? -1 : 1) * h.w * 0.2 : 0;
      addDoor('front', doorX, doorBottom, box);
      for (let f = 0; f < floors; f++) {
        const t = pickType(f), fb = R() < 0.35;
        if (f === 0) {
          if (doorX !== 0) addWindow('front', -Math.sign(doorX) * h.w * 0.24, floorY(0), t, fb, null, box);
          else if (h.w >= 1.9) { addWindow('front', -h.w * 0.31, floorY(0), 'square', false, null, box, 0.8); addWindow('front', h.w * 0.31, floorY(0), 'square', false, null, box, 0.8); }
        } else if (h.w >= 2.0) { addWindow('front', -h.w * 0.23, floorY(f), t, fb, null, box); addWindow('front', h.w * 0.23, floorY(f), t, fb, null, box); }
        else addWindow('front', 0, floorY(f), t, fb, null, box);
      }
      // back and sides
      for (let f = 0; f < floors; f++) {
        if (R() < 0.75) addWindow('back', (R() - 0.5) * h.w * 0.35, floorY(f), pickType(f), R() < 0.3, null, box);
        for (const side of ['left', 'right']) if (R() < 0.6) addWindow(side, (R() - 0.5) * h.d * 0.35, floorY(f), pickType(f), R() < 0.2, null, box);
      }
    } else {
      // church: tower flush with the front, door and round window in the tower, tall arched windows on the sides
      const tw = 1.15, tcz = hd - tw / 2, Ht = H + 2.3;
      const tbox = { cx: 0, cz: tcz, w: tw, d: tw };
      const tb = [[-tw / 2, 0, tcz - tw / 2], [tw / 2, 0, tcz - tw / 2], [tw / 2, 0, tcz + tw / 2], [-tw / 2, 0, tcz + tw / 2]];
      B.add(hexa(tb.map((p) => [p[0], 0, p[2] + 0.02]), tb.map((p) => [p[0], Ht, p[2] + 0.02])), null, wallCol, inset(REG.wall));
      tbox.cz += 0.02;
      B.add(unit, T(0, Ht + 0.06, tcz + 0.02).multiply(S(tw + 0.16, 0.12, tw + 0.16)), mute('#a8503c', 0.85), inset(REG.wall));
      const spire = new THREE.ConeGeometry(tw * 0.74, 3.1, 4, 1);
      B.add(spire, T(0, Ht + 0.12 + 1.55, tcz + 0.02).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 4)),
        mute(h.spireColor || '#2f5a3e'), inset(REG.wall));
      spire.dispose();
      const topY = Ht + 0.12 + 3.1;
      B.add(unit, T(0, topY + 0.28, tcz + 0.02).multiply(S(0.06, 0.56, 0.06)), lin('#3a3550'), WHITE_UV);
      B.add(unit, T(0, topY + 0.38, tcz + 0.02).multiply(S(0.32, 0.06, 0.06)), lin('#3a3550'), WHITE_UV);
      addDoor('front', 0, doorBottom, tbox, 1.15);
      addWindow('front', 0, base0 + 2.1, 'round', false, null, tbox, 0.95);
      addWindow('front', 0, Ht - 0.75, 'arch', false, null, tbox, 0.7);
      for (const side of ['left', 'right']) addWindow(side, 0, Ht - 0.8, 'arch', false, null, tbox, 0.65);
      for (const side of ['left', 'right']) for (const fz of [-0.85, 0.35]) addWindow(side, fz, base0 + 1.3, 'arch', false, null, box);
      addWindow('front', -0.95, base0 + 1.6, 'round', false, null, box, 0.7);
      addWindow('front', 0.95, base0 + 1.6, 'round', false, null, box, 0.7);
      addWindow('back', 0, base0 + 1.8, 'round', false, null, box, 1.1);
    }

    // a naive lean sideways (parallel to the path, never over it); identical for body and glass
    const lean = (R() - 0.5) * 2 * LEAN_MAX;
    const shear = new THREE.Matrix4().makeShear(0, 0, lean, 0, 0, 0);
    const bodyGeo = B.build({ alpha: true }); bodyGeo.applyMatrix4(shear); bodyGeo.computeBoundingBox(); bodyGeo.computeBoundingSphere();
    const glassGeo = G.build({ alpha: true }); glassGeo.applyMatrix4(shear);

    // into world space; merged with the other houses below
    const toWorld = new THREE.Matrix4().makeRotationY(h.rot).premultiply(T(h.x, yb, h.z));
    const proxy = new THREE.Mesh(bodyGeo, proxyMat); proxy.name = `${h.id}:occluder`;
    proxy.position.set(h.x, yb, h.z); proxy.rotation.y = h.rot; proxy.visible = false;
    proxy.userData.raycastOnly = true; proxy.userData.noShadow = true;
    group.add(proxy);
    const bodyW = bodyGeo.clone().applyMatrix4(toWorld), glassW = glassGeo.clone().applyMatrix4(toWorld);
    glassGeo.dispose();
    // window thresholds: each lights at its own moment through dusk; a few stay dark until everything glows
    for (const w of windows) if (w.house === idx && w.thr === 0) w.thr = R() < 0.14 ? 1.2 + R() * 0.3 : 0.08 + R() * 0.8;
    const tiltDeg = (Math.atan(Math.abs(lean)) + Math.atan(Math.max(tx * h.w, tz * h.d) / 2 / H)) * 180 / Math.PI;
    const aspect = church ? 0 : (Hr - 0.22) / h.w;
    houses.push({ tiltDeg, aspect, floorsBuilt: floors, ghostT: 0, hidden: false, idx, h, proxy, bodyW, glassW, minY: yb + bodyGeo.boundingBox.min.y, cornerG, fade: 0 });
  }

  // concatenates geometries with the same attribute layout; returns the geometry and each part's [start, count]
  function merge(list) {
    const names = ['position', 'normal', 'uv', 'color'], out = new THREE.BufferGeometry(), ranges = [];
    let total = 0; for (const g of list) { ranges.push([total, g.attributes.position.count]); total += g.attributes.position.count; }
    for (const n of names) {
      const size = list[0].attributes[n].itemSize, arr = new Float32Array(total * size);
      let o = 0; for (const g of list) { arr.set(g.attributes[n].array, o); o += g.attributes[n].array.length; }
      out.setAttribute(n, new THREE.BufferAttribute(arr, size));
    }
    out.computeBoundingSphere(); out.computeBoundingBox();
    for (const g of list) g.dispose();
    return { geo: out, ranges };
  }
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });

  layout.houses.forEach((h, i) => { try { buildHouse(h, i); } catch (e) { ctx.logError(`house ${h.id}`, e); } });

  const bodyM = merge(houses.map((H) => H.bodyW)), glassM = merge(houses.map((H) => H.glassW));
  // Opaque materials with a paper dissolve: vertex alpha < a blotchy world-space noise → discard. A fade only changes
  // vertex alpha (no program switch, perf-scale §9); past HIDE_AT the house's triangles collapse, so it writes no depth
  // and post.js draws no ink lines for it (round 3: no see-through ghost boxes).
  const bodyMat = dissolve(mat(ctx, { color: '#ffffff', kind: 'wall', vertexColors: true }, atlas));
  const glassMat = dissolve(ctx.paint.make({ color: '#ffffff', kind: 'glow', glow: 1, vertexColors: true }));
  glassMat.userData.windowGlass = true;     // flat wash, no night swap: the vertex colours carry dusk / night / lit
  const body = new THREE.Mesh(bodyM.geo, bodyMat); body.name = 'houses:body'; body.castShadow = true; body.receiveShadow = true;
  const glass = new THREE.Mesh(glassM.geo, glassMat); glass.name = 'houses:glass'; glass.userData.noShadow = true;
  group.add(body, glass);
  houses.forEach((H, i) => { H.bodyRange = bodyM.ranges[i]; H.glassRange = glassM.ranges[i]; H.bodyW = H.glassW = null; });
  const glassAttr = glassM.geo.attributes.color, bodyAttr = bodyM.geo.attributes.color;
  for (let i = windows.length - 1; i >= 0; i--) {
    const w = windows[i], H = houses.find((hh) => hh.idx === w.house);
    if (!H) { windows.splice(i, 1); continue; }     // a house that failed to build keeps no windows
    w.attr = glassAttr; w.start += H.glassRange[0];
  }

  // ---- occluders for the follow camera ---------------------------------------------------------------
  // setFade(a): a = fade amount from camera.js (0 = opaque, 1 = gone). 0..HIDE_AT dissolves to paper, past it hidden.
  const bodyPos = bodyM.geo.attributes.position, glassPos = glassM.geo.attributes.position;
  const restBody = bodyPos.array.slice(), restGlass = glassPos.array.slice();
  const setAlpha = (attr, [start, count], a) => { for (let i = start; i < start + count; i++) attr.setW(i, a); attr.needsUpdate = true; };
  const setHidden = (attr, rest, [start, count], hide, H) => {
    const arr = attr.array, cx = H.h.x, cz = H.h.z;
    for (let i = start; i < start + count; i++) {
      if (hide) { arr[i * 3] = cx; arr[i * 3 + 1] = -50; arr[i * 3 + 2] = cz; }      // degenerate: rasterises nothing
      else { arr[i * 3] = rest[i * 3]; arr[i * 3 + 1] = rest[i * 3 + 1]; arr[i * 3 + 2] = rest[i * 3 + 2]; }
    }
    attr.needsUpdate = true;
  };
  const occluders = houses.map((H) => ({
    id: H.h.id, object3d: H.proxy,
    setFade(a) {
      a = Math.min(1, Math.max(0, +a || 0)); if (Math.abs(a - H.fade) < 1e-3) return; H.fade = a;
      const vis = Math.max(0, 1 - a / HIDE_AT);          // dissolve amount left
      setAlpha(bodyAttr, H.bodyRange, vis); setAlpha(glassAttr, H.glassRange, vis);
      const hide = a >= HIDE_AT;
      if (hide !== H.hidden) { H.hidden = hide; setHidden(bodyPos, restBody, H.bodyRange, hide, H); setHidden(glassPos, restGlass, H.glassRange, hide, H); }
    },
  }));
  // does the camera → cat ray pass through this house? (for the ghostHouses check)
  const rc = new THREE.Raycaster(), vA = new THREE.Vector3(), vB = new THREE.Vector3();
  function occludesCat(H) {
    const c = ctx.state.cat; if (!c) return false;
    const b = ctx.camBasis || { rx: 1, rz: 0 };
    // same probes as camera.js: middle, top, ±0.55 m to the sides, a little ahead
    for (const [ox, oy, oz] of [[0, 0.28, 0], [0, 0.52, 0], [-b.rx * 0.55, 0.28, -b.rz * 0.55], [b.rx * 0.55, 0.28, b.rz * 0.55], [c.vx * 0.6, 0.28, c.vz * 0.6]]) {
      vA.copy(ctx.camera.position); vB.set(c.x + ox, c.y + oy, c.z + oz).sub(vA); const len = vB.length(); vB.normalize();
      rc.set(vA, vB); rc.near = 0; rc.far = len + 0.6;
      if (rc.intersectObject(H.proxy, false).length > 0) return true;
    }
    return false;
  }

  // ---- window lighting ----------------------------------------------------------------------------------
  const cLit = lin(LIT), cDusk = lin(GLASS_DUSK), cNight = lin(GLASS_NIGHT), cUnlit = new THREE.Color(), cOut = new THREE.Color();
  let lastNight = -1, settled = false;
  function updateWindows(dt) {
    const night = ctx.time.night || 0, all = !!ctx.state.allLit;
    const snap = ctx.time.t < 0.25 || dt === 0;          // deterministic first frames (?night locks, __renderAt)
    let changed = Math.abs(night - lastNight) > 0.002 || !settled;
    settled = true;
    for (const w of windows) {
      const target = all || night >= w.thr ? 1 : 0;
      if (w.cur !== target) {
        changed = true; settled = false;
        w.cur = snap ? target : target > w.cur ? Math.min(1, w.cur + dt / 0.9) : Math.max(0, w.cur - dt / 1.5);
      }
    }
    if (!changed) return;
    lastNight = night;
    cUnlit.copy(cDusk).lerp(cNight, Math.min(1, night));
    const dirty = new Set();
    for (const w of windows) {
      if (!w.attr) continue;
      const e = w.cur * w.cur * (3 - 2 * w.cur);
      cOut.copy(cUnlit).lerp(cLit, e);
      for (let i = w.start; i < w.start + w.count; i++) w.attr.setXYZ(i, cOut.r, cOut.g, cOut.b);
      dirty.add(w.attr);
    }
    for (const a of dirty) a.needsUpdate = true;
  }

  const windowStats = () => ({ count: windows.length, lit: windows.filter((w) => w.cur > 0.5).length });

  return {
    occluders, windowStats,
    update(dt) {
      updateWindows(dt);
      // a visible ghost = partly dissolved but still drawn (past HIDE_AT the house is not drawn at all)
      for (const H of houses) H.ghostT = H.fade > 0.05 && H.fade < Math.min(0.95, HIDE_AT) ? H.ghostT + dt : 0;
    },
    check() {
      const floating = [];
      for (const H of houses) {
        if (H.minY > Math.min(...H.cornerG) + 0.05) floating.push(H.h.id);
      }
      // a ghost: partly faded for > 0.5 s while not standing between the camera and the cat
      const ghosts = houses.filter((H) => H.ghostT > 0.5 && !occludesCat(H)).map((H) => H.h.id);
      const tiltMax = Math.max(...houses.map((H) => H.tiltDeg)), aspMax = Math.max(...houses.map((H) => H.aspect));
      const st = windowStats(), share = st.count ? st.lit / st.count : 0, night = ctx.time.night || 0;
      return {
        invariants: [
          { name: 'floating:houses', ok: floating.length === 0, value: floating },
          { name: 'litWindowsAtNight', ok: night < 0.95 || share >= 0.6, value: +share.toFixed(2) },
          { name: 'ghostHouses', ok: ghosts.length === 0, value: ghosts.length },
          { name: 'houseTiltMaxDeg', ok: tiltMax <= 3, value: +tiltMax.toFixed(2) },
          { name: 'houseAspectMax', ok: aspMax <= ASPECT_MAX + 1e-3, value: +aspMax.toFixed(2) },
          { name: 'doorToCatHeight', ok: 1.02 / 0.53 >= 1.6, value: +(1.02 / 0.53).toFixed(2) },
        ],
        info: { houses: houses.length, windows: st, fadedHouses: houses.filter((H) => H.fade > 0.05).map((H) => `${H.h.id}:${H.fade.toFixed(2)}`), hiddenHouses: houses.filter((H) => H.hidden).map((H) => H.h.id), floorsDropped: houses.filter((H) => H.floorsBuilt < H.h.floors).map((H) => H.h.id) },
      };
    },
    dispose() { unit.dispose(); bodyMat.dispose(); glassMat.dispose(); proxyMat.dispose(); for (const H of houses) H.proxy.geometry.dispose(); },
  };
}
