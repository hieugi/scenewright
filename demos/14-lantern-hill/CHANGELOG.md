# Changelog — demo 14, Lantern Hill

Newest first. Built with scenewright v0.42.0 to test the v0.41 reorganisation of the skills on one real scene: five
builders worked in parallel on disjoint files (world, light and look, cat, gameplay and camera, audio) on the lead's
layout and page, in a closed autopilot loop of five rounds (`scenewright-director` `autopilot.md`, `loop.mjs`), with
one stop for the user after round 1. A manual round on the user's notes followed. No skill has been changed by this
demo yet: its lessons are listed under "Not yet in the skills".

## After release — loading bar

- **User (live page):** there is no loading bar; while the village builds, the page looks broken.
- **Changes:** the start card shows a progress bar with the current step and a percentage. The Start button stays
  disabled until the village is ready. If the page fails to load, the card says so. The bar is the same
  `js/loading.js` as demo 15.

## Round 6 (manual) — cat motion, idle and sleep

- **User:** the cat jitters: a jelly oscillation is called back to start another before it has finished. "Like a round
  jelly" was meant only for the hop, so that it would not bounce like a leather ball; the cat should otherwise move like
  a character of the Khitruk style the demo imitates. Then: something sticks out of the cat at the forehead; after 10 s
  without input the cat should do random waiting or impatient actions (look around, look into the camera, bounce once or
  twice); one minute after the waiting starts it should fall asleep with "zzZZ" above its head.
- **Changes:**
  - The jitter had three causes: each landing reset the springs and froze them for 50 ms; the controller's tiny drops
    on slopes counted as landings; every waddle kicked the jelly springs. Walk and run are now a cut-out cartoon gait
    computed from the step phase (sway, soft bob, a light squash at each footfall, swinging arms, ears and tail), with
    no spring kicked per step. The jelly lives only in the hop and its landing: kicks add velocity and never set the
    state, and a landing counts only after a real hop or a real fall.
  - The forehead "thorns" were the three dark forehead stripes added in round 5: hard-edged triangles pointing up. Found
    by hiding each part of the cat in turn; they are now soft fur strokes. The same test found a real leak: the round-5
    arm enlargement pushed the hidden base of each arm 17–33 mm out of the body at the chin. The arms are slimmer and
    the shoulders sit deeper.
  - Idle clock in the game (`idleFor`, mood `active` → `waiting` at 10 s → `asleep` at 70 s, `cat:mood` events, any
    input wakes the cat and still moves it in the same frame, `?idlescale` for tests, `idle` and `idlewake` reels). The
    cat fidgets every 2.5–5 s without repeating itself, sleeps as a loaf with closed eyes and slow breathing, and wakes
    with a stretch and a shake.
  - The "z Z Z" first read as one zigzag: each letter was drawn upside down (the canvas texture was flipped twice) and
    the letters were bigger than their spacing. They now rise on a short diagonal beside the head, keep a near-constant
    size on screen and sit on a paper halo (indigo at night).
- **Checks added:** `catPoseJerk` (per-frame pose change while walking and while hopping), `catJellyKicksWhileWalking`
  (0), `catInnerPenetration` (0 mm), `catIdleActsVaried`, `catAsleepPose`, `zzzOnlyWhenAsleep`, `idleClockMonotonic`,
  `moodMatchesClock`, `wakeOnInput`. All pass on the walk, idle and idle-wake runs.
- **Review:** the user approved this version.

## Round 5 (autopilot, last) — fish, roofs, night sky, lantern arms, HUD tab

- **Changes:** fish 0.54 m long, turned side-on to the camera and leaning up, with a dark outline and a cream rim; their
  grounding is now measured. Roofs moved off the cat's orange (rust, slate blue, brick-rose, moss, pale ochre); walls a
  little more pastel. Night sky painted as indigo with dry-brush bands and soft star dots; the hard frame border is
  gone. The lanterns that looked detached had a real bug: the calls that move the arm and cord into place sat behind a
  comment, so every arm stopped short and every cord floated; a new check measures the built geometry. Halos take the
  strongest ring where they overlap (stencil) instead of adding up; lanterns are shaped as paper lanterns. The cat got a
  cream and brown outline of constant screen width, a contact shadow, a lagging upper-body spring, longer arms and
  tapered stripes. Camera pitch 40° → 46° and 0.8× distance on portrait screens; houses ahead of the cat fade earlier.
  The panel collapses to a small paper tab.
- **Review:** 43 checks, none failing; draw calls 35–55. Critic 6/10 (style 6, night light 7, cat appeal 7, jelly 6,
  findability 4). Blind judge: round 5 better than round 4 in 3 of 4 views (round 4 kept warmer halos in the night
  front view). The loop stopped at its round cap and named round 5 the best.

## Round 4 (autopilot) — the fish appear, round 2's light comes back

- **Changes:** the fish were finally drawn: the layout had placed 12 fish and the game counted them since round 1, but
  the module contract gave nobody their mesh. Round 2's sky and lantern halos were restored after round 3's regression.
  The cat is rounder at rest, with bigger arms and a stronger landing wobble. Camera at 17.5 m; thin posts and trunks no
  longer count as hiding the cat.
- **Review:** 40 checks, one failing: the fish were 3.8 px tall on a 390×844 phone (check ≥ 8 px); it went on the fix
  list instead of the threshold being moved. Critic 6/10 (up from 4). Blind judge: round 4 better than round 2 in 3 of
  3 views.

## Round 3 (autopilot) — cut-away houses, late shaders

