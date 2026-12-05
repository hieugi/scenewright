// pixel-font.js — a 5x7 bitmap font and pixel icons written as strings, drawn crisp at whole-number scales.
// Glyph data and drawing adapted from an isometric tower-defense case study; free to use.
// Runs in the browser (Canvas 2D) and in Node 22+ (the layout and rasterising functions need no canvas).
//
// Glyph format: rows joined by '/', '#' = ink, '.' = empty. An optional 'N:' prefix moves the glyph N rows down
// inside the LINE-row cell (lower case, punctuation). Cap height is CAP rows; rows CAP..LINE-1 hold descenders.
// Only ASCII plus a few symbols are included: add precomposed glyphs to GLYPHS for other scripts (capitals start at
// row 0, so accented capitals need LINE raised and every glyph shifted down one or two rows).

export const LINE = 9, CAP = 7, GAP = 1, SPACE_W = 3;

export const GLYPHS = {
  '!': '#/#/#/#/#/./#',
  '"': '#.#/#.#',
  '#': '.#.#./.#.#./#####/.#.#./#####/.#.#./.#.#.',
  '$': '..#../.####/#.#../.###./..#.#/####./..#..',
  '%': '##.../##..#/...#./..#../.#.../#..##/...##',
  '&': '.##../#..#./#.#../.#.../#.#.#/#..#./.##.#',
  "'": '#/#',
  '(': '.#/#./#./#./#./#./.#',
  ')': '#./.#/.#/.#/.#/.#/#.',
  '*': '1:#.#/.#./#.#',
  '+': '2:.#./###/.#.',
  ',': '5:.#/.#/#.',
  '-': '3:###',
  '.': '6:#',
  '/': '..#/..#/.#./.#./.#./#../#..',
  '0': '.###./#...#/#..##/#.#.#/##..#/#...#/.###.',
  '1': '..#../.##../..#../..#../..#../..#../.###.',
  '2': '.###./#...#/....#/...#./..#../.#.../#####',
  '3': '.###./#...#/....#/..##./....#/#...#/.###.',
  '4': '...#./..##./.#.#./#..#./#####/...#./...#.',
  '5': '#####/#..../####./....#/....#/#...#/.###.',
  '6': '..##./.#.../#..../####./#...#/#...#/.###.',
  '7': '#####/....#/...#./..#../..#../..#../..#..',
  '8': '.###./#...#/#...#/.###./#...#/#...#/.###.',
  '9': '.###./#...#/#...#/.####/....#/...#./.##..',
  ':': '2:#/././#',
  ';': '2:.#/../../.#/.#/#.',
  '<': '1:..#/.#./#../.#./..#',
  '=': '2:###/.../###',
  '>': '1:#../.#./..#/.#./#..',
  '?': '.###./#...#/....#/...#./..#../...../..#..',
  '@': '.###./#...#/#.###/#.#.#/#.###/#..../.###.',
  'A': '.###./#...#/#...#/#####/#...#/#...#/#...#',
  'B': '####./#...#/#...#/####./#...#/#...#/####.',
  'C': '.###./#...#/#..../#..../#..../#...#/.###.',
  'D': '####./#...#/#...#/#...#/#...#/#...#/####.',
  'E': '#####/#..../#..../####./#..../#..../#####',
  'F': '#####/#..../#..../####./#..../#..../#....',
  'G': '.###./#...#/#..../#.###/#...#/#...#/.###.',
  'H': '#...#/#...#/#...#/#####/#...#/#...#/#...#',
  'I': '###/.#./.#./.#./.#./.#./###',
  'J': '...#/...#/...#/...#/...#/#..#/.##.',
  'K': '#...#/#..#./#.#../##.../#.#../#..#./#...#',
  'L': '#.../#.../#.../#.../#.../#.../####',
  'M': '#...#/##.##/#.#.#/#.#.#/#...#/#...#/#...#',
  'N': '#...#/#...#/##..#/#.#.#/#..##/#...#/#...#',
  'O': '.###./#...#/#...#/#...#/#...#/#...#/.###.',
  'P': '####./#...#/#...#/####./#..../#..../#....',
  'Q': '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#',
  'R': '####./#...#/#...#/####./#.#../#..#./#...#',
  'S': '.###./#...#/#..../.###./....#/#...#/.###.',
  'T': '#####/..#../..#../..#../..#../..#../..#..',
  'U': '#...#/#...#/#...#/#...#/#...#/#...#/.###.',
  'V': '#...#/#...#/#...#/#...#/#...#/.#.#./..#..',
  'W': '#...#/#...#/#...#/#.#.#/#.#.#/#.#.#/.#.#.',
  'X': '#...#/#...#/.#.#./..#../.#.#./#...#/#...#',
  'Y': '#...#/#...#/.#.#./..#../..#../..#../..#..',
  'Z': '#####/....#/...#./..#../.#.../#..../#####',
  '[': '##/#./#./#./#./#./##',
  '\\': '#../#../.#./.#./.#./..#/..#',
  ']': '##/.#/.#/.#/.#/.#/##',
  '^': '.#./#.#',
  '_': '7:####',
  '`': '#./.#',
  'a': '2:.###./....#/.####/#...#/.####',
  'b': '#..../#..../####./#...#/#...#/#...#/####.',
  'c': '2:.###/#.../#.../#.../.###',
  'd': '....#/....#/.####/#...#/#...#/#...#/.####',
  'e': '2:.###./#...#/#####/#..../.###.',
  'f': '..##/.#../####/.#../.#../.#../.#..',
  'g': '2:.####/#...#/#...#/#...#/.####/....#/.###.',
  'h': '#..../#..../####./#...#/#...#/#...#/#...#',
  'i': '#/./#/#/#/#/#',
  'j': '..#/.../..#/..#/..#/..#/..#/..#/##.',
  'k': '#.../#.../#..#/#.#./##../#.#./#..#',
  'l': '#./#./#./#./#./#./.#',
  'm': '2:####./#.#.#/#.#.#/#.#.#/#.#.#',
  'n': '2:####./#...#/#...#/#...#/#...#',
  'o': '2:.###./#...#/#...#/#...#/.###.',
  'p': '2:####./#...#/#...#/#...#/####./#..../#....',
  'q': '2:.####/#...#/#...#/#...#/.####/....#/....#',
  'r': '2:#.##/##../#.../#.../#...',
  's': '2:.####/#..../.###./....#/####.',
  't': '1:.#../####/.#../.#../.#../..##',
  'u': '2:#...#/#...#/#...#/#...#/.####',
  'v': '2:#...#/#...#/#...#/.#.#./..#..',
  'w': '2:#...#/#...#/#.#.#/#.#.#/.#.#.',
  'x': '2:#...#/.#.#./..#../.#.#./#...#',
  'y': '2:#...#/#...#/#...#/#...#/.####/....#/.###.',
  'z': '2:#####/...#./..#../.#.../#####',
  '{': '..#/.#./.#./#../.#./.#./..#',
  '|': '#/#/#/#/#/#/#',
  '}': '#../.#./.#./..#/.#./.#./#..',
  '~': '2:.#.../#.#.#/...#.',
  '·': '3:#',
  '×': '3:#.#/.#./#.#',
  '←': '1:..#../.#.../#####/.#.../..#..',
  '→': '1:..#../...#./#####/...#./..#..',
  '↑': '..#../.###./#.#.#/..#../..#../..#../..#..',
  '↓': '..#../..#../..#../..#../#.#.#/.###./..#..',
  '–': '3:####',
  '…': '6:#.#.#',
};
export const UNKNOWN_SRC = '1:####/#..#/#..#/#..#/#..#/####';

