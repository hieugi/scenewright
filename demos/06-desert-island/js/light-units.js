// light-units.js — pure maths for lighting: colour temperature, photometric units, exposure, image metering,
// shadow frustum, penumbra. No Three.js dependency; runs in the browser and in Node.
// Code written new for scenewright, free to use. Test: tests/light-units.test.mjs
//
// Conventions:
// - "linear" = value before tone mapping and before sRGB encoding.
// - Colours are returned as arrays [r, g, b].
// - Three.js (r155+) with physical lights: DirectionalLight.intensity is in lux, Point/SpotLight in candela,
//   RectAreaLight in nit. White diffuse (albedo ρ) under E lux gives luminance ρ·E/π nit. Recheck for each version.

// ---------- Colour and luminance ----------

/** sRGB (0–1) → linear. */
export function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Linear → sRGB (0–1), clamped to [0, 1]. */
export function linearToSrgb(c) {
  c = Math.min(Math.max(c, 0), 1);
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** Rec.709 relative luminance of a linear colour. */
export function luminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Colour temperature (K) → linear colour.
 * Approximates the blackbody curve with Tanner Helland's curve fit (1000–40000 K), converted to linear.
 * normalize: 'max' (largest channel = 1, default) or 'luminance' (luminance = 1, to change the colour temperature without
 * changing the light's brightness).
 */
export function kelvinToRGB(kelvin, { normalize = 'max' } = {}) {
  const t = Math.min(Math.max(kelvin, 1000), 40000) / 100;
  let r, g, b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const lin = [r, g, b].map((v) => srgbToLinear(Math.min(Math.max(v, 0), 255) / 255));
  const k = normalize === 'luminance' ? luminance(lin) : Math.max(...lin);
  return lin.map((v) => v / k);
}

// ---------- Photometric units and exposure ----------
// EV100: exposure value at ISO 100. Meter constants: incident C = 250, reflected K = 12,5.

/** Illuminance (lux) → EV100 (incident meter). Noon sun ~100 000 lux ≈ EV 15,3. */
export function ev100FromLux(lux) {
  return Math.log2(lux / 2.5);
}

/** EV100 → illuminance (lux). */
export function luxFromEV100(ev) {
  return 2.5 * Math.pow(2, ev);
}

/** Mean scene luminance (nit) → EV100 (reflected meter). */
export function ev100FromLuminance(nits) {
  return Math.log2(nits * 8); // nits * S / K = nits * 100 / 12.5
}

/**
 * EV100 → exposure factor multiplied into linear luminance (Lagarde & de Rousiers 2014, "Moving Frostbite to PBR"):
 * luminance that saturates the sensor = 1,2 · 2^EV100. Use as `toneMappingExposure`, or pre-multiply into every light intensity
 * (pre-exposure, see preExpose) to keep render target values small.
 */
export function exposureFromEV100(ev) {
  return 1 / (1.2 * Math.pow(2, ev));
}

/**
 * Pre-exposure: pre-multiply the exposure factor into light intensities, so 16-bit render target values stay around 0–10
 * instead of tens of thousands. Half float maxes out at 65504: a 100 000 lux sun highlight on a glossy surface exceeds it,
 * turning into Infinity and then NaN in bloom.
 */
export function preExpose(physicalValue, ev100) {
  return physicalValue * exposureFromEV100(ev100);
}

/** Luminance (nit) of a diffuse surface with albedo ρ under illuminance E lux. */
export function diffuseLuminance(lux, albedo = 0.18) {
  return (albedo * lux) / Math.PI;
}

/**
 * Luminous flux (lumen) → intensity (candela) for a light emitting into a cone of half-angle `halfAngle` (radians).
 * halfAngle = π: a bulb emitting uniformly (lm / 4π). Three.js SpotLight uses candela.
 */
export function candelaFromLumens(lumens, halfAngle = Math.PI) {
  return lumens / (2 * Math.PI * (1 - Math.cos(halfAngle)));
}

/** Point light of I candela at distance d metres → illuminance (lux) at normal incidence. */
export function luxFromCandela(candela, distance) {
  return candela / (distance * distance);
}

/**
 * Luminance (nit) of an emitter of area `area` m² with intensity `candela` along its normal: L = I / A.
 * Used so an emissive panel in the env (reflections) matches a shadow-casting spot light with the same position and size.
 */
export function luminanceFromCandela(candela, area) {
  return candela / area;
}

/** Halton sequence (base b), element i ≥ 1: evenly spread points for light jitter and anti-aliasing during accumulation. */
export function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}

/** Exposure factor that brings the mean (linear) luminance to `key` (Reinhard 2002; key 0,18 is middle grey). */
export function exposureFromAverage(avgLinear, key = 0.18) {
  return avgLinear > 0 ? key / avgLinear : 1;
}

/**
 * Contrast curve for PRESENTATION images, applied to brightness AFTER tone mapping (0–1, display encoded), after
 * NeutralToneMapping/AgX (which deliberately add no midtone contrast). Keeps 0, 0,5 and 1; contrast 0 = unchanged,
 * 0,3–0,5 = "punchy". The GRADE_SHADER shader in lighting-rig.js uses exactly this formula.
 */
export function gradeCurve(l, contrast = 0.35) {
  const x = Math.min(Math.max(l, 0), 1);
  return x + contrast * (x * x * (3 - 2 * x) - x);
}

/**
 * Stops to compensate so the subject's highlights (measured on the tone-mapped image, e.g. p95) hit the target. Positive = needs brighter
 * (lower EV). Approximation: ignores the tone mapping curve, so re-measure after compensating and iterate once more if needed.
 */
export function stopsToTarget(measuredDisplay, targetDisplay) {
  return Math.log2(srgbToLinear(Math.max(targetDisplay, 1e-4)) / srgbToLinear(Math.max(measuredDisplay, 1e-4)));
}

/** Stops between two linear values: positive if a is brighter than b. */
export function stops(a, b) {
  return Math.log2(a / b);
}

// ---------- Sun and sky (approximate, clear sky) ----------

/** Direction TOWARD the sun (unit vector) from elevation and azimuth (degrees; azimuth 0 = +Z, 90 = +X). */
export function sunDirection(elevationDeg, azimuthDeg = 0) {
  const e = (elevationDeg * Math.PI) / 180;
  const a = (azimuthDeg * Math.PI) / 180;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
}

/** Optical air mass (Kasten & Young 1989) by sun elevation (degrees). */
export function airMass(elevationDeg) {
  const h = Math.max(elevationDeg, -0.5);
  return 1 / (Math.sin((h * Math.PI) / 180) + 0.50572 * Math.pow(h + 6.07995, -1.6364));
}

function interp(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1];
      const [x1, y1] = table[i];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return table[table.length - 1][1];
}

