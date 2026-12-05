# Scene brief — 11 · Rain at the lantern shop

> Precedence when sources disagree: the user's explicit word > standing decisions (§6b) > style line > target >
> other references > critics > metrics.

## 1. Purpose and profile
- **Purpose:** an interactive hero scene for a web page: a riverside lantern-and-curio shop in an old trading town on a
  rainy night, opened by an intro overlay, with a few things to touch. Built to test scenewright v0.34.0 (the recipe layer and
  the UI-shader catalog lessons) and v0.35.0 (the autopilot review loop) together.
- **Profile:** light (integrated-GPU laptop, 1080p, Chrome).
- **Reference device:** the user's laptop over the LAN; the dev machine (SwiftShader) checks images only.
- **Speed target:** ≥ 30 fps at 1080p with `?q=low`; ≥ 30 fps at `?q=med` is a stretch goal.

## 2. Style and references
- **Style:** stylized realism, "indie game diorama": real proportions and lighting, simplified clean surfaces, no
  photographic detail. The place is a corner of **Hoi An ancient town** on the Bach Dang riverside (layout, shop and
  names invented). **Not** a Japanese temple and not the Japanese covered bridge; not a copy of any scene from the
  studied catalog.
- **Motion style:** calm and living: lanterns sway, rain falls, cloth breathes in gusts; interactions answer quickly
  (≤ 100 ms) with soft springs.
- **Reference photos:** five Wikimedia Commons photos (CC0 / CC BY / CC BY-SA), kept local in
  `director-workspace/demo11/refs/` for observation and palette only, never committed and never shown to blind critics
  as a "target" (critics spot a real photo): a shophouse street by day, the old town at night with lanterns, the Thu Bon
  at night with lantern boats, an assembly-hall front, the riverside row with moored boats.
- **Features of the real place** (from the photos and heritage sources):
  - Shophouses (nha ong): narrow fronts (≈ 4–6 m), deep plots, 1–2 storeys; the upper floor low with a narrow wooden
    balcony and railing on some houses; dark-brown plank doors and shutters, some teal or green louvred shutters.
  - Walls: turmeric-yellow lime wash, mottled and darker toward the foot and under the eaves (damp, mould, patches).
  - Roofs: **yin-yang tiles** (ngoi am duong; rows face up and down alternately, fixed in mortar, ≈ 22 cm tiles) in long
    ribbed rows, **gentle slope, straight ridges**, main and back roofs as two separate pitches; a low tiled pentroof
    over the shop front; old tiles brown-grey with black moss, newer ones terracotta. Shophouse roofs do **not** sweep.
  - **Door eyes** (mat cua): a pair of round carved wooden "eyes" on the lintel above the main door.
  - Assembly-hall gate (hoi quan): grey brick and stone, **green glazed tile** roof with swept corners, red-and-gold
    fascia board, ridge with dragon silhouettes; red lanterns. This is the one swept roof in the scene.
  - Lanterns: silk lanterns, red, white and a few in other colours, round and elongated, hung densely from eave beams
    and from street trees; the lantern shop shows rows of them at its front.
  - Riverside: stone quay wall with steps down to the water, small trees along the quay, paving stones; long wooden
    rowing boats (sampans) with blue, red and green painted strakes and **painted eyes on the bow**; paper flower
    lanterns (hoa dang) floating on the river at night; the far bank (An Hoi) brighter, with a café sign.
  - Night: warm interior light from every shop front, lantern reflections streaking across the water.
- **Written target:** night profile; palette roles: night sky and far town `#13233d`,
  wet stone `#3a3f46`, turmeric wall (lit) `#d8aa3c`, dark timber `#4f3320`, old tile `#5a463a`, new tile `#9c4f32`,
  glazed green tile `#3d7a58`, lantern red `#c63a2e`, lantern white-warm `#ffe2b0`, lantern glow `#ffb55a`,
  far-bank café sign `#ff5aa8`, moss `#3e4f2a`, river (reflections aside) `#0f1c2b`. Shadows lean teal, highlights warm.

## 3. Technical choices
- **Content source:** 100 % code: geometry, every texture (canvas or GPU bake), sound synthesised. No models, photos,
  scans or generated images.
