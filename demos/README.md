# Demos

Scenes built with the `scenewright` skills and used to test them. Each demo is a brief run through the skills, reviewed by a human
(often as a blind A/B test against a run without the skill), revised over several rounds, and mined for lessons that go
back into the skills. Each demo is live at `https://hieugi.github.io/scenewright/<folder>/`. Demo 10 is the exception: its model is built locally.

| # | Scene | Main skills | What it taught |
|---|---|---|---|
| [01](01-sky-flight-sunset/) | Sky flight at sunset (WebGL2, one file) | procedural, director | Temporal stability beats detail; keep the approved look when optimizing; variants without breaking the baseline |
| [02](02-game-sfx-pack/) | Six 2D game sound effects (Web Audio) | procedural | Synthesized SFX recipes, seamless loops, auditioning with blind A/B listening |
| [03](03-moss-brick-rusted-steel/) | Mossy brick and rusted, peeling steel (Three.js) | procedural → materials | Cause-driven weathering, physical values, why the materials skill was split out |
| [04](04-daisy-field/) | Daisy field in the wind, insects | procedural, director | Observe the real plant first, darkness under the canopy, layered motion, moments that happen in view |
| [05](05-pizza-studio/) | Pizza advertising studio (round 1, pure code) | lighting, materials, models | Shadows that stick, glass and food limits of pure code, when to offer models |
| [06](06-desert-island/) | Desert island, fixed camera, 5 times × 7 weathers, castaway by a campfire built in code at load (SDF → surface nets → skinned meshes) | director, animation, procedural, lighting | Model as mold, then a pure-code person (and its limits up close), fire as a pure function of time and weather, phase integration, surf wider than the mesh, rare visitors as visits |
| [07a](07a-forest-flight-anime/) | Endless forest flight behind a ladybug, anime painted-background style | director, procedural | Ask which style line "cartoon" means, a comfortable follow camera, subject sound woven into the music |
| [08](08-character-control/) | Control a fox: walk, run, jump, cast, strike, wave, bow, sit; fox modeled by a Blender script vs re-rigged model, scarf cloth, action-anime motion | animation, models, lighting | Clips in character space shared by two skeletons, ask the motion style (game motion is exaggerated), spline cycles, stride matching and foot locking, prop grip normalization, cloth and springs against body colliders (the model is downloaded by the user, not redistributed) |
| [09](09-paper-diorama/) | Explore an endless pop-up paper diorama on foot across six lands (farmland, pine wood, snowy hamlet, desert oasis, rainforest, spring blossom): tiles fold up flat-to-3D as you approach, wade rivers and ponds, ducks, hens, birds, butterflies, weather, a mysterious lamp-lit night, a control panel | director, procedural, lighting, materials, animation, gameplay | Chunked WFC, reveal on approach and parallel-fold pop-ups, hero-relative size table, tilt-shift, world-tinted shadows and a stylized night rig, paper in code, follow camera with a window, water strokes and reflections, sound governor; nine rounds of critics and measurements against a look reference |
| [10](10-painted-house/) | A hand-painted-style cottage with a curled orange tile roof, built by a Blender script from one reference picture, in a Three.js viewer | models, lighting | Source C1 on a stylized building, colour baked from code, Neutral tone mapping for painted hues, a see-through check for closed shells (the model is built locally, not redistributed) |
| [11](11-rain-lantern-shop/) | A rainy night on the Hoi An riverside: turmeric shophouses with yin-yang tile roofs and silk lanterns, a lantern-and-curio shop, an assembly-hall gate, sampans, a far-bank café; an intro overlay and things to touch | director, procedural, materials, lighting, animation | **Built by the autopilot loop** (five rounds, no user notes, `loop.mjs` decided), then three manual rounds on the user's notes; the recipe layer (16 recipes), page lifecycle gates, a blind judge that caught a regression the critics missed, screen-lock and camera-reach checks |
| [12](12-ink-wash-temple/) | Walk through a Chinese ink wash painting in first person: a temple on a mound, bamboo, a lake with boats, an old peach grove in blossom, a pine wood, misty karst ranges; ink black and greys, red only for the sun and the blossoms; breeze or still air, a zither in code, a Li Bai inscription and an original seal | director, procedural | A stylized look that is not lit: the scene pass writes ink data, a post pass paints it (world-anchored outlines, wet edges, bleed, paper); trees as screen-widened brush strokes on 3D skeletons, painted flowers on the twigs, far trees as impostors baked from near ones; ask for references of an unfamiliar subject, warn when notes arrive during a closed loop; a blind judge per change, and a shared texture changes every plant that uses it |
| [13](13-sunset-pass/) | A 2.5D action game in two levels as a pixel diorama: a golden-hour mountain road with a stone golem, then a moonlit garden whose Hedge Walk traps cannot be walked around and a Moss Warden; three skills first-in first-out (sword, bow, staff spells), power stacks, weaknesses and a weave bonus, all drawn in code | director, procedural, gameplay, animation, lighting, materials | The pixel diorama line in practice (texel-snapped orthographic camera, sharp-bilinear upscale, texel 3 px with zoom 1.25); balance several skill families with a measured reel table; positive controls for "can't happen" checks; bots gated on medians; a reference seen through another camera (the moon only as a reflection); level 2 built by the autopilot loop, which led to marginal gates in `loop.mjs` |
| [14](14-lantern-hill/) | A small playable hill village in the style of an old Soviet cut-out cartoon: a round ginger cat lights paper lanterns and collects fish from dusk to night, flat gouache with dry-brush marks, wobbly ink and film grain, painted lantern halos | director, procedural, animation, gameplay, lighting, audio | Five builders in an autopilot loop on the reorganised skills; every kind of object the layout places needs an owner for its mesh and a visible check; check that parts connect on the built geometry; warm-up must compile into the scene's render target and colour space; gait motion from the step phase, springs only for discrete events |
| [15](15-creekside-forge/) | A realistic blacksmith's shed on a forest creek at dusk in rain, the forge glowing; orbit, walk the bank with eye adaptation, inspect a hammered copper kettle, a Damascus knife, a crackle-glaze bowl, an opal ring and a flake-paint fuel tank; raymarched boulder, rain rings, Kelvin wake, caustics | director, materials, lighting, procedural | Six builders on disjoint files; the user's notes on a real GPU beat critics on half-scale stills; a raymarch hit rebuilt from a different entry point makes the surface swim; eye adaptation as metered exposure, never a fixed lift; sub-pixel flakes and chips vanish; critics shown last round's scores repeat them |
| [16](16-spiral-plaza/) | A sandstone plaza at dusk with a twisted brass-and-stone spire ray-marched among meshes, two cypress-and-lantern avenues to the horizon; a slider from golden hour to night, sky ramp mixed in OkLCh, hex-tiled paving, level of detail by projected pixels | director, procedural, lighting, materials | A closed autopilot loop with its tokens measured (one builder, four rounds) that survived three context compactions; a rounded intersection next to a twist breaks the distance bound, found only by a GPU property test of the whole field; a marched object among meshes must use the scene's own light terms, checked in clay across the slider; every acceptance check needs a switch that makes it fail |
| [17a](17a-cosmic-mobile/) | The hero of a landing page for an invented kids' app: a felt-and-oak baby mobile of planets, a moon and stars in a nursery dusk, headline and button in HTML, sections below, an SVG fallback, props for wind, spin, palette and pieces | director, procedural, materials, lighting | One scene for three uses (embedded, recorded, interactive); each piece swings at the rate its string length gives, checked in the page; DOM text captured at the canvas's time; a closed autopilot loop of three rounds where the blind judge and the score disagreed; a capture race that made every prop look dead |

