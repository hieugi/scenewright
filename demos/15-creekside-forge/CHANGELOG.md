# Changelog — demo 15, Creekside Forge

Newest first. Built with scenewright v0.42.0 to test the v0.42 additions, mostly materials and checks, on one physically
lit scene. Six builders worked in parallel on disjoint files (world, water, shed and wear, hero objects, light and look,
camera with UI and audio), on a foundation the lead wrote: page, shared ctx, layout, copies of the templates.

Round 1 ran as an autopilot round (`scenewright-director` `autopilot.md`, `loop.mjs`) with a stop for the user. The
autopilot clock counted the wait at that stop and ended the loop on time, so rounds 2–5 ran in manual mode. In those
rounds the user's notes from a real GPU went first, and the critics' notes from half-scale software-rendered stills
came second. Each round:
- one fixer per owner with defects;
- captures queued one at a time;
- 31 lead views;
- the in-page checks;
- a blind judge comparing the new round with the last on 12 views;
- two or three critics.

No skill has been changed by this demo yet: its lessons are listed under "Not yet in the skills".

## After release — loading bar, no frozen tab on first load

- **User (live page):** the page is so heavy that the tab nearly freezes while it loads. With no loading bar it looks
  broken, and only waiting gets you in.
- **Changes:**
  - **Start card:** it shows a progress bar with the current step and a percentage. The buttons stay disabled until
    the scene is ready (Enter and Space wait too). If the page fails to load, the card says so.
  - **Shader compile:** one `compile()` of the whole scene plus the first frame compiled and linked about 130 shader
    programs in one block. They are now compiled a few objects at a time with `compileAsync` (in the background where
    the GPU supports parallel compiling), with one draw per group to force the link, and the bar moves between
    groups.
  - **Lights:** the warm-up shows hidden lights so their variants exist. The light count is part of every program
    key, so the real light state is now compiled in groups too, instead of all at once in the first frame.
  - **Boot timing:** `__check().info.boot` reports the time of each module, each warm-up state and the long tasks.
- **Review:** in the dev machine's software renderer, no group blocks for more than a few seconds of its own drawing;
  the first full frame still costs a block there. Frame times on the reference laptop are for the user to check.

## Round 5 (manual, last of the five-round cap) — night stays night, forge spill, water, grass

- **User:** keep the dusk as it is. The "black outside" effect is physical only from late dusk to night. Remove the eye
  adaptation's lift at night, so that night stays night.
- **Changes:**
  - **Night:** the eye adaptation no longer lifts scenes darker than the overview at night. The lift fades out between
    dusk 0.45 and 0.85, and the night sky is darker (4 → 3.5 lux). Stepping out of the shed at night is dark at first,
    then slowly clearer.
  - **Forge spill:** a forge light at the opening, aimed out and down, clipped to the doorway so it never leaks
    through the walls: about 57 lux at the sill, about 10 lux at 3 m.
  - **Inspect:** a small exposure lift per inspected object (knife, ring, bowl).
  - **Grass, cattails and ferns:** they no longer look self-lit. They share one lit, desaturated material that is
    darker at the base.
  - **Wet ground:** when it rains, the ground in front of the shed and in hollows turns dark and wet, with mirror-like
    puddles that catch the forge.
  - **Mud:** the wet band has a sheen, and in the dried crust crack darkness varies by generation.
  - **Creek:** a sharper mirror of the bank and reeds, distorted by the ripples; a layer of large rain rings; darker
    water under the banks.
  - **Stone trough:** one stone block with a 1 cm bevel, chipped corners, two-size grain, pits and chisel marks. The
    water sits 3 cm below the rim and is drawn by refraction, over a lighter floor with caustics.
  - **Damascus:** neutral grey steel whose layers differ in roughness as well as colour, with a ground bevel along the
    edge.
  - **Hammered copper:** facet normals computed per pixel, which removes the stair steps.
- **Review:** 64 checks, none failing. Blind judge: round 5 better in 4 of 12 views (overview, night, creek, door),
  the same in 8, worse in none.
  - Critics: light 5, materials 4, wow 4 and 3. This round they ran on a cheaper model, so their scores are not
    directly comparable with earlier rounds.
  - Still open: the fuel tank reads as glossy plastic up close, the forge spill on the ground breaks into patches, the
    water in the creek and trough is very dark in the stills, the anvil body is flat, and the light inside the shed is
    even.

