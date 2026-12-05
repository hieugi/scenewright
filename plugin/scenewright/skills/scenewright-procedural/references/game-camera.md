# Game cameras: follow, diorama framing, orthographic and isometric

Read this when: a game camera follows the player (window, look-ahead, springs, speed cues, sight assist), a diorama needs miniature framing, or the game uses an orthographic or isometric camera.

Split from `camera.md` (same section numbers; the other sections are there). §10–11 come from shipped browser games (papertrails, MIT; a browser city game case study) with a tested template, `templates/follow-camera.js`.

Contents
10. Game follow camera: window, look-ahead, springs, speed cues, sight assist
11. Diorama / miniature framing
12. Orthographic / isometric game camera

## 10. Game follow camera: window, look-ahead, springs, speed cues, sight assist

Template: `templates/follow-camera.js` (pure math, tested in `tests/follow-camera.test.mjs`): `smoothDamp`, `windowPull`,
`FollowCamera`, `fovForSpeed`, spring `springKick`/`springStep`, `rollFromYawRate`, `SightAssist`. Sources: papertrails'
follow camera (MIT) and a browser city game case study; numbers below are starting points, scale distances by the hero's
height H.

### 10.1 SmoothDamp on every framing value

Every value the camera uses (distance, height, side offset, FOV, look-ahead, yaw goal) goes through a **critically damped
spring** (`smoothDamp`, value + velocity). Mode changes (walk → sprint → swing → combat) then only change targets, never
the camera's position or velocity. *Why:* lerping by `k·dt` restarts from zero velocity on every change of target, so each
mode switch produces a visible jerk; a spring keeps velocity continuous. It also has a known steady-state lag:
**≈ speed × smoothTime** behind a target moving at constant speed (used in §10.3).

### 10.2 Still zone, soft zone, hard edge

Per screen axis, three nested regions around the focus point:

| Region | Default (× H, sideways / up / down-depth) | Camera |
|---|---|---|
| Still zone | 1.0 / 0.4 / 0.6 (calm diorama: 1.7 / 0.7 / 1.0) | does not move: the hero walks around inside the frame |
| Soft zone | up to the hard edge | picks up the excess with `smoothstep(still, hard, offset)` |
| Hard edge | 2.2 / 1.1 / 1.4 | never crossed: the focus is clamped so the hero stays inside |

