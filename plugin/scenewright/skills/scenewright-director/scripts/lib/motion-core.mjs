// Motion checks on frame sequences: pops (jumps) between consecutive frames and luma along a line (dark dips, halos).
// Pure JS, deterministic; images are { width, height, data: Uint8Array RGB } as in png.mjs. Tested in tests/motion-core.test.mjs.
//
// Why: a still or a contact sheet hides a one-frame pop (a layer appearing a frame early, a text that jumps when its CSS
// animation hands over to the next one, a spring that snaps); a per-frame step that is far above the sequence's own
// typical step finds it. A line profile finds a dark seam or a bright halo at an edge that the eye sees and a mean
// cannot. Rules (step > 3× the median and > 2× the reference's step at the same frame; 10–90 % transition width) adapted
// from video-to-css (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-css), `scripts/lib/diagnose.mjs`.

const luma = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/** Mean |Δluma| (0–255) between two equal-size images, optionally inside crop [x, y, w, h]. */
export function lumaStep(a, b, crop = null) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('lumaStep: images differ in size');
  const [x0, y0, w, h] = crop ?? [0, 0, a.width, a.height];
  let s = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
    const i = (y * a.width + x) * 3; s += Math.abs(luma(a.data, i) - luma(b.data, i));
  }
  return s / (w * h);
}

const median = (xs) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

/**
 * Pops in a sequence. `steps[i]` = step from frame i to i+1; `refSteps` (optional, same length) = the same steps of a
 * reference (an approved build, the target video). A step is flagged when it is above `k` × the sequence's median step,
 * above `floor` (levels, so a still sequence with noise is not flagged), and, with a reference, above `refK` × the
 * reference's step there. `expected` = indices of steps that are cuts on purpose (a transition), never flagged.
 */
export function findJumps(steps, { refSteps = null, k = 3, refK = 2, floor = 1.5, expected = [] } = {}) {
  if (refSteps && refSteps.length !== steps.length) throw new Error('findJumps: refSteps must match steps');
  const m = median(steps), skip = new Set(expected);
  const flagged = [];
  steps.forEach((s, i) => {
    if (skip.has(i)) return;
    if (s > Math.max(k * m, floor) && (!refSteps || s > refK * refSteps[i])) flagged.push({ index: i, step: +s.toFixed(2), ref: refSteps ? +refSteps[i].toFixed(2) : null });
  });
  return { median: +m.toFixed(3), refMedian: refSteps ? +median(refSteps).toFixed(3) : null, flagged };
}

/** Luma (0–255) along the segment (x0, y0) → (x1, y1) in 1 px steps, nearest pixel. */
export function lumaProfile(img, x0, y0, x1, y1) {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0))), out = [];
  for (let i = 0; i <= n; i++) {
    const x = Math.min(img.width - 1, Math.max(0, Math.round(x0 + ((x1 - x0) * i) / n)));
    const y = Math.min(img.height - 1, Math.max(0, Math.round(y0 + ((y1 - y0) * i) / n)));
    out.push(luma(img.data, (y * img.width + x) * 3));
  }
  return out;
}

/**
 * Shape of an edge profile: the two end plateaus (mean of the first and last `plateau` samples), the 10–90 % transition
 * width in samples, and the worst dip below the darker plateau and overshoot above the brighter one (a dark seam or a
 * halo) in levels. `dip` or `halo` over a few levels is visible on a soft edge.
 */
export function profileStats(values, { plateau = 4 } = {}) {
  const n = values.length, p = Math.min(plateau, Math.floor(n / 3)) || 1;
  const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const a = mean(values.slice(0, p)), b = mean(values.slice(n - p));
  const lo = Math.min(a, b), hi = Math.max(a, b), span = hi - lo;
  let dip = 0, halo = 0;
  for (const v of values) { dip = Math.max(dip, lo - v); halo = Math.max(halo, v - hi); }
  let width = null;
  if (span > 1e-6) {
    const at = (f) => values.findIndex((v) => (b > a ? v >= a + f * span : v <= a - f * span));
    const i10 = at(0.1), i90 = at(0.9);
    if (i10 >= 0 && i90 >= 0) width = Math.abs(i90 - i10);
  }
  return { start: +a.toFixed(1), end: +b.toFixed(1), width, dip: +dip.toFixed(1), halo: +halo.toFixed(1) };
}
