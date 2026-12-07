// Hero objects (B4): hammered copper kettle, Damascus knife, crackle-glaze tea bowl, opal ring, motorbike fuel tank.
// Each sits on its layout support (contact height = layout y; the knife hangs from a nail in the rack, the tank leans
// against the right wall in the back-right corner) and is claimed under its layout id. Materials are live shaders in object space (no UV seams, real
// sizes in metres); the only bake is the bowl's crack map (Web Workers, 512² or 1024² by quality, async).
// `?b4rig=1`: a temporary key light + panel environment for B4's own captures (inspect rig not ready); off by default.
// Owner: B4 Hero objects (SCENE-BRIEF.md §3b, §4).
import { buildKettle } from './heroes/kettle.js';
import { buildKnife } from './heroes/knife.js';
import { buildBowl } from './heroes/bowl.js';
import { buildRing } from './heroes/ring.js';
import { buildTank } from './heroes/tank.js';

const BUILDERS = { kettle: buildKettle, knife: buildKnife, bowl: buildBowl, ring: buildRing, tank: buildTank };

export function create(ctx) {
  const { THREE } = ctx;
  const built = {};
  const t0 = performance.now();
  for (const h of ctx.layout.heroes) {
    const fn = BUILDERS[h.id];
    if (!fn) continue;
    try {
      const r = fn(ctx, h);
      r.group.userData.hero = h.id;
      r.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      ctx.claim(h.id, r.group);
      built[h.id] = r;
    } catch (e) { ctx.logError(`hero ${h.id}`, e); }
  }
  const buildMs = Math.round(performance.now() - t0);

  // ---- temporary capture rig (B4 only, ?b4rig=1) --------------------------------------------------------------
  let rig = null;
  if (ctx.flag('b4rig')) {
    rig = new THREE.Group(); rig.name = 'b4rig';
    const key = new THREE.DirectionalLight(0xfff1e0, 2.5); key.userData.source = 'b4-temp-rig';
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6); fill.userData.source = 'b4-temp-rig';
    rig.add(key, fill, key.target, fill.target);
    ctx.scene.add(rig);
    const aim = () => {
      const v = ctx.view && ctx.view.startsWith('inspect.') ? ctx.layout.views.inspect[ctx.view.slice(8)] : null;
      const tgt = v ? new THREE.Vector3(...v.target) : new THREE.Vector3(0.5, 1, -0.5);
      const cam = ctx.camera.position.clone();
      const toCam = cam.clone().sub(tgt).normalize();
      const side = new THREE.Vector3().crossVectors(toCam, new THREE.Vector3(0, 1, 0)).normalize();
      key.position.copy(tgt).addScaledVector(toCam, 0.6).addScaledVector(side, 0.8).add(new THREE.Vector3(0, 0.9, 0));
      fill.position.copy(tgt).addScaledVector(toCam, 0.8).addScaledVector(side, -0.9).add(new THREE.Vector3(0, 0.2, 0));
      key.target.position.copy(tgt); fill.target.position.copy(tgt);
    };
    aim();
    ctx.events.on('view', aim);
    if (!ctx.scene.environment) {
      ctx.scene.environment = ctx.lib.lightingRig.envFromPanels(THREE, ctx.renderer, {
        panels: [
          { size: [2, 1.2], position: [-1.5, 1.8, 1.5], radiance: 3.0 },
          { size: [0.4, 2.0], position: [1.8, 1.2, 1.2], radiance: 4.0 },
          { size: [3, 0.6], position: [0, 3, -1], radiance: 1.2, color: [0.85, 0.9, 1] },
        ],
        room: { size: [8, 4, 8], radiance: 0.12 }, center: [0, 1, 0],
      });
      rig.userData.env = true;
    }
  }

  function diameter(root) {
    const pts = [], v = new THREE.Vector3();
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.geometry.attributes.position, step = Math.max(1, Math.floor(p.count / 4000));
      for (let i = 0; i < p.count; i += step) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
    });
    if (!pts.length) return 0;
    const far = (a) => pts.reduce((b, q) => (q.distanceTo(a) > b.distanceTo(a) ? q : b), pts[0]);
    const a = far(pts[0]), b = far(a);
    return a.distanceTo(b);
  }

  function update() {}

  function check() {
    const inv = [];
    const ids = ['kettle', 'knife', 'bowl', 'ring', 'tank'];
    inv.push({ name: 'heroes', ok: ids.every((id) => built[id]), value: Object.keys(built).length });
    // physical size = diameter of the object's points (two-sweep farthest point), rotation-free
    const want = { kettle: [0.18, 0.32], knife: [0.24, 0.34], bowl: [0.11, 0.15], ring: [0.017, 0.027], tank: [0.5, 0.65] };
    const sizes = {};
    let bad = 0;
    for (const id of ids) {
      if (!built[id]) { bad++; continue; }
      if (built[id].diameter == null) built[id].diameter = diameter(built[id].group);
      sizes[id] = +built[id].diameter.toFixed(3);
      if (sizes[id] < want[id][0] || sizes[id] > want[id][1]) bad++;
    }
    inv.push({ name: 'heroSizeOutOfRange', ok: bad === 0, value: bad });
    const bowl = built.bowl?.bake;
    inv.push({ name: 'heroBakeError', ok: !bowl?.error, value: bowl?.error ? 1 : 0 });
    // the tank leans in the corner: lowest VERTEX on the floor (<= 1 cm), nose on the right wall (<= 2 cm), and its volume
    // centroid wall-side of the floor contact line (else it would stand free or fall into the room)
    const tc = built.tank?.contact;
    inv.push({ name: 'tankGrounded', ok: !!tc && Math.abs(tc.lowestVertexGap) <= 0.01, value: tc ? tc.lowestVertexGap : null });
    inv.push({ name: 'tankAgainstWall', ok: !!tc && Math.abs(tc.wallGap) <= 0.02, value: tc ? tc.wallGap : null });
    const kc = built.knife?.cord;
    inv.push({ name: 'knifeCordInBoard', ok: !!kc && kc.inBoard === 0, value: kc ? kc.inBoard : null });
    inv.push({ name: 'tankLeanStable', ok: !!tc && tc.leanMargin > 0, value: tc ? tc.leanMargin : null });
    return {
      invariants: inv,
      info: { heroBuildMs: buildMs, heroSizes: sizes, tankContact: built.tank?.contact || null, knifeCord: built.knife?.cord || null, bowlCrackBake: bowl ? { size: bowl.size, workers: bowl.workers, ms: bowl.ms, done: bowl.done, error: bowl.error } : null, b4rig: !!rig },
    };
  }

  function dispose() {
    for (const r of Object.values(built)) {
      ctx.scene.remove(r.group);
      r.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
      for (const e of r.extras || []) { ctx.scene.remove(e); e.geometry.dispose(); e.material.alphaMap?.dispose(); e.material.dispose(); }
    }
    if (rig) ctx.scene.remove(rig);
  }

  return { update, check, dispose, built };
}
