// Lantern Hill: scripted runs ("reels", scenewright-gameplay systems.md §5). A reel only writes input (stick, run, hop)
// through input.inject(); the controller and collision do the rest, so a reel that passes tests the real controls.
// Deterministic in simulation time: the same ?reel=<name> lands at the same place under __renderAt.
//   walk      start -> over the bridge, 20 s
//   all       up the path, detouring to every lantern (one hop on the way), until all are lit (cap 120 s)
//   stopturn  walk, stop, turn 180 degrees, walk back, stop (camera jerk checks)
//   fish      visit every fish in path order
//   rapid     run to the fish in nearest-first order (rapid pickups for the sound governor)
//   idle      stand still, no input: waiting after IDLE_WAIT s, asleep after IDLE_SLEEP s (use ?idlescale=10)
//   idlewake  stand still until asleep, then push the stick up the path (the first input wakes the cat), then stop
// window.__reel = { name, t, done, log }.

export function createReels(ctx, api, name) {
  const { layout, events, state } = ctx;
  const { input, flowTo, routePoint, TUNE, IDLE } = api;
  const cat = () => state.cat;
  const P = layout.path;
  const legs = [];
  const goto = (x, z, o = {}) => legs.push({ kind: 'goto', x, z, r: o.r ?? 0.45, run: !!o.run, id: o.id || null, until: o.until || null, label: o.label || '' });
  const wait = (dur) => legs.push({ kind: 'wait', dur });
  const waitUntil = (t) => legs.push({ kind: 'waitUntil', t });
  const hop = () => legs.push({ kind: 'hop' });
  const pathPt = (u) => P.sample(u);
  const uOf = (o) => P.nearest(o.x, o.z).u;
  let cap = 120;

  if (name === 'walk') {
    const end = Math.min(0.98, layout.bridge.u + 0.05);
    for (let u = 0.05; u < end; u += 0.04) { const s = pathPt(u); goto(s.x, s.z, { r: 0.6, label: `path ${u.toFixed(2)}` }); }
    { const s = pathPt(end); goto(s.x, s.z, { r: 0.4, label: 'past the bridge' }); }
    waitUntil(20); cap = 20;
  } else if (name === 'all') {
    const lanterns = layout.lanterns.map((l) => ({ l, u: uOf(l) })).sort((a, b) => a.u - b.u);
    let li = 0;
    for (let u = 0.03; u <= 0.99; u += 0.035) {
      while (li < lanterns.length && lanterns[li].u <= u + 0.01) {
        const { l } = lanterns[li++];
        goto(l.x, l.z, { r: TUNE.lightR - 0.08, run: true, id: l.id, until: () => state.lit.has(l.id), label: l.id });
      }
      const s = pathPt(u); goto(s.x, s.z, { r: 0.7, run: true, until: () => state.allLit, label: `path ${u.toFixed(2)}` });
      if (legs.length === 4) hop();
    }
    while (li < lanterns.length) { const { l } = lanterns[li++]; goto(l.x, l.z, { r: TUNE.lightR - 0.08, run: true, id: l.id, until: () => state.lit.has(l.id), label: l.id }); }
    wait(2.5); cap = 120;
  } else if (name === 'stopturn') {
    const a = pathPt(0.14), b = pathPt(0.02);
    goto(a.x, a.z, { r: 0.4, label: 'up' }); wait(1.5);
    goto(b.x, b.z, { r: 0.4, label: 'back' }); wait(2.0); cap = 30;
  } else if (name === 'fish' || name === 'rapid') {
    const run = name === 'rapid';
    let order;
    if (run) {
      order = []; const left = layout.fish.slice(); let px = layout.spawn.x, pz = layout.spawn.z;
      while (left.length) {
        let bi = 0, bd = 1e9; left.forEach((f, i) => { const d = Math.hypot(f.x - px, f.z - pz); if (d < bd) { bd = d; bi = i; } });
        const f = left.splice(bi, 1)[0]; order.push(f); px = f.x; pz = f.z;
      }
    } else order = layout.fish.map((f) => ({ f, u: uOf(f) })).sort((a, b) => a.u - b.u).map((o) => o.f);
    for (const f of order) goto(f.x, f.z, { r: TUNE.fishR - 0.1, run, id: f.id, until: () => state.fish.has(f.id), label: f.id });
    wait(1.5); cap = 120;
  } else if (name === 'idle') {
    // the wait leg injects a zero stick: not input, so the idle clock runs
    cap = (IDLE.sleep + 15) / IDLE.scale; waitUntil(cap);
  } else if (name === 'idlewake') {
    legs.push({ kind: 'waitMood', mood: 'asleep' }); wait(1.5 / IDLE.scale + 0.5);
    { const s = pathPt(0.12); goto(s.x, s.z, { r: 0.5, label: 'wake and walk' }); }
    wait(2); cap = (IDLE.sleep + 20) / IDLE.scale + 10;
  } else {
    console.warn(`unknown reel "${name}"`);
  }

  const R = { name, t: 0, done: false, log: [], leg: 0, legs: legs.length };
  window.__reel = R;
  const log = (ev, extra = {}) => { R.log.push({ t: +R.t.toFixed(2), ev, ...extra }); };
  const offs = [
    events.on('lantern:lit', (e) => log('lantern:lit', { id: e.id })),
    events.on('fish:picked', (e) => log('fish:picked', { id: e.id })),
    events.on('all:lit', () => log('all:lit')),
    events.on('cat:hop', () => log('hop')),
    events.on('cat:mood', (e) => log('cat:mood', { mood: e.mood, prev: e.prev })),
  ];

  let li = 0, legT = 0, best = Infinity, bestT = 0, stalls = 0;
  const startLeg = () => { legT = 0; best = Infinity; bestT = 0; };
  startLeg();

  function update(dt) {
    if (R.done || !state.started) { if (R.done) input.inject({ move: { x: 0, y: 0 }, run: false }); return; }
    R.t += dt; legT += dt;
    if (R.t >= cap) { R.done = true; log('cap'); input.inject({ move: { x: 0, y: 0 } }); return; }
    let leg = legs[li];
    // skip legs whose goal is already met
    while (leg && leg.kind === 'goto' && leg.until && leg.until()) { li++; startLeg(); leg = legs[li]; }
    if (!leg) { R.done = true; log('done'); input.inject({ move: { x: 0, y: 0 }, run: false }); return; }
    R.leg = li;
    const c = cat();
    if (leg.kind === 'hop') { input.inject({ hop: true }); li++; startLeg(); return; }
    if (leg.kind === 'wait' || leg.kind === 'waitUntil' || leg.kind === 'waitMood') {
      input.inject({ move: { x: 0, y: 0 }, run: false });
      if ((leg.kind === 'wait' && legT >= leg.dur) || (leg.kind === 'waitUntil' && R.t >= leg.t) || (leg.kind === 'waitMood' && c.mood === leg.mood)) { if (leg.kind === 'waitMood') log('mood', { mood: c.mood }); li++; startLeg(); }
      return;
    }
    // goto: steer down the flow field toward the target's zone
    const d = Math.hypot(leg.x - c.x, leg.z - c.z);
    if (d <= leg.r) { li++; startLeg(); return; }
    if (d < best - 0.1) { best = d; bestT = legT; }
    if (legT - bestT > 2.5) { stalls++; log('stall', { leg: leg.label }); li++; startLeg(); return; }
    const flow = flowTo(leg.x, leg.z, leg.r);
    const rp = routePoint(c.x, c.z, flow, 6);
    let ax, az;
    if (!rp || rp.steps <= 1) { ax = leg.x; az = leg.z; } else { ax = rp.x; az = rp.z; }
    let wx = ax - c.x, wz = az - c.z; const l = Math.hypot(wx, wz) || 1; wx /= l; wz /= l;
    input.inject({ move: api.worldToStick(ctx.camBasis, { x: wx, z: wz }), run: leg.run });
  }

  return {
    update,
    info: () => ({ name, t: +R.t.toFixed(2), done: R.done, leg: li, legs: legs.length, stalls, events: R.log.length }),
    dispose() { for (const o of offs) o(); input.release(); },
  };
}
