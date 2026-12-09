// fallback.js — the still shown without WebGL (`?nogl=1`, no WebGL, a failed shader): the same mobile drawn as SVG
// from the same layout data (motion.js: bars, balance points, pieces, the reduced-motion pose), in the same place as
// the 3D scene (right of the text on wide heroes, above it on tall ones), with a soft blurred wall shadow.
// No Three.js here, so it works when the CDN or the GPU is missing.
import { BARS, PIECES, BAR_R, BEAD_R, CEILING_Y, barPivots, barTwist, pieceYaw, REDUCED_T } from './motion.js';

const FELT = { coral: '#F2A7A0', mint: '#9FD3C7', apricot: '#F6C88F', lilac: '#B9A6E0', moon: '#F4ECD8', cream: '#F8E3C4', sky: '#A9C6EA' };
const MM = 1000; // SVG units: millimetres

/** Crescent outline of mobile.js (circle R minus circle 0.84R at (0.48R, 0.1R)), hung so its centroid is below the knot. */
function crescentPath(R, cx, cy) {
  const c2 = [R * 0.48, R * 0.1], R2 = R * 0.84;
  let sx = 0, sy = 0, n = 0; // area centroid by sampling
  for (let i = 0; i < 60; i++) for (let j = 0; j < 60; j++) {
    const x = (-1 + (2 * i + 1) / 60) * R, y = (-1 + (2 * j + 1) / 60) * R;
    if (x * x + y * y < R * R && (x - c2[0]) ** 2 + (y - c2[1]) ** 2 >= R2 * R2) { sx += x; sy += y; n++; }
  }
  const cen = [sx / n, sy / n], ang = Math.atan2(-cen[0], R - cen[1]);
  const pts = [];
  for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2, x = Math.cos(a) * R, y = Math.sin(a) * R; if ((x - c2[0]) ** 2 + (y - c2[1]) ** 2 >= R2 * R2) pts.push([x, y, a]); }
  pts.sort((p, q) => p[2] - q[2]); // outer arc from the upper horn round the back to the lower horn
  const inner = [];
  for (let k = 0; k < 96; k++) { const a = (k / 96) * Math.PI * 2, x = c2[0] + Math.cos(a) * R2, y = c2[1] + Math.sin(a) * R2; if (x * x + y * y < R * R) inner.push([x, y, a]); }
  inner.sort((p, q) => q[2] - p[2]); // back from the lower horn to the upper one
  const all = [...pts, ...inner].map(([x, y]) => {
    const dx = x - cen[0], dy = y - cen[1], c = Math.cos(ang), s = Math.sin(ang);
    return [(cx + (dx * c - dy * s)) * MM, -(cy + (dx * s + dy * c)) * MM]; // y up -> SVG y down
  });
  const attachUp = Math.hypot(-cen[0], R - cen[1]);
  return { d: 'M' + all.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join('L') + 'Z', attachUp };
}

function starPath(R, cx, cy, turn) {
  const pts = [];
  for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? R * 0.47 : R; pts.push([(cx + Math.cos(a) * r * turn) * MM, -(cy + Math.sin(a) * r) * MM]); }
  return 'M' + pts.map((p) => p.map((v) => v.toFixed(2)).join(' ')).join('L') + 'Z';
}

