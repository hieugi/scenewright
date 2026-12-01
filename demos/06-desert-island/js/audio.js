// Code-generated sound (procedural/audio.md): a live Web Audio graph + a few DSP buffers computed when sound is enabled.
// Beds: surf (rhythm follows the visual shore wave function exactly, loudness by wave height), distant sea, wind (band filter with drifting frequency,
// howling in strong wind), crackling fire (by fire state) + steam hiss when rain puts the fire out, rain; events: thunder (delayed by
// distance, from the same lightning event function), gull calls (when gulls are present). Driven by a 10 Hz timer, not the frame loop.
// Only starts after the first click; every value goes through fin() to block NaN before reaching Web Audio.
import { mulberry32, brownNoise, whiteNoise, biquad, loopCrossfade, normalize, toAudioBuffer, buf, mixAt, envelope } from './procgen-core.js';
import { listFlashes } from './events.js';
import { FIRE } from './config.js';

const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const fract = (x) => x - Math.floor(x);

function crackleLoop(sec, sr, rnd) {
  const out = buf(sec, sr);
  let t = 0;
  while (t < sec - 0.05) {
    t += -Math.log(1 - rnd()) / 14; // ~14 small pops per second
    const big = rnd() < 0.08, n = Math.round((big ? 0.012 : 0.004) * sr), o = Math.round(t * sr), amp = big ? 0.9 : 0.15 + 0.35 * rnd();
    let lp = 0;
    for (let i = 0; i < n && o + i < out.length; i++) { lp += ((rnd() * 2 - 1) - lp) * 0.6; out[o + i] += lp * amp * Math.exp(-i / (n * 0.3)); }
  }
  biquad(out, 'hp', 700, 0.7, sr);
  return normalize(loopCrossfade(out, sr, 0.05), 0.8);
}
function rainLoop(sec, sr, rnd) {
  const out = whiteNoise(sec, sr, rnd);
  biquad(out, 'hp', 900, 0.6, sr); biquad(out, 'lp', 7000, 0.6, sr);
  for (let i = 0; i < out.length; i++) out[i] *= 0.35;
  let t = 0; // discrete pattering drops on top of a steady bed
  while (t < sec) { t += -Math.log(1 - rnd()) / 60; const o = Math.round(t * sr), a = 0.2 + rnd() * 0.5; for (let i = 0; i < 60 && o + i < out.length; i++) out[o + i] += (rnd() * 2 - 1) * a * Math.exp(-i / 12); }
  return normalize(loopCrossfade(out, sr, 0.3), 0.7);
}
function thunderBuf(sr, rnd) {
  const sec = 6.5, out = brownNoise(sec, sr, rnd);
  biquad(out, 'lp', (p) => 1400 * Math.pow(0.05, p) + 60, 0.7, sr);
  for (let i = 0; i < out.length; i++) {
    const t = i / sr;
    const env = (1 - Math.exp(-t * 18)) * Math.exp(-t * 0.55) * (0.6 + 0.4 * Math.sin(t * 2.1 + rnd() * 0.01) * Math.sin(t * 0.7 + 1));
    out[i] *= env;
  }
  const cr = whiteNoise(0.35, sr, rnd); biquad(cr, 'bp', 2200, 0.8, sr); envelope(cr, sr, 0.002, 0.08);
  mixAt(out, cr, 0.0, 0.6, sr);
  return normalize(out, 0.95);
}

