# Material lookdev room

Read this when: you run the lookdev room: check rounds and critic questions for materials.

Contents
1. Why a lookdev room
2. What is in the room
3. The three standard rigs
4. Running the room
5. Bringing materials in: the `?lib=` module
6. One material check round
7. Telling material faults from lighting faults
8. Questions for the critic

Code: `templates/lookdev/index.html` and `lookdev.js`, lights built with the `scenewright-lighting` helpers (`light-units.js`,
`lighting-rig.js`).

---

## 1. Why a lookdev room

**It is for judging, not presenting.** The three rigs are deliberately neutral (lux-based exposure, PBR Neutral) so
every material is seen under the same conditions; the delivered page is lit for presentation (`presentation.md`). Runs
in the materials lookdev tests that reused this rig on the presentation page looked "dull" and lost 3 of 4 cases.

In a full scene, material faults mix with light and shadow faults (in the pizza-studio demo the viewer could not
say which was which), so VFX judges materials under fixed lights and lighting on clay (`scenewright-lighting` `verify.md`). The
room is also far cheaper than a full-scene run (about 40 minutes and 200k tokens) and keeps every material, round and A/B
version under the same lights, angles and samples.

## 2. What is in the room

| Item | Purpose |
|---|---|
| **Sphere** (r 7.5 cm) | Every incidence angle: Fresnel rim, highlight, terminator |
| **Sample**: 14 cm rounded box, or the library's own object (bottle, slice, board) | Edges for edge wear and edge highlights; real size |
| **Tilted 30 × 30 cm plane** | Tiling and relief under raking light |
| **18 % grey ball** | Light and exposure correct? (`light.regions.greyBall`) |
| **Chrome ball** | Reflection of the lights |
| **Grey ramp** (`GREY_RAMP`, 3-90 %) | Albedo against known greys |
| **Floor with thin grid lines** | Refraction bending the lines (glass, liquid) |
| **Turntable** 0.04 Hz (25 s per turn, below 0.1 Hz for comfort) | Sliding highlights, sparkle |

Zoom levels (`?zoom=`): 0 room; 1 sample; 2 detail (about ¼ of the object); 3 surface (a few cm). Level 3 exposes the
resolution limit of baked textures (`closeup.md`).

