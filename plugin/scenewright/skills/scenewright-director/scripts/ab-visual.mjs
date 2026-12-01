// Build a blind A/B image comparison page for two runs (with_skill / without_skill) of one case.
// Usage: node ab-visual.mjs <case_dir> <page_out_dir> <key_file_OUTSIDE_the_served_folder> "<title>" [secs...] [--base=<HTTP URL of case_dir>]
// --base: shoot over HTTP (pages loading local modules don't run over file://), e.g. --base=http://127.0.0.1:8899/iteration-1/<case>
// Shoots each run with shot.sh (1280x720) into <case>/<run>/review-shots-ab/, creates A/ B/ symlinks in the page folder
// (keep it OUTSIDE the iteration folder so the benchmark aggregation script doesn't treat A/B as configurations), writes index.html.
import { writeFileSync, mkdirSync, existsSync, readdirSync, symlinkSync, unlinkSync, lstatSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import path from 'node:path';
const argv = process.argv.slice(2), baseUrl = (argv.find((a) => a.startsWith('--base=')) || '').slice(7);
const [caseDir, pageDir, keyFile, title, ...secs] = argv.filter((a) => !a.startsWith('--'));
const times = secs.length ? secs : ['8', '16'];
const runs = ['with_skill', 'without_skill'], swap = randomInt(2) === 1, label = swap ? { A: runs[1], B: runs[0] } : { A: runs[0], B: runs[1] };
mkdirSync(pageDir, { recursive: true });
writeFileSync(keyFile, JSON.stringify({ case: path.basename(caseDir), ...label, created: new Date().toISOString() }, null, 2));
const shot = path.join(path.dirname(new URL(import.meta.url).pathname), 'shot.sh');
for (const r of runs) execFileSync(shot, [baseUrl ? `${baseUrl}/${r}/outputs/index.html` : path.join(caseDir, r, 'outputs', 'index.html'), path.join(caseDir, r, 'review-shots-ab'), ...times, '--size=1280x720'], { stdio: 'inherit' });
for (const k of ['A', 'B']) { const l = path.join(pageDir, k); try { if (lstatSync(l).isSymbolicLink()) unlinkSync(l); } catch {} symlinkSync(path.resolve(caseDir, label[k]), l); }
const imgs = k => existsSync(path.join(pageDir, k, 'review-shots-ab')) ? readdirSync(path.join(pageDir, k, 'review-shots-ab')).filter(f => f.endsWith('.png')).sort() : [];
let rows = ''; const ia = imgs('A'), ib = imgs('B');
for (let i = 0; i < Math.max(ia.length, ib.length); i++) rows += `<tr><th>Shot ${i + 1}</th><td>${ia[i] ? `<a href="A/review-shots-ab/${ia[i]}" target=_blank><img src="A/review-shots-ab/${ia[i]}"></a>` : ''}</td><td>${ib[i] ? `<a href="B/review-shots-ab/${ib[i]}" target=_blank><img src="B/review-shots-ab/${ib[i]}"></a>` : ''}</td></tr>`;
writeFileSync(path.join(pageDir, 'index.html'), `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>A/B comparison</title>
<style>:root{--bg:#f6f5f2;--fg:#1d1d1b;--mut:#6b6a66;--line:#dddbd5;--card:#fff}@media(prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ecebe7;--mut:#9a9893;--line:#33322f;--card:#1f1e1c}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;padding:16px}h1{font-size:20px;margin:0 0 4px}p{color:var(--mut);margin:0 0 12px;max-width:62em}
.live{display:flex;gap:16px;margin:0 0 16px;flex-wrap:wrap}.live a{color:inherit;font-weight:600}
table{border-collapse:collapse;width:100%;background:var(--card)}th,td{border:1px solid var(--line);padding:8px;vertical-align:top}th{width:6em;text-align:left}img{width:100%;height:auto;display:block}</style>
<h1>${title}</h1>
<p>The two columns are two versions of the same brief; the A/B labels are assigned at random. Shots were taken under identical conditions (no GPU, software rendering, so they may look rougher than on a real machine). Open the live versions to look around yourself.</p>
<div class=live><a href="A/outputs/index.html" target=_blank>Open version A live</a><a href="B/outputs/index.html" target=_blank>Open version B live</a></div>
<table><tr><th></th><th>Version A</th><th>Version B</th></tr>${rows}</table></html>`);
console.log('ok', path.join(pageDir, 'index.html'));
