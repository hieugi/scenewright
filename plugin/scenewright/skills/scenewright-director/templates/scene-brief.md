# Scene brief — <scene name>

> Copy this file to `SCENE-BRIEF.md` next to the deliverable and fill it in. Every sibling skill reads it before doing its
> part. Update it every fix round.
>
> **Precedence when sources disagree:** the user's explicit word > standing decisions (§6b) > style line > target image >
> other references > critics > metrics.

## 1. Purpose and profile

- **Purpose:** <scene to look at / game / product showcase / animated wallpaper / intro / video>
- **Uses** (`conventions.md` §10): <embedded section of a page / recorded video / interactive: any combination>
  - Embedded: host element and layout <...>; fallback without WebGL <still made by the scene / CSS gradient>; props
    with default and range <name: default (min–max), ...>; reduced-motion pose at t = <...>
  - Recorded: sizes <16:9, 9:16 ...>, length <...>; DOM layers in the frame <captions, title>
  - Interactive: inputs <pointer, touch, keys>; replayable script <?reel=...>
- **Profile:** <light / showcase / video> — reason: <...> (`scenewright-director/references/profiles.md`)
- **Reference device for measuring:** <e.g. integrated-GPU laptop, 1080p, Chrome>
- **Speed target:** <e.g. ≥ 30 fps>

## 2. Style and references

- **Style:** <realistic / stylized: style line name and its recognisable traits (`scenewright-director/references/styles.md`); subject in
  the same style or realistic>
- **Reference photos:** <yes (path; keep out of git if copyrighted) / no>
- **Features of the real thing** (from the photos or listed yourself): structure, variants, distribution, colour at a
  distance, light and dark, density...

## 3. Technical choices

- **Content source:** <code / model / mixed (which objects use models)> — risks told to the user: <...>
- **Renderer:** <Canvas 2D / hand-written WebGL2 / WebGPU / Three.js r1xx (pinned)>
- **Camera:** <fixed path / free / orbit / walk> — constraints: <...>
- **Audio:** <yes / no> — layers: <...>
- **Constraints:** <one file / offline / CDN allowed ...>
- **Formats:** <aspect, size, fps, length, platform per deliverable (`scenewright-director/references/formats.md`)>
- **Review loop:** <manual rounds / autopilot> — round cap <5>, time budget <180 min>, checkpoint after round 1 <yes/no>;
  state in `LOOP.json` (`scenewright-director/references/autopilot.md`)
- **Target:** <user's image / image generated from our screenshots / written target (style line + palette hexes)>; gates:
  <profile day/night/flat, or `SCENE-RANGES.json` calibrated from approved frames>

## 4. Content table and hand-off

| Item | Description | Owning skill | Technique / reference | Budget (per profile) |
|---|---|---|---|---|
| Layout, terrain | | `scenewright-procedural` | | |
| Hero objects | | `scenewright-procedural` or `scenewright-models` | | |
| Props, assembly | | `scenewright-procedural` (`scene-assembly.md`) | | |
| Light, shadows, sky | | `scenewright-lighting` | | |
| Materials | | `scenewright-materials` | | |
| Motion | | `scenewright-procedural` (`models` if a model is rigged) | | |
| Camera | | `scenewright-procedural` (`camera.md`) | | |
| Post-processing | | `scenewright-lighting` | | |
| Audio | | `scenewright-audio` (`references/synthesis.md`) | | |
| Gameplay (if playable) | | `scenewright-gameplay` | | |

## 5. Acceptance criteria

- [ ] <criteria the user cares about, measurable where possible>
- Acceptance checks for the loop (each one a named `__check()` invariant, range or gate, with its threshold and why;
  written before round 1 and not loosened later without the user: `verify-gates.md` §8, `autopilot.md` §2):
  - [ ] <e.g. `lampsOffRoad = 0` (lamps only on road verges)>
  - [ ] <e.g. `sheepAtNight = 0`>
  - [ ] <movable camera: `screenLockedObjects = 0` (`scripts/screen-lock.mjs`, `verify-live.md` §12)>
  - [ ] <each place, sign or event named above: `<thing>InView = true` in at least one view>
- [ ] Embedded section (if used): text readable and button clickable with WebGL off and after a lost context; paused
  off screen; reduced-motion pose; every prop changes the image (`conventions.md` §10, `verify-live.md` §11)
- [ ] No page errors in a long run of 60–120 s
- [ ] Speed target met on the reference device (the user measures with the HUD)
- [ ] Clay render shows no lighting or shadow bugs (3D scenes)
- [ ] No overlapping or floating objects; the camera never sees through objects (if controllable)

## 6. Praised (kept across rounds)

- <round N: what was praised — how to re-check it>

## 6b. Standing decisions and vetoes (paste into every critic and fixer prompt)

- <decision, in the user's words> (<date>)
- VETOED: <thing a critic or Claude suggested that the user rejected> (<date>, why)

## 7. Round log

| Round | Changes (built / assumptions) | Measured (target, value, status) | User feedback | Next |
|---|---|---|---|---|
| 1 | | | | |
