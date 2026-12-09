// Compare the look of two versions of one scene at the same time t (frame-exact rendering).
// Usage: node compare-look.mjs <base.html | http URL> <new.html | http URL> <out_dir> [t1 t2 ...] [--size=640x360] [--warm=3]
// Needs ?manual=1 + window.__renderAt(t[, warm]); without it, falls back to ?t=<t> in real time and shoots at 6 s.
// CSS animations and transitions of the page are set to the same t (lib/css-seek.mjs; --css=off to leave them running).
// Writes: side-<t>.png (left = base, right = new), base-<t>.png and new-<t>.png, look.json (mean luma, contrast = luma
// std dev, ratio to base; pixel parity: maxDiff, PSNR dB, % pixels differing by more than 3 levels, MAD).
// A speed-only change should read maxDiff 0, or pctGt3 <= 0.004 % and PSNR >= 65 dB (references/verify.md §5).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePNG } from './lib/png.mjs';
import { imageDiff } from './lib/measure-core.mjs';
import { seekCss, warmCss } from './lib/css-seek.mjs';
import { waitReady } from './lib/ready.mjs';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const args = process.argv.slice(2), opt = (k, d) => (args.find(a => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split('=').slice(1).join('=');
const [A, B, out, ...ts] = args.filter(a => !a.startsWith('--'));
const css = opt('css', 'on') !== 'off';
const [W, H] = opt('size', '640x360').split('x').map(Number), warm = +opt('warm', 3), times = ts.length ? ts.map(Number) : [30, 90, 150, 220];
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--ignore-gpu-blocklist'] });
async function grab(file, t) {
  const p = await b.newPage({ viewport: { width: W, height: H } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  const url = /^https?:\/\//.test(file) ? file : 'file://' + path.resolve(file), sep = url.includes('?') ? '&' : '?';
  await p.goto(url + sep + 'manual=1&scale=1');
  const manual = await waitReady(p, { timeout: 120000 }).then(() => p.evaluate(() => typeof window.__renderAt === 'function')).catch(() => false);
  let mode = 'manual';
  if (manual) { await p.evaluate(([t, w]) => window.__renderAt(t, w), [t, warm]); if (css) { await warmCss(p, t); await seekCss(p, t); } }
  else { mode = 'realtime'; await p.goto(url + sep + `t=${t}`); await p.waitForTimeout(6000); }
  const png = await p.screenshot(); await p.close(); return { png, mode, errs };
}
const stats = async (pngs) => { const p = await b.newPage(); const r = await p.evaluate(async (urls) => {
  const load = u => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = u; }); const res = [];
  for (const u of urls) { const i = await load(u), c = new OffscreenCanvas(320, 180), x = c.getContext('2d'); x.drawImage(i, 0, 0, 320, 180);
    const d = x.getImageData(0, 0, 320, 180).data; let s = 0, s2 = 0, warm = 0; const n = d.length / 4;
    for (let j = 0; j < d.length; j += 4) { const r = d[j] / 255, g = d[j + 1] / 255, bl = d[j + 2] / 255, l = .2126 * r + .7152 * g + .0722 * bl; s += l; s2 += l * l; if (r > .45 && r >= g && g >= bl * .9 && r - bl > .15) warm++; }
    const m = s / n; res.push({ mean: +m.toFixed(3), contrast: +Math.sqrt(Math.max(0, s2 / n - m * m)).toFixed(3), warm: +(warm / n).toFixed(3) }); }
  return res; }, pngs.map(x => 'data:image/png;base64,' + x.toString('base64'))); await p.close(); return r; };
const side = async (a, bb, f) => { const p = await b.newPage({ viewport: { width: W * 2 + 6, height: H } });
  await p.setContent(`<body style="margin:0;background:#000;display:flex;gap:6px"><img src="data:image/png;base64,${a.toString('base64')}"><img src="data:image/png;base64,${bb.toString('base64')}"></body>`);
  await p.screenshot({ path: f }); await p.close(); };
const rows = [];
for (const t of times) {
  const ga = await grab(A, t), gb = await grab(B, t), [sa, sb] = await stats([ga.png, gb.png]);
  const tag = String(t).padStart(3, '0'), { maxDiff, psnr, pctGt: pctGt3, mad } = imageDiff(decodePNG(ga.png), decodePNG(gb.png), { thr: 3 });
  await side(ga.png, gb.png, path.join(out, `side-${tag}.png`));
  writeFileSync(path.join(out, `base-${tag}.png`), ga.png); writeFileSync(path.join(out, `new-${tag}.png`), gb.png);
  rows.push({ t, mode: [ga.mode, gb.mode], errors: [...ga.errs, ...gb.errs], orig: sa, new: sb,
    dMean: +(sb.mean - sa.mean).toFixed(3), contrastRatio: +(sb.contrast / Math.max(sa.contrast, 1e-3)).toFixed(3),
    parity: { maxDiff, psnr, pctGt3, mad } });
  console.log(JSON.stringify(rows.at(-1)));
}
const avg = k => +(rows.reduce((s, r) => s + r[k], 0) / rows.length).toFixed(3);
const summary = { times, avgDMean: avg('dMean'), avgContrastRatio: avg('contrastRatio'), minContrastRatio: Math.min(...rows.map(r => r.contrastRatio)), maxAbsDMean: Math.max(...rows.map(r => Math.abs(r.dMean))),
  maxDiff: Math.max(...rows.map(r => r.parity.maxDiff)), minPsnr: Math.min(...rows.map(r => r.parity.psnr)), maxPctGt3: Math.max(...rows.map(r => r.parity.pctGt3)) };
writeFileSync(path.join(out, 'look.json'), JSON.stringify({ summary, rows }, null, 2)); console.log('SUMMARY', JSON.stringify(summary));
await b.close();
