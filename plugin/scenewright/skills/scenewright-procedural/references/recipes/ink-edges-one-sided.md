# Ink edges from a G-buffer: one-sided silhouettes, creases, folds, ghost and raymarched outlines

Read this when: a drawn look (pen and pencil, comic, cel, ink wash) needs pen lines on silhouettes and creases from a
post pass, lines double or crawl, a hero behind scenery must stay visible, or raymarched figures need a contour.
Owner: scenewright-procedural. Related: `pencil-hatching.md`, `lighting-post.md` (cut edge, inverted hull), `scenewright-director`
`styles.md` §2. Source: a pencil action-RPG case study.

## When to use
A deferred or raymarched scene that can write per pixel: normal, view depth and an object-family id. Not for a few
hero meshes up close (an inverted hull is cheaper and steadier there).

## Principle and why
- **G-buffer of four channels:** octahedral normal (xy), view depth (z), family id (w; ground ids all collapse to one
  family). *Why:* one RGBA16F target carries everything the edge pass needs.
- **Silhouette on one side only:** for each of the 4 neighbours, a line is drawn when the families differ **and** the
  neighbour is in front (depth < 98.5 % of ours), or the two are level (within 1.5 %) and the neighbour's id is higher.
  *Why:* a symmetric test draws the edge on both pixels, a 2 px line that doubles and crawls; one side gives one line.
- **Crease from depth vs the neighbour mean:** a line where our depth exceeds the mean of the four by 2–6 % of depth
  (inside corners, the far side of steps), relative to depth so it holds near and far.
- **Fold from normals:** `1 − dot(n0, ni)` over 0.35–0.8, on props only. *Why:* terrain folds everywhere and goes black.
- **Distance fade:** lines thin to ~45 % past 30–100 m and vanish before the view edge; none where both sides are sky.
- **Hand it back sketchy:** the final pass reads the edge buffer through a slow 2–3 px wobble, with a second retrace
  offset ~2 px on ~25 % of the length at 40 % and pen pressure 0.55–0.95 from noise.

## Minimal code
```glsl
float family(float id){ return id < 0.08 ? step(0.0, id) * 0.02 : id; }   // all ground = one family
vec4 gc = texture(uGbuf, vUv); vec4 n[4]; /* n[0..3] = left, right, down, up taps */
float fc = family(gc.w), mean = 0., sil = 0., fold = 0., far = 0.; vec3 n0 = octDecode(gc.xy);
for (int i = 0; i < 4; i++) {
  mean += n[i].z * 0.25; far = max(far, n[i].z); float fn = family(n[i].w);
  bool differ = abs(fn - fc) > 0.004, front = n[i].z < gc.z * 0.985, level = abs(n[i].z - gc.z) <= gc.z * 0.015;
  if (differ && (front || (level && fn > fc))) sil = 1.0;
  fold = max(fold, 1.0 - dot(n0, octDecode(n[i].xy)));
}
float crease = smoothstep(0.02, 0.06, abs(mean - gc.z) * 4.0 / max(gc.z, 1.0)) * step(mean, gc.z);
float line = max(max(crease, sil), smoothstep(0.35, 0.8, fold) * step(0.08, gc.w) * 0.85);
if (gc.z > SKY && far > SKY) line = 0.0;
float t = min(gc.z, far), fade = 1.0 - 0.55 * smoothstep(30.0, 100.0, t);
oEdge = vec4(line, fract(gc.w * 37.0), fade, 1.0);       // g = per-object seed for pen pressure
```

## Ghost outline for a hidden hero
The figure pass writes its own depth and a "hero" flag. In the final pass take the scene depth as the **max** of the
centre and 4 neighbour taps; the hero is hidden where `figDepth > sd + 0.05 + 0.006·sd`, and there only its outline is
inked, in a soft pen at ~80 %. *Why:* the max closes one-pixel gaps at leaf and fence edges, so the ghost does not
flicker on and off along thin occluders.

## Raymarched figures: outline from the miss distance
Keep the smallest distance `minD` along the ray (and where it occurred). On a miss, `contour = smoothstep(w, 0.5w,
minD)` with `w = outlinePx · pixelWorld · t`: a contour of constant screen width hugging the silhouette for free.
**Inner contours:** if the ray grazed a part (`minD < 0.6w`) and the distance then grew again by > 0.5w before it hit,
ink the hit pixel (an arm in front of the body). **Retrace:** a second faint ring at 1.65–1.85 w on ~25 % of the length
(noise gate) at ~30 %. Widen the bounding sphere by ~10 % so the contour is not clipped.

## Knobs
Depth tolerances 1–2 %; crease band 0.02–0.06; fold band 0.35–0.8; fade start 30 m; wobble 2–3 px × DPR; retrace
share 20–30 %; outline 1.5–2.5 px for figures, thinner sepia for scenery.

## Cost
Low: 5 taps in the edge pass at internal resolution, 4–6 taps in the final pass; the figure contour costs nothing extra.

## Pitfalls
- Ids per object instead of per family: every rock in a pile gets a line and the ground outlines its own tiles.
- Absolute depth thresholds: lines vanish far away and swamp the foreground; scale every tolerance by depth.
- Reading the edge buffer without the wobble: perfect lines read as CAD, not a pen.
- The ghost test against a single depth tap blinks along thin occluders.
- Raymarch step scale > 0.95 skips the near-miss minimum and the contour breaks into dashes.

## How to verify
Zoom a crop of two touching objects at 4×: each edge is one line, 1–2 px, never two parallel lines. Walk the hero
behind a fence: the ghost is steady (`flicker.mjs` over the crossing). Orbit: lines stay on the edges, no crawling.
