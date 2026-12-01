# 01 · Sky flight at sunset

**Brief.** A 3D scene in the browser, packed into one HTML file with no images, models or audio files: the view of a
passenger looking out of an airliner, but with no window frame or fuselage in sight. Only sky and clouds, a low sun in the
distance, sunlight falling through, and glimpses of the ground (cities, forest, rivers, lakes, sea) through gaps in the
clouds. Mood: late afternoon, 5–6 pm. Profile: **light** (target: an integrated-GPU laptop at 1080p). Skill under test:
`scenewright-procedural`.

Later rounds reused the same scene for three follow-up briefs: *"optimise this to ≥ 30 fps on my laptop without changing how
it looks, and fix the flickering bright dots in distant clouds"*, then *"add times of day and weather"*, then *"at least
30 fps on weak machines; replace the multicoloured polygon fields with real-looking farmland; make the city's buildings
rise as real volumes, with street lights at night as seen from a plane; bring the HUD back"*.

The page in this folder is the current build (round 6): the approved round-4 sky and clouds, 6 times of day × 5 weather
types, new farmland and villages, a 3D city with night lights, and the HUD on by default.
Hand-written WebGL2, no libraries, ~104 KB, nothing loaded from the network.

Review rounds and the skill changes each one caused: [CHANGELOG.md](CHANGELOG.md).

## How to run

```sh
python3 -m http.server 8000      # from this folder
# open http://localhost:8000/index.html
```

It also opens straight from disk (`file://`). Each load picks a random time × weather. The HUD (top left) shows speed
(mean fps, p95, worst frame, hitches, lowest mean since the last change), render resolution and quality level, and the
current time-of-day and weather parameters (sun elevation, exposure, lamps, cloud cover and density, overcast, rain,
storm, haze). A control panel (top right; bottom right on narrow screens) switches the time of day and the weather,
toggles the drops on the glass and the sound, or picks a random combination. Audio starts muted.

| Key | Action |
|---|---|
| `T` / `Shift+T` | next / previous time of day (2.5 s blend; resolution re-calibrates) |
| `W` / `Shift+W` | next / previous weather |
| `H` (or `F`) | HUD and control panel on/off |
| `M` | sound on/off (cabin hum, wind, distant engines; synthesised) |
| `G` | raindrops on the glass on/off |

| URL parameter | Effect |
|---|---|
| `?time=dawn\|morning\|noon\|sunset\|dusk\|night` | fix the time of day |
| `?weather=clear\|sunny\|cloudy\|rain\|storm` | fix the weather |
| `?time=sunset&weather=sunny` | exactly the approved round-4 look |
| `?drops=0` | no drops on the glass |
| `?static=1` / `?static=0` | force / forbid the still-frame fallback (used when the lowest quality tier cannot hold 24 fps) |
| `?hud=0` | start with the HUD hidden |
| `?seed=text` | another world (the hand-placed cloud schedule along the route stays) |
| `?t=seconds` | offset the flight time |
| `?scale=0.25..1` | lock the render resolution |
| `?steps=N`, `?clouds=0`, `?ground=0` | cloud march steps / turn clouds off / skip ground shading (cost breakdown) |
| `?manual=1` + `window.__renderAt(t)` | render one exact moment (for screenshots) |

Without WebGL2 the page falls back to a plain white background (details only in the console).

## Files

- `index.html` — the whole scene: shaders, scene code and synthesised sound in one file. No `js/` or `assets/`.
- `README.md`, `CHANGELOG.md`.

## Measurements

| | Round 2 (original) | Round 3 | Round 4 (approved look) |
|---|---|---|---|
| fps, integrated-GPU laptop, 1080p (measured by the reviewer) | ~12 | ~50 | ~30 |
| Contrast (luma std) vs round 2 | 1 | ~0.6 | 0.99–1.00 |
| Texture reads per ground pixel | ~212 | — | ~65 (0 where clouds fully cover) |
| Texture reads per cloud step with density | 25 | — | 9 |

Round 5 adds a few uniforms, one extra term per cloud step in storms, two reads per ground pixel in rain and a post-process
for drops; fps for the variants was not re-measured on real hardware. On the development VM (software rendering) the page
correctly drops to its still-frame fallback.

Round 6 (not yet measured on real hardware): the ground normal comes from a baked slope texture (1 read + 3 for the fine
ripple, instead of 25), far clouds take 2 light samples instead of 3, and the 3D city costs a short ray walk through the lot
grid only on pixels near a city. Software-rendering frame time is within a few percent of round 5. The resolution
controller now targets ≥ 30 fps: it calibrates for ~6 s (and again after `T`/`W`), steps down while frames take more than
31.5 ms, steps up only under 20 ms, then locks; once locked it steps down after 2 s below 30 fps. Two lower levels
(33 %, 37.5 %) were added for weak GPUs. Sunset + sunny against round 5: brightness difference ≤ 0.002, contrast ratio
1.000–1.005.

## Credits

No library, model, image or audio file: everything is written for this demo.
