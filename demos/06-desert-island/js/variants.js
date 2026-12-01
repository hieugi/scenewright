// Time × weather variants (scenewright-procedural/references/variants.md):
// each axis is a small preset table → combine() yields a parameter vector → interpolated on transitions (3–6 s, smoothstep).
// The weather axis acts on the time axis through a few meaningful factors: cover, sun blocking, darkness, colour coolness, haze.
import { sunLight, skyLux, kelvinToRGB, exposureFromEV100 } from './light-units.js';

export const TIMES = ['night', 'dawn', 'noon', 'sunset', 'dusk'];
export const WEATHERS = ['sunny', 'clear', 'lightwind', 'strongwind', 'storm', 'rain', 'overcast'];
export const LABEL = {
  night: 'Night', dawn: 'Dawn', noon: 'Noon', sunset: 'Sunset', dusk: 'Dusk',
  sunny: 'Sunny', clear: 'Clear', lightwind: 'Light wind', strongwind: 'Strong wind', storm: 'Tropical storm', rain: 'Rain', overcast: 'Overcast',
};

// Hand-painted sky colours (lighting/sky-sun.md section 3): 3 bands × sun side / opposite side. Only the "colour shape";
// the magnitude comes from skyLux at the sun elevation (colour tuned by hand, magnitude by physics).
// az: azimuth relative to the camera view axis (degrees, + = right of the frame).
const T = {
  noon: {
    sunElev: 66, sunAz: 62, moonElev: -20, moonAz: 0, ev: 14.6, tint: [1.0, 1.0, 1.02], fill: 1.0,
    zen: [0.07, 0.20, 0.62], mid: [0.25, 0.47, 0.86], hor: [0.60, 0.74, 0.92],
    zenA: [0.07, 0.19, 0.60], midA: [0.24, 0.45, 0.84], horA: [0.58, 0.72, 0.90], belt: 0,
    flame: 0, ember: 0, smoke: 0, ash: 1, gulls: 1, crabs: 0.7, shark: 1, glow: 0,
  },
  sunset: {
    sunElev: 2.2, sunAz: 15, moonElev: -20, moonAz: 0, ev: 11.6, tint: [1.22, 0.92, 0.72], fill: 1.8,
    zen: [0.10, 0.15, 0.34], mid: [0.62, 0.42, 0.40], hor: [1.25, 0.56, 0.20],
    zenA: [0.09, 0.13, 0.30], midA: [0.26, 0.25, 0.40], horA: [0.50, 0.38, 0.44], belt: 0,
    flame: 0.62, ember: 0.5, smoke: 0.75, ash: 0.3, gulls: 1, crabs: 0.9, shark: 0, glow: 0.2,
  },
  dawn: {
    // ~05:40, before sunrise: sun just below the horizon behind the camera (on the left).
    // In front is the pink band (Belt of Venus) above the grey-blue band (Earth's shadow).
    sunElev: 0.8, sunAz: -165, moonElev: -20, moonAz: 0, ev: 9.4, tint: [1.08, 0.96, 1.02], fill: 1.0,
    zen: [0.16, 0.22, 0.44], mid: [0.80, 0.58, 0.56], hor: [1.15, 0.72, 0.48],
    zenA: [0.09, 0.15, 0.36], midA: [0.26, 0.30, 0.52], horA: [0.80, 0.55, 0.58], belt: 1,
    flame: 0, ember: 1, smoke: 0.9, ash: 0.6, gulls: 0.8, crabs: 1, shark: 0, glow: 0,
  },
  dusk: {
    sunElev: -5.5, sunAz: 15, moonElev: -20, moonAz: 0, ev: 3.9, tint: [0.80, 0.88, 1.25], fill: 1.3,
    zen: [0.025, 0.05, 0.15], mid: [0.12, 0.13, 0.30], hor: [0.95, 0.38, 0.12],
    zenA: [0.022, 0.045, 0.14], midA: [0.07, 0.10, 0.24], horA: [0.16, 0.17, 0.30], belt: 0,
    flame: 0.85, ember: 0.7, smoke: 0.55, ash: 0.2, gulls: 0.3, crabs: 1, shark: 0, glow: 0.6,
  },
  night: {
    sunElev: -32, sunAz: 15, moonElev: 8.5, moonAz: 16, ev: 0.4, tint: [0.75, 0.85, 1.25], fill: 1.0,
    zen: [0.010, 0.016, 0.040], mid: [0.016, 0.024, 0.056], hor: [0.030, 0.040, 0.075],
    zenA: [0.010, 0.016, 0.040], midA: [0.016, 0.024, 0.056], horA: [0.030, 0.040, 0.075], belt: 0,
    flame: 1, ember: 0.9, smoke: 0.5, ash: 0.1, gulls: 0, crabs: 1, shark: 0, glow: 1,
  },
};

