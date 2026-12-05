# Presentation page: showing materials at their best

Read this when: you build the page the user sees for a material (presentation light, not the evaluation rigs).

Contents
1. Lookdev to judge, presentation page to show
2. Fix the presentation intent before building
3. Presentation lights
4. Tone mapping and exposure
5. Check by numbers
6. Bland defaults to avoid

---

## 1. Lookdev to judge, presentation page to show

The industry separates two jobs:
- **Lookdev (judging):** fixed neutral lights, exposure on 18 % grey, a turntable, to catch materials that only work under
  one light. In `scenewright` this is the lookdev room (`lookdev.md`) with the `scenewright-lighting` standard rigs (`rigs.md` §6).
- **Presentation (final image):** lights designed to show the material off: key, fill, rim, bounce cards, black flags for
  dark edges, backlight for glass and liquid, deliberate exposure compensation.

Rule: **do not change a material to suit the shot; change the lights.** A material that passed lookdev stays; the page
changes only lights, exposure and composition.

*Why:* in one round of the materials lookdev tests the no-skill runs won 3 of 4 cases, and in **all four** the brightest
region (image p95) of the with-skill run was lower: 0.36 vs 0.41, 0.43 vs 0.84, 0.46 vs 0.56, 0.55 vs 0.67. Those runs
carried the evaluation rig (lux exposure, PBR Neutral, dark background) onto the delivered page: correct but dull, "not
appetising". Sources: Unity HDRP Look Dev; ModelViewer; Khronos PBR Neutral README.

## 2. Fix the presentation intent before building

Write 3 lines in NOTES:
1. **Feeling:** appetising and warm (food), clean and premium (porcelain, glass), old and damp (mossy brick)...
2. **Main light and direction:** e.g. a large softbox back-left, backlight for a bottle.
3. **One accent** the viewer sees first (the tomato highlight, the streak down a bottle, moss in raking sun). Put the
   boldness in one place; keep the rest correct and quiet.

## 3. Presentation lights

Take a situational `scenewright-lighting` rig (`rigs.md`: product and food, three-point, outdoor by time of day...), not a lookdev
rig. For materials:
- **Glossy objects and glass shine by what they reflect:** large bright panels in the env (`envFromPanels`), vertical
  strip lights for bottles and glasses, black flags at the sides for dark defining edges. A small point light gives a
  small weak highlight; an empty env leaves metal, porcelain and glass dead.
- **Key:fill about 3:1** (2:1 to 4:1) for products; higher for deliberate low-key.
- **Food:** key from back-side or side; rim or backlight so oil, cheese and slice edges glow; slightly warm.
- **Small relief** (moss, mortar, knife marks, threads): one low raking light casting small shadows.
- Check with `?clay=1` that presentation lights do not break shapes or shadows (`scenewright-lighting` `verify.md`).

## 4. Tone mapping and exposure

These belong to `scenewright-lighting`; follow it rather than local conventions:
- `units-exposure.md` §6, the **evaluation / presentation** table: presentation is exposed **for the subject**, often
  0.5-1.5 EV above metered.
- `tonemapping-post.md` §8: PBR Neutral adds no contrast; presentation uses Neutral or AgX **plus post-tone-mapping
  contrast** (`GRADE_SHADER`, `Accumulator({ grade })`).
- Example: `scenewright-lighting/templates/example-product-studio.html` with `?look=present` (default) and `?look=eval`.

Compensate with lights or exposure, **never with albedo**. Record the choice in NOTES; keep tone mapping fixed between
feedback rounds.

## 5. Check by numbers

Shared targets: `scenewright-lighting` `tonemapping-post.md` §10. Measure with `meterCanvas(..., { targets })` over the main object
(`screenRect`) on the tone-mapped image:

| Check | Target | If it misses |
|---|---|---|
| Main object | p95 ≥ 0.75, p05 ≤ 0.15 | Compensate by `stopsToTarget(p95, 0.8)` and re-measure; add panels, reduce fill |
| Glossy, wet, glass | p99 ≥ 0.85, p05 ≤ 0.1 | Enlarge or add env panels, move the key |
| Object vs background | 1-2 stops brighter; 4-6 stops means a "cut-out on black" | Raise the background or light it |
| Subject colour | Main colours (tomato flesh, cheese) as saturated as `?debug=albedo` | Reduce the wet or translucency layer whitening it (`families-organic.md` §1) |

Record in NOTES and `__check().light`. Misses are fixed in **the lights** (§1); only the last row is a material fault.

*Why:* after the lights were separated, the with-skill runs reached p95 0.68 and 0.77 (no-skill 0.63 and 0.72) and won a
full case for the first time (porcelain + board + linen). The food case still lost: washed-out tomato slices and a
background 4.6 stops darker than the food.

## 6. Bland defaults to avoid

- One directional light plus a `HemisphereLight`, nothing bright to reflect.
- An empty env or the default `RoomEnvironment` for a product shot.
- A flat mid-grey background as bright as the object.
- PBR Neutral at lux-correct exposure with no compensation and no highlight measurement.
- Every object equally glossy.
- Camera at eye level, straight on.
- The lookdev rig reused for presentation.
