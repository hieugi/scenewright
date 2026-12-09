# Motion over time and video export

Read this when: motion is a function of time: camera splines, comfortable or subject-following cameras, rendering a scene to video.

Motion patterns in §2 come from abyssal-garden (MIT, author Noniv).

Contents
1. Principle
2. Motion patterns
3. Camera
4. Frame-by-frame video export
5. Audio for video
6. Verification frames for the critic
7. Ambient particles that stay in view (leaves, petals, snow, embers)
8. Rain over a lit scene: density and readability
9. Seamless looping noise; one timeline for a whole effect

## 1. Principle

Everything that moves is computed in the vertex shader from one time uniform `t` and static per-instance parameters (base position, orbit radius, speed, seed). The CPU simulates nothing, so **any frame renders in any order** (scrubbing, looping, exact video export), two million kelp blades cost 0 ms CPU, and the same seed gives identical results.

Only camera and input hold state (a preallocated `Float64Array`). Real simulation (physics, boids) goes in a compute shader with a fixed step, at the cost of "jump to any frame".

## 2. Motion patterns

**Sway in a current** (leaves, grass, trees): amplitude grows with height, two frequencies, phase from position:
```wgsl
fn sway(p: vec2f, h: f32, t: f32) -> vec2f {
  let ph = dot(p, vec2f(.031, .017));
  let a = .024 * pow(max(h, 0.), 1.25);
  return a * (vec2f(sin(t*.5 + ph + h*.09), cos(t*.37 + ph*1.3 + h*.07))
       + .35 * vec2f(sin(t*1.3 + ph*3. + h*.3), cos(t*1.1 + ph*2. + h*.23)));
}
```
Use the same `sway` for everything attached to the plant (sparkles, particles on leaves) so they move together.
Sines sway at one strength forever; for gusts that lag, overshoot and recoil, still stateless, see `vegetation.md` §9.

**Timing from size** (anything that swings, bobs or sways): pick each frequency from the object's size, not one
number for all. Pendulum period 2π√(L/g) (11 cm string ≈ 1.5 Hz, 1 m ≈ 0.5 Hz), deep-water wave ω² = gk, similar
trees sway ∝ 1/height. *Why:* things of different sizes swinging in step read as fake or as the wrong scale. Free
swings use the closed-form damped motion so `t` alone sets the pose; check the running scene by sampling one value
and measuring frequency and damping (`templates/physical-timing.js`: `pendulumHz`, `dampedFree`, `measureOscillation`).

**Fish school** (one instance per fish): centre on a Lissajous-like orbit `P = c + (R cos θ, 2.2 sin(3θ + φ), 0.6R sin θ)`, `θ = t*speed + offset`; heading = normalised orbit derivative, frame `S = normalize(cross(up, T))`, `Up = cross(T, S)`; each fish offset by hash (± a few metres) with its own slow wobble; tail `l.z += sin(t*9 + seed*50 + l.x*5) * 0.22 * (0.25*size - l.x)`.

**Manta ray / flapping wings:** phase lag along the span `fp = t*1.25 + seed*5 - |u|*1.2`, amplitude `0.36*|u|^1.6` (wave runs body → tip); rotate the normal by the wave's analytic slope so lighting follows; bank into turns.

**Particle life cycle** (bubbles, sparks, falling leaves):
```wgsl
let life = fract(t * speed / height + seed);   // 0 → 1, then wraps
let p = base + vec3f(0., life * height, 0.) + wobble(t, seed, life);
let size = r * (.55 + .7*life) * ss(0., .03, life) * ss(0., -1.2, p.y);  // grows in, vanishes at the surface
```

**Particles wrapped around the camera** (dust, snow, mist, wind streaks):
```wgsl
var p = a.xyz * B + drift * t + .5 * sin(t*… + seed…);
p = cam + (fract((p - cam) / B + .5) - .5) * B;   // always inside a B-metre box around the camera
```
Minimum size ∝ distance (`max(sz, d*0.0011)`), brightness × `sz/(d*k)`, so distant particles do not flicker; 9,000 read as infinite.

