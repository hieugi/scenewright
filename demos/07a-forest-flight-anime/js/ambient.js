// Scene ambience (procedural/audio.md §9; approach follows the 7b version `forest-flight-real/outputs/js/music-real.js`, bird timbre changed to
// suit the cartoon style): very light wind through leaves (crossfaded loop), babbling water near a stream / river (level by the real distance
// from the bug to the water's edge, smoothed τ 1.5 s; lake only very faint), sparse distant birdsong (each call a variant, irregular gaps,
// schedule by seed). Birds "clear, melodic": each phrase 3–6 notes from the A major pentatonic in octaves 6–7 (matches the music's key), near-pure
// sine + a little 2nd harmonic, notes with slight glides and trills. No temple or bell sounds. Runs in both Node (synthesis) and the browser.
import { mulberry32, hashI, TAU } from './core.js';

export const AMB_SR = 22050, BIRD_SR = 32000;
export const WIND_LEVEL = 0.106, STREAM_LEVEL = 0.186, LAKE_LEVEL = 0.03, BIRD_LEVEL = 0.05; // tuned with __audioTest (target: wind ~−22, stream ~−17 dB relative to the music)
export const AMB_BUS = 0.5, AMB_REV = 0.12, BIRD_REV = 0.45;

function norm(chs, peak, sr) { let pk = 1e-6; for (const c of chs) for (let i = 0; i < c.length; i++) pk = Math.max(pk, Math.abs(c[i])); for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= peak / pk; return { ch: chs, sr }; }

// wind through leaves: pink noise through a lowpass with a slowly sliding cutoff (breathing), lows trimmed; leaves touching are sparse short grains. Loop 19.7 s,
// last 0.6 s crossfaded into the start ⇒ seamless loop
export function* synthWind(sr = AMB_SR) {
  const sec = 19.7, N = Math.round(sec * sr), X = Math.round(0.6 * sr), L = new Float32Array(N + X), R = new Float32Array(N + X), r = mulberry32(911);
  for (const [buf, ph] of [[L, 0], [R, 1.7]]) {
    let b0 = 0, b1 = 0, b2 = 0, lp = 0, bp = 0, lo = 0;
    for (let i = 0; i < N + X; i++) {
      const w = r() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527; const pink = (b0 + b1 + b2 + w * 0.1848) * 0.2;
      const t = i / sr, fc = 900 + 500 * Math.sin(TAU * t / sec * 2 + ph) + 250 * Math.sin(TAU * t / sec * 5 + ph * 2), k = 1 - Math.exp(-TAU * fc / sr);
      lp += (pink - lp) * k; bp += (lp - bp) * (1 - Math.exp(-TAU * 260 / sr)); lo += (pink - lo) * (1 - Math.exp(-TAU * 120 / sr));
      const rus = r() < 0.004 ? (r() * 2 - 1) : 0;
      buf[i] = (lp - bp) * 0.9 + lo * 0.25 + rus * 0.08;
      if (i % 8192 === 0) yield;
    }
  }
  for (let i = 0; i < X; i++) { const a = i / X; L[i] = L[i] * a + L[N + i] * (1 - a); R[i] = R[i] * a + R[N + i] * (1 - a); }
  return norm([L.subarray(0, N), R.subarray(0, N)], 0.5, sr);
}
// babbling water: noise band-passed 600–5 000 Hz + dense bubbles (short, fast upward sine glides), wrapped ⇒ seamless 13.3 s loop
export function* synthStream(sr = AMB_SR) {
  const sec = 13.3, N = Math.round(sec * sr), L = new Float32Array(N), R = new Float32Array(N), r = mulberry32(733);
  for (const buf of [L, R]) {
    let h = 0, l = 0, prev = 0;
    for (let i = 0; i < N; i++) { const w = r() * 2 - 1; h += (w - h) * 0.55; l += (h - l) * 0.08; buf[i] = (h - l) * 0.35 + (w - prev) * 0.05; prev = w; if (i % 8192 === 0) yield; }
    for (let k = 0; k < sec * 60; k++) {
      const t0 = Math.floor(r() * N), f0 = 400 + 2600 * Math.pow(r(), 2), d = 0.012 + 0.03 * r(), n = Math.round(d * sr), a = 0.12 * Math.pow(r(), 2);
      let ph = 0; for (let i = 0; i < n; i++) { const tt = i / sr, f = f0 * (1 + 2.2 * tt / d); ph += TAU * f / sr; buf[(t0 + i) % N] += Math.sin(ph) * a * Math.sin(Math.PI * i / n); }
      if (k % 100 === 0) yield;
    }
  }
  return norm([L, R], 0.5, sr);
}
// birdsong: 12 variants (by seed), each phrase 3–6 notes of the A major pentatonic, octaves 6–7 (A6 C#7 E7 F#7 A7 …), with glides and trills
const PENTA = [93, 97, 100, 102, 105, 109, 112]; // midi: A6 C#7 E7 F#7 A7 C#8 E8
const mhz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export function* synthBirds(seed = 1, sr = BIRD_SR) {
  const r = mulberry32(hashI(457, 0, 0, seed)), out = [];
  for (let v = 0; v < 12; v++) {
    const notes = 3 + Math.floor(r() * 4), sp = 0.07 + 0.08 * r(), sec = notes * (sp + 0.1) + 0.35, N = Math.round(sec * sr), b = new Float32Array(N);
    let t = 0.02, ph = 0, idx = Math.floor(r() * 4);
    const trillAll = r() < 0.3;
    for (let k = 0; k < notes; k++) {
      idx = Math.max(0, Math.min(PENTA.length - 1, idx + Math.round((r() - 0.45) * 3)));
      const d = sp + 0.06 * r(), f1 = mhz(PENTA[idx]), slide = (r() - 0.5) * 0.12, trill = trillAll || r() < 0.2 ? 22 + 10 * r() : 0, a = 0.65 + 0.35 * r();
      const n0 = Math.round(t * sr), n = Math.round(d * sr);
      for (let i = 0; i < n && n0 + i < N; i++) {
        const x = i / n, f = f1 * (1 + slide * x) * (1 + (trill ? 0.025 * Math.sin(TAU * trill * i / sr) : 0)); ph += TAU * f / sr;
        const env = Math.pow(Math.sin(Math.PI * Math.min(1, x * 1.15)), 1.4) * (x < 0.04 ? x / 0.04 : 1);
        b[n0 + i] += (Math.sin(ph) + 0.12 * Math.sin(2 * ph)) * a * env;
      }
      t += d + 0.025 + 0.07 * r();
    }
    out.push(norm([b], 0.6, sr)); yield;
  }
  return out;
}

