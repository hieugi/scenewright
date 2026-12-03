# 07a · Forest flight, anime painted-background style

An endless animated scene in the browser: the camera flies just behind a seven-spot ladybug under the canopy of a
damp broadleaf forest at early morning, with sunbeams through the trees. Mostly dense forest; now and then a stream,
river, lake or a wide flowery meadow with a few large trees and butterflies, and occasionally a torii gate with stone
lanterns that the flight passes through. Other birds cross the path. A new random flight path on every reload, and
it never ends (it still flies after 10 hours). Small music loop composed in code, plus the ladybug's wing hum and
forest ambience. **Everything is built in code** — no image, model or audio files; the only download is Three.js r170.
**Light** profile on an integrated-GPU laptop, 1080p.

The original brief asked for a "cartoon film" look and a white pigeon as the subject. After round 1 the reviewer
clarified they meant the hand-painted background style of Japanese animated films (3D that reads as 2D) and swapped
the subject for a ladybug. The ladybug is rebuilt in code from proportions measured on a reference model (a few
dozen numbers: outline, cross-sections, wing outline); no mesh or texture data is used.

Review rounds and the skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder (ES modules: file:// does not work)
# open http://localhost:8000/index.html, click the scene to start the music
```

- Buttons: Sound (`M`), Music (music only; ambience and wing hum stay), Wing sound, HUD (`H`), New flight path,
  Hide (`P`).
- URL: `?seed=N`, `?q=auto|low|med|high`, `?hud=1`, `?sway=0…1` (how much the ladybug drifts in frame, default 0.5),
  `?music=0`, `?wingsound=0`, `?t=<s>`, `?fov=`, `?freeze=`,
  `?view=sun|away|forest|stream|river|lake|meadow|deer|birds|turn|shrine` (jump to the next such place),
  `?view=bug` (ladybug alone, orbiting; `&az= &el= &dist=`, `&bg=grey`, `&pose=rest`), `?shrine=0`,
  `?manual=1` + `__renderAt(t)`, `?check=1` + `__check()`, `?clay=1`, `?<part>=0` to switch a part off.
- `window.__audioTest()` renders the audio graph offline and reports layer levels.

## Files

- `index.html` — page shell, buttons and import map; loads `js/main.js`.
- `js/` — ES modules: `main.js` (renderer, loop, URL parameters), `flight.js` (flight path, region schedule, terrain,
  ladybug and camera pose), `world.js` (tile streaming), `placement.js` (per-tile content, a pure function of seed and
  tile), `geom.js` (code-built shapes), `shaders.js` (painted-background shading), `textures.js` (Canvas 2D textures drawn
  at load), `water.js`, `shrine.js` (torii and stone lanterns), `bug.js` (the ladybug), `creatures.js` (birds, butterflies),
  `post.js` (single post pass), `audio.js` (music and wing hum), `ambient.js` (ambience by place), `core.js` (seeded RNG
  and noise).
- No `assets/`: there are no image, model or audio files.
- `README.md`, `CHANGELOG.md`.

## Measurements

- 61–80 draw calls, 0.35–0.66 M triangles (budget ≤ 120 / ≤ 1.2 M); ladybug 7.9k triangles in 2 draw calls. Code about
  260 KB (85 KB gzipped).
- About 51 fps on a mid-range integrated-GPU laptop at 1080p (measured by the reviewer).
- Flight corridor 2.00 m clear of trunks, crowns and gates over 3 seeds × 30 minutes; undergrowth ≥ 0.46 m from bug
  and camera.
- t = 36,000 s renders the same as t + 1/60 s (no precision drift after 10 hours); a simulated 7.7 km run shows no
  memory growth and 0 errors.

## Credits

Everything on the page is generated in code. Three.js r170 (MIT) is loaded from jsDelivr.
