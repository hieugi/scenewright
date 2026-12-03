// Frame-exact captures through ?manual=1 + window.__renderAt(t, warm): the page's own clock, not wall time, so a walking
// character or a scripted run (?reel=<name>, scenewright-gameplay) reaches the same place at the same t on any machine, even in
// software rendering at < 1 fps (where shot.sh, which waits in real time, sees the character barely leave the start).
// Usage: node frames.mjs <http(s)://url | file.html> <out_dir> <t1> [t2 ...] [--size=960x540|reel|...] [--scale=0.5]
//        [--warm=3] [--query=a=1&b=2] [--allow-errors]
// Writes t<NNN>.png per time, check.json (window.__check() after the last frame) and console.log; exit 3 on page errors.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const args = process.argv.slice(2), opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).slice(k.length + 3);
const SIZES = { hd: '1920x1080', reel: '1080x1920', story: '1080x1920', square: '1080x1080', feed: '1080x1350', '4k': '3840x2160', ultrawide: '2560x1080', scope: '2048x858' };
const scale = +opt('scale', 1), size = (SIZES[opt('size', '960x540')] || opt('size', '960x540')).split('x').map((v) => Math.round((+v * scale) / 2) * 2);
const pos = args.filter((a) => !a.startsWith('--')), [page, out, ...ts] = pos;
if (!page || !out || !ts.length) { console.error('usage: node frames.mjs <url|file.html> <out_dir> <t...> [--size=WxH] [--warm=3] [--query=...]'); process.exit(2); }
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: size[0], height: size[1] } }), log = [];
p.on('console', (m) => log.push(`[${m.type()}] ${m.text()}`)); p.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));
const base = /^https?:\/\//.test(page) ? page : 'file://' + path.resolve(page), q = opt('query', '');
await p.goto(base + (base.includes('?') ? '&' : '?') + 'manual=1' + (q ? '&' + q : ''));
await p.waitForFunction(() => window.__ready && typeof window.__renderAt === 'function', null, { timeout: 240000 });
for (const t of ts) {
  await p.evaluate(([t, w]) => window.__renderAt(t, w), [+t, +opt('warm', 3)]);
  const f = path.join(out, `t${String(t).padStart(3, '0')}.png`); await p.screenshot({ path: f, timeout: 240000 }); log.push(`[frames] ${f}`);
}
const check = await p.evaluate(() => { try { return window.__check ? window.__check() : null; } catch (e) { return { error: String(e) }; } }).catch(() => null);
if (check) writeFileSync(path.join(out, 'check.json'), JSON.stringify(check, null, 2) + '\n');
writeFileSync(path.join(out, 'console.log'), log.join('\n') + '\n'); console.log(log.filter((l) => !l.startsWith('[log]')).slice(-12).join('\n'));
await b.close();
const errors = log.filter((l) => /^\[(pageerror|error)\]/.test(l));
if (errors.length && !args.includes('--allow-errors')) { console.error(`${errors.length} page error(s); see ${path.join(out, 'console.log')}`); process.exit(3); }
