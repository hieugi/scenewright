// Creekside Forge: boot. Creates the core (ctx, loop, check API), loads the modules in the order of SCENE-BRIEF.md §3b,
// applies ?view= / ?clay= / ?layoutdebug=, warms every env combination into the real render target, then starts the loop.
// Owner: foundation.
import { createCore, buildLayoutDebug } from './core.js';
import { createLoading } from './loading.js';

const ORDER = ['terrain', 'vegetation', 'boulder', 'mudbank', 'water', 'rain', 'trough', 'duck', 'shed', 'shedprops', 'heroes',
  'lights', 'sky', 'forge', 'post', 'camera', 'inspect', 'ui', 'audio'];

const core = createCore();
const { ctx } = core;
window.__ready = false;

// ---- start card: the user gesture that may start audio ---------------------------------------------------------
const card = document.getElementById('start');
let started = false;
function start(withSound = true) {
  if (started) return;
  started = true;
  card?.classList.add('gone');
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (withSound) ctx.events.emit('audio:start');
  ctx.events.emit('start');
}
document.getElementById('startBtn')?.addEventListener('click', () => start(true));
document.getElementById('quietBtn')?.addEventListener('click', () => start(false));
if (ctx.manual || ctx.flag('autostart') || ctx.flag('nocard')) { started = true; card?.classList.add('gone'); }

// the start buttons stay disabled until the scene is built (loading.js); Enter / Space on the card wait for it too
const loading = createLoading(document.getElementById('load'),
  [document.getElementById('startBtn'), document.getElementById('quietBtn')]);
let bootReady = false;
window.__start = (withSound) => { if (bootReady) start(withSound); };

// share of the bar: building the modules 0–80 %, compiling every light / weather state 80–97 %, first frame to 100 %
(async () => {
  await loading.step(0.02, 'Building the scene');
  core.resize();
  if (!ctx.setView(ctx.view)) ctx.setView('hero');
  if (ctx.flag('layoutdebug')) { try { buildLayoutDebug(ctx); } catch (e) { ctx.logError('layoutdebug', e); } }
  await core.loadModules(ORDER, (i, n) => loading.step(0.02 + 0.78 * (i / n), 'Building the scene'));
  core.resize();
  // modules may have placed their own camera: the requested view wins at load (camera module reads ctx.cameraOverride)
  ctx.setView(ctx.view);
  if (ctx.clay) core.applyClay();
  await core.warmUp((i, n) => loading.step(0.8 + 0.17 * (i / n), 'Preparing the light'));
  await loading.step(0.97, 'Preparing the light');
  await core.start();
  bootReady = true;
  loading.done();
})().catch((e) => { ctx.logError('boot', e); loading.fail(e && e.message ? e.message : String(e)); });
