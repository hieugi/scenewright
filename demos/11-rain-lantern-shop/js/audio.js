// audio.js: synthesised sound only (Web Audio). Rain bed (on stone, on water) as two flat loops of different lengths,
// eave drips, thunder after each 'lightning' event delayed by distance / 343 m/s, a soft CRT hum and a café-sign buzz
// scaled by camera distance, a soft chime on 'interact'. Master: gentle compressor + tanh ceiling (peaks < -1 dBFS).
// Sound starts on the Enter gesture ('enter' event) or the first pointer/key gesture; suspended while the tab is hidden.
// References: scenewright-procedural audio.md §4, §5, §8, §11; the event governor below follows templates/sfx-governor.js
// (ideas from papertrails' paper sound engine, MIT, (c) 2026 Shikhar; re-implemented in the scenewright template).

const SPEED_OF_SOUND = 343;
const fin = (x, d = 0) => (Number.isFinite(x) ? x : d);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function mulberry32(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---- governor (copy of scenewright-procedural templates/sfx-governor.js, trimmed to what this page uses)
class SfxGovernor {
  constructor(o) {
    this.o = { rate: 24, burst: 8, maxVoices: 12, duckK: 0.35, jitter: 1 / 60, minSpacing: 0.16, pitchJitter: 0.04, ...o };
    this.now = o.now; this.rng = o.rng; this.tokens = this.o.burst; this.tLast = null; this.voices = [];
    this.lastStart = new Map(); this.lastVariant = new Map(); this.nextId = 1; this.stats = { started: 0, dropped: 0, stolen: 0 };
  }
  _refill(t) { if (this.tLast != null) this.tokens = Math.min(this.o.burst, this.tokens + (t - this.tLast) * this.o.rate);
    this.tLast = t; this.voices = this.voices.filter(v => v.end > t); }
  pickVariant(name, n) { if (n <= 1) return 0; const last = this.lastVariant.get(name);
    let i = Math.floor(this.rng() * (n - 1)); if (last != null && i >= last) i++; this.lastVariant.set(name, i); return i; }
  request(req) {
    const o = this.o, t = this.now(); this._refill(t);
    const ls = this.lastStart.get(req.name);
    if (ls != null && t - ls < o.minSpacing) { this.stats.dropped++; return null; }
    if (this.tokens < 1) { this.stats.dropped++; return null; }
    let steal = null;
    if (this.voices.length >= o.maxVoices) {
      let q = 0; for (let i = 1; i < this.voices.length; i++) if (this.voices[i].gain < this.voices[q].gain) q = i;
      if (this.voices[q].gain > (req.gain ?? 1) && !(req.priority > 0)) { this.stats.dropped++; return null; }
      steal = this.voices[q].id; this.voices.splice(q, 1); this.stats.stolen++;
    }
    this.tokens -= 1; this.lastStart.set(req.name, t);
    const gain = (req.gain ?? 1) / Math.sqrt(1 + o.duckK * this.voices.length), id = this.nextId++;
    this.voices.push({ id, name: req.name, gain, end: t + (req.dur ?? 0.2) }); this.stats.started++;
    return { id, gain, steal, delay: this.rng() * o.jitter, pitch: 1 + (this.rng() * 2 - 1) * o.pitchJitter };
  }
}

function anchorPoint(THREE, a, fallback) {
  if (!a) return fallback.clone();
  if (a.isVector3) return a.clone();
  if (a.isBox3) { const c = new THREE.Vector3(); a.getCenter(c); c.y = a.max.y; return c; }
  if (a.isObject3D) { a.updateWorldMatrix(true, false); return a.getWorldPosition(new THREE.Vector3()); }
  if (Array.isArray(a) && a.length >= 3) return new THREE.Vector3(a[0], a[1], a[2]);
  if (a.position) return anchorPoint(THREE, a.position, fallback);
  if (typeof a.x === 'number') return new THREE.Vector3(a.x, a.y ?? fallback.y, a.z ?? fallback.z);
  return fallback.clone();
}

// ---- offline synthesis helpers (plain arrays, then AudioBuffers)
function rms(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * a[i]; return Math.sqrt(s / Math.max(1, a.length)); }
function normRms(chs, target = 1) { const r = Math.sqrt(chs.reduce((s, c) => s + rms(c) ** 2, 0) / chs.length) || 1;
  for (const c of chs) for (let i = 0; i < c.length; i++) c[i] *= target / r; return chs; }
function onePoleLP(a, fc, sr) { const k = 1 - Math.exp(-2 * Math.PI * fc / sr); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] = y; } return a; }
function onePoleHP(a, fc, sr) { const k = 1 - Math.exp(-2 * Math.PI * fc / sr); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] -= y; } return a; }
function pink(n, rnd) { const o = new Float32Array(n); let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < n; i++) { const w = rnd() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
    o[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; } return o; }
