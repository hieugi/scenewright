// procgen-core.js — core for code-generated content: seeded RNG, noise, and basic audio DSP.
// Written new for the scenewright-procedural skill (not copied from any project), free to use.
// Runs in the browser (ES module, or pasted straight into a <script>) and in Node 22+ (`node file.js`).
// No library dependencies. All DSP functions work on mono Float32Array, in seconds and Hz.

// ============================================================ RNG + hash
// mulberry32: fast, quality good enough for content; seed is a 32-bit integer
export function mulberry32(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// FNV-1a: name → seed. Each system / sound / material takes its own stream by name,
// so adding or changing one system does not shuffle the results of the others.
export function fnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
// stream("kelp", worldSeed) → a dedicated rnd() function for the "kelp" system
export const stream = (name, worldSeed = 0) => mulberry32(fnv1a(name) ^ Math.imul(worldSeed, 0x9e3779b1));
export const range = (rnd, a, b) => a + (b - a) * rnd();
export const pick = (rnd, arr) => arr[(rnd() * arr.length) | 0];

// ============================================================ small maths
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ============================================================ noise (CPU, used while generating content)
// 3D integer hash → [0,1)
export function ihash3(x, y, z, seed = 0) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177) + Math.imul(seed, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// 3D value noise, smoothstep interpolation; returns [0,1]
export function vnoise3(x, y, z, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const h = (a, b, c) => ihash3(ix + a, iy + b, iz + c, seed);
  const a = mix(mix(h(0, 0, 0), h(1, 0, 0), fx), mix(h(0, 1, 0), h(1, 1, 0), fx), fy);
  const b = mix(mix(h(0, 0, 1), h(1, 0, 1), fx), mix(h(0, 1, 1), h(1, 1, 1), fx), fy);
  return mix(a, b, fz);
}
// fbm normalized to [0,1]; each octave offsets the coordinates to avoid patterns lining up exactly
export function fbm3(x, y, z, octaves = 4, seed = 0) {
  let amp = 0.5, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise3(x, y, z, seed + i); norm += amp;
    x = x * 2.03 + 17.1; y = y * 2.03 + 31.7; z = z * 2.03 + 5.3; amp *= 0.5;
  }
  return sum / norm;
}
// ridged: sharp ridges (1 - |2n - 1|)², accumulated with weights from the previous octave
export function ridged3(x, y, z, octaves = 5, seed = 0) {
  let amp = 0.5, sum = 0, norm = 0, w = 1;
  for (let i = 0; i < octaves; i++) {
    let n = 1 - Math.abs(vnoise3(x, y, z, seed + i) * 2 - 1); n *= n * w;
    sum += amp * n; norm += amp; w = clamp(n * 2, 0, 1);
    x *= 2.03; y *= 2.03; z *= 2.03; amp *= 0.5;
  }
  return sum / norm;
}
// 2D Worley: [F1, F2, id of the nearest cell]
export function worley2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = ix + i, cy = iy + j;
    const dx = cx + ihash3(cx, cy, 0, seed) - x, dy = cy + ihash3(cx, cy, 1, seed) - y, d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; id = ihash3(cx, cy, 2, seed); } else if (d < d2) d2 = d;
  }
  return [Math.sqrt(d1), Math.sqrt(d2), id];
}

// ============================================================ audio DSP (offline, into Float32Array)
export const buf = (sec, sr) => new Float32Array(Math.max(1, Math.round(sec * sr)));
export const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);