**Twinkle:** `pow(0.5 + 0.5*sin(t*(0.35 + 0.9*hash) + seed*100), 4)`. **Bobbing:** `y += sin(t*0.3 + seed*40) * bob`.

**Leaf bending:** curvature `k = base + sin(t*(0.8 + s1) + s2*40)*0.1`, ripple along the blade `sin(v*(3 + 5*s2) + t*1.1)`. See `geometry.md` §5.

## 3. Camera

- **Flight path:** keyframes `[pos.xyz, lookAt.xyz]`, **Catmull-Rom** on position and look-at together.
- **Arc-length parameterisation:** sample the spline 4096 times, accumulate length, build a 1024-entry table from distance fraction to spline parameter; otherwise speed varies erratically between keys.
- **Easing:** `s = smoothstep(s)*0.25 + s*0.75`.
- **Build the world along the path:** sample it every 0.1 s into a point list for the generator (`geometry.md` §4, `nearFly`).

### Comfortable camera (anti-motion-sickness)

For every automatic camera the viewer just watches (flight paths, intros, video).
- **No high-frequency shake.** Turbulence, handheld shake or bobbing above 0.3 Hz causes nausea, worst on large screens. *Why:* in the sky-flight demo 6–10 Hz pitch/yaw/bank shake was rejected at once; the same scene with a smooth camera was praised.
- Rotation slow (< 0.1 Hz) and small (pitch, yaw ≤ 1–2°); **a nearly still horizon** is the brain's balance reference.
- Bank only in turns, `atan(v·ω/g)`, rolling in and out over seconds.
- Speed comes from **parallax** and passing objects, not shaking. "Breathing" = one very slow oscillation (20–60 s) on altitude or heading.
- Looking diagonally forward (60–80° from the flight direction, slightly down) is easier than 90° sideways.

### Subject-following camera

Birds, insects, vehicles, autonomous characters; camera behind or beside.
- **The viewer's eye locks onto the subject.** If the subject wobbles in frame, or the camera is rigidly attached to its weaving path, **the whole frame seems to shake**: queasy, "laggy" even at high fps.
- **Two tiers.** The camera follows a heavily smoothed path (low-pass over a few seconds, still a pure function of `t`); the subject follows the real path with its own small motion, so the difference reads as slow drift in frame.
- **Subject micro-motion:** slow screen drift only (≤ about 1–1.5 % of frame width, nothing above about 0.5 Hz), small slow roll and yaw, tiny rhythmic shake (wing beat) just to look alive. Size amplitudes in view angle or frame percent, not metres: 7 mm at 56 mm distance is about 7°.
- **Reduce to a minimum, not to zero**: rigid is easy to watch but loses the cinematic feel. Keep slight lag in turns, slow drift, slight bank in long turns; expose a sway parameter (for example `?sway=`) for tuning on real hardware.
- **Measure in numbers:** subject screen trajectory (std dev, energy above 0.5 Hz), camera angular velocity, horizon angle over time. Give the critic a sequence several seconds long.

*Why:* in the stylized forest-flight demo (following a ladybug) the page ran at about 51 fps on a mid-range integrated-GPU laptop and still felt "queasy, laggy": the ladybug wobbled at 0.7–4 Hz, about 7° of view, and the camera was rigidly attached to the weaving path. The viewer asked for a minimum, not zero, to keep the cinematic feel.

For a **player-controlled** subject (a game), the camera reacts to input instead of a known path: use the follow window,
delayed look-ahead and SmoothDamp of `game-camera.md` §10. The same comfort rules hold there: roll from turning capped near 5°,
shake only on hits and heavy landings.

### Free control

Mouse through **two cascaded low-pass filters** (`k = 1 - exp(-dt*30)`) for damped rig-like motion; velocity approaches target by `1 - exp(-dt*4.5)` (inertia); clamp `dt` to 0.1 s.

