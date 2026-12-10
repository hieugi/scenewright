# Loop and input: fixed steps, pause, input map, timing windows, click-to-walk

Read this when: starting any playable page, wiring controls, or when jumps feel "eaten", attacks drop, the game runs
differently at 30 and 144 fps, keys stick after a menu, touch scrolls the page, or a game sits inside a page that
must still scroll.

Contents: 1 Frame loop · 2 Flow modes and pause · 3 Input map · 4 Timing windows · 5 Click / tap to walk · 6 Touch,
zoom and the page · 7 Checks · 8 A game inside a scrolling page: pick, drag, snap

## 1. Frame loop: fixed simulation steps, interpolated rendering

- `requestAnimationFrame` first, then `dt = clampDt(now - last)` (`templates/game-core.js`): negative or NaN → 0,
  long gaps → 0.05 s. *Why:* a negative first dt (clock reset after a tab switch) ran every spring backwards; a 2 s
  stall teleported the player through a wall.
- Simulate in **fixed steps** (`fixedStepper(1/120)`, at most ~8 steps per frame, drop the backlog) and render with the
  returned `alpha` between the last two states. Springs, cloth and controllers then behave the same at 30 and 144 fps.
  Render-only effects (camera shake, particles) may use the variable dt.
- One **game clock** (`state.time`) advanced by `dt × timeScale`; slow-mo and hit-stop change `timeScale`
  (`scenewright-animation` `references/game-feel.md`). Everything gameplay reads this clock; real time is only for UI and the
  hold-threshold of buttons.
- Each subsystem in its own `try/catch` (`scenewright-director` `references/conventions.md` §4).

## 2. Flow modes and pause

A small flow state (`play`, `menu`, `map`, `photo`, `cutscene`, `travel`) owned by one module:
- Non-play modes set the simulation dt to **0** (the world freezes, the render loop keeps running) and gate input to
  the mode that owns it.
- **Never swallow `keyup`** while a menu is open: track key state globally and only gate the *actions*. *Why:* a key
  released inside a menu stayed "down" and the hero walked off on resume.
- `blur` and `visibilitychange` (hidden) clear all held keys and the active pointer.
- Losing pointer lock (Esc) opens the pause menu; re-lock only on a user gesture.
- First user gesture: resume the AudioContext, emit `input:first` once.

## 3. Input map

Actions, not keys: `move` (vector), `look` (vector), `jump`, `attack`, `alt`, `dodge`, `interact`, `run` (toggle),
`map`, `pause`. One table maps devices to actions, so remapping and on-screen buttons share one path.

| Device | Notes |
|---|---|
| Keyboard | `e.code` (layout-independent), ignore with Ctrl/Meta/Alt; WASD + arrows; movement relative to the camera yaw for third person, world-aligned for top-down |
| Mouse | pointer lock for free look; raw movement × sensitivity; left/right buttons as actions |
| Touch | virtual stick on the left half (appears where the thumb lands), action buttons on the right; or tap-to-walk (§5); one active pointer per control |
| Gamepad | poll `navigator.getGamepads()` each frame; dead zone 0.15–0.2 radial, rescale the rest to 0–1; standard mapping (A jump, X attack, B dodge, RT run) |

On-screen buttons for every way of moving the demo supports (`scenewright-animation` `references/runtime.md` §5): a reviewer
on a laptop without a gamepad must reach every state.

## 4. Timing windows (the feel lives here)

Numbers for the snappy action style (the default for this suite); a calm style drops buffers to the minimum and
never cancels.

| Window | Value | What it fixes |
|---|---|---|
| Coyote time | 0.10–0.12 s after leaving a ledge | "I pressed jump and fell" |
| Jump buffer | 0.10–0.15 s before landing | a press just before touch-down starts the jump on landing |
| Minimum crouch before take-off | 0.06 s fast, 0.1 s slow | the jump never pops up in one frame |
| Variable jump | hold up to ~0.5 s raises launch speed (≈ ×1.7) or cut upward speed on release | short hop vs full jump |
| Action buffer | ~0.45 s, measured in **game time** | a combo press during a hit stays queued; slow-mo stretches the window with the world |
| Hold threshold | ~0.22 s **real time** | holding turns a tap action into its heavy version (the tap's first frames are cancelled) |
| Cancel windows | last 30–40 % of an attack's recovery | a buffered next move or dodge cuts recovery short |

`createJumpTimers` and `createActionBuffer` (`templates/game-core.js`) implement the first five; tests in
`tests/gameplay-core.test.mjs`.
*Why:* a browser city game case study measured its controls this way; without buffers, inputs during hit-stop were
dropped and players read it as lag.

Movement numbers (acceleration, turn rates, skid, landing tiers) belong to the motion style:
`scenewright-animation` `references/game-feel.md`.

## 5. Click / tap to walk

For calm explorers and touch-first pages (adapted from papertrails `src/player/controls.js`, MIT):
- Raycast the pointer onto the ground plane; drag re-aims while held. Keys always win and clear the target.
- Steer straight; if the straight segment is blocked, try steering offsets (≈ 0.6, 1.2, 1.75 rad either side) before
  planning. Plan a **grid A\*** route only when that fails (`gridAStar`, cell ≈ 1/4 of the hero's body width; a window of
  ~80 cells across, centred between start and goal; 8 neighbours, no corner cutting), then
  `stringPull` it to a few straight legs. An unreachable target walks to the nearest reachable cell if that gains at
  least ~3 cells, else gives up.
- Drop the target after ~0.6 s stuck or ~1 s without progress; arrive with an ease-in.
- Feedback: a small mark on the ground that fades in ~0.9 s (in-world, not UI).
- Touch: one active pointer (`setPointerCapture`, ignore a second finger), `touch-action: none`, no context menu,
  text selection, callout or drag ghost on the canvas.

## 6. Touch, zoom and the page

For games that must work on phones (from an isometric tower-defense case study, tested in phone emulation):
- **The game owns zoom.** Turn the browser's own pinch and double-tap zoom off (`<meta name="viewport"
  content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">` plus
  `touch-action: none` on the canvas). If `visualViewport.scale` still drifts from 1, reset the meta tag. *Why:* a page
  zoomed by the browser can get stuck zoomed in with no game control to undo it.
