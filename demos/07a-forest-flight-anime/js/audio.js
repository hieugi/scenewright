// Sound generated in code (procedural/audio.md). Round 2: music in the idiom of Japanese hand-painted-background animated film scores
// (genre only; melody and harmony written fresh, no piece copied) + the ladybug wing-sound layer blended into the music.
//
// MUSIC — A major, slow waltz 3/4, 88 BPM, 36 bars ≈ 73.6 s, seamless loop:
//   Intro (4 bars: piano states the idea, celesta / harp arpeggios, strings enter slowly) → A (8 bars, piano sings: 4-bar question ending suspended on E, 4-bar answer back to A) → A' (piano, ending
//   with a Lydian color B/A with D#) → B (8 bars, flute leads, piano arpeggiated chords) → A'' (piano, flute answering at phrase ends).
//   Harmony: IVmaj7 → V7 → iii7 → vi7 (Dmaj7 – E7 – C#m7 – F#m7) with ii7, Lydian II/I (B/A), sus4; maj7 / add9 colors.
//   Synthesized instruments: piano (additive harmonics with string inharmonicity, frequency-dependent decay, 2 detuned strings, short noise hammer),
//   strings (2 detuned polyBLEP saws through 2 lowpasses, slow attack, vibrato), flute (sine + small harmonics + breath noise,
//   late vibrato), harp (plucked: fast-decaying harmonics), celesta (sine + bell harmonics), bass (chord root in a low octave, ≤ 73 Hz).
//   Synthesized once into a RING buffer (notes ringing past the end are added to the start) ⇒ seamless loop; concert-hall reverb (ConvolverNode,
//   code-generated IR: early reflections + a 3.2 s darkening tail) runs on the looping stream, so the reverb tail is seamless too.
// WING SOUND — a continuously running layer, only the gain changes (like a game RTPC):
//   - pitch: wingbeat frequency WING_HZ = 82.41 Hz = E2, the dominant of A major (present in A, E7, C#m7, F#m7; the 9th of
//     Dmaj7) ⇒ the buzz blends into the music like a pedal note. The same constant is used for the image (bug.js) — see NOTES;
//   - timbre: low harmonics (PeriodicWave), slight wobble (vibrato 0.5 %), through a 120 Hz highpass (stays out of the bass band ≤ 73 Hz,
//     energy in harmonics 2–4: 165–330 Hz) and a soft 700 Hz lowpass; no transients (source runs constantly, gain = 0 at start);
//   - level: wingbeat intensity × (1 + climb + turn) drives the gain via setTargetAtTime: slow in (τ 0.3 s ≈ 0.9 s), fast out
//     (τ 0.1 s); wings not beating (scene start, still ?view=, turned off by button) ⇒ gain 0. Shares the reverb with the music ⇒ same space.
// Only starts after the first click; every value goes through fin() before entering Web Audio; synthesis is sliced to avoid frame hitches.
import { mulberry32 } from './core.js';
import { WING_HZ } from './flight.js';
import { synthWind, synthStream, synthBirds, waterLevels, birdCall, WIND_LEVEL, STREAM_LEVEL, LAKE_LEVEL, BIRD_LEVEL, AMB_BUS, AMB_REV, BIRD_REV } from './ambient.js';
export { WING_HZ };

const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);
const SR = 32000, BPM = 88, BEAT = 60 / BPM, BAR = 3 * BEAT, BARS = 36, LEN = BARS * BAR;
const mhz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const TAU = 6.283185307179586;

