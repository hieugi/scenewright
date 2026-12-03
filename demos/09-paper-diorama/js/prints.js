// Printed art for every card, drawn in code into one canvas atlas (no image files).
// Rules from scenewright-materials families-paper.md and scenewright-director styles.md §4: a small layered collage per piece (3-5 inks,
// a dark third value, motifs that contrast with their base), the cut edge printed into the art (thin dark-brown line at
// the silhouette + a pale highlight on the lit, upper-left side), no outline on folds.
import { mulberry32 } from './lib/paper.js';

export const PAL = {
  page: '#efe2c6', ink: '#3b2414', inkSoft: '#6b4a2e', pale: '#fff4dc',
  sage: '#b7bd86', sage2: '#a7af78', moss: '#6f8f4e', leaf: '#4e7646', leaf2: '#86a85a',
  rust: '#c4532f', orange: '#e07a3a', amber: '#efa64a', mustard: '#e3b54a', cream: '#f4e4c2',
  wall: '#f1dcb4', roof: '#b9472b', roof2: '#d9683a', wood: '#9a6238', wood2: '#c48a55',
  water: '#5fa7a2', water2: '#3f8986', foam: '#d7eadc', road: '#e8d2a8', road2: '#d6ba8a',
  wool: '#f6efe0', fox: '#d8692f', bird: '#5d6f8a', stone: '#a79f90', blue: '#4f6f9a', berry: '#a23a3a',
};

const CELL = 256, SIZE = 2048, SIZE_H = 4864;   // 8 x 19 cells (round 9 added rows 15-18: rainforest, spring wood, trails, streams) (round 4 added rows 8-11 for the biomes, round 5 row 12: silhouettes, round 7 row 13: small details, round 8b row 14: chickens)
// name: [col, row, wCells, hCells]
const LAYOUT = {
  tree: [0, 0, 1, 1], tree2: [1, 0, 1, 1], pine: [2, 0, 1, 1], bush: [3, 0, 1, 1], flowers: [4, 0, 1, 1],
  rock: [5, 0, 1, 1], reeds: [6, 0, 1, 1], sign: [7, 0, 1, 1],
  fence: [0, 1, 2, 1], hedge: [2, 1, 2, 1], wallF: [4, 1, 2, 1], wallS: [6, 1, 1, 1], roof: [7, 1, 1, 1],
  sheep0: [0, 2, 1, 1], sheep1: [1, 2, 1, 1], bird0: [2, 2, 1, 1], bird1: [3, 2, 1, 1], fox0: [4, 2, 1, 1], fox1: [5, 2, 1, 1],
  scrap: [6, 2, 1, 1], lantern: [7, 2, 1, 1],
  body: [0, 3, 1, 1], head: [1, 3, 1, 1], hat: [2, 3, 1, 1], leg: [3, 3, 1, 1], arm: [4, 3, 1, 1], deck: [5, 3, 2, 1], window: [7, 3, 1, 1],
  g_river: [0, 4, 1, 1], g_river_bend: [1, 4, 1, 1], g_road: [2, 4, 1, 1], g_road_bend: [3, 4, 1, 1], g_road_t: [4, 4, 1, 1],
  g_road_cross: [5, 4, 1, 1], g_road_end: [6, 4, 1, 1], g_bridge: [7, 4, 1, 1],
  g_lane: [0, 5, 1, 1], g_lane_bend: [1, 5, 1, 1], g_road_lane: [2, 5, 1, 1], g_house: [3, 5, 1, 1], grass: [5, 5, 1, 1], mushroom: [6, 5, 1, 1],
  tree3: [4, 5, 1, 1], pine2: [7, 5, 1, 1],
  stump: [0, 6, 1, 1], bench: [1, 6, 1, 1], tuft: [2, 6, 1, 1], bush2: [3, 6, 1, 1], flowers2: [4, 6, 1, 1], log: [5, 6, 1, 1], lamp: [6, 6, 1, 1], chimney: [7, 6, 1, 1],
  bush3: [0, 7, 1, 1], rock2: [1, 7, 1, 1], hive: [2, 7, 1, 1], barrel: [3, 7, 1, 1],
  // round 3: the traveller as folded boxes (front / back / side / top prints), flock wings, weather bits (half cells)
  body_back: [4, 7, 0.5, 0.5], body_side: [4.5, 7, 0.5, 0.5], head_back: [4, 7.5, 0.5, 0.5], head_side: [4.5, 7.5, 0.5, 0.5],
  hat_brim: [5, 7, 0.5, 0.5], body_box: [5.5, 7, 0.5, 0.5], wing: [5, 7.5, 0.5, 0.5], head_top: [5.5, 7.5, 0.5, 0.5],
  leafbit: [6, 7, 0.5, 0.5], snowbit: [6.5, 7, 0.5, 0.5], rainbit: [6, 7.5, 0.5, 0.5], leafbit2: [6.5, 7.5, 0.5, 0.5],
  face: [7, 7, 0.5, 0.5], limb: [7.5, 7, 0.5, 0.5], hat_side: [7, 7.5, 0.5, 0.5], bfly: [7.5, 7.5, 0.5, 0.5],   // round 8: paper butterfly (creased)
  // round 4: biomes (pine wood, snowy hamlet, desert oasis), ponds and ducks
  pine3: [0, 8, 1, 1], fern: [1, 8, 1, 1], snowpine: [2, 8, 1, 1], snowpine2: [3, 8, 1, 1], snowman: [4, 8, 1, 1], sled: [5, 8, 1, 1], snowbush: [6, 8, 1, 1], snowrock: [7, 8, 1, 1],
  cactus: [0, 9, 1, 1], cactus2: [1, 9, 1, 1], palm: [2, 9, 1, 1], mesa: [3, 9, 1, 1], scrub: [4, 9, 1, 1], dune: [5, 9, 2, 1], roof_snow: [7, 9, 1, 1],
  wall_adobe: [0, 10, 2, 1], wallS_adobe: [2, 10, 1, 1], roof_adobe: [3, 10, 1, 1], hare0: [4, 10, 1, 1], hare1: [5, 10, 1, 1], camel0: [6, 10, 1, 1], camel1: [7, 10, 1, 1],
  duck0: [0, 11, 1, 1], duck1: [1, 11, 1, 1], g_pond: [2, 11, 1, 1], g_pond_ice: [3, 11, 1, 1], g_oasis: [4, 11, 1, 1], birch: [5, 11, 1, 1], mushroom2: [6, 11, 1, 1], woodpile: [7, 11, 1, 1],
  // round 5: more silhouettes per kind (critics r4: one foliage pattern on every tree)
  tree4: [0, 12, 1, 1], tree5: [1, 12, 1, 1], bush4: [2, 12, 1, 1], pine4: [3, 12, 1, 1],
  // round 7 (user: "small details that make the scene feel animated and lively"): yard and field details, chimney smoke,
  // fireflies (their glass-key colour glows at night), footprints in snow
  haystack: [4, 12, 1, 1], barrow: [5, 12, 1, 1], mailbox: [6, 12, 1, 1], well: [7, 12, 1, 1],
  mill: [0, 13, 1, 1], sails: [1, 13, 1, 1], washline: [2, 13, 2, 1], pots: [4, 13, 1, 1], skis: [5, 13, 1, 1],
  puff: [6, 13, 0.5, 0.5], firefly: [6.5, 13, 0.5, 0.5], footprint: [6, 13.5, 0.5, 0.5], puff2: [6.5, 13.5, 0.5, 0.5],
  bunting: [7, 13, 1, 1],
  // round 8b (user: "the small creatures on the road are too small; can't tell chickens from birds"): hens and a rooster
  hen0: [0, 14, 1, 1], hen1: [1, 14, 1, 1], henb0: [2, 14, 1, 1], henb1: [3, 14, 1, 1], rooster0: [4, 14, 1, 1], rooster1: [5, 14, 1, 1],
  // round 9 (user: a tropical rainforest and a spring blossom wood): night flyers, bees, petals, stream stones, small creatures
  bat: [6, 14, 0.5, 0.5], bee: [6.5, 14, 0.5, 0.5], petalbit: [6, 14.5, 0.5, 0.5], jstone: [6.5, 14.5, 0.5, 0.5],
  songbird0: [7, 14, 0.5, 0.5], songbird1: [7.5, 14, 0.5, 0.5], rabbit0: [7, 14.5, 0.5, 0.5], rabbit1: [7.5, 14.5, 0.5, 0.5],
  jgiant: [0, 15, 2, 2], jtree: [2, 15, 1, 1], treefern: [3, 15, 1, 1], monstera: [4, 15, 1, 1], banana: [5, 15, 1, 1], papaya: [6, 15, 1, 1], heliconia: [7, 15, 1, 1],
  jtree2: [2, 16, 1, 1], jflower: [3, 16, 1, 1], jgrass: [4, 16, 1, 1], jrock: [5, 16, 1, 1],
  parrot0: [6, 16, 0.5, 0.5], parrot1: [6.5, 16, 0.5, 0.5], toucan0: [6, 16.5, 0.5, 0.5], toucan1: [6.5, 16.5, 0.5, 0.5],
  frog0: [7, 16, 0.5, 0.5], frog1: [7.5, 16, 0.5, 0.5], owl0: [7, 16.5, 0.5, 0.5], owl1: [7.5, 16.5, 0.5, 0.5],
  cherry: [0, 17, 1, 1], cherryw: [1, 17, 1, 1], peach: [2, 17, 1, 1], magnolia: [3, 17, 1, 1], sprtree: [4, 17, 1, 1], spbush: [5, 17, 1, 1], tulips: [6, 17, 1, 1], daisies: [7, 17, 1, 1],
  g_trail: [0, 18, 1, 1], g_trail_bend: [1, 18, 1, 1], g_trail_t: [2, 18, 1, 1], g_trail_cross: [3, 18, 1, 1], g_trail_end: [4, 18, 1, 1], g_stream: [5, 18, 1, 1], g_stream_bend: [6, 18, 1, 1], spbush2: [7, 18, 1, 1],
};

/** Atlas rect in UV space (v up) for a print name. */
export function rectUV(name) {
  const [c, r, w, h] = LAYOUT[name];
  const pu = 2 / SIZE, pv = 2 / SIZE_H;
  return { u0: (c * CELL) / SIZE + pu, v0: 1 - ((r + h) * CELL) / SIZE_H + pv, u1: ((c + w) * CELL) / SIZE - pu, v1: 1 - (r * CELL) / SIZE_H - pv, aspect: w / h };
}

// colour helpers: mix two #rrggbb colours
const hx = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mixc = (a, b, t) => { const A = hx(a), B = hx(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
/**
 * The cut edge (papercraft look.md): a pale card-core band that peeks out on the lit, upper-left side, then a thin
 * dark line at the silhouette and a pale highlight just inside it on the lit side. Colours come from the print's own
 * fill (`base`), so the edge never reads as a black outline or a white sticker halo. Line widths are sized for the
 * cards' on-screen size (a 256 px cell shows at ~40-90 px), so they survive mipmapping.
 */
function rim(ctx, path, lw = 3, base = PAL.wood2) {
  // round 5 (critics r4: "a flat dark stroke, no pale cut edge"): the card core shows as an IRREGULAR off-white band
  // outside the silhouette, wider on the lit upper-left and jittered by a dashed second pass (never an even halo); a
  // thin warm-dark line only at the very edge (~1 px on screen); a soft lit-side highlight inside.
  const dark = mixc(base, '#2a160a', 0.55), hi = mixc(base, '#fff6e2', 0.55), core = '#f3e6c8';
  // round 6 (critics r5: the pale band outside the silhouette read as a sticker glow): no core band in the print any more;
  // the card's thickness is real geometry (a shifted core copy behind, world.js unitCardGeo); only a soft lit-side
  // highlight just inside and the thin dark line remain
  void core;
  ctx.save(); ctx.clip(path); ctx.translate(2.2, 2.2); ctx.strokeStyle = hi; ctx.globalAlpha = 0.4; ctx.lineWidth = lw * 1.1; ctx.stroke(path); ctx.restore();
  ctx.save(); ctx.strokeStyle = dark; ctx.lineWidth = Math.max(1.4, lw * 0.6); ctx.lineJoin = 'round'; ctx.stroke(path); ctx.restore();
}
/** Scalloped, tiered foliage: rows of overlapping scallops, each with a darker lower half, an ink lip and a lit crest. */
function scallops(ctx, clip, rows, cols, base, dark, light, rng, w, h, y0 = 0, y1 = 1) {
  ctx.save(); ctx.clip(clip);
  for (let r = 0; r < rows; r++) {
    const y = h * (y0 + (y1 - y0) * (r + 0.6) / rows), rad = (w / cols) * 0.62;
    for (let c = -1; c <= cols; c++) {
      const x = w * ((c + (r % 2) * 0.5 + 0.5) / cols) + (rng() - 0.5) * 6;
      ctx.beginPath(); ctx.arc(x, y, rad, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = r % 2 ? base : mixc(base, light, 0.18); ctx.fill();
      ctx.beginPath(); ctx.arc(x, y, rad, Math.PI * 1.05, Math.PI * 1.45); ctx.strokeStyle = light; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, rad, Math.PI, 0); ctx.strokeStyle = dark; ctx.lineWidth = 2.4; ctx.stroke();
      if (rng() < 0.35) { ctx.beginPath(); ctx.moveTo(x, y - rad * 0.15); ctx.lineTo(x, y - rad * 0.8); ctx.strokeStyle = dark; ctx.lineWidth = 1.6; ctx.stroke(); }   // leaf vein
    }
  }
  ctx.restore();
}
/** Round 5 (critics r4: pixel speckle): motifs big enough to read at card size (a card shows at ~30-90 px): berry
 *  clusters (3 berries, highlight, ink ring) and veined leaves, few and large instead of many tiny dots. */
function berries(ctx, clip, n, col, rng, w, h, r = 11) {
  ctx.save(); ctx.clip(clip);
  for (let i = 0; i < n; i++) { const cx = w * (0.22 + rng() * 0.56), cy = h * (0.42 + rng() * 0.4);
    for (const [dx, dy] of [[0, 0], [r * 1.5, r * 0.4], [r * 0.6, -r * 1.2]]) { ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, 7); ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = mixc(col, '#2a160a', 0.6); ctx.lineWidth = 2; ctx.stroke(); ctx.beginPath(); ctx.arc(cx + dx - r * 0.35, cy + dy - r * 0.35, r * 0.3, 0, 7); ctx.fillStyle = mixc(col, '#fff6e2', 0.7); ctx.fill(); } }
  ctx.restore();
}
function bigLeaves(ctx, clip, n, col, vein, rng, w, h, s = 26) {
  ctx.save(); ctx.clip(clip);
  for (let i = 0; i < n; i++) { const x = w * (0.15 + rng() * 0.7), y = h * (0.35 + rng() * 0.55), a = (rng() - 0.5) * 2.4; ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    const l = new Path2D(); l.moveTo(-s, 0); l.quadraticCurveTo(0, -s * 0.62, s, 0); l.quadraticCurveTo(0, s * 0.62, -s, 0); ctx.fillStyle = col; ctx.fill(l);
    ctx.strokeStyle = vein; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(-s * 0.8, 0); ctx.lineTo(s * 0.85, 0); ctx.stroke();
    for (const k of [-0.35, 0.1, 0.5]) { ctx.beginPath(); ctx.moveTo(s * k, 0); ctx.lineTo(s * (k + 0.25), -s * 0.3); ctx.moveTo(s * k, 0); ctx.lineTo(s * (k + 0.25), s * 0.3); ctx.stroke(); }
    ctx.strokeStyle = mixc(col, '#2a160a', 0.55); ctx.lineWidth = 1.8; ctx.stroke(l); ctx.restore(); }
  ctx.restore();
}
function hatch(ctx, clip, col, w, h, step = 9, a = 0.55) { ctx.save(); ctx.clip(clip); ctx.strokeStyle = col; ctx.globalAlpha = a; ctx.lineWidth = 1.6; for (let x = -h; x < w; x += step) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h * 0.6, 0); ctx.stroke(); } ctx.restore(); }
function petals(ctx, x, y, r, col, rng) {
  const p = new Path2D(); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + rng(); p.moveTo(x, y); p.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, r * 0.3, a, 0, 7); }
  ctx.fillStyle = col; ctx.fill(p); ctx.strokeStyle = mixc(col, '#2a160a', 0.6); ctx.lineWidth = 1.6; ctx.stroke(p);
  ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, 7); ctx.fill(); ctx.fillStyle = PAL.mustard; ctx.beginPath(); ctx.arc(x - r * 0.06, y - r * 0.06, r * 0.1, 0, 7); ctx.fill();
}
const blob = (cx, cy, r, n, rng, wob = 0.18) => { const p = new Path2D(); for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, rr = r * (1 + (rng() - 0.5) * wob * 2); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.92; i ? p.lineTo(x, y) : p.moveTo(x, y); } p.closePath(); return p; };
function dots(ctx, clip, n, col, r0, r1, rng, w, h) { ctx.save(); ctx.clip(clip); ctx.fillStyle = col; for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.ellipse(rng() * w, rng() * h, r0 + rng() * (r1 - r0), (r0 + rng() * (r1 - r0)) * 0.7, rng() * 3, 0, 7); ctx.fill(); } ctx.restore(); }
function leaves(ctx, clip, n, col, rng, w, h, s = 14) { ctx.save(); ctx.clip(clip); ctx.fillStyle = col; for (let i = 0; i < n; i++) { const x = rng() * w, y = rng() * h, a = rng() * Math.PI; ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.42, 0, 0, 7); ctx.fill(); ctx.restore(); } ctx.restore(); }

