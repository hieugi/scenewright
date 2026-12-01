// Build a blind A/B listening page from two record-sfx.mjs recording folders.
// Usage: node listen-page.mjs <iteration_case_dir> <key_file_OUTSIDE_the_served_folder>
// Reads <case>/with_skill/recordings and <case>/without_skill/recordings; writes <case>/listen.html.
import { readFileSync, writeFileSync, existsSync, symlinkSync, rmSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import path from 'node:path';
const [dir, keyFile] = process.argv.slice(2);
const runs = ['with_skill', 'without_skill'], swap = randomInt(2) === 1, label = swap ? { A: runs[1], B: runs[0] } : { A: runs[0], B: runs[1] };
writeFileSync(keyFile, JSON.stringify({ case: path.basename(dir), ...label, created: new Date().toISOString() }, null, 2));
for (const k of ['A', 'B']) { const l = path.join(dir, k); rmSync(l, { force: true, recursive: false }); symlinkSync(label[k], l); }
const rep = r => { const f = path.join(dir, r, 'recordings', 'audio-report.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { sounds: {} }; };
const R = { A: rep(label.A), B: rep(label.B) };
const NAMES = { jump: 'Jump', coin: 'Coin pickup', hit: 'Hit', explosion: 'Explosion', footstep: 'Footstep on grass', rain: 'Rain (loop, 10 s)' };
const cell = (k, name) => { const s = R[k].sounds[name]; if (!s || !s.found) return '<td class=na>button not found</td>'; const n = (s.takes || []).length;
  let h = ''; for (let i = 1; i <= n; i++) h += `<div><span>take ${i}</span><audio controls preload=none src="${k}/recordings/${name}-${i}.wav"></audio></div>`; return `<td>${h}</td>`; };
let rows = ''; for (const [name, vi] of Object.entries(NAMES)) rows += `<tr><th>${vi}</th>${cell('A', name)}${cell('B', name)}</tr>`;
rows += `<tr><th>20 coins in a row</th>${['A', 'B'].map(k => existsSync(path.join(dir, label[k], 'recordings', 'coin-rapid20.wav')) ? `<td><audio controls preload=none src="${k}/recordings/coin-rapid20.wav"></audio></td>` : '<td class=na>—</td>').join('')}</tr>`;
const html = `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>A/B listening test</title>
<style>:root{--bg:#f6f5f2;--fg:#1d1d1b;--mut:#6b6a66;--line:#dddbd5;--card:#fff}@media(prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ecebe7;--mut:#9a9893;--line:#33322f;--card:#1f1e1c}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;padding:16px}h1{font-size:20px;margin:0 0 4px}p{color:var(--mut);margin:0 0 16px;max-width:60em}
table{border-collapse:collapse;width:100%;background:var(--card)}th,td{border:1px solid var(--line);padding:8px;vertical-align:top;text-align:left}th{width:11em}
td div{display:flex;align-items:center;gap:8px;margin:2px 0}td span{color:var(--mut);font-size:13px;width:3.5em}audio{height:32px;max-width:100%}.na{color:var(--mut)}
.demo{margin:16px 0;display:flex;gap:12px;flex-wrap:wrap}.demo a{color:inherit}</style>
<h1>A/B listening test: 6 sound effects for a 2D game</h1>
<p>The two columns are two versions of the same brief; the A/B labels are assigned at random. Listen row by row and note which is better and why. Takes 1, 2, 3… press the same button several times: footsteps and hits should vary slightly between takes.</p>
<div class=demo><a href="A/outputs/index.html" target=_blank>Open version A's test page</a><a href="B/outputs/index.html" target=_blank>Open version B's test page</a></div>
<table><tr><th></th><th>Version A</th><th>Version B</th></tr>${rows}</table></html>`;
writeFileSync(path.join(dir, 'listen.html'), html); console.log('ok', path.join(dir, 'listen.html'));
