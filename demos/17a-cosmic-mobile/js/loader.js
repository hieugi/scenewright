// loader.js — the wait while Three.js and the materials load (SCENE-BRIEF.md §5b), in the page's own language: a felt
// crescent being sewn with a running stitch, in the place the mobile will hang. No progress bar: the stitch grows with
// the real load stages and creeps slowly between them, a needle sews at its end, the felt fills in behind it.
// No Three.js here (it is what we are waiting for). Shown only if the wait lasts longer than `showAfterMs`, so a cached
// load never flashes it; never in recordings (`?manual=1`) or over the fallback drawing.

const NOOP = { stage() {}, done() {}, cancel() {}, trace: () => null };

export function startLoader(hero, { showAfterMs = 250 } = {}) {
  const el = hero.querySelector('.sw-mobile-loader');
  if (!el) return NOOP;
  const geo = el.querySelector('.sw-mobile-loader-path'), reveal = el.querySelector('.sw-mobile-loader-reveal');
  const needle = el.querySelector('.sw-mobile-loader-needle'), felt = el.querySelector('.sw-mobile-loader-felt');
  const face = el.querySelector('.sw-mobile-loader-face');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const total = geo.getTotalLength();
  let target = 0.06, creepTo = 0.3, shown = 0, raf = 0, last = performance.now(), visible = false, finished = false;
  const tr = { shownAt: null, doneAt: null, hiddenAt: null, cancelled: false }; // ms since navigation, for the checks

  // counted from navigation start, not from when this module ran, so the page's own load time is included
  const timer = setTimeout(() => {
    visible = true; el.hidden = false; last = performance.now(); tr.shownAt = Math.round(last);
    void el.offsetWidth; el.classList.add('is-on'); // style flushed once, so the fade-in starts now, not frames later
    raf = requestAnimationFrame(tick);
  }, Math.max(0, showAfterMs - performance.now()));

  function paint(now) {
    reveal.style.strokeDashoffset = String(100 - shown * 100);
    felt.style.opacity = String(0.22 + 0.7 * shown);
    face.style.opacity = String(Math.max(0, (shown - 0.82) / 0.18));
    const at = Math.max(0.01, shown) * total, p = geo.getPointAtLength(at), q = geo.getPointAtLength(Math.min(total, at + 0.6));
    const ang = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
    const dip = reduced ? 0 : Math.sin(now / 1000 * 7.5) * 2.2; // the needle going in and out of the felt
    needle.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${ang.toFixed(1)}) translate(0 ${dip.toFixed(2)})`);
  }
  function tick(now) {
    const dt = Math.min(0.5, Math.max(0, (now - last) / 1000)); last = now; // wall time, also on slow frames
    // fast to the stage just reached, then a slow creep towards the next one (never reaching it on its own)
    const behind = shown < target - 0.005; // an approach never quite arrives: within half a percent counts as there
    const goal = behind ? target : Math.max(creepTo, target), rate = behind ? 6 : 0.35;
    shown += (goal - shown) * (1 - Math.exp(-rate * dt));
    paint(now);
    if (!finished || shown < 0.999) raf = requestAnimationFrame(tick);
  }

  return {
    /** A load stage was reached (0-1); `next` is where the following stage will land, for the creep. */
    stage(p, next = Math.min(1, p + 0.3)) { target = Math.max(target, p); creepTo = Math.max(creepTo, p + (next - p) * 0.85); },
    /** The scene is ready: finish the stitch, lift the moon away (the mobile is lowered behind it), then hide. */
    done() {
      clearTimeout(timer); tr.doneAt = Math.round(performance.now());
      if (!visible) { el.hidden = true; tr.hiddenAt = tr.doneAt; return; }
      finished = true; target = 1; creepTo = 1;
      setTimeout(() => {
        el.classList.add('is-done');
        setTimeout(() => { cancelAnimationFrame(raf); el.hidden = true; tr.hiddenAt = Math.round(performance.now()); }, 600);
      }, reduced ? 0 : 220);
    },
    /** No loader at all (recording, fallback). */
    cancel() { clearTimeout(timer); cancelAnimationFrame(raf); el.hidden = true; tr.cancelled = true; },
    trace: () => ({ ...tr }),
  };
}
