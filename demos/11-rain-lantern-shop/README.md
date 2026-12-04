# 11 · Rain at the lantern shop: a Hoi An riverside night, built by the autopilot loop

A rainy night on the riverside street of Hoi An ancient town: a row of turmeric-yellow shophouses with yin-yang tile
roofs and silk lanterns, the lantern-and-curio shop "Tiệm Đèn Lồng Hoài Phố" in the middle, a Chinese assembly-hall gate
with a green glazed swept roof, a street tree hung with lanterns, sampans with painted bow eyes moored on the river, a
café sign across the water. It opens with an intro overlay (title set on a curved path with a sparking edge, a
liquid-metal Enter button), then the scene; you can look around and touch things in the shop.

Everything is code: geometry, every texture (canvas and GPU bakes), the night environment, rain, water, sound. No
models, photos, scans or generated images.

The demo tests two things together:
- **The recipe layer and the UI-shader catalog lessons (scenewright v0.34.0):** 16 of the 21 recipes are used (curved roof, CRT,
  pixel-art dither, light beam, lightning, neon sign, text on a path, spark fringe, ripple water, foreground cut-out,
  sawn plank wood, satin, liquid-metal bands, stylized dispersion glass, brushed metal, moss, wave-equation cloth, page
  bend), plus the page lifecycle, Canvas 2D type and post-filter references.
- **The autopilot review loop (scenewright v0.35.0):** five rounds ran without the user's notes, from build to hand-over
  (`CHANGELOG.md`). The user only approved the brief and asked for Hoi An's own character, checked against photos.

Brief and acceptance checks: [SCENE-BRIEF.md](SCENE-BRIEF.md). Review rounds: [CHANGELOG.md](CHANGELOG.md).

## Made by the autopilot loop, not by review rounds with the user

Unlike demos 01–10, where the user looked at every round and gave notes, this demo was built and revised by the closed
review loop of `scenewright-director` (`plugin/scenewright/skills/scenewright-director/references/autopilot.md`) with **no notes from the user between
rounds**:

- **What the user decided:** only the brief. Claude proposed the subject; the user approved it, asked that Hoi An's
  own character be checked against reference photos, and started the loop. Every look decision after that came from
  the skills, the critics and the loop's rules.
- **How each round ran:** five builder or fixer agents, each owning disjoint files under a written module contract;
  then hard gates in a browser (every acceptance check in `SCENE-BRIEF.md` §5 as a `__check()` number), `measure.mjs`,
  a blind regression judge per view, and three or four fresh critics on contact sheets, one of them a world-logic
  critic whose findings became new acceptance checks (27 at round 1, 47 at round 5).
- **Who decided "next round":** `scripts/loop.mjs`, from the recorded gates, critic scores and the judge's verdict.
  Agreed limits: 5 rounds, 180 minutes, no checkpoint after round 1. It stopped at the round cap after 172 minutes and
  delivered round 5, the best one.
- **Cost:** about 5.5 M subagent tokens over the five rounds (builders ≈ 1.2 M in round 1; each fix round 0.6–1.2 M
  including critics), plus the lead session.
- **What the loop could not judge** and the user still has to check: the frame rate on a real laptop GPU, how camera,
  cloth and interactions feel in motion, how the sound sounds, whether the mood lands. Low-severity defects can also
  survive every round, and some bugs only show in motion: after hand-over the user found that the foreground leaf
  cut-outs were glued to the screen corners (parented to the camera). Critics judging stills had rated them a minor
  look issue. The user's notes then found more that the loop had missed (the far bank unreachable by the camera, a
  button that did not read as metal, a sourceless light band, self-lit boat eyes, split Vietnamese diacritics, water inside the boats); rounds 6–9 are manual rounds
  (`CHANGELOG.md`).

What the loop got right and wrong, and what it taught the skills, is in [CHANGELOG.md](CHANGELOG.md).

## Run

Serve the folder over HTTP and open `index.html` (ES modules do not load from `file://`):

```bash
cd demos/11-rain-lantern-shop
python3 -m http.server 8000 --bind 127.0.0.1
# open http://127.0.0.1:8000/
```

