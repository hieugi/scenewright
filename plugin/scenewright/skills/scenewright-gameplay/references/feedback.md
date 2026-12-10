# Feedback: pickups, activation, map, rewards, targeting helpers, hits, readability, accessibility

Read this when: the player collects, activates, discovers or chains something and it should feel good; the game
needs a grapple, lock-on or auto-aim that picks the "right" point; hits in a 2D game feel weak; or players miss
where they can act.

Contents: 1 Collectibles · 2 Activation curve · 3 Momentum rewards · 4 Explored-area map · 5 Anchor / grapple /
lock-on · 6 Sound hooks · 7 Taking and dealing hits in 2D games · 8 Teach and show what can be used ·
9 Accessibility settings · 10 Games for young children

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
and dense events are rate-limited: `scenewright-audio` (`references/synthesis.md`). Calm pieces: one soft sound per gesture.

## 7. Taking and dealing hits in 2D games

Numbers from a top-down action case study and a jetpack explorer case study (16-px tiles, world speed ~90 px/s);
everything is drawn in code. Hit-stop and camera shake: `scenewright-animation` `references/game-feel.md` §2 and §6 (not
repeated here).

| Piece | Recipe |
|---|---|
| Knockback | impulse ~200 away from the attacker (a finisher ~260 and ~2.25× the stun); with damping, not a fixed slide |
| Player hurt | ~2 s of invincibility, short stun (~0.075 s), knockback ~300; the sprite flickers alpha 0.8 / 0.55 every 0.05 s |
| White flash | ~0.175 s on every hit. Canvas: draw the sprite to a small offscreen canvas, `globalCompositeOperation = 'source-in'`, fill white, draw that on top; WebGL: `mix(col, vec3(1), flash)` |
| Sparks | ~14 per hit along the hit direction ±0.4 rad, 30–42 px out with expo-out over 0.25–0.45 s, shrinking (quad-in) |
| Damage numbers | pixel-font digits (`scenewright-procedural` `references/recipes/pixel-font-hud.md`): rise ~0.5 s quad-out, fall quad-in, drift sideways ±, fade; jitter the value a little so repeated hits don't read as one number |
| Loot pop | pops up 16 px in 0.25 s (quad-out), falls back in 0.25 s (quad-in), drifts sideways ~30 px/s out of chests |
| Death | a white ring growing to ~20 px while fading (0.2 s), ~20 debris pixels in an upward fan in a separate gravity world (cosmetic only), the body fading over ~0.75 s |
| Health bars | hidden until damaged; the player's shows for ~3 s after a hit or when the pointer is near |
| Sound | pitch each repeat randomly ×1–1.25 so a flurry of hits doesn't machine-gun |

*Why:* a 16-px sprite has almost no pixels to show an impact; flash, knockback, sparks and the pause carry it, so the
hit reads even when the sprites barely move.

## 8. Teach and show what can be used

- **First sighting:** the first time each enemy kind (or hazard) appears, one short line says what it does ("Slimes
  split when they die"). Once per kind per save, never during a boss intro.
- **Interactive spots stand out in every biome.** Build pads, levers, doors must not take the ground's cover. *Why:* in
  an isometric tower-defense case study empty pads took the snow, moss, ash or sand of the ground and vanished on dark
  maps; a clean slab with an inlaid ring, a post with a pennant and a soft pulsing ring that **brightens when the
  player can afford a build** fixed it.
- **Preview before commit:** menus show what the next level brings; destructive actions (sell) ask for a second press.

- **Telegraphs are world objects, not overlays.** A flat rectangle, a dashed outline or a band that fills sideways on
  the ground reads as a UI selection box or a progress bar; show the hazard itself changing: a grate whose slits glow,
  a plate whose rim pulses, a log with bark and rope, a scuff arc where it skims. Three readable states at night:
  idle (dark), warning (~0.5 s pulsing rim or glow, a rising sound), firing (a bright flash, then the effect).
  *Why:* in demo 13 critics called the vent warning "a loading bar" and the spike plate "a UI selection box" for two
  rounds until both were drawn as the objects heating up.
- **Tips yield to danger.** Within ~10 u of an active hazard or during a boss fight, hold tutorial tips; show the
  hazard's own tip at once (no typewriter) and dock tips in the screen corner farthest from the hero, the road ahead and
  the boss.

## 9. Accessibility settings

A checklist for any game with combat or hazards (from a pencil action-RPG case study). Every item is a live setting,
saved apart from progress (`references/systems.md` §2), with the default as designed.
- [ ] **Telegraph scale** ×1–1.8: multiplies every wind-up and hazard warning, on top of difficulty
  (`references/rpg-systems.md` §4). *Why:* reaction time varies widely; longer warnings keep the fight readable
  without making it toothless, which a damage slider cannot do.
- [ ] **Game speed** down to 50 %, fights included. *Why:* the same reason, for players who need more time everywhere.
- [ ] **Steady lines / no boil:** stylised looks that redraw hatching or outlines several times a second (and figures
  animated on twos) get a switch that holds them still or draws every frame. *Why:* constant shimmer tires the eyes and
  can trigger motion sickness; it is decoration, not information.
- [ ] **Hit-stop off, hit flashes off, screen shake 0–100 %**, and **reduce motion** that follows
  `prefers-reduced-motion` unless set (`scenewright-animation` `references/game-feel.md`). *Why:* freezes, flashes and shakes
  carry impact for most players and nausea or seizure risk for some.
- [ ] **Colourblind-safe hazard colours:** a choice of warning colour (e.g. mustard, magenta, white) used by every
  telegraph, palettes per colour-vision type for rarity, and the meaning always also written or shaped (rarity named
  in the tooltip, a hazard rim that pulses). *Why:* red/green warnings vanish for about 1 in 12 men; colour must never
  be the only cue.
- [ ] **Text size and interface size** as separate sliders, an optional highly legible font, high-contrast plates,
  messages that stay up longer. *Why:* small handwritten fonts on textured paper fail contrast checks first.
- [ ] **Hold-to-toggle** for every held action (run, aim, show labels, block): hold or press once to latch. *Why:*
  holding a key or trigger for minutes is painful or impossible for some hands.
- [ ] **Hearing:** captions for important sounds with their direction, arrows for blows from off screen, mono sound.
  *Why:* a warning that exists only as sound is invisible to deaf players and to anyone playing muted.
- [ ] **Controls:** every action rebindable (two keys and a pad button), camera speed and inversion, aim-assist
  strength, auto-attack, rumble off.

## 10. Games for young children

For a game a child of about 4–7 plays on a phone or tablet (from a word game built into a kids' app landing page).
- **Targets measured on screen**: every touch area ≥ 48 px at the smallest supported size (a 390 px wide phone),
  measured from the projected bounds, not the model size; the **visible** target ≥ about 28 px. *Why:* the stars of
  the word game had 60 px touch zones and played fine, but their drawn outlines were 15–18 px and hard to see.
- **No penalty, no timer, no score**: a wrong answer only sends the piece home (`references/loop-input.md` §8); a right
  answer lights, sounds and moves once (a glow, a chime, one turn), then rests.
- **Every success is heard and seen at once**: the response appears within 100 ms of the input, measured on the real
  device (software rendering cannot measure it).
- **Progress survives a reload** with the failure-safe store (`references/systems.md` §2); corrupt storage starts a
  fresh game silently.
- **Sound only after a tap**, quiet levels (touch sounds around −26 dBFS peak), and a visible sound switch.
- **One idle hint** after several seconds without input (a gentle pulse on the next piece), once per round.
- **Reduced motion** keeps the game: no spin or sway, the pieces still move to their places.

