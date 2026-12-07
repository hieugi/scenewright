# Scene brief — 14 · Lantern Hill

> Precedence when sources disagree: the user's explicit word > standing decisions (§6b) > style line > target >
> other references > critics > metrics.

## 1. Purpose and profile
- **Purpose:** a small playable diorama: a round watercolour cat walks up a winding path through a pastel hill village
  at dusk, lights the paper lanterns along the way by touching them and picks up little fish; as dusk turns to night the
  windows light themselves, and when every lantern is lit the whole village glows. Built to test the v0.41
  reorganisation of the scenewright skills (and the updates after it, through v0.42.0) on a real scene.
- **Profile:** light (integrated-GPU laptop, 1080p, Chrome), WebGL2.
- **Reference device:** the user's laptop over the LAN; the dev machine (SwiftShader) checks images only.
- **Speed target:** ≥ 30 fps at 1080p with `?q=low`; ≥ 30 fps at `?q=med` is a stretch goal.

## 2. Style and references
- **Style line (from round 2, the user's choice):** cute **old Soviet animation, the line of Khitruk's
  *Winnie-the-Pooh* (Soyuzmultfilm, 1969)**; reference image 1 is read in that style. Recognisable traits: flat, naive,
  cut-out-like shapes; opaque gouache fills with dry-brush and crayon texture inside them (dots, hatching, scratches),
  almost no light-to-dark modelling (one flat tone plus at most one flat shadow shape); thin, slightly wobbly dark-brown
  outlines on characters and set pieces; depth from overlapping flat layers, not from gradients; a warm, slightly muted
  earthy palette (ochre, mustard, sage and olive, dusty teal, brick, warm grey on cream paper) — the hues of image 1,
  pushed ~15–20 % less saturated and warmer; soft old-film grain. Round 1 (soft 3D watercolour with gradients) was
  rejected as "not simulated right". *Not in `styles.md` yet: a skill gap to fold in after the demo.*
- **Drawn-media rule:** the paper is the lightest value; no bloom or additive glow brighter than the paper; night swaps
  pigments (indigo, violet, deep teal) instead of only darkening. **Lantern light is painted as light** (round 2, the
  user: round 1 read as a burnt-out white area): a warm flat halo shape around the lantern (ochre/amber, 2–3 flat rings
  with a dry-brush edge) and a warm ochre pool on the ground and the facing walls — coloured light, never a white blob.
- **Motion style:** bouncy cartoon. The hop is a **jelly / slime bounce** (the user, round 2): the body behaves like a
  round piece of jelly — it wobbles and ripples with damped elastic oscillations (several jiggles after landing, the top
  lagging behind the base), not the stiff bounce of an inflated ball. Short anticipation. **Walking is not jelly**
  (the user, after round 5): walk and run move like a Khitruk cut-out character — a smooth waddle, sway and bob as
  functions of the step phase; the jelly lives only in the hop and its landing. A springy tail; the world answers
  softly (lanterns swing when lit, flowers bob). Idle: impatient fidgets after 10 s, asleep with "zzZ" after 70 s.
- **Reference images** (Pinterest, authors unknown; kept local in `director-workspace/demo14/refs/`, never committed,
  never shown to blind critics as a "target", nothing copied from them):
  1. a watercolour village on a round hill (the village);
  2. a stack of round watercolour cats under a lotus leaf (the cat).
- **Features of the village (image 1):**
  - A **round hill island** that sits on white paper; the island edge is painted, not cut: the washes simply stop, with
    darker pooled edges and a few loose flower and grass strokes at the rim.
  - A **sandy-yellow path** (`#efd27c`, darker dabs `#c9a256` as pebbles) that winds in an S up the hill from the front
    edge to the houses at the top, bending at least three times; path edges are soft blue-teal shadow strokes.
  - **12–16 houses**, 1–3 storeys, narrow and tall, gabled, slightly naive proportions (a little wonky, never cubes):
    walls pink `#f2a0b4`, coral `#ec8a7a`, butter yellow `#f6cf5c`, sky blue `#8fb3d6`, lavender-grey `#a8a0c6`,
    warm grey `#b9b2ad`; roofs orange terracotta `#e0804e` with scalloped tile rows drawn on them, a few brown-red
    `#b8573e`; chimneys; small white-framed windows (4-pane), round and arched windows, arched doors in red-brown or
    violet; flower boxes under some windows.
  - **One church** with a pink tower and a dark green steep spire with a cross (the tallest thing, top left).
  - **Trees:** round "lollipop" crowns in teal `#3f8a94` and deep blue `#2f6b8a` with darker dot dabs; a few orange round
    trees `#eea04a` on thin trunks; tall layered pines in blue-green `#2f6f6a`; big round bushes in deep blue with black
    dots; light green shrubs.
  - **Ground:** green grass `#7fb460` → blue-green in the shadows `#3d7f86`; flower clusters (white daisies, pink and red
    round roses on tall stems, purple lavender, yellow buttercups).
  - Colour at a distance: everything pastel and saturated in the mid-tones, shadows lean blue-teal, never grey or black.
  - Density: houses overlap each other along the path in groups; no large empty grass; the path is the leading line.
- **Features of the cat (image 2):**
  - Almost a **perfect ball** (the body is the head), two small triangular ears with pink insides, a short curled tail,
    tiny paws hidden under the body that show as little bumps when it walks.
  - Face: two small black bead eyes set wide and low, a tiny "ω" mouth, pink blush ovals on the cheeks, three thin
    whiskers each side. No outlines except a thin darker edge where the watercolour pools.
  - Coat: **ginger tabby** (ref top cat): warm orange `#e9a25a` with darker brown-orange stripes on the top and the
    tail, white-cream muzzle and belly `#f6efe2`, mottled watercolour granulation.
- **Written target (dusk):** paper `#f6f0e2`; sky wash at dusk peach→lilac `#f6c9a0`→`#b9a6d0`; palette above.
  **Night target:** paper washed indigo `#2c3566` at the edges, deep teal `#1f4a5a` shadows, lilac `#6b5f9a` walls,
  lantern pools bare warm paper `#fbe3b0`, lit windows `#ffd890`. Shadows lean teal by dusk, violet by night.

## 3. Technical choices
- **Content source:** 100 % code: geometry, every texture (canvas or GPU), sound synthesised. The cat is a mesh our own
  Blender script builds (`tools/build-cat.py`, smooth single mesh, simple rig) and exports to `assets/cat.glb`; colour and
  surface are code (vertex colours / shader), no image textures. No models, photos or scans from anyone else.
- **Renderer:** Three.js r170 pinned from jsDelivr through an importmap, WebGL2, **one WebGL context**.
- **Camera:** diorama follow camera: long lens (fov ≈ 28–32°), looking down 35–45°, follows the cat with damping,
  keeps the cat inside the middle 60 % of the frame, never blocked by a house (occluders fade to paper), a few presets
  (`?view=hero|top|front|close`).
- **Time of day:** one variant of the village only. The page opens at **late-afternoon dusk** (close to image 1's
  colours, warm) and goes to **full night** over ~120 s of play (`ctx.time.night` 0 → 1); then stays night. `?night=0..1`
  locks it; a panel slider scrubs it. Windows light one by one through dusk; lanterns stay dark until the cat lights them.
- **Gameplay:** WASD / arrows / gamepad stick / touch stick to walk, Space / A / tap button to hop. Walk into a lantern
  post to light it (≈ 10 lanterns along the path and in the squares); pick up ≈ 12 small fish lying around. Lighting all
  lanterns triggers "the whole village glows" (a celebration: music swells, fireflies, every window lit). Progress saves
  in `localStorage` (`?newgame` wipes). The cat cannot leave the island, walk through houses, trees or the church.
- **Audio:** start on the Start button (user gesture). Footsteps on sand path / grass / wooden bridge planks (variants,
  no two identical in a row), hop and land, lantern lighting chime (notes from the current chord), fish pickup blip,
  dusk ambience (soft gusty wind, then crickets and a distant owl at night), gentle music box / celesta music that
  follows the state (explore → night → all lit), sound governor so rapid pickups never clip or rattle.
- **Constraints:** one folder, `index.html` + `js/` + `assets/cat.glb`, no build step; works on GitHub Pages under a sub
  path (relative paths only, `./js/...`).
- **Formats:** 16:9 page that also works at 9:16 (short-side lens rule).
- **Review loop:** **autopilot**, round cap 5, time budget 180 min, **checkpoint after round 1** (the user looks at the
  direction); state in `director-workspace/demo14/LOOP.json`. Cost stated before starting and agreed (2.5–5 M new tokens,
  75–175 min).
- **Target / gates:** written target above; `measure.mjs` profile `day` for dusk and `night` for night with `--palette`
  from §2; calibrate `SCENE-RANGES.json` from the first round the critics accept.

### 3b. Module contract (several builders at once, disjoint files)
- `index.html`, `js/main.js`, `js/core.js`, `js/layout.js`, `js/paint.js` (stub) — **foundation** (lead).
- Every module: `export function create(ctx) → { update(dt, t), check() → { invariants: [{name, ok, value?}], info: {} }, dispose() }`
  (any of the three may be omitted). `main.js` creates them in this order: world, lights, cat, game, camera, post, audio.
- **One WebGL context.** `ctx = { THREE, renderer, scene, camera, params (URLSearchParams), seed, rng (seeded),
  quality: { tier: 'low'|'med'|'high', dpr, shadowSize, ... }, events (on/off/emit), layout, time: { t, dt, night },
  state, paint, modules, post (set by the post module), registerUpdate }`.
- `ctx.layout` (from `js/layout.js`, pure data, seeded, built before any module): `terrain.height(x, z)`,
  `terrain.normal(x, z)`, `island.radius(angle)` and `island.inside(x, z, margin)`; `path = { points, width, sample(u),
  nearest(x, z) → { u, dist } }`; `houses[] = { id, x, z, rot, w, d, floors, wallColor, roofColor, kind: 'house'|'church' }`;
  `trees[] = { id, x, z, kind, r, h }`; `lanterns[] = { id, x, z, y (ground), postHeight }`; `fish[] = { id, x, z }`;
  `bridge = { x, z, rot, length, width, deckY }`; `stream` (a small creek the path crosses on the bridge);
  `colliders[] = { kind: 'circle'|'box', x, z, r | w, d, rot, ownerId }`; `spawn = { x, z, heading }`;
  `surfaceAt(x, z) → 'path'|'grass'|'wood'`. All modules read it; none changes it.
- `ctx.state` (owned by `game.js`, read by everyone): `{ cat: { x, y, z, vx, vy, vz, heading, speed, grounded,
  action: 'idle'|'walk'|'run'|'hop'|'fall'|'land'|'celebrate', landImpact }, lit: Set(ids), fish: Set(ids),
  allLit, started, paused }`.
- `ctx.time.night` (owned by `lights.js`): 0 = dusk, 1 = night; others read it.
- **Events:** `lantern:lit {id, x, y, z}`, `fish:picked {id, x, y, z}`, `cat:step {foot, surface, speed}` (emitted by
  `cat.js` on contact frames), `cat:hop`, `cat:land {impact}`, `all:lit`, `game:start` (Start button, user gesture),
  `quality:changed`.
- `ctx.paint.make({ color, kind?, ... }) → THREE.Material`: the shared watercolour material factory (owned by the
  lighting builder after the stub). Every builder uses it for set pieces so the look is one system.
- Owners and files:
  | Builder | Skills | Files |
  |---|---|---|
  | World | `scenewright-procedural`, `scenewright-materials` | `js/world.js`, `js/houses.js`, `js/plants.js`, `js/ground.js` |
  | Light and look | `scenewright-lighting`, `scenewright-procedural` (post), `scenewright-materials` (paint) | `js/lights.js`, `js/lanterns.js`, `js/sky.js`, `js/post.js`, `js/paint.js` |
  | Cat | `scenewright-animation`, `scenewright-models` | `js/cat.js`, `tools/build-cat.py`, `assets/cat.glb` |
  | Gameplay and camera | `scenewright-gameplay`, `scenewright-procedural` (camera) | `js/game.js`, `js/input.js`, `js/camera.js`, `js/reels.js`, `js/ui.js` |
  | Audio | `scenewright-audio` | `js/audio.js` |
- Lanterns: `lanterns.js` (light builder) builds posts, paper lanterns, their light and glow; reads `ctx.state.lit`.
  The lantern post is a collider in the layout; touching it (within 0.55 m of the post) lights it (`game.js`).
- `?check=1` invariants come from every module's `check()`; `main.js` merges them into `__check().info.invariants`.
- Ports for builder captures: foundation 7000, world 7001, light 7002, cat 7003, gameplay 7004, audio 7005, lead 7006.

## 4. Content table and hand-off
| Item | Owning skill | Technique / reference |
|---|---|---|
| Island hill: height field, painted rim fading into paper, creek, wooden bridge | `scenewright-procedural` | `worldgen.md`, `scene-assembly.md` |
| Winding sandy path with pebble dabs | `scenewright-procedural`, `scenewright-materials` | path ribbon on terrain |
| 12–16 naive houses + church with spire, scalloped tile roofs, windows, doors, flower boxes, chimneys | `scenewright-procedural`, `scenewright-materials` | `geometry.md`, `scene-assembly.md` |
| Lollipop trees, pines, round bushes with dot dabs, flowers, grass tufts; sway in gusty wind | `scenewright-procedural` | `vegetation.md`, `templates/wind-field.js` (v0.42) |
| Watercolour shading of every surface (granulation, wet edge, pigment swap at night) | `scenewright-materials`, `scenewright-lighting` | `stylized-post.md`, styles.md "Watercolour, picture book" |
| Dusk → night light: sun, sky wash, few real lights, many fake window lights | `scenewright-lighting` | `rigs-night.md` §5, §5b; `units-exposure.md` |
| Lantern light pools, soft lantern shadows while the camera moves | `scenewright-lighting` | `shadows-soft.md` §7b |
| Tone mapping + post chain: watercolour bleed and edge darkening, paper grain, tilt-shift | `scenewright-lighting`, `scenewright-procedural` | `tonemapping-post.md` §8–10; `stylized-post.md` §10 |
| Village paints itself in on start; flowers bloom near the cat; dusk→night blending | `scenewright-procedural` | `reveals-blending.md` §11–12 |
| Lantern ignition and fireflies as a seamless loop / timeline | `scenewright-procedural` | recipe `vfx-timeline-loop` (v0.42) |
| Cat: Blender-built round mesh, simple rig, code colour (ginger tabby, face) | `scenewright-animation`, `scenewright-models` | `rigging` refs, `game-feel.md` (bouncy cartoon) |
| Cat motion: waddle walk, hop with squash/stretch, land, idle breathing, look-around, celebrate; tail spring | `scenewright-animation` | `game-feel.md`, `secondary.md` |
| Input, controller, collision, pickups, save, scripted reels | `scenewright-gameplay` | gameplay refs |
| Follow camera, occluder fade | `scenewright-procedural` | `game-camera.md` §10–12 |
| No hitch the first time each effect appears | `scenewright-procedural` | `perf-scale.md` §9, §14 |
| Footsteps, hop, chime, pickup, ambience, music by state, governor | `scenewright-audio` | `synthesis.md` §4, §8; `music-events.md` §11, §13 |
| HUD, panel (time slider, sound, quality, new game), Start card, lifecycle | `scenewright-director` | `conventions.md`, `runtime.md` |

## 5. Acceptance criteria
- [ ] Reads at a glance as image 1 turned into a little 3D world: a round pastel hill village on paper, a sandy path
  winding up, terracotta roofs, round teal trees, flowers; then the same village at night lit by lanterns and windows.
- [ ] The cat reads as image 2's round watercolour cat (ball body, ears, bead eyes, blush, ginger tabby) and moves like
  a bouncy cartoon, never sliding or floating.
- Acceptance checks for the loop (each a `__check()` invariant, range or gate; `autopilot.md` §2):
  - [ ] `errors = 0` over a 120 s run (`shot.sh` / `frames.mjs` exit 0); `webglContexts = 1`.
  - [ ] `housesOnPath = 0` (no house, tree or lantern footprint over the path ribbon or the bridge);
        `overlaps = 0` (house–house, house–tree, tree–tree trunks).
  - [ ] `lanternsUnattached = 0` (every lantern hangs from its post's arm or an eave, hook within 0.1 m, nothing floating);
        `floatingProps = 0` (houses, trees and posts touch the terrain within 0.05 m).
  - [ ] `catOutOfBounds = 0` and `catInsideCollider = 0` over every reel (the cat never leaves the island or enters a
        collider); `unreachablePickups = 0` (walk probes reach every lantern and fish from the spawn).
  - [ ] `catOccludedFrames = 0` over the reels (camera→cat ray never blocked by an opaque, unfaded mesh);
        `catInFrame = true` every frame of the reels (cat inside the middle 60 % of the frame).
  - [ ] `catVolumeDrift ≤ 0.1` (squash and stretch keep volume: |sx·sy·sz − 1| ≤ 0.1); `catFootSlide ≤ 0.05` m per
        contact.
  - [ ] Night is not day: at `night=1` mean luminance ≤ 0.55 × the dusk frame's and the mean colour leans blue/violet
        (`nightBlueLean = true`); at dusk the palette distance to §2 passes `measure.mjs`.
  - [ ] `pixelsBrighterThanPaper ≤ 0.2 %` (drawn-media rule: nothing brighter than the paper colour of that time).
  - [ ] `litWindowsAtNight ≥ 0.6` of windows at `night=1`; `lightsWithoutFixture = 0`; `selfLitDecals = 0`.
  - [ ] `programsAfterAllLit == programsAtReady` (every shader variant compiled at load: lighting the first lantern, the
        celebration and night never compile a new program); no frame > 100 ms after ready in the reels.
  - [ ] Time from dt: with `?hz=120` and `?hz=60` the cat's position after a 2 s scripted walk agrees within 2 %.
  - [ ] Pause when hidden (`framesRendered` constant for 2 s); reduced motion (no camera shake, softer squash,
        fireflies slower); context loss → restore redraws.
  - [ ] `screenLockedObjects = 0` (`screen-lock.mjs`; only the sky/paper backdrop may declare `followsCamera`).
  - [ ] Every lantern and fish is `InView` in at least one reel frame.
  - [ ] Budget at `?q=low`: ≤ 150 draw calls, ≤ 300 k triangles (`__check().info.render`).
  - [ ] Added after round 2 (critics): `ghostHouses = 0` (no house left half-dissolved while not hiding the cat);
        `houseTiltMaxDeg ≤ 3`, `houseAspectMax ≤ 2.2`, `doorToCatHeight ≥ 1.6`; `panelControlsInside = true`,
        `panelAreaShare ≤ 0.18`; `groundedFlicker = 0`; `shadowMapSize` within the light budget (0 since round 2).
  - [ ] Added after round 3 (world-logic critic): `fishVisible` = 12 − picked (the fish were never drawn in rounds 1–3:
        no module owned their mesh); fish ≥ 8 px tall at 1080p in the follow view; creek water inside its bed.
  - [ ] Sound: peak ≤ −1 dBFS; game mix −16…−19 LUFS; ambience loop RMS within ±3 dB across the seam; two footstep
        variants correlate < 0.5; 20 pickups in 1 s do not clip and do not rattle at a fixed rate.

### 5b. Skill coverage (test of the v0.41 reorganisation; `docs` test plan)
| Skill · file · section | Shown in this demo | Check |
|---|---|---|
| audio `synthesis.md` §4, §8 | Footsteps on sand/grass/wood, pickup, gusty wind loop | `record-sfx.mjs`: LUFS, peak, loop RMS, variant correlation; the user listens |
| audio `music-events.md` §11, §13 | Rapid steps/pickups; music by state, chime from the chord | Rapid pickups do not break up; cue changes on the beat |
| lighting `shadows-soft.md` §7b | Soft lantern shadows while the camera moves | `flicker.mjs` on a walk: no crawl, no jump on stop |
| lighting `rigs-night.md` §5, §5b | Night: few real lights, many fake window lights | `?clay=1` + `__check().light`; night ≠ day |
| lighting `tonemapping-post.md` §8–10 | Tone mapping + purposeful post chain | `measure.mjs` PASS/WARN against §2 |
| procedural `game-camera.md` §10–12 | Follow camera in a diorama frame | walk–stop–turn: no jerk on stop, cat kept in frame |
| procedural `stylized-post.md` §10 | Tilt-shift: play area sharp, far soft | stills + critic |
| procedural `reveals-blending.md` §11–12 | Village paints in; flowers bloom near the cat; dusk→night | walk past: no pop; smooth blend |
| procedural `perf-scale.md` §9, §14 | No hitch on first lantern / night / celebration | `programsAfterAllLit`; fps on the user's laptop |
| director `verify-gates.md` §8, §11–12 | Final checks | gates, lifecycle, motion/sound/interaction |
| v0.42 `templates/wind-field.js` | Gusty wind on trees, flowers, lanterns | frame run: gusts travel across the island |
| v0.42 recipe `vfx-timeline-loop` | Lantern ignition, fireflies | loop seam invisible |
| Skill selection (new descriptions) | Whole build | log which skill each builder loaded |

## 6. Praised (kept across rounds)
- (none yet)

## 6b. Standing decisions and vetoes (paste into every critic and fixer prompt)
- Lantern village at night as a playable diorama; profile light; autopilot (5 rounds, 180 min, checkpoint after round 1) (2026-12-06)
- The village follows reference image 1 (watercolour hill village); the main character is the round cat of reference
  image 2; references from Pinterest, never in the repo, nothing copied from them (2026-12-06)
- Motion style: bouncy cartoon (2026-12-06)
- Time: dusk turning into night (option 3b) (2026-12-06)
- Gameplay as proposed: the cat lights lanterns by touching them and picks up fish; all lanterns lit → the whole village
  glows; never: cat through walls or off the island, houses on the path, floating lanterns, night that looks like day,
  the camera losing the cat behind a house (2026-12-06)
- **Only one variant of the village** — no biome or season variants like demo 09 (2026-12-06)
- Drawn-media rule from the style line: nothing brighter than the paper, no bloom (style line, 2026-12-06)
- Round 1 checkpoint (the user, 2026-12-06):
  - "The camera angle is a bit close": the follow camera is too close — pull it back so more of the village is in frame.
  - "The cat is missing arms": the cat needs arms. Space must make the cat hop (it did not work in round 1).
  - The hop feels like a jelly/slime bounce — an elastic round piece of jelly bouncing, not an inflated ball.
  - Lantern light was wrong: "like a white washed-out area, as if burnt out" — it must look like light.
  - The control panel (bottom right) is broken: controls stick out of the box.
  - Style: cute, like old Soviet animation; the user chose the line of Khitruk's *Winnie-the-Pooh* (1969); the reference
    image is in that style and round 1 did not simulate it right.
- After the autopilot (the user, 2026-12-07): "The cat jitters": the cat jitters, because a jelly oscillation is
  re-kicked before it has finished. The jelly wording only meant the HOP should bounce like jelly rather than like a
  leather ball; the cat's everyday movement should be like a character of the Khitruk Winnie-the-Pooh style the demo
  imitates. So: walk and run = a smooth cut-out cartoon gait (sway, bob, swinging limbs, a function of the step phase,
  no springs kicked per step); jelly only on the hop and its landing; springs are never reset mid-oscillation.
- Second note (the user, 2026-12-07): "something inside the cat sticks out, clearly visible at the forehead" — something
  sticks out of the cat at the forehead. New: after 10 s without any input the cat does random waiting / impatient
  actions (looks around, turns its head to look into the camera, bounces 1–2 times...); one minute after the waiting
  starts with still no input, it goes to sleep with "zzZZ" letters above its head. Any input wakes it.

## 7. Round log
| Round | Changes (built / assumptions) | Measured (target, value, status) | User feedback | Next |
|---|---|---|---|---|
| 1 | 5 parallel builders (world, light+look, cat, gameplay+camera, audio) on the lead's foundation (layout, main) | 0 page errors (only favicon 404s); draw calls 147–258 > 150; programsStable failed in the close view; catFootSlide 0.099 > 0.05; night/dusk luma 0.49, blue lean ok; 0 px brighter than paper; reels light 10/10 and pick 12/12 | camera too close; cat needs arms; Space hop broken (focused hidden Start button ate Space); jelly-bounce hop; lantern light reads as burnt white; panel controls stick out; style → Khitruk's Winnie-the-Pooh | round 2: restyle + the user's notes + failing gates |
| 2 | Restyle to Khitruk's Winnie-the-Pooh: flat gouache paint, wobbly ink outlines, film grain, shadow map dropped for painted shadows; lantern halos + ochre pools; camera 20 m; Space fixed (blur after Start, keys caught first); cat arms + jelly bounce; panel rebuilt; audio jelly boing + woodwind | draw calls 28–46; programsStable 40/39 in reel views (failed 2nd round → ASK_USER); real-key test: Space hops, M toggles, no scroll; critics: style 4/3 (ref 9), night light 7, cat appeal 7 / jelly 4 / readability 4; blind judge prefers r2 over r1 in both views | ASK_USER on programsStable: "do as proposed" (continue, keep the gate) | round 3: ghost house, jelly, cat readability, flatter paint, colour variety, house lean, halos |
| 3 | Clean house cut-away (dissolve, then collapse: no depth, no outline); houses ≤ 3° tilt, h/w ≤ 2.2, six wall colours; per-hue night swap; warm-up into the scene's colour space (three r170 keys programs by output colour space); cat: ginger #cf6a2c, 6.5 Hz jiggle, top lag, round arms; panel-aware framing | all 37 gates pass, programs 25/25; critics unchanged (style 4/3, night 7, jelly 4, readability 4); blind judge prefers r2 in 2 of 3 views (backdrop/island edge smudged, lanterns dot-like) → judge worse; fish never drawn (contract gap) | — | round 4: partial revert of the light module's backdrop/halo changes; fish meshes; round cat at rest; camera 17.5 m |
| 4 | Fish drawn at last (`fish.js`, 2 instanced meshes, flat painted fish with a cream rim; the contract had no visual owner for layout.fish); round-2 sky and lantern halos restored after the round-3 regression, thicker lantern arm and cord; cat rounder at rest, bigger arms, 4 stripes, landing wobble; camera 17.5 m, thin posts/trunks no longer block the cat | draw calls 30–48, shader programs 25/25 in every view, 0 page errors; 40 checks, failing `fishScreenHeightPx` 3.8 px on a 390×844 phone (≥ 8; desktop 8.7–10.4); critic wow 6 (style 6/6, night light 7, cat appeal 7 / jelly 6 / readability 4); blind judge prefers r4 over r2 in 3/3 views | — | round 5 (last): fish size on phone, cat readability vs orange roofs, foreground houses, top-view void, night sky, jelly secondary wobble, HUD tab |
| 5 | Fish 0.54 m, side-on and leaning up, dark outline + cream rim, real grounding check; roofs off the cat's orange, walls toward pastel; painted indigo night sky with soft star dots, frame border gone; lantern arm and cord geometry fixed (their translate calls had been commented out; new `lanternGeomGap`), halos take the strongest ring (stencil, no sum), paper-lantern shape; cat cream+brown outline, contact shadow, upper-body spring (`catJellyLag`), longer arms, tapered stripes; camera pitch 46°, ×0.8 distance on portrait, earlier fades of houses ahead; HUD collapsed to a paper tab (`panelTabShare`) | 43 checks, 0 failing; draw calls 35–55, shader programs 28/28, 0 page errors; fish 41.7 px desktop / 24.7 px phone; critic wow 6 (style 6/6, night light 7, cat appeal 7 / jelly 6 / readability 4); blind judge prefers r5 over r4 in 3/4 views (r4 in night front: warmer amber) | — | STOP (round cap 5); best = round 5 |
| 6 (manual) | Walk/run as a cut-out gait from the step phase, jelly only on the hop (kicks add velocity, landings gated on a real hop); forehead stripes softened (they read as thorns), arm bases pulled inside the body; idle clock and mood (waiting 10 s, asleep 70 s), fidgets, sleep loaf, "z Z Z" letters (flip and spacing fixed by the lead), wake on first input | catPoseJerk walk 0.003 / 0.014, catJellyKicksWhileWalking 0, catInnerPenetration 0 mm, idle and wake checks pass, no page check failing | the cat jitters; jelly only meant the hop; something sticks out at the forehead; idle fidgets + sleep with zzZZ; then approved | README + CHANGELOG |
