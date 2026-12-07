// Bakes rows of the crackle-glaze map (hierarchical cracks, 2 generations) off the main thread. Owner: B4.
// R = primary (older, deeper) crack, G = secondary (younger, stops on the older), B = bubbles. Tileable.
import { hierCracks, hash2 } from '../lib/matcore.js';

self.onmessage = (e) => {
  const { size, y0, y1, seed, per } = e.data;
  const out = new Uint8Array((y1 - y0) * size * 4);
  for (let y = y0; y < y1; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const c = hierCracks(u, v, { per, gens: 2, genScale: 2.6, width: 0.022, softness: 0, warp: 0.22, widthVar: 0.4, young: 0.35, seed });
    const r = c.gen === 1 ? c.crack : 0;
    const g = c.gen === 2 ? Math.min(1, c.crack / 0.55) : 0;
    // bubbles: sparse dots of 0.15–0.4 mm on a jittered grid (per·12 cells per tile)
    const bn = per * 12, bx = u * bn, by = v * bn, ix = Math.floor(bx), iy = Math.floor(by);
    let b = 0;
    if (hash2(ix % bn, iy % bn, seed + 5) > 0.82) {
      const cx = ix + 0.25 + 0.5 * hash2(ix % bn, iy % bn, seed + 6), cy = iy + 0.25 + 0.5 * hash2(ix % bn, iy % bn, seed + 7);
      const rad = 0.08 + 0.12 * hash2(ix % bn, iy % bn, seed + 8);
      const d = Math.hypot(bx - cx, by - cy) / rad;
      b = Math.max(0, 1 - d * d);
    }
    const i = ((y - y0) * size + x) * 4;
    out[i] = Math.round(255 * Math.min(1, r)); out[i + 1] = Math.round(255 * Math.min(1, g)); out[i + 2] = Math.round(255 * b); out[i + 3] = 255;
  }
  self.postMessage({ y0, y1, data: out }, [out.buffer]);
};
