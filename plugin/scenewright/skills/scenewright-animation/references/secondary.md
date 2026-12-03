# Secondary motion: spring chains, cloth, colliders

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
