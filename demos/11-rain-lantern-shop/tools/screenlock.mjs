// Screen-lock check: with the camera turned 15°, flags every object that keeps its place on screen while the rest of the
// frame moves (objects that follow the camera on purpose set userData.followsCamera). Standalone (prints JSON) or
// called by gates.mjs through probeScreenLock(page). The general tool is scenewright-director scripts/screen-lock.mjs.
export async function probeScreenLock(page) {
  return page.evaluate(async () => {
    const { scene, camera, THREE } = window.__ctx;
    const snap = () => {
      scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      const m = new Map(), v = new THREE.Vector3();
      scene.traverse((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine) return;
        let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; }
        if (!vis || !o.geometry) return;
        let follows = false; for (let p = o; p; p = p.parent) if (p.userData && p.userData.followsCamera) { follows = true; break; }
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const bs = o.geometry.boundingSphere; if (!bs) return;
        v.copy(bs.center).applyMatrix4(o.matrixWorld);
        const d = v.distanceTo(camera.position);
        const ndc = v.clone().project(camera);
        if (ndc.z > 1 || ndc.z < -1 || Math.abs(ndc.x) > 1.2 || Math.abs(ndc.y) > 1.2) return;
        m.set(o.uuid, { name: o.name || o.type, x: ndc.x, y: ndc.y, d, follows });
      });
      return m;
    };
    const render = async () => { if (window.__renderAt) window.__renderAt(window.__check().t ?? 0); else await new Promise((r) => setTimeout(r, 1500)); };
    const a = snap();
    const target = new THREE.Vector3(); camera.getWorldDirection(target); target.multiplyScalar(15).add(camera.position);
    const off = camera.position.clone().sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), 15 * Math.PI / 180);
    window.__setCamera({ pos: target.clone().add(off).toArray(), target: target.toArray() });
    await render(); await render();
    const b = snap();
    const moves = [], locked = [];
    for (const [k, p] of a) { const q = b.get(k); if (!q) continue; const dm = Math.hypot(q.x - p.x, q.y - p.y); moves.push(dm);
      if (dm < 0.01 && p.d > 0.5) locked.push({ name: p.name, follows: p.follows, d: +p.d.toFixed(2), ndc: [+p.x.toFixed(2), +p.y.toFixed(2)] }); }
    moves.sort((x, y) => x - y);
    const median = moves.length ? moves[Math.floor(moves.length / 2)] : 0;
    const undeclared = locked.filter((l) => !l.follows);
    return { median: +median.toFixed(3), screenLockedObjects: median > 0.05 ? undeclared.length : -1, locked };
  });
}
if (process.argv[1] && process.argv[1].endsWith('screenlock.mjs')) {
  const { createRequire } = await import('node:module');
  const require = createRequire(process.env.TB_PLAYWRIGHT_DIR);
  const { chromium } = require('playwright-core');
  const b = await chromium.launch({ executablePath: process.env.TB_CHROME, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  await p.goto(process.argv[2]);
  await p.waitForFunction(() => window.__check && window.__check().framesRendered >= 2, null, { timeout: 240000 });
  console.log(JSON.stringify(await probeScreenLock(p), null, 1));
  await b.close();
}
