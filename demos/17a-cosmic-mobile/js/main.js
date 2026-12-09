// main.js — page wiring for the Lullabet landing page: URL parameters, fallback, mounting the scene, test hooks
// (scenewright-director conventions.md §3, §9, §10) and the HUD. Three.js is loaded only through component.js, so a
// missing CDN or WebGL leaves the CSS hero (night gradient, CSS stars) with the same headline and button.
import { normalizeProps, PROP_SPEC, REDUCED_T } from './motion.js';
import { runChecks, overlaps } from './checks.js';
import { mobileSvg } from './fallback.js';
import { startLoader } from './loader.js';

// Hooks are defined below before the scene is built (an await on the dynamic import in between): tools must wait for
// `true`, not take the page as ready after 3 s (scenewright-director conventions.md §3).
window.__ready = false;

const q = new URLSearchParams(location.search);
const flag = (k) => q.has(k) && q.get(k) !== '0';
const MODE = { manual: flag('manual'), check: flag('check'), hud: flag('hud'), nogl: flag('nogl'), reel: q.get('reel'), intro: q.get('intro') !== '0', reducedT: REDUCED_T };
const hero = document.getElementById('sw-mobile-hero');
const urlProps = normalizeProps(Object.fromEntries(Object.keys(PROP_SPEC).map((k) => [k, q.get(k)])));
let pageErrors = 0;
addEventListener('error', () => { pageErrors++; });
addEventListener('unhandledrejection', () => { pageErrors++; });

// ?size=WxH / ?aspect=W:H: an exact output frame for recording (the hero becomes that box; the page under it is hidden)
{
  const sz = /^(\d+)x(\d+)$/.exec(q.get('size') || ''), asp = /^(\d+):(\d+)$/.exec(q.get('aspect') || '');
  if (sz || asp) {
    document.documentElement.classList.add('sw-mobile-frame');
    const w = sz ? +sz[1] : innerWidth, h = sz ? +sz[2] : Math.round(innerWidth * (+asp[2] / +asp[1]));
    hero.style.setProperty('--sw-mobile-frame-w', `${w}px`); hero.style.setProperty('--sw-mobile-frame-h', `${h}px`);
  }
}
for (const id of ['sw-mobile-start', 'lb-start-again']) document.getElementById(id)?.addEventListener('click', () => {
  document.getElementById('how').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
});

// The wait for Three.js and the materials (js/loader.js); never in a recording or over the fallback drawing.
const loader = MODE.manual || MODE.nogl ? null : startLoader(hero);
if (!loader) hero.querySelector('.sw-mobile-loader')?.setAttribute('hidden', '');

function showFallback(reason) {
  loader?.cancel();
  const fb = hero.querySelector('.sw-mobile-fallback');
  if (fb && !fb.querySelector('svg')) { try { fb.insertAdjacentHTML('beforeend', mobileSvg(urlProps)); } catch (e) { console.warn('sw-mobile: fallback drawing failed', e.message); } }
  hero.classList.add('sw-mobile--nogl'); hero.classList.remove('sw-mobile--gl');
  hero.dataset.swMobileFallback = reason;
}

let inst = null, readyAt = null;
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
async function start() {
  if (MODE.nogl) { showFallback('forced by ?nogl=1'); return finishFallback(); }
  try {
    loader?.stage(0.08, 0.6);
    const { mount } = await import('./component.js'); // Three.js from the CDN: the long part of the wait
    loader?.stage(0.6, 1);
    await frame(); // let the stitch show the new stage before the materials are baked on this thread
    let failed = null;
    const fail = (why) => { failed = why; if (inst) { inst.dispose(); inst = null; } showFallback(why); };
    // recorded (?manual=1): scene t = 0 is the CSS entrance's t = 0 (the capture tools seek both); live: the scene
    // clock starts when the scene first runs, so the mobile's entrance plays however long the load took
    inst = mount(hero, urlProps, { autoplay: !MODE.manual, reel: MODE.reel, startT: Number(q.get('t')) || 0, intro: MODE.intro, onFail: fail });
    if (failed) { inst.dispose(); inst = null; showFallback(failed); }
  } catch (e) {
    console.warn('sw-mobile: WebGL or Three.js unavailable, showing the CSS hero (scenewright-director conventions.md §10):', e.message);
    showFallback('no WebGL'); return finishFallback();
  }
  if (!inst) return finishFallback();
  hero.classList.add('sw-mobile--gl');
  if (!MODE.manual) hero.classList.add('sw-mobile--live');
  const I = inst.internals;
  window.__ctx = { scene: I.scene, camera: I.camera, THREE: I.THREE, renderer: I.renderer };
  window.__mount = inst;
  if (MODE.manual) inst.renderAt(Number(q.get('t')) || 0);
  await frame();
  loader?.done();
  readyAt = Math.round(performance.now());
  window.__ready = true;
}

