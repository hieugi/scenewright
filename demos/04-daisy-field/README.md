# 04 · Daisy field in the wind

**Brief.** A 3D scene in the browser, one HTML file, no images, models or audio files: a field of daisies stretching to the
horizon, autumn sun, clear blue sky with a few clouds. The wind makes the whole field sway. Now and then insects
(butterflies, bees) fly past, or land on a flower and take off again. The opening view is at flower height looking out:
flowers right in front of the eye, then further, then far away. The viewer controls the camera: walk through the field, look
up and down, fly up to look down, or move in close to a single flower. Profile: **light** (target: an integrated-GPU laptop at
1080p). Skill under test: `scenewright-procedural`. In round 2 the brief came with two photos of real daisy fields "so it looks
real" (the photos are not included here; they were used only as a checklist of traits, never as textures).

The page in this folder is the with-skill result of round 2, which won on most points. One HTML file (~60 KB), hand-written
WebGL2, no libraries, nothing loaded from the network.

Review rounds and the skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder
# open http://localhost:8000/index.html
```

It also opens straight from disk. Click to start (this also enables sound).

| Input | Action |
|---|---|
| Drag | look around |
| `W A S D` / arrows | walk |
| `Space` / `E`, `C` / `Q` | fly up / down; `Shift` = faster |
| Mouse wheel | creep forward/back along the view (to get close) |
| `F` or `3` | fly in to the open flower nearest the screen centre (~12 cm) |
| `1` / `2` | back to eye level / up high looking down |
| `H` | HUD (fps, ms, p99, render resolution, draw calls) · `M` mute |

URL: `?hud=1`, `?view=eye|mid|top|close`, `?scale=0.85` (lock render scale), `?t=` (time), `?freeze=1`, `?insect=1`
(an insect lands soon after start), `?autostart=1`, `?manual=1` (render only on demand, for screenshots).

## How it is made

- **The planting unit is a plant, not a flower:** 20 cm cells, 8 heads per plant at different heights with side branches;
  each head's stage (bud, half-open, open) comes from the seed, and the bud/open ratio follows a low-frequency patch map, so
  some patches are all buds and some in full bloom. Plants form ~1 m mounds.
- **Everything is generated in the vertex shader** from a hash of the grid cell (no instance buffers), so every level of
  detail comes from the same seed. Under 3 m: real petal geometry (curved, fluttering petals, disc florets, green undersides,
  flattened-sphere buds). 3–46 m: oriented quads with petals drawn in the fragment shader. Beyond: the ground shader paints
  the flower "mass" from the same patch map, filtered by pixel size, with the ground lifted by the canopy.
- **Dark under the canopy by a visual trick:** darkening by height inside the canopy, a dark ground under plants, only upper
  heads in full sun; drifting cloud shadows.
- **Wind** is a pure function of (position, t) with gusts travelling at 3 m/s, layered: whole plant leans, heads nod, each
  petal flutters; far away it reads as light and dark waves moving over the field.
- **Sound** (synthesised Web Audio): wind (brown noise + bandpass following the wind strength at the camera), rustling, and
  **3D-positioned bees** (HRTF, distance falloff, Doppler, quieter when landed).
- **Insects** (max 6, pooled): a director sends one into frame every 10–18 s to land on an open upper flower near the centre
  of the screen (0.6–2.6 m away), following that flower's motion exactly (CPU re-evaluates the same plant/wind functions as the
  shader), then takes off after 3–8 s; others cross at 2–6 m.
- **Camera** is a small sphere: never below 5 cm, max 150 m, near plane scaled with height; flowers within 3–5 cm of the
  camera are pushed aside so it never ends up inside a petal.

## Files

- `index.html` — the whole scene (WebGL2 shaders, plants, insects, camera, synthesised sound) in one file. No `js/` or
  `assets/`; the reference photos are not included.
- `README.md`, `CHANGELOG.md`.

One change was made to this copy after grading: the audio update in `frame()` is wrapped in `try/catch` (marked with a
comment), so a sound error is logged once and the scene keeps running (see the changelog, round 2).

## Measurements

- Estimated 2–4 million vertices per frame; cull by 4 m cells (1 m for real-geometry flowers) plus CPU frustum culling; MSAA
  with alpha-to-coverage, and a minimum on-screen width for thin things, so nothing flickers.
- Dynamic resolution changes only the pixel count (1 → 0.85 → 0.72 → 0.6), with hysteresis, at most every 3 s.
- fps was not measured on real hardware for this round (use `?hud=1`). The development VM renders on the CPU, so it only
  confirms that the page loads and keeps animating.
- Known limits: a whiter band can appear in the 30–45 m hand-over to the painted mass when flying low at ~2 m; close-up
  petals are fairly flat and uniform; no leaves on upper stems and no wilted heads; insects are small (butterfly span ~3.5 cm);
  clouds are a 2D layer; the camera is held within 1.5 km.

## Credits

No library, model or image file. The plants were studied from reference photos that are not included; nothing is copied
from them.