// Creatures (gulls, crabs, shark) stay hidden in rough weather: strong wind (rough sea), rain and storm all = 0.
// Shark = rate of visits (shark-path.js): only at noon (time table); sunny and clear 1 (every visit, one per 80–110 s),
// light wind 0.6 (3 visits in 5, one per ~2.5 min), everything else 0 (user, round 4: no reason to hunt at dawn, sunset,
// in a rough sea or under overcast).
// cover: cloud cover; dark: cloud thickness/darkness; wind: wind level 0–1; rain: rain 0–1; bolt: lightning; haze: extra haze.
const W = {
  sunny:      { cover: 0.36, dark: 0.04, wind: 0.16, rain: 0, bolt: 0, haze: 0.10, gulls: 1, crabs: 1, shark: 1, evAdj: 0 },
  clear:      { cover: 0.0, dark: 0.0, wind: 0.08, rain: 0, bolt: 0, haze: 0.03, gulls: 1, crabs: 1, shark: 1, evAdj: 0 },
  lightwind:  { cover: 0.28, dark: 0.10, wind: 0.50, rain: 0, bolt: 0, haze: 0.16, gulls: 1, crabs: 1, shark: 0.6, evAdj: 0 },
  strongwind: { cover: 0.52, dark: 0.30, wind: 0.76, rain: 0, bolt: 0, haze: 0.38, gulls: 0, crabs: 0, shark: 0, evAdj: -0.1 },
  storm:      { cover: 1.0, dark: 0.92, wind: 1.0, rain: 0.95, bolt: 1, haze: 0.95, gulls: 0, crabs: 0, shark: 0, evAdj: -2.1 },
  rain:       { cover: 0.94, dark: 0.60, wind: 0.30, rain: 0.70, bolt: 0, haze: 0.70, gulls: 0, crabs: 0, shark: 0, evAdj: -1.3 },
  overcast:   { cover: 0.93, dark: 0.12, wind: 0.20, rain: 0, bolt: 0, haze: 0.30, gulls: 0.6, crabs: 1, shark: 0, evAdj: -1.5 },
};

const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Fire table: depends only on the target (hour, weather). Rain/storm overrides every hour. */
export function fireTable(t, w) {
  if (w.rain > 0.2) return { flame: 0, ember: 0, smoke: 0, ash: 1 };
  return {
    flame: t.flame * (1 + 0.15 * w.wind * (t.flame > 0 ? 1 : 0)),
    ember: t.ember,
    smoke: t.smoke,
    ash: t.ash,
  };
}
const FIRE_KEYS = ['flame', 'ember', 'smoke', 'ash'];