// loop with a head–tail crossfade (equal power); no fade inside the loop, level flat over time
function loopify(gen, len, fade) { const raw = gen(len + fade), out = raw.slice(0, len);
  for (let i = 0; i < fade; i++) { const t = i / fade; out[i] = raw[i] * Math.sqrt(t) + raw[len + i] * Math.sqrt(1 - t); } return out; }

function rainStone(n, sr, rnd) {            // dense crackle of drops on paving + a soft hiss bed
  const o = new Float32Array(n), bed = onePoleLP(pink(n, rnd), 3500, sr);
  const rate = 2200 / sr;
  for (let i = 0; i < n; i++) {
    if (rnd() < rate) { const amp = Math.pow(rnd(), 2.2) * 1.0, len = 20 + Math.floor(rnd() * 90), dec = 0.25 + rnd() * 0.4;
      for (let k = 0; k < len && i + k < n; k++) o[i + k] += amp * (rnd() * 2 - 1) * Math.exp(-k / (len * dec)); }
    o[i] += bed[i] * 0.55;
  }
  return onePoleHP(o, 900, sr);
}
function rainWater(n, sr, rnd) {            // softer, darker: drops on the river, small plinks
  const o = onePoleLP(onePoleLP(pink(n, rnd), 900, sr), 1400, sr);
  for (let i = 0; i < n; i++) o[i] *= 1.4;
  const rate = 22 / sr;
  for (let i = 0; i < n; i++) if (rnd() < rate) {
    const f0 = 900 + rnd() * 900, len = Math.floor(sr * (0.018 + rnd() * 0.02)), amp = 0.05 + rnd() * 0.1; let ph = 0;
    for (let k = 0; k < len && i + k < n; k++) { const t = k / len; ph += 2 * Math.PI * f0 * (1 + 0.9 * t) / sr; o[i + k] += amp * Math.sin(ph) * Math.sin(Math.PI * t); }
  }
  return o;
}
function dripBuffer(ac, rnd, v) {
  const sr = ac.sampleRate, n = Math.floor(sr * 0.09), b = ac.createBuffer(1, n, sr), d = b.getChannelData(0);
  const f0 = 520 + v * 130 + rnd() * 60, glide = 1.7 + rnd() * 0.6; let ph = 0;
  for (let i = 0; i < n; i++) { const t = i / sr, e = Math.exp(-t / 0.018) * Math.min(1, t / 0.0015);
    ph += 2 * Math.PI * f0 * (1 + (glide - 1) * Math.min(1, t / 0.03)) / sr;
    d[i] = 0.6 * e * Math.sin(ph) + (i < sr * 0.004 ? (rnd() * 2 - 1) * 0.3 * (1 - i / (sr * 0.004)) : 0); }
  return b;
}
function thunderBuffer(ac, rnd, distance, intensity) {
  const sr = ac.sampleRate, dur = clamp(4 + distance / 2500, 4.5, 8), n = Math.floor(sr * dur);
  const L = new Float32Array(n), R = new Float32Array(n);
  const near = clamp(1 - (distance - 800) / 5000, 0, 1);
  const rise = 0.04 + (1 - near) * 0.35;
  const rolls = 3 + Math.floor(rnd() * 3), bumps = [];
  for (let k = 0; k < rolls; k++) bumps.push([rise + rnd() * dur * 0.45, 0.25 + rnd() * 0.6, 0.4 + rnd() * 0.6]);
  for (const C of [L, R]) {
    let b = 0; const cut0 = 300 + near * 1700;
    for (let i = 0; i < n; i++) { b = 0.985 * b + (rnd() * 2 - 1) * 0.15; C[i] = b; }   // brown-ish rumble
    // falling cutoff in blocks
    const blk = 512; let y = 0;
    for (let s = 0; s < n; s += blk) { const t = s / sr, fc = 70 + cut0 * Math.exp(-t / (0.5 + 0.6 * (1 - near))), k = 1 - Math.exp(-2 * Math.PI * fc / sr);
      for (let i = s; i < Math.min(n, s + blk); i++) { y += k * (C[i] - y); C[i] = y; } }
    for (let i = 0; i < n; i++) { const t = i / sr;
      let env = Math.min(1, t / rise) * Math.exp(-Math.max(0, t - rise) / (dur * 0.33));
      for (const [bt, bw, ba] of bumps) env += ba * Math.exp(-((t - bt) * (t - bt)) / (2 * bw * bw * 0.2));
      C[i] *= env * Math.min(1, (dur - t) / 0.4); }
    if (near > 0.2) for (let k = 0; k < 14 * near; k++) {                 // crackle at the start for near strikes
      const at = Math.floor(sr * (0.01 + rnd() * 0.25)), len = Math.floor(sr * 0.004), a = (0.5 + rnd()) * near;
      for (let i = 0; i < len && at + i < n; i++) C[at + i] += a * (rnd() * 2 - 1) * (1 - i / len); }
  }
  // normalise the loudest second to RMS 1 (so the level relative to the rain bed is set by one gain)
  const win = sr; let best = 0;
  for (let s = 0; s + win < n; s += sr / 4) { let e = 0; for (let i = s; i < s + win; i += 4) e += L[i] * L[i] + R[i] * R[i]; best = Math.max(best, e / (win / 2)); }
  const g = 1 / Math.sqrt(best || 1);                     // round 3: intensity moved into thunderOverDb (it broke the 6–12 dB band)
  for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; }
  const buf = ac.createBuffer(2, n, sr); buf.copyToChannel(L, 0); buf.copyToChannel(R, 1); return buf;
}
function reverbIR(ac, rnd, secs = 3.2) {
  const sr = ac.sampleRate, n = Math.floor(sr * secs), b = ac.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = (rnd() * 2 - 1) * Math.pow(1 - i / n, 2.5) * Math.exp(-i / (sr * 0.9)); onePoleLP(d, 3000, sr); }
  return b;
}