- **Every way in has a way out:** pinch, wheel toward the pointer, `+`/`-` keys and buttons, double-tap to zoom in and
  again to zoom back; a "Follow" button hands the camera back to the auto camera.
- One tap selects, a second tap on the same thing confirms (build, sell); finger-sized buttons; respect safe-area
  insets (`env(safe-area-inset-*)`).
- **Page life:** request a Screen Wake Lock while playing (re-request on `visibilitychange` visible); suspend audio
  when hidden; on `webglcontextlost` call `preventDefault()` and reload on `webglcontextrestored`; clear active
  touches on `blur`.
- **Edges, not levels, for one-shot actions:** advance dialogue, confirm and skip on the press edge (down this frame,
  up last frame), never while a key is held, or one press skips several pages.

## 7. Checks

- `?manual=1` / `__renderAt` stay deterministic: input comes from a scripted source in tests (`references/systems.md` §5).
- `__check().gameplay.input`: dropped presses (buffer expired unused), stuck-key resets, active pointer count.
- Frame-rate independence: run the same scripted input at 30 and 120 Hz step rates; positions after 5 s differ by less
  than 1 % of the distance travelled.

## 8. A game inside a scrolling page: pick, drag, snap

§5–6 are for a game that owns the screen. A small game in a section of a page (a hero you can play, a toy in an
article) must leave scrolling to the page everywhere except on the things you play with (from a scroll-page build with
a word game in its hero).
- **Only playable things take the touch.** Put a DOM hit proxy over each playable object (positioned from its projected
  bounds every frame) with `touch-action: none`; the canvas keeps `pointer-events: none` or `touch-action: pan-y`. A
  touch that starts on a proxy plays; any other touch scrolls. *Why:* `touch-action: none` on the whole canvas made the
  page impossible to scroll past the game on a phone; with proxies a swipe on the frame scrolled 285 px and a drag on a
  letter scrolled 0 px.
- **Once picked, the pointer is captured** (`setPointerCapture`) and a wheel or swipe while holding does not scroll;
  release gives scrolling back. Cancel the pick on `pointercancel`, `blur` and when the section scrolls away.
- **Drag on a plane, snap within reach:** ray from the pointer to a plane through the object; inside a reach radius
  (about 1.5× the target's size on screen) the object eases onto the target (≈ 0.1–0.2 s, no overshoot). A wrong drop
  drifts back home by distance (≈ 0.75–1.1 s, smooth, no bounce, no penalty). *Why:* a hard snap reads as a glitch, a
  springy return as a scolding.
- **Three ways to play the same move:** drag; tap the object then tap the target; keyboard (Tab to the object, Enter to
  pick, Tab to the target, Enter to place, Escape to put back) with a live region announcing each step.
- **Hit areas must not overlap**: measure the projected proxies at the smallest size; where an object's area overlaps
  a target's, a tap meant for the target picks the object.
- **Marks drawn in DOM over the canvas** (outlines, glows, rings) sit on top of every 3D thing: hide or dim a mark while
  a nearer object's projection crosses it, or draw it in the scene.
- **The game leaves before the page moves on:** suspend input and fade or move the game's pieces out before a scroll
  transition starts (as a pure function of the scroll position, so scrolling back brings them back as they were).
- **Checks:** a swipe that starts on the background scrolls the page; a drag that starts on a piece scrolls 0 px; a
  picked piece follows the pointer to within a few px; tap-to-place and the keyboard path complete the game. Real
  input (Playwright mouse and touch), not synthetic events; input-to-frame latency only on a real device.

