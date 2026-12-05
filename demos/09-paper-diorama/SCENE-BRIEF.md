# Scene brief — 09 · Paper diorama

> Precedence when sources disagree: the user's explicit word > standing decisions (§6b) > style line > target >
> other references > critics > metrics.

## 1. Purpose and profile
- **Purpose:** a small game to explore: an endless pop-up paper world you walk through, built to test scenewright v0.31.0
  (chunked WFC, fold-up reveal, tilt-shift, tinted shadows, paper in code, follow camera, creatures, sound governor, save).
- **Profile:** light (integrated-GPU laptop, 1080p, Chrome) — the suite's default.
- **Reference device:** the user's laptop over the LAN; the dev machine (SwiftShader) checks images only.
- **Speed target:** ≥ 30 fps at 1080p on `?q=low`.

## 2. Style and references
- **Style:** pop-up papercraft / paper diorama (`scenewright-director` `styles.md` §2): printed cards with a cut edge, soft
  shadows tinted by the world, tilt-shift lens looking down. Subject (traveller, animals) in the same style.
- **Motion style:** calm toy / diorama (`scenewright-animation` `game-feel.md` §4) — **chosen by default** for this style line
  (the user's usual default is snappy action anime; ask on the next round).
- **Reference photos:** none; written target: the style line + palette roles (page cream, sage ground paler and less
  saturated than the pieces, warm red/orange/green pieces, ink dark brown, amber leak by day, navy at night).

## 3. Technical choices
- **Content source:** code only (prints drawn on a canvas atlas at load, fibre from `paper.js`, sound synthesised).
- **Renderer:** Three.js r170 (pinned, CDN), WebGL2, one card material for every piece, instanced per kind.
- **Camera:** follow camera with a still/soft/hard window and delayed look-ahead, fixed yaw, pitch 48°, FOV 28°;
  sight assist eases the angle when a house hides the traveller.
- **Audio:** grain paper footsteps and tile flaps through the event governor, a quiet felt-piano loop, chord-tuned chimes.
- **Formats:** 16:9 page; phones get the short-side lens rule. No video deliverable this round.
- **Gates:** `measure.mjs` profile `day` / `night` (no approved frames yet to calibrate from).

## 4. Content table and hand-off
| Item | Owning skill | Technique / reference |
|---|---|---|
| Endless tiles (meadow, forest, river, bridges, roads, lanes, houses) | `scenewright-procedural` | `wfc.md`, `templates/wfc.js` |
| Fold-up reveal | `scenewright-procedural`, `scenewright-animation` | `reveals-blending.md` §11, `game-feel.md` §4 hinge spring |
| Light, shadows, night | `scenewright-lighting` | `shadows-outdoor.md` §13 wrap + leak, frontal fill, night look |
| Paper surface, prints | `scenewright-materials` | `families-paper.md`, `templates/paper.js` |
| Tilt-shift, grade | `scenewright-procedural` | `stylized-post.md` §10 |
| Traveller, creatures | `scenewright-procedural`, `scenewright-animation`, `scenewright-gameplay` | `characters.md` §1/§5/§6, `secondary.md` §5, `creatures-ai.md` |
| Camera | `scenewright-procedural` | `game-camera.md` §10–11 |
| Input, save, loop | `scenewright-gameplay` | `loop-input.md`, `systems.md` |
| Audio | `scenewright-audio` | `references/music-events.md` §11–14 |

## 5. Acceptance criteria
- [x] No page errors (shot run exit 0; `__check().errors` empty after scripted walks).
- [x] Never walks into water (`__check().gameplay.invariants` empty).
- [ ] ≥ 30 fps at 1080p on the laptop (user, HUD `?hud=1`).
- [x] Clay render and key-only view show every shadow, shadows never black by day.
- [ ] Motion and sound feel calm and paper-like (user).

## 6. Praised (kept across rounds)
- (none yet: round 1)

## 6b. Standing decisions and vetoes
- Night should feel mysterious: sparse lights, dark gaps (user: "street lamps too dense, keep about 30 %; I want a sense of mystery when night falls"). Butterflies only now and then, at large flower clusters, varied in size and colour. Every pop-up piece, trees included, folds completely flat.
- No sheep at night (user: "At night there are no sheep."): sheep and chickens go in after dusk. The road creatures are chickens, sized to read (hen 0.4 H, rooster 0.46 H in the ratio table), not tiny birds (user: "too small; I can't tell whether they are chickens or birds").
- Rivers are wadeable (slow, ripple rings from the feet); biome variety in round 4
- "Ponds should be wadeable too": ponds and oases are waded like rivers, the frozen pond is walked on as ice; floating ducks glide away from a wader and come back (replaces "ponds block")
- "The character was made bigger, so creatures need to grow too; rebalance the main character against all objects": every kind's size comes from one ratio table against the hero (`RATIO` in `js/world.js`)
- "Flying birds appear too densely": one flock at a time, every 60-90 s
- Round 9 (user, final round): two more biomes. A **tropical rainforest** ("big old trees, a ground carpet, flowers, fruit; no houses and no street lamps; owls and bats at night, tropical creatures by day; forest trails; streams but no ponds") and a **spring blossom wood** ("peach and cherry blossom, white and pink; young leaves, spring shrubs, more flower beds; frequent light spring rain; butterflies when it is not raining; spring creatures; houses like the pine wood, rivers and ponds like the pine wood, with petals falling into them"). A **control panel** to choose the biome (reloads the page with `?biome=`), day/night and weather.
- 100 % code, no image/model/audio files (brief).
- Light profile baseline (suite default).

## 7. Round log
| Round | Changes | Measured | User feedback | Next |
|---|---|---|---|---|
| 1 | first build; one self-run critic pass + one fixer pass | see CHANGELOG round 1 | pending | fps on laptop, motion style, sound level |