## 4. Frame-by-frame video export

Requirements: motion is `f(t)`, resolution fixed (dynamic resolution off), nothing depends on the wall clock.

**Option 1 — WebCodecs `VideoEncoder` + MP4 muxer** (recommended): frame-exact; a slow machine only takes longer and never drops frames; 4K or 60 fps works on weak hardware.

```js
// muxer: mp4-muxer (v5) or mediabunny; pin an exact version
const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: console.error });
enc.configure({ codec: 'avc1.640033', width: W, height: H, bitrate: 40e6, framerate: FPS });
lockResolution(W, H);                       // disable dynamic resolution
for (let i = 0; i < DURATION * FPS; i++) {
  const t = i / FPS;
  setTime(t); setCameraOnPath(t);          // F[TIME] = t; F[FLT] = t; flyAt();
  render();
  await device.queue.onSubmittedWorkDone();
  const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / FPS) });
  enc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
  frame.close();
  while (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 1));   // backpressure
}
await enc.flush(); muxer.finalize();
download(new Blob([muxer.target.buffer], { type: 'video/mp4' }), 'out.mp4');
```

Notes: with a WebGPU canvas create the `VideoFrame` **in the same task** right after submit (blank frames → render to an intermediate texture and copy to the canvas first); even dimensions; `avc1.640033` (High 5.1) covers 4K30, `avc1.64002A` for 1080p60; check `VideoEncoder.isConfigSupported(config)` first.

**Option 2 — Puppeteer / Playwright + ffmpeg** (batch automation, servers):
- Chrome with `--enable-unsafe-webgpu` (Linux: also `--enable-features=Vulkan`). Headless can fall back to software rendering (SwiftShader), very slow: check adapter info first.
- The page exposes `window.renderFrame(i)`; the script calls it and screenshots the canvas.
- Assemble: `ffmpeg -framerate 60 -i f%05d.png -c:v libx264 -pix_fmt yuv420p -crf 16 out.mp4`.
- Better: run option 1 inside the page and pull the MP4 out via `page.evaluate`.

**Option 3 — `canvas.captureStream(fps)` + `MediaRecorder`:** quickest to try, but records in real time, so slow frames drop or repeat. Drafts only.

## 5. Audio for video

A live graph (driven by `setInterval`) does not line up with frames. For deterministic audio:
- Rebuild the graph on `OfflineAudioContext(2, sr*duration, sr)`, schedule events on **video time** with a separate seeded audio RNG; `startRendering()` returns an `AudioBuffer`.
- Encode with `AudioEncoder` (AAC or Opus) into the muxer, or export WAV (`toWav` in `templates/procgen-core.js`) and mux with `ffmpeg -i v.mp4 -i a.wav -c:v copy -c:a aac out.mp4`.
- Motion-dependent sound (wind by camera speed) comes from the path's derivative at `t`.
- **Recording a finished game with its own sound** (isometric tower-defense case study): before the game starts,
  replace `window.AudioContext` with a function returning an `OfflineAudioContext` wrapped in a `Proxy` whose `state`
  reads `"running"` and whose `resume()` resolves at once; step the game at a fixed 1/60 s and, after each frame,
  `await off.suspend(frame / 60)` (call `startRendering()` once, `resume()` after that). The game's unchanged audio code
  then renders in step with the frames. A "scan" run first logs events by frame number (wave start, boss, defeat) so
  the capture ranges are chosen from the log, not by watching.
  ```js
  const off = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  const prox = new Proxy(off, { get(t, p) { if (p === 'state') return 'running'; if (p === 'resume') return () => Promise.resolve();
    const v = t[p]; return typeof v === 'function' ? v.bind(t) : v; } });
  window.AudioContext = function () { return prox; };
  ```

## 6. Verification frames for the critic

