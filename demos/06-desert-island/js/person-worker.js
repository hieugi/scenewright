// Builds the castaway's meshes off the main thread (person-sdf.js), so the page keeps loading while the field is
// polygonised. Buffers are transferred, not copied.
import { buildPersonData } from './person-sdf.js';
self.onmessage = (e) => {
  try {
    const d = buildPersonData(e.data);
    const tr = [];
    for (const m of d.meshes) for (const k of ['position', 'normal', 'color', 'rough', 'mat', 'flutter', 'skinIndex', 'skinWeight', 'index']) tr.push(m[k].buffer);
    self.postMessage({ ok: true, data: d }, tr);
  } catch (err) { self.postMessage({ ok: false, error: String(err && err.stack || err) }); }
};
