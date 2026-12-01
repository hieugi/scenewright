// Code-generated textures at load time (no external images): tiling RGBA noise and small-wave normals for the sea surface.
import * as THREE from 'three';
import { ihash3 } from './procgen-core.js';

// 2D value noise, tiling with period `per` cells
function tnoise(x, y, per, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const w = (a) => ((a % per) + per) % per;
  const h = (a, b) => ihash3(w(ix + a), w(iy + b), 0, seed);
  const a = h(0, 0) + (h(1, 0) - h(0, 0)) * fx, b = h(0, 1) + (h(1, 1) - h(0, 1)) * fx;
  return a + (b - a) * fy;
}
function tfbm(u, v, base, oct, seed) {
  let s = 0, n = 0, amp = 0.5, f = base;
  for (let o = 0; o < oct; o++) { s += amp * tnoise(u * f, v * f, f, seed + o * 17); n += amp; amp *= 0.5; f *= 2; }
  return s / n;
}
// Tiling Worley: returns F2 - F1 (foam veins)
function tworley(u, v, cells, seed) {
  const x = u * cells, y = v * cells, ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j, wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
    const px = cx + ihash3(wx, wy, 1, seed), py = cy + ihash3(wx, wy, 2, seed);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return f2 - f1;
}

export function makeNoiseTexture(N = 256) {
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    data[i] = Math.min(255, tfbm(u, v, 4, 5, 11) * 255 * 1.0);
    data[i + 1] = Math.min(255, tfbm(u, v, 8, 4, 29) * 255);
    data[i + 2] = Math.min(255, Math.min(1, tworley(u, v, 12, 7) * 1.6) * 255);
    data[i + 3] = Math.min(255, tfbm(u, v, 32, 3, 47) * 255);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// Small-wave normals (tiling): RG = slope, B = foam pattern (Worley), A = height
export function makeWaterNormal(N = 256) {
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    // ripples slightly stretched in one direction
    h[y * N + x] = tfbm(u, v, 6, 5, 101) * 0.7 + tfbm(u * 1, v * 1, 16, 3, 131) * 0.3;
  }
  // half float: 8-bit normals make reflections at grazing angles stair-stepped (critic round 1)
  const data = new Uint16Array(N * N * 4), H = (v) => THREE.DataUtils.toHalfFloat(v);
  const at = (x, y) => h[(((y + N) % N) * N) + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * N * 0.06, dz = (at(x, y + 1) - at(x, y - 1)) * N * 0.06;
    const i = (y * N + x) * 4;
    data[i] = H(Math.max(0, Math.min(1, dx * 0.5 + 0.5)));
    data[i + 1] = H(Math.max(0, Math.min(1, dz * 0.5 + 0.5)));
    data[i + 2] = H(Math.min(1, tworley(x / N, y / N, 20, 211) * 1.8));
    data[i + 3] = H(h[y * N + x]);
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