Reuse the export mechanism:
- About 6 fixed poses (keys 1–6 in abyssal) at target resolution.
- **Motion sequences are required:** 6–8 frames 0.1–0.25 s apart (`renderAt(t)`, fixed step), tiled into a grid, 2–3 sequences. Stills hide breathing, sparkling grain, LOD popping and camera shake.
- Machine check: render **the same camera pose** at two nearby `t` and diff pixels. Static parts (sky, cirrus) should barely change; a large difference means flicker or breathing.
- The critic is a subagent that **receives only images**. Ask it to read each grid as a film clip and list motion faults by severity (major, moderate, minor).

## 7. Ambient particles that stay in view (leaves, petals, snow, embers)

- **Respawn inside the camera's view cone, not around the camera.** Pick the new position in the frustum between a near
  and far distance (random direction inside the field of view, random depth with density ∝ depth² so the screen fill is
  even), above the top edge for falling things. Spawning in a sphere around the camera puts most particles behind or
  beside it: half the budget is never seen. Wrap particles that leave the volume back to the opposite side.
- A budget of 100–200 instanced quads then reads as a full flurry; count only what is on screen.
- **Tumbling leaves** turn about two axes at different rates and lean their face into the fall and back (a slow sine on
  the tilt), drifting sideways with the lean; a flat spin about one axis looks like a coin.
- Stateless per particle when possible: position from `fract(t·rate + seed)` in the vertex shader (no CPU update), as in
  `recipes/stateless-vortex-particles.md`. Keep a CPU pool when particles must react (wind gusts, the player).
- Rain and splashes: `stylized-post.md` §12. Falling paper or card pieces: `scenewright-materials` `families-paper.md` §5.

## 8. Rain over a lit scene: density and readability

- Rain reads through its **lit streaks**, not through its count: drops near lanterns and windows pick up warm light
  and alpha; far drops stay thin and faint. Raise alpha near lights before adding drops.
- Doubling the streak count turned rain into a white curtain over the facades, and the blind regression judge
  preferred the previous round (demo 11 round 3); about 60–75 % of that density read best.
- The facades must stay readable through the rain: lower a drop's alpha where the background behind it is bright,
  and judge the rain frame against the dry frame of the same view.
- Rain must touch the world, or it reads as a screen overlay: rings on water, splashes on the ground, wet sheen and
  puddles (`scenewright-materials` `weathering.md`); the user praised exactly these in demo 11. Stateless rings for
  many drops: `recipes/rain-rings-stateless.md`.

## 9. Seamless looping noise; one timeline for a whole effect

For loops (wallpapers, UI effects, GIF-length clips, spell VFX) every layer must return to its first frame.
- **Looping drifting noise:** `noise(p + v·t)` never comes back. Blend two copies of the same noise, each scrolled by
  `v·fract(phase)` and `v·fract(phase + 0.5)` (the second offset in space), with triangle weights
  `w0 = 1 − |2·fract(phase) − 1|`, `w1 = 1 − w0`. Each copy jumps back only while its weight is zero, so the sum loops
  exactly (the flow-map crossfade; glsl-studies uses it for a 3 s loop in `vfx_palette/lib/01_arcane_slash_arc.glsl`).
  *Why it can pulse:* at `w0 = w1` two independent noises average and contrast drops by about 30 %, twice per loop;
  divide the deviation from the mean by `sqrt(w0² + w1²)`. Keep the drift per loop below about one feature size.
- **One timeline function:** `anim(phase)` returns every envelope of the effect at once (anticipation, snap, recovery,
  ring radius, light power); geometry, glow, particles, the floor light and sound cues all read that one struct.
  *Why:* separate `sin(t)` per layer drift apart and the snap no longer lands on one frame. Each envelope is a
  smoothstep rise times a smoothstep fall and must equal its value at phase 0 by phase 1. An event that runs across
  the loop end uses its own phase `fract(phase − start)`, so it never jumps. Recipe: `recipes/vfx-timeline-loop.md`.

