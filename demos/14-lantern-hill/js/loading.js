// Loading bar on the start card. The scene takes seconds to build (texture bakes, geometry, shader compiles), and a
// start button that works before that shows an empty or half-built scene, so the buttons stay disabled until the page
// is ready and a bar shows how far the build has come. The card's HTML already holds the bar and disabled buttons,
// so something shows while the module scripts themselves download.
//
//   const load = createLoading(document.getElementById('load'), [button, ...]);
//   await load.step(0.4, 'Building the scene');   // set the bar, then let the browser paint before the next long step
//   load.done();                                   // full bar, buttons enabled
//   load.fail(message);                            // the build failed: say so on the card
export function createLoading(root, buttons = []) {
  const bar = root ? root.querySelector('.bar i') : null;
  const txt = root ? root.querySelector('.txt') : null;
  let shown = -1;
  for (const b of buttons) if (b) b.disabled = true;
  const set = (frac, label) => {
    const p = Math.max(0, Math.min(100, Math.round(frac * 100)));
    if (p < shown) return;                      // never move backwards
    shown = p;
    if (bar) bar.style.width = `${p}%`;
    if (root) root.setAttribute('aria-valuenow', String(p));
    if (txt && label) txt.textContent = `${label}… ${p} %`;
  };
  // Long synchronous steps block painting: wait for one frame so the new value is on screen. A hidden tab paints
  // nothing and throttles timers, so it does not wait at all.
  const paint = () => (document.hidden ? Promise.resolve() : new Promise((resolve) => {
    let done = false;
    const go = () => { if (!done) { done = true; resolve(); } };
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 100);
  }));
  return {
    async step(frac, label) { set(frac, label); await paint(); },
    done() {
      set(1);
      if (txt) txt.textContent = 'Ready';
      if (root) root.classList.add('done');
      for (const b of buttons) if (b) b.disabled = false;
    },
    fail(message) {
      if (txt) txt.textContent = `Could not load the scene${message ? `: ${message}` : ''}. Reload to try again.`;
      if (root) root.classList.add('failed');
    },
  };
}
