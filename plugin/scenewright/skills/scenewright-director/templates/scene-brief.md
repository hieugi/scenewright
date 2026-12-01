# Scene brief — <scene name>

> Copy this file to `SCENE-BRIEF.md` next to the deliverable and fill it in. Every sibling skill reads it before doing its
> part. Update it every fix round.

## 1. Purpose and profile

- **Purpose:** <scene to look at / game / product showcase / animated wallpaper / intro / video>
- **Profile:** <light / showcase / video> — reason: <...> (`director/references/profiles.md`)
- **Reference device for measuring:** <e.g. integrated-GPU laptop, 1080p, Chrome>
- **Speed target:** <e.g. ≥ 30 fps>

## 2. Style and references

- **Style:** <realistic / stylized: style line name and its recognisable traits (`director/references/styles.md`); subject in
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
| Audio | | `scenewright-procedural` (`audio.md`) | | |

## 5. Acceptance criteria

- [ ] <criteria the user cares about, measurable where possible>
- [ ] No page errors in a long run of 60–120 s
- [ ] Speed target met on the reference device (the user measures with the HUD)
- [ ] Clay render shows no lighting or shadow bugs (3D scenes)
- [ ] No overlapping or floating objects; the camera never sees through objects (if controllable)

## 6. Praised (kept across rounds)

- <round N: what was praised — how to re-check it>

## 7. Round log

| Round | Changes | User feedback | Next |
|---|---|---|---|
| 1 | | | |
