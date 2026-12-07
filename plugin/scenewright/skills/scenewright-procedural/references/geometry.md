# Shape: terrain, meshes, scattering

Read this when: you generate shapes: terrain (SDF + Surface Nets, heightmaps), mathematical meshes, the hard-surface builder, density scattering, leaf ribbons, one material by part id.

Contents
1. SDF terrain → Surface Nets (organic, caves/arches)
2. Organic meshes from math
3. Hard-surface builder (man-made objects)
4. Scattering by density function
5. Leaves / ribbons built entirely in the vertex shader
6. Compact instance formats (6b: one material for all props, part id per vertex)
7. Swept tubes without twist: parallel-transport frames
8. Polar terrain mesh with log-spaced rings
9. Recipes for specific shapes

---

## 1. SDF terrain → Surface Nets

Source: abyssal-garden (`shaders.js` W_DENS, `math.js` surfaceNets, `main.js` world generation).

**Idea:** terrain is a density function `dens(p)`: positive = rock, negative = water or air. Evaluate it on a 3D grid in a
compute shader, read back to CPU, mesh it. Unlike a heightmap it gives caves, arches, overhangs, hanging rocks.

Abyssal grid: 512 × 80 × 512 voxels at 0.75 m, one `@workgroup_size(4,4,4)` dispatch, a few hundred ms on a desktop GPU.

**Structure of `dens(p)`**, in order:
1. **Domain warp:** `w = fbm3(p*0.04) - 0.5` (3 channels), `q = p + w*vec3(15, 6, 15)`. All primitives use `q`, so nothing is
   ruler-straight.
2. **Base floor:** `g0 = baseY + A*fbm(q.xz*0.011) + B*fbm(q.xz*0.07)`: large and small undulation.
3. **Hand-placed primitives** (one storage buffer, 2 × vec4 each):
   - *Cliff/mesa* = 2D distance to a segment `seg2(q.xz, a, b) - radius`; height profile with overhang and waist via
     `smoothstep` of `yr = (y - g0)/(top - g0)`; combined with `smax`/`smin` (k ≈ 2.5–3).
   - *Arch* = upright torus with yaw and Y squash, carved by `smax(d, r_minor - length(vec2(length(r.xy) - R, r.z)))`.
   - *Tunnel* = capsule `seg3(p, a, b) - r`, carved with `smin`.
   - *Clears* = soft segments that switch off random mesas, keeping paths and viewpoints open.
4. **Random plateaus:** `smoothstep(0.5, 0.565, fbm(q.xz*0.0125)) * (1 - clr)`, plus a tall rock ring at the world edge
   (`ring = ss(156, 172, r)`) to **hide the boundary**.
5. **Surface detail** (added to d), scaled by `rk` (small near the floor, large on cliffs):
   - `(0.5 - worley(p*0.17 + w*2)) * 3.4` large lumps
   - `(0.5 - worley(p*0.41)) * 1.3` small lumps
   - `(fbm(p*0.3) - 0.5) * 2.2` roughness
   - `rk*2.2*(abs(fract(p.y*0.21 + w.y*2.2) - 0.5) - 0.25)` **horizontal sediment banding**, what makes rock look geological
6. Clamp at the water surface: `min(d, surfaceY - p.y)`. Set `d = -1` on the grid border so the mesh closes.