// master chain: compressor (Chromium adds its own make-up gain) -> tanh ceiling 0.744 (-2.57 dBFS) -> out
function buildMaster(ac) {
  const master = ac.createGain();
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.25;
  const shaper = ac.createWaveShaper(); const C = 0.95, curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) { const x = i / 1024 - 1; curve[i] = C * Math.tanh(x / C); }   // ceiling 0.744 (-2.6 dBFS)
  shaper.curve = curve; shaper.oversample = '2x';
  const analyser = ac.createAnalyser(); analyser.fftSize = 2048;
  master.connect(comp); comp.connect(shaper); shaper.connect(ac.destination); shaper.connect(analyser);
  return { master, comp, shaper, analyser };
}
// levels (linear): rain bed about -26 dBFS RMS in total before the master (-22 dBFS after its make-up gain)
const G_STONE = 0.04, G_WATER = 0.028, RAIN_RMS = Math.hypot(G_STONE, G_WATER);
// Thunder gain over the rain bed, set before the master (nearer and stronger = louder). The master compressor squeezes
// the thunder much more than the bed, so the set range is wider than the heard one: measureMix() (round 3, Chromium
// offline render) gives set 8 -> heard 6.4 dB and set 18 -> heard 10.8 dB (thunder alone over the bed, loudest 1 s);
// the whole mix's peak stays at -2.4 dBFS or lower. Distance spans lightning.js's 700–3500 m strikes.
const thunderOverDb = (distance, intensity) =>
  clamp(18 - 10 * clamp((distance - 1000) / 2500, 0, 1) + 3 * Math.log2(clamp(fin(intensity, 1), 0.2, 2)), 8, 18);
