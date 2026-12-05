# User-controlled camera: constraints, collision, detail that follows the camera

Read this when: the user moves the camera (free, orbit, walk, third-person follow) or the scene is a diorama: types, near-plane radius, bounds, collision, detail that follows the camera, game follow camera, random tests.

Use when the user moves or rotates the camera: explorable scenes, games, product viewers. For a fixed flight path see
`animation-video.md` §3.

Proven source: abyssal-garden's camera collision (per-block distance field, sliding along walls), kelp blades shrinking near
the camera, particles wrapped around the camera. §10–11 come from shipped browser games (papertrails, MIT; a browser city
game case study) with a tested template. The rest is common game practice, **not yet through a graded test round**.

Contents
1. Choosing a camera type
2. Why you can see inside objects: the radius rule
3. Movement bounds
4. Collision: data already there from scene building
5. Orbit camera: limits, spring arm, fading occluders
6. Soft objects: flowers, grass, leaves
7. Closed, filled models
8. Detail and life that follow the camera
9. Verification: random camera fuzzing
10. Game follow camera: window, look-ahead, springs, speed cues, sight assist
11. Diorama / miniature framing
12. Orthographic / isometric game camera

---

## 1. Choosing a camera type

| Type | Suits | Main constraint |
|---|---|---|
| Fixed flight path | Video, scene to look at (sky-flight demo) | None: the world is built around the path |
| Free (fly or swim) | Open world to explore (abyssal) | Bounds, collision, minimum height |
| **Orbit** | Product showcase, studio, materials | Min/max distance, pitch limits, spring arm |
| First-person walk | Rooms, architecture, games | Floor, steps, capsule collision |
| Third-person follow | Games, flights following a subject | Window + look-ahead + springs (§10), spring arm or sight assist; video follow: `animation-video.md` §3 "Subject-following camera" |
| Diorama / top-down | Toy worlds, papercraft, tactics | Long lens from above (§11), calm window (§10.2), rotate around blockers (§10.5) |

Controls must be smooth: mouse through two low-pass stages, velocity easing toward target (`animation-video.md` §3), no shake
(comfortable camera, same section).

## 2. Why you can see inside objects

The culprit is usually not "camera passes through the wall" but **the near plane cutting into the object**: the camera centre
is a few cm from the surface, but the near-plane corners are already on the other side, showing the inside.

**Treat the camera as a sphere** large enough to enclose the near plane:

```
r ≥ near · √(1 + tan²(fovH/2) + tan²(fovV/2))      (plus about 20 % safety margin)
```

Keep that sphere out of objects and you never see through.
- Close-up scenes (studio, product): `near` about 1–5 cm. Pair with a reversed depth buffer (abyssal: `depthCompare:
  'greater'`, infinite far) or logarithmic depth so distant objects don't z-fight.
- Wide scenes (field, terrain): `near` about 5–10 cm is enough.

## 3. Movement bounds

- Room bounding box, or max radius of the field, plus minimum height above ground (from the heightmap) and maximum height. All
  shrunk by the radius `r` from §2.
- **Soft bounds:** within 0.5–1 m of the bound, outward velocity fades with `smoothstep` before the hard clamp. The camera slows
  and stops instead of hitting an invisible wall.
- **Hide the bounds:** rooms have walls; open worlds use far fog or a raised terrain rim (abyssal: a ring of tall rock); the
  camera can never reach a spot that shows the world's edge.

## 4. Collision: data already there from scene building

**Advantage of procedural scenes:** shapes are described mathematically from the start, so collision data comes free.

- **SDF scenes** (terrain, sculptures, caves): use the density function itself. Abyssal bakes signed distance to int8 (±1 m) in
  4×4×4 blocks near the surface (about 2 MB); fully empty or solid blocks store one flag (`geometry.md` §1).
- **Builder scenes** (tables, chairs, lamp stands): while building, record a simple collider per object (AABB/OBB box, capsule,
  sphere) in a list or `userData` (the harbor FPS does this). Sphere–box and sphere–capsule closest-point tests are very cheap.
- **Heightmap** (field): minimum height `h(x, z) + r`, plus slope so the camera slides along.

