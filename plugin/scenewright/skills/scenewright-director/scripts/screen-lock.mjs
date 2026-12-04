// Screen-lock check: finds objects glued to the screen, i.e. parented to (or copied from) the camera, so they keep
// their place on screen while the camera turns. A branch, a cut-out or a sign must stay where it is in the world and
// leave the frame when the view turns away; only things that follow the camera on purpose (sky dome, rain volume,
// HUD) may stay, and they must say so with `userData.followsCamera = true` on themselves or an ancestor.
//
// Usage: tb-run.sh screen-lock.mjs <url> [--deg=15] [--size=960x540] [--query=a=1&b=2]
// Page contract (references/conventions.md): window.__ctx = { scene, camera, THREE }; window.__setCamera({ pos, target })
// to place the camera (otherwise the camera is moved directly); window.__renderAt(t) when the page runs with ?manual=1.
// Prints JSON { median, screenLockedObjects, locked: [...] }. Exit 0 = none, 1 = undeclared screen-locked objects,
// 2 = usage or the page lacks __ctx, 3 = page errors.
import { createRequire } from 'node:module';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const url0 = args.find((a) => !a.startsWith('--'));
if (!url0) { console.error('usage: screen-lock.mjs <url> [--deg=15] [--size=WxH] [--query=...]'); process.exit(2); }
const deg = Number(opt('deg', '15')), [W, H] = opt('size', '960x540').split('x').map(Number), query = opt('query', '');
const base = /^https?:\/\//.test(url0) ? url0 : 'file://' + path.resolve(url0);
const url = base + (query ? (base.includes('?') ? '&' : '?') + query : '');

const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: W, height: H } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(url, { timeout: 120000 });
await p.waitForFunction(() => window.__ctx && window.__ctx.scene && window.__ctx.camera, null, { timeout: 240000 })
  .catch(() => { console.error('page does not expose window.__ctx = { scene, camera, THREE }'); process.exit(2); });
await p.waitForTimeout(1500);

const result = await p.evaluate(async (deg) => {
  const { scene, camera } = window.__ctx, THREE = window.__ctx.THREE || window.THREE;
  const frame = async () => {
    if (window.__renderAt && window.__check) { const t = window.__check().t ?? 0; window.__renderAt(t); window.__renderAt(t); }
    else await new Promise((r) => setTimeout(r, 2000));
  };
  const snap = () => {
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    const m = new Map(), v = new THREE.Vector3();
    scene.traverse((o) => {
      if ((!o.isMesh && !o.isPoints && !o.isLine && !o.isSprite) || !o.geometry) return;
      let vis = true, follows = false;
      for (let q = o; q; q = q.parent) { if (!q.visible) vis = false; if (q.userData && q.userData.followsCamera) follows = true; }
      if (!vis) return;
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      const bs = o.geometry.boundingSphere; if (!bs) return;
      v.copy(bs.center).applyMatrix4(o.matrixWorld);
      const d = v.distanceTo(camera.position), ndc = v.clone().project(camera);
      if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 1.2 || Math.abs(ndc.y) > 1.2) return;
      m.set(o.uuid, { name: o.name || o.type, x: ndc.x, y: ndc.y, d, follows });
    });
    return m;
  };
  await frame();
  const a = snap();
  const ahead = new THREE.Vector3(); camera.getWorldDirection(ahead);
  const target = ahead.multiplyScalar(15).add(camera.position);
  const pos = camera.position.clone().sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), deg * Math.PI / 180).add(target);
  if (window.__setCamera) window.__setCamera({ pos: pos.toArray(), target: target.toArray() });
  else { camera.position.copy(pos); camera.lookAt(target); }
  await frame(); await frame();
  const bsnap = snap(), moves = [], locked = [];
  for (const [k, q] of a) {
    const r = bsnap.get(k); if (!r) continue;
    const dm = Math.hypot(r.x - q.x, r.y - q.y); moves.push(dm);
    if (dm < 0.01 && q.d > 0.5) locked.push({ name: q.name, followsCamera: q.follows, distance: +q.d.toFixed(2), ndc: [+q.x.toFixed(2), +q.y.toFixed(2)] });
  }
  moves.sort((x, y) => x - y);
  const median = moves.length ? moves[Math.floor(moves.length / 2)] : 0;
  const undeclared = locked.filter((l) => !l.followsCamera).length;
  return { median: +median.toFixed(3), cameraMoved: median > 0.05, screenLockedObjects: median > 0.05 ? undeclared : null, locked };
}, deg);
await b.close();
console.log(JSON.stringify({ ...result, pageErrors: errors.length }, null, 1));
if (errors.length) process.exit(3);
if (!result.cameraMoved) { console.error('the scene did not move on screen: camera control failed (check __setCamera)'); process.exit(2); }
process.exit(result.screenLockedObjects ? 1 : 0);