const rainLoop = (ac, fn, secs, rnd) => {
  const sr = ac.sampleRate, len = Math.floor(sr * secs), fade = Math.floor(sr * 0.25);
  const chs = normRms([loopify(m => fn(m, sr, rnd), len, fade), loopify(m => fn(m, sr, rnd), len, fade)]);
  const b = ac.createBuffer(2, len, sr); b.copyToChannel(chs[0], 0); b.copyToChannel(chs[1], 1); return b;
};

// Offline check of the mix (tests and tuning): rain bed + one thunder through the real master chain, rendered in an
// OfflineAudioContext. Returns the bed RMS, the loudest 1 s of the thunder, their difference and the sample peak, in dB.
export async function measureMix({ distance = 1500, intensity = 1, seed = 11, secs = 13, at = 4, overDbSet = null } = {}) {
  const sr = 44100, oac = new OfflineAudioContext(2, sr * secs, sr), rnd = mulberry32(seed * 977 + 5);
  const core = buildMaster(oac);
  const verb = oac.createConvolver(); verb.buffer = reverbIR(oac, rnd); const vg = oac.createGain(); vg.gain.value = 0.45;
  verb.connect(vg); vg.connect(core.master);
  for (const [fn, len, g] of [[rainStone, 10.0, G_STONE], [rainWater, 7.37, G_WATER]]) {
    const s = oac.createBufferSource(); s.buffer = rainLoop(oac, fn, len, rnd); s.loop = true;
    const gn = oac.createGain(); gn.gain.value = g; s.connect(gn); gn.connect(core.master); s.start(0);
  }
  const overDb = overDbSet ?? thunderOverDb(distance, intensity);
  const ts = oac.createBufferSource(); ts.buffer = thunderBuffer(oac, rnd, distance, intensity);
  const tg = oac.createGain(); tg.gain.value = RAIN_RMS * Math.pow(10, overDb / 20);
  const send = oac.createGain(); send.gain.value = 0.5;
  ts.connect(tg); tg.connect(core.master); tg.connect(send); send.connect(verb); ts.start(at);
  const out = await oac.startRendering(), L = out.getChannelData(0), R = out.getChannelData(1);
  const ms = (a, b) => { let e = 0; for (let i = a; i < b; i++) e += L[i] * L[i] + R[i] * R[i]; return e / (2 * (b - a)); };
  const db = x => +(10 * Math.log10(x || 1e-12)).toFixed(2);
  const bed = ms(sr * 1, sr * (at - 0.2));
  let loud = 0; for (let s0 = sr * at; s0 + sr <= L.length; s0 += sr / 10) loud = Math.max(loud, ms(s0, s0 + sr));
  let pk = 0; for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  return { distance, intensity, setOverDb: +overDb.toFixed(2), bedDbfs: db(bed), mixLoudest1sDbfs: db(loud),
    mixOverBedDb: +(db(loud) - db(bed)).toFixed(2), thunderOverBedDb: db(Math.max(1e-12, loud - bed) / bed), peakDbfs: +(20 * Math.log10(pk || 1e-9)).toFixed(2) };
}

