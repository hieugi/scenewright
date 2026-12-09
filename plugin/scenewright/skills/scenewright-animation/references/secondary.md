# Secondary motion: spring chains, cloth, colliders

Read this when: hair, tails, ears, cloth, capes or hanging props should follow the motion: spring chains, Verlet cloth, colliders, fixed step, wind, settle springs, pendulum props.

Contents
1. Spring chains
2. Cloth strips
3. Colliders from the skeleton
4. Budget
5. Body settle and hanging props
6. Cheaper than Verlet: shape springs and height-field cloth

## 1. Spring chains (hair, tail, ears, antennae)

VRM SpringBone style (`springStep`): each bone's tail point has inertia (Verlet with drag), is pulled toward where the
animation puts it (stiffness), falls with gravity, keeps the bone length, and is pushed out of sphere colliders **last**
(re-applying the length after the push pulled points back inside). Then each bone is aimed at its simulated tail, root
first.

| Chain | stiffness | drag | gravity | colliders |
|---|---|---|---|---|
| Tail (thick, 6 bones) | 0.22 | 0.22 | −0.5 | thighs, shins, torso |
| Ponytail (5 bones) | 0.3 | 0.28 | −0.9 | torso, chest, arms |
| Ears (2 bones) | 0.85 | 0.45 | −0.1 | none |

Substep when dt > 1/50. Reset the state when the character is teleported or the view switches.

## 2. Cloth strips (scarf tails, capes, banners)

- Grid of particles (4 × 14–18 for a scarf tail), row 0 pinned to anchors on a chest bone (computed in bone-local space
  at bind, carried every frame). Constraints: structural, shear, bending (two apart).
- Fixed 120 Hz substeps with anchor interpolation inside the frame; 6 iterations; damping 0.02; gravity −9.8; wind as an
  acceleration with gusts from a deterministic function of time.
- Collisions: capsules from bones (torso, chest top, head, arms, thighs, shins, plus hair and tail chains), radii
  including clothes; ground plane. Report particles still inside a capsule (0–3 per frame is fine) and NaN resets.
- A rigid collar (torus) on the chest bone hides the anchor seam. Material: knit stripes drawn on a canvas, sheen for
  fabric (`scenewright-materials`), double-sided.
- What it shows: on a jump the tails lift on the way up and fall back after landing; running streams them behind; turns
  swing them out.

## 3. Colliders from the skeleton

`boneCapsules(rig, spec)` builds world capsules every frame from bone heads/tails; `capsuleSpheres` samples them into
spheres for spring chains. Radii from the shape measurements (`measure_shape.py`), clothes included (puffy sleeves 8.5 cm).
Draw them (debug toggle) when tuning.

## 4. Budget

Springs: a few hundred operations per chain. Cloth: 2 tails × 72 particles × 6 iterations × 2 substeps ≈ 10 k
constraint solves per frame per character: negligible on the CPU next to rendering.

## 5. Body settle and hanging props

Two cheap springs that make any controlled character feel alive (papertrails, MIT; `templates/motion-feel.js`):
- **Settle spring:** forward lean (or a card's tilt) follows its target through an under-damped spring (~3.4 Hz,
  ζ 0.5–0.8), so the body **rocks back past upright once** when the character stops (`settleStep`). Roll into turns
  `−yawRate × 0.035`, capped at ~4°.
- **Hanging prop as a 2-axis pendulum** (lantern, bag, sword on a belt, keys): frequency **from the hang length**,
  f = √(g/L)/2π (the 1.5 Hz default is an ~11 cm hang; a 40 cm lantern is ~0.8 Hz; `scenewright-procedural`
  `templates/physical-timing.js` `pendulumHz`), ζ ~0.22, driven by the body's
  horizontal **acceleration** (not velocity), plus a small kick on each footstep event, clamped at ~28°
  (`pendulumStep`, `pendulumKick`, pass `hz`). *Why from length:* props of different lengths swinging in step look
  pasted on, and a long hang at 1.5 Hz reads as a toy.
  *Why acceleration:* a pendulum driven by velocity leans while walking at constant speed, which a hanging object does not do;
  it swings when the carrier starts, stops and turns.
- Sub-step every spring at **120 Hz** so the motion is the same at any frame rate. Amplitudes follow the motion style:
  calm diorama values above; action styles ×2–3.

## 6. Cheaper than Verlet: shape springs and height-field cloth

Verlet strips (§2) are right when cloth hangs, collides with a body and changes shape freely. Two cheaper models cover
common cases where it does not:
- **A page, card or flap that bends as a whole:** drive two or three scalars (bend, twist) with damped springs and map
  them to vertex positions with a fixed shape function. No constraints, no instability, analytic normals are possible:
  `recipes/page-bend.md`.
- **A flat cloth panel that ripples in place** (banner, card, curtain seen from the front): a height field on a grid
  stepped by the wave equation, forced by wind and the pointer: `recipes/wave-equation-cloth-card.md`.
- Both run in a fixed sub-step like the springs above. Index: `recipes/README.md`.

