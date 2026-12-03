# Game feel: motion styles and the tricks that sell them

Real-life motion reads as timid in a game: demo 08's first round, keyed from real gait and gesture, was scored 7/10,
"hesitant, tiptoeing, afraid to break something; game motion is exaggerated and very recognizable". Ask the motion style
before writing clips (with `scenewright-director` or directly), then apply its toolkit. Background: the 12 animation principles
applied to games (Jonathan Cooper, *Game Anim*); responsiveness vs anticipation; hit-stop in fighting games.

## 1. Ask which style

| Style | Examples | Signature |
|---|---|---|
| Action anime | Genshin Impact, Zelda BotW/TotK | Snappy, posed, beautiful silhouettes held for a beat; short anticipation, very fast action, flowing hair and cloth; high floaty jumps |
| Bouncy cartoon | Fortnite, Ratchet & Clank | Strong squash and stretch, rubbery overshoot, comic timing |
| Heavy action | Souls, Monster Hunter | Readable wind-ups, slow strong hits, long hit-stop, camera shake, weight in every step |

Default when the user does not choose: action anime. Keep the choice in the brief; every clip follows it.

## 2. Action-anime toolkit (values from demo 08, round 2)

**Poses and timing**
- Exaggerate 20–50 % past real ranges: walk thigh ±34° (real ±25°), arm swing ±30°, pelvis turn ±10°, chest counter-turn
  ±7°, 3 cm bounce; run lean 16° + chest 8°, high knees (thigh −78° in swing), flight bob 6 cm, the weapon trailing.
- A confident stand: weight on one leg (hips tilt 3°, other knee relaxed), chest up, head turned slightly.
- Anticipation short (0.1–0.15 s, `out` ease), action very fast (0.06–0.12 s, `snap`), **hold the end pose** 0.2–0.7 s,
  recover 0.3–0.5 s. Strong lines of action: coil the torso 30–40° before a swing, uncoil past the target.
- Blend in 0.03–0.08 s, out 0.12–0.2 s. Actions start on the press, not after a long wind-up.
- Speeds: walk 1.6 m/s, run 5 m/s for a 1.6 m character; acceleration 9 m/s², deceleration 12 m/s²; turn ~14 rad/s.

**Jump:** crouch 0.09 s with squash (0.9 wide-height ratio), launch on the clip event at 5.2 m/s, gravity ×0.6 near the
apex (|vy| < 1 m/s: hang time), ×1.7 when falling; rise pose stretched with one knee high and arms back, fall pose
reaching for the ground; land 0.38 s with a deep 0.05 s squash, dust and a small camera shake scaled by fall speed.

**Hits:** hit-stop 60–90 ms (the world runs at 4 % speed: attacker, target, cloth, effects), camera shake from trauma²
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
