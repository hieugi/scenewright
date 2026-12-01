# Changelog

What changed in each version of the `scenewright` skills, why, and which demo it came from. Versions are those of the
plugin (`plugin/scenewright/.claude-plugin/plugin.json`). The review rounds of a demo are in its own `CHANGELOG.md`.
"Laptop" means an integrated-GPU laptop. Skill files are cited as `file.md §N`.

## v0.23.2

### Demos
- **06 Desert island**: one view in five times of day and seven weathers, fully in code. Fire is a pure function of time
  and weather, and rare visitors come as visits.
- **05 Pizza studio**: shadows that stay attached, and the limits of food and glass in pure code.
- **04 Daisy field**: the run without the skill won the first round. Observe the real plant before building it.
- **03 Mossy brick and rusted steel**: weathering that has a cause, and why materials became their own skill.
- **02 Game sound effects**: short, harsh impacts, variants you can hear apart, loops without a seam.
- **01 Sky flight at sunset**: stability over time beats detail; keep the approved look while optimizing.

### Added
- Five skills: `scenewright-director`, `scenewright-procedural`, `scenewright-models`, `scenewright-lighting`,
  `scenewright-materials`.
- A shared test toolkit (screenshots, flicker, audio capture, blind A/B pages) and tests of the template code.

## Earlier versions

| Version | Main change |
|---|---|
| v0.22 | Sun through a forest canopy from one opacity map; grass in three layers |
| v0.21 | Style families, comfortable follow camera, music that fits the style |
| v0.19–0.20 | Model as mold: shape from a model, color from code |
| v0.18 | Shared workflow moved to the director |
| v0.16–0.17 | Materials skill; materials generated in code only; evaluation light kept apart from presentation light |
| v0.14–0.15 | Lighting skill; shadows by profile |
| v0.13 | Models built in Blender from reference pictures |
| v0.12 | Director skill and the shared test toolkit |
| v0.11 | Models skill |
| v0.10 | Scene assembly with overlap checks, indoor shadows, glass |
| v0.7–0.9 | Constrained camera, vegetation, a frame loop that survives errors |
| v0.5–0.6 | Three.js, sound effects, variants that keep the approved look |
| v0.3–0.4 | Ray-marching speed; optimizing without changing the look |
| v0.1–0.2 | Procedural skill; verification includes motion |
