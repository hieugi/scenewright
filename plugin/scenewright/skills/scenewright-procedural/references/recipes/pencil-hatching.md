# Pencil hatching on paper: strokes at constant screen width, held in paper space

Read this when: a 3D scene or game should look drawn in coloured pencil (or ballpoint) on cream paper: visible strokes
at one slant, paper showing through, shade as a second deeper pencil, night as indigo, with a camera that moves.
Owner: scenewright-procedural. Related: `ink-edges-one-sided.md` (the pen on contours), `pencil-icons-canvas.md` (the same hand
on UI art), `scenewright-director` `styles.md` §2. Source: a pencil action-RPG case study.

## When to use
Full-screen passes that know, per pixel, the base pencil (colour, cover 0–1) and a shade amount. Not for paper grain
alone (that is a texture), nor for watercolour bleed.

## Principle and why
- **Detail levels by log2 of the pixel footprint:** `l = log2(worldPerPixel · strokePx · depth / pitch0)`; pitch =
  `pitch0 · 2^floor(l)`. As `fract(l)` goes 0.2 → 0.95 every **odd** stroke fades and thins, so at the next level the
  survivors are exactly the new grid. *Why:* strokes keep one on-screen width near and far, with no pop between levels.
- **Each stroke is a pull of the pencil:** a hash per stroke id (in level-0 units, so a surviving stroke keeps its
  character), pressure from slow noise along it, a low-frequency wander of the coordinates, and a paper-tooth noise
  that the pressure must beat. *Why:* uniform stripes read as a screen-door pattern, not a hand.
- **Strokes live in paper space on a held camera basis:** project the world point on the right/up axes of a *held*
  view, not the live camera. When the view turns past ~0.3 rad, cross-fade (0.2 s) to a basis led *ahead* along the
  turn; once the camera has been still 0.3 s and is off by > 0.012 rad, re-settle to the exact view (0.45 s). *Why:*
  screen-space strokes slide over the world like a dirty window; world-locked strokes on the live basis swim.
- **Snap the paper anchor** (the origin subtracted from world positions) to a coarse grid, e.g. 64 world units around
  the player. *Why:* float32 noise on coordinates in the thousands breaks into blocks; small numbers stay crisp.
- **Shade is a deeper pencil of the same hue** laid at a slant ~6° off the base: square the colour toward itself; warm
  hues lean toward brick; greys get one blue-grey shade pencil. Multiply it onto the page. *Why:* black or grey shade
  turns a pencil drawing into a darkened photo.
- **Nothing is lighter than the paper:** no bloom, no tone mapping; light is *less pencil*. A lamp is a pool of bare
  paper, a glowing thing lays almost nothing. **Night** swaps pencils toward indigo instead of darkening.
- **Boil:** re-seed the hatching of moving figures ~6 times a second (`floor(t·6)`), with a "steady pencil lines"
  setting that freezes it. The world stays held. *Why:* boil sells "drawn", but flicker hurts some players.

