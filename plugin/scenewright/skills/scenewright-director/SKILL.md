---
name: scenewright-director
description: Lead skill of the scenewright suite. Plans and verifies a whole web scene or experience built mostly in code: a 3D scene to look at, a game, a product showcase, an animated wallpaper, an intro, a video. Asks purpose, performance profile and style, hands parts to the sibling scenewright skills, then checks the result with screenshots, critics and measured gates. Use whenever a request builds a full scene or touches several areas, even if the user never says "director"; for a one-area request (only a material, a model, a sound) use that sibling skill directly.
license: MIT
compatibility: Built and tested with Claude Code (Claude models); follows the Agent Skills format, so other clients can load it, untested there. Pages run in a modern browser (WebGL2/WebGPU). Test scripts need Node 20+; capture tools need playwright-core and a Chromium (env TB_PLAYWRIGHT_DIR, TB_CHROME).
metadata:
  suite: "scenewright"
  version: "0.46.0"
---

# scenewright-director: coordinating the `scenewright` skills

Sibling skills are named `scenewright-<name>` (scenewright-director, -procedural, -models, -lighting, -materials, -animation, -gameplay, -audio) — the same name in every host; the Claude Code plugin shows them as `scenewright:scenewright-<name>`.

This skill owns the **workflow and the shared contract**; the sibling skills own the **craft**:

| Skill | Craft |
|---|---|
| `scenewright-procedural` | Everything generated in code, no assets: shapes, scattering, scene assembly, motion, camera, raymarching, performance, video |
| `scenewright-models` | Bringing existing 3D models into a scene: sources and licences, normalising, optimising, loading, blending in |
| `scenewright-lighting` | Light sources, shadows, bounce light, light rigs, sky and atmosphere, exposure, tone mapping |
| `scenewright-materials` | Surfaces: physical values, layering, wear, close-up detail, glass and liquids |
| `scenewright-animation` | Characters that move: rigging (also unrigged or re-rigged models), clips in character space, controls, foot locking, props in hand, hair/tail springs, cloth, sounds on contact frames |
| `scenewright-gameplay` | Making it playable: loop and pause, input (keyboard, mouse, touch, gamepad), timing windows, character controller and collision, creatures and enemy AI, pickups and rewards, save, scripted runs |
| `scenewright-audio` | Sound in code: effects, ambience, music that follows style and game state, foley, many events at once, measured loudness |

A narrow request that goes straight to a sibling skill still follows the three habits and the verification below, at small
scale: no `SCENE-BRIEF.md` is needed, but ask briefly, verify per `references/verify.md` and keep the shared contract.

## Three habits

1. **Verify with a second pair of eyes.** Capture fixed camera poses and runs of consecutive frames, measure them
   (`scripts/measure.mjs`), and hand them to 2–3 critic subagents that see only the images, each with one focus area and a
   JSON reply, plus a blind old-vs-new judge (`scripts/ab-sheet.mjs`). One budgeted fixer per pass, at most 2–3 passes,
   with the user's standing decisions pasted into every prompt. No subagents in the client: `references/verify.md` §2.
   *Why:* whoever wrote the code sees what they meant to draw, not what is on screen. A critic that only sees stills misses
   motion bugs (stretching clouds, sparkling grain) that a viewer notices at once, as in the sky-flight demo.
   Details: `references/verify.md` §1–3, §8–10; prompts: `references/critic-prompts.md`.
2. **Keep the approved look.** When optimising, fixing feedback or adding variants, the approved version is the spec:
   compare A/B at the same `t` and pose against the baseline, keep a "praised" list and re-check every item before delivery.
   *Why:* in the sky-flight demo an optimisation pass went from 12 to 50 fps but was judged "worse than the previous
   version in every other way"; in the daisy-field demo a fix lost the swaying petals praised the round before.
   Details: `references/verify.md` §5–7.
3. **Observe the real thing before building it.** Before building anything real (plants, food, animals, products), list its
   structure, variants or growth stages, distribution, colour at a distance, and where it is light or dark, and write that
   into `SCENE-BRIEF.md` §2. Ask for reference photos at exactly two moments: before starting (when you realise you need
   them) and when the user says the result looks fake after delivery. Use photos to understand and for the critic to compare
   against, **not as textures**. For an unfamiliar subject, place or art style, look for references yourself first; when
   that finds little you can use (no search tool, thin or off-target results), say so and ask the user for more, naming
   what each image should show (the tree's trunk and crown, the far mountains, the water's edge).
   *Why:* in the ink wash demo the peach trees and pines were built from general knowledge and the user rejected them
   twice ("not peach trees"); four more pictures of the trees themselves fixed the shapes in one round.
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
- **How is it used:** as a section of a web page (embedded among other content), recorded to video, interactive, or
  several of these? Every scene follows the three-use contract (`references/conventions.md` §10) whatever the answer;
  the answer picks the checks (fallback, props, pause off screen for a section; exact frames and safe areas for video;
  input replay for interaction). *Why:* a hero section becomes a promo video and a video becomes a page; written for
  one use only, the scene is rewritten for the next.