export async function startAudio(G) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('no Web Audio');
  const ctx = new AC();
  await ctx.resume();
  const sr = 22050, rnd = mulberry32(31337);
  const B = (x) => toAudioBuffer(ctx, x, sr);
  const brown = B(normalize(loopCrossfade(brownNoise(9.3, sr, rnd), sr, 0.5), 0.8));
  const pinkish = (() => { const x = whiteNoise(7.1, sr, rnd); biquad(x, 'lp', 2500, 0.5, sr); return B(normalize(loopCrossfade(x, sr, 0.4), 0.7)); })();
  const crackle = B(crackleLoop(6.7, sr, rnd));
  const rain = B(rainLoop(8.3, sr, rnd));
  const thunders = [0, 1, 2].map(() => B(thunderBuf(sr, rnd)));

  const master = ctx.createGain(); master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 12; comp.attack.value = 0.005; comp.release.value = 0.25;
  master.connect(comp).connect(ctx.destination);
  master.gain.setTargetAtTime(0.8, ctx.currentTime, 0.8);

  const loop = (b, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.start(ctx.currentTime + rnd() * 0.05, rnd() * b.duration); return s; };
  const filt = (type, f, Q = 0.7) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; return n; };
  const gain = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const pan = (p) => { const n = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (n) n.pan.value = p; return n; };
  const chain = (...nodes) => { const ns = nodes.filter(Boolean); for (let i = 0; i < ns.length - 1; i++) ns[i].connect(ns[i + 1]); return ns[ns.length - 1]; };

  // near surf (panned left, following the front beach position), distant sea
  const surfF = filt('lowpass', 700), surfG = gain(); chain(loop(brown, 1.0), surfF, surfG, pan(-0.25), master);
  const hissF = filt('bandpass', 2500, 0.6), hissG = gain(); chain(loop(pinkish, 0.9), hissF, hissG, pan(-0.2), master);
  const farF = filt('lowpass', 260), farG = gain(); chain(loop(brown, 0.63), farF, farG, master);
  // wind + howl
  const windF = filt('bandpass', 600, 0.6), windG = gain(); chain(loop(pinkish, 1.13), windF, windG, master);
  const howlF = filt('bandpass', 800, 7), howlG = gain(); chain(loop(brown, 1.4), howlF, howlG, pan(0.2), master);
  // fire: crackle + low rumble + steam hiss
  const fireP = clamp((FIRE.x + 2) / 20, -0.6, 0.6);
  const crG = gain(); chain(loop(crackle, 1), filt('highpass', 600), crG, pan(fireP), master);
  const roarF = filt('lowpass', 170), roarG = gain(); chain(loop(brown, 0.5), roarF, roarG, pan(fireP), master);
  const steamG = gain(); chain(loop(pinkish, 1.6), filt('bandpass', 3800, 0.9), steamG, pan(fireP), master);
  // rain
  const rainG = gain(); chain(loop(rain, 1), rainG, master);
  const rainLowG = gain(); chain(loop(brown, 0.8), filt('lowpass', 400), rainLowG, master);

  const set = (p, v, tc = 0.12) => p.setTargetAtTime(Math.max(0, fin(v)), ctx.currentTime, tc);
  const setF = (p, v, tc = 0.2) => p.setTargetAtTime(clamp(fin(v, 500), 20, 15000), ctx.currentTime, tc);

  let lastT = null, muted = false;
  const played = new Set();
  function gullCall(when, panV, vol) {
    const n = 2 + ((rnd() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const t0 = when + i * (0.22 + rnd() * 0.08), f0 = 1500 + rnd() * 400, d = 0.18 + rnd() * 0.08;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(fin(f0, 1500), t0); o.frequency.exponentialRampToValueAtTime(fin(f0 * 0.62, 900), t0 + d);
      const bp = filt('bandpass', 2100, 2.5), g = gain(0);
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(fin(vol, 0), t0 + 0.02); g.gain.setTargetAtTime(0, t0 + d * 0.6, 0.04);
      chain(o, bp, g, pan(panV), master); o.start(t0); o.stop(t0 + d + 0.3);
    }
  }
  function tick() {
    try {
      const P = G.P; if (!P) return;
      const t = G.uniforms.uTime.value;
      if (lastT === null) lastT = t;
      const U = G.uniforms, surf = U.uSurf.value, T = U.uSurfT.value;
      // surf rhythm: same phase as the shore wave at the front beach (a ≈ 0,78)
      const a = 0.78, ph = P.surfPh + a * 7 + 0.22 * Math.sin(a * 6.2832 * 5) + 0.10 * Math.sin(a * 6.2832 * 13 + 1.3);
      const tau = fract(ph + 0.12) * T;
      const crash = Math.exp(-tau / 1.1), wash = tau < 0.8 * T ? Math.sin(Math.PI * tau / (0.8 * T)) : 0;
      set(surfG.gain, surf * (0.18 + 0.75 * crash) * 0.9);
      setF(surfF.frequency, 380 + 1500 * crash + 600 * surf);
      set(hissG.gain, surf * (0.05 + 0.22 * wash + 0.2 * crash) * 0.8);
      set(farG.gain, 0.12 + 0.35 * P.sea);
      const gust = U.uGust.value, w = P.wind;
      set(windG.gain, (0.02 + 0.55 * Math.pow(w, 1.5)) * (0.75 + 0.5 * gust));
      setF(windF.frequency, 350 + 500 * w + 250 * Math.sin(t * 0.13) + 150 * gust, 0.4);
      set(howlG.gain, Math.max(0, w - 0.55) * 0.5 * (0.6 + 0.4 * Math.sin(t * 0.21)));
      setF(howlF.frequency, 650 + 300 * Math.sin(t * 0.17) + 200 * gust, 0.5);
      const fs = G.fireState || { flame: 0, flick: 1, steam: 0 };
      set(crG.gain, (fs.flame * (0.18 + 0.1 * (fs.flick - 1)) + (P.ember || 0) * 0.02) * (1 - 0.4 * w));
      set(roarG.gain, fs.flame * 0.22 * (0.8 + 0.6 * w));
      set(steamG.gain, (fs.steam || 0) * 0.35);
      set(rainG.gain, P.rain * 0.55, 0.4); set(rainLowG.gain, P.rain * 0.25, 0.4);
      // thunder: same event function as the lightning bolt, delayed by distance (343 m/s, shortened by a factor of 0,6 to be easier to hear)
      if (P.bolt > 0.05) for (const e of listFlashes(lastT - 0.05, t, P.bolt)) {
        if (played.has(e.k)) continue; played.add(e.k);
        const delay = e.dist / 343 * 0.6;
        const s = ctx.createBufferSource(); s.buffer = thunders[e.k % 3];
        const g = gain(clamp(fin(e.strength * Math.pow(2600 / e.dist, 0.8) * 0.9 * P.bolt), 0, 1.2));
        chain(s, filt('lowpass', 2600 * 1800 / e.dist), g, pan(clamp(e.az / 40, -0.8, 0.8)), master);
        s.start(ctx.currentTime + delay);
      }
      // gulls: 3,7 s cells, a hash decides whether there is a call
      const cell = 3.7, k0 = Math.floor(lastT / cell), k1 = Math.floor(t / cell);
      for (let k = k0 + 1; k <= k1; k++) {
        const h = fract(Math.sin(k * 91.7) * 43758.5);
        if (h < 0.55 * P.gulls) gullCall(ctx.currentTime + h * 0.5, (fract(h * 13.1) - 0.5) * 1.4, 0.05 + 0.06 * fract(h * 7.7));
      }
      lastT = t;
    } catch (e) { G.report('audio tick', e); }
  }
  const timer = setInterval(tick, 100);
  tick();
  return {
    ctx,
    setMuted(m) { muted = m; master.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.15); if (!m) ctx.resume(); },
    stop() { clearInterval(timer); ctx.close(); },
    get muted() { return muted; },
  };
}