/** Combine two axes → parameter vector (numbers and number arrays, interpolatable). */
export function combine(tk, wk) {
  const t = T[tk] || T.noon, w = W[wk] || W.sunny;
  const night = tk === 'night' ? 1 : 0;
  // Rule for meaningless combinations: "sunny" at night = clear sky with stars (less cover).
  const cover = night && wk === 'sunny' ? 0.08 : w.cover;
  // Direct sun blocking: scattered clouds do not block the whole scene, overcast turns it off fully (variants.md section 5).
  const sunBlock = sstep(0.45, 0.85, cover);
  const sunVis = Math.pow(clamp(1 - cover / 0.8, 0, 1), 1.5);
  const P = {
    sunElev: t.sunElev, sunAz: t.sunAz, moonElev: t.moonElev, moonAz: t.moonAz,
    night, belt: t.belt * (1 - sstep(0.4, 0.8, cover)),
    cover, dark: w.dark, wind: w.wind, rain: w.rain, bolt: w.bolt, haze: w.haze,
    sunDirect: 1 - sunBlock, sunVis, moonVis: Math.pow(clamp(1 - cover / 0.75, 0, 1), 1.5),
    stars: night * Math.pow(clamp(1 - cover / 0.6, 0, 1), 1.5),
    // Clouds reduce the sky light and make it greyer and colder
    skyMul: lerp(1, lerp(0.45, 0.12, w.dark), sstep(0.5, 1.0, cover)),
    cool: sstep(0.4, 1, cover) * (0.5 + 0.5 * w.dark),
    // Exposure: EV of the hour + partial compensation for weather (bad weather must still be darker than fair weather)
    ev: t.ev + w.evAdj * ({ night: 0.7, dusk: 0.6, dawn: 0.45, sunset: 0.75 }[tk] ?? 1),
    tint: t.tint, fill: t.fill,
    zen: t.zen, mid: t.mid, hor: t.hor, zenA: t.zenA, midA: t.midA, horA: t.horA,
    // Fire: state table by hour, rain/storm puts it out (weak embers and thin smoke remain), wind makes it burn harder and flicker
    // Fire: pure function of the CURRENT (hour, weather), weather first: rain/storm always = fully out (wet ash, no embers,
    // no smoke). Transitions between two states are handled by fireTable/VariantState (fast ~2,5 s die-out + steam puff).
    ...fireTable(t, w),
    gulls: t.gulls * w.gulls, crabs: t.crabs * w.crabs, shark: t.shark * w.shark,
    // Sea: wave height by wind level (background swell even in calm)
    sea: 0.18 + 0.55 * w.wind + 1.1 * w.wind * w.wind,
    surf: 0.30 + 0.45 * w.wind + 0.55 * w.wind * w.wind,
    wet: w.rain > 0 ? 0.6 + 0.4 * w.rain : 0,
  };
  P.evW = P.ev - t.ev; // weather compensation part
  return P;
}
// Exposure interpolated by sun elevation: EV = EV100(clear-sky illuminance at that elevation) + offset from the table of the
// hour presets + weather compensation. Interpolating EV directly makes the noon → sunset transition ~1 stop too bright midway (sunlight drops
// exponentially with air mass), interpolating the offset makes it too dark midway; a table by elevation is right at every point along the way.
function clearLux(elev) {
  return sunLight(elev).lux * sstep(-0.6, 1.5, elev) * Math.max(Math.sin(elev * Math.PI / 180), 0.03) + skyLux(elev) + 0.05;
}
const BIAS = Object.values(T).map((t) => [t.sunElev, t.ev - Math.log2(clearLux(t.sunElev) / 2.5)]).sort((p, q) => p[0] - q[0]);
// extra point: above ~15° the sun is exposed like daytime (noon offset); only below that does it shift toward the sunset-sky exposure
BIAS.push([15, BIAS.find((p) => p[0] === T.noon.sunElev)[1]]); BIAS.sort((p, q) => p[0] - q[0]);
function biasAt(e) {
  if (e <= BIAS[0][0]) return BIAS[0][1];
  for (let i = 1; i < BIAS.length; i++) if (e <= BIAS[i][0]) { const [x0, y0] = BIAS[i - 1], [x1, y1] = BIAS[i]; return y0 + (y1 - y0) * (e - x0) / (x1 - x0); }
  return BIAS[BIAS.length - 1][1];
}

/** Derived parameters computed from the interpolated vector (real units → pre-expose). Called every frame. */
export function derive(P) {
  if (P.evW !== undefined) P.ev = Math.log2(clearLux(P.sunElev) / 2.5) + biasAt(P.sunElev) + P.evW;
  const expo = exposureFromEV100(P.ev);
  const sl = sunLight(P.sunElev);
  const sunK = kelvinToRGB(sl.kelvin);
  // Direct sun (lux, normal surface) fades to 0 as the sun goes below the horizon
  const sunLux = sl.lux * P.sunDirect * sstep(-0.6, 1.5, P.sunElev);
  // Sky light: by sun elevation; moonlit nights add scattered moonlight ("day for night" convention: pale blue)
  let skyL = skyLux(P.sunElev) * P.skyMul;
  const moonUp = sstep(-6, 6, P.moonElev) * sstep(-3, -9, P.sunElev);
  const moonLux = 0.28 * moonUp * P.moonVis * 1.0;
  skyL += 0.05 * moonUp * P.skyMul + 0.02 + 0.05 * P.cover * sstep(-8, -14, P.sunElev); // cloudy night: very weak ambient light
  return { expo, sunLux, sunK, skyL, moonLux, moonUp };
}

export function lerpParams(a, b, k, out = {}) {
  for (const key in b) {
    const va = a[key], vb = b[key];
    if (Array.isArray(vb)) { out[key] = vb.map((v, i) => lerp(va[i], v, k)); }
    else if (key === 'sunAz' || key === 'moonAz') {
      let d = ((vb - va + 540) % 360) - 180; out[key] = va + d * k; // angle: take the shortest way round
    } else out[key] = lerp(va, vb, k);
  }
  return out;
}

// Phase integration (closed form over the transition schedule → __renderAt(t) stays deterministic): every periodic motion whose frequency depends
// on parameters (wind, shore wave period) uses phase = ∫ω(P(τ))dτ instead of ω(P)·t. Using ω·t with an interpolated ω makes the phase
// jump by t·Δω (at t = 40 s, Δω = 0,5 rad/s → 20 rad within 4 s): palm fronds jerk wildly, shore waves churn when the wind/storm changes.
const PHASES = {
  wind: (P) => P.wind,                              // ∫W dτ: the shader uses a·t + b·∫W for frequency a + b·W
  surf: (P) => 1 / (7.5 + 2.5 * P.wind),            // shore wave phase = ∫ 1/T(W) dτ
};
function simpson(f, a, b, n = 32) {
  if (b <= a) return 0;
  const h = (b - a) / n; let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return s * h / 3;
}

