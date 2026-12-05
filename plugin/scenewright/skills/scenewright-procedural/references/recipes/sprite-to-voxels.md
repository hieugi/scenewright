# Sprite to voxels: pixel art extruded into a 3D block model

Read this when: a pixel-art sprite (an item, a pickup, a character card) should turn into a chunky 3D block model
that spins, tilts or sits in a 2.5D scene, while staying faithful to the 2D art.
Owner: scenewright-procedural. Related: `characters.md` §1 (code-drawn sprites), `pixel-diorama-render.md`,
`scenewright-director` `styles.md` §2 (pixel diorama line). Source: a sprite-to-voxel library study.

## When to use
Pickups and items that rotate, trophies, inventory previews, 2.5D games where sprites need real depth and shadows.
Sprites up to about 64×64 opaque pixels (beyond that, use a height-map mesh instead).

## Principle and why
- **One cube per opaque pixel:** alpha above 0.1 becomes a cube at (x, −y), centred on the sprite. One voxel thick
  keeps the 2D silhouette exact; extra depth can be added for pixels deep inside the shape (distance to the edge).
- **Drop the hidden faces:** a face that touches another cube is never visible. Building a merged mesh of only the
  exposed faces cuts the triangle count from 12 per pixel to roughly 4 per pixel for a one-voxel slab.
- **Colour per voxel, shade per face:** vertex colours carry the pixel colour. A fixed shade per local face
  (front 1.0, right 0.9, left 0.8, top 0.7, back 0.6, bottom 0.5) gives a readable toy look without lights; with real
  lights, use flat normals and let the scene light it.
- **GPU, not painter's sort:** a CPU renderer that sorts triangles by depth misorders crossing faces and allocates
  every frame; one Three.js mesh with a depth buffer does it right.

## Minimal code
```js
function spriteToVoxels(img /* ImageData */, size = 1) {
  const { width: W, height: H, data } = img, on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3] > 25;
  const P = [], C = [], N = [];
  const FACES = [ // [normal, neighbour offset (dx, dy, dz), 4 corners]
    [[0, 0, 1], [0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]],
    [[1, 0, 0], [1, 0, 0], [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]]], [[-1, 0, 0], [-1, 0, 0], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]]],
    [[0, 1, 0], [0, -1, 0], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]]], [[0, -1, 0], [0, 1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
  ];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!on(x, y)) continue;
    const i = (y * W + x) * 4, col = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    for (const [n, d, q] of FACES) {
      if (d[2] === 0 && on(x + d[0], y + d[1])) continue;      // side face hidden by a neighbour (slab is 1 deep)
      const v = q.map(([a, b, c]) => [(x + a - W / 2) * size, (H - y - 1 + b - H / 2) * size, (c - 0.5) * size]);
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...v[k]); N.push(...n); C.push(...col); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  return g; // new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true }))
}
```
The neighbour offset uses image rows (y grows downward), so the top face checks `y − 1`.

## Knobs
Voxel size so that one voxel is 2–4 screen pixels; slab depth 1 (items) to 3 (characters); bevel none (blocky) or a
0.1 inset for toy looks; spin 1–1.5 rad/s for pickups, with a small bob.

## Cost
Low: a 32×32 sprite gives at most about 4 k triangles in one draw call. Build once per sprite, reuse the geometry.

## Pitfalls
- Axis names: rotating "about X" with the formula for Y (and vice versa) spins an item like a coin instead of a
  wheel. Test each rotation axis once on an asymmetric sprite.
- Semi-transparent pixels become solid cubes; threshold alpha deliberately and keep anti-aliased edges out of the art.
- Merging faces into larger quads (greedy meshing) saves triangles but breaks per-pixel vertex colours; keep quads per
  pixel unless the sprite has large flat areas.

## How to verify
Seen exactly from the front with an orthographic camera, the mesh matches the sprite pixel for pixel. Turned 90°, the
side shows only silhouette faces. `renderer.info.render.triangles` stays near 4 per opaque pixel for a slab.
