// Wait until a page is ready to be captured (references/conventions.md §3). A page that defines __renderAt at the top of
// its module and builds the scene after an await (a dynamic import, a model) has a window in which __renderAt exists but
// draws nothing, or draws into a scene that is reset a moment later: a tool that accepts "__renderAt exists" there
// captures the first frame for every request, so two variants compare as identical (found on a landing-page hero: every prop read
// "changes nothing"). So: `__ready === true` is the signal; `false` means wait; a page that never sets it is accepted
// 3 s after its load event, with a warning.

/** The decision, pure (tested): 'ready', 'no-ready' (page sets no __ready, accepted after the grace) or null (wait). */
export function readyVerdict({ ready, hasRenderAt, loaded, sinceLoadMs, graceMs = 3000 }) {
  if (ready === true) return 'ready';
  if (ready !== undefined || !hasRenderAt || !loaded) return null;
  return sinceLoadMs > graceMs ? 'no-ready' : null;
}

const PROBE = `(${readyVerdict})({ ready: window.__ready, hasRenderAt: typeof window.__renderAt === 'function',
  loaded: document.readyState === 'complete',
  sinceLoadMs: performance.now() - ((performance.getEntriesByType('navigation')[0] || {}).loadEventEnd || 0) })`;

/** Resolves 'ready' or 'no-ready'; rejects on timeout like page.waitForFunction. */
export async function waitReady(page, { timeout = 240000 } = {}) {
  const verdict = await (await page.waitForFunction(PROBE, null, { timeout, polling: 100 })).jsonValue();
  if (verdict === 'no-ready') console.warn('page sets no window.__ready: captured 3 s after load (references/conventions.md §3)');
  return verdict;
}
