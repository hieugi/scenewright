# Crumbling and rebuilding board: a level that falls apart and assembles out of the dark

Read this when: a floating board, island, diorama or level should break into pieces and fall away (level end, defeat,
biome change) and a new one should rise and lock into place, without loading screens.
Owner: scenewright-procedural. Related: `instanced-part-characters.md` (units shatter with it), `terrain.md`,
`scenewright-gameplay` `systems.md` §7 (transitions). Source: an isometric tower-defense case study.

## When to use
Boards built in code that are already split into chunks (for culling or for drawing in batches). Works for 2.5D
dioramas and for 2D tile maps (chunks = blocks of tiles).

## Principle and why
- **Build in chunks:** generate terrain, water and props into one mesh per chunk of the grid (for example 6×6 chunks).
  Each chunk is then both a draw call and a falling piece.
- **Delay by a sweep plus noise:** each piece waits `base + random·0.9 + sweep(chunk)·1.3 s`, where the sweep runs
  diagonally from the far corner. A wave of collapse reads as a cause; all pieces at once reads as a glitch.
- **Re-parent what stands on the ground:** towers, flags and props attach to the nearest chunk (`chunk.attach(obj)`
  keeps the world transform), so they fall with it instead of floating.
- **Units shatter first, lights go out, then the ground goes:** order the beats; turn off local lights as their chunk
  starts to fall, and shake the camera once.
- **Rise is the reverse with a different board:** pieces start below and dark, rise with an ease-out and a small
  overshoot, then the beacon or main light ignites last.

## Minimal code
```js
function startCrumble(board) {
  for (const p of board.pieces) {
    const sweep = clamp((36 - (p.cx + p.cz)) / 72, 0, 1);         // far corner first
    p.delay = 0.25 + rnd() * 0.9 + sweep * 1.3 + (p.kind !== 'chunk' ? 0.2 : 0);
    p.t = 0; p.vy = 0; p.spin = new THREE.Vector3(rr(-0.6, 0.6), rr(-0.3, 0.3), rr(-0.6, 0.6));
  }
  for (const t of towers) nearestChunk(board, t.x, t.z).mesh.attach(t.group);
  setShadowsEveryFrame(true);                                       // moving geometry: no shadow rota now
}
function updateCrumble(board, dt) {
  let done = true;
  for (const p of board.pieces) {
    p.t += dt; if (p.t < p.delay) { done = false; continue; }
    p.vy -= 18 * dt; p.mesh.position.y += p.vy * dt;
    p.mesh.rotation.x += p.spin.x * dt; p.mesh.rotation.z += p.spin.z * dt;
    if (p.mesh.position.y > -60) done = false; else p.mesh.visible = false;
  }
  return done;                                                      // then build the next board and start the rise
}
function updateRise(board, t) {
  for (const p of board.pieces) {
    const k = clamp((t - p.delay) / 1.4, 0, 1), e = 1 - Math.pow(1 - k, 3) * (1 - 1.7 * k * (1 - k)); // ease-out, small overshoot
    p.mesh.position.y = p.homeY + (1 - e) * -40;
  }
}
```

## Knobs
Chunks 4×4 to 8×8; sweep 1–2 s; gravity 12–25 units/s²; rise 1–1.8 s per piece; a 4–6 s cap on the whole crumble
(force the next phase even if a piece is still visible).

## Cost
Low: pieces are the existing chunk meshes; only their transforms change. Shadows must refresh every frame while
pieces move (turn the shadow rota off for those seconds).

## Pitfalls
- Chunk edges that were never closed show hollow insides as they tilt: give each chunk side walls (strata) and a
  bottom, which also sells the "slab" look at rest.
- Particles and decals still on the old ground hang in the air: clear them when the crumble starts.
- Ground queries (`groundAt`) still return the old height: return "far below" during the crumble so debris falls.
- Lights left on in falling chunks light the void: fade them with their piece.

## How to verify
Record the transition with `frames` (fixed steps): the collapse runs as a visible sweep, nothing floats, no hollow
chunk faces show, and the new board's light ignites only after the last piece settles.
