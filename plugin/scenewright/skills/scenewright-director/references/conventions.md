# Shared contract: page conventions, check API, NOTES, LAN viewing

Read this when: you build any page of the suite: URL parameters, HUD, check API, robust frame loop, deliverable folder, NOTES, LAN viewing, A/B and measured gates.

Every page the `scenewright` suite builds follows these conventions, whichever skill builds which part, so the `scripts/` tools work
on any scene and the user always knows how to view and measure it.

Contents
1. URL parameters
2. HUD
3. Check API on window
4. Robust frame loop
5. Deliverable folder
6. NOTES.md
7. Viewing over the LAN
8. Comparing and grading
9. Hooks for the test tools

## 1. URL parameters

| Parameter | Meaning | Required |
|---|---|---|
| `?hud=1` | Show the HUD (key **H** toggles) | Yes |
| `?q=auto\|low\|med\|high\|ultra` | Lock the quality level; `auto` (default) picks at load, then locks | If there are levels |
| `?seed=<string>` | Seed of generated content | If content is seeded |
| `?t=<seconds>` | Start at time `t` (path, animation) | If there is timed motion |
| `?view=<name>` | Open at a preset viewpoint | Recommended |
| `?manual=1` | Stop the self-running loop; frames come from `window.__renderAt` | If there is motion |
| `?check=1` | In-page checks, results in `window.__check()` | Recommended |
| `?clay=1` | **Clay render:** all materials neutral grey clay, light and shadows kept | 3D scenes |
| `?fuzz=1` | Random camera test, violations in `window.__check()` | If the camera is controllable |
| `?<part>=0` | Turn one part off to measure its cost (`clouds=0`, `ground=0`, `audio=0`...) | Heavy scenes |
| `?qset=key:val,...` | Override single fields of the quality tier (`scenewright-procedural` `references/perf-scale.md` §10) | If there are levels |
| `?size=WxH` / `?aspect=9:16` | Output frame of an exact size or shape (`formats.md` §2) | Video, social formats |
| `?safe=1` | Draw the vertical-video safe box over the frame (preview only) | 9:16 deliverables |
| `?diag=<name>` | Diagnostic view (`key`: key light only, `coc`: depth-of-field radius, `gray`: strict neutral clay, `march`: ray-march counters...) | When a sibling defines one |
| `?newgame`, `?save=1`, `?reel=<name>` | Game pages: wipe the save, allow saving under `?manual`, play a scripted run (`scenewright-gameplay`) | Playable scenes |

## 2. HUD

Top left, small, never blocks the mouse. At least: average fps (4 s), p95 frame time, longest frame, hitches > 100 ms;
internal / display resolution, quality level and whether it is locked; draw calls and triangles, GPU name (when available).

## 3. Check API on `window`

- `window.__ready`: `true` once content is built and the first frame is drawn.
- `window.__renderAt(t, warm = 3)`: draw exactly the frame at `t`, after `warm` frames to settle temporal smoothing; resolves
  when done. Used for reproducible shots, frame runs and A/B (`scripts/compare-look.mjs`, `flicker.mjs`).
- `window.__setView(name)` or `window.__setCamera({pos, target, fov})`: place the camera.
- `window.__check()`: `{ errors: [...], overlaps: [...], fuzz: [...], info: {...} }`: frame-loop errors, overlapping pairs
  (`scenewright-procedural` `references/scene-assembly.md`), camera violations (`scenewright-procedural` `references/camera.md` §9). 3D scenes
  add `light: { regions, ratios, contacts, warnings }` with `?check=1`, defined in `scenewright-lighting` `references/verify.md` §4.
- With `?check=1`, `__check().info.invariants = [{ name, ok }, ...]`: the acceptance checks of the brief, computed from the
  running page (counts, positions, projections), not constants. `loop.mjs gates` reads them.
- Ray-marched solids with `?diag=march` add `__check().info.march = { view, nonFiniteDist, exhaustedNear, exhaustedHole,
  overshoot, nonFiniteShade }` (pixel counts; `scenewright-procedural` `references/raymarch-sdf.md` §10).
- `window.__setVariant(...)` for scenes with variants (`scenewright-procedural` `references/variants.md`).
- `__check().info.render = { calls, triangles, programs }`, read from `renderer.info` **right after the scene pass, before
  post-processing** (`info.autoReset` clears it on every render call; reading after the post pass gave 1 call, 2 triangles
  in demo 09), so every shot carries its
  cost (`scripts/shot.sh` prints it). Playable scenes add `__check().gameplay` (`scenewright-gameplay`).