// Icon palette: one character per colour; '.' or any unknown character is transparent.
export const PALETTE = {
  G: '#e8b04a', g: '#a8742a', Y: '#ffe2a0',
  B: '#e9dfc8', b: '#b9ad93',
  E: '#ff8a3c', e: '#c9481e', d: '#7a2a14',
  C: '#8fc7ff', c: '#4f86c6',
  S: '#9aa3b0', s: '#5b6472', k: '#353b49',
  W: '#8a6a48', w: '#5a4330',
  o: '#0b0d14',
  R: '#e5553c', r: '#8a2a20',
};

export const ICONS = {
  coin: [
    '..oooo..',
    '.oYYGGo.',
    'oYGGGGgo',
    'oYGgGGgo',
    'oGGgGGgo',
    'oGGGGggo',
    '.oGgggo.',
    '..oooo..',
  ],
  flame: [
    '....o...',
    '...oEo..',
    '...oEEo.',
    '..oEEEo.',
    '.oEEYEEo',
    'oEEYYEEo',
    'oEYYYYEo',
    'oeEYYEeo',
    '.oeEEeo.',
    '..oooo..',
  ],
  skull: [
    '..ooooo..',
    '.oBBBBBo.',
    'oBBBBBBBo',
    'oBooBooBo',
    'oBooBooBo',
    'oBBBoBBbo',
    '.oBBBBbo.',
    '.oBoBobo.',
    '..ooooo..',
  ],
  banner: [
    'S.......',
    'Wddddddd',
    'WeEEEEEe',
    'WeEEYEEe',
    'WeEYEYEe',
    'WeEEYEEe',
    'WeEEEEEe',
    'WeEe.eEe',
    'Wed...de',
    'W.......',
  ],
  hourglass: [
    'WWWWWWW',
    '.S...S.',
    '.SGGGS.',
    '..SGS..',
    '...S...',
    '..SGS..',
    '.S.G.S.',
    '.SGGGS.',
    'WWWWWWW',
  ],
  sound: [
    '...B......',
    '..BB...G..',
    'BBBB....G.',
    'BBBB.G..G.',
    'BBBB.G..G.',
    'BBBB....G.',
    '..bb...G..',
    '...b......',
  ],
  mute: [
    '...B......',
    '..BB......',
    'BBBB.e..e.',
    'BBBB..ee..',
    'BBBB..ee..',
    'BBBB.e..e.',
    '..bb......',
    '...b......',
  ],
  upgrade: [
    '....Y....',
    '...YGG...',
    '..YG.GG..',
    '.YG...GG.',
    '....G....',
    '...GGg...',
    '..GG.gg..',
    '.GG...gg.',
    '.........',
  ],
  sell: [
    '..ooooo..',
    '.oYYGGGo.',
    '.oYGgGGo.',
    '.oGGgGgo.',
    '.oGGGggo.',
    '..ooooo..',
    '..EEEEE..',
    '...EeE...',
    '....e....',
  ],
  helm: [
    '....E....',
    '..SSSSS..',
    '.SBSSSSs.',
    '.SSSSSSs.',
    '.SooSoos.',
    '.SS.S.ss.',
    '.SS.S.ss.',
    '..S...s..',
  ],
  hand: [
    '...oo....',
    '..oBBo...',
    '..oBBo...',
    '..oBBooo.',
    '..oBBbBbo',
    'ooBBBbBbo',
    'oBBBBBBBo',
    '.oBBBBbo.',
    '..ooooo..',
  ],
  star: [
    '..Y..',
    'YGGGG',
    '.GGG.',
    'GG.Gg',
    'G...g',
  ],
  starEmpty: [
    '..s..',
    'sssss',
    '.sss.',
    'ss.ss',
    's...s',
  ],
  heart: [
  '.oo.oo.',
  'oRRoRRo',
  'oRRRRRo',
  'oRRRRro',
  '.oRRro.',
  '..oro..',
  '...o...',
  ],
  heartEmpty: [
  '.oo.oo.',
  'osso.so',
  'os...so',
  'os...so',
  '.os.so.',
  '..oso..',
  '...o...',
  ],
};

