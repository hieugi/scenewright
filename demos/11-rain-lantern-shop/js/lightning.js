// lightning.js — distant lightning inside the clouds far behind the far bank: a seeded schedule (events are functions
// of time), a cloud glow shell that lights up around the strike, a short jagged bolt glimpsed through thin cloud, a
// brief sky light, and 'lightning' / 'thunder' events (thunder delayed by distance / 343 m/s).
// Reduced motion: no strobe, one soft glow per strike. Toggle: event 'toggle' {key:'lightning'} and ?lightning=0.
// References: scenewright-procedural recipes/lightning-arc.md, variants.md §7, director runtime.md "Page lifecycle".

const CELL = 6.5;          // s; schedule cell
const P_STRIKE = 0.4;      // chance of a strike per cell (mean interval ≈ CELL / P)
const SPEED_OF_SOUND = 343;
const FAR_BANK_Z = 34;

function hash(n, seed) {    // arithmetic hash, no sin()
  let h = Math.imul((n | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function strikeInCell(k, seed) {
  if (k < 1) return null;
  const h = (j) => hash(k * 17 + j, seed);
  let t;
  if (k === 1) t = 6.8 + 1.6 * h(1);                       // the first strike comes soon after load
  else { if (h(0) >= P_STRIKE) return null; t = k * CELL + CELL * (0.1 + 0.8 * h(1)); }
  const distance = 700 + 2800 * h(2);
  const az = (-30 + 110 * h(3)) * Math.PI / 180;           // from +z, positive toward -x (behind the far bank)
  const el = (5 + 11 * h(4)) * Math.PI / 180;
  const dx = -Math.sin(az), dz = Math.cos(az);
  const pulses = 2 + Math.floor(h(5) * 3);
  const gaps = [];
  let acc = 0;
  for (let i = 0; i < pulses; i++) { gaps.push(acc); acc += 0.06 + 0.11 * h(10 + i); }
  return {
    id: k, t, distance, x: dx * distance, z: FAR_BANK_Z + dz * distance, y: Math.tan(el) * distance,
    dir: [dx * Math.cos(el), Math.sin(el), dz * Math.cos(el)], intensity: 0.55 + 0.45 * h(6),
    pulses: gaps, bolt: h(7) < 0.5, boltSeed: h(8) * 100,
  };
}

export function strikesBetween(t0, t1, seed) {
  const out = [];
  for (let k = Math.max(1, Math.floor(t0 / CELL) - 1); k <= Math.floor(t1 / CELL) + 1; k++) {
    const s = strikeInCell(k, seed);
    if (s && s.t >= t0 && s.t < t1) out.push(s);
  }
  return out;
}

function envelope(s, age, reduced) {
  if (age < 0 || age > 3) return 0;
  if (reduced) {                                           // one soft bump, no strobe
    const rise = Math.min(1, age / 0.45); const r = rise * rise * (3 - 2 * rise);
    return 0.45 * s.intensity * r * Math.exp(-Math.max(0, age - 0.45) / 0.9);
  }
  let e = 0;
  for (let i = 0; i < s.pulses.length; i++) {
    const a = age - s.pulses[i];
    if (a >= 0) e = Math.max(e, (i === 0 ? 1 : 0.75) * Math.exp(-a / 0.07));
  }
  e += 0.22 * Math.exp(-age / 0.4) * Math.min(1, age / 0.02);
  return Math.min(1.1, e * s.intensity);
}

const DOME_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const DOME_FRAG = /* glsl */`
uniform vec3 uStrikeDir, uTint;
uniform float uEnv, uGlobal, uBolt, uSeed, uTime;
varying vec3 vDir;
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
float h1(float n) { return fract(n * 0.1031 * fract(n * 0.3183) * 91.7); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f) * 2.0 - 1.0; }
void main() {
  vec3 d = normalize(vDir);
  float horizon = smoothstep(-0.01, 0.07, d.y);
  if (horizon <= 0.0) discard;
  float cloud = smoothstep(0.38, 0.8, fbm(d * vec3(5.0, 9.0, 5.0) + vec3(0.0, 0.0, uSeed)));
  float ang = acos(clamp(dot(d, uStrikeDir), -1.0, 1.0));
  float local = exp(-ang * ang / 0.05);
  float glow = uEnv * local * (0.25 + 0.9 * cloud) + uGlobal * (0.18 + 0.35 * cloud);
  // bolt glimpsed through thin cloud: distance to a jagged segment in angles around the strike direction
  float bolt = 0.0;
  if (uBolt > 0.0) {
    vec3 e1 = normalize(cross(vec3(0.0, 1.0, 0.0), uStrikeDir)), e2 = cross(uStrikeDir, e1);
    vec2 p = vec2(dot(d, e1), dot(d, e2));
    vec2 A = vec2(-0.03 + 0.02 * h1(uSeed), 0.05), B = vec2(0.03 - 0.03 * h1(uSeed + 3.0), -0.045);
    vec2 ab = B - A, ap = p - A; float Lb = length(ab);
    float hh = clamp(dot(ap, ab) / (Lb * Lb), 0.0, 1.0);
    vec2 nrm = vec2(-ab.y, ab.x) / Lb;
    float jag = (n1(hh * 18.0 + uSeed) + 0.5 * n1(hh * 47.0 + uSeed * 1.3)) * sin(3.14159 * hh);
    float dist = abs(dot(ap, nrm) - jag * Lb * 0.07) + length(ap - ab * hh - nrm * dot(ap, nrm));
    float dd = dist / 0.0009;                             // ≈ pixels at a 1080p, 50° view
    bolt = (6.0 / (6.0 + dd) * 0.4 + 2.0 / (2.0 + dd * dd)) * smoothstep(250.0, 0.0, dd) * (1.0 - 0.65 * cloud);
  }
  vec3 c = uTint * (glow + bolt * uBolt * 1.6) * horizon;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export async function create(ctx) {
  const { THREE, scene, camera } = ctx;
  const params = ctx.params || new URLSearchParams(location.search);
  const seed = (ctx.seed ?? 11) | 0;
  let enabled = params.get('lightning') !== '0';
  if (ctx.fx === undefined) { try { ctx.fx = {}; } catch (e) { /* frozen ctx */ } }

  const R = Math.min(600, (camera.far || 1000) * 0.85);
  const domeGeo = new THREE.SphereGeometry(R, 48, 24);
  const uniforms = {
    uStrikeDir: { value: new THREE.Vector3(0, 0.2, 1).normalize() }, uTint: { value: new THREE.Color(0xc4d4ff).multiplyScalar(0.9) },
    uEnv: { value: 0 }, uGlobal: { value: 0 }, uBolt: { value: 0 }, uSeed: { value: 0 }, uTime: { value: 0 },
  };
  const domeMat = new THREE.ShaderMaterial({
    uniforms, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.name = 'fx.lightningSky'; dome.userData.fx = true;
  dome.frustumCulled = false; dome.renderOrder = -5; dome.visible = false;
  scene.add(dome);

  // a brief sky light: added at creation with intensity 0 so the light count never changes (no shader recompiles)
  const sky = new THREE.HemisphereLight(0xbcd0ff, 0x1a2230, 0);
  sky.name = 'fx.lightningLight';
  scene.add(sky);
  const LIGHT_PEAK = Number(params.get('flashLight')) || 1.6;

  // mean interval of the schedule over the first hour (fixed by the seed)
  const hour = strikesBetween(0, 3600, seed);
  let meanInterval = null;
  if (hour.length > 1) meanInterval = (hour[hour.length - 1].t - hour[0].t) / (hour.length - 1);

  let prevT = null, strikes = 0, lastStrike = null, lastThunderDelayError = null, flash = 0, envNow = 0;
  const pendingThunder = [];
  const onToggle = (d) => { if (d && d.key === 'lightning') enabled = !!d.value; };
  const onThunderStarted = (d) => {      // optional: audio reports when the thunder actually started (scene seconds)
    if (!d || !lastStrike) return;
    const s = d.id !== undefined ? (hour.find((x) => x.id === d.id) || lastStrike) : lastStrike;
    if (Number.isFinite(d.time)) lastThunderDelayError = +Math.abs(d.time - s.t - s.distance / SPEED_OF_SOUND).toFixed(3);
  };
  if (ctx.events && ctx.events.on) { ctx.events.on('toggle', onToggle); ctx.events.on('thunderStarted', onThunderStarted); }
  const emit = (type, detail) => { if (ctx.events && ctx.events.emit) ctx.events.emit(type, detail); };
  if (typeof window !== 'undefined') window.__tbLightning = { strikesBetween: (a, b) => strikesBetween(a, b, seed), envelopeAt: (t) => envAt(t, false) };

  function envAt(t, reduced) {
    let e = 0, best = null;
    for (const s of strikesBetween(t - 3, t + 0.001, seed)) {
      const v = envelope(s, t - s.t, reduced);
      if (v > e) { e = v; best = s; }
    }
    return { e, s: best };
  }

  return {
    update(dt, t) {
      const reduced = !!ctx.reduced;
      if (prevT === null) prevT = t - dt;
      // events: strikes whose time was crossed this frame (a big jump of t, e.g. __renderAt, emits nothing)
      if (enabled && t > prevT && t - prevT < 1.0) {
        for (const s of strikesBetween(prevT, t, seed)) {
          strikes++; lastStrike = s;
          const delay = s.distance / SPEED_OF_SOUND;
          emit('lightning', { distance: s.distance, x: s.x, z: s.z, y: s.y, intensity: s.intensity, id: s.id, time: s.t, thunderDelay: delay });
          pendingThunder.push({ s, at: s.t + delay });
        }
      }
      for (let i = pendingThunder.length - 1; i >= 0; i--) {
        const p = pendingThunder[i];
        if (t >= p.at) {
          lastThunderDelayError = +(t - p.at).toFixed(3);
          emit('thunder', { distance: p.s.distance, intensity: p.s.intensity, id: p.s.id, x: p.s.x, z: p.s.z });
          pendingThunder.splice(i, 1);
        } else if (t < p.s.t - 1) pendingThunder.splice(i, 1);    // time ran backwards (manual render)
      }
      prevT = t;

      const { e, s } = enabled ? envAt(t, reduced) : { e: 0, s: null };
      envNow = e;
      flash = e;
      if (ctx.fx) ctx.fx.flash = flash;
      sky.intensity = LIGHT_PEAK * e * (reduced ? 0.8 : 1);
      dome.visible = e > 0.002;
      if (dome.visible && s) {
        camera.updateMatrixWorld();
        dome.position.setFromMatrixPosition(camera.matrixWorld);
        uniforms.uStrikeDir.value.set(s.dir[0], s.dir[1], s.dir[2]).normalize();
        uniforms.uEnv.value = e;
        uniforms.uGlobal.value = e * 0.35;
        // the bolt shows only during the hot pulses and never in reduced motion
        uniforms.uBolt.value = (!reduced && s.bolt && t - s.t < (s.pulses[s.pulses.length - 1] + 0.09)) ? e : 0;
        uniforms.uSeed.value = s.boltSeed;
        uniforms.uTime.value = t;
      }
    },
    check() {
      return {
        lightningStrobe: enabled && !ctx.reduced,
        lightningEnabled: enabled,
        strikes,
        meanInterval: meanInterval === null ? null : +meanInterval.toFixed(2),
        lastThunderDelayError,
        lastStrike: lastStrike ? { id: lastStrike.id, t: +lastStrike.t.toFixed(3), distance: Math.round(lastStrike.distance) } : null,
        nextStrike: (() => { const n = strikesBetween(prevT ?? 0, (prevT ?? 0) + 120, seed)[0]; return n ? +n.t.toFixed(3) : null; })(),
        flash: +envNow.toFixed(3),
      };
    },
    dispose() {
      if (ctx.events && ctx.events.off) { ctx.events.off('toggle', onToggle); ctx.events.off('thunderStarted', onThunderStarted); }
      scene.remove(dome, sky);
      domeGeo.dispose(); domeMat.dispose();
      if (ctx.fx) ctx.fx.flash = 0;
    },
    onContextRestored() {},
  };
}
