// Light rig, time of day and the shared state of the look (module 'lights', contract §3b).
// - Owns ctx.time.night: 0 at load (late-afternoon dusk), rises to 1 over ~120 s of play after game start; ?night=0..1
//   locks it; ctx.lights.setNight(v) / setAuto(bool) for the panel.
// - Key light: ONE DirectionalLight (warm sun at dusk, the same direction turns into a cool moon), used by paint.js for
//   the one flat shadow shape per surface. Round 2 (flat cut-out style, draw-call budget): NO shadow map; cast
//   shadows are painted: a flat ground mask baked from the layout once + a flat ellipse under the cat.
// - Hemisphere fill for any non-paint material; paint materials take their light from paint.uniforms.
// - Night rig (rigs-night.md §5, §5b): every lantern is a paint-uniform pool (warm ochre light over the surface) and a
//   flat painted halo (lanterns.js); the ≤ 4 lit lanterns nearest the cat also get a real PointLight without shadows
//   (always 4 in the scene from load, so no program changes when one lights up). Windows are the world builder's.
// - Units: the scene is rendered as pigment transmittance on paper (see paint.js), not in lux; tone mapping and the
//   paper mapping are in post.js. Recorded in notes as a deliberate stylised pipeline.
import * as THREE from 'three';
import { uniforms as paintU, setPath } from './paint.js';
import { createLanterns } from './lanterns.js';
import { createSky } from './sky.js';

const N_POINT = 4;
const DAY_TO_NIGHT_SEC = 120;
const REVEAL_SEC = 3;

