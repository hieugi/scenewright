// Audio of Sunset Pass, all synthesized (scenewright-procedural references/audio.md). Nothing plays before the first user gesture.
//   SFX     Model B: every sound is rendered offline into small AudioBuffers (seeded variants, 32 kHz), lazily and in
//           ~6 ms background slices after the first gesture (§7); played through the SfxGovernor (§11: token bucket,
//           ducking by overlap, voice stealing, onset jitter, no-repeat variants, pitch jitter 4 %).
//   Space   listener = the hero; gain falls with distance, pan from the screen-right offset, halved (§11).
//   Buses   sfx / music / ambience → master → gentle compressor → tanh soft limiter (ceiling −1 dBFS) (§5, §8).
//           One generated valley reverb (1.8 s) fed by small per-voice sends and the music.
//   Ambience  live graph: wind (drifting band-pass), birds by day (seeded groups), stream by continuous distance to
//           the water, insects in the meadow; flat loops with head–tail crossfades (§8–9).
//   Music   one beat clock, 100 BPM, D major pentatonic; layers (pad, pluck, bass, arp, drums, taiko) always on the
//           clock, only gains change, cues switch on the bar line, a fight lingers 4 s (§6, §13). setMusicState().
//   Rewards coin notes are chord tones of the current bar, rising through the chord on quick chains (§13).
// API (unchanged): initAudio(), sfx(name, x, z, opts), setMusicState(state), setPaused(paused), updateAudio(dt);
// added: stopSfx(handleOrName, fade), setMuted(on), toggleMute(), audioInfo(), SFX_NAMES, synthOffline(name, v).
import { G, bus, clamp, sat, lerp } from './state.js';
import { SfxGovernor } from './lib/sfx-governor.js';
import { mulberry32 } from './lib/game-core.js';

export const AU = { ready: false, ctx: null, requested: 0, last: [], muted: false, music: 'calm', played: 0, unknown: new Set(), errors: 0 };
const SR = 32000, SQ = Math.SQRT1_2, TAU = Math.PI * 2;
const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);

// =========================================================================================== offline DSP (Model B)
const N = (sec) => Math.max(1, Math.round(sec * SR));
function biquad(type, f, Q = 0.707) {
  let b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const set = (fr, q = Q) => {
    fr = clamp(fin(fr, 1000), 20, SR * 0.45); const w = TAU * fr / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    if (type === 'lp') { b0 = (1 - c) / 2 / a0; b1 = (1 - c) / a0; b2 = b0; }
    else if (type === 'hp') { b0 = (1 + c) / 2 / a0; b1 = -(1 + c) / a0; b2 = b0; }
    else { b0 = al / a0; b1 = 0; b2 = -al / a0; }
    a1 = -2 * c / a0; a2 = (1 - al) / a0;
  };
  set(f, Q);
  return { set, run(x) { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; } };
}
const ad = (a, d) => (t) => (1 - Math.exp(-t / a)) * Math.exp(-t / d);
const asr = (a, s, r) => (t) => (t < a ? t / a : t < a + s ? 1 : Math.max(0, 1 - (t - a - s) / r));
const wave = (k, ph) => (k === 'sin' ? Math.sin(ph) : k === 'tri' ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : k === 'sqr' ? (Math.sin(ph) >= 0 ? 1 : -1) : ((ph / TAU) % 1) * 2 - 1);
/** Band-limited noise layer: o {t0, dur, type, f(u), Q, amp(t), gain, white}. f and amp may be numbers. */
function lNoise(out, rng, o) {
  const i0 = N(o.t0 || 0), n = N(o.dur), f = typeof o.f === 'function' ? o.f : () => o.f, amp = typeof o.amp === 'function' ? o.amp : () => 1;
  const flt = biquad(o.type || 'bp', f(0), o.Q || 1), flt2 = o.type2 ? biquad(o.type2, o.f2 || 200, 0.7) : null; let br = 0;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    if ((i & 31) === 0) flt.set(f(i / n));
    let x = rng() * 2 - 1; if (o.brown) { br = (br + 0.06 * x) / 1.03; x = br * 6; }
    let y = flt.run(x); if (flt2) y = flt2.run(y);
    out[i0 + i] += y * amp(i / SR) * (o.gain || 1);
  }
}
/** Tone layer: o {t0, dur, f(u), wave, amp(t), gain, drive, vib:[rate, depth]} */
function lTone(out, o) {
  const i0 = N(o.t0 || 0), n = N(o.dur), f = typeof o.f === 'function' ? o.f : () => o.f, amp = typeof o.amp === 'function' ? o.amp : () => 1, k = o.wave || 'sin';
  let ph = o.ph || 0; const dr = o.drive || 0, td = dr ? Math.tanh(dr) : 1;
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const t = i / SR; let fr = f(i / n); if (o.vib) fr *= 1 + o.vib[1] * Math.sin(TAU * o.vib[0] * t);
    ph += TAU * fr / SR; let y = wave(k, ph); if (dr) y = Math.tanh(y * dr) / td;
    out[i0 + i] += y * amp(t) * (o.gain || 1);
  }
}
/** Modal layer: sum of decaying partials [freq, decay s, amp] (metal, wood, glass). */
function lModal(out, rng, t0, modes, gain = 1) {
  const i0 = N(t0);
  for (const [f, d, a] of modes) {
    if (f > SR * 0.46) continue;
    const n = Math.min(out.length - i0, N(d * 7)), ph = rng() * TAU, w = TAU * f / SR;
    for (let i = 0; i < n; i++) out[i0 + i] += Math.sin(w * i + ph) * a * gain * Math.exp(-i / (d * SR)) * Math.min(1, i / (SR * 0.0004));
  }
}
/** Grains (gravel, crackle, friction): count bursts of 0.1–1.5 ms, heavy-tailed levels, density by u (§12). */
function lGrains(out, rng, o) {
  const i0 = N(o.t0 || 0), n = N(o.dur), flt = biquad(o.type || 'bp', o.f || 2000, o.Q || 0.9), tmp = new Float32Array(n);
  for (let k = 0; k < o.count; k++) {
    let u = rng(); if (o.front) u = Math.pow(u, o.front);
    const at = Math.floor(u * n), len = Math.floor(SR * (0.0001 + rng() * (o.len || 0.0014))), lv = 0.35 + 3.25 * Math.pow(rng(), 4);
    for (let i = 0; i < len && at + i < n; i++) tmp[at + i] += (rng() * 2 - 1) * lv * Math.min(1, i / 3) * Math.exp(-i / (len * 0.35 + 1));
  }
  const amp = typeof o.amp === 'function' ? o.amp : () => 1;
  for (let i = 0; i < n && i0 + i < out.length; i++) out[i0 + i] += flt.run(tmp[i]) * amp(i / SR) * (o.gain || 1);
}
/** Karplus–Strong pluck (bow strings). */
function lPluck(out, rng, o) {
  const i0 = N(o.t0 || 0), n = N(o.dur), P = Math.max(2, Math.round(SR / o.f)), ring = new Float32Array(P);
  for (let i = 0; i < P; i++) ring[i] = rng() * 2 - 1;
  let p = 0, prev = 0; const damp = o.damp || 0.996, bright = o.bright || 0.5;
  for (let i = 0; i < n && i0 + i < out.length; i++) { const cur = ring[p]; const nx = (cur * bright + prev * (1 - bright)) * damp; prev = cur; ring[p] = nx; p = (p + 1) % P; out[i0 + i] += cur * (o.gain || 1) * Math.min(1, i / 8); }
}
function sat_(out, k) { const t = Math.tanh(k); for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * k) / t; }
/** Finish: DC block, 0.4 ms fade-in, 4 ms fade-out, normalise to peak. */
function finish(out, peak = 0.8) {
  let m = 0, xp = 0, yp = 0;
  for (let i = 0; i < out.length; i++) { const y = out[i] - xp + 0.995 * yp; xp = out[i]; yp = y; out[i] = y; }
  const fi = Math.round(SR * 0.0004), fo = Math.round(SR * 0.004);
  for (let i = 0; i < fi && i < out.length; i++) out[i] *= i / fi;
  for (let i = 0; i < fo && i < out.length; i++) out[out.length - 1 - i] *= i / fo;
  for (let i = 0; i < out.length; i++) m = Math.max(m, Math.abs(out[i]));
  if (m > 1e-6) { const k = peak / m; for (let i = 0; i < out.length; i++) out[i] *= k; }
  return out;
}
/** Seamless loop: crossfade the last `xf` seconds into the start (equal power), output length = len − xf. */
function loopify(buf, xf) {
  const nx = N(xf), n = buf.length - nx, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = buf[i];
  for (let i = 0; i < nx; i++) { const u = i / nx; out[i] = buf[i] * Math.sin(u * Math.PI / 2) + buf[n + i] * Math.cos(u * Math.PI / 2); }
  return out;
}

// Note helpers (D major pentatonic world).
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);

// =========================================================================================== recipe table
// name: { gen(out, rng, v) , dur, n variants, peak, gain, rev (reverb send), detail, pri, ui (not positional), loop }
const S = {};
const def = (name, o) => { S[name] = Object.assign({ n: 3, peak: 0.8, gain: 1, rev: 0.12, dur: 0.3 }, o); };

function whoosh(out, rng, f0, f1, dur, gain, Q = 1.4, att = 0.03) { lNoise(out, rng, { dur, f: (u) => f0 * Math.pow(f1 / f0, u), Q, amp: (t) => Math.min(1, t / att) * Math.exp(-Math.max(0, t - att) / (dur * 0.35)), gain }); }
function impact(out, rng, v, o = {}) {
  const lo = o.lo || 1;
  lNoise(out, rng, { dur: 0.012, type: 'hp', f: 2200, Q: 0.7, amp: ad(0.0006, 0.004), gain: 1.1 });
  lNoise(out, rng, { dur: 0.11 * (o.len || 1), f: (u) => (900 - 500 * u) * lo, Q: 0.9, amp: ad(0.001, 0.03 * (o.len || 1)), gain: 0.9 });
  lTone(out, { dur: 0.09 * (o.len || 1), f: (u) => (170 - 110 * u) * lo * (1 + v * 0.06), amp: ad(0.001, 0.035 * (o.len || 1)), gain: 0.9 });
  lTone(out, { dur: 0.06 * (o.len || 1), f: (u) => (115 - 30 * u) * lo, wave: 'sqr', drive: 3, amp: ad(0.001, 0.02 * (o.len || 1)), gain: 0.35 });
}
function clacks(out, rng, t0, count, span, base, gain) {          // toy blocks scattering (debris)
  let t = t0;
  for (let k = 0; k < count; k++) {
    const f = base * (0.8 + rng() * 0.6);
    lModal(out, rng, t, [[f, 0.012, 1], [f * 2.3, 0.008, 0.6], [f * 3.9, 0.005, 0.35]], gain * (1 - k / count * 0.7));
    t += span / count * (0.4 + rng() * 1.2) * (1 - k / count * 0.5);
  }
}
function bell(out, rng, t0, f, dur, gain) { lModal(out, rng, t0, [[f, dur * 0.3, 1], [f * 2.0, dur * 0.16, 0.35], [f * 3.01, dur * 0.09, 0.18], [f * 4.2, dur * 0.05, 0.08]], gain); }
function chirp(out, rng, t0, f0, f1, dur, gain) { lTone(out, { t0, dur, f: (u) => f0 * Math.pow(f1 / f0, u), amp: (t) => Math.sin(Math.PI * Math.min(1, t / dur)) ** 2, gain }); }
function creak(out, rng, t0, dur, f, gain, rate = 70) {          // friction: a train of grains through wood resonances
  const tmp = new Float32Array(N(dur));
  let t = 0; while (t < dur) { const i = N(t); tmp[i] += (0.5 + rng()) * (rng() < 0.5 ? -1 : 1); t += 1 / (rate * (0.7 + 0.6 * rng())) * (1 + 0.4 * Math.sin(t * 9)); }
  const r1 = biquad('bp', f, 9), r2 = biquad('bp', f * 2.7, 7), r3 = biquad('bp', f * 5.1, 5), i0 = N(t0), env = asr(0.04, dur - 0.12, 0.08);
  for (let i = 0; i < tmp.length && i0 + i < out.length; i++) { const x = tmp[i]; out[i0 + i] += (r1.run(x) + 0.6 * r2.run(x) + 0.3 * r3.run(x)) * gain * env(i / SR); }
}
function yell(out, rng, v, o) {                                   // creature voice: saw through two formants, pitch contour
  const n = N(o.dur), tmp = new Float32Array(n);
  lTone(tmp, { dur: o.dur, f: (u) => o.f * (1 + (o.up || 0.25) * Math.sin(Math.PI * u) - (o.fall || 0) * u) * (1 + v * 0.07), wave: 'saw', vib: [o.vib || 11, 0.03], amp: asr(0.02, o.dur * 0.6, o.dur * 0.38), gain: 1 });
  const f1 = biquad('bp', o.F1 || 700, 3), f2 = biquad('bp', o.F2 || 1300, 4);
  for (let i = 0; i < n; i++) out[i] += (f1.run(tmp[i]) + 0.7 * f2.run(tmp[i])) * (o.gain || 1) * 2.2;
  if (o.rasp) lNoise(out, rng, { dur: o.dur, f: o.F1 || 700, Q: 2, amp: asr(0.02, o.dur * 0.6, o.dur * 0.38), gain: o.rasp });
}