- **Changes:** houses between the camera and the cat dissolve and then collapse flat; houses lean at most 3°; six wall
  colours; night swaps each hue separately. The late shader compiles (failing since round 1) came from warming up into
  the screen's colour space instead of the scene's render target, and from a transparent copy of the trees when they
  fade; both fixed. The cat became ginger with a 6.5 Hz jiggle.
- **Review:** all 37 checks pass, shader programs 25 of 25. Critic scores unchanged; the blind judge preferred round 2
  in 2 of 3 views (smudged backdrop and island edge, lanterns reduced to dots), so this round counted as worse.

## Round 2 (autopilot) — restyle to Khitruk's *Winnie-the-Pooh*

- **User (stop after round 1):** the camera is a little too close; the cat has no arms; Space must hop, and the hop
  should bounce like a round piece of jelly, not a leather ball; the lantern light looks like a burnt-out white area;
  the control panel at the bottom right is broken, its controls stick out of the box; the style should be cute like old
  Soviet animation; the user chose Khitruk's *Winnie-the-Pooh* (1969).
- **Changes:** flat gouache paint with dry-brush and crayon marks, wobbly inked outlines and film grain; the shadow map
  replaced by painted cast shadows; lantern light as flat amber halos and ochre pools; camera 20 m; Space fixed (the
  hidden Start button kept the focus); arms and a jelly hop; panel rebuilt; a jelly "boing" and woodwinds in the music.
- **Review:** draw calls 28–46 (from 147–258). The late-shader check failed again, so the loop asked the user, who chose
  to go on and keep the check. Critic: style 4/10, night light 7, cat appeal 7. Blind judge: round 2 better than round 1.

## Round 1 (autopilot) — five builders, first build

- **Changes:** the lead wrote the seeded layout (island, S-shaped path, creek and bridge, 16 houses, 52 trees, 10
  lanterns, 12 fish) and the page; five builders filled in world, light and look, cat, gameplay and camera, and audio.
- **Review:** draw calls 147–258 against a budget of 150, late shader compiles in the close view and a sliding foot, so
  the critics did not run. Shown to the user at the planned stop.

## Skills used

Each builder loaded the skill for its part from the descriptions alone: world `scenewright-procedural` and
`scenewright-materials`; light and look `scenewright-lighting` and `scenewright-procedural`; cat `scenewright-animation` and
`scenewright-models`; gameplay `scenewright-gameplay` and `scenewright-procedural`; audio `scenewright-audio`; the lead
`scenewright-director` (brief, contract, autopilot loop, captures, critics, blind judge). Sections read include audio
`synthesis.md` §4–8 and `music-events.md` §9–13, lighting `rigs-night.md` §5–5b, `shadows-soft.md` §7b,
`tonemapping-post.md` §8–11, procedural `game-camera.md` §10–11, `stylized-post.md` §10, `reveals-blending.md` §11–13,
`perf-scale.md` §9 and §14, the v0.42 `wind-field.js` template and `vfx-timeline-loop` recipe, animation `game-feel.md`
§1–2 and `secondary.md` §1 and §5, gameplay `movement-collision.md`, `loop-input.md` and `systems.md`. No builder had to
fall back to a skill outside its part. Not run: `flicker.mjs` and `measure.mjs`; sound levels were measured
(about −18 LUFS for the mix, through a copy of `record-sfx.mjs`), not judged by ear.

## Skill updates

None yet. The lessons below are waiting to go into the skills.

## Not yet in the skills

- `scenewright-director` `styles.md`: no line for Soviet cut-out / gouache animation (Khitruk): flat fill plus one flat
  shadow shape, dry-brush and crayon marks inside, thin wobbly brown ink, paper as the lightest value, film grain,
  woodwind chamber music.
- `scenewright-director` contracts: every kind of object the layout places needs an owner for its mesh and a visible
  check (the fish were counted for three rounds and never drawn). Check that parts connect on the built geometry, not
  only on the transforms you meant (the lantern arms). Draw each kind of set piece from its own random stream, so moving
  one lantern does not reshuffle the houses and fish.
- `scenewright-director` autopilot: a restyle round can regress; keep a copy of the best round's code so a module can
  go back to it.
- `scenewright-animation`: a jelly / soft-body recipe (held squash pose + ringing spring + a lagging top spring + shear,
  in the vertex shader after skinning, volume kept; ringing in the top half, base settling fast). Gait motion is a
  function of the step phase; springs only for discrete events, kicks add velocity and never set the state; landings
  gated on a real hop or airtime; per-frame pose change as a check. Ask what a comparison such as "like jelly" applies
  to before applying it to every motion.
- `scenewright-animation` / `scenewright-gameplay`: idle behaviours (an idle clock driven by input, fidgets that do not
  repeat, sleep, wake on the first input without eating it).
- `scenewright-gameplay`: blur buttons after a click and catch game keys first, or a focused hidden button eats Space.
- `scenewright-lighting` / `scenewright-procedural` `perf-scale.md`: warm-up must compile into the scene's render target
  and colour space (Three.js r170 keys programs by output colour space); `transparent` is part of the program key.
- `scenewright-materials`: materials that share a program can skip a second `onBeforeCompile` patch; give each patch
  its own `customProgramCacheKey`.
- `scenewright-procedural`: a CanvasTexture used in a custom shader is already flipped; check letter orientation in a
  capture. Screen-space outline hulls on skinned meshes (constant pixel width, aspect correction).
- `scenewright-procedural` `templates/follow-camera.js`: the never-overshoot clamp of `smoothDamp` zeroes velocity when
  the goal itself moves, which jerks the camera when the hero stops.
- `scenewright-director` `scripts/record-sfx.mjs`: accepts only `file://` and a fixed list of sounds; module pages need
  an http URL and a sound list from the page.
