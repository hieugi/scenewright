// Lantern Hill: all sound, synthesised in code (Web Audio, no files). Module 'audio' (SCENE-BRIEF.md §3b).
// Skill: scenewright-audio (synthesis.md §4 recipes, §5 buses, §7 splitting, §8 levels and safety;
// music-events.md §11 governor, §12 grain foley, §13 cues on the bar line and rewards in the current chord).
//
// - Offline DSP (seeded) into AudioBuffers at load time: footsteps (path / grass / wood, 5 variants each), hop, land,
//   paper flame "whump", two tuned tone samples (music box, warm bell), owl, and the ambience loops (wind x2, crickets).
// - Live graph: buses sfx / chime / amb / music (+ duck) -> master (mute) -> gentle compressor -> tanh ceiling (-1 dBFS).
// - Music: one eighth-note clock (68 BPM) scheduled ahead from a timer, never from the frame loop. The state
//   (dusk / night / allLit) is latched at the bar line, so changes never land mid-note.
// - Events: game:start, cat:step, cat:hop, cat:land, lantern:lit, fish:picked, all:lit, audio:toggle, audio:music,
//   visibility. ?audio=0 disables everything; ?audiotest=1 adds test buttons and window.__audioTest(name).
import * as D from './audio-dsp.js';
import { SfxGovernor } from './audio-governor.js';

const SR = 48000;                 // synthesis rate; AudioBuffers are resampled by the context if it runs at 44.1 kHz
const BPM = 68, BEAT = 60 / BPM, STEP = BEAT / 2, STEPS_PER_BAR = 8, BAR = STEP * STEPS_PER_BAR;
const LOOKAHEAD = 0.35;           // s scheduled ahead of ctx.currentTime
const CAPS = { sfx: 10, chime: 10, music: 24 };
const CEIL = 0.89;                // soft-clip ceiling, linear (-1.0 dBFS)

// ---- music material (key of F major) -----------------------------------------------------------
const CH = {
  F: { name: 'Fmaj7', root: 5, pcs: [5, 9, 0, 4] }, Dm: { name: 'Dm7', root: 2, pcs: [2, 5, 9, 0] },
  Bb: { name: 'Bbmaj7', root: 10, pcs: [10, 2, 5, 9] }, Csus: { name: 'Csus4', root: 0, pcs: [0, 5, 7] },
  C: { name: 'C', root: 0, pcs: [0, 4, 7] }, Am: { name: 'Am7', root: 9, pcs: [9, 0, 4, 7] },
  Gm: { name: 'Gm7', root: 7, pcs: [7, 10, 2, 5] }, CE: { name: 'C/E', root: 4, pcs: [4, 7, 0] },
  Ftri: { name: 'F', root: 5, pcs: [5, 9, 0] },
};
const PROG = {
  dusk: ['F', 'Dm', 'Bb', 'Csus', 'F', 'Am', 'Bb', 'C'],
  night: ['Dm', 'Bb', 'F', 'CE', 'Dm', 'Gm', 'Bb', 'C'],
  allLit: ['Ftri', 'C', 'Dm', 'Bb', 'F', 'Am', 'Bb', 'C'],
};
const STYLE = {   // per-state arrangement: note probability per eighth, melody range, pad level and colour
  // bsn: bassoon beats in the bar (staccato, oom-pah); ww: clarinet-like long notes per bar (probability, level)
  dusk: { prob: [1, 0.2, 0.5, 0.15, 0.7, 0.2, 0.4, 0.25], lo: 72, hi: 84, vel: 0.8, pad: 0.02, padLp: 900, counter: 0, sparkle: 0, bsn: [0], bsnL: 0.05, ww: 0.45, wwL: 0.035, wwN: 1 },
  night: { prob: [1, 0.3, 0.65, 0.3, 0.8, 0.3, 0.55, 0.35], lo: 69, hi: 84, vel: 0.85, pad: 0.03, padLp: 1300, counter: 0.3, sparkle: 0, bsn: [0, 2], bsnL: 0.065, ww: 0.9, wwL: 0.045, wwN: 2 },
  allLit: { prob: [1, 0.55, 0.85, 0.5, 0.95, 0.55, 0.8, 0.6], lo: 76, hi: 91, vel: 0.9, pad: 0.032, padLp: 1900, counter: 0.25, sparkle: 0.6, bsn: [0, 1, 2, 3], bsnL: 0.06, ww: 1, wwL: 0.045, wwN: 2 },
};
const voiceChord = (pcs, lo, hi) => { const o = []; for (let m = lo; m <= hi; m++) if (pcs.includes(((m % 12) + 12) % 12)) o.push(m); return o; };
const rateFor = (midi, base = 72) => Math.pow(2, (midi - base) / 12);
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ---- offline synthesis -------------------------------------------------------------------------
// grain foley (music-events.md §12): short noise bursts, denser at the start, heavy-tailed levels
function grains(out, n, at, spread, rnd, amp = 1) {
  for (let k = 0; k < n; k++) {
    const t = at + spread * Math.pow(rnd(), 1.7), len = Math.round(SR * (0.0001 + 0.0014 * rnd()));
    const a = amp * (0.35 + 3.25 * Math.pow(rnd(), 4)) / 3.6, o = Math.round(t * SR), dec = len * 0.35 + 1;
    for (let i = 0; i < len && o + i < out.length; i++) out[o + i] += (rnd() * 2 - 1) * a * Math.min(1, i / 3) * Math.exp(-i / dec);
  }
  return out;
}
function resonate(x, freqs, amps, Q) {   // a few short resonances of the object, summed with a little dry signal
  const out = new Float32Array(x.length);
  freqs.forEach((f, k) => { const y = D.biquad(x.slice(), 'bp', f, Q, SR); for (let i = 0; i < y.length; i++) out[i] += y[i] * amps[k]; });
  for (let i = 0; i < x.length; i++) out[i] += x[i] * 0.12;
  return out;
}
const fadeTail = (x, ms = 6) => { const n = Math.min(x.length, Math.round(SR * ms / 1000)); for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n; return x; };

