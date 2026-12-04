# 12 · Ink wash world

A Chinese ink wash painting you can walk through in first person. An invisible brush paints the whole world once as the page
opens (blank paper first, then the far mountains, then what is near); the picture then stays. Black ink and greys on paper; red ink only for the sun and the peach
blossoms. Two states of air: **still air** (a still painting) and **light breeze** (bamboo, grass and branches sway,
blossom petals fall and drift downwind, water ripples and the reflections waver, mist drifts, the boats rock).

What is in it: a two-tier temple on a mound with stone stairs, bamboo and an incense burner; an inscription and a seal on the page; a lake to the east with a
moored boat and a fisherman, an islet with a pavilion, a red sun low over far hills; a peach grove in blossom filling
the west / south-west corner, with a scholar rock and boulders; pines scattered round the area as a pine wood, rocks and
grass at their feet; reeds along the water's edge; a waterfall between far cliffs to the north-west; open water to the
south with a far skiff; karst cliffs and misty ranges far away; geese crossing the sky; carp under the water.

Everything is generated in code (geometry, brush strokes, paper, music) except the calligraphy font of the
inscription and the seal, Ma Shan Zheng (SIL Open Font License 1.1), loaded from Fontsource on jsdelivr; the other external file is Three.js r170 from a CDN. The inscription is two lines of Li Bai's *Question and answer in the
mountains* (public domain, in the common variant 杳 for 窅, simplified characters); the seal reads 别有天地, "a world apart",
a leisure seal cut from the same poem — an original seal, not a copy of a painter's seal.
Built to test the scenewright skills on a stylized look none of the earlier demos had; profile light (integrated-GPU laptop,
1080p).

## Run

```bash
cd demos/12-ink-wash-temple
python3 -m http.server 8000
# open http://localhost:8000/
```

Controls: **click** to look around with the mouse (pointer lock; drag on touch screens), **WASD / arrows** walk (**Q / E** or the arrows turn; a drag across the window turns a full circle),
**Shift** faster, **B** still air / light breeze (a light breeze by default), **M** sound on / off, **R** raw render (no painting pass),
**H** HUD. The viewer walks inside a circle of about 19 m, can climb the stairs, and is stopped by the temple platform,
rocks, trees and the water's edge.

| Parameter | Meaning |
|---|---|
| `?view=front\|east\|west\|south\|nw\|bamboo\|close\|side\|low` | start from a fixed view (skips the opening painting) |
| `?view=orbit` (or `?orbit=1`) | camera circles the temple; `&a=<deg>` holds one angle |
| `?wind=0` | start in still air (the default is a light breeze) |
| `?intro=0\|1` | skip / force the opening painting |
| `?reel=tour` | a scripted 150 s walk through the world (use with `?manual=1` and `__renderAt`) |
| `?q=low\|med\|high` | DPR 1 / 1.5 / 2 (default `low`) |
| `?raw=1` | start with the raw render |
| `?lw=<px>` | outline width at 1080p (default 2.3) |
| `?hud=1` | fps, p95 and longest frame, resolution, draw calls, triangles, position, objects painted, wind |
| `?manual=1` | no self-running loop; `window.__renderAt(t)` replays the simulation to `t` and renders |

`window.__check()` returns errors, `info.render`, the camera (and whether it is on land), the wind state, the red-ink
sources, the reveal state (objects painted, unpainted, done), petals, the music (notes, longest gap) and limb
collisions in the grove. `window.__setWind(0|1)` switches the air.

## How it is drawn

- **The scene pass writes data, not colour:** black ink density (already faded by distance fog and mist), the outline
  strength wanted at the pixel, red ink density, and a part id.
- **Mesh ink shading:** a value range per kind of part (walls from paper to dark, wood and bamboo always dark), light
  from the right so the left side of forms goes dark, undersides of eaves dark, dry-brush marks only where a wash runs
  light, texture strokes (cun) on rock. Stroke coordinates are fixed to the object: down the slope on walls, along the
  tread on slabs, roof-local on roofs (tile rows and rafters square to the eave), triplanar on the mound, rocks and
  mountains (a direction that bends with a curved surface draws marble contours).
- **Outlines in post:** the near side of depth steps and part boundaries; width, tone and breaks from noise taken at the
  world position rebuilt from depth, so they stay on the object while the camera moves; lost where the form is light
  and in world-fixed patches; a soft bleed halo; now and then a pale second stroke beside the first.
