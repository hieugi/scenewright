# Source (C1): Claude builds an object in Blender from reference photos

Read this when: Claude builds a designed object in Blender from photos (source C1): measuring, phases, silhouette IoU and size gates.

Claude writes a headless Blender Python script that builds the object from reference photos and one real dimension,
checks the result numerically against the photos, and exports a GLB that continues through this skill like any model.

The idea of numeric gates (silhouette IoU, size error, reload checks) comes from two community skills,
blender-game-skills and claude-modeling-skills (MIT); the code in `templates/blender/` is newly written.

Contents
1. When to use C1
2. Required inputs
3. Phased workflow, one gate per phase
4. Which shape, which function
5. Materials
6. Verification
7. Measured results (first trial)
8. Limits
9. Environment

---

## 1. When to use C1

| Object | Approach | Why |
|---|---|---|
| Simple shapes, many copies, must be light (crate, table, box, house, simple lamp) | Three.js code — `scenewright-procedural` (`geometry.md` §3) | No files, no download, good enough |
| **Designed objects with many custom features** — turned surfaces, bent handles, spouts, cut-outs, rounded edges, multi-part assemblies (kettle, vintage camera, desk lamp, espresso machine, instrument, vehicle, turned-leg furniture) | **C1: build in Blender** | Three.js builders struggle with booleans, bevels, tapered sweeps and clean UVs; Blender has them |
| Organic objects that must look real (food, animals, people, specific plants) | Source (A) or (B) | Built in code, Three.js or Blender, they look like plastic up close |

C1 doesn't replace A/B, and image-to-3D AI services are not used: for high detail the user finds a good model. C1 is for
objects with **clear geometry** that Three.js code can't build in reasonable effort.

## 2. Required inputs

Ask once, before building:
- **Straight-on photos**: front, side, top (at least two), shot **from afar and zoomed** (near orthographic), camera level
  with the object's center, on a **plain background unlike the object's color**. Shiny metal mirrors the room, so a
  backdrop matching the room makes the silhouette inseparable — use a strongly different backdrop or a user-painted mask.
  Close or diagonal shots serve only for material and detail, never proportions.
