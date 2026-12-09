// Deterministic time for the DOM part of a page: every CSS animation and transition (document.getAnimations()) is
// paused and set to the same scene time as the canvas (`__renderAt(t)`), so a headline that fades in over a WebGL
// background is captured at the same t as the background, on any machine and in any order.
//
// Why not a fake clock: Playwright's clock (and any patched Date/performance.now) drives JavaScript timers only; CSS
// animations run on the document timeline, which it does not move, so text and buttons keep animating in wall time.
// Why the warm-up: right after load the first screenshot can show a stale compositor frame of an animation that is still
// running, although its computed style is already paused; seeking away and back and dropping one screenshot clears it.
//
// Scene time t maps to CSS time (t − offset) seconds; a page whose CSS animations start later than its scene clock
// passes the difference as `offset`. The browser applies delay, iterations, direction, fill and easing itself.
// Pattern from video-to-css (Gökay Aydoğan, MIT, https://github.com/gokayfem/video-to-css), `scripts/lib/capture.mjs`;
// written anew for scenewright pages.

/** Runs in the page (pass to page.evaluate). Returns an inventory of what was set. */
export const SEEK_CSS = async ({ ms }) => {
  const anims = document.getAnimations();
  for (const a of anims) a.pause();
  for (const a of anims) a.currentTime = Math.max(0, ms);
  await Promise.all(anims.map((a) => a.ready.catch(() => null)));
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return anims.map((a) => {
    const el = a.effect?.target, ct = a.effect?.getComputedTiming?.() ?? {};
    return { name: a.animationName ?? a.transitionProperty ?? a.id ?? '', target: el ? el.tagName.toLowerCase() + (el.id ? `#${el.id}` : '') : null,
      currentTime: a.currentTime, progress: ct.progress ?? null };
  });
};

/** Seek the page's CSS to scene time t (seconds). */
export async function seekCss(page, t, offset = 0) {
  return page.evaluate(SEEK_CSS, { ms: (t - offset) * 1000 });
}

/** Seek away and back, dropping one screenshot, before the first frame that counts. */
export async function warmCss(page, t, offset = 0) {
  await seekCss(page, t + 0.123, offset); await page.screenshot({ animations: 'allow' });
  await seekCss(page, t, offset); await page.screenshot({ animations: 'allow' });
}

/** Times from `from` to `to` (inclusive) every `step` seconds, rounded to µs: dense runs across a state change. */
export function denseTimes(from, to, step = 1 / 120) {
  if (!(step > 0) || !(to >= from)) throw new RangeError('denseTimes: step > 0 and to >= from');
  const out = [];
  for (let i = 0; ; i++) { const t = from + i * step; if (t > to + 1e-9) break; out.push(+t.toFixed(6)); }
  return out;
}