## Minimal code
```glsl
const float PITCH0 = 1.0 / 64.0;                     // uPencil.x = 2·tan(fovY/2)/heightPx, .y = 4.6·dpr
vec2 pencilLod(float depth){ float l = max(log2(max(uPencil.x*uPencil.y*depth,1e-5)/PITCH0),0.); return vec2(floor(l),fract(l)); }
float pencilLay(vec2 uv, vec2 lod, float cover, float ang, float seed){
  if (cover < 0.015) return 0.0;
  float pitch = PITCH0 * exp2(lod.x), w = lod.y, wide = mix(1.0, 2.0, w);
  float tooth = 0.6*mix(vnoise(uv/(pitch*0.45)+seed), vnoise(uv/(pitch*0.9)+seed), w) + 0.4*vnoise(uv/(pitch*0.19)+7.7);
  vec2 wob = (vec2(vnoise(uv*1.3+seed), vnoise(uv*1.3+seed+31.7)) - 0.5) * 0.022, dir = vec2(cos(ang), sin(ang));
  float along = dot(uv+wob, dir)/pitch, across = (dot(uv+wob, vec2(-dir.y,dir.x)) + seed*0.37)/pitch;
  float i = floor(across + 0.5), fy = across - i, id = i * exp2(lod.x), rh = hash11(id*0.317 + seed*11.0);
  float halfW = 0.5 * mix(0.6, 1.5, cover) * wide * (1.0 - 0.45*mod(i,2.0)*w);          // odd strokes thin...
  float shape = 1.0 - smoothstep(halfW - 0.3*wide, halfW, abs(fy - (rh-0.5)*0.3*wide));
  float keep = 1.0 - mod(i,2.0)*smoothstep(0.2, 0.95, w);                                 // ...and fade out
  float press = mix(0.82,1.06,hash11(id*0.731+seed*57.)) * mix(0.66,1.12,vnoise(vec2(along*0.06, id*0.37+seed))) * keep;
  return max(shape, 0.3*step(0.6, cover)) * smoothstep(tooth-0.34, tooth+0.22, mix(0.45,1.0,cover)*press*0.88);
}
vec3 shadowPencil(vec3 c){ float mx = max(c.r,max(c.g,c.b)), sat = (mx-min(c.r,min(c.g,c.b)))/max(mx,1e-3);
  vec3 deep = mix(c, c*c*1.15, 0.62); float warm = saturate((c.r-c.b)*2.4 - max(c.g-c.r,0.)*6.);
  deep = mix(deep, BRICK*(0.62+0.45*mx), warm*0.5);
  return mix(vec3(0.50,0.55,0.69), deep, mix(smoothstep(0.12,0.34,sat), smoothstep(0.3,0.55,sat), warm)); }
vec3 nightPencil(vec3 c){ return mix(INDIGO*1.15, c*vec3(0.62,0.72,0.95), 0.42); }
vec3 layOn(vec3 page, vec3 pig, float d){ return mix(page, pig*(page/PAPER), d); }  // keeps the paper's tooth
vec3 shadeOn(vec3 page, vec3 pig, float d){ return page * mix(vec3(1.0), pig, d); }
// uv = vec2(dot(P - anchor, heldRight), dot(P - anchor, heldUp)); during a cross-fade draw both bases and mix.
// col = layOn(paper, pig, pencilLay(uv,lod,cover,SLANT,0.)); col = shadeOn(col, shadowPencil(pig), pencilLay(uv,lod,shade,SLANT-0.105,5.));
```

## Knobs
Stroke pitch ~4.6 px × DPR; slant ~62° (one slant for the whole page); paper ≈ (0.91, 0.886, 0.831) with ±3.5 %
grain; shade cover 0.56–0.82 (more on saturated hues); basis turn threshold 0.2–0.4 rad; boil 4–8 Hz.

## Cost
Medium: two or three `pencilLay` calls per pixel (base, shade, and both bases only during a 0.2 s cross-fade), each
four value-noise taps. Run world passes at the adaptive internal resolution; strokes come back at display resolution.

## Pitfalls
- Pitch from render resolution instead of display resolution: strokes breathe when dynamic resolution steps.
- Pixel-space hatching (gl_FragCoord) under a moving camera: the page slides over the world.
- Cross-fading to the *current* view on a turn lags behind the camera; lead it ahead by `min(0.6·threshold, speed·0.3)`.
- Additive glows, bloom or white highlights break the medium: a lamp must remove pencil, never add light.
- Sky has no depth: lay it on spherical coordinates (`atan(rd.x, rd.z), asin(rd.y)`) at a fixed sheet depth.
- Boil on the world as well as the figures makes the whole screen shimmer; boil only what moves.

## How to verify
Dolly the camera from 2 m to 60 m: measured stroke spacing in screenshots stays within ±20 % of 4.6 px. Orbit 45°:
strokes do not slide during the turn and the switch is a soft fade, not a jump (`flicker.mjs` on the turn). Count
pixels brighter than the paper in a lit night frame: zero. Toggle "steady lines": frames of a still figure are equal.
