// Lantern Hill: the game card and the celebration banner, as a cut paper piece from an old Soviet cartoon (round 5):
// cream paper, a thin wobbly brown edge (an SVG displacement filter on the paper layer only, so text stays crisp),
// brown hand-lettered system font (no web fonts). Collapsed by default to a small tab with the counts; a tap or click
// on the tab opens the card (time of day: Auto or a dusk..night slider; sound, also the M key; quality; new game).
// Bottom-right, top-right when touch controls take the bottom corners. Every control blurs after use so Space and the
// arrows always reach the cat. Only its own boxes take pointer events; the canvas stays free.

export function create(ctx) {
  const { events, state, layout, params } = ctx;
  const INK = '#5a3a22', CREAM = '#f1e2bf', PAPER2 = '#e9d3a2', OCHRE = '#ddb062', OCHRE_HI = '#e9c27a', LINE = '#6b4a2b';
  // hand-lettered faces that ship with the systems (Windows, macOS/iOS, many Linux), then the generic cursive
  const FONT = '"Segoe Print", "Bradley Hand", "Chalkboard SE", "Noteworthy", "Comic Sans MS", "Comic Neue", cursive, sans-serif';
  // the wobble filter: low-frequency noise displaces the paper layer's edge by ~1.5 px
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  svg.innerHTML = '<filter id="lh-wobble" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="11"/><feDisplacementMap in="SourceGraphic" scale="3.2" xChannelSelector="R" yChannelSelector="G"/></filter>';
  document.body.appendChild(svg);
  const css = document.createElement('style');
  css.textContent = `
    .lh-panel, .lh-panel * { box-sizing: border-box; }
    .lh-panel { position: fixed; right: calc(12px + env(safe-area-inset-right)); bottom: calc(12px + env(safe-area-inset-bottom)); z-index: 6;
      width: min(218px, calc(100vw - 24px)); padding: 6px 10px 9px; color: ${INK}; font: 13px/1.25 ${FONT};
      isolation: isolate; transform: rotate(-0.8deg); }
    /* the paper itself: cream with a few crayon specks, thin brown edge, cut slightly unevenly, wobbled by the filter */
    .lh-panel::before { content: ''; position: absolute; inset: 0; z-index: -1; pointer-events: none;
      background: radial-gradient(circle at 23% 31%, rgba(107,74,43,0.09) 0 1px, transparent 1.5px) 0 0 / 11px 13px,
                  radial-gradient(circle at 70% 64%, rgba(160,110,60,0.08) 0 1px, transparent 1.6px) 0 0 / 17px 9px, ${CREAM};
      border: 1.6px solid ${LINE}; border-radius: 9px 14px 8px 15px / 14px 8px 15px 9px; filter: url(#lh-wobble); }
    body.lh-touch .lh-panel { bottom: auto; top: calc(12px + env(safe-area-inset-top)); }
    .lh-panel button, .lh-panel select { font: inherit; font-size: 12.5px; color: ${INK}; background: ${OCHRE}; border: 1.4px solid ${LINE};
      border-radius: 8px 11px 7px 10px / 10px 7px 11px 8px; padding: 2px 8px; min-height: 30px; cursor: pointer; min-width: 0; box-shadow: none; }
    .lh-panel button:hover, .lh-panel select:hover { background: ${OCHRE_HI}; }
    .lh-panel button:active { transform: translate(0.5px, 1px); }
    .lh-panel select { background: ${PAPER2}; max-width: 100%; }
    .lh-panel button:focus-visible, .lh-panel select:focus-visible, .lh-panel input:focus-visible { outline: 2px dashed #a5462c; outline-offset: 2px; }
    /* the tab: one button with the counts; it opens and closes the card */
    .lh-panel .lh-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-width: 0;
      background: transparent; border: 0; padding: 2px 0; min-height: 28px; text-align: left; font-size: 13px; }
    .lh-panel .lh-head:hover { background: transparent; text-decoration: underline wavy rgba(107,74,43,0.45); text-underline-offset: 3px; }
    .lh-counts { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: 10px; row-gap: 0; min-width: 0; font-weight: 700; }
    .lh-dots { display: block; letter-spacing: 1px; font-size: 10px; font-weight: 400; color: #a5462c; white-space: nowrap; }
    .lh-chev { flex: 0 0 auto; font-weight: 700; font-size: 15px; line-height: 1; }
    .lh-body { margin-top: 5px; padding-top: 6px; border-top: 1.2px dashed rgba(107,74,43,0.5); display: grid; gap: 6px; min-width: 0; }
    .lh-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 6px; min-width: 0; }
    .lh-row > * { min-width: 0; }
    .lh-time { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 1px 6px; min-width: 0; }
    .lh-time input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; min-width: 0; margin: 0; height: 26px; background: transparent; cursor: pointer; }
    .lh-time input[type=range]::-webkit-slider-runnable-track { height: 3px; background: ${LINE}; border-radius: 2px; }
    .lh-time input[type=range]::-moz-range-track { height: 3px; background: ${LINE}; border-radius: 2px; }
    .lh-time input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 15px; height: 15px; margin-top: -6px; border-radius: 50% 45% 52% 48%; background: ${OCHRE}; border: 1.4px solid ${LINE}; }
    .lh-time input[type=range]::-moz-range-thumb { width: 13px; height: 13px; border-radius: 50%; background: ${OCHRE}; border: 1.4px solid ${LINE}; }
    .lh-ends { grid-column: 2; display: flex; justify-content: space-between; font-size: 10.5px; opacity: 0.8; margin-top: -5px; }
    .lh-grow { flex: 1 1 auto; }
    .lh-hint { font-size: 10.5px; opacity: 0.75; }
    .lh-panel.collapsed { width: auto; max-width: calc(100vw - 24px); padding: 3px 10px 3px 10px; }
    .lh-panel.collapsed .lh-body, .lh-panel.collapsed .lh-dots { display: none; }
    @media (max-width: 520px), (pointer: coarse) { .lh-hint { display: none; } }   /* keyboard help only where there is room */
    @media (pointer: coarse) { .lh-panel button, .lh-panel select { min-height: 40px; } .lh-panel .lh-head { min-height: 36px; } }
    .lh-banner { position: fixed; left: 50%; top: 13%; transform: translate(-50%, -8px) rotate(-1deg); z-index: 7; pointer-events: none; opacity: 0;
      transition: opacity 0.7s ease, transform 0.7s ease; padding: 10px 20px; max-width: calc(100vw - 32px); text-align: center; isolation: isolate;
      color: ${INK}; font: 700 clamp(17px, 3.2vw, 24px)/1.3 ${FONT}; }
    .lh-banner::before { content: ''; position: absolute; inset: 0; z-index: -1; background: ${CREAM}; border: 1.6px solid ${LINE};
      border-radius: 12px 17px 11px 16px / 16px 11px 17px 12px; filter: url(#lh-wobble); }
    .lh-banner.show { opacity: 1; transform: translate(-50%, 0) rotate(-1deg); }`;
  document.head.appendChild(css);

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (text, title) => { const b = el('button', null, text); b.type = 'button'; if (title) b.title = title; return b; };
  const panel = el('div', 'lh-panel');
  panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', 'Game panel');

  // head = the tab: counts + a chevron, one button that opens / closes the card
  const head = btn(null); head.className = 'lh-head';
  const counts = el('span', 'lh-counts');
  const lanternLine = el('span'), litNum = el('span'), fishLine = el('span'), dots = el('span', 'lh-dots');
  dots.setAttribute('aria-hidden', 'true');
  lanternLine.append(el('span', 'lh-word', 'Lanterns '), litNum, dots);
  counts.append(lanternLine, fishLine);
  const chev = el('span', 'lh-chev'); chev.setAttribute('aria-hidden', 'true');
  head.append(counts, chev);
  const toggle = head;

  // body: time, sound + quality, new game
  const body = el('div', 'lh-body');
  body.id = 'lh-body'; head.setAttribute('aria-controls', 'lh-body');
  const time = el('div', 'lh-time');
  const slider = el('input'); slider.type = 'range'; slider.min = '0'; slider.max = '1'; slider.step = '0.01'; slider.value = '0';
  slider.setAttribute('aria-label', 'Time of day: dusk to night');
  const autoBtn = btn('Auto', 'Dusk turns into night by itself');
  const ends = el('div', 'lh-ends'); ends.append(el('span', null, 'dusk'), el('span', null, 'night'));
  time.append(el('span', null, 'Time'), slider, autoBtn, ends);
  const row2 = el('div', 'lh-row');
  const soundBtn = btn('Sound on', 'Sound on/off (M)'); soundBtn.classList.add('lh-grow');
  const qSel = el('select'); qSel.setAttribute('aria-label', 'Quality'); qSel.classList.add('lh-grow');
  for (const q of ['low', 'med', 'high']) { const o = el('option', null, `Quality ${q}`); o.value = q; qSel.appendChild(o); }
  qSel.value = ctx.quality?.tier || 'low';
  row2.append(soundBtn, qSel);
  const row3 = el('div', 'lh-row');
  const newBtn = btn('New game'); newBtn.classList.add('lh-grow');
  row3.append(newBtn);
  const hint = el('div', 'lh-hint', 'WASD / arrows walk · Shift run · Space hop · M sound');
  body.append(time, row2, row3, hint);
  panel.append(head, body);
  document.body.appendChild(panel);

  const banner = el('div', 'lh-banner', 'The whole village is glowing!');
  banner.setAttribute('role', 'status');
  document.body.appendChild(banner);

  // controls never keep the focus: Space and the arrows must always reach the cat
  const done = (e) => { const t = e.currentTarget; setTimeout(() => t.blur(), 0); };
  for (const c of [toggle, autoBtn, soundBtn, newBtn]) c.addEventListener('click', done);
  qSel.addEventListener('change', done);
  slider.addEventListener('change', done);
  slider.addEventListener('pointerup', done);

  // collapsed by default everywhere (round 5: the open card covered too much of the frame); ?panel=open opens it
  let collapsed = params.get('panel') !== 'open';
  // tell the camera where the card is so it can compose around it (camera.js)
  ctx.ui = { panel: { open: false, visible: true, corner: 'br' } };
  const publish = () => { const P = ctx.ui.panel; P.open = !collapsed; P.visible = panel.style.display !== 'none'; P.corner = document.body.classList.contains('lh-touch') ? 'tr' : 'br'; };
  const setCollapsed = (c) => { collapsed = c; panel.classList.toggle('collapsed', c); chev.textContent = c ? '+' : '–'; toggle.setAttribute('aria-label', c ? 'Show the game card' : 'Hide the game card'); toggle.setAttribute('aria-expanded', String(!c)); publish(); };
  setCollapsed(collapsed);
  toggle.addEventListener('click', () => setCollapsed(!collapsed));
  if (params.get('panel') === 'hide') panel.style.display = 'none';
  publish();

  const lights = () => ctx.lights || ctx.modules.lights || null;
  let auto = true;
  const setAutoUI = (a) => { auto = a; autoBtn.style.background = a ? OCHRE_HI : '#ead39a'; autoBtn.setAttribute('aria-pressed', String(a)); };
  setAutoUI(true);
  autoBtn.addEventListener('click', () => { setAutoUI(true); try { lights()?.setAuto?.(true); } catch (e) { ctx.logError('ui setAuto', e); } });
  slider.addEventListener('input', () => { setAutoUI(false); try { const L = lights(); L?.setAuto?.(false); L?.setNight?.(+slider.value); } catch (e) { ctx.logError('ui setNight', e); } });

  // sound: the button and the M key (input.js emits audio:toggle without `on`) share one state
  let soundOn = true;
  const showSound = () => { soundBtn.textContent = soundOn ? 'Sound on' : 'Sound off'; soundBtn.setAttribute('aria-pressed', String(soundOn)); };
  showSound();
  soundBtn.addEventListener('click', () => events.emit('audio:toggle', { on: !soundOn }));
  const offSound = events.on('audio:toggle', (e) => { soundOn = e && typeof e.on === 'boolean' ? e.on : !soundOn; showSound(); });
  qSel.addEventListener('change', () => { const p = new URLSearchParams(location.search); p.set('q', qSel.value); location.search = p.toString(); });
  newBtn.addEventListener('click', () => {
    if (ctx.modules.game?.newGame) ctx.modules.game.newGame();
    else { const p = new URLSearchParams(location.search); p.set('newgame', '1'); location.search = p.toString(); }
  });

  // ---- counts and banner --------------------------------------------------------------------------------------
  const nL = layout.lanterns.length, nF = layout.fish.length;
  let lastKey = '';
  function refresh() {
    const key = `${state.lit.size}/${state.fish.size}`;
    if (key === lastKey) return; lastKey = key;
    dots.textContent = '●'.repeat(state.lit.size) + '○'.repeat(Math.max(0, nL - state.lit.size));
    litNum.textContent = `${state.lit.size}/${nL}`;
    lanternLine.setAttribute('aria-label', `${state.lit.size} of ${nL} lanterns lit`);
    fishLine.textContent = `Fish ${state.fish.size}/${nF}`;
    head.title = `${state.lit.size} of ${nL} lanterns lit, ${state.fish.size} of ${nF} fish`;
  }
  refresh();
  let bannerT = 0, tick = 0;
  const offs = [
    offSound,
    events.on('all:lit', (e) => { if (e && e.restored) return; banner.classList.add('show'); bannerT = 5; refresh(); }),
    events.on('lantern:lit', refresh), events.on('fish:picked', refresh),
  ];

  function update(dt) {
    refresh();
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) banner.classList.remove('show'); }
    if (auto && ctx.time && (++tick % 10) === 0) slider.value = ctx.time.night.toFixed(2);   // follow the clock on Auto
  }
  function check() {
    // the card must fit inside the viewport and stay small (≤ 18 % of the frame)
    const r = panel.getBoundingClientRect();
    const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
    let overflow = 0;
    for (const c of panel.querySelectorAll('button, select, input, .lh-ends')) {
      const b = c.getBoundingClientRect();
      if (b.width && (b.right > r.right + 0.5 || b.left < r.left - 0.5 || b.bottom > r.bottom + 0.5)) overflow++;
    }
    const share = (r.width * r.height) / Math.max(1, innerWidth * innerHeight);
    return {
      invariants: [
        { name: 'panelControlsInside', ok: overflow === 0 && inside, value: overflow },
        { name: 'panelAreaShare', ok: share <= 0.18, value: +share.toFixed(3) },
        // collapsed, the card is a small tab (round 5: the open card covered a fifth of the frame)
        { name: 'panelTabShare', ok: !collapsed || share <= 0.03, value: collapsed ? +share.toFixed(4) : null },
      ],
      info: { collapsed, auto, soundOn, banner: banner.classList.contains('show'), panel: { w: Math.round(r.width), h: Math.round(r.height) } },
    };
  }
  function dispose() { for (const o of offs) o(); panel.remove(); banner.remove(); css.remove(); svg.remove(); }
  return { update, check, dispose };
}
