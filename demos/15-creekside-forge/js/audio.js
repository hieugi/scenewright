// Creekside Forge: all sound, synthesised in code (Web Audio, no files). Module 'audio' (SCENE-BRIEF.md §3b), owner B6.
// Skill: scenewright-audio synthesis.md §3–5 (DSP blocks, recipe book, buses), §7 (synthesis split in slices), §8 (flat
// seamless loops, levels, NaN guard); music-events.md §9 (ambience follows the place by continuous distance), §11 (governor).
//
// Offline, seeded, at load (sliced so no task is long): stereo loops for rain on the plank roof, rain on water and
// leaves, two creek layers (murmur, trickle), forge roar and forge crackle; one-shots: 5 distant hammer strikes, 4 duck
// quacks. Loops are flat (no fade inside), joined with an equal-power crossfade, normalised by RMS.
// Live graph (starts on audio:start, a user gesture): loop layers → per-layer level, muffling lowpass, pan → ambience bus;
// one-shots → governor → sfx bus (+ reverb send, generated forest IR) → master trim → volume/mute → gentle compressor →
// tanh ceiling at -1 dBFS. Levels follow env.rain / env.forge and the camera position from a 10 Hz timer (never the
// frame loop), with setTargetAtTime (no clicks). A distant hammer group every 20–40 s (emits hammer:distant, which also
// plays it), a duck call on duck:quack {x, y, z}.
// Loudness: window.__audioMeasure({ view, seconds }) renders the same graph offline and returns integrated LUFS
// (BS.1770 K-weighting, gated) and the sample peak; ?audiomeasure=1 runs it for the shed and hero views after load.
// Events in: audio:start, audio:mute {muted}, audio:volume {value 0..1}, duck:quack, hammer:distant, inspect:enter/leave,
// visibility. ?audio=0 disables everything.
import * as D from './audio/procgen-core.js';
import { SfxGovernor } from './audio/sfx-governor.js';

const SR = 48000;
const CEIL = 0.89;                 // tanh ceiling, linear (-1.0 dBFS)
const TRIM = 0.46;                 // master trim: rain + lit forge measures -17.5..-18.5 LUFS at the shed, bench and creek views, ~-20 at the far hero view
const BASE = { roof: 0.9, water: 0.62, creekA: 0.75, creekB: 0.42, roar: 0.85, crackle: 0.5 };
const LOOPS = { roof: 9.0, water: 7.3, creekA: 11.0, creekB: 8.1, roar: 6.7, crackle: 5.3 };   // s, different lengths hide the period

// ---- offline synthesis ------------------------------------------------------------------------------------------------------
const buf = (sec) => new Float32Array(Math.max(1, Math.round(sec * SR)));
function eqLoop(x, fadeSec) {      // equal-power crossfade of the tail into the head; length = x.length - fade
  const n = Math.min(Math.round(fadeSec * SR), x.length >> 1), L = x.length - n, out = x.slice(0, L);
  for (let i = 0; i < n; i++) { const k = (i / n) * Math.PI / 2; out[i] = x[i] * Math.sin(k) + x[L + i] * Math.cos(k); }
  return out;
}
function rmsNorm(x, target = 0.1) {
  let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i];
  const r = Math.sqrt(e / x.length) || 1; for (let i = 0; i < x.length; i++) x[i] *= target / r;
  return x;
}
function softPeak(x, lim = 0.95) { for (let i = 0; i < x.length; i++) { const v = x[i]; if (Math.abs(v) > lim * 0.7) x[i] = Math.sign(v) * lim * Math.tanh(Math.abs(v) / lim); } return x; }
const heavy = (rnd, p = 3) => Math.pow(rnd(), p);
function addKernel(dst, k, at, gain) { const o = Math.round(at * SR); for (let i = 0; i < k.length && o + i < dst.length; i++) dst[o + i] += k[i] * gain; }
function noiseBurst(rnd, ms, decayMs) { const x = buf(ms / 1000); for (let i = 0; i < x.length; i++) x[i] = (rnd() * 2 - 1) * Math.exp(-i / (SR * decayMs / 1000)); return x; }