// Direct sunlight colour temperature by sun elevation (clear sky, round numbers for tuning by eye).
const SUN_K = [[-1, 1800], [0, 2000], [5, 2700], [10, 3300], [20, 4300], [30, 4900], [45, 5300], [60, 5600], [90, 5800]];
// Horizontal-plane illuminance from the sky alone (excluding direct sun), lux, clear sky.
const SKY_LUX = [[-18, 0.001], [-12, 0.01], [-6, 3], [-3, 60], [0, 600], [5, 4000], [10, 7000], [30, 13000], [60, 18000], [90, 20000]];

/**
 * Direct sun: { lux } is the illuminance on a surface normal to the sun rays, { kelvin } is the colour temperature.
 * lux = 128 000 · e^(−0,21·m), m is the air mass. A sun below the horizon returns 0 lux.
 */
export function sunLight(elevationDeg) {
  const lux = elevationDeg <= -0.5 ? 0 : 128000 * Math.exp(-0.21 * airMass(elevationDeg));
  return { lux, kelvin: interp(SUN_K, elevationDeg) };
}

/** Sky illuminance on a horizontal surface (lux), clear sky. Overcast: multiply by 0,3–0,6 and drop direct sun. */
export function skyLux(elevationDeg) {
  // interpolate in log space so twilight does not step
  const t = SKY_LUX.map(([x, y]) => [x, Math.log10(y)]);
  return Math.pow(10, interp(t, elevationDeg));
}

