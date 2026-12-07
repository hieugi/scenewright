# 14 · Lantern Hill

![Lantern Hill at night, every lantern lit](screenshot.jpg)

A small playable diorama painted like an old Soviet cut-out cartoon, in the line of Fyodor Khitruk's
*Winnie-the-Pooh* (Soyuzmultfilm, 1969): flat gouache fills with dry-brush and crayon texture, thin wobbly brown
outlines, old-film grain, nothing brighter than the paper. A round ginger cat walks up a winding path through a hill
village at dusk. It lights the paper lanterns by touching them and picks up the little fish lying in the grass. As dusk
turns to night the windows light up, and when all ten lanterns are lit the whole village glows.

- **The cat** waddles like a cut-out cartoon character. Its hop is a jelly bounce: it squashes before take-off,
  stretches, and on landing wobbles two or three times, with the top lagging behind the base.
- **Idle:** after 10 s without input the cat fidgets impatiently: it looks around, looks into the camera, bounces,
  taps a paw, swishes its tail or sighs. After 70 s it curls up and sleeps under a rising "z Z Z". Any input wakes it.
- **Lantern light is painted:** each lantern has a flat amber halo of two or three rings and a warm ochre pool on the
  ground. Overlapping pools take the strongest ring instead of adding up.
- **Night swaps pigments** to indigo, violet and deep teal rather than darkening the day picture.

Everything is generated in code: the village layout, houses, plants, fish, paint textures, sky, light, the cat (built by
a Blender script, `tools/build-cat.py`, into `assets/cat.glb`), sound and music. The only external file is Three.js
r170 from a CDN. Built with scenewright v0.42.0 to test the v0.41 reorganisation of the skills on a real scene, as five
parallel builders in an autopilot loop of five rounds plus one manual round (`CHANGELOG.md`). Profile: light
(integrated-GPU laptop, 1080p).

## Run

```bash
cd demos/14-lantern-hill
python3 -m http.server 8000
# open http://localhost:8000/
```

Click **Start** (it also enables sound). Progress (lit lanterns, fish) is saved in the browser; **New game** in the
panel starts over.

| Input | Action |
|---|---|
| **WASD** / arrows | walk (camera-relative) |
| **Shift** | run |
| **Space** | hop |
| **M** | sound on / off |
| **H** | performance HUD |
| touch | virtual stick and a **Hop** button |

The small paper tab at the bottom right shows lanterns and fish; click it to open the panel (time of day from dusk to
night, Auto, sound, quality, new game).

## URL parameters

| Parameter | Meaning |
|---|---|
| `?night=0..1` | lock the time of day (0 dusk, 1 night); otherwise it follows the panel and the game |
| `?view=<name>` | `hero` (follow camera, default), `close`, `top`, `front`, `drift` |
| `?campitch=`, `?camdist=`, `?camyaw=`, `?camportrait=` | follow camera pitch (deg, 46), distance (m, 17.5), yaw (rad), distance factor on portrait screens (0.8) |
| `?q=low\|med\|high` | quality tier (default: picked from the GPU name); `?qset=key:value,...` overrides one setting |
| `?hud=1` | performance HUD (fps, frame times, draw calls) |
| `?panel=open\|hide` | start with the panel open, or hide it |
| `?touch=0\|1` | force the touch controls off or on |
| `?newgame` | ignore the saved progress |
| `?idlescale=<n>` | run the idle clock n times faster (`?idlescale=10`: waiting after 1 s, asleep after 7 s) |
| `?reel=<name>` | scripted runs through the real input path: `walk`, `all` (light every lantern), `stopturn`, `fish`, `rapid`, `idle`, `idlewake`; state in `window.__reel` |
| `?check=1` | in-page checks in `__check()` |
| `?manual=1` | no self-running loop; frames come from `__renderAt(t)` |
| `?clay=1` | clay render (light and shape only) |
| `?seed=<s>` | layout seed (default `lantern-hill`) |
| `?reducedmotion=1` | as with the system setting: no spin, shorter camera blends |
| `?audio=0`, `?audiotest=1` | no sound; sound test buttons |