// ---------- the music
// chord per bar: [bass root (midi), string / harp notes]
const CH = {
  Amaj7: [45, [61, 64, 68, 69]], Aadd9: [45, [61, 64, 69, 71]], BA: [45, [63, 66, 69, 71]], E7s4: [40, [64, 69, 71, 74]], E7: [40, [62, 64, 68, 71]],
  Dmaj7: [38, [62, 66, 69, 73]], Cm7: [37, [61, 64, 68, 71]], Fm7: [42, [61, 64, 66, 69]], Bm7: [35, [62, 66, 69, 71]],
};
const FORM = [
  'Amaj7', 'BA', 'Amaj7', 'E7s4',                                         // intro
  'Dmaj7', 'E7', 'Cm7', 'Fm7', 'Dmaj7', 'E7', 'Amaj7', 'Aadd9',          // A
  'Dmaj7', 'E7', 'Cm7', 'Fm7', 'Bm7', 'E7', 'Aadd9', 'BA',               // A'
  'Fm7', 'Cm7', 'Dmaj7', 'Amaj7', 'Bm7', 'Cm7', 'Dmaj7', 'E7s4',         // B
  'Dmaj7', 'E7', 'Cm7', 'Fm7', 'Dmaj7', 'E7', 'Amaj7', 'Aadd9',          // A''
];
// melody: [bar, beat, length (beats), midi]
const mel = (bar0, rows) => rows.map(([b, p, d, m]) => [bar0 + b, p, d, m]);
const INTRO = [[0, 0, 1, 76], [0, 1, 1, 73], [0, 2, 1, 69], [1, 0, 2, 75], [1, 2, 1, 73], [2, 0, 1, 76], [2, 1, 1, 73], [2, 2, 1, 71], [3, 0, 1, 76]];
const A_Q = [[0, 0, 1, 73], [0, 1, 1, 76], [0, 2, 1, 78], [1, 0, 2, 76], [1, 2, 1, 74], [2, 0, 1, 73], [2, 1, 1, 71], [2, 2, 1, 73], [3, 0, 3, 76]];
const A_ANS = [[4, 0, 1, 73], [4, 1, 1, 76], [4, 2, 1, 81], [5, 0, 1.5, 80], [5, 1.5, 0.5, 78], [5, 2, 1, 76], [6, 0, 2, 73], [6, 2, 1, 71], [7, 0, 3, 69]];
const A2_ANS = [[4, 0, 1, 78], [4, 1, 1, 76], [4, 2, 1, 74], [5, 0, 1.5, 74], [5, 1.5, 0.5, 73], [5, 2, 1, 71], [6, 0, 1, 71], [6, 1, 2, 73], [7, 0, 3, 75]];
const A2_Q = [[0, 0, 1, 73], [0, 1, 1, 76], [0, 2, 1, 78], [1, 0, 2, 76], [1, 2, 1, 74], [2, 0, 1, 73], [2, 1, 1, 71], [2, 2, 1, 73], [3, 0, 2, 81], [3, 2, 1, 80]];
const B_FL = [[0, 0, 2, 81], [0, 2, 1, 80], [1, 0, 3, 76], [2, 0, 1, 78], [2, 1, 1, 81], [2, 2, 1, 85], [3, 0, 2, 83], [3, 2, 1, 81],
  [4, 0, 1.5, 86], [4, 1.5, 0.5, 85], [4, 2, 1, 83], [5, 0, 2, 80], [5, 2, 1, 76], [6, 0, 1, 78], [6, 1, 1, 76], [6, 2, 1, 73], [7, 0, 2, 71], [7, 2, 1, 71]];
export function composeScore() {
  const piano = [...mel(0, INTRO), ...mel(4, A_Q), ...mel(4, A_ANS), ...mel(12, A2_Q), ...mel(12, A2_ANS), ...mel(28, A_Q), ...mel(28, A_ANS)];
  const flute = [...mel(20, B_FL), [31, 1, 0.5, 80], [31, 1.5, 0.5, 81], [31, 2, 1, 83], [35, 1, 1, 85], [35, 2, 1, 88], [3, 1, 1, 69], [3, 2, 1, 71]];
  return { piano, flute };
}

