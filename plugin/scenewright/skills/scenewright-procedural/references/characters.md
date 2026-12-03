# Characters in code: 2D, 3D, seeded

Rigging, clips, controls, props in hand, hair/tail springs and cloth for 3D characters (code-built or models) are in
`scenewright-animation`: it has a tested runtime and a full demo (08). This file keeps 2D characters, seeded variety and quick
rigid-part creatures.

This is **not in the two source projects** (apart from abyssal's mathematically built fish and manta rays) and **has not been through a human-graded test**. These are common techniques; when you use them, say so to the user and tune with a critic loop that includes motion sequences.

## 1. 2D characters on Canvas

**Structure:**
- **Skeleton** = a joint tree (hip → torso → neck → head; shoulder → upper arm → forearm; hip → thigh → shin → foot), each joint a length and angle. Draw with `ctx.save()`, `translate(length, 0)`, `rotate(angle)`, draw the part, recurse.
- **Parts** are vector shapes (ellipses, capsules, Béziers) with outline, light shadow, 2–3 tones. Flat or bold-outline styles look good more easily than attempted detail.

**Motion cycles are functions of phase `φ = t · speed`:**
- **Walk / run:** thigh `±A·sin φ`, knee bends on the lift phase `max(0, sin(φ + offset))`, legs π apart; arms opposite to the same-side leg; torso bob `|sin φ|·h`, leaning forward when running.
- **Jump:** anticipation (crouch, squash), launch (stretch along the motion), airborne (limbs spread), landing (squash, recover).
- **Idle:** very light breathing `sin(0.3·2π·t)` in torso and shoulders, seeded random blinks.
- **Hit:** recoil, 1–2 white flash frames, slight shake.

**Feet on the ground (2-bone IK):** on slopes, place the foot at the target point; knee angle by the law of cosines `cos θ = (a² + b² − d²) / 2ab`. Without it, feet slide or sink.

**Sprite atlas:** at load, pre-draw each action as 8–12 frames into an `OffscreenCanvas`, then `drawImage` one frame at runtime. Worth it for crowds; the main character can be drawn live.

**Generated pixel art:** draw at low resolution (for example 32×32), upscale with `imageSmoothingEnabled = false`, palette of 4–8 colours, 1-pixel outline darker than the part's base colour.

## 2. Controlled seeded characters

- **Parameterise within a mould:** head/body ratio, limb lengths, build, hair/ear/horn style (from a list), palette (curated sets, not random per colour), accessories; each in an approved range, dependent ones moving together (long legs, long stride; chibi: small body, bigger head).
- **Mirror symmetry** for "sprite generator" pixel art: generate the left half from noise or probabilities, mirror it; lock required cells (eyes, outline).
- **Self-grade and reject bad seeds:** contrast against the background, shape fill (not too sparse, not too solid), required identifying parts present (eyes). If it fails, try the next seed. Put the seed in the URL so good characters can be shared.

## 3. 3D characters

**Rigid parts** (easiest; suits low-poly, robots, toys):
- Each part is a mesh (rounded box, capsule, lathe) on a joint node rotated by `t` as in 2D; hide joints with small spheres.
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
