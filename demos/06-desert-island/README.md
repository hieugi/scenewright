# 06 — Desert island

A realistic browser scene (Three.js r170, WebGL2), **100 % generated in code**: no model, texture, image or audio file.
A small deserted island in a tropical sea, seen from a fixed camera offshore. Two coconut palms, wild bushes, a sand
beach with waves breaking on the shore, shipwreck debris, a small campfire, and a castaway sitting on a driftwood log
by it with their back to the viewer. Buttons switch time of day (night, dawn, noon, sunset, dusk) and weather (sunny,
clear, light wind, strong wind, tropical storm, rain, overcast); sea, surf, palms, bushes, fire, creatures and the
castaway all respond. Profile **light**: an integrated-GPU laptop at 1080p.

Rounds 1–3 used a relightable impostor baked from a user-supplied 3D scan for the person, so the scene had to stay
local. Round 4 rebuilt the castaway in code and the demo became publishable. Review rounds and the skill changes each
one caused: [CHANGELOG.md](CHANGELOG.md).

## The castaway (built in code at page load)

- Signed distance field of about 70 primitives (round cones and ellipsoids: pelvis, glutes, abdomen, chest, shoulder
  blades, neck, cranium, face, ears, thighs, knees, calves, feet, arms, palms, two-segment fingers, thumbs) blended with
  a smooth minimum, in the seated pose itself (knees up, arms round the shins).
- Clothes and hair are **shells of the full body field** pushed outward and cut at hems: an untucked, frayed T-shirt,
  trousers rolled to mid-shin with a cuff, short hair. Which garment covers a point is decided by the nearest primitive
  group (torso / leg / foot / neck / head) plus hem lines in metres, so no skin shows where two blended parts meet.
- Surface nets over a narrow band (only blocks near the surface are evaluated), every vertex projected back onto the
  surface, normals from the field gradient, ambient occlusion from sampling the field along the normal (arms shade the
  knees, the log shades the seat), colour and roughness from region rules (sun-faded shoulders, sweat along the spine,
  sand on the cuffs and feet, stubble).
- Three skinned meshes (body, left arm, right arm) on one skeleton known by construction (VRM bone names). The arms are
  separate meshes because they leave the knees; one blended surface would stretch a web between them. Skin weights come
  from the distance to each bone's primitives (joints blend over ~1.4 cm), hair follows the head only.
- Built in a Web Worker while the rest of the island loads (~1–1.5 s on the dev machine's CPU); resolution by quality
  level: 11.5 mm voxels for the body at `med` (~58 k triangles in all, ~43 k at `low`), finer for the close-up views.
- Motion, all a pure function of `(t, current time and weather)`: breathing, slow sway, held glances at the sea, the
  horizon and the fire; while the fire burns, warming the hands (arms lift over the knees on an arc with two-bone IK,
  palms to the flames, fingers open, a slow rub); in rain and storm, hunched with the head down and a light shiver; the
  wind ripples the shirt and hair in the vertex shader.

## How to run

```sh
python3 -m http.server 8000      # from this folder; file:// does not work (ES modules, worker)
# open http://localhost:8000/index.html
```

- Panel (bottom left): Time row, Weather row, Sound, Hide panel, HUD. Transitions take 4–5.5 s.
- Keys: `H` HUD, `M` mute, `P` hide panel, `1`–`5` time of day.
- URL: `?time=night|dawn|noon|sunset|dusk`, `?weather=sunny|clear|lightwind|strongwind|storm|rain|overcast`
  (updated when you press buttons), `?hud=1`, `?q=auto|low|med|high|ultra` (default `auto`: during the first ~16 s the
  render scale steps down from 1.0 to 0.85 / 0.72 / 0.6 while frames take over 34 ms, then locks), `?t=<s>`,
  `?manual=1` (+ `__renderAt(t, warm)`), `?check=1` (`__check().light`), `?clay=1`,
  `?view=main|person|fire|fireclose|shore|palms|island` (close views keep the main camera position and narrow the
  FOV; `person` and `fire*` also build the castaway at a finer resolution), `?ui=0`, and switches `?palms=0
  ?vegetation=0 ?fire=0 ?rain=0 ?creatures=0 ?person=0 ?sea=0 ?shadows=0 ?audio=0 ?shark=0`.
- Debug: `__G.person.pose()` (current warm / hunch / look values, hand positions), `__G.personStats` (mesh sizes, build
  time, worker or main thread).

## Scene rules worth knowing

- Fire is a pure function of the current (time, weather): smoking just after going out at dawn, out at noon, burning
  at sunset, dusk and night, out in rain and storm, leaning and flickering in strong wind.
- Creatures: gulls and ghost crabs in calm weather; a shark fin only at noon. **Strong wind (rough sea), rain and storm
  hide all of them.**
- The shark is away (under water, out of view) most of the time and surfaces in visits of 20–30 s, kept inside the
  frame: about two in three far out in the band of open sea beside the island (never hidden behind it), one in three in
  front of it. How often depends on the weather at noon: **sunny or clear** one visit every 80–110 s (first ~45 s after
  `t = 0`, fin up ~27 % of the time), **light wind** about 3 visits in 5 (one every ~2.3 min, ~18 %), **any other time
  or weather none** (no reason to hunt at dawn, sunset, in a rough sea or under overcast). Visits are scheduled at the
  highest rate and each has an evenly spread rank; a visit shows while its rank is under the current rate, so switching
  weather never makes the fin jump. Deterministic (`js/shark-path.js`, runs in Node).

## Files

- `index.html` — page shell, panel and import map; loads `js/main.js`.
- `js/` — ES modules: `main.js`, `config.js` (layout constants), `variants.js` (time × weather), `events.js` (random
  events as functions of time), `island.js`, `sea.js`, `sky.js`, `glsl.js` (shared GLSL: sky, clouds, surf, rain
  ripples), `palms.js`, `vegetation.js`, `rock.js`, `fire.js`, `rain.js` (rain and lightning), `windblown.js` (storm
  debris), `debris.js` (shipwreck debris), `creatures.js`, `shark-path.js`, `person.js` (skeleton, skinning, material,
  motion), `person-sdf.js` (the castaway's field, surface nets, weights, colours; no Three.js), `person-worker.js`,
  `audio.js`, `textures.js`, `light-units.js`, `procgen-core.js`.
- `README.md`, `CHANGELOG.md`.

## Measurements

Dev VM with software rendering (SwiftShader): these check the image and give relative costs only. **fps on the target
laptop is measured by the user with the HUD.**

- `med`, 1280×720: 21 draw calls, ~225 k triangles (sea ~82 k, castaway ~58 k, terrain ~60 k, palms ~25 k); one 2048
  shadow map, no post-processing. Frame time on the dev VM 2.4 s → 2.0 s against round 3 at the same `t` (the sea is
  ~85 % of it).
- Castaway build: ~1.1 s (`low`) to ~1.4 s (`med`) in the worker on the dev VM's CPU; the page keeps loading meanwhile.
- Long runs with random button presses (2 × 100 s): no page errors, no overlaps.

## Credits

Everything on the page is generated in code; the scan used in rounds 1–3 is not in this version. Three.js r170 (MIT) is loaded from jsDelivr.
