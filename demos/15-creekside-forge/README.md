# 15 · Creekside Forge

![The blacksmith's shed at dusk in the rain, the forge glowing](screenshot.jpg)

A small, empty blacksmith's shed on a forest creek at dusk in light rain, the forge still glowing. You can orbit the
scene, walk along the bank, and click an object to look at it up close. The scene is realistic and physically lit:
lights in real units, an overcast dusk sky, and the forge as the one warm source. It tests the materials and checks
added in scenewright v0.42 on objects that are hard to fake:

- **Hammered copper kettle:** one round facet per blow, one glint per facet, patina in the recesses.
- **Damascus knife:** flowing etched layers in grey steel, light layers bright and smooth, dark layers matte.
- **Crackle-glaze tea bowl:** a crack network in generations, seen slightly below the glaze.
- **Opal ring:** play of colour in separate patches that flash as the view turns.
- **Motorbike fuel tank:** metallic flake paint, with chips at the edges.
- **Anvil:** a face polished by use, with fine scratches thinner than a pixel.
- **Bench:** cup rings, and tools with rust spreading from their joints.
- **Door:** paint peeling in bands of constant width.
- **Boulder:** raymarched granite with moss.
- **Mud bank:** dried crust with cracks in generations.
- **Creek:** rain rings and a duck with a Kelvin wake.
- **Stone trough:** caustics on its floor.
- **Forge:** heat haze and light spilling onto the wet ground.

Everything is generated in code: shapes, textures (baked on the GPU or in workers at load), sky, light, water, rain,
vegetation and sound. The only external file is Three.js r170 from a CDN. Built with scenewright v0.42.0:

- six builders worked in parallel on disjoint files;
- an autopilot round 1 with a stop for the user;
- four manual fix rounds on the user's and critics' notes (`CHANGELOG.md`).

Profile: light (integrated-GPU laptop, 1080p).

## Run

```bash
cd demos/15-creekside-forge
python3 -m http.server 8000
# open http://localhost:8000/
```

Click **Enter with sound** or **Enter quietly**. The panel (top right) changes rain, forge, time of day, view, inspected
object, sound and quality.

| Input | Action |
|---|---|
| drag / right-drag / two fingers | orbit / pan / pan and zoom |
| wheel, pinch | zoom |
| **WASD** / arrows, **Q** / **E** | move the orbit target along the bank / turn |
| **V** | switch orbit and walk (eye height, inside the walkable area) |
| click an object | inspect it up close (macro orbit and its own small light rig); **Esc** leaves |
| **1**–**0** | jump to a fixed view |
| **R** / **F** / **N** | rain on/off / forge lit/cold / dusk ↔ night; **[** **]** step the time of day |
| **M** | sound on / off |
| **P** | show / hide the panel |
| **H** | performance HUD |

Walk mode has eye adaptation. Stepping from the lit shed into the night it is dark at first, then clearer after a few
seconds. Looking out from beside the forge, the night outside reads black.

## URL parameters

| Parameter | Meaning |
|---|---|
| `?view=<name>` | start at a fixed view: `hero` (default), `shed`, `shedOut`, `creek`, `mud`, `boulder`, `trough`, `door`, `bench`, `anvil`, `tank` |
| `?inspect=<id>` | start inspecting `kettle`, `knife`, `bowl`, `ring` or `tank` |
| `?rain=0\|1`, `?forge=0\|1`, `?dusk=0..1` | lock the weather, the fire, the time of day (0 dusk, 1 night) |
| `?q=low\|med\|high` | quality tier (default: picked from the GPU); `?qset=key:value,...` overrides one setting |
| `?ae=0` | no eye adaptation (fixed exposure) |
| `?clay=1` | clay render (light and shape only) |
| `?diag=gray` | strict grayscale materials (light check) |
| `?diag=march&view=boulder` | the boulder's raymarch counters (also `boulderClose`, `boulderGraze`, `boulderKnob0`, `boulderKnobMax`) |
| `?check=1` | in-page checks in `__check()` |
| `?manual=1` | no self-running loop; frames come from `__renderAt(t)` |
| `?reel=walk` | scripted walk along the bank |
| `?ui=0`, `?panel=0\|1` | hide the panel / start with it folded or open |
| `?audio=0`, `?audiomeasure=1` | no sound / offline loudness of the mix |
| `?seed=<s>` | layout seed (default `creekside`) |

## Files

```
index.html          canvas, import map (Three.js r170), start card
js/main.js          boot order of the modules
js/core.js          the shared ctx, renderer, quality tiers, frame loop, warm-up, HUD, __check / __renderAt / __setCamera
js/layout.js        the seeded layout every module reads: terrain, creek, shed, props, heroes, trough, boulder, views
js/terrain.js       ground, creek bed and banks, wet zones and puddles; world/ground-*.js bake the ground layers
js/vegetation.js    spruces, alders, reeds, cattails, grass, ferns; gusts with recoil (lib/wind-field.js)
js/boulder.js       the raymarched granite boulder with moss (world/boulder-shader.js), march diagnostics
js/mudbank.js       dried mud crust with crack generations, wet gradient to the water
js/water.js         creek: mirror reflection, Fresnel, rain rings, dark water under the banks (water/common.js)
js/rain.js          rain streaks, eave drips, splashes, clipped by the roof
js/trough.js        stone trough, spout and falling stream, water drawn by refraction, caustics on the floor
js/duck.js          the duck and its Kelvin wake
js/shed.js          timber frame, plank walls, corrugated roof, floor, soot (shed/*.js bakes)
js/shedprops.js     anvil, bench with cup rings, door with peeling paint, tools, quench bucket
js/heroes.js        the five hero objects: heroes/kettle.js, knife.js, bowl.js (crack-worker.js), ring.js, tank.js
js/lights.js        sky and sun in lux, shadows, bounce inside the shed, eye adaptation
js/sky.js           overcast dusk sky dome, rain haze, reflection env map (look/*.js)
js/forge.js         coals, glow, forge light and its spill out of the opening, heat haze, steam
js/post.js          tone mapping, bloom, heat-haze distortion, pixel meters used by the checks
js/camera.js        orbit and walk camera, collisions, fixed views
js/inspect.js       inspect mode: framing per object, macro orbit, the small light rig
js/ui.js            panel, inspect overlay, keyboard shortcuts
js/audio.js         rain on roof and water, creek, forge roar, a distant hammer, the duck (audio/*.js), loudness meter
js/lib/*.js         copies of scenewright templates: matcore, pbr-bake, light-units, lighting-rig, physical-values, wind-field
SCENE-BRIEF.md      the brief, module contract, standing decisions, acceptance checks and round log
```

## Measurements (dev machine: software rendering, images only)

| | Value |
|---|---|
| Draw calls | 86–226 by view (budget 250) |
| Triangles | 334k–516k (budget 600k) |
| In-page checks | 64 over 31 views, all passing |
| Boulder raymarch counters (non-finite, exhausted, overshoot) | 0 in all five boulder views |
| `?diag=gray` | `nonGrayPx` 0, `nanPx` 0 |
| Loudness of the mix, rain and lit forge | about −17.5 LUFS in the shed, −21 LUFS in the overview |

Checks that hold on every build include:
- every object the layout places has a visible mesh;
- no floating or overlapping props;
- rust only on iron and steel;
- no electric lights, and nothing modern but the tank;
- rain rings only on water, and no rain under the roof;
- the duck's wake half-angle is 17–22°;
- the forge light on the floor, lit against cold, is above 3×;
- the forge light never leaks through the closed walls;
- the sky stays darker than the forge core;
- the eye adaptation converges.

The user saw the scene on a real GPU during the review rounds. The frame rate on the reference laptop has not been
measured; open with `?hud=1` to read it.

## Credits

All content is generated in code; no image, model, scanned texture or sound file is used.

- **Three.js** r170 (MIT), loaded from jsDelivr.
- **Code:** written for this demo and for scenewright (MIT); `js/lib/` holds copies of the scenewright templates. Parts
  are adapted from two MIT projects, with licence texts in the repository's `THIRD_PARTY_NOTICES.md`:
  - [glsl-studies](https://github.com/gokayfem/glsl-studies) by Gökay Aydoğan: `js/lib/wind-field.js` and
    `hierCracks()` in `js/lib/matcore.js` are adapted from it. The rain rings and Kelvin wake (`js/water/common.js`),
    the boulder's raymarch rules (`js/world/boulder-shader.js`) and the mud cracks (`js/world/ground-layers.js`) follow
    the scenewright recipes adapted from it.
  - [papertrails](https://github.com/xikhar/papertrails) by Shikhar: ideas of its sound engine, re-implemented in
    `js/audio/sfx-governor.js`.
- **Reference images:** none. The look was written down as a list of features of the real things (`SCENE-BRIEF.md` §2).
- **Fonts:** none are loaded; the page uses the system's fonts.