After that, ask only what **changes the result**; pick profile defaults for the rest and say what you picked instead of
stopping to ask. Bundle it into **one round of at most 4 questions**:
- **Style:** realistic or stylized. If the user says "cartoon", "stylized", "anime" or "low-poly" without naming a line,
  **ask which style line**: offer 3–4 well-known lines (hand-painted anime backgrounds in the Ghibli tradition, black-outline
  cel shading, low-poly 3D toon, Pixar-like 3D), each with its look and its cost on the reference device; if there is a
  subject, ask whether it shares the style or looks real; if the user does not choose, use low-poly 3D toon. Details:
  `references/styles.md`.
  *Why:* in the stylized forest-flight demo the user said "cartoon" and pictured Ghibli-like painted backgrounds; the
  delivered low-poly toon was called "a bit off-brief".
- **Motion style** (when characters move or fight): ask which game feel — action anime (Genshin, Zelda: snappy,
  posed, flowing hair and cloth), bouncy cartoon (Fortnite, Ratchet: strong squash and stretch), heavy action (Souls,
  Monster Hunter: weighty wind-ups, long hit-stop). Details: `scenewright-animation` `references/game-feel.md`.
  *Why:* demo 08's first round moved like real life and was scored 7/10, "tiptoeing, afraid to break something";
  game motion is exaggerated and genre-specific.
- **Review loop** (whole scenes): **manual rounds** (the user gives notes after each round) or **autopilot** (rounds of
  build → verify → fix run on their own until a stop rule fires; the user reviews at the end, optionally after round 1).
  **State the cost and wait for a yes**: show the tokens and time from `scripts/loop.mjs estimate`, the round cap and the
  time budget, then end your turn. Asking for autopilot is not yet agreeing to its cost; with no answer, use manual. No
  money amounts unless the user asks (they depend on model and plan). For autopilot, also ask enough to write machine-checkable acceptance checks (mood, density, what must never
  happen). Details: `references/autopilot.md` §1–2.
  *Why:* demo 09 stopped for the user after each of nine rounds; for public use the user wanted a closed loop, with its
  token cost stated and manual rounds kept as an option.
- **Size the job before building** (several parts on one page, a game in a page, a film plus a page): estimate the
  rounds and the time of each, and plan rounds that each end in something the user can open within about an hour. If
  the estimate runs to many hours, propose the smallest version that shows the idea first (one part, one size, one
  variant) and grow it after the user has seen it. Checking cost scales the same way (`references/verify.md` §3).
  *Why:* a test build that merged a hero, a word game and a film into one scroll page ran over 15 hours in three
  milestones without a finished page, most of it in automated check matrices; the user stopped it, because a user on
  an ordinary plan could never finish a page that way.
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
5. Motion and camera (`scenewright-procedural`; characters, rigs, props and cloth: `scenewright-animation`).
   5b. **Gameplay** (`scenewright-gameplay`) when the scene is playable: loop and input first, then movement and collision,
   creatures and AI, feedback, save; it publishes a semantic state that `scenewright-animation` reads.
6. Post-processing (`scenewright-lighting`), then audio (`scenewright-procedural`).

After each layer, re-capture the same fixed poses to compare (`references/verify.md` §1). Every area follows the contract in
`references/conventions.md`: URL parameters, HUD, `window.__renderAt` / `__check`, robust frame loop, folder layout, NOTES.

### 4. Combined verification

| Check | How | Tool |
|---|---|---|
| Page errors, freezes | Long run of 60–120 s, read `__check().errors` and the console | `scripts/shot.sh`, `grade.mjs` |
| Hand-written shaders | Lint (undefined ranges, sine hashes), then compile and known-answer checks before any capture | `glsl-lint.mjs`, `glsl-check.mjs`, `references/verify-gates.md` §8 |
| Three.js API from memory | Lint against the pinned release: removed and renamed APIs, GLSL under WebGPU, pass order, render counters | `three-lint.mjs`, `references/verify-gates.md` §8 |
| Light and shadows | Clay render from 3–4 angles; `__check().light` | `shot.sh --query=clay=1` |
| Materials | Close-ups at 3–4 zoom levels; the `scenewright-materials` lookdev room | `shot.sh`, `sheet.mjs` |
| Motion, flicker | Consecutive frames; per-pixel variation | `flicker.mjs`, `sheet.mjs` |
| Screen-locked content | Two camera poses; nothing but declared camera followers keeps its screen place | `screen-lock.mjs`, `references/verify-live.md` §12 |
| DOM over the canvas, pops at a change, seams and halos | CSS set to the canvas's `t`; 1/120 s runs and a jump rule; line profiles; hide one group at a time to find the owner | `frames.mjs`, `motion.mjs`, `attribute.mjs`, `references/verify-live.md` §12 |
| Look kept after optimising or fixing | Same `t`, same pose as the baseline | `compare-look.mjs` |
| Overlaps, camera | `?check=1`, `?fuzz=1` | `__check()` |
| Audio | Record per button; peak, length, loop seams | `record-sfx.mjs` |
| Speed | **The user measures with the HUD on the profile's reference device** | LAN link |
| Exposure, colour, lens, detail | PASS/WARN gates, calibrated from approved frames | `measure.mjs` |
| Comparing two versions | Blind A/B: a page for people, a sheet for critics | `ab-visual.mjs`, `ab-sheet.mjs`, `listen-page.mjs` |
| Gameplay | Scripted run through the input path, walk probes, invariants | `?reel=`, `__check().gameplay` |
| Visual judgement | 2–3 focused critics + a world-logic critic + a regression judge; one budgeted fixer per pass | `references/critic-prompts.md` |
| Round decision | Record gates, critic scores and the judge; continue / stop / ask by rule | `scripts/loop.mjs`, `references/autopilot.md` §3–5 |

