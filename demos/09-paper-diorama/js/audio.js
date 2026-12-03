// Sound, all generated (no audio files). scenewright-procedural audio.md §11 (event governor), §12 (grain foley), §13 (bar-line
// music, chord-tuned rewards), §14 (felt piano); "quieter, lower, fewer" (§8). Starts on the first user gesture.
import { SfxGovernor, SpacedQueue } from './lib/sfx-governor.js';
import { mulberry32 } from './lib/paper.js';

const SR = 44100;
function resonate(x, f, q, gain) {           // 2-pole band-pass in JS (offline)
  const w = 2 * Math.PI * f / SR, a = Math.sin(w) / (2 * q), b0 = a, a0 = 1 + a, a1 = -2 * Math.cos(w), a2 = 1 - a, y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] - b0 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v * gain; }
  return y;
}
/** Paper as many tiny clicks: grains 0.1-1.5 ms (denser at the onset) over a gated noise bed, three card-body resonances. */
function paperSound(seed, { dur = 0.09, grains = 40, res = [1350, 2750, 4900], size = 1, thump = 0, bed = 0.25 } = {}) {
  const rnd = mulberry32(seed), n = Math.round(dur * SR), x = new Float32Array(n);
  let g = 0, target = 0;
  for (let i = 0; i < n; i++) {                       // gated bed: heavy-tailed level, new target every 0.35 ms
    if (i % 15 === 0) target = 0.35 + 3.25 * rnd() ** 4;
    g += (target - g) * 0.2; x[i] = (rnd() * 2 - 1) * g * bed * Math.exp(-i / (n * 0.35));
  }
  for (let k = 0; k < grains; k++) {
    const t0 = Math.floor(n * rnd() ** 1.8), L = Math.floor(SR * (0.0001 + rnd() * 0.0014)), amp = (0.4 + rnd()) * (1 - t0 / n);
    for (let j = 0; j < L && t0 + j < n; j++) x[t0 + j] += (rnd() * 2 - 1) * amp * Math.min(1, j / 3) * Math.exp(-j / (L * 0.4));
  }
  for (let j = 0; j < 130; j++) x[j] += (rnd() * 2 - 1) * 1.2 * Math.exp(-j / 30);   // onset snap in the first 3 ms
  const out = new Float32Array(n);
  res.forEach((f, i) => { const y = resonate(x, f / size, 3 + i, 0.9 - i * 0.2); for (let k = 0; k < n; k++) out[k] += y[k]; });
  if (thump) for (let k = 0; k < n; k++) out[k] += thump * Math.sin(2 * Math.PI * 110 * k / SR) * Math.exp(-k / (SR * 0.02));
  let lp = 0; for (let k = 0; k < n; k++) { lp += (out[k] - lp) * 0.32; out[k] = lp; }           // band limit ~2.6 kHz
  let pk = 0; for (const v of out) pk = Math.max(pk, Math.abs(v)); for (let k = 0; k < n; k++) out[k] /= pk || 1;
  return out;
}
/** Felt piano note: stretched partials, two strings detuned, two-stage decay, soft low-pass. */
function pianoNote(f, vel = 0.5, dur = 2.6) {
  const n = Math.round(dur * SR), out = new Float32Array(n), B = 0.0004;
  for (let k = 1; k <= 8; k++) {
    const fk = f * k * Math.sqrt(1 + B * k * k); if (fk > 2200) break;
    const amp = k ** -2.4 * Math.abs(Math.sin(Math.PI * k / 8.3)) * 2, det = 1 + (0.5 + 0.12 * k) / 1731;
    for (let i = 0; i < n; i++) { const t = i / SR, env = Math.exp(-t * (1.1 + k * 0.5)) * 0.7 + Math.exp(-t * 0.35) * 0.3; out[i] += amp * env * (Math.sin(2 * Math.PI * fk * t) + Math.sin(2 * Math.PI * fk * det * t)) * 0.5; }
  }
  for (let i = 0; i < 300; i++) out[i] *= i / 300;   // soft hammer
  for (let i = 0; i < n; i++) out[i] *= vel * 0.5;
  return out;
}
const MIDI = (m) => 440 * 2 ** ((m - 69) / 12);
// F major, calm: Fmaj7 - Dm7 - Bbmaj7 - Csus/C, 4 bars
const CHORDS = [[53, 57, 60, 64], [50, 53, 57, 60], [46, 50, 53, 57], [48, 53, 55, 60]];