**Movement** (abyssal's `collide()`):
1. Split the frame's movement into steps **shorter than the radius**, so thin objects (tabletop, plate, steel sheet) can't be
   tunnelled.
2. Each step: measure signed distance to the nearest object. If touching (distance < r), push out along the normal (gradient)
   by the penetration depth and **remove the velocity component into the surface**: the camera **slides** instead of stopping
   dead.
3. Repeat the push 2–3 times to escape corners pinched between two faces.
4. Smooth the output position slightly so it doesn't jitter when stuck in a corner.

## 5. Orbit camera

- **Limits:** min and max distance; pitch that can't dive under the table or floor nor flip over the top; the target is clamped
  inside the display area too.
- **Spring arm (as in third-person games):** each frame, sweep a sphere of radius `r` from the target to the desired camera
  position. If blocked (lamp stand, wall, camera body), place the camera just in front. When clear, **ease back out**: pull in
  fast, release slowly, no jerk.
- **Fade occluders** instead of pulling in: thin objects between camera and target (cable, lamp stand, branch) fade by dither or
  alpha based on distance to the view ray. Good when pulling in would break the composition.
  - Cheapest version: in the material, discard by a screen-space hash (interleaved gradient noise) every fragment inside a
    cylinder of radius ~0.45 × hero height around the camera→subject segment, keeping ~25 % (papertrails, MIT). Depth stays
    written for DOF and AO, the shadow pass is untouched, no extra pass.
  - Thin standing pieces near the subject (cards, signs, reeds) can **tip aside** toward the side they stand on (ease ≈ 0.2 s)
    instead of fading; it reads as the world making room. Pick one per style: a calm or "physical" style (paper, toys) vetoes
    see-through holes, so it tips or rotates the camera (§10.5) instead.
- **Rotate around the blocker** instead of pulling in or fading when the framing matters (top-down, diorama): §10.5.
- Studio: combine with progressive accumulation while the camera is still (`threejs.md`): draw fast while rotating, converge
  when the hand stops.

## 6. Soft objects: flowers, grass, leaves

Don't block the camera on every flower, but don't let it enter a petal either (back faces and insides show). Use both:
- **Part around the camera:** in the vertex shader, push tips away from the camera by horizontal distance, using the same bend
  function as wind, like game grass parting around a character.
- **Shrink or fade:** within about 0.5–2 m of the camera, scale width to 0 or dither out. Abyssal does this for kelp
  (`ss(.6, 2.2, distance_to_camera)` multiplied into width).
- The ground beneath stays solid (§4).

## 7. Closed, filled models

- Objects must be **watertight**: no open edges, no single-sided faces visible from behind.
- Anything the viewer can look into needs real insides: a cut pizza slice needs crust, sauce, cheese in the cut; a halved
  tomato needs flesh and seeds.
- **Safety net:** shade back faces (`!front_facing`) dark or in the interior colour instead of like the outside, in case §2
  still leaks.

## 8. Detail and life that follow the camera

Core principle 3 ("stage the scene around the camera") applied to a **user-controlled camera**: detail and life are spent
where the camera sees clearly, appearing and disappearing as it moves, the open-world game approach.

**Geometric LOD generated from one seed:**
- Each object has its own seed. Every level (real geometry near, quad/billboard mid, dot far, finally just colour in the
  ground shader) reads **the same seed**: colour, orientation, size, petal count stay put. Approaching, the object "sharpens"
  rather than turning into something else; asset-based games must hand-author every level.
- Level thresholds have **hysteresis** or a fade band, so a camera parked on a threshold doesn't flicker.
- Choose level by **screen size** (distance over focal length), not raw distance, so lens zoom works too.

**Life (insects, birds, fish, passers-by) spawned in a ring around the camera:**
- Spawn only in the clearly visible zone, e.g. 1.5–8 m ahead and in frame. Outside it, creatures leave or vanish off-frame,
  **never in front of the viewer**.
- **Behaviour has LOD too:** near = full (fly in, land on a wind-swayed flower, slow wingbeat, leave); mid = path only; far =
  none. High-altitude camera → no detailed insects.
- **Choose spots on purpose:** pick a flower large on screen and in focus as the landing spot. The lander follows the host's
  motion (CPU evaluates the same sway function as that flower).
- **Keep it reproducible:** creatures "exist" by `hash(space cell, time cell, seed)`; the camera only decides which are
  **shown**. Return to the same place and time and you meet the same one. This extends "events are functions of `t`"
  (`variants.md`) with a spatial dimension.
- **Fixed budget** (e.g. at most 4 detailed insects at once) from a preallocated pool, no per-frame allocation.
- This is an **art choice**, not realism: frequency, species, on/off should be user parameters (like weather type).

## 9. Verification: random camera fuzzing

Camera bugs rarely show in a few screenshots; they show when the user plays around. Add a test mode (`?fuzz=1` or the
verification API):
- Move and rotate randomly for thousands of seeded steps: room corners, against the tabletop, hard drags, orbit then dive.
- Each step, check with the distance function or colliders (no render): camera centre and 4 near-plane corners outside
  solids; inside bounds and above ground; soft objects within 0.5 m shrunk or parted.
- On a violation, log the pose and screenshot it.
- Add a sequence of the camera sliding along a wall or stuck in a corner; ask the critic whether it shakes.

Runs on a machine without a GPU, since it needs only geometry and collision.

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
- Fall back to the spring arm (§5) only when no offset clears (tight interiors).
- A combat camera can also drift its yaw toward an attacker winding up off-screen when the mouse has been idle (hand-off with
  `scenewright-gameplay`).

### 10.6 Check

Add to `?fuzz=1` (§9): a scripted walk with stops, turns and a reversal; assert the hero never leaves the hard edge, the
camera stays still while the hero idles in the still zone, and focus velocity has no step at mode changes. Frame sheets
(`scenewright-director` `references/verify.md` §1) for the critic: "does the camera hunt, nod or lag?".
- **Sight tests use the real silhouette of tall pieces** (canopy radius and height), not their walk blockers: trunk discs
  never registered 2–2.6 H crowns in demo 09, so the hero vanished behind trees with the assist idle. Where crowns pack
  too densely for the assist to rotate clear, add the dithered cut-out of §5.

## 11. Diorama / miniature framing

For tilt-shift, toy-world, papercraft and board-game looks:
- **Long lens, looking down:** vertical FOV 24–32°, pitch 40–55° down, no horizon in frame; the ground runs past every edge.
  *Why:* a wide lens at eye level makes the world full-size; a narrow FOV from above is how a photo of a model is taken.
- **Hero 6–10 % of the frame height**, off-centre; large blurred foreground pieces along the bottom edge help the scale read.
- Pair with tilt-shift depth of field (`lighting-post.md`, tilt-shift section) and the calm follow window (§10.2).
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