// variants are stratified by index i (0..4) so no two land close together: audibly different, not just new noise
function stepPath(rnd, i = 0) {   // sandy crunch: grain cluster through gravel-ish resonances + a soft paw thump
  const k = 0.8 + 0.42 * (i + 0.6 * rnd()) / 5, dur = D.range(rnd, 0.09, 0.13), out = D.buf(dur + 0.05, SR);
  const g = grains(D.buf(dur + 0.05, SR), Math.round(D.range(rnd, 35, 70)), 0.004 * rnd(), dur * D.range(rnd, 0.6, 1), rnd);
  // a second, later cluster on some variants (heel-toe of the paw)
  if (rnd() < 0.6) grains(g, Math.round(D.range(rnd, 10, 25)), D.range(rnd, 0.03, 0.06), 0.03, rnd, 0.6);
  D.mixAt(out, resonate(g, [900 * k, 1750 * k * D.range(rnd, 0.9, 1.1), 2900 * k], [1, 0.7, 0.35], D.range(rnd, 1.6, 3)), 0, 1, SR);
  const th = D.envelope(D.chirp(0.07, SR, 120 * Math.pow(1.17, (i * 3) % 5), D.range(rnd, 65, 110)), SR, 0.002, D.range(rnd, 0.008, 0.018));
  D.mixAt(out, th, D.range(rnd, 0, 0.012), D.range(rnd, 0.05, 0.11) * (i % 2 ? -1 : 1), SR);
  D.biquad(out, 'lp', 3600, 0.7, SR);
  return fadeTail(D.normalize(out, 0.5));
}
function stepGrass(rnd) {  // soft swish: gated noise bed (crackle, not hiss) + leaf ticks, rounded attack
  const dur = D.range(rnd, 0.13, 0.2), out = D.buf(dur + 0.04, SR), bed = D.buf(dur, SR);
  let lvl = 0;
  for (let i = 0; i < bed.length; i++) { if (i % 18 === 0) lvl = 0.3 + 2.5 * Math.pow(rnd(), 4); bed[i] = (rnd() * 2 - 1) * lvl; }
  D.biquad(bed, 'bp', D.range(rnd, 1800, 3200), D.range(rnd, 0.6, 1.1), SR);
  D.envelope(bed, SR, D.range(rnd, 0.012, 0.03), D.range(rnd, 0.035, 0.06));
  D.mixAt(out, bed, 0, 1, SR);
  const tk = grains(D.buf(dur, SR), Math.round(D.range(rnd, 8, 20)), 0.01, dur * 0.7, rnd, 0.6);
  D.mixAt(out, D.biquad(tk, 'hp', 2500, 0.7, SR), 0, 0.5, SR);
  D.mixAt(out, D.envelope(D.chirp(0.06, SR, 150, 90), SR, 0.004, 0.015), 0, 0.12, SR);
  D.biquad(out, 'lp', 5200, 0.7, SR);
  return fadeTail(D.normalize(out, 0.36));
}
function stepWood(rnd, i = 0) {   // hollow plank knock: modal plank + click + low box body
  const f0 = 165 * Math.pow(1.11, i) * D.range(rnd, 0.98, 1.02), out = D.buf(0.24, SR), r = D.range(rnd, 2.15, 2.5);
  D.mixAt(out, D.modal(0.22, SR, [[f0, D.range(rnd, 0.04, 0.07), 1], [f0 * r, 0.03, 0.55], [f0 * D.range(rnd, 3.7, 4.3), 0.018, 0.3], [f0 * 5.8, 0.01, 0.15]], rnd), 0, 1, SR);
  D.mixAt(out, D.envelope(D.biquad(D.whiteNoise(0.01, SR, rnd), 'bp', D.range(rnd, 1500, 2600), 1.2, SR), SR, 0, 0.0018), 0, 0.6, SR);
  D.mixAt(out, D.envelope(D.chirp(0.12, SR, D.range(rnd, 105, 130), 85), SR, 0.002, 0.035), D.range(rnd, 0, 0.006), 0.5, SR);
  D.biquad(out, 'lp', 4000, 0.7, SR);
  return fadeTail(D.normalize(out, 0.55));
}
// Jelly body (round 2): a soft "boing" whose pitch and level wobble with the body's damped jiggle. JIGGLE_HZ matches
// the cat's squash spring (cat.js spring(4.2, ...)); 3-4 visible jiggles over ~0.8 s. No bubbles or water (not wet).
const JIGGLE_HZ = 6.5;
function jelly(rnd, { f0, f1, glide, dur, depth, tau, amTau, jHz = JIGGLE_HZ }) {
  const out = D.buf(dur, SR); let ph = 0;
  const jp = rnd() * 0.4;   // small phase offset per variant
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, p = Math.min(1, t / glide), base = f0 * Math.pow(f1 / f0, p * (2 - p));
    const jig = Math.sin(2 * Math.PI * jHz * t + jp) * Math.exp(-t / tau);
    const f = base * (1 + depth * jig);
    ph += 2 * Math.PI * f / SR;
    // level follows the jiggle a little (louder as the body swings out), overall soft decay
    const env = (1 - Math.exp(-t / 0.008)) * Math.exp(-t / amTau) * (0.75 + 0.25 * jig);
    out[i] = (Math.sin(ph) + 0.28 * Math.sin(2 * ph + 0.3) + 0.08 * Math.sin(3 * ph)) * env;
  }
  D.biquad(out, 'lp', 1600, 0.7, SR);
  return out;
}
function hopSound(rnd, k) { // take-off: a rising squishy "bwoing", the jiggle carries on as the body stretches
  const out = jelly(rnd, { f0: 210 * k, f1: 360 * k * D.range(rnd, 0.96, 1.04), glide: 0.14, dur: 0.85, depth: D.range(rnd, 0.1, 0.14), tau: 0.32, amTau: 0.22 });
  // soft squish at the onset: a few low grains, dry (no bubble glide)
  const g = grains(D.buf(0.08, SR), 14, 0.002, 0.04, rnd, 0.6);
  D.mixAt(out, D.biquad(g, 'lp', 900, 0.7, SR), 0, 0.5, SR);
  return fadeTail(D.normalize(out, 0.42), 40);
}
function landSound(rnd) {   // touch-down: a lower "blob" with a falling glide and 3-4 damped jiggles
  const out = jelly(rnd, { f0: D.range(rnd, 230, 260), f1: D.range(rnd, 150, 170), glide: 0.08, dur: 0.9, depth: D.range(rnd, 0.12, 0.17), tau: 0.3, amTau: 0.26 });
  D.mixAt(out, D.envelope(D.chirp(0.12, SR, 150, 70), SR, 0.003, 0.035), 0, 0.35, SR);   // soft weight
  const g = grains(D.buf(0.1, SR), 18, 0.002, 0.05, rnd, 0.6);
  D.mixAt(out, D.biquad(g, 'lp', 800, 0.7, SR), 0, 0.5, SR);
  return fadeTail(D.normalize(out, 0.5), 40);
}
function whumpSound(rnd) { // paper lantern catching: a soft rising "fwoomp" of air + papery grains
  const out = D.buf(0.42, SR);
  const n = D.biquad(D.whiteNoise(0.4, SR, rnd), 'lp', (p) => 350 + 1500 * Math.sin(Math.PI * Math.min(1, p * 1.6)), 0.9, SR);
  D.mixAt(out, D.envelope(n, SR, 0.03, 0.1), 0, 1, SR);
  D.mixAt(out, D.envelope(D.chirp(0.3, SR, D.range(rnd, 85, 100), D.range(rnd, 150, 175)), SR, 0.03, 0.08), 0, 0.45, SR);
  const g = grains(D.buf(0.2, SR), 30, 0.005, 0.08, rnd, 0.7);
  D.mixAt(out, resonate(g, [1080, 2200, 3900], [1, 0.6, 0.25], 2.2), 0.01, 0.35, SR);
  D.biquad(out, 'lp', 3000, 0.7, SR);
  return fadeTail(D.normalize(out, 0.5), 20);
}
function toneBox(rnd) {    // music box / celesta tine at C5: strong fundamental, quick inharmonic shimmer, tiny tick
  const f = hz(72), out = D.modal(2.4, SR, [[f, 1.15, 1], [2 * f, 0.45, 0.2], [4.95 * f, 0.11, 0.1], [8.1 * f, 0.045, 0.05], [f * 1.003, 1.0, 0.25]], null);
  D.mixAt(out, D.envelope(D.biquad(D.whiteNoise(0.004, SR, rnd), 'hp', 4000, 0.7, SR), SR, 0, 0.0008), 0, 0.12, SR);
  return fadeTail(D.normalize(out, 0.8), 40);
}
function toneBell(rnd) {   // warmer celesta bell at C5 for chimes, counter-line and the resolve chord
  const f = hz(72), out = D.modal(3.2, SR, [[f, 1.7, 1], [2 * f, 0.7, 0.28], [3 * f, 0.32, 0.08], [4.2 * f, 0.14, 0.04], [f * 0.998, 1.5, 0.3]], null);
  const a = Math.round(SR * 0.003); for (let i = 0; i < a; i++) out[i] *= i / a;
  return fadeTail(D.normalize(out, 0.8), 40);
}
function owlSound(rnd, k) { // distant "hoo ... hoo-hoo", lowpassed and soft
  const out = D.buf(2.0, SR), calls = [[0, 0.38], [0.62, 0.17], [0.86, 0.42]];
  for (const [at, len] of calls) {
    const x = D.buf(len, SR); let ph = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR, p = t / len, f = 365 * k * (1.03 - 0.08 * p);
      ph += 2 * Math.PI * f / SR;
      x[i] = (Math.sin(ph) + 0.15 * Math.sin(2 * ph)) * Math.sin(Math.PI * Math.min(1, p)) ** 1.5;
    }
    D.mixAt(out, x, at, 1, SR);
    D.mixAt(out, D.envelope(D.biquad(D.whiteNoise(len, SR, rnd), 'lp', 700, 0.7, SR), SR, 0.05, len * 0.4), at, 0.08, SR);
  }
  D.biquad(out, 'lp', 1100, 0.7, SR);
  return fadeTail(D.normalize(out, 0.5), 30);
}
// ambience loops: flat level, seamless (synthesis.md §8); intensity lives in the live graph, not in the loop
function windLoop(rnd, sec, centre, spread, Q) {
  const ch = [0, 1].map(() => {
    const x = D.brownNoise(sec + 1, SR, rnd), ph = rnd() * 6.28, c = Math.round(3 + rnd() * 2);
    D.biquad(x, 'bp', (p) => centre + spread * Math.sin(ph + p * 6.283 * c) + spread * 0.4 * Math.sin(p * 6.283 * (c * 2 + 1)), Q, SR);
    return D.loopCrossfade(x, SR, 1);
  });
  let m = 0; for (const c of ch) for (const v of c) m = Math.max(m, Math.abs(v));
  for (const c of ch) for (let i = 0; i < c.length; i++) c[i] *= 0.6 / (m || 1);
  return ch;
}
function cricketLoop(rnd, sec) {  // several crickets with periods that divide the loop exactly, written modulo the length
  const n = Math.round(sec * SR), L = new Float32Array(n), R = new Float32Array(n);
  const voices = 26;
  for (let v = 0; v < voices; v++) {
    const near = v < 4, fc = D.range(rnd, 4000, 4900) * (near ? 1 : 0.88), pr = D.range(rnd, 26, 36), pulses = 2 + Math.floor(rnd() * 3);
    const per = sec / Math.max(1, Math.round(sec / D.range(rnd, near ? 0.6 : 0.35, near ? 1.1 : 0.6)));
    const amp = near ? D.range(rnd, 0.28, 0.42) : D.range(rnd, 0.2, 0.3), pan = D.range(rnd, -0.8, 0.8), off = per * ((v * 0.618034 + 0.1 * rnd()) % 1);   // golden-ratio offsets: chirps never pile up in one window
    const gl = amp * Math.sqrt(0.5 * (1 - pan)), gr = amp * Math.sqrt(0.5 * (1 + pan)), plen = Math.round(SR * 0.014), w = 2 * Math.PI * fc / SR;
    for (let t0 = off; t0 < sec + off; t0 += per) {
      for (let p = 0; p < pulses; p++) {
        const o = Math.round((t0 + p / pr) * SR), a = 1 - 0.15 * p;
        for (let i = 0; i < plen; i++) { const s = Math.sin(w * i) * Math.sin(Math.PI * i / plen) * a, j = (o + i) % n; L[j] += s * gl; R[j] += s * gr; }
      }
    }
  }
  // filter two periods and keep the second: the filter is in steady state, so the loop is seamless by construction
  const per2 = (c) => { const x2 = new Float32Array(2 * n); x2.set(c, 0); x2.set(c, n); D.biquad(x2, 'lp', 6500, 0.7, SR); return x2.slice(n); };
  L.set(per2(L)); R.set(per2(R));
  // slow circular levelling: divide by a smoothed 0.5 s RMS (computed around the loop, so the seam stays exact);
  // chance pile-ups of chirps no longer make one window 3-4 dB hotter than the rest (synthesis.md §8 flat loops)
  const hopN = Math.round(SR * 0.05), nb = Math.ceil(n / hopN), half = Math.round(SR * 0.25), env = new Float32Array(nb);
  for (let b = 0; b < nb; b++) { let e = 0; const c0 = b * hopN; for (let i = c0 - half; i < c0 + half; i += 4) { const j = ((i % n) + n) % n; e += L[j] * L[j] + R[j] * R[j]; } env[b] = Math.sqrt(e / (half / 2)); }
  const sorted = Array.from(env).sort((x, y) => x - y), med = sorted[nb >> 1] || 1e-9;
  for (let i = 0; i < n; i++) {
    const fb = i / hopN, b0 = Math.floor(fb) % nb, b1 = (b0 + 1) % nb, e = env[b0] + (env[b1] - env[b0]) * (fb - Math.floor(fb));
    const g = Math.pow(med / Math.max(e, med * 0.2), 0.8); L[i] *= g; R[i] *= g;
  }
  let m = 0; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  for (const c of [L, R]) for (let i = 0; i < n; i++) c[i] *= 0.5 / (m || 1);
  return [L, R];
}
function makeBuffer(chs) {
  const arr = Array.isArray(chs) ? chs : [chs];
  const b = new AudioBuffer({ length: arr[0].length, numberOfChannels: arr.length, sampleRate: SR });
  arr.forEach((c, i) => b.copyToChannel(c, i));
  return b;
}

