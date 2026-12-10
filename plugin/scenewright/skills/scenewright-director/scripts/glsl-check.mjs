// GLSL compile gate and known-answer checks in headless WebGL2 (references/verify-gates.md §8).
//
//   tb-run.sh glsl-check.mjs --compile-only scene.frag [more.glsl ...]   compile (and link) a fragment shader, print the log
//   tb-run.sh glsl-check.mjs check.frag [lib.glsl ...] [--size=64x32] [--channels=rgba]
//   tb-run.sh glsl-check.mjs --self-test                                   built-in check of the method (see SELF_TEST)
//   tb-run.sh glsl-check.mjs --transition Fade.glsl [--param=name=1,0.5] [--size=256x144] [--out=dir]
//   tb-run.sh glsl-check.mjs --transition --self-test                      the transition checks catch three broken ones
//
// --transition: a scene transition in the gl-transitions format (scenewright-procedural templates/gl-transition.js,
// recipes/scene-transition.md). It is drawn between two test images that differ at every pixel, and must give the
// outgoing image at progress 0 and the incoming one at progress 1 (99.5 % of pixels within 3/255), and differ from both
// in the middle (progress 0.5; a transition that ignores progress or swaps the images fails). Every parameter is set:
// its default, or --param; a parameter with neither is an error, as it would read 0. Alpha below 1 with opaque inputs is
// reported. --out writes a strip of progress 0, .25, .5, .75, 1 as <name>-strip.png.
//
// Files are joined in order; when the first does not start with #version, a GLSL ES 3.00 header with highp precision is
// added (log line numbers count its 3 lines, plus 1 when CHECK_BREAK is defined). A check shader writes one test group
// per channel of a small RGBA8 target: 1.0 where the group passes, so an all-white target means every group passed at
// every pixel (each pixel tries other inputs, from gl_FragCoord).
// Negative controls: when the source uses the macro CHECK_BREAK, it is compiled once more per channel with
// `#define CHECK_BREAK <channel 0-3>` (otherwise -1), and that run must FAIL that channel; a channel that cannot fail
// tests nothing. Exit: 0 pass, 1 a check failed, 4 a negative control still passed, 2 compile/link error or usage,
// 3 no WebGL2 or page error. The pattern (one group per channel, all white = pass, a deliberate negative control) is
// adapted from glsl-studies (Gökay Aydoğan, MIT, https://github.com/gokayfem/glsl-studies), common/checks/README.md;
// the self-test code is the suite's own.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');

const SELF_TEST = `
// R: Henyey-Greenstein phase, normalised with 1/(4 pi), integrates to 1 over the sphere for g in [-0.8, 0.8].
// G: Beer-Lambert: 32 sub-steps of exp(-sigma ds) multiply to exp(-sigma d); the energy taken out matches 1 - T.
// B: exact dielectric Fresnel: normal incidence equals ((n1-n2)/(n1+n2))^2, total internal reflection gives 1,
//    and F stays in [0, 1].
// A: tetrahedral SDF normal (unit-sign weights; technique by Inigo Quilez, "Normals for an SDF") of a sphere is the
//    radial direction.
float hg(float mu, float g) { float d = 1. + g * g - 2. * g * mu; return (1. - g * g) / (12.566370614 * d * sqrt(d)); }
float fresnel(float cosI, float n1, float n2) {
  float s = n1 / n2 * sqrt(max(0., 1. - cosI * cosI));
  if (s >= 1.) return 1.;
  float cosT = sqrt(1. - s * s);
  float rs = (n1 * cosI - n2 * cosT) / (n1 * cosI + n2 * cosT), rp = (n1 * cosT - n2 * cosI) / (n1 * cosT + n2 * cosI);
  return .5 * (rs * rs + rp * rp);
}
float sdSphere(vec3 p) { return length(p) - .7; }
vec3 tetraNormal(vec3 p, float e) {
  const vec2 k = vec2(1., -1.);
  return normalize(k.xyy * sdSphere(p + k.xyy * e) + k.yyx * sdSphere(p + k.yyx * e) +
                   k.yxy * sdSphere(p + k.yxy * e) + k.xxx * sdSphere(p + k.xxx * e));
}
float brk(int c) { return CHECK_BREAK == c ? 1. : 0.; }
out vec4 fragColor;
void main() {
  vec2 u = gl_FragCoord.xy / vec2(64., 32.);
  float g = mix(-.8, .8, u.x), sum = 0.;
  for (int i = 0; i < 2048; i++) { float mu = -1. + (float(i) + .5) / 1024.; sum += hg(mu, g) * 6.283185307 / 1024.; }
  bool r = abs(sum - (1. + .05 * brk(0))) < 2e-3;
  float sigma = 4. * u.x, d = .1 + 2. * u.y, ds = d / 32., T = 1., taken = 0.;
  for (int i = 0; i < 32; i++) { float tr = exp(-sigma * ds); taken += T * (1. - tr); T *= tr; }
  float want = exp(-sigma * d) * (1. + .05 * brk(1));
  bool gr = abs(T - want) < 1e-5 && abs(taken - (1. - want)) < 1e-5 + .01 * brk(1);
  float n2 = 1.1 + .9 * u.x, f0 = (1. - n2) / (1. + n2), cosI = .05 + .95 * u.y;
  float critCos = sqrt(1. - 1. / (n2 * n2)), F = fresnel(cosI, 1., n2);
  bool bl = abs(fresnel(1., 1., n2) - f0 * f0 * (1. + brk(2))) < 1e-6 && F >= 0. && F <= 1. &&
            fresnel(critCos * .5, n2, 1.) == 1.;
  float th = 6.2831853 * u.x, ph = 3.1415926 * (.05 + .9 * u.y);
  vec3 dir = normalize(vec3(sin(ph) * cos(th), cos(ph), sin(ph) * sin(th))), n = tetraNormal(dir * .7, 1e-3);
  bool al = dot(n, dir * (1. - 2. * brk(3))) > .9999;
  fragColor = vec4(r, gr, bl, al);
}`;

import { writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseTransition, paramValues, wrapTransition } from '../../scenewright-procedural/templates/gl-transition.js';

const args = process.argv.slice(2), opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const files = args.filter((a) => !a.startsWith('--')), selfTest = args.includes('--self-test'), compileOnly = args.includes('--compile-only');
if (args.includes('--transition')) process.exit(await transitionMode());
if (!files.length && !selfTest) { console.error('usage: glsl-check.mjs [--compile-only] <frag.glsl> [more.glsl ...] [--size=64x32] [--channels=rgba] | --self-test'); process.exit(2); }
const [W, H] = opt('size', '64x32').split('x').map(Number), channels = [...opt('channels', 'rgba')].map((c) => 'rgba'.indexOf(c)).filter((c) => c >= 0);
let body = selfTest ? SELF_TEST : files.map((f) => readFileSync(f, 'utf8')).join('\n');
const HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
if (!/^\s*#version/.test(body)) body = HEADER + body;
const withBreak = (k) => body.replace(/^(\s*#version[^\n]*\n)/, `$1#define CHECK_BREAK ${k}\n`);
const usesBreak = /\bCHECK_BREAK\b/.test(body);

const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage(); const pageErrors = []; p.on('pageerror', (e) => pageErrors.push(e.message));
await p.setContent('<canvas></canvas>');
const run = (src) => p.evaluate(([src, W, H, compileOnly]) => {
  const c = document.querySelector('canvas'); c.width = W; c.height = H;
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
  if (!gl) return { error: 'no WebGL2' };
  const sh = (type, s) => { const o = gl.createShader(type); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const fs = sh(gl.FRAGMENT_SHADER, src);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) return { compile: false, log: gl.getShaderInfoLog(fs) };
  const vs = sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}');
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return { compile: true, link: false, log: gl.getProgramInfoLog(pr) };
  const log = gl.getShaderInfoLog(fs) || '';
  if (compileOnly) return { compile: true, link: true, log };
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, W, H);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindTexture(gl.TEXTURE_2D, null); // a sampler2D in the check would read the target itself: a feedback loop, and WebGL skips the draw
  gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(pr); gl.bindVertexArray(gl.createVertexArray()); gl.drawArrays(gl.TRIANGLES, 0, 3);
  const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const pass = [0, 0, 0, 0]; for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 4; k++) if (px[i + k] === 255) pass[k]++;
  return { compile: true, link: true, log, pass, total: W * H, renderer: gl.getParameter(gl.RENDERER) };
}, [src, W, H, compileOnly]);

