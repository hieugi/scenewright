---
name: scenewright-director
description: Lead skill of the scenewright suite. Plans and coordinates a whole web scene or experience - a 3D scene to look at, a game, a product showcase, an animated wallpaper, an intro, a video, a landscape with a controllable camera. Asks purpose and profile (light for an integrated-GPU laptop, showcase for a strong machine, video rendered frame by frame), style, reference photos and content source (code or models), writes SCENE-BRIEF.md, hands work to scenewright-procedural, scenewright-models, scenewright-lighting and scenewright-materials, then verifies the result. Owns the shared page contract (URL params, HUD, check API, NOTES) and the test toolkit (screenshots, grading, blind A/B, flicker, audio capture, LAN viewing). Use it whenever a request builds a full scene or touches several areas, even if the user never says "director". For a narrow one-area request (only a material, a model, a sound), use that sibling skill directly.
---

# scenewright-director: coordinating the `scenewright` skills

This skill owns the **workflow and the shared contract**; the sibling skills own the **craft**:

| Skill | Craft |
|---|---|
| `scenewright-procedural` | Everything generated in code, no assets: shapes, scattering, scene assembly, motion, camera, raymarching, performance, audio, video |
| `scenewright-models` | Bringing existing 3D models into a scene: sources and licences, normalising, optimising, loading, blending in |
| `scenewright-lighting` | Light sources, shadows, bounce light, light rigs, sky and atmosphere, exposure, tone mapping |
| `scenewright-materials` | Surfaces: physical values, layering, wear, close-up detail, glass and liquids |

A narrow request that goes straight to a sibling skill still follows the three habits and the verification below, at small
scale: no `SCENE-BRIEF.md` is needed, but ask briefly, verify per `references/verify.md` and keep the shared contract.

## Three habits

1. **Verify with a second pair of eyes.** Capture fixed camera poses and runs of consecutive frames, and hand them to a
   critic subagent that sees only the images, never the code. Fix and repeat, at most 2 rounds.
   *Why:* whoever wrote the code sees what they meant to draw, not what is on screen. A critic that only sees stills misses
   motion bugs (stretching clouds, sparkling grain) that a viewer notices at once, as in the sky-flight demo.
   Details: `references/verify.md` §1–3.
2. **Keep the approved look.** When optimising, fixing feedback or adding variants, the approved version is the spec:
   compare A/B at the same `t` and pose against the baseline, keep a "praised" list and re-check every item before delivery.
   *Why:* in the sky-flight demo an optimisation pass went from 12 to 50 fps but was judged "worse than the previous
   version in every other way"; in the daisy-field demo a fix lost the swaying petals praised the round before.
   Details: `references/verify.md` §5–7.
3. **Observe the real thing before building it.** Before building anything real (plants, food, animals, products), list its
   structure, variants or growth stages, distribution, colour at a distance, and where it is light or dark, and write that
   into `SCENE-BRIEF.md` §2. Ask for reference photos at exactly two moments: before starting (when you realise you need
   them) and when the user says the result looks fake after delivery. Use photos to understand and for the critic to compare
   against, **not as textures**.
   *Why:* in the daisy-field demo both versions built the icon "one stem, one flower", while real plants branch, carry
   buds, half-open and open heads on the same plant, grow in clumps and are dark under the canopy. How to observe per area:
   `scenewright-procedural` `references/vegetation.md` §1 (shapes, plants), `scenewright-materials` `references/observe-reference.md` (surfaces).

## Five-stage workflow

### 1. Ask and set up

**Ask the purpose first**, because it picks the profile and the profile drives every later choice:
- What is the scene for (to look at, a game, a showcase, a wallpaper, a video)? Who watches, on what device? → profile
  `light` / `showcase` / `video` (`references/profiles.md`). If unclear, default to **light**: an integrated-GPU laptop at
  ≥ 30 fps, 1080p. Strong machines get a higher quality level; they are never the baseline.
  *Why:* a test scene written "for a desktop GPU" ran at 12 fps on the viewer's actual laptop.