export function whiteNoise(sec, sr, rnd) { const b = buf(sec, sr); for (let i = 0; i < b.length; i++) b[i] = rnd() * 2 - 1; return b; }
// brown noise (leaky integration): rumbling beds, wind, waves
export function brownNoise(sec, sr, rnd) {
  const b = buf(sec, sr); let v = 0;
  for (let i = 0; i < b.length; i++) { v = (v + 0.02 * (rnd() * 2 - 1)) / 1.02; b[i] = v * 3.5; }
  return b;
}
// biquad coefficients per the RBJ Audio EQ Cookbook: type "lp" | "hp" | "bp"
export function biquadCoeffs(type, f, Q, sr) {
  const w = 2 * Math.PI * clamp(f, 10, sr * 0.47) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * Q), a0 = 1 + al;
  let b0, b1, b2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
  else { b0 = al; b1 = 0; b2 = -al; }
  return [b0 / a0, b1 / a0, b2 / a0, (-2 * c) / a0, (1 - al) / a0];
}
// filter in place; f can be a number or a function f(progress 0..1) → frequency sweep (coefficients recomputed every 32 samples)
export function biquad(x, type, f, Q, sr) {
  let k = biquadCoeffs(type, typeof f === 'function' ? f(0) : f, Q, sr), z1 = 0, z2 = 0;
  for (let i = 0; i < x.length; i++) {
    if (typeof f === 'function' && (i & 31) === 0) k = biquadCoeffs(type, f(i / x.length), Q, sr);
    const v = x[i], y = k[0] * v + z1;
    z1 = k[1] * v - k[3] * y + z2; z2 = k[2] * v - k[4] * y; x[i] = y;
  }
  return x;
}
// exponential envelope: rises over `attack` seconds, decays with time constant `decay`
export function envelope(x, sr, attack, decay) {
  for (let i = 0; i < x.length; i++) {
    const t = i / sr;
    x[i] *= (attack > 0 ? 1 - Math.exp(-t / attack) : 1) * Math.exp(-t / decay);
  }
  return x;
}
// modal synthesis: modes = [[Hz, decay_time_seconds, amplitude], ...] → metal, wood, glass, bells
export function modal(sec, sr, modes, rnd = null) {
  const b = buf(sec, sr);
  for (const [f, tau, amp] of modes) {
    if (f > sr * 0.46) continue;
    const w = 2 * Math.PI * f / sr, ph = rnd ? rnd() * 2 * Math.PI : 0, k = Math.exp(-1 / (tau * sr));
    let a = amp;
    for (let i = 0; i < b.length && a > 1e-5; i++, a *= k) b[i] += Math.sin(w * i + ph) * a;
  }
  const fade = Math.min(b.length, Math.round(4e-4 * sr)); // 0,4 ms fade-in against clicks
  for (let i = 0; i < fade; i++) b[i] *= i / fade;
  return b;
}
// sine with an exponential pitch glide f0 → f1 (kick, bubbles, laser, birdsong)
export function chirp(sec, sr, f0, f1) {
  const b = buf(sec, sr); let ph = 0;
  for (let i = 0; i < b.length; i++) { const f = f0 * Math.pow(f1 / f0, i / b.length); ph += 2 * Math.PI * f / sr; b[i] = Math.sin(ph); }
  return b;
}
// sparse random impulses: rain, fire, crackle; rate = impulses per second
export function crackle(sec, sr, rate, rnd) {
  const b = buf(sec, sr), p = rate / sr;
  for (let i = 0; i < b.length; i++) if (rnd() < p) b[i] = (rnd() * 2 - 1) * (0.3 + 0.7 * rnd());
  return b;
}
// add src into dst at time `at` seconds with a gain factor
export function mixAt(dst, src, at, gain, sr) {
  const o = Math.round(at * sr), n = Math.min(src.length, dst.length - o);
  for (let i = Math.max(0, -o); i < n; i++) dst[o + i] += src[i] * gain;
  return dst;
}
export function saturate(x, drive) { const n = 1 / Math.tanh(drive); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) * n; return x; }
export function normalize(x, peak = 0.9) {
  let m = 0; for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  return x;
}
// seamless loop: crossfade the last `fadeSec` into the start, returns a buffer shorter by exactly the fade length
export function loopCrossfade(x, sr, fadeSec) {
  const n = Math.min(Math.round(fadeSec * sr), x.length >> 1), L = x.length - n, out = x.slice(0, L);
  for (let i = 0; i < n; i++) { const k = i / n; out[i] = x[i] * k + x[L + i] * (1 - k); }
  return out;
}
// self-generated impulse response for ConvolverNode: noise that decays and darkens (stereo: call twice with different rnd)
export function impulseResponse(sec, sr, rnd, decay = 1.5, darken = 2) {
  const b = buf(sec, sr); let lp = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / sr; lp += (rnd() * 2 - 1 - lp) * (0.04 + 0.5 * Math.exp(-t * darken));
    b[i] = lp * (1 - Math.exp(-t * 30)) * Math.exp(-t * decay) * (1 - i / b.length);
  }
  return b;
}
// Float32Array (mono, or an array of channels) → 16-bit PCM WAV (ArrayBuffer). For test listening or muxing into video.
export function toWav(channels, sr) {
  const ch = Array.isArray(channels) ? channels : [channels], nc = ch.length, n = ch[0].length;
  const ab = new ArrayBuffer(44 + n * nc * 2), v = new DataView(ab);
  const s = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * nc * 2, true); s(8, 'WAVE'); s(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nc, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * nc * 2, true);
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < nc; c++, o += 2) v.setInt16(o, clamp(ch[c][i], -1, 1) * 32767, true);
  return ab;
}
// Float32Array → AudioBuffer for playback in the browser
export function toAudioBuffer(ctx, channels, sr) {
  const ch = Array.isArray(channels) ? channels : [channels];
  const ab = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr });
  ch.forEach((c, i) => ab.copyToChannel(c, i));
  return ab;
}

// ============================================================ recipe examples (read to see how the blocks combine)
// metallic "click": high modal transient + highpass noise + low body thump delayed 16 ms
export function recipeMetalClick(sr, rnd) {
  const out = buf(0.13, sr);
  mixAt(out, modal(0.05, sr, [[2840, 0.004, 1], [4130, 0.004, 0.7], [6320, 0.003, 0.5], [1210, 0.008, 0.4]], rnd), 0, 0.7, sr);
  mixAt(out, envelope(biquad(whiteNoise(0.01, sr, rnd), 'hp', 2000, 0.7, sr), sr, 0, 0.0015), 0, 0.5, sr);
  mixAt(out, modal(0.08, sr, [[930, 0.018, 1], [1870, 0.012, 0.5]], rnd), 0.016, 0.2, sr);
  return normalize(out, 0.5);
}
// seamless wind: brown noise through a bandpass with slowly drifting frequency
export function recipeWindLoop(sec, sr, rnd) {
  const x = brownNoise(sec + 1, sr, rnd), ph = rnd() * 6.28;
  biquad(x, 'bp', (p) => 350 + 250 * Math.sin(ph + p * 6.28 * 3) + 120 * Math.sin(p * 6.28 * 7.3), 0.8, sr);
  return normalize(loopCrossfade(x, sr, 1), 0.6);
}
// bubbles: rising sine glide, small bubbles are higher and shorter
export function recipeBubble(sr, rnd) {
  const f = range(rnd, 380, 1300), d = 0.05 + 40 / f;
  return normalize(envelope(chirp(d, sr, f, f * range(rnd, 1.4, 2.2)), sr, 0.006, d / 4), 0.4);
}
