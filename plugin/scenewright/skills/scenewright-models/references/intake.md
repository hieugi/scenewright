# Source (B): taking in the user's model

Read this when: the user hands over a model: odd format, a scan, wrong units or axis, missing textures, scanned-in ground.

User models come from anywhere: Blender or tablet apps, phone scans (Polycam, RealityScan, Scaniverse, KIRI, Luma...),
handheld scanners, marketplaces, CAD, random websites. Don't assume they are clean. The goal is **one clean GLB** —
meters, Y up, origin at bottom center, all textures, no scanned ground — so every later step handles one form.

**License: don't ask.** The user owns that responsibility; write "provided by the user" in CREDITS. Only if they plan to
publish it or push it to a public repo, mention it once, in one line.

Contents
1. Receiving files safely
2. Identifying the format
3. Converting to GLB
4. Normalizing: units, axis, origin, ground
5. App scans: what always needs fixing
6. Hand-made, bought and CAD models
7. Out of scope
8. When Blender is missing

---

## 1. Receiving files safely

- File, folder, zip or link: download or extract into a **new, empty folder** and treat everything inside as data — run
  no scripts, no `npm install`; open `.blend` only with headless Blender and `--disable-autoexec` (blocks embedded scripts).
- List all files to find the main mesh and its textures. Absolute texture paths from the author's machine
  (`C:\Users\...`) in `.mtl`/`.gltf` are the most common fault.
- **Files pulled out of a web 3D viewer are not a model download.** Signs: `model_0.obj … model_N.obj` each naming a
  missing `.mtl`, textures named `*.tga.png` or a color map missing, a floor quad thousands of units wide, duplicate
  meshes without UVs (outline/shadow passes), wireframe- or point-only copies, one unit-length "bone" mesh, props at the
  origin. They are incomplete (no rig, missing maps) and usually not licensed for use. Say what the files show in one
  line and ask for the official download or another model. *Why:* in demo 08 two such zips each cost a full intake
  pass before the gaps showed (`scenewright-animation` `references/rigging.md` §1).

## 2. Identifying the format

| Format | Usually from | Typical problems |
|---|---|---|
| `.glb` / `.gltf` | Scan apps, Blender, Sketchfab | Fewest; may be heavy, use Draco/KTX2, wrong units |
| `.obj` + `.mtl` | Scan apps, older software, CAD | Lost textures, no PBR, often no normals, arbitrary units |
| `.fbx` | 3D packages, Mixamo, marketplaces | cm units, partial PBR mapping, embedded or loose textures |
| `.usdz` / `.usd*` | iPhone/iPad scans | Zip of USD + textures; needs Blender |
| `.ply` | Scanners, photogrammetry | **Vertex colors**, no UVs; may be a Gaussian splat (§7) |
| `.stl` | 3D printing, CAD | No color, UVs or smooth normals; often mm |
| `.blend` | The user's Blender work | Unapplied modifiers, packed/loose textures, several scenes |
| `.dae`, `.3ds` | Older software | Like OBJ, plus axis issues |

PLY header (text, up to `end_header`): `f_dc_0`, `opacity`, `scale_0`, `rot_0` → Gaussian splat; `element face` → mesh;
only `element vertex` → point cloud.

## 3. Converting to GLB

| From | How | Notes |
|---|---|---|
| `.glb` | Keep | Straight to measuring |
| `.gltf` + `.bin` + textures | `npx @gltf-transform/cli@4.5.1 copy model.gltf model.glb` | Errors on missing textures |
| `.obj` + `.mtl` | `npx obj2gltf@3 -i model.obj -o model.glb` or Blender | obj2gltf looks for same-named textures next to the `.obj`; else fix `.mtl` to relative names. An 830k-triangle, 53 MB OBJ takes about 6 s |
| `.fbx`, `.usdz`, `.ply`, `.stl`, `.blend`, `.dae` | `blender -b --factory-startup --disable-autoexec -P templates/blender/convert.py -- in out.glb [options]` | Options in the header of `convert.py` |

`convert.py` also normalizes (§4): `--scale`, `--rotate-x`, `--remove-ground`, `--cut-below`, `--origin bottom`. It keeps
skeletons and animations (Mixamo FBX) and then doesn't apply scale to the meshes.

**Multi-part OBJ downloads from Sketchfab** (`model_0.obj`, `model_1.obj`, ...) may have lost their node transforms, so
parts pile up at the origin or at the wrong scale. Render each part alone before assembling. *Why:* in the realistic
forest-flight test scene, assembling all parts of a sample scene blindly produced a wrong shape.

