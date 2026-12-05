// Frame metrics with PASS/WARN gates and fix hints. Pure Node (no browser): node measure.mjs ...
//
//   node measure.mjs shots/*.png                          table per frame against the "day" gates
//   node measure.mjs a.png b.png --compact                one row per frame (compare passes or variants)
//   node measure.mjs frame.png --target target.png        + target values, tol checks, palette distance, missing colours
//   node measure.mjs new.png --target base.png            same, used as a regression check against an approved baseline
//   node measure.mjs frame.png --palette "#aabbcc,#ddeeff" palette distance to a written palette (style card)
//   node measure.mjs night.png --profile night            profiles: day (default), night, flat (UI, print, flat 2D)
//   node measure.mjs approved/*.png --calibrate > my.json ranges from approved frames; then: --ranges my.json
//   node measure.mjs --dump-ranges day > my.json          copy the gates, edit, then --ranges my.json
//   node measure.mjs frame.png --json out.json --strict   JSON too; exit 1 when any gate WARNs
//
// A PASS means "not obviously off", never "looks good": metrics see exposure, colour, lens and how busy a frame is;
// they do not see shapes, construction or composition. See references/verify-gates.md §8.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readPNG } from './lib/png.mjs';
import { measure, loadRanges, check, calibrate, paletteDistance, paletteFromHexes, PROFILES } from './lib/measure-core.mjs';

const VALUED = new Set(['profile', 'target', 'palette', 'ranges', 'json', 'work', 'dump-ranges']);
const flags = {}, files = [];
for (let i = 0, a = process.argv.slice(2); i < a.length; i++) {
  if (!a[i].startsWith('--')) { files.push(a[i]); continue; }
  const [k, v] = a[i].slice(2).split(/=(.*)/s);
  flags[k] = v ?? (VALUED.has(k) && a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true);
}
const opt = (k, d = null) => flags[k] ?? d;
const profile = opt('profile', 'day');
if (opt('dump-ranges')) { const p = typeof opt('dump-ranges') === 'string' ? opt('dump-ranges') : files[0] || profile; console.log(JSON.stringify(PROFILES[p] ?? PROFILES.day, null, 2)); process.exit(0); }
if (!files.length) { console.error('usage: node measure.mjs <frame.png...> [--target t.png | --palette "#hex,..."] [--profile day|night|flat] [--ranges r.json] [--compact] [--json out.json] [--strict] [--calibrate] [--work 540]'); process.exit(2); }

const work = +opt('work', 540);
const ranges = loadRanges(profile, opt('ranges') ? JSON.parse(readFileSync(opt('ranges'), 'utf8')) : null);
const results = files.map((f) => ({ file: f, ...measure(readPNG(f), { work }) }));

if (opt('calibrate')) { console.log(JSON.stringify(calibrate(results.map((r) => r.metrics), profile, `calibrated from: ${files.map((f) => path.basename(f)).join(', ')}`), null, 2)); process.exit(0); }

let target = null, written = false;
if (typeof opt('target') === 'string') target = { file: opt('target'), ...measure(readPNG(opt('target')), { work }) };
const refPal = target ? target.extra.palette : opt('palette') ? (written = true, paletteFromHexes(opt('palette'))) : null;
for (const r of results) {
  if (refPal) { const d = paletteDistance(r.extra.palette, refPal, written); r.metrics.paletteDE = d.paletteDE; r.metrics.paletteWorst = d.paletteWorst; r.missing = d.missing; }
  r.rows = check(r.metrics, ranges, target?.metrics);
  r.warn = r.rows.filter((x) => x.status === 'WARN').length;
}

const fmt = (v, f) => (v == null ? '-' : f === 's' ? v : typeof v === 'number' ? v.toFixed(f) : String(v));
if (opt('compact')) {
  const cols = ['lumaP5', 'lumaP50', 'lumaP95', 'satMean', 'chromaP95', 'shadowHex', 'shadowWarmth', 'cornerCentre', 'focusHeight', 'dofSpread', 'grainRms', 'flatPct', 'edgeDensity', 'localContrast', 'paletteDE'];
  console.log(['frame', ...cols, 'WARN'].join('\t'));
  if (target) console.log([`[target] ${path.basename(target.file)}`, ...cols.map((c) => fmt(target.metrics[c], 3)), ''].join('\t'));
  for (const r of results) console.log([path.basename(r.file), ...cols.map((c) => { const row = r.rows.find((x) => x.metric === c); return fmt(r.metrics[c], row?.fmt ?? 3) + (row?.status === 'WARN' ? '!' : ''); }), r.warn].join('\t'));
} else {
  for (const r of results) {
    console.log(`\n== ${r.file}  (profile ${profile}, work size ${r.extra.workSize.join('x')}${target ? `, target ${path.basename(target.file)}` : ''})`);
    for (const x of r.rows) {
      if (x.status === 'info' && x.value == null) continue;
      const range = x.min != null || x.max != null ? `[${x.min ?? ''}..${x.max ?? ''}]` : '';
      console.log(`${x.status.padEnd(5)} ${x.metric.padEnd(16)} ${fmt(x.value, x.fmt).padStart(9)} ${range.padEnd(14)} ${target ? 'target ' + fmt(x.target, x.fmt) : ''} ${x.note}`);
    }
    console.log(`palette: ${r.extra.palette.map((c) => `${c.hex} ${Math.round(c.share * 100)}%`).join('  ')}`);
    if (r.missing?.length) console.log(`target colours missing (dE > 10): ${r.missing.map((m) => `${m.hex} ${Math.round(m.share * 100)}% (nearest ${m.nearest}, dE ${m.dE})`).join('; ')}`);
    console.log(`${r.warn} WARN`);
  }
}
const json = opt('json');
if (json) { const out = JSON.stringify({ profile, target: target && { file: target.file, metrics: target.metrics }, results: results.map(({ rows, ...r }) => ({ ...r, gates: rows.map(({ fmt: _f, ...x }) => x) })) }, null, 2); if (json === '-' || json === true) console.log(out); else writeFileSync(json, out + '\n'); }
process.exit(opt('strict') && results.some((r) => r.warn) ? 1 : 0);