- **Renderer:** Three.js r170 pinned from a CDN, WebGL2, **one WebGL context** for the whole page (the overlay UI is drawn
  by the same renderer or by Canvas 2D).
- **Camera:** limited orbit from the river quay (yaw ±35°, pitch 5–25°, distance 7–14 m, collision with the shop front),
  plus a "Window" view that eases in to the shop window. Buttons: Quay / Window.
- **Audio:** rain bed (on stone, on water, drips from the eaves), distant thunder delayed by the strike's distance, neon
  buzz and CRT hum near the window, a soft chime on interactions. Starts on the Enter button (user gesture).
- **Constraints:** one folder, `index.html` + `js/`, no build step; works offline after the CDN load.
- **Formats:** 16:9 page that also works at 9:16 (short-side lens rule).
- **Review loop:** **autopilot**, round cap 5, time budget 180 min, **no checkpoint after round 1** (the user asked to
  give no steering); state in `LOOP.json`. Cost stated to the user before starting: about 2–3 h and several million
  subagent tokens.
- **Target / gates:** written target above; `measure.mjs` profile `night` with `--palette` from §2; after the first
  round the critics accept, calibrate `SCENE-RANGES.json` from it.

## 4. Content table and hand-off
| Item | Owning skill | Technique / reference |
|---|---|---|
| Row of 4–5 shophouses (the lantern shop in the middle), yin-yang tile roofs with ribbed rows, front pentroofs, balconies, door eyes; quay with steps; far bank silhouettes | `scenewright-procedural` | `geometry.md`, `scene-assembly.md` |
| Assembly-hall gate beside the row: green glazed swept roof, ridge with dragon silhouettes, red-gold fascia | `scenewright-procedural`, `scenewright-materials` | recipe `asian-curved-roof`; `geometry.md` §7 (caps swept with parallel-transport frames) |
| Shutters, counter, quay planks, beams | `scenewright-materials` | recipe `sawn-plank-wood` |
| Turmeric walls with damp foot and eave staining; moss on old tiles; an old street tree on the quay with mossy roots | `scenewright-materials`, `scenewright-procedural` | `weathering.md` §11; recipe `moss-on-limbs`; `geometry.md` §7 tubes |
| Silk lanterns (red, white, a few colours) on the shop front, under eaves and on wires through the tree (sway) | `scenewright-materials`, `scenewright-animation` | recipe `satin-weave`; `geometry.md` §7 wires; `secondary.md` springs |
| Cloth awning flaps and a hanging shop banner (pointer brushes them) | `scenewright-animation` | recipe `wave-equation-cloth-card` |
| Café sign on the far bank (no neon inside the heritage core), one letter flickering, reflected in the river | `scenewright-procedural` | recipe `neon-sign-2d`; `canvas-type.md` §9 |
| Moored sampans with painted bow eyes; floating flower lanterns drifting | `scenewright-procedural`, `scenewright-materials` | `geometry.md`; recipe `sawn-plank-wood` |
| Old CRT TV inside showing a pixel-art boat loop | `scenewright-procedural` | recipes `crt-screen`, `pixel-art-dither` |
| Interior through the window: glass jars, a brass bell and scale dial, a ledger that turns a page on click | `scenewright-materials`, `scenewright-animation` | recipes `stylized-dispersion-glass`, `brushed-anisotropic-fake`, `page-bend` |
| River with rain rings and lantern / sign reflections | `scenewright-procedural` | recipe `ripple-water-reflection` |
| Rain streaks and splashes kept in view | `scenewright-procedural` | `animation-video.md` §7 |
| Distant lightning inside the clouds, sky flash | `scenewright-procedural`, `scenewright-lighting` | recipe `lightning-arc` |
| Warm light shafts from the windows through rain haze | `scenewright-procedural` | recipe `light-beam-laser` (soft beam profile) |
| Foreground bougainvillea / tree leaves at the frame edge | `scenewright-procedural` | recipe `foreground-cutout` |
| Light: lanterns, windows, neon, night sky; shadows | `scenewright-lighting` | `rigs.md` (night exterior), `shadows.md`, `units-exposure.md` |
| Post: bloom, grade (teal shadows, warm highlights), slight fringe | `scenewright-procedural`, `scenewright-lighting` | `stylized-post.md` §13 |
| Intro overlay: shop name set along a curved path with a sparking edge, a liquid-metal Enter button; scan reveal on Enter | `scenewright-procedural`, `scenewright-materials` | recipes `text-on-path`, `spark-fringe-2d`, `liquid-metal-bands`; `reveals-blending.md` §13 |
| Control panel: Rain, Lightning, Sound, View, Quality | `scenewright-director` | `conventions.md` |
| Page lifecycle | `scenewright-director` | `runtime.md` "Page lifecycle", `verify-gates.md` §11 |
| Sound | `scenewright-audio` | `references/synthesis.md`, `templates/sfx-governor.js` |