// ---- hero
def('swing', { dur: 0.24, n: 4, peak: 0.55, gen(o, r, v) { whoosh(o, r, 520 + v * 60, 2600 + v * 200, 0.22, 1, 1.6, 0.028); lModal(o, r, 0.05, [[3900 + v * 120, 0.05, 0.06], [5650, 0.03, 0.04]]); } });
def('swing2', { dur: 0.24, n: 4, peak: 0.55, gen(o, r, v) { whoosh(o, r, 700 + v * 60, 3300 + v * 200, 0.2, 1, 1.8, 0.022); lModal(o, r, 0.04, [[4300 + v * 150, 0.05, 0.06]]); } });
def('hit', { dur: 0.13, n: 4, peak: 0.85, rev: 0.06, gen(o, r, v) { impact(o, r, v, { lo: 0.95 + v * 0.06 }); } });
def('hitHeavy', { dur: 0.24, n: 3, peak: 0.9, rev: 0.1, gen(o, r, v) { impact(o, r, v, { lo: 0.7, len: 1.8 }); lTone(o, { dur: 0.2, f: (u) => 90 - 50 * u, amp: ad(0.002, 0.07), gain: 0.8 }); } });
def('kill', { dur: 0.5, n: 3, peak: 0.8, rev: 0.15, gen(o, r, v) { impact(o, r, v, { lo: 0.85, len: 1.2 }); clacks(o, r, 0.03, 9, 0.35, 1150 + v * 90, 0.5); lNoise(o, r, { t0: 0.01, dur: 0.3, type: 'lp', f: 900, amp: ad(0.004, 0.08), gain: 0.4 }); } });
def('windSlash', { dur: 0.32, n: 3, peak: 0.5, gen(o, r, v) { whoosh(o, r, 1500, 5200, 0.3, 1, 2.2, 0.02); lTone(o, { dur: 0.25, f: (u) => 1900 - 700 * u + v * 80, amp: ad(0.02, 0.07), gain: 0.18 }); } });
def('bowDraw', { dur: 0.28, n: 3, peak: 0.4, gen(o, r, v) { creak(o, r, 0, 0.26, 520 + v * 40, 0.9, 90); lTone(o, { dur: 0.26, f: (u) => 210 + 120 * u, wave: 'tri', amp: asr(0.05, 0.15, 0.06), gain: 0.05 }); } });
def('bowRelease', { dur: 0.3, n: 3, peak: 0.7, gen(o, r, v) { lPluck(o, r, { dur: 0.28, f: 190 + v * 9, damp: 0.985, bright: 0.55, gain: 1 }); lTone(o, { dur: 0.05, f: (u) => 160 - 80 * u, amp: ad(0.001, 0.012), gain: 0.7 }); whoosh(o, r, 1800, 4200, 0.12, 0.35, 2, 0.006); } });
def('arrowHit', { dur: 0.12, n: 3, peak: 0.75, rev: 0.05, gen(o, r, v) { lTone(o, { dur: 0.08, f: (u) => 150 - 70 * u, amp: ad(0.001, 0.025), gain: 1 }); lNoise(o, r, { dur: 0.03, f: 1300 + v * 100, Q: 1.2, amp: ad(0.0005, 0.008), gain: 0.9 }); lTone(o, { dur: 0.05, f: 110, wave: 'sqr', drive: 3, amp: ad(0.001, 0.015), gain: 0.25 }); } });
def('arrowLand', { dur: 0.22, n: 3, peak: 0.55, gen(o, r, v) { lModal(o, r, 0, [[420 + v * 30, 0.03, 1], [910, 0.018, 0.6], [1730, 0.01, 0.4]]); lNoise(o, r, { dur: 0.04, f: 900, amp: ad(0.0005, 0.01), gain: 0.5 }); lTone(o, { dur: 0.18, f: 265 + v * 10, amp: (t) => Math.exp(-t / 0.05) * (0.6 + 0.4 * Math.sin(TAU * 32 * t)), gain: 0.18 }); } });
def('castCharge', { loop: true, dur: 2.35, n: 1, peak: 0.45, gain: 0.8, rev: 0.25, gen(o, r) {
  // flat 2.2 s loop: a D drone with slow beating fifths and a sparkling noise shimmer (pitch rises via playbackRate)
  const d = 2.35; lTone(o, { dur: d, f: midi(62), amp: () => 0.5, gain: 0.55 }); lTone(o, { dur: d, f: midi(62) * 1.0042, amp: () => 0.5, gain: 0.4 });
  lTone(o, { dur: d, f: midi(69), wave: 'tri', amp: () => 0.5, gain: 0.25 }); lTone(o, { dur: d, f: midi(74) * 1.002, amp: (t) => 0.3 + 0.2 * Math.sin(TAU * 1.7 * t), gain: 0.25 });
  lNoise(o, r, { dur: d, f: 3800, Q: 2.5, amp: (t) => 0.5 + 0.5 * Math.sin(TAU * 6 * t) ** 2, gain: 0.35 });
}, post: (b) => loopify(b, 0.15) });
def('castRelease', { dur: 0.42, n: 3, peak: 0.75, rev: 0.25, gen(o, r, v) { lNoise(o, r, { dur: 0.38, f: (u) => 2400 * Math.pow(0.18, u), Q: 1.3, amp: ad(0.005, 0.1), gain: 1 }); lTone(o, { dur: 0.3, f: (u) => 620 * Math.pow(0.25, u) + v * 15, wave: 'tri', amp: ad(0.003, 0.08), gain: 0.5 }); lTone(o, { dur: 0.12, f: (u) => 120 - 60 * u, amp: ad(0.002, 0.04), gain: 0.6 }); } });
def('fireHit', { dur: 0.45, n: 3, peak: 0.8, rev: 0.15, gen(o, r, v) { lNoise(o, r, { dur: 0.42, type: 'lp', f: (u) => 1400 - 900 * u, amp: ad(0.003, 0.12), gain: 1 }); lGrains(o, r, { dur: 0.42, count: 70, f: 2400, Q: 0.8, front: 1.8, amp: (t) => Math.exp(-t / 0.18), gain: 0.5 }); lTone(o, { dur: 0.2, f: (u) => 95 - 45 * u, amp: ad(0.002, 0.06), gain: 0.8 }); } });
def('iceHit', { dur: 0.5, n: 3, peak: 0.7, rev: 0.25, gen(o, r, v) { const k = 1 + v * 0.05; lModal(o, r, 0, [[2310 * k, 0.12, 0.8], [3420 * k, 0.09, 0.6], [5130 * k, 0.06, 0.4], [6870 * k, 0.04, 0.3]]); lNoise(o, r, { dur: 0.04, type: 'hp', f: 4000, amp: ad(0.0005, 0.01), gain: 0.8 }); for (let i = 0; i < 6; i++) lModal(o, r, 0.04 + r() * 0.3, [[3000 + r() * 3500, 0.02, 0.25]]); lTone(o, { dur: 0.08, f: (u) => 160 - 80 * u, amp: ad(0.001, 0.02), gain: 0.4 }); } });
def('windHit', { dur: 0.4, n: 3, peak: 0.6, gen(o, r, v) { lNoise(o, r, { dur: 0.38, f: (u) => 600 + 1200 * Math.sin(Math.PI * u), Q: 1.1, amp: ad(0.01, 0.12), gain: 1 }); lTone(o, { dur: 0.3, f: (u) => 1300 + 400 * Math.sin(Math.PI * u) + v * 60, amp: ad(0.02, 0.08), gain: 0.12 }); lTone(o, { dur: 0.08, f: (u) => 140 - 60 * u, amp: ad(0.001, 0.025), gain: 0.4 }); } });
def('roll', { dur: 0.32, n: 3, peak: 0.5, rev: 0.05, gen(o, r, v) { whoosh(o, r, 420, 1300, 0.26, 1, 1, 0.04); lGrains(o, r, { t0: 0.16, dur: 0.15, count: 40, f: 1800, front: 1.5, amp: (t) => Math.exp(-t / 0.06), gain: 0.5 }); lTone(o, { t0: 0.17, dur: 0.06, f: (u) => 110 - 40 * u, amp: ad(0.002, 0.018), gain: 0.4 }); } });
def('step_dirt', { dur: 0.09, n: 4, peak: 0.5, rev: 0.02, detail: true, gen(o, r, v) { lGrains(o, r, { dur: 0.08, count: 26 + v * 4, f: 1500 + v * 150, Q: 0.7, front: 1.6, amp: (t) => Math.exp(-t / 0.025), gain: 1 }); lTone(o, { dur: 0.05, f: (u) => 105 - 30 * u, amp: ad(0.002, 0.012), gain: 0.5 }); } });
def('step_stone', { dur: 0.08, n: 4, peak: 0.5, rev: 0.03, detail: true, gen(o, r, v) { lNoise(o, r, { dur: 0.02, type: 'hp', f: 1800, amp: ad(0.0004, 0.004), gain: 0.7 }); lModal(o, r, 0, [[1050 + v * 60, 0.008, 0.6], [2380 + v * 90, 0.005, 0.4]]); lGrains(o, r, { dur: 0.06, count: 10, f: 2600, front: 2, amp: (t) => Math.exp(-t / 0.02), gain: 0.4 }); lTone(o, { dur: 0.04, f: 120, amp: ad(0.001, 0.01), gain: 0.35 }); } });
def('step_wood', { dur: 0.12, n: 4, peak: 0.55, rev: 0.05, detail: true, gen(o, r, v) { lModal(o, r, 0, [[185 + v * 8, 0.04, 1], [420 + v * 14, 0.025, 0.6], [760, 0.015, 0.4], [1310, 0.008, 0.25]]); lNoise(o, r, { dur: 0.02, f: 1500, amp: ad(0.0005, 0.005), gain: 0.4 }); } });
def('hurt', { dur: 0.24, n: 3, peak: 0.85, rev: 0.08, gen(o, r, v) { impact(o, r, v, { lo: 1.1 }); yell(o, r, v, { dur: 0.16, f: 210, up: 0.1, fall: 0.3, F1: 650, F2: 1100, gain: 0.35 }); } });
def('death', { dur: 1.3, n: 1, peak: 0.7, rev: 0.4, gen(o, r) { lTone(o, { dur: 1.1, f: (u) => midi(69) * Math.pow(0.25, u), wave: 'tri', vib: [5, 0.02], amp: asr(0.01, 0.6, 0.5), gain: 0.7 }); lTone(o, { dur: 1.1, f: (u) => midi(62) * Math.pow(0.25, u), amp: asr(0.01, 0.6, 0.5), gain: 0.4 }); impact(o, r, 0, { lo: 0.6, len: 2 }); } });
def('respawn', { dur: 1.1, n: 1, peak: 0.6, rev: 0.4, ui: true, gen(o, r) { [62, 66, 69, 74, 78].forEach((m, i) => bell(o, r, i * 0.07, midi(m + 12), 0.9, 0.5)); whoosh(o, r, 300, 3500, 0.6, 0.35, 1, 0.4); } });
def('coinNote', { dur: 0.5, n: 2, peak: 0.6, rev: 0.25, detail: true, gen(o, r, v) { bell(o, r, 0, 1000, 0.45, 1); lModal(o, r, 0.003, [[5200 + v * 400, 0.02, 0.12], [7100, 0.012, 0.08]]); } });
def('potion', { dur: 0.7, n: 2, peak: 0.6, rev: 0.25, gen(o, r, v) { for (let i = 0; i < 4; i++) chirp(o, r, i * 0.07 + r() * 0.02, 260 + r() * 90, 700 + r() * 300, 0.06, 0.6); [74, 78, 81].forEach((m, i) => bell(o, r, 0.28 + i * 0.05, midi(m + 12), 0.5, 0.35)); } });
def('power', { dur: 0.75, n: 2, peak: 0.65, rev: 0.25, gen(o, r, v) { lTone(o, { dur: 0.45, f: (u) => 150 * Math.pow(4, u), wave: 'saw', amp: asr(0.02, 0.3, 0.12), gain: 0.25 }); [62, 69, 74, 78, 81].forEach((m, i) => bell(o, r, 0.06 + i * 0.06, midi(m + 12), 0.5, 0.45)); lNoise(o, r, { dur: 0.5, type: 'hp', f: (u) => 1500 + 4000 * u, amp: asr(0.05, 0.3, 0.15), gain: 0.15 }); } });
def('skillGet', { dur: 1.1, n: 1, peak: 0.65, rev: 0.35, gen(o, r) { [[74, 0], [81, 0.09], [86, 0.18]].forEach(([m, t]) => bell(o, r, t, midi(m), 0.8, 0.6)); [62, 66, 69].forEach((m) => lTone(o, { t0: 0.18, dur: 0.85, f: midi(m), wave: 'tri', amp: asr(0.05, 0.4, 0.4), gain: 0.12 })); lNoise(o, r, { dur: 0.7, type: 'hp', f: 5000, amp: asr(0.02, 0.2, 0.45), gain: 0.08 }); } });
def('skillLost', { dur: 0.6, n: 1, peak: 0.5, rev: 0.3, gen(o, r) { bell(o, r, 0, midi(81), 0.5, 0.6); bell(o, r, 0.13, midi(74), 0.6, 0.6); lNoise(o, r, { t0: 0.1, dur: 0.3, type: 'lp', f: 700, amp: ad(0.01, 0.07), gain: 0.4 }); } });
def('checkpoint', { dur: 1.8, n: 1, peak: 0.6, rev: 0.5, gen(o, r) { bell(o, r, 0, midi(62), 1.8, 0.8); bell(o, r, 0.02, midi(69), 1.6, 0.5); bell(o, r, 0.25, midi(78), 1.2, 0.4); bell(o, r, 0.4, midi(81), 1.0, 0.3); } });
def('tip', { dur: 0.25, n: 1, peak: 0.35, ui: true, rev: 0.2, gen(o, r) { bell(o, r, 0, midi(88), 0.2, 0.7); bell(o, r, 0.06, midi(95), 0.2, 0.6); } });
def('blip', { dur: 0.04, n: 3, peak: 0.2, ui: true, rev: 0, detail: true, gen(o, r, v) { lTone(o, { dur: 0.035, f: 640 * (1 + v * 0.05), wave: 'sqr', amp: (t) => Math.max(0, 1 - t / 0.035), gain: 0.5 }); } });
def('uiClick', { dur: 0.1, n: 1, peak: 0.35, ui: true, rev: 0.05, gen(o, r) { lTone(o, { dur: 0.05, f: midi(81), wave: 'tri', amp: ad(0.001, 0.02), gain: 1 }); lTone(o, { t0: 0.035, dur: 0.06, f: midi(88), wave: 'tri', amp: ad(0.001, 0.025), gain: 0.8 }); } });
def('uiHover', { dur: 0.04, n: 1, peak: 0.15, ui: true, rev: 0, gen(o, r) { lTone(o, { dur: 0.03, f: midi(93), amp: ad(0.001, 0.008), gain: 1 }); } });
def('win', { dur: 2.6, n: 1, peak: 0.7, rev: 0.45, ui: true, gen(o, r) {
  [[74, 0], [78, 0.14], [81, 0.28], [86, 0.42]].forEach(([m, t]) => { bell(o, r, t, midi(m), 0.6, 0.6); lTone(o, { t0: t, dur: 0.14, f: midi(m), wave: 'tri', amp: ad(0.003, 0.06), gain: 0.25 }); });
  [62, 66, 69, 74].forEach((m) => lTone(o, { t0: 0.56, dur: 1.9, f: midi(m), wave: 'tri', vib: [5, 0.004], amp: asr(0.03, 1.0, 0.85), gain: 0.14 }));
  bell(o, r, 0.56, midi(86), 1.8, 0.5); lNoise(o, r, { t0: 0.56, dur: 1.2, type: 'hp', f: 6000, amp: asr(0.02, 0.3, 0.8), gain: 0.06 });
} });
// ---- monsters
def('slimeHop', { dur: 0.14, n: 3, peak: 0.45, detail: true, gen(o, r, v) { lTone(o, { dur: 0.1, f: (u) => (190 + v * 15) * (1 + 0.8 * u), amp: ad(0.004, 0.03), vib: [28, 0.05], gain: 0.8 }); lNoise(o, r, { dur: 0.07, type: 'lp', f: 600, amp: ad(0.002, 0.02), gain: 0.5 }); } });
def('slimeHurt', { dur: 0.16, n: 3, peak: 0.55, gen(o, r, v) { lNoise(o, r, { dur: 0.12, type: 'lp', f: (u) => 1200 - 700 * u, amp: ad(0.002, 0.035), gain: 1 }); chirp(o, r, 0.01, 380 + v * 30, 200, 0.09, 0.5); } });
def('slimeDie', { dur: 0.4, n: 3, peak: 0.65, rev: 0.12, gen(o, r, v) { lNoise(o, r, { dur: 0.3, type: 'lp', f: (u) => 900 - 500 * u, amp: ad(0.002, 0.07), gain: 1 }); for (let i = 0; i < 5; i++) chirp(o, r, 0.05 + r() * 0.22, 250 + r() * 150, 600 + r() * 400, 0.05, 0.4); lTone(o, { dur: 0.06, f: (u) => 140 - 60 * u, amp: ad(0.001, 0.02), gain: 0.6 }); } });
def('goblinYell', { dur: 0.42, n: 3, peak: 0.6, rev: 0.15, gen(o, r, v) { yell(o, r, v, { dur: 0.38, f: 300, up: 0.35, F1: 800, F2: 1500, rasp: 0.25, gain: 0.8 }); } });
def('goblinSwing', { dur: 0.22, n: 3, peak: 0.5, gen(o, r, v) { whoosh(o, r, 330, 1250, 0.2, 1, 1.2, 0.04); } });
def('goblinHurt', { dur: 0.2, n: 3, peak: 0.6, gen(o, r, v) { yell(o, r, v, { dur: 0.16, f: 360, up: 0.2, fall: 0.3, F1: 850, F2: 1600, rasp: 0.2 }); } });
def('goblinDie', { dur: 0.6, n: 2, peak: 0.65, rev: 0.15, gen(o, r, v) { yell(o, r, v, { dur: 0.45, f: 340, up: 0.1, fall: 0.6, F1: 800, F2: 1500, rasp: 0.25, gain: 0.7 }); clacks(o, r, 0.1, 8, 0.35, 900, 0.4); } });
def('archerAim', { dur: 0.62, n: 2, peak: 0.4, gen(o, r, v) { creak(o, r, 0, 0.6, 470 + v * 30, 0.7, 60); lTone(o, { dur: 0.6, f: (u) => 620 + 320 * u, amp: asr(0.1, 0.4, 0.1), gain: 0.08 }); } });
def('archerShoot', { dur: 0.3, n: 3, peak: 0.6, gen(o, r, v) { lPluck(o, r, { dur: 0.26, f: 240 + v * 11, damp: 0.982, bright: 0.6 }); whoosh(o, r, 2000, 4800, 0.12, 0.35, 2, 0.006); } });
def('archerHurt', { dur: 0.16, n: 3, peak: 0.55, gen(o, r, v) { clacks(o, r, 0, 4, 0.08, 1500 + v * 100, 0.8); } });
def('archerDie', { dur: 0.6, n: 2, peak: 0.6, rev: 0.15, gen(o, r, v) { clacks(o, r, 0, 16, 0.5, 1300, 0.7); lTone(o, { dur: 0.08, f: (u) => 130 - 50 * u, amp: ad(0.001, 0.02), gain: 0.4 }); } });
def('impCast', { dur: 0.45, n: 3, peak: 0.55, rev: 0.15, gen(o, r, v) { lTone(o, { dur: 0.38, f: (u) => (330 + v * 25) * Math.pow(2.6, u), wave: 'tri', vib: [16, 0.03], amp: asr(0.03, 0.25, 0.1), gain: 0.35 }); lGrains(o, r, { dur: 0.4, count: 50, f: 2200, amp: asr(0.05, 0.25, 0.1), gain: 0.4 }); lNoise(o, r, { dur: 0.4, f: (u) => 500 + 1500 * u, Q: 1, amp: asr(0.06, 0.25, 0.08), gain: 0.4 }); } });
def('impHurt', { dur: 0.14, n: 3, peak: 0.5, gen(o, r, v) { chirp(o, r, 0, 1100 + v * 80, 700, 0.1, 0.7); impact(o, r, v, { lo: 1.3, len: 0.6 }); } });
def('impDie', { dur: 0.45, n: 2, peak: 0.6, rev: 0.15, gen(o, r, v) { chirp(o, r, 0, 1200, 300, 0.3, 0.5); lNoise(o, r, { dur: 0.4, type: 'hp', f: 2500, amp: ad(0.003, 0.12), gain: 0.4 }); lTone(o, { dur: 0.06, f: (u) => 200 - 100 * u, amp: ad(0.001, 0.02), gain: 0.5 }); } });
def('orbFly', { dur: 0.7, n: 2, peak: 0.4, rev: 0.15, gen(o, r, v) { lTone(o, { dur: 0.65, f: 118 + v * 6, wave: 'tri', amp: (t) => asr(0.06, 0.45, 0.14)(t) * (0.6 + 0.4 * Math.sin(TAU * 9 * t)), gain: 0.8 }); lNoise(o, r, { dur: 0.65, type: 'lp', f: 700, amp: asr(0.06, 0.45, 0.14), gain: 0.5 }); lGrains(o, r, { dur: 0.6, count: 30, f: 2500, gain: 0.25 }); } });
def('batScreech', { dur: 0.3, n: 3, peak: 0.4, gen(o, r, v) { for (let i = 0; i < 3; i++) lTone(o, { t0: i * 0.075, dur: 0.05, f: (u) => (4600 - 1700 * u) * (1 + v * 0.04), vib: [70, 0.04], amp: ad(0.003, 0.014), gain: 0.8 }); } });
def('batDive', { dur: 0.45, n: 2, peak: 0.45, gen(o, r, v) { lTone(o, { dur: 0.4, f: (u) => 2600 * Math.pow(0.35, u), amp: asr(0.03, 0.25, 0.1), gain: 0.4 }); whoosh(o, r, 1200, 500, 0.4, 0.8, 1.4, 0.1); } });
def('batHurt', { dur: 0.12, n: 3, peak: 0.45, gen(o, r, v) { chirp(o, r, 0, 3800 + v * 200, 2600, 0.06, 0.8); lNoise(o, r, { dur: 0.04, f: 1500, amp: ad(0.0005, 0.01), gain: 0.5 }); } });
def('batDie', { dur: 0.35, n: 2, peak: 0.5, gen(o, r, v) { chirp(o, r, 0, 4200, 1500, 0.2, 0.6); lGrains(o, r, { dur: 0.3, count: 20, f: 900, gain: 0.6 }); } });
def('wispHum', { dur: 0.9, n: 2, peak: 0.3, rev: 0.3, gen(o, r, v) { const e = asr(0.2, 0.45, 0.25); lTone(o, { dur: 0.9, f: midi(69) * (1 + v * 0.003), amp: (t) => e(t) * (0.7 + 0.3 * Math.sin(TAU * 5 * t)), gain: 0.6 }); lTone(o, { dur: 0.9, f: midi(76), amp: e, gain: 0.3 }); } });
def('wispShoot', { dur: 0.22, n: 3, peak: 0.45, rev: 0.2, gen(o, r, v) { lTone(o, { dur: 0.16, f: (u) => (1250 + v * 60) * Math.pow(0.5, u), wave: 'tri', amp: ad(0.002, 0.05), gain: 0.8 }); lModal(o, r, 0, [[3100, 0.03, 0.2]]); } });
def('wispHurt', { dur: 0.25, n: 3, peak: 0.45, rev: 0.2, gen(o, r, v) { lModal(o, r, 0, [[1760 + v * 90, 0.06, 0.8], [2630, 0.04, 0.5], [3950, 0.03, 0.3]]); } });
def('wispDie', { dur: 0.8, n: 1, peak: 0.5, rev: 0.4, gen(o, r) { for (let i = 0; i < 9; i++) bell(o, r, i * 0.05, midi(93 - i * 2), 0.3, 0.4); } });
def('golemStep', { dur: 0.45, n: 3, peak: 0.85, rev: 0.12, gen(o, r, v) { lTone(o, { dur: 0.35, f: (u) => 72 - 36 * u, amp: ad(0.003, 0.09), gain: 1 }); lNoise(o, r, { dur: 0.3, type: 'lp', f: 320, amp: ad(0.003, 0.07), gain: 0.8 }); lGrains(o, r, { dur: 0.3, count: 40, f: 1100, front: 1.5, amp: (t) => Math.exp(-t / 0.08), gain: 0.4 }); } });
def('golemSlam', { dur: 1.5, n: 2, peak: 0.95, rev: 0.3, pri: 1, gen(o, r, v) { lNoise(o, r, { dur: 0.02, type: 'hp', f: 1500, amp: ad(0.0005, 0.006), gain: 1 }); lTone(o, { dur: 0.9, f: (u) => 85 * Math.pow(0.4, u), amp: ad(0.003, 0.25), gain: 1, drive: 1.5 }); lNoise(o, r, { dur: 1.4, type: 'lp', f: (u) => 700 * Math.pow(0.3, u), amp: ad(0.005, 0.35), gain: 0.9 }); clacks(o, r, 0.12, 14, 0.9, 700, 0.35); } });
def('golemRoar', { dur: 1.4, n: 2, peak: 0.8, rev: 0.35, pri: 1, gen(o, r, v) { yell(o, r, v, { dur: 1.3, f: 72, up: 0.3, fall: 0.15, vib: 7, F1: 420, F2: 900, rasp: 0.5, gain: 1 }); lGrains(o, r, { dur: 1.2, count: 220, f: 700, Q: 0.7, amp: asr(0.1, 0.8, 0.3), gain: 0.6 }); lTone(o, { dur: 1.2, f: 72 * 2, wave: 'saw', amp: asr(0.15, 0.7, 0.35), gain: 0.08 }); } });
def('golemHurt', { dur: 0.25, n: 3, peak: 0.75, gen(o, r, v) { lNoise(o, r, { dur: 0.02, type: 'hp', f: 2000, amp: ad(0.0005, 0.005), gain: 0.8 }); clacks(o, r, 0, 5, 0.12, 600 + v * 60, 0.7); lTone(o, { dur: 0.15, f: (u) => 90 - 40 * u, amp: ad(0.002, 0.04), gain: 0.7 }); } });
def('golemDie', { dur: 2.2, n: 1, peak: 0.9, rev: 0.4, pri: 1, gen(o, r) { yell(o, r, 0, { dur: 1.0, f: 70, up: 0.1, fall: 0.5, vib: 6, F1: 400, F2: 850, rasp: 0.5, gain: 0.7 }); lNoise(o, r, { t0: 0.3, dur: 1.8, type: 'lp', f: (u) => 600 * Math.pow(0.3, u), amp: ad(0.01, 0.5), gain: 0.8 }); clacks(o, r, 0.35, 30, 1.6, 650, 0.45); lTone(o, { t0: 0.3, dur: 0.8, f: (u) => 70 * Math.pow(0.5, u), amp: ad(0.004, 0.25), gain: 0.8 }); } });
def('boulderThrow', { dur: 0.5, n: 2, peak: 0.7, gen(o, r, v) { yell(o, r, v, { dur: 0.25, f: 85, up: 0.4, F1: 450, F2: 900, rasp: 0.4, gain: 0.6 }); whoosh(o, r, 260, 900, 0.45, 0.9, 1, 0.12); } });
def('boulderRoll', { dur: 1.1, n: 2, peak: 0.6, rev: 0.15, gen(o, r, v) { lNoise(o, r, { dur: 1.05, type: 'lp', f: 220 + v * 30, brown: true, amp: (t) => asr(0.12, 0.7, 0.2)(t) * (0.6 + 0.4 * Math.abs(Math.sin(TAU * 3.3 * t))), gain: 1 }); lGrains(o, r, { dur: 1.0, count: 90, f: 900, amp: asr(0.1, 0.7, 0.2), gain: 0.35 }); } });
def('boulderRumble', { dur: 1.1, n: 2, peak: 0.65, rev: 0.2, gen(o, r, v) { lNoise(o, r, { dur: 1.05, type: 'lp', f: 140, brown: true, amp: (t) => Math.min(1, t / 0.8) * (t > 0.95 ? Math.max(0, 1 - (t - 0.95) / 0.1) : 1), gain: 1 }); lTone(o, { dur: 1.05, f: 46 * 2, wave: 'tri', amp: (t) => Math.min(1, t / 0.9) * (t > 0.95 ? Math.max(0, 1 - (t - 0.95) / 0.1) : 1) * 0.4, gain: 0.5 }); lGrains(o, r, { dur: 1.0, count: 60, f: 700, amp: (t) => t, gain: 0.3 }); } });
def('spikeRattle', { dur: 0.65, n: 2, peak: 0.45, gen(o, r, v) { let t = 0; for (let k = 0; t < 0.58; k++) { lModal(o, r, t, [[1820 + r() * 200, 0.012, 0.8], [2950 + r() * 300, 0.009, 0.5], [4350, 0.006, 0.3]], 0.4 + 0.6 * (t / 0.58)); t += 0.03 + r() * 0.03; } } });
def('spikeUp', { dur: 0.3, n: 2, peak: 0.7, rev: 0.1, gen(o, r, v) { lNoise(o, r, { dur: 0.05, type: 'hp', f: 3000, amp: ad(0.0005, 0.012), gain: 1 }); lModal(o, r, 0.003, [[1650 + v * 70, 0.06, 0.7], [2780, 0.045, 0.5], [4120, 0.03, 0.35], [6050, 0.02, 0.2]]); lTone(o, { dur: 0.05, f: (u) => 160 - 70 * u, amp: ad(0.001, 0.015), gain: 0.5 }); } });
def('fireVent', { dur: 1.45, n: 2, peak: 0.7, rev: 0.15, gen(o, r, v) { const e = asr(0.06, 1.05, 0.3); lNoise(o, r, { dur: 1.42, type: 'lp', f: 1300, amp: e, gain: 0.8 }); lNoise(o, r, { dur: 1.42, f: 380 + v * 30, Q: 0.8, amp: e, gain: 0.8 }); lGrains(o, r, { dur: 1.4, count: 170, f: 2600, amp: e, gain: 0.45 }); lTone(o, { dur: 0.12, f: (u) => 110 - 50 * u, amp: ad(0.002, 0.04), gain: 0.5 }); } });
def('logCreak', { dur: 0.65, n: 3, peak: 0.45, rev: 0.12, gen(o, r, v) { creak(o, r, 0, 0.62, 300 + v * 25, 1, 48); } });
def('logSwoosh', { dur: 0.65, n: 2, peak: 0.6, gen(o, r, v) { lNoise(o, r, { dur: 0.6, f: (u) => 260 + 520 * Math.sin(Math.PI * u), Q: 1.1, amp: (t) => Math.sin(Math.PI * Math.min(1, t / 0.6)) ** 2, gain: 1 }); lTone(o, { dur: 0.6, f: 75, amp: (t) => Math.sin(Math.PI * Math.min(1, t / 0.6)) ** 2, gain: 0.3 }); } });
def('block', { dur: 0.12, n: 3, peak: 0.55, gen(o, r, v) { lModal(o, r, 0, [[600 + v * 50, 0.025, 1], [1350 + v * 80, 0.015, 0.6], [2700, 0.008, 0.3]]); lNoise(o, r, { dur: 0.02, type: 'hp', f: 2000, amp: ad(0.0004, 0.004), gain: 0.6 }); } });

