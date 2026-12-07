// Lantern Hill: input. One action state for every device (keyboard, gamepad, touch) and for scripted reels
// (scenewright-gameplay loop-input.md §2–3, §6). Actions, not keys: move (stick vector, x = screen right, y = screen
// forward), run (held), hop (press edges, counted so a press between two steps is never lost).
// Reels write the same state through inject(); they never touch positions (systems.md §5).

const DEAD = 0.18;   // radial dead zone for sticks (loop-input.md §3)

export function createInput(ctx) {
  const keys = new Set();
  const st = {
    move: { x: 0, y: 0 },   // combined, magnitude <= 1
    run: false,
    hops: 0,                // pending hop presses (consumed by the game)
    device: 'keyboard',
    stuckResets: 0,
    activity: 0,            // player input seen since the game last took it (idle clock, round 6)
  };
  const scripted = { active: false, move: { x: 0, y: 0 }, run: false };
  const touch = { id: null, ox: 0, oy: 0, x: 0, y: 0, hopId: null };
  let padHopDown = false;

  // ---- keyboard: tracked globally, never swallowed; blur clears held keys -------------------------------
  const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space']);
  // only a real text field keeps the keyboard; buttons, selects and sliders never eat Space or the arrows
  const isTextField = (el) => !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/i.test(el.type || 'text')));
  const onKeyDown = (e) => {
    st.activity++;                              // any key wakes the cat, even one the game does not use
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTextField(e.target)) return;
    if (MOVE_CODES.has(e.code)) {
      e.preventDefault();                       // no page scroll, no button click, no slider step
      st.device = 'keyboard';
      const a = document.activeElement;
      if (a && a !== document.body && a.blur) a.blur();   // a focused control would otherwise take the next key
    }
    if (e.code === 'Space' && !e.repeat) st.hops++;
    if (e.code === 'KeyM' && !e.repeat) ctx.events.emit('audio:toggle', {});   // ui.js keeps its label in step
    keys.add(e.code);
  };
  const onKeyUp = (e) => { keys.delete(e.code); };
  const clearAll = () => { if (keys.size) st.stuckResets++; keys.clear(); touch.id = null; touch.hopId = null; setKnob(0, 0); };
  window.addEventListener('keydown', onKeyDown, { capture: true });
  // any pointer press (canvas, card, touch stick, hop button) and the wheel count as player input for the idle clock;
  // capture phase so a control that stops the event still counts
  const onAny = () => { st.activity++; };
  window.addEventListener('pointerdown', onAny, { capture: true });
  window.addEventListener('wheel', onAny, { capture: true, passive: true });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearAll);
  const onVis = () => { if (document.hidden) clearAll(); };
  document.addEventListener('visibilitychange', onVis);

  // ---- touch: virtual stick bottom-left, hop button bottom-right (coarse pointers or ?touch=1) ------------
  const showTouch = ctx.params.has('touch') ? ctx.params.get('touch') !== '0' : !!window.matchMedia?.('(pointer: coarse)').matches;
  let root = null, base = null, knob = null, hopBtn = null;
  const STICK_R = 52;   // CSS px travel of the knob
  function setKnob(dx, dy) { if (knob) knob.style.transform = `translate(${dx}px, ${dy}px)`; }
  if (showTouch) {
    document.body.classList.add('lh-touch');
    const css = document.createElement('style');
    css.textContent = `
      .lh-touch-root { position: fixed; inset: 0; z-index: 4; pointer-events: none; }
      .lh-stick-zone { position: absolute; left: 0; bottom: 0; width: 50%; height: 55%; pointer-events: auto; touch-action: none; }
      .lh-stick-base { position: absolute; left: calc(28px + env(safe-area-inset-left)); bottom: calc(28px + env(safe-area-inset-bottom));
        width: 128px; height: 128px; border-radius: 50%; border: 2px solid rgba(58, 53, 80, 0.55); background: rgba(246, 240, 226, 0.45); }
      .lh-stick-knob { position: absolute; left: 36px; top: 36px; width: 56px; height: 56px; border-radius: 50%;
        background: rgba(251, 227, 176, 0.92); border: 2px solid #3a3550; }
      .lh-hop { position: absolute; right: calc(28px + env(safe-area-inset-right)); bottom: calc(40px + env(safe-area-inset-bottom));
        width: 84px; height: 84px; border-radius: 50%; border: 2px solid #3a3550; background: rgba(251, 227, 176, 0.9);
        font: 600 16px system-ui, "Segoe UI", "Noto Sans", sans-serif; color: #3a3550; pointer-events: auto; touch-action: none;
        user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
      .lh-hop:active { background: #f6cf5c; }`;
    document.head.appendChild(css);
    root = document.createElement('div'); root.className = 'lh-touch-root';
    const zone = document.createElement('div'); zone.className = 'lh-stick-zone';
    base = document.createElement('div'); base.className = 'lh-stick-base';
    knob = document.createElement('div'); knob.className = 'lh-stick-knob';
    base.appendChild(knob); zone.appendChild(base);
    hopBtn = document.createElement('button'); hopBtn.type = 'button'; hopBtn.className = 'lh-hop'; hopBtn.textContent = 'Hop';
    hopBtn.setAttribute('aria-label', 'Hop');
    root.append(zone, hopBtn);
    document.body.appendChild(root);
    const centre = () => { const r = base.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
    zone.addEventListener('pointerdown', (e) => {
      if (touch.id !== null) return;           // one active pointer for the stick
      touch.id = e.pointerId; zone.setPointerCapture(e.pointerId);
      const c = centre(); touch.ox = c.x; touch.oy = c.y; touch.x = e.clientX; touch.y = e.clientY;
      st.device = 'touch'; e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === touch.id) { touch.x = e.clientX; touch.y = e.clientY; } });
    const endStick = (e) => { if (e.pointerId === touch.id) { touch.id = null; setKnob(0, 0); } };
    zone.addEventListener('pointerup', endStick); zone.addEventListener('pointercancel', endStick);
    hopBtn.addEventListener('pointerdown', (e) => { st.hops++; st.device = 'touch'; e.preventDefault(); });
    for (const el of [zone, hopBtn]) el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function radial(x, y) {
    const m = Math.hypot(x, y);
    if (m < DEAD) return { x: 0, y: 0 };
    const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
    return { x: x * k, y: y * k };
  }

  // Called once per simulation update, before the controller reads st.
  function poll() {
    if (scripted.active) {
      st.move.x = scripted.move.x; st.move.y = scripted.move.y; st.run = scripted.run;
      return st;
    }
    let x = 0, y = 0, run = false;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) run = true;
    if (keys.size) st.activity++;               // a held key is input every frame
    const km = Math.hypot(x, y); if (km > 1) { x /= km; y /= km; }
    // gamepad: standard mapping, left stick, A = hop, RT / B held = run
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads || []) {
      if (!p || !p.connected) continue;
      const s = radial(p.axes[0] || 0, -(p.axes[1] || 0));
      if (s.x || s.y) { x = s.x; y = s.y; st.device = 'gamepad'; }
      // the idle clock: a stick past the dead zone (either stick) or any button counts as input
      if (s.x || s.y || Math.hypot(p.axes[2] || 0, p.axes[3] || 0) >= DEAD || p.buttons.some((b) => b && (b.pressed || b.value > 0.4))) st.activity++;
      const a = !!p.buttons[0]?.pressed;
      if (a && !padHopDown) { st.hops++; st.device = 'gamepad'; }
      padHopDown = a;
      if (p.buttons[7]?.value > 0.4 || p.buttons[1]?.pressed) run = true;
      break;
    }
    if (touch.id !== null) {
      let dx = touch.x - touch.ox, dy = touch.y - touch.oy;
      const m = Math.hypot(dx, dy); if (m > STICK_R) { dx *= STICK_R / m; dy *= STICK_R / m; }
      setKnob(dx, dy);
      const s = radial(dx / STICK_R, -dy / STICK_R);
      x = s.x; y = s.y;
      if (Math.hypot(s.x, s.y) > 0.92) run = true;   // push the stick to the rim to run
    }
    st.move.x = x; st.move.y = y; st.run = run;
    return st;
  }

  return {
    state: st,
    poll,
    consumeHops() { const n = st.hops; st.hops = 0; return n; },
    // player input since the last call (keys, pointer, wheel, gamepad, a reel's non-zero stick or hop)
    takeActivity() { const n = st.activity; st.activity = 0; return n; },
    // scripted input path (reels): same state the devices write
    inject({ move, run, hop } = {}) {
      scripted.active = true;
      if (move) { const m = Math.hypot(move.x, move.y); const k = m > 1 ? 1 / m : 1; scripted.move.x = move.x * k; scripted.move.y = move.y * k; if (m > 1e-3) st.activity++; }
      if (run !== undefined) scripted.run = !!run;
      if (hop) { st.hops++; st.activity++; }   // a reel's stick or hop is input; a reel standing still is not
    },
    release() { scripted.active = false; scripted.move.x = scripted.move.y = 0; scripted.run = false; },
    get scripted() { return scripted.active; },
    touchShown: showTouch,
    info() { return { device: st.device, keysHeld: keys.size, touchShown: showTouch, stuckResets: st.stuckResets, scripted: scripted.active }; },
    dispose() {
      window.removeEventListener('keydown', onKeyDown, { capture: true }); window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAll); document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pointerdown', onAny, { capture: true }); window.removeEventListener('wheel', onAny, { capture: true });
      root?.remove();
    },
  };
}