// ------------------------------------------------------------ pure layout (no canvas)
export function parseGlyph(def) {
  let off = 0, s = def;
  if (s.length > 1 && s[1] === ':' && s[0] >= '0' && s[0] <= '9') { off = +s[0]; s = s.slice(2); }
  const rows = s.split('/');
  let w = 0;
  for (const r of rows) if (r.length > w) w = r.length;
  const bits = new Uint8Array(LINE); // one bit per column, bit 0 = left
  for (let i = 0; i < rows.length && off + i < LINE; i++) {
    let b = 0;
    for (let x = 0; x < rows[i].length; x++) if (rows[i][x] === '#') b |= 1 << x;
    bits[off + i] = b;
  }
  return { w, bits };
}

const glyphs = new Map([[' ', { w: SPACE_W, bits: new Uint8Array(LINE) }]]);
for (const ch in GLYPHS) glyphs.set(ch, parseGlyph(GLYPHS[ch]));
const UNKNOWN = parseGlyph(UNKNOWN_SRC);
export const glyphOf = (ch) => glyphs.get(ch) || UNKNOWN;
export const hasGlyph = (ch) => glyphs.has(ch);

// Width in font pixels (multiply by the draw scale for screen pixels).
export function measure(str) {
  let w = 0, n = 0;
  for (const ch of String(str)) { w += glyphOf(ch).w + GAP; n++; }
  return n ? w - GAP : 0;
}

