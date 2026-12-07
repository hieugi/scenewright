// Creekside Forge: lights in real units (owner B5, scenewright-lighting units-exposure.md, sky-sun.md, rigs-night.md).
// - Overcast rainy dusk: the sky is the key (HemisphereLight in lux), a weak low sun behind the cloud deck (DirectionalLight,
//   lux × cloud transmittance, no shadow map: overcast shadows are only AO), dusk 0 → 1 dims the sky to a blue night.
// - One exposure per preset: scene units = physical × `unit` (exposure of the dusk-0 preset, EV100 5.9); the post pass
//   multiplies by `exposure` = 2^(EV_dusk0 − EV(dusk)), so night is exposed for the forge-lit floor (EV ≈ 4) and stays dark.
// - Sky visibility inside the open shed (look/skyvis.js) is installed here, before any material compiles.
// - The forge lights (the only warm source and the one shadow map) live in forge.js.
// Public API for other modules (read every frame, values in scene units unless said):
//   lights.unit                  scene units per lux or nit (multiply physical values by it)
//   lights.preExpose(nits)       = nits × unit (emissive in scene units)
//   lights.exposure, lights.ev   post exposure multiplier and the EV100 in use (r4: includes eye adaptation, aeOffsetEV;
//                                evBase without it = the round-3 per-preset exposure)
//   lights.toe                   fraction of Neutral's toe offset the post pass applies (1 at dusk, 0.35 at night)
//   lights.sunDir                THREE.Vector3, world, toward the sun (fixed direction, intensity follows dusk)
//   lights.sun                   { color: THREE.Color (scene units, irradiance on a surface facing the sun), lux }
//   lights.sky                   { lux, horizon, zenith, ground, glow: THREE.Color (radiance, scene units), irradiance:
//                                  THREE.Color (horizontal, scene units), hemiSky, hemiGround, horC, zenC, hazeBand (dome) }
//   lights.fog                   { color: THREE.Color (scene units), density (FogExp2) } (set by sky.js)
//   lights.skyVis(p, n)          sky visibility 0..1 at world point p ([x,y,z]) with normal n (1 outside the shed)
//   lights.state                 the raw sky state (nits / lux), see look/skymodel.js
import { installSkyVis, skyVisJS } from './look/skyvis.js';
import { skyState, PRESET, SUN_DIR, lum, presetEV } from './look/skymodel.js';

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// r4: eye adaptation (auto exposure) driven by what the camera sees, replacing r3's fixed +1.2 EV inside the shed (the user,
// walking on a real GPU: "inside, the outside looks bright; stepping out it is suddenly very dark"). post.js meters the linear
// scene luminance (before exposure) on a 64×36 grid every ~5 frames: centre-weighted log average over the 35–95 % band
// (highlights capped at the median + 3 stops, the brightest 5 % dropped: staring at the coals does not black out the frame). It also meters the default hero view off-screen whenever
// dusk / rain / forge change (`aeCalib`), so the adapted exposure is anchored to the round-3 look:
//   ev = evBase + strength × (logAvg(view) − logAvg(hero))   →   hero, adapted, is exactly the round-3 exposure.
// Partial compensation for darker views (units-exposure.md §6): dark places stay darker than the hero view. Clamped to −1.5…+3 EV around evBase
// (exposure +1.5…−3 stops), so it never pumps. Asymmetric in time like the eye: towards less exposure (walking into the lit
// shed, turning to the coals) τ 0.5 s; towards more exposure (stepping out into the dusk) τ 5 s, so outside looks dark first
// and the dark parts open up. A soft dead band (rate × 0.25 below 0.04 EV, full above 0.25 EV) keeps the forge's draft cycle from breathing in the image.
// Inspect views keep the fixed evBase (B6's rig is set from it); ?ae=0, ?diag=gray and ?clay=1 too. Snapped (no ramp) at
// start and when a tool sets the view (`view` / `camera:set` events), so stills are converged.
// Strength is asymmetric: a view brighter than the hero view is compensated fully (the lit shed pulls exposure down, so the
// unlit outside goes near black), a darker one only by 0.45 (a dim corner stays darker than the hero view). Run 2 metered
// "standing at the forge, looking out" 0.65 stops darker than the hero view at dusk 0.25 (the 50 lux sky outshines the spill
// beyond the anvil), facing the hearth 0.95 stops darker: at dusk the open bank is brighter than the shed. At 0.6 the outside
// looked brighter from inside (the user's complaint); at 0.3 it is +0.2 EV, the bench +0.65 EV (r3 bump: +1.2 EV).
// r5 (the user, 2026-12-07: "night must stay night"): the partial lift for darker views fades out toward night,
// 0.3 at dusk ≤ 0.45 (the dusk the user kept) → 0 from dusk 0.85. At night a darker view gets no exposure lift at all (as in
// round 3, whose in-shed boost also faded out at night); the night hero is the round-3 exposure. Stepping out of the lit shed
// at night still goes dark first and opens up slowly (τ 5 s) back to evBase: the "clearer" part is only the recovery from the
// lower exposure the bright shed set, never more than the night preset.
const AE_STRENGTH = 0.3, AE_STRENGTH_BRIGHT = 1.0, AE_MIN = -1.5, AE_MAX = 3.0, AE_TAU_DOWN = 0.5, AE_TAU_UP = 5.0;
const AE_NIGHT_FADE = [0.45, 0.85];
const aeDarkStrength = (dusk) => AE_STRENGTH * (1 - ss(AE_NIGHT_FADE[0], AE_NIGHT_FADE[1], dusk));
const aeOffsetAt = (dLog, dusk) => Math.min(AE_MAX, Math.max(AE_MIN, (dLog > 0 ? AE_STRENGTH_BRIGHT : aeDarkStrength(dusk)) * dLog));
// r5: inspect close-ups keep the fixed evBase, plus a small per-object lift for the bench pieces: round 4 tightened the forge
// bounce (1/(1+d²)), so the bench top gets ~6 lux of bounce instead of ~20 and the knife, ring and bowl close-ups read a touch
// darker than round 3 (judge). B6's rig is set from lights.exposure every frame (constant on screen), so this lifts only the
// room around the object (bounce, forge, sky) back toward round 3. Kettle and tank unchanged.
// Calibrated on the bowl: +0.3 EV took frame meanLin 0.0624 → 0.0645 (r3 0.0669; the room is ~15 % of the frame light, the
// rig the rest), so the full gap needs ~0.55 EV; knife and ring scaled from their r3 → r4 gaps (−15 %, −5 %).
const INSPECT_LIFT_EV = { knife: 0.6, bowl: 0.55, ring: 0.4 };
// r3: Khronos Neutral's toe removes the darkest channel almost entirely below 0.08 (0.02 grey → 0.0025): at night that crushed
// everything outside the forge pool to black. At night only (ss(0.5, 1, dusk)) the post pass applies 35 % of that offset.
const NIGHT_TOE = 0.35;

