# Raymarched scenes: performance and artifact control

Read this when: a ray-marched scene is slow or must keep its look while getting faster: cost model, HUD, optimisation ladder, tiers, anti-firefly, depth cues that must survive.

For any scene where a full-screen shader marches rays through a medium (sky, clouds, fog, smoke, heightmap/SDF terrain,
water). Learned on the sky-flight demo (`demos/01-sky-flight-sunset`): the first version ran at **12 fps on an
integrated-GPU laptop** even at 0.5× resolution, with fireflies in distant clouds.

Contents
1. Cost model
2. Measure first
3. Optimization ladder
4. Quality tiers that do not change the picture
5. Fireflies and distant flicker
6. Reference budget for integrated GPUs
7. Look-preserving optimization: the A/B procedure
8. Depth cues you must not sacrifice
9. Marching displaced surfaces: step scale, misses, early-out
10–13. Solid SDFs (march counters, normals and steps, volumes next to solids, measured speed patterns): `raymarch-sdf.md`

**Read §7 and §8 before optimizing anything.** One round went from 12 to 50 fps by following §3 and was rated "only fps
is better": 2D-looking clouds, polygon ground, half the contrast, flicker from tier switches.

---

## 1. Cost model

Mesh scenes cost per object and triangle. Raymarched scenes cost:

```
pixels × march steps per pixel × lookups per step (density + light) × cost per lookup (noise octaves, texture reads)
```

So the classic game techniques mean something different here:

| Technique | Mesh scene | Raymarched scene |
|---|---|---|
| Frustum culling | Essential: grid cells, draw only visible cells (`perf.md`) | **Free**: only on-screen pixels cast rays |
| Occlusion culling | Important in crowded scenes | **Nearly free**: stop when transmittance < 0.01–0.02; skip ground shading under opaque cloud. Further gains from empty-space skipping (§3) |
| Distance LOD | Swap meshes, fewer triangles | **Big win**: longer steps, fewer octaves, fewer light samples far away |
| Impostors | Billboards for far trees, houses | **Very big win** when the camera is slow or on a known path: cache the far field, update gradually |

## 2. Measure first

- **Always ship a HUD** (`?hud=1`): mean fps, p95 and worst frame, hitches > 100 ms, *internal* resolution, steps, tier.
  Without numbers "it stutters" cannot be told apart from camera motion.
- **Per-part toggles** (`?clouds=0`, `?ground=0`, `?scale=`, `?steps=`) split the cost (clouds off: 12 → 24+ fps, so
  clouds and ground each cost about half).
- Subtract what the scene already adapts: it had already dropped to 0.5×, so forcing `?scale=0.5` changed nothing and
  nearly suggested pixel count does not matter.
- **Measure on the real target machine.** Software rendering (SwiftShader) checks the image only, never fps.

## 3. Optimization ladder

Ordered by large gain and low risk first. Re-measure after each step.

**Step 1 — Bake what does not change.**
- Seen from above with a fixed sun, **ground color, fields, rivers and terrain shadows are constant**: bake them at load
  (large color map + cheap runtime noise detail) and add only the dynamic parts at runtime (cloud shadows, fog, glints).
  Recomputing Voronoi fields and shadow rays per pixel per frame breaks core principle 4, easy to miss inside a shader.
- Same for 3D cloud noise, sky optical depth and weather maps.
- **Bake only what is truly flat or needs no parallax** (color, fields, roads, static shadows). Keep terrain height so it
  can still be marched (§8). Buildings, cliffs and single trees whose façades show at oblique angles stay real geometry
  (`cities-fields.md` §5). A 15 m/texel baked ground was called "polygons laid on a flat plane".

**Step 2 — Clouds at ¼ pixels** (½ × ½), upsampled depth-aware and blended with the previous frame.
- Far and thin clouds are soft anyway; about 3–4× on the cloud cost.
- **Careful with near clouds:** their edge detail, dark bases and bright tops carry the depth. All clouds at ¼ *plus*
  fewer light samples made them look 2D.
  - Safe: ¼ pixels only for far clouds (beyond ~6–8 km) or high-transmittance clouds; near clouds at ½ or full.
  - Or: upsample, then add a full-resolution detail-noise layer at cloud edges only.
- Ground and sky stay at full resolution (cheap after step 1). Composite by cloud transmittance.

**Step 3 — Distance LOD inside the march:**
- Drop detail (erosion) noise beyond `t` ≈ 8–12 km.
- Light samples per step: 3 near, 1 far.
- Step length grows with distance but **never exceeds about 1/3 of the cloud layer thickness**.
- Far ground reads a coarse mip and skips detailed terrain shadow.

This also cures distant fireflies (§5). About 1.5–2×.

**Step 4 — Empty-space skipping.** A coarse coverage map (1–2 km cells): in an empty cell jump straight to the next cell
boundary instead of 26 m steps. Big win in clear or sparse skies.