`smax(a, b, k) = max(a, b) + h*h*k*0.25`, `h = max(k - |a - b|, 0)/k`; `smin(a, b, k) = -smax(-a, -b, k)` (Inigo Quilez's polynomial smooth minimum).

**Remove floating bits:** noise makes small rock specks in mid-water that Surface Nets turns into little boxes. Mark every rock
voxel in the contiguous run from the bottom of its column as "grounded", flood-fill to the 6 neighbours until stable, flip
ungrounded rock to water.

**Surface Nets (naive):** for each 2×2×2 cell with a sign change, place **one vertex** at the mean of the crossing points on its
12 edges. For each sign-changing edge along x, y, z, connect the 4 cells sharing it into a quad. Only two slices (`cur`/`prev`)
of vertex indices are needed. Versus Marching Cubes: fewer triangles, smoother mesh, about 50 lines.

**Normals:** density gradient (central differences, step about 0.8 voxel on a trilinear sampler), not triangle normals:
smoother, no grid showing.

**Distance field for camera collision:** keep only int8-quantised distance (±1 m) in 4×4×4 blocks near the surface (about
2 MB); fully water or rock blocks store one flag. Movement and sliding: `camera.md` §4.

**After meshing:** bin quads into a 16×16 XZ cull grid and reorder indices by cell, so contiguous cell ranges draw together
(`perf.md`).

## 2. Organic meshes from math

Source: abyssal-garden, `world.js` (meshChunk, meshLathe, meshCoral, meshTubes, meshFluke, meshShip, meshManta, meshFish).

| Object | Recipe |
|---|---|
| **Rock** | Icosphere 2–3 subdivisions, radius `r = 1 + (fbm(v*1.6) - 0.5)*0.9 + (fbm(v*4) - 0.5)*0.25`, Y × 0.8, then **cut by 4 random planes** (project points beyond a plane onto it) for flat fracture faces. 3–4 seeds × 2–3 LODs cover tens of thousands of rocks with instancing + random rotation. |
| **Sponge, lathed objects** | Lathe of `[r, h, ao]`; each ring `rl = r*(1 + lump*(fbm - 0.5) + 0.07*cos(ribs*a + h*1.5))` for lumps and ribs. `ao` stored in normal.w (dark base and interior). |
| **Coral** | Recursive branching tubes: 3-point segments with random deflection, 2–3 branches per level, radius × 0.78, length × 0.8. Fan coral locks z near 0. AO = branch depth. |
| **Tube sponge** | 12-sided tube with flared mouth and **dark interior** (centre vertex lowered, AO ≈ 0). |
| **Statue, smooth solid** | SDF of tapered capsules joined by soft `smin` (k = 0.45), own grid at 0.09 m, then Surface Nets. The detail lives in a few dozen coordinate lines. |
| **Shipwreck** | `sweep` of a box section along a polyline, hard edges: keel, ribs following hull equations `hb(x)`, `dp(x)`, `sheer(x)`, hull planks with distorted-ellipse holes `holed(x, φ)`, mast, spars. |
| **Manta** | Parametric surface: along span `u ∈ [-1,1]`, each slice a flat ellipse of thickness `th(u)`, leading/trailing edges functions of `|u|`. Aux channel stores `u` so the shader flaps by phase. |
| **Fish** | 5 hexagonal rings + 2 tail triangles. At distance, shape matters less than motion and colour. |

- **Three.js primitives are non-indexed** (`IcosahedronGeometry`, ...): `computeVertexNormals()` then gives one normal
  per face and a displaced "rock" reads as crumpled paper. `mergeVertices` first (drop normal/uv), displace, then
  compute normals; store a per-vertex shade from the displacement (pits dark, bumps light) so smooth rocks do not read
  as dough. When replacing a generator inside a seeded scene, **consume the same number of random draws** as the old
  one (take what you need, burn the rest), or everything placed after it moves (desert-island demo).

**Shared `Mesh` class:** `v()`, `tri()`, `quad()`, `sweep()`, `tube()`, `build()`. Area-weighted normals. Compact vertex:
`f32x3` position + `snorm8x4` (normal + one aux channel) = 16 bytes.

## 3. Hard-surface builder (man-made objects)

Source: the harbor FPS case study (builder class with matrix stack).

- **Matrix stack:** `push(m)` / `pop()`; every primitive is multiplied by the current matrix. Build hierarchies like drawing
  code.
- **Primitives:**
  - `box(mat, w, h, d, x, y, z, {r})`: box with **small edge bevel** (r ≈ min(0.012, 25 % of edge)) to catch highlights; sharp
    90° edges look "CG".
  - `cyl`, `tube(points)`, `bar(from, to, r)`: cylinder between two points.
  - `beam(from, to, w, d, {twist})`.
  - `decal(texture, ...)`: thin non-shadow-casting quad.
  - Lathe / loft from a 2D profile.
- **Buckets by material:** each added shape goes into its material's bucket; at the end `mergeGeometries` per bucket gives
  **one mesh per material for the whole object**. At level scale, merge all static objects into one "level-merged" group;
  dynamic objects are marked `noMerge`.
- **Dirt and AO in vertex colour:** noise by world position plus height (dirtier feet, chipped edges), multiplied into albedo
  in the shader. No extra texture.
- **Prop catalogue:** table of `{size, material, surface type (for footstep and impact sounds)}`. Props without a builder fall
  back to a box. AABB collider stored in userData (`scene-assembly.md` §1).

## 4. Scattering by density function

Source: abyssal-garden, `world.js` makeWorld.

**Pattern:** loop N times, pick a random **terrain mesh vertex** (so density follows surface area automatically), read position
+ normal, then filter:
- by **slope**: `ny > 0.72` floor, `ny < -0.35` ceiling (hanging leaves), `-0.2 < ny < 0.8` wall (tufts);
- by **depth**, **world radius**, and **regional density** `rnd() < density(x, z)`;
- by **distance to the camera path** (`nearFly`) and viewpoints (`nearPose`), so nothing blocks the lens.

**Density function** = `max(` fbm base through `smoothstep` (natural patches), `hand-placed zones sstep(R, R*0.75, dist)*weight )`,
plus a no-go list (`NOKELP`). Still "hand sets the layout, noise does the detail", applied to density.

**Useful tricks:**
- **Occupancy cells:** `key = floor(x/2.3)*4096 + floor(z/2.3)` in a `Set` so two kelp columns never overlap.
- **Find floors in column (x, z):** scan the voxel column top-down, record every water→rock transition plus free space above
  (kelp only grows with more than 9 m of water).
- **Snap to surface:** march against the normal from outside until density changes sign, interpolate the exact point, take the
  gradient as the new normal. Used to graft coral or sponge clusters around a point.
- **Hand placement relative to a viewpoint:** `rel(poseIndex, forward, right)` places objects in that viewpoint's camera frame,
  framing shots like film set dressing.
- **Clusters:** random centre, then n items within a small radius, same kind and palette. Clusters look far more natural than
  uniform scatter.
- **Light absorption:** each kelp column adds into a `kelpAbs` grid so the sky-light bake darkens the area under the canopy
  (`lighting-post.md`).
- Real counts: abyssal makes about 15,000 kelp column attempts, 620,000 for grass carpet, 170,000 gravel, 60,000 rubble.
  Medium and Low keep 1/2 and 1/4 of the leaves (all kelp stems kept) and widen leaves to compensate.

## 5. Leaves / ribbons built entirely in the vertex shader

Source: abyssal-garden, W_LEAF.

**No geometry vertex buffer**, only a 36-byte instance per leaf (root xyz, length, yaw, tilt, width, height on stem, type,
3 seeds). Drawn as `triangle-strip` with `ROWS*2` vertices; the vertex shader builds the shape:
- `u = ±1` (two edges), `v = sin(row/(ROWS-1) * π/2)` (rows packed toward the tip).
- The leaf is an **arc with curvature** `k`: `c = base + len*(d*sin(k*v)/k + pe*((1 - cos(k*v))/k + wave*v))`. Curvature
  oscillates with `t`, plus a ripple along the leaf.
- Twist about the leaf axis `tw = (s1 - 0.5)*2.4*v + sin(t*0.9 + s2*20)*0.25*v`.
- Width profile `pow(sin(π*pow(v, a)), b)`, `(a, b)` per leaf type.
- Edge ruffle only near the camera (`nearK`).
- Current sway: amplitude grows with `pow(h, 1.25)` (h = height from root), two frequencies, phase by position.
- Gusts with lag, overshoot and recoil, still stateless: `vegetation.md` §9, `templates/wind-field.js`.
- **Far anti-flicker:** width × `farK`, fading to 0 over `FAR*0.8..FAR`.
- LOD via **override constant** `ROWS` = 9, 5 or 3 on the same shader, plus a sparse buffer (1/2 leaves, width × 1.5) for far.

Works for grass, rice, feathers, ribbons, strip smoke, sails.

## 6. Compact instance formats

- Solid instance, 48 bytes: `pos.xyz, scale | quat.xyzw | matId, seed, texScale, bob`. Rotate by quaternion with
  `v + 2*cross(q.xyz, cross(q.xyz, v) + q.w*v)`.
- Leaf instance, 36 bytes: 8 floats + 4 unorm8 (type, s1, s2, curvature).
- The seed lives in the instance, so the shader derives colour, phase and speed via `hash(seed)` with no extra data.
- Sort all instance buffers by cull cell, store `start[cell]` and `lo/hi` (height) per cell.

### 6b. One material for all props: a part id per vertex

Instead of one material per part (body paint, glass, chrome, rubber, lamp...), give every vertex a small integer **part
id** (a `Uint8` attribute written by the builder of §3: `box(...)` takes the part as well as the bucket), and look the
part's roughness, metalness, base tint and emission up in a small uniform table in the shader. Per-instance attributes add
a paint tint and a state (traffic light phase, lit windows, damage).
- One material, so one program and **one draw per instanced kind** for hundreds of prop and vehicle types; the bucket
  merge of §3 collapses to one bucket.
- Fits code-only materials: the table is the place where `scenewright-materials` values (`physical-values.js`) go, per part.
- Limit: parts that need different shading models (transmission glass, clearcoat paint) keep their own material; put
  them in a second, small bucket.
- Light vs showcase: the same; showcase can add a per-part detail normal.

*Why:* a browser city game case study renders all its props and vehicles (hundreds of types) through one part-id
material with around two dozen parts, so adding a prop type adds no program and no material switch.

## 7. Swept tubes without twist: parallel-transport frames

A tube, root, cable, rail or branch swept along a curve needs a frame (tangent T, normal N, binormal B) at every ring.
- **A fixed up vector** (`N = normalize(cross(up, T))`) breaks where the curve turns vertical: the cross product goes to
  zero, the rings spin half a turn and the tube pinches. **Frenet frames** flip at inflection points.
- **Parallel transport:** start with any N perpendicular to T₀. For each next point, rotate the previous N by the rotation
  that takes T_{i−1} to T_i (axis `cross(T_{i−1}, T_i)`, angle `acos(dot)`); if the axis is near zero, keep N. The frame
  never twists more than the curve itself, so vertical runs and loops stay round.

```js
function transportFrames(T) {            // T: unit tangents, returns normals
  const N = [anyPerpendicular(T[0])];
  for (let i = 1; i < T.length; i++) {
    const axis = cross(T[i - 1], T[i]), s = length(axis);
    N.push(s < 1e-6 ? N[i - 1] : rotate(N[i - 1], scale(axis, 1 / s), Math.atan2(s, dot(T[i - 1], T[i]))));
  }
  return N;                               // B = cross(T, N)
}
```
- Closed loops: the last frame differs from the first by an angle; spread that angle linearly along the tube.
- Pair it with a **centripetal Catmull-Rom** curve (alpha 0.5): uniform Catmull-Rom makes loops and cusps at sharp,
  uneven control points. Three.js: `CatmullRomCurve3(points, false, 'centripetal')`.
- Cost: build time only. Coverage that follows the tube (moss on top, wear underneath) uses the frame to tell "up" from
  "side": `scenewright-materials` recipe `moss-on-limbs.md`.

## 8. Polar terrain mesh with log-spaced rings

For terrain seen from one region (a hero landmark, a valley around the player), a grid wastes vertices far away and has
too few nearby. A polar mesh with **radii growing geometrically**, `r_k = r0 · (r1/r0)^(k/(n−1))`, puts rings at roughly
constant screen spacing in perspective, so every ring costs about the same number of pixels.
- Angular segments stay constant (a few hundred); rings 40–60 cover from a few metres to kilometres with ~30–50 k
  vertices, one draw call, no LOD system.
- The height function is analytic (flat core where the action is, a smoothstep into hills, ridged multifractal with
  amplitude growing with distance) so it can be evaluated again for placement and collision.
- Colour by slope and height in the shader; snow bands with a noisy threshold.
- Limits: the camera must stay near the centre (walking far shows the coarse outer rings); combine with a far skirt or fog.
  For worlds the player crosses, use chunks (`perf.md`, `wfc.md`).

## 9. Recipes for specific shapes

Object-specific shapes are recipes (`recipes/README.md`), for example `recipes/asian-curved-roof.md` (curved roof with
uplift only at the corners) and `recipes/fur-parting.md` (instanced fur or moss blades parted by the pointer).

