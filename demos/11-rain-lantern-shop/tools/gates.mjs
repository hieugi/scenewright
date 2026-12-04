// Hard gates for demo 11 (acceptance checks of SCENE-BRIEF.md §5), written for loop.mjs.
// Usage: node tools/gates.mjs <baseUrl> <outDir>   e.g. node tools/gates.mjs http://127.0.0.1:8000/ /tmp/demo11-gates
// Env as for the scenewright toolkit (TB_PLAYWRIGHT_DIR, TB_CHROME; LD_LIBRARY_PATH via TB_CHROME_LIBS).
// Writes <outDir>/gates.json { hard: {...}, warn, details } and <outDir>/*.png.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodePNG } from '../../../plugin/scenewright/skills/scenewright-director/scripts/lib/png.mjs';
import { probeScreenLock } from './screenlock.mjs';

const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const [base, out] = process.argv.slice(2);
if (!base || !out) { console.error('usage: node gates.mjs <baseUrl> <outDir>'); process.exit(2); }
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });

const details = {};
const inv = [];                          // [{name, ok, value}]
const add = (name, ok, value) => inv.push({ name, ok: !!ok, value });
const warnNotes = [];

async function open(query, { reduced = false, size = [960, 540], dpr = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: dpr,
    reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  const url = base + (base.includes('?') ? '&' : '?') + query;
  await page.goto(url, { timeout: 120000 });
  // wait until the page has rendered at least 2 frames (software rendering is slow)
  await page.waitForFunction(() => window.__check && (window.__check().framesRendered || 0) >= 2, null, { timeout: 240000 })
    .catch(() => errors.push('timeout: fewer than 2 frames rendered in 240 s'));
  return { ctx, page, errors };
}
const check = (page) => page.evaluate(() => { try { return window.__check(); } catch (e) { return { error: String(e) }; } });
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const pick = (c, ...paths) => { for (const p of paths) { const v = get(c, p); if (v !== undefined) return v; } return undefined; };
async function meanLuma(page, file) {
  const buf = await page.screenshot({ path: file, timeout: 240000 });
  const img = decodePNG(buf); let s = 0;
  for (let i = 0; i < img.data.length; i += 3) s += 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
  return s / (img.data.length / 3) / 255;
}

let pageErrors = 0;
try {
  // ---- A: default run (q=low), static numbers, budget, lifecycle -------------------------------------------------
  const A = await open('q=low&skipIntro=1&seed=11&view=quay');
  await A.page.waitForTimeout(8000);
  let c = await check(A.page); details.A = c;
  add('webglContexts=1', pick(c, 'webglContexts', 'main.webglContexts') === 1, pick(c, 'webglContexts', 'main.webglContexts'));
  const roof = pick(c, 'town.roof', 'roof') || {};
  add('roof.normalsDown=0', roof.normalsDown === 0, roof.normalsDown);
  add('roof.cornerLiftRatio>=2.5', roof.cornerLiftRatio >= 2.5, roof.cornerLiftRatio);
  add('roof.hipSpeckles=0', roof.hipSpeckles === 0, roof.hipSpeckles);
  add('sweptRoofs=1', pick(c, 'town.sweptRoofs', 'sweptRoofs') === 1, pick(c, 'town.sweptRoofs', 'sweptRoofs'));
  add('doorEyes>=4', pick(c, 'town.doorEyes', 'doorEyes') >= 4, pick(c, 'town.doorEyes', 'doorEyes'));
  { const wi = pick(c, 'water.waterInsideHulls', 'waterInsideHulls'); add('waterInsideHulls=0', wi === 0, wi); }
  add('reflectionScale=0.5', pick(c, 'water.reflectionScale', 'reflectionScale') === 0.5, pick(c, 'water.reflectionScale', 'reflectionScale'));
  const crt = pick(c, 'screens.crtBufferPixels', 'crtBufferPixels');
  add('crtBufferPixels<=0.4M', crt != null && crt <= 4e5, crt);
  const neon = pick(c, 'screens.neonUploadsPerSec', 'neonUploadsPerSec');
  add('neonUploadsPerSec<=12', neon != null && neon <= 12, neon);
  const rin = pick(c, 'rain.rainInViewFraction', 'rainInViewFraction');
  add('rainInViewFraction>=0.85', rin >= 0.85, rin);
  const calls = pick(c, 'info.render.calls', 'main.info.render.calls'), tris = pick(c, 'info.render.triangles', 'main.info.render.triangles');
  add('drawCalls<=200 (q=low)', calls != null && calls <= 200, calls);
  add('triangles<=600k (q=low)', tris != null && tris <= 6e5, tris);
  add('resolutionMismatch=0 (DPR 1)', pick(c, 'resolutionMismatch', 'main.resolutionMismatch') === 0, pick(c, 'resolutionMismatch', 'main.resolutionMismatch'));
  // added after round 1 (world-logic critic)
  const lh = pick(c, 'town.lanternHeightMax', 'lanternHeightMax');
  add('lanternHeightMax<=0.8', lh != null && lh <= 0.8, lh);
  const lu = pick(c, 'town.lanternsUnattached', 'lanternsUnattached');
  add('lanternsUnattached=0', lu === 0, lu);
  const lc = pick(c, 'town.lanternColdShare', 'lanternColdShare');
  add('lanternColdShare<=0.2', lc != null && lc <= 0.2, lc);
  const bw = pick(c, 'beams.beamsWithoutSource', 'water.beamsWithoutSource', 'beamsWithoutSource');
  add('beamsWithoutSource=0', bw === 0, bw);
  const rr = pick(c, 'water.rippleRingsVisible', 'rippleRingsVisible');
  add('rippleRingsVisible>0', rr > 0, rr);
  const sl = pick(c, 'town.sampanLength', 'sampanLength');
  const slv = Array.isArray(sl) ? sl : (sl == null ? [] : [sl]);
  add('sampanLength 5-8 m', slv.length > 0 && slv.every((v) => v >= 5 && v <= 8), sl);
  const rd = pick(c, 'rain.rainDepthRatio', 'rainDepthRatio');
  add('rainDepthRatio>=2', rd >= 2, rd);
  // added after round 2 (world-logic critic)
  const sy = pick(c, 'town.sampanYawMaxDeg', 'sampanYawMaxDeg');
  add('sampanYawMaxDeg<=15', sy != null && sy <= 15, sy);
  const bo = pick(c, 'town.boatQuayOverlaps', 'boatQuayOverlaps');
  add('boatQuayOverlaps=0', bo === 0, bo);
  const df = pick(c, 'town.distinctFacadeShare', 'distinctFacadeShare');
  add('distinctFacadeShare>=0.5', df >= 0.5, df);
  const rg = pick(c, 'water.reflectionGainMax', 'reflectionGainMax');
  add('reflectionGainMax<=1', rg != null && rg <= 1, rg);
  const ij = pick(c, 'town.identicalJarsPerShelf', 'identicalJarsPerShelf');
  add('identicalJarsPerShelf<=20', ij != null && ij <= 20, ij);
  // added after round 3 (world-logic critic)
  for (const [n, k, test] of [['facadeQuadsOutside=0', 'facadeQuadsOutside', (v) => v === 0], ['boatsWithoutRope=0', 'boatsWithoutRope', (v) => v === 0],
    ['lanternPairsIntersecting=0', 'lanternPairsIntersecting', (v) => v === 0], ['gateRidgeRatio<=1.5', 'gateRidgeRatio', (v) => v != null && v <= 1.5]]) {
    const v = pick(c, `town.${k}`, k); add(n, test(v), v);
  }
  // added after round 4 (world-logic critic)
  { const v1 = pick(c, 'town.lightsWithoutFixture', 'lightsWithoutFixture', 'light.lightsWithoutFixture'); add('lightsWithoutFixture=0', v1 === 0, v1);
    const v2 = pick(c, 'town.interiorHeightMismatch', 'interiorHeightMismatch'); add('interiorHeightMismatch<=0.3', v2 != null && v2 <= 0.3, v2);
    const v3 = pick(c, 'town.shutteredUpperHouses', 'shutteredUpperHouses'); add('shutteredUpperHouses>=3', v3 >= 3, v3); }
  // added after round 6 (the user)
  { const sd = pick(c, 'town.selfLitDecals', 'selfLitDecals'); add('selfLitDecals=0', sd === 0, sd);
    const bc = pick(c, 'beams.beamsCrossingFacade', 'beamsCrossingFacade'); add('beamsCrossingFacade=0', bc === 0, bc);
    const md = pick(c, 'minOrbitDistance', 'main.minOrbitDistance', 'camera.minOrbitDistance'); add('minOrbitDistance<=3.5', md != null && md <= 3.5, md); }
  const mi = pick(c, 'lightning.meanInterval', 'meanInterval');
  add('lightning meanInterval 10–25 s', mi >= 10 && mi <= 25, mi);

  // pause: hidden -> frames stop; visible -> resume; never blank
  const hasLife = await A.page.evaluate(() => !!window.__lifecycle);
  if (hasLife) {
    await A.page.evaluate(() => window.__lifecycle.setHidden(true));
    await A.page.waitForTimeout(1500);
    const f0 = (await check(A.page)).framesRendered; await A.page.waitForTimeout(2500); const f1 = (await check(A.page)).framesRendered;
    add('pause: frames constant while hidden', f0 === f1, `${f0}->${f1}`);
    const lumHidden = await meanLuma(A.page, path.join(out, 'paused.png'));
    add('pause: still frame, not blank', lumHidden > 0.02, +lumHidden.toFixed(3));
    await A.page.evaluate(() => window.__lifecycle.setHidden(false));
    await A.page.waitForFunction((n) => window.__check().framesRendered > n, f1, { timeout: 60000 }).then(() => add('pause: resumes', true, 'ok'))
      .catch(() => add('pause: resumes', false, 'no new frame in 60 s'));
    // context loss and restore
    const before = await meanLuma(A.page, path.join(out, 'before-loss.png'));
    await A.page.evaluate(() => window.__lifecycle.loseContext());
    await A.page.waitForTimeout(1500);
    await A.page.evaluate(() => window.__lifecycle.restoreContext());
    const r0 = (await check(A.page)).framesRendered;
    await A.page.waitForFunction((n) => window.__check().framesRendered > n + 1, r0, { timeout: 120000 }).catch(() => {});
    const after = await meanLuma(A.page, path.join(out, 'after-restore.png'));
    const c2 = await check(A.page);
    add('contextRestores=1', pick(c2, 'contextRestores', 'main.contextRestores') === 1, pick(c2, 'contextRestores', 'main.contextRestores'));
    add('restore: luminance within 10 %', before > 0 && Math.abs(after - before) / before <= 0.10, `${before.toFixed(3)}->${after.toFixed(3)}`);
  } else add('__lifecycle hooks present', false, 'missing');
  await A.page.screenshot({ path: path.join(out, 'quay-low.png'), timeout: 240000 });
  pageErrors += A.errors.length; details.errorsA = A.errors.slice(0, 20); await A.ctx.close();

  // ---- B: DPR 2 resolution uniforms --------------------------------------------------------------------------------
  const B = await open('q=low&skipIntro=1&seed=11', { dpr: 2, size: [640, 360] });
  c = await check(B.page);
  add('resolutionMismatch=0 (DPR 2)', pick(c, 'resolutionMismatch', 'main.resolutionMismatch') === 0, pick(c, 'resolutionMismatch', 'main.resolutionMismatch'));
  pageErrors += B.errors.length; details.errorsB = B.errors.slice(0, 10); await B.ctx.close();

  // ---- C: reduced motion -------------------------------------------------------------------------------------------
  const C = await open('q=low&seed=11', { reduced: true });
  await C.page.waitForTimeout(3000);
  c = await check(C.page); details.C = c;
  add('reduced: lightningStrobe=false', pick(c, 'lightning.lightningStrobe', 'lightningStrobe') === false, pick(c, 'lightning.lightningStrobe', 'lightningStrobe'));
  add("reduced: reveal='instant'", pick(c, 'intro.reveal', 'reveal') === 'instant', pick(c, 'intro.reveal', 'reveal'));
  const rss = pick(c, 'rain.rainSpeedScale', 'rainSpeedScale');
  add('reduced: rainSpeedScale<=0.3', rss != null && rss <= 0.3, rss);
  pageErrors += C.errors.length; details.errorsC = C.errors.slice(0, 10); await C.ctx.close();

  // ---- D: intro overlay (title on a path) --------------------------------------------------------------------------
  const D = await open('q=low&seed=11');
  await D.page.waitForTimeout(4000);
  c = await check(D.page);
  const gb = pick(c, 'intro.textGlyphAngleBuckets', 'textGlyphAngleBuckets');
  add('textGlyphAngleBuckets<=64', gb != null && gb <= 64, gb);
  await D.page.screenshot({ path: path.join(out, 'intro.png'), timeout: 240000 });
  pageErrors += D.errors.length; details.errorsD = D.errors.slice(0, 10); await D.ctx.close();

  // ---- E: dt independence at 60 vs 120 Hz ----------------------------------------------------------------------------
  const sims = {};
  for (const hz of [60, 120]) {
    const E = await open(`q=low&skipIntro=1&seed=11&hz=${hz}&manual=1&lightning=0`);
    const has = await E.page.evaluate(() => typeof window.__step === 'function');
    sims[hz] = has ? await E.page.evaluate(() => window.__step(2)) : null;
    pageErrors += E.errors.length; details[`errors_hz${hz}`] = E.errors.slice(0, 10); await E.ctx.close();
  }
  for (const key of [['rain.rainDropAdvance', 'rainDropAdvance'], ['cloth.clothPhase', 'clothPhase'], ['cloth.swayPhase', 'swayPhase', 'town.swayPhase']]) {
    const a = sims[60] && pick(sims[60], ...key), b = sims[120] && pick(sims[120], ...key);
    const ok = a != null && b != null && Math.abs(a - b) <= 0.02 * Math.max(Math.abs(a), Math.abs(b), 1e-6);
    add(`dt-independent ${key[1]} (60 vs 120 Hz)`, ok, `${a}|${b}`);
  }

  // ---- G: nothing glued to the screen (added after round 5, user: the corner leaves followed the camera) ------------
  { const Gp = await open('q=low&skipIntro=1&seed=11&gov=0&manual=1');
    const sl = await probeScreenLock(Gp.page); details.screenLock = sl;
    add('screenLockedObjects=0 (camera turned 15°)', sl.screenLockedObjects === 0, sl.screenLockedObjects);
    pageErrors += Gp.errors.length; await Gp.ctx.close(); }

  // ---- H: far-bank view shows the café sign (added after round 6, the user) -----------------------------------------
  { const Hp = await open('q=low&skipIntro=1&seed=11&gov=0&view=far'); await Hp.page.waitForTimeout(6000);
    const ch = await check(Hp.page); const fv = pick(ch, 'farBankSignInView', 'main.farBankSignInView', 'camera.farBankSignInView');
    add('farBankSignInView (view=far)', fv === true, fv);
    await Hp.page.screenshot({ path: path.join(out, 'far-low.png'), timeout: 240000 });
    pageErrors += Hp.errors.length; details.errors_far = Hp.errors.slice(0, 10); await Hp.ctx.close(); }

  // ---- F: window view and rain off (for the measured gates) ------------------------------------------------------------
  for (const [name, q] of [['window-low', 'q=low&skipIntro=1&seed=11&view=window'], ['quay-dry-low', 'q=low&skipIntro=1&seed=11&rain=0']]) {
    const F = await open(q); await F.page.waitForTimeout(6000);
    await F.page.screenshot({ path: path.join(out, `${name}.png`), timeout: 240000 });
    pageErrors += F.errors.length; details[`errors_${name}`] = F.errors.slice(0, 10); await F.ctx.close();
  }
  // wet ground: mean luminance of the lower-middle band (quay and pavement) with rain vs without
  try {
    const { readFileSync } = await import('node:fs');
    const band = (f) => { const im = decodePNG(readFileSync(path.join(out, f))); let s2 = 0, n = 0;
      for (let y = Math.floor(im.height * 0.55); y < Math.floor(im.height * 0.75); y++) for (let x = Math.floor(im.width * 0.25); x < Math.floor(im.width * 0.85); x++) {
        const i = (y * im.width + x) * 3; s2 += 0.2126 * im.data[i] + 0.7152 * im.data[i + 1] + 0.0722 * im.data[i + 2]; n++; }
      return s2 / n / 255; };
    const wet = band('quay-low.png'), dry = band('quay-dry-low.png');
    const delta = Math.abs(wet - dry) / Math.max(dry, 1e-3);
    add('wetGroundDelta>=0.05 (lower band, rain vs dry)', delta >= 0.05, +delta.toFixed(3));
  } catch (e) { add('wetGroundDelta>=0.05 (lower band, rain vs dry)', false, String(e)); }
} finally { await browser.close(); }

const gates = { hard: { pageErrors, invariants: inv }, warn: warnNotes.length, details };
writeFileSync(path.join(out, 'gates.json'), JSON.stringify(gates, null, 2));
const failing = inv.filter((i) => !i.ok);
console.log(`pageErrors=${pageErrors}; invariants ${inv.length - failing.length}/${inv.length} pass`);
for (const f of failing) console.log(`  FAIL ${f.name}: ${JSON.stringify(f.value)}`);
