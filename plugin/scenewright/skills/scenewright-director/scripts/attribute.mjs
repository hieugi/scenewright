// Which layer owns a pixel: hide one group at a time at a fixed t, re-render, and report how much each given point
// changes. A dark seam, a halo or a stray bright spot belongs to the group whose hiding changes it most: fix that owner,
// not the symptom (a seam can come from the ground, the fog pass or the object on it, and they look the same).
//
// Usage: tb-run.sh attribute.mjs <url> <t> x,y [x,y ...] [--groups=name1,name2] [--root=<object name>] [--dom=<selector>]
//        [--radius=1] [--size=960x540] [--query=a=1&b=2] [--out=dir] [--json]
// Groups: Three.js objects by name (--groups), else the children of --root, else the scene's direct children (a page
// built per conventions.md gives its modules named groups). --dom=<selector> hides DOM layers instead (each matching
// element, visibility: hidden): the text and buttons over a canvas. Points are in CSS pixels of the screenshot.
// Control: the frame is rendered twice with nothing hidden; a difference there means the page is not deterministic at t
// (fix that first: ?manual=1 + __renderAt, CSS seek), and owners below it are noise.
// Page contract (references/conventions.md): ?manual=1, window.__renderAt(t, warm), window.__ctx = { scene, camera }.
// Prints owners per point (|Δluma| ≥ 2 levels, largest first). Exit 0, 2 usage or missing contract, 3 page errors,
// 4 the control is not deterministic.
// Approach from video-to-css (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-css), `diagnose.mjs attribute`;
// written anew for Three.js scenes.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePNG, writePNG } from './lib/png.mjs';
import { seekCss, warmCss } from './lib/css-seek.mjs';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const [url0, tArg, ...pts] = args.filter((a) => !a.startsWith('--'));
const points = pts.map((p) => p.split(',').map(Number));
if (!url0 || !Number.isFinite(+tArg) || !points.length || points.some((p) => p.length !== 2 || p.some((v) => !Number.isFinite(v)))) {
  console.error('usage: attribute.mjs <url> <t> x,y [x,y ...] [--groups=a,b] [--root=name] [--dom=selector] [--radius=1]'); process.exit(2);
}
const t = +tArg, radius = +opt('radius', 1), [W, H] = opt('size', '960x540').split('x').map(Number), dom = opt('dom', '');
const base = /^https?:\/\//.test(url0) ? url0 : 'file://' + path.resolve(url0), q = opt('query', '');
const url = base + (base.includes('?') ? '&' : '?') + 'manual=1' + (q ? '&' + q : '');

const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } }), errors = [];
p.on('pageerror', (e) => errors.push(e.message));
const quit = async (code, msg) => { if (msg) console.error(msg); await b.close(); process.exit(code); };
await p.goto(url, { timeout: 120000 });
await p.waitForFunction(() => window.__ready && typeof window.__renderAt === 'function', null, { timeout: 240000 })
  .catch(() => quit(2, 'page lacks ?manual=1 + window.__renderAt'));

const luma = (im, x, y) => { const i = (y * im.width + x) * 3; return 0.2126 * im.data[i] + 0.7152 * im.data[i + 1] + 0.0722 * im.data[i + 2]; };
let shotN = 0;
const sample = async (label) => {
  await p.evaluate((t) => window.__renderAt(t, 3), t); await seekCss(p, t);
  const im = decodePNG(await p.screenshot({ animations: 'allow' }));
  if (opt('out', '')) { mkdirSync(opt('out', ''), { recursive: true }); writePNG(path.join(opt('out', ''), `${String(shotN++).padStart(2, '0')}-${label.replace(/[^\w.-]+/g, '_')}.png`), im); }
  return points.map(([x, y]) => {
    let s = 0, n = 0;
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
      s += luma(im, Math.min(im.width - 1, Math.max(0, Math.round(x + dx))), Math.min(im.height - 1, Math.max(0, Math.round(y + dy)))); n++;
    }
    return s / n;
  });
};

await p.evaluate((t) => window.__renderAt(t, 3), t); await warmCss(p, t);
let layers;
if (dom) {
  layers = await p.evaluate((sel) => [...document.querySelectorAll(sel)].map((el, i) => { el.setAttribute('data-sw-attr', String(i)); return el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).trim().split(/\s+/).join('.') : ''}`; }), dom);
  await p.addStyleTag({ content: '[data-sw-attr][data-sw-hidden]{visibility:hidden!important}' });
} else {
  layers = await p.evaluate(({ groups, root }) => {
    const ctx = window.__ctx; if (!ctx?.scene) return null;
    let objs;
    if (groups) objs = groups.split(',').map((n) => ctx.scene.getObjectByName(n) || n);
    else if (root) { const r = ctx.scene.getObjectByName(root); objs = r ? r.children : [root]; }
    else objs = ctx.scene.children;
    const missing = objs.filter((o) => typeof o === 'string'); if (missing.length) return { missing };
    window.__swAttr = objs.filter((o) => o.visible);
    return window.__swAttr.map((o, i) => o.name || `${o.type}#${i}`);
  }, { groups: opt('groups', ''), root: opt('root', '') });
  if (!layers) await quit(2, 'page lacks window.__ctx = { scene, camera } (or use --dom=<selector>)');
  if (layers.missing) await quit(2, `no object named: ${layers.missing.join(', ')}`);
}
const set = (i, hidden) => p.evaluate(([i, hidden, dom]) => {
  if (dom) { const el = document.querySelector(`[data-sw-attr="${i}"]`); if (hidden) el.setAttribute('data-sw-hidden', ''); else el.removeAttribute('data-sw-hidden'); }
  else window.__swAttr[i].visible = !hidden;
}, [i, hidden, !!dom]);

const baseVals = await sample('base'), again = await sample('control');
const noise = Math.max(...baseVals.map((v, k) => Math.abs(v - again[k])));
const results = [];
for (let i = 0; i < layers.length; i++) {
  await set(i, true); const v = await sample(`hide-${layers[i]}`); await set(i, false);
  results.push({ layer: layers[i], delta: v.map((x, k) => +(x - baseVals[k]).toFixed(1)) });
}
const byPoint = points.map((pt, k) => ({ point: pt, base: +baseVals[k].toFixed(1),
  owners: results.map((r) => ({ layer: r.layer, delta: r.delta[k] })).filter((r) => Math.abs(r.delta) >= Math.max(2, 2 * noise)).sort((a, c) => Math.abs(c.delta) - Math.abs(a.delta)) }));
const report = { t, layers: layers.length, controlNoise: +noise.toFixed(2), byPoint };
if (args.includes('--json')) console.log(JSON.stringify(report));
else {
  console.log(`t ${t}: ${layers.length} ${dom ? 'DOM layers' : 'groups'} hidden one at a time; control noise ${report.controlNoise} levels`);
  for (const r of byPoint) console.log(`(${r.point}) luma ${r.base}: ${r.owners.length ? r.owners.map((o) => `${o.layer} ${o.delta > 0 ? '+' : ''}${o.delta}`).join(', ') : 'no single owner (several layers together, or the background)'}`);
}
await b.close();
if (errors.length) { console.error(`${errors.length} page error(s): ${errors[0]}`); process.exit(3); }
if (noise > 0.5) { console.error('control: the same frame rendered twice differs; make the page deterministic at t first'); process.exit(4); }