// round 9 (user: a rainforest and a spring wood): a few cheap biome voices, synthesised offline like the paper sounds and
// played through the same governor (rare, quiet): a songbird's chirps (spring by day), a lower jungle bird call and an
// insect chirr (rainforest; the chirr also at night), an owl's two soft hoots (rainforest at night)
function birdChirp(seed, low = 0) {
  const r = mulberry32(seed), n = 2 + Math.floor(r() * 3), dur = 0.07 * n + 0.08, out = new Float32Array(Math.floor(SR * dur));
  for (let k = 0; k < n; k++) { const t0 = k * 0.07 + r() * 0.01, f0 = (low ? 1500 : 2900) + r() * 600, f1 = f0 * (1.25 + r() * 0.35); let ph = 0;
    for (let i = Math.floor(t0 * SR); i < Math.min(out.length, Math.floor((t0 + 0.05) * SR)); i++) { const u = (i / SR - t0) / 0.05, f = f0 + (f1 - f0) * u; ph += 2 * Math.PI * f / SR; out[i] += Math.sin(ph) * Math.sin(Math.PI * u) ** 2 * 0.5; } }
  return out;
}
function insectChirr(seed) {
  const r = mulberry32(seed), dur = 0.6, out = new Float32Array(Math.floor(SR * dur)); let a = 0, b = 0;
  for (let i = 0; i < out.length; i++) { const t = i / SR, nz = r() * 2 - 1; a += (nz - a) * 0.6; b += (a - b) * 0.6; const am = Math.max(0, Math.sin(2 * Math.PI * 34 * t)) ** 3, env = Math.sin(Math.PI * t / dur); out[i] = (a - b) * am * env * 0.8; }
  return out;
}
function owlHoot(seed) {
  const r = mulberry32(seed), dur = 1.0, out = new Float32Array(Math.floor(SR * dur)), f = 380 + r() * 40; let ph = 0;
  for (let i = 0; i < out.length; i++) { const t = i / SR; for (const [t0, l] of [[0.02, 0.22], [0.42, 0.45]]) { if (t < t0 || t > t0 + l) continue; const u = (t - t0) / l; ph += 2 * Math.PI * f * (1 - 0.06 * u) / SR; out[i] += Math.sin(ph) * Math.sin(Math.PI * Math.min(1, u * 1.3)) ** 2 * 0.45; } }
  return out;
}
export function createAudio() {
  let ctx = null, master, sfxBus, musicBus, musicLP, gov, flaps, bufs = {}, started = false, timer = null;
  const state = { bar: 0, chord: CHORDS[0], nextBar: 0, pass: 0, night: 0, enabled: true };
  const mk = (arr) => { const b = ctx.createBuffer(1, arr.length, SR); b.copyToChannel(arr, 0); return b; };
  function start() {
    if (started) return; started = true;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.55;
    const shaper = ctx.createWaveShaper(), curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(1.4 * x) / Math.tanh(1.4); } shaper.curve = curve;  // soft limiter, no compressor (it flattened onsets)
    master.connect(shaper).connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.5; sfxBus.connect(master);
    musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.frequency.value = 1900;
    musicBus = ctx.createGain(); musicBus.gain.value = 0.22; musicBus.connect(musicLP).connect(master);
    gov = new SfxGovernor({ now: () => ctx.currentTime, maxVoices: 10, rate: 16, burst: 6 });
    flaps = new SpacedQueue({ spacing: 0.55, maxWait: 1.2, now: () => ctx.currentTime });
    bufs.step = Array.from({ length: 6 }, (_, i) => mk(paperSound(11 + i, { dur: 0.07, grains: 26, size: 1.25, bed: 0.15 })));
    bufs.flap = Array.from({ length: 4 }, (_, i) => mk(paperSound(51 + i, { dur: 0.26, grains: 70, size: 0.9, thump: 0.25, bed: 0.35 })));
    // wading: the same grain recipe, longer, lower body resonances and a soft low thump = a slosh, not a paper tick
    bufs.wade = Array.from({ length: 4 }, (_, i) => mk(paperSound(81 + i, { dur: 0.2, grains: 90, res: [520, 1050, 2100], size: 1.3, thump: 0.12, bed: 0.6 })));
    bufs.chirp = Array.from({ length: 4 }, (_, i) => mk(birdChirp(101 + i))); bufs.call = Array.from({ length: 3 }, (_, i) => mk(birdChirp(131 + i, 1)));
    bufs.chirr = Array.from({ length: 2 }, (_, i) => mk(insectChirr(151 + i))); bufs.hoot = [mk(owlHoot(171))];
    bufs.piano = new Map();
    const want = new Set(); for (const ch of CHORDS) for (const m of ch) for (const o of [-12, -5, 0, 12, 24, 31, 36]) want.add(m + o);
    state.pending = [...want].sort((a, b) => a - b);
    state.nextBar = ctx.currentTime + 0.3;
    timer = setInterval(schedule, 60);
  }
  function note(m, when, vel, bus = musicBus) {
    if (!bufs.piano.has(m)) return;                                    // still being synthesised a few per tick
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = bufs.piano.get(m); g.gain.value = vel; s.connect(g).connect(bus); s.start(when);
  }
  function schedule() {               // look-ahead scheduler: 1.2 s ahead on ctx.currentTime
    if (state.pending.length) { const m = state.pending.shift(); bufs.piano.set(m, mk(pianoNote(MIDI(m), 1))); }
    const beat = 60 / 66, barLen = 4 * beat, rnd = mulberry32(state.bar * 131 + state.pass * 7);
    while (state.nextBar < ctx.currentTime + 1.2) {
      const t0 = state.nextBar, ch = CHORDS[state.bar % 4]; state.chord = ch;
      const thinLeft = state.pass % 3 === 2, dropOct = state.pass % 2 === 1;
      if (!thinLeft || rnd() < 0.5) note(ch[0] - 12, t0, 0.55);
      note(ch[0] - 5, t0 + beat * 2, 0.32);
      for (let b = 0; b < 8; b++) {
        if (rnd() < 0.22 + 0.3 * state.night) continue;                   // seeded drops; fewer notes at night
        const m = ch[(b * 3 + state.bar) % 4] + (dropOct ? 0 : 12), hum = (rnd() - 0.5) * 0.02 * beat;
        const slow = (state.bar % 8 === 7 && b > 4) ? beat * 0.08 * (b - 4) : 0;   // phrase end slows slightly
        note(m, t0 + b * beat / 2 + hum + slow, 0.16 + rnd() * 0.1);
      }
      state.nextBar += barLen; state.bar++; if (state.bar % 16 === 0) state.pass++;
    }
    const f = flaps.poll(); if (f) play('flap', f.gain, f.pan);
    // round 9: biome voices on seeded random gaps (60 ms ticks), each scaled by how much of that land is around
    const bw = state.biome, n = state.night, rr = Math.random;
    if (bw && state.enabled) {
      if (rr() < 0.06 * 0.6 * bw[5] * (1 - n) * (state.wet ? 0.2 : 1)) play('chirp', 0.35, (rr() - 0.5) * 1.6);
      if (rr() < 0.06 * 0.35 * bw[4] * (1 - n)) play('call', 0.3, (rr() - 0.5) * 1.6);
      if (rr() < 0.06 * 0.5 * bw[4]) play('chirr', 0.18 + 0.1 * n, (rr() - 0.5) * 1.6);
      if (rr() < 0.06 * 0.09 * bw[4] * n) play('hoot', 0.32, (rr() - 0.5) * 1.2);
    }
  }
  function play(name, gain = 1, pan = 0, gesture) {
    if (!started || !state.enabled) return;
    const set = bufs[name], d = gov.request({ name, gain, dur: set[0].duration, gesture, detail: name === 'step' || name === 'wade' });
    if (!d) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = set[gov.pickVariant(name, set.length)]; s.playbackRate.value = d.pitch * ({ step: 0.7, wade: 0.8, flap: 0.62 }[name] ?? 1);   /* biome voices play at their own pitch */
    g.gain.value = d.gain; p.pan.value = Math.max(-1, Math.min(1, pan * 0.5));   // round 9b fix: a '//' comment had swallowed these two, so every sound played at full gain, unducked (the user heard an echo on each step)
    s.connect(g).connect(p).connect(sfxBus); s.start(ctx.currentTime + d.delay);
  }
  let lastChime = 0;
  return {
    start, get ctx() { return ctx; }, state,
    step(gain, pan) { play('step', gain * 0.35, pan); },
    wade(gain, pan) { play('wade', gain * 0.4, pan); },
    flap(gain, pan, gesture) { if (started) flaps.push({ gain: gain * 0.5, pan, gesture }); },
    /** A reward note picked from the chord now playing (never a fixed SFX): high single note for a scrap. */
    chime(count) {
      if (!started || ctx.currentTime - lastChime < 0.25) return; lastChime = ctx.currentTime;
      const ch = state.chord, m = ch[count % 4] + 24, t = ctx.currentTime + 0.01;
      note(m, t, 0.28, musicBus); if (count % 10 === 0) { note(m + 7, t + 0.12, 0.2); note(m + 12, t + 0.24, 0.18); }
    },
    /** Round 9: biome weights around the walker (for the biome voices) and whether it rains. */
    setBiome(w, wet) { state.biome = w; state.wet = wet; },
    setNight(k) { state.night = k; if (started) { musicLP.frequency.setTargetAtTime(1900 - 900 * k, ctx.currentTime, 0.5); musicBus.gain.setTargetAtTime(0.22 - 0.07 * k, ctx.currentTime, 0.5); } },
    stats() { return gov ? { ...gov.stats } : null; },
  };
}