const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function create(ctx) {
  const { renderer, scene, params, layout, quality } = ctx;
  const clay = params.has('clay') && params.get('clay') !== '0';
  paintU.uClay.value = clay ? 1 : 0;
  setPath(layout.path.pts);

  // ---- time of day -------------------------------------------------------------------------------
  const lockedNight = params.has('night') && params.get('night') !== '' && !Number.isNaN(+params.get('night'));
  let night = lockedNight ? Math.max(0, Math.min(1, +params.get('night'))) : 0;
  let auto = !lockedNight;
  ctx.time.night = night;
  ctx.lights = {
    setNight(v) { night = Math.max(0, Math.min(1, +v || 0)); ctx.time.night = night; },
    setAuto(b) { auto = !!b; },
    get auto() { return auto; },
  };

  // ---- key light (no shadow map: the flat style paints its cast shadows, see bakeGroundShadows) ---------------
  renderer.shadowMap.enabled = false;
  const keyDir = new THREE.Vector3(-0.82, 0.52, 0.12).normalize();   // low warm sun from the left: shadows fall right, in view
  paintU.uKeyDir.value.copy(keyDir);
  const key = new THREE.DirectionalLight(0xffe2c0, 2.2);
  key.position.copy(keyDir).multiplyScalar(40);
  key.target.position.set(0, 1, -1);
  scene.add(key, key.target);
  const shadowDir = new THREE.Vector2(-keyDir.x, -keyDir.z).normalize();
  bakeGroundShadows(layout, shadowDir);

  const hemi = new THREE.HemisphereLight(0xfff0dc, 0x6f8fa0, 0.9);
  scene.add(hemi);

  // ---- real point lights at the nearest lit lanterns (always 4 in the scene) ----------------------
  const points = [];
  for (let i = 0; i < N_POINT; i++) {
    const p = new THREE.PointLight(0xffc27a, 0, 3.6, 2);
    p.castShadow = false;
    p.position.set(0, -50, 0);
    scene.add(p);
    points.push({ light: p, owner: -1, level: 0 });
  }

  const lanterns = createLanterns(ctx);
  const sky = createSky(ctx);

  // ---- reveal: the village paints itself in from the path after Start ----------------------------
  let revealT = -1;
  const offStart = ctx.events.on('game:start', () => { if (revealT < 0) revealT = 0; });
  if (ctx.state.started) revealT = 0;
  let allLit = false;
  const offAll = ctx.events.on('all:lit', () => { allLit = true; });

  let programsAtReady = -1;
  let readyIds = new Set();
  const offReady = ctx.events.on('ready', () => {
    programsAtReady = renderer.info.programs?.length ?? 0;
    readyIds = new Set((renderer.info.programs || []).map((p) => p.id));
  });
  // which programs compiled after ready (diagnostic for programsStable): name + the short flags of the cache key
  const lateProgramInfo = () => (renderer.info.programs || []).filter((p) => !readyIds.has(p.id)).map((p) => ({
    id: p.id, name: p.name, key: String(p.cacheKey || '').replace(/\s+/g, ' ').slice(-400),
  }));

  // pick the lit lanterns nearest the cat for the real point lights; sticky owners, 0.5 s fades
  let pickT = 0;
  const wanted = new Set();
  function pickPoints(dt) {
    pickT -= dt;
    if (pickT <= 0) {
      pickT = 0.25;
      const c = ctx.state.cat;
      const ranked = lanterns.items.filter((it) => it.lit).map((it) => {
        let d2 = (it.world.x - c.x) ** 2 + (it.world.z - c.z) ** 2;
        if (points.some((p) => p.owner === it.i)) d2 -= 9;           // stickiness (no swapping back and forth)
        return { it, d2 };
      }).sort((a, b) => a.d2 - b.d2).slice(0, N_POINT);
      wanted.clear(); for (const r of ranked) wanted.add(r.it.i);
    }
    // release slots whose owner is no longer wanted (fade out first), give free slots to new owners
    for (const p of points) if (p.owner >= 0 && !wanted.has(p.owner) && p.level <= 0.01) p.owner = -1;
    for (const i of wanted) {
      if (points.some((p) => p.owner === i)) continue;
      const free = points.find((p) => p.owner < 0);
      if (free) { free.owner = i; free.level = 0; }
    }
    for (const p of points) {
      const target = p.owner >= 0 && wanted.has(p.owner) ? 1 : 0;
      p.level += Math.sign(target - p.level) * Math.min(Math.abs(target - p.level), dt / 0.5);
      if (p.owner >= 0) {
        const it = lanterns.items[p.owner];
        p.light.position.copy(it.world);
        const glow = it.paperMat.userData.uGlow.value;
        p.light.intensity = p.level * glow * lerp(0.6, 1.6, night);
      } else { p.light.intensity = 0; p.light.position.set(0, -50, 0); }
    }
  }

  const cWarm = new THREE.Color(), cTmp = new THREE.Color();
  function update(dt, t) {
    paintU.uTime.value = t;
    // night clock
    if (auto && ctx.state.started && !ctx.state.paused) night = Math.min(1, night + dt / DAY_TO_NIGHT_SEC);
    ctx.time.night = night;
    paintU.uNight.value = smooth(0, 1, night);
    const n = paintU.uNight.value;

    // key: warm sun -> cool moon (same direction, softer modelling), shadow tint teal -> violet
    paintU.uKeyStrength.value = lerp(1.0, 0.55, n);
    // flat gouache: lit tone near the pigment, one flat shadow tone a little darker and cooler (dusty, not grey)
    paintU.uLitTint.value.setRGB(lerp(1.0, 0.9, n), lerp(0.97, 0.92, n), lerp(0.9, 1.0, n));
    // round 5: the dusk shadow is a warm violet-grey (was a cool teal 0.70/0.72/0.82 that read as CG olive/teal), and a
    // little white gouache lifts the dusk pigments toward the pastel reference; night keeps its indigo pigment swap
    paintU.uShadowTint.value.setRGB(lerp(0.80, 0.62, n), lerp(0.73, 0.6, n), lerp(0.78, 0.8, n));
    paintU.uPastel.value = lerp(0.06, 0.0, n);       // 0.1 looked washed out against snap-r4
    // lit lantern paper: a little lighter orange at dusk than at night (a pale gold read as unlit cream in round 5's
    // first capture), amber-orange at night (round 4)
    paintU.uLampLit.value.setRGB(lerp(0.97, 0.95, n), lerp(0.56, 0.45, n), lerp(0.16, 0.12, n));
    paintU.uShadowAmt.value = lerp(1.0, 0.45, n);
    paintU.uPoolStrength.value = lerp(0.55, 1.0, n);
    paintU.uPoolTint.value.setRGB(1.0, lerp(0.86, 0.8, n), lerp(0.62, 0.46, n));     // warm ochre multiplier
    // the cat's flat contact shadow (slightly toward the shadow side, smaller and fainter when it hops)
    {
      const c = ctx.state.cat;
      const hgt = Math.max(0, (c.y || 0) - layout.groundY(c.x, c.z));
      const k = Math.max(0, 1 - hgt / 1.2);
      paintU.uCatShadow.value.set(c.x + shadowDir.x * 0.12, c.z + shadowDir.y * 0.12, 0.38 + 0.1 * k, 1.0 * k);
    }
    key.color.copy(cWarm.setRGB(1.0, 0.86, 0.7)).lerp(cTmp.setRGB(0.6, 0.7, 1.0), n);
    key.intensity = lerp(2.2, 0.45, n);
    hemi.intensity = lerp(0.9, 0.35, n);
    hemi.color.setRGB(lerp(1.0, 0.45, n), lerp(0.94, 0.5, n), lerp(0.86, 0.85, n));

    // reveal
    if (revealT >= 0 && revealT < REVEAL_SEC) {
      revealT += dt;
      const k = Math.min(1, revealT / REVEAL_SEC);
      paintU.uRevealOn.value = 1;
      paintU.uRevealR.value = (1 - (1 - k) ** 2) * 32 - 1.5;
      if (k >= 1) { paintU.uRevealOn.value = 0; paintU.uRevealR.value = 1e4; }
    } else if (revealT < 0) { paintU.uRevealOn.value = 1; paintU.uRevealR.value = -3; }

    lanterns.update(dt, t);
    pickPoints(dt);
    sky.update(dt, t);
  }

  function check() {
    const lc = lanterns.check();
    // every real light with intensity must sit inside a lit lantern's paper
    let withoutFixture = 0;
    for (const p of points) {
      if (p.light.intensity <= 1e-4) continue;
      const ok = lanterns.items.some((it) => it.lit && it.world.distanceTo(p.light.position) < 0.3);
      if (!ok) withoutFixture++;
    }
    const programs = renderer.info.programs?.length ?? 0;
    const invariants = [
      { name: 'lanternsUnattached', ok: lc.unattached === 0, value: lc.unattached },
      // round 5: measured on the built geometry (the round-4 arm/cord translates were lost to a comment while the
      // matrix-only hook check still passed): arm reaches the hook, cord reaches into the arm and the cap
      { name: 'lanternGeomGap', ok: lc.geomGap <= 0.005, value: lc.geomGap },
      { name: 'lightsWithoutFixture', ok: withoutFixture === 0, value: withoutFixture },
      { name: 'programsStable', ok: programsAtReady < 0 || programs === programsAtReady, value: `${programs}/${programsAtReady}` },
      // light-profile budget (round 1 check): at most one shadow map of ≤ 2048; since round 2 the shadows are painted, size 0
      { name: 'shadowMapSize', ok: !renderer.shadowMap.enabled || (ctx.quality.shadowSize || 0) <= 2048, value: renderer.shadowMap.enabled ? ctx.quality.shadowSize : 0 },
    ];
    return {
      invariants,
      info: {
        night: +night.toFixed(3), auto, revealT: +revealT.toFixed(2), clay,
        realLights: points.filter((p) => p.light.intensity > 1e-4).length,
        lanterns: lc,
        shadow: 'painted (baked ground mask + cat ellipse), no shadow map',
        latePrograms: lateProgramInfo(),
      },
    };
  }

  function dispose() {
    offStart(); offAll(); offReady();
    lanterns.dispose(); sky.dispose();
    scene.remove(key, key.target, hemi, ...points.map((p) => p.light));
  }
  return { update, check, dispose, lanterns, key };
}