const DRAW = {
  tree(ctx, w, h, rng, alt = 0) {
    // round 5: each variant has its own crown SHAPE and foliage PATTERN (critics r4: one pattern on every tree)
    const tall = alt === 4, trunkTop = tall ? 0.7 : 0.55;
    const trunk = new Path2D(); trunk.moveTo(w * 0.46, h * 0.98); trunk.lineTo(w * 0.47, h * trunkTop); trunk.lineTo(w * 0.53, h * trunkTop); trunk.lineTo(w * 0.55, h * 0.98); trunk.closePath();
    ctx.fillStyle = PAL.wood; ctx.fill(trunk); ctx.save(); ctx.clip(trunk); ctx.fillStyle = PAL.inkSoft; for (let y = 0; y < h; y += 9) ctx.fillRect(w * 0.5 + (rng() - 0.5) * 6, y, 2, 6); ctx.restore(); rim(ctx, trunk, 2.5);
    const [base, dark, light, acc] = [[PAL.leaf2, '#3d5e33', '#c9d98a', PAL.berry], [PAL.orange, '#8f3218', '#f5c46e', PAL.mustard], [PAL.mustard, '#9a6a1c', '#fbe6a0', PAL.rust],
      ['#c2492c', '#6e1f10', '#f3a070', PAL.mustard], ['#8fa64a', '#4a6128', '#dbe59a', PAL.cream]][alt];
    let crown;
    if (alt === 1) { crown = new Path2D(); for (const [x, y, r] of [[0.5, 0.24, 0.26], [0.32, 0.46, 0.24], [0.68, 0.46, 0.24], [0.5, 0.56, 0.22]]) crown.addPath(blob(w * x, h * y, w * r, 12, rng, 0.1)); }   // cloud of lobes
    else if (alt === 3) crown = blob(w * 0.5, h * 0.36, w * 0.42, 9, rng, 0.22);                       // ragged, wind-blown
    else if (tall) { crown = new Path2D(); crown.ellipse(w * 0.5, h * 0.38, w * 0.2, h * 0.34, 0, 0, 7); }      // poplar column
    else crown = blob(w * 0.5, h * 0.38, w * 0.4, 16, rng, 0.12);
    ctx.fillStyle = base; ctx.fill(crown, 'nonzero');
    if (alt === 0) { scallops(ctx, crown, 3, 4, base, dark, light, rng, w, h, 0.04, 0.72); berries(ctx, crown, 2, acc, rng, w, h * 0.75, 9); }
    else if (alt === 1) { ctx.save(); ctx.clip(crown); for (const [x, y, r] of [[0.5, 0.24, 0.26], [0.32, 0.46, 0.24], [0.68, 0.46, 0.24], [0.5, 0.56, 0.22]]) { ctx.beginPath(); ctx.arc(w * x, h * (y + 0.05), w * r * 0.92, Math.PI * 0.05, Math.PI * 0.95); ctx.fillStyle = dark; ctx.globalAlpha = 0.35; ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(w * x - w * r * 0.25, h * y - w * r * 0.25, w * r * 0.35, Math.PI, Math.PI * 1.7); ctx.strokeStyle = light; ctx.lineWidth = 4; ctx.stroke(); } ctx.restore(); bigLeaves(ctx, crown, 4, mixc(base, light, 0.35), dark, rng, w, h * 0.7, 22); }
    else if (alt === 2) { ctx.save(); ctx.clip(crown); ctx.strokeStyle = dark; ctx.lineWidth = 3; for (let y = 0.1; y < 0.74; y += 0.085) { ctx.beginPath(); for (let x = 0; x <= w; x += w / 12) ctx.lineTo(x, h * y + Math.sin(x / w * 18 + y * 9) * 7); ctx.stroke(); } ctx.restore(); berries(ctx, crown, 3, acc, rng, w, h * 0.72, 9); }
    else if (alt === 3) { bigLeaves(ctx, crown, 7, mixc(base, light, 0.25), dark, rng, w, h * 0.72, 26); }
    else { ctx.save(); ctx.clip(crown); for (let y = 0.08; y < 0.72; y += 0.07) { ctx.beginPath(); ctx.ellipse(w * 0.5, h * y, w * 0.17, h * 0.03, 0, 0, Math.PI); ctx.strokeStyle = dark; ctx.lineWidth = 3; ctx.stroke(); } ctx.restore(); }   // stacked leaf rows
    rim(ctx, crown, 3, base);
  },
  tree2(ctx, w, h, rng) { DRAW.tree(ctx, w, h, rng, 1); },
  tree3(ctx, w, h, rng) { DRAW.tree(ctx, w, h, rng, 2); },
  tree4(ctx, w, h, rng) { DRAW.tree(ctx, w, h, rng, 3); },
  tree5(ctx, w, h, rng) { DRAW.tree(ctx, w, h, rng, 4); },
  pine4(ctx, w, h, rng) { DRAW.pine(ctx, w, h, rng, ['#527a44', '#2c4a30'], 0, 6, 0.7); },
  bush4(ctx, w, h, rng) {     // round 5: low hummock with big veined leaves
    const p = blob(w * 0.5, h * 0.74, w * 0.42, 10, rng, 0.16); ctx.fillStyle = '#6a8a46'; ctx.fill(p); bigLeaves(ctx, p, 6, '#9cb860', '#33502a', rng, w, h, 28); rim(ctx, p, 3, '#6a8a46');
  },
  pine2(ctx, w, h, rng) { DRAW.pine(ctx, w, h, rng, ['#5b7f3c', '#3a5a2c']); },
  pine(ctx, w, h, rng, cols = [PAL.leaf, '#2f5236'], snow = 0, tiers = 4, slim = 1) {
    ctx.fillStyle = PAL.wood; ctx.fillRect(w * 0.47, h * 0.8, w * 0.06, h * 0.19);
    for (let k = 0; k < tiers; k++) {
      const st = 0.72 / tiers, y0 = h * (0.1 + k * st), y1 = y0 + h * st * (5 / 3), hw = w * (0.18 + k * 0.28 / tiers) * slim;   // tiers 4, slim 1 = the round-3 pine
      const p = new Path2D(); p.moveTo(w * 0.5, y0); p.lineTo(w * 0.5 + hw, y1); p.quadraticCurveTo(w * 0.5, y1 - h * 0.05, w * 0.5 - hw, y1); p.closePath();
      const c0 = k % 2 ? cols[0] : cols[1]; ctx.fillStyle = c0; ctx.fill(p);
      ctx.save(); ctx.clip(p); ctx.strokeStyle = mixc(c0, '#e3ef9a', 0.45); ctx.lineWidth = 2.6; for (let i = 0; i < 7; i++) { ctx.beginPath(); const x = w * 0.5 + (i - 3) * hw * 0.27; ctx.moveTo(x, y1); ctx.lineTo(w * 0.5, y0 + h * 0.06); ctx.stroke(); }
      ctx.fillStyle = mixc(c0, '#10200c', 0.4); ctx.fillRect(0, y1 - h * 0.05, w, h * 0.05); ctx.restore();
      if (rng() < 0.6 && !snow) dots(ctx, p, 3, PAL.cream, 3, 5, rng, w, h);
      if (snow) { ctx.save(); ctx.clip(p); const sp = new Path2D(); sp.moveTo(w * 0.5 - hw * 1.2, y0); sp.lineTo(w * 0.5 + hw * 1.2, y0); sp.lineTo(w * 0.5 + hw * 1.2, y0 + (y1 - y0) * 0.38 * snow);
        for (let i = 6; i >= 0; i--) sp.quadraticCurveTo(w * 0.5 + hw * (i / 3 - 1) + hw / 6, y0 + (y1 - y0) * (0.5 + 0.1 * Math.sin(i * 2.1)) * snow, w * 0.5 + hw * ((i - 0.5) / 3 - 1), y0 + (y1 - y0) * 0.36 * snow);
        sp.closePath(); ctx.fillStyle = '#fbf7ee'; ctx.fill(sp); ctx.strokeStyle = '#c9cfd8'; ctx.lineWidth = 2; ctx.stroke(sp); ctx.restore(); }
      rim(ctx, p, 2.5, c0);
    }
  },
  bush(ctx, w, h, rng) {
    const p = new Path2D(); p.moveTo(w * 0.08, h * 0.95); for (let i = 0; i <= 5; i++) { const x = w * (0.08 + i * 0.168); p.quadraticCurveTo(x - w * 0.08, h * (0.35 + rng() * 0.15), x + w * 0.0, h * (0.55 + rng() * 0.1)); } p.lineTo(w * 0.92, h * 0.95); p.closePath();
    ctx.fillStyle = PAL.moss; ctx.fill(p); scallops(ctx, p, 2, 3, PAL.moss, '#3a5a2c', '#c0d488', rng, w, h, 0.34, 0.95); bigLeaves(ctx, p, 3, PAL.leaf2, '#3a5a2c', rng, w, h, 24); berries(ctx, p, 2, PAL.berry, rng, w, h, 10); rim(ctx, p, 3, PAL.moss);
  },
  bush2(ctx, w, h, rng) {     // round flowering bush
    const p = blob(w * 0.5, h * 0.62, w * 0.38, 14, rng, 0.1); ctx.fillStyle = '#7d9a4c'; ctx.fill(p); scallops(ctx, p, 3, 4, '#7d9a4c', '#41602f', '#cfe08e', rng, w, h, 0.3, 0.95);
    scallops(ctx, p, 1, 3, '#86a352', '#41602f', '#dbe8a0', rng, w, h, 0.25, 0.55); for (let i = 0; i < 4; i++) petals(ctx, w * (0.27 + (i % 2) * 0.42 + (rng() - 0.5) * 0.1), h * (0.42 + Math.floor(i / 2) * 0.26 + (rng() - 0.5) * 0.06), 30, [PAL.cream, PAL.rust, PAL.mustard, PAL.cream][i], rng); rim(ctx, p, 3, '#7d9a4c');
  },
  bush3(ctx, w, h, rng) {     // autumn bush
    const p = blob(w * 0.5, h * 0.66, w * 0.36, 12, rng, 0.14); ctx.fillStyle = PAL.rust; ctx.fill(p); scallops(ctx, p, 2, 3, PAL.rust, '#7a2a14', '#f2b06a', rng, w, h, 0.34, 0.98); bigLeaves(ctx, p, 3, PAL.mustard, '#7a2a14', rng, w, h, 24); rim(ctx, p, 3, PAL.rust);
  },
  flowers(ctx, w, h, rng) {
    for (let i = 0; i < 6; i++) {
      const x = w * (0.15 + i * 0.14 + (rng() - 0.5) * 0.05), top = h * (0.35 + rng() * 0.3);
      const st = new Path2D(); st.rect(x - 2, top, 4, h * 0.96 - top); ctx.fillStyle = PAL.leaf; ctx.fill(st);
      const lf = new Path2D(); lf.ellipse(x + 10, top + (h - top) * 0.45, 12, 5, -0.6, 0, 7); ctx.fillStyle = PAL.leaf2; ctx.fill(lf); rim(ctx, lf, 1.4, PAL.leaf2);
      petals(ctx, x, top, 26 + rng() * 8, (DRAW._fcols || [PAL.mustard, PAL.cream, PAL.rust, PAL.blue])[i % 4], rng);
    }
    const base = new Path2D(); base.ellipse(w / 2, h * 0.95, w * 0.45, h * 0.06, 0, 0, 7); ctx.fillStyle = PAL.moss; ctx.fill(base); rim(ctx, base, 2);
  },
  flowers2(ctx, w, h, rng) { DRAW._fcols = ['#d9534a', '#f2e2c0', '#e8a23c', '#8a5fa0']; DRAW.flowers(ctx, w, h, rng); DRAW._fcols = null; },
  tuft(ctx, w, h, rng) { for (let i = 0; i < 7; i++) { const x = w * (0.28 + i * 0.075), p = new Path2D(); p.moveTo(x - 9, h); p.quadraticCurveTo(x + (rng() - 0.5) * 50, h * 0.5, x + (rng() - 0.5) * 40, h * (0.45 + rng() * 0.25)); p.lineTo(x + 9, h); p.closePath(); const c = ['#9bb062', PAL.moss, '#c2c56c', PAL.leaf2][i % 4]; ctx.fillStyle = c; ctx.fill(p); rim(ctx, p, 1.8, c); } if (rng() < 0.7) petals(ctx, w * 0.5, h * 0.52, 18, PAL.cream, rng); },
  stump(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(w * 0.28, h * 0.97); p.lineTo(w * 0.32, h * 0.5); p.lineTo(w * 0.68, h * 0.5); p.lineTo(w * 0.74, h * 0.97); p.closePath(); ctx.fillStyle = PAL.wood; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2.4; for (let x = 0.3; x < 0.75; x += 0.07) { ctx.beginPath(); ctx.moveTo(w * x, h * 0.5); ctx.lineTo(w * (x + 0.01), h); ctx.stroke(); } ctx.restore(); rim(ctx, p, 3, PAL.wood); const top = new Path2D(); top.ellipse(w * 0.5, h * 0.5, w * 0.19, h * 0.06, 0, 0, 7); ctx.fillStyle = PAL.wood2; ctx.fill(top); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 1.6; for (const r of [0.6, 0.35]) { ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.5, w * 0.19 * r, h * 0.06 * r, 0, 0, 7); ctx.stroke(); } rim(ctx, top, 2, PAL.wood2); const m = blob(w * 0.36, h * 0.86, w * 0.1, 8, rng); ctx.fillStyle = PAL.moss; ctx.fill(m); rim(ctx, m, 1.6, PAL.moss); },
  log(ctx, w, h, rng) { const p = new Path2D(); p.roundRect(w * 0.08, h * 0.62, w * 0.8, h * 0.3, h * 0.15); ctx.fillStyle = PAL.wood; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; for (let y = 0.67; y < 0.92; y += 0.06) { ctx.beginPath(); ctx.moveTo(w * 0.1, h * y); ctx.lineTo(w * 0.86, h * (y + 0.01)); ctx.stroke(); } ctx.restore(); rim(ctx, p, 3, PAL.wood); const e = new Path2D(); e.ellipse(w * 0.86, h * 0.77, w * 0.07, h * 0.15, 0, 0, 7); ctx.fillStyle = PAL.wood2; ctx.fill(e); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.ellipse(w * 0.86, h * 0.77, w * 0.035, h * 0.075, 0, 0, 7); ctx.stroke(); rim(ctx, e, 2, PAL.wood2); dots(ctx, p, 4, PAL.moss, 5, 9, rng, w, h); },
  bench(ctx, w, h) { const p = new Path2D(); p.rect(w * 0.12, h * 0.45, w * 0.76, h * 0.1); p.rect(w * 0.12, h * 0.6, w * 0.76, h * 0.08); p.rect(w * 0.18, h * 0.6, w * 0.07, h * 0.36); p.rect(w * 0.75, h * 0.6, w * 0.07, h * 0.36); ctx.fillStyle = PAL.wood2; ctx.fill(p); hatch(ctx, p, PAL.wood, w, h, 8, 0.7); rim(ctx, p, 2.6, PAL.wood2); },
  lamp(ctx, w, h) {   // round 5: post and hood in dark wood, far from the glass colour the night glow keys on (a grey post glowed whole)
    const post = new Path2D(); post.rect(w * 0.47, h * 0.3, w * 0.06, h * 0.68); ctx.fillStyle = '#6a5240'; ctx.fill(post); rim(ctx, post, 2, '#8a6a52'); const hd = new Path2D(); hd.moveTo(w * 0.36, h * 0.3); hd.lineTo(w * 0.64, h * 0.3); hd.lineTo(w * 0.6, h * 0.12); hd.lineTo(w * 0.4, h * 0.12); hd.closePath(); ctx.fillStyle = '#6a5240'; ctx.fill(hd); ctx.fillStyle = '#2c3a52'; ctx.fillRect(w * 0.42, h * 0.15, w * 0.16, h * 0.13); rim(ctx, hd, 2.4, '#8a6a52'); ctx.fillStyle = '#6a5240'; ctx.beginPath(); ctx.moveTo(w * 0.34, h * 0.12); ctx.lineTo(w * 0.66, h * 0.12); ctx.lineTo(w * 0.5, h * 0.03); ctx.fill(); },
  hive(ctx, w, h, rng) { const p = new Path2D(); p.ellipse(w * 0.5, h * 0.62, w * 0.24, h * 0.3, 0, 0, 7); ctx.fillStyle = PAL.mustard; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#a2701e'; ctx.lineWidth = 4; for (let y = 0.38; y < 0.95; y += 0.1) { ctx.beginPath(); ctx.moveTo(0, h * y); ctx.lineTo(w, h * y); ctx.stroke(); } ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.8, 9, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, p, 3, PAL.mustard); const st = new Path2D(); st.rect(w * 0.3, h * 0.9, w * 0.4, h * 0.08); ctx.fillStyle = PAL.wood; ctx.fill(st); rim(ctx, st, 2, PAL.wood); },
  barrel(ctx, w, h) { const p = new Path2D(); p.roundRect(w * 0.32, h * 0.45, w * 0.36, h * 0.52, 14); ctx.fillStyle = PAL.wood2; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.wood; for (let x = 0.35; x < 0.7; x += 0.08) ctx.fillRect(w * x, 0, 3, h); ctx.fillStyle = '#4a4040'; ctx.fillRect(0, h * 0.53, w, 7); ctx.fillRect(0, h * 0.86, w, 7); ctx.restore(); rim(ctx, p, 3, PAL.wood2); },
  chimney(ctx, w, h, rng) { const p = new Path2D(); p.rect(4, 4, w - 8, h - 8); ctx.fillStyle = '#a5523a'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#6e2f20'; ctx.lineWidth = 3; for (let y = 0, k = 0; y < h; y += 22, k++) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); for (let x = (k % 2) * 28; x < w; x += 56) { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 22); ctx.stroke(); } } ctx.fillStyle = '#3b2a24'; ctx.fillRect(0, 0, w, h * 0.08); ctx.restore(); rim(ctx, p, 3, '#a5523a'); },
  rock2(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.78, w * 0.4, 8, rng, 0.18); ctx.fillStyle = '#b8ad98'; ctx.fill(p); hatch(ctx, p, '#7d7466', w, h, 10, 0.6); dots(ctx, p, 5, PAL.moss, 6, 12, rng, w, h * 0.75); rim(ctx, p, 3, '#b8ad98'); },
  rock(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.7, w * 0.34, 9, rng, 0.12); ctx.fillStyle = PAL.stone; ctx.fill(p); hatch(ctx, p, '#8c8576', w, h, 12, 0.55); dots(ctx, p, 3, PAL.moss, 12, 18, rng, w, h * 0.7); rim(ctx, p); },
  reeds(ctx, w, h, rng) { for (let i = 0; i < 9; i++) { const x = w * (0.1 + i * 0.1), p = new Path2D(); p.moveTo(x - 4, h); p.quadraticCurveTo(x + (rng() - 0.5) * 30, h * 0.5, x + (rng() - 0.5) * 20, h * (0.15 + rng() * 0.3)); p.lineTo(x + 4, h); p.closePath(); ctx.fillStyle = i % 2 ? PAL.leaf2 : PAL.moss; ctx.fill(p); rim(ctx, p, 1.8); if (i % 3 === 0) { const c = new Path2D(); c.ellipse(x, h * 0.3, 6, 16, 0, 0, 7); ctx.fillStyle = PAL.wood; ctx.fill(c); rim(ctx, c, 1.5); } } },
  sign(ctx, w, h) { const post = new Path2D(); post.rect(w * 0.46, h * 0.3, w * 0.08, h * 0.68); ctx.fillStyle = PAL.wood; ctx.fill(post); rim(ctx, post, 2); const b = new Path2D(); b.moveTo(w * 0.15, h * 0.18); b.lineTo(w * 0.78, h * 0.18); b.lineTo(w * 0.9, h * 0.29); b.lineTo(w * 0.78, h * 0.4); b.lineTo(w * 0.15, h * 0.4); b.closePath(); ctx.fillStyle = PAL.wood2; ctx.fill(b); ctx.fillStyle = PAL.ink; for (let i = 0; i < 4; i++) ctx.fillRect(w * (0.22 + i * 0.13), h * 0.27, w * 0.08, 4); rim(ctx, b); },
  fence(ctx, w, h, rng) { const p = new Path2D(); for (let i = 0; i < 7; i++) { const x = w * (0.04 + i * 0.152); p.moveTo(x, h * 0.98); p.lineTo(x, h * 0.32); p.lineTo(x + 9, h * 0.22); p.lineTo(x + 18, h * 0.32); p.lineTo(x + 18, h * 0.98); p.closePath(); } p.rect(0, h * 0.45, w, h * 0.09); p.rect(0, h * 0.72, w, h * 0.09); ctx.fillStyle = PAL.wood2; ctx.fill(p, 'nonzero'); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.wood; for (let y = 0; y < h; y += 7) ctx.fillRect(0, y, w, 2); ctx.restore(); rim(ctx, p, 2.5); },
  hedge(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(0, h); for (let i = 0; i <= 10; i++) p.quadraticCurveTo(w * (i / 10 - 0.05), h * (0.25 + rng() * 0.1), w * (i / 10), h * 0.38); p.lineTo(w, h); p.closePath(); ctx.fillStyle = PAL.leaf; ctx.fill(p); bigLeaves(ctx, p, 9, PAL.moss, '#2f5236', rng, w, h, 26); berries(ctx, p, 3, PAL.rust, rng, w, h, 9); rim(ctx, p); },
  wallF(ctx, w, h, rng) {
    const p = new Path2D(); p.rect(3, 3, w - 6, h - 6); ctx.fillStyle = PAL.wall; ctx.fill(p);
    ctx.save(); ctx.clip(p); ctx.strokeStyle = '#e0c495'; ctx.lineWidth = 2; for (let y = 10; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.fillStyle = PAL.wood; ctx.fillRect(w * 0.44, h * 0.42, w * 0.12, h * 0.58); ctx.fillStyle = PAL.mustard; ctx.fillRect(w * 0.535, h * 0.7, 6, 6);
    ctx.fillStyle = PAL.leaf; ctx.fillRect(0, h * 0.86, w, h * 0.14); leaves(ctx, p, 20, PAL.moss, rng, w, h * 0.2 + h * 0.8, 10); ctx.restore();
    ctx.save(); ctx.strokeStyle = PAL.ink; ctx.lineWidth = 3; ctx.strokeRect(w * 0.44, h * 0.42, w * 0.12, h * 0.58); ctx.fillStyle = PAL.stone; ctx.fillRect(w * 0.41, h * 0.95, w * 0.18, h * 0.05); ctx.restore();
    for (const x of [0.15, 0.7]) {
      const win = new Path2D(); win.rect(w * x, h * 0.3, w * 0.15, h * 0.32); ctx.fillStyle = '#2c3a52'; ctx.fill(win);
      ctx.fillStyle = PAL.cream; ctx.fillRect(w * (x + 0.07), h * 0.3, 5, h * 0.32); ctx.fillRect(w * x, h * 0.45, w * 0.15, 5);
      ctx.fillStyle = PAL.moss; ctx.fillRect(w * x - 18, h * 0.3, 16, h * 0.32); ctx.fillRect(w * (x + 0.15) + 2, h * 0.3, 16, h * 0.32);   // shutters
      ctx.strokeStyle = '#3a5a2c'; ctx.lineWidth = 2; ctx.strokeRect(w * x - 18, h * 0.3, 16, h * 0.32); ctx.strokeRect(w * (x + 0.15) + 2, h * 0.3, 16, h * 0.32);
      ctx.fillStyle = PAL.wood; ctx.fillRect(w * x - 6, h * 0.62, w * 0.15 + 12, 10); dots(ctx, new Path2D(`M${w * x - 6} ${h * 0.58}h${w * 0.15 + 12}v8h-${w * 0.15 + 12}z`), 6, PAL.rust, 4, 5, rng, w, h);
      ctx.strokeStyle = PAL.cream; ctx.lineWidth = 4; ctx.strokeRect(w * x, h * 0.3, w * 0.15, h * 0.32); rim(ctx, win, 1.6, PAL.cream);
    }
    rim(ctx, p, 3, PAL.wall);
  },
  wallS(ctx, w, h, rng) { DRAW.wallF(ctx, w * 2, h, rng); },
  roof(ctx, w, h, rng) { const p = new Path2D(); p.rect(3, 3, w - 6, h - 6); ctx.fillStyle = PAL.roof; ctx.fill(p); ctx.save(); ctx.clip(p); for (let y = 0, k = 0; y < h; y += 18, k++) for (let x = (k % 2) * 14; x < w; x += 28) { ctx.fillStyle = (x + y) % 3 ? PAL.roof2 : PAL.roof; ctx.beginPath(); ctx.arc(x, y + 18, 14, Math.PI, 0); ctx.fill(); ctx.strokeStyle = '#6e2412'; ctx.lineWidth = 2.6; ctx.stroke(); ctx.beginPath(); ctx.arc(x, y + 18, 11, Math.PI * 1.1, Math.PI * 1.5); ctx.strokeStyle = '#f08a5a'; ctx.lineWidth = 2; ctx.stroke(); } ctx.fillStyle = '#7a2b18'; ctx.fillRect(0, 0, w, h * 0.09); ctx.fillStyle = '#e06a3c'; ctx.fillRect(0, h * 0.02, w, h * 0.025); ctx.restore(); rim(ctx, p, 3, PAL.roof); },
  sheep(ctx, w, h, rng, f = 0) {
    for (const [x, d] of [[0.32, f ? 0.06 : -0.04], [0.42, f ? -0.05 : 0.05], [0.62, f ? 0.05 : -0.05], [0.72, f ? -0.04 : 0.04]]) { const l = new Path2D(); l.rect(w * (x + d), h * 0.62, 9, h * 0.3); ctx.fillStyle = PAL.ink; ctx.fill(l); }
    const b = blob(w * 0.52, h * 0.52, w * 0.3, 16, rng, 0.12); ctx.fillStyle = PAL.wool; ctx.fill(b); dots(ctx, b, 22, '#e6dcc6', 6, 12, rng, w, h); rim(ctx, b);
    const hd = new Path2D(); hd.ellipse(w * 0.22, h * 0.48, w * 0.1, h * 0.08, -0.3, 0, 7); ctx.fillStyle = '#4a3a30'; ctx.fill(hd); ctx.fillStyle = PAL.pale; ctx.fillRect(w * 0.19, h * 0.45, 4, 4); rim(ctx, hd, 2);
  },
  bird(ctx, w, h, rng, f = 0) {
    const b = new Path2D(); b.ellipse(w * 0.5, h * 0.65, w * 0.2, h * 0.13, f ? 0.25 : 0, 0, 7); ctx.fillStyle = PAL.bird; ctx.fill(b);
    const wing = new Path2D(); wing.ellipse(w * 0.55, h * 0.62, w * 0.12, h * 0.06, -0.3, 0, 7); ctx.fillStyle = '#3f4d63'; ctx.fill(wing); rim(ctx, b, 2.5);
    const hd = new Path2D(); hd.arc(w * (f ? 0.33 : 0.32), h * (f ? 0.68 : 0.52), w * 0.08, 0, 7); ctx.fillStyle = PAL.bird; ctx.fill(hd); rim(ctx, hd, 2);
    ctx.fillStyle = PAL.mustard; ctx.beginPath(); const bx = w * (f ? 0.25 : 0.24), by = h * (f ? 0.72 : 0.53); ctx.moveTo(bx, by - 4); ctx.lineTo(bx - 12, by + 2); ctx.lineTo(bx, by + 5); ctx.fill();
    ctx.fillStyle = PAL.ink; ctx.fillRect(w * 0.45, h * 0.77, 3, h * 0.13); ctx.fillRect(w * 0.55, h * 0.77, 3, h * 0.13);
  },
  // round 8b: a chicken seen from the side, plump body, fan tail, red comb and wattle, yellow beak and legs; frame 1 pecks
  // (head down, legs apart: walking alternates the frames, which reads as the head bob of a walking hen). Hens white or
  // russet; the rooster is taller with a big comb and a dark green-black sickle tail.
  chicken(ctx, w, h, rng, f = 0, kind = 'hen') {
    const roo = kind === 'rooster', body = kind === 'henb' ? '#b8642e' : roo ? '#c4532f' : '#f3ece0', shade = kind === 'henb' ? '#8e4a22' : roo ? '#8e3a20' : '#d8cdb9';
    const tail = new Path2D();
    if (roo) { tail.moveTo(w * 0.66, h * 0.52); tail.quadraticCurveTo(w * 0.98, h * 0.12, w * 0.9, h * 0.5); tail.quadraticCurveTo(w * 0.86, h * 0.62, w * 0.7, h * 0.62); ctx.fillStyle = '#2f4a3c'; }
    else { tail.moveTo(w * 0.66, h * 0.55); tail.lineTo(w * 0.86, h * 0.32); tail.quadraticCurveTo(w * 0.9, h * 0.52, w * 0.74, h * 0.66); ctx.fillStyle = shade; }
    tail.closePath(); ctx.fill(tail); rim(ctx, tail, 2);
    ctx.fillStyle = PAL.mustard; const ly = h * 0.74;           // legs
    for (const [x, d] of [[0.47, f ? -0.04 : 0], [0.56, f ? 0.04 : 0]]) { ctx.fillRect(w * (x + d), ly, 5, h * 0.18); ctx.fillRect(w * (x + d) - 6, h * 0.91, 14, 4); }
    const b = new Path2D(); b.ellipse(w * 0.52, h * 0.6, w * 0.2, h * (roo ? 0.16 : 0.15), f ? 0.18 : -0.08, 0, 7); ctx.fillStyle = body; ctx.fill(b);
    ctx.save(); ctx.clip(b); ctx.fillStyle = shade; ctx.beginPath(); ctx.ellipse(w * 0.56, h * 0.6, w * 0.11, h * 0.07, -0.2, 0, 7); ctx.fill();   // folded wing
    ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(w * (0.5 + k * 0.05), h * 0.62, w * 0.05, 0.2, 2.2); ctx.stroke(); }
    ctx.restore(); rim(ctx, b, 2.5);
    const hx = w * (f ? 0.31 : 0.35), hy = h * (f ? 0.68 : (roo ? 0.33 : 0.38)), hr = w * 0.075;
    const neck = new Path2D(); neck.moveTo(w * 0.4, h * 0.55); neck.lineTo(hx + hr * 0.6, hy); neck.lineTo(hx - hr * 0.6, hy + hr * 0.4); neck.lineTo(w * 0.36, h * 0.6); neck.closePath(); ctx.fillStyle = roo ? '#e0a33a' : body; ctx.fill(neck);
    const hd = new Path2D(); hd.arc(hx, hy, hr, 0, 7); ctx.fillStyle = roo ? '#e0a33a' : body; ctx.fill(hd); rim(ctx, hd, 2);
    const comb = new Path2D(), cs = roo ? 1.6 : 1; for (let k = 0; k < 3; k++) comb.arc(hx - hr * 0.5 + k * hr * 0.5, hy - hr * (0.95 + 0.15 * cs), hr * 0.32 * cs, 0, 7);
    ctx.fillStyle = '#d23a2e'; ctx.fill(comb); ctx.beginPath(); ctx.ellipse(hx - hr * 0.75, hy + hr * 0.9, hr * 0.22, hr * 0.4 * cs, 0, 0, 7); ctx.fill();   // comb and wattle
    ctx.fillStyle = PAL.mustard; ctx.beginPath(); ctx.moveTo(hx - hr * 0.8, hy - 3); ctx.lineTo(hx - hr * 1.7, hy + 2); ctx.lineTo(hx - hr * 0.8, hy + 5); ctx.fill();
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(hx - hr * 0.25, hy - hr * 0.15, 3, 0, 7); ctx.fill();
  },
  fox(ctx, w, h, rng, f = 0) {
    for (const [x, d] of [[0.3, f ? 0.05 : -0.04], [0.38, f ? -0.05 : 0.04], [0.62, f ? 0.05 : -0.05], [0.7, f ? -0.04 : 0.05]]) { ctx.fillStyle = PAL.ink; ctx.fillRect(w * (x + d), h * 0.62, 8, h * 0.28); }
    const tail = new Path2D(); tail.moveTo(w * 0.78, h * 0.55); tail.quadraticCurveTo(w * 1.0, h * 0.4, w * 0.95, h * 0.68); tail.quadraticCurveTo(w * 0.85, h * 0.7, w * 0.76, h * 0.62); ctx.fillStyle = PAL.fox; ctx.fill(tail); ctx.fillStyle = PAL.cream; ctx.beginPath(); ctx.arc(w * 0.94, h * 0.64, 8, 0, 7); ctx.fill(); rim(ctx, tail, 2);
    const b = new Path2D(); b.ellipse(w * 0.52, h * 0.55, w * 0.26, h * 0.11, 0, 0, 7); ctx.fillStyle = PAL.fox; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = PAL.cream; ctx.fillRect(0, h * 0.6, w, h); ctx.restore(); rim(ctx, b);
    const hd = new Path2D(); hd.moveTo(w * 0.12, h * 0.48); hd.lineTo(w * 0.3, h * 0.36); hd.lineTo(w * 0.27, h * 0.24); hd.lineTo(w * 0.34, h * 0.33); hd.lineTo(w * 0.36, h * 0.52); hd.closePath(); ctx.fillStyle = PAL.fox; ctx.fill(hd); ctx.fillStyle = PAL.ink; ctx.fillRect(w * 0.12, h * 0.46, 6, 5); ctx.fillRect(w * 0.26, h * 0.41, 4, 4); rim(ctx, hd, 2);
  },
  scrap(ctx, w, h, rng) { const p = new Path2D(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? w * 0.18 : w * 0.42; i ? p.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r) : p.moveTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); } p.closePath(); ctx.fillStyle = PAL.mustard; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.amber; ctx.fillRect(w / 2, 0, w, h); ctx.fillStyle = PAL.rust; for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.arc(w * (0.3 + rng() * 0.4), h * (0.3 + rng() * 0.4), 5, 0, 7); ctx.fill(); } ctx.restore(); rim(ctx, p); },
  lantern(ctx, w, h) { ctx.fillStyle = PAL.ink; ctx.fillRect(w * 0.48, 0, 6, h * 0.25); const p = new Path2D(); p.rect(w * 0.3, h * 0.25, w * 0.4, h * 0.5); ctx.fillStyle = PAL.ink; ctx.fill(p); ctx.fillStyle = '#ffd27a'; ctx.fillRect(w * 0.36, h * 0.32, w * 0.28, h * 0.36); ctx.fillStyle = '#fff0b8'; ctx.fillRect(w * 0.44, h * 0.4, w * 0.12, h * 0.2); rim(ctx, p, 2.5); },
  body(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(w * 0.3, h * 0.05); p.lineTo(w * 0.7, h * 0.05); p.lineTo(w * 0.86, h * 0.95); p.lineTo(w * 0.14, h * 0.95); p.closePath(); ctx.fillStyle = PAL.blue; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#3d5a83'; for (let x = -w; x < w * 2; x += 22) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 40, h); ctx.lineTo(x + 48, h); ctx.lineTo(x + 8, 0); ctx.fill(); } ctx.fillStyle = PAL.mustard; ctx.fillRect(w * 0.48, h * 0.1, 8, h * 0.8); for (let y = 0.2; y < 0.9; y += 0.2) { ctx.fillStyle = PAL.cream; ctx.beginPath(); ctx.arc(w * 0.5, h * y, 5, 0, 7); ctx.fill(); } ctx.fillStyle = PAL.rust; ctx.fillRect(0, h * 0.02, w, h * 0.1); ctx.restore(); rim(ctx, p); },
  head(ctx, w, h) { const p = new Path2D(); p.ellipse(w / 2, h / 2, w * 0.36, h * 0.4, 0, 0, 7); ctx.fillStyle = '#f2c9a0'; ctx.fill(p); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.38, h * 0.5, 7, 0, 7); ctx.arc(w * 0.62, h * 0.5, 7, 0, 7); ctx.fill(); ctx.fillStyle = '#e48f78'; ctx.beginPath(); ctx.arc(w * 0.3, h * 0.64, 10, 0, 7); ctx.arc(w * 0.7, h * 0.64, 10, 0, 7); ctx.fill(); rim(ctx, p); },
  hat(ctx, w, h) { const p = new Path2D(); p.moveTo(w * 0.04, h * 0.82); p.lineTo(w * 0.96, h * 0.82); p.lineTo(w * 0.7, h * 0.66); p.lineTo(w * 0.5, h * 0.06); p.lineTo(w * 0.3, h * 0.66); p.closePath(); ctx.fillStyle = PAL.rust; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.mustard; ctx.fillRect(0, h * 0.58, w, h * 0.09); ctx.fillStyle = '#8f3520'; ctx.fillRect(0, h * 0.74, w, h * 0.08); ctx.restore(); rim(ctx, p); },
  leg(ctx, w, h) { const p = new Path2D(); p.rect(w * 0.38, 2, w * 0.24, h * 0.8); p.ellipse(w * 0.56, h * 0.88, w * 0.2, h * 0.09, 0, 0, 7); ctx.fillStyle = '#3b3530'; ctx.fill(p); ctx.fillStyle = PAL.wood; ctx.fillRect(w * 0.38, h * 0.62, w * 0.24, h * 0.06); rim(ctx, p, 2.5); },
  arm(ctx, w, h) { const p = new Path2D(); p.rect(w * 0.4, 2, w * 0.2, h * 0.78); p.arc(w * 0.5, h * 0.84, w * 0.12, 0, 7); ctx.fillStyle = PAL.blue; ctx.fill(p); ctx.fillStyle = '#f2c9a0'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.84, w * 0.11, 0, 7); ctx.fill(); rim(ctx, p, 2.5); },
  deck(ctx, w, h, rng) { const p = new Path2D(); p.rect(3, h * 0.25, w - 6, h * 0.5); ctx.fillStyle = PAL.wood2; ctx.fill(p); ctx.save(); ctx.clip(p); for (let x = 0; x < w; x += 20) { ctx.fillStyle = x % 40 ? PAL.wood : '#b37b47'; ctx.fillRect(x, 0, 18, h); ctx.fillStyle = PAL.inkSoft; ctx.fillRect(x + 18, 0, 2, h); } ctx.restore(); rim(ctx, p); },
  grass(ctx, w, h, rng) { for (let i = 0; i < 11; i++) { const x = w * (0.12 + i * 0.07 + (rng() - 0.5) * 0.04), p = new Path2D(); p.moveTo(x - 7, h); p.quadraticCurveTo(x + (rng() - 0.5) * 40, h * 0.55, x + (rng() - 0.5) * 30, h * (0.3 + rng() * 0.35)); p.lineTo(x + 7, h); p.closePath(); ctx.fillStyle = [PAL.leaf2, PAL.moss, PAL.leaf, '#9bb062'][i % 4]; ctx.fill(p); rim(ctx, p, 1.6); } },
  mushroom(ctx, w, h, rng) { for (const [x, s] of [[0.35, 1], [0.62, 0.7]]) { const st = new Path2D(); st.rect(w * x - 8 * s, h * (1 - 0.38 * s), 16 * s, h * 0.38 * s); ctx.fillStyle = PAL.cream; ctx.fill(st); rim(ctx, st, 2); const cap = new Path2D(); cap.ellipse(w * x, h * (1 - 0.38 * s), 40 * s, 26 * s, 0, Math.PI, 0); cap.closePath(); ctx.fillStyle = PAL.rust; ctx.fill(cap); dots(ctx, cap, 6, PAL.cream, 4 * s, 6 * s, rng, w, h); rim(ctx, cap); } },
  window(ctx, w, h) { ctx.fillStyle = '#ffd890'; ctx.fillRect(0, 0, w, h); },
  // ---- round 3: traveller boxes (128 px cells; rounded rects so box faces meet without corner holes) ----
  body_box(ctx, w, h) { const p = new Path2D(); p.roundRect(2, 2, w - 4, h - 4, 10); ctx.fillStyle = PAL.blue; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#3d5a83'; for (let x = -w; x < w * 2; x += 14) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 26, h); ctx.lineTo(x + 31, h); ctx.lineTo(x + 5, 0); ctx.fill(); } ctx.fillStyle = PAL.rust; ctx.fillRect(0, 0, w, h * 0.12); ctx.fillStyle = PAL.wood; ctx.fillRect(0, h * 0.62, w, h * 0.09); ctx.fillStyle = PAL.mustard; ctx.fillRect(w * 0.46, h * 0.61, w * 0.1, h * 0.11); for (let y = 0.24; y < 0.6; y += 0.14) { ctx.fillStyle = PAL.cream; ctx.beginPath(); ctx.arc(w * 0.5, h * y, 3.4, 0, 7); ctx.fill(); } ctx.restore(); rim(ctx, p, 1.4, PAL.blue); },
  body_back(ctx, w, h) { const p = new Path2D(); p.roundRect(2, 2, w - 4, h - 4, 10); ctx.fillStyle = PAL.blue; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.rust; ctx.fillRect(0, 0, w, h * 0.12); ctx.fillStyle = PAL.wood; ctx.fillRect(0, h * 0.62, w, h * 0.09); const pk = new Path2D(); pk.roundRect(w * 0.18, h * 0.16, w * 0.64, h * 0.5, 9); ctx.fillStyle = PAL.wood2; ctx.fill(pk); hatch(ctx, pk, PAL.wood, w, h, 7, 0.6); ctx.fillStyle = PAL.mustard; ctx.fillRect(w * 0.44, h * 0.3, w * 0.12, h * 0.1); ctx.restore(); rim(ctx, pk, 1.2, PAL.wood2); rim(ctx, p, 1.4, PAL.blue); },
  body_side(ctx, w, h) { const p = new Path2D(); p.roundRect(2, 2, w - 4, h - 4, 10); ctx.fillStyle = '#46658f'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = PAL.rust; ctx.fillRect(0, 0, w, h * 0.12); ctx.fillStyle = PAL.wood; ctx.fillRect(0, h * 0.62, w, h * 0.09); ctx.fillStyle = PAL.wood2; ctx.fillRect(0, h * 0.16, w * 0.3, h * 0.48); ctx.fillStyle = PAL.inkSoft; ctx.fillRect(w * 0.55, 0, w * 0.08, h * 0.62); ctx.restore(); rim(ctx, p, 1.4, PAL.blue); },
  face(ctx, w, h) { const p = new Path2D(); p.roundRect(3, 3, w - 6, h - 6, 30); ctx.fillStyle = '#f2c9a0'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#6b3f22'; ctx.fillRect(0, 0, w, h * 0.2); ctx.restore(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.36, h * 0.52, 5, 0, 7); ctx.arc(w * 0.64, h * 0.52, 5, 0, 7); ctx.fill(); ctx.fillStyle = '#e48f78'; ctx.beginPath(); ctx.arc(w * 0.27, h * 0.68, 7, 0, 7); ctx.arc(w * 0.73, h * 0.68, 7, 0, 7); ctx.fill(); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.66, 7, 0.3, Math.PI - 0.3); ctx.stroke(); rim(ctx, p, 1.4, '#f2c9a0'); },
  head_back(ctx, w, h, rng) { const p = new Path2D(); p.roundRect(3, 3, w - 6, h - 6, 30); ctx.fillStyle = '#6b3f22'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#4a2a16'; ctx.lineWidth = 2; for (let i = 0; i < 9; i++) { const x = w * (0.12 + i * 0.1); ctx.beginPath(); ctx.moveTo(x, h * 0.1); ctx.quadraticCurveTo(x + 8, h * 0.5, x + (rng() - 0.5) * 10, h * 0.92); ctx.stroke(); } ctx.fillStyle = '#f2c9a0'; ctx.fillRect(0, h * 0.86, w, h); ctx.restore(); rim(ctx, p, 1.4, '#6b3f22'); },
  head_side(ctx, w, h) { const p = new Path2D(); p.roundRect(3, 3, w - 6, h - 6, 30); ctx.fillStyle = '#f2c9a0'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#6b3f22'; ctx.fillRect(0, 0, w, h * 0.2); ctx.fillRect(0, 0, w * 0.42, h * 0.9); ctx.restore(); ctx.fillStyle = '#e8b58c'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.55, 8, 11, 0, 0, 7); ctx.fill(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.8, h * 0.52, 4, 0, 7); ctx.fill(); ctx.fillStyle = '#e48f78'; ctx.beginPath(); ctx.arc(w * 0.82, h * 0.68, 6, 0, 7); ctx.fill(); rim(ctx, p, 1.4, '#f2c9a0'); },
  head_top(ctx, w, h, rng) { const p = new Path2D(); p.roundRect(3, 3, w - 6, h - 6, 30); ctx.fillStyle = '#6b3f22'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#4a2a16'; ctx.lineWidth = 2; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w / 2 + Math.cos(i) * w, h / 2 + Math.sin(i) * h); ctx.stroke(); } ctx.restore(); rim(ctx, p, 1.4, '#6b3f22'); },
  hat_brim(ctx, w, h) { const p = new Path2D(); p.ellipse(w / 2, h / 2, w * 0.47, h * 0.47, 0, 0, 7); ctx.fillStyle = PAL.rust; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#8f3520'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.33, 0, 7); ctx.stroke(); ctx.fillStyle = PAL.mustard; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.27, 0, 7); ctx.fill(); ctx.fillStyle = PAL.rust; ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.22, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, p, 1.4, PAL.rust); },
  hat_side(ctx, w, h) { ctx.fillStyle = PAL.rust; ctx.fillRect(0, 0, w, h); ctx.fillStyle = PAL.mustard; ctx.fillRect(0, h * 0.72, w, h * 0.1); ctx.fillStyle = '#8f3520'; ctx.fillRect(0, h * 0.86, w, h * 0.14); ctx.strokeStyle = '#8f3520'; ctx.lineWidth = 1.5; for (let x = 6; x < w; x += 12) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(w / 2 + (x - w / 2) * 0.2, h * 0.7); ctx.stroke(); } },
  limb(ctx, w, h) { ctx.fillStyle = '#3b3530'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = PAL.wood; ctx.fillRect(0, h * 0.7, w, h * 0.08); ctx.fillStyle = '#2a2420'; ctx.fillRect(0, h * 0.85, w, h * 0.15); },
  wing(ctx, w, h) { // a bird seen from above, nose to the canvas top; the crease down the middle is its body
    const p = new Path2D(); p.moveTo(w * 0.5, h * 0.12); p.quadraticCurveTo(w * 0.7, h * 0.36, w * 0.98, h * 0.42); p.lineTo(w * 0.62, h * 0.6); p.lineTo(w * 0.56, h * 0.9); p.lineTo(w * 0.5, h * 0.8); p.lineTo(w * 0.44, h * 0.9); p.lineTo(w * 0.38, h * 0.6); p.lineTo(w * 0.02, h * 0.42); p.quadraticCurveTo(w * 0.3, h * 0.36, w * 0.5, h * 0.12); p.closePath();
    ctx.fillStyle = '#f6f1e6'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#d9cdb5'; ctx.fillRect(0, h * 0.45, w, h); ctx.fillStyle = PAL.bird; ctx.fillRect(0, h * 0.36, w * 0.12, h * 0.1); ctx.fillRect(w * 0.88, h * 0.36, w * 0.12, h * 0.1); ctx.restore(); rim(ctx, p, 1.2, '#e9e2d4'); },
  leafbit(ctx, w, h) { const p = new Path2D(); p.moveTo(w * 0.5, h * 0.06); p.quadraticCurveTo(w * 0.95, h * 0.45, w * 0.5, h * 0.94); p.quadraticCurveTo(w * 0.05, h * 0.45, w * 0.5, h * 0.06); ctx.fillStyle = PAL.orange; ctx.fill(p); ctx.strokeStyle = '#8f3520'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.12); ctx.lineTo(w * 0.5, h * 0.9); ctx.stroke(); rim(ctx, p, 1.2, PAL.orange); },
  leafbit2(ctx, w, h) { const p = new Path2D(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? w * 0.22 : w * 0.44; i ? p.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r) : p.moveTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r); } p.closePath(); ctx.fillStyle = PAL.mustard; ctx.fill(p); rim(ctx, p, 1.2, PAL.mustard); },
  snowbit(ctx, w, h) {   // round 9b (user: "grey like ash"): a six-armed paper flake, near white with a pale blue-grey cut edge
    const c = w / 2, R = w * 0.44, p = new Path2D();
    for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, ca = Math.cos(a), sa = Math.sin(a), ex = c + ca * R, ey = c + sa * R;
      const nx = -sa * w * 0.05, ny = ca * w * 0.05; p.moveTo(c + nx, c + ny); p.lineTo(ex + nx * 0.6, ey + ny * 0.6); p.lineTo(ex - nx * 0.6, ey - ny * 0.6); p.lineTo(c - nx, c - ny); p.closePath();
      for (const t of [0.45, 0.7]) { const bx = c + ca * R * t, by = c + sa * R * t; for (const sgn of [-1, 1]) { const b = a + sgn * 0.75, L = R * (t < 0.6 ? 0.32 : 0.22); p.moveTo(bx + nx * 0.5, by + ny * 0.5); p.lineTo(bx + Math.cos(b) * L, by + Math.sin(b) * L); p.lineTo(bx - nx * 0.5, by - ny * 0.5); p.closePath(); } } }
    p.arc(c, c, w * 0.11, 0, 7);
    ctx.fillStyle = '#ffffff'; ctx.fill(p, 'nonzero'); ctx.strokeStyle = '#a9bcd6'; ctx.lineWidth = 2.6; ctx.stroke(p); ctx.fillStyle = '#ffffff'; ctx.fill(p, 'nonzero'); },   /* the pale blue-grey cut edge shows the flake against snowy ground */
  rainbit(ctx, w, h) { const p = new Path2D(); p.roundRect(w * 0.42, 2, w * 0.16, h - 4, w * 0.08); ctx.fillStyle = '#b9cac6'; ctx.fill(p); ctx.fillStyle = '#e6eeea'; ctx.fillRect(w * 0.45, 4, w * 0.04, h - 8); },
  // ---- round 4: biome pieces (own designs, printed in code) ----
  // ---- round 7: small details (yards, fields, snow, desert), chimney smoke, fireflies, footprints --------------------
  haystack(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(w * 0.12, h * 0.96); p.quadraticCurveTo(w * 0.1, h * 0.42, w * 0.5, h * 0.3); p.quadraticCurveTo(w * 0.9, h * 0.42, w * 0.88, h * 0.96); p.closePath(); ctx.fillStyle = PAL.mustard; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#b8862a'; ctx.lineWidth = 2; for (let i = 0; i < 40; i++) { const x = w * (0.15 + rng() * 0.7), y = h * (0.35 + rng() * 0.6); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 30, y - 10 - rng() * 16); ctx.stroke(); } ctx.fillStyle = PAL.rust; ctx.fillRect(0, h * 0.62, w, 7); ctx.restore(); rim(ctx, p, 3, PAL.mustard); },
  barrow(ctx, w, h) { const tub = new Path2D(); tub.moveTo(w * 0.22, h * 0.52); tub.lineTo(w * 0.78, h * 0.52); tub.lineTo(w * 0.7, h * 0.74); tub.lineTo(w * 0.3, h * 0.74); tub.closePath(); ctx.fillStyle = PAL.roof2; ctx.fill(tub); hatch(ctx, tub, PAL.roof, w, h, 9, 0.6); rim(ctx, tub, 2.6, PAL.roof2); const fr = new Path2D(); fr.rect(w * 0.08, h * 0.5, w * 0.2, h * 0.035); fr.rect(w * 0.64, h * 0.74, w * 0.04, h * 0.2); ctx.fillStyle = PAL.wood; ctx.fill(fr); rim(ctx, fr, 1.6, PAL.wood); const wh = new Path2D(); wh.arc(w * 0.32, h * 0.82, w * 0.09, 0, 7); ctx.fillStyle = '#4a4040'; ctx.fill(wh); ctx.fillStyle = PAL.wood2; ctx.beginPath(); ctx.arc(w * 0.32, h * 0.82, w * 0.03, 0, 7); ctx.fill(); rim(ctx, wh, 2, '#5a5050'); const load = blob(w * 0.5, h * 0.5, w * 0.2, 9, () => 0.5, 0.1); ctx.fillStyle = PAL.orange; ctx.fill(load); rim(ctx, load, 2, PAL.orange); },
  mailbox(ctx, w, h) { const post = new Path2D(); post.rect(w * 0.46, h * 0.45, w * 0.08, h * 0.53); ctx.fillStyle = PAL.wood; ctx.fill(post); rim(ctx, post, 2, PAL.wood); const box = new Path2D(); box.moveTo(w * 0.3, h * 0.46); box.lineTo(w * 0.3, h * 0.3); box.quadraticCurveTo(w * 0.3, h * 0.2, w * 0.5, h * 0.2); box.quadraticCurveTo(w * 0.7, h * 0.2, w * 0.7, h * 0.3); box.lineTo(w * 0.7, h * 0.46); box.closePath(); ctx.fillStyle = PAL.blue; ctx.fill(box); ctx.fillStyle = PAL.cream; ctx.fillRect(w * 0.38, h * 0.32, w * 0.24, h * 0.03); rim(ctx, box, 2.4, PAL.blue); const flag = new Path2D(); flag.rect(w * 0.7, h * 0.24, w * 0.04, h * 0.14); flag.rect(w * 0.7, h * 0.24, w * 0.12, h * 0.05); ctx.fillStyle = PAL.rust; ctx.fill(flag); rim(ctx, flag, 1.4, PAL.rust); },
  well(ctx, w, h, rng) { const base = new Path2D(); base.roundRect(w * 0.18, h * 0.62, w * 0.64, h * 0.34, 10); ctx.fillStyle = PAL.stone; ctx.fill(base); ctx.save(); ctx.clip(base); ctx.strokeStyle = '#7d7466'; ctx.lineWidth = 2.4; for (let y = 0.62, k = 0; y < 1; y += 0.085, k++) { ctx.beginPath(); ctx.moveTo(0, h * y); ctx.lineTo(w, h * y); ctx.stroke(); for (let x = 0.18 + (k % 2) * 0.08; x < 0.85; x += 0.16) { ctx.beginPath(); ctx.moveTo(w * x, h * y); ctx.lineTo(w * x, h * (y + 0.085)); ctx.stroke(); } } ctx.restore(); rim(ctx, base, 3, PAL.stone); const posts = new Path2D(); posts.rect(w * 0.22, h * 0.24, w * 0.05, h * 0.4); posts.rect(w * 0.73, h * 0.24, w * 0.05, h * 0.4); posts.rect(w * 0.22, h * 0.32, w * 0.56, h * 0.03); ctx.fillStyle = PAL.wood; ctx.fill(posts); rim(ctx, posts, 1.8, PAL.wood); const roof = new Path2D(); roof.moveTo(w * 0.12, h * 0.27); roof.lineTo(w * 0.5, h * 0.08); roof.lineTo(w * 0.88, h * 0.27); roof.closePath(); ctx.fillStyle = PAL.roof; ctx.fill(roof); hatch(ctx, roof, '#7a2b18', w, h, 8, 0.6); rim(ctx, roof, 2.6, PAL.roof); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.34); ctx.lineTo(w * 0.5, h * 0.48); ctx.stroke(); const b = new Path2D(); b.rect(w * 0.44, h * 0.48, w * 0.12, h * 0.1); ctx.fillStyle = PAL.wood2; ctx.fill(b); rim(ctx, b, 1.6, PAL.wood2); },
  mill(ctx, w, h) { const t = new Path2D(); t.moveTo(w * 0.36, h * 0.98); t.lineTo(w * 0.42, h * 0.22); t.lineTo(w * 0.58, h * 0.22); t.lineTo(w * 0.64, h * 0.98); t.closePath(); ctx.fillStyle = PAL.wall; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 1.4; for (let y = 0.3; y < 1; y += 0.06) { ctx.beginPath(); ctx.moveTo(0, h * y); ctx.lineTo(w, h * y); ctx.stroke(); } ctx.fillStyle = PAL.wood; ctx.fillRect(w * 0.46, h * 0.8, w * 0.08, h * 0.18); ctx.fillStyle = '#ffd27a'; ctx.fillRect(w * 0.47, h * 0.45, w * 0.06, h * 0.06); ctx.restore(); rim(ctx, t, 3, PAL.wall); const cap = new Path2D(); cap.moveTo(w * 0.36, h * 0.24); cap.lineTo(w * 0.5, h * 0.1); cap.lineTo(w * 0.64, h * 0.24); cap.closePath(); ctx.fillStyle = PAL.roof; ctx.fill(cap); rim(ctx, cap, 2.4, PAL.roof); },
  sails(ctx, w, h) { const c = w / 2; for (let k = 0; k < 4; k++) { ctx.save(); ctx.translate(c, c); ctx.rotate(k * Math.PI / 2 + 0.2); const p = new Path2D(); p.rect(-w * 0.03, -w * 0.46, w * 0.06, w * 0.44); p.rect(w * 0.03, -w * 0.44, w * 0.11, w * 0.34); ctx.fillStyle = k % 2 ? PAL.cream : '#e8d3ad'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = PAL.wood; ctx.lineWidth = 2; for (let y = -0.42; y < -0.1; y += 0.06) { ctx.beginPath(); ctx.moveTo(0, w * y); ctx.lineTo(w * 0.15, w * y); ctx.stroke(); } ctx.restore(); rim(ctx, p, 2, PAL.cream); ctx.restore(); } const hub = new Path2D(); hub.arc(c, c, w * 0.05, 0, 7); ctx.fillStyle = PAL.wood; ctx.fill(hub); rim(ctx, hub, 2, PAL.wood); },
  washline(ctx, w, h, rng) { const p = new Path2D(); p.rect(w * 0.04, h * 0.28, w * 0.025, h * 0.7); p.rect(w * 0.935, h * 0.28, w * 0.025, h * 0.7); ctx.fillStyle = PAL.wood; ctx.fill(p); rim(ctx, p, 1.8, PAL.wood); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w * 0.05, h * 0.32); ctx.quadraticCurveTo(w * 0.5, h * 0.42, w * 0.95, h * 0.32); ctx.stroke(); const cols = [PAL.blue, PAL.rust, PAL.cream, PAL.mustard, '#8a5fa0', PAL.leaf2]; let x = 0.1; for (let i = 0; i < 5; i++) { const ww = 0.1 + rng() * 0.07, y = 0.33 + 0.08 * Math.sin(Math.PI * (x + ww / 2)), c = cols[Math.floor(rng() * cols.length)], cl = new Path2D(); if (i % 2) { cl.moveTo(w * x, h * y); cl.lineTo(w * (x + ww), h * y); cl.lineTo(w * (x + ww - 0.01), h * (y + 0.3)); cl.lineTo(w * (x + ww * 0.6), h * (y + 0.22)); cl.lineTo(w * (x + 0.01), h * (y + 0.3)); } else { cl.moveTo(w * x, h * y); cl.lineTo(w * (x + ww), h * y); cl.lineTo(w * (x + ww), h * (y + 0.26)); cl.lineTo(w * x, h * (y + 0.26)); } cl.closePath(); ctx.fillStyle = c; ctx.fill(cl); ctx.save(); ctx.clip(cl); ctx.strokeStyle = mixc(c, '#2a160a', 0.3); ctx.lineWidth = 2; for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(w * x, h * (y + 0.05 + k * 0.06)); ctx.lineTo(w * (x + ww), h * (y + 0.05 + k * 0.06)); ctx.stroke(); } ctx.restore(); rim(ctx, cl, 1.8, c); ctx.fillStyle = PAL.wood2; ctx.fillRect(w * (x + 0.01), h * (y - 0.02), 4, 10); ctx.fillRect(w * (x + ww - 0.015), h * (y - 0.02), 4, 10); x += ww + 0.04 + rng() * 0.03; } },
  pots(ctx, w, h, rng) { for (const [x, s, c] of [[0.32, 1, PAL.rust], [0.6, 0.78, '#c97a45'], [0.78, 0.6, PAL.orange]]) { const p = new Path2D(); p.moveTo(w * (x - 0.13 * s), h * (1 - 0.42 * s)); p.lineTo(w * (x + 0.13 * s), h * (1 - 0.42 * s)); p.quadraticCurveTo(w * (x + 0.17 * s), h * (1 - 0.2 * s), w * (x + 0.09 * s), h * 0.97); p.lineTo(w * (x - 0.09 * s), h * 0.97); p.quadraticCurveTo(w * (x - 0.17 * s), h * (1 - 0.2 * s), w * (x - 0.13 * s), h * (1 - 0.42 * s)); p.closePath(); ctx.fillStyle = c; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = PAL.cream; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(0, h * (1 - 0.3 * s)); ctx.lineTo(w, h * (1 - 0.3 * s)); ctx.stroke(); ctx.fillStyle = PAL.ink; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(w * (x - 0.08 * s + i * 0.055 * s), h * (1 - 0.2 * s), 2.4, 0, 7); ctx.fill(); } ctx.restore(); rim(ctx, p, 2.4, c); } },
  skis(ctx, w, h) { for (const [x, c] of [[0.38, PAL.rust], [0.52, PAL.blue]]) { const p = new Path2D(); p.moveTo(w * x, h * 0.98); p.lineTo(w * (x + 0.07), h * 0.98); p.lineTo(w * (x + 0.12), h * 0.12); p.quadraticCurveTo(w * (x + 0.11), h * 0.04, w * (x + 0.05), h * 0.1); p.closePath(); ctx.fillStyle = c; ctx.fill(p); ctx.fillStyle = PAL.cream; ctx.fillRect(w * (x + 0.04), h * 0.5, w * 0.06, h * 0.04); rim(ctx, p, 2, c); } const pole = new Path2D(); pole.rect(w * 0.7, h * 0.2, w * 0.02, h * 0.78); pole.arc(w * 0.71, h * 0.9, w * 0.04, 0, 7); ctx.fillStyle = '#4a4040'; ctx.fill(pole); rim(ctx, pole, 1.4, '#5a5050'); },
  bunting(ctx, w, h, rng) { const p = new Path2D(); p.rect(w * 0.06, h * 0.3, w * 0.035, h * 0.68); p.rect(w * 0.905, h * 0.3, w * 0.035, h * 0.68); ctx.fillStyle = PAL.wood; ctx.fill(p); rim(ctx, p, 1.8, PAL.wood); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w * 0.08, h * 0.33); ctx.quadraticCurveTo(w * 0.5, h * 0.46, w * 0.92, h * 0.33); ctx.stroke(); const cols = [PAL.rust, PAL.mustard, PAL.blue, PAL.cream, PAL.leaf2]; for (let i = 0; i < 9; i++) { const u = 0.13 + i * 0.087, y = 0.33 + 0.13 * Math.sin(Math.PI * (u - 0.08) / 0.84) * 0.95, f = new Path2D(); f.moveTo(w * (u - 0.035), h * y); f.lineTo(w * (u + 0.035), h * y); f.lineTo(w * u, h * (y + 0.13)); f.closePath(); const c = cols[i % cols.length]; ctx.fillStyle = c; ctx.fill(f); rim(ctx, f, 1.4, c); } },
  puff(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.52, w * 0.38, 11, rng, 0.16); ctx.fillStyle = '#e4dccd'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#c2b8a8'; ctx.beginPath(); ctx.arc(w * 0.6, h * 0.66, w * 0.3, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, p, 1.6, '#e6dccd'); },
  puff2(ctx, w, h, rng) { DRAW.puff(ctx, w, h, rng); },
  // a paper butterfly seen from above, body down the middle (the crease): two pairs of rounded wings, a contrasting band
  // and ink dots (families-paper.md §4: a dark third value, motifs that contrast with their base)
  bfly(ctx, w, h, rng) {
    // round 8b: printed in near-white with a soft grey band, tinted per instance (waterlife.js DRIFT.butterflies.tints), so one
    // atlas cell gives six wing colours; the ink dots and body stay dark under every tint
    const c1 = '#f4efe4', c2 = '#cfc6b6';
    for (const sx of [-1, 1]) {
      const up = new Path2D(); up.ellipse(w / 2 + sx * w * 0.21, h * 0.38, w * 0.22, h * 0.2, sx * 0.5, 0, 7);
      const lo = new Path2D(); lo.ellipse(w / 2 + sx * w * 0.16, h * 0.66, w * 0.14, h * 0.15, -sx * 0.4, 0, 7);
      for (const [p, c] of [[lo, c1], [up, c1]]) { ctx.fillStyle = c; ctx.fill(p); }
      ctx.save(); ctx.clip(up); ctx.fillStyle = c2; ctx.beginPath(); ctx.ellipse(w / 2 + sx * w * 0.22, h * 0.36, w * 0.1, h * 0.09, 0, 0, 7); ctx.fill(); ctx.restore();
      ctx.fillStyle = PAL.ink; for (const [dx, dy, r] of [[0.33, 0.3, 0.035], [0.26, 0.47, 0.025], [0.2, 0.7, 0.025]]) { ctx.beginPath(); ctx.arc(w / 2 + sx * w * dx, h * dy, w * r, 0, 7); ctx.fill(); }
      rim(ctx, up, 1.3, c1); rim(ctx, lo, 1.3, c1);
    }
    ctx.strokeStyle = PAL.ink; ctx.lineWidth = w * 0.05; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(w / 2, h * 0.24); ctx.lineTo(w / 2, h * 0.8); ctx.stroke();
  },
  firefly(ctx, w, h) { const p = new Path2D(); p.arc(w / 2, h / 2, w * 0.2, 0, 7); ctx.fillStyle = '#2c3a52'; ctx.fill(p); },   // the window-glass key colour (look.js winMask): glows warm at night
  footprint(ctx, w, h) { ctx.fillStyle = '#9fb0c4'; for (const [x, y] of [[0.36, 0.34], [0.62, 0.66]]) { ctx.beginPath(); ctx.ellipse(w * x, h * y, w * 0.08, h * 0.14, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(w * x, h * (y - 0.15), w * 0.06, h * 0.05, 0, 0, 7); ctx.fill(); } },
  pine3(ctx, w, h, rng) { DRAW.pine(ctx, w, h, rng, ['#3f6248', '#2a4636'], 0, 5, 0.8); },
  snowpine(ctx, w, h, rng) { DRAW.pine(ctx, w, h, rng, ['#3f6a4e', '#2c4b3c'], 1, 4, 1); },
  snowpine2(ctx, w, h, rng) { DRAW.pine(ctx, w, h, rng, ['#4b7656', '#33553f'], 1.4, 3, 1.15); },
  fern(ctx, w, h, rng) {
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (k - 3) * 0.32, L = h * (0.55 + rng() * 0.25), x0 = w * 0.5, y0 = h * 0.97, c = k % 2 ? '#5d8a44' : '#4a7339';
      for (let i = 1; i < 9; i++) { const t = i / 9, x = x0 + Math.cos(a) * L * t, y = y0 + Math.sin(a) * L * t - L * 0.15 * t * t, s = (1 - t) * 15 + 4;
        for (const sd of [-1, 1]) { const p = new Path2D(); p.ellipse(x + Math.cos(a + sd * 1.2) * s * 0.7, y + Math.sin(a + sd * 1.2) * s * 0.7, s, s * 0.32, a + sd * 1.2, 0, 7); ctx.fillStyle = c; ctx.fill(p); ctx.strokeStyle = '#2d4a24'; ctx.lineWidth = 1.2; ctx.stroke(p); } }
      ctx.strokeStyle = '#3a5a2c'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x0 + Math.cos(a) * L * 0.5, y0 + Math.sin(a) * L * 0.5, x0 + Math.cos(a) * L, y0 + Math.sin(a) * L - L * 0.15); ctx.stroke();
    }
  },
  birch(ctx, w, h, rng) {
    const trunk = new Path2D(); trunk.moveTo(w * 0.46, h * 0.98); trunk.lineTo(w * 0.475, h * 0.45); trunk.lineTo(w * 0.525, h * 0.45); trunk.lineTo(w * 0.54, h * 0.98); trunk.closePath();
    ctx.fillStyle = '#f2ede2'; ctx.fill(trunk); ctx.save(); ctx.clip(trunk); ctx.fillStyle = '#2e2a26'; for (let y = h * 0.5; y < h; y += 14 + rng() * 10) ctx.fillRect(w * 0.45 + rng() * 8, y, 6 + rng() * 6, 3); ctx.restore(); rim(ctx, trunk, 2.2, '#d9d2c2');
    const crown = blob(w * 0.5, h * 0.33, w * 0.32, 14, rng, 0.14); ctx.fillStyle = '#c8b94a'; ctx.fill(crown);
    scallops(ctx, crown, 4, 5, '#c8b94a', '#7f7426', '#f3e79a', rng, w, h, 0.02, 0.62); dots(ctx, crown, 8, PAL.rust, 4, 6, rng, w, h * 0.6); rim(ctx, crown, 3, '#c8b94a');
  },
  mushroom2(ctx, w, h, rng) { for (const [x, s] of [[0.3, 0.8], [0.52, 1], [0.72, 0.65]]) { const st = new Path2D(); st.rect(w * x - 7 * s, h * (1 - 0.36 * s), 14 * s, h * 0.36 * s); ctx.fillStyle = '#efe2c6'; ctx.fill(st); rim(ctx, st, 1.8, '#efe2c6'); const cap = new Path2D(); cap.ellipse(w * x, h * (1 - 0.36 * s), 34 * s, 30 * s, 0, Math.PI, 0); cap.closePath(); ctx.fillStyle = '#9a5f33'; ctx.fill(cap); ctx.save(); ctx.clip(cap); ctx.strokeStyle = '#6e3f1f'; ctx.lineWidth = 2; for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.moveTo(w * x, h * (1 - 0.36 * s) - 30 * s); ctx.lineTo(w * x + i * 10 * s, h * (1 - 0.36 * s)); ctx.stroke(); } ctx.restore(); rim(ctx, cap, 2.4, '#9a5f33'); } },
  woodpile(ctx, w, h, rng) { const ends = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4 - r; c++) ends.push([w * (0.24 + c * 0.17 + r * 0.085), h * (0.86 - r * 0.15)]); for (const [x, y] of ends) { const e = new Path2D(); e.arc(x, y, w * 0.085, 0, 7); ctx.fillStyle = PAL.wood2; ctx.fill(e); ctx.strokeStyle = PAL.inkSoft; ctx.lineWidth = 1.4; for (const k of [0.6, 0.3]) { ctx.beginPath(); ctx.arc(x, y, w * 0.085 * k, 0, 7); ctx.stroke(); } rim(ctx, e, 2.2, PAL.wood2); } },
  snowman(ctx, w, h, rng) {
    for (const [y, r] of [[0.8, 0.2], [0.53, 0.15], [0.33, 0.105]]) { const b = new Path2D(); b.arc(w * 0.5, h * y, w * r, 0, 7); ctx.fillStyle = '#fbf7ee'; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = '#dfe3ea'; ctx.beginPath(); ctx.arc(w * 0.56, h * y + w * r * 0.25, w * r, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, b, 2.6, '#e8e6e0'); }
    ctx.fillStyle = PAL.rust; ctx.fillRect(w * 0.37, h * 0.42, w * 0.26, h * 0.04); ctx.fillRect(w * 0.55, h * 0.44, w * 0.06, h * 0.12);
    ctx.fillStyle = PAL.ink; for (const y of [0.5, 0.57, 0.64]) { ctx.beginPath(); ctx.arc(w * 0.5, h * y, 3.4, 0, 7); ctx.fill(); } ctx.beginPath(); ctx.arc(w * 0.46, h * 0.31, 3, 0, 7); ctx.arc(w * 0.54, h * 0.31, 3, 0, 7); ctx.fill();
    ctx.fillStyle = PAL.orange; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.34); ctx.lineTo(w * 0.64, h * 0.355); ctx.lineTo(w * 0.5, h * 0.37); ctx.fill();
    ctx.strokeStyle = PAL.wood; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w * 0.36, h * 0.52); ctx.lineTo(w * 0.18, h * 0.42); ctx.moveTo(w * 0.64, h * 0.52); ctx.lineTo(w * 0.83, h * 0.44); ctx.stroke();
    const hat = new Path2D(); hat.rect(w * 0.42, h * 0.16, w * 0.16, h * 0.08); hat.rect(w * 0.38, h * 0.235, w * 0.24, h * 0.02); ctx.fillStyle = '#3b3530'; ctx.fill(hat); rim(ctx, hat, 1.6, '#5a5048');
  },
  sled(ctx, w, h) { const s = new Path2D(); s.rect(w * 0.16, h * 0.58, w * 0.62, h * 0.1); for (const x of [0.24, 0.5, 0.7]) s.rect(w * x, h * 0.68, w * 0.04, h * 0.14); ctx.fillStyle = PAL.roof; ctx.fill(s); hatch(ctx, s, '#7a2b18', w, h, 9, 0.6); rim(ctx, s, 2.4, PAL.roof); const r = new Path2D(); r.moveTo(w * 0.1, h * 0.85); r.lineTo(w * 0.8, h * 0.85); r.quadraticCurveTo(w * 0.94, h * 0.85, w * 0.9, h * 0.7); r.lineTo(w * 0.86, h * 0.72); r.quadraticCurveTo(w * 0.86, h * 0.8, w * 0.8, h * 0.8); r.lineTo(w * 0.1, h * 0.8); r.closePath(); ctx.fillStyle = '#4a4040'; ctx.fill(r); rim(ctx, r, 1.6, '#6a6060'); },
  snowbush(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.66, w * 0.36, 12, rng, 0.12); ctx.fillStyle = '#5d7f52'; ctx.fill(p); scallops(ctx, p, 3, 4, '#5d7f52', '#33553f', '#a9c48e', rng, w, h, 0.38, 0.98); ctx.save(); ctx.clip(p); const sn = blob(w * 0.5, h * 0.42, w * 0.36, 12, rng, 0.2); ctx.fillStyle = '#fbf7ee'; ctx.fill(sn); ctx.restore(); dots(ctx, p, 5, PAL.berry, 4, 6, rng, w, h); rim(ctx, p, 3, '#5d7f52'); },
  snowrock(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.72, w * 0.36, 9, rng, 0.14); ctx.fillStyle = '#9a9a9e'; ctx.fill(p); hatch(ctx, p, '#6f7078', w, h, 10, 0.5); ctx.save(); ctx.clip(p); const sn = blob(w * 0.48, h * 0.5, w * 0.36, 10, rng, 0.22); ctx.fillStyle = '#fbf7ee'; ctx.fill(sn); ctx.restore(); rim(ctx, p, 3, '#a4a4a8'); },
  cactus(ctx, w, h, rng) {
    const p = new Path2D(); p.roundRect(w * 0.42, h * 0.12, w * 0.16, h * 0.86, w * 0.08); p.roundRect(w * 0.2, h * 0.38, w * 0.12, h * 0.26, w * 0.06); p.roundRect(w * 0.2, h * 0.56, w * 0.3, w * 0.1, w * 0.05); p.roundRect(w * 0.68, h * 0.28, w * 0.12, h * 0.24, w * 0.06); p.roundRect(w * 0.5, h * 0.46, w * 0.3, w * 0.1, w * 0.05);
    ctx.fillStyle = '#5f8a4a'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.strokeStyle = '#3d6232'; ctx.lineWidth = 2; for (let x = 0.2; x < 0.82; x += 0.045) { ctx.beginPath(); ctx.moveTo(w * x, 0); ctx.lineTo(w * x, h); ctx.stroke(); } ctx.fillStyle = '#e8e2c8'; for (let i = 0; i < 26; i++) ctx.fillRect(w * (0.2 + rng() * 0.6), h * (0.12 + rng() * 0.86), 2, 2); ctx.restore();
    petals(ctx, w * 0.5, h * 0.12, 14, '#e86f8a', rng); rim(ctx, p, 3, '#5f8a4a');
  },
  cactus2(ctx, w, h, rng) { for (const [x, y, rx, ry, a] of [[0.5, 0.78, 0.16, 0.2, 0], [0.34, 0.5, 0.12, 0.16, -0.4], [0.64, 0.48, 0.12, 0.15, 0.35], [0.5, 0.28, 0.09, 0.12, 0.1]]) { const p = new Path2D(); p.ellipse(w * x, h * y, w * rx, h * ry, a, 0, 7); ctx.fillStyle = '#6f9a52'; ctx.fill(p); dots(ctx, p, 8, '#e8e2c8', 2, 3, rng, w, h); rim(ctx, p, 2.4, '#6f9a52'); } petals(ctx, w * 0.5, h * 0.17, 10, '#f2b134', rng); petals(ctx, w * 0.27, h * 0.36, 9, '#e86f8a', rng); },
  palm(ctx, w, h, rng) {
    const t = new Path2D(); t.moveTo(w * 0.46, h * 0.98); t.quadraticCurveTo(w * 0.42, h * 0.6, w * 0.53, h * 0.3); t.lineTo(w * 0.58, h * 0.31); t.quadraticCurveTo(w * 0.5, h * 0.62, w * 0.56, h * 0.98); t.closePath(); ctx.fillStyle = '#9a7244'; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.strokeStyle = '#6e4e2c'; ctx.lineWidth = 2.6; for (let y = 0.34; y < 1; y += 0.06) { ctx.beginPath(); ctx.moveTo(0, h * y); ctx.lineTo(w, h * (y - 0.02)); ctx.stroke(); } ctx.restore(); rim(ctx, t, 2.4, '#9a7244');
    for (let k = 0; k < 7; k++) { const a = Math.PI * (1.05 + k * 0.15) + (rng() - 0.5) * 0.1, L = w * (0.34 + rng() * 0.08), x0 = w * 0.555, y0 = h * 0.3; const f = new Path2D(); f.moveTo(x0, y0); f.quadraticCurveTo(x0 + Math.cos(a) * L * 0.6, y0 + Math.sin(a) * L * 0.6 - h * 0.08, x0 + Math.cos(a) * L, y0 + Math.sin(a) * L * 0.7 + h * 0.06); f.quadraticCurveTo(x0 + Math.cos(a) * L * 0.5, y0 + Math.sin(a) * L * 0.4, x0, y0 + 6); ctx.fillStyle = k % 2 ? '#5d8a44' : '#4a7339'; ctx.fill(f); ctx.strokeStyle = '#2d4a24'; ctx.lineWidth = 1.6; ctx.stroke(f); }
    dots(ctx, new Path2D(`M${w * 0.47} ${h * 0.28}h${w * 0.16}v${h * 0.08}h-${w * 0.16}z`), 4, '#6e4e2c', 6, 8, rng, w, h);
  },
  mesa(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(w * 0.08, h * 0.97); p.lineTo(w * 0.2, h * 0.46); p.lineTo(w * 0.36, h * 0.4); p.lineTo(w * 0.62, h * 0.42); p.lineTo(w * 0.8, h * 0.52); p.lineTo(w * 0.92, h * 0.97); p.closePath(); ctx.fillStyle = '#c8683c'; ctx.fill(p); ctx.save(); ctx.clip(p); for (let y = 0.46, k = 0; y < 1; y += 0.08, k++) { ctx.fillStyle = ['#b45a32', '#d98a54', '#a54e2c'][k % 3]; ctx.fillRect(0, h * y, w, h * 0.035); } hatch(ctx, p, '#8c3f22', w, h, 11, 0.35); ctx.restore(); rim(ctx, p, 3, '#c8683c'); },
  scrub(ctx, w, h, rng) { ctx.strokeStyle = '#8a7444'; ctx.lineWidth = 2.6; for (let i = 0; i < 14; i++) { const a = -Math.PI / 2 + (rng() - 0.5) * 2.2, L = h * (0.3 + rng() * 0.35); ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.96); ctx.quadraticCurveTo(w * 0.5 + Math.cos(a) * L * 0.4, h * 0.96 + Math.sin(a) * L * 0.6, w * 0.5 + Math.cos(a) * L, h * 0.96 + Math.sin(a) * L); ctx.stroke(); } dots(ctx, new Path2D(`M0 ${h * 0.4}h${w}v${h * 0.5}h-${w}z`), 16, '#a8a05a', 5, 8, rng, w, h); },
  dune(ctx, w, h, rng) { const p = new Path2D(); p.moveTo(0, h * 0.98); p.bezierCurveTo(w * 0.2, h * 0.5, w * 0.45, h * 0.5, w * 0.62, h * 0.66); p.bezierCurveTo(w * 0.78, h * 0.78, w * 0.9, h * 0.74, w, h * 0.98); p.closePath(); ctx.fillStyle = '#e0b072'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#c99358'; ctx.beginPath(); ctx.moveTo(w * 0.36, h * 0.56); ctx.bezierCurveTo(w * 0.5, h * 0.7, w * 0.6, h * 0.85, w * 0.66, h); ctx.lineTo(w, h); ctx.lineTo(w, h * 0.6); ctx.fill(); ctx.strokeStyle = '#b8814a'; ctx.lineWidth = 2; for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(w * 0.05, h * (0.84 + k * 0.025)); ctx.bezierCurveTo(w * 0.3, h * (0.66 + k * 0.04), w * 0.5, h * (0.7 + k * 0.04), w * 0.95, h * (0.9 + k * 0.02)); ctx.stroke(); } ctx.restore(); rim(ctx, p, 3, '#e0b072'); },
  roof_snow(ctx, w, h, rng) { DRAW.roof(ctx, w, h, rng); ctx.save(); const p = new Path2D(); p.rect(3, 3, w - 6, h - 6); ctx.clip(p); const sn = new Path2D(); sn.moveTo(0, 0); sn.lineTo(w, 0); sn.lineTo(w, h * 0.55); for (let i = 8; i >= 0; i--) sn.quadraticCurveTo(w * (i / 8) + w / 16, h * (0.62 + 0.1 * Math.sin(i * 1.7)), w * ((i - 0.5) / 8), h * 0.55 + (i % 3 ? 0 : h * 0.12)); sn.closePath(); ctx.fillStyle = '#fbf7ee'; ctx.fill(sn); ctx.strokeStyle = '#c9cfd8'; ctx.lineWidth = 2.6; ctx.stroke(sn); ctx.restore();
    // round 7: icicles along the eave (the canvas bottom is the eave)
    for (let x = 10; x < w - 10; x += 18 + rng() * 14) { const L = 12 + rng() * 26, ic = new Path2D(); ic.moveTo(x - 5, h - 4 - L * 0.1); ic.lineTo(x + 5, h - 4 - L * 0.1); ic.lineTo(x + 0.5, h - 4 + L * 0.0 - 2); ic.closePath(); const bar = new Path2D(); bar.moveTo(x - 4, h * 0.9); bar.lineTo(x + 4, h * 0.9); bar.lineTo(x, h * 0.9 + L * 0.35); bar.closePath(); ctx.fillStyle = '#e8f2fa'; ctx.fill(bar); ctx.strokeStyle = '#a9c0d4'; ctx.lineWidth = 1.2; ctx.stroke(bar); void ic; } },
  roof_adobe(ctx, w, h) { const p = new Path2D(); p.rect(3, 3, w - 6, h - 6); ctx.fillStyle = '#c9663a'; ctx.fill(p); ctx.save(); ctx.clip(p); for (let x = 0, k = 0; x < w; x += 20, k++) { ctx.fillStyle = k % 2 ? '#d97a48' : '#b8552e'; ctx.fillRect(x, 0, 18, h); ctx.fillStyle = '#f0a070'; ctx.fillRect(x + 3, 0, 3, h); ctx.fillStyle = '#7a3018'; ctx.fillRect(x + 17, 0, 2, h); } for (let y = 0; y < h; y += 30) { ctx.fillStyle = 'rgba(90,30,10,0.45)'; ctx.fillRect(0, y, w, 3); } ctx.restore(); rim(ctx, p, 3, '#c9663a'); },
  wall_adobe(ctx, w, h, rng) {
    const p = new Path2D(); p.rect(3, 3, w - 6, h - 6); ctx.fillStyle = '#e2b47a'; ctx.fill(p);
    ctx.save(); ctx.clip(p); dots(ctx, p, 60, '#d29e62', 4, 12, rng, w, h); ctx.fillStyle = '#c98f55'; ctx.fillRect(0, h * 0.88, w, h * 0.12);
    ctx.fillStyle = '#7a5230'; for (const x of [0.06, 0.25, 0.44, 0.63, 0.82]) { ctx.fillRect(w * x, h * 0.06, 14, 10); }
    const door = new Path2D(); door.moveTo(w * 0.44, h); door.lineTo(w * 0.44, h * 0.55); door.arc(w * 0.5, h * 0.55, w * 0.06, Math.PI, 0); door.lineTo(w * 0.56, h); door.closePath(); ctx.fillStyle = '#3f6f9a'; ctx.fill(door); ctx.strokeStyle = '#24405a'; ctx.lineWidth = 2; ctx.stroke(door);
    for (const x of [0.15, 0.72]) { const win = new Path2D(); win.moveTo(w * x, h * 0.62); win.lineTo(w * x, h * 0.38); win.arc(w * (x + 0.065), h * 0.38, w * 0.065, Math.PI, 0); win.lineTo(w * (x + 0.13), h * 0.62); win.closePath(); ctx.fillStyle = '#2c3a52'; ctx.fill(win); ctx.strokeStyle = '#3f6f9a'; ctx.lineWidth = 5; ctx.stroke(win); ctx.fillStyle = '#e86f3a'; ctx.fillRect(w * x - 4, h * 0.62, w * 0.13 + 8, 8); }
    ctx.restore(); rim(ctx, p, 3, '#e2b47a');
  },
  wallS_adobe(ctx, w, h, rng) { DRAW.wall_adobe(ctx, w * 2, h, rng); },
  hare(ctx, w, h, rng, f = 0) {
    for (const [x, d] of [[0.36, f ? 0.06 : -0.03], [0.62, f ? -0.05 : 0.04]]) { const l = new Path2D(); l.ellipse(w * (x + d), h * 0.86, w * 0.08, h * 0.05, 0, 0, 7); ctx.fillStyle = '#d6d2ca'; ctx.fill(l); rim(ctx, l, 1.4, '#d6d2ca'); }
    const b = blob(w * 0.52, h * 0.68, w * 0.22, 14, rng, 0.08); ctx.fillStyle = '#f4f1ea'; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = '#dcd6cc'; ctx.fillRect(0, h * 0.74, w, h); ctx.restore(); rim(ctx, b, 2.4, '#e2ded6');
    const hd = new Path2D(); hd.ellipse(w * 0.3, h * 0.55, w * 0.1, h * 0.085, -0.3, 0, 7); ctx.fillStyle = '#f4f1ea'; ctx.fill(hd); rim(ctx, hd, 2, '#e2ded6');
    for (const a of [-0.25, 0.1]) { const e = new Path2D(); e.ellipse(w * (0.34 + a * 0.2), h * 0.32, w * 0.035, h * 0.15, a, 0, 7); ctx.fillStyle = '#f4f1ea'; ctx.fill(e); ctx.fillStyle = '#e8a8a0'; ctx.beginPath(); ctx.ellipse(w * (0.34 + a * 0.2), h * 0.32, w * 0.015, h * 0.1, a, 0, 7); ctx.fill(); rim(ctx, e, 1.6, '#e2ded6'); }
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.26, h * 0.53, 3.4, 0, 7); ctx.fill(); ctx.fillStyle = '#fbf7ee'; ctx.beginPath(); ctx.arc(w * 0.76, h * 0.64, 9, 0, 7); ctx.fill();
  },
  camel(ctx, w, h, rng, f = 0) {
    for (const [x, d] of [[0.3, f ? 0.05 : -0.04], [0.38, f ? -0.05 : 0.04], [0.62, f ? 0.04 : -0.05], [0.7, f ? -0.05 : 0.04]]) { ctx.fillStyle = '#a67a48'; ctx.fillRect(w * (x + d), h * 0.6, 9, h * 0.34); ctx.fillStyle = '#5a4028'; ctx.fillRect(w * (x + d) - 1, h * 0.92, 11, 6); }
    const b = new Path2D(); b.moveTo(w * 0.24, h * 0.62); b.quadraticCurveTo(w * 0.3, h * 0.48, w * 0.4, h * 0.5); b.quadraticCurveTo(w * 0.5, h * 0.28, w * 0.6, h * 0.48); b.quadraticCurveTo(w * 0.72, h * 0.46, w * 0.78, h * 0.62); b.closePath(); ctx.fillStyle = '#c89a60'; ctx.fill(b); hatch(ctx, b, '#a67a48', w, h, 9, 0.4); rim(ctx, b, 2.6, '#c89a60');
    const n = new Path2D(); n.moveTo(w * 0.26, h * 0.58); n.quadraticCurveTo(w * 0.14, h * 0.48, w * 0.17, h * 0.3); n.lineTo(w * 0.08, h * 0.3); n.quadraticCurveTo(w * 0.07, h * 0.24, w * 0.14, h * 0.22); n.lineTo(w * 0.24, h * 0.24); n.quadraticCurveTo(w * 0.24, h * 0.42, w * 0.32, h * 0.52); n.closePath(); ctx.fillStyle = '#c89a60'; ctx.fill(n); rim(ctx, n, 2.2, '#c89a60');
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.16, h * 0.25, 2.8, 0, 7); ctx.fill(); ctx.fillStyle = PAL.rust; ctx.fillRect(w * 0.42, h * 0.43, w * 0.16, h * 0.05); ctx.fillStyle = PAL.mustard; ctx.fillRect(w * 0.42, h * 0.48, w * 0.16, h * 0.03);
  },
  duck(ctx, w, h, rng, f = 0) {
    const b = new Path2D(); b.moveTo(w * 0.22, h * 0.66); b.quadraticCurveTo(w * 0.3, h * 0.88, w * 0.62, h * 0.86); b.quadraticCurveTo(w * 0.86, h * 0.84, w * 0.86, h * 0.6); b.lineTo(w * 0.74, h * 0.64); b.quadraticCurveTo(w * 0.5, h * 0.56, w * 0.32, h * 0.62); b.closePath(); ctx.fillStyle = '#efe7d6'; ctx.fill(b);
    ctx.save(); ctx.clip(b); ctx.fillStyle = '#9a7a5a'; ctx.beginPath(); ctx.ellipse(w * 0.58, h * 0.68, w * 0.2, h * 0.08, 0.1, 0, 7); ctx.fill(); ctx.strokeStyle = '#6e5238'; ctx.lineWidth = 1.6; for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(w * (0.46 + i * 0.07), h * 0.62); ctx.lineTo(w * (0.52 + i * 0.07), h * 0.74); ctx.stroke(); } ctx.fillStyle = '#4a6fa0'; ctx.fillRect(w * 0.62, h * 0.66, w * 0.08, h * 0.03); ctx.restore(); rim(ctx, b, 2.6, '#efe7d6');
    const hy = f ? 0.74 : 0.44, hx = f ? 0.2 : 0.26; const nk = new Path2D(); nk.moveTo(w * 0.28, h * 0.66); nk.quadraticCurveTo(w * (hx + 0.02), h * (hy + 0.12), w * (hx + 0.04), h * (hy + 0.04)); nk.lineTo(w * (hx + 0.14), h * (hy + 0.06)); nk.quadraticCurveTo(w * 0.36, h * 0.6, w * 0.38, h * 0.64); nk.closePath(); ctx.fillStyle = '#3f7a4a'; ctx.fill(nk);
    const hd = new Path2D(); hd.ellipse(w * (hx + 0.07), h * hy, w * 0.085, h * 0.07, 0, 0, 7); ctx.fillStyle = '#2f6a40'; ctx.fill(hd); rim(ctx, hd, 2, '#3f7a4a'); ctx.fillStyle = '#fbf7ee'; ctx.fillRect(w * (hx + 0.02), h * (hy + 0.07), w * 0.1, h * 0.02);
    ctx.fillStyle = '#e89a2c'; ctx.beginPath(); ctx.moveTo(w * (hx + 0.0), h * (hy - 0.01)); ctx.lineTo(w * (hx - 0.1), h * (hy + 0.02)); ctx.lineTo(w * (hx + 0.0), h * (hy + 0.04)); ctx.fill(); ctx.strokeStyle = '#a0601a'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * (hx + 0.05), h * (hy - 0.015), 2.6, 0, 7); ctx.fill();
  },
};