const name = 'RGBA', out = { source: selfTest ? 'self-test' : files, size: `${W}x${H}` };
let code = 0;
const main = await run(usesBreak ? withBreak(-1) : body);
if (main.error) { console.log(JSON.stringify({ ...out, error: main.error })); await b.close(); process.exit(3); }
if (!main.compile || !main.link) {
  console.log(JSON.stringify({ ...out, compile: main.compile, link: main.link ?? null }));
  console.error((main.log || '').trim()); await b.close(); process.exit(2);
}
out.compile = out.link = true; if (main.log) out.log = main.log.trim();
if (!compileOnly) {
  out.renderer = main.renderer;
  out.channels = Object.fromEntries(channels.map((k) => [name[k], { passPct: +((main.pass[k] / main.total) * 100).toFixed(2) }]));
  if (channels.some((k) => main.pass[k] !== main.total)) code = 1;
  if (usesBreak) for (const k of channels) {
    const neg = await run(withBreak(k)), fails = neg.pass && neg.pass[k] < neg.total;
    out.channels[name[k]].negativeControl = fails ? 'fails as it should' : 'STILL PASSES: this group tests nothing';
    if (!fails && code === 0) code = 4;
  } else out.negativeControl = 'none (add CHECK_BREAK to prove each channel can fail)';
}
console.log(JSON.stringify({ ...out, pageErrors: pageErrors.length, result: ['PASS', 'FAIL', 'ERROR', 'ERROR', 'VACUOUS'][code] }, null, 1));
await b.close();
process.exit(pageErrors.length && !code ? 3 : code);

// ---- --transition ------------------------------------------------------------------------------------------------
// Three broken transitions the checks must catch: progress ignored, images swapped, a cut with no middle frame.
function transitionFixtures() { // a function, so it is hoisted above the dispatch at the top
const T_GOOD = `// GoodFixture — test\n// Author: scenewright\n// License: MIT\nuniform float smoothness; // = 0.3\n
vec4 transition(vec2 uv) { float m = smoothstep(-smoothness, 0.0, uv.x - (1.0 + smoothness) * progress);
  return mix(getToColor(uv), getFromColor(uv), m); }`;
const T_BAD = {
  ignoresProgress: `vec4 transition(vec2 uv) { return mix(getFromColor(uv), getToColor(uv), uv.x); }`,
  swapped: `vec4 transition(vec2 uv) { return mix(getToColor(uv), getFromColor(uv), progress); }`,
  cut: `vec4 transition(vec2 uv) { return progress < 0.5 ? getFromColor(uv) : getToColor(uv); }`,
};
return { T_GOOD, T_BAD };
}

async function transitionMode() {
  const [TW, TH] = opt('size', '256x144').split('x').map(Number);
  const overrides = {};
  for (const a of args.filter((x) => x.startsWith('--param='))) {
    const [k, v] = a.slice(8).split('='); const n = v.split(',').map(Number);
    overrides[k] = v === 'true' || v === 'false' ? v === 'true' : n.length > 1 ? n : n[0];
  }
  const { T_GOOD, T_BAD } = transitionFixtures();
  const cases = selfTest ? [['good', T_GOOD, 'PASS'], ...Object.entries(T_BAD).map(([k, v]) => [k, v, 'FAIL'])]
    : files.map((f) => [f, readFileSync(f, 'utf8'), null]);
  if (!cases.length) { console.error('usage: glsl-check.mjs --transition <Name.glsl> [--param=k=v] [--size=WxH] [--out=dir] | --transition --self-test'); return 2; }
  const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await b.newPage(); const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.setContent('<canvas></canvas>');
  let worst = 0; const report = [];
  for (const [label, src, expect] of cases) {
    let parsed, vals;
    try { parsed = parseTransition(src); vals = paramValues(parsed, selfTest ? {} : overrides); }
    catch (e) { report.push({ transition: label, result: 'ERROR', error: e.message }); worst = Math.max(worst, 2); continue; }
    const types = Object.fromEntries(parsed.params.map((x) => [x.name, x.type]));
    const shaders = { main: wrapTransition(src), from: wrapTransition('vec4 transition(vec2 uv) { return getFromColor(uv); }'),
      to: wrapTransition('vec4 transition(vec2 uv) { return getToColor(uv); }') };
    const r = await page.evaluate(transitionInPage, { shaders, vals, types, W: TW, H: TH, strip: !!opt('out') && !selfTest });
    if (r.error) { report.push({ transition: label, result: 'ERROR', error: r.error, log: r.log }); worst = Math.max(worst, r.error === 'no WebGL2' ? 3 : 2); continue; }
    const ok = r.start.within >= 99.5 && r.end.within >= 99.5 && r.mid.vsFrom > 0.5 && r.mid.vsTo > 0.5;
    const row = { transition: label, name: parsed.name, author: parsed.author, license: parsed.license, params: vals,
      'p0=from %': r.start.within, 'p1=to %': r.end.within, 'p0.5 differs from from / to %': [r.mid.vsFrom, r.mid.vsTo],
      minAlpha: r.minAlpha, result: ok ? 'PASS' : 'FAIL' };
    if (r.minAlpha < 0.99) row.note = 'alpha below 1 with opaque inputs: composite it over the page with care';
    if (expect) { row.expected = expect; if (row.result !== expect) worst = Math.max(worst, expect === 'FAIL' ? 4 : 1); }
    else if (!ok) worst = Math.max(worst, 1);
    if (r.strip) { const dir = opt('out'); mkdirSync(dir, { recursive: true }); const f = join(dir, `${basename(label).replace(/\.glsl$/, '')}-strip.png`);
      writeFileSync(f, Buffer.from(r.strip.split(',')[1], 'base64')); row.strip = f; }
    report.push(row);
  }
  console.log(JSON.stringify({ size: `${TW}x${TH}`, mode: selfTest ? 'transition self-test' : 'transition', report, pageErrors: pageErrors.length,
    result: ['PASS', 'FAIL', 'ERROR', 'ERROR', selfTest ? 'SELF-TEST FAILED: a broken transition passed' : 'FAIL'][worst] }, null, 1));
  await b.close();
  return pageErrors.length && !worst ? 3 : worst;
}

