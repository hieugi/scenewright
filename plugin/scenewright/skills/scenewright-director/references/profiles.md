# Project profiles: light, showcase, video

Read this when: you choose the light, showcase or video profile: devices, browsers, APIs, speed targets, budgets, and what each sibling skill picks per profile.

Chosen in stage 1 and written into `SCENE-BRIEF.md`, the profile sets the **budget** and **technical choices** of every sibling
skill; siblings read it from the brief instead of setting their own targets.

Ask by purpose, not jargon: "Will many people open this on all kinds of devices, or is it a demo on one strong machine?".
If unclear, default to **light**: a test scene written "for a desktop GPU" ran at 12 fps on the viewer's laptop.

## Profile table

| | **Light** (most browsers) | **Showcase** (strong machine) | **Video** (frame by frame) |
|---|---|---|---|
| Purpose | Websites, public products, many viewers, phones | Demos, exhibitions, a prepared machine | MP4 clips, intros, ads |
| Reference device | Integrated-GPU laptop, mid-range phone | Desktop with a discrete GPU; still runs at a lower level on an integrated GPU | Anything, even without a GPU (slow) |
| Browsers | Chrome, Edge, Firefox, Safari | Desktop Chrome or Edge | Headless Chrome |
| Graphics API | WebGL2 (or Canvas 2D); WebGPU only with a fallback | WebGPU allowed (WebGL2 fallback if easy) | Any |
| Speed target | ≥ 30 fps at 1080p on an integrated GPU; ≥ 24 fps on phones | 60 fps on a discrete GPU; static scenes may hold still, then converge | None; every frame correct |
| On-screen budget (guide) | ≤ 200 draw calls, ≤ 1–2 M triangles, textures ≤ 150 MB (phones ≤ 80 MB) | Much wider, by measurement | Memory only |
| Size and load | Code ≤ 300 KB, models ≤ 10 MB total; first image ≤ 3 s | Tens of MB; 5–10 s load with progress bar | Irrelevant |
| Light and shadows | Baked or computed once; 1 shadow map ≤ 2048; no per-frame `transmission`; light post | Accumulated soft shadows, SSAO/GTAO, `transmission`, path tracing for static scenes, volumetrics | Maximum, many samples per frame |
| Materials | Base + main layer, 512–1024 textures, cheap glass and subsurface, shader detail only up close (`scenewright-materials` profile table) | Full layer stack, 2048+, `transmission`, subsurface, real geometric detail | Maximum |
| Geometry | Aggressive LOD, early switch to simple forms, instancing | Later LOD, more near detail | Maximum where needed |
| Quality levels | Picked at load and locked; lowered only under sustained overload | Default high, low level for weaker machines | Not needed |
| Speed check | The user measures with the HUD on the reference device (required) | On the demo machine | Export time |

fps is always measured on the person's real target device, never on the build machine: software rendering says nothing
about speed.

## What each sibling reads from the profile

- **`scenewright-procedural`:** renderer, raymarch budget (`raymarch.md`), distance-based detail, instance counts, audio voices (light:
  few; showcase: many layers).
- **`scenewright-models`:** triangle and texture budget per model, compression, one file or several.
- **`scenewright-lighting`:** baked or dynamic, shadow type, bounce light (light: baked AO and fake bounce; showcase: accumulation or
  path tracing).
- **`scenewright-materials`:** texture resolution, layer count, real `transmission` or the cheap version.

The **video** profile uses the frame export in `scenewright-procedural` `references/animation-video.md` §4.