function rainRoofCh(rnd, sec) {    // plank roof: dense small ticks + a hiss bed + a few heavier knocks
  const fade = 1, x = buf(sec + fade);
  const bed = D.biquad(D.biquad(D.whiteNoise(sec + fade, SR, rnd), 'bp', 3000, 0.6, SR), 'lp', 7000, 0.7, SR);
  for (let i = 0; i < x.length; i++) x[i] = bed[i] * 0.32;
  const kernels = [];
  for (let k = 0; k < 14; k++) {
    const f = 1700 + 3200 * rnd(), kk = D.modal(0.009, SR, [[f, D.range(rnd, 0.0022, 0.006), 1], [f * D.range(rnd, 1.35, 1.6), 0.002, 0.45]], rnd);
    const nb = D.biquad(noiseBurst(rnd, 2, 0.5), 'hp', 3500, 0.7, SR);
    for (let i = 0; i < nb.length; i++) kk[i] += nb[i] * 0.7;
    kernels.push(kk);
  }
  const nDrops = Math.round(250 * (sec + fade));
  for (let d = 0; d < nDrops; d++) addKernel(x, D.pick(rnd, kernels), rnd() * (sec + fade), (0.12 + 0.88 * heavy(rnd)) * (rnd() < 0.5 ? -1 : 1) * 0.55);
  const knocks = Math.round(2.4 * (sec + fade));
  for (let d = 0; d < knocks; d++) {
    const f0 = D.range(rnd, 480, 900);
    addKernel(x, D.modal(0.09, SR, [[f0, 0.026, 1], [f0 * 2.31, 0.012, 0.45], [f0 * 3.93, 0.006, 0.2]], rnd), rnd() * (sec + fade), D.range(rnd, 0.25, 0.7));
  }
  D.biquad(x, 'lp', 9500, 0.7, SR);
  return softPeak(rmsNorm(eqLoop(x, fade), 0.1));
}
function rainWaterCh(rnd, sec) {   // rain on water and leaves: gated fine crackle (not hiss) + rising "plinks"
  const fade = 1, x = buf(sec + fade);
  let lvl = 0;
  for (let i = 0; i < x.length; i++) { if (i % 28 === 0) lvl = 0.25 + 2.4 * heavy(rnd, 4); x[i] = (rnd() * 2 - 1) * lvl; }
  D.biquad(x, 'hp', 2200, 0.7, SR); D.biquad(x, 'lp', 9000, 0.7, SR);
  for (let i = 0; i < x.length; i++) x[i] *= 0.4;
  const low = D.biquad(D.whiteNoise(sec + fade, SR, rnd), 'lp', 1200, 0.7, SR);
  for (let i = 0; i < x.length; i++) x[i] += low[i] * 0.12;
  const n = Math.round(32 * (sec + fade));
  for (let k = 0; k < n; k++) {
    const f = D.range(rnd, 1100, 3600), d = 0.02 + 22 / f;
    const p = D.envelope(D.chirp(d, SR, f, f * D.range(rnd, 1.25, 1.8)), SR, 0.0015, d / 4);
    addKernel(x, p, rnd() * (sec + fade), (0.05 + 0.4 * heavy(rnd)) );
  }
  return softPeak(rmsNorm(eqLoop(x, fade), 0.1));
}
function creekCh(rnd, sec, bright) {   // slow creek: low murmur bed + bubbling bursts (higher and denser for the trickle)
  const fade = 1.2, x = D.brownNoise(sec + fade, SR, rnd);
  D.biquad(x, 'lp', bright ? 1500 : 650, 0.7, SR); D.biquad(x, 'hp', bright ? 300 : 110, 0.7, SR);
  for (let i = 0; i < x.length; i++) x[i] *= bright ? 0.25 : 0.6;
  const bursts = Math.round((bright ? 7 : 3.2) * (sec + fade));
  for (let b = 0; b < bursts; b++) {
    const t0 = rnd() * (sec + fade), nb = 2 + Math.floor(rnd() * 5);
    for (let k = 0; k < nb; k++) {
      const f = bright ? D.range(rnd, 650, 2000) : D.range(rnd, 220, 760), d = 0.03 + 30 / f;
      const p = D.envelope(D.chirp(d, SR, f, f * D.range(rnd, 1.2, 1.7)), SR, 0.004, d / 3.5);
      addKernel(x, p, t0 + k * D.range(rnd, 0.02, 0.07), (bright ? 0.05 : 0.09) * (0.3 + heavy(rnd, 2)));
    }
  }
  return softPeak(rmsNorm(eqLoop(x, fade), 0.1));
}
function forgeRoarCh(rnd, sec) {   // charcoal draught: low roar with its energy above 150 Hz (laptop speakers) + a breath band
  const fade = 1, x = D.brownNoise(sec + fade, SR, rnd);
  D.biquad(x, 'lp', 340, 0.7, SR); D.biquad(x, 'hp', 75, 0.7, SR);
  const br = D.biquad(D.whiteNoise(sec + fade, SR, rnd), 'bp', 560, 0.9, SR);
  for (let i = 0; i < x.length; i++) x[i] = x[i] + br[i] * 0.09;
  return softPeak(rmsNorm(eqLoop(x, fade), 0.1));
}
function forgeCrackleCh(rnd, sec) {   // embers: dense small ticks, pops spread evenly (one per 0.5 s slot), faint coal hiss
  const fade = 0.6, x = buf(sec + fade);
  const hiss = D.biquad(D.whiteNoise(sec + fade, SR, rnd), 'hp', 5000, 0.7, SR);
  for (let i = 0; i < x.length; i++) x[i] = hiss[i] * 0.03;
  const ticks = [];
  for (let k = 0; k < 10; k++) ticks.push(D.biquad(noiseBurst(rnd, D.range(rnd, 0.6, 2.2), D.range(rnd, 0.15, 0.5)), 'bp', D.range(rnd, 1800, 6000), 1.2, SR));
  const nt = Math.round(30 * (sec + fade));
  for (let k = 0; k < nt; k++) addKernel(x, D.pick(rnd, ticks), rnd() * (sec + fade), (0.15 + 0.6 * heavy(rnd, 2)) * (rnd() < 0.5 ? -1 : 1));
  // pops stratified in time so no 0.5 s window is much louder than the rest (synthesis.md §8: loops stay flat)
  const slot = 0.5, np = Math.floor((sec + fade) / slot);
  for (let k = 0; k < np; k++) {
    const p = D.biquad(noiseBurst(rnd, 6, 1.2), 'bp', D.range(rnd, 900, 2400), 0.9, SR);
    const body = D.modal(0.05, SR, [[D.range(rnd, 240, 420), 0.016, 1]], rnd);
    for (let i = 0; i < p.length; i++) body[i] += p[i] * 1.6;
    addKernel(x, body, (k + 0.1 + 0.8 * rnd()) * slot, D.range(rnd, 0.14, 0.26));
  }
  return D.normalize(eqLoop(x, fade), 0.6);
}
function hammerStrike(rnd, i) {    // hammer on the anvil heard from far away: steel ring + click + thud, air-absorbed
  const k = 0.96 + 0.08 * ((i * 0.37 + rnd() * 0.3) % 1), hot = i % 3 === 2, out = buf(1.9);
  const ring = D.modal(1.9, SR, [[812 * k, 0.45, 0.45], [1374 * k, 0.8, 1], [2650 * k, 0.55, 0.55], [3925 * k, 0.35, 0.4], [5210 * k, 0.22, 0.25], [6900 * k, 0.12, 0.15]], rnd);
  D.mixAt(out, ring, 0, hot ? 0.22 : 1, SR);
  D.mixAt(out, D.biquad(noiseBurst(rnd, 3, 0.7), 'hp', 2500, 0.7, SR), 0, 0.6, SR);
  D.mixAt(out, D.envelope(D.chirp(0.07, SR, 170, 90), SR, 0.001, 0.018), 0, hot ? 0.9 : 0.45, SR);
  if (hot) D.mixAt(out, D.envelope(D.biquad(D.whiteNoise(0.08, SR, rnd), 'lp', 900, 0.7, SR), SR, 0.001, 0.025), 0, 0.8, SR);
  D.biquad(out, 'lp', 3000, 0.6, SR);
  const n = Math.round(0.01 * SR); for (let j = 0; j < n; j++) out[out.length - 1 - j] *= j / n;
  return D.normalize(out, 0.8);
}
function quack(rnd, i) {           // mallard quack: buzzy harmonic source through two formants, falling pitch
  const dur = D.range(rnd, 0.12, 0.18), x = buf(dur), f0 = D.range(rnd, 290, 370) * (1 + 0.04 * i), f1 = f0 * D.range(rnd, 0.78, 0.86);
  let ph = 0;
  for (let n = 0; n < x.length; n++) {
    const t = n / x.length, f = f0 * Math.pow(f1 / f0, t); ph += 2 * Math.PI * f / SR;
    let s = 0; for (let h = 1; h <= 14 && h * f < 5200; h++) s += Math.sin(h * ph) / Math.pow(h, 0.7);
    x[n] = s * (1 + 0.25 * Math.sin(2 * Math.PI * 38 * n / SR));
  }
  const a = D.biquad(x.slice(), 'bp', D.range(rnd, 950, 1150), 2.5, SR), b = D.biquad(x.slice(), 'bp', D.range(rnd, 2100, 2500), 3, SR);
  const out = buf(dur + 0.02);
  for (let n = 0; n < x.length; n++) {
    const t = n / x.length, env = Math.min(1, n / (0.01 * SR)) * (t > 0.65 ? Math.cos((t - 0.65) / 0.35 * Math.PI / 2) : 1);
    out[n] = (a[n] + b[n] * 0.6 + x[n] * 0.05) * env;
  }
  D.saturate(out, 1.8); D.biquad(out, 'lp', 4500, 0.7, SR);
  return D.normalize(out, 0.7);
}

