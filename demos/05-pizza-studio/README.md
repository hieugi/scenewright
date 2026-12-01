# 05 · Pizza advertising studio

A Three.js scene in one HTML file: a photo studio in the middle of a pizza advertising shoot, with nobody in it. The
pizza (sausage, pineapple, red onion, basil) sits on a wooden board next to a porcelain plate, surrounded by the usual
food-styling props: basil, cherry tomatoes, onions, an olive-oil bottle. The room has a table, chairs and photo gear:
softbox, flash with umbrella, stands, reflector, a camera on a tripod tethered to a laptop cart. The viewer orbits the
pizza and zooms in very close, so the food has to look real and appetising. No reference photos, and **no image, model
or audio files**: every shape and texture is generated in code. Target: an integrated-GPU laptop at 1080p.

This folder holds **round 1** (pure code). The scene was run a second time with the full `scenewright` kit and models the person
supplied; that page needs those models and is kept out of the public repo (see "Round 2 (not published)" below).
Review rounds and the skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder
# open http://localhost:8000/index.html
```

Three.js r170 is loaded from jsDelivr through an import map, so the page needs a network connection.

- Mouse: left-drag orbits, wheel zooms (closest about 4.5 cm), right-drag pans. **Double-click** a spot to fly to it.
- Keys: `1`–`7` preset views (hero, whole room, half pizza, sausage, crust, props, bottle), `R` back to the first view,
  `H` HUD (fps, worst frame, draw calls, triangles).
- URL: `?seed=N` (topping layout), `?q=low|high` (default `auto`: tunes resolution once after 2.5 s, then locks),
  `?hud=1`, `?view=wide|hero|half|topping|crust|props|bottle`.

## Files

- `index.html` — the whole round-1 scene (room, gear, food, materials, lighting, camera) in one file. No `js/` or
  `assets/`: every shape and texture is generated in code.
- `README.md`, `CHANGELOG.md`.

## Measurements

- Round 1 (estimated on a GPU-less dev VM, not measured on a real GPU): about 330k triangles, about 70 draw calls,
  one static shadow map; the food shaders are the heavy part (per-pixel noise and Voronoi). Use `?q=low` if it drops
  below 30 fps. Page size about 80 KB.
- Round 2 (dev VM): about 120 draw calls and 595k triangles per full frame; 6.1 MiB of models (189 MB of source
  OBJ/PNG); 0 page errors over 120 s of continuous orbiting; 0 camera violations in 3,000 random fuzz steps; clay
  render with no light leaks under the table.

## Round 2 (not published)

The round-2 page loads scanned food models that the person supplied; they are not ours to redistribute, so that page
is not published. Its code (lighting rig, glass, baked shadows, materials) is the same kind of helper code that ships
in the skills' `templates/`.

## Credits

Everything on the page is generated in code. Three.js r170 (MIT) is loaded from jsDelivr.