// ---------- instruments (each function adds one note into the ring buffer via add(i, l, r))
// recursive sine oscillator: (c, s) rotated by an angle each sample, multiplied by a decay factor ⇒ no sin / exp call per sample
function pianoNote(add, t0, f, dur, vel, pan, rnd) {
  const n0 = Math.round(t0 * SR), tail = 2.2 + 140 / f, n = Math.round((dur + tail) * SR), rel = Math.round(dur * SR);
  const B = 0.00035, P = Math.min(7, Math.floor(5000 / f)), osc = [];
  for (let k = 1; k <= P; k++) {
    const amp = vel * Math.pow(k, -1.15) * (k === 1 ? 1 : 0.8 + 0.4 * vel), tau = (1.6 + 200 / f) / (1 + 0.55 * (k - 1)), dec = Math.exp(-1 / (tau * SR));
    for (const [fk, ph] of [[k * f * Math.sqrt(1 + B * k * k), 0], [k * f * Math.sqrt(1 + B * k * k) * 1.00045, rnd() * TAU]]) { // 2 strings detuned ~0.8 cent ⇒ slow beating
      const w = TAU * fk / SR; osc.push({ c: Math.cos(ph) * amp, s: Math.sin(ph) * amp, cw: Math.cos(w) * dec, sw: Math.sin(w) * dec });
    }
  }
  const relK = Math.exp(-1 / (0.18 * SR)); let env = 1;
  for (let i = 0; i < n; i++) {
    let y = 0;
    for (const o of osc) { const c = o.c * o.cw - o.s * o.sw; o.s = o.c * o.sw + o.s * o.cw; o.c = c; y += o.s; }
    if (i > rel) env *= relK;
    let v = 0.5 * y * env * Math.min(1, i / (0.004 * SR));
    if (i < 0.012 * SR) v += (rnd() * 2 - 1) * vel * 0.12 * (1 - i / (0.012 * SR)); // hammer noise
    add(n0 + i, v * (1 - pan) * 0.06, v * (1 + pan) * 0.06);
    if (env < 1e-4) break;
  }
}
function polyblep(t, dt) { if (t < dt) { t /= dt; return t + t - t * t - 1; } if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; } return 0; }
function stringsChord(add, t0, notes, dur, vel, rnd) {
  const n0 = Math.round(t0 * SR), n = Math.round((dur + 1.2) * SR);
  for (const m of notes) {
    const f = mhz(m), pan = ((m % 7) / 6 - 0.5) * 0.7;
    const osc = [0.9972, 1.0031].map((d) => ({ f: f * d, ph: rnd() }));
    let l1 = 0, l2 = 0; const vph = rnd() * TAU, cut = Math.min(0.35, (1800 + 900 * vel) / SR * TAU);
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = 1 + 0.003 * Math.sin(TAU * 5.1 * t + vph) * Math.min(1, t / 0.6);
      let s = 0; for (const o of osc) { const dt = o.f * vib / SR; o.ph += dt; if (o.ph >= 1) o.ph -= 1; s += 2 * o.ph - 1 - polyblep(o.ph, dt); }
      l1 += (s - l1) * cut; l2 += (l1 - l2) * cut;
      const env = (1 - Math.exp(-t / 0.55)) * (t > dur ? Math.exp(-(t - dur) / 0.4) : 1);
      const v = l2 * env * vel * 0.017;
      add(n0 + i, v * (1 - pan), v * (1 + pan));
    }
  }
}
function fluteNote(add, t0, f, dur, vel, rnd) {
  const n0 = Math.round(t0 * SR), n = Math.round((dur + 0.3) * SR); let bn = 0, bn2 = 0; const vph = rnd() * TAU;
  for (let i = 0; i < n; i++) {
    const t = i / SR, vib = 1 + 0.004 * Math.sin(TAU * 5.2 * t + vph) * Math.min(1, Math.max(0, (t - 0.25) / 0.4));
    const ph = TAU * f * t * vib;
    const w = rnd() * 2 - 1; bn += (w - bn) * 0.25; bn2 += (bn - bn2) * 0.25; // breath: filtered noise
    const env = Math.min(1, t / 0.08) * (t > dur ? Math.exp(-(t - dur) / 0.09) : 1) * (0.92 + 0.08 * Math.sin(TAU * 0.7 * t));
    const s = (Math.sin(ph) + 0.14 * Math.sin(2 * ph) + 0.05 * Math.sin(3 * ph) + (bn - bn2) * 0.35) * env * vel * 0.05;
    add(n0 + i, s * 1.1, s * 0.9);
  }
}
function sinOsc(f, amp, tau, ph = 0) { const w = TAU * f / SR, d = tau ? Math.exp(-1 / (tau * SR)) : 1; return { c: Math.cos(ph) * amp, s: Math.sin(ph) * amp, cw: Math.cos(w) * d, sw: Math.sin(w) * d }; }
function runOsc(osc) { let y = 0; for (const o of osc) { const c = o.c * o.cw - o.s * o.sw; o.s = o.c * o.sw + o.s * o.cw; o.c = c; y += o.s; } return y; }
function pluck(add, t0, f, vel, pan, bell) { // harp (bell = 0) / celesta (bell = 1)
  const n0 = Math.round(t0 * SR), n = Math.round((bell ? 2.2 : 1.8) * SR);
  const osc = bell ? [sinOsc(f, 1, 0.9), sinOsc(f * 4, 0.35, 0.25), sinOsc(f * 2.98, 0.15, 0.35)] : [sinOsc(f, 1, 0.8), sinOsc(2 * f, 0.4, 0.35), sinOsc(3 * f, 0.15, 0.2)];
  for (let i = 0; i < n; i++) { const v = runOsc(osc) * Math.min(1, i / (0.003 * SR)) * vel * 0.03; add(n0 + i, v * (1 - pan), v * (1 + pan)); }
}
function bassNote(add, t0, f, dur, vel) {
  const n0 = Math.round(t0 * SR), n = Math.round((dur + 0.4) * SR), rel = Math.round(dur * SR), rk = Math.exp(-1 / (0.12 * SR));
  const osc = [sinOsc(f, 1, 1.6), sinOsc(2 * f, 0.3, 1.6), sinOsc(3 * f, 0.08, 1.6)]; let e = 1;
  for (let i = 0; i < n; i++) { if (i > rel) e *= rk; const s = runOsc(osc) * (1 - Math.exp(-i / SR * 40)) * e * vel * 0.1; add(n0 + i, s, s); }
}