One more scene was part of the work but is not published, because it depends on third-party model files: a realistic
broadleaf forest flight (scene 7b, light through the canopy from one shared opacity map). Its lessons are in the skills
and in the plugin [CHANGELOG.md](../CHANGELOG.md).

## Layout of a demo

Every demo lives in its own folder, `demos/<NN>-<short-name>/`:

```
index.html      the result page (the version the reviewer approved)
js/             page code, when it is split out of index.html
screenshot.jpg  the picture used in the README
assets/         every non-code file the page loads (models, textures, audio, data), kept apart from the page
README.md       brief, how to run (URL parameters, keys), file layout, measurements, credits
CHANGELOG.md    one section per review round, newest first:
                  Changes      what was built or changed in that round
                  Review       what the reviewer said, A/B result or scores
                  Skill updates  every change it caused in the skills, sub-skills included
                                 (scenewright-<skill> references/<file>.md §N, plugin version that shipped it)
```

Only the approved result is kept: intermediate rounds, screenshots, critic notes and A/B data stay in a local, git-ignored
workspace and are summarized in the demo's `CHANGELOG.md`. Third-party or user-supplied files that cannot be
redistributed are never committed; a demo that cannot run without them stays out of the repo. A demo that still runs
without them may be published: keep the files in a git-ignored folder under `assets/`, and give the download link and
the build command in the README (demo 08).

## Running a demo

Serve the folder over HTTP and open `index.html` (pages that use ES modules or load files do not work from `file://`):

```bash
cd demos/01-sky-flight-sunset
python3 -m http.server 8000
# open http://localhost:8000/
```

Most scenes accept `?hud=1` (fps and draw-call HUD) and `?seed=`; see each README for the full list. Performance targets
are for an integrated-GPU laptop at 1080p (the skills' `light` profile).