// Painted cast shadows: a flat mask on the ground baked once from the layout (houses swept along the shadow
// direction, tree crowns as offset ovals, lantern posts as short strokes). Cheaper than a shadow map (no extra draw
// calls) and closer to the cut-out style: one flat shape with a ragged edge, applied by paint.js on ground-like kinds.
function bakeGroundShadows(layout, dir) {
  const S = 512, half = layout.island.baseRadius + 3, size = half * 2;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  const px = (x) => ((x + half) / size) * S, pz = (z) => ((z + half) / size) * S, m = S / size;
  g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (const h of layout.houses) {
    const height = (h.floors || 1) * 1.0 + (h.kind === 'church' ? 2.5 : 1.0);
    const L = Math.min(h.kind === 'church' ? 3.2 : 2.0, height * 0.5);
    const c = Math.cos(h.rot), s = Math.sin(h.rot);
    const corner = (lx, lz) => [h.x + lx * c + lz * s, h.z - lx * s + lz * c];
    const pts = [corner(-h.w / 2, -h.d / 2), corner(h.w / 2, -h.d / 2), corner(h.w / 2, h.d / 2), corner(-h.w / 2, h.d / 2)];
    for (let k = 0; k <= 8; k++) {
      const o = (k / 8) * L;
      g.beginPath();
      pts.forEach(([x, z], i) => { const X = px(x + dir.x * o), Z = pz(z + dir.y * o); if (i) g.lineTo(X, Z); else g.moveTo(X, Z); });
      g.closePath(); g.fill();
    }
  }
  for (const t of layout.trees) {
    const r = Math.max(0.25, t.r || 0.6), off = Math.min(1.6, (t.h || 2) * 0.35);
    g.beginPath();
    g.ellipse(px(t.x + dir.x * off), pz(t.z + dir.y * off), r * m * 1.05, r * m * 0.8, Math.atan2(dir.y, dir.x), 0, Math.PI * 2);
    g.fill();
  }
  g.lineWidth = 0.1 * m;
  for (const l of layout.lanterns) {
    g.beginPath(); g.moveTo(px(l.x), pz(l.z)); g.lineTo(px(l.x + dir.x * 1.1), pz(l.z + dir.y * 1.1)); g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  paintU.uGroundShadow.value = tex;
  paintU.uGroundBox.value.set(-half, -half, size, size);
}
