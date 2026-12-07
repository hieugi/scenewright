// physical-values.js — physical values for PBR materials (Three.js MeshPhysicalMaterial / MeshStandardMaterial)
// with sRGB ↔ linear and F0 ↔ IOR conversions and the checker `checkPBR` (warnings in English).
// Plain ES module, no imports, runs in Node and browsers. New code written for scenewright, free to use.
//
// Conventions:
// - Every colour is LINEAR sRGB, 0..1. For `material.color` in Three.js r152+ use `color.setRGB(r, g, b)` directly
//   (treated as linear-sRGB when ColorManagement is on); do not setHex an sRGB code and then multiply.
// - Metals: `albedo` is the F0 colour (reflectance at normal incidence), not a diffuse colour; metals have no diffuse.
// - `roughness` is [min, max] in glTF / Three.js "perceptual roughness" (0 = mirror, 1 = fully rough).
//   Most sources measure colour only, NOT roughness ⇒ roughness ranges are practical estimates (see references/physical-values.md).
// - `attenuation.distance` (metres) and `attenuation.color` as in Three.js: after travelling `distance` metres the light
//   is left with exactly `color` (Beer–Lambert). From an absorption coefficient σa (cm⁻¹): color = exp(−σa · d_cm).
// - `subsurface.radius` (mm): mean free path of the channel that travels furthest (usually red);
//   `subsurface.radiusRGB` (mm) gives all three channels. physicallybased lists cm; converted to mm here.
//
// Data sources (numbers are facts; no text is copied):
// - pb   = Physically Based database, https://physicallybased.info — API https://api.physicallybased.info/v2/materials,
//          repo https://github.com/AntonPalmqvist/physically-based-api. Licence CC0 1.0.
// - lag11 = Sébastien Lagarde, "Feeding a physically based shading model" (2011),
//          https://seblagarde.wordpress.com/2011/08/17/feeding-a-physical-based-lighting-mode/ — linear albedo
//          of charcoal, asphalt, soil, grass, sand, concrete, snow; dielectric F0. Numbers only.
// - lag14 = Lagarde, "DONTNOD physically based rendering chart for Unreal Engine 4" (2014),
//          https://seblagarde.wordpress.com/2014/04/14/dontnod-physically-based-rendering-chart-for-unreal-engine-4/
//          — dielectric base colour sRGB 50–243, metals sRGB 186–255.
// - CIELAB (D65) measurements from papers, converted to linear sRGB with the standard formulas:
//   dzu18 = Dzurenda 2018, BioResources 13(1):1525 (oak); bab04 = Babiak et al. 2004, cited in Dzurenda 2022,
//   BioResources 17(1):1690 (beech); tur20 = Turgay & Esen 2020, Journal of Food and Health (fresh basil);
//   bread = wheat bread crust colour tables on PMC (PMC7823311, PMC7603150) — L* 51–60.
// - lek88 = Lekner & Dorf 1988, "Why some things are darker when wet", Applied Optics 27(7):1278 (wet soil darkens).
// - Anything marked `estimate` in `notes`/`source` is our own estimate, without a direct measurement.

// ---------- Colour ----------