## Round 4 (manual) — the boulder stops swimming, eye adaptation, the fuel tank rebuilt

- **User (real GPU):**
  - The boulder's pattern moves when the camera turns, and it reads as metal or ore.
  - In walk mode the exposure is backwards: inside the shed the outside looks bright, outside it looks very dark. From
    the lit forge the unlit outside should look black; stepping out, it should be dark first and then clearer as the
    eye adapts, like auto brightness on a phone.
  - The trees read as a cone trunk with sparse branches (low priority).
- **Changes:**
  - **Boulder:** the pattern swam because the march stored its distance from a bulged bounding ellipsoid while the
    composite rebuilt the hit point from the box entry. The hit sat in front of the rock by a view-dependent amount,
    so texture, moss and depth all slid. Both now start from the box entry; the change on the rock while orbiting
    dropped from 1.43 % to 0.70 %. The granite is a rough dielectric with a few mica grains.
  - **Ground contact:** darkening around nine footprints from the layout, plus a damp ring at the boulder.
  - **Trees:** a thinner, darker core and extra drooping branches.
  - **Eye adaptation** replaces round 3's fixed +1.2 EV inside the shed:
    - it meters a 64×36 log-luminance image every ~5 frames, centre-weighted, asynchronously;
    - it goes down fast (τ 0.5 s) and up slowly (τ 5 s), within −1.5…+3 EV;
    - it snaps on view changes, and stays fixed in inspect, clay and gray modes.
  - **Forge bounce** falls off with distance from a source in front of the hearth.
  - **Fuel tank:** rebuilt as a lofted shape (teardrop plan, frame tunnel, knee recesses, weld seams, chrome cap). Its
    flake cells are at least 2 px with one narrow glint per light: round 3's flakes were smaller than a pixel and had
    been filtered away.
  - **Inspect framing:** the bench's collision box had pulled the tank's camera in to 0.66 m while the check reported
    the 1.2 m goal. The tank now gets its own framing direction.
- **Review:** 64 checks, none failing. Blind judge: round 4 better in 8 of 12 views. The tank showed the widest gain.
  The night lost: the adaptation lifted it, which led to the user's round-5 decision. Critics: wow 3 and 3, the first
  rise.

## Round 3 (manual) — trees, the creek reflects, night readable

- **Changes:**
  - **Trees:** rebuilt from alpha-cut branch cards drawn in code around a dark core, with leaf-card lobes for the
    alders and normals from the crown volume.
  - **Creek:** the Fresnel reflection is back (reflection about 0.98 of the horizon sky), and the rain rings are ripple
    normals.
  - **Trough:** marks on the rim only and a mineral band. The spout's end now sits inside the rim, with a falling
    stream and a splash.
  - **Fuel tank:** turned back into its corner.
  - **Damascus:** layers with an irregular twist and ladder.
  - **Night:** readable. The tone curve's toe had crushed 0.02 to 0.0025.
  - **Orange smear left of the shed:** it was the sun reflected on wet ground, not the forge.
  - **Forge light:** it reaches the outside only through the open front.
- **Review:** all 63 checks pass. Blind judge: round 3 better in 10 of 12 views; it lost on the tank (the flake was
  gone) and the bowl (very close). Critics, on an absolute scale from this round on: wow 2 and 2.

## Round 2 (manual) — first fix round on round 1's notes

- **User (real GPU, stop after round 1):**
  - The anvil reflections, the crackle-glaze bowl and the wooden bench are good; keep them.
  - The kettle is weaker than the other materials.
  - The moss on the boulder is weaker than the moss on bark in demo 11.
  - The trough water stains repeat one formula; real ones are more random.
- **Changes:**
  - **Boulder:** raymarch counters 0 in all five boulder views (step size from the measured overshoot, epsilon growing
    with distance); moss rebuilt; three-mineral granite grain.
  - **Water:** the NaNs in the clay and gray modes are gone. The trough's "lamp" glow was its caustic light, never
    updated during the warm-up.
  - **Kettle:** the white patch came from a reflected ray below the floor being counted as leaving through the open
    front.
  - **Door:** rebuilt, with grey wood under the paint, torn bands, a primer line, chalky paint, and rust runs from 30
    nails.
  - **Sky:** darker than the forge core, now measured on pixels.
  - **Forge spill:** 2000 K with falloff.
  - **Hood and flue:** the hood is joined to a flue through the roof.
  - **Inspect:** a light rig (softbox key, large dim reflector fill, rim spot) and framing per object.