export function* synthLoop() {
  const N = Math.round(LEN * SR), L = new Float32Array(N), R = new Float32Array(N);
  const add = (i, l, r) => { const k = i % N; L[k] += l; R[k] += r; };
  const rnd = mulberry32(20261122), sc = composeScore();
  const sec = (b) => (b < 4 ? 'intro' : b < 12 ? 'A' : b < 20 ? 'A2' : b < 28 ? 'B' : 'A3');
  for (let b = 0; b < BARS; b++) {
    const [root, tones] = CH[FORM[b]], t0 = b * BAR, part = sec(b);
    // strings: slow entry, swelling in B
    stringsChord(add, t0, tones.map((m) => m - 12 + (m - 12 < 52 ? 12 : 0)), BAR + 0.15, part === 'B' ? 1.0 : part === 'intro' ? 0.95 : 0.8, rnd);
    yield;
    // bass: chord root on beat 1 (kept in the low octave ≤ 73 Hz, leaving 82–330 Hz to the wing sound)
    let bm = root; while (mhz(bm) > 74) bm -= 12; while (mhz(bm) < 36) bm += 12;
    bassNote(add, t0, mhz(bm), BAR * 0.9, part === 'intro' ? 0.6 : 0.85);
    // harp / celesta arpeggio of 6 eighth notes per bar (intro, B: harp rising; A: up and down, sparser)
    const arp = [tones[0], tones[1], tones[2], tones[3], tones[2] + 12, tones[1] + 12];
    const bell = part === 'intro' || part === 'A3';
    for (let k = 0; k < 6; k++) {
      if (part === 'A' && k % 2 === 1) continue;
      const m = (part === 'B' || part === 'intro') ? arp[k] : arp[k] - (k > 3 ? 12 : 0);
      pluck(add, t0 + k * BEAT / 2, mhz(m), (bell ? 0.7 : 0.8) * (k === 0 ? 1 : 0.75), (k / 5 - 0.5) * 0.6, bell && k % 3 === 0 ? 1 : 0);
    }
    yield;
  }
  for (const [b, p, d, m] of sc.piano) { pianoNote(add, (b * 3 + p) * BEAT, mhz(m), d * BEAT * 0.95, 0.62 + 0.12 * (m > 75 ? 1 : 0) + (b < 4 ? 0.14 : 0), 0.1, rnd); yield; }
  for (const [b, p, d, m] of sc.flute) { fluteNote(add, (b * 3 + p) * BEAT, mhz(m), d * BEAT * 0.97, 0.85, rnd); yield; }
  // B: light piano arpeggios in the middle register (accompanying the flute)
  for (let b = 20; b < 28; b++) { const tones = CH[FORM[b]][1]; for (let k = 0; k < 3; k++) pianoNote(add, (b * 3 + k) * BEAT, mhz(tones[k + (k ? 1 : 0)] - 12), BEAT * 0.9, 0.35, -0.2, rnd); yield; }
  // normalize the peak to 0.8
  let pk = 1e-6; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.8 / pk; for (let i = 0; i < N; i++) { L[i] *= g; R[i] *= g; }
  return { L, R, peak: pk };
}
// concert-hall IR: a few early reflections + a diffuse noise tail decaying over 3.2 s, darkening over time (sliding lowpass)
function impulse(sec, r, sr) {
  const n = Math.round(sec * sr), L = new Float32Array(n), R = new Float32Array(n);
  let a = 0, c = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, k = 0.2 + 0.7 * (t / sec); a += ((r() * 2 - 1) - a) * (1 - k); c += ((r() * 2 - 1) - c) * (1 - k);
    const e = Math.min(1, t / 0.02) * Math.exp(-t * 6.9 / sec * 1.0); L[i] = a * e * 0.6; R[i] = c * e * 0.6; }
  for (const [ms, g, pan] of [[11, 0.5, -0.6], [17, 0.42, 0.5], [23, 0.35, -0.2], [31, 0.3, 0.7], [41, 0.24, -0.7], [53, 0.2, 0.3]]) { const i = Math.round(ms / 1000 * sr); L[i] += g * (1 - pan) * 0.5; R[i] += g * (1 + pan) * 0.5; }
  return [L, R];
}