// the whole synthesis as a list of jobs (one channel each); run by the worker, or sliced on the main thread as a fallback
export function synthJobs(seed, raw) {
  const R = (name) => D.mulberry32(D.fnv1a(`${seed}:audio:${name}`));
  const jobs = [];
  for (const [name, fn] of [['roof', rainRoofCh], ['water', rainWaterCh], ['roar', forgeRoarCh], ['crackle', forgeCrackleCh]]) {
    raw[name] = [];
    for (const ch of [0, 1]) jobs.push(() => { raw[name][ch] = fn(R(`${name}${ch}`), LOOPS[name]); });
  }
  for (const [name, bright] of [['creekA', false], ['creekB', true]]) {
    raw[name] = [];
    for (const ch of [0, 1]) jobs.push(() => { raw[name][ch] = creekCh(R(`${name}${ch}`), LOOPS[name], bright); });
  }
  jobs.push(() => { raw.hammer = [0, 1, 2, 3, 4].map((i) => hammerStrike(R(`hammer${i}`), i)); });
  jobs.push(() => { raw.quack = [0, 1, 2, 3].map((i) => quack(R(`quack${i}`), i)); });
  return jobs;
}

// ---- loudness (BS.1770: K-weighting, 400 ms blocks, 75 % overlap, absolute and relative gates) ------------------------------
function kWeight(x, sr) {
  // coefficients for 48 kHz (ITU-R BS.1770-4 table 1 and 2)
  if (sr !== 48000) return x;
  const run = (y, b, a) => { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const o = new Float32Array(y.length);
    for (let i = 0; i < y.length; i++) { const v = y[i], r = b[0] * v + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2; x2 = x1; x1 = v; y2 = y1; y1 = r; o[i] = r; } return o; };
  const s1 = run(x, [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]);
  return run(s1, [1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
}
export function loudness(chs, sr) {
  const k = chs.map((c) => kWeight(c, sr)), n = k[0].length, bl = Math.round(0.4 * sr), hop = Math.round(0.1 * sr);
  const z = [];
  for (let s = 0; s + bl <= n; s += hop) { let e = 0; for (const c of k) { let m = 0; for (let i = s; i < s + bl; i++) m += c[i] * c[i]; e += m / bl; } z.push(e); }
  const lk = (e) => -0.691 + 10 * Math.log10(Math.max(e, 1e-12));
  let g = z.filter((e) => lk(e) > -70);
  if (!g.length) return { lufs: -Infinity };
  const rel = lk(g.reduce((a, b) => a + b, 0) / g.length) - 10;
  g = g.filter((e) => lk(e) > rel);
  let peak = 0; for (const c of chs) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  return { lufs: +lk(g.reduce((a, b) => a + b, 0) / g.length).toFixed(2), peakDb: +(20 * Math.log10(peak || 1e-9)).toFixed(2) };
}

// ---- module -------------------------------------------------------------------------------------------------------------------
export function create(ctx) {
  const { events, layout: L, camera, env } = ctx;
  const P = ctx.params;
  const AC = window.AudioContext || window.webkitAudioContext;
  const disabled = P.get('audio') === '0' || !AC || typeof AudioBuffer === 'undefined';
  let nanCount = 0;
  const fin = (x, d = 0) => { if (Number.isFinite(x)) return x; nanCount++; return d; };
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const offs = [];
  const on = (n, f) => offs.push(events.on(n, f));
  if (disabled) {
    return { state: () => ({ state: 'off' }), check: () => ({ invariants: [{ name: 'audioNoNaN', ok: true, value: 0 }], info: { state: 'off', disabled: true } }) };
  }

  // --- synthesis in slices after load (synthesis.md §7) ---
  const seed = String(ctx.seed);
  const R = (name) => D.mulberry32(D.fnv1a(`${seed}:audio:${name}`));
  const B = {};
  const raw = {};
  const jobs = synthJobs(seed, raw);   // main-thread fallback; the worker runs the same jobs with the same seeds

  let synthMs = 0, synthDone = false, synthWhere = 'main';
  const whenReady = [];
  const finish = () => { synthDone = true; for (const f of whenReady.splice(0)) f(); };
  const runJobs = () => {    // fallback: slices on the main thread, one channel per task
    const job = jobs.shift();
    if (!job) { finish(); return; }
    const a = performance.now(); try { job(); } catch (e) { ctx.logError('audio synth', e); }
    synthMs += performance.now() - a; setTimeout(runJobs, 16);
  };
  // preferred: a module worker does all of it off the main thread (a roof-rain channel alone is ~0.1–0.5 s of CPU)
  let worker = null;
  try {
    worker = new Worker(new URL('./audio/synth-worker.js', import.meta.url), { type: 'module' });
    const t0 = performance.now();
    worker.onmessage = (e) => {
      const d = e.data || {};
      if (d.error) { ctx.logError('audio worker', d.error); worker.terminate(); worker = null; setTimeout(runJobs, 50); return; }
      Object.assign(raw, d.raw); jobs.length = 0; synthMs = d.ms; synthWhere = `worker (${(performance.now() - t0).toFixed(0)} ms wall)`;
      worker.terminate(); worker = null; finish();
    };
    worker.onerror = (e) => { e.preventDefault?.(); worker?.terminate(); worker = null; synthWhere = 'main (worker failed)'; setTimeout(runJobs, 50); };
    worker.postMessage({ seed, loops: LOOPS });
  } catch (e) { worker = null; setTimeout(runJobs, 50); }
  const ready = () => new Promise((res) => (synthDone ? res() : whenReady.push(res)));
  const toBuffer = (chs) => { const arr = Array.isArray(chs) ? chs : [chs]; const b = new AudioBuffer({ length: arr[0].length, numberOfChannels: arr.length, sampleRate: SR }); arr.forEach((c, i) => b.copyToChannel(c, i)); return b; };
  function buffersFor() {
    if (B.roof) return B;
    for (const k of Object.keys(LOOPS)) B[k] = toBuffer(raw[k]);
    B.hammer = raw.hammer.map(toBuffer); B.quack = raw.quack.map(toBuffer);
    return B;
  }

  // --- graph (shared by the live context and the offline measurement) ---
  function buildGraph(ac) {
    const g = (v) => { const n = ac.createGain(); n.gain.value = v; return n; };
    const N = { ac, layers: {} };
    N.amb = g(1); N.sfx = g(1); N.master = g(TRIM); N.vol = g(1);
    N.comp = ac.createDynamicsCompressor();     // gentle (synthesis.md §5): ticks and quacks keep their onsets
    N.comp.threshold.value = -14; N.comp.knee.value = 10; N.comp.ratio.value = 2.5; N.comp.attack.value = 0.015; N.comp.release.value = 0.3;
    N.pre = g(0.25); N.clip = ac.createWaveShaper();
    const n = 4096, curve = new Float32Array(n); for (let i = 0; i < n; i++) { const u = (i / (n - 1)) * 2 - 1; curve[i] = CEIL * Math.tanh((4 * u) / CEIL); }
    N.clip.curve = curve; N.clip.oversample = '4x';
    N.amb.connect(N.master); N.sfx.connect(N.master);
    N.revIn = g(1); N.rev = ac.createConvolver(); N.revOut = g(0.5);
    const sr = ac.sampleRate, ir = ac.createBuffer(2, Math.round(2.2 * sr), sr), r2 = D.mulberry32(D.fnv1a('forest-ir'));
    for (let c = 0; c < 2; c++) ir.copyToChannel(D.impulseResponse(2.2, sr, r2, 2.0, 2.8), c);
    N.rev.buffer = ir; N.revIn.connect(N.rev); N.rev.connect(N.revOut); N.revOut.connect(N.master);
    N.master.connect(N.vol); N.vol.connect(N.comp); N.comp.connect(N.pre); N.pre.connect(N.clip); N.clip.connect(ac.destination);
    // loop layers: source → wobble (roar only) → level → lowpass (muffling) → pan → ambience
    const bufs = buffersFor();
    for (const name of Object.keys(LOOPS)) {
      const src = ac.createBufferSource(); src.buffer = bufs[name]; src.loop = true;
      const wob = g(1), lvl = g(0), lp = ac.createBiquadFilter(), pan = ac.createStereoPanner();
      lp.type = 'lowpass'; lp.frequency.value = 12000; lp.Q.value = 0.5;
      src.connect(wob); wob.connect(lvl); lvl.connect(lp); lp.connect(pan); pan.connect(N.amb);
      N.layers[name] = { src, wob, lvl, lp, pan };
    }
    // the fire breathes: two slow LFOs on a separate gain, so a cold forge (level 0) stays silent
    for (const [f, d] of [[0.13, 0.12], [0.31, 0.07]]) { const o = ac.createOscillator(); o.frequency.value = f; const gg = g(d); o.connect(gg); gg.connect(N.layers.roar.wob.gain); o.start(); N[`lfo${f}`] = o; }
    return N;
  }
  function startLoops(N, at) { let k = 0; for (const l of Object.values(N.layers)) { l.src.start(at, (k++ * 1.37) % 3); } }

  // --- levels from the place and the state (music-events.md §9: continuous distance, no zones) ---
  const S = L.shed, fire = [L.forge.fire.x, L.forge.y + 0.1, L.forge.fire.z];
  const HAMMER_AT = [30, 2, -16];      // somewhere upstream behind the trees
  const right = new ctx.THREE.Vector3();
  function panTo(p, x, z, rv) { const dx = x - p[0], dz = z - p[2], d = Math.hypot(dx, dz) || 1; return clamp(((dx * rv.x + dz * rv.z) / d) * 0.7, -0.8, 0.8); }
  function levelsAt(p, st, rv) {
    const inside = p[0] > S.inner.x0 && p[0] < S.inner.x1 && p[2] > S.inner.z0 && p[2] < S.inner.z1 + 0.3 && p[1] < S.eaveY + 0.4;
    const dxR = Math.max(0, Math.abs(p[0] - S.x) - S.w / 2), dzR = Math.max(0, Math.abs(p[2] - S.z) - S.d / 2), dyR = Math.max(0, p[1] - S.backEaveY);
    const dRoof = Math.hypot(dxR, dzR, dyR);
    const n = L.creek.nearest(p[0], p[2]);
    const de = Math.max(0, n.edge) + Math.max(0, p[1] - L.creek.waterY) * 0.5;
    const df = Math.hypot(p[0] - fire[0], p[1] - fire[1], p[2] - fire[2]);
    const focus = st.inspect ? 0.7 : 1;
    const rain = clamp(st.rain, 0, 1), forge = clamp(st.forge, 0, 1);
    const near = (d, d0) => d0 / Math.max(d0, d);
    const cs = L.creek.sample(n.u);
    return {
      roof: BASE.roof * rain * focus * (inside ? 1 : 0.12 + 0.88 * near(dRoof, 2.0)),
      water: BASE.water * rain * focus * (0.85 + 0.15 * near(de, 2.5)) * (inside ? 0.6 : 1),   // rain on leaves is all around; water adds a little
      creekA: BASE.creekA * (0.1 + 0.9 * near(de, 1.6)) * (inside ? 0.6 : 1),
      creekB: BASE.creekB * Math.pow(near(de, 1.0), 1.5) * (inside ? 0.5 : 1),
      roar: BASE.roar * forge * near(df, 1.3),
      crackle: BASE.crackle * forge * near(df, 1.0) ** 1.4,
      lp: { roof: inside ? 8000 : 4200 + 3000 * near(dRoof, 2), water: inside ? 2200 : 11000, creekA: inside ? 1800 : 9000, creekB: inside ? 1800 : 11000, roar: 3000, crackle: 12000 },
      pan: { roof: inside ? 0 : panTo(p, S.x, S.z, rv), water: 0, creekA: panTo(p, cs.x, cs.z, rv), creekB: panTo(p, cs.x, cs.z, rv), roar: panTo(p, fire[0], fire[2], rv), crackle: panTo(p, fire[0], fire[2], rv) },
      inside,
    };
  }
  function applyLevels(N, lv, at, tau) {
    for (const [name, l] of Object.entries(N.layers)) {
      l.lvl.gain.setTargetAtTime(clamp(fin(lv[name]), 0, 2), at, tau);
      l.lp.frequency.setTargetAtTime(clamp(fin(lv.lp[name], 12000), 200, 18000), at, tau);
      l.pan.pan.setTargetAtTime(clamp(fin(lv.pan[name]), -1, 1), at, tau * 2);
    }
  }

  // --- one-shots through the governor (music-events.md §11) ---
  function oneShot(N, b, { at, gain = 1, rate = 1, pan = 0, wet = 0.2 }) {
    const ac = N.ac, src = ac.createBufferSource(); src.buffer = b; src.playbackRate.value = clamp(fin(rate, 1), 0.5, 2);
    const g = ac.createGain(); g.gain.value = clamp(fin(gain), 0, 2);
    const p = ac.createStereoPanner(); p.pan.value = clamp(fin(pan), -1, 1);
    src.connect(g); g.connect(p); p.connect(N.sfx);
    if (wet > 0) { const w = ac.createGain(); w.gain.value = clamp(wet, 0, 1); p.connect(w); w.connect(N.revIn); }
    src.start(Math.max(ac.currentTime, fin(at, ac.currentTime)));
    return { src, g, end: at + b.duration / src.playbackRate.value };
  }
  function hammerGroup(N, at, rnd, strikes, gov, pan) {
    let t = at;
    for (let i = 0; i < strikes; i++) {
      const d = gov ? gov.request({ name: `hammer${i}`, gain: 0.25, dur: 1.5, priority: 1 }) : { gain: 0.25, pitch: 1, delay: 0 };
      if (!d) continue;
      const idx = gov ? gov.pickVariant('hammer', B.hammer.length) : i % B.hammer.length;
      oneShot(N, B.hammer[idx], { at: t + (d.delay || 0), gain: d.gain * (i === 0 ? 1 : 0.9), rate: d.pitch, pan, wet: 0.75 });
      t += D.range(rnd, 0.48, 0.72);
      if (rnd() < 0.25) { oneShot(N, B.hammer[(idx + 1) % B.hammer.length], { at: t - 0.22, gain: 0.08, rate: 1.03, pan, wet: 0.75 }); }   // rebound tap on the face
    }
  }
  function quackCall(N, at, rnd, gain, pan, gov) {
    const n = 2 + Math.floor(rnd() * 3);
    let t = at;
    for (let i = 0; i < n; i++) {
      const d = gov ? gov.request({ name: 'quack', gain, dur: 0.2, gesture: `call${Math.round(at * 10)}:${i}` }) : { gain, pitch: 1, delay: 0 };
      if (!d) continue;
      const idx = gov ? gov.pickVariant('quack', B.quack.length) : i % B.quack.length;
      oneShot(N, B.quack[idx], { at: t + d.delay, gain: d.gain * (1 - 0.15 * i), rate: d.pitch * (1 - 0.02 * i), pan, wet: 0.18 });
      t += D.range(rnd, 0.19, 0.27);
    }
  }

  // --- live context ---
  let ac = null, N = null, started = false, muted = false, volume = 0.8, timer = 0, hammerTimer = 0, disposed = false;
  let gov = null, lastQuack = -10, inspecting = false, lastLevels = null, hammerNextAt = null, hammers = 0, quacks = 0;
  const rndEv = R('events');
  const volGain = () => (muted ? 0 : volume * volume / 0.64);     // 0.8 on the slider = trim level (-18 LUFS target)
  function camState() {
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    return { p: [camera.position.x, camera.position.y, camera.position.z], rv: right };
  }
  function tick() {
    if (!N || disposed) return;
    try {
      const { p, rv } = camState();
      lastLevels = levelsAt(p, { rain: env.rain, forge: env.forge, inspect: inspecting }, rv);
      applyLevels(N, lastLevels, ac.currentTime, 0.25);
    } catch (e) { ctx.logError('audio tick', e); }
  }
  function scheduleHammer(first = false) {
    clearTimeout(hammerTimer);
    const wait = first ? D.range(rndEv, 8, 15) : D.range(rndEv, 20, 40);
    hammerNextAt = performance.now() + wait * 1000;
    hammerTimer = setTimeout(() => {
      if (!disposed && started && !document.hidden) events.emit('hammer:distant', { strikes: 3 + Math.floor(rndEv() * 4) });
      scheduleHammer();
    }, wait * 1000);
  }
  async function start() {
    if (disposed) return;
    if (!ac) {
      try { ac = new AC({ latencyHint: 'playback' }); } catch (e) { ctx.logError('audio context', e); return; }
    }
    if (ac.state === 'suspended') ac.resume().catch(() => {});
    if (started) return;
    started = true;
    await ready();
    if (disposed) return;
    N = buildGraph(ac);
    gov = new SfxGovernor({ now: () => ac.currentTime, rng: rndEv, maxVoices: 10, rate: 10, burst: 6, minSpacing: 0.03 });
    N.vol.gain.value = 0;
    N.vol.gain.setTargetAtTime(volGain(), ac.currentTime + 0.05, 0.6);    // fade in outside the loops
    tick();
    startLoops(N, ac.currentTime + 0.05);
    timer = setInterval(tick, 100);
    scheduleHammer(true);
  }
  on('audio:start', () => { start(); });
  on('audio:mute', ({ muted: m } = {}) => {
    muted = !!m;
    if (!started && !muted) { start(); return; }
    if (N) N.vol.gain.setTargetAtTime(volGain(), ac.currentTime, 0.08);
  });
  on('audio:volume', ({ value } = {}) => { volume = clamp(fin(+value, 0.8), 0, 1); if (N) N.vol.gain.setTargetAtTime(volGain(), ac.currentTime, 0.08); });
  on('visibility', ({ hidden } = {}) => { if (!ac) return; if (hidden) ac.suspend().catch(() => {}); else if (started) ac.resume().catch(() => {}); });
  // forge flare (forge.js, p ≈ 0.34 of the 6.5 s draft cycle): the draught swells with the light. Automated on the
  // roar's wobble gain (base 1, LFOs added on top) so the 10 Hz level timer does not fight it; the crackle gets a
  // shorter, smaller lift (embers pop when the air rushes in). +3.5 dB peak, back to base in ~2.5 s like the light.
  let flares = 0;
  on('forge:flare', () => {
    if (!N || !started) return;
    flares++;
    const t = ac.currentTime, wr = N.layers.roar.wob.gain, wc = N.layers.crackle.wob.gain;
    for (const [w, peak, rise, fall] of [[wr, 1.5, 0.12, 0.9], [wc, 1.3, 0.05, 0.5]]) {
      w.cancelScheduledValues(t); w.setValueAtTime(w.value, t);
      w.setTargetAtTime(peak, t, rise); w.setTargetAtTime(1, t + 0.45, fall);
    }
  });
  on('inspect:enter', () => { inspecting = true; tick(); });
  on('inspect:leave', ({ to } = {}) => { if (!to) { inspecting = false; tick(); } });
  on('hammer:distant', ({ strikes = 4 } = {}) => {
    if (!N) return;
    hammers++;
    const { p, rv } = camState();
    hammerGroup(N, ac.currentTime + 0.05, rndEv, clamp(strikes | 0, 1, 8), gov, panTo(p, HAMMER_AT[0], HAMMER_AT[2], rv));
  });
  on('duck:quack', (e = {}) => {
    if (!N) return;
    const now = ac.currentTime; if (now - lastQuack < 1.2) return;
    lastQuack = now; quacks++;
    const { p, rv } = camState();
    const x = fin(e.x, L.duckPath.points[0][0]), z = fin(e.z, L.duckPath.points[0][1]), y = fin(e.y, L.creek.waterY);
    const d = Math.hypot(x - p[0], y - p[1], z - p[2]);
    quackCall(N, now + 0.03, rndEv, 0.55 * (3 / Math.max(3, d)), panTo(p, x, z, rv), gov);
  });

  // --- offline measurement: the same graph, rendered without speakers ---
  async function measure({ view = 'shed', seconds = 8, rain = env.rain, forge = env.forge, oneshots = true } = {}) {
    await ready();
    const v = view && L.views[view] ? L.views[view] : null;
    const p = v ? v.pos : [camera.position.x, camera.position.y, camera.position.z];
    const t = v ? v.target : null;
    const rv = new ctx.THREE.Vector3(1, 0, 0);
    if (t) { const fx = t[0] - p[0], fz = t[2] - p[2], l = Math.hypot(fx, fz) || 1; rv.set(-fz / l, 0, fx / l); }
    const oac = new OfflineAudioContext(2, Math.round(seconds * SR), SR);
    const M = buildGraph(oac);
    M.vol.gain.value = volGain() || 1;
    const lv = levelsAt(p, { rain, forge, inspect: false }, rv);
    for (const [name, l] of Object.entries(M.layers)) { l.lvl.gain.value = lv[name]; l.lp.frequency.value = lv.lp[name]; l.pan.pan.value = lv.pan[name]; }
    startLoops(M, 0);
    if (oneshots) {
      const r = D.mulberry32(7);
      hammerGroup(M, 2.0, r, 4, null, 0.3);
      const dq = Math.hypot(L.duckPath.points[0][0] - p[0], L.creek.waterY - p[1], L.duckPath.points[0][1] - p[2]);
      quackCall(M, 5.2, r, 0.55 * (3 / Math.max(3, dq)), -0.2, null);
    }
    const out = await oac.startRendering();
    const chs = [out.getChannelData(0), out.getChannelData(1)];
    // skip the first second (compressor and reverb settle)
    const cut = chs.map((c) => c.subarray(SR));
    const res = { view, seconds, rain: +rain.toFixed(2), forge: +forge.toFixed(2), volume: +(volGain() || 1).toFixed(3), ...loudness(cut, SR), levels: Object.fromEntries(Object.keys(LOOPS).map((k) => [k, +lv[k].toFixed(3)])) };
    measured[`${view || 'here'}${rain > 0.5 && forge > 0.5 ? '' : `-r${Math.round(rain)}f${Math.round(forge)}`}`] = res;
    return res;
  }
  const measured = {};
  window.__audioMeasure = measure;
  function loopSeams() {   // RMS over 0.5 s windows across two loops (±3 dB) and the sample step at the seam
    const out = {};
    for (const k of Object.keys(LOOPS)) {
      const x = raw[k] && raw[k][0]; if (!x) continue;
      const n = x.length, w = Math.round(SR * 0.5), rms = [];
      for (let s = 0; s + w <= 2 * n; s += w) { let e = 0; for (let i = s; i < s + w; i++) { const v = x[i % n]; e += v * v; } rms.push(Math.sqrt(e / w)); }
      const sorted = rms.slice().sort((a, b) => a - b), med = sorted[sorted.length >> 1] || 1e-9, db = (v) => 20 * Math.log10(Math.max(v, 1e-9) / med);
      const steps = []; for (let i = 1; i < n; i += 5) steps.push(Math.abs(x[i] - x[i - 1])); steps.sort((a, b) => a - b);
      out[k] = { sec: +(n / SR).toFixed(2), rmsMaxDb: +db(sorted[sorted.length - 1]).toFixed(2), rmsMinDb: +db(sorted[0]).toFixed(2), seamStepOverMedian: +(Math.abs(x[0] - x[n - 1]) / (steps[steps.length >> 1] || 1e-9)).toFixed(2) };
    }
    return out;
  }
  window.__audioLoopSeams = loopSeams;
  if (P.get('audiomeasure') === '1') {
    on('ready', async () => {
      try { await measure({ view: 'shed', rain: 1, forge: 1 }); await measure({ view: 'hero', rain: 1, forge: 1 }); await measure({ view: 'creek', rain: 1, forge: 1 }); await measure({ view: 'bench', rain: 1, forge: 1 }); } catch (e) { ctx.logError('audio measure', e); }
    });
  }

  return {
    state: () => ({ state: !ac ? (synthDone ? 'idle' : 'synth') : ac.state, muted, voices: gov ? gov.voices.length : 0, lufs: measured.shed ? measured.shed.lufs : null }),
    measure,
    check() {
      const seams = synthDone ? loopSeams() : null;
      const flatBad = seams ? Object.entries(seams).filter(([, s]) => s.rmsMaxDb > 3 || s.rmsMinDb < -6).map(([k]) => k) : [];
      const inv = [
        { name: 'audioNoNaN', ok: nanCount === 0, value: nanCount },
        { name: 'audioLoopsFlat', ok: flatBad.length === 0, value: flatBad.length },
      ];
      const m = Object.values(measured), md = m.filter((r) => r.rain > 0.5 && r.forge > 0.5);
      if (m.length) {
        // default state (rain, lit forge): -18 LUFS +-3 at the walking views; quieter states are allowed to be quieter
        if (md.length) inv.push({ name: 'audioLoudness', ok: md.every((r) => r.lufs > -21 && r.lufs < -15), value: md.map((r) => `${r.view} ${r.lufs}`).join(', ') });
        inv.push({ name: 'audioPeakBelow1dB', ok: m.every((r) => r.peakDb < -1), value: Math.max(...m.map((r) => r.peakDb)) });
      }
      return {
        invariants: inv,
        info: {
          state: !ac ? (synthDone ? 'idle' : 'synth') : ac.state, started, muted, volume, synthMs: +synthMs.toFixed(0), synthDone, synthWhere,
          levels: lastLevels ? Object.fromEntries(Object.keys(LOOPS).map((k) => [k, +lastLevels[k].toFixed(3)])) : null, inside: lastLevels?.inside ?? null,
          hammers, quacks, flares, nextHammerInS: hammerNextAt ? +((hammerNextAt - performance.now()) / 1000).toFixed(1) : null,
          gov: gov ? gov.stats : null, loudness: measured, loops: seams,
        },
      };
    },
    dispose() {
      disposed = true; worker?.terminate(); clearInterval(timer); clearTimeout(hammerTimer); for (const off of offs) off();
      delete window.__audioMeasure; delete window.__audioLoopSeams;
      if (ac) ac.close().catch(() => {});
    },
  };
}

// offline synthesis entry points, for checks in Node (loop flatness, variant correlation); not used by the page
export const __synth = { rainRoofCh, rainWaterCh, creekCh, forgeRoarCh, forgeCrackleCh, hammerStrike, quack, SR };
