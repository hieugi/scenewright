#!/usr/bin/env node
// Build the static site of the live demos: node scripts/build-site.mjs <out folder>
// Only what a demo page needs is copied (page, code, assets, picture); notes, briefs and build tools stay out.
// Then every local reference in the copied pages, scripts and styles is checked, so a file the site lacks fails the build
// (and CI, through tests/build-site.test.mjs) instead of a 404 after deploying.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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

// ── Reference check ──────────────────────────────────────────────────────────────────────────────────────────────
// What a page or script names with a literal string: <script src>, <link href>, <img src>, <a href>, CSS url(), static and
// dynamic import, new URL(x, import.meta.url), new Worker(x), fetch(x). Names built at run time are not seen.
const stripComments = (js) => js.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

export function refsInJs(code) {
  const js = stripComments(code), out = [];
  const add = (re, kind) => { for (const m of js.matchAll(re)) out.push({ ref: m[2], kind }); };
  add(/^\s*(?:import|export)\b[^;'"`]*?\bfrom\s*(['"])([^'"]+)\1/gm, 'module');
  add(/^\s*import\s*(['"])([^'"]+)\1/gm, 'module');
  add(/\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g, 'module');
  add(/\bnew\s+URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g, 'file');
  add(/\bnew\s+(?:Shared)?Worker\(\s*(['"])([^'"]+)\1/g, 'page');
  add(/\bfetch\(\s*(['"])([^'"]+)\1/g, 'page');
  add(/\bimport\s*\(\s*(`)([^`$]+)\1\s*\)/g, 'module');
  // a plain string that reads as a file of the demo (a model handed to a loader): loaders resolve it against the page
  add(/(['"`])((?:\.\/)?(?:assets|js)\/[^'"`\s$]+\.[A-Za-z0-9]{1,5})\1/g, 'page');
  // names put together at run time cannot be checked here: counted, so the report says what it did not see
  for (const m of js.matchAll(/\b(?:import|fetch|new\s+URL|new\s+(?:Shared)?Worker)\s*\(\s*`[^`]*\$\{/g)) out.push({ ref: m[0], kind: 'dynamic' });
  return out;
}

export function refsInCss(css) {
  return [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => ({ ref: m[2], kind: 'file' }));
}

export function refsInHtml(html) {
  const out = [], imports = {};
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const type = (attrs.match(/\btype=["']([^"']*)["']/i) || [])[1]?.toLowerCase() ?? '';
    if (type === 'importmap') {
      const map = JSON.parse(body).imports || {};
      Object.assign(imports, map);
      for (const v of Object.values(map)) out.push({ ref: v, kind: 'file' });
    } else if (!/\bsrc=/i.test(attrs) && ['', 'module', 'text/javascript'].includes(type)) {
      // inline code resolves against the page, like the page's own tags
      out.push(...refsInJs(body).map((r) => ({ ...r, kind: r.kind === 'module' ? 'module' : 'file' })));
    }
  }
  const tags = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, (m) => m.slice(0, m.indexOf('>') + 1));
  for (const m of tags.matchAll(/<(?:script|img|source|audio|video|link|a|iframe)\b[^>]*?\s(?:src|href)=(["'])([^"']*)\1/gi)) out.push({ ref: m[2], kind: 'file' });
  for (const m of tags.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>|\sstyle=(["'])([^"']*)\2/gi)) out.push(...refsInCss(m[1] ?? m[3]));
  return { refs: out, imports };
}

const external = (r) => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|$)/i.test(r);
const bareAllowed = (r, imports) => Object.keys(imports).some((k) => r === k || (k.endsWith('/') && r.startsWith(k)));

// Problems for one demo folder of a built site. `ignored(rel)` says whether git ignores demos/<id>/<rel>: such a file is
// kept out on purpose (a model each user downloads), so a reference to it is reported as local-only, not as an error.
export function checkDemo(dir, ignored = () => false) {
  const problems = [], localOnly = [], dynamic = [];
  const page = path.join(dir, 'index.html');
  const { imports } = refsInHtml(readFileSync(page, 'utf8'));
  const files = (function walk(d) { return readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])); })(dir);
  for (const f of files) {
    const text = /\.(html|m?js|css)$/.test(f) ? readFileSync(f, 'utf8') : null;
    if (text === null) continue;
    const refs = f.endsWith('.html') ? refsInHtml(text).refs : f.endsWith('.css') ? refsInCss(text) : refsInJs(text);
    const at = path.relative(dir, f);
    for (const { ref, kind } of refs) {
      if (kind === 'dynamic') { dynamic.push(at); continue; }
      if (external(ref)) continue;
      const clean = decodeURIComponent(ref.replace(/[?#].*$/, ''));
      if (kind === 'module' && !/^\.{0,2}\//.test(clean)) {
        if (!bareAllowed(clean, imports)) problems.push(`${at}: "${ref}" is a bare import the page's import map does not define`);
        continue;
      }
      if (clean.startsWith('/')) { problems.push(`${at}: "${ref}" starts at the site root; the demos live under /<repo>/, use a relative path`); continue; }
      const target = path.resolve(kind === 'page' || f.endsWith('.html') ? dir : path.dirname(f), clean);
      const rel = path.relative(dir, target);
      if (rel.startsWith('..') || path.isAbsolute(rel)) { problems.push(`${at}: "${ref}" points outside the demo folder; copy the file into js/ or assets/`); continue; }
      if (existsSync(target) && (statSync(target).isFile() || existsSync(path.join(target, 'index.html')))) continue;
      if (ignored(rel)) { localOnly.push(rel); continue; }
      problems.push(`${at}: "${ref}" is not on the site (only tracked files in index.html, js/, assets/ and screenshot.jpg are copied; .md is not)`);
    }
  }
  return { problems: [...new Set(problems)], localOnly: [...new Set(localOnly)], dynamic: [...new Set(dynamic)] };
}

export function checkSite(out, base = root) {
  const report = {};
  for (const { id } of demoList(base)) {
    const ignored = (rel) => {
      try { execFileSync('git', ['check-ignore', '-q', `demos/${id}/${rel}`], { cwd: base }); return true; } catch { return false; }
    };
    report[id] = checkDemo(path.join(out, id), ignored);
  }
  return report;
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
  const demos = build(path.resolve(out));
  const report = checkSite(path.resolve(out));
  let bad = 0;
  for (const [id, { problems, localOnly, dynamic }] of Object.entries(report)) {
    for (const p of problems) { console.error(`${id}/${p}`); bad++; }
    if (localOnly.length) console.log(`${id}: not published on purpose (git-ignored): ${localOnly.join(', ')}`);
    if (dynamic.length) console.log(`${id}: names built at run time, not checked: ${dynamic.join(', ')}`);
  }
  if (bad) { console.error(`${bad} reference(s) a visitor would get as 404`); process.exit(1); }
  console.log(`${demos.length} demos → ${out}, every local reference found`);
}