// ---------- wing-sound layer (shared by the page and the offline measurement)
// Round 4 (user: inaudible, even with the music off): laptop speakers barely reproduce below ~150–200 Hz, and round 2 also had a 120 Hz highpass
// that cut the 82 Hz note itself. Now the pitch stays at E2 but the energy is moved to harmonics 2–8 (165–660 Hz) like a real buzz; the ear still hears
// the 82 Hz pitch via the "missing fundamental". Added a "whirr": noise band-passed 250–900 Hz, amplitude-modulated at the wingbeat rate. Level ~−11 dB relative to the music.
export const WING_HARM = [0, 0.08, 0.55, 0.9, 1.0, 0.85, 0.65, 0.45, 0.3, 0.16, 0.08];
export function buildWing(ctx, dest) {
  const osc = ctx.createOscillator(); const re = new Float32Array(WING_HARM.length), im = Float32Array.from(WING_HARM);
  osc.setPeriodicWave(ctx.createPeriodicWave(re, im, { disableNormalization: false })); osc.frequency.value = WING_HZ;
  const vib = ctx.createOscillator(); vib.frequency.value = 6.3; const vibG = ctx.createGain(); vibG.gain.value = WING_HZ * 0.005; vib.connect(vibG); vibG.connect(osc.frequency);
  const trem = ctx.createOscillator(); trem.frequency.value = 3.7; const tremG = ctx.createGain(); tremG.gain.value = 0.06;
  const amp = ctx.createGain(); amp.gain.value = 0.94; trem.connect(tremG); tremG.connect(amp.gain);
  // "whirr": 2 s looping white noise → bandpass → gain modulated by a sine at WING_HZ (0.5 ± 0.5)
  const nb = ctx.createBuffer(1, Math.round(ctx.sampleRate * 2), ctx.sampleRate), nd = nb.getChannelData(0); let sd = 12345;
  for (let i = 0; i < nd.length; i++) { sd = (sd * 1103515245 + 12345) >>> 0; nd[i] = (sd / 4294967296) * 2 - 1; }
  const noise = ctx.createBufferSource(); noise.buffer = nb; noise.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 480; bp.Q.value = 0.7;
  const nAm = ctx.createGain(); nAm.gain.value = 0.5; const mod = ctx.createOscillator(); mod.frequency.value = WING_HZ; const modG = ctx.createGain(); modG.gain.value = 0.5; mod.connect(modG); modG.connect(nAm.gain);
  const nLvl = ctx.createGain(); nLvl.gain.value = 0.35;
  noise.connect(bp); bp.connect(nAm); nAm.connect(nLvl);
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 130; hp.Q.value = 0.6;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.Q.value = 0.5;
  const out = ctx.createGain(); out.gain.value = 0; // control gain (RTPC): 0 when the wings are not beating
  osc.connect(amp); amp.connect(hp); nLvl.connect(hp); hp.connect(lp); lp.connect(out); out.connect(dest);
  const t0 = ctx.currentTime; osc.start(t0); vib.start(t0); trem.start(t0); noise.start(t0); mod.start(t0);
  return { out, nodes: [osc, vib, trem, noise, mod] };
}
export const WING_LEVEL = 0.114; // round 4b: +5 dB per user feedback (−11 dB was still "barely audible" on laptop speakers); round 4: 0.064 ⇒ −11 dB; round 2: 0.0275 ⇒ −17 dB
export const WING_TAU_IN = 0.3, WING_TAU_OUT = 0.1;
export const MUSIC_BUS = 0.62, REV_SEND = 0.3;