// ground prints: roads and water on the tile, alpha elsewhere; the meadow tone itself is the page shader
/** Road and lane wobble inside a tile, as a share of the tile (world.js onPath mirrors it). */
export const ROAD_WOB = 0.06;
function groundPath(kind, w) {
  // returns list of strokes: centre-line polylines from tile edges (N=top, E=right, S=bottom, W=left) to the centre
  const c = [w / 2, w / 2], N = [w / 2, 0], E = [w, w / 2], S = [w / 2, w], W = [0, w / 2];
  return { straight: [[N, S]], bend: [[N, c, E]], t: [[N, S], [c, E]], cross: [[N, S], [W, E]], end: [[N, c]] }[kind];
}
function strokeLines(ctx, lines, width, color, bend) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  for (const l of lines) { ctx.beginPath(); ctx.moveTo(...l[0]); if (l.length === 3 && bend) ctx.quadraticCurveTo(...l[1], ...l[2]); else for (const p of l.slice(1)) ctx.lineTo(...p); ctx.stroke(); }
}
/** Sample a ground line (straight or quadratic bend) every few px. */
function samplePath(l, step = 4, wob = 0) {
  const out = []; const q = l.length === 3; const n = Math.max(2, Math.ceil(400 / step));
  const a = l[0], b = l[l.length - 1], W = Math.max(...l.flat()), edge = (p) => p[0] <= 0 || p[1] <= 0 || p[0] >= W || p[1] >= W, full = edge(a) && edge(b);
  for (let i = 0; i <= n; i++) {
    const t = i / n; let x, y, dx, dy;
    if (q) { x = (1 - t) ** 2 * l[0][0] + 2 * (1 - t) * t * l[1][0] + t * t * l[2][0]; y = (1 - t) ** 2 * l[0][1] + 2 * (1 - t) * t * l[1][1] + t * t * l[2][1]; dx = 2 * (1 - t) * (l[1][0] - l[0][0]) + 2 * t * (l[2][0] - l[1][0]); dy = 2 * (1 - t) * (l[1][1] - l[0][1]) + 2 * t * (l[2][1] - l[1][1]); }
    else { x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t; dx = b[0] - a[0]; dy = b[1] - a[1]; }
    // round 6 (critics r5: grid roads): roads wobble inside the tile; the offset and its slope are zero at the tile
    // edges and at the centre, so seams and junctions still meet (world.js onPath uses the same curve)
    if (wob) { const f = wob * (full ? Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t) : Math.sin(Math.PI * t) ** 2), L = Math.hypot(dx, dy) || 1; x += (-dy / L) * f; y += (dx / L) * f; }
    out.push([x, y]);
  }
  return out;
}
/** Ragged band: wobbly discs along the line; the wobble repeats per tile edge (sin of the along-line distance) so seams match. */
function raggedBand(ctx, lines, half, col, amp, seed, wob = 0) { ctx.fillStyle = col; for (const l of lines) for (const [x, y] of samplePath(l, 4, wob * Math.max(...l.flat()))) { const k = Math.sin(x * 0.11 + seed) * 0.5 + Math.sin(y * 0.07 + seed * 2) * 0.5; ctx.beginPath(); ctx.arc(x, y, half * (1 + amp * k), 0, 7); ctx.fill(); } }
function road(ctx, w, kind, rng) {
  const lines = groundPath(kind, w);
  raggedBand(ctx, lines, w * 0.19, mixc(PAL.road2, '#8f7a50', 0.35), 0.12, 1, ROAD_WOB); raggedBand(ctx, lines, w * 0.165, PAL.road2, 0.1, 2, ROAD_WOB); raggedBand(ctx, lines, w * 0.13, PAL.road, 0.08, 3, ROAD_WOB);
  ctx.save(); ctx.globalAlpha = 0.5; for (let i = 0; i < 40; i++) { ctx.fillStyle = rng() < 0.5 ? PAL.road2 : PAL.pale; const y = rng() * w, t = y / w; ctx.beginPath(); ctx.arc(w * (0.36 + rng() * 0.28 + (kind === 'straight' ? ROAD_WOB * Math.sin(2 * Math.PI * t) * Math.sin(Math.PI * t) : 0)), y, 2 + rng() * 2, 0, 7); ctx.fill(); } ctx.restore();
  if (kind === 'end') { ctx.fillStyle = PAL.road; ctx.beginPath(); ctx.arc(w / 2, w / 2, w * 0.135, 0, 7); ctx.fill(); }
}
function water(ctx, w, kind, rng) {
  const lines = groundPath(kind, w);
  raggedBand(ctx, lines, w * 0.26, '#cdbf8c', 0.08, 4); raggedBand(ctx, lines, w * 0.235, PAL.foam, 0.06, 5); strokeLines(ctx, lines, w * 0.43, '#2f5f5c', true); strokeLines(ctx, lines, w * 0.4, PAL.water, true); strokeLines(ctx, lines, w * 0.26, '#4b9893', true); strokeLines(ctx, lines, w * 0.13, PAL.water2, true);
  // round 8 (user: "the dashed centre line reads as a road"): no printed centre line; the ripple strokes are drawn by the
  // water shader along the flow (look.js WATER_GLSL)
}
/** A round pond in the middle of a tile print: bank ring, stepped water, a pale rim, lily pads or ice. */
function pond(ctx, w, kind, rng) {
  const c = w / 2, R = w * 0.3;
  const bank = kind === 'ice' ? ['#e9edf2', '#c9d2dc'] : kind === 'oasis' ? ['#e2b47a', '#c99358'] : ['#8faa62', '#6f8f4e'];
  const disc = (r, col) => { ctx.fillStyle = col; ctx.beginPath(); for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2, rr = r * (1 + 0.045 * Math.sin(a * 5 + 1.3) + 0.03 * Math.sin(a * 9)); const x = c + Math.cos(a) * rr, y = c + Math.sin(a) * rr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); ctx.fill(); };
  disc(R * 1.28, bank[1]); disc(R * 1.2, bank[0]);
  if (kind === 'ice') { disc(R * 1.03, '#b9cddd'); disc(R, '#d7e5ee'); disc(R * 0.7, '#c4d8e6'); ctx.strokeStyle = '#f7fbff'; ctx.lineWidth = 2; for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.moveTo(c + (rng() - 0.5) * R, c + (rng() - 0.5) * R); ctx.lineTo(c + (rng() - 0.5) * R * 1.4, c + (rng() - 0.5) * R * 1.4); ctx.stroke(); } ctx.strokeStyle = '#8aa6bc'; ctx.lineWidth = 1.4; for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(c + (rng() - 0.5) * R, c + (rng() - 0.5) * R); ctx.lineTo(c + (rng() - 0.5) * R * 1.3, c + (rng() - 0.5) * R * 1.3); ctx.stroke(); } return; }
  disc(R * 1.06, PAL.foam); disc(R, '#2f5f5c'); disc(R * 0.95, PAL.water); disc(R * 0.66, '#4b9893'); disc(R * 0.36, PAL.water2);
  if (kind !== 'oasis') for (let i = 0; i < 5; i++) { const a = rng() * 6.28, r = R * (0.45 + rng() * 0.4), x = c + Math.cos(a) * r, y = c + Math.sin(a) * r, s = 7 + rng() * 5; ctx.fillStyle = '#5d8a44'; ctx.beginPath(); ctx.arc(x, y, s, 0.4, 6.0); ctx.lineTo(x, y); ctx.fill(); ctx.strokeStyle = '#2d4a24'; ctx.lineWidth = 1.2; ctx.stroke(); if (i % 2) petals(ctx, x + 3, y - 2, 6, '#f2c2d0', rng); }
}
// ---------------------------------------------------------------- round 9: rainforest and spring wood prints
// User (round 9): "a tropical rainforest: big old trees, a ground carpet, flowers, fruit; owls and bats at night, tropical
// creatures by day; forest trails; streams but no ponds" and "a spring blossom wood: peach and cherry blossom (white and
// pink), young leaves, spring shrubs, more flower beds, butterflies, spring creatures". Same rules as every print: a small
// layered collage (3-5 inks, a dark third value, contrasting motifs), the cut edge drawn by rim(), no outline on folds.
const JG = { d: '#1f3d24', m: '#2f5a32', l: '#5f8f45', hi: '#86b85a', teal: '#2e6a58' };
function canopyTier(ctx, cx, cy, rx, ry, cols, rng, w, h) {     // one flat, layered umbrella tier of a rainforest crown
  const p = new Path2D(); const n = 14; for (let i = 0; i <= n; i++) { const a = Math.PI + (i / n) * Math.PI, rr = 1 + (rng() - 0.5) * 0.18; const x = cx + Math.cos(a) * rx * rr, y = cy + Math.sin(a) * ry * rr; i ? p.lineTo(x, y) : p.moveTo(x, y); }
  for (let i = 0; i <= 6; i++) { const x = cx + rx - (i / 6) * rx * 2; p.quadraticCurveTo(x + rx / 6, cy + ry * 0.38, x, cy + ry * (0.12 + 0.1 * rng())); }
  p.closePath(); ctx.fillStyle = cols[0]; ctx.fill(p);
  scallops(ctx, p, 2, 5, cols[0], cols[1], cols[2], rng, w, h, (cy - ry) / h, (cy + ry * 0.4) / h);
  rim(ctx, p, 2.8, mixc(cols[0], '#10240f', 0.55)); return p;   // a darker base keeps the lit edge green (a pale one read as snow on the tiers)
}
function vine(ctx, x0, y0, len, rng, col = JG.m) {             // a hanging liana with small leaves
  ctx.strokeStyle = '#4a3a22'; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(x0, y0); const sw = (rng() - 0.5) * 30; ctx.bezierCurveTo(x0 + sw, y0 + len * 0.3, x0 - sw, y0 + len * 0.7, x0 + sw * 0.4, y0 + len); ctx.stroke();
  for (let t = 0.15; t < 1; t += 0.17) { const x = x0 + sw * (0.75 * t - 1.6 * t * t + t * t * t) * 1.2, y = y0 + len * t; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x + (t * 9 % 2 ? 6 : -6), y, 7, 3.5, t * 4, 0, 7); ctx.fill(); }
}
function blossom(ctx, clip, n, cols, rng, w, h, r = 16, y0 = 0.08, y1 = 0.62) {   // clusters of five-petal blossom with a dark eye
  ctx.save(); ctx.clip(clip);
  for (let i = 0; i < n; i++) { const x = w * (0.1 + rng() * 0.8), y = h * (y0 + rng() * (y1 - y0)), c = cols[Math.floor(rng() * cols.length)];
    const p = new Path2D(); for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + rng() * 0.4; p.moveTo(x, y); p.ellipse(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.48, r * 0.34, a, 0, 7); }
    ctx.fillStyle = c; ctx.fill(p); ctx.strokeStyle = mixc(c, '#6a2a3a', 0.45); ctx.lineWidth = 1.3; ctx.stroke(p);
    ctx.fillStyle = mixc(c, '#8a2246', 0.6); ctx.beginPath(); ctx.arc(x, y, r * 0.16, 0, 7); ctx.fill(); }
  ctx.restore();
}
function blossomTree(ctx, w, h, rng, cols, opt = {}) {          // cherry / peach: dark crooked boughs under a cloud of blossom
  const bark = opt.bark || '#5a3a32';
  const t = new Path2D(); t.moveTo(w * 0.44, h * 0.98); t.quadraticCurveTo(w * 0.47, h * 0.75, w * 0.42, h * 0.6); t.lineTo(w * 0.5, h * 0.58); t.quadraticCurveTo(w * 0.53, h * 0.76, w * 0.57, h * 0.98); t.closePath();
  ctx.fillStyle = bark; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.strokeStyle = mixc(bark, '#d8c0b0', 0.35); ctx.lineWidth = 2; for (let y = 0.62; y < 1; y += 0.05) { ctx.beginPath(); ctx.moveTo(0, h * y); ctx.lineTo(w, h * y + 3); ctx.stroke(); } ctx.restore(); rim(ctx, t, 2.4, bark);
  ctx.strokeStyle = bark; ctx.lineCap = 'round'; for (const [a, l] of [[-0.9, 0.24], [-2.3, 0.22], [-1.6, 0.26]]) { ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(w * 0.47, h * 0.62); ctx.quadraticCurveTo(w * 0.47 + Math.cos(a) * w * l * 0.5, h * 0.62 + Math.sin(a) * h * l * 0.3, w * 0.47 + Math.cos(a) * w * l, h * 0.62 + Math.sin(a) * h * l); ctx.stroke(); }
  const crown = new Path2D(); const lobes = opt.spread ? [[0.3, 0.42, 0.22], [0.5, 0.32, 0.25], [0.7, 0.42, 0.22], [0.5, 0.5, 0.2]] : [[0.5, 0.26, 0.24], [0.32, 0.4, 0.22], [0.68, 0.4, 0.22], [0.5, 0.48, 0.22]];
  for (const [x, y, r] of lobes) crown.addPath(blob(w * x, h * y, w * r, 13, rng, 0.12));
  ctx.fillStyle = cols[0]; ctx.fill(crown);
  ctx.save(); ctx.clip(crown); for (const [x, y, r] of lobes) { ctx.beginPath(); ctx.arc(w * x, h * (y + 0.06), w * r * 0.9, Math.PI * 0.05, Math.PI * 0.95); ctx.fillStyle = cols[1]; ctx.globalAlpha = 0.4; ctx.fill(); ctx.globalAlpha = 1; } ctx.restore();
  blossom(ctx, crown, opt.n || 22, cols.slice(2), rng, w, h, opt.r || 15);
  if (opt.leaf) bigLeaves(ctx, crown, 3, opt.leaf, mixc(opt.leaf, '#1f3a14', 0.5), rng, w, h * 0.7, 14);
  rim(ctx, crown, 2.8, cols[0]);
}
function trail(ctx, w, kind, rng) {                             // a narrow forest trail: dark humus, a lighter tread, leaf litter and roots
  const lines = groundPath(kind, w);
  raggedBand(ctx, lines, w * 0.075, '#6a5030', 0.22, 11, ROAD_WOB); raggedBand(ctx, lines, w * 0.058, '#9a7a4a', 0.2, 12, ROAD_WOB); raggedBand(ctx, lines, w * 0.038, '#b89a68', 0.18, 13, ROAD_WOB);   // narrow and earthy, not a road
  for (const l of lines) for (const [x, y] of samplePath(l, 22, ROAD_WOB * w)) { if (rng() < 0.5) { ctx.fillStyle = ['#c2642c', '#6f8f3c', '#d9a43c'][Math.floor(rng() * 3)]; ctx.beginPath(); ctx.ellipse(x + (rng() - 0.5) * w * 0.12, y + (rng() - 0.5) * 8, 5, 2.4, rng() * 3, 0, 7); ctx.fill(); }
    if (rng() < 0.16) { ctx.strokeStyle = '#4a3420'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(x - w * 0.09, y); ctx.quadraticCurveTo(x, y + 6, x + w * 0.09, y - 3); ctx.stroke(); } }   // roots across the trail
  if (kind === 'end') { ctx.fillStyle = '#7a5a34'; ctx.beginPath(); ctx.arc(w / 2, w / 2, w * 0.1, 0, 7); ctx.fill(); }
}
function stream(ctx, w, kind, rng) {                            // a narrow jungle stream: mossy banks, stepped teal water, stones
  const lines = groundPath(kind, w);
  raggedBand(ctx, lines, w * 0.17, '#4a5a2c', 0.12, 21); raggedBand(ctx, lines, w * 0.15, '#b9c79a', 0.08, 22);
  strokeLines(ctx, lines, w * 0.27, '#24534c', true); strokeLines(ctx, lines, w * 0.245, PAL.water, true); strokeLines(ctx, lines, w * 0.16, '#4b9893', true); strokeLines(ctx, lines, w * 0.07, PAL.water2, true);
  for (const l of lines) for (const [x, y] of samplePath(l, 40)) if (rng() < 0.45) { const sx = x + (rng() < 0.5 ? -1 : 1) * w * (0.1 + rng() * 0.03); const st = blob(sx, y, 7 + rng() * 5, 8, rng, 0.2); ctx.fillStyle = '#8f8a7a'; ctx.fill(st); ctx.fillStyle = '#6f8f4e'; ctx.beginPath(); ctx.ellipse(sx - 2, y - 3, 4, 2, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#4a463c'; ctx.lineWidth = 1.2; ctx.stroke(st); }
}
Object.assign(DRAW, {
  jgiant(ctx, w, h, rng) {    // a rainforest giant: flared buttress roots, a tall trunk, three flat layered crowns, lianas, epiphyte flowers
    const bark = '#6e5a42', t = new Path2D(); t.moveTo(w * 0.2, h * 0.985);
    t.quadraticCurveTo(w * 0.36, h * 0.93, w * 0.41, h * 0.78); t.lineTo(w * 0.44, h * 0.34); t.lineTo(w * 0.56, h * 0.34); t.lineTo(w * 0.59, h * 0.78); t.quadraticCurveTo(w * 0.64, h * 0.93, w * 0.8, h * 0.985);
    t.lineTo(w * 0.62, h * 0.985); t.quadraticCurveTo(w * 0.55, h * 0.92, w * 0.52, h * 0.985); t.lineTo(w * 0.48, h * 0.985); t.quadraticCurveTo(w * 0.45, h * 0.92, w * 0.38, h * 0.985); t.closePath();
    ctx.fillStyle = bark; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 2.4; for (let x = 0.4; x < 0.62; x += 0.035) { ctx.beginPath(); ctx.moveTo(w * x, h * 0.34); ctx.quadraticCurveTo(w * (x + (rng() - 0.5) * 0.02), h * 0.7, w * x + (x - 0.5) * w * 0.6, h); ctx.stroke(); }
    ctx.fillStyle = '#6f8f4e'; for (let i = 0; i < 14; i++) { ctx.beginPath(); ctx.ellipse(w * (0.42 + rng() * 0.16), h * (0.4 + rng() * 0.5), 7, 3, rng() * 3, 0, 7); ctx.fill(); } ctx.restore(); rim(ctx, t, 3, bark);   // moss on the bark
    const tiers = [[0.5, 0.36, 0.46, 0.09, [JG.m, JG.d, JG.hi]], [0.42, 0.24, 0.34, 0.08, [JG.l, JG.m, JG.hi]], [0.6, 0.13, 0.28, 0.07, ['#4f7f3a', JG.d, '#c8e08a']]];
    const crowns = tiers.map(([x, y, rx, ry, c]) => canopyTier(ctx, w * x, h * y, w * rx, h * ry, c, rng, w, h));
    for (let i = 0; i < 6; i++) vine(ctx, w * (0.12 + rng() * 0.76), h * (0.38 + rng() * 0.04), h * (0.12 + rng() * 0.22), rng);
    for (const c of crowns) { bigLeaves(ctx, c, 3, JG.hi, JG.d, rng, w, h * 0.5, 20); blossom(ctx, c, 3, ['#e8486a', '#f2a03a', '#f7e2ec'], rng, w, h, 12, 0.05, 0.42); }
  },
  jtree(ctx, w, h, rng) {     // broad layered crown, aerial roots (a fig)
    const bark = '#7a6a50', t = new Path2D(); t.moveTo(w * 0.42, h * 0.98); t.lineTo(w * 0.45, h * 0.5); t.lineTo(w * 0.55, h * 0.5); t.lineTo(w * 0.58, h * 0.98); t.closePath(); ctx.fillStyle = bark; ctx.fill(t); rim(ctx, t, 2.4, bark);
    ctx.strokeStyle = '#5a4a34'; ctx.lineWidth = 2; for (let i = 0; i < 7; i++) { const x = w * (0.3 + i * 0.065); ctx.beginPath(); ctx.moveTo(x, h * 0.48); ctx.quadraticCurveTo(x + (rng() - 0.5) * 12, h * 0.75, x + (x - w / 2) * 0.2, h * 0.98); ctx.stroke(); }
    for (const [y, rx, c] of [[0.44, 0.46, [JG.m, JG.d, JG.hi]], [0.3, 0.38, [JG.l, JG.m, '#9ccc6a']], [0.17, 0.26, ['#6a9a48', JG.m, '#a8d270']]]) { const p = canopyTier(ctx, w * 0.5, h * y, w * rx, h * 0.1, c, rng, w, h); bigLeaves(ctx, p, 2, '#cfe39a', JG.d, rng, w, h * 0.5, 16); }
  },
  jtree2(ctx, w, h, rng) {    // an emergent with clumped crowns and mangoes
    const bark = '#8a7454', t = new Path2D(); t.moveTo(w * 0.45, h * 0.98); t.quadraticCurveTo(w * 0.47, h * 0.6, w * 0.44, h * 0.42); t.lineTo(w * 0.54, h * 0.42); t.quadraticCurveTo(w * 0.52, h * 0.6, w * 0.56, h * 0.98); t.closePath(); ctx.fillStyle = bark; ctx.fill(t); hatch(ctx, t, '#5a4a34', w, h, 8, 0.4); rim(ctx, t, 2.4, bark);
    const c = new Path2D(); for (const [x, y, r] of [[0.5, 0.2, 0.2], [0.3, 0.34, 0.2], [0.7, 0.32, 0.2], [0.5, 0.42, 0.18]]) c.addPath(blob(w * x, h * y, w * r, 12, rng, 0.1));
    ctx.fillStyle = '#3f6e38'; ctx.fill(c); scallops(ctx, c, 3, 4, '#3f6e38', JG.d, '#b8d77e', rng, w, h, 0.04, 0.58); bigLeaves(ctx, c, 4, '#6a9a48', JG.d, rng, w, h * 0.6, 18);
    ctx.save(); ctx.clip(c); for (let i = 0; i < 5; i++) { const x = w * (0.25 + rng() * 0.5), y = h * (0.3 + rng() * 0.22); ctx.fillStyle = rng() < 0.5 ? '#f2a03a' : '#e8c048'; ctx.beginPath(); ctx.ellipse(x, y, 9, 13, 0.3, 0, 7); ctx.fill(); ctx.strokeStyle = '#8a4a1a'; ctx.lineWidth = 1.6; ctx.stroke(); ctx.fillStyle = '#fff2c8'; ctx.beginPath(); ctx.arc(x - 3, y - 4, 3, 0, 7); ctx.fill(); } ctx.restore();
    rim(ctx, c, 2.8, '#3f6e38');
  },
  treefern(ctx, w, h, rng) {  // a shaggy thin trunk and a crown of pinnate fronds
    const t = new Path2D(); t.rect(w * 0.47, h * 0.35, w * 0.06, h * 0.63); ctx.fillStyle = '#5a4630'; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.fillStyle = '#3a2c1c'; for (let y = 0.36; y < 1; y += 0.035) ctx.fillRect(w * 0.46, h * y, w * 0.08, 2.5); ctx.restore(); rim(ctx, t, 2, '#5a4630');
    for (let k = 0; k < 9; k++) { const a = Math.PI * (1.02 + k * 0.12), L = w * (0.32 + rng() * 0.06), x0 = w * 0.5, y0 = h * 0.35, x1 = x0 + Math.cos(a) * L, y1 = y0 + Math.sin(a) * L * 0.5 + h * 0.1;
      ctx.strokeStyle = '#2f5a32'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, y0 - h * 0.08, x1, y1); ctx.stroke();
      for (let u = 0.15; u < 1; u += 0.08) { const bx = x0 + (x1 - x0) * u, by = y0 + (y1 - y0) * u - h * 0.08 * 4 * u * (1 - u), l2 = 12 * (1 - u * 0.6); ctx.strokeStyle = k % 2 ? '#5f8f45' : '#4a7a3a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - l2 * 0.4, by + l2); ctx.moveTo(bx, by); ctx.lineTo(bx + l2 * 0.4, by + l2); ctx.stroke(); } }
  },
  monstera(ctx, w, h, rng) {  // split heart-shaped leaves on long stalks
    for (let i = 0; i < 5; i++) { const x = w * (0.2 + i * 0.15 + (rng() - 0.5) * 0.06), y = h * (0.35 + rng() * 0.22), s = w * (0.16 + rng() * 0.05), a = (rng() - 0.5) * 0.8;
      ctx.strokeStyle = '#3f6a30'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.98); ctx.quadraticCurveTo(x, h * 0.8, x, y + s * 0.6); ctx.stroke();
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); const lf = new Path2D(); lf.moveTo(0, s * 0.7); lf.bezierCurveTo(-s * 1.1, s * 0.4, -s * 0.9, -s * 0.9, 0, -s * 0.5); lf.bezierCurveTo(s * 0.9, -s * 0.9, s * 1.1, s * 0.4, 0, s * 0.7); lf.closePath();
      const c = i % 2 ? '#2f6a38' : '#3f7a3a'; ctx.fillStyle = c; ctx.fill(lf); ctx.save(); ctx.clip(lf); ctx.strokeStyle = '#1f4a24'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, s * 0.6); ctx.lineTo(0, -s * 0.45); ctx.stroke();
      ctx.fillStyle = '#efe2c6'; for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(sd * s * (0.62 - k * 0.04), s * (0.1 - k * 0.32), s * 0.28, s * 0.045, sd * 0.4, 0, 7); ctx.fill(); }   // the splits
      ctx.restore(); rim(ctx, lf, 2.2, c); ctx.restore(); }
  },
  banana(ctx, w, h, rng) {    // a pseudo-stem, big paddle leaves (torn), a hanging bunch and a purple bud
    const st = new Path2D(); st.moveTo(w * 0.45, h * 0.98); st.lineTo(w * 0.47, h * 0.36); st.lineTo(w * 0.53, h * 0.36); st.lineTo(w * 0.55, h * 0.98); st.closePath(); ctx.fillStyle = '#7a9a4a'; ctx.fill(st); hatch(ctx, st, '#5a7a34', w, h, 7, 0.5); rim(ctx, st, 2, '#7a9a4a');
    for (let k = 0; k < 6; k++) { const a = Math.PI * (1.08 + k * 0.17), L = w * 0.42; ctx.save(); ctx.translate(w * 0.5, h * 0.36); ctx.rotate(a + Math.PI); const lf = new Path2D(); lf.moveTo(0, 0); lf.quadraticCurveTo(L * 0.5, -L * 0.22, L, -L * 0.04); lf.quadraticCurveTo(L * 0.5, L * 0.18, 0, 0); const c = k % 2 ? '#5f9a3e' : '#4a8a36'; ctx.fillStyle = c; ctx.fill(lf);
      ctx.save(); ctx.clip(lf); ctx.strokeStyle = '#2f5a24'; ctx.lineWidth = 1.6; for (let u = 0.15; u < 1; u += 0.1) { ctx.beginPath(); ctx.moveTo(L * u, -L * 0.02); ctx.lineTo(L * (u + 0.05), -L * 0.2); ctx.stroke(); } ctx.restore(); rim(ctx, lf, 1.8, c); ctx.restore(); }
    for (let i = 0; i < 9; i++) { const x = w * (0.53 + (i % 3) * 0.035), y = h * (0.44 + Math.floor(i / 3) * 0.05); ctx.fillStyle = i % 4 ? '#d8d040' : '#a8c040'; ctx.beginPath(); ctx.ellipse(x, y, 4, 11, -0.4, 0, 7); ctx.fill(); ctx.strokeStyle = '#6a6a1a'; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.fillStyle = '#7a2a5a'; ctx.beginPath(); ctx.ellipse(w * 0.57, h * 0.62, 8, 13, -0.2, 0, 7); ctx.fill(); ctx.strokeStyle = '#3a1028'; ctx.lineWidth = 1.4; ctx.stroke();
  },
  papaya(ctx, w, h, rng) {    // a slender trunk, a crown of palmate leaves, green and orange fruit under it
    const t = new Path2D(); t.moveTo(w * 0.47, h * 0.98); t.lineTo(w * 0.485, h * 0.3); t.lineTo(w * 0.515, h * 0.3); t.lineTo(w * 0.53, h * 0.98); t.closePath(); ctx.fillStyle = '#9a8a6a'; ctx.fill(t); ctx.save(); ctx.clip(t); ctx.fillStyle = '#6a5a40'; for (let y = 0.32; y < 1; y += 0.05) ctx.fillRect(0, h * y, w, 2); ctx.restore(); rim(ctx, t, 1.8, '#9a8a6a');
    for (let k = 0; k < 8; k++) { const a = Math.PI * (1.0 + k * 0.14), L = w * 0.3, x1 = w * 0.5 + Math.cos(a) * L, y1 = h * 0.3 + Math.sin(a) * L * 0.6 + h * 0.06; ctx.strokeStyle = '#6a8a3a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.3); ctx.lineTo(x1, y1); ctx.stroke();
      const lf = new Path2D(); for (let j = 0; j < 5; j++) { const b = a + (j - 2) * 0.35; lf.moveTo(x1, y1); lf.ellipse(x1 + Math.cos(b) * 12, y1 + Math.sin(b) * 9, 13, 5, b, 0, 7); } const c = k % 2 ? '#4f8a3a' : '#6a9a48'; ctx.fillStyle = c; ctx.fill(lf); rim(ctx, lf, 1.4, c); }
    for (let i = 0; i < 6; i++) { const x = w * (0.44 + (i % 3) * 0.06), y = h * (0.36 + Math.floor(i / 3) * 0.06); ctx.fillStyle = i < 2 ? '#f2902a' : '#8ab040'; ctx.beginPath(); ctx.ellipse(x, y, 8, 12, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#4a5a1a'; ctx.lineWidth = 1.4; ctx.stroke(); }
  },
  heliconia(ctx, w, h, rng) { // tall stems with zigzag red-and-yellow bracts and paddle leaves
    for (let i = 0; i < 3; i++) { const x = w * (0.3 + i * 0.2), top = h * (0.25 + rng() * 0.12); ctx.strokeStyle = '#3f6a30'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, h * 0.98); ctx.lineTo(x, top); ctx.stroke();
      const lf = new Path2D(); lf.ellipse(x + (i % 2 ? -18 : 18), h * 0.7, 26, 9, i % 2 ? 0.9 : -0.9, 0, 7); ctx.fillStyle = '#4a8a36'; ctx.fill(lf); rim(ctx, lf, 1.6, '#4a8a36');
      for (let k = 0; k < 5; k++) { const y = top + k * 16, sd = k % 2 ? 1 : -1, b = new Path2D(); b.moveTo(x, y); b.lineTo(x + sd * 20, y + 4); b.lineTo(x, y + 14); b.closePath(); ctx.fillStyle = k % 2 ? '#e0302a' : '#e84a2a'; ctx.fill(b); ctx.fillStyle = '#f2d040'; ctx.beginPath(); ctx.moveTo(x + sd * 20, y + 4); ctx.lineTo(x + sd * 13, y + 3); ctx.lineTo(x + sd * 14, y + 8); ctx.fill(); rim(ctx, b, 1.4, '#e0302a'); } }
  },
  jflower(ctx, w, h, rng) {   // a dark glossy bush with big hibiscus and pink orchids
    const p = blob(w * 0.5, h * 0.64, w * 0.38, 14, rng, 0.12); ctx.fillStyle = '#2f5a32'; ctx.fill(p); scallops(ctx, p, 3, 4, '#2f5a32', '#183a1e', '#7fae5a', rng, w, h, 0.3, 0.98); bigLeaves(ctx, p, 3, '#4a7a3a', '#183a1e', rng, w, h, 20);
    for (let i = 0; i < 3; i++) { const x = w * (0.28 + i * 0.22 + (rng() - 0.5) * 0.06), y = h * (0.45 + (i % 2) * 0.18); const fl = new Path2D(); for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; fl.moveTo(x, y); fl.ellipse(x + Math.cos(a) * 13, y + Math.sin(a) * 13, 14, 10, a, 0, 7); } const c = ['#e2304a', '#f2603a', '#e2304a'][i]; ctx.fillStyle = c; ctx.fill(fl); rim(ctx, fl, 1.6, c); ctx.strokeStyle = '#f7e05a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 10, y - 16); ctx.stroke(); ctx.fillStyle = '#7a1028'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }
    petals(ctx, w * 0.66, h * 0.38, 18, '#e9a0d0', rng); petals(ctx, w * 0.2, h * 0.62, 16, '#e9a0d0', rng);
    rim(ctx, p, 3, '#2f5a32');
  },
  jgrass(ctx, w, h, rng) {    // a lush carpet tuft: broad blades, a fern sprig, a small orchid
    for (let i = 0; i < 11; i++) { const x = w * (0.16 + i * 0.065), p = new Path2D(); p.moveTo(x - 10, h); p.quadraticCurveTo(x + (rng() - 0.5) * 60, h * 0.55, x + (rng() - 0.5) * 50, h * (0.3 + rng() * 0.3)); p.lineTo(x + 10, h); p.closePath(); const c = ['#3f7a3a', '#2f5a32', '#6a9a48', '#4a8a36'][i % 4]; ctx.fillStyle = c; ctx.fill(p); rim(ctx, p, 1.6, c); }
    if (rng() < 0.7) petals(ctx, w * (0.35 + rng() * 0.3), h * 0.42, 16, rng() < 0.5 ? '#f0e0f2' : '#f2c040', rng);
  },
  jrock(ctx, w, h, rng) {     // a mossy boulder with fern sprigs
    const p = blob(w * 0.5, h * 0.7, w * 0.36, 11, rng, 0.16); ctx.fillStyle = '#7a7a6a'; ctx.fill(p); hatch(ctx, p, '#5a5a4c', w, h, 10, 0.45);
    ctx.save(); ctx.clip(p); const m = blob(w * 0.46, h * 0.44, w * 0.38, 12, rng, 0.25); ctx.fillStyle = '#5f8f45'; ctx.fill(m); dots(ctx, m, 18, '#3f6a30', 3, 6, rng, w, h); ctx.restore(); rim(ctx, p, 2.8, '#7a7a6a');
    for (const x of [0.22, 0.78]) { ctx.strokeStyle = '#3f7a3a'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(w * x, h * 0.95); ctx.quadraticCurveTo(w * (x + (x < 0.5 ? -0.08 : 0.08)), h * 0.65, w * (x + (x < 0.5 ? -0.12 : 0.12)), h * 0.55); ctx.stroke(); }
  },
  jstone(ctx, w, h, rng) { const p = blob(w * 0.5, h * 0.7, w * 0.38, 9, rng, 0.14); ctx.fillStyle = '#8f8a7a'; ctx.fill(p); ctx.save(); ctx.clip(p); ctx.fillStyle = '#5f8f45'; ctx.beginPath(); ctx.ellipse(w * 0.42, h * 0.42, w * 0.28, h * 0.12, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#c9c2ae'; ctx.beginPath(); ctx.ellipse(w * 0.35, h * 0.55, w * 0.08, h * 0.04, -0.3, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, p, 2, '#8f8a7a'); },
  parrot(ctx, w, h, rng, f = 0) {   // a scarlet macaw on a branch stub: red body, yellow-blue wing, long tail
    ctx.fillStyle = '#5a4030'; ctx.fillRect(w * 0.1, h * 0.7, w * 0.8, h * 0.06);
    const tail = new Path2D(); tail.moveTo(w * 0.5, h * 0.62); tail.lineTo(w * 0.62, h * 0.98); tail.lineTo(w * 0.52, h * 0.98); tail.closePath(); ctx.fillStyle = '#2f6ac0'; ctx.fill(tail); rim(ctx, tail, 1.4, '#2f6ac0');
    const b = new Path2D(); b.ellipse(w * 0.48, h * 0.48, w * 0.15, h * 0.22, 0.15, 0, 7); ctx.fillStyle = '#d8282a'; ctx.fill(b);
    ctx.save(); ctx.clip(b); ctx.fillStyle = '#f2c030'; ctx.fillRect(w * 0.45, h * 0.44, w * 0.2, h * 0.08); ctx.fillStyle = '#2f6ac0'; ctx.fillRect(w * 0.47, h * 0.52, w * 0.2, h * 0.14); ctx.restore(); rim(ctx, b, 2, '#d8282a');
    const hy = f ? 0.3 : 0.27, hx = f ? 0.36 : 0.42; const hd = new Path2D(); hd.arc(w * hx, h * hy, w * 0.1, 0, 7); ctx.fillStyle = '#d8282a'; ctx.fill(hd); rim(ctx, hd, 1.6, '#d8282a');
    ctx.fillStyle = '#f7efe0'; ctx.beginPath(); ctx.ellipse(w * (hx - 0.03), h * hy, w * 0.045, h * 0.04, 0, 0, 7); ctx.fill(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * (hx - 0.03), h * hy, 2.4, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.moveTo(w * (hx - 0.08), h * (hy - 0.02)); ctx.quadraticCurveTo(w * (hx - 0.17), h * (hy + 0.02), w * (hx - 0.1), h * (hy + 0.09)); ctx.lineTo(w * (hx - 0.06), h * (hy + 0.04)); ctx.fill();
  },
  toucan(ctx, w, h, rng, f = 0) {   // black body, white bib, a huge orange-and-yellow bill
    ctx.fillStyle = '#5a4030'; ctx.fillRect(w * 0.12, h * 0.72, w * 0.76, h * 0.06);
    const b = new Path2D(); b.ellipse(w * 0.55, h * 0.5, w * 0.16, h * 0.22, 0.12, 0, 7); ctx.fillStyle = '#1e1e22'; ctx.fill(b); rim(ctx, b, 2, '#3a3a40');
    ctx.fillStyle = '#f7efd8'; ctx.beginPath(); ctx.ellipse(w * 0.47, h * 0.4, w * 0.07, h * 0.08, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#e83a2a'; ctx.fillRect(w * 0.5, h * 0.66, w * 0.1, h * 0.04);
    const bk = new Path2D(), by = f ? 0.34 : 0.3; bk.moveTo(w * 0.44, h * (by - 0.04)); bk.quadraticCurveTo(w * 0.18, h * (by - 0.06), w * 0.1, h * (by + 0.04)); bk.quadraticCurveTo(w * 0.24, h * (by + 0.08), w * 0.44, h * (by + 0.06)); bk.closePath(); ctx.fillStyle = '#f2902a'; ctx.fill(bk);
    ctx.save(); ctx.clip(bk); ctx.fillStyle = '#f7d040'; ctx.fillRect(0, h * (by - 0.06), w, h * 0.05); ctx.fillStyle = '#1e1e22'; ctx.fillRect(w * 0.08, 0, w * 0.04, h); ctx.restore(); rim(ctx, bk, 1.6, '#f2902a');
    ctx.fillStyle = '#7ac0e0'; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.3, 5, 0, 7); ctx.fill(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.5, h * 0.3, 2.4, 0, 7); ctx.fill();
  },
  frog(ctx, w, h, rng, f = 0) {     // a green tree frog, sitting (f = 0) or crouched to hop (f = 1)
    const sy = f ? 0.06 : 0; const b = new Path2D(); b.ellipse(w * 0.5, h * (0.66 + sy), w * 0.26, h * (f ? 0.16 : 0.2), 0, 0, 7); ctx.fillStyle = '#4ab040'; ctx.fill(b); dots(ctx, b, 6, '#2f7a2a', 4, 7, rng, w, h); ctx.fillStyle = '#d8f0a0'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * (0.76 + sy), w * 0.16, h * 0.07, 0, 0, 7); ctx.fill(); rim(ctx, b, 2, '#4ab040');
    for (const x of [0.32, 0.68]) { const e = new Path2D(); e.arc(w * x, h * (0.48 + sy), w * 0.09, 0, 7); ctx.fillStyle = '#4ab040'; ctx.fill(e); rim(ctx, e, 1.6, '#4ab040'); ctx.fillStyle = '#e8402a'; ctx.beginPath(); ctx.arc(w * x, h * (0.48 + sy), w * 0.06, 0, 7); ctx.fill(); ctx.fillStyle = PAL.ink; ctx.fillRect(w * x - 1.5, h * (0.48 + sy) - 6, 3, 12); }
    ctx.fillStyle = '#f2902a'; for (const x of [0.22, 0.78]) { ctx.beginPath(); ctx.arc(w * x, h * 0.9, 5, 0, 7); ctx.fill(); }
  },
  owl(ctx, w, h, rng, f = 0) {      // a brown owl on a branch, big round eyes (f = 1 blinks)
    ctx.fillStyle = '#4a3828'; ctx.fillRect(w * 0.1, h * 0.84, w * 0.8, h * 0.06);
    const b = new Path2D(); b.moveTo(w * 0.5, h * 0.12); b.quadraticCurveTo(w * 0.82, h * 0.18, w * 0.76, h * 0.6); b.quadraticCurveTo(w * 0.7, h * 0.88, w * 0.5, h * 0.88); b.quadraticCurveTo(w * 0.3, h * 0.88, w * 0.24, h * 0.6); b.quadraticCurveTo(w * 0.18, h * 0.18, w * 0.5, h * 0.12); ctx.fillStyle = '#8a6a4a'; ctx.fill(b);
    ctx.save(); ctx.clip(b); ctx.fillStyle = '#c8a878'; ctx.beginPath(); ctx.ellipse(w * 0.5, h * 0.66, w * 0.16, h * 0.18, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#6a4a30'; ctx.lineWidth = 1.6; for (let i = 0; i < 6; i++) { const y = h * (0.54 + i * 0.05); ctx.beginPath(); ctx.moveTo(w * 0.42, y); ctx.lineTo(w * 0.46, y + 4); ctx.lineTo(w * 0.5, y); ctx.lineTo(w * 0.54, y + 4); ctx.lineTo(w * 0.58, y); ctx.stroke(); } ctx.restore(); rim(ctx, b, 2, '#8a6a4a');
    for (const [x, sd] of [[0.37, -1], [0.63, 1]]) { ctx.fillStyle = '#8a6a4a'; ctx.beginPath(); ctx.moveTo(w * x, h * 0.18); ctx.lineTo(w * (x + sd * 0.07), h * 0.06); ctx.lineTo(w * (x + sd * 0.1), h * 0.2); ctx.fill();   // ear tufts
      ctx.fillStyle = '#efe0c0'; ctx.beginPath(); ctx.arc(w * x, h * 0.34, w * 0.11, 0, 7); ctx.fill();
      if (f) { ctx.strokeStyle = PAL.ink; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(w * (x - 0.07), h * 0.34); ctx.quadraticCurveTo(w * x, h * 0.38, w * (x + 0.07), h * 0.34); ctx.stroke(); }
      else { ctx.fillStyle = '#f2c030'; ctx.beginPath(); ctx.arc(w * x, h * 0.34, w * 0.075, 0, 7); ctx.fill(); ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * x, h * 0.34, w * 0.035, 0, 7); ctx.fill(); } }
    ctx.fillStyle = '#e8a040'; ctx.beginPath(); ctx.moveTo(w * 0.46, h * 0.42); ctx.lineTo(w * 0.54, h * 0.42); ctx.lineTo(w * 0.5, h * 0.5); ctx.fill();
  },
  bat(ctx, w, h) {                  // seen from above, nose to the top (creased card): scalloped membrane wings
    const p = new Path2D(); p.moveTo(w * 0.5, h * 0.2); p.lineTo(w * 0.62, h * 0.32); p.quadraticCurveTo(w * 0.82, h * 0.22, w * 0.98, h * 0.3); p.quadraticCurveTo(w * 0.9, h * 0.5, w * 0.86, h * 0.62); p.quadraticCurveTo(w * 0.78, h * 0.55, w * 0.72, h * 0.64); p.quadraticCurveTo(w * 0.64, h * 0.56, w * 0.56, h * 0.7); p.lineTo(w * 0.5, h * 0.78);
    p.lineTo(w * 0.44, h * 0.7); p.quadraticCurveTo(w * 0.36, h * 0.56, w * 0.28, h * 0.64); p.quadraticCurveTo(w * 0.22, h * 0.55, w * 0.14, h * 0.62); p.quadraticCurveTo(w * 0.1, h * 0.5, w * 0.02, h * 0.3); p.quadraticCurveTo(w * 0.18, h * 0.22, w * 0.38, h * 0.32); p.closePath();
    ctx.fillStyle = '#2a2430'; ctx.fill(p); ctx.strokeStyle = '#4a4050'; ctx.lineWidth = 1.4; for (const x of [0.2, 0.32, 0.68, 0.8]) { ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.36); ctx.lineTo(w * x, h * 0.6); ctx.stroke(); } rim(ctx, p, 1.4, '#3a3440');
  },
  bee(ctx, w, h) { ctx.fillStyle = 'rgba(240,248,255,0.85)'; ctx.beginPath(); ctx.ellipse(w * 0.36, h * 0.36, w * 0.16, h * 0.1, -0.5, 0, 7); ctx.ellipse(w * 0.64, h * 0.36, w * 0.16, h * 0.1, 0.5, 0, 7); ctx.fill(); const b = new Path2D(); b.ellipse(w * 0.5, h * 0.56, w * 0.2, h * 0.15, 0, 0, 7); ctx.fillStyle = '#f2c030'; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = '#2a2018'; for (const x of [0.42, 0.56]) ctx.fillRect(w * x, 0, w * 0.06, h); ctx.restore(); rim(ctx, b, 1.6, '#f2c030'); },
  petalbit(ctx, w, h) {   // round 9b (user: "looks like a leaf"): a cherry petal: a rounded fan widest near the tip with a small notch, a narrow claw at the base; drawn near white (tinted pink or white per instance), deeper at the base
    const p = new Path2D(), cx = w * 0.5;
    p.moveTo(cx, h * 0.94); p.bezierCurveTo(w * 0.3, h * 0.78, w * 0.06, h * 0.42, w * 0.14, h * 0.2); p.bezierCurveTo(w * 0.2, h * 0.06, w * 0.38, h * 0.04, w * 0.46, h * 0.12);
    p.lineTo(cx, h * 0.2); p.lineTo(w * 0.54, h * 0.12); p.bezierCurveTo(w * 0.62, h * 0.04, w * 0.8, h * 0.06, w * 0.86, h * 0.2); p.bezierCurveTo(w * 0.94, h * 0.42, w * 0.7, h * 0.78, cx, h * 0.94); p.closePath();
    const g = ctx.createLinearGradient(0, h * 0.94, 0, h * 0.1); g.addColorStop(0, '#e9a3b6'); g.addColorStop(0.35, '#f8dbe3'); g.addColorStop(1, '#fff8fa');
    ctx.fillStyle = g; ctx.fill(p); ctx.strokeStyle = 'rgba(214,130,156,0.55)'; ctx.lineWidth = 1; for (const dx of [-0.12, 0, 0.12]) { ctx.beginPath(); ctx.moveTo(cx, h * 0.86); ctx.quadraticCurveTo(cx + w * dx * 0.6, h * 0.5, cx + w * dx * 1.6, h * 0.24); ctx.stroke(); }
    rim(ctx, p, 1.2, '#f3c6d2'); },
  rabbit(ctx, w, h, rng, f = 0) {   // a brown wild rabbit, sitting (f = 0) or mid-hop (f = 1)
    const lift = f ? -0.06 : 0; const b = blob(w * 0.54, h * (0.68 + lift), w * 0.22, 14, rng, 0.08); ctx.fillStyle = '#9a7a5a'; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = '#c8aa88'; ctx.fillRect(0, h * (0.76 + lift), w, h); ctx.restore(); rim(ctx, b, 2, '#9a7a5a');
    const hd = new Path2D(); hd.ellipse(w * 0.32, h * (0.55 + lift), w * 0.11, h * 0.09, -0.3, 0, 7); ctx.fillStyle = '#9a7a5a'; ctx.fill(hd); rim(ctx, hd, 1.8, '#9a7a5a');
    for (const a of [-0.3, 0.05]) { const e = new Path2D(); e.ellipse(w * (0.35 + a * 0.2), h * (0.32 + lift), w * 0.04, h * 0.15, a, 0, 7); ctx.fillStyle = '#9a7a5a'; ctx.fill(e); ctx.fillStyle = '#e8b0a8'; ctx.beginPath(); ctx.ellipse(w * (0.35 + a * 0.2), h * (0.32 + lift), w * 0.017, h * 0.1, a, 0, 7); ctx.fill(); rim(ctx, e, 1.4, '#9a7a5a'); }
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * 0.28, h * (0.53 + lift), 2.8, 0, 7); ctx.fill(); ctx.fillStyle = '#fbf7ee'; ctx.beginPath(); ctx.arc(w * 0.77, h * (0.66 + lift), 7, 0, 7); ctx.fill();
    if (f) { ctx.fillStyle = '#8a6a4a'; ctx.beginPath(); ctx.ellipse(w * 0.72, h * 0.86, w * 0.12, h * 0.035, 0.4, 0, 7); ctx.fill(); }
  },
  songbird(ctx, w, h, rng, f = 0) { // a robin on a twig: brown back, orange breast
    ctx.fillStyle = '#5a3a2a'; ctx.fillRect(w * 0.1, h * 0.74, w * 0.8, h * 0.05);
    const b = new Path2D(); b.ellipse(w * 0.52, h * 0.56, w * 0.2, h * 0.16, f ? 0.2 : 0, 0, 7); ctx.fillStyle = '#7a6048'; ctx.fill(b); ctx.save(); ctx.clip(b); ctx.fillStyle = '#e8702a'; ctx.beginPath(); ctx.ellipse(w * 0.4, h * 0.62, w * 0.13, h * 0.12, 0, 0, 7); ctx.fill(); ctx.restore(); rim(ctx, b, 2, '#7a6048');
    ctx.fillStyle = '#5a4434'; ctx.beginPath(); ctx.moveTo(w * 0.68, h * 0.54); ctx.lineTo(w * 0.9, h * 0.48); ctx.lineTo(w * 0.86, h * 0.6); ctx.fill();
    const hx = f ? 0.32 : 0.34, hy = f ? 0.44 : 0.4; const hd = new Path2D(); hd.arc(w * hx, h * hy, w * 0.1, 0, 7); ctx.fillStyle = '#7a6048'; ctx.fill(hd); rim(ctx, hd, 1.6, '#7a6048'); ctx.fillStyle = '#e8702a'; ctx.beginPath(); ctx.arc(w * (hx - 0.02), h * (hy + 0.05), w * 0.06, 0, Math.PI); ctx.fill();
    ctx.fillStyle = PAL.ink; ctx.beginPath(); ctx.arc(w * (hx - 0.03), h * (hy - 0.02), 2.4, 0, 7); ctx.fill(); ctx.fillStyle = '#e8b040'; ctx.beginPath(); ctx.moveTo(w * (hx - 0.09), h * hy); ctx.lineTo(w * (hx - 0.17), h * (hy + 0.02)); ctx.lineTo(w * (hx - 0.09), h * (hy + 0.04)); ctx.fill();
  },
  cherry(ctx, w, h, rng) { blossomTree(ctx, w, h, rng, ['#f2a8c0', '#d8789a', '#f9cbd8', '#f7b6cc', '#fde8ee', '#ea8cac'], { n: 24 }); },
  cherryw(ctx, w, h, rng) { blossomTree(ctx, w, h, rng, ['#f6eef0', '#d8c2c8', '#ffffff', '#fbeef2', '#f2d8e0'], { n: 24, bark: '#4a3430' }); },
  peach(ctx, w, h, rng) { blossomTree(ctx, w, h, rng, ['#e8708a', '#b8485e', '#f28aa0', '#e8607a', '#f9c0cc'], { n: 20, spread: true, r: 16, leaf: '#8ab84a' }); },
  magnolia(ctx, w, h, rng) {  // bare upright boughs carrying big white-pink tulip cups
    const bark = '#6a5448'; ctx.strokeStyle = bark; ctx.lineCap = 'round'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.98); ctx.lineTo(w * 0.5, h * 0.6); ctx.stroke();
    const tips = []; for (let k = 0; k < 7; k++) { const a = -Math.PI / 2 + (k - 3) * 0.32, L = h * (0.32 + rng() * 0.12), x1 = w * 0.5 + Math.cos(a) * L * 0.8, y1 = h * 0.62 + Math.sin(a) * L; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(w * 0.5, h * (0.62 + Math.abs(k - 3) * 0.04)); ctx.quadraticCurveTo(w * 0.5 + Math.cos(a) * L * 0.3, h * 0.55, x1, y1); ctx.stroke(); tips.push([x1, y1]); }
    for (const [x, y] of tips) for (let j = 0; j < 2; j++) { const cx = x + (rng() - 0.5) * 20, cy = y + j * 18, cup = new Path2D(); cup.moveTo(cx - 12, cy - 14); cup.quadraticCurveTo(cx - 14, cy + 8, cx, cy + 10); cup.quadraticCurveTo(cx + 14, cy + 8, cx + 12, cy - 14); cup.quadraticCurveTo(cx + 4, cy - 6, cx, cy - 18); cup.quadraticCurveTo(cx - 4, cy - 6, cx - 12, cy - 14); cup.closePath();
      ctx.fillStyle = '#fbeef0'; ctx.fill(cup); ctx.save(); ctx.clip(cup); ctx.fillStyle = '#d880a8'; ctx.fillRect(cx - 16, cy + 1, 32, 12); ctx.restore(); rim(ctx, cup, 1.6, '#f0d0dc'); }
    for (let i = 0; i < 5; i++) { const x = w * (0.3 + rng() * 0.4), y = h * (0.4 + rng() * 0.3); ctx.fillStyle = '#9ac060'; ctx.beginPath(); ctx.ellipse(x, y, 7, 3.4, rng() * 3, 0, 7); ctx.fill(); }   // first young leaves
  },
  sprtree(ctx, w, h, rng) {   // a young tree in fresh light-green leaf, catkins
    const trunk = new Path2D(); trunk.moveTo(w * 0.47, h * 0.98); trunk.lineTo(w * 0.48, h * 0.55); trunk.lineTo(w * 0.52, h * 0.55); trunk.lineTo(w * 0.53, h * 0.98); trunk.closePath(); ctx.fillStyle = '#7a6448'; ctx.fill(trunk); rim(ctx, trunk, 2.2, '#7a6448');
    const c = blob(w * 0.5, h * 0.38, w * 0.36, 15, rng, 0.14); ctx.fillStyle = '#a8d060'; ctx.fill(c); scallops(ctx, c, 3, 4, '#a8d060', '#5a8a30', '#e8f6b0', rng, w, h, 0.04, 0.72);
    leaves(ctx, c, 14, '#c8e888', rng, w, h * 0.72, 9); ctx.save(); ctx.clip(c); ctx.strokeStyle = '#d8c060'; ctx.lineWidth = 3; for (let i = 0; i < 6; i++) { const x = w * (0.25 + rng() * 0.5), y = h * (0.2 + rng() * 0.4); ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 3, y + 8, x, y + 16); ctx.stroke(); } ctx.restore(); rim(ctx, c, 2.8, '#a8d060');
  },
  spbush(ctx, w, h, rng) {    // forsythia: arching stems thick with yellow flowers
    for (let i = 0; i < 9; i++) { const a = Math.PI * (1.12 + i * 0.095), L = w * (0.36 + rng() * 0.1), x1 = w * 0.5 + Math.cos(a) * L, y1 = h * 0.95 + Math.sin(a) * L * 1.2; ctx.strokeStyle = '#7a5a34'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(w * 0.5, h * 0.96); ctx.quadraticCurveTo(w * 0.5 + Math.cos(a) * L * 0.4, y1 - h * 0.12, x1, y1); ctx.stroke();
      for (let u = 0.3; u <= 1; u += 0.12) { const x = w * 0.5 + (x1 - w * 0.5) * u, y = h * 0.96 + (y1 - h * 0.96) * u - h * 0.08 * Math.sin(Math.PI * u); petals(ctx, x, y, 11, u > 0.8 ? '#f7e070' : '#f2c830', rng); } }
    const base = new Path2D(); base.ellipse(w / 2, h * 0.95, w * 0.2, h * 0.04, 0, 0, 7); ctx.fillStyle = '#6a8a3a'; ctx.fill(base);
  },
  spbush2(ctx, w, h, rng) {   // an azalea mound covered in pink flowers
    const p = blob(w * 0.5, h * 0.66, w * 0.38, 14, rng, 0.1); ctx.fillStyle = '#5a8a3a'; ctx.fill(p); scallops(ctx, p, 2, 4, '#5a8a3a', '#2f5a24', '#b8d880', rng, w, h, 0.4, 0.98);
    blossom(ctx, p, 18, ['#f27aa0', '#f2a0c0', '#e85a8a', '#fbd0e0'], rng, w, h, 16, 0.32, 0.9); rim(ctx, p, 3, '#5a8a3a');
  },
  tulips(ctx, w, h, rng) {    // a bed of tulips in three colours with broad leaves
    for (let i = 0; i < 7; i++) { const x = w * (0.14 + i * 0.12 + (rng() - 0.5) * 0.04), top = h * (0.3 + rng() * 0.18), c = ['#e2304a', '#f2c030', '#f27aa0', '#e2304a', '#f7f0e0', '#f2902a', '#f27aa0'][i];
      ctx.strokeStyle = '#3f7a3a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x, h * 0.96); ctx.lineTo(x, top); ctx.stroke();
      const lf = new Path2D(); lf.moveTo(x, h * 0.96); lf.quadraticCurveTo(x + (i % 2 ? 16 : -16), h * 0.7, x + (i % 2 ? 10 : -10), h * 0.55); lf.quadraticCurveTo(x, h * 0.75, x, h * 0.96); ctx.fillStyle = '#5a9a3e'; ctx.fill(lf); rim(ctx, lf, 1.4, '#5a9a3e');
      const cup = new Path2D(); cup.moveTo(x - 11, top - 14); cup.quadraticCurveTo(x - 12, top + 6, x, top + 8); cup.quadraticCurveTo(x + 12, top + 6, x + 11, top - 14); cup.lineTo(x + 5, top - 7); cup.lineTo(x, top - 15); cup.lineTo(x - 5, top - 7); cup.closePath(); ctx.fillStyle = c; ctx.fill(cup); ctx.save(); ctx.clip(cup); ctx.fillStyle = mixc(c, '#fff6e2', 0.4); ctx.fillRect(x - 12, top - 16, 6, 24); ctx.restore(); rim(ctx, cup, 1.6, c); }
    const base = new Path2D(); base.ellipse(w / 2, h * 0.96, w * 0.45, h * 0.05, 0, 0, 7); ctx.fillStyle = '#6f8f4e'; ctx.fill(base); rim(ctx, base, 2, '#6f8f4e');
  },
  daisies(ctx, w, h, rng) {   // white daisies and blue forget-me-nots in fresh grass
    for (let i = 0; i < 9; i++) { const x = w * (0.18 + i * 0.08), p = new Path2D(); p.moveTo(x - 8, h); p.quadraticCurveTo(x + (rng() - 0.5) * 40, h * 0.62, x + (rng() - 0.5) * 30, h * (0.55 + rng() * 0.2)); p.lineTo(x + 8, h); p.closePath(); ctx.fillStyle = i % 2 ? '#8ac050' : '#6aa040'; ctx.fill(p); }
    for (let i = 0; i < 6; i++) { const x = w * (0.2 + i * 0.12 + (rng() - 0.5) * 0.04), y = h * (0.4 + rng() * 0.2); ctx.strokeStyle = '#4a8a36'; ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(x, h * 0.95); ctx.lineTo(x, y); ctx.stroke();
      if (i % 3 === 2) { for (let k = 0; k < 4; k++) petals(ctx, x + (k - 1.5) * 8, y + (k % 2) * 6, 9, '#7aa0e8', rng); continue; }
      const fl = new Path2D(); for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; fl.moveTo(x, y); fl.ellipse(x + Math.cos(a) * 10, y + Math.sin(a) * 10, 9, 3.2, a, 0, 7); } ctx.fillStyle = '#fbf7ee'; ctx.fill(fl); ctx.strokeStyle = '#c8c0b0'; ctx.lineWidth = 1.2; ctx.stroke(fl); ctx.fillStyle = '#f2c030'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); }
  },
});
const GROUND = {
  // round 9: rainforest trails (narrow, roots and leaf litter) and streams (narrow, stones)
  g_trail: (c, w, r) => trail(c, w, 'straight', r), g_trail_bend: (c, w, r) => trail(c, w, 'bend', r), g_trail_t: (c, w, r) => trail(c, w, 't', r),
  g_trail_cross: (c, w, r) => trail(c, w, 'cross', r), g_trail_end: (c, w, r) => trail(c, w, 'end', r),
  g_stream: (c, w, r) => stream(c, w, 'straight', r), g_stream_bend: (c, w, r) => stream(c, w, 'bend', r),
  g_pond: (c, w, r) => pond(c, w, 'pond', r), g_pond_ice: (c, w, r) => pond(c, w, 'ice', r), g_oasis: (c, w, r) => pond(c, w, 'oasis', r),
  g_river: (c, w, r) => water(c, w, 'straight', r), g_river_bend: (c, w, r) => water(c, w, 'bend', r),
  g_road: (c, w, r) => road(c, w, 'straight', r), g_road_bend: (c, w, r) => road(c, w, 'bend', r), g_road_t: (c, w, r) => road(c, w, 't', r),
  g_road_cross: (c, w, r) => road(c, w, 'cross', r), g_road_end: (c, w, r) => road(c, w, 'end', r),
  g_bridge: (c, w, r) => { water(c, w, 'straight', r); },
  g_lane: (c, w, r) => { const l = groundPath('straight', w); raggedBand(c, l, w * 0.075, PAL.road2, 0.15, 6, ROAD_WOB); raggedBand(c, l, w * 0.055, PAL.road, 0.12, 7, ROAD_WOB); },
  g_lane_bend: (c, w, r) => { const l = groundPath('bend', w); raggedBand(c, l, w * 0.075, PAL.road2, 0.15, 6, ROAD_WOB); raggedBand(c, l, w * 0.055, PAL.road, 0.12, 7, ROAD_WOB); },
  g_road_lane: (c, w, r) => { road(c, w, 'straight', r); const l = [[[w / 2, w / 2], [w, w / 2]]]; strokeLines(c, l, w * 0.14, PAL.road2); strokeLines(c, l, w * 0.1, PAL.road); },
  g_house: (c, w, r) => { const l = [[[w / 2, 0], [w / 2, w * 0.6]]]; strokeLines(c, l, w * 0.14, PAL.road2); strokeLines(c, l, w * 0.1, PAL.road); c.fillStyle = 'rgba(120,140,80,0.35)'; c.beginPath(); c.ellipse(w / 2, w * 0.62, w * 0.4, w * 0.3, 0, 0, 7); c.fill(); },
};