// ---- monster builder names (round 1)
def('alert', { dur: 0.18, n: 2, peak: 0.4, gen(o, r, v) { lTone(o, { dur: 0.06, f: midi(81) * (1 + v * 0.03), wave: 'sqr', amp: ad(0.002, 0.03), gain: 0.5 }); lTone(o, { t0: 0.07, dur: 0.09, f: midi(88) * (1 + v * 0.03), wave: 'sqr', amp: ad(0.002, 0.04), gain: 0.5 }); } });
def('monsterRise', { dur: 0.5, n: 3, peak: 0.5, gen(o, r, v) { lGrains(o, r, { dur: 0.45, count: 70, f: 900, amp: asr(0.1, 0.2, 0.15), gain: 0.8 }); lTone(o, { dur: 0.4, f: (u) => (110 + v * 8) * (1 + 1.4 * u), wave: 'tri', amp: asr(0.05, 0.25, 0.1), gain: 0.35 }); lTone(o, { t0: 0.36, dur: 0.06, f: (u) => 180 - 60 * u, amp: ad(0.001, 0.02), gain: 0.5 }); } });
def('goblinWind', { dur: 0.32, n: 3, peak: 0.5, gen(o, r, v) { yell(o, r, v, { dur: 0.22, f: 250, up: 0.15, fall: -0.2, F1: 650, F2: 1200, rasp: 0.3, gain: 0.6 }); creak(o, r, 0.02, 0.26, 380, 0.5, 60); } });
def('impCharge', { dur: 0.6, n: 2, peak: 0.45, rev: 0.15, gen(o, r, v) { lGrains(o, r, { dur: 0.58, count: 90, f: 2600, amp: (t) => Math.min(1, t / 0.5), gain: 0.6 }); lTone(o, { dur: 0.56, f: (u) => 220 * Math.pow(3, u) + v * 10, wave: 'tri', vib: [14, 0.03], amp: (t) => Math.min(1, t / 0.45) * (t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.06) : 1), gain: 0.3 }); } });
def('impThrow', { dur: 0.35, n: 3, peak: 0.55, gen(o, r, v) { whoosh(o, r, 600, 2200, 0.3, 1, 1.3, 0.015); lNoise(o, r, { dur: 0.25, type: 'lp', f: 1200, amp: ad(0.004, 0.06), gain: 0.5 }); } });
def('batFlyIn', { dur: 0.7, n: 2, peak: 0.45, gen(o, r, v) { lNoise(o, r, { dur: 0.66, f: 700 + v * 80, Q: 0.9, amp: (t) => asr(0.12, 0.4, 0.14)(t) * Math.max(0, Math.sin(TAU * 17 * t)) ** 2, gain: 1 }); batChirps(o, r); } });
def('wispCharge', { dur: 0.6, n: 2, peak: 0.4, rev: 0.3, gen(o, r, v) { lTone(o, { dur: 0.55, f: (u) => midi(69) * Math.pow(2, u), amp: (t) => Math.min(1, t / 0.4) * (t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.05) : 1), vib: [9, 0.01], gain: 0.5 }); lNoise(o, r, { dur: 0.55, type: 'hp', f: 5000, amp: (t) => Math.min(1, t / 0.5) * (t > 0.5 ? Math.max(0, 1 - (t - 0.5) / 0.05) : 1), gain: 0.12 }); } });
def('golemWake', { dur: 1.8, n: 1, peak: 0.85, rev: 0.4, pri: 1, gen(o, r) { lNoise(o, r, { dur: 1.7, type: 'lp', f: 180, brown: true, amp: asr(0.4, 0.9, 0.4), gain: 1 }); lGrains(o, r, { dur: 1.6, count: 260, f: 800, amp: asr(0.3, 0.9, 0.4), gain: 0.5 }); yell(o, r, 0, { dur: 0.9, f: 64, up: 0.35, vib: 6, F1: 400, F2: 850, rasp: 0.4, gain: 0.6 }); clacks(o, r, 0.9, 10, 0.7, 600, 0.3); } });
def('golemWind', { dur: 0.9, n: 2, peak: 0.6, rev: 0.2, gen(o, r, v) { lGrains(o, r, { dur: 0.85, count: 150, f: 700, amp: (t) => Math.min(1, t / 0.7), gain: 0.7 }); lTone(o, { dur: 0.85, f: (u) => 55 * (1 + 0.6 * u) + v * 3, wave: 'saw', amp: (t) => Math.min(1, t / 0.7) * (t > 0.8 ? Math.max(0, 1 - (t - 0.8) / 0.05) : 1), gain: 0.18 }); } });
def('shockwave', { dur: 0.9, n: 2, peak: 0.7, rev: 0.25, gen(o, r, v) { lNoise(o, r, { dur: 0.85, f: (u) => 900 * Math.pow(0.3, u), Q: 0.7, amp: ad(0.01, 0.25), gain: 1 }); lTone(o, { dur: 0.6, f: (u) => 60 - 20 * u, amp: ad(0.005, 0.2), gain: 0.6 }); } });
def('golemLift', { dur: 0.55, n: 2, peak: 0.6, rev: 0.15, gen(o, r, v) { lGrains(o, r, { dur: 0.5, count: 120, f: 650, amp: asr(0.08, 0.3, 0.1), gain: 0.8 }); yell(o, r, v, { dur: 0.35, f: 78, up: 0.2, F1: 420, F2: 880, rasp: 0.4, gain: 0.45 }); } });
def('boulderImpact', { dur: 0.7, n: 3, peak: 0.85, rev: 0.2, gen(o, r, v) { lNoise(o, r, { dur: 0.02, type: 'hp', f: 1500, amp: ad(0.0005, 0.006), gain: 1 }); lTone(o, { dur: 0.45, f: (u) => 80 * Math.pow(0.5, u), amp: ad(0.003, 0.12), gain: 1 }); lNoise(o, r, { dur: 0.6, type: 'lp', f: 500, amp: ad(0.004, 0.15), gain: 0.7 }); clacks(o, r, 0.05, 10, 0.5, 750 + v * 50, 0.4); } });
def('boulderBlock', { dur: 0.45, n: 3, peak: 0.7, rev: 0.15, gen(o, r, v) { clacks(o, r, 0, 8, 0.35, 650 + v * 60, 0.8); lTone(o, { dur: 0.2, f: (u) => 110 - 50 * u, amp: ad(0.002, 0.05), gain: 0.7 }); lNoise(o, r, { dur: 0.3, type: 'lp', f: 900, amp: ad(0.003, 0.07), gain: 0.4 }); } });
def('castCancel', { dur: 0.3, n: 2, peak: 0.4, gen(o, r, v) { lTone(o, { dur: 0.25, f: (u) => midi(74) * Math.pow(0.5, u) * (1 + v * 0.03), wave: 'tri', amp: ad(0.003, 0.07), gain: 0.5 }); lNoise(o, r, { dur: 0.25, type: 'hp', f: 3000, amp: ad(0.005, 0.06), gain: 0.4 }); } });
def('ventHiss', { dur: 0.7, n: 2, peak: 0.45, gen(o, r, v) { lNoise(o, r, { dur: 0.66, type: 'hp', f: (u) => 2500 + 2500 * u + v * 200, Q: 0.8, amp: asr(0.08, 0.45, 0.12), gain: 1 }); lGrains(o, r, { dur: 0.6, count: 40, f: 3000, amp: (t) => t, gain: 0.3 }); } });
// ---- round 2 (fixer G): take-skill confirm, weave chime, weakness / resist accents, freeze crack, power-4 ring, log tick
def('skillTake', { dur: 0.32, n: 1, peak: 0.5, ui: true, rev: 0.15, gen(o, r) { lTone(o, { dur: 0.04, f: midi(76), wave: 'sqr', amp: ad(0.001, 0.015), gain: 0.5 }); lTone(o, { t0: 0.045, dur: 0.06, f: midi(83), wave: 'tri', amp: ad(0.001, 0.03), gain: 0.8 }); bell(o, r, 0.08, midi(88), 0.25, 0.5); } });
def('weave', { dur: 0.6, n: 2, peak: 0.5, rev: 0.35, gen(o, r, v) { bell(o, r, 0, midi(90 + v * 2), 0.4, 0.6); bell(o, r, 0.055, midi(97 + v * 2), 0.45, 0.5); lNoise(o, r, { dur: 0.35, type: 'hp', f: 7000, amp: asr(0.01, 0.1, 0.22), gain: 0.06 }); } });
def('weakHit', { dur: 0.22, n: 3, peak: 0.6, rev: 0.08, gen(o, r, v) { lModal(o, r, 0, [[2650 + v * 120, 0.05, 0.8], [3980 + v * 150, 0.035, 0.5], [5300, 0.02, 0.3]]); lNoise(o, r, { dur: 0.03, type: 'hp', f: 2500, amp: ad(0.0005, 0.008), gain: 0.7 }); lTone(o, { dur: 0.09, f: (u) => 200 - 90 * u, wave: 'sqr', drive: 2, amp: ad(0.001, 0.025), gain: 0.35 }); } });
def('resistHit', { dur: 0.16, n: 2, peak: 0.45, gen(o, r, v) { lTone(o, { dur: 0.1, f: (u) => 120 - 40 * u + v * 6, amp: ad(0.001, 0.03), gain: 0.8 }); lNoise(o, r, { dur: 0.06, type: 'lp', f: 600, amp: ad(0.001, 0.015), gain: 0.5 }); } });
def('freeze', { dur: 0.6, n: 2, peak: 0.7, rev: 0.25, gen(o, r, v) { lGrains(o, r, { dur: 0.22, count: 60, f: 4200, Q: 1.2, front: 2.2, amp: (t) => Math.exp(-t / 0.08), gain: 0.8 }); for (let i = 0; i < 5; i++) lModal(o, r, r() * 0.12, [[2200 + r() * 2600, 0.04, 0.4], [5200 + r() * 1500, 0.02, 0.2]]); lModal(o, r, 0.02, [[1640 + v * 80, 0.2, 0.5], [2470, 0.14, 0.35]]); lTone(o, { dur: 0.07, f: (u) => 140 - 60 * u, amp: ad(0.001, 0.02), gain: 0.5 }); } });
def('powerRing', { dur: 0.5, n: 2, peak: 0.55, rev: 0.2, gen(o, r, v) { lNoise(o, r, { dur: 0.42, f: (u) => 700 + 3200 * u, Q: 1.3, amp: ad(0.01, 0.12), gain: 0.9 }); [74, 81, 86].forEach((m, i) => bell(o, r, 0.02 + i * 0.03, midi(m + v), 0.3, 0.3)); lTone(o, { dur: 0.1, f: (u) => 150 - 70 * u, amp: ad(0.001, 0.03), gain: 0.5 }); } });
def('powerMax', { dur: 1.2, n: 1, peak: 0.65, rev: 0.4, gen(o, r) { lTone(o, { dur: 0.5, f: (u) => 150 * Math.pow(6, u), wave: 'saw', amp: asr(0.02, 0.32, 0.14), gain: 0.22 }); [62, 69, 74, 78, 81, 86].forEach((m, i) => bell(o, r, 0.05 + i * 0.05, midi(m + 12), 0.7, 0.45)); lNoise(o, r, { t0: 0.3, dur: 0.7, type: 'hp', f: 5000, amp: asr(0.03, 0.3, 0.35), gain: 0.1 }); } });
def('logTick', { dur: 0.16, n: 2, peak: 0.45, rev: 0.08, gen(o, r, v) { lModal(o, r, 0, [[880 + v * 40, 0.02, 1], [1930, 0.012, 0.5]]); lModal(o, r, 0.07, [[1180 + v * 40, 0.02, 0.8], [2600, 0.01, 0.4]]); } });
// monster traits (round 2b): imp ember skin burns a sword-wielder, wisp static discharge (0.45 s charge, then a 2 u zap)
def('emberBurn', { dur: 0.4, n: 2, peak: 0.6, rev: 0.1, gen(o, r, v) { lNoise(o, r, { dur: 0.32, type: 'hp', f: (u) => 3000 - 1800 * u + v * 150, Q: 0.9, amp: ad(0.004, 0.09), gain: 0.8 }); lGrains(o, r, { dur: 0.35, count: 55, f: 2600, front: 1.6, amp: (t) => Math.exp(-t / 0.12), gain: 0.6 }); lTone(o, { dur: 0.08, f: (u) => 180 - 70 * u, amp: ad(0.001, 0.02), gain: 0.4 }); } });
def('staticCharge', { dur: 0.47, n: 2, peak: 0.45, rev: 0.15, gen(o, r, v) { lTone(o, { dur: 0.45, f: (u) => (180 + v * 12) * Math.pow(4, u), wave: 'saw', vib: [38, 0.04], amp: (t) => Math.min(1, t / 0.4) * (t > 0.43 ? Math.max(0, 1 - (t - 0.43) / 0.03) : 1), gain: 0.25 }); lGrains(o, r, { dur: 0.45, count: 80, f: 5200, Q: 1.4, amp: (t) => Math.min(1, t / 0.45), gain: 0.4 }); } });
def('staticZap', { dur: 0.3, n: 3, peak: 0.7, rev: 0.12, gen(o, r, v) { lNoise(o, r, { dur: 0.05, type: 'hp', f: 3500, amp: ad(0.0005, 0.012), gain: 1 }); for (let i = 0; i < 7; i++) lTone(o, { t0: r() * 0.12, dur: 0.025, f: 1800 + r() * 2600, wave: 'sqr', amp: ad(0.001, 0.008), gain: 0.35 }); lTone(o, { dur: 0.12, f: (u) => 120 - 50 * u + v * 5, wave: 'sqr', drive: 2, amp: ad(0.001, 0.04), gain: 0.5 }); } });
function batChirps(o, r) { for (let i = 0; i < 4; i++) lTone(o, { t0: 0.1 + i * 0.13 + r() * 0.04, dur: 0.04, f: (u) => 4200 - 1200 * u, amp: ad(0.003, 0.012), gain: 0.25 }); }