export function create(ctx) {
  const { THREE, scene, layout, lib } = ctx;
  const LU = lib.lightUnits;
  const gray = ctx.diag === 'gray';
  const evDusk = LU.ev100FromLux(PRESET.skyLuxDusk);
  const unit = LU.exposureFromEV100(evDusk);
  const sv = installSkyVis(THREE, layout.shed, SUN_DIR);

  const g = new THREE.Group(); g.name = 'lights';
  const hemi = new THREE.HemisphereLight(0xffffff, 0x333333, 1);
  hemi.name = 'skyHemisphere'; hemi.userData.source = 'sky';
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  sun.name = 'sunBehindCloud'; sun.userData.source = 'sun';
  sun.castShadow = false;            // the one shadow map is the forge's (overcast sun: shadows are only AO)
  const sunDir = new THREE.Vector3(...SUN_DIR);
  sun.position.copy(sunDir).multiplyScalar(60);
  sun.target.position.set(0, 0, 0);
  g.add(hemi, sun, sun.target);
  scene.add(g);

  const toCol = (c, k = 1) => (gray ? new THREE.Color().setScalar(lum(c) * k) : new THREE.Color(c[0] * k, c[1] * k, c[2] * k));
  const api = {
    unit, evDusk, ev: evDusk, exposure: 1,
    preExpose: (nits) => nits * unit,
    sunDir, skyVisInstalled: sv.installed,
    sun: { color: new THREE.Color(), lux: 0 },
    sky: { lux: 0, horizon: new THREE.Color(), zenith: new THREE.Color(), ground: new THREE.Color(), glow: new THREE.Color(),
      horC: new THREE.Color(), zenC: new THREE.Color(), hazeBand: 0,
      irradiance: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color() },
    fog: { color: new THREE.Color(), density: 0 },
    skyVis: (p, n) => skyVisJS(layout.shed, p, n),
    state: null, hemi, sunLight: sun,
    evBase: evDusk, aeOffsetEV: 0, toe: 1,
  };
  // ---- r4 eye adaptation ---------------------------------------------------------------------------------------------------
  const P = ctx.params;
  const aeTestAt = P.has('aetest') && P.get('aetest') !== '0' ? (+P.get('aetest') > 1.5 ? +P.get('aetest') : 2) : null;
  const ae = {
    enabled: P.get('ae') !== '0' && !gray && !ctx.clay,
    log: null, logHero: null, calibEnv: null, calibAt: -1e9, ev: null, target: null, snap: true, lastT: null,
    meters: 0, calibs: 0, test: aeTestAt == null ? null : { at: aeTestAt, switched: null, samples: [], trace: [] },
  };
  const envKey = () => [ctx.env.dusk, ctx.env.rain, ctx.env.forge];
  const inspecting = () => (typeof ctx.view === 'string' && ctx.view.startsWith('inspect.')) || ctx.modules.camera?.getMode?.() === 'inspect';
  let suppressSnap = false;
  // snap over the next 3 fresh meters: the camera module may place the new pose a frame late
  const requestSnap = () => { ae.snap = true; ae.snapLeft = 3; ae.log = null; ae.snapAt = performance.now() / 1000; };   // the old view's meter no longer counts
  ctx.events.on('ready', () => { requestSnap(); ae.readyAt = performance.now() / 1000; });   // the warm-up cycles dusk / forge
  ctx.events.on('view', () => { if (!suppressSnap) requestSnap(); });
  ctx.events.on('camera:set', requestSnap);
  ctx.events.on('clay', () => { ae.enabled = false; });
  const aeActive = () => ae.enabled && !inspecting();

  function setExposure() {
    const now = performance.now() / 1000;
    const dt = ae.lastT == null ? 0 : Math.min(5, Math.max(0, now - ae.lastT));
    ae.lastT = now;
    if (!aeActive()) {
      const id = inspecting() && typeof ctx.view === 'string' && ctx.view.startsWith('inspect.') ? ctx.view.slice(8) : null;
      const base = api.evBase - (id && !gray && !ctx.clay ? INSPECT_LIFT_EV[id] ?? 0 : 0);
      ae.ev = base; ae.target = base;
    } else {
      const tgt = ae.log != null && ae.logHero != null
        ? api.evBase + aeOffsetAt(ae.log - ae.logHero, ctx.env.dusk) : api.evBase;
      ae.target = tgt;
      const ready = ae.log != null && ae.logHero != null;
      if (ae.snap || ae.ev == null) { if (ready || ae.ev == null) ae.ev = tgt; if (ready && !(ae.snapLeft > 0)) ae.snap = false; }   // wait for fresh meters
      else {
        const d = tgt - ae.ev;                                        // > 0: the scene got brighter, less exposure (fast)
        const tau = d > 0 ? AE_TAU_DOWN : AE_TAU_UP;
        const rate = Math.max(0.25, ss(0.04, 0.25, Math.abs(d)));     // soft dead band: the draft cycle does not breathe
        ae.ev += d * (1 - Math.exp(-dt * rate / tau));
      }
    }
    api.aeOffsetEV = ae.ev - api.evBase;
    api.ev = ae.ev;
    api.exposure = Math.pow(2, evDusk - api.ev);
    aeTestStep(now);
  }
  function aeTestStep(now) {
    const T = ae.test;
    if (!T) return;
    if (T.switched == null) {
      // switch from the start view to hero once the start view has been metered and snapped (SwiftShader boots slowly)
      // T.at seconds after the loop starts (page time is useless on a loaded software renderer: boot took 46 s in run 4)
      if (ae.readyAt != null && now >= ae.readyAt + T.at && ae.log != null && !ae.snap) {
        T.switched = now; T.evBefore = +ae.ev.toFixed(3); T.from = ctx.view;
        suppressSnap = true;
        try { if (ctx.flag('aego')) ctx.modules.camera?.goToView?.('hero'); else ctx.setView('hero'); } finally { suppressSnap = false; }
      }
      return;
    }
    const since = now - T.switched;
    if (T.trace.length < 60) T.trace.push([+since.toFixed(2), +ae.ev.toFixed(3), +(ae.target ?? 0).toFixed(3)]);
    // samples count from the first meter of the new view (the async read lags a frame or two: 0.9 s in SwiftShader)
    if (T.metered == null && ae.target != null && Math.abs(ae.target - T.evBefore) > 0.2) T.metered = +since.toFixed(2);
    if (T.metered == null) return;
    for (const at of [0.2, 2, 6]) if (since - T.metered >= at && !T.samples.some((q) => q.at === at)) T.samples.push({ at, since: +since.toFixed(2), ev: +ae.ev.toFixed(3), target: +ae.target.toFixed(3) });
  }
  // test pose (r4 captures): ?aecam=out stands in the forge's lit area, beside the hearth, looking out through the open front
  // ?aecam=forge faces the hearth from 1.7 m (the start of ?aetest: working at the forge, then stepping out)
  const AE_POSES = { out: { pos: [-0.85, 1.62, -0.25], target: [0.3, 0.55, 4.2], fov: 60 }, forge: { pos: [0.2, 1.55, 0.9], target: [-1.3, 1.0, -1.0], fov: 55 } };
  api.aePoses = AE_POSES;
  if (AE_POSES[P.get('aecam')]) ctx.events.on('ready', () => window.__setCamera?.(AE_POSES[P.get('aecam')]));
  // called by post.js
  api.aeWantsMeter = () => aeActive();
  api.aeOffset = (dLog) => aeOffsetAt(dLog, ctx.env.dusk);
  api.aeWantsSync = () => ae.snap;
  api.aeMeter = (logAvg) => {
    if (!Number.isFinite(logAvg)) return;
    ae.meters++;
    if (ae.snapLeft > 0) ae.snapLeft--;
    // short smoothing of the meter itself (0.25 s) on top of the dead band
    const now = performance.now() / 1000;
    const k = ae.log == null || ae.snap ? 1 : 1 - Math.exp(-Math.max(0, now - (ae.meterT ?? now)) / 0.25);
    ae.meterT = now;
    ae.log = ae.log == null ? logAvg : ae.log + (logAvg - ae.log) * k;
    ae.rawLog = logAvg;
  };
  api.aeNeedsCalib = () => {
    if (!ae.enabled) return false;
    const e = envKey(), now = performance.now() / 1000;
    if (ae.logHero == null) return true;
    const moved = ae.calibEnv.some((v, i) => Math.abs(v - e[i]) > 0.01);
    return moved && now - ae.calibAt > 0.5;
  };
  api.aeCalib = (logHero) => {
    if (!Number.isFinite(logHero)) return;
    const now = performance.now() / 1000;
    // a new anchor shortly after a snap (the env settling after the warm-up): snap again, stills must be converged
    if (ae.logHero != null && Math.abs(logHero - ae.logHero) > 0.05 && now - (ae.snapAt ?? -1e9) < 3) { ae.snap = true; ae.snapLeft = Math.max(ae.snapLeft || 0, 1); }
    ae.logHero = logHero; ae.calibEnv = envKey(); ae.calibAt = now; ae.calibs++;
  };
  api.aeState = () => ({
    enabled: ae.enabled, active: aeActive(), strength: [+aeDarkStrength(ctx.env.dusk).toFixed(3), AE_STRENGTH_BRIGHT], nightFade: AE_NIGHT_FADE,
    inspectLiftEV: INSPECT_LIFT_EV, range: [AE_MIN, AE_MAX], tau: { down: AE_TAU_DOWN, up: AE_TAU_UP },
    evBase: +api.evBase.toFixed(3), aeExposureEV: ae.ev == null ? null : +ae.ev.toFixed(3), aeTargetEV: ae.target == null ? null : +ae.target.toFixed(3),
    aeOffsetEV: ae.ev == null ? null : +(ae.ev - api.evBase).toFixed(3),
    aeConverged: ae.ev != null && ae.target != null && Math.abs(ae.ev - ae.target) < 0.1,
    logAvg: ae.log == null ? null : +ae.log.toFixed(3), rawLog: ae.rawLog == null ? null : +ae.rawLog.toFixed(3),
    logHero: ae.logHero == null ? null : +ae.logHero.toFixed(3), meters: ae.meters, calibs: ae.calibs,
    test: ae.test,
  });
  let last = { dusk: -1, rain: -1 };
  function apply(force = false) {
    const { dusk, rain } = ctx.env;
    if (!force && Math.abs(dusk - last.dusk) < 1e-4 && Math.abs(rain - last.rain) < 1e-4) return;
    last = { dusk, rain };
    const s = skyState(dusk, rain);
    api.state = s;
    // exposure per preset: incident EV of the preset, interpolated, plus the presentation compensation
    api.evBase = presetEV(dusk, LU.ev100FromLux);
    api.toe = 1 - (1 - NIGHT_TOE) * ss(0.5, 1, dusk);
    setExposure();
    hemi.color.copy(toCol(s.hemiSky));
    hemi.groundColor.copy(toCol(s.hemiGround));
    hemi.intensity = s.E * unit;
    sun.color.copy(toCol(s.sunColor));
    // r3: the forest around the clearing rises ~8–15° above the horizon: a sun at ≤ 4° never reaches the ground directly. Its
    // GGX glint on the wet ground was the orange smear left of the shed with the forge out (both critics: "warm leak")
    sun.intensity = s.sunLux * unit * ss(8, 15, s.sunElev);
    api.sun.lux = s.sunLux * ss(8, 15, s.sunElev); api.sun.color.copy(sun.color).multiplyScalar(sun.intensity);
    const S = api.sky;
    S.lux = s.E;
    S.horizon.copy(toCol(s.horizon, unit)); S.zenith.copy(toCol(s.zenith, unit));
    S.ground.copy(toCol(s.groundL, unit)); S.glow.copy(toCol(s.glow, unit));
    S.horC.copy(toCol(s.horC, unit)); S.zenC.copy(toCol(s.zenC, unit)); S.hazeBand = s.hazeBand;
    S.irradiance.copy(hemi.color).multiplyScalar(hemi.intensity);
    S.hemiSky.copy(hemi.color); S.hemiGround.copy(hemi.groundColor);
  }
  apply(true);
  ctx.registerWarmup(() => apply(true));

  return {
    ...api,
    get exposureNow() { return api.exposure; },
    update() { apply(false); setExposure(); Object.assign(this, { ev: api.ev, exposure: api.exposure, state: api.state, toe: api.toe, aeOffsetEV: api.aeOffsetEV }); },
    /** physical horizontal illuminance (lux) at a world point from sky + sun (no forge), for spill math */
    ambientLuxAt(p, n = [0, 1, 0]) {
      const s = api.state;
      const vis = skyVisJS(layout.shed, p, n);
      const ny = n[1];
      const hemiE = s.E * ((0.5 + 0.5 * ny) + (0.5 - 0.5 * ny) * 0.1);
      const cosS = Math.max(0, n[0] * SUN_DIR[0] + n[1] * SUN_DIR[1] + n[2] * SUN_DIR[2]);
      const inside = vis < 0.999;
      return hemiE * vis + api.sun.lux * cosS * (inside ? 0 : 1);
    },
    check() {
      const s = api.state;
      const r = this._check(s);
      return { invariants: r.invariants, info: {} };
    },
    _check(s) {
      return {
        invariants: [{ name: 'skyVisInstalled', ok: sv.installed, value: sv.installed ? 1 : 0 }],
        // returned under post's `light` (core files module info under the module name, and info.lights is the core's light list)
        lightInfo: {
          ev100: +api.ev.toFixed(2), exposure: +api.exposure.toFixed(3), unit: +unit.toFixed(5),
          evBase: +api.evBase.toFixed(2), aeOffsetEV: +api.aeOffsetEV.toFixed(2), neutralToe: +api.toe.toFixed(2),
          skyLux: +s.E.toFixed(2), sunLux: +s.sunLux.toFixed(2), sunElevDeg: +s.sunElev.toFixed(1),
          sunToSkyStops: s.sunLux > 0 ? +Math.log2(s.sunLux * Math.max(0, SUN_DIR[1]) / s.E).toFixed(2) : null,
          sunDir: SUN_DIR.map((v) => +v.toFixed(3)),
        },
      };
    },
    dispose() { scene.remove(g); sv.uninstall?.(); },
  };
}