*Why:* a camera locked to the hero moves on every idle shuffle and every footstep bob; viewers read that as nervous. The
window lets the camera **rest when nothing important moves** (papercraft's "the camera rests when nothing moves").
Action games use a small still zone (sideways 0.3–0.6 H), calm exploration a large one.

### 10.3 Delayed look-ahead with lag compensation

- Lead only after **0.35–1.1 s of steady movement** in one direction (dot of successive directions ≥ 0.9); reset when the
  direction changes or the hero stops. *Why:* leading on every tap makes the camera swing back and forth on small corrections.
- Lead distance = `lookAhead + speed × smoothTime`. The second term cancels the follow spring's own lag (§10.1), so the
  **on-screen** lead is exactly `lookAhead`. Without it a fast hero drifts behind the centre however large `lookAhead` is.
- Lead more when walking toward the camera (papertrails: 2.4 vs 1.0 H): the hero needs room to see what comes.
- Fast traversal (swinging, flying, gliding): cap the lead (~2 m), and damp its **vertical** part hard in the air so the view
  does not nod with every arc. Lag behind fast motion slightly instead (`−k·v`, soft-clamped with `tanh` to 0.5–0.8 m):
  a camera that trails a little sells speed.

### 10.4 Speed and impact cues (action styles)

| Cue | Value (starting point) | Why |
|---|---|---|
| FOV with speed | base 58° + 13° × `smoothstep(12, 44 m/s, speed)`, +5° in a dive | the cheapest way to feel speed; widen through the FOV spring, never step |
| Distance and height per mode | table per mode (ground, sprint, air, swing, combat), all smoothed | one camera, many feels |
| FOV punch on impact | kick a spring (stiffness ~140, damping ~16), amount 0.12 + 0.55 × severity | the hit lands in the lens, not only the body |
| Launch kick | camera pulls back and FOV widens, springs back | sells a jump or a release |
| Landing dip | a second spring kicked down by landing severity | weight |
| Roll from yaw rate | `−0.04 × yawRate`, clamped to ±0.09 rad (~5°) | banking reads as speed; more than ~5° causes discomfort |
| Shake | trauma² (`scenewright-animation` `game-feel.md` §2) | reserve for hits and heavy landings |

Calm styles (diorama, toy, cozy) use none of these except a tiny hand-held drift (amplitude ~0.035 H at ~0.07 Hz).

### 10.5 Sight assist: rotate around the blocker

When the hero is hidden, ease the **angle** instead of pulling in (keeps the composition) or fading (breaks a physical style):
- Probe 3 rays (thigh, chest, head) to the hero ~10 times a second; act when ≥ 2 are blocked for 0.4 s.
- Try offsets **gentlest first**: pitch +5°, yaw ±7°, then +10° / ±14°, then a wider tier ×1.3; take the first that clears.
- Ease to it critically damped over ~0.8 s; keep it until the plain view has been clear for 0.6 s; re-choose at most every
  1.2 s. *Why:* without hysteresis the camera hunts between two offsets when the hero walks along a row of trees.
- Fall back to the spring arm (`camera.md` §5) only when no offset clears (tight interiors).
- A combat camera can also drift its yaw toward an attacker winding up off-screen when the mouse has been idle (hand-off with
  `scenewright-gameplay`).

### 10.6 Check

Add to `?fuzz=1` (`camera.md` §9): a scripted walk with stops, turns and a reversal; assert the hero never leaves the hard edge, the
camera stays still while the hero idles in the still zone, and focus velocity has no step at mode changes. Frame sheets
(`scenewright-director` `references/verify.md` §1) for the critic: "does the camera hunt, nod or lag?".
- **Sight tests use the real silhouette of tall pieces** (canopy radius and height), not their walk blockers: trunk discs
  never registered 2–2.6 H crowns in demo 09, so the hero vanished behind trees with the assist idle. Where crowns pack
  too densely for the assist to rotate clear, add the dithered cut-out of `camera.md` §5.

## 11. Diorama / miniature framing

For tilt-shift, toy-world, papercraft and board-game looks:
- **Long lens, looking down:** vertical FOV 24–32°, pitch 40–55° down, no horizon in frame; the ground runs past every edge.
  *Why:* a wide lens at eye level makes the world full-size; a narrow FOV from above is how a photo of a model is taken.
- **Hero 6–10 % of the frame height**, off-centre; large blurred foreground pieces along the bottom edge help the scale read.
- Pair with tilt-shift depth of field (`stylized-post.md` §10) and the calm follow window (§10.2).
- Frames of other shapes keep the lens on the **short side** (`scenewright-director` video formats): a 9:16 frame comes ~1.33× closer.
- **Turn the diorama camera ~20° off the tile grid** so grid roads become diagonal leading lines; then make input
  screen-relative and card facing relative to the camera yaw (demo 09 round 4, after critics called the grid road
  "centred, leading nowhere").

## 12. Orthographic / isometric game camera

For tower defense, tactics boards and pixel dioramas seen from a fixed angle (source: an isometric tower-defense case
study; render side: `recipes/pixel-diorama-render.md`):
- **Fixed yaw 45°, pitch about 38°, orthographic.** The view height fits the board on any aspect: blend between a
  "fit width" and a "fit tall" height by the aspect ratio (narrow phones need the tall fit), then divide by zoom.
  *Why:* a fixed yaw keeps pixel snapping valid and the board's diagonals readable; free rotation breaks both.
- **Zoom toward the pointer:** after changing zoom from z0 to z1, move the target by
  `(pointer − centre) · unitsPerPixel · (1 − z0/z1)`, with the vertical part divided by `sin(pitch)` because the ground
  is foreshortened. Clamp zoom between "whole board visible" and about 3×; ease toward the target zoom with
  `pow(ratio, 1 − exp(−dt·9))` so wheel, pinch and buttons share one path.
- **Pan on the ground plane:** screen drag converts to ground motion with the same `sin(pitch)` factor; clamp the
  target to the board.
- **Follow the action when nobody steers:** target = weighted mean of units (weight `1 + 2.5·progress`, ×1.5 while
  hit, ×16 for a boss) and recently active towers, plus a base weight at the centre; clamp the radius by aspect;
  damp twice (about 0.9 s then 0.8 s). Zoom out for transitions, in a little for a boss.
- **Hand-off:** any drag, zoom or key puts the camera in manual mode; a "Follow" button returns it
  (`scenewright-gameplay` `systems.md` §6). Transitions take the camera back automatically.
