# Blending models with a code-drawn scene

Read this when: a model must blend with a code-drawn scene: scale, lighting, contact shadow, camera, style.

Typical case: room, table, lamps, sky, terrain in code (`scenewright-procedural`); a few real objects as models. Goal: the viewer
can't tell which object is a model. This file points to the other skills' techniques rather than repeating them.

Contents
1. Scale: everything in meters, placed by real size
2. One lighting
3. Contact: no floating, no intersecting
4. Camera: never inside a model
5. One style
6. Code additions to a model
7. Verification

---

## 1. Scale

- Meters throughout. Code parts at real size (table 0.75 m, plate 27 cm); each model placed by **one** measured real
  dimension: `fitModel({ size: { maxXZ: 0.32 } })`.
- Reference sizes when the user gives none:

  | Object | Size |
  |---|---|
  | Pizza, medium / large | 28–33 cm diameter, crust 1–2.5 cm |
  | Dinner plate | 26–28 cm |
  | Round wooden board | 30–40 cm |
  | Tomato / cherry tomato | 6–8 cm / 2–3 cm |
  | Onion | 7–9 cm |
  | Olive oil bottle, 500 ml | 27–30 cm tall |
  | Table top | 0.72–0.76 m high |
  | Chair seat | 0.43–0.47 m high |
  | Adult | 1.55–1.85 m |

- Shoot the placed model next to a familiar object (plate, chair): a 20 % error is obvious.

## 2. One lighting

- **One `scene.environment`** for everything, built from the procedural sky or studio via `PMREMGenerator`
  (`scenewright-lighting` `indirect.md` §4, `sky-sun.md` §5). No separate HDR for the model.
- Same `envMapIntensity` as the code parts; direct lights and one shadow map shared by both.
- The model's albedo is the object's true color: compare it with code parts under the same light. Scans often come out
  brighter or darker (baked scan lighting, `intake.md` §5) — correct with `material.color`, not a private light.
- Roughness/metalness of bought or scanned models is often wrong or uniform: set it from the real material and add shader
  detail (`scenewright-materials` `approach.md` §5: `checkPBR`, oily gloss on cheese, wet tomato cuts; test in the lookdev room
  with `?lib=`).

## 3. Contact

- A model joins procedural's placement system (`scenewright-procedural` `scene-assembly.md`) like any object: colliders from
  `collectColliders`, computed placement on a support, automatic overlap checks.
- Bottom **touches** the support (`anchor: 'bottom'`), then sinks 1–2 mm so no light gap shows from low angles.
- **Contact shadow:** the key light's shadow map is too coarse at the contact. Add a soft dark layer — a small plane with
  a soft shadow texture baked at load, or contact AO in the support's shader from the distance to the model's bbox.
  Without it the model looks pasted on.
- Stacked objects (toppings, leaves on a plate): place by the bbox below, sunk in slightly.
- Fit the shadow camera tightly around the models. Indoor shadows, bias, contact and softbox shadows: `scenewright-lighting`
  `shadows.md`; support AO for objects on a table: `supportAO` in `scenewright-lighting` `templates/lighting-rig.js` (stops the
  environment lighting the model's underside through the table).

## 4. Camera

- `collectColliders(THREE, root, { pad })` → per-mesh AABBs → the shared collision list (`scenewright-procedural`
  `scene-assembly.md` §1) used by the camera system (`camera.md`: camera as a near-plane-sized sphere, soft boundary).
- Complex shapes (characters, plants): per-mesh AABBs suffice; never collide against scan triangles (costly, holey).
- Orbit pivot = the placed model's bbox center; the closest distance (collider + near plane) decides texture size
  (`budget-optimize.md` §2).

## 5. One style

- A real scan next to simple code objects makes them look like toys; detailed code next to a low-poly model makes the
  model look cheap. Fix one realism level for the whole scene in step 0 and choose sources to match (Poly Haven/scans for
  realistic, Quaternius/Kenney for stylized).
- The object seen closest gets the most detail, model or code.
- Whole-frame post-processing (bloom, grain, vignette) helps the two sources blend but can't hide scale or lighting errors.

## 6. Code additions to a model

Code adds what the model lacks: steam, dust, scattered flour, oil glints as the camera moves (`scenewright-procedural`
`lighting-post.md`, `animation-video.md`); variation across copies (color, ripeness, size by seed); small vertex-shader
motion on static models (trembling leaves, swaying cheese strands — `scenewright-procedural` `geometry.md` §5).

## 7. Verification

- Fixed poses: full scene, closest pose per model, a low angle (gaps under the model), a backlit angle.
- Ask the critic: "which object looks out of place — size, floating, lighting, gloss, style?".
- If a code-only version of the scene exists, compare from the same poses: if the model adds no realism, go back to code
  (principle 1).
