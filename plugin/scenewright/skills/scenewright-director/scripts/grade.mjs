// Auto-grade one run: node grade.mjs <run_dir>
// - static checks on index.html (external references, image/audio data URIs, seed, Math.random)
// - re-shoot under identical conditions for every run: outputs/review-shots/shot-{008,016,024}s.png at 960x540
// - image metrics: share of warm-toned pixels, difference between frames
// Writes <run_dir>/auto_checks.json
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const run = path.resolve(process.argv[2]), html = path.join(run, 'outputs/index.html'), shots = path.join(run, 'outputs/review-shots');
const src = readFileSync(html, 'utf8'), R = {};
R.size_bytes = statSync(html).size;
const urls = [...src.matchAll(/(?:https?:)?\/\/[a-z0-9.-]+\.[a-z]{2,}[^\s"'`)<]*/gi)].map(m => m[0]).filter(u => !/w3\.org\/(2000|1999)/.test(u));
const refs = [...src.matchAll(/\b(?:src|href)\s*=\s*["']?([^"'\s>]+)/gi)].map(m => m[1]).filter(v => !/^(#|javascript:|data:text)/.test(v));
const fetches = [...src.matchAll(/\b(fetch|importScripts|import)\s*\(\s*["'`][^"'`]+/g)].map(m => m[0]);
const binData = [...src.matchAll(/data:(image|audio|video|font|model|application\/octet)[^"'`\s]{0,40}/gi)].map(m => m[0]);
R.external = { urls, refs, fetches, binData };
R.seed = { seedWords: (src.match(/seed/gi) || []).length, mulberryOrHash: /mulberry|0x6d2b79f5|fnv|2166136261|xorshift|pcg|sfc32/i.test(src), mathRandom: (src.match(/Math\.random\s*\(/g) || []).length };
R.api = { webgpu: /navigator\.gpu/.test(src), webgl: /getContext\(\s*["']webgl2?/.test(src), webaudio: /AudioContext/.test(src) };
execFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'shot.sh'), [html, shots, '8', '16', '24', '--size=960x540', '--allow-errors'], { stdio: 'inherit' });
const con = readFileSync(path.join(shots, 'console.log'), 'utf8');
R.pageErrors = con.split('\n').filter(l => /^\[pageerror\]|^\[error\]/.test(l));
R.adapter = (con.match(/webgpu adapter: (.*)/) || [])[1];
const files = readdirSync(shots).filter(f => f.endsWith('.png')).sort();
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true });
const p = await b.newPage();
const imgs = files.map(f => 'data:image/png;base64,' + readFileSync(path.join(shots, f)).toString('base64'));
R.images = await p.evaluate(async (imgs) => {
  const load = (u) => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = u; });
  const px = [];
  for (const u of imgs) { const i = await load(u), c = new OffscreenCanvas(240, 135), x = c.getContext('2d'); x.drawImage(i, 0, 0, 240, 135); px.push(x.getImageData(0, 0, 240, 135).data); }
  return px.map((d, k) => {
    let warm = 0, bright = 0, lum = 0, varS = 0, n = d.length / 4, diff = 0;
    for (let j = 0; j < d.length; j += 4) {
      const r = d[j] / 255, g = d[j + 1] / 255, bl = d[j + 2] / 255, l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      if (r > 0.45 && r >= g && g >= bl * 0.9 && r - bl > 0.15) warm++;
      if (l > 0.9) bright++; lum += l; varS += l * l;
      if (k > 0) diff += Math.abs(d[j] - px[k - 1][j]) + Math.abs(d[j + 1] - px[k - 1][j + 1]) + Math.abs(d[j + 2] - px[k - 1][j + 2]);
    }
    const m = lum / n;
    return { warmFrac: +(warm / n).toFixed(4), brightFrac: +(bright / n).toFixed(4), meanLum: +m.toFixed(3), stdLum: +Math.sqrt(Math.max(0, varS / n - m * m)).toFixed(3), diffFromPrev: k ? +(diff / (n * 3 * 255)).toFixed(4) : null };
  });
}, imgs);
R.images = R.images.map((s, i) => ({ file: files[i], ...s }));
await b.close();
writeFileSync(path.join(run, 'auto_checks.json'), JSON.stringify(R, null, 2));
console.log(JSON.stringify(R, null, 2));