// Runs in the page: two test images that differ at every pixel by at least ~90/255 in red and blue, the transition
// wrapped by templates/gl-transition.js wrapTransition, and statistics per progress value against pass-through renders.
function transitionInPage({ shaders, vals, types, W, H, strip }) {
  const c = document.querySelector('canvas'); c.width = W; c.height = H;
  const gl = c.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
  if (!gl) return { error: 'no WebGL2' };
  const img = (kind) => { const d = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, chk = ((x >> 4) + (y >> 4)) & 1, str = (x >> 3) & 1;
      if (kind === 0) d.set([220, 70 + 60 * chk, 30 + (x * 40 / W | 0), 255], i); else d.set([25 + (y * 40 / H | 0), 90 + 70 * str, 230, 255], i); }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  const texFrom = img(0), texTo = img(1);
  const vsSrc = '#version 300 es\nout vec2 vUv;\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}';
  const prog = (body) => { const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const fs = sh(gl.FRAGMENT_SHADER, body);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) return { error: 'compile', log: gl.getShaderInfoLog(fs) };
    const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vsSrc)); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return { error: 'link', log: gl.getProgramInfoLog(pr) }; return { pr }; };
  const main = prog(shaders.main); if (main.error) return main;
  const passFrom = prog(shaders.from).pr, passTo = prog(shaders.to).pr;
  gl.bindVertexArray(gl.createVertexArray()); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND);
  const draw = (pr, progress) => { gl.useProgram(pr);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texFrom); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texTo);
    const u = (n) => gl.getUniformLocation(pr, n);
    gl.uniform1i(u('from'), 0); gl.uniform1i(u('to'), 1); gl.uniform1f(u('progress'), progress); gl.uniform1f(u('ratio'), W / H);
    if (pr === main.pr) for (const [k, v] of Object.entries(vals)) { const t = types[k], l = u(k), a = [].concat(v).map(Number);
      if (t === 'float') gl.uniform1f(l, a[0]); else if (t === 'int' || t === 'bool') gl.uniform1i(l, a[0]);
      else if (t[0] === 'i') gl[`uniform${a.length}iv`](l, a); else gl[`uniform${a.length}fv`](l, a); }
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3);
    const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const A = draw(passFrom, 0), B = draw(passTo, 0);
  const near = (X, Y, tol) => { let n = 0; for (let i = 0; i < X.length; i += 4) if (Math.max(Math.abs(X[i] - Y[i]), Math.abs(X[i + 1] - Y[i + 1]), Math.abs(X[i + 2] - Y[i + 2]), Math.abs(X[i + 3] - Y[i + 3])) <= tol) n++; return n; };
  const pct = (n) => +(100 * n / (W * H)).toFixed(2), frames = [0, 0.25, 0.5, 0.75, 1].map((p) => draw(main.pr, p));
  let minA = 255; for (const f of frames) for (let i = 3; i < f.length; i += 4) minA = Math.min(minA, f[i]);
  const out = { start: { within: pct(near(frames[0], A, 3)) }, end: { within: pct(near(frames[4], B, 3)) },
    mid: { vsFrom: pct(W * H - near(frames[2], A, 8)), vsTo: pct(W * H - near(frames[2], B, 8)) }, minAlpha: +(minA / 255).toFixed(3) };
  if (strip) { const s = document.createElement('canvas'); s.width = W * 5 + 16; s.height = H; const g = s.getContext('2d'); g.fillStyle = '#222'; g.fillRect(0, 0, s.width, H);
    frames.forEach((f, k) => { const im = g.createImageData(W, H); for (let y = 0; y < H; y++) im.data.set(f.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
      for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; g.putImageData(im, k * (W + 4), 0); });
    out.strip = s.toDataURL('image/png'); }
  return out;
}