// ---------------------------------------------------------------- module
export async function create(ctx) {
  const { THREE } = ctx;
  const L = ctx.layout || {};
  const rnd = mulberry32(((ctx.seed ?? 11) | 0) * 977 + 5);
  const tvPos = anchorPoint(THREE, L.interior?.tvShelf, new THREE.Vector3(-0.8, 1.4, -8.6));
  const signPos = anchorPoint(THREE, L.farBank?.signPos, new THREE.Vector3(-28, 3.2, 33.6));
  const eaves = Array.isArray(L.eaves) && L.eaves.length ? L.eaves.map(e => anchorPoint(THREE, e, new THREE.Vector3())) : [new THREE.Vector3(-0.5, 2.6, -3.2)];

  const S = { ac: null, started: false, soundOn: true, rainOn: true, view: 'quay', peak: 0, peakDb: -Infinity,
    thunders: 0, lastThunderDelay: null, thunderDelayError: null, thunderOverRainDb: null, chimes: 0, echoViolations: 0,
    pendingThunder: 0 };
  let nodes = null, gov = null;
  const lastByName = new Map();
  const voices = new Map();

  let core = null;
  function buildCore() {                               // inside the gesture: context + master chain only (fast)
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ac = new AC({ latencyHint: 'interactive' }); S.ac = ac;
    core = buildMaster(ac); core.master.gain.value = S.soundOn ? 1 : 0;
    setTimeout(buildBeds, 0);                          // buffers are synthesised after the gesture returns
    return true;
  }
  function buildBeds() {
    if (!S.ac || nodes) return;
    const ac = S.ac, { master, comp, shaper, analyser } = core;
    const rainBus = ac.createGain(), sfxBus = ac.createGain(), humBus = ac.createGain();
    rainBus.connect(master); sfxBus.connect(master); humBus.connect(master);
    const verb = ac.createConvolver(); verb.buffer = reverbIR(ac, rnd); const verbGain = ac.createGain(); verbGain.gain.value = 0.45;
    verb.connect(verbGain); verbGain.connect(master);
    // rain loops (10 s and 7.37 s: the period is hidden, each is flat)
    const mk = (fn, secs, g) => {
      const src = ac.createBufferSource(); src.buffer = rainLoop(ac, fn, secs, rnd); src.loop = true;
      const gn = ac.createGain(); gn.gain.value = 0; src.connect(gn); gn.connect(rainBus); src.start();
      gn.gain.setTargetAtTime(g, ac.currentTime, 0.6);                    // start-of-playback fade lives outside the loop
      return { src, gn, g };
    };
    const stone = mk(rainStone, 10.0, G_STONE), water = mk(rainWater, 7.37, G_WATER);
    // CRT hum (100 Hz mains family + a faint 15.6 kHz line whistle) and café-sign buzz
    const hum = ac.createGain(); hum.gain.value = 0; hum.connect(humBus);
    const oscs = [];
    for (const [f, a] of [[100, 0.5], [200, 0.32], [300, 0.2], [400, 0.12], [15625, 0.04]]) {
      const o = ac.createOscillator(); o.frequency.value = f; const g = ac.createGain(); g.gain.value = a; o.connect(g); g.connect(hum); o.start(); oscs.push(o); }
    const buzz = ac.createGain(); buzz.gain.value = 0;
    const bo = ac.createOscillator(); bo.type = 'sawtooth'; bo.frequency.value = 100;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9;
    bo.connect(bp); bp.connect(buzz); buzz.connect(humBus); bo.start(); oscs.push(bo);
    const drips = [0, 1, 2, 3, 4].map(v => dripBuffer(ac, rnd, v));
    nodes = { master, comp, shaper, analyser, rainBus, sfxBus, humBus, verb, stone, water, hum, buzz, oscs, drips,
      tbuf: new Float32Array(analyser.fftSize) };
    gov = new SfxGovernor({ now: () => ac.currentTime, rng: rnd });
    applyRain();
  }
  function applyRain() {
    if (!nodes) return; const t = S.ac.currentTime;
    const inWin = S.view === 'window' ? 0.8 : 1;
    nodes.stone.gn.gain.setTargetAtTime(S.rainOn ? G_STONE * inWin : 0, t, 0.8);
    nodes.water.gn.gain.setTargetAtTime(S.rainOn ? G_WATER : G_WATER * 0.25, t, 0.8);   // the river keeps lapping
  }
  function start() {
    if (!S.ac && !buildCore()) return;
    S.started = true;
    if (!document.hidden && S.ac.state !== 'running') S.ac.resume().catch(() => {});
  }
  function noteStart(name) {
    const t = S.ac.currentTime, l = lastByName.get(name);
    if (l != null && t - l < 0.15) S.echoViolations++;
    lastByName.set(name, t);
  }
  function play(name, gainReq, dur, build1, priority = 0) {
    if (!nodes || !S.started) return;
    const d = gov.request({ name, gain: gainReq, dur, priority });
    if (!d) return;
    if (d.steal != null && voices.has(d.steal)) { const v = voices.get(d.steal); try { v.g.gain.setTargetAtTime(0, S.ac.currentTime, 0.005); v.stop(S.ac.currentTime + 0.05); } catch { /* gone */ } voices.delete(d.steal); }
    noteStart(name);
    const v = build1(S.ac.currentTime + 0.005 + d.delay, fin(d.gain), fin(d.pitch, 1));
    if (v) { voices.set(d.id, v); setTimeout(() => voices.delete(d.id), (dur + 0.5) * 1000); }
  }
  function camPan(p) {
    if (!p) return 0; const cam = ctx.camera; const v = p.clone().applyMatrix4(cam.matrixWorldInverse);
    return clamp(v.x / Math.max(1, Math.hypot(v.x, v.z)), -0.7, 0.7);
  }
  // ---- sounds
  const CHIME = { ledger: 659.25, tv: 783.99, banner: 587.33, flap: 523.25, water: 440 };
  function chime(what, point) {
    const f0 = CHIME[what] || 698.46;
    play(`chime:${what}`, 0.09, 1.4, (t0, gain, pitch) => {
      const ac = S.ac, g = ac.createGain(), pan = ac.createStereoPanner(); pan.pan.value = fin(camPan(point));
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.006); g.gain.setTargetAtTime(0, t0 + 0.01, 0.32);
      g.connect(pan); pan.connect(nodes.sfxBus);
      const send = ac.createGain(); send.gain.value = 0.3; g.connect(send); send.connect(nodes.verb);
      const oscs = [[1, 1], [2.76, 0.28], [5.4, 0.08]].map(([r, a]) => { const o = ac.createOscillator(), og = ac.createGain();
        o.frequency.value = clamp(f0 * r * pitch, 20, 20000); og.gain.value = a; o.connect(og); og.connect(g); o.start(t0); o.stop(t0 + 1.6); return o; });
      if (what === 'water') {                                  // bubble: a sine gliding up
        const o = ac.createOscillator(), og = ac.createGain(); o.frequency.setValueAtTime(300, t0); o.frequency.exponentialRampToValueAtTime(900, t0 + 0.06);
        og.gain.setValueAtTime(0.6, t0); og.gain.setTargetAtTime(0, t0 + 0.02, 0.02); o.connect(og); og.connect(g); o.start(t0); o.stop(t0 + 0.2); oscs.push(o);
      }
      if (what === 'tv') {                                     // short burst of static with the channel change
        const n = Math.floor(ac.sampleRate * 0.3), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (rnd() * 2 - 1) * (1 - i / n) * 0.5;
        const s = ac.createBufferSource(); s.buffer = b; const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1500;
        const sg = ac.createGain(); sg.gain.value = 0.35; s.connect(hp); hp.connect(sg); sg.connect(g); s.start(t0);
      }
      S.chimes++;
      return { g, stop: t => oscs.forEach(o => { try { o.stop(t); } catch { /* stopped */ } }) };
    }, 1);
  }
  function drip() {
    const e = eaves[Math.floor(rnd() * eaves.length)];
    const n = nodes.drips.length, v = gov.pickVariant('drip', n);
    play(`drip${v}`, 0.05 + rnd() * 0.05, 0.12, (t0, gain, pitch) => {
      const ac = S.ac, s = ac.createBufferSource(); s.buffer = nodes.drips[v]; s.playbackRate.value = pitch;
      const g = ac.createGain(); g.gain.value = gain * (S.rainOn ? 1 : 0.6);
      const pan = ac.createStereoPanner(); pan.pan.value = fin(camPan(e) * 0.8 + (rnd() - 0.5) * 0.3);
      s.connect(g); g.connect(pan); pan.connect(nodes.sfxBus); s.start(t0);
      return { g, stop: t => { try { s.stop(t); } catch { /* stopped */ } } };
    });
  }
  // Thunder is scheduled on the scene clock (ctx.time), the clock lightning.js checks against: the buffer is synthesised
  // at the flash, the source starts on the first frame at or after flash + distance / 343 s, then 'thunderStarted' fires.
  const pendingThunder = [];
  const sceneNow = () => (Number.isFinite(ctx.time) ? ctx.time : performance.now() / 1000);
  function thunder(ev) {
    const distance = Math.max(50, fin(ev?.distance, 3000)), intensity = clamp(fin(ev?.intensity, 1), 0.2, 2);
    const delay = distance / SPEED_OF_SOUND;
    if (!nodes || !S.started) { S.pendingThunder++; return; }
    const flashT = Number.isFinite(ev?.time) ? ev.time : sceneNow();
    const overDb = thunderOverDb(distance, intensity);                    // nearer / stronger = louder, always 6..12 dB
    pendingThunder.push({ id: ev?.id, flashT, delay, distance, overDb, x: ev?.x,
      buf: thunderBuffer(S.ac, rnd, distance, intensity), gain: RAIN_RMS * Math.pow(10, overDb / 20) });
  }
  function startThunder(p, nowT) {
    const ac = S.ac;
    const d = gov.request({ name: 'thunder', gain: p.gain, dur: p.buf.duration, priority: 1 });
    if (!d) return;
    noteStart('thunder');
    const s = ac.createBufferSource(); s.buffer = p.buf;
    const g = ac.createGain(); g.gain.value = fin(p.gain);
    const pan = ac.createStereoPanner();
    const cam = ctx.camera.position; pan.pan.value = clamp(fin((p.x ?? cam.x) - cam.x) / p.distance, -0.5, 0.5);
    const send = ac.createGain(); send.gain.value = 0.5;
    s.connect(g); g.connect(pan); pan.connect(nodes.sfxBus); g.connect(send); send.connect(nodes.verb);
    s.start();
    S.thunders++; S.lastThunderDelay = +p.delay.toFixed(3);
    S.thunderDelayError = +Math.abs(nowT - p.flashT - p.delay).toFixed(4);
    S.thunderOverRainDb = +p.overDb.toFixed(2);
    ctx.events?.emit?.('thunderStarted', { id: p.id, time: nowT, t: nowT });
  }

  // ---- events
  const offs = [];
  const on = (type, fn) => { const off = ctx.events?.on?.(type, fn); offs.push(typeof off === 'function' ? off : () => ctx.events?.off?.(type, fn)); };
  on('enter', () => start());
  on('lightning', ev => thunder(ev));                 // 'thunder' from lightning.js is ignored: scheduled here, once
  on('interact', ev => { start(); chime(ev?.what, ev?.point); });
  on('view', ev => { S.view = ev?.name || 'quay'; applyRain(); });
  on('toggle', ev => {
    if (ev?.key === 'sound') {
      S.soundOn = typeof ev.value === 'boolean' ? ev.value : !S.soundOn;
      if (S.soundOn) start();
      if (core) core.master.gain.setTargetAtTime(S.soundOn ? 1 : 0, S.ac.currentTime, 0.05);
    } else if (ev?.key === 'rain') { S.rainOn = typeof ev.value === 'boolean' ? ev.value : !S.rainOn; applyRain(); }
  });
  const gesture = () => { if (S.soundOn) start(); };
  addEventListener('pointerdown', gesture, { once: true }); addEventListener('keydown', gesture, { once: true });
  const onVis = () => {
    if (!S.ac) return;
    if (document.hidden) S.ac.suspend().catch(() => {});
    else if (S.started) S.ac.resume().catch(() => {});
  };
  document.addEventListener('visibilitychange', onVis);

  let dripT = 0.4, meterT = 0;
  return {
    update(dt) {
      if (!nodes || S.ac.state !== 'running') return;
      const nowT = sceneNow();
      for (let i = pendingThunder.length - 1; i >= 0; i--) {
        const p = pendingThunder[i];
        if (nowT >= p.flashT + p.delay - 1e-6) { pendingThunder.splice(i, 1); startThunder(p, nowT); }
        else if (nowT < p.flashT - 1) pendingThunder.splice(i, 1);          // clock went back (__renderAt reset)
      }
      // drips from the eaves, irregular gaps (rain off: slower, then they stop)
      dripT -= dt;
      if (dripT <= 0) { drip(); dripT = S.rainOn ? 0.18 + rnd() * 0.55 : 0.8 + rnd() * 2.2; }
      // hum and buzz by camera distance
      const cam = ctx.camera.position, t = S.ac.currentTime;
      const dTv = cam.distanceTo(tvPos), dSign = cam.distanceTo(signPos);
      const humG = 0.012 * Math.pow(clamp(1 - (dTv - 0.8) / 6, 0, 1), 2) * (S.view === 'window' ? 1.4 : 1);
      const buzzG = 0.006 * Math.min(1, 6 / Math.max(1, dSign)) ** 2;
      nodes.hum.gain.setTargetAtTime(fin(humG), t, 0.15); nodes.buzz.gain.setTargetAtTime(fin(buzzG), t, 0.15);
      // output meter (peak over the run)
      meterT -= dt;
      if (meterT <= 0) { meterT = 0.2; nodes.analyser.getFloatTimeDomainData(nodes.tbuf);
        let p = 0; for (let i = 0; i < nodes.tbuf.length; i++) p = Math.max(p, Math.abs(nodes.tbuf[i]));
        if (p > S.peak) { S.peak = p; S.peakDb = 20 * Math.log10(p || 1e-9); } }
    },
    check() {
      return { audioState: S.ac ? S.ac.state : 'none', audioStarted: S.started, soundOn: S.soundOn, rainOn: S.rainOn,
        peakDbfs: Number.isFinite(S.peakDb) ? +S.peakDb.toFixed(2) : null, ceilingDbfs: -2.57,
        rainBedDbfs: +(20 * Math.log10(RAIN_RMS)).toFixed(1), thunders: S.thunders, thunderMissedBeforeStart: S.pendingThunder,
        lastThunderDelay: S.lastThunderDelay, thunderDelayError: S.thunderDelayError, thunderOverRainDb: S.thunderOverRainDb, thunderOverRainDbIs: "set, pre-master (heard ≈ 6.4–10.8 dB, see measureMix)",
        chimes: S.chimes, echoViolations: S.echoViolations, governor: gov ? { ...gov.stats } : null };
    },
    dispose() {
      offs.forEach(f => { try { f(); } catch { /* ignore */ } });
      removeEventListener('pointerdown', gesture); removeEventListener('keydown', gesture);
      document.removeEventListener('visibilitychange', onVis);
      if (S.ac) { try { nodes?.oscs.forEach(o => o.stop()); } catch { /* stopped */ } S.ac.close().catch(() => {}); }
      nodes = null;
    },
  };
}
