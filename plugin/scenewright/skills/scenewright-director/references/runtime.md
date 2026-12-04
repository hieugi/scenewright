# Choosing the renderer (runtime)

Read this when: you choose the renderer (hand-written WebGPU, Three.js, hand-written WebGL2, Canvas 2D) or decide whether to let the user choose.

Settled in stages 1–2 and written into `SCENE-BRIEF.md` §3. It decides which sibling helpers apply: `scenewright-lighting` helpers and
the `scenewright-materials` lookdev room are Three.js; in hand-written WebGPU or WebGL2 the siblings keep their principles and write
them in shaders.

## Who chooses

- The user named it ("use Three.js", "a 2D game") → do that.
- The brief answers it (a full-screen raymarched scene needs no engine) → pick it, one-sentence reason.
- Otherwise, if the choice changes the result a lot → **offer 2–3 options with trade-offs** (size, build speed, looks, weak
  machines, network) in the stage-1 round, e.g. "2D Canvas: light, fast, flat" / "hand-written 3D: small file, full shader
  control" / "Three.js: PBR, shadows, skeletons built in, +700–900 KB".

The profile narrows the options first (`profiles.md`): **light** uses WebGL2 or Canvas 2D, WebGPU only with a fallback.

## Options

| Renderer | Choose when |
|---|---|
| Hand-written WebGPU | Very small (under 100 KB), full shader control, compute, millions of instances; scenes to watch or export. Showcase or video profile. |
| Three.js (WebGL2/WebGPU) | 3D games with physics, many mesh types, rigged characters, PBR + shadows + environment out of the box, models (`scenewright-models`), fast to build; about 700–900 KB of engine. Details: `scenewright-procedural` `references/threejs.md`. |
| Hand-written WebGL2 | Must run everywhere: old machines, browsers without WebGPU, plain `http://` in the LAN (WebGPU needs https or localhost). Full-screen raymarching (sky, clouds, heightmap terrain) doesn't need WebGPU; both versions of the sky-flight demo used WebGL2. |
| Canvas 2D | 2D games (rigged vector characters, sprite atlases drawn at load: `scenewright-procedural` `references/characters.md`), UI, and text, logos, signs and decals drawn as textures for 3D. |

## Runtime checks

- No WebGPU: check `navigator.gpu`, show a clear message or fall back to WebGL2.
- No Web Audio: run silently, don't crash.

## Page lifecycle: pause, reduced motion, context loss, teardown

Every page and every embedded component, whatever the renderer. These cost nothing to add at the start and are hard to
retrofit; a component that ignores them drains laptop batteries in a background tab or freezes after a tab switch.

**One sync function decides whether the loop runs.** Inputs: on screen (`IntersectionObserver`), tab visible
(`visibilitychange`), reduced motion (`matchMedia('(prefers-reduced-motion: reduce)')` with a `change` listener). Every
listener calls the same function; it starts or stops the loop and, when stopping, **draws one still frame** so the
component never shows a blank or half-updated canvas. A prop or theme change while paused also redraws that one frame.

```js
function sync() {
  const run = onScreen && !document.hidden && !reduced.matches;
  if (run && !rafId) { last = performance.now(); rafId = requestAnimationFrame(frame); }
  if (!run && rafId) { cancelAnimationFrame(rafId); rafId = 0; drawStill(); }
}
```

- **Pitfall:** checking `document.hidden` inside the frame and returning without a `visibilitychange` listener stops the
  loop for good; after the user returns to the tab nothing restarts it.
- Reset `last` on resume so the first `dt` is not the whole time the tab was hidden (and keep the [0, 0.05] s clamp,
  `conventions.md` §4).

**Reduced motion: choose one policy per visual, never ignore the setting.**
- Ambient backgrounds and loops: **freeze on a chosen good frame** (pick a `t` that reads well, not `t = 0`), render once.
- Interactive controls driven by springs (toggles, cards): keep the response, make it **stiffer and critically damped** so
  it settles fast without overshoot; turning motion off entirely makes the control feel broken.
- Secondary effects (dust, trails, dissolves, parallax drift): drop them.

**Time comes from `dt`, never from the frame count.** `t += 1/60` per frame runs twice as fast on a 120 Hz screen. Smooth
with `x += (target − x) · (1 − k^dt)` (k = fraction left after one second), not a fixed lerp per frame. An fps meter
that counts `requestAnimationFrame` calls reads 120 on a 120 Hz screen: report frame time, not "fps ≥ 60" alone.

**WebGL context.**
- One WebGL context per page: share one renderer across components (scissor/viewport, or one canvas behind the page).
  Each canvas with its own context hits the browser cap (roughly 16) and the oldest context is silently lost.
- Listen for `webglcontextlost` (call `preventDefault()`, stop the loop) and `webglcontextrestored` (rebuild GPU resources
  from the CPU-side description; textures baked at load must be re-bakeable). Test with `WEBGL_lose_context`.
- Don't call `loseContext()` on teardown when a framework may remount on the same canvas (React strict mode mounts twice):
  the second mount gets a dead context. Dispose resources instead.
- `preserveDrawingBuffer: true` only when the page must read pixels back after the frame; it costs bandwidth on integrated
  GPUs. Screenshots in the toolkit don't need it.

**Teardown frees everything it made:** cancel the frame, disconnect observers and media listeners, remove window/pointer
listeners, dispose geometries, materials, textures, render targets and the renderer (or delete buffers, programs,
shaders by hand), close the audio context, terminate workers.

**Render on demand** for UI that is static most of the time: draw on input and while a spring or tween is still moving,
stop when everything has settled.

**Resolution:** cap DPR by profile, and for heavy full-screen shaders use a governor that lowers the pixel ratio fast and
raises it slowly, with a floor (`scenewright-procedural` `references/perf.md` §4). 2D canvases: `references/canvas-type.md` there.
