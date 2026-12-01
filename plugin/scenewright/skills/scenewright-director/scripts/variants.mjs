// Capture the variants (time x weather) of a scene with window.__setVariant + __renderAt.
// Usage: node variants.mjs <file.html> <out_dir> --list=sunset:sunny,noon:rain,... [--t=60] [--size=480x270] [--warm=3]
//        --flash=1: for the storm variant, shoot right after a lightning strike (finds a moment near --t)
// Writes <tk>-<wk>-t<t>.png and stats.json (mean luma, contrast).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const args = process.argv.slice(2), opt = (k, d) => { const a = args.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const [file, out] = args.filter(a => !a.startsWith('--'));
const [W, H] = opt('size', '480x270').split('x').map(Number), warm = +opt('warm', 3), T = +opt('t', 60), flash = opt('flash', '0') === '1';
const list = opt('list', 'sunset:sunny').split(',').map(s => s.split(':')); // tk:wk[:t]
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } }); const log = [];
p.on('console', m => log.push(`[${m.type()}] ${m.text()}`)); p.on('pageerror', e => log.push(`[pageerror] ${e.message}`));
await p.goto('file://' + path.resolve(file) + '?manual=1&scale=1');
await p.waitForFunction(() => window.__ready || window.__err, null, { timeout: 280000, polling: 500 });
const err = await p.evaluate(() => window.__err || null); if (err) { console.log('ERR', err, log.join('\n')); process.exit(1); }
const res = {};
for (const [tk, wk, tt] of list) {
  let t = tt !== undefined ? +tt : T;
  if (flash && wk === 'storm' && tt === undefined) { const fl = await p.evaluate(([a, b]) => window.__flashes(a, b), [T, T + 30]); const f = fl.find(x => x.cg) || fl[0]; if (f) t = +(f.t0 + 0.03).toFixed(3); }
  const t1 = Date.now();
  await p.evaluate(([tk, wk, t, w]) => { window.__setVariant(tk, wk); return window.__renderAt(t, w); }, [tk, wk, t, warm]);
  const r = await p.evaluate(() => { const c = document.getElementById('c'), x = document.createElement('canvas'); x.width = c.width; x.height = c.height;
    const g = x.getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, x.width, x.height).data; let s = 0, s2 = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const l = (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255; s += l; s2 += l * l; }
    const m = s / n; return { png: x.toDataURL('image/png').split(',')[1], mean: +m.toFixed(3), contrast: +Math.sqrt(Math.max(0, s2 / n - m * m)).toFixed(3) }; });
  const f = path.join(out, `${tk}-${wk}-t${t}.png`); writeFileSync(f, Buffer.from(r.png, 'base64'));
  res[`${tk}-${wk}-${t}`] = { t, mean: r.mean, contrast: r.contrast, sec: (Date.now() - t1) / 1000 };
  console.log(tk, wk, JSON.stringify(res[`${tk}-${wk}-${t}`]));
}
writeFileSync(path.join(out, 'stats.json'), JSON.stringify(res, null, 2));
writeFileSync(path.join(out, 'console.log'), log.join('\n') + '\n');
if (log.some(l => l.includes('error'))) console.log(log.filter(l => l.includes('error')).join('\n'));
await b.close();
