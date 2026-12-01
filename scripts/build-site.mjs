#!/usr/bin/env node
// Build the static site of the live demos: node scripts/build-site.mjs <out folder>
// Only what a demo page needs is copied (page, code, assets, picture); notes, briefs and build tools stay out.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARTS = ['index.html', 'js', 'assets', 'screenshot.jpg'];
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// A demo without a picture (its model is built locally) has no live page.
export function demoList(base = root) {
  const dir = path.join(base, 'demos');
  return readdirSync(dir).filter((d) => /^\d\d\w?-/.test(d) && existsSync(path.join(dir, d, 'screenshot.jpg'))).sort()
    .map((d) => ({ id: d, title: readFileSync(path.join(dir, d, 'README.md'), 'utf8').match(/^# (.*)$/m)[1] }));
}

export function build(out, base = root) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const demos = demoList(base);
  // Tracked files only: a demo folder may also hold downloaded models that must not be published.
  const tracked = execFileSync('git', ['ls-files', '-z', 'demos'], { cwd: base, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const { id } of demos) for (const f of tracked) {
    if (!f.startsWith(`demos/${id}/`) || /\.(md|py|sh)$/.test(f)) continue;
    const rel = f.slice(`demos/${id}/`.length);
    if (PARTS.includes(rel.split('/')[0])) cpSync(path.join(base, f), path.join(out, id, rel));
  }
  // The demos contain adapted code: its licence travels with the site.
  for (const [from, to] of [['LICENSE', 'LICENSE.txt'], ['THIRD_PARTY_NOTICES.md', 'THIRD_PARTY_NOTICES.txt']]) cpSync(path.join(base, from), path.join(out, to));
  writeFileSync(path.join(out, 'index.html'), page(demos));
  return demos;
}

const page = (demos) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>scenewright demos</title>
<style>
body{margin:0;padding:48px 24px;background:#14171c;color:#e9ebef;font:16px/1.5 system-ui,sans-serif}
main{max-width:1080px;margin:auto}h1{margin:0 0 8px}p{margin:0 0 32px;color:#aab2bf}a{color:inherit}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:24px}
footer{margin-top:40px;font-size:13px;color:#aab2bf}
.grid a{text-decoration:none}.grid img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;display:block;margin-bottom:8px}
</style></head><body><main>
<h1>scenewright demos</h1>
<p>Scenes built with the <a href="https://github.com/hieugi/scenewright">scenewright</a> skills. Some take a few seconds to load.</p>
<div class="grid">
${demos.map((d) => `<a href="${d.id}/"><img src="${d.id}/screenshot.jpg" alt="" loading="lazy">${esc(d.title)}</a>`).join('\n')}
</div>
<footer><a href="LICENSE.txt">License</a> · <a href="THIRD_PARTY_NOTICES.txt">Third-party notices</a></footer>
</main></body></html>
`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) { console.error('usage: build-site.mjs <out folder>'); process.exit(2); }
  console.log(`${build(path.resolve(out)).length} demos → ${out}`);
}
