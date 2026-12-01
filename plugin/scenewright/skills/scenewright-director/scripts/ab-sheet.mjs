// Blind A/B sheet for an image critic: one PNG on neutral grey, images labelled A, B, C... only, the answer key in a
// separate file. Pure Node (no browser), byte-identical on re-runs. Idea and layout after papercraft's
// scripts/ab_sheet.py (https://github.com/xikhar/papercraft, MIT, (c) 2026 Shikhar).
//
//   node ab-sheet.mjs old.png new.png --out ab/sheet_01.png              regression pair (which is better? or "same")
//   node ab-sheet.mjs --ref target.png render.png --out ab/sheet_02.png  reference + candidates (which is the original?)
//   node ab-sheet.mjs a.png b.png c.png d.png --out ab/grid.png --cols 2
//   node ab-sheet.mjs old.png new.png --out ab/edges.png --crop 0.42,0.45,0.12,0.12 --crop 0.7,0.3,0.1,0.1 --nearest
//   node ab-sheet.mjs old.png new.png --out deliver/side.png --reveal    labelled with file names, fixed order (people)
//
// --crop X,Y,W,H: fractions (0..1) of each image, or pixels of the first image when any value > 1. Each crop adds a row
// of the same region of every image, enlarged to --crop-height (default half the panel height); --nearest keeps hard
// pixels. Crops only show the same content when all images share their framing (same camera and aspect).
// Blindness: no names, no title on the sheet; order shuffled from a seed (default: hash of the input files, so the same
// inputs give the same order). Key: --key, default <sheet dir>/keys/<sheet name>.json. Keep keys and file names away
// from the critic (it sees the sheet path: name sheets neutrally, sheet_07.png, never new_vs_old.png).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { readPNG, writePNG, resize, crop } from './lib/png.mjs';

const VALUED = new Set(['ref', 'out', 'cols', 'crop', 'crop-height', 'height', 'seed', 'key']);
const flags = { crop: [] }, files = [];
for (let i = 0, a = process.argv.slice(2); i < a.length; i++) {
  if (!a[i].startsWith('--')) { files.push(a[i]); continue; }
  const [k, v0] = a[i].slice(2).split(/=(.*)/s), v = v0 ?? (VALUED.has(k) ? a[++i] : true);
  if (k === 'crop') flags.crop.push(v); else flags[k] = v;
}
if (!flags.out || files.length + (flags.ref ? 1 : 0) < 2) { console.error('usage: node ab-sheet.mjs [--ref target.png] <img...> --out sheet.png [--cols N] [--crop X,Y,W,H]... [--nearest] [--height 480] [--seed S] [--key k.json] [--reveal]'); process.exit(2); }

const inputs = [...(flags.ref ? [{ file: flags.ref, role: 'reference' }] : []), ...files.map((f) => ({ file: f, role: 'candidate' }))];
for (const it of inputs) { const buf = readFileSync(it.file); it.sha = createHash('sha256').update(buf).digest('hex'); it.img = readPNG(it.file); }
const reveal = !!flags.reveal;
let seedStr = String(flags.seed ?? createHash('sha256').update(inputs.map((i) => i.sha).join('')).digest('hex').slice(0, 16));
let s = parseInt(createHash('sha256').update(seedStr).digest('hex').slice(0, 8), 16);
const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const order = inputs.map((_, i) => i);
if (!reveal) for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }

