// Creekside Forge: boot. Creates the core (ctx, loop, check API), loads the modules in the order of SCENE-BRIEF.md §3b,
// applies ?view= / ?clay= / ?layoutdebug=, warms every env combination into the real render target, then starts the loop.
// Owner: foundation.
import { createCore, buildLayoutDebug } from './core.js';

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
window.__start = start;
if (ctx.manual || ctx.flag('autostart') || ctx.flag('nocard')) { started = true; card?.classList.add('gone'); }

(async () => {
  core.resize();
  if (!ctx.setView(ctx.view)) ctx.setView('hero');
  if (ctx.flag('layoutdebug')) { try { buildLayoutDebug(ctx); } catch (e) { ctx.logError('layoutdebug', e); } }
  await core.loadModules(ORDER);
  core.resize();
  // modules may have placed their own camera: the requested view wins at load (camera module reads ctx.cameraOverride)
  ctx.setView(ctx.view);
  if (ctx.clay) core.applyClay();
  await core.warmUp();
  await core.start();
})().catch((e) => ctx.logError('boot', e));
