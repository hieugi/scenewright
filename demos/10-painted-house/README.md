# 10 · Painted cottage: a hand-painted-style house built in Blender from one picture

A cottage with a curled orange tile roof, timber walls, pointed doors, dormers and stone chimneys, in a hand-painted
game style, built **by a Blender script** (`tools/build_house_orange.py`) from a single 3/4 reference picture and shown
in a Three.js viewer (orbit, dusk / night / day light, clay view, shadows). It tests `scenewright-models` source **C1** (Claude
builds a designed object in Blender) on a stylized building, with every colour generated in code (wood grain, lit
bevels, gradients, AO baked into textures with Cycles CPU). Review rounds: [CHANGELOG.md](CHANGELOG.md).

## Model

The model is **not in the repo**: it imitates the design in a reference picture whose source is unknown, and that picture
is not redistributed either. Build it once (about 70 s on a laptop CPU):

```bash
blender -b --factory-startup --disable-autoexec -P tools/build_house_orange.py -- assets/house
```

This writes `assets/house/house_orange.glb` (≈ 4.9 MB, git ignores the folder), the baked textures and a
`manifest.json` with sizes and triangle counts. Without it the page shows how to build it.

## Run

Serve the folder over HTTP (the model cannot load from `file://`) and open `index.html`, e.g.
`python3 -m http.server 8000 --bind 127.0.0.1`.

| Parameter | Effect |
|---|---|
| `?light=dusk\|night\|day` | light preset (buttons: Dusk, Night, Day) |
| `?clay=1` | clay materials, to judge the shapes |
| `?shadow=0` | shadows off |
| `?sunI=`, `?hemiI=`, `?env=`, `?exp=` | tweak sun, sky, environment and exposure |

Controls: drag to orbit, wheel to zoom, right drag to pan; the Spin button turns the house slowly.

## Measurements

| | Value |
|---|---|
| Triangles | 70 668 (tiles 32 460, wood 21 260, stone 11 420, metal 4 036, plaster 920, glass 500) |
| Size vs estimate (from a ~2.6 m door) | width 17.1 m (+4 %), height 9.8 m (+4 %), depth 10.2 m (+14 %, the back is a guess) |
| Draw calls | 9 |
| Load | ~1.7 s on the build machine |
| User score | 7/10 ("acceptable for a fast runner game where objects pass quickly") |

`tools/render_house.py` renders Cycles check views (`--view ref|front|side|close|back`, `--clay`);
`tools/compose.py` stacks a cropped reference above a render for comparison.

## Credits

All code and the model's shapes and colours are made in this repo. `js/model-fit.js` is the `scenewright-models` template.
Three.js r180 (MIT) is loaded from jsDelivr.
