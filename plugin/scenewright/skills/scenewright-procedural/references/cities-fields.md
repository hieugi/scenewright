# Cities, fields and roads: flat paint or real volume

Read this when: a city, fields or roads must read from above or be walkable: what to paint flat into the ground and what needs real volume.

Split from `gaps.md` (same section numbers; the other sections are there). Like the rest of `gaps.md`, nothing here exists in either case study: common real-time techniques; tell the user which parts are unvalidated.

Contents
5. Cities, fields, roads; flat paint or real volume

## 5. Cities, fields, roads; flat paint or real volume

**Lesson (sky-flight demo, every round, with and without the skill):** the city was a grid of squares with roofs and
shadows *painted into* the ground ("squares drawn on the terrain, not blocks of buildings rising up"). The scene was one
raymarch shader with no geometry, following the old advice "no mesh needed from altitude". Wrong: the camera flew at
3.7 km but **looked obliquely toward the horizon**, seeing more façade than roof.

### Flat paint or real volume: decide by viewing angle, not flight height

For an object of height `h`, width `w`, at distance `d`, seen at depression angle `θ` (from horizontal):
- on-screen façade/roof ratio ≈ `h·cos θ / (w·sin θ)`;
- on-screen façade height ≈ `h·cos θ / d × H_px / (2·tan(fovY/2))` pixels.

**A façade taller than ~2 px, or a façade/roof ratio above ~0.3, must be real volume** (geometry, or a raymarch with
parallax); flat paint shows missing side walls and buildings "sliding" with the ground. Example (camera 3.7 km, fovY 60°,
1080 px, buildings 40 × 120 m): at 6 km (θ ≈ 36°) façade ~5 px, ratio ~0.5; at 11 km (θ ≈ 20°) ~3 px, ratio ~0.9 — both
need volume. Flat paint is fine only near straight down (θ > ~60°) or below 1–2 px. Applies to buildings, towers, single
trees, cliffs, dikes, bridges, nearby walls.

**Performance is not a reason to paint flat:** a few thousand instanced boxes are one draw call, far cheaper than the
clouds (`raymarch.md` §3 step 1, §8).

### Rising buildings in a raymarched scene: the hybrid (recommended)

Mesh first, raymarch second, with mesh depth as the ray limit. Not yet graded by a viewer.
1. **Mesh pass:** instanced boxes into a target (color + depth, or depth + lot id). Bottoms at the lot's terrain height,
   sunk slightly so slopes show no gap.
2. **Raymarch pass:** the ground ray stops at `min(terrain hit, building depth)`; clouds and fog integrate only **up to**
   that depth, so clouds still hide buildings and buildings get the same fog. The low-res cloud pass uses `min`-downsampled
   depth and depth-aware upsampling (`raymarch.md` §3 step 2).
3. **Light buildings with the ground's functions** (sun, sky, cloud and terrain shadow) so they never look lit differently.
4. **Building shadows:** a small shadow map over the visible city (once for a fixed sun), or analytic per-lot shadows in
   the ground shader using the **same lot data** as the boxes.
5. **Façades:** windows via `fract(uv × (columns, floors))`; sunlit faces warm and bright, shaded faces dark; at dusk
   windows light randomly by `hash(lot, floor, cell)`, more toward downtown.
6. **Detail levels from one seed** (`camera.md` §8): near boxes with roof detail (steps, water tanks), mid plain boxes, far
   (façade < 1–2 px) fading into **the same city color layer** on the ground (same lot grid, roof colors, lights), so no
   seam shows.

Single-shader alternative: in the city, **DDA through the lot grid** with a ray–box test per cell. Correct volume and
parallax, but façades, lights and LOD are harder, and cost grows with cells crossed at oblique angles.

### Roads, lots, buildings, fields

- **Roads:** warped grid or L-system / tensor-field graph (Chen et al. 2008). Truly flat: paint into the ground map.
- **Lots:** recursive splits along the long side, with randomness. One record per lot (position, size, height, seed)
  shared by box, shadow, lights and far color layer.
- **Buildings:** instanced boxes from lots (hybrid above); height from a density function (tall downtown) × noise, with a
  few accent towers.
- **Fields:** truly flat, painted into the ground map. Warped Voronoi, each cell its own crop and furrow direction
  (`sin` stripes at a random angle), borders from small `F2 - F1`. **One flat color per cell reads as colored polygons**
  (sky-flight demo): keep cells small, irregular, terrain-following (`raymarch.md` §8), varied inside. Surface work
  belongs to `scenewright-materials`.

### A whole city you can move through: layout as data, districts, horizon

From a browser city game case study (a large walkable island city in Three.js), restated as general rules; untested
in this suite.
- **The layout is a pure-data module.** Avenue and street tables (position, width class), closed segments for
  T-junctions and plazas, and **authored replacement regions**: inside a set rectangle the grid is swapped for a
  hand-drawn street polyline map (an old quarter, a crooked downtown). Resample the shoreline at street-row
  boundaries so each row's land is a simple shape (exact clipping, analytic ground height). Buildings, roads, traffic,
  crowds, collision and the minimap all **read the same tables**. *Why:* one source of truth; nothing can disagree
  about where a street is.
- **Districts as fields, buildings as archetypes.** Sum a few Gaussian "district" fields (downtown, old town, harbour,
  residential) to get, per lot, tower probability, height range and palette. Pick a massing shape from a small
  catalogue (podium + tower, twin towers, notched, setback top, slab, U-shaped court, L, slender, drum, cantilever,
  asymmetric...) with ~a dozen parameters each. **Snap heights to whole floors.** Landmarks enter the same generator as
  reserved lots or forced overrides, never pasted on top. *Why:* variety costs nothing on the GPU; a dozen shapes ×
  district fields read as a real city, while random boxes read as a bar chart.
- **Windows, night lights, interiors:** lit-window occupancy and fake interiors are shader work, see `scenewright-materials`
  `references/closeup.md` (periodic patterns, interior mapping) and `scenewright-lighting` `references/rigs.md` (night city
  without real lights).
- **Horizon for almost nothing.** Past the playable area, one InstancedMesh of bottomless boxes (no shadows, no
  collision) whose cell size grows with distance, heights flattened far out, empty patches (parks, rail yards) left by a
  coarse hash, and the floor-band pattern faded to an average colour with distance: about one draw call for a skyline
  to the horizon.
- **Far shore in two bands:** near (to ~1.5 km) real facade boxes with collision; mid (to ~4 km) one massed box per
  block; beyond, only a baked ground map. Distant trees as ~20-triangle blobs in one InstancedMesh.
- Scale every budget down for the light profile (the case study recommends a discrete GPU): fewer tiles in range,
  fewer LOD tiers, shadows only near. Tiling, batching and streaming rules: `perf.md`.