export function buildAtlas(seed = 1) {
  const cv = document.createElement('canvas'); cv.width = SIZE; cv.height = SIZE_H;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, SIZE, SIZE);
  for (const [name, [c, r, w, h]] of Object.entries(LAYOUT)) {
    const rng = mulberry32(seed * 977 + c * 31 + r * 131);
    ctx.save(); ctx.translate(c * CELL, r * CELL); ctx.beginPath(); ctx.rect(0, 0, w * CELL, h * CELL); ctx.clip();
    const W = w * CELL, H = h * CELL;
    if (GROUND[name]) GROUND[name](ctx, W, rng);
    else if (name.startsWith('sheep')) DRAW.sheep(ctx, W, H, rng, +name.at(-1));
    else if (name.startsWith('bird')) DRAW.bird(ctx, W, H, rng, +name.at(-1));
    else if (/^(hen|henb|rooster)\d$/.test(name)) DRAW.chicken(ctx, W, H, rng, +name.at(-1), name.slice(0, -1));
    else if (name.startsWith('fox')) DRAW.fox(ctx, W, H, rng, +name.at(-1));
    else if (/^(hare|camel|duck|parrot|toucan|frog|owl|rabbit|songbird)\d$/.test(name)) DRAW[name.slice(0, -1)](ctx, W, H, rng, +name.at(-1));
    else DRAW[name](ctx, W, H, rng);
    ctx.restore();
  }
  return cv;
}
