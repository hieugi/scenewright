# User-controlled camera: constraints, collision, detail that follows the camera

Read this when: the user moves the camera (free, orbit, walk, third-person follow) or the scene is a diorama: types, near-plane radius, bounds, collision, detail that follows the camera, game follow camera, random tests.

Use when the user moves or rotates the camera: explorable scenes, games, product viewers. For a fixed flight path see
`animation-video.md` §3.

Proven source: abyssal-garden's camera collision (per-block distance field, sliding along walls), kelp blades shrinking near
the camera, particles wrapped around the camera. Game cameras (follow, diorama, isometric): `game-camera.md`. The rest is common game practice, **not yet through a graded test round**.

Contents (section numbers are stable; moved sections keep their numbers: §10–12 in `game-camera.md`)
1. Choosing a camera type
2. Why you can see inside objects
3. Movement bounds
4. Collision: data already there from scene building
5. Orbit camera
6. Soft objects: flowers, grass, leaves
7. Closed, filled models
8. Detail and life that follow the camera
9. Verification: random camera fuzzing

## 1. Choosing a camera type

| Type | Suits | Main constraint |
|---|---|---|
| Fixed flight path | Video, scene to look at (sky-flight demo) | None: the world is built around the path |
| Free (fly or swim) | Open world to explore (abyssal) | Bounds, collision, minimum height |
| **Orbit** | Product showcase, studio, materials | Min/max distance, pitch limits, spring arm |
| First-person walk | Rooms, architecture, games | Floor, steps, capsule collision |
| Third-person follow | Games, flights following a subject | Window + look-ahead + springs (`game-camera.md` §10), spring arm or sight assist; video follow: `animation-video.md` §3 "Subject-following camera" |
| Diorama / top-down | Toy worlds, papercraft, tactics | Long lens from above (`game-camera.md` §11), calm window (`game-camera.md` §10.2), rotate around blockers (`game-camera.md` §10.5) |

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
    see-through holes, so it tips or rotates the camera (`game-camera.md` §10.5) instead.
- **Rotate around the blocker** instead of pulling in or fading when the framing matters (top-down, diorama): `game-camera.md` §10.5.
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