/** Transition manager: takes the currently displayed state as the start when interrupted midway (variants.md section 6). */
export class VariantState {
  constructor(tk, wk) {
    this.tk = tk; this.wk = wk;
    this.cur = combine(tk, wk); this.from = this.cur; this.to = this.cur;
    this.t0 = 0; this.dur = 4.5;
    this.base = {}; for (const k in PHASES) this.base[k] = 0;   // at rest from t = 0: phase = f(P)·t (identical to the old formula)
    this.fire = { from: fireOf(this.cur), to: fireOf(this.cur), t0: -1e9, dur: 1, out: false };
    this.steam = { t0: -1e9, amt: 0 };
  }
  // P at time τ within the current segment (only the keys needed for phase integration)
  _paramAt(tau) {
    const k = sstep(0, 1, (tau - this.t0) / this.dur);
    return { wind: this.from.wind + (this.to.wind - this.from.wind) * k };
  }
  phase(name, t) {
    const f = PHASES[name], g = (tau) => f(this._paramAt(tau));
    const t1 = this.t0 + this.dur;
    if (t <= this.t0) return this.base[name] + f(this.from) * (t - this.t0);
    if (t <= t1) return this.base[name] + simpson(g, this.t0, t);
    return this.base[name] + simpson(g, this.t0, t1) + f(this.to) * (t - t1);
  }
  set(tk, wk, now, instant = false) {
    const to = combine(tk, wk);
    if (instant) {
      this.tk = tk; this.wk = wk; this.from = to; this.to = to; this.cur = to; this.t0 = 0; this.dur = 4.5;
      for (const k in PHASES) this.base[k] = 0;
      this.fire = { from: fireOf(to), to: fireOf(to), t0: -1e9, dur: 1, out: false };
      this.steam = { t0: -1e9, amt: 0 };
      return;
    }
    const newBase = {}; for (const k in PHASES) newBase[k] = this.phase(k, now);
    // Fire: start = currently displayed fire; target = table of the new (hour, weather). Put out (target has no fire/embers while it is
    // burning or has embers) → fast 2,5 s, steam puff if caused by rain; relit → 4 s.
    const curFire = this._fireAt(now), tf = fireOf(to);
    const heat = curFire.flame + 0.6 * curFire.ember;
    const dousing = to.rain > 0.2 && heat > 0.02;
    // putting out starts after 0,6 s (the rain actually arrives: rain streaks and clouds come first), fully out ~2,6 s after the press
    const lag = dousing ? 0.6 : 0;
    this.fire = { from: curFire, to: tf, t0: now + lag, dur: dousing ? 2.0 : (tf.flame > curFire.flame ? 4.0 : 3.0), out: dousing };
    if (dousing) this.steam = { t0: now + lag, amt: Math.min(1, heat) };
    else if (to.rain <= 0.2) this.steam = { t0: -1e9, amt: 0 };
    this.tk = tk; this.wk = wk;
    this.from = { ...this.cur }; this.to = to; this.t0 = now;
    for (const k in PHASES) this.base[k] = newBase[k];
    // Changing the hour is slower (the sun crosses the sky), changing the weather takes 4 s
    this.dur = this.from.sunElev !== to.sunElev ? 5.5 : 4.0;
  }
  _fireAt(now) {
    const F = this.fire, u = Math.min(1, Math.max(0, (now - F.t0) / F.dur));
    // putting out: fast at first (ease-out); lighting: smoothstep
    const k = F.out ? 1 - (1 - u) * (1 - u) : u * u * (3 - 2 * u);
    const r = {}; for (const key of FIRE_KEYS) r[key] = F.from[key] + (F.to[key] - F.from[key]) * k;
    return r;
  }
  update(now) {
    const k = sstep(0, 1, (now - this.t0) / this.dur);
    this.cur = lerpParams(this.from, this.to, k, {});
    this.k = k;
    Object.assign(this.cur, this._fireAt(now));
    // steam: strong puff over 0–2,5 s, then fades; after that a thin wisp of smoke also goes out fully within ~7 s
    const s = this.steam, ds = now - s.t0;
    this.cur.steam = ds >= 0 && ds < 4 ? s.amt * sstep(0, 0.35, ds) * (1 - sstep(1.8, 4, ds)) : 0;
    this.cur.wisp = ds >= 0 && ds < 10 ? s.amt * sstep(1.0, 2.5, ds) * (1 - sstep(4, 10, ds)) : 0;
    this.cur.windT = this.phase('wind', now);
    this.cur.surfPh = this.phase('surf', now);
    return this.cur;
  }
}
function fireOf(P) { const r = {}; for (const k of FIRE_KEYS) r[k] = P[k]; return r; }
