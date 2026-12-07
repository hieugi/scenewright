// Creekside Forge: ground bake driver (B1 World). Splits every layer of ground-layers.js into row bands, runs them on a
// small pool of module Web Workers (main thread stays free: bake-and-shade.md §3), packs each layer in a worker and
// uploads two DataArrayTextures (A: albedo sRGB + height, B: normal xy + roughness + AO), one layer per ground type.
// Falls back to the main thread in slices when workers are unavailable.
import { LAYER_NAMES, layerRows, packLayer } from './ground-layers.js';

const yieldFrame = () => new Promise((r) => setTimeout(r, 0));

export function createGroundArrays(THREE, layerCount) {
  const mk = (srgb) => {
    const t = new THREE.DataArrayTexture(new Uint8Array(4 * layerCount).fill(128), 1, 1, layerCount);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { A: mk(true), B: mk(false) };
}

/** Bake every layer at `size`; resolves { ms, workers, size } after both arrays are uploaded into `arrays`. */
export async function bakeGround(THREE, arrays, size, { bands = 8, onLayer = null } = {}) {
  const t0 = performance.now();
  const n = LAYER_NAMES.length;
  const outA = new Uint8Array(size * size * 4 * n), outB = new Uint8Array(size * size * 4 * n);
  const hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const poolSize = Math.max(1, Math.min(6, hc - 1));
  let workers = [];
  try {
    for (let i = 0; i < poolSize; i++) workers.push(new Worker(new URL('./bake-worker.js', import.meta.url), { type: 'module' }));
  } catch { workers.forEach((w) => w.terminate()); workers = []; }

  const place = (li, A, B) => { outA.set(A, li * size * size * 4); outB.set(B, li * size * size * 4); onLayer?.(LAYER_NAMES[li]); };

  if (!workers.length) {
    for (let li = 0; li < n; li++) {
      const name = LAYER_NAMES[li], data = new Float32Array(size * size * 6), step = 16;
      for (let y = 0; y < size; y += step) { data.set(layerRows(name, size, y, Math.min(size, y + step)), y * size * 6); await yieldFrame(); }
      const { A, B } = packLayer(name, size, data); place(li, A, B); await yieldFrame();
    }
  } else {
    // job queue over the pool
    let jobId = 0; const pending = new Map(); const queue = []; const idle = [...workers];
    const pump = () => {
      while (idle.length && queue.length) {
        const w = idle.pop(), j = queue.shift();
        pending.set(j.msg.job, { ...j, w });
        w.postMessage(j.msg, j.transfer || []);
      }
    };
    for (const w of workers) w.onmessage = (e) => {
      const p = pending.get(e.data.job); pending.delete(e.data.job); idle.push(w);
      if (e.data.error) p.reject(new Error(e.data.error)); else p.resolve(e.data);
      pump();
    };
    const run = (msg, transfer) => new Promise((resolve, reject) => { msg.job = ++jobId; queue.push({ msg, transfer, resolve, reject }); pump(); });
    // heaviest layer (mud) first so it never ends last alone
    const order = [...LAYER_NAMES.keys()].sort((a, b) => (LAYER_NAMES[b] === 'mud') - (LAYER_NAMES[a] === 'mud'));
    await Promise.all(order.map(async (li) => {
      const name = LAYER_NAMES[li], data = new Float32Array(size * size * 6);
      const nb = name === 'mud' ? bands * 2 : bands, rowsPer = Math.ceil(size / nb);
      await Promise.all(Array.from({ length: nb }, (_, b) => {
        const y0 = b * rowsPer, y1 = Math.min(size, y0 + rowsPer);
        if (y0 >= y1) return null;
        return run({ op: 'rows', name, size, y0, y1 }).then((r) => data.set(r.rows, y0 * size * 6));
      }));
      const r = await run({ op: 'pack', name, size, data }, [data.buffer]);
      place(li, r.A, r.B);
    }));
    workers.forEach((w) => w.terminate());
  }
  for (const [tex, src] of [[arrays.A, outA], [arrays.B, outB]]) {
    tex.dispose();                           // the 1×1 placeholder storage is immutable: free it, re-upload at full size
    tex.image = { data: src, width: size, height: size, depth: n };
    tex.needsUpdate = true;
  }
  return { ms: Math.round(performance.now() - t0), workers: workers.length, size };
}