After that, ask only what **changes the result**; pick profile defaults for the rest and say what you picked instead of
stopping to ask. Bundle it into **one round of at most 4 questions**:
- **Style:** realistic or stylized. If the user says "cartoon", "stylized", "anime" or "low-poly" without naming a line,
  **ask which style line**: offer 3–4 well-known lines (hand-painted anime backgrounds in the Ghibli tradition, black-outline
  cel shading, low-poly 3D toon, Pixar-like 3D), each with its look and its cost on the reference device; if there is a
  subject, ask whether it shares the style or looks real; if the user does not choose, use low-poly 3D toon. Details:
  `references/styles.md`.
  *Why:* in the stylized forest-flight demo the user said "cartoon" and pictured Ghibli-like painted backgrounds; the
  delivered low-poly toon was called "a bit off-brief".
- **Reference photos** (habit 3): ask when the result depends on understanding a real thing (a plant species, a dish, a
  product, a specific place), when realism is the goal, or when the brief is vague. One question; with no photos, carry on
  and list the features yourself.
- **Content source:** when the hero object is food, a person, an animal or a real product, the viewer can get close and
  realism is the goal, ask: draw it in code (one file, no assets, but organic things easily look like plastic or toys up
  close) or use a model for that object only (more real, but adds files, size, load time and credits; `scenewright-models` then asks
  where the model comes from). If the user said "no assets", or the scene is imaginary or stylized, default to code and
  don't ask.
  A third option fits organic objects that need the right shape but are **small on screen or never seen up close**: **use the
  model as a mould**. Shape comes from the model, colour and surface are generated in code; light, no scanned images on the
  page (`scenewright-models` `references/model-guided.md`). For a **realistic** scene with large organic foreground objects (old
  trunks, roots, rock outcrops), offer the mould in the first round: going realistic exposes missing shape more than missing
  shading (in the realistic forest-flight test the critic flagged repeated Y-shaped trunks, hemisphere rocks and rootless
  bases, not materials). Offer all three options; if the user can't decide, recommend one from the object's on-screen size
  at the closest view, with a one-sentence reason that includes the number.
  *Why:* in the desert-island test scene the person was about 58 px tall under a fixed camera; shape from a model with colour
  in code was judged "realistic, no problem", while close up it would have looked fake. In the pizza-studio demo (all in
  code) both versions were judged "passable but not usable" for an ad shot; organic food and glass were the weakest parts.
- **Renderer** (`references/runtime.md`): if the user hasn't said and the choice matters a lot, offer 2–3 options with
  trade-offs; if the brief answers it, pick and give the reason.
- **Camera, audio, constraints** (size, one file, offline, what may be non-generated such as fonts, an engine, layout data):
  ask only when the brief doesn't answer them.

### 2. Write the scene brief

Copy `templates/scene-brief.md` to `SCENE-BRIEF.md` next to the deliverable and fill in: purpose, profile, references and
observed features, technical choices, **the content table with the owning skill for each item**, acceptance criteria and the
"praised" list. Every sibling skill reads this file before doing its part.

### 3. Hand off

Load the sibling skills from the table (Skill tool), one area at a time, building from large to small:

1. **Layout and large shapes** (`scenewright-procedural`; `scenewright-models` for model-based objects), including overlap-free assembly
   (`scenewright-procedural` `references/scene-assembly.md`).
2. **Light, shadows and atmosphere** (`scenewright-lighting`; raymarched fog in `scenewright-procedural`). Do this early: atmosphere sets most
   of the scene's character and ties everything together. Check with a **clay render** (`?clay=1`) before materials.
3. **Materials** (`scenewright-materials`).
4. Detail, scattering, camera-dependent level of detail (`scenewright-procedural`).
5. Motion and camera (`scenewright-procedural`; `scenewright-models` if a model is rigged).
6. Post-processing (`scenewright-lighting`), then audio (`scenewright-procedural`).