// Rasterise a string to a 1-byte-per-pixel mask (1 = ink), width measure(str), height LINE.
export function rasterize(str) {
  const w = Math.max(1, measure(str)), mask = new Uint8Array(w * LINE);
  let x0 = 0;
  for (const ch of String(str)) {
    const g = glyphOf(ch);
    for (let r = 0; r < LINE; r++) {
      let b = g.bits[r], cx = 0;
      while (b) { if (b & 1) mask[r * w + x0 + cx] = 1; b >>= 1; cx++; }
    }
    x0 += g.w + GAP;
  }
  return { w, h: LINE, mask };
}

// Greedy word wrap in font pixels; a word wider than maxW is broken between characters.
export function wrap(str, maxW) {
  const lines = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word;
      if (measure(t) <= maxW) { line = t; continue; }
      if (line) lines.push(line);
      line = '';
      let piece = '';
      for (const ch of word) { if (measure(piece + ch) > maxW && piece) { lines.push(piece); piece = ''; } piece += ch; }
      line = piece;
    }
    lines.push(line);
  }
  return lines;
}

// ------------------------------------------------------------ Canvas 2D drawing with a small LRU cache
const DIRS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const cache = new Map(), CACHE_MAX = 500;
const makeCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h)
  : Object.assign(document.createElement('canvas'), { width: w, height: h }));
function remember(key, e) { cache.set(key, e); if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); return e; }
function cached(key) { const e = cache.get(key); if (e) { cache.delete(key); cache.set(key, e); } return e; }

// One cached canvas per (string, colour, shadow, outline) at scale 1; drawn scaled with smoothing off.
function run(str, color, shadow, outline) {
  const key = 't\u0001' + str + '\u0001' + color + '\u0001' + shadow + '\u0001' + outline;
  const hit = cached(key); if (hit) return hit;
  const { w, mask } = rasterize(str), o = outline ? 1 : 0, sh = shadow ? 1 : 0;
  const cv = makeCanvas(w + 2 * o + sh, LINE + 2 * o + sh), c = cv.getContext('2d');
  const paint = (dx, dy) => { for (let i = 0; i < mask.length; i++) if (mask[i]) c.fillRect(o + dx + (i % w), o + dy + ((i / w) | 0), 1, 1); };
  if (shadow) { c.fillStyle = shadow; paint(1, 1); if (outline) for (const d of DIRS) paint(d[0] + 1, d[1] + 1); }
  if (outline) { c.fillStyle = outline; for (const d of DIRS) paint(d[0], d[1]); }
  c.fillStyle = color; paint(0, 0);
  return remember(key, { cv, o });
}