/** SVG markup of the mobile at the reduced-motion pose for `props` (pieces, wind and spin only change the pose). */
export function mobileSvg(props) {
  const count = props.pieces, piv = barPivots(count).pivot, t = REDUCED_T, world = {};
  // orthographic front view: a bar's local x maps to cos(yaw) * x around its hanging point
  for (const b of BARS) {
    const tw = barTwist(b, t, props);
    if (!b.parent) world[b.id] = { x0: 0, y0: 0, yaw: tw };
    else { const P = world[b.parent], ax = P.x0 + Math.cos(P.yaw) * (b.at - piv[b.parent]); world[b.id] = { x0: ax, y0: P.y0 - b.hang, yaw: P.yaw + tw, ax, ay: P.y0 }; }
  }
  const X = (id, x) => world[id].x0 + Math.cos(world[id].yaw) * (x - piv[id]);
  const lines = [], shapes = [], defs = [];
  const line = (x1, y1, x2, y2, w, c, o = 1) => lines.push(`<line x1="${(x1 * MM).toFixed(1)}" y1="${(-y1 * MM).toFixed(1)}" x2="${(x2 * MM).toFixed(1)}" y2="${(-y2 * MM).toFixed(1)}" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`);
  line(0, CEILING_Y, 0, 0, 1.6, '#EDE4D3', 0.85);
  for (const b of BARS) if (b.parent) line(world[b.id].ax, world[b.id].ay, world[b.id].x0, world[b.id].y0, 1.6, '#EDE4D3', 0.85);
  for (const b of BARS) {
    const xa = X(b.id, -b.half), xb = X(b.id, b.half), y = world[b.id].y0;
    line(xa, y, xb, y, BAR_R * 2 * MM, '#D9B98C');
    for (const x of [xa, xb]) shapes.push(`<circle cx="${(x * MM).toFixed(1)}" cy="${(-y * MM).toFixed(1)}" r="${(BEAD_R * MM).toFixed(1)}" fill="#E2C597"/>`);
  }
  let minY = 0, minX = 0, maxX = 0;
  for (const p of PIECES.slice(0, count)) {
    const ax = X(p.bar, p.at), ay = world[p.bar].y0, cx = ax, cy = ay - p.L;
    const ext = p.ring ? p.r * 1.75 : p.r;
    minY = Math.min(minY, cy - ext); minX = Math.min(minX, cx - ext); maxX = Math.max(maxX, cx + ext);
    const sx = (cx * MM).toFixed(1), sy = (-cy * MM).toFixed(1), r = (p.r * MM).toFixed(1);
    if (p.kind === 'star') {
      const turn = Math.cos(pieceYaw(p, t, props));
      line(ax, ay, cx, cy + p.r, 1.3, '#EDE4D3', 0.85);
      shapes.push(`<path d="${starPath(p.r, cx, cy, Math.max(0.35, Math.abs(turn)))}" fill="#F7D774" stroke="#E9C55E" stroke-width="1.2" stroke-linejoin="round"/>`);
    } else if (p.kind === 'moon') {
      const m = crescentPath(p.r, cx, cy);
      line(ax, ay, cx, cy + m.attachUp, 1.3, '#EDE4D3', 0.85);
      shapes.push(`<path d="${m.d}" fill="url(#lb-f-moon)"/><path d="${m.d}" fill="none" stroke="#D8C29A" stroke-width="1.4" stroke-dasharray="5 4" transform="translate(${sx} ${sy}) scale(0.9) translate(${-sx} ${-sy})"/>`);
    } else {
      line(ax, ay, cx, cy + p.r, 1.3, '#EDE4D3', 0.85);
      const ring = p.ring ? `<ellipse cx="${sx}" cy="${sy}" rx="${(p.r * 1.55 * MM).toFixed(1)}" ry="${(p.r * 0.42 * MM).toFixed(1)}" transform="rotate(-12 ${sx} ${sy})" fill="none" stroke="${FELT[p.ring]}" stroke-width="${(p.r * 0.3 * MM).toFixed(1)}"/>` : '';
      shapes.push(`<circle cx="${sx}" cy="${sy}" r="${r}" fill="url(#lb-f-${p.felt})"/>` +
        `<ellipse cx="${sx}" cy="${sy}" rx="${(p.r * 0.28 * MM).toFixed(1)}" ry="${(p.r * 0.96 * MM).toFixed(1)}" fill="none" stroke="#F1E4CC" stroke-width="1.4" stroke-dasharray="5 4" opacity=".9"/>` + ring);
    }
  }
  for (const [k, c] of Object.entries(FELT)) {
    defs.push(`<radialGradient id="lb-f-${k}" cx="35%" cy="30%" r="75%"><stop offset="0" stop-color="${c}"/><stop offset=".7" stop-color="${c}"/><stop offset="1" stop-color="#6D5F9E" stop-opacity=".9"/></radialGradient>`);
  }
  defs.push('<filter id="lb-shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>');
  const pad = 30, top = 20, x0 = Math.min(minX, -BARS[0].half) * MM - pad, x1 = Math.max(maxX, BARS[0].half) * MM + pad + 40, y1 = -minY * MM + pad + 40;
  const body = lines.join('') + shapes.join(''), shade = shapes.join(''); // strings and bars cast no shadow (read as streaks)
  return `<svg class="sw-mobile-fallback-art" viewBox="${x0.toFixed(0)} ${-top - 40} ${(x1 - x0).toFixed(0)} ${(y1 + top + 40).toFixed(0)}" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">` +
    `<defs>${defs.join('')}</defs>` +
    `<g filter="url(#lb-shadow)" opacity=".2" transform="translate(34 40)" style="color:#1A1640"><g fill="#1A1640" stroke="#1A1640">${shade.replace(/fill="url\([^)]*\)"/g, 'fill="#1A1640"').replace(/stroke="#[0-9A-Fa-f]{6}"/g, 'stroke="#1A1640"').replace(/fill="#[0-9A-Fa-f]{6}"/g, 'fill="#1A1640"')}</g></g>` +
    body + '</svg>';
}