Capturing, briefing the critic, round limits and look comparison: `references/verify.md`. On a machine without a GPU
(software rendering such as SwiftShader), screenshots only check the image; **fps is always measured on the real device**.
Tool usage: `scripts/README.md`.

### 5. Delivery and feedback rounds

- **Manual mode:** after each round, show the round (views, what changed, what the machine could not check) and wait for
  notes. **Autopilot:** run the next round yourself until `scripts/loop.mjs decide` says STOP or ASK_USER, stopping at the
  checkpoint if one was agreed, then hand over the best round (`references/autopilot.md` §4–6). Either way the round is
  the same (§3 there): build or fix by a subagent, hard gates, measured gates, motion and sound, fresh critics run by you.

- Video profile: export frame by frame with a fixed time step and a locked resolution (`scenewright-procedural`
  `references/animation-video.md` §4); sizes, safe areas and the encode per platform: `references/formats.md`.
- Deliver a LAN viewing link (`references/conventions.md` §7), what to check, and how to measure fps.
- If the user says realism is off ("looks fake", "doesn't look like it"), ask for a reference photo or what exactly is off
  **before fixing**.
- Each round: update `SCENE-BRIEF.md` (round log, praised list, **standing decisions and vetoes** §6b), re-check the praised
  list, and fold only general lessons into the sibling skills, never a patch for one scene.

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
- **Unbounded critic loops:** a cap on rounds is not a cap on time. Every critic and fixer prompt carries a budget (tool
  calls, edits, captures, minutes) and the standing decisions; stop by the rules in `references/verify.md` §3.
- **An autopilot loop nobody agreed to:** never start one without stating its token and time cost and getting a yes;
  default to manual rounds. A loop that can only check stills misses most of what the user notices: write their intent
  as acceptance checks first (`references/autopilot.md` §2).
- **Trusting a PASS:** metrics see exposure, colour and lens, not shapes or composition; a frame can pass every gate and
  still score 3/10 with critics (`references/verify-gates.md` §8).

## Files

| Path | Read when |
|---|---|
| `references/profiles.md` | Choosing light / showcase / video: devices, browsers, APIs, speed targets, budgets, what each sibling skill picks |
| `references/runtime.md` | Choosing the renderer (hand-written WebGPU, Three.js, hand-written WebGL2, Canvas 2D) and when to let the user choose; page lifecycle (pause when hidden, reduced motion, context loss, teardown, dt-based time) |
| `references/styles.md` | The user asks for a stylized look: how to ask for a style line, table of common lines (look, cost, technique: painted, cel, toon, pixel lines, ink wash, ballpoint and pencil on paper...), default, traps |
| `references/verify.md` | Verifying anything: stills and frame runs, the image-only critic, lean rounds with budgets and stopping rules, fps on the real device, optimising without losing the look, keeping what was praised |
| `references/verify-gates.md` | Measured gates, declaring gates before the data, negative controls, gaps pass, which target to judge against (§8–10) |
| `references/verify-live.md` | Lifecycle checks before handing over, checks a still frame cannot make: motion, interaction, CSS and canvas together, jumps, which layer owns a pixel (§11–12) |
| `references/autopilot.md` | Offering manual rounds or the closed autopilot loop (with its cost), what a round contains, when to continue, stop or ask, state on disk, hand-over (§1–6) |
| `references/autopilot-mechanics.md` | What the loop cannot judge; running agents, captures and waits; rules for agents (§7–8) |
| `references/critic-prompts.md` | Spawning a critic, regression judge or fixer: copy-and-fill prompts, focus areas, standing-decisions block, world-logic critic |
| `references/formats.md` | A platform, screen or size is named (Reels, Shorts, 4K, phone), any non-16:9 frame, exporting video |
| `references/conventions.md` | Building any page: URL parameters, HUD, check API, robust frame loop, deliverable folder, NOTES, LAN viewing, A/B; one scene used three ways: embedded section, recorded video, interaction (§10) |
| `templates/scene-brief.md` | Stage 2 |
| `scripts/` | Running the test toolkit (`scripts/README.md`) |
