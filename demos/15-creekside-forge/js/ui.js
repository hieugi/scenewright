// Creekside Forge: panel, inspect overlay, hover tag, HUD extra line, keyboard shortcuts. Module 'ui' (SCENE-BRIEF.md §3b),
// owner B6. Owns ctx.env through ctx.env.set (core smooths every value over env.seconds, so every change is a fade).
// Conventions: scenewright-director conventions.md §1–2 (URL parameters, HUD on H), runtime.md (lifecycle: nothing here
// runs per frame except a cheap HUD line); scenewright-gameplay loop-input.md §2 (keys tracked globally) and the demo 14
// lesson: every button blurs itself after a click so a focused control never eats Space, arrows or WASD.
//
// Events out: env:changed (via env.set), audio:start (Sound button before audio started), audio:mute {muted},
//   audio:volume {value}, inspect:request {id}. Reads: inspect:enter / inspect:leave / inspect:hover, env:changed,
//   camera:mode, quality:changed.
// URL: ?ui=0 hides the panel; ?panel=1 opens it, ?panel=0 folds it (default: open on wide screens; folded for tool runs
//   with ?autostart / ?manual / ?nocard so captures show the scene).

const VIEWS = [['hero', 'Overview'], ['shed', 'Shed'], ['creek', 'Creek'], ['mud', 'Mud bank'], ['boulder', 'Boulder'],
  ['trough', 'Trough'], ['door', 'Door'], ['bench', 'Bench'], ['anvil', 'Anvil'], ['tank', 'Corner']];

const CSS = `
#b6ui { position: fixed; right: max(8px, env(safe-area-inset-right)); top: max(8px, env(safe-area-inset-top)); z-index: 6;
  font: 12px/1.35 system-ui, "Segoe UI", "Noto Sans", "Helvetica Neue", Arial, sans-serif; color: #e8e2d6; user-select: none;
  max-width: min(300px, calc(100vw - 16px)); }
#b6ui .bar { display: flex; justify-content: flex-end; gap: 6px; }
#b6ui button, #b6ui select { font: inherit; color: #ece6da; background: rgba(28, 32, 40, 0.78); border: 1px solid rgba(200, 190, 170, 0.28);
  border-radius: 7px; padding: 5px 9px; min-height: 30px; cursor: pointer; }
#b6ui button:hover, #b6ui select:hover { border-color: rgba(255, 179, 92, 0.75); }
#b6ui button:focus-visible, #b6ui select:focus-visible, #b6ui input:focus-visible { outline: 2px solid #ffb35c; outline-offset: 1px; }
#b6ui button[aria-pressed="true"] { background: rgba(110, 62, 30, 0.85); border-color: #ffb35c; color: #ffe2bf; }
#b6ui .panel { margin-top: 6px; background: rgba(20, 24, 30, 0.78); border: 1px solid rgba(200, 190, 170, 0.18); border-radius: 10px;
  padding: 8px 10px 10px; backdrop-filter: blur(3px); display: grid; gap: 8px; }
#b6ui .panel[hidden] { display: none; }
#b6ui h2 { margin: 0 0 3px; font-size: 10.5px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: #a9b2bc; }
#b6ui .row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
#b6ui .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 4px; }
#b6ui .grid button { padding: 4px 6px; min-height: 28px; }
#b6ui input[type=range] { flex: 1; min-width: 90px; accent-color: #ff7a2a; }
#b6ui .lab { color: #c9c2b5; min-width: 3.2em; }
#b6ui .help { color: #9aa4ae; font-size: 11px; }
#b6insp { position: fixed; left: 50%; top: max(10px, env(safe-area-inset-top)); transform: translateX(-50%); z-index: 6; display: none;
  align-items: center; gap: 10px; padding: 6px 8px 6px 14px; border-radius: 999px; background: rgba(20, 24, 30, 0.78);
  border: 1px solid rgba(200, 190, 170, 0.2); font: 13px/1.3 system-ui, "Segoe UI", "Noto Sans", Arial, sans-serif; color: #ece6da;
  max-width: calc(100vw - 24px); }
#b6insp.on { display: flex; }
#b6insp .hint { color: #9aa4ae; font-size: 11.5px; }
#b6insp button { font: inherit; font-size: 12.5px; color: #ffe2bf; background: #3a2a1e; border: 1px solid #ffb35c; border-radius: 999px;
  padding: 5px 12px; min-height: 30px; cursor: pointer; }
#b6tag { position: fixed; z-index: 7; pointer-events: none; display: none; padding: 3px 8px; border-radius: 6px;
  background: rgba(20, 24, 30, 0.8); color: #ece6da; font: 12px system-ui, "Segoe UI", Arial, sans-serif; white-space: nowrap; }
#b6hud { position: fixed; left: 8px; z-index: 5; pointer-events: none; white-space: pre; display: none;
  font: 11px/1.35 ui-monospace, Menlo, Consolas, monospace; color: #e8e4dc; background: rgba(20, 24, 30, 0.7); padding: 4px 8px; border-radius: 6px; }
#b6toast { position: fixed; left: 50%; bottom: max(14px, env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 6;
  padding: 7px 14px; border-radius: 999px; background: rgba(20, 24, 30, 0.75); color: #ddd6c8; pointer-events: none;
  font: 12.5px system-ui, "Segoe UI", Arial, sans-serif; opacity: 0; transition: opacity 0.8s ease; max-width: calc(100vw - 24px); text-align: center; }
#b6toast.on { opacity: 1; }
@media (max-width: 520px) { #b6ui { max-width: calc(100vw - 16px); } #b6insp .hint { display: none; } }
`;

