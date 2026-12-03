// audio.js — every sound synthesized with Web Audio, triggered by clip events (anim notifies) so it lands on the
// contact frame. Continuous layers: scarf flutter (gain from cloth speed) and a soft wind bed.
export class Sfx {
  constructor() { this.ctx = null; this.enabled = true; this.log = []; }
  // must be called from a user gesture (click / key)
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = 0.75;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    // short courtyard reverb from a generated impulse
    this.rev = ctx.createConvolver(); this.rev.buffer = this.impulse(0.9, 2.8);
    this.revSend = ctx.createGain(); this.revSend.gain.value = 0.16; this.revSend.connect(this.rev).connect(this.master);
    this.noiseBuf = this.makeNoise(2);
    // continuous: wind bed (brown-ish noise, low) and scarf flutter (band-passed noise, gain driven per frame)
    this.wind = this.loopNoise(260, 0.6, 0.025);
    this.flutter = this.loopNoise(1500, 1.2, 0);
  }
  makeNoise(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; d[i] = w; last = last * 0.98 + w * 0.02; }
    return b;
  }
  impulse(sec, decay) {
    const n = this.ctx.sampleRate * sec, b = this.ctx.createBuffer(2, n, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  loopNoise(freq, q, gain) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = gain;
    s.connect(f).connect(g).connect(this.master); s.start();
    return { s, f, g };
  }
  // ---------------------------------------------------------------- building blocks
  out(pan = 0, rev = true) {
    const ctx = this.ctx, g = ctx.createGain(), p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p).connect(this.master); if (rev) p.connect(this.revSend);
    return g;
  }
  noise(dest, t, dur, { type = 'bandpass', f0 = 1000, f1 = f0, q = 1, gain = 0.5, attack = 0.003 } = {}) {
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  tone(dest, t, dur, { f0 = 200, f1 = f0, type = 'sine', gain = 0.4, attack = 0.004 } = {}) {
    const ctx = this.ctx, o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  // ---------------------------------------------------------------- events
  play(name, o = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + 0.005, pan = o.pan || 0, v = o.gain ?? 1, r = () => 0.9 + Math.random() * 0.2;
    this.log.push({ name, at: performance.now() });
    if (this.log.length > 200) this.log.shift();
    const d = this.out(pan);
    switch (name) {
      case 'footL': case 'footR': {
        const run = o.gait === 'run', grass = o.surface === 'grass', k = (run ? 1.25 : 0.8) * v;
        this.tone(d, t, 0.06, { f0: 110 * r(), f1: 60, gain: 0.32 * k });                                   // pad thump
        this.noise(d, t, grass ? 0.11 : 0.05, { f0: grass ? 3200 : 1300 * r(), f1: grass ? 1800 : 500, q: grass ? 0.7 : 1.4, gain: (grass ? 0.16 : 0.2) * k });
        if (!grass) this.noise(d, t + 0.012, 0.012, { type: 'highpass', f0: 5000, gain: 0.05 * k });      // claw tick
        break;
      }
      case 'launch':
        this.noise(d, t, 0.28, { f0: 350, f1: 1400, q: 0.8, gain: 0.18 * v, attack: 0.03 });
        this.tone(d, t, 0.12, { f0: 140, f1: 80, gain: 0.25 * v });
        break;
      case 'land': {
        const k = Math.min(1.6, 0.5 + (o.impact || 2) / 4) * v;
        this.tone(d, t, 0.22, { f0: 85, f1: 42, gain: 0.5 * k });
        this.noise(d, t, 0.14, { type: 'lowpass', f0: 900, f1: 200, gain: 0.3 * k });
        this.noise(d, t + 0.02, 0.25, { f0: 1800, f1: 900, q: 0.9, gain: 0.07 * k, attack: 0.02 });       // cloth settle
        break;
      }
      case 'swing':
        this.noise(d, t, 0.16, { f0: 400, f1: 3200, q: 2.4, gain: 0.42 * v, attack: 0.025 });          // short, bright: anime swing
        break;
      case 'impact': {
        this.tone(d, t, 0.2, { f0: 150, f1: 55, gain: 0.6 * v });
        this.noise(d, t, 0.12, { type: 'lowpass', f0: 1400, f1: 300, gain: 0.35 * v });                    // straw thud
        for (const [f, g, dur] of [[523, 0.13, 0.8], [1381, 0.09, 0.5], [2316, 0.06, 0.35], [3511, 0.03, 0.22]]) this.tone(d, t, dur, { f0: f, gain: g * v, type: 'sine' }); // wrench ring
        break;
      }
      case 'hurt':
        this.tone(d, t, 0.14, { f0: 120, f1: 60, gain: 0.35 * v });
        this.noise(d, t, 0.18, { f0: 600, f1: 420, q: 3, gain: 0.12 * v });                                // breath "huff"
        this.noise(d, t + 0.03, 0.3, { f0: 2200, f1: 1100, q: 0.8, gain: 0.08 * v, attack: 0.03 });
        break;
      case 'castCharge':
        this.tone(d, t, 0.55, { f0: 260, f1: 780, type: 'triangle', gain: 0.08 * v, attack: 0.2 });
        this.noise(d, t, 0.55, { f0: 4000, f1: 8000, q: 2, gain: 0.05 * v, attack: 0.3 });
        break;
      case 'cast': {
        for (const [f, g] of [[659, 0.1], [988, 0.08], [1319, 0.06], [1976, 0.035]]) this.tone(d, t, 1.6, { f0: f, gain: g * v, type: 'sine', attack: 0.01 });
        for (let i = 0; i < 10; i++) this.tone(d, t + i * 0.05 + Math.random() * 0.03, 0.25, { f0: 2400 + Math.random() * 2400, gain: 0.025 * v });
        this.tone(d, t, 0.6, { f0: 70, f1: 45, gain: 0.35 * v, attack: 0.02 });
        this.noise(d, Math.max(0, t - 0.1), 0.2, { f0: 600, f1: 3000, q: 1.6, gain: 0.25 * v, attack: 0.03 });   // whoosh of the thrust
        break;
      }
      case 'wave': case 'bow': case 'sitDown': case 'standUp':
        this.noise(d, t, 0.35, { f0: 1600, f1: 900, q: 0.9, gain: 0.08 * v, attack: 0.06 });
        if (name === 'sitDown') this.tone(d, t + 0.18, 0.18, { f0: 90, f1: 50, gain: 0.3 * v });
        break;
    }
  }
  // per frame: scarf flutter from cloth speed (m/s), wind gain
  setFlutter(speed, wind = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = Math.min(1, Math.max(0, (speed - 0.4) / 3.5));
    this.flutter.g.gain.setTargetAtTime(0.11 * k * k, t, 0.08);
    this.flutter.f.frequency.setTargetAtTime(900 + 1600 * k, t, 0.1);
    this.wind.g.gain.setTargetAtTime(0.02 + 0.03 * wind, t, 0.5);
  }
}
