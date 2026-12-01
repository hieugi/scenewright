// Smooth rock shapes for the fire ring and the beach (round 4): the old rocks were non-indexed icosahedra, so every
// face had its own normal and they read as crumpled paper up close. Here: merged vertices, a subdivided icosphere,
// several octaves of displacement (a broad lumpy form, then chips and pits), squashed and settled into the sand,
// smooth normals. Deterministic from the given phases.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export function smoothRock(r, flat, ph, detail = 3) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3(), shade = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1 + 0.17 * Math.sin(v.x * 2.1 + ph[0]) * Math.sin(v.y * 2.6 + ph[1]) + 0.10 * Math.sin(v.z * 3.3 + ph[2]);
    k += 0.045 * Math.sin(v.x * 7.1 + ph[1] * 2) * Math.sin(v.z * 6.3 + ph[2]) + 0.02 * Math.sin(v.y * 15 + v.x * 11 + ph[0]);
    // flattened facets (cleavage planes): pull the surface in where it crosses two tilted planes
    const c1 = v.x * 0.6 + v.y * 0.8 - 0.62, c2 = -v.z * 0.7 + v.y * 0.5 - 0.6;
    if (c1 > 0) k -= c1 * 0.5; if (c2 > 0) k -= c2 * 0.45;
    k += 0.012 * Math.sin(v.x * 31 + v.y * 23 + ph[2]) * Math.sin(v.z * 27 - v.y * 19 + ph[0]);   // small chips and pits
    shade[i] = k;
    v.multiplyScalar(r * k); v.y *= flat;
    if (v.y < -r * 0.2) v.y = -r * 0.2 + (v.y + r * 0.2) * 0.3;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // per-vertex shade: pits and the undercut dark, bumps lighter (read as stone, not dough)
  let mean = 0; for (let i = 0; i < shade.length; i++) mean += shade[i]; mean /= shade.length;
  for (let i = 0; i < shade.length; i++) { const y = p.getY(i) / (r * flat); shade[i] = Math.min(1.15, Math.max(0.45, 1 + (shade[i] - mean) * 4.5)) * (0.75 + 0.25 * Math.min(1, Math.max(0, y + 0.6))); }
  g.userData.shade = shade;
  return g;
}