// ---- module --------------------------------------------------------------------------------------
export function create(ctx) {
  const P = ctx.params;
  const disabled = P.get('audio') === '0' || typeof AudioBuffer === 'undefined' || !(window.AudioContext || window.webkitAudioContext);
  const testMode = P.get('audiotest') === '1';
  let nanCount = 0;
  const fin = (x, d = 0) => { if (Number.isFinite(x)) return x; nanCount++; return d; };
  const clamp = (x, a, b, d = a) => D.clamp(fin(x, d), a, b);
  const offs = [];
  const on = (name, fn) => { const off = ctx.events.on(name, fn); offs.push(off); };

  if (disabled) {
    return { check: () => ({ invariants: [{ name: 'audioNoNaN', ok: true, value: 0 }, { name: 'voicesMax', ok: true, value: 0 }], info: { state: 'off', voices: 0, muted: true, disabled: true } }) };
  }

  // --- synthesise everything once (load time, before the frame loop; seeded so every visit sounds the same)
  const rng = D.mulberry32(D.fnv1a(String(ctx.seed) + ':audio'));
  const t0 = performance.now();
  const B = {
    path: [0, 1, 2, 3, 4].map((i) => makeBuffer(stepPath(rng, i))),
    grass: [0, 1, 2, 3, 4].map(() => makeBuffer(stepGrass(rng))),
    wood: [0, 1, 2, 3, 4].map((i) => makeBuffer(stepWood(rng, i))),
    hop: [0.94, 1, 1.07].map((k) => makeBuffer(hopSound(rng, k))),
    land: [0, 1, 2].map(() => makeBuffer(landSound(rng))),
    whump: [0, 1, 2].map(() => makeBuffer(whumpSound(rng))),
    box: makeBuffer(toneBox(rng)), bell: makeBuffer(toneBell(rng)),
    owl: [0.95, 1.05].map((k) => makeBuffer(owlSound(rng, k))),
    windA: null, windB: null, crickets: null,
  };
  const synthMsBoot = performance.now() - t0;
  // the long buffers are made in slices after load (synthesis.md §7), each well under a frame of the idle page
  const deferred = [
    () => { B.windA = makeBuffer(windLoop(rng, 11, 420, 160, 0.8)); },
    () => { B.windB = makeBuffer(windLoop(rng, 7.37, 1100, 300, 2.5)); },
    () => { B.crickets = makeBuffer(cricketLoop(D.mulberry32(D.fnv1a(String(ctx.seed) + ':crickets')), 6)); },
  ];
  let synthMsDeferred = 0;
  const runDeferred = () => {
    const job = deferred.shift(); if (!job) { onDeferredDone(); return; }
    const a = performance.now(); try { job(); } catch (e) { ctx.logError('audio synth', e); }
    synthMsDeferred += performance.now() - a; setTimeout(runDeferred, 12);
  };
  setTimeout(runDeferred, 30);

  // --- live graph, made on the first start (a user gesture)
  let ac = null, bus = null, started = false, muted = false, musicOn = true, disposed = false, timer = 0;
  const pools = { sfx: [], chime: [], music: [] }, peak = { sfx: 0, chime: 0, music: 0 };
  let govSfx = null, govChime = null; const govMap = new Map();

  function ensureContext() {
    if (ac) return ac;
    const AC = window.AudioContext || window.webkitAudioContext;
    ac = new AC({ latencyHint: 'interactive' });
    const g = (v) => { const n = ac.createGain(); n.gain.value = v; return n; };
    bus = { sfx: g(0.9), chime: g(0.45), amb: g(0.55), music: g(0.5), duck: g(1), master: g(1), mute: g(1), reverbIn: g(1), reverbOut: g(0.32) };
    bus.comp = ac.createDynamicsCompressor();   // gentle (synthesis.md §5): paws and clicks keep their onsets
    bus.comp.threshold.value = -12; bus.comp.knee.value = 10; bus.comp.ratio.value = 2.5; bus.comp.attack.value = 0.015; bus.comp.release.value = 0.25;
    bus.pre = g(0.25); bus.clip = ac.createWaveShaper();   // tanh ceiling: output never exceeds CEIL (-1 dBFS)
    const N = 4096, curve = new Float32Array(N); for (let i = 0; i < N; i++) { const u = (i / (N - 1)) * 2 - 1; curve[i] = CEIL * Math.tanh((4 * u) / CEIL); }
    bus.clip.curve = curve; bus.clip.oversample = '4x';
    bus.padLp = ac.createBiquadFilter(); bus.padLp.type = 'lowpass'; bus.padLp.frequency.value = 900; bus.padLp.Q.value = 0.5;
    bus.pad = g(1); bus.pad.connect(bus.padLp); bus.padLp.connect(bus.music);
    bus.music.connect(bus.duck); bus.duck.connect(bus.master);
    for (const k of ['sfx', 'chime', 'amb']) bus[k].connect(bus.master);
    bus.reverb = ac.createConvolver(); bus.reverbIn.connect(bus.reverb); bus.reverb.connect(bus.reverbOut); bus.reverbOut.connect(bus.master);
    {   // generated IR at the context's own rate: a ConvolverNode refuses a buffer at another rate
      const sr = ac.sampleRate, ir = new AudioBuffer({ length: Math.round(2.4 * sr), numberOfChannels: 2, sampleRate: sr }), r2 = D.mulberry32(D.fnv1a('ir'));
      for (let c = 0; c < 2; c++) ir.copyToChannel(D.impulseResponse(2.4, sr, r2, 1.8, 2.5), c);
      bus.reverb.buffer = ir;
    }
    bus.master.connect(bus.mute); bus.mute.connect(bus.comp); bus.comp.connect(bus.pre); bus.pre.connect(bus.clip); bus.clip.connect(ac.destination);
    bus.music.connect(bus.reverbIn); bus.chime.connect(bus.reverbIn);
    bus.reverbSendSfx = g(0.12); bus.sfx.connect(bus.reverbSendSfx); bus.reverbSendSfx.connect(bus.reverbIn);
    // warm pad / bass waveform: harmonics 1..6 falling off, so low notes still read on laptop speakers
    const re = new Float32Array([0, 0, 0, 0, 0, 0, 0]), im = new Float32Array([0, 1, 0.45, 0.22, 0.12, 0.06, 0.03]);
    bus.warm = ac.createPeriodicWave(re, im);
    // bassoon-ish reed (strong 2nd-4th harmonics, nasal) and clarinet-ish woodwind (odd harmonics), each softened by a lowpass
    bus.reed = ac.createPeriodicWave(new Float32Array(9), new Float32Array([0, 0.55, 1, 0.8, 0.5, 0.3, 0.16, 0.08, 0.04]));
    bus.clar = ac.createPeriodicWave(new Float32Array(8), new Float32Array([0, 1, 0.05, 0.35, 0.03, 0.15, 0.02, 0.06]));
    bus.reedLp = ac.createBiquadFilter(); bus.reedLp.type = 'lowpass'; bus.reedLp.frequency.value = 1100; bus.reedLp.Q.value = 0.6; bus.reedLp.connect(bus.music);
    bus.clarLp = ac.createBiquadFilter(); bus.clarLp.type = 'lowpass'; bus.clarLp.frequency.value = 2400; bus.clarLp.Q.value = 0.5; bus.clarLp.connect(bus.music);
    govSfx = new SfxGovernor({ now: () => ac.currentTime, rng, maxVoices: CAPS.sfx, rate: 20, burst: 8, minSpacing: 0.03 });
    govChime = new SfxGovernor({ now: () => ac.currentTime, rng, maxVoices: CAPS.chime, rate: 16, burst: 6, minSpacing: 0.035, pitchJitter: 0 });
    return ac;
  }

  // one-shot voices, capped per pool; when full, the quietest voice is stolen with a 15 ms fade
  function live(pool) { const now = ac.currentTime; const arr = pools[pool]; for (let i = arr.length - 1; i >= 0; i--) if (arr[i].end <= now) arr.splice(i, 1); return arr; }
  function stopVoice(v, at) { try { const t = Math.max(at, ac.currentTime); v.g.gain.cancelScheduledValues(t); v.g.gain.setValueAtTime(v.g.gain.value, t); v.g.gain.linearRampToValueAtTime(0, t + 0.015); v.src.stop(t + 0.02); v.end = Math.min(v.end, t + 0.02); } catch { /* already stopped */ } }
  function play(buf, { pool = 'sfx', dest, when, gain = 1, rate = 1, pan = 0, dur, govId } = {}) {
    if (!ac || !buf) return null;
    const now = ac.currentTime, t = Math.max(now, when == null ? now : fin(when, now));
    const arr = live(pool);
    // count only voices that overlap this start
    if (arr.filter((v) => v.end > t && v.start <= t + 0.001).length >= CAPS[pool]) {
      let q = 0; for (let i = 1; i < arr.length; i++) if (arr[i].gain < arr[q].gain) q = i;
      stopVoice(arr[q], t); arr.splice(q, 1);
    }
    const src = ac.createBufferSource(); src.buffer = buf; src.playbackRate.value = clamp(rate, 0.125, 4, 1);
    const gn = ac.createGain(); const gv = clamp(gain, 0, 2, 0); gn.gain.value = gv;
    src.connect(gn);
    let out = gn;
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1, 0); gn.connect(p); out = p; }
    out.connect(dest || bus[pool === 'music' ? 'music' : pool]);
    src.start(t);
    const len = dur == null ? buf.duration / src.playbackRate.value : clamp(dur, 0.02, 30, 0.5);
    if (dur) { gn.gain.setValueAtTime(gv, t + Math.max(0.01, len - 0.06)); gn.gain.linearRampToValueAtTime(0, t + len); src.stop(t + len + 0.01); }
    const v = { src, g: gn, gain: gv, start: t, end: t + len, govId };
    arr.push(v);
    const n = arr.filter((x) => x.end > t && x.start <= t + 0.001).length; peak[pool] = Math.max(peak[pool], n);
    src.onended = () => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); if (govId != null) govMap.delete(govId); try { out.disconnect(); } catch { /* ok */ } };
    if (govId != null) govMap.set(govId, v);
    return v;
  }
  function governed(gov, pool, req, buf, opts = {}) {
    const d = gov.request(req); if (!d) return null;
    if (d.steal != null && govMap.has(d.steal)) { stopVoice(govMap.get(d.steal), ac.currentTime); govMap.delete(d.steal); }
    return play(buf, { ...opts, pool, gain: d.gain, rate: (opts.rate || 1) * d.pitch, when: ac.currentTime + d.delay, govId: d.id });
  }
  // shuffle bag: every variant once before any repeats, never the same twice in a row (also across refills)
  const bags = new Map();
  function pickBag(name, n) {
    let b = bags.get(name);
    if (!b || !b.list.length) {
      const last = b ? b.last : -1, list = [...Array(n).keys()];
      for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      if (list[list.length - 1] === last && n > 1) [list[0], list[list.length - 1]] = [list[list.length - 1], list[0]];
      b = { list, last }; bags.set(name, b);
    }
    b.last = b.list.pop(); return b.last;
  }

  // --- music clock ------------------------------------------------------------------------------
  let nextT = 0, stepIdx = 0, barIdx = -1, barState = 'dusk', barChord = CH.F, barNotes = [], prevNote = 77, prevWw = 72;
  let wantState = 'dusk', pendingResolve = false, allLit = false, celebrateUntil = 0;
  const chordLog = [];   // { t, chord } so a chime can use the chord sounding right now
  function chordAt(t) { let c = chordLog.length ? chordLog[0].chord : CH.F; for (const e of chordLog) if (e.t <= t) c = e.chord; return c; }
  function stateNow() {
    if (allLit || ctx.state.allLit) return 'allLit';
    const n = fin(ctx.time.night, 0);
    if (wantState === 'night') return n < 0.45 ? 'dusk' : 'night';   // hysteresis while the slider is scrubbed
    return n > 0.55 ? 'night' : 'dusk';
  }
  function planBar(t) {
    barIdx++; barState = wantState = stateNow();
    const st = STYLE[barState], ph = barIdx % 8;
    let key = PROG[barState][ph];
    if (pendingResolve) { key = 'Ftri'; pendingResolve = false; resolveChord(t); barIdx = 0; }
    barChord = CH[key];
    chordLog.push({ t, chord: barChord }); while (chordLog.length > 6) chordLog.shift();
    const r = D.mulberry32(D.fnv1a(`${barState}:${barIdx % 16}`)), tones = voiceChord(barChord.pcs, st.lo, st.hi), breath = ph === 7;
    barNotes = [];
    let idx = tones.findIndex((m) => m >= prevNote); if (idx < 0) idx = tones.length - 1;
    for (let s = 0; s < STEPS_PER_BAR; s++) {
      const p = breath ? (s === 0 || s === 4 ? 1 : 0) : st.prob[s] * (barIdx % 3 === 2 && s % 2 ? 0.6 : 1);
      if (r() >= p) { barNotes.push(null); continue; }
      const mv = r(); idx += mv < 0.35 ? 1 : mv < 0.6 ? -1 : mv < 0.75 ? 2 : mv < 0.9 ? -2 : 0;
      if (idx < 0) idx = 1; else if (idx >= tones.length) idx = tones.length - 2;   // bounce off the range ends
      idx = Math.max(0, Math.min(tones.length - 1, idx));
      barNotes.push({ m: tones[idx], v: st.vel * (s === 0 ? 1 : s === 4 ? 0.85 : 0.65) * (0.9 + 0.2 * r()) });
      prevNote = tones[idx];
    }
    if (!musicOn) return;
    // pad: two detuned warm oscillators per chord tone, swelling in over the bar, overlapping the next one
    const padT = voiceChord(barChord.pcs, 53, 67).slice(0, 4);
    bus.padLp.frequency.setTargetAtTime(st.padLp, t, 0.6);
    for (const m of padT) for (const det of [-6, 6]) {
      const o = ac.createOscillator(), gn = ac.createGain(); o.setPeriodicWave(bus.warm); o.frequency.value = hz(m); o.detune.value = det;
      gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(st.pad, t + 1.0); gn.gain.setValueAtTime(st.pad, t + BAR); gn.gain.setTargetAtTime(0, t + BAR, 0.45);
      o.connect(gn); gn.connect(bus.pad); o.start(t); o.stop(t + BAR + 2.8); o.onended = () => gn.disconnect();
    }
    // bassoon: short warm notes on the bar's beats, root on 1, fifth on 3, chord tones between (old children's-film bass)
    const bassT = voiceChord(barChord.pcs, 40, 52), root = 40 + ((barChord.root - 4 + 12) % 12);
    for (const bt of st.bsn) {
      const tt = t + bt * BEAT, m = bt === 0 ? root : bt === 2 ? (bassT.includes(root + 7) ? root + 7 : root) : bassT[Math.floor(r() * bassT.length)];
      const o = ac.createOscillator(), gn = ac.createGain(); o.setPeriodicWave(bus.reed); o.frequency.value = hz(m);
      const lv = st.bsnL * (bt === 0 ? 1 : 0.75), len = BEAT * 0.55;
      gn.gain.setValueAtTime(0, tt); gn.gain.linearRampToValueAtTime(lv, tt + 0.03); gn.gain.setTargetAtTime(lv * 0.7, tt + 0.03, 0.15);
      gn.gain.setTargetAtTime(0, tt + len, 0.06);
      o.connect(gn); gn.connect(bus.reedLp); o.start(tt); o.stop(tt + len + 0.5); o.onended = () => gn.disconnect();
    }
    // woodwind: one or two long legato notes per bar, stepwise on chord tones, gentle delayed vibrato
    if (r() < st.ww) {
      const wt = voiceChord(barChord.pcs, 65, barState === 'allLit' ? 81 : 77), nN = st.wwN, len = BAR / nN;
      for (let k = 0; k < nN; k++) {
        let j = wt.findIndex((m) => m >= prevWw); if (j < 0) j = wt.length - 1;
        j = Math.max(0, Math.min(wt.length - 1, j + (r() < 0.5 ? 0 : r() < 0.5 ? 1 : -1)));
        const m = wt[j]; prevWw = m;
        const tt = t + k * len + (nN === 1 ? BAR / 2 : 0), dd = nN === 1 ? BAR / 2 : len;
        const o = ac.createOscillator(), gn = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
        o.setPeriodicWave(bus.clar); o.frequency.value = hz(m); lfo.frequency.value = 5.2; lg.gain.setValueAtTime(0, tt); lg.gain.linearRampToValueAtTime(9, tt + 0.6);
        lfo.connect(lg); lg.connect(o.detune);
        gn.gain.setValueAtTime(0, tt); gn.gain.linearRampToValueAtTime(st.wwL, tt + 0.09); gn.gain.setValueAtTime(st.wwL, tt + dd - 0.05); gn.gain.setTargetAtTime(0, tt + dd - 0.05, 0.12);
        o.connect(gn); gn.connect(bus.clarLp); o.start(tt); lfo.start(tt); o.stop(tt + dd + 0.7); lfo.stop(tt + dd + 0.7);
        o.onended = () => { gn.disconnect(); lg.disconnect(); };
      }
    }
  }
  function scheduleStep(t) {
    const s = stepIdx % STEPS_PER_BAR;
    if (s === 0) planBar(t);
    stepIdx++;
    if (!musicOn) return;
    const st = STYLE[barState], n = barNotes[s], hum = (rng() - 0.5) * 0.02;
    if (n) play(B.box, { pool: 'music', when: t + hum, gain: 0.32 * n.v, rate: rateFor(n.m) });
    if (st.counter && (s === 0 || s === 3 || s === 6) && rng() < st.counter) {   // low counter-line on the warm bell
      const low = voiceChord(barChord.pcs, 60, 69); const m = low[Math.floor(rng() * low.length)];
      if (m) play(B.bell, { pool: 'music', when: t + hum, gain: 0.16, rate: rateFor(m), dur: 2.2 });
    }
    if (st.sparkle && s >= 4 && barIdx % 2 === 1 && rng() < st.sparkle) {          // sixteenth sparkle when all is lit
      const hi = voiceChord(barChord.pcs, 84, 96), m = hi[Math.floor(rng() * hi.length)];
      if (m) play(B.box, { pool: 'music', when: t + STEP / 2, gain: 0.1, rate: rateFor(m), dur: 0.9 });
    }
  }
  function resolveChord(t) {   // the celebration lands on the tonic at the bar line: bell chord + low swell
    for (const [i, m] of [77, 81, 84, 89].entries()) play(B.bell, { pool: 'music', when: t + i * 0.012, gain: 0.26, rate: rateFor(m), dur: 3.2 });
    for (const m of [41, 48, 53]) {
      const o = ac.createOscillator(), gn = ac.createGain(); o.setPeriodicWave(bus.warm); o.frequency.value = hz(m);
      gn.gain.setValueAtTime(0, t); gn.gain.linearRampToValueAtTime(0.05, t + 0.4); gn.gain.setTargetAtTime(0, t + 1.6, 0.6);
      o.connect(gn); gn.connect(bus.music); o.start(t); o.stop(t + 5); o.onended = () => gn.disconnect();
    }
  }

  // --- ambience -----------------------------------------------------------------------------------
  let amb = null, nextGust = 0, nextOwl = 0, ambLevels = { wind: -1, crickets: -1 };
  function startAmbience() {
    if (amb || !B.windA || !B.windB || !B.crickets) return;
    const loop = (buf, gain) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const g = ac.createGain(); g.gain.value = gain; s.connect(g); s.start(ac.currentTime + 0.05); return { s, g }; };
    const a = loop(B.windA, 1), b = loop(B.windB, 0.35), c = loop(B.crickets, 1);
    const gust = ac.createGain(); gust.gain.value = 0.4;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.6;
    const wind = ac.createGain(); wind.gain.value = 0; const crick = ac.createGain(); crick.gain.value = 0;
    a.g.connect(lp); b.g.connect(lp); lp.connect(gust); gust.connect(wind); wind.connect(bus.amb);
    c.g.connect(crick); crick.connect(bus.amb);
    amb = { a, b, c, gust, lp, wind, crick };
    nextGust = ac.currentTime + 1; nextOwl = ac.currentTime + 12;
  }
  function updateAmbience(now) {
    if (!amb) { startAmbience(); if (!amb) return; }
    const n = D.clamp(fin(ctx.time.night, 0), 0, 1);
    // equal-power crossfade by the continuous night value (music-events.md §13); a little wind stays at night
    const w = 0.35 + 0.65 * Math.cos(n * Math.PI / 2), c = Math.sin(n * Math.PI / 2) * 0.55;
    if (Math.abs(w - ambLevels.wind) > 0.01) { amb.wind.gain.setTargetAtTime(fin(w, 0.5), now, 0.8); ambLevels.wind = w; }
    if (Math.abs(c - ambLevels.crickets) > 0.01) { amb.crick.gain.setTargetAtTime(fin(c, 0), now, 0.8); ambLevels.crickets = c; }
    if (now >= nextGust) {   // gust envelope: rise, hold, fall back to the calm base; the filter opens with it
      const rise = D.range(rng, 1.4, 3), hold = D.range(rng, 0.4, 1.5), fall = D.range(rng, 3, 5.5), pk = D.range(rng, 0.7, 1), base = D.range(rng, 0.32, 0.45);
      const g = amb.gust.gain, f = amb.lp.frequency;
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now); g.linearRampToValueAtTime(fin(pk, 0.8), now + rise);
      g.setValueAtTime(fin(pk, 0.8), now + rise + hold); g.linearRampToValueAtTime(fin(base, 0.4), now + rise + hold + fall);
      f.cancelScheduledValues(now); f.setValueAtTime(f.value, now); f.linearRampToValueAtTime(D.clamp(fin(700 + 1500 * pk, 1500), 200, 6000), now + rise);
      f.setValueAtTime(D.clamp(fin(700 + 1500 * pk, 1500), 200, 6000), now + rise + hold); f.linearRampToValueAtTime(800, now + rise + hold + fall);
      nextGust = now + rise + hold + fall + D.range(rng, 0.5, 4);
    }
    if (now >= nextOwl) {
      if (n > 0.6 && rng() < 0.7) play(B.owl[pickBag('owl', 2)], { pool: 'sfx', dest: bus.amb, gain: 0.35 * n, pan: D.range(rng, -0.7, 0.7) });
      nextOwl = now + D.range(rng, 18, 40);
    }
  }

  // --- the clock timer (music and ambience), 50 ms, scheduled ahead on ctx.currentTime ------------
  function tick() {
    if (!ac || disposed || ac.state !== 'running') return;
    ticks++;
    try {
      const now = ac.currentTime;
      if (nextT < now) {   // starved timer or after a suspension: skip the missed steps but stay on the grid
        const miss = Math.ceil((now + 0.02 - nextT) / STEP); nextT += miss * STEP; stepIdx += miss;
        if (stepIdx % STEPS_PER_BAR !== 0 && barNotes.length === 0) barNotes = new Array(STEPS_PER_BAR).fill(null);
      }
      const ahead = Math.max(LOOKAHEAD, Math.min(1.5, 2.5 * lastDt));   // slow frames: schedule further ahead
      while (nextT < now + ahead) { scheduleStep(nextT); nextT += STEP; }
      if (bedsOn) updateAmbience(now);
    } catch (e) { ctx.logError('audio tick', e); }
  }
  let bedsOn = !testMode, ticks = 0, lastDt = 0, lastUpd = 0;
  function startBeds() {
    if (!ac) return; bedsOn = true;
    nextT = ac.currentTime + 0.1; stepIdx = 0; barIdx = -1;
    bus.music.gain.setTargetAtTime(musicOn ? 0.5 : 0, ac.currentTime, 0.3);
    if (!timer) timer = setInterval(tick, 50);
  }

  function start() {
    if (disposed) return;
    ensureContext();
    if (ac.state !== 'running') ac.resume().catch(() => {});
    if (started) return;
    started = true;
    if (bedsOn) startBeds();
    else if (!timer) { musicOn = false; timer = setInterval(tick, 50); }
  }
  // browsers may refuse to start audio from ?autostart (no gesture): retry on the first real gesture
  const gesture = () => { if (ac && ac.state !== 'running' && !document.hidden) ac.resume().catch(() => {}); };
  window.addEventListener('pointerdown', gesture); window.addEventListener('keydown', gesture);

  // --- event handlers -------------------------------------------------------------------------------
  const ready = () => ac && started && ac.state === 'running';
  function onStep(e = {}) {
    if (!ready()) return;
    const surf = e.surface === 'wood' || e.surface === 'grass' ? e.surface : 'path';
    const sp = D.clamp(fin(e.speed, 1.5), 0, 8), lvl = 0.55 + 0.45 * Math.min(1, sp / 2.5);   // walk ~1.5 m/s ≈ 0.82
    const gain = { path: 0.8, grass: 0.75, wood: 0.75 }[surf] * lvl;
    const pan = e.foot === 'L' || e.foot === 0 || e.foot === 'left' ? -0.1 : 0.1;
    governed(govSfx, 'sfx', { name: 'step', gain, dur: 0.2, gesture: `step:${e.foot}` }, B[surf][pickBag(surf, 5)], { pan });
  }
  let hopVoice = null;
  function onHop() { if (ready()) hopVoice = governed(govSfx, 'sfx', { name: 'hop', gain: 0.5, dur: 0.85, priority: 1 }, B.hop[pickBag('hop', 3)]); }
  function onLand(e = {}) {
    if (!ready()) return;
    const k = D.clamp(fin(e.impact, 2) / 3.5, 0, 1);   // impact = downward speed in m/s (game.js); a full hop ≈ 3.4
    // the take-off jiggle hands over to the landing jiggle: fade the hop's tail instead of stacking two wobbles
    if (hopVoice && hopVoice.end > ac.currentTime) { stopVoice(hopVoice, ac.currentTime); hopVoice = null; }
    governed(govSfx, 'sfx', { name: 'land', gain: 0.2 + 0.4 * k, dur: 0.9, priority: 1 }, B.land[pickBag('land', 3)], { rate: 1.04 - 0.08 * k });
  }
  let lastChime = -1;
  function onLantern() {
    if (!ready()) return;
    const now = ac.currentTime;
    governed(govSfx, 'sfx', { name: 'whump', gain: 0.55, dur: 0.42, priority: 1 }, B.whump[pickBag('whump', 3)]);
    if (now - lastChime < 0.25) return;   // at most one chime per 0.25 s (music-events.md §13)
    lastChime = now;
    const tones = voiceChord(chordAt(now).pcs, 79, 91);
    const st = Math.floor(rng() * Math.max(1, tones.length - 2));
    // the governor decides whether the chime plays (one gesture); its three notes follow 70 ms apart
    const d = govChime.request({ name: 'chime', gain: 0.5, dur: 2.5, priority: 1 }); if (!d) return;
    for (let i = 0; i < 3 && st + i < tones.length; i++) {
      play(B.bell, { pool: 'chime', when: now + d.delay + 0.07 * i, gain: d.gain * [1, 0.84, 0.72][i], rate: rateFor(tones[st + i]), dur: 2.5 });
    }
  }
  let combo = 0, lastFish = -10;
  function onFish() {
    if (!ready()) return;
    const now = ac.currentTime;
    combo = now - lastFish < 1.4 ? combo + 1 : 0; lastFish = now;
    const tones = voiceChord(chordAt(now).pcs, 81, 100);
    const i = Math.min(combo + (combo ? 0 : Math.floor(rng() * 2)), tones.length - 2);
    // a rising pair from the current chord, climbing with the combo; fast combos get quieter, not louder
    const g = 0.42 / (1 + 0.04 * Math.min(combo, 12));
    const v = governed(govChime, 'chime', { name: 'fish', gain: g, dur: 0.5 }, B.box, { rate: rateFor(tones[i]), dur: 0.5 });
    if (v) play(B.box, { pool: 'chime', when: v.start + 0.055, gain: v.gain * 0.8, rate: rateFor(tones[i + 1]), dur: 0.6 });
  }
  function onAllLit() {
    if (!ready()) return;
    const now = ac.currentTime;
    if (now < celebrateUntil) return;
    celebrateUntil = now + 5; allLit = true; pendingResolve = true;
    // duck the music under the flourish: amount, hold, release by automation (music-events.md §13)
    const d = bus.duck.gain; d.cancelScheduledValues(now); d.setValueAtTime(d.value, now);
    d.linearRampToValueAtTime(0.55, now + 0.06); d.setValueAtTime(0.55, now + 1.8); d.setTargetAtTime(1, now + 1.8, 0.5);
    [77, 81, 84, 89, 93, 96, 101].forEach((m, k) => play(B.box, { pool: 'music', dest: bus.chime, when: now + 0.02 + k * 0.075, gain: 0.34 - 0.015 * k, rate: rateFor(m), dur: 1.6 }));
    // shimmer: soft high noise swell
    const sh = ac.createBufferSource(); sh.buffer = makeBuffer(D.biquad(D.whiteNoise(1.6, SR, rng), 'bp', 7000, 0.8, SR));
    const sg = ac.createGain(); sg.gain.setValueAtTime(0, now); sg.gain.linearRampToValueAtTime(0.05, now + 0.5); sg.gain.linearRampToValueAtTime(0, now + 1.6);
    sh.connect(sg); sg.connect(bus.chime); sh.start(now); sh.onended = () => sg.disconnect();
    if (!bedsOn) planResolveNow(now + 0.6);
  }
  function planResolveNow(t) { pendingResolve = false; resolveChord(t); }
  function setMuted(m) {
    muted = m; if (!ac) return;
    bus.mute.gain.setTargetAtTime(muted ? 0 : 1, ac.currentTime, 0.05);
  }

  on('game:start', start);
  on('cat:step', onStep); on('cat:hop', onHop); on('cat:land', onLand);
  on('lantern:lit', onLantern); on('fish:picked', onFish); on('all:lit', onAllLit);
  on('audio:toggle', (e) => setMuted(e && typeof e.on === 'boolean' ? !e.on : !muted));
  on('audio:music', (e) => { musicOn = e && typeof e.on === 'boolean' ? e.on : !musicOn; if (ac) bus.music.gain.setTargetAtTime(musicOn ? 0.5 : 0, ac.currentTime, 0.2); });
  on('visibility', (e) => {
    if (!ac) return;
    if (e && e.hidden) ac.suspend().catch(() => {});
    else if (started) ac.resume().then(() => { nextT = Math.max(nextT, ac.currentTime + 0.05); }).catch(() => {});
  });
  function onDeferredDone() { /* ambience starts on the next clock tick once its loops exist */ }

  // --- measurement helpers ----------------------------------------------------------------------------
  function loopSeam() {   // RMS in 0.5 s windows across two consecutive loops + the sample step at the seam
    const out = {};
    for (const k of ['windA', 'windB', 'crickets']) {
      const b = B[k]; if (!b) { out[k] = null; continue; }
      const x = b.getChannelData(0), n = x.length, w = Math.round(SR * 0.5), rms = [];
      for (let s = 0; s + w <= 2 * n; s += w) { let e = 0; for (let i = s; i < s + w; i++) { const v = x[i % n]; e += v * v; } rms.push(Math.sqrt(e / w)); }
      const sorted = rms.slice().sort((a, c) => a - c), med = sorted[sorted.length >> 1];
      const db = (v) => 20 * Math.log10(Math.max(v, 1e-9) / med);
      // the window that straddles the seam vs the median
      const ws = []; for (let s = n - w; s <= n; s += w / 4) { let e = 0; for (let i = s; i < s + w; i++) { const v = x[i % n]; e += v * v; } ws.push(Math.sqrt(e / w)); }
      const steps = []; for (let i = 1; i < n; i += 7) steps.push(Math.abs(x[i] - x[i - 1])); steps.sort((a, c) => a - c);
      out[k] = { sec: +(n / SR).toFixed(2), rmsMaxDb: +db(sorted[sorted.length - 1]).toFixed(2), rmsMinDb: +db(sorted[0]).toFixed(2),
        seamWindowDb: +Math.max(...ws.map((v) => Math.abs(db(v)))).toFixed(2), seamStepOverMedian: +(Math.abs(x[0] - x[n - 1]) / (steps[steps.length >> 1] || 1e-9)).toFixed(2),
        stepP999OverMedian: +((steps[Math.floor(steps.length * 0.999)] || 0) / (steps[steps.length >> 1] || 1e-9)).toFixed(2) };
    }
    return out;
  }

  // --- test hook (?audiotest=1): buttons for record-sfx.mjs and window.__audioTest(name) ---------------
  let panel = null, mixWalk = 0;
  if (testMode) {
    const surfaces = ['path', 'grass', 'wood']; let fishId = 0, lanternId = 0;
    const T = {
      start: () => start(),
      hop: () => { start(); onHop(); }, land: () => { start(); onLand({ impact: 3.4 }); },
      step: (s = 'path', sp = 3) => { start(); onStep({ foot: (fishId++ % 2) ? 'L' : 'R', surface: s, speed: sp }); },
      path: () => T.step('path'), grass: () => T.step('grass'), wood: () => T.step('wood'),
      lantern: () => { start(); ctx.events.emit('lantern:lit', { id: `t${lanternId++}`, x: 0, y: 0, z: 0 }); },
      fish: () => { start(); ctx.events.emit('fish:picked', { id: `f${fishId++}`, x: 0, y: 0, z: 0 }); },
      allLit: () => { start(); ctx.events.emit('all:lit'); },
      night: (v) => { ctx.time.night = D.clamp(+v || 0, 0, 1); },
      // the game mix: music + ambience + walking steps (alternating surfaces), toggled
      mix: () => {
        start();
        if (mixWalk) { clearInterval(mixWalk); mixWalk = 0; bus.music.gain.setTargetAtTime(0, ac.currentTime, 0.1); bus.amb.gain.setTargetAtTime(0, ac.currentTime, 0.1); return 'off'; }
        musicOn = true; bus.amb.gain.setTargetAtTime(0.55, ac.currentTime, 0.05); startBeds();
        let k = 0; mixWalk = setInterval(() => { const s = surfaces[Math.floor(k / 8) % 3]; onStep({ foot: k % 2 ? 'L' : 'R', surface: s, speed: 3 }); k++; if (k % 23 === 0) onFish(); }, 330);
        return 'on';
      },
      seam: () => loopSeam(),
    };
    window.__audioTest = (name, ...a) => (T[name] ? T[name](...a) : `unknown: ${Object.keys(T).join(', ')}`);
    window.__audioLoopSeam = loopSeam;
    panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:60;display:flex;flex-wrap:wrap;gap:4px;max-width:420px;font:12px system-ui';
    // labels use record-sfx.mjs's names (jump, coin, hit, explosion, footstep, rain); data-sound names the game sound
    const btns = [['jump (hop)', 'hop'], ['coin (fish pickup)', 'fish'], ['hit (lantern lit)', 'lantern'], ['explosion (all lit)', 'allLit'],
      ['footstep (path)', 'path'], ['grass', 'grass'], ['wood plank', 'wood'], ['land', 'land'], ['rain (game mix, toggle)', 'mix']];
    for (const [label, name] of btns) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.dataset.sound = name;
      b.addEventListener('click', () => window.__audioTest(name)); panel.appendChild(b);
    }
    document.body.appendChild(panel);
  }

  return {
    // the clock runs on its own 50 ms timer; the frame loop only nudges it, in case timers are starved by heavy frames
    update() {
      if (!ac || !started) return;
      const now = ac.currentTime; lastDt = D.clamp(now - (lastUpd || now), 0, 1); lastUpd = now;   // real gap between frames
      if (bedsOn) tick();
    },
    check() {
      const now = ac ? ac.currentTime : 0;
      const cur = ac ? Object.fromEntries(Object.keys(pools).map((k) => [k, pools[k].filter((v) => v.end > now && v.start <= now).length])) : { sfx: 0, chime: 0, music: 0 };
      const voicesOk = Object.keys(CAPS).every((k) => peak[k] <= CAPS[k]);
      return {
        invariants: [
          { name: 'audioNoNaN', ok: nanCount === 0, value: nanCount },
          { name: 'voicesMax', ok: voicesOk, value: `sfx ${peak.sfx}/${CAPS.sfx} chime ${peak.chime}/${CAPS.chime} music ${peak.music}/${CAPS.music}` },
        ],
        info: {
          state: ac ? barState : 'idle', target: stateNow(), voices: cur.sfx + cur.chime + cur.music, voicesByPool: cur, peak: { ...peak }, muted, musicOn,
          ctx: ac ? ac.state : 'none', ticks, bar: barIdx, deferredLeft: deferred.length, chord: barChord.name, gov: govSfx ? { sfx: govSfx.stats, chime: govChime.stats } : null,
          synthMs: { boot: +synthMsBoot.toFixed(1), deferred: +synthMsDeferred.toFixed(1) }, ambience: amb ? { wind: +ambLevels.wind.toFixed(2), crickets: +ambLevels.crickets.toFixed(2) } : null,
        },
      };
    },
    dispose() {
      disposed = true; clearInterval(timer); clearInterval(mixWalk); for (const off of offs) off();
      window.removeEventListener('pointerdown', gesture); window.removeEventListener('keydown', gesture);
      if (panel) panel.remove();
      if (ac) ac.close().catch(() => {});
    },
  };
}

// offline synthesis entry points, for tests in Node (variant correlation); not used by the page
export const __synth = { stepPath, stepGrass, stepWood, hopSound, landSound, whumpSound, cricketLoop };
