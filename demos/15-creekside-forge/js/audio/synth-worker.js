// Creekside Forge: audio synthesis off the main thread (owner B6). Runs the same seeded jobs as audio.js's main-thread
// fallback and sends the Float32Arrays back as transferables (scenewright-audio synthesis.md §7).
import { synthJobs } from '../audio.js';

self.onmessage = (e) => {
  try {
    const t0 = performance.now(), raw = {};
    for (const job of synthJobs(String(e.data.seed), raw)) job();
    const transfer = [];
    for (const v of Object.values(raw)) for (const c of v) transfer.push(c.buffer);
    self.postMessage({ raw, ms: performance.now() - t0 }, transfer);
  } catch (err) { self.postMessage({ error: String(err && err.stack || err) }); }
};