// layout: panels at equal height, label strip above each, crop rows below
const PH = +(flags.height ?? 480), cols = +(flags.cols ?? order.length), CH = +(flags['crop-height'] ?? Math.round(PH / 2)), GAP = 12, STRIP = 34;
const panels = order.map((i) => { const im = inputs[i].img; return resize(im, Math.max(1, Math.round((im.width * PH) / im.height)), PH); });
const first = inputs[0].img;
const crops = flags.crop.map((spec) => {
  let [x, y, w, h] = spec.split(',').map(Number);
  if ([x, y, w, h].some((v) => v > 1)) { x /= first.width; y /= first.height; w /= first.width; h /= first.height; }
  return order.map((i) => { const im = inputs[i].img, c = crop(im, x * im.width, y * im.height, w * im.width, h * im.height); return resize(c, Math.max(1, Math.round((c.width * CH) / c.height)), CH, !!flags.nearest); });
});
const cellW = Math.max(...panels.map((p) => p.width), ...crops.flat().map((c) => c.width)), rows = Math.ceil(order.length / cols);
const cellH = STRIP + PH + crops.length * (CH + GAP);
const W = cols * cellW + (cols + 1) * GAP, H = rows * cellH + (rows + 1) * GAP, data = new Uint8Array(W * H * 3).fill(128);
const blit = (img, ox, oy) => { for (let y = 0; y < img.height; y++) data.set(img.data.subarray(3 * y * img.width, 3 * (y + 1) * img.width), 3 * ((oy + y) * W + ox)); };
const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data.set(c, 3 * (y * W + x)); };

// 5x7 bitmap font (uppercase, digits, a few marks), drawn at scale 3
const FONT = { A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E11101711110F', H: '1111111F111111', I: '0E04040404040E', J: '0702020202120C', K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11191513111111', O: '0E11111111110E', P: '1E11111E101010', Q: '0E111111151209', R: '1E11111E141211', S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E', V: '11111111110A04', W: '11111115151B11', X: '11110A040A1111', Y: '11110A04040404', Z: '1F01020408101F', 0: '0E11131519110E', 1: '040C040404040E', 2: '0E11010204081F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E', 6: '0608101E11110E', 7: '1F010204080808', 8: '0E11110E11110E', 9: '0E11110F01020C', '-': '0000001F000000', _: '0000000000001F', '.': '00000000000C0C', ' ': '00000000000000', '/': '01010204081010' };
const text = (str, x0, y0, sc = 3, maxW = Infinity) => {
  let x = x0;
  for (const ch of String(str).toUpperCase()) {
    if (x + 6 * sc > x0 + maxW) break;
    const g = FONT[ch] ?? FONT['-'];
    for (let r = 0; r < 7; r++) { const bits = parseInt(g.slice(2 * r, 2 * r + 2), 16); for (let c = 0; c < 5; c++) if (bits & (16 >> c)) rect(x + c * sc, y0 + r * sc, sc, sc, [245, 245, 245]); }
    x += 6 * sc;
  }
};
const labels = order.map((_, k) => String.fromCharCode(65 + k));
order.forEach((i, k) => {
  const cx = GAP + (k % cols) * (cellW + GAP), cy = GAP + Math.floor(k / cols) * (cellH + GAP);
  rect(cx, cy, cellW, STRIP - 4, [96, 96, 96]);
  text(reveal ? `${labels[k]} ${path.basename(inputs[i].file, '.png')}` : labels[k], cx + 8, cy + 6, 3, cellW - 16);
  blit(panels[k], cx + Math.floor((cellW - panels[k].width) / 2), cy + STRIP);
  crops.forEach((row, r) => blit(row[k], cx + Math.floor((cellW - row[k].width) / 2), cy + STRIP + PH + GAP + r * (CH + GAP)));
});
mkdirSync(path.dirname(path.resolve(flags.out)), { recursive: true });
writePNG(flags.out, { width: W, height: H, data });
const key = { sheet: path.basename(flags.out), seed: seedStr, reveal, labels: Object.fromEntries(order.map((i, k) => [labels[k], { file: inputs[i].file, role: inputs[i].role, sha256: inputs[i].sha }])), crops: flags.crop };
const keyFile = flags.key ?? path.join(path.dirname(flags.out), 'keys', path.basename(flags.out).replace(/\.png$/i, '') + '.json');
if (!reveal) { mkdirSync(path.dirname(keyFile), { recursive: true }); writeFileSync(keyFile, JSON.stringify(key, null, 2) + '\n'); }
console.log(`${flags.out} (${W}x${H}, ${order.length} images${crops.length ? `, ${crops.length} crop row(s)` : ''})${reveal ? '' : `; key: ${keyFile}`}`);
