# Feedback: pickups, activation, map, rewards, targeting helpers

Read this when: the player collects, activates, discovers or chains something and it should feel good; or the game
needs a grapple, lock-on or auto-aim that picks the "right" point.

Contents: 1 Collectibles · 2 Activation curve · 3 Momentum rewards · 4 Explored-area map · 5 Anchor / grapple /
lock-on · 6 Sound hooks

## 1. Collectibles

From papertrails `src/game/scraps.js` (MIT), numbers as starting points:
- Pickup radius ~0.55 H (H = hero height) (generous; a near miss is frustrating). On pickup the item **flies to above the hero's head** in
  ~0.7 s on an arc (hop ~0.9 H, ~2.5 turns), shrinks and is gone; emit `game:collect`.
- Every Nth of a kind (10th) gets a flourish: a ring of ~8 copies bursting out (~1.1 H radius, ~1 s).
- Idle items glint every few seconds (a light band crossing the item, ~3.4 s period, offset per item) so they read at a
  distance without UI.
- No HUD counters popping up in calm pieces; counts live on a map or pause page.

## 2. Activation curve (lamps, switches, shrines)

Activate by walking within ~1.6 H; stays on for good (saved). Brightness over ~0.6 s:
`b(u) = smoothstep(u) + 0.35 · sin(πu) · u` (an overshoot), then a decaying flicker
`1 + 0.16 · e^(−3.5 a) · sin(26 a)` for the first second, plus a few sparks. Store the level per instance (one attribute)
so a thousand lamps cost no extra draw calls. The same curve works for doors opening, crystals charging, UI badges.

## 3. Momentum rewards (action games)

- **Chains:** an action started within ~1.5 s of the previous one adds a chain step (cap ~6); each step raises the
  speed cap a little and adds a small boost on release. Breaking the chain resets quietly.
- **Earned boosts:** completing most of a move (e.g. past half of a swing arc) adds a forward/up boost plus a camera FOV
  kick (`scenewright-procedural` `references/camera.md`). Land the boost on the trick's snap frame, not at button release.
- **Tricks** picked by weighted random from the current trajectory, never the same twice in a row.
*Why:* in a browser city game case study these loops are what made traversal feel like flow rather than input.

## 4. Explored-area map

- A key (Tab / M) lifts the camera to a high pitch (~74°) over ~0.7 s and shows a map page: explored cells as a
  patchwork tinted per biome, an inked coastline, a pin for the player, pan and zoom.
- Costs nothing while closed; one full-screen quad (a texture written as cells are explored) while open.
- In-world or diegetic (a page sliding up) for calm pieces; a standard overlay for action games.

## 5. Anchor, grapple, lock-on, auto-aim

One pattern for every "pick the point the player meant":
1. **Desired point** from the player's state: ahead by a distance growing with speed (e.g. 12 + 0.75 v, clamped), and
   up by a height band.
2. **Candidates** near it (building edges, hooks, enemies) scored by distance to the desired point, sideways error,
   elevation band and a bonus for being ahead.
3. **Confirm** the best few (≤ 7) with a ray from the player.
4. **Check the result:** a swing arc that clears the ground, a lock-on target in view, a shot line not through a wall.
Hold the chosen target with hysteresis (the current one wins near ties: `pickTarget`).

## 6. Sound hooks

Every feedback event has a sound, pitched to the music (pickup chimes on a note of the current chord, one per ~0.25 s),
and dense events are rate-limited: `scenewright-procedural` `references/audio.md`. Calm pieces: one soft sound per gesture.