- **Warnings name the fix.** When the page detects a known problem (a hidden hero, a missing model, a clipped light, a
  failed shader link), `console.warn` says what to do and **which reference section to read** ("hero hidden 1.2 s:
  `scenewright-procedural` `references/camera.md` §5"). *Why:* a warning that points at its fix gets fixed in the next pass
  instead of being rediscovered by a critic (papercraft's harness does this, MIT).

## 4. Robust frame loop

`requestAnimationFrame` on the **first line** of the frame function; clamp `dt` to [0, 0.05] s (tab switches, a negative
first `dt`); each subsystem (audio, creatures, HUD) in its own
`try/catch`, errors logged to `__check().errors`, a subsystem that keeps failing is disabled alone; block NaN before it
reaches Web Audio. Details: `scenewright-procedural` `references/perf.md` §1.
Pausing off screen and in hidden tabs, reduced motion, WebGL context loss, time from `dt` and teardown: `runtime.md`
"Page lifecycle"; checked by `verify-gates.md` §11.

## 5. Deliverable folder

```
<deliverable>/
├── index.html          # one file for the light profile without models
├── SCENE-BRIEF.md      # scene brief (templates/scene-brief.md)
├── NOTES.md            # see §6
├── assets/             # only with models or other external files (scenewright-models), with SOURCES.md
└── shots/              # final verification shots (optional)
```

## 6. NOTES.md

Short, in the user's language, in this order:
1. **Features taken from the reference photos** (or self-listed without photos).
2. **Praised** across rounds; re-checked every fix round.
3. Main techniques per sibling skill.
4. Controls, URL parameters, HUD.
5. Measurements: file size, load time, measured fps (on which device), contrast and brightness if an A/B was run.
6. Known limits and next steps.

## 7. Viewing over the LAN

When the build machine has no GPU or isn't the target device, the user views and measures on another machine in the LAN:
- Serve with `timeout 2h python3 -m http.server <port> --bind <LAN IP> --directory <folder>`. **Bind to the machine's LAN IP,
  not `0.0.0.0`**, so the page isn't exposed on every interface; always use `timeout` and tell the user when it shuts down.
- Expose a port that only listens on `127.0.0.1` (a review viewer, say): `python3 -I scripts/lanfwd.py <LAN IP> <outer port>
  <inner port>`.
- WebGPU needs a secure context (https or localhost), so it won't run over LAN `http://`; the light profile uses WebGL2.
- Pages that load external files (models) don't work over `file://`; always view over HTTP.

## 8. Comparing and grading

- **Blind A/B** for two versions (with and without the skill, or two rounds): `scripts/ab-visual.mjs` (a page for people),
  `scripts/ab-sheet.mjs` (one PNG for a critic subagent, key in a separate file), `scripts/listen-page.mjs` (audio). Keep
  the label key outside the served folder and out of every critic prompt; name sheets neutrally.
- **Measured gates:** `scripts/measure.mjs` (`verify-gates.md` §8); ranges calibrated from approved frames go in
  `SCENE-RANGES.json` next to the brief.
- Machine metrics rarely separate two good versions; the user's eyes and ears decide. Record their comments in the grading
  and the CHANGELOG.

## 9. Hooks for the test tools

Some checks inspect the live scene instead of a picture; they need the page to expose it:
- `window.__ctx = { scene, camera, THREE }` (the renderer and other context may sit there too) and
  `window.__setCamera({ pos, target })` that places the camera within its bounds, so a tool can turn the view and see what
  moves (`scripts/screen-lock.mjs`, `verify-gates.md` §12).
- **Anything that follows the camera on purpose** (sky dome, rain or snow volume, lens drops, a HUD drawn in 3D) sets
  `userData.followsCamera = true` on itself or a parent. Everything else must stay put in the world. *Why:* in demo 11 the
  foreground leaf cut-outs were parented to the orbiting camera and stayed glued to the screen corners through five
  review rounds; stills cannot show it, the two-pose check does in one run, and the flag tells it which followers are
  intended.
- Every place, sign or event the brief names reports whether it is in view: `__check().<thing>InView` (true when its
  position projects inside the frame in the current view), so a tool can prove each one is reachable.