After each layer, re-capture the same fixed poses to compare (`references/verify.md` §1). Every area follows the contract in
`references/conventions.md`: URL parameters, HUD, `window.__renderAt` / `__check`, robust frame loop, folder layout, NOTES.

### 4. Combined verification

| Check | How | Tool |
|---|---|---|
| Page errors, freezes | Long run of 60–120 s, read `__check().errors` and the console | `scripts/shot.sh`, `grade.mjs` |
| Light and shadows | Clay render from 3–4 angles; `__check().light` | `shot.sh --query=clay=1` |
| Materials | Close-ups at 3–4 zoom levels; the `scenewright-materials` lookdev room | `shot.sh`, `sheet.mjs` |
| Motion, flicker | Consecutive frames; per-pixel variation | `flicker.mjs`, `sheet.mjs` |
| Look kept after optimising or fixing | Same `t`, same pose as the baseline | `compare-look.mjs` |
| Overlaps, camera | `?check=1`, `?fuzz=1` | `__check()` |
| Audio | Record per button; peak, length, loop seams | `record-sfx.mjs` |
| Speed | **The user measures with the HUD on the profile's reference device** | LAN link |
| Comparing two versions | Blind A/B | `ab-visual.mjs`, `listen-page.mjs` |
| Visual judgement | Image-only critic, with reference photos if any; at most 2 rounds | — |

Capturing, briefing the critic, round limits and look comparison: `references/verify.md`. On a machine without a GPU
(software rendering such as SwiftShader), screenshots only check the image; **fps is always measured on the real device**.
Tool usage: `scripts/README.md`.

### 5. Delivery and feedback rounds

- Video profile: export frame by frame with a fixed time step and a locked resolution (`scenewright-procedural`
  `references/animation-video.md` §4).
- Deliver a LAN viewing link (`references/conventions.md` §7), what to check, and how to measure fps.
- If the user says realism is off ("looks fake", "doesn't look like it"), ask for a reference photo or what exactly is off
  **before fixing**.
- Each round: update `SCENE-BRIEF.md` (round log, praised list), re-check the praised list, and fold only general lessons into
  the sibling skills, never a patch for one scene.

## Coordination traps

- **Asking too much:** ask only what changes the result, at most 4 questions per round, defaults for the rest.
- **Skipping the profile:** a sibling skill that targets "a strong machine" on its own makes the scene slow on the user's
  device. The profile lives in the brief and every area reads it.
- **Materials before the light is right:** shadow bugs get blamed on materials. Clay render first.
- **Each area grading itself:** run the combined verification in stage 4 with the shared tools and A/B; don't trust each
  area's own report.
- **Rewriting from scratch each round:** it drops praised details; edit the existing version and check the list.
- **Dropping the critic when time runs out:** shorten it, don't skip it; at least one side-by-side against the baseline at
  the end (`references/verify.md` §3).

## Files

| Path | Read when |
|---|---|
| `references/profiles.md` | Choosing light / showcase / video: devices, browsers, APIs, speed targets, budgets, what each sibling skill picks |
| `references/runtime.md` | Choosing the renderer (hand-written WebGPU, Three.js, hand-written WebGL2, Canvas 2D) and when to let the user choose |
| `references/styles.md` | The user asks for a stylized look: how to ask for a style line, table of common lines (look, cost, technique), default, traps |
| `references/verify.md` | Verifying anything: stills and frame runs, image-only critic, lean rounds, fps on the real device, optimising without losing the look, keeping praised items, extending approved content |
| `references/conventions.md` | Building any page: URL parameters, HUD, check API, robust frame loop, deliverable folder, NOTES, LAN viewing, A/B |
| `templates/scene-brief.md` | Stage 2 |
| `scripts/` | Running the test toolkit (`scripts/README.md`) |