**Step 5 — Partial temporal updates** (Schneider 2015 uses 1/16): re-march 1/4–1/16 of cloud pixels per frame in a rotating
pattern, reproject the rest. Suits slow or scripted cameras; needs neighborhood clamp and history drop on strong motion.

**Step 6 — Cache the far field:** sky, clouds beyond ~15 km and far ground in a panorama cylinder around the camera, one
strip updated per frame, blended into the fully marched near field. Ideal for airplane views and slow pans.

Steps 1–3 usually take 12 to 35–50 fps on an integrated GPU. Steps 4–6 are for 60 fps or high resolution.

## 4. Quality tiers: start low, step up, never change the picture

- **Tiers may differ only in what the eye barely sees:** render resolution, reprojection rate, the distance where ¼-pixel
  clouds start. **Not** in lighting or shape: light samples per step, phase function, coverage threshold, detail-noise
  octaves.
  - Change step count only if the integral is step-independent (per-step opacity `1-exp(-σ·dt)` with the real `dt`,
    jitter within each step), and A/B-check that lowest and highest tiers give the same cloud shape and brightness (§7).
  - Why: tiers that changed both steps (20–56) and light samples (2–4) visibly "redrew the clouds in another style".
- **Calibrate once, while nobody looks closely** (loading or the 2–3 s fade-in), then **lock**. While viewing, only
  *lower* on sustained overload (e.g. < 24 fps for 5 s) with a ~1 s crossfade; never probe upward (a probe every 20 s
  caused periodic flicker).
- **Boot at a tier safe for integrated GPUs** and raise during calibration. Starting high stutters weak machines exactly
  when first impressions form.
- **Reduce the least visible thing first:**
  1. stronger temporal reprojection;
  2. pull in the ¼-pixel cloud distance;
  3. global resolution (temporal smoothing hides it);
  4. step count, only after A/B shows no change.

  A single "scale" knob (with 64 fixed steps) runs out of room at 0.5×. Never cut light samples or shape detail (§8).
- Change tiers with hysteresis and **keep the temporal history**, reprojecting it bilinearly into the new target; a reset
  causes a visible hitch plus a burst of noise.
- Very weak machines (below 30 fps at the lowest tier): switch to parallax 2D cloud layers (`gaps.md` §3).
- Strong machines: an "Ultra" tier with more steps, 100 % resolution, detailed far clouds, high-res cloud shadows.
- **WebGPU is not prettier than WebGL2** for the same shader. Add a WebGPU path (with WebGL2 fallback) only for compute
  or GPU timestamps; the price is two shader sets to keep in sync.

## 5. Fireflies and distant flicker

Symptom: white specks flash in far clouds near the horizon on the sun side as the camera moves. Three causes, usually
together:

1. **Unnormalized or too sharp phase function.** HG without `1/(4π)` and g = 0.75 peaks about 28× toward the sun, and a
   low sun puts far clouds right in that direction. Fix:
   - normalize: `HG(μ,g) = (1-g²) / (4π (1+g²-2gμ)^1.5)`;
   - two lobes, g ≈ 0.6 and −0.2;
   - for a silver lining add a narrow, clamped lobe.
2. **Undersampling far away:** steps longer than the cloud edge thickness, so one frame hits and the next misses. Fix:
   - cap step length (step 3);
   - far away, drop detail noise and **widen the coverage transition** (`smoothstep` wider with `t`) so no structure is
     smaller than a pixel.
3. **No energy clamp:**
   - soft-clamp each sample before accumulating: `Lc = Lc / (1. + max3(Lc) / K)`, K ≈ 4–8× normal cloud brightness;
   - clamp the cloud result before it enters temporal smoothing.

In the temporal filter:
- compare and clamp to the neighborhood in **tonemapped space** (`c/(1+luma)`);
- blend with **`1/(1+luma)` weights** (Karis) so one hot pixel neither dominates nor gets rejected.

**Keep history longer far away:** clouds beyond ~4–5 km have tiny parallax, so a history weight of 0.94–0.95 (vs ~0.88
near) does not ghost. In the sky-flight demo it cut horizon flicker a bit more than the energy clamp (−63 % vs −53 %);
combine both. Cost: slight smear on sharp banks.

For bloom, the first downsample uses a **Karis average** (`scenewright-lighting` `references/tonemapping-post.md` §9).

**Verify with numbers** (works without a GPU too): render ~16 frames at a *fixed camera pose*, `t` 1/60 s apart; count
far-cloud pixels whose temporal std-dev exceeds a threshold (e.g. 0.08 on 0–1); the count must drop clearly after the fix.

## 6. Reference budget for integrated GPUs

The one real measurement so far: an integrated-GPU laptop, full-screen clouds + ground, ~960×540 internal, 64 steps,
4 lookups per step, ground recomputed per pixel: **12 fps** (~83 ms); clouds off ≈ 40 ms.

