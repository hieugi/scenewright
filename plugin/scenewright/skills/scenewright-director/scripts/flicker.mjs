// Measure flicker: render N consecutive frames (1/60 s step) with window.__renderAt(t, warm), compute the per-pixel
// standard deviation of luma over time, count pixels above thresholds in the whole image and in the horizon band
// (22–48% of the height from the top).
// Usage: node flicker.mjs <file.html | http(s)://url> <t0> [N=16] [--size=480x270] [--warm=8] [--query=a=1&b=2]
// Pages loading local modules (import map to ./... files) must be opened over HTTP: pass a URL instead of a file path.
//
// --orbit=<deg> [--pivot=<distance>]: camera stability of thin features instead of time flicker. Time stays at t0; the
// camera turns by <deg> per frame (2 is a good nudge) around a vertical axis through its orbit target (__ctx.controls
// .target, else a point <distance> ahead, default 10). Prints mad1 (mean first difference: parallax plus shimmer) and
// mad2 / pctD2 (second difference: what flips from frame to frame; compare base vs new, or feature on vs off). Needs
// window.__ctx = { camera, THREE } and preferably __setCamera (references/conventions.md §9); --out=<dir> keeps the
// frames as orbit-NN.png. Method adapted from glsl-studies (Gökay Aydoğan, MIT,
// https://github.com/gokayfem/glsl-studies): fur/FUR_REPORT.md (2-degree nudge MAD), fibres/README.md (orbit strip).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePNG } from './lib/png.mjs';
import { orbitStability } from './lib/measure-core.mjs';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const args = process.argv.slice(2), opt = (k, d) => (args.find(a => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('='); // keep every '=' after the first (--query=a=1&b=2)
const [file, t0s, Ns] = args.filter(a => !a.startsWith('--')); const t0 = +t0s, N = +(Ns || 16), warm = +opt('warm', 8);
const [W, H] = opt('size', '480x270').split('x').map(Number), orbit = Number(opt('orbit', 0)), query = opt('query', '');
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
const base = /^https?:\/\//.test(file) ? file : 'file://' + path.resolve(file);
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto(base + (base.includes('?') ? '&' : '?') + 'manual=1&scale=1' + (query ? '&' + query : ''));
// __renderAt exists before the content is built: wait for __ready too (conventions.md), or the frames come out black
await p.waitForFunction(() => typeof window.__renderAt === 'function' && window.__ready !== false, null, { timeout: 600000 });
if (orbit) {
  const N2 = +(Ns || 7), pivot = Number(opt('pivot', 10)), out = opt('out', ''), shots = [];
  const ok = await p.evaluate(() => !!(window.__ctx && window.__ctx.camera && (window.__ctx.THREE || window.THREE)));
  if (!ok) { console.error('--orbit needs window.__ctx = { camera, THREE } (references/conventions.md §9)'); await b.close(); process.exit(2); }
  await p.evaluate(([t, w]) => window.__renderAt(t, w), [t0, warm]);
  await p.evaluate((pivot) => {   // remember the start pose and the pivot once
    const { camera } = window.__ctx, THREE = window.__ctx.THREE || window.THREE, c = window.__ctx.controls;
    const target = c && c.target ? c.target.clone() : new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).multiplyScalar(pivot).add(camera.position);
    window.__orbit0 = { pos: camera.position.clone(), target };
  }, pivot);
  for (let k = 0; k < N2; k++) {
    await p.evaluate(([deg]) => {
      const { camera } = window.__ctx, THREE = window.__ctx.THREE || window.THREE, { pos, target } = window.__orbit0;
      const q = pos.clone().sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180).add(target);
      if (window.__setCamera) window.__setCamera({ pos: q.toArray(), target: target.toArray() });
      else { camera.position.copy(q); camera.lookAt(target); }
    }, [k * orbit]);
    await p.evaluate(([t, w]) => window.__renderAt(t, w), [t0, warm]);
    shots.push(await p.screenshot());
  }
  if (out) { mkdirSync(out, { recursive: true }); shots.forEach((f, k) => writeFileSync(path.join(out, `orbit-${String(k).padStart(2, '0')}.png`), f)); }
  const st = orbitStability(shots.map((f) => decodePNG(f)));
  console.log(JSON.stringify({ file: path.basename(file), t0, size: `${W}x${H}`, orbitStepDeg: orbit, ...st, pageErrors: errors.length }));
  await b.close(); process.exit(errors.length ? 3 : 0);
}
const frames = [];
for (let k = 0; k < N; k++) {
  await p.evaluate(([t, w]) => window.__renderAt(t, w), [t0 + k / 60, warm]);
  frames.push(await p.screenshot());
}
const r = await p.evaluate(async (urls) => {
  const load = u => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = u; });
  const L = []; let w = 0, h = 0;
  for (const u of urls) { const i = await load(u); w = i.width; h = i.height; const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(0, 0, w, h).data, l = new Float32Array(w * h); for (let j = 0; j < l.length; j++) l[j] = (.2126 * d[j * 4] + .7152 * d[j * 4 + 1] + .0722 * d[j * 4 + 2]) / 255; L.push(l); }
  const n = L.length, y0 = Math.floor(h * .22), y1 = Math.floor(h * .48); let a4 = 0, a8 = 0, b4 = 0, b8 = 0, sAll = 0, sBand = 0, nb = 0;
  for (let j = 0; j < w * h; j++) { let s = 0, s2 = 0; for (const l of L) { s += l[j]; s2 += l[j] * l[j]; } const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
    const y = Math.floor(j / w), inB = y >= y0 && y < y1; sAll += sd; if (sd > .04) a4++; if (sd > .08) a8++; if (inB) { nb++; sBand += sd; if (sd > .04) b4++; if (sd > .08) b8++; } }
  return { frames: n, size: `${w}x${h}`, all: { px_sd_gt_0_04: a4, px_sd_gt_0_08: a8, mean_sd: +(sAll / (w * h)).toFixed(5) }, horizonBand: { px_sd_gt_0_04: b4, px_sd_gt_0_08: b8, mean_sd: +(sBand / nb).toFixed(5) } };
}, frames.map(f => 'data:image/png;base64,' + f.toString('base64')));
console.log(JSON.stringify({ file: path.basename(path.dirname(path.dirname(file))) + '/' + path.basename(path.dirname(file)), t0, ...r }));
await b.close();
