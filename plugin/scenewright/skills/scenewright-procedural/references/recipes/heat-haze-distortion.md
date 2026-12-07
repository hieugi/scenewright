# Heat haze: shimmer above fire, exhausts, hot roads (screen-space distortion)

Read this when: air above a fire, campfire, forge, jet or car exhaust, desert road or hot plate should shimmer
and bend what is behind it, or a road should show a mirage pool, in real time.
Owner: scenewright-procedural. Related: `references/lighting-post.md` §8 (post chain), `references/stylized-post.md`,
`recipes/vfx-timeline-loop.md` (looping noise). Inspired by glsl-studies (Gökay Aydoğan, MIT,
https://github.com/gokayfem/glsl-studies), `thermal/lib/07_thermal_schlieren_mirage_plume.glsl`, which bends rays
through a 3D index field; this recipe moves the idea to one cheap post pass. No code taken.

## When to use
Any visible hot-air region over a scene that already renders to a texture (post chain). Not for the flame itself.

## Principle and why
- Air's refractive index falls as it heats (n − 1 ≈ 2.9·10⁻⁴ at 15 °C, roughly ∝ 1/T at constant pressure). A ray
  turns toward cooler air by the **transverse gradient of n integrated along the ray**. So a screen-space version
  needs one number per pixel, the hot air integrated along the view, and its **screen gradient** is the shift.
- **Heat buffer:** draw soft camera-facing plumes into a half-resolution float target: RGB adds heat, alpha keeps
  the nearest plume depth (blend equation alpha MIN). Heat = Gaussian across the column × decay with height ×
  rising noise `noise(p − (0, rise·t, 0))`, cells growing with height (turbulence widens as it rises).
- **Parallax is physical:** a fixed deflection angle moves the background by `angle × (1 − dPlume / dBackground)`,
  so things just behind the plume barely move and the far hills wobble most; things in front never move.
- **Mirage on hot ground:** below a grazing angle (≈ 0.3–0.5°) the ray turns up before reaching the road, so the road
  shows the sky mirrored about the horizon, shimmering. Blend the mirrored sky colour in by grazing angle and distance.
- Optional schlieren look (stylised, scientific): brightness × (1 + g · ∂heat/∂x) gives the light/dark relief.

## Minimal code
```glsl
// Post pass. uHeat: r = integrated heat, a = nearest plume depth (cleared to 1e4). Depths linear, metres.
uniform sampler2D uScene, uSceneDepth, uHeat; uniform vec2 uHeatTexel; uniform float uStrength;
in vec2 vUv; out vec4 o;
float linearDepth(float z);                                   // from the camera's near/far
void main() {
  vec4 h = texture(uHeat, vUv);
  vec2 g = vec2(texture(uHeat, vUv + vec2(uHeatTexel.x, 0)).r - texture(uHeat, vUv - vec2(uHeatTexel.x, 0)).r,
                texture(uHeat, vUv + vec2(0, uHeatTexel.y)).r - texture(uHeat, vUv - vec2(0, uHeatTexel.y)).r);
  float dBg = linearDepth(texture(uSceneDepth, vUv).r);
  float behind = clamp(1.0 - h.a / max(dBg, 1e-3), 0.0, 1.0);  // 0 for surfaces at or in front of the plume
  vec2 uv = clamp(vUv + uStrength * behind * g, vec2(0.001), vec2(0.999));
  o = texture(uScene, uv);
}
// Plume billboard (fragment), additive RGB, MIN alpha: heat profile with rising noise.
//   float heat = exp(-x*x / (w*w)) * exp(-y / H) * (0.35 + 0.65 * noise3(vec3(x, y - rise*t, seed) * freq / (1.0 + y)));
//   o = vec4(vec3(heat), viewDepth);
```

## Knobs
Shift 1–4 px at 1080p at full heat (express `uStrength` in uv so it holds across resolutions), rise 0.5–2 m/s,
noise cell 3–10 cm at the source, plume height 1–4 m over a fire, mirage onset 50–300 m on a road.

## Cost
Low: a half-resolution heat target with a few billboards, then one post tap set (4 heat taps + 1 scene tap).

## Pitfalls
- Without the depth test the hand or the pot in front of the fire wobbles too; that reads as a broken lens.
- Fast, strong shimmer reads as water or a glitch; keep it slow near the base and small.
- A displacement in pixels doubles on a 4K screen; work in uv and scale with the view angle.
- Sampling outside the screen at the edges smears border pixels; clamp, or fade the shift near the border.
- A sharp heat-buffer edge makes a visible seam where the shift starts; keep every profile soft to zero.

## How to verify
Frames 50 ms apart (`frames.mjs`): far background wobbles more than near; objects in front of the plume are pixel
identical with and without the pass (diff a mask); `flicker.mjs` stays low outside the plume.
