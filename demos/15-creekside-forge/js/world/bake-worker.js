// Creekside Forge: Web Worker for the ground texture bake (B1 World). Module worker; runs ground-layers.js.
// Messages: { op: 'rows', job, name, size, y0, y1 } → { job, rows (Float32Array) }
//           { op: 'pack', job, name, size, data } → { job, A, B (Uint8Array) }. Buffers are transferred.
import { layerRows, packLayer } from './ground-layers.js';

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.op === 'rows') {
      const rows = layerRows(m.name, m.size, m.y0, m.y1);
      self.postMessage({ job: m.job, rows }, [rows.buffer]);
    } else if (m.op === 'pack') {
      const { A, B } = packLayer(m.name, m.size, m.data);
      self.postMessage({ job: m.job, A, B }, [A.buffer, B.buffer]);
    }
  } catch (err) {
    self.postMessage({ job: m.job, error: String(err && err.message || err) });
  }
};