// text(ctx, str, x, y, scale, color, { align: 'l'|'c'|'r', shadow, outline, alpha }) → width in screen pixels.
export function text(ctx, str, x, y, s, color = '#ffffff', op = {}) {
  str = String(str); if (!str.length) return 0;
  s = Math.max(1, Math.round(s || 1));
  const e = run(str, color, op.shadow || '', op.outline || ''), wpx = measure(str) * s;
  let dx = x; if (op.align === 'c') dx = x - wpx / 2; else if (op.align === 'r') dx = x - wpx;
  const a = op.alpha === undefined ? 1 : op.alpha; if (a <= 0) return wpx;
  ctx.imageSmoothingEnabled = false;
  const ga = ctx.globalAlpha; if (a < 1) ctx.globalAlpha = ga * a;
  ctx.drawImage(e.cv, Math.round(dx) - e.o * s, Math.round(y) - e.o * s, e.cv.width * s, e.cv.height * s);
  if (a < 1) ctx.globalAlpha = ga;
  return wpx;
}

export function iconSize(name) {
  const rows = ICONS[name]; if (!rows) return [0, 0];
  return [Math.max(...rows.map((r) => r.length)), rows.length];
}

export function icon(ctx, name, x, y, s, alpha = 1) {
  if (!ICONS[name] || alpha <= 0) return;
  s = Math.max(1, Math.round(s || 1));
  let e = cached('i\u0001' + name);
  if (!e) {
    const rows = ICONS[name], [w, h] = iconSize(name), cv = makeCanvas(w, h), c = cv.getContext('2d');
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < rows[yy].length; xx++) {
      const col = PALETTE[rows[yy][xx]]; if (col) { c.fillStyle = col; c.fillRect(xx, yy, 1, 1); }
    }
    e = remember('i\u0001' + name, { cv });
  }
  ctx.imageSmoothingEnabled = false;
  const ga = ctx.globalAlpha; if (alpha < 1) ctx.globalAlpha = ga * alpha;
  ctx.drawImage(e.cv, Math.round(x), Math.round(y), e.cv.width * s, e.cv.height * s);
  if (alpha < 1) ctx.globalAlpha = ga;
}

// HUD plate with clipped corners: border colour, then the fill inset by one scale unit; optional top highlight.
export function plate(ctx, x, y, w, h, s, { border = '#5d4c35', fill = 'rgba(9,11,17,0.86)', hi } = {}) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  ctx.fillStyle = border; ctx.fillRect(x + s, y, w - 2 * s, h); ctx.fillRect(x, y + s, w, h - 2 * s);
  ctx.fillStyle = fill; ctx.fillRect(x + 2 * s, y + s, w - 4 * s, h - 2 * s); ctx.fillRect(x + s, y + 2 * s, w - 2 * s, h - 4 * s);
  if (hi) { ctx.fillStyle = hi; ctx.fillRect(x + 2 * s, y + s, w - 4 * s, s); }
}

// Whole-number HUD scale from the physical screen size: about one font pixel per 430/LINE CSS px of height,
// at least 2 device px, reduced until a row of `needW` font pixels fits the width minus the safe areas.
export function hudScale({ cssW, cssH, dpr = 1, needW = 0, safeL = 0, safeR = 0 }) {
  let s = Math.max(2, Math.round(Math.min(Math.max(Math.min(cssH / 430, cssW / 225), 1.6), 4) * dpr));
  const minS = Math.max(2, Math.ceil(1.3 * dpr)), dw = cssW * dpr;
  while (s > minS && needW * s + safeL + safeR > dw) s--;
  return s;
}