Reasonable target on that class: ≥ 30 fps at 1080p display, ~33 ms for everything. Suggested split:
- clouds ~15 ms at ¼ pixels, 32–48 steps, distance-scaled light samples;
- baked ground ~5 ms;
- temporal smoothing + post ~4 ms;
- ~9 ms headroom.

Update this section when more measurements exist.

## 7. Look-preserving optimization: the A/B procedure

When the look is already approved (even by you), **the look is the spec and speed the constraint**: compute the same image
differently, do not change the image.

1. **Capture a baseline** before editing: 4–6 fixed poses at fixed `t`, plus a motion sequence. This needs exact-time
   rendering (`?manual=1` + `window.__renderAt(t)`, or `?fixdt=`); add it if missing, without changing the look.
2. **One optimization step at a time**, then recapture the same poses and compare:
   - **Numbers:** mean luminance and **contrast** (luminance std-dev). A shift beyond ~10–15 % means the look changed
     (contrast 0.17–0.19 → 0.10–0.11 was instantly called "cartoonish, no depth").
   - **Eyes:** baseline and new side by side for an image-only critic: "Has the right image lost depth, contrast, detail
     or relief compared with the left?"
   - Fix a step that changes the look, or drop it.
   - Solid SDF shaders: also pixel parity and the march counters (`raymarch-sdf.md` §10).
3. **Measure speed on the target machine** (HUD, §2) after a few steps, never on a CPU renderer.
4. Shorten the critic loop if needed but **never skip it**: at least one final side-by-side. The regressed round skipped
   it for time and nobody caught the regression.
5. Report a before/after table to the user: fps, contrast, and the side-by-side images.

## 8. Depth cues you must not sacrifice

These are what the eye uses to read volume and distance. Without them the scene looks flat and cartoonish at any fps.

**Clouds:**
- **Self-shadowing:** march toward the sun (enough samples on near clouds; sparse cone samples are fine): dark bases,
  bright sun-facing tops. The most important cue.
- Ambient light fading deeper into the cloud and toward its base.
- **Aerial perspective:** far clouds fade to the horizon color with lower contrast.
- Silver lining against the light, energy-clamped (§5).
- Near clouds keep edge detail at enough resolution (§3, step 2).

**Ground seen from altitude:**
- **Real height, not just color:** bake a heightmap with the color and march 4–8 steps on it (or parallax occlusion) so
  hills occlude and show parallax. A flat image with painted shadows reads as a decal.
- Long terrain shadows from a low sun, plus AO in valleys.
- **Sunset exposure:** ground *much darker than the sky*. A dark, hard-to-read ground was praised as "real, with relief";
  a bright, clear one was "like a drawing".
- **Small, irregular, low-contrast fields following terrain** (warped grid, borders along contours and rivers); large
  regular Voronoi polygons show instantly from 3–4 km.
- Distance and height fog, reflective water (`gaps.md` §4).
- **Things rising off the ground are real volume** when their façade exceeds ~2 px on screen (typical at oblique angles):
  instanced meshes composited through depth (`cities-fields.md` §5). A painted city was "squares drawn on the terrain".

**Whole frame:**
- Keep the contrast range (bright sky near the sun, dark shadowed ground); do not lift blacks or crush highlights.
- Clear near / mid / far layering: big dense near clouds, small faint far ones, hazy horizon.

## 9. Marching displaced surfaces: step scale, misses, early-out
10–13. Solid SDFs (march counters, normals and steps, volumes next to solids, measured speed patterns): `raymarch-sdf.md`

For solid SDF objects (a liquid blob, a displaced sphere, a logo in metal) rather than volumes; full rules in
`raymarch-sdf.md` §11.
- **Displacement breaks the distance bound.** `d = sdSphere(p) + noise(p)·a` is no longer a true distance: the gradient
  can exceed 1 and sphere tracing overshoots into the surface (holes, shimmering bands). Scale each step by ~0.6–0.8
  (`t += d·0.7`), or divide by the bound on the displacement's slope (`d / (1 + a·freq)`).
- **Running out of steps is not a hit.** Accept a hit only when `d < ε·t`; a ray that used all its steps near a grazing
  silhouette must be treated as a miss (or shaded with the background blended by how close it came). Counting
  "out of steps while still inside the far distance" as a hit gives a speckled rim.
- **Early-out before the expensive part.** A shader that computes the whole effect (domain warps, dozens of sparks) for
  every pixel and multiplies by a coverage mask at the end pays for the empty area too. Test a cheap bound first (the
  2D SDF of the control, a bounding sphere) and return the background where it is outside.
- **Analytic environment instead of a cubemap** for a small chrome or liquid object: a sum of lobes `pow(max(dot(r, l),
  0), n)` plus a soft horizontal band reads as studio lighting, costs a few ALU ops and needs no texture. For a real
  scene use PMREM (`scenewright-lighting` `indirect.md`).
- Cost: a displaced, 3-octave surface at 60–70 steps is high on an integrated GPU at full screen; keep it to a small
  screen area or a half-resolution target, and cap DPR at 1.5 or below.

