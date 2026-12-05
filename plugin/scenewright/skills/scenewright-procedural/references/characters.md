# Characters in code: 2D, 3D, seeded

Read this when: a character is built in code: 2D Canvas skeletons and cycles, IK, sprite atlases, seeded variety, flat cards in 3D, card puppets, crowds.

Rigging, clips, controls, props in hand, hair/tail springs and cloth for 3D characters (code-built or models) are in
`scenewright-animation`: it has a tested runtime and a full demo (08). This file keeps 2D characters, seeded variety and quick
rigid-part creatures.

This is **not in the two source projects** (apart from abyssal's mathematically built fish and manta rays) and **has not been through a human-graded test**. These are common techniques; when you use them, say so to the user and tune with a critic loop that includes motion sequences.

Contents
1. 2D characters on Canvas
2. Controlled seeded characters
3. 3D characters
4. Motion that looks alive
5. Flat cards in a 3D world
6. Characters built from cards that never cut through each other
7. Crowds at scale

## 1. 2D characters on Canvas

**Structure:**
- **Skeleton** = a joint tree (hip → torso → neck → head; shoulder → upper arm → forearm; hip → thigh → shin → foot), each joint a length and angle. Draw with `ctx.save()`, `translate(length, 0)`, `rotate(angle)`, draw the part, recurse.
- **Parts** are vector shapes (ellipses, capsules, Béziers) with outline, light shadow, 2–3 tones. Flat or bold-outline styles look good more easily than attempted detail.

**Motion cycles are functions of a phase `φ`.** For walking and running, **`φ` advances with the distance actually moved**, not
with time: `φ += moved / stepLength · π` each frame, where `moved` is the distance after collision (`scenewright-animation`
`templates/motion-feel.js`: `gaitAdvance`, `gaitSettle`, `gaitLegs`).
- *Why:* `φ = t · speed` keeps the legs cycling when the character is blocked, slowed or accelerating, so the feet slide
  (the classic "moonwalk"). Driving the phase by distance makes the stance foot move exactly with the ground.
- **Stance leg linear in distance, swing leg eased:** the planted thigh goes from `+A` to `−A` linearly over one step (π of
  phase), the swinging one is smoothstepped. Legs π apart.
- **Footstep events** fire when `φ` crosses a multiple of π (left/right alternate) — sound, dust and the camera bob use the
  same event, so they never drift from the picture.
- **Stopping:** ease `φ` to the nearest stance (`rate ≈ 14/s`) **without** firing a footstep.
- Knee bends on the lift phase `max(0, sin(φ + offset))`; arms opposite to the same-side leg; torso bob `|sin φ|·h`, leaning
  forward when running. Amplitudes follow the motion style (`scenewright-animation` `game-feel.md` §1: action anime walk thigh ±34°;
  a calm diorama puppet ±34° legs with only 3 % hop).
- **Jump:** anticipation (crouch, squash), launch (stretch along the motion), airborne (limbs spread), landing (squash, recover).
- **Idle:** very light breathing `sin(0.3·2π·t)` in torso and shoulders, seeded random blinks.
- **Hit:** recoil, 1–2 white flash frames, slight shake.

**Feet on the ground (2-bone IK):** on slopes, place the foot at the target point; knee angle by the law of cosines `cos θ = (a² + b² − d²) / 2ab`. Without it, feet slide or sink.

**Sprite atlas:** at load, pre-draw each action as 8–12 frames into an `OffscreenCanvas`, then `drawImage` one frame at runtime. Worth it for crowds; the main character can be drawn live. Store per frame `x, y, w, h` **plus a foot anchor** (`footY`, `anchorX`) and one `unit` (pixels per world unit), so every pose stands on the ground at the same scale; see §5 for cards in a 3D world.

**Generated pixel art:** draw at low resolution (for example 32×32), upscale with `imageSmoothingEnabled = false`, palette of 4–8 colours, 1-pixel outline darker than the part's base colour.

**Classic 2D pixel games (top-down or side view)**, everything drawn in code (source: top-down action and jetpack
explorer case studies, whose image assets are replaced here by code):
- **Draw order:** fixed layers (ground, ground decals, shadows, walls, objects behind, actors, objects in front, roofs)
  plus a y-sort of actors and tall props by their foot y. A prop the player walks around picks its layer each frame
  by comparing its foot y with the player's; a held sword drawn behind the body while it points up.
- **Blob shadows** are one cached radial-gradient ellipse drawn in a pass before actors, offset 5–10 px below the
  sprite and squashed as the sprite rises (jumps, flying bob ±1.5 px).
- **Darkness with light holes** (caves, night): fill a screen-size layer with black at 0.75 alpha, cut holes with
  `destination-out` radial gradients (one per light, additive overlap), then draw it over the world; in WebGL, one
  pass summing `1 − clamp(d/r)` over a constant-size light array (WebGL1 loops need a constant bound plus `break`).
- **White hit flash:** draw the sprite to a scratch canvas, `globalCompositeOperation = 'source-in'`, fill white,
  draw that over the sprite for 0.15–0.2 s (`scenewright-gameplay` `feedback.md` §7 for the full hit recipe).
- **Frame timing:** idle frames with uneven durations (1.2, 0.1, 2.4, 0.1 s) give a blink without extra code; a short
  "stop" pose (3 frames, about 0.22 s) between walk and idle makes halting read; facing comes from the aim angle in
  four diagonal quadrants with a 0.25 rad margin so aiming straight right still reads as a chosen side.
- **Particles as pixels:** dust puffs every 0.22 s while walking (move 6 px back, grow, rise), a fan of 5 on a dodge
  roll, death bursts of about 20 squares thrown up in an arc with their own gravity (a separate cosmetic physics
  step, so debris never pushes actors), squashing their width to fake a coin flip; colour ramps by age.
- **Parallax backgrounds** and **tile edges**: `recipes/parallax-layers-2d.md`, `recipes/autotile-2d.md`. Text and HUD:
  `recipes/pixel-font-hud.md`, `recipes/typewriter-text.md`. A sprite that must turn in 3D: `recipes/sprite-to-voxels.md`.

## 2. Controlled seeded characters

- **Parameterise within a mould:** head/body ratio, limb lengths, build, hair/ear/horn style (from a list), palette (curated sets, not random per colour), accessories; each in an approved range, dependent ones moving together (long legs, long stride; chibi: small body, bigger head).
- **Mirror symmetry** for "sprite generator" pixel art: generate the left half from noise or probabilities, mirror it; lock required cells (eyes, outline).
- **Self-grade and reject bad seeds:** contrast against the background, shape fill (not too sparse, not too solid), required identifying parts present (eyes). If it fails, try the next seed. Put the seed in the URL so good characters can be shared.

## 3. 3D characters

**Rigid parts** (easiest; suits low-poly, robots, toys):
- Each part is a mesh (rounded box, capsule, lathe) on a joint node rotated by the phase as in 2D (§1: distance-driven for walking); hide joints with small spheres.
- Hand-written WebGL: one instance set per part type, joint matrices on the CPU (a few dozen per character) or in the vertex shader by phase.

**Skinned skeleton** (continuous skin bending at joints):
- Build a bone hierarchy, then geometry from an SDF of blended capsules (soft `smin`, then Surface Nets, like abyssal's whale tail) or a loft along the bones.
- Skin weights: each vertex takes the 2–4 nearest bones by distance to the bone *segment*, `w ∝ 1/(d^p)`, normalised, smoothed around joints.
- Three.js: `SkinnedMesh` + `Skeleton` (`threejs.md` §7). Hand-written WebGL: pass bone matrices through a uniform or texture and skin in the vertex shader.

**Creatures without a human skeleton** (fish, birds, snakes, jellyfish): a wave running along the body with position-dependent phase, entirely in the shader (`animation-video.md` §2, fish and manta). Cheap and good-looking.

## 4. Motion that looks alive

- **Overlap and follow-through:** tip parts (tail, hair, ears, clothing) lag the root, via damped springs or phase lag `sin(φ − k·depth)`.
- **Squash & stretch** on jump and landing, **anticipation** before big actions, **ease in/out** instead of linear.
- **Imperfect symmetry:** legs differ slightly in amplitude, head tilts a little; characters of the same type are phase-offset by seed.
- **Weight:** heavy characters bob deep and slow; light ones bounce fast.
- Check with consecutive frame sequences and a motion critic (`scenewright-director` `references/verify.md` §1–2). Motion faults do not show in stills.

## 5. Flat cards in a 3D world (cut-outs, paper, 2.5D)

Flat characters and creatures (paper cut-outs, sprites in a 3D diorama, board-game pieces). From papertrails (MIT), whose
animals are one `InstancedMesh` of quads (2 draw calls for all of them) with a per-instance atlas rectangle.
- **The hero the player steers is not a flip card.** Build it as a 3D card puppet (a printed slab or box with front,
  back, side and top prints, or a front card crossed by a profile card) and turn the whole puppet to the smoothed
  heading (roll into turns from the yaw rate). Check with a scripted walk N / E / S / W. *Why:* in demo 09 the
  traveller was one mirrored card, so walking away from the camera still showed his face (the user's first note);
  papertrails turns a 3D puppet with a printed back. The flip below is for small creatures and props.
- **Flat creatures must read at their on-screen size:** give each a size in the ratio table and a silhouette that names
  it (a hen: comb, wattle, fanned tail, plump body, legs; 0.4 H, a rooster 0.46 H). *Why:* the user could not tell
  whether small ground birds were chickens or birds (demo 09).
- **Turning = a paper flip:** scale the card's width by `|faceK|` (floor 0.1, so it never vanishes edge-on), where `faceK`
  eases toward ±1 at ~11/s, and mirror the UVs while it is negative. *Why:* rotating a flat card 180° shows it edge-on for
  several frames and looks like a bug; the flip reads as a card being turned over.
- **Normal tilted toward the sky** (about half up, half toward the camera): a card facing the camera still catches the key
  light and the sky instead of going grey.
- **Walk cycles:** 2 frames alternating, at most ~9 swaps/s, swapped on the distance-driven phase (§1), plus a tiny hop.
- **Pop-in with overshoot:** scale `1 + 2.4(u−1)³ + 1.4(u−1)²` over ~0.3 s (a card springing up), shrink-away to leave;
  never a fade for a physical style.
- **Foot anchors** from the atlas (§1) pin every pose to the ground.
- **Creased-card birds and leaves:** two planes in a shallow V; flap by scaling the fold depth.

## 6. Characters built from cards that never cut through each other

For papercraft and cut-out puppets in 3D (papercraft, MIT, `mechanisms.md` §12):
- Each body part = a frontal card plus a profile card behind it; overlapping parts sit at least **2 card thicknesses**
  apart in depth.
- Limb pivots sit just outside the body outline; a limb hung in front needs depth ≥ `overlap · sin(swing) + thickness`.
- **Automated check:** pose the figure through two stride cycles (and every action's extreme pose), test every pair of cards
  for intersection, list the pairs. Zero is the target; run it after every change to the figure or a clip.
  *Why:* card intersections flicker (z-fighting) and break the "real paper" illusion at once, but only at some poses, so
  stills miss them.

## 7. Crowds at scale

For dozens to thousands of walking people or animals (a city street, a stadium, a herd), see `scenewright-animation`
`references/runtime.md` §9 (clips baked into a bone-matrix texture, GPU skinning per instance, pools per variant × LOD,
blob contact shadows, seeded streaming with a spawn budget, anti-clone pass).
