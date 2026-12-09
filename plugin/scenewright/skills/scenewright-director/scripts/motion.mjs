// Motion checks on captured frames. Pure Node, no browser (reads the PNGs frames.mjs wrote).
//   node motion.mjs jumps <frames_dir> [--ref <frames_dir>] [--crop=x,y,w,h] [--expect=i,j] [--k=3] [--floor=1.5] [--json]
//        per-frame mean |Δluma| in time order; flags pops: a step > k × the sequence's median (and > floor levels), and
//        with --ref > 2 × the reference's step at the same frame. --expect lists step indices that are cuts on purpose
//        (a transition). Capture densely across the change first: frames.mjs ... --dense=2.9:3.3 (1/120 s).
//        Exit 0 none flagged, 1 flagged, 2 bad input.
//   node motion.mjs profile <frame.png> x0,y0,x1,y1 [--json]
//        luma along a line across an edge: end plateaus, 10–90 % width, dark dip, bright halo.
// Rules adapted from video-to-css (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-css), `scripts/lib/diagnose.mjs`.
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { readPNG } from './lib/png.mjs';
import { lumaStep, findJumps, lumaProfile, profileStats } from './lib/motion-core.mjs';

const args = process.argv.slice(2), opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
const val = (k) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : null; };
const json = args.includes('--json'), [cmd, ...pos] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--ref');
const fail = (m) => { console.error(`motion.mjs: ${m}`); process.exit(2); };

function framesOf(dir) {
  if (!dir || !existsSync(dir)) fail(`no folder ${dir}`);
  const files = readdirSync(dir).filter((f) => /^t[\d.]+\.png$/.test(f)).sort((a, b) => parseFloat(a.slice(1)) - parseFloat(b.slice(1)));
  if (files.length < 3) fail(`${dir}: need at least 3 frames t<time>.png (frames.mjs)`);
  return files.map((f) => ({ t: parseFloat(f.slice(1)), file: path.join(dir, f) }));
}
const stepsOf = (frames, crop) => { let prev = readPNG(frames[0].file); return frames.slice(1).map((f) => { const im = readPNG(f.file), s = lumaStep(prev, im, crop); prev = im; return s; }); };

if (cmd === 'jumps') {
  const frames = framesOf(pos[0]), crop = opt('crop', '') ? opt('crop', '').split(',').map(Number) : null;
  const steps = stepsOf(frames, crop);
  let refSteps = null;
  if (val('ref')) { const rf = framesOf(val('ref')); if (rf.length !== frames.length) fail('--ref must have as many frames'); refSteps = stepsOf(rf, crop); }
  const expected = opt('expect', '') ? opt('expect', '').split(',').map(Number) : [];
  const r = findJumps(steps, { refSteps, k: +opt('k', 3), floor: +opt('floor', 1.5), expected });
  const rows = r.flagged.map((f) => ({ ...f, from: frames[f.index].t, to: frames[f.index + 1].t }));
  if (json) console.log(JSON.stringify({ frames: frames.length, median: r.median, refMedian: r.refMedian, flagged: rows, steps: steps.map((s) => +s.toFixed(2)) }));
  else {
    console.log(`${frames.length} frames, median step ${r.median} levels${r.refMedian != null ? ` (reference ${r.refMedian})` : ''}`);
    for (const f of rows) console.log(`JUMP ${f.from} → ${f.to} s: step ${f.step}${f.ref != null ? ` (reference ${f.ref})` : ''}`);
    if (!rows.length) console.log('no jumps');
  }
  process.exitCode = rows.length ? 1 : 0;
} else if (cmd === 'profile') {
  const [file, line] = pos; if (!file || !line) fail('usage: motion.mjs profile <frame.png> x0,y0,x1,y1');
  const [x0, y0, x1, y1] = line.split(',').map(Number); if ([x0, y0, x1, y1].some((v) => !Number.isFinite(v))) fail('line must be x0,y0,x1,y1');
  const values = lumaProfile(readPNG(file), x0, y0, x1, y1), s = profileStats(values);
  console.log(json ? JSON.stringify({ ...s, values: values.map((v) => +v.toFixed(1)) }) : `start ${s.start} end ${s.end} width ${s.width ?? '-'} px, dip ${s.dip}, halo ${s.halo} levels`);
} else fail('usage: node motion.mjs jumps <dir> [...] | profile <png> x0,y0,x1,y1');