// ---------- Shadows ----------

/**
 * Penumbra width by similar triangles:
 * w = source size · (source→receiver distance − source→occluder distance) / source→occluder distance.
 * 1 m softbox 1,5 m from the object, object 10 cm tall: shadow sharp at the base, soft ~7 cm at the top.
 */
export function penumbraWidth(sourceSize, distToBlocker, distToReceiver) {
  return (sourceSize * (distToReceiver - distToBlocker)) / distToBlocker;
}

/**
 * PCSS for DirectionalLight: packs each light's parameters into `light.shadow.radius`, because Three.js's getShadow is
 * shared by all lights and does not know which light is calling. radius = 1000·m + c, with
 *   m = round(source angle · 1000)   (mrad, 1–999: sun 9; 0,9 m softbox at 1,3 m ≈ 690)
 *   c = shadow frustum width / (far − near)   (0,001–999)
 * radius < 1000 is a regular PCF light. float32 precision makes c off by up to ~0,06 when m is large: good enough for soft shadows.
 */
export function pcssEncode(angleRad, frustumWidth, depthRange) {
  const m = Math.min(999, Math.max(1, Math.round(angleRad * 1000)));
  const c = Math.min(999, Math.max(0.001, frustumWidth / depthRange));
  return 1000 * m + c;
}

/** Inverse of pcssEncode: { angle (rad), c }. radius < 1000 → null (not PCSS). */
export function pcssDecode(radius) {
  if (radius < 1000) return null;
  const m = Math.floor(radius / 1000);
  return { angle: m / 1000, c: radius - 1000 * m };
}

/**
 * Penumbra width in shadow map UV, as the PCSS shader computes it: (zR − zB) · angle / c, where zR, zB are the depths
 * (0–1, linear for an orthographic camera) of the receiver and the occluder. Used to check numbers and choose the maxUV limit.
 */
export function pcssPenumbraUV(zReceiver, zBlocker, angleRad, c) {
  return Math.max(0, zReceiver - zBlocker) * angleRad / c;
}

/** Size of one shadow map texel (m) for a shadow frustum `extent` metres wide. */
export function shadowTexelSize(extent, mapSize) {
  return extent / mapSize;
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; }

/**
 * Orthographic camera frustum of a directional light (DirectionalLight) fitted tightly to a bounding box.
 * toLight: direction TOWARD the light (e.g. sunDirection). box: { min: [x,y,z], max: [x,y,z] }.
 * Returns { position, target, left, right, top, bottom, near, far, extent }: put the light at `position`, aim it at `target`,
 * then assign the edges to shadow.camera. The frustum centre is the box centre, so left = −right, bottom = −top.
 * margin: extra padding (m) so shadows at the edges are not clipped.
 * farExtra: extends far (m) so the RECEIVER behind the object (table, ground where the shadow falls) stays in the frustum — defaults to the box
 *   diagonal. Long shadows at low sun need farExtra ≥ object_height / tan(sun_elevation) (8 m house, 6° sun: ~76 m).
 * nearExtra: extends near toward the light for occluders outside the box (tree canopies, awnings above).
 */