export const AUDIO_SR = SR, AUDIO_LEN = LEN;
// shared graph: looping music source + wing layer + ambience → bus → reverb + master (limiter). Ambience (ambient.js) has its own bus: the "Music" button only
// mutes the music bus; the mute-all button mutes the master
const toBuf = (ctx, d) => { const b = ctx.createBuffer(d.ch.length, d.ch[0].length, d.sr); d.ch.forEach((c, i) => b.copyToChannel(c, i)); return b; };
function loopSrc(ctx, buf, dest, gain) { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const g = ctx.createGain(); g.gain.value = gain; s.connect(g); g.connect(dest); return { s, g }; }
function buildGraph(ctx, musicBuffer, r, amb = null) {
  const master = ctx.createGain(); master.gain.value = 0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -8; comp.ratio.value = 12; comp.attack.value = 0.01; comp.release.value = 0.25;
  master.connect(comp); comp.connect(ctx.destination);
  const musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_BUS;
  const wingBus = ctx.createGain(); wingBus.gain.value = 1;
  const rev = ctx.createConvolver(); rev.normalize = true;
  const [iL, iR] = impulse(3.2, r, ctx.sampleRate); const ib = ctx.createBuffer(2, iL.length, ctx.sampleRate); // IR at the same sample rate as the context
  ib.copyToChannel(iL, 0); ib.copyToChannel(iR, 1); rev.buffer = ib;
  const revGain = ctx.createGain(); revGain.gain.value = REV_SEND;
  musicBus.connect(master); musicBus.connect(rev); wingBus.connect(master); wingBus.connect(rev); rev.connect(revGain); revGain.connect(master);
  let src = null;
  if (musicBuffer) { src = ctx.createBufferSource(); src.buffer = musicBuffer; src.loop = true; src.connect(musicBus); }
  const wing = buildWing(ctx, wingBus);
  const out = { master, musicBus, wingBus, src, wing };
  if (amb) {
    const ambBus = ctx.createGain(); ambBus.gain.value = AMB_BUS; ambBus.connect(master);
    const aSend = ctx.createGain(); aSend.gain.value = AMB_REV; ambBus.connect(aSend); aSend.connect(rev);
    out.ambBus = ambBus;
    if (amb.wind) out.wind = loopSrc(ctx, amb.wind, ambBus, WIND_LEVEL);
    if (amb.stream) out.stream = loopSrc(ctx, amb.stream, ambBus, 0);
    out.birdBus = ctx.createGain(); out.birdBus.connect(ambBus); const bSend = ctx.createGain(); bSend.gain.value = BIRD_REV; out.birdBus.connect(bSend); bSend.connect(rev);
  }
  return out;
}
// one bird call (variant, pan, level) scheduled at context time at
function playBird(ctx, gr, birds, call, at) {
  const src = ctx.createBufferSource(); src.buffer = birds[call.variant % birds.length];
  const p = ctx.createStereoPanner(); p.pan.value = fin(call.pan, 0); const g = ctx.createGain(); g.gain.value = fin(BIRD_LEVEL * call.gain, 0);
  src.connect(g); g.connect(p); p.connect(gr.birdBus); src.start(at); src.onended = () => { src.disconnect(); g.disconnect(); p.disconnect(); };
}
const runGen = (gen, slice) => new Promise((resolve) => { const step = () => { const t0 = performance.now(); let res; do { res = gen.next(); } while (!res.done && (!slice || performance.now() - t0 < 6)); if (res.done) resolve(res.value); else setTimeout(step, 8); }; step(); });

export async function startAudio(G, getT, getWing, getPose) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) throw new Error('no Web Audio');
  const ctx = new AC();
  await ctx.resume();
  const st = { musicReady: false, loopSec: LEN, peak: 0, wingHz: WING_HZ, wingGain: 0, wingOn: true, musicOn: true, water: 0, birds: 0 };
  let muted = false, wingOn = true, gr = null;
  // ambience synthesized first (light), then music; both sliced (~6 ms per pass)
  const seed = G.F ? G.F.seed : 1;
  const A = { wind: await runGen(synthWind(), true), stream: await runGen(synthStream(), true), birds: await runGen(synthBirds(seed), true) };
  const gen = synthLoop();
  await new Promise((resolve) => {
    const step = () => { const t0 = performance.now(); let res; do { res = gen.next(); } while (!res.done && performance.now() - t0 < 6);
      if (res.done) { const v = res.value; const b = ctx.createBuffer(2, v.L.length, SR); b.copyToChannel(v.L, 0); b.copyToChannel(v.R, 1); st.peak = v.peak;
        gr = buildGraph(ctx, b, mulberry32(5), { wind: toBuf(ctx, A.wind), stream: toBuf(ctx, A.stream) }); const t0 = ctx.currentTime + 0.05; gr.src.start(t0); gr.wind.s.start(t0); gr.stream.s.start(t0); st.musicReady = true; resolve(); }
      else setTimeout(step, 8); };
    step();
  });
  gr.master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 1.2); // music fades in gradually (outside the loop buffer)
  let lastTarget = -1, lastWater = -1, birdK = 0, nextBird = ctx.currentTime + 3;
  const birdBufs = A.birds.map((b) => toBuf(ctx, b));
  return {
    ctx, stats: () => ({ ...st, state: ctx.state }),
    setMuted(m) { muted = m; gr.master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.15); },
    setWing(on) { wingOn = on; st.wingOn = on; },
    setMusic(on) { st.musicOn = on; gr.musicBus.gain.setTargetAtTime(on ? MUSIC_BUS : 0, ctx.currentTime, 0.25); },
    // called every frame: subject wing state → wing layer gain (setTargetAtTime only when the target changes significantly)
    update(t) {
      const w = getWing ? getWing() : { beating: false, intensity: 0 };
      const target = wingOn && w.beating ? fin(WING_LEVEL * Math.max(0, Math.min(1.4, w.intensity)), 0) : 0;
      if (Math.abs(target - lastTarget) > 0.002 || (target === 0 && lastTarget !== 0)) {
        const g = gr.wing.out.gain; g.cancelScheduledValues(ctx.currentTime); g.setTargetAtTime(target, ctx.currentTime, target > lastTarget ? WING_TAU_IN : WING_TAU_OUT);
        lastTarget = target; st.wingGain = +target.toFixed(4);
      }
      // water sound: by the real distance from the bug to the stream / river edge (lake very faint), smoothed τ 1.5 s
      const P = getPose ? getPose() : null;
      if (P && P.bug && G.F) {
        const wl = waterLevels(G.F, P.bug[0], P.bug[2]), wt = fin(STREAM_LEVEL * wl.flow + LAKE_LEVEL * wl.lake, 0);
        if (Math.abs(wt - lastWater) > 0.002) { gr.stream.g.gain.setTargetAtTime(wt, ctx.currentTime, 1.5); lastWater = wt; st.water = +wt.toFixed(3); }
      }
      // distant birdsong: schedule by seed (gaps 3–13 s, sometimes answering calls), scheduled 0.2 s ahead on the audio clock
      while (nextBird < ctx.currentTime + 0.2) { const c = birdCall(seed, birdK++); playBird(ctx, gr, birdBufs, c, Math.max(ctx.currentTime, nextBird)); st.birds++; nextBird += c.gap; }
    },
  };
}

