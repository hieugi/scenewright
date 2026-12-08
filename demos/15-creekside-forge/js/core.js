// Creekside Forge: the shared ctx (SCENE-BRIEF.md §3b), frame loop, lifecycle, HUD, check API and generic invariants.
// Owner: foundation. Modules receive `ctx` in create(ctx); main.js wires the boot order.
import * as THREE from 'three';
import { buildLayout, streamOf, seesPoint } from './layout.js';
import * as matcore from './lib/matcore.js';
import * as pbrBake from './lib/pbr-bake.js';
import * as windField from './lib/wind-field.js';
import * as lightUnits from './lib/light-units.js';
import * as lightingRig from './lib/lighting-rig.js';
import * as physicalValues from './lib/physical-values.js';

export function createCore() {
  const params = new URLSearchParams(location.search);
  const num = (k, d) => (params.has(k) && params.get(k) !== '' && !Number.isNaN(+params.get(k)) ? +params.get(k) : d);
  const flag = (k) => params.has(k) && params.get(k) !== '0';

  // ---- errors ------------------------------------------------------------------------------------------------
  const errors = [];
  const logError = (where, e) => {
    const msg = `${where}: ${e && e.message ? e.message : e}`;
    if (errors.length < 50) errors.push(msg);
    console.error(msg, e);
  };
  window.addEventListener('error', (e) => logError('window', e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));

  // ---- events ------------------------------------------------------------------------------------------------
  const map = new Map();
  const events = {
    on(name, fn) { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); return () => map.get(name)?.delete(fn); },
    off(name, fn) { map.get(name)?.delete(fn); },
    emit(name, data) { for (const fn of [...(map.get(name) || [])]) { try { fn(data); } catch (e) { logError(`event ${name}`, e); } } },
  };

  // ---- renderer (one WebGL2 context) ------------------------------------------------------------------------------
  const container = document.getElementById('app');
  const canvas = document.createElement('canvas');
  container.appendChild(canvas);
  let webglContexts = 0;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: flag('manual') });
  webglContexts++;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;      // default; the lights module (B5) may switch to ACES / AgX
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  // r170: physically based light units are the only mode (no useLegacyLights); intensities are candela / lux / nits.

  const gl = renderer.getContext();
  let gpuName = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); gpuName = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''; } catch { /* hidden */ }

  // ---- quality tiers ----------------------------------------------------------------------------------------------
  const TIERS = {
    low: { tier: 'low', dpr: 1, shadowSize: 1024, msaa: 0, marchScale: 0.5, vegDensity: 0.6, bakeSize: 512, causticSize: 128, rainCount: 1500 },
    med: { tier: 'med', dpr: 1.25, shadowSize: 2048, msaa: 4, marchScale: 0.5, vegDensity: 1, bakeSize: 1024, causticSize: 256, rainCount: 3000 },
    high: { tier: 'high', dpr: 2, shadowSize: 2048, msaa: 4, marchScale: 0.75, vegDensity: 1.3, bakeSize: 1024, causticSize: 256, rainCount: 5000 },
  };
  const qParam = params.get('q') || 'auto';
  const autoTier = /intel|uhd|iris|swiftshader|llvmpipe|mali|adreno|apple gpu/i.test(gpuName) ? 'low' : 'med';
  const quality = { ...TIERS[TIERS[qParam] ? qParam : autoTier], locked: !!TIERS[qParam], auto: !TIERS[qParam] };
  const applyQset = () => {
    for (const kv of (params.get('qset') || '').split(',').filter(Boolean)) {
      const [k, v] = kv.split(':'); if (k in quality) quality[k] = Number.isNaN(+v) ? v : +v;
    }
  };
  applyQset();

  // ---- scene, camera ------------------------------------------------------------------------------------------------
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.03, 400);
  const seed = params.get('seed') || 'creekside';
  const layout = buildLayout(seed);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  // ---- env: rain / forge / dusk, targets + smoothing ------------------------------------------------------------------
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const envDefaults = { rain: 1, forge: 1, dusk: 0.25 };
  const env = {
    rain: clamp01(num('rain', envDefaults.rain)), forge: clamp01(num('forge', envDefaults.forge)), dusk: clamp01(num('dusk', envDefaults.dusk)),
    target: null,
    seconds: { rain: 2.5, forge: 3.0, dusk: 4.0 },   // ~95 % of the way in this time
    /** set targets; { instant: true } jumps (warm-up, tests). Emits env:changed with the targets. */
    set(partial = {}, { instant = false } = {}) {
      for (const k of ['rain', 'forge', 'dusk']) if (k in partial && Number.isFinite(+partial[k])) {
        env.target[k] = clamp01(+partial[k]); if (instant) env[k] = env.target[k];
      }
      events.emit('env:changed', { ...env.target });
    },
    get settled() { return ['rain', 'forge', 'dusk'].every((k) => Math.abs(env[k] - env.target[k]) < 1e-3); },
  };
  env.target = { rain: env.rain, forge: env.forge, dusk: env.dusk };
  /** frame-rate independent exponential approach: reaches ~95 % of the gap in `seconds` */
  const smooth = (x, target, seconds, dt) => target + (x - target) * Math.exp((-3 * dt) / Math.max(1e-3, seconds));

  // ---- materials registry --------------------------------------------------------------------------------------------
  const matList = [];
  const materials = {
    register(name, material, tags = []) {
      if (!material) return material;
      material.name = material.name || name;
      material.userData.tags = [...new Set([...(material.userData.tags || []), ...tags])];
      material.userData.registeredAs = name;
      matList.push({ name, material, tags: material.userData.tags });
      return material;
    },
    list: () => matList.slice(),
    byTag: (tag) => matList.filter((m) => m.tags.includes(tag)).map((m) => m.material),
    get: (name) => matList.find((m) => m.name === name)?.material || null,
  };

  // ---- claims: layout id → Object3D ------------------------------------------------------------------------------
  const claims = new Map();   // id -> Object3D[]
  function claim(id, obj) {
    if (!obj) return obj;
    if (!layout.ids.includes(id)) console.warn(`claim('${id}'): not a layout id (${layout.ids.join(', ')})`);
    obj.userData.layoutId = id;
    const entry = layout.byId(id);
    if (entry && entry.modern) obj.userData.modern = true;
    if (!claims.has(id)) claims.set(id, []);
    claims.get(id).push(obj);
    return obj;
  }

  // ---- warm-up registry -----------------------------------------------------------------------------------------------
  const warmups = [];
  let loadingModule = '';
  const registerWarmup = (fn) => { if (typeof fn === 'function') { fn.__module = loadingModule; warmups.push(fn); } };

  const ctx = {
    THREE, renderer, scene, camera, params, seed,
    rng: (stream) => streamOf(seed, `rt:${stream}`),
    quality, tiers: TIERS, events, layout,
    time: { t: num('t', 0), dt: 0, frame: 0, frozen: false },
    env, smooth,
    lib: { matcore, pbrBake, windField, lightUnits, lightingRig, physicalValues },
    modules: {},
    registerWarmup,
    materials,
    claim,
    claims,
    clay: flag('clay'),
    diag: params.get('diag') || '',          // 'gray' (B5) | 'march' (B1) | ''
    manual: flag('manual'),
    reducedMotion: !!(reduced && reduced.matches) || flag('reducedmotion'),
    view: params.get('view') || 'hero',
    cameraOverride: null,                    // { pos, target, fov } from __setCamera / ?view=; the camera module honours it
    post: null,                              // post module sets { render(), sceneTarget?, warmup?() }
    gpuName,
    logError,
    flag, num,
    markSceneRendered() { sceneInfo = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
    setQuality(name) {
      if (!TIERS[name]) return;
      Object.assign(quality, TIERS[name], { locked: true, auto: false }); applyQset();
      resize(); events.emit('quality:changed', { ...quality });
    },
    setView,
    inView,
    requestRender() { stillDirty = true; },
  };
  window.__ctx = ctx;

  // ---- views and camera hooks -------------------------------------------------------------------------------------------
  const asXYZ = (v) => (Array.isArray(v) ? v : v ? [v.x, v.y, v.z] : null);
  function placeCamera(pos, target, fov) {
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(target[0], target[1], target[2]);
    if (fov && fov !== camera.fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld();
  }
  function viewDef(name) {
    if (!name) return null;
    if (name.startsWith('inspect.')) return layout.views.inspect[name.slice(8)] || null;
    const v = layout.views[name];
    return v && v.pos ? v : null;
  }
  /** place the camera at a declared view and tell the camera module (`view` event, ctx.cameraOverride) */
  function setView(name) {
    const v = viewDef(name);
    if (!v) { console.warn(`unknown view '${name}'; views: ${Object.keys(layout.views).filter((k) => k !== 'inspect').join(', ')}, inspect.<id>`); return false; }
    ctx.view = name;
    ctx.cameraOverride = { pos: v.pos.slice(), target: v.target.slice(), fov: v.fov || 40, view: name };
    placeCamera(v.pos, v.target, v.fov || 40);
    events.emit('view', { name, def: v });
    stillDirty = true;
    return true;
  }
  window.__setView = setView;
  window.__setCamera = ({ pos, target, fov } = {}) => {
    const p = asXYZ(pos), t = asXYZ(target) || [0, 1, 0];
    ctx.cameraOverride = p ? { pos: p, target: t, fov } : null;
    if (p) placeCamera(p, t, fov);
    events.emit('camera:set', ctx.cameraOverride);
    stillDirty = true;
  };
  const v3 = new THREE.Vector3();
  function inView(x, y, z, cam = camera) {
    v3.set(x, y, z).project(cam);
    return v3.z < 1 && v3.z > -1 && Math.abs(v3.x) <= 1 && Math.abs(v3.y) <= 1;
  }

  // ---- HUD ------------------------------------------------------------------------------------------------------------
  const hud = document.getElementById('hud');
  let hudOn = flag('hud');
  const showHud = () => { if (hud) hud.style.display = hudOn ? 'block' : 'none'; };
  showHud();
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'h' || e.key === 'H') && !e.ctrlKey && !e.metaKey && !(e.target && /input|textarea|select/i.test(e.target.tagName))) { hudOn = !hudOn; showHud(); }
  });
  const frameTimes = [];
  let hitches = 0, longest = 0, sceneInfo = { calls: 0, triangles: 0 }, hudTick = 0;
  function updateHud(ms) {
    const now = performance.now();
    frameTimes.push([now, ms]);
    while (frameTimes.length && now - frameTimes[0][0] > 4000) frameTimes.shift();
    if (ready && ms > 100) hitches++;
    if (ready) longest = Math.max(longest, ms);
    if (!hudOn || !hud || (hudTick++ % 15)) return;
    const arr = frameTimes.map((f) => f[1]).sort((a, b) => a - b);
    const span = Math.max(0.001, (now - frameTimes[0][0]) / 1000);
    const p95 = arr[Math.floor(arr.length * 0.95)] || 0;
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    hud.textContent =
      `${(arr.length / span).toFixed(1)} fps  p95 ${p95.toFixed(1)} ms  max ${longest.toFixed(0)} ms  hitches ${hitches}\n` +
      `${s.x}x${s.y} (css ${innerWidth}x${innerHeight})  q=${quality.tier}${quality.locked ? ' locked' : ' auto'}\n` +
      `calls ${sceneInfo.calls}  tris ${(sceneInfo.triangles / 1000).toFixed(0)}k  programs ${renderer.info.programs?.length ?? '?'}\n` +
      `rain ${env.rain.toFixed(2)}  forge ${env.forge.toFixed(2)}  dusk ${env.dusk.toFixed(2)}  view ${ctx.view}${ctx.diag ? '  diag ' + ctx.diag : ''}${ctx.clay ? '  clay' : ''}\n` +
      `${gpuName}`;
  }

  // ---- resize ------------------------------------------------------------------------------------------------------------
  function resize() {
    const sizeParam = params.get('size');
    let w = container.clientWidth || innerWidth, h = container.clientHeight || innerHeight;
    if (sizeParam && /^\d+x\d+$/.test(sizeParam)) [w, h] = sizeParam.split('x').map(Number);
    const dpr = Math.min(window.devicePixelRatio || 1, quality.dpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, !sizeParam);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    events.emit('resize', { w, h, dpr });
    stillDirty = true;
  }
  window.addEventListener('resize', resize);

  // ---- frame loop -------------------------------------------------------------------------------------------------------
  // modules that keep moving under reduced motion / frozen time (they get the real dt)
  const REALTIME = new Set(['camera', 'inspect', 'ui', 'audio']);
  const live = [];          // { name, inst, fails }
  let ready = false, frameCount = 0, framesRendered = 0, last = performance.now(), simT = ctx.time.t;
  let onScreen = true, contextLost = false, contextRestores = 0, rafId = 0, stillDirty = false, programsAtReady = 0;

  function step(dt, realDt = dt) {
    const frozen = ctx.reducedMotion || ctx.time.frozen;
    const simDt = frozen ? 0 : dt;
    simT += simDt;
    ctx.time.dt = simDt; ctx.time.t = simT; ctx.time.frame++;
    for (const k of ['rain', 'forge', 'dusk']) env[k] = smooth(env[k], env.target[k], env.seconds[k], realDt);
    for (const m of live) {
      if (!m.inst.update || m.fails > 5) continue;
      try { m.inst.update(REALTIME.has(m.name) ? realDt : simDt, simT); } catch (e) {
        m.fails++; logError(`update ${m.name}`, e);
        if (m.fails > 5) console.warn(`module ${m.name} disabled after repeated errors (see __check().errors)`);
      }
    }
  }
  function render() {
    if (contextLost) return;
    renderer.info.reset();
    if (ctx.post && ctx.post.render) {
      try { ctx.post.render(); } catch (e) { logError('post', e); renderer.setRenderTarget(null); renderer.render(scene, camera); ctx.markSceneRendered(); }
    } else { renderer.render(scene, camera); ctx.markSceneRendered(); }
    framesRendered++;
  }
  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const ms = Math.max(0, now - last); last = now;
    const dt = Math.min(0.05, Math.max(0, ms / 1000));
    step(dt, dt);
    render();
    frameCount++;
    updateHud(ms);
  }
  // one sync function decides whether the loop runs (runtime.md "Page lifecycle")
  function sync() {
    const run = ready && !ctx.manual && onScreen && !document.hidden && !contextLost;
    if (run && !rafId) { last = performance.now(); rafId = requestAnimationFrame(frame); }
    if (!run && rafId) { cancelAnimationFrame(rafId); rafId = 0; if (ready && !contextLost) render(); }
  }
  // paused (manual / hidden): still redraw one frame when something asks for it (view change, env change)
  setInterval(() => { if (stillDirty && ready && !rafId && !ctx.manual && !contextLost) { stillDirty = false; step(0, 0); render(); } }, 250);

  document.addEventListener('visibilitychange', () => { events.emit('visibility', { hidden: document.hidden }); sync(); });
  if ('IntersectionObserver' in window) new IntersectionObserver((ents) => { onScreen = ents[0].isIntersecting; sync(); }).observe(canvas);
  reduced?.addEventListener?.('change', () => { ctx.reducedMotion = reduced.matches || flag('reducedmotion'); events.emit('reducedmotion', ctx.reducedMotion); stillDirty = true; });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); contextLost = true; events.emit('context:lost'); sync(); });
  canvas.addEventListener('webglcontextrestored', () => {
    contextLost = false; contextRestores++;
    events.emit('context:restored');          // modules re-bake GPU resources from their CPU-side description
    sync(); render();
  });

  // deterministic frames for the test tools: fixed steps up to t (or jump back), settle `warm` frames, draw
  window.__renderAt = async (t, warm = 3) => {
    const target = Math.max(0, +t || 0);
    if (target < simT - 1e-6) { simT = target; step(0, 0); }
    while (simT < target - 1e-6) { const d = Math.min(1 / 60, target - simT); step(d, d); }
    for (let i = 0; i < warm; i++) { step(0, 1 / 60); render(); }
    render();
    return true;
  };

  // ---- module loading -------------------------------------------------------------------------------------------------
  const missing = [];
  // boot timing per step (ms of main-thread time each create() / warm-up combination held), in __check().info.boot
  const boot = { modules: {}, warmup: [], longTasks: [], parallelCompile: !!renderer.extensions.get('KHR_parallel_shader_compile') };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (boot.longTasks.length < 200) boot.longTasks.push([Math.round(e.startTime), Math.round(e.duration)]); })
      .observe({ type: 'longtask', buffered: true });
  } catch { /* longtask not supported */ }
  async function loadModules(order, onProgress) {
    for (let i = 0; i < order.length; i++) {
      const name = order[i];
      if (onProgress) await onProgress(i, order.length, name);
      const t0 = performance.now();
      loadingModule = name;
      let mod;
      try { mod = await import(`./${name}.js`); } catch (e) {
        if (/Failed to fetch|Cannot find|404|Importing a module script failed/i.test(String(e && e.message))) { missing.push(name); console.warn(`module ${name} missing (./${name}.js)`); continue; }
        logError(`import ${name}`, e); continue;
      }
      if (typeof mod.create !== 'function') { console.warn(`module ${name} has no create(ctx)`); continue; }
      try {
        const inst = (await mod.create(ctx)) || {};
        ctx.modules[name] = inst;
        live.push({ name, inst, fails: 0 });
      } catch (e) { logError(`create ${name}`, e); }
      boot.modules[name] = [Math.round(t0), Math.round(performance.now() - t0)];
    }
  }

  // ---- warm-up: every env combination, compiled into the real render target and colour space -----------------------------
  async function warmUp(onProgress) {
    const keep = { rain: env.rain, forge: env.forge, dusk: env.dusk }, keepT = { ...env.target };
    const combos = [];
    for (const rain of [0, 1]) for (const forge of [0, 1]) combos.push({ rain, forge, dusk: keep.dusk });
    combos.push({ rain: keep.rain, forge: keep.forge, dusk: 1 }, { rain: keep.rain, forge: keep.forge, dusk: 0 });
    for (let ci = 0; ci < combos.length; ci++) {
      const c = combos[ci];
      if (onProgress) await onProgress(ci, combos.length);
      const t0 = performance.now();
      Object.assign(env, c); Object.assign(env.target, c);
      const parts = {};
      const progBefore = renderer.info.programs?.length ?? 0;
      let tp = performance.now();
      const mark = (k) => { const n = performance.now(); parts[k] = Math.round(n - tp); tp = n; };
      for (const fn of warmups) {
        const tf = performance.now();
        try { await fn({ ...c }); } catch (e) { logError('warmup fn', e); }
        const k = `fn:${fn.__module || '?'}`; parts[k] = (parts[k] || 0) + Math.round(performance.now() - tf);
      }
      tp = performance.now();
      step(0, 0);
      mark('step');
      // hidden objects (state-only pieces) are skipped by compile(): show them for this call
      const hidden = [];
      scene.traverse((o) => { if (o.visible === false && !o.userData.noWarmup) { hidden.push(o); o.visible = true; } });
      try {
        if (ctx.post && ctx.post.warmup) await ctx.post.warmup(onProgress ? (f) => onProgress(ci + f * 0.5, combos.length) : null);
        else {
          renderer.setRenderTarget(ctx.post?.sceneTarget || null);   // program keys include the target's colour space
          renderer.compile(scene, camera);
          renderer.setRenderTarget(null);
        }
      } catch (e) { logError('warm-up compile', e); }
      mark('compile');
      for (const o of hidden) o.visible = false;
      // The pass above ran with the hidden lights shown (inspect rig, spill...): the light count is part of every
      // program key, so the real light state needs its own programs. Compile them in groups too, or the first real
      // frame compiles every material again in one block (it froze the tab for seconds on first load).
      if (ctx.post && ctx.post.warmup && hidden.length && (renderer.info.programs?.length ?? 0) > progBefore) {
        try { await ctx.post.warmup(onProgress ? (f) => onProgress(ci + 0.5 + f * 0.5, combos.length) : null); } catch (e) { logError('warm-up compile (real lights)', e); }
      }
      render();            // a real frame through the real path (shadow maps, post targets, tone mapping on screen)
      mark('render');
      parts.programs = renderer.info.programs?.length ?? 0;
      boot.warmup.push({ ms: Math.round(performance.now() - t0), ...parts });
    }
    Object.assign(env, keep); Object.assign(env.target, keepT);
    for (const fn of warmups) { try { await fn({ ...keep }); } catch (e) { logError('warmup fn', e); } }
  }

  // ---- clay ------------------------------------------------------------------------------------------------------------
  let clayRestore = null;
  function applyClay() {
    if (clayRestore) return;
    clayRestore = lightingRig.applyClay(THREE, scene, { albedo: 0.45, roughness: 0.7 });
    events.emit('clay', true);
  }

  // ---- generic invariants --------------------------------------------------------------------------------------------------
  const box = new THREE.Box3(), box2 = new THREE.Box3();
  function hasVisibleMesh(obj) {
    let ok = false;
    obj.traverseVisible((o) => {
      if (ok) return;
      if ((o.isMesh || o.isPoints || o.isLine) && o.geometry) {
        const g = o.geometry, n = g.index ? g.index.count : g.attributes.position?.count || 0;
        if (n > 0 && (!o.isInstancedMesh || o.count > 0)) ok = true;
      }
    });
    return ok;
  }
  function claimBox(id, out = box) {
    out.makeEmpty();
    for (const o of claims.get(id) || []) { o.updateWorldMatrix(true, true); out.expandByObject(o, true); }
    return out;
  }
  function isVisibleChain(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }

  function genericInvariants(info) {
    const inv = [];
    // layoutWithoutMesh: every layout id has a claimed, visible mesh
    const noMesh = layout.ids.filter((id) => !(claims.get(id) || []).some((o) => isVisibleChain(o) && o.parent && hasVisibleMesh(o)));
    inv.push({ name: 'layoutWithoutMesh', ok: noMesh.length === 0, value: noMesh.length });
    info.layoutWithoutMesh = noMesh;

    // floatingProps: bottom of each resting prop within 1 cm of its support; hanging props touch their support box
    const floating = [];
    for (const p of layout.props) {
      if (!claims.has(p.id)) continue;
      const b = claimBox(p.id);
      if (b.isEmpty()) continue;
      if (p.contact === 'hang') {
        if (!claims.has(p.support)) continue;
        const s = claimBox(p.support, box2).expandByScalar(0.01);
        if (!s.intersectsBox(b)) floating.push({ id: p.id, gap: +b.distanceToPoint(s.getCenter(v3)).toFixed(3) });
      } else {
        const gap = b.min.y - p.y;
        if (Math.abs(gap) > 0.01) floating.push({ id: p.id, gap: +gap.toFixed(3) });
      }
    }
    inv.push({ name: 'floatingProps', ok: floating.length === 0, value: floating.length });
    info.floatingProps = floating;

    // propOverlaps: claimed props whose world boxes interpenetrate by more than 5 mm (support pairs excepted)
    const pairOk = new Set(layout.supportPairs.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    const ids = layout.props.map((p) => p.id).concat(['forge', 'rack']).filter((id) => claims.has(id));
    const boxes = ids.map((id) => claimBox(id, new THREE.Box3()).expandByScalar(-0.005));
    const overlaps = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (pairOk.has(`${ids[i]}|${ids[j]}`) || boxes[i].isEmpty() || boxes[j].isEmpty()) continue;
      if (boxes[i].intersectsBox(boxes[j])) overlaps.push([ids[i], ids[j]]);
    }
    inv.push({ name: 'propOverlaps', ok: overlaps.length === 0, value: overlaps.length });
    info.propOverlaps = overlaps;

    // rustOnNonFerrous: a rust mask (userData.rustMask or tag 'rust') only on materials tagged 'ferrous'
    const rustBad = matList.filter((m) => (m.material.userData.rustMask || m.tags.includes('rust')) && !m.tags.includes('ferrous')).map((m) => m.name);
    inv.push({ name: 'rustOnNonFerrous', ok: rustBad.length === 0, value: rustBad.length });
    info.rustOnNonFerrous = rustBad;

    // electricLights / untagged lights; modern objects
    const lights = [];
    let modern = 0;
    const modernIds = [];
    scene.traverse((o) => {
      if (o.isLight) lights.push(o);
      if (o.userData.modern && !(o.parent && o.parent.userData.modern)) { modern++; modernIds.push(o.userData.layoutId || o.name || o.type); }
    });
    const tagsOf = (o) => [].concat(o.userData.tags || [], o.userData.source ? [o.userData.source] : []);
    const electric = lights.filter((l) => l.userData.electric || tagsOf(l).includes('electric'));
    inv.push({ name: 'electricLights', ok: electric.length === 0, value: electric.length });
    inv.push({ name: 'modernObjects', ok: modern <= 1, value: modern });
    info.lights = lights.map((l) => ({ type: l.type, name: l.name, source: l.userData.source || null, intensity: +l.intensity.toFixed(3), visible: isVisibleChain(l) }));
    info.untaggedLights = lights.filter((l) => !l.userData.source).length;
    info.modernObjects = modernIds;

    // cameraInsideGeometry: below terrain / water, or inside the box of an object flagged userData.solid
    const cp = camera.position;
    let inside = cp.y < layout.terrain.height(cp.x, cp.z) + 0.05 ? 'terrain' : '';
    if (!inside) { const n = layout.creek.nearest(cp.x, cp.z); if (n.edge < 0 && cp.y < layout.creek.waterY + 0.05) inside = 'water'; }
    if (!inside) {
      scene.traverse((o) => {
        if (inside || !o.userData.solid || !isVisibleChain(o)) return;
        o.updateWorldMatrix(true, false);
        box.makeEmpty().expandByObject(o, true).expandByScalar(-0.02);
        if (box.containsPoint(cp)) inside = o.userData.layoutId || o.name || o.type;
      });
    }
    inv.push({ name: 'cameraInsideGeometry', ok: !inside, value: inside ? 1 : 0 });
    info.cameraInside = inside || null;

    // <id>InView from each id's declared view (layout.views[*].sees), using the claimed box centre when there is one
    const scratch = camera.clone();
    const seen = {};
    for (const [vn, v] of Object.entries(layout.views)) {
      if (vn === 'inspect' || !v.sees) continue;
      for (const id of v.sees) if (!(id in seen) || !seen[id].ok) {
        scratch.position.set(...v.pos); scratch.fov = v.fov || 40; scratch.aspect = camera.aspect; scratch.updateProjectionMatrix();
        scratch.lookAt(...v.target); scratch.updateMatrixWorld();
        let p = layout.anchor(id);
        if (claims.has(id) && !['creek', 'terrain', 'mudbank', 'trees', 'reeds', 'duck'].includes(id)) { const b = claimBox(id); if (!b.isEmpty()) { b.getCenter(v3); p = [v3.x, v3.y, v3.z]; } }
        if (!p) continue;
        seen[id] = { ok: inView(p[0], p[1], p[2], scratch), view: vn };
      }
    }
    for (const id of ['kettle', 'knife', 'bowl', 'ring', 'tank', 'boulder', 'trough', 'door', 'bench', 'anvil']) {
      inv.push({ name: `${id}InView`, ok: !!seen[id]?.ok, value: seen[id]?.view || null });
    }
    // current camera: which named things are on screen now
    info.inView = layout.ids.filter((id) => { const a = layout.anchor(id); return a && inView(a[0], a[1], a[2]); });
    inv.push({ name: 'webglContexts', ok: webglContexts === 1, value: webglContexts });
    return inv;
  }

  window.__check = () => {
    const info = {
      framesRendered, frameCount, simT: +simT.toFixed(3), hitches, longestMs: +longest.toFixed(1), quality: quality.tier,
      missingModules: missing.slice(), contextRestores, reducedMotion: ctx.reducedMotion, paused: !rafId, view: ctx.view,
      env: { rain: +env.rain.toFixed(3), forge: +env.forge.toFixed(3), dusk: +env.dusk.toFixed(3) },
      materials: matList.length, warmups: warmups.length, march: null, light: null, boot,
    };
    const out = { errors: errors.slice(), overlaps: [], fuzz: [], info };
    let inv = [];
    try { inv = genericInvariants(info); } catch (e) { logError('check generic', e); }
    info.render = { calls: sceneInfo.calls, triangles: sceneInfo.triangles, programs: renderer.info.programs?.length ?? 0, programsAtReady };
    inv.push({ name: 'renderCalls', ok: sceneInfo.calls <= 250, value: sceneInfo.calls });
    inv.push({ name: 'renderTriangles', ok: sceneInfo.triangles <= 600000, value: sceneInfo.triangles });
    for (const m of live) {
      if (!m.inst.check) continue;
      try {
        const r = m.inst.check() || {};
        for (const iv of r.invariants || []) inv.push({ ...iv, module: m.name });
        if (r.info && Object.keys(r.info).length) info[m.name] = r.info;
        if (r.march) info.march = r.march;
        if (r.light) { info.light = r.light; out.light = r.light; }
        if (r.overlaps) out.overlaps.push(...r.overlaps);
        if (r.fuzz) out.fuzz.push(...r.fuzz);
      } catch (e) { logError(`check ${m.name}`, e); }
    }
    for (const [a, b] of info.propOverlaps || []) out.overlaps.push({ a, b });
    info.invariants = inv;
    info.failed = inv.filter((i) => !i.ok).map((i) => i.name);
    return out;
  };

  return {
    ctx, loadModules, warmUp, applyClay, resize, render, step,
    async start() {
      await window.__renderAt(simT, 1);
      programsAtReady = renderer.info.programs?.length ?? 0;
      ready = true;
      window.__ready = true;
      events.emit('ready');
      sync();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// ?layoutdebug=1: simple boxes / markers for every layout object (for builders). Not claimed, not counted.
// ---------------------------------------------------------------------------------------------------------------------------
export function buildLayoutDebug(ctx) {
  const { THREE, layout, scene } = ctx;
  const L = layout;
  const g = new THREE.Group(); g.name = 'layoutDebug';
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
  // ?layoutdebug=2 also claims the boxes, to exercise the generic invariants before the real meshes exist
  const claimAll = ctx.params.get('layoutdebug') === '2';
  const boxAt = (name, x, y, z, w, h, d, rot = 0, color = 0xcc8844) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y + h / 2, z); m.rotation.y = rot; m.name = `dbg:${name}`; g.add(m);
    if (claimAll && L.ids.includes(name)) ctx.claim(name, m);
    return m;
  };
  // terrain: one coarse mesh
  const b = L.terrain.bounds, nx = 136, nz = 116;
  const tg = new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0, nx, nz); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz, y = L.terrain.height(x, z);
    pos.setXYZ(i, x, y, z);
    const mud = L.mudbank.contains(x, z), walk = L.walkArea.contains(x, z);
    const c = mud ? [0.35, 0.25, 0.15] : walk ? [0.32, 0.4, 0.24] : [0.22, 0.3, 0.2];
    col.set(c, i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3)); tg.computeVertexNormals();
  const terr = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })); g.add(terr);
  // water ribbon
  const pts = [];
  for (let u = 0; u <= L.creek.length; u += 0.5) { const s = L.creek.sample(u); pts.push(s); }
  const wpos = [], widx = [];
  pts.forEach((s, i) => {
    const h = s.width / 2;
    wpos.push(s.x + s.nx * h, L.creek.waterY, s.z + s.nz * h, s.x - s.nx * h, L.creek.waterY, s.z - s.nz * h);
    if (i) { const a = (i - 1) * 2; widx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  });
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); wg.setIndex(widx); wg.computeVertexNormals();
  const water = new THREE.Mesh(wg, mat(0x3a6a8a, { side: THREE.DoubleSide, roughness: 0.2 })); g.add(water);
  // shed outline: floor, three walls, roof slab
  const S = L.shed;
  const floor = boxAt('shedFloor', S.x, 0, S.z, S.w, S.floorY, S.d, 0, 0x6b5a48);
  if (claimAll) ctx.claim('shed', floor);
  boxAt('wallBack', S.x, S.floorY, S.inner.z0 - 0.025, S.w, S.backEaveY - S.floorY, 0.05, 0, 0x7a6a58);
  for (const [n, x] of [['wallLeft', S.inner.x0 - 0.025], ['wallRight', S.inner.x1 + 0.025]]) {
    const w = boxAt(n, x, S.floorY, S.z, 0.05, 2.1, S.d, 0, 0x7a6a58);
    w.material.transparent = true; w.material.opacity = 0.45;
  }
  const roof = boxAt('roof', S.x, 0, S.z + 0.1, S.w + 0.5, 0.06, S.d + S.overhang + 0.3, 0, 0x555555);
  roof.position.y = (S.eaveY + S.backEaveY) / 2; roof.rotation.x = Math.atan2(S.backEaveY - S.eaveY, S.d);
  // shed contents
  const F = L.forge; boxAt('forge', F.x, F.contactY, F.z, F.w, F.y - F.contactY, F.d, 0, 0x884433);
  boxAt('hood', F.x, F.hoodBottom, F.z - 0.1, F.w * 0.9, F.hoodTop - F.hoodBottom, F.d * 0.7, 0, 0x443333);
  boxAt('chimney', F.x, F.hoodTop, F.z - 0.2, 0.3, F.chimneyTop - F.hoodTop, 0.3, 0, 0x443333);
  const fire = new THREE.Mesh(new THREE.CircleGeometry(F.fire.r, 24), new THREE.MeshBasicMaterial({ color: 0xff7a2a }));
  fire.rotation.x = -Math.PI / 2; fire.position.set(F.fire.x, F.y + 0.005, F.fire.z); g.add(fire);
  const A = L.anvil; boxAt('anvil', A.x, A.y, A.z, A.length, A.faceY - A.y, A.width, A.rot, 0x333840);
  const Bn = L.bench; boxAt('bench', Bn.x, Bn.y, Bn.z, Bn.len, Bn.topY - Bn.y, Bn.depth, Bn.rot, 0x8a6a40);
  const D = L.door; boxAt('door', D.x - 0.03, D.y, D.z, D.w, D.h, 0.04, D.rot, 0x4a6a7a);
  const Q = L.quenchBucket; boxAt('quenchBucket', Q.x, Q.y, Q.z, Q.r * 2, Q.h, Q.r * 2, 0, 0x555a5a);
  const Rk = L.rack; boxAt('rack', Rk.x, Rk.y - Rk.h, Rk.z, Rk.w, Rk.h, Rk.d, Rk.rot, 0x6a5030);
  const T = L.tray; boxAt('tray', T.x, T.y, T.z, T.w, T.floorT, T.d, T.rot, 0x6a5030);
  const heroCol = { kettle: 0xb8734a, knife: 0xc0c4c8, bowl: 0x8fae98, ring: 0xf0f0ff, tank: 0x7a1f2a };
  for (const h of L.heroes) {
    const s = h.size;
    if (h.contact === 'hang') boxAt(h.id, h.x, h.y - s.len, h.z, 0.03, s.len, 0.004, h.rot, heroCol[h.id]);
    else if (s.r && s.h) boxAt(h.id, h.x, h.y, h.z, s.r * 2, s.h, s.r * 2, h.rot, heroCol[h.id]);
    else if (s.len) boxAt(h.id, h.x, h.y, h.z, s.len, s.h, s.w, h.rot, heroCol[h.id]);
    else boxAt(h.id, h.x, h.y, h.z, s.r * 2, 0.008, s.r * 2, h.rot, heroCol[h.id]);
  }
  for (const t of L.tools) boxAt(t.id, t.x, t.y, t.z, t.len, 0.03, 0.05, t.rot, 0x2a2a2a);
  // trough and flume
  const Tr = L.trough; boxAt('trough', Tr.x, 0, Tr.z, Tr.w, Tr.h, Tr.d, Tr.rot, 0x6a6d70);
  const sp = Tr.spout, a = new THREE.Vector3(...sp.from), o = new THREE.Vector3(...sp.outlet);
  const fl = new THREE.Mesh(new THREE.BoxGeometry(sp.width, sp.depth, a.distanceTo(o)), mat(0x7a5a3a));
  fl.position.copy(a).add(o).multiplyScalar(0.5); fl.lookAt(o); g.add(fl);
  // boulder
  const Bo = L.boulder;
  const bm = new THREE.Mesh(new THREE.SphereGeometry(Bo.r, 32, 16), mat(0x777a70)); bm.position.set(Bo.x, Bo.y, Bo.z); g.add(bm);
  if (claimAll) { bm.userData.solid = true; ctx.claim('boulder', bm); ctx.claim('spout', fl); }
  // reeds, trees: instanced markers
  const rg = new THREE.ConeGeometry(1, 1, 6); rg.translate(0, 0.5, 0);
  const reeds = new THREE.InstancedMesh(rg, mat(0x5a6a38), L.reeds.length);
  const m4 = new THREE.Matrix4();
  L.reeds.forEach((r, i) => reeds.setMatrixAt(i, m4.makeScale(r.r, r.h, r.r).setPosition(r.x, r.y, r.z)));
  g.add(reeds);
  const trees = new THREE.InstancedMesh(rg, mat(0x2a3a2a), L.trees.length);
  L.trees.forEach((t, i) => trees.setMatrixAt(i, m4.makeScale(t.r, t.h, t.r).setPosition(t.x, t.y, t.z)));
  g.add(trees);
  if (claimAll) { ctx.claim('terrain', terr); ctx.claim('mudbank', terr); ctx.claim('creek', water); ctx.claim('reeds', reeds); ctx.claim('trees', trees); }
  // duck path and walk area outlines; view markers
  const line = (p2, y, color, closed = true, yf = null) => {
    const arr = p2.map(([x, z]) => new THREE.Vector3(x, yf ? yf(x, z) : y, z));
    const lg = new THREE.BufferGeometry().setFromPoints(arr);
    g.add(closed ? new THREE.LineLoop(lg, new THREE.LineBasicMaterial({ color })) : new THREE.Line(lg, new THREE.LineBasicMaterial({ color })));
  };
  line(L.duckPath.points, L.creek.waterY + 0.03, 0xffee55);
  line(L.walkArea.polygon, 0, 0x55ffff, true, (x, z) => L.terrain.height(x, z) + 0.05);
  line(L.mudbank.polygon, 0, 0xff8855, true, (x, z) => L.terrain.height(x, z) + 0.04);
  const duck = boxAt('duck', L.duckPath.points[0][0], L.creek.waterY, L.duckPath.points[0][1], 0.3, 0.15, 0.15, 0, 0xffffff);
  duck.position.y = L.creek.waterY + 0.04;
  const vm = new THREE.MeshBasicMaterial({ color: 0xff00ff });
  for (const [k, v] of Object.entries(L.views)) {
    if (k === 'inspect') continue;
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), vm); s.position.set(...v.pos); s.name = `view:${k}`; g.add(s);
  }
  // simple light so the boxes read (only in this mode)
  const hemi = new THREE.HemisphereLight(0xbfd0e0, 0x3a3020, 1.6); hemi.userData.source = 'layoutdebug';
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(10, 20, 14); sun.userData.source = 'layoutdebug';
  g.add(hemi, sun);
  scene.background = scene.background || new THREE.Color(0x5d6b7a);
  scene.add(g);
  return g;
}