/** sRGB (0..1, gamma encoded) → linear. Standard piecewise formula, IEC 61966-2-1. */
export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear → sRGB (0..1). Exact inverse of srgbToLinear. */
export function linearToSrgb(c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** Relative luminance of a LINEAR colour, Rec.709 / sRGB weights. */
export function luminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// ---------- Fresnel ----------

/** F0 (normal-incidence reflectance) of a dielectric in air: ((n−1)/(n+1))². IOR 1.5 → 0.04. */
export function f0FromIor(ior) {
  const r = (ior - 1) / (ior + 1);
  return r * r;
}

/** Inverse of f0FromIor (F0 in [0, 1)). */
export function iorFromF0(f0) {
  const s = Math.sqrt(f0);
  return (1 + s) / (1 - s);
}

// ---------- Calibration grey ramp ----------

/** 18 % grey card (linear albedo): the exposure "mid grey". */
export const GREY_18 = 0.18;

/** Linear grey swatches for the lookdev room: from near the darkest (fresh asphalt ~0.04) to near the brightest (snow ~0.9). */
export const GREY_RAMP = [0.03, 0.05, 0.09, 0.18, 0.36, 0.6, 0.9];

// ---------- Material table ----------

export const MATERIALS = {
  // --- Earth, stone, building ---
  charcoal: {
    name: 'charcoal', group: 'organic', albedo: [0.02, 0.02, 0.02], roughness: [0.8, 1], metalness: 0, ior: 1.5,
    notes: 'Near the darkest in nature; lag11 gives 0.04. Only super-black paints are darker.', source: 'pb:Charcoal; lag11',
  },
  asphaltFresh: {
    name: 'fresh asphalt', group: 'dielectric', albedo: [0.0429, 0.0414, 0.0401], roughness: [0.6, 0.9], metalness: 0, ior: 1.6,
    notes: 'Spectral measurement; lag11 also 0.04. Roughness is an estimate.', source: 'pb:Asphalt (Fresh); lag11',
  },
  asphaltWorn: {
    name: 'worn asphalt', group: 'dielectric', albedo: [0.125, 0.12, 0.113], roughness: [0.75, 0.95], metalness: 0, ior: 1.5,
    notes: 'Worn bitumen exposes stone: ~3× brighter than fresh. The warm tint and roughness are estimates.', source: 'lag11 (0.12)',
  },
  concrete: {
    name: 'concrete', group: 'dielectric', albedo: [0.51, 0.51, 0.51], roughness: [0.7, 0.95], metalness: 0, ior: 1.5,
    notes: 'Fresh, clean concrete (lag11: 0.55). Old, dirty concrete is clearly darker, about 0.25–0.35 (estimate).', source: 'pb:Concrete; lag11',
  },
  brickRed: {
    name: 'red brick', group: 'dielectric', albedo: [0.262, 0.095, 0.061], roughness: [0.75, 0.95], metalness: 0, ior: 1.5,
    notes: 'Measured fired brick colour. Roughness is an estimate.', source: 'pb:Brick',
  },
  mortar: {
    name: 'cement mortar', group: 'dielectric', albedo: [0.35, 0.33, 0.3], roughness: [0.85, 1], metalness: 0, ior: 1.5,
    notes: 'estimate: warm grey, darker than fresh concrete because of sand and dust in the joints.', source: 'estimate (vs pb:Concrete, pb:Sand)',
  },
  moss: {
    name: 'moss', group: 'organic', albedo: [0.091, 0.112, 0.024], roughness: [0.6, 0.9], metalness: 0, ior: 1.5,
    sheen: { color: [0.12, 0.16, 0.05], roughness: 0.7 },
    notes: 'estimate (CIELAB ~38/−12/28), darker than grass (pb:Grass). Moss fibres give a soft bright rim ⇒ sheen.', source: 'estimate',
  },
  sand: {
    name: 'sand', group: 'dielectric', albedo: [0.44, 0.386, 0.231], roughness: [0.8, 1], metalness: 0, ior: 1.5,
    notes: 'Dry desert sand (lag11: 0.40). Wet sand is about half as bright.', source: 'pb:Sand; lag11',
  },
  soilDry: {
    name: 'dry soil', group: 'organic', albedo: [0.22, 0.16, 0.11], roughness: [0.85, 1], metalness: 0, ior: 1.5,
    notes: 'Luminance 0.17 per lag11 (bare soil); the brown hue is an estimate.', source: 'lag11 (0.17); estimate hue',
  },
  soilWet: {
    name: 'wet soil', group: 'organic', albedo: [0.1, 0.07, 0.045], roughness: [0.3, 0.6], metalness: 0, ior: 1.33,
    notes: 'estimate: water filling the pores darkens it ~2× (lek88) and makes it glossier; puddles roughness ~0.05.', source: 'lek88; estimate',
  },
  marble: {
    name: 'white marble', group: 'dielectric', albedo: [0.83, 0.791, 0.753], roughness: [0.05, 0.4], metalness: 0, ior: 1.5,
    subsurface: { color: [0.83, 0.791, 0.753], radius: 8.5, radiusRGB: [8.51, 5.57, 3.95] },
    notes: 'Polished 0.05–0.15; honed 0.3–0.4 (estimate). Subsurface scattering measured by Jensen 2001.', source: 'pb:Marble',
  },
  snow: {
    name: 'snow', group: 'dielectric', albedo: [0.85, 0.85, 0.85], roughness: [0.6, 0.9], metalness: 0, ior: 1.31,
    subsurface: { color: [0.85, 0.85, 0.9], radius: 10, radiusRGB: [2, 2, 10] },
    notes: 'Fresh snow 0.8–0.9 (lag11): the brightest natural material. Old, dirty snow 0.5–0.7.', source: 'pb:Snow; lag11',
  },
  ice: {
    name: 'ice', group: 'glass', albedo: [1, 1, 1], roughness: [0.02, 0.3], metalness: 0, ior: 1.31,
    transmission: 1, attenuation: { color: [0.813, 0.959, 1], distance: 1 },
    notes: 'From pb absorption coefficients; only metre-thick blocks look blue. Frozen surfaces have ridges and bubbles ⇒ higher roughness.', source: 'pb:Ice',
  },
  porcelainGlaze: {
    name: 'glazed porcelain', group: 'dielectric', albedo: [0.745, 0.745, 0.723], roughness: [0.03, 0.12], metalness: 0, ior: 1.5,
    clearcoat: { amount: 1, roughness: 0.03 },
    notes: 'The glaze is a glass layer: use clearcoat over a body at roughness ~0.3, or a single low-roughness layer.', source: 'pb:Porcelain',
  },
  terracotta: {
    name: 'unglazed terracotta', group: 'dielectric', albedo: [0.555, 0.212, 0.11], roughness: [0.7, 0.95], metalness: 0, ior: 1.5,
    notes: 'Spectral measurement; porous surface, darker and glossier when wet.', source: 'pb:Terracotta',
  },

  // --- Wood, fabric, leather, leaves ---
  oak: {
    name: 'oak', group: 'organic', albedo: [0.562, 0.344, 0.216], roughness: [0.45, 0.8], metalness: 0, ior: 1.5,
    notes: 'Planed, unfinished (CIELAB 68.1/10.2/21.4). Oiled or varnished: clearcoat roughness 0.1–0.3. Roughness is an estimate.', source: 'dzu18',
  },
  beech: {
    name: 'beech, light wood (cutting board)', group: 'organic', albedo: [0.657, 0.468, 0.329], roughness: [0.5, 0.85], metalness: 0, ior: 1.5,
    notes: 'Fresh colour (CIELAB 75.96/6.62/17.63). A long-used board goes greyer and darker, knife marks make it rougher (estimate).', source: 'bab04 (via Dzurenda 2022)',
  },
  linen: {
    name: 'natural linen', group: 'fabric', albedo: [0.519, 0.424, 0.319], roughness: [0.7, 0.95], metalness: 0, ior: 1.5,
    sheen: { color: [0.35, 0.3, 0.25], roughness: 0.5 },
    notes: 'estimate: unbleached linen, grey-beige. Dyed fabric changes colour but keeps luminance 0.05–0.7.', source: 'estimate',
  },
  cotton: {
    name: 'white cotton', group: 'fabric', albedo: [0.74, 0.719, 0.68], roughness: [0.8, 1], metalness: 0, ior: 1.5,
    sheen: { color: [0.5, 0.5, 0.48], roughness: 0.6 },
    notes: 'estimate: bleached cotton; not as white as 0.9 like paper with optical brighteners (pb:Office Paper ~0.83).', source: 'estimate',
  },
  woolFelt: {
    name: 'wool, felt', group: 'fabric', albedo: [0.254, 0.226, 0.192], roughness: [0.85, 1], metalness: 0, ior: 1.5,
    sheen: { color: [0.3, 0.28, 0.25], roughness: 0.8 },
    notes: 'estimate: grey-brown felt. Fuzzy fibres ⇒ wide sheen, almost no specular highlight.', source: 'estimate',
  },
  leather: {
    name: 'leather (brown)', group: 'organic', albedo: [0.14, 0.061, 0.028], roughness: [0.4, 0.7], metalness: 0, ior: 1.5,
    notes: 'estimate (CIELAB ~33/12/20). Waxed glossy leather 0.25–0.4; handled spots glossier.', source: 'estimate',
  },
  greenLeaf: {
    name: 'green leaf', group: 'organic', albedo: [0.105, 0.133, 0.041], roughness: [0.3, 0.6], metalness: 0, ior: 1.5,
    subsurface: { color: [0.25, 0.45, 0.05], radius: 1, radiusRGB: [1, 1, 0.5] },
    notes: 'Spectral grass measurement (lag11 gives 0.25 but that is full solar spectrum albedo). Thin leaf: light passes through — SSS radius is an estimate.', source: 'pb:Grass; estimate SSS',
  },

  // --- People ---
  skinLight: {
    name: 'human skin (light)', group: 'organic', albedo: [0.799, 0.485, 0.347], roughness: [0.35, 0.6], metalness: 0, ior: 1.4,
    subsurface: { color: [0.799, 0.485, 0.347], radius: 4.8, radiusRGB: [4.82, 1.69, 1.09] },
    notes: 'Fitzpatrick II. F0 ≈ 0.028 (lag11). Nose and forehead glossier than cheeks (0.3 vs 0.5).', source: 'pb:Skin II',
  },
  skinDark: {
    name: 'human skin (dark)', group: 'organic', albedo: [0.283, 0.148, 0.079], roughness: [0.35, 0.6], metalness: 0, ior: 1.4,
    subsurface: { color: [0.283, 0.148, 0.079], radius: 3.7, radiusRGB: [3.67, 1.37, 0.68] },
    notes: 'Fitzpatrick V. Highlights show more on dark skin because diffuse is low: do not reduce reflectance.', source: 'pb:Skin V',
  },

  // --- Food ---
  tomatoSkin: {
    name: 'ripe tomato skin', group: 'food', albedo: [0.321, 0.066, 0.049], roughness: [0.15, 0.35], metalness: 0, ior: 1.4,
    subsurface: { color: [0.6, 0.08, 0.05], radius: 4.8, radiusRGB: [4.76, 0.58, 0.39] },
    notes: 'CIELAB ~41/33/22 (measured: L* 37–49, b* 15–25, hue angle 25–40°). Waxy skin: glossy. SSS borrowed from ketchup (estimate).', source: 'tomato colour measurements (redalyc 577074698004, patent US7625592); pb:Ketchup',
  },
  tomatoFlesh: {
    name: 'tomato flesh', group: 'food', albedo: [0.406, 0.078, 0.043], roughness: [0.1, 0.3], metalness: 0, ior: 1.36,
    subsurface: { color: [0.7, 0.12, 0.06], radius: 4.8, radiusRGB: [4.76, 0.58, 0.39] },
    notes: 'estimate: more orange-red than the skin; wet cut face so low roughness. SSS after pb:Ketchup.', source: 'estimate; pb:Ketchup',
  },
  mozzarella: {
    name: 'melted mozzarella', group: 'food', albedo: [0.79, 0.718, 0.541], roughness: [0.2, 0.5], metalness: 0, ior: 1.4,
    subsurface: { color: [0.85, 0.78, 0.6], radius: 5, radiusRGB: [5, 3, 1.5] },
    notes: 'estimate (CIELAB ~88/−1/14). Denser than milk (pb:Milk 18/10/3.5 mm) so a smaller radius. Charred spots: L* < 55.', source: 'estimate',
  },
  breadCrust: {
    name: 'baked bread crust', group: 'food', albedo: [0.379, 0.21, 0.09], roughness: [0.5, 0.8], metalness: 0, ior: 1.5,
    notes: 'Mean CIELAB 55.8/9.8/28.5 of wheat bread crust (L* 51–60). Pizza crust rims fall in the same range.', source: 'bread (PMC7823311, PMC7603150)',
  },
  pizzaDough: {
    name: 'pizza dough (crumb, not charred)', group: 'food', albedo: [0.656, 0.557, 0.405], roughness: [0.6, 0.9], metalness: 0, ior: 1.5,
    subsurface: { color: [0.8, 0.7, 0.5], radius: 1.5, radiusRGB: [1.5, 1, 0.6] },
    notes: 'estimate (CIELAB ~80/1/15; white bread crumb L* 75–85).', source: 'estimate',
  },
  pepperoni: {
    name: 'cooked pepperoni', group: 'food', albedo: [0.262, 0.074, 0.05], roughness: [0.25, 0.5], metalness: 0, ior: 1.45,
    notes: 'estimate (CIELAB ~40/25/20); dry fermented sausages measure L* 41–53, paprika makes it redder. Rendered fat makes it glossy, curled edges char dark.', source: 'estimate',
  },
  basil: {
    name: 'basil leaf', group: 'food', albedo: [0.185, 0.259, 0.086], roughness: [0.3, 0.5], metalness: 0, ior: 1.5,
    subsurface: { color: [0.3, 0.5, 0.1], radius: 1, radiusRGB: [1, 1, 0.5] },
    notes: 'Fresh leaf (CIELAB 55.1/−17.1/27.8). Baked on pizza it gets darker and duller (L* ~40–45). SSS is an estimate.', source: 'tur20',
  },

  // --- Liquids ---
  waterClear: {
    name: 'clear water', group: 'liquid', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.333,
    transmission: 1, attenuation: { color: [0.743, 0.956, 0.983], distance: 1 },
    notes: 'From pb absorption coefficients (cm⁻¹): 1 m of water turns blue. A glass of water is almost colourless.', source: 'pb:Water',
  },
  oliveOil: {
    name: 'olive oil', group: 'liquid', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.47,
    transmission: 1, attenuation: { color: [0.67, 0.46, 0.025], distance: 0.06 },
    notes: 'Extra virgin olive oil, estimate: deep olive yellow after 6 cm, pale yellow in thin layers. Tuned in the materials lookdev tests (the viewer praised this oil colour). pb only lists refined "Cooking Oil": [0.738, 0.687, 0.091] / 1 cm, lemon yellow, not used for olive oil.', source: 'estimate (scenewright-materials lookdev tests); compare pb:Cooking Oil',
  },
  redWine: {
    name: 'red wine', group: 'liquid', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.333,
    transmission: 1, attenuation: { color: [0.31, 0.081, 0.053], distance: 0.01 },
    notes: 'Dilution measurement (Narasimhan et al. 2006): 1 cm is already deep red, a full glass is nearly black in the middle.', source: 'pb:Wine (Red)',
  },
  milk: {
    name: 'milk', group: 'liquid', albedo: [0.815, 0.813, 0.682], roughness: [0, 0.1], metalness: 0, ior: 1.348,
    subsurface: { color: [0.815, 0.813, 0.682], radius: 18.4, radiusRGB: [18.42, 10.44, 3.5] },
    notes: 'Opaque: use SSS/diffuse, not transmission. Thin edges go slightly blue, thick parts yellowish.', source: 'pb:Milk',
  },
  honey: {
    name: 'honey', group: 'liquid', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.504,
    transmission: 1, attenuation: { color: [0.831, 0.571, 0.037], distance: 0.01 },
    notes: 'Colour from pb (liquid honey); the 1 cm distance is an estimate — use 3–5 mm for dark honey.', source: 'pb:Honey (Liquid); estimate distance',
  },

  // --- Glass ---
  glassSodaLime: {
    name: 'common glass (soda-lime)', group: 'glass', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.52,
    transmission: 1, attenuation: { color: [0.248, 0.636, 0.587], distance: 0.1 },
    notes: 'From pb absorption coefficients (cm⁻¹): a 3 mm glass wall is almost clear, a 10 cm thick edge clearly green.', source: 'pb:Glass (Soda-lime)',
  },
  glassGreenBottle: {
    name: 'green bottle glass', group: 'glass', albedo: [1, 1, 1], roughness: [0, 0.05], metalness: 0, ior: 1.52,
    transmission: 1, attenuation: { color: [0.25, 0.55, 0.12], distance: 0.003 },
    notes: 'estimate: through one 3 mm bottle wall ~1/2 of green and ~1/4 of red remain.', source: 'estimate; ior pb:Glass (Soda-lime)',
  },

  // --- Man-made ---
  rubber: {
    name: 'rubber (tyre)', group: 'dielectric', albedo: [0.023, 0.023, 0.023], roughness: [0.6, 0.9], metalness: 0, ior: 1.5,
    notes: 'Black rubber with carbon black: very dark. New tyres have a slight sheen ~0.5.', source: 'pb:Tire',
  },
  plasticGlossy: {
    name: 'glossy plastic (example colour: red)', group: 'dielectric', albedo: [0.6, 0.06, 0.04], roughness: [0.05, 0.2], metalness: 0, ior: 1.49,
    notes: 'Colour is an example (estimate), varies per object; plastic IOR 1.46–1.6 ⇒ F0 0.035–0.053. White plastic ≤ 0.8.', source: 'pb:Plastic (PP/Acrylic) for IOR; colour estimate',
  },
  plasticMatte: {
    name: 'matte plastic (example colour: grey)', group: 'dielectric', albedo: [0.4, 0.4, 0.4], roughness: [0.45, 0.75], metalness: 0, ior: 1.5,
    notes: 'Colour is an example (estimate). Textured matte surfaces: roughness varies with the texture, worn edges glossier.', source: 'pb:Plastic (ABS/PP) for IOR; estimate',
  },
  carPaintBase: {
    name: 'car paint (colour coat under the clear coat)', group: 'dielectric', albedo: [0.1, 0.1, 0.1], roughness: [0.3, 0.5], metalness: 0, ior: 1.5,
    clearcoat: { amount: 1, roughness: 0.03 },
    notes: 'Colour coat (pb: 0.1 dark grey) under a ~0.1 mm PU clear coat. Metallic paint: 0.1–0.4 mm metal flakes ⇒ separate mask/normal, not metalness 0.5.', source: 'pb:Car Paint',
  },
  paintedSteel: {
    name: 'painted steel', group: 'dielectric', albedo: [0.25, 0.25, 0.25], roughness: [0.3, 0.6], metalness: 0, ior: 1.5,
    notes: 'Paint is a dielectric: metalness 0. Steel shows at chips (ironRaw, metalness 1) only through a mask. Paint colour is an example (estimate).', source: 'estimate; lag14',
  },
  rust: {
    name: 'rust (iron oxide)', group: 'dielectric', albedo: [0.181, 0.057, 0.017], roughness: [0.8, 1], metalness: 0, ior: 1.5,
    notes: 'Rust is a dielectric, not a metal: metalness 0.', source: 'pb:Rust',
  },

  // --- Metals (albedo = F0 colour) ---
  ironRaw: {
    name: 'bare iron, steel', group: 'metal', albedo: [0.53, 0.513, 0.494], roughness: [0.3, 0.6], metalness: 1,
    notes: 'Rolled or ground steel 0.3–0.4; raw steel 0.5–0.6 (estimate).', source: 'pb:Iron',
  },
  steelBrushed: {
    name: 'brushed stainless steel', group: 'metal', albedo: [0.669, 0.639, 0.598], roughness: [0.25, 0.45], metalness: 1,
    anisotropy: 0.7,
    notes: 'Brushing stretches the highlight perpendicular to the strokes: anisotropy 0.6–0.8 (estimate). Mirror polish: 0.05.', source: 'pb:Stainless Steel',
  },
  aluminium: {
    name: 'aluminium', group: 'metal', albedo: [0.916, 0.923, 0.924], roughness: [0.2, 0.5], metalness: 1,
    notes: 'Bare aluminium is nearly as bright as silver; cast or sand-blasted 0.4–0.6.', source: 'pb:Aluminum; lag11',
  },
  copper: {
    name: 'copper', group: 'metal', albedo: [0.932, 0.623, 0.522], roughness: [0.15, 0.45], metalness: 1,
    notes: 'Tarnish (brown oxide) and green patina are dielectrics ⇒ mask.', source: 'pb:Copper; lag11',
  },
  gold: {
    name: 'gold', group: 'metal', albedo: [1, 0.773, 0.307], roughness: [0.1, 0.35], metalness: 1,
    notes: 'pb lists a red channel of 1.059 (above 1 from colour-space conversion) ⇒ clamped to 1.', source: 'pb:Gold; lag11',
  },
  silver: {
    name: 'silver', group: 'metal', albedo: [0.991, 0.985, 0.974], roughness: [0.1, 0.35], metalness: 1,
    notes: 'The brightest metal. Tarnished silver turns yellow-brown.', source: 'pb:Silver; lag11',
  },
  chrome: {
    name: 'chrome plating', group: 'metal', albedo: [0.654, 0.685, 0.701], roughness: [0.03, 0.12], metalness: 1,
    notes: 'Darker than silver and aluminium (lag11: 0.55) — chrome looks "bright" because it is nearly a mirror, not because of high albedo.', source: 'pb:Chromium; lag11',
  },
  brass: {
    name: 'brass', group: 'metal', albedo: [0.91, 0.778, 0.423], roughness: [0.15, 0.45], metalness: 1,
    notes: 'Less red than gold, greener than copper.', source: 'pb:Brass',
  },
};

// ---------- Checks ----------

// checkPBR thresholds, each with a reason:
// - Dielectric albedo at least 0.02: charcoal ~0.02–0.04 is the darkest natural material (pb, lag11). Only super-black
//   paints are darker (Musou 0.006, carbon nanotubes 0.00005). Below this the scene loses all bounce light and shadows "punch holes".
// - Dielectric albedo at most 0.9: fresh snow 0.8–0.9 is the brightest natural material (lag11). Only Spectralon calibration
//   targets (0.99) exceed it. Albedo 1 makes bounce light lossless: the scene "glows", looks washed out and plastic.
//   Transparent objects (transmission > 0) skip this bound: there albedo tints the transmitted light and is usually 1.
// - Metal albedo at least 0.45 (F0 luminance): real metals reflect strongly. Iron ~0.51, chrome ~0.68, silver ~0.99;
//   titanium ~0.41 is a rare exception. lag14 gives metals sRGB 186–255 (≈ 0.49–1 linear). A darker metal suggests a
//   diffuse colour entered as the metal colour, or a material that is really a dielectric (rust, oxide, paint).
// - Metalness outside (0.05, 0.95): there is no "half metal". Intermediate values are valid only at mask transition
//   pixels (paint chip edges, spreading rust), never for a whole object.
// - Roughness at least 0.02 (except glass and liquids): real solids always have micro-roughness; roughness ~0 gives a
//   point-like highlight that flickers (aliasing) and looks CG. Only water and polished glass may be near 0.
const DARKEST_DIELECTRIC = 0.02;
const BRIGHTEST_DIELECTRIC = 0.9;
const DARKEST_METAL = 0.45;
const MIN_ROUGHNESS = 0.02;

const fmt = (x) => x.toFixed(3);

/**
 * Check one set of PBR parameters; returns an array of English warnings (empty array = fine).
 * @param {{albedo:number[], metalness:number, roughness:number|number[], group?:string, transmission?:number}} m
 *   `roughness` is a number or [min, max]. A MATERIALS entry can be passed directly.
 */
export function checkPBR({ albedo, metalness = 0, roughness, group, transmission = 0 } = {}) {
  const w = [];
  if (!Array.isArray(albedo) || albedo.length !== 3 || !albedo.every(Number.isFinite)) {
    w.push('albedo must be an array [r, g, b] of finite numbers (linear sRGB).');
    return w;
  }
  if (albedo.some((c) => c < 0 || c > 1)) w.push('albedo has a channel outside [0, 1].');
  if (!Number.isFinite(metalness) || metalness < 0 || metalness > 1) w.push('metalness must be in [0, 1].');

  const rs = Array.isArray(roughness) ? roughness : [roughness];
  if (!rs.every(Number.isFinite) || rs.some((r) => r < 0 || r > 1)) w.push('roughness must be in [0, 1].');
  if (rs.length === 2 && rs[0] > rs[1]) w.push('roughness [min, max] is reversed.');

  const lum = luminance(albedo);
  const isMetal = metalness >= 0.95;
  const clear = group === 'glass' || group === 'liquid';

  if (metalness > 0.05 && metalness < 0.95) {
    w.push(`metalness ${metalness}: there is no "half metal" material — use only 0 or 1; intermediate values belong only at mask transition edges.`);
  }
  if (group === 'metal' && !isMetal) w.push('group metal but metalness < 1.');
  if (group && group !== 'metal' && metalness > 0.05) {
    w.push(`group ${group} is a dielectric (so are rust, paint and oxides) but metalness = ${metalness}.`);
  }

  if (isMetal) {
    if (lum < DARKEST_METAL) {
      w.push(`metal with F0 luminance ${fmt(lum)} < ${DARKEST_METAL}: real metals reflect strongly (iron ~0.51). This may be a diffuse colour entered as F0, or the material is really a dielectric.`);
    }
  } else if (metalness <= 0.05) {
    if (lum < DARKEST_DIELECTRIC) {
      w.push(`albedo ${fmt(lum)} < ${DARKEST_DIELECTRIC}: darker than charcoal — only super-black paints are that dark.`);
    }
    if (lum > BRIGHTEST_DIELECTRIC && !(transmission > 0)) {
      w.push(`albedo ${fmt(lum)} > ${BRIGHTEST_DIELECTRIC}: brighter than fresh snow — looks like glowing plastic; keep ordinary objects ≤ 0.8.`);
    }
  }

  if (!clear && Math.min(...rs.filter(Number.isFinite)) < MIN_ROUGHNESS) {
    w.push(`roughness < ${MIN_ROUGHNESS} on a solid: the highlight becomes a point and flickers; real objects always have micro-roughness.`);
  }
  return w;
}
