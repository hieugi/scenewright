# Scroll segment player: a film that is also a scroll page

Read this when: a promo, an intro or a story film also has to work as a scroll page (scrollytelling, "scroll to
play"), or a scroll-driven film stalls half-way, loses its timing or its sound, or leaves cards floating between shots.
Owner: scenewright-procedural. Template: `templates/scroll-segments.js` (tested in `tests/scroll-segments.test.mjs`).
Related: `scenewright-director` `references/formats.md` §6a (films), `recipes/scene-transition.md` (cuts).

## When to use
One film (one clock `t`, shots, transitions, captions, sound) shown on a page the reader scrolls. Not for a page whose
sections only fade in as they arrive (CSS scroll-driven animations do that), and not for a free scrub tool.

## Principle and why
- **Rest points, one segment per gesture.** The storyboard marks calm, complete frames at the end of each story beat.
  One wheel burst, swipe or key press plays the film at real speed (1x) to the next rest point. *Why:* scrubbing by
  scroll position stops the film wherever the reader's finger stops, half-way through a fold or a flight; every reader
  scrolls at another speed, so timing and sound events (paced for 1x) are lost.
- **The scroll position is driven from `t`**, every frame, so the scroll bar moves by itself, shows where in the film
  the reader is, and never rests between two rest points.
- **A gesture during playback extends or reverses**: the same direction moves the target to the following rest point
  with no stop; the opposite direction brakes and plays back to the rest point it came from.
- **The scroll bar still works**: a scroll the page did not cause (dragging the bar, autoscroll, find in page) scrubs
  `t`; about 150 ms after it ends, with no pointer held, the film plays to the nearest rest point.
- **Home and End cross-fade** between the two rest frames; with **reduced motion** every gesture cross-fades to the
  next rest point and the story between is not played.
- **Wheel bursts are grouped by the event's `timeStamp`**, not the handler's clock: one trackpad flick sends 20–80
  events with an inertia tail, and a busy frame would otherwise split it into two gestures.

## Minimal code
```js
import { mountScrollSegments } from './scroll-segments.js';
const sp = mountScrollSegments({
  rests: FILM.rests,                                      // [0, 6.9, 11.6, ...] or [{ t }, ...]
  layout: () => ({ top: track.offsetTop, viewportH: innerHeight }),
  onTravel: (px) => { track.style.height = `${innerHeight + px}px`; }, // a sticky stage inside a tall track
  reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  onFrame: ({ t, mode, fade }) => mode === 'fade'
    ? film.drawFade(fade.from, fade.to, easeInOut(fade.k))   // two rest frames, captions fade out then in
    : film.draw(t),                                         // the same frame as the film at t
});
addEventListener('resize', () => sp.measure());
```
The stage is `position: sticky; top: 0; height: 100dvh` inside the track; below the track the page scrolls natively.
With an ambient layer of its own, pass `loop: false` and call `sp.tick(dt)` from the page's loop.

## Knobs
- Rest points: one per story beat, each a complete, captioned frame; 3–8 s apart reads as chapters.
- `ramp` 0.2 s of ease at each end; `gap` 180 ms ends a wheel burst; `settleMs` 150 ms after a bar drag.
- `pace` 0.3 viewport heights per film second: only the thumb size and the drag gearing follow it.
- `fade` 0.6 s for reduced motion, `homeEndFade` 0.7 s.

## Cost
Logic only: a few microseconds per frame. Rendering is the film's own; at rest the page may stop its loop.

## Pitfalls
- **Sound**: the simplest page scrolls silently and offers "Play the film", which plays the whole film with sound on
  the audio clock. If segments play sound, schedule each run's events from its start at 1x and cancel them on a
  reverse or a drag (`scenewright-audio`); never fire them from scroll positions.
- **Captions over the stage**: free scrolling showed section cards floating between shots; put captions on the film's
  clock (`formats.md` §6a), not on scroll position.
- **Your own scroll events**: `scrollTo` fires `scroll` a frame later; the template recognises its own positions, a
  hand-written page often takes them for a drag and stops the film.
- **Touch**: the first `touchmove` decides (call `preventDefault` there, the listener `passive: false`), or the browser
  has already started its own scroll.

## How to verify
1. Drive the real handlers in the page with synthetic events on a simulated clock: a 20-event flick is one gesture and
   lands exactly on the next rest; median speed 1x (±10 %); scroll position = map(t) within 2 px on every frame.
2. Mid-play: the same direction reaches the rest after next without `t` stopping; the opposite plays back.
3. One second after any input, `t` is at a rest point or playing toward one, except while the bar is held.
4. A real-input probe (Playwright `mouse.wheel`, `touchscreen`, keyboard) at 1920x1080 and on a 390 px phone; the frame
   at a rest point on the scroll page equals the film's frame at that `t` (ambient layer off).