- **Review:** 2 checks failing, one of them a check bug. Blind judge: round 2 better in 9 of 12 views. Critics: wow 2
  and 2. The materials critic, shown round 1's per-object scores, repeated them; from round 3 on, critics see no
  earlier scores.

## Round 1 (autopilot) — six builders, first build

- **Changes:** the lead wrote the page, the shared ctx, the seeded layout and copies of the templates. Six builders
  filled in their parts at the same time.
- **Review:** 5 checks failing:
  - 642k triangles against 600k;
  - NaN pixels from the water in clay and gray modes;
  - colour left in the gray mode;
  - boulder raymarch counters non-zero.

  Three critics gave wow 2 and 2:
  - the dusk sky was brighter than the forge;
  - the kettle had a white patch;
  - the trough water was opaque;
  - the tank was floating;
  - the night spill was a hard red rectangle.

  The critics scored the bowl, anvil and bench low; the user praised them on a real GPU, and the user's word won.

## Skills used

Each builder loaded the skills for its part:
- **World:** `scenewright-procedural` (raymarching, vegetation, worldgen) and `scenewright-materials` (hierarchical
  cracks).
- **Water:** `scenewright-procedural` (rain rings, Kelvin wake, caustics).
- **Shed and wear:** `scenewright-materials` (weathering, drying rings, thin lines) and `scenewright-procedural`.
- **Hero objects:** `scenewright-materials` (hammered metal, Damascus steel, crackle glaze, opal, metallic flake paint).
- **Light and look:** `scenewright-lighting` and `scenewright-procedural` (heat haze, VFX loops).
- **Camera, UI and audio:** `scenewright-procedural`, `scenewright-gameplay` and `scenewright-audio`.
- **Lead:** `scenewright-director` (brief, contract, loop, captures, critics, blind judge).

Tools run:
- `glsl-check.mjs`: compile gate and known-answer checks on the boulder normal and the water Fresnel.
- `screen-lock.mjs`.
- The raymarch counters in `?diag=march`, and the strict gray mode.

## Skill updates

None yet. The lessons below are waiting to go into the skills.

## Not yet in the skills

- `scenewright-director` `loop.mjs`:
  - A stop for the user must pause the loop clock.
  - The token estimate should count builders, and treat round 1 (a build) apart from fix rounds; round 1 here cost
    about as much as the old estimate gave for the whole loop.
- `scenewright-director` critics: never show a critic the per-object scores of the last round, or it repeats them.
  The user's notes from a real GPU beat critics who see half-scale software-rendered stills.
- `scenewright-director` scripts: `flicker.mjs` and `compare-look.mjs` cut `--query=a=1&b=2` after the first `=`, and
  could start measuring before the page had built its content, which gave black frames.
- `scenewright-procedural` raymarching: the march and the composite must rebuild the hit point from the same entry
  point. Otherwise the surface pattern slides as the camera turns, and stills do not show it.
- `scenewright-lighting`:
  - Eye adaptation as metered exposure (fast down, slow up), never a fixed lift inside a room.
  - Do not lift night scenes toward the day key.
  - A source's light through an opening is clipped to the opening.
  - A low sun reflected on wet ground can pass for spilled firelight.
- `scenewright-materials`:
  - Flakes and chips smaller than a pixel disappear or alias, so size them on screen.
  - Facet normals must be computed per pixel, not from screen derivatives of a height that is constant over 2×2
    pixels.
  - Damascus layers differ in roughness, not only in colour.
- `scenewright-director` `runtime.md`: every page that takes more than a moment to build needs a loading bar on its
  start card, and start buttons disabled until it is ready. Compile shaders in groups with `compileAsync` and a draw
  per group, never in one block, and compile the real light state: a warm-up that shows hidden lights compiles the
  wrong variants, and the first frame compiles them all again.
- `scenewright-gameplay` / camera: report the real camera distance in checks, not the goal distance; a collision box on
  the camera path can silently pull the camera in.