**Per-channel views** (`?debug=`, borrowed from the verification approach of scottstts' Three.js skill set, MIT) check
the **mechanism**, not just the image. Raw values, no tone mapping, no accumulation:

| `?debug=` | Shows | Right looks like |
|---|---|---|
| `albedo` | Base colour (sRGB encoded) | No baked shadows or highlights; gentle patchy variation; inside the grey ramp |
| `rough` | Roughness 0-1 | **Varies** by cause (wear glossier, rust rougher, oil in patches) |
| `metal` | Metalness | Only black or white; grey only at transition edges |
| `ao` | Baked AO | Dark in crevices and contacts only |
| `normal` | Normals incl. normal map | Detail at the right scale, no seams or repeating streaks |

## 3. The three standard rigs

Spec: `scenewright-lighting` `rigs.md` §6. The room builds exactly that and **never adjusts it per material**.

| `?rig=` | Lights | Look at |
|---|---|---|
| `studio` | Softbox 1 × 0.7 m, 1,500 lux, back-left 40°, 45° high, 5,500 K; bounce on the right 1.5 stops under; grey 0.18 backdrop; env from the panels; PCF shadows, or `?shadow=bake` for a baked soft shadow on floor and wall (`scenewright-lighting` `shadows.md` §1, §7c) | Rectangular highlights, gloss, surface detail |
| `outdoor` | Sun 45°, azimuth 30°, clear sky, grey 0.2 ground | Colour in sun, diffuse response, hard shadows |
| `back` | Sun 10° behind the object, 20° off axis; exposed for the shadow side | Translucency, Fresnel, rim, **glass and liquids** |

All use `NeutralToneMapping` and one fixed EV (HUD, `__check().info.ev100`). `?clay=1` swaps every material for clay
(§7).

## 4. Running the room

It loads modules, so open it over HTTP, serving the `skills/` folder so `lighting/` and `materials/` are both visible:
```bash
timeout 2h python3 -m http.server 8765 --bind 127.0.0.1 --directory <plugin>/scenewright/skills
# http://127.0.0.1:8765/scenewright-materials/templates/lookdev/index.html?hud=1
```
Copied elsewhere, edit the import map in `index.html` (`tb-lighting/` → folder with `light-units.js` and
`lighting-rig.js`; `tb-materials/` → folder with `physical-values.js` and `pbr-bake.js`). Viewing from another LAN
machine: bind the LAN IP, with a `timeout` (`scenewright-director` `conventions.md` §7).

Capture with the `scenewright-director` tools in reproducible mode `?manual=1`:
```bash
S=<skills>/scenewright-director/scripts/shot.sh; U=http://127.0.0.1:8765/scenewright-materials/templates/lookdev/index.html
for r in studio outdoor back; do for z in 1 2 3; do
  $S "$U" out/$r-z$z 25 --query="manual=1&check=1&lib=<module>&mat=<name>&rig=$r&zoom=$z" &
done; done; wait
<skills>/scenewright-director/scripts/tb-run.sh sheet.mjs out/sheet.png 3 out/*-z*/shot-025s.png
```
Each shot's `check.json` has `errors`, `info.bake` (`textureMB`, `genMs`, `maxFrameMs`), `info.loadMaxFrameMs`,
`materials` (`checkPBR` warnings) and `light.regions` (grey ball and sample brightness).

Turntable sparkle: `flicker.mjs <url> <t0>` (takes HTTP URLs), or capture `__renderAt(t)` at t = 0, 1, 2… s. Blind A/B
for module pages: `ab-visual.mjs ... --base=<HTTP URL of the case folder>`. On a machine without a GPU (software rendering
such as SwiftShader) images only check the look; fps and the longest bake frame must be measured on real hardware with
the HUD.

## 5. Bringing materials in: the `?lib=` module

The module sits next to the product (path relative to `index.html`, or an absolute URL):
```js
export default async function (ctx) {
  // ctx: { THREE, renderer, baker, EXAMPLES, scaleUV, PV, seed, wear, query }
  ctx.baker.define('brick', { surf: BRICK_GLSL, tile: [0.9, 0.9], bump: 5, wear: ctx.wear ?? 0.4 });
  const brick = ctx.baker.material('brick');
  brick.userData.tile = [0.9, 0.9];                                          // the room scales sample UVs by tile
  brick.userData.pbr = { albedo: [0.2, 0.06, 0.04], roughness: 0.85, metalness: 0 }; // typical values for checkPBR
  return { materials: [
    { name: 'brick', material: brick },
    { name: 'oil-bottle', material: glass, sample: (THREE) => makeOilBottle(THREE) }, // own object: real size, origin at the base
  ] };
}
```
- `ctx.baker` is a shared `PBRBaker`; the room calls `bake()` after the module returns and measures `maxFrameMs`.
- CPU materials (`matcore.js`) make their own `DataTexture` and set `userData.tile`.
- The same module is used in the real scene, so the delivery is **reusable** (`SKILL.md` step 7).

## 6. One material check round

1. Capture 3 rigs × zoom 1, 2, 3; an 8-frame turntable under the rig that matters most (glass, food: `back`; metal,
   porcelain: `studio`); `?debug=rough` and `?debug=albedo` at zoom 1.
2. `check.json`: no errors, no `checkPBR` warnings, bake `maxFrameMs` within the profile budget (`approach.md` §4).
3. Tile one sheet for the critic (§8). At most 2 critic rounds (`scenewright-director/references/verify.md` §3).
4. A/B versions: `?ab=nameA,nameB` puts two materials side by side under the same light; blind A/B page for the user:
   `scenewright-director` `scripts/ab-visual.mjs`.
5. NOTES: materials, key parameters, measurements, limits.

## 7. Telling material faults from lighting faults

A material needs, to be judged fairly: **lights with size, visible in reflections** (metal, porcelain and glass look
dead in an empty env, which is an env fault); **a raking light** for relief and **a backlight** for translucency and
Fresnel; **correct exposure** (the grey ball reads mid grey; in studio the key-lit side is close to the 18 % swatch).

When a material looks wrong:
- Check the **grey and chrome balls** first. If they are wrong (too dark, tinted, no lights in the chrome), the fault is
  the lights or env: report it, do not change the material.
- **`?clay=1`:** clay fine but colour bad → material. Clay bad too → shape or lights.
- Compare with the **grey ramp**: brighter than the 90 % swatch means albedo too high (`checkPBR` warns too).
- Right under only one rig → the material is **compensating for the light**. It must hold under all three.

Conversely, when `scenewright-lighting` re-shoots clay after materials, the clay must be **unchanged** (`verify.md`): materials
never alter shape or shadows.

## 8. Questions for the critic

Images only (plus a reference photo if any), no code. Each item yes or no, with where in the image:
1. Does it read as the right material? If not, what (plastic, wax, toy, flat print)?
2. Is the gloss right: highlight width; varies by region or uniform like plastic?
3. Is the colour in the real range (vs the grey ramp); oversaturated?
4. Do damage and dirt cluster with reasons (crevices, edges, touch points, running down), or spread evenly?
5. At zoom 3, does detail hold, or blur, blocks, visible texels? At zoom 1, does the **identifying feature** read (knife
   marks, threads, mortar joints), and is any effect **stronger than the real thing** (ripple, gloss, refraction)?
6. Does the plane show a repeating pattern?
7. While turning, any sparkle or flicker?
8. Glass and liquids: light reflections, background refraction, colour depth by thickness (`glass-liquid.md` §8).
9. Food, leaves, skin: in backlight, do thin edges let light through?

Note "minor" faults without fixing them; fix items 1-5 before delivery.
