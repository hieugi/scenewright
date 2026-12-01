# Changelog — 03 · Mossy brick and rusted, peeling steel

Three review rounds, newest first, each a blind side-by-side of a with-skill and a no-skill run. The page in this folder is
the with-skill result of round 1; rounds 2 and 3 re-ran the same brief with the new `scenewright-materials` skill and did not beat
it. Plugin versions refer to the repo [CHANGELOG.md](../../CHANGELOG.md).

## Round 3 — scenewright-materials v0.16.1

### Changes
- Same brief re-run after the round-2 lessons.

### Review
- **Without skill better** on most materials; the skill's moss still had the best relief but a fake colour.
- Both pages measured dim (low highlights): the delivered pages reused the evaluation exposure and rigs of the lookdev room.

### Skill updates
- `scenewright-materials` `references/presentation.md` (new in v0.17.0): the lookdev room is for evaluation; the display page gets
  presentation lights, exposure compensation and numeric checks. Moss colour guidance in the same version.
- `scenewright-materials` `references/weathering.md` §8 (moss): moss is not green paint — vary hue and value in large world-space
  patches, add edge sheen and yellow translucency.
- `scenewright-lighting` `references/units-exposure.md` §6 (evaluation vs presentation exposure), §8 (Neutral tone mapping adds no
  contrast; add it after tone mapping), §10 (presentation targets) and `references/rigs.md` §6 (standard rigs are for
  evaluation only), all v0.17.1.

## Round 2 — scenewright-materials v0.16.0

### Changes
- Same brief re-run with the new materials skill and its lookdev room.

### Review
- **Without skill better** on moss, rust and brick; the skill version only won on the moss relief.
- Both versions: moss in a single flat colour.

### Skill updates
Lessons listed in the plugin changelog under v0.16.0 and in the skill for round 3 (v0.16.1):
- `scenewright-materials` `SKILL.md` "Five core principles": match the strength of the real thing, don't overdo an effect.
- `scenewright-materials` `references/weathering.md` §1 (set coverage as a percentage of area, not by guessing noise amplitudes),
  §3 (peels show several layers: lifted paint edge, primer, blisters, rust scale, fresh brick core), §8 (every deposit
  varies with thickness and age: moss with dark centres and lighter tips, rust from orange bloom to dark scale).

## Round 1 — scenewright-procedural v0.6.0

### Changes
- GPU bake of PBR maps (16-bit height, sRGB albedo, ORM, Sobel normal); moss with real volume; damage in clusters. This is
  the page in this folder.

### Review
- **With skill clearly better:** "A is much better, I can even feel the volume of the moss."
- Downside: heavier load and more stutter than the baseline, which generated textures on the CPU in a Web Worker. The load
  came from `readRenderTargetPixels` → `DataTexture` after each pass; the stutter from a 2048² shadow map re-rendering a
  ~140k-triangle displaced wall every frame while the light was dragged.
- Auto-check 8/8 both: only the side-by-side human review separated them.

### Skill updates
- `scenewright-procedural` `references/threejs.md` §4 (v0.6.1): bake without freezing the page — keep results on the GPU (use
  `renderTarget.texture`, generate mipmaps on the GPU), split the bake across frames, show a 256² version first, or
  generate on the CPU in a Web Worker; measure the longest frame during load. Moved to `scenewright-materials`
  `references/bake-and-shade.md` §3 when that skill was split out (v0.16.0).
- `scenewright-procedural` `references/threejs.md` §5 (v0.6.1): cheaper shadow updates while dragging a light. Now `scenewright-lighting`
  `references/shadows.md` §8 (static shadows computed once, draggable lights updated sparsely and fully on release, heavy
  geometry casting through a low-poly proxy; moved in v0.14.0); `threejs.md` §5 keeps the displacement budget by on-screen
  size and points there.
- New test case `threejs-procedural-materials` (v0.6.1; criterion 09 "loads and interacts smoothly" added after this
  round), now in `scenewright-materials` `evals/`.
- `scenewright-materials` (new skill, v0.16.0): this scene is one of the two named reasons for splitting materials out of
  `scenewright-procedural`. `scenewright-materials` carries `references/families-hard.md` §1 (metal) and §2 (brick and mortar), and
  `references/weathering.md` §1 (clustering by cause) and §8 (moss volume, growth from joints).