// Music drum buffers (rendered with the same DSP).
def('m_kick', { dur: 0.35, n: 1, peak: 0.9, gen(o) { lTone(o, { dur: 0.33, f: (u) => 48 + 110 * Math.exp(-u * 9), amp: ad(0.001, 0.12), gain: 1 }); lTone(o, { dur: 0.33, f: (u) => 96 + 220 * Math.exp(-u * 9), amp: ad(0.001, 0.05), gain: 0.35 }); } });
def('m_hat', { dur: 0.08, n: 3, peak: 0.5, gen(o, r) { lNoise(o, r, { dur: 0.07, type: 'hp', f: 6500, amp: ad(0.0005, 0.018), gain: 1 }); } });
def('m_tom', { dur: 0.5, n: 2, peak: 0.85, gen(o, r, v) { lTone(o, { dur: 0.45, f: (u) => 88 + 50 * Math.exp(-u * 6) + v * 4, amp: ad(0.002, 0.16), gain: 1 }); lTone(o, { dur: 0.45, f: (u) => 176 + 90 * Math.exp(-u * 6), amp: ad(0.002, 0.06), gain: 0.3 }); lNoise(o, r, { dur: 0.06, f: 1200, amp: ad(0.0006, 0.012), gain: 0.4 }); } });
def('m_shaker', { dur: 0.1, n: 3, peak: 0.4, gen(o, r) { lGrains(o, r, { dur: 0.09, count: 40, f: 5200, Q: 0.8, amp: (t) => Math.sin(Math.PI * Math.min(1, t / 0.09)), gain: 1 }); } });

