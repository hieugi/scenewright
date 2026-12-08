# Foreground cut-out layers drawn in code (grass mounds, branches, hedges in front of the camera)

Read this when: a scene needs foreground framing (grass, bushes, branches, rocks) close to the camera that adds depth,
and real geometry there would be too heavy or too detailed.
Owner: scenewright-procedural. Related: `references/vegetation.md` §4 (cards for mass), `references/scene-assembly.md`,
`references/camera.md` (diorama framing).

## When to use
A fixed or slowly moving camera with layered depth (landing pages, intros, dioramas). A camera that walks through
the foreground needs real geometry instead.

## Principle and why
- **Shape from a few Gaussians times noise:** the top edge of a mound is `Σ aᵢ·exp(−((x − cᵢ)/wᵢ)²)·(0.8 + 0.4·fbm(x))`.
  Two or three bumps read as natural; a single noise line looks like a graph.
- **Paint thousands of short strokes** on a 2D canvas along that edge (grass blades as quadratic curves, leaves as
  ellipses), darker at the bottom, lighter at the tips; fill the body below the edge.
- **Feather the plane's own border** with a smoothstep on uv in the shader. Any straight rectangle edge, even at 5 %
  alpha, gives the trick away.
- **Sway by height:** displace vertices by `wind·uv.y²`, so the base stays planted.
- **Depth by layer:** tint each layer towards the fog colour by its distance and raise its black level.

## Minimal code
```js
function paintMound(w, h, rnd) {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d');
  const bumps = [0.2, 0.55, 0.85].map(cx => ({ cx: cx * w, wd: (0.12 + rnd() * 0.12) * w, a: (0.4 + rnd() * 0.4) * h }));
  const top = x => h - bumps.reduce((s, b) => s + b.a * Math.exp(-(((x - b.cx) / b.wd) ** 2)), 0) * (0.8 + 0.4 * rnd());
  g.fillStyle = '#1d2a17'; g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w; x += 4) g.lineTo(x, top(x) + 6); g.lineTo(w, h); g.fill();
  for (let i = 0; i < 12000; i++) {
    const x = rnd() * w, y0 = top(x) + rnd() * (h - top(x)) * 0.3, len = 10 + rnd() * 30, lean = (rnd() - 0.5) * 14;
    const l = 18 + 30 * (1 - (y0 - top(x)) / h);
    g.strokeStyle = `hsl(${85 + rnd() * 25},45%,${l}%)`; g.lineWidth = 1 + rnd() * 1.5;
    g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + lean * 0.3, y0 - len * 0.6, x + lean, y0 - len); g.stroke();
  }
  return c;
}
```
```glsl
// fragment: feather the plane border; vertex: pos.x += uWind * sin(uTime * 1.3 + pos.x) * uv.y * uv.y;
float edge = smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.94, 1.0, vUv.x)) * (1.0 - smoothstep(0.9, 1.0, vUv.y));
vec4 t = texture(uMap, vUv); o = vec4(mix(t.rgb, uFog, uLayerFog), t.a * edge);
```

## Knobs
Canvas 1024–2048 px wide, 5–20 k strokes, 2–4 layers, fog per layer 0.1–0.5, sway 0.5–3 % of the layer height.

## Cost
Load time: tens of ms per layer to paint. Per frame: alpha-blended fill of a few large planes, low unless many layers
stack at full screen; prefer two or three.

## Pitfalls
- Transparent pixels must carry the edge colour (or use premultiplied alpha), or mip levels show a dark halo.
- Generate mipmaps for the canvas texture, or the fine strokes shimmer as the camera moves.
- Sorting: blended planes need a fixed render order back to front; disable depth write on them.
- Sway in world x on a rotated plane moves it sideways in depth; sway in the plane's local space.
- **Never parent a layer to an orbiting camera.** It then stays glued to the screen corners whatever the view does,
  where a branch must stay where it grows and leave the frame when the camera turns (demo 11). A layer that truly
  follows the camera is a HUD: mark it `userData.followsCamera`. At night an unlit cut-out reads as a black shape:
  place it where a lantern or window reaches it.

## How to verify
Screenshot with the final camera: no visible rectangle edges, no dark halos at blade tips, layers separate in depth.
Turn the camera and shoot again: the layers move with the world (`scenewright-director` `scripts/screen-lock.mjs` reports 0).
`flicker.mjs` on a slow camera move shows no shimmering on the strokes.