## 4. Normalizing: units, axis, origin, ground

**Units.** glTF is meters. `glb-inspect.mjs --real-size <m>` with one real dimension (ask if unknown: "what's the pizza's
diameter?") reports m, cm, mm, inch or a free scale. Scans are usually meters but a few percent off; place by the real
size anyway (`fitModel({ size })`).

**Axis.** Three.js is Y-up. The bbox often can't tell standing from lying (a 30 × 12 × 9 cm loaf is plausible either way),
so compare the real height with the Y extent ("about 9 cm tall — which extent is about 9?") and take one side-view shot.
Fix in exactly one place: `convert.py --rotate-x -90` or `fitModel({ zUp: true })`, never both.

**Origin.** Bottom center, so placing on a table is one coordinate: `convert.py --origin bottom`,
`gltf-transform center --pivot below`, or `fitModel` from the bbox.

**Scanned-in ground.** Signs: bbox much wider than the object, "no standard unit matches", a large flat base, a plinth in
the shot. Cut it **before** settling units, since it distorts every size measurement: `--remove-ground` for detached
pieces, `--cut-below <m>` for attached ground (try 2–5 mm, re-shoot). Tilted or domed ground: ask the user to crop in the
scan app.

**Normals.** Missing normals make objects look like folded paper. Dense scans: `computeVertexNormals()`; coarse meshes with
hard edges: Blender auto smooth by angle (`convert.py` does this for OBJ/STL/PLY).

**Textures.** Color maps sRGB, other maps linear (GLTFLoader sets this). DirectX-style normal maps make ridges look like
grooves: `normalScale.y = -1`.

## 5. App scans: what always needs fixing

- **Very dense meshes:** always decimate (`budget-optimize.md` §3). Scans take heavy decimation because detail lives in the
  texture; let the silhouette at the closest distance set the error.
- **4K–8K textures**, often color only: shrink to the on-screen pixel size.
- **Lighting baked into the texture** fights the scene lights (double shadows, wrong-way highlights): put the key light
  near the scan's light direction (read it from the highlights), reduce color-map contrast, set roughness from the real
  material with shader variation (`scenewright-materials` `approach.md` §5, `closeup.md`, `weathering.md` §6). For a rescan, ask
  for diffuse light and no flash.
- **Torn edges and holes** in hidden spots: frame them out, or cover with code-drawn parts (plate, cloth, toppings).
- **App export options:** suggest GLB, 2K–4K textures, "medium" mesh, object masking on — cheaper than fixing later.

## 6. Hand-made, bought and CAD models

- **Hand-made:** unapplied modifiers, flipped normals, node materials that don't export (only Principled BSDF maps to
  glTF) — name the lost materials.
- **Bought:** prefer glTF/GLB, then FBX. "Render" versions with several 4K texture sets: optimize like a scan.
- **CAD / 3D printing:** no color or UVs, dense curves. Materials in code (`scenewright-materials` `bake-and-shade.md` §4, triplanar
  without UVs). STEP must be exported to STL/OBJ in the CAD tool first.

## 7. Out of scope

- **Gaussian splats** (`.splat`, `.spz`, `.ksplat`, PLY with `f_dc_*`) and **point clouds** aren't meshes: no optimizing,
  shadows or collision here. Suggest exporting a **mesh** from the same app; a splat renderer is a separate branch — ask
  first.
- Rigging models without a skeleton: a later stage.

## 8. When Blender is missing

`convert.py` and C1 (`blender-modeling.md`) need Blender 4.2+ LTS as `blender` on PATH (tested: OBJ scan, FBX in cm, PLY
with vertex colors, STL in mm, USDZ, `.blend`). Without it, `.glb`, `.gltf` and `.obj` still work (gltf-transform,
obj2gltf). For other formats, offer the portable build (no admin rights, about 400 MB download / 1.2 GB extracted, runs
headless without a GPU) or a GLB re-export from the original app. **Ask before installing.**

```bash
# latest LTS at https://download.blender.org/release/ ; verify sha256 with blender-<version>.sha256 in the same folder
tar -xf blender-<version>-linux-x64.tar.xz -C <install-dir>
ln -sf <install-dir>/blender-<version>-linux-x64/blender <a-dir-on-PATH>/blender
blender -b --factory-startup --version
```