// Aliases (names used by the foundation and other builders) → recipe name. 'step' picks a surface at runtime.
const ALIAS = { archerDraw: 'archerAim', golemThrow: 'boulderThrow', slashHit: 'windHit', fireImpact: 'fireHit', iceImpact: 'iceHit', windImpact: 'windHit', slashBlock: 'block', logWhoosh: 'logSwoosh', logHit: 'hitHeavy', fireRoar: 'fireVent', boulderBreak: 'boulderBlock', boulderLand: 'boulderImpact', boulderCrush: 'boulderImpact', swingHit: 'hit', arrowShoot: 'bowRelease', arrowThunk: 'arrowLand', castStart: 'castCharge', skillPickup: 'skillGet', uiSelect: 'uiClick', monsterHurt: 'hit', monsterDie: 'kill',
  takeSkill: 'skillTake', skillConfirm: 'skillTake', pickConfirm: 'skillTake', weaveChime: 'weave', weaveHit: 'weave', weakAccent: 'weakHit', weakness: 'weakHit', hitWeak: 'weakHit', resist: 'resistHit', hitResist: 'resistHit', freezeCrack: 'freeze', iceFreeze: 'freeze', frozen: 'freeze', ringBurst: 'powerRing', emberSkin: 'emberBurn', heroBurn: 'emberBurn', wispStatic: 'staticCharge', staticRing: 'staticCharge', wispZap: 'staticZap', staticDischarge: 'staticZap', ringCast: 'powerRing', power4: 'powerMax', powerLevel4: 'powerMax' };
const HERO_SOUNDS = new Set(['skillTake', 'powerRing', 'powerMax', 'swing', 'swing2', 'roll', 'step', 'hurt', 'death', 'bowDraw', 'bowRelease', 'castCharge', 'castRelease', 'windSlash', 'potion', 'power', 'skillGet', 'skillLost', 'coin', 'respawn', 'win']);
export const SFX_NAMES = [...Object.keys(S).filter((k) => !k.startsWith('m_') && !k.startsWith('step_') && k !== 'coinNote'), 'step', 'coin', ...Object.keys(ALIAS)];

