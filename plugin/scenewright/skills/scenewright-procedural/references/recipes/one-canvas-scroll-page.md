# One canvas for a scroll page: hero grows into a film, shrinks into a section

Read this when: a product-showcase page scrolls a hero frame up to full screen, plays a story, then shrinks it back
into a later section ("Apple launch page" style), or a page with several WebGL frames runs out of contexts or jumps.
Owner: scenewright-procedural. Related: `recipes/scroll-segment-player.md` (the film part), `scenewright-director`
`conventions.md` §10 (the embed contract), `scenewright-gameplay` `loop-input.md` §8 (a game in the hero).

## When to use
One story told across a page: a hero (maybe playable), a full-screen film, a section it settles into. Not for a page
of independent embeds that never morph (give each its own small canvas, paused off screen).

## Principle and why
- **One WebGL context, one canvas over a sticky stage** (`position: sticky; top: 0; height: 100svh` inside a tall
  track). Each frame draws one *view*: a scene, a camera and a rectangle. *Why:* browsers cap contexts; a context per
  section loses GPU memory, and handing a scene between canvases pops.
- **The DOM decides where**: the hero frame, the full stage and the section frame are empty placeholder elements
  laid out by CSS. Read their rects once per layout (resize, fonts loaded), never per frame; the view rect is a pure
  function of the scroll position between them (FLIP). *Why:* the layout stays responsive and readable without WebGL.
- **Phases on the scroll position, in stage heights**: hero (rest) → grow (scrubbed by scroll) → arrive (rest, the
  film's frame 0) → film (one segment per gesture) → shrink and assemble (scrubbed) → hold → native scroll. Scrubbed
  phases are pure functions of position, so scrolling back restores every state.
- **The handover frames are equal**: the grow ends exactly on the film's first frame and the shrink starts on its last
  (same camera, light and toys); check by image difference, not by eye.
- **The subject must not shrink on screen while the frame grows**: move the camera in as the rect widens, so the
  subject's projected width rises or holds. *Why:* a subject that shrank from 480 to 320 px read as a pull-back, the
  opposite of "entering".
- **Section text enters only where the frame no longer is**: start a heading or card after the shrinking rect has left
  its box. *Why:* a heading fading in under a still-large frame read as two layers colliding.
- **Lay the section out per aspect** (row on wide, column on tall, one stacked column on phones) from the frame's final
  rect; cards align to the frame's top edge.

## Minimal code
```js
const lerpRect = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k,
  w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });
function viewAt(s, L) {                       // s: scroll position in stage heights; L: placeholder rects
  if (s < GROW.end) { const k = ease(clamp01(s / GROW.end));
    return { scene: hero, rect: lerpRect(L.hero, L.full, k), cam: lerpPose(heroCam, film.cam(0), k) }; }
  if (s < SHRINK.start) return { scene: film, rect: L.full, t: player.t };
  const k = ease(clamp01((s - SHRINK.start) / SHRINK.len));
  return { scene: film, t: T_END, rect: lerpRect(L.full, L.soon, k) };
}
function draw(v) {                            // whole device pixels, the same rounding everywhere
  const r = snap(v.rect, devicePixelRatio);
  renderer.setScissorTest(true); renderer.setViewport(r.x, H - r.y - r.h, r.w, r.h);
  renderer.setScissor(r.x, H - r.y - r.h, r.w, r.h); renderer.render(v.scene, v.cam);
}
```

## Knobs
- Grow 1 stage height, shrink ~1.4, rests 0.2–0.3; ease the rect only over the middle (0.1–0.85) of a phase.
- Corner radius and frame edge interpolate with the rect; one border style from hero to section.

## Cost
One context, one scene drawn per frame; the scissored area is the only fill cost. Stop the loop when the stage is
covered or scrolled away, and when nothing moves.

## Pitfalls
- Reading `getBoundingClientRect` every frame forces layout; read on resize and on font load.
- Fractional rects drift: snap the drawn rect to device pixels with one rounding rule (a 1366×768 layout was off by
  0.6 px against its placeholder).
- Text drawn in the canvas: keep words in DOM, on the same `t` as the canvas (`scenewright-director` `verify-live.md`).
- Reduced motion: each phase shows its start or end layout, swapped by one short cross-fade at its middle.
- No WebGL: the placeholders hold still images and the text; the page reads top to bottom.

## How to verify
1. One context for the whole page; the view rect equals its placeholder at every rest, within 0.5 device px.
2. Dense frames across each morph (`frames.mjs --dense`, `motion.mjs jumps`): no jumps; the subject's projected width
   never falls during the grow.
3. Handover: grow end vs film frame 0, film last frame vs shrink start: identical images.
4. Section at the phone and the widest target size: no overlap, no clipped text, cards aligned; then the user scrolls
   the page on the real devices.
