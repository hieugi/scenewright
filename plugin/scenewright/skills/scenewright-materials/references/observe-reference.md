# Observing real materials and reading reference photos

Read this when: you ask for or read reference photos of a surface, or a model has lighting baked into its textures.

Contents
1. Ask for a photo at the right moment
2. Reading a real material: the observation table
3. Reading a photo without being fooled by its lighting
4. Fixing the colour of a loaded model
5. Giving images to the critic

---

## 1. Ask for a photo at the right moment

Same rule as `scenewright-director` habit 3, "observe the real thing" (shapes and plants: procedural `vegetation.md` §1):
- **Before starting**, when realism is the goal and the material is specific (a kind of cheese, a wood species, a
  particular bottle), ask one question for a photo. Without one, carry on and list the traits yourself (§2).
- **After delivery**, if the user says "looks fake", "like plastic", "not like it", ask for a photo or for them to point
  at the difference **before fixing**.

Photos are for understanding and for the critic to compare, **never textures**: materials are code only (`approach.md`
§1), and photos carry baked-in lighting anyway (§3).

## 2. The observation table

Before building, write the answers in NOTES ("Traits taken from reference photos"):

| Question | Where to look | Becomes |
|---|---|---|
| True colour in mid light (no highlight, no shadow)? | Areas lit at an angle | albedo (range via `checkPBR`) |
| Highlight wide or narrow, sharp or soft, even or blotchy? | Reflection of the lamp or window | roughness and its **variation** |
| Two overlapping highlights (one sharp, one wide)? | Glossy spots | clearcoat |
| Edges brighter at grazing angles; thin edges glowing in backlight? | Silhouette | Fresnel, sheen, scattering |
| Highlight stretched one way? | Metal, hair, fibres | anisotropy |
| Colour variation at large (patches) and small (grain) scale? | Whole object, then close up | stains, multi-scale noise |
| Where dirty, worn, wet, and **why**? | Crevices, edges, touch points, upward faces | cause masks (`weathering.md`) |
| Smallest detail size in mm? | Close up | real scale, detail layer (`closeup.md`) |
| See-through; colour changing with thickness? | Edges, thick and thin parts | transmission, attenuation |

Without a photo, answer from knowledge and write "no photo, listed from knowledge".

## 3. Reading a photo without being fooled by its lighting

- **Photo colour = albedo × light × exposure × camera tone mapping**, so hex values picked straight from a photo are
  wrong (too dark or bright, tinted by the light).
- Sample areas **lit at a moderate angle**, away from highlights and shadows; white-balance on a known white or grey
  object first if there is one.
- Compare brightness **relatively** (how much brighter this is than that), then check albedo with `checkPBR` and the
  `physical-values.js` table (`physical-values.md` §2 for the grey-card method).
- Food adverts are graded (saturated, warm): take the feeling, keep albedo in the real range, and get "appetising" from
  lighting and grading (`scenewright-lighting`).

## 4. Fixing the colour of a loaded model

Scanned models (`scenewright-models`) often keep shadows, AO and highlights in the colour, or one side brighter. Fix it in the
shader, keeping the texture:
1. `low` = a very high mip of the colour map (or a heavy blur computed once at load).
2. `albedo' = albedo / low × mean(albedo)`: removes large-scale brightness changes, keeps detail.
3. Clamp baked-in highlights: points much brighter than the local mean are pulled back.
4. Re-check the range with `checkPBR`.

## 5. Giving images to the critic

- The critic gets lookdev images (3 rigs × 4 zoom levels, the turntable sequence) **and** the reference photo if any.
- Ask "how does it differ from the photo in **gloss, variation, where dirt sits, translucency, detail scale**", not "does
  it look good".
- The critic sees images only, not code (procedural `SKILL.md`, the "check with another pair of eyes" habit).