// Buffers: name → [Float32Array per variant], rendered on demand.
const RAW = new Map();
function render(name, v) {
  const d = S[name], rng = mulberry32((hashStr(name) * 31 + v * 7919 + 13) >>> 0), out = new Float32Array(N(d.dur));
  d.gen(out, rng, v);
  let b = d.post ? d.post(out) : out;
  if (d.loop) { let m = 0; for (const x of b) m = Math.max(m, Math.abs(x)); const k = d.peak / (m || 1); for (let i = 0; i < b.length; i++) b[i] *= k; }
  else finish(b, d.peak);
  return b;
}
function hashStr(s) { let h = 0; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h >>> 0; }
/** Render one variant offline (tests and the recording tool use this; no AudioContext needed). */
export function synthOffline(name, v = 0) { name = ALIAS[name] || name; if (name === 'step') name = 'step_dirt'; if (name === 'coin') name = 'coinNote'; return S[name] ? { sr: SR, data: render(name, v % S[name].n) } : null; }
const BUF = new Map();
function buffers(name) {
  let b = BUF.get(name); if (b) return b;
  const d = S[name]; if (!d || !AU.ctx) return null;
  b = [];
  for (let v = 0; v < d.n; v++) { const data = render(name, v), ab = AU.ctx.createBuffer(1, data.length, SR); ab.copyToChannel(data, 0); b.push(ab); }
  BUF.set(name, b); return b;
}
// Background warm-up after the first gesture: ~6 ms slices so the page never hitches (§7).
function warmUp() {
  const names = Object.keys(S).filter((k) => !BUF.has(k));
  const step = () => { const t0 = performance.now(); while (names.length && performance.now() - t0 < 6) buffers(names.shift()); if (names.length) setTimeout(step, 12); };
  setTimeout(step, 30);
}

// =========================================================================================== graph
let gov = null, master, comp, limiter, busSfx, busMusic, busAmb, musicLP, revIn, conv;
const voices = new Map();                       // governor id → { src, g }
const loops = new Map();                        // loop name → { src, g, f }
function makeIR(ctx, sec = 1.8) {
  const n = Math.round(ctx.sampleRate * sec), ir = ctx.createBuffer(2, n, ctx.sampleRate), rng = mulberry32(777);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) { const t = i / ctx.sampleRate, k = 0.5 - 0.42 * (t / sec); lp += (rng() * 2 - 1 - lp) * k; d[i] = lp * (1 - Math.exp(-t * 60)) * Math.exp(-t * 3.1); }
  }
  return ir;
}
function softClip(ctx) {
  const ws = ctx.createWaveShaper(), n = 2048, c = new Float32Array(n), k = 1.5, ceil = 0.89, t = Math.tanh(k);
  for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = ceil * Math.tanh(k * x) / t; }
  ws.curve = c; ws.oversample = '2x'; return ws;
}
export function initAudio() {
  if (AU.ready || !G.flags.audio) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = AU.ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;
    comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 3; comp.attack.value = 0.012; comp.release.value = 0.2;
    limiter = softClip(ctx);
    master.connect(comp); comp.connect(limiter); limiter.connect(ctx.destination);
    busSfx = ctx.createGain(); busSfx.gain.value = 0.9; busSfx.connect(master);
    busMusic = ctx.createGain(); busMusic.gain.value = 0.4; musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 12000; busMusic.connect(musicLP); musicLP.connect(master);
    busAmb = ctx.createGain(); busAmb.gain.value = AMB_GAIN; busAmb.connect(master);
    revIn = ctx.createGain(); revIn.gain.value = 1; conv = ctx.createConvolver(); conv.buffer = makeIR(ctx); const revOut = ctx.createGain(); revOut.gain.value = 0.5;
    revIn.connect(conv); conv.connect(revOut); revOut.connect(master);
    gov = new SfxGovernor({ now: () => ctx.currentTime, maxVoices: 14 });
    AU.ready = true;
    try { AU.muted = localStorage.getItem('sunsetPass.mute') === '1'; } catch (e) { /* storage blocked */ }
    master.gain.setTargetAtTime(AU.muted ? 0 : 0.85, ctx.currentTime + 0.05, 0.25);      // slow fade-in outside any loop
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    initAmbience(); initMusic(); warmUp();
    bus.on('cast', (e) => { if (e.phase === 'start') sfx('castCharge', G.hero ? G.hero.x : 0, G.hero ? G.hero.z : 0); else stopSfx('castCharge', 0.06); });
    bus.on('respawn', () => { stopSfx('castCharge', 0.05); });
    // round 2: accents from the hit payload (game code may also call these names; SPACING keeps one)
    bus.on('hit', (e) => {
      if (!e || !e.amount || e.source === 'trap' || e.kind === 'boulder') return;
      const x = e.x !== undefined ? e.x : 0, z = e.z !== undefined ? e.z : 0;
      if (e.weave) sfx('weave', x, z);
      if (e.mult >= 1.3) sfx('weakHit', x, z, { gain: 0.8 }); else if (e.mult > 0 && e.mult <= 0.7) sfx('resistHit', x, z, { gain: 0.7 });
    });
    bus.on('freeze', (e) => sfx('freeze', e && e.x !== undefined ? e.x : 0, e && e.z !== undefined ? e.z : 0));
    bus.on('take', (e) => sfx('skillTake', 0, 0, { ui: true, pitch: e && e.dup ? 0.9 : 1 }));
    // power 4: every attack radiates; one ring burst per swing / spell release (the bow has no bus event yet)
    bus.on('bowRelease', (e) => { if (e && e.ring && G.hero) sfx('powerRing', G.hero.x, G.hero.z, { gain: 0.7 }); });
    bus.on('swing', () => { if (G.power >= 4 && G.hero) sfx('powerRing', G.hero.x, G.hero.z, { gain: 0.7 }); });
    bus.on('cast', (e) => { if (e && e.phase === 'release' && G.power >= 4 && G.hero) sfx('powerRing', G.hero.x, G.hero.z, { gain: 0.8 }); });
    bus.on('pickup', (e) => { if (e && e.kind === 'power' && G.power >= 4) sfx('powerMax', 0, 0, { ui: true }); });
    bus.on('bossPhase', (e) => { if (e.phase === 'dead') MUS.bossOn = false; else MUS.bossOn = true; });
  } catch (e) { AU.ready = false; console.warn('audio off:', e); }
}

// =========================================================================================== one-shots
const SPACING = { step: 0.07, coin: 0.06, blip: 0.045, slimeHop: 0.09, hit: 0.035, arrowLand: 0.05, block: 0.05, golemStep: 0.12,
  weave: 0.12, weakHit: 0.06, emberBurn: 0.15, staticZap: 0.08, resistHit: 0.06, freeze: 0.08, powerRing: 0.1, skillTake: 0.15, powerMax: 0.5 };   // also dedupes when game code and the bus hook below both ask
const lastAt = new Map();
let stepFoot = 0, coinChain = 0, coinLast = -9;
function listener() { const h = G.hero; return h ? h : { x: 0, z: 0 }; }
/** Distance gain and pan from the hero: full within 4 u, silent past ~30 u; pan from the screen-right offset, halved. */
function spatial(x, z) {
  const L = listener(), dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz);
  const g = Math.pow(1 - sat((d - 4) / 26), 2.2), right = (dx - dz) * SQ;
  return { g, pan: clamp(right / 14, -1, 1) * 0.5, d };
}
function surfaceAt(x, z) {
  const W = G.world; if (!W) return 'dirt';
  const a = -(x + z) * SQ, b = (x - z) * SQ, br = W.bridge;
  if (br && a > br.a0 && a < br.a1 && Math.abs(b) < br.b1 + 0.3) return 'wood';
  if (a > 166 && Math.abs(b) < 12.6) return 'stone';
  if ((a > -6 && a < 8) || (a > 111 && a < 131) || (a > 160 && a < 170)) { const n = W.nearestAB ? W.nearestAB(a, b) : null; if (!n || n.d < 2.7) return 'stone'; }
  return 'dirt';
}
function chordNow() { return MUS.chordAt ? MUS.chordAt(AU.ctx.currentTime) : [62, 66, 69]; }

/** One-shot sound at a world position. opts { gain, pitch, detail, gesture, surface, ui, priority }.
 * Returns a handle { id, stop(fade) } or null (dropped, unknown, before the first gesture). */
export function sfx(name, x = 0, z = 0, opts = {}) {
  AU.requested++;
  AU.last.push(name); if (AU.last.length > 24) AU.last.shift();
  if (!AU.ready || !AU.ctx) return null;
  try { return play(name, x, z, opts); } catch (e) { if (AU.errors++ < 5) console.warn('[sfx]', name, e); return null; }
}
function play(name0, x, z, o) {
  const ctx = AU.ctx, now = ctx.currentTime;
  let name = ALIAS[name0] || name0, rate = fin(o.pitch, 1), gainK = fin(o.gain, 1), extra = null;
  // per-name spacing before anything else (floods)
  const sp = SPACING[name]; if (sp) { const la = lastAt.get(name); if (la !== undefined && now - la < sp) return null; lastAt.set(name, now); }
  if (name === 'step') {
    const srf = o.surface || surfaceAt(x, z); name = 'step_' + srf; stepFoot ^= 1;
    rate *= stepFoot ? 1 : 0.94; extra = { panBias: stepFoot ? 0.08 : -0.08 }; gainK *= srf === 'wood' ? 1.1 : 1;
  } else if (name === 'coin') {
    // chord-tuned rising pair; quick chains climb through the chord (§13)
    coinChain = now - coinLast < 0.6 ? Math.min(coinChain + 1, 7) : 0; coinLast = now;
    const ch = chordNow(), tones = []; for (let oc = 0; oc < 3; oc++) for (const m of ch) tones.push(m + 12 * oc);
    tones.sort((p, q) => p - q); const base = tones.findIndex((m) => m >= 79);                 // around G5 and up
    const m1 = tones[Math.min(tones.length - 2, base + coinChain)], m2 = tones[Math.min(tones.length - 1, base + coinChain + 1)];
    const r1 = midi(m1) / 1000, r2 = midi(m2) / 1000;
    const h1 = voice('coinNote', x, z, { gain: 0.55 * gainK, rate: r1, detail: true, ui: o.ui });
    voice('coinNote', x, z, { gain: 0.6 * gainK, rate: r2, detail: true, delay: 0.065, ui: o.ui, govName: 'coinNote2' });
    return h1;
  }
  const d = S[name];
  if (!d) { if (!AU.unknown.has(name0)) { AU.unknown.add(name0); console.info(`[audio] no sound named "${name0}" (silent)`); } return null; }
  if (d.loop) return startLoop(name, x, z, { gain: gainK });
  return voice(name, x, z, { gain: gainK * d.gain, rate, detail: o.detail !== undefined ? o.detail : d.detail, gesture: o.gesture, ui: o.ui || d.ui || (x === 0 && z === 0 && !HERO_SOUNDS.has(name)), priority: o.priority || d.pri, extra });
}
function voice(name, x, z, o) {
  const ctx = AU.ctx, d = S[name], bufs = buffers(name); if (!bufs) return null;
  const sp = o.ui ? { g: 1, pan: 0 } : spatial(x, z);
  if (sp.g < 0.01) return null;
  const req = gov.request({ name: o.govName || name, gain: o.gain * sp.g, dur: bufs[0].duration / (o.rate || 1), detail: !!o.detail, gesture: o.gesture == null ? undefined : o.gesture, priority: o.priority || 0 });
  if (!req) return null;
  if (req.steal != null) { const v = voices.get(req.steal); if (v) { try { v.g.gain.setTargetAtTime(0, ctx.currentTime, 0.005); v.src.stop(ctx.currentTime + 0.03); } catch (e) { /* gone */ } voices.delete(req.steal); } }
  const src = ctx.createBufferSource(); src.buffer = bufs[gov.pickVariant(name, bufs.length)];
  src.playbackRate.value = clamp(fin((o.rate || 1) * req.pitch, 1), 0.25, 4);
  const g = ctx.createGain(); g.gain.value = clamp(fin(req.gain, 0), 0, 2);
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  src.connect(g);
  if (pan) { pan.pan.value = clamp(fin(sp.pan + (o.extra && o.extra.panBias || 0), 0), -1, 1); g.connect(pan); pan.connect(busSfx); } else g.connect(busSfx);
  if (d.rev > 0) { const s = ctx.createGain(); s.gain.value = d.rev; (pan || g).connect(s); s.connect(revIn); }
  const t = ctx.currentTime + req.delay + (o.delay || 0);
  src.start(t);
  voices.set(req.id, { src, g });
  src.onended = () => { voices.delete(req.id); try { src.disconnect(); g.disconnect(); if (pan) pan.disconnect(); } catch (e) { /* ignore */ } };
  AU.played++;
  return { id: req.id, name, stop: (f = 0.04) => { try { g.gain.setTargetAtTime(0, ctx.currentTime, f / 3); src.stop(ctx.currentTime + f + 0.02); } catch (e) { /* ignore */ } } };
}
function startLoop(name, x, z, o) {
  const ctx = AU.ctx; let L = loops.get(name);
  if (L) return L.handle;
  const bufs = buffers(name); if (!bufs) return null;
  const src = ctx.createBufferSource(); src.buffer = bufs[0]; src.loop = true; src.playbackRate.value = 0.85;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.9;
  const g = ctx.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.5 * (o.gain || 1) * S[name].gain, ctx.currentTime, 0.08);
  const s = ctx.createGain(); s.gain.value = S[name].rev;
  src.connect(f); f.connect(g); g.connect(busSfx); g.connect(s); s.connect(revIn);
  src.start();
  L = { src, g, f, s, t0: ctx.currentTime, base: 0.5 * (o.gain || 1) * S[name].gain };
  L.handle = { name, loop: true, stop: (fd) => stopSfx(name, fd) };
  loops.set(name, L); AU.played++;
  return L.handle;
}
/** Stop a loop by name (e.g. 'castCharge') or a handle returned by sfx(). */
export function stopSfx(h, fade = 0.06) {
  if (!AU.ctx) return;
  if (h && typeof h === 'object' && !h.loop) { h.stop(fade); return; }
  const name = typeof h === 'string' ? (ALIAS[h] || h) : h && h.name, L = loops.get(name); if (!L) return;
  const t = AU.ctx.currentTime;
  try { L.g.gain.cancelScheduledValues(t); L.g.gain.setTargetAtTime(0, t, Math.max(0.005, fade / 3)); L.src.stop(t + fade + 0.05); } catch (e) { /* ignore */ }
  loops.delete(name);
}