// water level at (x, z): 1 at the stream / river edge, smoothly down to 0 at ~45 m; lake only very faint
export function waterLevels(F, x, z) {
  let flow = 0, lake = 0;
  for (const e of F.eventsNear(x - 60, x + 60, [])) {
    if (e.type === 'stream' || e.type === 'river') {
      const d = Math.max(0, F.riverDist(e, x, z) - e.w / 2), k = 1 - smooth(4, 45, d);
      flow = Math.max(flow, k * (e.type === 'river' ? 1 : 0.85));
    } else if (e.type === 'lake') {
      const c = Math.cos(e.rot), s = Math.sin(e.rot), dx = x - e.x, dz = z - e.z, u = (dx * c + dz * s) / e.a, v = (-dx * s + dz * c) / e.b;
      const d = Math.max(0, (Math.sqrt(u * u + v * v) - 1) * Math.min(e.a, e.b)); lake = Math.max(lake, 1 - smooth(0, 35, d));
    }
  }
  return { flow, lake };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// bird schedule by seed: time (s, scene clock), variant, pan, level. Gaps 3–13 s, sometimes an answering call (0.6–1.4 s); meadow and forest
// alike; sparser over water. Pure function of (seed, k).
export function birdCall(seed, k) {
  const r = mulberry32(hashI(458, k, 0, seed));
  return { gap: r() < 0.28 ? 0.6 + 0.8 * r() : 3 + 10 * r(), variant: Math.floor(r() * 12), pan: r() * 1.6 - 0.8, gain: 0.4 + 0.6 * r() };
}