## Files

```
index.html        canvas, import map (Three.js r170), start card
js/main.js        renderer, quality tiers, module loading, frame loop, __check / __renderAt / __setCamera
js/layout.js      the seeded layout every module reads: island, S-shaped path, creek and bridge, houses, trees,
                  lanterns, fish, colliders, validation (no house on the path, no overlaps)
js/world.js       world module: ground.js (island, path, creek, bridge), houses.js (houses, church, cut-away fade),
                  plants.js (trees, bushes, flowers, grass), fish.js (the painted fish), wind-field.js (gusts)
js/paint.js       the shared gouache material: flat tone + one shadow shape, dry-brush and crayon marks, night pigments,
                  painted lantern pools and cast shadows
js/lights.js      sun and sky light, painted ground shadows, dusk-to-night blend, lantern pool data
js/lanterns.js    lantern posts, arms, cords and paper lanterns; ignition, halos, fireflies
js/sky.js         painted dusk and night sky
js/post.js        far-only tilt-shift, inked outlines, film grain, paper tone mapping
js/cat.js         the cat: skinned model, coat and outline shaders, gait, jelly hop, idle fidgets, sleep, zzZ
js/game.js        controller and collision, lanterns, fish, save, idle clock and mood
js/input.js       keyboard, pointer, touch stick, gamepad
js/camera.js      follow camera, fixed views, fading of houses in front of the cat
js/reels.js       scripted runs used by the checks
js/ui.js          paper tab and panel, banners
js/audio.js, audio-dsp.js, audio-governor.js   synthesized footsteps, hop, lantern whump, ambience, music by state
assets/cat.glb    the cat (7.7k triangles, 13 bones), built by tools/build-cat.py
tools/build-cat.py  Blender script: blender -b --factory-startup --disable-autoexec --python tools/build-cat.py -- assets/cat.glb
SCENE-BRIEF.md    the brief, standing decisions, acceptance checks and round log
```

## Measurements (dev machine: software rendering, images only)

| | Value |
|---|---|
| Draw calls, busiest view | 35–55 (budget 150) |
| Triangles | 99k–116k (budget 300k) |
| Shader programs after the first frame | 28 of 28 (none compiled late) |
| Page errors | 0 |
| In-page checks | 43 after round 5, all passing; more added in round 6 (cat motion, idle), all passing |
| Fish on screen near the cat | ≥ 41 px at 1080p on desktop, ≥ 24 px on a 390×844 phone (check: ≥ 8) |
| Cat pose change per frame while walking | squash 0.003, sway 0.014 (limits 0.03, 0.02) |

Checks that hold on every build include: no house on the path, no overlapping houses, lanterns attached to their posts
(measured on the built geometry), no floating fish, the cat never hidden behind a house, no light brighter than the
paper, night bluer than dusk, no jelly kick while walking, "zzZ" shown only while asleep. Frame rate on the reference
laptop has not been measured; open with `?hud=1` to read it.

## Credits

All content is generated in code; no image, model file or sound file from elsewhere is used.

- **Three.js** r170 (MIT), loaded from jsDelivr.
- **Code:** written for this demo and for scenewright (MIT). Parts are adapted from two MIT projects, with licence texts
  in the repository's `THIRD_PARTY_NOTICES.md`:
  - [glsl-studies](https://github.com/gokayfem/glsl-studies) by Gökay Aydoğan: `js/wind-field.js` (gusts, used by
    `js/plants.js`) is adapted from it.
  - [papertrails](https://github.com/xikhar/papertrails) by Shikhar: ideas of its sound engine and follow camera,
    re-implemented in `js/audio-governor.js` and `js/camera.js`.
- **Style:** the look follows the 1969 Soyuzmultfilm *Winnie-the-Pooh* films directed by Fyodor Khitruk. No frame,
  character, drawing or sound from them was used.
- **Reference images:** two pictures found on Pinterest (a watercolour hill village and a round ginger cat), authors
  unknown. They were only looked at while building; they are not included in the repository and nothing was copied
  from them.
- **Fonts:** none are loaded; the panel uses the system's fonts.