// =========================================================================================== ambience (live graph)
const AMB = { on: false, birdT: 2, nodes: {} }, AMB_GAIN = 0.18;     // ambience sits ~8–10 dB under the music
function noiseLoop(ctx, sec, seed, kind = 'pink') {
  const n = Math.round(SR * sec), a = new Float32Array(n), r = mulberry32(seed);
  let b0 = 0, b1 = 0, b2 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (kind === 'brown') { br = (br + 0.02 * w) / 1.02; a[i] = br * 3.5; }
    else { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; a[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
  }
  const L = loopify(a, 0.4), ab = ctx.createBuffer(1, L.length, SR); ab.copyToChannel(L, 0); return ab;
}
function waterLoop(ctx) {                    // babbling stream: bubble chirps over a band-passed bed, flat level
  const sec = 6.4, n = N(sec + 0.4), a = new Float32Array(n), r = mulberry32(4242);
  lNoise(a, r, { dur: sec + 0.4, f: 900, Q: 0.6, gain: 0.35 });
  lNoise(a, r, { dur: sec + 0.4, type: 'hp', f: 2500, gain: 0.12 });
  for (let k = 0; k < 420; k++) { const t = r() * (sec + 0.3), f0 = 300 + r() * 900; chirp(a, r, t, f0, f0 * (1.4 + r() * 0.8), 0.02 + r() * 0.05, 0.08 + 0.2 * r() * r()); }
  const L = loopify(a, 0.4); let m = 0; for (const x of L) m = Math.max(m, Math.abs(x)); for (let i = 0; i < L.length; i++) L[i] *= 0.7 / m;
  const ab = ctx.createBuffer(1, L.length, SR); ab.copyToChannel(L, 0); return ab;
}
function insectLoop(ctx) {                   // crickets: pulse trains at a few pitches, many overlapping so the level stays flat
  const sec = 4.7, n = N(sec + 0.3), a = new Float32Array(n), r = mulberry32(99);
  for (const f of [4300, 4650, 5100, 3900]) {
    let t = r() * 0.4; const per = 0.38 + r() * 0.25, g = 0.12 + r() * 0.1;
    while (t < sec + 0.25) { for (let p = 0; p < 3 + (r() < 0.5 ? 1 : 0); p++) lTone(a, { t0: t + p * 0.032, dur: 0.018, f: f * (1 + (r() - 0.5) * 0.01), amp: (tt) => Math.sin(Math.PI * Math.min(1, tt / 0.018)), gain: g }); t += per * (0.85 + r() * 0.3); }
  }
  const L = loopify(a, 0.3); let m = 0; for (const x of L) m = Math.max(m, Math.abs(x)); for (let i = 0; i < L.length; i++) L[i] *= 0.6 / m;
  const ab = ctx.createBuffer(1, L.length, SR); ab.copyToChannel(L, 0); return ab;
}
function loopNode(buf, rate = 1) { const s = AU.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; return s; }
function initAmbience() {
  const ctx = AU.ctx, A = AMB.nodes;
  const pink = noiseLoop(ctx, 9.3, 11), brown = noiseLoop(ctx, 7.1, 12, 'brown');
  // wind: two band-passes on two loops of different length (the period hides), frequency drifting slowly
  A.windSrc = loopNode(pink, 0.63); A.windBP = ctx.createBiquadFilter(); A.windBP.type = 'bandpass'; A.windBP.frequency.value = 500; A.windBP.Q.value = 0.8;
  A.windG = ctx.createGain(); A.windG.gain.value = 0;
  A.windSrc.connect(A.windBP); A.windBP.connect(A.windG); A.windG.connect(busAmb);
  A.lowSrc = loopNode(brown, 1); A.lowLP = ctx.createBiquadFilter(); A.lowLP.type = 'lowpass'; A.lowLP.frequency.value = 260; A.lowG = ctx.createGain(); A.lowG.gain.value = 0;
  A.lowSrc.connect(A.lowLP); A.lowLP.connect(A.lowG); A.lowG.connect(busAmb);
  A.howlSrc = loopNode(pink, 1.11); A.howlBP = ctx.createBiquadFilter(); A.howlBP.type = 'bandpass'; A.howlBP.frequency.value = 900; A.howlBP.Q.value = 9; A.howlG = ctx.createGain(); A.howlG.gain.value = 0;
  A.howlSrc.connect(A.howlBP); A.howlBP.connect(A.howlG); A.howlG.connect(busAmb);
  // stream by distance
  A.waterSrc = loopNode(waterLoop(ctx), 1); A.waterG = ctx.createGain(); A.waterG.gain.value = 0; A.waterSrc.connect(A.waterG); A.waterG.connect(busAmb);
  // insects in the meadow
  A.bugSrc = loopNode(insectLoop(ctx), 1); A.bugG = ctx.createGain(); A.bugG.gain.value = 0; A.bugSrc.connect(A.bugG); A.bugG.connect(busAmb);
  const t = ctx.currentTime + 0.05;
  for (const k of ['windSrc', 'lowSrc', 'howlSrc', 'waterSrc', 'bugSrc']) A[k].start(t, Math.random() * 2);
  AMB.on = true; AMB.rng = mulberry32(G.seed ^ 0xb1d);
  // ambience/music parameter timer at 10 Hz, independent of the frame loop (§2)
  AMB.timer = setInterval(() => { try { tickAmbience(); tickMusic(); } catch (e) { if (AU.errors++ < 5) console.warn('[audio tick]', e); } }, 100);
}
const ambLevels = { wind: 0, water: 0, bugs: 0, howl: 0 };
function tickAmbience() {
  if (!AMB.on || AU.ctx.state !== 'running') return;
  const ctx = AU.ctx, A = AMB.nodes, t = ctx.currentTime, h = G.hero;
  const x = h ? h.x : 0, z = h ? h.z : 0, y = h ? h.y : 0, a = -(x + z) * SQ;
  // wind: always there, stronger and with a howl up the hill
  const hill = sat((y - 1) / 6), wf = 380 + 260 * Math.sin(t * 0.11) + 140 * Math.sin(t * 0.047 + 1.3);
  A.windBP.frequency.setTargetAtTime(fin(wf, 500), t, 0.8); A.windBP.Q.setTargetAtTime(0.7 + 0.4 * Math.sin(t * 0.07) ** 2, t, 1);
  ambLevels.wind = 0.55 + 0.35 * hill; A.windG.gain.setTargetAtTime(ambLevels.wind * 0.5, t, 1.2);
  A.lowG.gain.setTargetAtTime(0.08 + 0.08 * hill, t, 1.2);
  A.howlBP.frequency.setTargetAtTime(fin(780 + 300 * Math.sin(t * 0.09 + 0.4), 800), t, 1);
  ambLevels.howl = hill * (0.5 + 0.5 * Math.sin(t * 0.13) ** 2); A.howlG.gain.setTargetAtTime(ambLevels.howl * 0.12, t, 1.5);
  // stream: continuous distance to the water across the road (STREAM at a = 60, half-width 3.3)
  const dw = Math.max(0, Math.abs(a - 60) - 3.3); ambLevels.water = 1 / (1 + (dw / 7) ** 2) * (dw < 45 ? 1 : 0);
  A.waterG.gain.setTargetAtTime(ambLevels.water * 0.55, t, 0.5);
  // insects: the meadow (before the stream), fading out into the pine wood
  ambLevels.bugs = 1 - sat((a - 46) / 18); A.bugG.gain.setTargetAtTime(ambLevels.bugs * 0.16, t, 1.0);
  // birds by day: sparse seeded groups in the meadow and the wood, fewer on the hill and at the temple
  AMB.birdT -= 0.1;
  if (AMB.birdT <= 0) {
    const r = AMB.rng, place = a < 120 ? 1 : a < 165 ? 0.45 : 0.25;
    AMB.birdT = (2.5 + r() * 6) / place;
    if (G.phase === 'play' || G.phase === 'title') birdGroup(r, t + 0.05, place);
  }
}
function birdGroup(r, t0, k) {
  const ctx = AU.ctx, n = 2 + Math.floor(r() * 4), kind = Math.floor(r() * 3), pan = (r() * 2 - 1) * 0.7, f0 = 2600 + r() * 1800, g0 = (0.05 + r() * 0.05) * k;
  const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(busAmb); const sendG = ctx.createGain(); sendG.gain.value = 0.35; p.connect(sendG); sendG.connect(revIn);
  let t = t0;
  for (let i = 0; i < n; i++) {
    const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    const dur = kind === 0 ? 0.08 + r() * 0.06 : kind === 1 ? 0.18 + r() * 0.1 : 0.05;
    const f = f0 * (1 + (r() - 0.5) * 0.15);
    o.frequency.setValueAtTime(f, t);
    if (kind === 0) o.frequency.exponentialRampToValueAtTime(f * 1.35, t + dur);
    else if (kind === 1) { o.frequency.exponentialRampToValueAtTime(f * 0.7, t + dur); }
    else o.frequency.exponentialRampToValueAtTime(f * 1.15, t + dur);
    lfo.frequency.value = kind === 1 ? 26 + r() * 14 : 0.1; lg.gain.value = kind === 1 ? f * 0.06 : 0; lfo.connect(lg); lg.connect(o.frequency);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(g0, t + 0.01); g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.2);
    o.connect(g); g.connect(p); o.start(t); lfo.start(t); o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
    t += dur + 0.04 + r() * 0.12;
  }
  setTimeout(() => { try { p.disconnect(); sendG.disconnect(); } catch (e) { /* ignore */ } }, (t - AU.ctx.currentTime + 1) * 1000);
}

