# Game feel: motion styles and the tricks that sell them

Read this when: a character moves or fights and you choose or tune the motion style (action anime, cartoon, heavy, calm diorama): exaggeration, landing tiers, hit-stop and time scale, hinge springs, shake, trails, dust, jump feel, posing on twos and expression faces for drawn styles.

Real-life motion reads as timid in a game: demo 08's first round, keyed from real gait and gesture, was scored 7/10,
"hesitant, tiptoeing, afraid to break something; game motion is exaggerated and very recognizable". Ask the motion style
before writing clips (with `scenewright-director` or directly), then apply its toolkit. Background: the 12 animation principles
applied to games (Jonathan Cooper, *Game Anim*); responsiveness vs anticipation; hit-stop in fighting games.

Contents
1. Ask which style
2. Action-anime toolkit
3. Where it lives
4. Calm toy / diorama style
5. Snappier traversal numbers
6. Hit-stop graded by weight, and the time-scale stack
7. Drawn styles: posing on twos, expression moments

## 1. Ask which style

| Style | Examples | Signature |
|---|---|---|
| Action anime | Genshin Impact, Zelda BotW/TotK | Snappy, posed, beautiful silhouettes held for a beat; short anticipation, very fast action, flowing hair and cloth; high floaty jumps |
| Bouncy cartoon | Fortnite, Ratchet & Clank | Strong squash and stretch, rubbery overshoot, comic timing |
| Heavy action | Souls, Monster Hunter | Readable wind-ups, slow strong hits, long hit-stop, camera shake, weight in every step |
| Calm toy / diorama | cozy exploration, papercraft, toy worlds | "Bold once, subtle always": one-off events may be bold, anything seen for minutes stays quiet; hinge springs, tiny hops, no shake (§4) |

Default when the user does not choose: action anime. Keep the choice in the brief; every clip follows it. The calm style is
for slow exploration pieces, never the default for an action game.

## 2. Action-anime toolkit (values from demo 08, round 2)

**Poses and timing**
- Exaggerate 20–50 % past real ranges: walk thigh ±34° (real ±25°), arm swing ±30°, pelvis turn ±10°, chest counter-turn
  ±7°, 3 cm bounce; run lean 16° + chest 8°, high knees (thigh −78° in swing), flight bob 6 cm, the weapon trailing.
- A confident stand: weight on one leg (hips tilt 3°, other knee relaxed), chest up, head turned slightly.
- Anticipation short (0.1–0.15 s, `out` ease), action very fast (0.06–0.12 s, `snap`), **hold the end pose** 0.2–0.7 s,
  recover 0.3–0.5 s. Strong lines of action: coil the torso 30–40° before a swing, uncoil past the target.
- Blend in 0.03–0.08 s, out 0.12–0.2 s. Actions start on the press, not after a long wind-up.
- Speeds: walk 1.6 m/s, run 5 m/s for a 1.6 m character; acceleration 9 m/s², deceleration 12 m/s²; turn ~14 rad/s
  (demo 08). For snappier traversal (sprinting, parkour, open-world action) use §5.

**Jump:** crouch 0.09 s with squash (0.9 wide-height ratio), launch on the clip event at 5.2 m/s, gravity ×0.6 near the
apex (|vy| < 1 m/s: hang time), ×1.7 when falling; rise pose stretched with one knee high and arms back, fall pose
reaching for the ground; land 0.38 s with a deep 0.05 s squash, dust and a small camera shake scaled by fall speed.

**Hits:** hit-stop 60–90 ms (the world runs at 4 % speed: attacker, target, cloth, effects; graded by weight in §6), camera shake from trauma²
(0.3–0.5 on impact, decays 1.6/s), sparks at the contact point, the target reacts hard (dummy on a spring), a white flash
on a character that gets hit (emissive pulse 0.18 s), knock-back 0.3 m.

**Readability effects:** a swing trail (ribbon from grip to tip over the last ~14 frames, additive, only during the
swing window), dust puffs on landing (14), on starting to run (6) and on running footsteps (3), a lunge of 0.2 m
into a strike, banking into turns (spine and hips roll up to 22° from yaw rate × speed) and leaning with acceleration.

**Sound** follows the same beats: louder, shorter attacks; impact sound on the hit-stop frame; a whoosh for every fast
move (`sound.md`).

## 3. Where it lives

Clip tracks (`clips.md`): `squash` ([t, [width, height]]), `shake` ([t, amount]), `flash` ([start, duration]),
`trail` ([start, end]), `hand` targets for prop arcs. Runtime (`templates/rig.js`, `templates/character.js`): animator
outputs `squash`, `trail`, shake and flash events; the character applies bank and lean as additive spine/hips rotations
and squash as a non-uniform scale; the page owns hit-stop, camera shake, trails, dust (demo 08 `js/main.js`).

## 4. Calm toy / diorama style

From papercraft (MIT), whose owner tuned a shipped exploration game by playtest. The rule: **bold once, subtle always** —
a one-off event (a tile folding up, a door opening, a reward) may be bold; anything the viewer sees for minutes (walking,
idling, swaying) stays quiet. The owner's corrections, first build → approved:

| Quantity | First build | Approved |
|---|---|---|
| Walk speed (hero heights per s) | 3.8 | 1.9 |
| Hop per step (% of height) | 12 | 3.3 |
| Waddle roll / twist | ~5–6° | 1.6° / 2.2° |
| Forward lean | 6° | 3.5° |
| Sound gain (relative) | 0.76 | 0.13 |

