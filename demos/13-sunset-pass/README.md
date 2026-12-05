# 13 · Sunset Pass

A small 2.5D action game in two levels, rendered as a **pixel diorama**: an orthographic camera snapped to texels,
a low internal resolution with a sharp-bilinear upscale, mild Bayer quantise, a miniature blur at the frame edges and
toy-like characters built from instanced block parts.

- **Level 1, Sunset Pass** (late golden hour): one road from a valley gate over a wooden bridge, past a ruined
  watchtower and up switchbacks to a temple courtyard, where a stone golem guards the gate.
- **Level 2, Moonlit Garden** (night): a ferry quay, a moss meadow framed by bands of plume flowers, a reed causeway
  along a pond with the moon's reflection, the **Hedge Walk** (a narrow lane of traps whose verges are hedges, stone
  walls or water, so every trap must be timed or rolled through), lavender terraces and a garden island with a
  cottage; the courtyard is guarded by the **Moss Warden**, who also throws thorn pods that grow into bramble patches.

The hero carries up to **three skills** (first in, first out): sword (strongest per hit, short reach), bow (arrows lose
force and fall after ~11 u) and three staff spells (fire ball, ice ball, whirlwind: weakest per hit, longest range,
0.6 s / 0.45 s cast). Monsters drop coins (1 point each), skill orbs (taken with **F**), power (up to 4 stacks; at 4
every attack also rings around the hero) and potions. Each monster kind has weaknesses and resistances, so each skill
family is the best answer to some of them; hitting with a different skill within 2 s adds a **weave** bonus. Staff
spells also burn (2 s), slow or push monsters (never bosses; effects refresh, never stack). Each boss appears only when
the hero enters its room, and the room's exits seal until the boss falls.

Everything is generated in code: geometry, texel-art textures, light, sound and music, the pixel font and icons. The
only external file is Three.js r170 from a CDN. Built to test scenewright v0.37.0 (pixel diorama line, pixel font and HUD,
texel-art textures, instanced-part characters, the 2D gameplay sections); its lessons went into scenewright v0.38.0
(`CHANGELOG.md`). Profile: light (integrated-GPU laptop, 1080p).

## Run

```bash
cd demos/13-sunset-pass
python3 -m http.server 8000
# open http://localhost:8000/            (level 1, then level 2)
# open http://localhost:8000/?map=level2 (level 2 directly)
```

Click the title card to start (it also enables sound).

| Input | Action |
|---|---|
| **WASD** | move (camera-relative) |
| mouse | aim; **left click** fires the active skill toward the cursor |
| **1 / 2 / 3** | fire that slot's skill toward the hero's facing (soft aim assist); hold to repeat |
| **Q / E** | pick the active slot for the mouse |
| **Space** | roll (i-frames; rolling also passes through traps) |
| **F** | take a skill orb (the prompt says which slot it replaces) |
| **Esc** | pause |
| wheel | zoom toward the pointer |
| touch | virtual stick, buttons for slots 1–3, TAKE and ROLL, zoom buttons |

## URL parameters

| Parameter | Meaning |
|---|---|
| `?map=level2` | start in level 2 (`?map=sandbox2`: the level-2 object test area) |
| `?view=<name>` | fixed view; level 1: `start`, `bridge`, `tower`, `boss`, `goal`; level 2: `landing`, `meadow`, `causeway`, `pond`, `hedge`, `terraces`, `garden`, `boss`, `goal`, `overview` |
| `?cp=0..3` | start at a checkpoint |
| `?god=1` | the hero takes no damage |
| `?hud=1` | performance HUD (fps, frame times, resolution, draw calls) |
| `?clay=1`, `?nodof=1` | clay render; no miniature blur |
| `?seed=<s>` | seed for monsters and drops |
| `?reel=<name>` | scripted runs through the real input path: `walk`, `fifo`, `skills`, `cover`, `traps`, `boss`, `balance`, `campaign` (level 1 → level 2); results in `__check().gameplay.reel` |
| `?manual=1` | no self-running loop; frames come from `__renderAt(t)` |
| `?check=1` | in-page checks in `__check()` |
| `?title=0` | skip the title card |

## Files

```
index.html        canvases, import map (Three.js r170), loading line
js/main.js        boot, map selection, frame loop, URL flags, __check / __renderAt / reels hook-up
js/render.js      pixel-budget targets, texel-snapped camera, post chain (AO, mist, tilt-shift, bloom, quantise, upscale, hero x-ray)
js/look.js        palette, texel layers, the world material with per-vertex layer / roughness / sway / emissive
js/world.js, worldmesh.js   level 1 road, terrain chunks, props, obstacles, traps, checkpoints
js/l2/            level 2: layout (l2-level.js), light, ground, plants, trees, garden, water, texels; sandbox
js/actors.js, kits-monsters.js   instanced part kits and poses for the hero, the monsters and both bosses
js/game.js, skills.js, projectiles.js, drops.js, pickups.js   hero, skills (FIFO), power, weave, weaknesses, drops
js/monsters.js    AI (senses, alerts, attack tokens), encounters, golem and Moss Warden
js/traps.js       spike plates, fire vents, swinging log, rolling boulders, bramble patches
js/hud.js, screens.js, touch.js   pixel HUD, title / pause / death / level / result cards, touch controls
js/audio.js       synthesized sound effects, ambience and music
js/reels*.js      scripted runs (bots) used by the checks
js/lib/           copies of scenewright templates: pixel-font.js, texel-textures.js, game-core.js, sfx-governor.js
SCENE-BRIEF.md    the brief, standing decisions, acceptance checks and round logs
```

## Measurements (dev machine: software rendering, images only)

| | Level 1 | Level 2 |
|---|---|---|
| Internal target at 1080p | 640×360 (texel 3 device px) | same |
| Draw calls, busiest play frame | ~80 | 109–113 |
| Triangles, busiest play frame | ~230k | 391–404k (combo trap stretch) |
| Bot run, deaths (median of 3) | 0–3 | 2–3 |
| Page errors over 120 s | 0 | 0 |

Acceptance checks that hold on every build: no projectile through an obstacle, no trap hit while rolling, no
monster inside an obstacle, the hero never outside the corridor; in level 2 no trap can be walked around
(`trapBypassable` = 0, with a positive control that opens a gap along each verge and must be caught), no lamp off the
paths, no plant on the road, no floating prop. Frame rate on the reference laptop has not been measured by the
reviewer; open with `?hud=1` to read it.

## Credits

All content is generated in code. Three.js r170 (MIT) is loaded from jsDelivr. The pixel pipeline, pixel font and
texel textures come from the scenewright skills (adapted from an isometric tower-defense case study and older 2D game studies,
rewritten). Level 2's mood was studied from two screenshots of a published game, kept locally and not distributed;
no character, interface, logo, layout or texture was taken from them.
