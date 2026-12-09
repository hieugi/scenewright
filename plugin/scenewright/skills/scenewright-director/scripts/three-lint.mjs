// Static Three.js API lint, no browser (references/verify-gates.md §8): APIs removed, renamed or misused, judged against
// the release each page pins. Rules: lib/three-lint-core.mjs.
//
//   node three-lint.mjs <page dir or file> [more ...] [--three=170] [--target=186] [--notes] [--json]
//
// A page = a folder with an index.html, plus every .js/.mjs file under it (one renderer, one composer per page); a lone
// file is its own page. The pinned release is read from the page (importmap, CDN URL, package.json) unless --three is
// given; with none found, the newest known release (r186) is assumed and said. --target shows what an upgrade breaks.
// Notes (changes after the pinned release) print only with --notes or --target. Exit 0 no error, 1 errors, 2 usage.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { lintPage } from './lib/three-lint-core.mjs';

const args = process.argv.slice(2), opt = (k) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
const rel = (v) => (v == null ? null : Number(String(v).replace(/^0\./, '').split('.')[0].replace(/^r/, '')));
const json = args.includes('--json'), release = rel(opt('three')), target = rel(opt('target')), notes = args.includes('--notes') || target != null;
const roots = args.filter((a) => !a.startsWith('--'));
if (!roots.length || (release != null && !(release > 100)) || (target != null && !(target > 100))) {
  console.error('usage: node three-lint.mjs <page dir or file> [...] [--three=170] [--target=186] [--notes] [--json]'); process.exit(2);
}
const EXT = /\.(?:m?js|html?)$/i;
function* walk(p) {
  for (const name of readdirSync(p)) {
    if (name === 'node_modules' || name === 'vendor' || name.startsWith('.')) continue;
    const q = path.join(p, name);
    if (statSync(q).isDirectory()) yield* walk(q); else if (EXT.test(name) && !/\.min\.js$/.test(name)) yield q;
  }
}
// pages: each folder that holds an index.html owns the files below it; other files are pages of their own
function pages(root) {
  if (statSync(root).isFile()) return [[root]];
  const out = [], owned = new Set();
  const dirs = [root, ...[...walkDirs(root)]].filter((d) => existsSync(path.join(d, 'index.html'))).sort((a, b) => b.length - a.length);
  for (const d of dirs) { const fs = [...walk(d)].filter((f) => !owned.has(f)); fs.forEach((f) => owned.add(f)); if (fs.length) out.push(fs); }
  for (const f of walk(root)) if (!owned.has(f)) out.push([f]);
  return out;
}
function* walkDirs(p) { for (const name of readdirSync(p)) { if (name === 'node_modules' || name.startsWith('.')) continue; const q = path.join(p, name); if (statSync(q).isDirectory()) { yield q; yield* walkDirs(q); } } }

const all = [], pins = [];
for (const r of roots) for (const files of pages(r)) {
  const res = lintPage(files.map((f) => ({ name: f, code: readFileSync(f, 'utf8') })), { release, target });
  const index = files.find((f) => /index\.html?$/.test(f));
  pins.push({ page: index ? path.dirname(index) : files[0], isPage: !!index, pinned: release ?? res.pinned, assumed: release == null ? res.assumed : null });
  all.push(...res.findings);
}
const shown = all.filter((x) => notes || x.severity !== 'note'), errors = shown.filter((x) => x.severity === 'error').length;
const warnings = shown.filter((x) => x.severity === 'warning').length, noteN = all.filter((x) => x.severity === 'note').length;
if (json) console.log(JSON.stringify({ errors, warnings, notes: noteN, pages: pins, findings: shown }, null, 1));
else {
  for (const x of shown) console.log(`${x.file}:${x.line}  ${x.severity}  ${x.rule}  ${x.msg}`);
  const assumed = pins.filter((p) => p.assumed && p.isPage);
  if (assumed.length) console.log(`no pinned three release found in ${assumed.length} page(s); assumed r${assumed[0].assumed}: pin one (scenewright-procedural threejs.md §2)`);
  console.log(`${errors} error(s), ${warnings} warning(s)${notes ? '' : `, ${noteN} note(s) for later releases (--notes)`}`);
}
process.exit(errors ? 1 : 0);