**Cadence matters more than speed** for the calm style: about 2.5–3 steps per second at ~1.4 hero heights per second
(stride ≈ 0.5 hero heights) reads as a stroll; about 6 steps per second with a hop on every step reads as a marionette
even at a slow speed. *Why:* demo 09 walked at 1.9 H/s with a 0.32 H stride (5.9 steps/s); the user asked why the
character moved "like a puppet". Report the cadence (steps/s) with the speed. When the user asks for a faster walk,
lengthen the stride rather than raising the cadence: demo 09 went 0.7 → 1.0 units/s with the stride 0.26 → 0.32,
keeping 2.7 → 3.1 steps/s.

**Hinge spring, two regimes** (`templates/motion-feel.js`: `makeHinge`, `hingeRaise`, `hingeFold`, `hingeStep`):
- **Rise:** soft spring `k = 62·fs²`, `c = 5·fs` (fs = speed factor) toward upright; it arrives with speed.
- **Latched** once it passes upright: stiff 4.5 Hz spring, light damping, air drag `3.5·|v|·v` and dry friction
  `2.2·v/(|v|+0.05)`. Result: 8–15 % overshoot, 2–3 quiver cycles, still by about 1 s.
- **Fall:** a softer spring plus a constant pull, one bounce on the ground (restitution 0.25), then stick.
- Fixed **1/240 s** semi-implicit steps with an accumulator: identical motion at 30, 60 or 144 fps.
- *Why two regimes:* one spring stiff enough to stop the quiver rises like a snapping trap; one soft enough to rise gently
  wobbles for seconds. Paper and cardboard rise softly and then lock.
- Children follow the parent's progress; stagger siblings by 0.2–0.35 s.
- The same curve drives page UI: `cssLinear(hingeCurve(0.9))` gives a CSS `linear()` easing (`--paper-up`), so the web
  page and the 3D scene move alike.

Other calm rules: the camera rests when nothing moves (`scenewright-procedural` `game-camera.md` §10.2); motion rotates about hinges with
small flex, no squash and stretch; triggers have hysteresis (a grace radius) so things do not fold and unfold when the hero
lingers at a boundary.

## 5. Snappier traversal numbers (action styles)

From a browser city game case study; use them when demo 08's values feel floaty. Scale distances to the character height.
- **Turn rate falls with speed:** ~18 rad/s standing, ~11 at jog, ~7 at sprint. A reversal of more than ~140° above
  ~6 m/s becomes a **skid** (speed decays fast, turn rate ~9 rad/s) instead of an instant pivot. Sharp turns cut target
  speed (down to ~35 %).
- **Acceleration 24–30 m/s²** (×1.6 below 3 m/s), **deceleration 22–28 m/s²**: a planted stop in ~0.3 s.
- **Landing tiers** by impact speed and drop height, each with its own clip, lock time and kept speed:

| Tier | Impact | Lock | Speed kept |
|---|---|---|---|
| Light | < ~13 m/s (below ~7: no landing clip, only a dip) | 0 | 100 % |
| Medium | < ~23 m/s | 0.06–0.14 s | 45–70 % |
| Hard | above | ~0.4 s | 0 |
| Roll | forward held, horizontal > ~8.5 m/s | 0 | ~85 % (capped) |

  A landing **severity** 0–1 from the same numbers drives the camera dip and FOV punch (`scenewright-procedural` `game-camera.md` §10.4)
  and the landing sound level.
- **Gravity shaping:** ×0.55 near the apex (|vy| < ~3.5 m/s), ×1.55 in a dive, a terminal speed.
- **Release boosts are earned:** chaining moves within ~1.6 s raises the speed cap step by step; completing an arc adds
  forward and upward speed; the boost lands on the trick's snap moment (~35 % into the trick), not on the button press.
- Input timing (coyote time, jump and action buffers, hold thresholds, cancel windows) is part of `scenewright-gameplay`.

## 6. Hit-stop graded by weight, and the time-scale stack

- **Grade the hit-stop:** light ~35 ms at 0.15× speed, heavy ~65 ms at 0.08×, finisher ~120 ms at 0.05×. *Why:* a full
  stop on every jab reads as stutter; the pause must grow with the blow (browser city game case study).
- **One time-scale stack** (`TimeScaleStack` in `templates/motion-feel.js`): every system asks for a scale with a duration
  and eased ends; the **lowest active scale wins**. A hit-stop inside a dodge slow-mo then works without special cases.
  Game logic, animation, cloth and particles all use `dt × scale`; UI and audio scheduling use real time.
- **Perfect dodge → slow-mo:** a dodge from ~0.3 s before an enemy hit to ~0.05 s after counts as perfect: ~0.85 s at
  ~0.22× with eased ends, a vignette while it lasts, and a counter window (~1.4 s, extra damage). The timing window and
  the enemy telegraphs belong to `scenewright-gameplay`; the feel (slow-mo, vignette, pose) lives here.

## 7. Drawn styles: posing on twos, expression moments

- **Posing on twos:** for pencil, ink or hand-drawn looks, sample poses on a 12 fps clock (`tick = floor(t·12)`, pose
  time `tick / 12`) while position, camera and effects stay on every frame; re-lay the figure's drawing only when the
  tick changes. Offer a "smooth figures" setting that poses every frame. *Why:* hand-drawn animation holds each drawing
  for two frames, and full-rate poses on a drawn figure read as 3D wearing a costume; some players find the step tiring.
- **Expression moments:** game events fire a face with a weight and a duration (hurt 0.55 s, surprised 0.4–1.4 s, joy
  1.4–2.4 s at a level-up or a rare find). A new moment replaces the current one only if it is at least as heavy
  (fallen > hurt > surprised > joy > worried > focused > content). With no moment left, the state picks the face:
  fallen when dead, focused while casting, worried under ~30 % health, else content. NPCs get a timed joy when spoken
  to. *Why:* faces driven only by state never react; faces driven only by events flicker as small events overwrite big
  ones (pencil action-RPG case study).