Recipes not used here (left for a later demo): `chladni-modes`, `stateless-vortex-particles`, `fur-parting`.

## 5. Acceptance criteria
- [ ] Reads at a glance as a rainy night on the Hoi An riverside: turmeric shophouses with yin-yang tile roofs and
  lanterns, the green swept gate, warm lights against a cool wet night, the river alive with rings and reflections.
- [ ] Every touchable thing answers: banner and flaps ripple under the pointer, the ledger turns a page on click, the TV
  changes channel on click with a short glitch, the river rings where clicked.
- Acceptance checks for the loop (each a `__check()` invariant, range or gate; `autopilot.md` §2):
  - [ ] `errors = 0` over a 120 s run (`shot.sh` / `frames.mjs` exit 0).
  - [ ] `webglContexts = 1`.
  - [ ] `roof.normalsDown = 0` (no top-surface normal with y ≤ 0) and `roof.cornerLiftRatio ≥ 2.5` (lift at the corner
        vs at mid-eave: corners sweep, the eave does not; even lift reads as a dish).
  - [ ] `roof.hipSpeckles = 0`: hips covered by caps, no smooth-shaded cell straddling the crease.
  - [ ] Time from dt: with `?hz=120` and `?hz=60` (test hook that drives the loop at that rate) rain fall distance,
        lantern sway phase and cloth phase after 2 s agree within 2 %.
  - [ ] Pause: tab hidden or canvas scrolled out ⇒ `framesRendered` stays constant for 2 s; visible again ⇒ it resumes
        within 2 frames; a still frame is shown, never a blank canvas.
  - [ ] Reduced motion (emulated `prefers-reduced-motion`): `lightningStrobe = false` (a soft sky glow instead of flashes),
        `reveal = 'instant'`, `rainSpeedScale ≤ 0.3`, cloth springs stiffer; the scene still lives.
  - [ ] Context loss (`WEBGL_lose_context` lose → restore): `contextRestores = 1` and the next frame's mean luminance is
        within 10 % of the frame before the loss.
  - [ ] `resolutionMismatch = 0`: every shader resolution uniform uses buffer pixels (DPR 1 and 2 both checked).
  - [ ] `sweptRoofs = 1` (only the gate sweeps; every shophouse ridge is straight) and `doorEyes ≥ 4`.
  - [ ] `neonUploadsPerSec ≤ 12` (only the dirty rectangle of the flickering letter is redrawn).
  - [ ] `crtBufferPixels ≤ 0.4 M`; `reflectionScale = 0.5`.
  - [ ] `rainInViewFraction ≥ 0.85` (rain drops alive inside the view frustum, not spread around the camera).
  - [ ] `textGlyphAngleBuckets ≤ 64` for the curved title.
  - [ ] Lightning: mean interval 10–25 s with `?seed=` fixed; at a flash ≤ 2 % of pixels clip; thunder starts
        `distance / 343 m/s` ± 0.1 s after its flash.
  - [ ] Budget at `?q=low`: ≤ 200 draw calls, ≤ 600 k triangles (`__check().info.render`).
  - [ ] Sound: no clip (peak ≤ −1 dBFS), no echo (no repeat of a sound within 150 ms of itself), thunder louder than the
        rain bed by 6–12 dB.
  - [ ] Added after round 1 (world-logic critic): hanging lanterns 0.3–0.8 m tall near the camera (`lanternHeightMax ≤ 0.8`);
        `lanternsUnattached = 0` (each within 1.5 m of an eave, rail, wire or branch, with the wire drawn);
        `lanternColdShare ≤ 0.2` (teal/blue/pink/purple lanterns); `beamsWithoutSource = 0` (each light shaft starts at a
        lit window or lantern); `wetGroundDelta ≥ 0.05` (rain on vs off changes the ground's mean luminance by ≥ 5 %);
        `rippleRingsVisible > 0`; `sampanLength` 5–8 m; `rainDepthRatio ≥ 2` (near streaks ≥ 2 × far ones on screen).
  - [ ] Added after round 2 (world-logic critic): `sampanYawMaxDeg ≤ 15` (moored parallel to the quay) and
        `boatQuayOverlaps = 0`; `distinctFacadeShare ≥ 0.5` (distinct ground-floor fronts / fronts); `reflectionGainMax ≤ 1`
        (a reflection is never brighter than its source); `identicalJarsPerShelf ≤ 20`.
  - [ ] Added after round 3 (world-logic critic): `facadeQuadsOutside = 0` (every window/shutter quad inside its wall and
        facing with it); `boatsWithoutRope = 0` (each moored boat tied to a bollard or ring); `lanternPairsIntersecting = 0`;
        `gateRidgeRatio ≤ 1.5` (gate ridge vs the neighbouring shophouse ridge; Hoi An hall gates are taller than houses).
  - [ ] Added after round 4 (world-logic critic): `lightsWithoutFixture = 0` (every emissive/light source has a lantern,
        lamp or window within 0.5 m); `interiorHeightMismatch ≤ 0.3` m (the shop's ceiling seen through the window matches
        the ground storey seen from the quay); `shutteredUpperHouses ≥ 3` (wooden shutters on the upper floors).
  - [ ] Added after round 5 (the user, after hand-over): `screenLockedObjects = 0`: with the camera turned 15°, nothing
        but objects marked `userData.followsCamera` keeps its place on screen (the foreground leaves had been parented
        to the camera and stayed glued to the top corners).
  - [ ] Added after round 6 (the user): `farBankSignInView = true` in the far-bank view; `selfLitDecals = 0` (painted
        details use lit materials); `beamsCrossingFacade = 0`; `minOrbitDistance ≤ 3.5` m (close looks at moss and silk).
  - [ ] Added after round 8 (the user): `waterInsideHulls = 0` (each floating hull cuts its waterline footprint out of
        the river surface; a boat displaces the water, its inside is dry).
  - [ ] `measure.mjs --profile night` PASS on the Quay and Window views, with rain on and off.
- [ ] No page errors in a long run of 60–120 s.
- [ ] Speed target met on the reference device (the user measures with `?hud=1`).
- [ ] Clay render (`?clay=1`) shows no lighting or shadow bugs.
- [ ] No overlapping or floating objects; the camera never sees through the shop front or the gate.

## 6. Praised (kept across rounds)
- Round 6, the user: the sound; the rain (rings on the river, splashes and drops); the assembly-hall gate's
  3D design and its curved roof; the puddle reflections on the street; the lightning flash lighting the dark scene.
  Re-check: `record-sfx.mjs` levels unchanged; rain and gate frames compared with round 6; `wetGroundDelta`.

## 6b. Standing decisions and vetoes (paste into every critic and fixer prompt)
- The user gives no steering on content or taste for this demo; Claude chose the subject and every look decision from
  the skills.
- Everything is made in code; no models, photos, scans, AI images or video.
- Not a Japanese temple and not a recreation of any scene or component from the studied catalog; the studied source is
  never named in the repo.
- The user asked for Hoi An's own character, checked against reference photos.
- Page interface text in English; in-world signage may use invented Vietnamese words with full diacritics (tests the
  curved-text glyph path).
- Keep the old CRT TV in the shop (a family shop's old set) and multicolour silk lanterns as in Hoi An, with warm colours dominant (critic suggestions to drop them overruled, round 1).
- The user, after round 6: the far bank and its café sign must be visible — the camera must be able to
  turn toward them (the bank sat behind the camera's ±35° orbit: a layout bug); the liquid-metal button must read as
  metal, not as moving curved bands; no light shaft that has no visible source or cuts across a facade; moss and the
  silk weave must be seeable up close; painted details (the boat eyes) obey light and shadow, never self-lit.
- Review loop: autopilot, 5 rounds, 180 min, no checkpoint; deliver the best round, not necessarily the last.

## 7. Round log
| Round | Changes (built / assumptions) | Measured (target, value, status) | User feedback | Next |
|---|---|---|---|---|
| 9 (manual) | User: water showed inside the boats (hull bottoms below the river plane): the water shader cuts each hull's footprint | 53/53 | user note | — |
| 8 (manual) | User: the title's double diacritics split off (Georgia lacks them): Vietnamese-covering font stacks, grapheme split | — | user note | — |
| 7 (manual) | Far-bank view and ±160° orbit, chrome Enter button by reflection, shafts removed, lit boat eyes, moss and silk up close, far bank rebuilt | 52/52 | user notes | — |
| 6 (manual) | User found the foreground leaves glued to the screen corners: bougainvillea now fixed in the world, spilling over both ends of the lantern shop's balcony rail; new gate `screenLockedObjects` | see gates round 6 | user note | — |
| 5 | Focal grade on the lantern shop, cloud-base town glow, lights within 0.5 m of fixtures; upper shutters, wider gate with studded doors, figures and a bicycle, quay stone courses; rain alpha +22 %, pavement streaks, reflection ripple | 47/47, 0 errors; measure 0/0/1 WARN; judges: round 5 better (quay, window); critic wow 7.3 | (autopilot) | STOP: round cap; deliver round 5 |
| 4 | Partial revert of rain and reflections (round-2 length, gain ≤ 1, rain −40 %, cool tint); gate plaque "HỘI QUÁN", ridge highlights, lime pillars; jade glaze and gilt fascia; ropes and bollards, varied hulls; lantern de-overlap; tighter lower camera, gate rim, soft pools, counter accent; warm window in the intro veil | 44/44, 0 errors; measure 0 WARN; judges: round 4 beats rounds 2 and 3 (quay) and round 3 (window); critics wow 7 (shapes 7, composition 6.5, light 7.5) | (autopilot) | Final round: focal point on the lantern shop, upper shutters, gate body, window counterpoint, rain vs sky, figures on the quay |
| 3 | Facade depth (eaves, rafters, recessed windows), distinct fronts, tree lanterns on 3 wires, double-eave gate with pillars, Hoi An sampans parallel to the quay with eyes, varied jars, TV forward; teal height fog, stronger bloom, gate light, shop-front spill pools, cooler window fill, darker sky; 2× rain, thin rings, capped reflections, softer shafts; warm-gold Enter, CRT black lift | 40/40 invariants, 0 page errors; measure night 0 WARN; judge: quay prefers round 2 (rain curtain, weak reflections), window prefers round 3; critics wow 6 (shapes 6, composition 6, light 7), all betterThanBefore | (autopilot) | Partial revert: reflections back to round-2 length and strength (gain ≤ 1), rain −35 %; then foreground, tree rim, gate contrast, stray panel, ropes, lantern overlap, intro backdrop |
| 2 | Fixers on all five owners: brighter fill and rim, reframed quay camera (gate in frame), clouds and grade; open lit shop fronts, tile seams, 145 lanterns on wires, Hoi An sampans; code-built night env for wet ground and puddles; long reflections, rings, sourced soft shafts, depth rain; smooth liquid-metal Enter, lighter veil | 35/35 invariants, 0 page errors; measure night 0 WARN; judge: newer better (quay and window); critics wow 6 (shapes 5, composition 6, light 6) | (autopilot) | Fix: facade depth and variety, eaves; tree lanterns thinned; rain visibility, thin rings; haze and bloom; gate presence; sampans; reflection gain; pavement spill; window depth |
| 1 | First build by 5 builders on disjoint modules (core, town, materials, fx, ui) | 27/27 invariants; 2 page errors (hz runs); measure night 0/0/1 WARN; critics wow 5 (shapes 4, composition 5, light 5) | (autopilot) | Fix: exposure and readability of facades, roofs, boats; river reflections and rings; soft sourced light shafts; wet ground; lantern wires, palette, sizes; gate in frame; rain; Enter button |