- **Wash and paper in post:** a hand wobble (the drawing is read through a gentle warp tied to the view ray's world
  direction), wet edges where a wash ends, ink bleeding into the paper along its fibres, wet-in-wet spreading in places,
  granulation, paper fibres and faint stains fixed to the page; cinnabar for the red channel.
- **The invisible brush:** on load the paper is blank and the brush paints far to near, outline strokes first with a wet
  head, then the wash, in each object's stroke order (plants bottom-up, buildings and rocks top-down). Once painted,
  the picture stays; shrubs and dry ground marks fade within 4–8 m of the viewer.
- **Trees are brush strokes on a 3D skeleton:** peach and pine trunks, limbs, twigs and roots are ribbons along their
  3D centrelines that turn to face the eye at every sample (never thinner than a hair line on screen), textured with a
  bristle stroke (ragged edges, flying white, one heavy edge); knots and moss are ink dots. Walking round a tree shows
  its 3D form, and every branch still reads as a stroke.
- **Near is 3D, far is 2D:** within reach, bamboo (curved culms with node marks, branches, leaves as quads in space each
  carrying one painted leaf stroke), pines (crooked gnarled trunks with knots, clusters of needle-wheel quads at the ends
  of crooked twigs), old peach trees (bent, leaning, reclining or twin trunks with roots, each tree its own build; painted flowers along the twigs; fallen petals),
  grass and reeds (blades in space), rocks, boats and the temple are 3D. Out of reach, pines and peach trees are cards in
  the mist (red ink in the G channel of the peach cards); the islet, the cliffs, the karst ranges and the far hills are
  meshes painted with the far layer.
- **Petals afloat:** a few hundred petals lie on the water along the banks; they drift with the integrated wind (and
  stop in still air), fading in and out.
- **Far peach trees are impostors baked from real ones:** at load, six 3D peach trees are rendered once into textures
  (black ink in R, red in B); the far cards show them, sway, and let a few petals go. A ring of 3D trees stands just
  outside the bound so no card is ever seen close up.
- **Painted flowers on the twigs:** an atlas of 16 painted cells (buds, half-open cups, open flowers face-on, from the
  side and from behind, single petals); flowers sit on short stalks along every twig, buds at the tips, half-open
  flowers behind them, full bloom further in; each faces the eye with its base toward the twig and writes depth;
  fallen petals lie under every tree, near and far.
- **Water:** blank paper, a planar reflection at half resolution (the sun's red reflected too), short ripple strokes
  and a broken waterline along the bank; in the breeze the reflection wavers and the strokes drift downwind.
- **Wind:** one eased value from 0 to 1; vertices carry their sway in metres at full breeze (culms bend from the foot,
  leaves flutter on top), mist and ripples move by an integrated drift so switching never jumps; petals are stateless
  particles that leave the blossoms, fall and drift downwind only in the breeze.
- The curved roofs follow the scenewright-procedural recipe `asian-curved-roof.md`.

## Files

| Path | Contents |
|---|---|
| `index.html` | page, import map (three@0.170.0), inscription and seal (SVG), HUD |
| `js/main.js` | renderer, camera and walking, wind, the reveal manager (opening painting, near / far / ground rules), creatures, boats, scripted tour, page contract |
| `js/ink.js` | data materials (mesh, card, leaf, flower, dot, petal, water, waterfall, sun), the reveal and wind shader chunks, reflection pass, painting post pass |
| `js/scene.js` | world layout: temple, mound and stairs, burner, rocks, cliffs and waterfall, islet and pavilion, mountains, water, boats, cards, mist banks, geese, carp, materials per part |
| `js/flora.js` | 3D plants: bamboo, pine, peach tree, grass and reed tufts; tapered tubes and painted-stroke quads |
| `js/audio.js` | music and air: a pentatonic zither (Karplus–Strong strings, a flowing melody over a low arpeggio, hall reverb) and a wind bed that follows the breeze |
| `js/brush.js` | Canvas 2D brush strokes and atlases: bamboo cards, shrubs, ground marks, far pines, leaf / needle / blade atlases, geese, carp, mist |

## Measured on the dev machine (software renderer, images only)

1280×720: 31–78 draw calls and 150–260 k triangles depending on the view (the reflection pass is extra). fps has to be
measured on an integrated-GPU laptop with `?hud=1`.

## Credits

The scene was studied from reference pictures kept outside the repository; the seal is original and no painting is
copied. The inscription is two lines by Li Bai (李白). Font: Ma Shan Zheng (SIL Open Font License 1.1), loaded from
Fontsource on jsDelivr. Three.js r170 (MIT) is loaded from jsDelivr.