Three.js r170 is loaded from jsDelivr.

| Interaction | |
|---|---|
| Enter | starts the sound and reveals the scene |
| Drag / wheel | orbit around the quay view (turn ±160° to face the river), wheel zooms toward the cursor down to 3 m |
| Click the TV | changes channel with a short glitch |
| Click the ledger | turns a page |
| Pointer over the banner and awnings | the cloth ripples |
| Click the river | a ripple ring |
| Controls panel | Rain, Lightning, Sound, View (Quay / Window / Far bank, `V` cycles), Quality |

| Parameter | Effect |
|---|---|
| `?q=low\|med\|high` | quality tier (default `med`) |
| `?view=quay\|window\|far` | start view (`far`: from the quay edge across the river to the café sign) |
| `?rain=0`, `?lightning=0`, `?sound=0` | turn them off |
| `?reduced=1` | reduced motion (also follows `prefers-reduced-motion`): no lightning strobe, instant reveal, slow rain |
| `?skipIntro=1` | skip the intro overlay |
| `?hud=1` | fps, frame time, draw calls, triangles, DPR |
| `?clay=1` | grey clay materials for judging light and shapes |
| `?seed=` | layout and lightning seed (default 11) |
| `?gov=0`, `?dpr=` | resolution governor off; DPR cap override |
| `?manual=1` + `window.__renderAt(t)`, `?hz=60\|120` + `window.__step(s)` | test hooks; `window.__check()` reports every acceptance number, `window.__lifecycle` simulates hidden tabs and context loss |

## Files

| File | What it builds |
|---|---|
| `index.html` | page, import map, overlay containers |
| `js/main.js` | renderer, one WebGL context, loop on dt, lifecycle (pause, still frame, reduced motion, context loss, dispose), camera and views, lights, night sky, fog, post chain, panel, HUD, `__check` |
| `js/town.js` | shophouses, yin-yang tile roofs, pentroofs, shutters, door eyes, shop interiors, the assembly-hall gate, quay and steps, tree and wires, 116 lanterns, sampans and ropes, figures, far bank |
| `js/materials.js` | every surface in code: turmeric lime wash, clay and glazed tiles, timber, wet stone with puddles, silk, glass, brass, lacquer and gilt, hull paint; a code-built night environment for reflections |
| `js/water.js`, `js/rain.js`, `js/beams.js`, `js/lightning.js` | river with planar reflection and rain rings, depth rain and splashes, soft window shafts and pavement streaks, distant lightning |
| `js/screens.js`, `js/cloth.js`, `js/intro.js`, `js/audio.js` | CRT TV with a pixel-art loop, café neon sign, wave-equation cloth and the page bend, the intro overlay, synthesised sound |

## Tools

`tools/gates.mjs` runs every acceptance check of `SCENE-BRIEF.md` §5 in a headless browser and writes `gates.json`
(the hard gates of the review loop) plus the frames it captured; `tools/screenlock.mjs` is its screen-lock probe.
Serve the folder, then run with the toolkit's environment (`plugin/scenewright/skills/scenewright-director/scripts/README.md`):

```bash
TB_PLAYWRIGHT_DIR=... TB_CHROME=... node tools/gates.mjs http://127.0.0.1:8000/ /tmp/demo11-gates
```

## Measured (dev machine, software rendering, images only)

At `?q=low`, 960×540: 181 draw calls, 445 k triangles, 1 WebGL context, 0 page errors; all 53 acceptance invariants pass
(`SCENE-BRIEF.md` §5); `measure.mjs --profile night`: 0 WARN on the window and dry views, 1 WARN (palette spread 18.7
vs 18) on the rain view. **Frame rate is not measured yet**: it needs the integrated-GPU laptop (`?hud=1`).

## Credits

Visual features of Hoi An were observed from five Wikimedia Commons photos (CC0, CC BY 2.0, CC BY 4.0, CC BY-SA 2.0)
kept outside the repository; nothing from them is copied into the demo. Three.js r170 (MIT) is loaded from jsDelivr.