export function create(ctx) {
  const { events, env, layout: L } = ctx;
  const P = ctx.params;
  const offs = [];
  const on = (n, f) => offs.push(events.on(n, f));
  const el = (tag, props = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); for (const k of kids) e.append(k); return e; };
  const style = el('style', { textContent: CSS }); document.head.appendChild(style);
  const nodes = [style];
  const cam = () => ctx.modules.camera;
  const insp = () => ctx.modules.inspect;
  const audio = () => ctx.modules.audio;

  // every button / control gives focus back after use (demo 14: a focused button ate Space and the movement keys)
  const blurSoon = (e) => { const t = e.currentTarget; setTimeout(() => t && t.blur && t.blur(), 0); };
  const btn = (label, onClick, title = '') => { const b = el('button', { type: 'button', textContent: label, title }); b.addEventListener('click', (e) => { onClick(e); blurSoon(e); }); return b; };
  const setPressed = (b, v) => b.setAttribute('aria-pressed', v ? 'true' : 'false');

  // ---- panel ---------------------------------------------------------------------------------------------------------
  const toolRun = ctx.manual || ctx.flag('autostart') || ctx.flag('nocard');
  const wide = innerWidth >= 900;
  const openAtStart = P.has('panel') ? P.get('panel') !== '0' : wide && !toolRun;
  const root = el('div', { id: 'b6ui' });
  if (P.get('ui') === '0') root.style.display = 'none';
  const panel = el('div', { className: 'panel', hidden: !openAtStart });
  panel.id = 'b6panel';
  const toggle = btn(openAtStart ? 'Hide controls' : 'Controls', () => setPanel(panel.hidden), 'Show or hide the controls (P)');
  toggle.setAttribute('aria-controls', 'b6panel');
  function setPanel(open) { panel.hidden = !open; toggle.textContent = open ? 'Hide controls' : 'Controls'; toggle.setAttribute('aria-expanded', String(open)); }
  setPanel(openAtStart);

  // weather and fire
  const bRain = btn('Rain', () => env.set({ rain: env.target.rain > 0.5 ? 0 : 1 }), 'Rain on / off (R)');
  const bForge = btn('Forge lit', () => env.set({ forge: env.target.forge > 0.5 ? 0 : 1 }), 'Forge lit / cold (F)');
  const dusk = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: String(env.target.dusk), title: 'Dusk to night ([ and ])' });
  dusk.setAttribute('aria-label', 'Dusk to night');
  dusk.addEventListener('input', () => env.set({ dusk: +dusk.value }));
  dusk.addEventListener('change', () => dusk.blur());
  dusk.addEventListener('pointerup', () => setTimeout(() => dusk.blur(), 0));
  const duskLab = el('span', { className: 'lab' });
  const secWeather = el('div', {}, [el('h2', { textContent: 'Weather and fire' }), el('div', { className: 'row' }, [bRain, bForge]),
    el('div', { className: 'row' }, [el('span', { className: 'lab', textContent: 'Dusk' }), dusk, duskLab])]);

  // views and walking
  const viewBtns = VIEWS.filter(([k]) => L.views[k]).map(([k, label], i) => {
    const b = btn(label, () => { cam()?.goToView(k); }, `${label} (${(i + 1) % 10})`); b.dataset.view = k; return b;
  });
  const bWalk = btn('Walk', () => cam()?.setMode(cam().getMode() === 'walk' ? 'orbit' : 'walk'), 'Walk along the bank / orbit (V)');
  const secView = el('div', {}, [el('h2', { textContent: 'Views' }), el('div', { className: 'grid' }, viewBtns), el('div', { className: 'row', style: 'margin-top:4px' }, [bWalk])]);

  // inspect
  const inspBtns = Object.keys(L.views.inspect).map((id) => {
    const name = (insp()?.names || {})[id] || id;
    const b = btn(name.replace(/^(Hammered copper|Crackle-glaze|Motorcycle) /, ''), () => events.emit('inspect:request', { id }), `Look at the ${name.toLowerCase()} up close`);
    b.dataset.inspect = id; return b;
  });
  const secInsp = el('div', {}, [el('h2', { textContent: 'Look closer' }), el('div', { className: 'grid' }, inspBtns)]);

  // sound
  const bSound = btn('Sound off', () => toggleSound(), 'Sound on / off (M)');
  const vol = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value: '0.8', title: 'Volume' });
  vol.setAttribute('aria-label', 'Volume');
  vol.addEventListener('input', () => { events.emit('audio:volume', { value: +vol.value }); });
  vol.addEventListener('change', () => vol.blur());
  vol.addEventListener('pointerup', () => setTimeout(() => vol.blur(), 0));
  const secSound = el('div', {}, [el('h2', { textContent: 'Sound' }), el('div', { className: 'row' }, [bSound, vol])]);

  // quality
  const qual = el('select', { title: 'Render quality' });
  for (const t of ['low', 'med', 'high']) qual.append(el('option', { value: t, textContent: { low: 'Quality: low', med: 'Quality: medium', high: 'Quality: high' }[t] }));
  qual.value = ctx.quality.tier;
  qual.addEventListener('change', () => { ctx.setQuality(qual.value); setTimeout(() => qual.blur(), 0); });
  const help = el('div', { className: 'help', textContent: 'Drag to turn · wheel or pinch to zoom · WASD or right-drag to move · double-click the ground to go there · V walk · click an object to look closer · Esc back · H stats' });
  const secQ = el('div', {}, [el('div', { className: 'row' }, [qual]), help]);

  panel.append(secWeather, secView, secInsp, secSound, secQ);
  root.append(el('div', { className: 'bar' }, [toggle]), panel);
  document.body.appendChild(root); nodes.push(root);

  // ---- inspect overlay, hover tag, toast, HUD line -----------------------------------------------------------------------
  const inspName = el('strong'), inspHint = el('span', { className: 'hint', textContent: 'drag to turn · wheel or pinch to zoom' });
  const bBack = btn('Back', () => events.emit('inspect:request-leave', {}), 'Back to the scene (Esc)');
  const inspBar = el('div', { id: 'b6insp' }, [inspName, inspHint, bBack]);
  const tag = el('div', { id: 'b6tag' });
  const toast = el('div', { id: 'b6toast' });
  const hud2 = el('div', { id: 'b6hud' });
  document.body.append(inspBar, tag, toast, hud2); nodes.push(inspBar, tag, toast, hud2);

  let toastTimer = 0;
  function say(text, ms = 5000) { toast.textContent = text; toast.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('on'), ms); }

  on('inspect:enter', ({ id, name } = {}) => {
    inspName.textContent = name || id; inspBar.classList.add('on'); tag.style.display = 'none';
    for (const b of inspBtns) setPressed(b, b.dataset.inspect === id);
  });
  on('inspect:leave', ({ to } = {}) => { if (!to) { inspBar.classList.remove('on'); for (const b of inspBtns) setPressed(b, false); } });
  on('inspect:hover', ({ id, name, x, y } = {}) => {
    if (!id) { tag.style.display = 'none'; return; }
    tag.textContent = name; tag.style.display = 'block';
    tag.style.left = `${Math.min(innerWidth - 180, x + 14)}px`; tag.style.top = `${y + 16}px`;
  });

  // ---- state shown in the panel ---------------------------------------------------------------------------------------------
  let soundOn = false, audioStarted = false;
  function refresh() {
    setPressed(bRain, env.target.rain > 0.5); bRain.textContent = env.target.rain > 0.5 ? 'Rain' : 'No rain';
    setPressed(bForge, env.target.forge > 0.5); bForge.textContent = env.target.forge > 0.5 ? 'Forge lit' : 'Forge cold';
    if (document.activeElement !== dusk) dusk.value = String(env.target.dusk);
    duskLab.textContent = env.target.dusk < 0.15 ? 'dusk' : env.target.dusk < 0.6 ? 'late' : 'night';
    setPressed(bSound, soundOn); bSound.textContent = soundOn ? 'Sound on' : 'Sound off';
    setPressed(bWalk, cam()?.getMode?.() === 'walk');
    for (const b of viewBtns) setPressed(b, ctx.view === b.dataset.view);
    qual.value = ctx.quality.tier;
  }
  on('env:changed', refresh);
  on('camera:mode', refresh);
  on('quality:changed', refresh);
  on('audio:start', () => { audioStarted = true; soundOn = true; refresh(); });
  on('audio:mute', ({ muted } = {}) => { soundOn = !muted; refresh(); });
  function toggleSound() {
    if (!audioStarted) { events.emit('audio:start'); return; }      // a click is a user gesture: the context may start
    soundOn = !soundOn;
    events.emit('audio:mute', { muted: !soundOn });
  }

  // ---- start card: Enter / Space start with sound; a short controls hint afterwards ---------------------------------------------
  const card = document.getElementById('start');
  const cardVisible = () => card && !card.classList.contains('gone');
  on('start', () => { if (!toolRun) say('Drag to look around · WASD to move · click the kettle, knife, bowl, ring or tank to look closer', 6500); });

  // ---- keyboard shortcuts (e.code; ignored with modifiers or while typing) ------------------------------------------------------
  const typing = (e) => e.target && /input|textarea|select/i.test(e.target.tagName) && !['range', 'checkbox', 'button'].includes(e.target.type);
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || e.repeat) return;
    if (cardVisible()) {
      if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); window.__start?.(true); }
      return;
    }
    const c = e.code;
    if (c === 'KeyR') env.set({ rain: env.target.rain > 0.5 ? 0 : 1 });
    else if (c === 'KeyF') env.set({ forge: env.target.forge > 0.5 ? 0 : 1 });
    else if (c === 'BracketLeft') env.set({ dusk: Math.max(0, env.target.dusk - 0.1) });
    else if (c === 'BracketRight') env.set({ dusk: Math.min(1, env.target.dusk + 0.1) });
    else if (c === 'KeyN') env.set({ dusk: env.target.dusk > 0.6 ? 0.25 : 1 });
    else if (c === 'KeyM') toggleSound();
    else if (c === 'KeyP') setPanel(panel.hidden);
    else if (/^Digit[0-9]$/.test(c)) {
      const i = (+c.slice(5) + 9) % 10, v = VIEWS.filter(([k]) => L.views[k])[i];
      if (v) cam()?.goToView(v[0]);
    } else return;
    refresh();
  };
  window.addEventListener('keydown', onKey);

  // ---- HUD extra line (only while core's HUD is shown) ----------------------------------------------------------------------------
  const hud = document.getElementById('hud');
  let hudTick = 0;
  function updateHud() {
    const shown = hud && hud.style.display === 'block';
    hud2.style.display = shown ? 'block' : 'none';
    if (!shown || (hudTick++ % 20)) return;
    hud2.style.top = `${hud.offsetTop + hud.offsetHeight + 4}px`;
    const c = cam(), a = audio()?.state?.() || {};
    const p = ctx.camera.position;
    const active = insp()?.active?.();
    hud2.textContent = `camera ${c?.getMode?.() || '?'}${active ? ' · inspect ' + active : ''}  pos ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}\n` +
      `audio ${a.state || 'off'}${a.muted ? ' muted' : ''}${a.lufs != null ? '  ' + a.lufs.toFixed(1) + ' LUFS (measured)' : ''}  voices ${a.voices ?? 0}`;
  }

  refresh();
  return {
    update() { try { updateHud(); } catch { /* HUD only */ } },
    check() {
      // controls that keep focus after a click would eat the movement keys
      const focusedControl = document.activeElement && root.contains(document.activeElement) ? document.activeElement.tagName : null;
      return {
        invariants: [{ name: 'uiFocusReleased', ok: !focusedControl || document.activeElement === dusk || document.activeElement === vol, value: focusedControl || 0 }],
        info: {
          panelOpen: !panel.hidden, envTarget: { ...env.target }, quality: ctx.quality.tier, soundOn, audioStarted,
          inspectOverlay: inspBar.classList.contains('on'), views: viewBtns.length, inspectButtons: inspBtns.length,
          screenLocked: 'DOM only: panel, inspect bar, hover tag, toast and HUD are HTML over the canvas; no 3D object follows the camera',
        },
      };
    },
    dispose() {
      for (const off of offs) off();
      window.removeEventListener('keydown', onKey);
      clearTimeout(toastTimer);
      for (const n of nodes) n.remove();
    },
  };
}