export function fitDirectionalShadow(toLight, box, { margin = 0.02, distance, farExtra, nearExtra = 0 } = {}) {
  const L = norm(toLight);
  const c = [0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2);
  const half = [0, 1, 2].map((i) => (box.max[i] - box.min[i]) / 2);
  const radius = Math.hypot(half[0], half[1], half[2]);
  const fx = farExtra ?? 2 * radius;
  const d = distance ?? radius * 2 + 1 + nearExtra;
  const position = [c[0] + L[0] * d, c[1] + L[1] * d, c[2] + L[2] * d];
  // light camera axes: looks along −L; "up" is world Y, unless nearly parallel
  const fwd = [-L[0], -L[1], -L[2]];
  const upRef = Math.abs(fwd[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
  const right = norm(cross(fwd, upRef));
  const up = cross(right, fwd);
  let rx = 0, uy = 0, zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = [i & 1 ? box.max[0] : box.min[0], i & 2 ? box.max[1] : box.min[1], i & 4 ? box.max[2] : box.min[2]];
    const v = sub(p, position);
    rx = Math.max(rx, Math.abs(dot(v, right)));
    uy = Math.max(uy, Math.abs(dot(v, up)));
    const z = dot(v, fwd);
    zMin = Math.min(zMin, z);
    zMax = Math.max(zMax, z);
  }
  rx += margin;
  uy += margin;
  return {
    position,
    target: c,
    left: -rx, right: rx, top: uy, bottom: -uy,
    near: Math.max(zMin - margin - nearExtra, 0.01), far: zMax + margin + fx,
    extent: 2 * Math.max(rx, uy),
  };
}

// ---------- Image metering ----------

/**
 * Brightness statistics of a region of an 8-bit RGBA image (tone mapped, sRGB encoded — exactly what the viewer sees).
 * rect normalized { x, y, w, h } in [0, 1], origin top left. Omitting rect = whole image.
 * Returns:
 *   mean      — mean luma 0–1 computed on encoded values (same scale as scenewright-director/scripts/grade.mjs)
 *   meanLin   — mean linear luminance (used to compute stops between two regions)
 *   p05, p95  — luma percentiles
 *   clipHi    — fraction of blown-out pixels (luma ≥ 0,98)
 *   clipLo    — fraction of crushed black pixels (luma ≤ 0,02)
 */
export function regionStats(data, width, height, rect = { x: 0, y: 0, w: 1, h: 1 }) {
  const x0 = Math.max(0, Math.floor(rect.x * width));
  const y0 = Math.max(0, Math.floor(rect.y * height));
  const x1 = Math.min(width, Math.ceil((rect.x + rect.w) * width));
  const y1 = Math.min(height, Math.ceil((rect.y + rect.h) * height));
  const hist = new Uint32Array(256);
  let n = 0, sum = 0, sumLin = 0, hi = 0, lo = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 4;
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const lin = 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
      sum += l;
      sumLin += lin;
      if (l >= 0.98) hi++;
      if (l <= 0.02) lo++;
      hist[Math.min(255, Math.round(l * 255))]++;
      n++;
    }
  }
  if (!n) return { n: 0, mean: 0, meanLin: 0, p05: 0, p95: 0, clipHi: 0, clipLo: 0 };
  const pct = (p) => {
    let acc = 0;
    const target = p * n;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= target) return v / 255; }
    return 1;
  };
  return { n, mean: sum / n, meanLin: sumLin / n, p05: pct(0.05), p95: pct(0.95), clipHi: hi / n, clipLo: lo / n };
}

/**
 * Checks contact shadows and light gaps. profile: linear luminance sampled along the support surface, starting RIGHT AT the object's foot and going outward
 * (the last element is the "normal" support surface, outside the shadow).
 * - Correct: darkest right at the foot, then gradually brighter.
 * - Gap (large bias causing peter-panning, floating object): a bright band right at the foot, with the darkest point set back outward.
 * Returns:
 *   gap          — true if the darkest point (in the first half) is not at the foot and the part inside it is brighter by more than `tolerance` stops
 *   contactStops — darkness at the foot relative to the far support surface (negative = darker). Near 0 means no contact shadow.
 */
export function contactGap(profile, { tolerance = 0.3, floorStops = 4 } = {}) {
  const eps = 1e-6;
  const far = Math.max(profile[profile.length - 1], eps);
  const contactStops = stops(Math.max(profile[0], eps), far);
  const halfN = Math.max(2, Math.ceil(profile.length / 2));
  // Deep shadows: an 8-bit image has only a few levels left, one level apart is already half a stop. Treat every value darker than the far support
  // surface by more than `floorStops` as equal, so quantisation noise does not become a "light gap".
  const floor = Math.max(eps, far * Math.pow(2, -floorStops));
  const v = (i) => Math.max(profile[i], floor);
  let k = 0;
  for (let i = 1; i < halfN; i++) if (v(i) < v(k)) k = i;
  let inner = 0;
  for (let i = 0; i < k; i++) inner = Math.max(inner, v(i));
  const gap = k > 0 && stops(inner, v(k)) > tolerance;
  return { gap, contactStops };
}
