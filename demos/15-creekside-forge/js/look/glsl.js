// Creekside Forge: small GLSL helpers shared by the forge, steam and post passes (owner B5).

/** blackbody colour (linear sRGB, max channel 1) and a softened Planck brightness, one temperature drives both
 *  (procedural recipe vfx-timeline-loop "Knobs": colour AND brightness from one temperature, or it looks painted). */
export const BLACKBODY_GLSL = /* glsl */ `
vec3 tbBlackbody(float T) {
  float t = max(T, 600.0) / 100.0;
  float g = clamp((99.4708 * log(t) - 161.1196) / 255.0, 0.0, 1.0);
  float b = t <= 19.0 ? 0.0 : clamp((138.5177 * log(max(t - 10.0, 1.0)) - 305.0448) / 255.0, 0.0, 1.0);
  return pow(vec3(1.0, g, b), vec3(2.2));            // the fit is in display values
}
// relative visible radiance, 1 at Tref. Planck at ~580 nm gives exp(-24800 (1/T - 1/Tref)); softened to 14000 so cooler
// embers stay readable next to the core after tone mapping (documented deviation, B5 notes).
float tbGlow(float T, float Tref) { return exp(-14000.0 * (1.0 / max(T, 300.0) - 1.0 / Tref)); }
`;

/** value noise 3D and interleaved gradient noise */
export const NOISE_GLSL = /* glsl */ `
float tbH31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float tbVnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(tbH31(i), tbH31(i + vec3(1, 0, 0)), f.x), mix(tbH31(i + vec3(0, 1, 0)), tbH31(i + vec3(1, 1, 0)), f.x), f.y);
  float b = mix(mix(tbH31(i + vec3(0, 0, 1)), tbH31(i + vec3(1, 0, 1)), f.x), mix(tbH31(i + vec3(0, 1, 1)), tbH31(i + vec3(1, 1, 1)), f.x), f.y);
  return mix(a, b, f.z);
}
float tbIgn(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
`;