/** Fallback is ready once the headline's entrance has finished (so a capture shows it readable), at most 3 s. */
async function finishFallback() {
  const anims = document.getAnimations();
  await Promise.race([Promise.all(anims.map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 3000))]);
  window.__ready = true;
}

window.__renderAt = async (t, warm = 3) => {
  if (!inst) return false;
  for (let i = 0; i < Math.max(1, Math.min(warm, 3)); i++) inst.renderAt(t);
  await new Promise((r) => requestAnimationFrame(() => r()));
  return true;
};
window.__setProps = (o) => (inst ? inst.update(o) : normalizeProps(o, urlProps));
window.__check = () => {
  const I = inst && inst.internals;
  const info = {
    mode: { ...MODE, fallback: !inst }, props: I ? I.props : urlProps, intro: I ? I.intro : null, loader: loader ? loader.trace() : null, readyAtMs: readyAt,
    render: I ? I.render : null, lifecycle: I ? {
      running: I.running, autoplay: I.autoplay, onScreen: I.onScreen, hidden: document.hidden, reducedMotion: I.reduced, contextLost: I.lost,
      poseT: Math.round(I.t * 1000) / 1000, framesDrawn: I.frames, loopFrames: I.life.loopFrames, wasOffscreen: I.life.wasOffscreen,
      cameBack: I.life.cameBack, framesWhileOff: I.life.framesWhileOff, framesAfterBack: I.life.framesAfterBack,
      dpr: I.renderer.getPixelRatio(),
    } : { fallback: hero.dataset.swMobileFallback || null },
  };
  if (MODE.check) {
    try { info.invariants = runChecks(I, MODE, pageErrors); } catch (e) { info.invariants = []; info.checkError = String(e && e.stack || e); }
  }
  return { errors: I ? [...I.errors] : [], overlaps: I ? overlaps(I) : [], fuzz: [], info };
};

// HUD (?hud=1, key H): fps over the last frames, p95 frame time, draw calls, triangles, pixel ratio
if (MODE.hud) {
  const hud = document.createElement('div'); hud.className = 'sw-mobile-hud'; hud.setAttribute('aria-hidden', 'true');
  document.body.append(hud);
  addEventListener('keydown', (e) => { if (e.key === 'h' || e.key === 'H') hud.hidden = !hud.hidden; });
  setInterval(() => {
    if (!inst) { hud.textContent = 'CSS fallback (no WebGL)'; return; }
    const I = inst.internals, ms = [...I.life.frameMs].sort((a, b) => a - b), avg = ms.reduce((s, x) => s + x, 0) / Math.max(1, ms.length);
    const p95 = ms.length ? ms[Math.floor(ms.length * 0.95) - 1 < 0 ? 0 : Math.floor(ms.length * 0.95) - 1] : 0, r = I.render;
    hud.textContent = `${avg ? (1000 / avg).toFixed(0) : '-'} fps avg · p95 ${p95.toFixed(1)} ms · ${r.calls} calls · ${(r.triangles / 1000).toFixed(1)}k tris · DPR ${I.renderer.getPixelRatio()}${I.running ? '' : ' · paused'}`;
  }, 500);
}

start();