// ---------- offline measurement (Chromium OfflineAudioContext, same graph as the page): wing layer level vs music, sample jumps when the wing layer
// enters / leaves, wing layer fundamental (autocorrelation)
export async function audioTest(opts = {}) {
  const sec = 10, sr = 48000;
  const v = (() => { const g = synthLoop(); let r; do r = g.next(); while (!r.done); return r.value; })();
  const render = async (withMusic, withWing) => {
    const ctx = new OfflineAudioContext(2, sec * sr, sr);
    let mb = null; if (withMusic) { mb = ctx.createBuffer(2, v.L.length, SR); mb.copyToChannel(v.L, 0); mb.copyToChannel(v.R, 1); }
    const gr = buildGraph(ctx, mb, mulberry32(5)); gr.master.gain.value = 0.9;
    if (gr.src) { if (!withMusic) gr.src.disconnect(); gr.src.start(0); }
    const g = gr.wing.out.gain; g.setValueAtTime(0, 0);
    if (withWing) { g.setTargetAtTime(WING_LEVEL, 2.0, WING_TAU_IN); g.setTargetAtTime(0, 7.0, WING_TAU_OUT); }
    const buf = await ctx.startRendering(); return buf.getChannelData(0);
  };
  const music = await render(true, false), wing = await render(false, true);
  const rms = (a, i0, i1) => { let s = 0; for (let i = i0; i < i1; i++) s += a[i] * a[i]; return Math.sqrt(s / (i1 - i0)); };
  const db = (x) => +(20 * Math.log10(x + 1e-12)).toFixed(1);
  const musicRms = rms(music, 3 * sr, 7 * sr), wingRms = rms(wing, 4 * sr, 7 * sr);
  const maxJump = (a, i0, i1) => { let m = 0; for (let i = i0 + 1; i < i1; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1])); return m; };
  const steadyJump = maxJump(wing, 5 * sr, 6 * sr), onJump = maxJump(wing, 1.9 * sr, 3 * sr), offJump = maxJump(wing, 6.9 * sr, 8 * sr);
  // autocorrelation over the steady part: period within 8–16 ms
  const seg = wing.subarray(5 * sr, 5 * sr + 8192); let best = 0, lag = 0;
  for (let L = Math.floor(sr / 130); L < Math.floor(sr / 60); L++) { let s = 0; for (let i = 0; i < seg.length - L; i++) s += seg[i] * seg[i + L]; if (s > best) { best = s; lag = L; } }
  // parabolic interpolation around the peak
  const ac = (L) => { let s = 0; for (let i = 0; i < seg.length - L; i++) s += seg[i] * seg[i + L]; return s; };
  const y0 = ac(lag - 1), y1 = ac(lag), y2 = ac(lag + 1), d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2);
  const tail = rms(wing, 8.5 * sr, 9.5 * sr), head = rms(wing, 0.5 * sr, 1.5 * sr);
  // wing layer spectrum (1 s steady part): energy below / above 150 Hz via Goertzel on a 10 Hz grid (40–3000 Hz)
  const seg2 = wing.subarray(5 * sr, 6 * sr); let lo = 0, hi = 0, h1 = 0;
  for (let f = 40; f <= 3000; f += 10) { const w = 2 * Math.PI * f / sr, cw = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = 0; i < seg2.length; i++) { const s0 = seg2[i] + cw * s1 - s2; s2 = s1; s1 = s0; } const pw = s1 * s1 + s2 * s2 - cw * s1 * s2; if (f < 150) lo += pw; else hi += pw; }
  // ambience: wind, water (at full level), birds (seed-1 schedule over 12 s) vs music; water-level curve when flying over a stream (opts.waterCurve:
  // [{t, level}] every 1/30 s, applied with setTargetAtTime exactly like update()); largest sample jump of the water layer; wind / water loop seams
  const A = { wind: (() => { const g = synthWind(); let x; do x = g.next(); while (!x.done); return x.value; })(), stream: (() => { const g = synthStream(); let x; do x = g.next(); while (!x.done); return x.value; })(), birds: (() => { const g = synthBirds(1); let x; do x = g.next(); while (!x.done); return x.value; })() };
  const renderAmb = async (which, secA = 12) => {
    const ctx = new OfflineAudioContext(2, secA * sr, sr);
    const gr = buildGraph(ctx, null, mulberry32(5), { wind: which.wind ? toBuf(ctx, A.wind) : null, stream: which.stream ? toBuf(ctx, A.stream) : null }); gr.master.gain.value = 0.9;
    if (gr.wind) gr.wind.s.start(0);
    if (gr.stream) { gr.stream.s.start(0); if (which.curve) { let last = -1; gr.stream.g.gain.setValueAtTime(0, 0); for (const c of which.curve) { const wt = STREAM_LEVEL * c.level; if (Math.abs(wt - last) > 0.002) { gr.stream.g.gain.setTargetAtTime(wt, c.t, 1.5); last = wt; } } } else gr.stream.g.gain.value = STREAM_LEVEL; }
    if (which.birds) { const bb = A.birds.map((b) => toBuf(ctx, b)); let tb = 0.5; for (let k = 0; tb < secA - 1; k++) { const c = birdCall(1, k); playBird(ctx, gr, bb, c, tb); tb += c.gap; } }
    if (which.wingToo) gr.wing.out.gain.value = WING_LEVEL;
    const buf = await ctx.startRendering(); return buf.getChannelData(0);
  };
  const wind = await renderAmb({ wind: 1 }), stream = await renderAmb({ stream: 1 }), birdsR = await renderAmb({ birds: 1 }), ambAll = await renderAmb({ wind: 1, stream: 1 });
  const wingAlone = await renderAmb({ wingToo: 1 });
  const out = {};
  out.windVsMusicDb = +(db(rms(wind, 2 * sr, 11 * sr)) - db(musicRms)).toFixed(1); out.streamVsMusicDb = +(db(rms(stream, 2 * sr, 11 * sr)) - db(musicRms)).toFixed(1);
  out.birdsVsMusicDb = +(db(rms(birdsR, 1 * sr, 11 * sr)) - db(musicRms)).toFixed(1);
  out.wingVsAmbientDb = +(db(rms(wingAlone, 2 * sr, 11 * sr)) - db(rms(ambAll, 2 * sr, 11 * sr))).toFixed(1); // wing sound vs wind + full water
  out.windStreamLoopJump = { wind: +Math.abs(A.wind.ch[0][0] - A.wind.ch[0][A.wind.ch[0].length - 1]).toFixed(4), stream: +Math.abs(A.stream.ch[0][0] - A.stream.ch[0][A.stream.ch[0].length - 1]).toFixed(4) };
  if (opts.waterCurve) {
    const secC = Math.ceil(opts.waterCurve[opts.waterCurve.length - 1].t) + 1, w = await renderAmb({ stream: 1, curve: opts.waterCurve }, secC);
    const lv = []; for (let k = 0; k + 1 <= secC * 2 - 1; k++) lv.push(db(rms(w, k * sr / 2, (k + 1) * sr / 2)));
    let steps = 0; for (let k = 1; k < lv.length; k++) if (lv[k] > -70 && lv[k - 1] > -70) steps = Math.max(steps, Math.abs(lv[k] - lv[k - 1]));
    out.waterPass = { rmsDbPerHalfSec: lv, maxStepDbPerHalfSec: +steps.toFixed(1), maxSampleJump: +maxJump(w, 0, w.length).toFixed(4) };
  }
  return { ...out, musicRmsDb: db(musicRms), wingRmsDb: db(wingRms), wingVsMusicDb: +(db(wingRms) - db(musicRms)).toFixed(1),
    jump: { steady: +steadyJump.toFixed(5), onset: +onJump.toFixed(5), release: +offJump.toFixed(5) }, silentBeforeDb: db(head), silentAfterDb: db(tail),
    wingF0Hz: +(sr / (lag + d)).toFixed(2), wingHz: WING_HZ, energyAbove150Hz: +(hi / (lo + hi)).toFixed(3) };
}