// =========================================================================================== music (one beat clock)
const BPM = 100, BEAT = 60 / BPM, BAR = BEAT * 4, STEP = BEAT / 4;
const PROG = {
  major: [[62, 66, 69], [59, 62, 66], [55, 59, 62], [57, 61, 64], [62, 66, 69], [59, 62, 66], [52, 55, 59], [57, 61, 64]],   // D Bm G A D Bm Em A
  minor: [[59, 62, 66], [55, 59, 62], [57, 61, 64], [54, 57, 61], [59, 62, 66], [55, 59, 62], [52, 55, 59], [54, 57, 61]],   // Bm G A F#m Bm G Em F#m
};
const PENTA = [62, 64, 66, 69, 71];       // D E F# A B
const LAYERS = ['pad', 'pluck', 'bass', 'arp', 'drums', 'taiko'];
const MIX = {
  calm: { pad: 0.5, pluck: 0.55, bass: 0.22, arp: 0, drums: 0, taiko: 0 },
  fight: { pad: 0.42, pluck: 0.3, bass: 0.5, arp: 0.3, drums: 0.62, taiko: 0.15 },
  boss: { pad: 0.5, pluck: 0.12, bass: 0.6, arp: 0.28, drums: 0.55, taiko: 0.75 },
  dead: { pad: 0.35, pluck: 0, bass: 0.15, arp: 0, drums: 0, taiko: 0 },
  win: { pad: 0.45, pluck: 0.4, bass: 0.2, arp: 0, drums: 0, taiko: 0 },
  title: { pad: 0.5, pluck: 0.35, bass: 0.1, arp: 0, drums: 0, taiko: 0 },
};
const MUS = { t0: 0, step: 0, state: 'calm', pending: 'calm', want: 'calm', forced: null, forcedUntil: 0, lastFight: -99, gains: {}, layerG: {}, chordAt: null, mode: 'major', barMode: [] };
function initMusic() {
  const ctx = AU.ctx;
  for (const k of LAYERS) { const g = ctx.createGain(); g.gain.value = 0; g.connect(busMusic); MUS.layerG[k] = g; MUS.gains[k] = 0; }
  const send = ctx.createGain(); send.gain.value = 0.4; MUS.layerG.pad.connect(send); MUS.layerG.pluck.connect(send); send.connect(revIn);
  MUS.t0 = ctx.currentTime + 0.25; MUS.step = 0;
  MUS.chordAt = (t) => { const bar = Math.max(0, Math.floor((t - MUS.t0) / BAR)); const mode = MUS.barMode[bar % 64] || MUS.mode; return PROG[mode][bar % 8]; };
  applyMix(MUS.state, MUS.t0, 1.5);
}
function applyMix(state, t, tau) {
  const m = MIX[state] || MIX.calm;
  for (const k of LAYERS) { MUS.gains[k] = m[k]; MUS.layerG[k].gain.setTargetAtTime(m[k], t, tau); }
  musicLP.frequency.setTargetAtTime(state === 'dead' ? 700 : 12000, t, 0.4);
}
function musicWant() {
  if (MUS.forced && (MUS.forcedUntil === 0 || AU.ctx.currentTime < MUS.forcedUntil)) return MUS.forced;
  MUS.forced = null;
  if (G.phase === 'title') return 'title';
  if (G.phase === 'win') return 'win';
  if (G.phase === 'dead') return 'dead';
  const h = G.hero; if (!h) return 'calm';
  // boss cue from bossPhase 'intro' until 'dead' (while the hero is near the arena); fallback: an aware boss nearby
  const boss = G.boss && !G.boss.dead ? G.boss : G.boss === undefined ? G.monsters.find((m) => m.boss && !m.dead) : null;
  if (boss && (MUS.bossOn || boss.aware || G.bossActive) && Math.hypot(boss.x - h.x, boss.z - h.z) < (MUS.bossOn ? 40 : 26)) return 'boss';
  const now = AU.ctx.currentTime;
  for (const m of G.monsters) if (!m.dead && (m.aware || (m.st && m.st !== 'idle' && m.st !== 'appear' && m.st !== 'sleep')) && Math.hypot(m.x - h.x, m.z - h.z) < 15) { MUS.lastFight = now; break; }
  return now - MUS.lastFight < 4 ? 'fight' : 'calm';                    // linger 4 s after the last threat
}
/** Explicit cue: 'calm' | 'fight' | 'boss' | 'win' | 'dead' | 'title'; hold (s) keeps it that long (0 = until changed). null → automatic. */
export function setMusicState(state, hold = 0) {
  AU.music = state;
  if (!state || state === 'auto') { MUS.forced = null; return; }
  MUS.forced = state; MUS.forcedUntil = hold > 0 && AU.ctx ? AU.ctx.currentTime + hold : 0;
}
function tickMusic() {
  const ctx = AU.ctx; if (!ctx || ctx.state !== 'running') return;
  MUS.want = musicWant();
  const ahead = ctx.currentTime + 0.35;
  while (MUS.t0 + MUS.step * STEP < ctx.currentTime - 0.02) MUS.step++;      // a stalled main thread skips steps, never bursts them late
  while (MUS.t0 + MUS.step * STEP < ahead) { scheduleStep(MUS.step, MUS.t0 + MUS.step * STEP); MUS.step++; }
}
function scheduleStep(i, t) {
  const bar = Math.floor(i / 16), s = i % 16;
  if (s === 0) {
    // cues switch on the bar line; the win jingle plays once on its own (sfx 'win'), the music settles under it
    if (MUS.want !== MUS.state) {
      const into = MUS.want, from = MUS.state; MUS.state = into; AU.music = into;
      const tau = into === 'fight' || into === 'boss' ? 0.12 : from === 'fight' || from === 'boss' ? 1.0 : 0.6;
      applyMix(into, t, tau);
    }
    MUS.mode = MUS.state === 'boss' ? 'minor' : 'major'; MUS.barMode[bar % 64] = MUS.mode;
  }
  const mode = MUS.barMode[bar % 64] || MUS.mode, chord = PROG[mode][bar % 8], r = mulberry32((bar % 8) * 977 + (Math.floor(bar / 8) % 3) * 31 + s * 7 + (mode === 'minor' ? 5000 : 0));
  const on = (k) => MUS.gains[k] > 0.01;
  // pad: one chord per bar, two detuned triangles per note through a soft low-pass
  if (s === 0 && on('pad')) for (const m of chord) padNote(midi(m), t, BAR + 0.25, mode === 'minor' ? 900 : 1300);
  // pluck melody: pentatonic, seeded per bar (repeats sound familiar), sparse 8ths, thinned every third pass
  if (on('pluck') && s % 2 === 0) {
    const pass = Math.floor(bar / 8); const p = (s === 0 ? 0.75 : s === 8 ? 0.6 : 0.32) * (pass % 3 === 2 ? 0.6 : 1);
    if (r() < p) { const deg = PENTA[Math.floor(r() * PENTA.length)]; const oct = r() < 0.3 ? 24 : 12; pluckNote(midi(deg + oct), t + (r() - 0.5) * 0.012, 0.3 + r() * 0.15, MUS.layerG.pluck); }
  }
  // bass: root on 1 (and 3 in fights), fifth on the "and" of 4 sometimes
  if (on('bass') && (s === 0 || s === 8 || (s === 14 && r() < 0.5))) bassNote(midi(chord[0] - 12 - (s === 14 ? -7 : 0)), t, s === 14 ? 0.2 : 0.5);
  // arp: 16ths over the chord
  if (on('arp') && (s % 2 === 1 || r() < 0.3)) pluckNote(midi(chord[(s >> 1) % 3] + 12 + ((s >> 3) % 2) * 12), t, 0.14, MUS.layerG.arp, 0.5);
  // drums: kick on 1 and 3, hats on 8ths, shaker 16ths
  if (on('drums')) {
    if (s === 0 || s === 8 || (s === 10 && r() < 0.35)) drum('m_kick', t, 0.9, MUS.layerG.drums);
    if (s % 2 === 0) drum('m_hat', t, s % 4 === 2 ? 0.55 : 0.3, MUS.layerG.drums);
    if (s % 4 === 1 || s % 4 === 3) drum('m_shaker', t, 0.25, MUS.layerG.drums);
  }
  // taiko (boss, a little in fights): low toms 1, 2-and, 3, 4
  if (on('taiko') && (s === 0 || s === 6 || s === 8 || s === 12 || (s === 14 && r() < 0.5))) drum('m_tom', t, s === 0 ? 1 : 0.7, MUS.layerG.taiko, s === 12 ? 1.12 : 1);
}
function padNote(f, t, dur, lp) {
  const ctx = AU.ctx, g = ctx.createGain(), flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = lp; flt.Q.value = 0.5;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.45); g.gain.setValueAtTime(0.09, t + dur - 0.5); g.gain.linearRampToValueAtTime(0, t + dur + 0.25);
  flt.connect(g); g.connect(MUS.layerG.pad);
  for (const det of [-0.004, 0.004]) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f * (1 + det); o.connect(flt); o.start(t); o.stop(t + dur + 0.3); o.onended = () => { try { o.disconnect(); } catch (e) { /* ignore */ } }; }
  setTimeout(() => { try { flt.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } }, (t - ctx.currentTime + dur + 0.6) * 1000);
}
function pluckNote(f, t, dur, dest, gain = 1) {
  const ctx = AU.ctx, g = ctx.createGain(), o = ctx.createOscillator(), o2 = ctx.createOscillator();
  o.type = 'triangle'; o.frequency.value = f; o2.type = 'sine'; o2.frequency.value = f * 2;
  const g2 = ctx.createGain(); g2.gain.value = 0.3;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16 * gain, t + 0.006); g.gain.setTargetAtTime(0, t + 0.01, dur * 0.35);
  o.connect(g); o2.connect(g2); g2.connect(g); g.connect(dest);
  o.start(t); o2.start(t); o.stop(t + dur * 2.5); o2.stop(t + dur * 2.5);
  o.onended = () => { try { o.disconnect(); o2.disconnect(); g2.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } };
}
function bassNote(f, t, dur) {
  const ctx = AU.ctx, g = ctx.createGain(), o = ctx.createOscillator(), h = ctx.createOscillator(), hg = ctx.createGain();
  o.type = 'sine'; o.frequency.value = f; h.type = 'triangle'; h.frequency.value = f * 2; hg.gain.value = 0.35;   // harmonics for laptop speakers (§10)
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.01); g.gain.setTargetAtTime(0, t + dur * 0.5, dur * 0.3);
  o.connect(g); h.connect(hg); hg.connect(g); g.connect(MUS.layerG.bass); o.start(t); h.start(t); o.stop(t + dur * 2.2); h.stop(t + dur * 2.2);
  o.onended = () => { try { o.disconnect(); h.disconnect(); hg.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } };
}
function drum(name, t, gain, dest, rate = 1) {
  const bufs = buffers(name); if (!bufs) return;
  const ctx = AU.ctx, s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = bufs[Math.floor(Math.random() * bufs.length)]; s.playbackRate.value = rate * (0.98 + Math.random() * 0.04);
  g.gain.value = gain * 0.5; s.connect(g); g.connect(dest); s.start(t); s.onended = () => { try { s.disconnect(); g.disconnect(); } catch (e) { /* ignore */ } };
}

// =========================================================================================== per frame + lifecycle
let hidden = false, castIdle = 0, wasPaused = false;
export function setPaused(paused) {
  hidden = !!paused;
  if (AU.ctx) { try { paused ? AU.ctx.suspend() : AU.ctx.resume(); } catch (e) { /* ignore */ } }
}
export function setMuted(on) {
  AU.muted = !!on; try { localStorage.setItem('sunsetPass.mute', AU.muted ? '1' : '0'); } catch (e) { /* storage blocked */ }
  if (AU.ctx && master) master.gain.setTargetAtTime(AU.muted ? 0 : 0.85, AU.ctx.currentTime, 0.08);
}
export function toggleMute() { setMuted(!AU.muted); return AU.muted; }
/** Per frame: cast loop follows the cast, pause ducking. Ambience and music run on their own 10 Hz timer. */
export function updateAudio(dt) {
  if (!AU.ready || !AU.ctx || hidden) return;
  const ctx = AU.ctx, t = ctx.currentTime, h = G.hero;
  // cast charge: pitch and brightness rise with the cast; stops by itself if the cast ended without an event
  const L = loops.get('castCharge');
  if (L) {
    const casting = h && !h.dead && (h.cast ? true : h.cast === undefined && h.state === 'cast') && G.phase === 'play';
    const k = h ? sat(h.cast ? (h.cast.k !== undefined ? h.cast.k : h.cast.t / (h.cast.total || 2)) : h.castK || 0) : 0;
    if (casting) {
      castIdle = 0;
      L.src.playbackRate.setTargetAtTime(0.85 + 0.42 * k, t, 0.05);
      const el = h.action && h.action.element || (h.cast && h.cast.element) || 'fire';
      const fc = (el === 'ice' ? 2600 : el === 'wind' ? 2000 : 1300) * (0.7 + 0.8 * k);
      L.f.frequency.setTargetAtTime(fin(fc, 1500), t, 0.05);
      L.g.gain.setTargetAtTime(L.base * (0.6 + 0.6 * k), t, 0.08);
    } else if ((castIdle += dt) > 0.12) stopSfx('castCharge', 0.06);
  }
  // pause: duck everything and muffle the music (Esc), restore on resume
  const paused = G.phase === 'paused';
  if (paused !== wasPaused) {
    wasPaused = paused;
    busSfx.gain.setTargetAtTime(paused ? 0.25 : 0.9, t, 0.08); busAmb.gain.setTargetAtTime(paused ? AMB_GAIN * 0.45 : AMB_GAIN, t, 0.15);
    musicLP.frequency.setTargetAtTime(paused ? 900 : 12000, t, 0.15);
    if (paused) stopSfx('castCharge', 0.05);
  }
}
/** Numbers for __check / tests. */
export function audioInfo() {
  return { ready: AU.ready, state: AU.ctx ? AU.ctx.state : 'none', muted: AU.muted, music: MUS.state, want: MUS.want, voices: voices.size, loops: [...loops.keys()], played: AU.played,
    requested: AU.requested, unknown: [...AU.unknown], gov: gov ? { ...gov.stats } : null, amb: { ...ambLevels }, buffers: BUF.size };
}
if (typeof window !== 'undefined') window.__audio = { AU, sfx, stopSfx, setMusicState, audioInfo, synthOffline, SFX_NAMES, MUS, buses: () => ({ busSfx, busMusic, busAmb }) };
