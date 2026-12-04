// Music and air, all generated in code (Web Audio): a zither in the pentatonic gong mode, a flowing melody over a
// low arpeggio that never stops, now and then a glissando sweep, into a soft hall reverb; a quiet bed of wind that follows the breeze. Starts on the first
// click or key (browsers block sound before a gesture); M mutes.

const SCALE = [0, 2, 4, 7, 9];                                      // gong mode: do re mi sol la
const BASE = 146.83;                                                // D3

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** A plucked string by Karplus-Strong: a noise burst through a damped delay line, a little brighter at the attack. */
function pluck(ctx, freq, dur, r) {
  const sr = ctx.sampleRate, n = Math.floor(sr * dur), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const N = Math.max(2, Math.round(sr / freq)), line = new Float32Array(N);
  for (let i = 0; i < N; i++) line[i] = (r() * 2 - 1) * (0.6 + 0.4 * Math.sin((i / N) * Math.PI));   // a pluck near the bridge
  let p = 0, prev = 0;
  const damp = 0.9985 - Math.min(0.006, freq / 200000);           // long ringing strings: notes run into each other
  for (let i = 0; i < n; i++) {
    const cur = line[p], nxt = line[(p + 1) % N];
    const v = damp * (0.5 * (cur + nxt));
    line[p] = v * 0.98 + prev * 0.02;
    prev = v;
    d[i] = cur;
    p = (p + 1) % N;
  }
  const att = Math.floor(sr * 0.004);                               // soften the click of the attack
  for (let i = 0; i < att; i++) d[i] *= i / att;
  return buf;
}

/** A hall: exponentially decaying stereo noise. */
function hall(ctx, secs = 3.8) {
  const sr = ctx.sampleRate, n = Math.floor(sr * secs), b = ctx.createBuffer(2, n, sr), r = rng(7);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
  return b;
}

export class Music {
  constructor() { this.started = false; this.muted = false; this.windLevel = 0; }

  start() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.started = true;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.master.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 3);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.dry = ctx.createGain(); this.dry.gain.value = 0.75; this.dry.connect(this.master);
    const rev = ctx.createConvolver(); rev.buffer = hall(ctx);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.45;
    this.wet.connect(rev).connect(this.master);
    // the strings, rendered once
    const r = rng(12);
    this.notes = [];
    for (let oct = 0; oct < 3; oct++) for (const s of SCALE) {
      const f = BASE * Math.pow(2, oct + s / 12);
      this.notes.push({ f, buf: pluck(ctx, f, oct === 0 ? 6 : 4.5, r) });
    }
    // wind: brown noise through a moving band-pass, level follows the breeze
    const n = ctx.sampleRate * 4, wb = ctx.createBuffer(1, n, ctx.sampleRate), wd = wb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (r() * 2 - 1)) / 1.02; wd[i] = last * 3.5; }
    const src = ctx.createBufferSource(); src.buffer = wb; src.loop = true;
    this.windBp = ctx.createBiquadFilter(); this.windBp.type = 'bandpass'; this.windBp.frequency.value = 420; this.windBp.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    src.connect(this.windBp).connect(this.windGain).connect(this.master);
    src.start();
    this.r = rng(Date.now() & 0xffff);
    this.idx = 9; this.left = 0; this.phrases = 0; this.bassStep = 0; this.chord = 0;
    this.chords = [0, 3, 1, 4];                                     // low roots: do, sol, re, la (scale steps)
    this.tBass = this.tMel = ctx.currentTime + 0.8;
    this.timer = setInterval(() => this.schedule(), 200);
  }

  /** One string: a pluck, then the left hand presses the string so the pitch bends and wavers (the zither's voice). */
  play(i, t, vel = 1, bend = 0) {
    (this.times ||= []).push(t); if (this.times.length > 400) this.times.shift();   // for __check: note onsets
    const ctx = this.ctx, note = this.notes[Math.max(0, Math.min(this.notes.length - 1, i))];
    const s = ctx.createBufferSource(); s.buffer = note.buf;
    const g = ctx.createGain(); g.gain.value = 0.26 * vel;
    s.playbackRate.setValueAtTime(1, t);
    if (bend) { s.playbackRate.linearRampToValueAtTime(1 + bend, t + 0.25); s.playbackRate.linearRampToValueAtTime(1, t + 0.7); }
    s.playbackRate.setTargetAtTime(1 + 0.004 * (this.r() - 0.5), t + 0.8, 0.3);   // a slow waver
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { pan.pan.value = (note.f / 600 - 0.5) * 0.6; s.connect(g).connect(pan); pan.connect(this.dry); pan.connect(this.wet); }
    else { s.connect(g); g.connect(this.dry); g.connect(this.wet); }
    s.start(t);
  }

  /**
   * The music runs on its own clock, scheduled 1.5 s ahead from a timer, so a slow frame never delays a note.
   * Beat = 0.375 s (80 bpm in eighth notes). A low arpeggio (root, fifth, octave, fifth) plays on every second beat
   * without a break; the melody runs in phrases of 8-14 notes, mostly stepwise, with pitch bends and an occasional
   * quick run, and only a short breath between phrases; every few phrases a glissando sweeps up the strings.
   */
  schedule() {
    const ctx = this.ctx, r = this.r, B = 0.375;
    const ahead = ctx.currentTime + 1.5;
    while (this.tBass < ahead) {                                     // the bass arpeggio, never silent
      const pat = [0, 3, 5, 3], root = this.chords[this.chord];
      this.play(root + pat[this.bassStep % 4], this.tBass, 0.45);
      this.bassStep++;
      if (this.bassStep % 8 === 0) this.chord = (this.chord + (r() < 0.6 ? 1 : 2)) % this.chords.length;
      this.tBass += B * 2;
    }
    while (this.tMel < ahead) {
      if (this.left <= 0) {                                          // a new phrase
        this.left = 8 + Math.floor(r() * 7);
        this.tMel += B * (1 + Math.floor(r() * 3));                  // a short breath
        if (++this.phrases % 3 === 0) {                              // a glissando sweep, the zither's signature
          const top = 10 + Math.floor(r() * 4);
          for (let q = 0; q < 7; q++) this.play(top - 6 + q, this.tMel + q * 0.045, 0.35 + q * 0.05);
          this.tMel += B * 2;
        }
      }
      const step = r() < 0.75 ? (r() < 0.5 ? -1 : 1) : (r() < 0.5 ? -2 : 2);
      this.idx = Math.max(6, Math.min(this.notes.length - 1, this.idx + step));
      const bend = r() < 0.18 ? (r() < 0.5 ? 0.06 : 0.11) : 0;
      this.play(this.idx, this.tMel, 0.75 + 0.25 * r(), bend);
      if (r() < 0.1) { this.play(this.idx + 1, this.tMel + B * 0.5, 0.5); }   // a grace note between beats
      this.tMel += B * [1, 1, 1, 2, 2, 0.5][Math.floor(r() * 6)];
      this.left--;
    }
  }

  update(wind) {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    const gust = 0.6 + 0.4 * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1);
    this.windGain.gain.setTargetAtTime(0.09 * wind * gust, t, 0.4);
    this.windBp.frequency.setTargetAtTime(320 + 260 * gust, t, 0.6);
  }

  toggle() {
    if (!this.started) { this.start(); return; }
    this.muted = !this.muted;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.3);
  }
}
