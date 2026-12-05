// pool.js — distance-culled instance pool for big static worlds (props, trees, street furniture, rocks).
// Written for the scenewright-procedural skill (perf-scale.md §13); no dependencies, no Three.js inside, so the logic is testable in Node.
//
// What it does each repack (not each frame):
//   1. walks only the grid buckets that can hold items within maxDist of the camera;
//   2. drops items outside a view wedge (camera forward ± halfAngle), except those inside keepRadius;
//   3. orders the survivors so that shadow casters within shadowDist come first, each part sorted near → far
//      (front-to-back helps early-z; the caster prefix lets the shadow pass draw `shadowCount` instances only);
//   4. reports count / shadowCount; an empty result means "set the mesh invisible, upload nothing".
//
// Three.js glue (check names on your three version; written against r16x–r18x):
//   const pool = createPool({ cell: 32, maxDist: 400, shadowDist: 160 });
//   items.forEach(it => pool.add(it.x, it.z, it.castsShadow));
//   // every frame:
//   if (pool.needsRepack(cam)) {
//     const r = pool.repack(cam);
//     mesh.visible = r.count > 0;
//     if (r.count) { copyRows(r.order, r.count, srcMatrices, mesh.instanceMatrix.array, 16);
//       mesh.instanceMatrix.clearUpdateRanges(); mesh.instanceMatrix.addUpdateRange(0, r.count * 16);
//       mesh.instanceMatrix.needsUpdate = true; }   // never an update of 0 elements
//     mesh.count = r.count; shadowCount = r.shadowCount;
//   }
//   mesh.onBeforeShadow = () => { mesh.count = shadowCount; };  mesh.onAfterShadow = () => { mesh.count = drawCount; };
//
// cam = { x, z, fx, fz } — position on the ground plane and a unit forward vector (XZ).

export function createPool({
  cell = 32,            // bucket size (m); ~ maxDist / 10 is a good start
  maxDist = 400,        // items beyond this are not drawn (pair with a far LOD or an impostor band)
  shadowDist = 160,     // casters beyond this don't render into the shadow map
  halfAngleDeg = 75,    // view wedge half angle: half the horizontal FOV + a margin for turning between repacks
  keepRadius = 12,      // always keep items this close (they can cast shadows into view, or swing into view)
  repackMove = null,    // camera move (m) that triggers a repack; default clamp(maxDist * 0.02, 4, 40)
  repackTurnDeg = 20,   // camera turn that triggers a repack
} = {}) {
  const buckets = new Map();            // key -> array of item indices
  const xs = [], zs = [], casts = [];
  const move = repackMove ?? Math.min(40, Math.max(4, maxDist * 0.02));
  const cosHalf = Math.cos((halfAngleDeg * Math.PI) / 180);
  const cosTurn = Math.cos((repackTurnDeg * Math.PI) / 180);
  let order = new Uint32Array(0);
  let last = null;
  const key = (cx, cz) => cx * 73856093 ^ cz * 19349663;

  function add(x, z, castsShadow = true) {
    const i = xs.length;
    xs.push(x); zs.push(z); casts.push(castsShadow ? 1 : 0);
    const k = key(Math.floor(x / cell), Math.floor(z / cell));
    let b = buckets.get(k);
    if (!b) buckets.set(k, (b = []));
    b.push(i);
    last = null; // force a repack after edits
    return i;
  }

  function needsRepack(cam) {
    if (!last) return true;
    const dx = cam.x - last.x, dz = cam.z - last.z;
    if (dx * dx + dz * dz > move * move) return true;
    return cam.fx * last.fx + cam.fz * last.fz < cosTurn;
  }

  function repack(cam) {
    const n = xs.length;
    if (order.length < n) order = new Uint32Array(n);
    const near = [], far = []; // [dist, index] pairs: casters within shadowDist / everything else
    const c0x = Math.floor((cam.x - maxDist) / cell), c1x = Math.floor((cam.x + maxDist) / cell);
    const c0z = Math.floor((cam.z - maxDist) / cell), c1z = Math.floor((cam.z + maxDist) / cell);
    const max2 = maxDist * maxDist, keep2 = keepRadius * keepRadius;
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const b = buckets.get(key(cx, cz));
        if (!b) continue;
        // bucket rejection: nearest point of the cell to the camera
        const nx = Math.max(cx * cell, Math.min(cam.x, (cx + 1) * cell)) - cam.x;
        const nz = Math.max(cz * cell, Math.min(cam.z, (cz + 1) * cell)) - cam.z;
        if (nx * nx + nz * nz > max2) continue;
        for (const i of b) {
          const dx = xs[i] - cam.x, dz = zs[i] - cam.z, d2 = dx * dx + dz * dz;
          if (d2 > max2) continue;
          const d = Math.sqrt(d2);
          if (d2 > keep2 && (dx * cam.fx + dz * cam.fz) < cosHalf * d) continue; // outside the wedge
          (casts[i] && d <= shadowDist ? near : far).push(d, i);
        }
      }
    }
    const shadowCount = writeSorted(near, 0);
    const count = writeSorted(far, shadowCount);
    last = { x: cam.x, z: cam.z, fx: cam.fx, fz: cam.fz };
    return { order, count, shadowCount };
  }

  function writeSorted(pairs, offset) {
    const m = pairs.length / 2, idx = new Uint32Array(m);
    for (let j = 0; j < m; j++) idx[j] = j;
    idx.sort((a, b) => pairs[2 * a] - pairs[2 * b]);
    for (let j = 0; j < m; j++) order[offset + j] = pairs[2 * idx[j] + 1];
    return offset + m;
  }

  return { add, needsRepack, repack, get size() { return xs.length; } };
}

// Copy `count` rows of `stride` floats from src (all items) to dst (the instance buffer), in `order`.
export function copyRows(order, count, src, dst, stride = 16) {
  for (let j = 0; j < count; j++) {
    const s = order[j] * stride, d = j * stride;
    for (let k = 0; k < stride; k++) dst[d + k] = src[s + k];
  }
}

// LOD cross-fade weight of the NEAR level at distance d for a switch distance D:
// 1 before the band, 0 after it, linear inside. Band = max(minBand, frac * D), centred on D.
// The far level uses 1 - w with the SAME screen-space noise (perf-scale.md §13), so the two never leave a hole or overlap.
export function lodWeight(d, D, frac = 0.08, minBand = 10) {
  const band = Math.max(minBand, frac * D), a = D - band / 2;
  return Math.min(1, Math.max(0, 1 - (d - a) / band));
}

// Switch with hysteresis: returns the new level (0 near, 1 far) given the current one.
export function lodHysteresis(level, d, D, margin = 40) {
  if (level === 0 && d > D + margin) return 1;
  if (level === 1 && d < D) return 0;
  return level;
}