- **One real dimension** (spec sheet or the user's measurement). If none, estimate from a familiar object in the photo and
  mark it "estimated".
- Parts and materials that matter, and which parts move separately (lid, wheel).
- Role in the scene (hero or prop) → triangle budget (`budget-optimize.md` §1).

## 3. Phased workflow, one gate per phase

Copy `templates/blender/build_template.py` to `build_<name>.py`. **The script is the single source of truth**: re-run it
whole after every change (seconds), never hand-edit the `.blend`, and deliver it — the user edits numbers to get variants.

| Phase | Work | Gate (pass before moving on) |
|---|---|---|
| 0. Brief | Fill `BRIEF`: name, real size, tolerance, triangle budget, notes on guessed parts | — |
| 1. Measure | `measure_ref.py` per photo: bbox, width per height (profile), vertical slices for protrusions | Height/width ratios agree across photos |
| 2. Block-out | Main proportions with a few primitives | Size in `manifest.json` within 5 %; IoU per orthographic view ≥ 0.85 |
| 3. Main forms | Lathe, sweep, cut, bevel replace the blocks | IoU ≥ 0.90 on the largest views; overlay red/blue only as thin edges |
| 4. Details, materials | Small parts, bevels, PBR materials | Part list complete; critic compares a 3/4 clay shot with the reference |
| 5. Export | `finish()` joins by material, UVs, measures, writes `.blend` + GLB | `glb-inspect.mjs` within budget; no unexpected open edges; base at z = 0 |

Run `render_views.py --ref` every phase for IoU and overlays, and don't move on with a failed gate — a proportion error in
the block-out carries into every detail built on it. After phase 5 the GLB is placed like any model (`integrate.md`);
CREDITS says "built in Blender from the user's reference photos" with the script name.

## 4. Which shape, which function

| Shape | `build_template.py` function | Numbers from |
|---|---|---|
| Rotational: body, bottle, vase, knob, turned leg, lamp shade, wooden grip | `lathe(profile)`, profile `[(r, z), ...]` | `measure_ref.py --rows`: radius = width / 2 per height (side view, body only) |
| Tubes, curved or tapering rods: handle, spout, cable, bent frame | `sweep(points, radius, taper=...)` | `measure_ref.py --cols` (bottom/top per vertical slice) for the path; slice thickness for radius |
| Flat bars (flat metal handle, slat) | `sweep`, then scale the cross-section on one axis (bmesh) | Thickness from one photo, width from another |
| Arbitrary plates: hinge, tab, faceplate, raised logo | `extrude_profile(pts2d, depth)` | Outline on the photo |
| Boxes, housings | `box(size, bevel_w=...)` | Per-part bbox |
| Holes, grooves, windows, buttons | `boolean(target, cutter)` (EXACT solver) | Hole position and size |
| Symmetry | `mirror(ob, "X")` | Build one half |
| Soft surfaces (molded plastic, cushions) | Block + `subsurf()` | — |
| Even repeats (buttons, slats, teeth) | `array(ob, n, offset)` | Measured spacing |
| Every real edge | `bevel(ob, 1–4 mm)` | Perfectly sharp edges catch no highlight and look fake |

Axes: X width, Y depth (**−Y is the front**, exported to glTF as +Z — the "front" view in `render_views`), Z height, base at
z = 0. The front photo looks from −Y, so the image's left is −X.

## 5. Materials

- Only Principled BSDF parameters that export to glTF: color, roughness, metallic, IOR, transmission, coat, sheen,
  emission (`mat()` in the template). **Blender procedural nodes (noise, voronoi...) don't export.**
- Grain, dirt, wear: either a detail layer on the Three.js side via `onBeforeCompile` in world coordinates (`scenewright-materials`
  `closeup.md`; light, quick to change), or a Cycles CPU bake in Blender when the detail is tied to the shape (edge wear,
  AO; slow, uses the UVs `finish()` creates).
- After joining each material is one draw call: keep few (body metal, trim metal, wood, glass...).

## 6. Verification

- `render_views.py` renders orthographic clay views (Cycles CPU) and extracts reference silhouettes (alpha, or a flood
  fill from a plain background; enclosed background such as the inside of a handle counts as background).
- **IoU compares shape, not position or zoom** (both silhouettes cropped to their bbox, resampled to one grid). Real size
  is checked in `manifest.json`; aspect ratio is reported separately (`aspect_ref`, `aspect_model`).
- IoU barely notices thin parts (handle, spout, pins): check the **overlay** (red = reference only, blue = model only) and
  the part list too.
- Tool self-check: a model compared with its own textured render (`--textured`) scores IoU 0.988–0.994.
- A warning that the silhouette covers under 2 % or over 95 % of the frame usually means object and background share a
  color.
- The image-only critic gets reference and 3/4 clay shot side by side: "where do shape, part proportions or missing parts
  differ?". State which parts are guessed (back, base).
- **See-through check for closed shells** (buildings, vehicles, anything with an inside): orbit the exported GLB in the
  viewer at many angles, not only the fixed render views, with a bright emissive or a point light **inside** the model so
  every gap glows. Seams between walls and roofs and between roof slopes must be closed: hide roof cells by their full
  footprint, not by their centre (a centre test leaves a ragged edge along the valley), and raise wall tops to meet a
  curved roof. *Why:* in demo 10 the fixed Cycles views looked closed, but the user saw into the house as soon as they
  orbited it in Three.js.
- **One picture is not a spec:** with a single 3/4 view (no orthographic views, so no IoU gate), list which faces are
  guessed and estimate scale from a known feature (a door ~2.0–2.6 m); report the size error per axis
  (`manifest.json`). Demo 10: width and height within 5 %, depth 14 % off (the back was a guess).

## 7. Measured results (first trial)

A vintage electric kettle (Poly Haven "Vintage Electric Kettle", CC0): its textured render served as the reference, the
original as the answer key. One pass (phases 1–4 merged): lathed body from a 26-point profile, tapered swept spout, flat
handle with turned wooden grip, 3 brass pins, glass window. Size error −0.6 % / −0.2 % / −2.2 %; IoU front 0.891, side
0.966, top 0.928; 9,128 triangles (original 14,838), 4 draw calls, GLB 0.26 MB; rebuild about 10 s, four 512² views
about 6 s on a 16-core CPU. The overlays pointed exactly at what to fix next: handle curve, body shoulder, base lip.

## 8. Limits

- Organic objects needing realism: use A/B. C1 does stylized shapes, not real skin, flesh or fur.
- One photo only: back and sides are guesses (symmetry, rotation) — note it in `BRIEF["notes"]` and tell the user.
- Close perspective photos skew proportions and give falsely low IoU: ask for distant zoomed shots.
- Engraving, fine ornament, wrinkled fabric, soft deformable objects: out of reach; use textures or skip.
- Moving parts: a hinged lid works (part origin on the hinge axis, `join_by_material` off for that part); soft skeletons
  for creatures are a later stage.

## 9. Environment

- Blender 4.2+ LTS as `blender` on PATH (tested with 5.2 LTS), always run as
  `blender -b --factory-startup --disable-autoexec -P script.py -- ...` (no user config, no scripts embedded in unknown
  `.blend` files).
- Without a GPU, **Workbench and Eevee don't run** (no libEGL); Cycles CPU does — use it for all verification shots.
- Blender's Python ships with numpy; nothing to install.
