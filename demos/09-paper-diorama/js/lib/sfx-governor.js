// Copied unchanged from plugin/scenewright/skills/scenewright-procedural/templates/sfx-governor.js (scenewright v0.31.0) for demo 09; edit the template, not this copy.
// Sound-event governor, pure logic (no Web Audio): decides whether a sound starts, when, how loud, and which voice it
// replaces. Use it in front of any one-shot player so dozens of identical events per second (footsteps of a crowd,
// tiles flapping, bullets, pickups) never pile into a noise bed. Tested in tests/sfx-governor.test.mjs.
// Guide: references/audio.md §11. Ideas from papertrails' paper sound engine (MIT, (c) 2026 Shikhar), re-implemented.
//
//   const gov = new SfxGovernor({ now: () => ctx.currentTime });
//   const d = gov.request({ name: 'step', gain: 0.4, dur: 0.12, gesture: 'tile:12:7' });
//   if (d) { if (d.steal != null) fadeOut(d.steal, 0.015); play(d.name, ctx.currentTime + d.delay, d.gain, d.pitch, d.id); }

export const GOV_DEFAULTS = {
  rate: 24,          // tokens per second (sustained starts/s)
  burst: 8,          // bucket size
  detailCost: 2,     // small "detail" sounds cost more...
  reserve: 3,        // ...and may not take the last `reserve` tokens (main sounds keep priority)
  maxVoices: 12,     // simultaneous one-shots
  duckK: 0.35,       // gain *= 1 / sqrt(1 + duckK * active): overlaps sum to a steady level, not a wall
  jitter: 1 / 60,    // onset jitter up to one frame: 60 fps events no longer start in lockstep (a 60 Hz rattle)
  minSpacing: 0.03,  // s between two starts of the same name
  gestureWindow: 0.15, // events with the same gesture key inside this window count as one gesture (one sound)
  pitchJitter: 0.04, // ±4 % playback rate (3–5 % keeps identity, avoids the machine-gun effect)
};

export class SfxGovernor {
  constructor(opts = {}) {
    this.o = { ...GOV_DEFAULTS, ...opts };
    this.now = opts.now || (() => performance.now() / 1000);
    this.rng = opts.rng || Math.random;
    this.tokens = this.o.burst; this.tLast = null;
    this.voices = [];            // {id, name, gain, end}
    this.lastStart = new Map();  // name → time
    this.gestures = new Map();   // gesture key → time
    this.lastVariant = new Map(); this.nextId = 1;
    this.stats = { started: 0, dropped: 0, stolen: 0, merged: 0 };
  }
  _refill(t) {
    if (this.tLast != null) this.tokens = Math.min(this.o.burst, this.tokens + (t - this.tLast) * this.o.rate);
    this.tLast = t;
    this.voices = this.voices.filter(v => v.end > t);
    for (const [k, tg] of this.gestures) if (t - tg > this.o.gestureWindow) this.gestures.delete(k);
  }
  // Variant index 0..n-1 that never repeats twice in a row for this name.
  pickVariant(name, n) {
    if (n <= 1) return 0;
    const last = this.lastVariant.get(name);
    let i = Math.floor(this.rng() * (n - 1)); if (last != null && i >= last) i++;
    this.lastVariant.set(name, i); return i;
  }
  // req: { name, gain = 1, dur = 0.2, detail = false, gesture?, priority = 0 }
  // → null (dropped) or { id, name, gain, delay, pitch, steal }
  request(req) {
    const o = this.o, t = this.now(); this._refill(t);
    const name = req.name, cost = req.detail ? o.detailCost : 1;
    if (req.gesture != null) {
      if (this.gestures.has(req.gesture)) { this.stats.merged++; return null; }
    }
    const ls = this.lastStart.get(name);
    if (ls != null && t - ls < o.minSpacing) { this.stats.dropped++; return null; }
    const floor = req.detail ? o.reserve : 0;
    if (this.tokens - cost < floor - 1e-9) { this.stats.dropped++; return null; }
    let steal = null;
    if (this.voices.length >= o.maxVoices) {
      // steal the quietest voice; a sound quieter than all of them is dropped instead
      let q = 0; for (let i = 1; i < this.voices.length; i++) if (this.voices[i].gain < this.voices[q].gain) q = i;
      const g0 = (req.gain ?? 1);
      if (this.voices[q].gain > g0 && !(req.priority > 0)) { this.stats.dropped++; return null; }
      steal = this.voices[q].id; this.voices.splice(q, 1); this.stats.stolen++;
    }
    this.tokens -= cost;
    if (req.gesture != null) this.gestures.set(req.gesture, t);
    this.lastStart.set(name, t);
    const active = this.voices.length;
    const gain = (req.gain ?? 1) / Math.sqrt(1 + o.duckK * active);
    const id = this.nextId++;
    this.voices.push({ id, name, gain, end: t + (req.dur ?? 0.2) });
    this.stats.started++;
    return { id, name, gain, steal, delay: this.rng() * o.jitter, pitch: 1 + (this.rng() * 2 - 1) * o.pitchJitter };
  }
}

// Queue for sounds that must not overlap (tile flaps, page turns): at most one start per `spacing` s; the loudest
// waiting sound goes next and loses `decayPerS` of its gain per second it waited; anything older than `maxWait` drops.
export class SpacedQueue {
  constructor({ spacing = 0.55, maxWait = 1.2, decayPerS = 0.5, now } = {}) {
    Object.assign(this, { spacing, maxWait, decayPerS }); this.now = now || (() => performance.now() / 1000);
    this.items = []; this.lastStart = -Infinity;
  }
  push(item) { this.items.push({ ...item, t0: this.now() }); }
  // Call every frame; returns the item to play now (with its reduced gain) or null.
  poll() {
    const t = this.now();
    this.items = this.items.filter(i => t - i.t0 <= this.maxWait);
    if (!this.items.length || t - this.lastStart < this.spacing) return null;
    let best = 0, bg = -Infinity;
    this.items.forEach((i, k) => { const g = (i.gain ?? 1) * Math.max(0, 1 - this.decayPerS * (t - i.t0)); if (g > bg) { bg = g; best = k; } });
    const it = this.items.splice(best, 1)[0]; this.lastStart = t;
    return { ...it, gain: bg };
  }
}
