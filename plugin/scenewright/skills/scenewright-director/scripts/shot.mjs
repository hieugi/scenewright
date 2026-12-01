// Screenshot an HTML page (WebGPU via SwiftShader, no real GPU needed).
// Usage: node shot.mjs <file.html | http(s)://url> <out_dir> [sec1 sec2 ...] [--size=960x540|reel|square|feed|4k|...]
//        [--scale=0.5] [--query=a=1&b=2] [--allow-errors]
// Named sizes (references/formats.md): hd 1920x1080, reel/story 1080x1920, square 1080x1080, feed 1080x1350, 4k 3840x2160,
// ultrawide 2560x1080, scope 2048x858; --scale shrinks them for quick software-rendered checks (keeps the aspect).
// Exit code 3 when the page logged errors (pageerror or console.error), unless --allow-errors: a broken page must not
// pass silently into a critic round.
// Pages with module imports or external files (models) must be opened over HTTP: pass a URL instead of a file path.
// After the last shot, if the page has window.__check(), its result is written to <out_dir>/check.json.
// Default shots at 4, 10, 18 s after load; clicks the page centre at 1 s (simulates the user pressing start).
// Console output and page errors go to <out_dir>/console.log. Software rendering is very slow: a few fps or less.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const args = process.argv.slice(2);
const SIZES = { hd: '1920x1080', reel: '1080x1920', story: '1080x1920', square: '1080x1080', feed: '1080x1350', '4k': '3840x2160', ultrawide: '2560x1080', scope: '2048x858' };
const sizeArg = (args.find(a => a.startsWith('--size=')) || '--size=960x540').slice(7), scale = +((args.find(a => a.startsWith('--scale=')) || '--scale=1').slice(8));
const size = (SIZES[sizeArg] || sizeArg).split('x').map(v => Math.round(Number(v) * scale / 2) * 2);
const query = (args.find(a => a.startsWith('--query=')) || '--query=').slice(8);
const pos = args.filter(a => !a.startsWith('--'));
const [file, out] = pos; const times = pos.slice(2).map(Number); if (!times.length) times.push(4, 10, 18);
if (!file || !out) { console.error('usage: node shot.mjs <file.html> <outdir> [secs...] [--size=WxH]'); process.exit(2); }
mkdirSync(out, { recursive: true });
const log = [];
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: size[0], height: size[1] } });
p.on('console', m => log.push(`[${m.type()}] ${m.text()}`)); p.on('pageerror', e => log.push(`[pageerror] ${e.message}`));
const t0 = Date.now();
const base = /^https?:\/\//.test(file) ? file : 'file://' + path.resolve(file);
await p.goto(base + (query ? (base.includes('?') ? '&' : '?') + query : ''));
log.push('[shot] webgpu adapter: ' + await p.evaluate(async () => { const a = navigator.gpu && await navigator.gpu.requestAdapter(); return a ? (a.info?.architecture || 'yes') : 'NONE'; }));
await p.waitForTimeout(Math.max(0, 1000 - (Date.now() - t0))); await p.mouse.click(size[0] / 2, size[1] / 2).catch(() => {});
for (const t of times) {
  await p.waitForTimeout(Math.max(0, t * 1000 - (Date.now() - t0)));
  const f = path.join(out, `shot-${String(t).padStart(3, '0')}s.png`); await p.screenshot({ path: f, timeout: 240000 }); log.push(`[shot] ${f}`); // heavy scene in software: one frame can take over 30 s
}
const check = await p.evaluate(() => { try { return window.__check ? window.__check() : null; } catch (e) { return { error: String(e) }; } }).catch(() => null);
if (check) { writeFileSync(path.join(out, 'check.json'), JSON.stringify(check, null, 2) + '\n'); log.push('[shot] check.json');
  const r = check.info?.render; if (r) log.push(`[shot] render: calls ${r.calls ?? '?'}, triangles ${r.triangles ?? '?'}, programs ${r.programs ?? '?'}`); }
writeFileSync(path.join(out, 'console.log'), log.join('\n') + '\n'); console.log(log.slice(-12).join('\n'));
await b.close();
const errors = log.filter(l => /^\[(pageerror|error)\]/.test(l));
if (errors.length && !args.includes('--allow-errors')) { console.error(`${errors.length} page error(s); see ${path.join(out, 'console.log')} (--allow-errors to ignore)`); process.exit(3); }
