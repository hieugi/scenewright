# 09 · Paper diorama

An endless pop-up paper world explored on foot. A small paper traveller walks through tiles (meadow, forest, river with
bridges, roads, lanes, cottages, ponds) that fold up out of a printed page as you approach, across six biomes blended at
their borders: **autumn farmland**, a **pine wood**, a **snowy hamlet**, a **desert with oases**, a **tropical rainforest**
(giant trees with buttress roots and layered crowns, lianas, banana, papaya, tree ferns, monstera, heliconia; narrow trails
and streams, no houses, ponds or lamps; parrots and toucans on the crowns by day, owls and bats at night, frogs; warm
showers and a pale green mist) and a **spring blossom wood** (cherry, peach and magnolia in blossom, young green trees,
forsythia and azalea, tulip and daisy beds; cottages, rivers and ponds with ducklings; lambs, rabbits, songbirds, bees;
blossom petals in the air and on the water, frequent light drizzle, butterflies when it is dry). It has a tilt-shift
lens, soft shadows tinted by the world, cut edges printed into every piece, a cream paper page under torn printed sheets,
grazing sheep and camels (sheep and chickens go in for the night), hens and roosters pecking on farm and village roads, a shy fox and white hares, ducks floating on ponds and rivers (bank ducks slide
into the water when you come close), paper scraps to collect, paper footsteps, a quiet piano loop, a day/night toggle with
lit windows, weather (drifting leaves, paper snow, rain; paper snow falls by itself in the snowy hamlet) and flocks of
folded-paper birds. Small details keep it lively: chimney smoke, a windmill with turning sails, haystacks, wells,
mailboxes, washing lines and bunting that flutter, wheelbarrows, skis, icicles, footprints in the snow, painted pots in
the desert and fireflies at night. Pop-up pieces fold flat: cottages collapse into the page as parallel-fold boxes, and trees and other slotted crosses lie flat the same way. Rivers and ponds can be waded (slower, the traveller sinks to the shins, ripple rings spread from each step; ducks
glide away from him), the frozen pond is walked on as ice. Everything is generated in code
(no image, model or audio files); the only external file is Three.js r170 from a CDN.

The idea of walking through a world that unfolds from paper comes from **papertrails** and **papercraft** by Shikhar; see
[Credits](#credits).

Built to test the scenewright v0.31.0 skills (later rounds on v0.32.x; round 9, the final one, adds the rainforest, the spring wood
and a control panel); it follows the light profile (integrated-GPU laptop, 1080p).

## Run

The page uses ES modules, so serve the folder over HTTP:

```bash
cd demos/09-paper-diorama
python3 -m http.server 8000
# open http://localhost:8000/
```

Controls: **WASD / arrows** walk (relative to the screen: W walks up the screen), **Shift** run, **click or tap** to walk there (routes around houses, trees and water),
**N** night, **R** weather (auto → clear → leaves → snow → rain → petals → drizzle → auto; W already walks north), **V** cycle views (hero / wide / close /
portrait), **M** sound on/off, **H** HUD. Sound starts on the first key or click.

**Control panel** (round 9, top right, a paper card; click its title to fold it away): **Land** buttons for the six biomes
reopen the page with the land in the hash, `#<name>` (other parameters kept, start-position parameters dropped; the hash survives hosts that strip query strings, such as a shared artifact link); the panel starts folded on screens narrower than 640 px; **Day / Night**, **Weather**
(auto and every mode), **Run** (Shift inverts it) and the **views** act live. It never takes keyboard focus (WASD keeps
working) and clicks on it never walk the traveller. Hidden under `?manual` unless `?panel=1`; `?panel=0` hides it.

| Parameter | Meaning |
|---|---|
| `?seed=<text>` | world seed (default `meadow`); progress is saved per seed in `localStorage` |
| `?q=low\|med\|high` | quality: DPR 1 / 1.25 / 2, shadow map 1024 / 2048 / 2048, tilt-shift taps 14 / 14 / 24 (default `low`) |
| `?hud=1` | fps, p95, longest frame, hitches, resolution, draw calls, triangles, tiles, creatures, scraps |
| `?view=hero\|wide\|close\|portrait` | camera preset (`portrait`: close and high, for checking the traveller) |
| `?weather=auto\|clear\|leaves\|snow\|rain\|petals\|drizzle` | weather (default `auto`: paper snow in the snowy hamlet; pine and rainforest showers and spring drizzle on seeded schedules (rainforest showers and the spring drizzle come in the second half of each window, so a visit starts dry); blossom petals in the spring wood otherwise; rain and snow soften the key light) |
| `?biome=farm\|pine\|snow\|desert\|jungle\|spring` or `#<name>` | start in the nearest site of that biome (the hash wins; the control panel's Land buttons set the hash) |
| `?panel=0\|1` | hide / force the control panel (default: shown, hidden under `?manual`) |
| `?drizzle=1` | review: the spring wood starts in a drizzle |
| `?start=river\|pond\|village` | start next to a river (the scripted walk wades across), a pond (wades in past the bank ducks), or standing on a village road (street lamps; use with `?night=1`) |
| `?lineup=1` | review aid: one of each kind of the start biome (farmland: hen and rooster too) stands in a row beside the traveller, to judge sizes (use with `?biome=` and `?view=close`) |
| `?refl=0` | turn the water reflections off (A/B; the mirror pass is skipped) |
| `?pinerain=1` | review: the pine wood starts in a shower (otherwise showers come on a seeded schedule) |
| `?sightcut=0` | turn off the cut-out of pieces between the camera and the traveller (A/B) |
| `?bfly=1` | review: open every butterfly cluster's window (normally butterflies show only now and then) |
| `?foldtest=1` | review: the nearest cottage (and the nearest tree tile, if the cottage tile has none) folds flat at 3 s and rises again at 6 s, repeating |
| `?reel=tour\|turn\|spin\|north` | scripted walk under `?manual` (`turn`: N, E, S, W 3 s each; `spin`: the same, 0.8 s each) |
| `?night=1` | start at night |
| `?flock=<s>` | review: start a bird flock crossing at that time (e.g. `-6` to have one overhead at once) |
| `?newgame` | wipe the save for this seed; `?save=1` allows saving under `?manual` |
| `?manual=1` | no self-running loop; `window.__renderAt(t, warm)` renders the scripted walk at time `t` |
| `?check=1` | `window.__check()`: errors, `info.render`, WFC and reveal stats, `cards` (intersecting card pairs over 32×32 tiles: must be 0), `life`, `traveller`, `gameplay` |
| `?clay=1` | grey clay surfaces, light and shadows kept |
| `?diag=key` / `?diag=coc` / `?diag=refl` | key light only (every shadow must show) / tilt-shift blur radius (red near, green far) / the water mirror alone on the ground prints |

## Files

| Path | Contents |
|---|---|
| `index.html` | page, import map (three@0.170.0) |
| `js/main.js` | renderer, lights, day/night, input, camera, fixed-step loop, save, page contract |
| `js/world.js` | WFC tile set with biome weights, flat pop-up folds (cards on their hinge, cottages as parallel-fold boxes), small animated details, what stands on each tile per biome, card batches, fold-up reveal (hinge springs), walk field, rivers and ponds (both wadeable), the size table `RATIO` (every kind as a ratio of the hero's height) |
| `js/biomes.js` | biome field over six biomes (warped Voronoi, fixed sites around the start, a buffer biome between clashing pairs: pine/desert, rainforest/snow, spring/desert), two ground weight textures, look (incl. mist) and flora per biome, soft WFC weights |
| `js/prints.js` | every printed card drawn in code into one 2048×4864 canvas atlas (19 rows of 256 px; cut edge printed into the art), incl. rainforest trails and streams |
| `js/look.js` | water prints (ripple strokes along the flow, planar reflections), glowing firefly dots, card material (fibre, wrap, shadow leak, back light, lit windows; a batched variant with a per-instance atlas rect and its shadow material), ground (cream page + torn biome sheets), ripple rings, tilt-shift post |
| `js/actors.js` | traveller (a puppet of folded paper boxes that turns toward where it walks), creatures (incl. floating and bank ducks), paper scraps |
| `js/waterlife.js` | round 8: leaves and snowflakes drifting with the current (they follow the same flow frame as the water strokes); paper butterflies by day, round 8b: only now and then at the biggest flower clusters, six wing tints, wingspans 0.18–0.38 H |
| `js/life.js` | weather bits, bird flocks (one flock at a time, every 60-90 s), chimney smoke and fireflies, pure functions of time (four draw calls) |
| `js/audio.js` | grain paper sounds, felt piano, chord-tuned chimes, round 9 biome voices (spring birdsong, jungle calls and insect chirr, owl hoots at night), all through the event governor |
| `js/lib/` | unchanged copies of the scenewright v0.31.0 templates (`wfc.js`, `paper.js`, `stylized-look.js`, `follow-camera.js`, `sfx-governor.js`, `motion-feel.js`, `game-core.js`) |

## Measurements (dev machine, 960×540, `measure.mjs`)

Round 6. Day, `--target` the look reference, a papertrails frame (target: lumaP50 0.504, satMean 0.69, flat 36 %, edge density 0.100):

| Frame | lumaP50 | satMean | flat % | edge density | local contrast |
|---|---|---|---|---|---|
| farm, t = 1.5 s (`?biome=farm`) | 0.525 | 0.70 | 47 | 0.084 | 0.085 |
| pine, t = 1.5 s | 0.487 | 0.60 | 54 | 0.068 | 0.084 |
| snow, t = 1.5 s | 0.648 | 0.25 | 40 | 0.097 | 0.110 |
| desert, t = 1.5 s | 0.593 | 0.67 | 41 | 0.085 | 0.094 |

Night, `--profile night --target` its night frame (target: lumaP5 0.024, lumaP50 0.234, lumaP95 0.59, satMean
0.42, shadow #0D0B10, warm highlights 0.084, corner/centre 0.24):

| Frame | lumaP5 / P50 / P95 | satMean | shadow | highlight warmth | corner/centre |
|---|---|---|---|---|---|
| farm | 0.027 / 0.218 / 0.588 | 0.35 | #160C18 | 0.097 | 0.59 |
| pine | 0.008 / 0.133 / 0.422 | 0.37 | #080214 | 0.048 | 0.76 |
| snow | 0.019 / 0.151 / 0.551 | 0.39 | #0D081A | 0.046 | 0.29 |
| desert | 0.022 / 0.143 / 0.304 | 0.24 | #0E0716 | 0.028 | 0.35 |

Snow and desert differ from the day target by design; pine, snow and desert nights have fewer practicals than the
village, so they sit darker than the target's village night. Scene cost: 21 draw calls (scene pass incl. shadow map,
plus 1 post pass), ~9.0 k triangles, 10 shader programs. At night the paper shader loops over the 12 nearest light pools
(about 12 × (length + 2 exp + smoothstep) per fragment, skipped by day through a uniform branch). Cards: 0 intersecting
pairs over 32×32 tiles (17.9 k cards); 0 pine/desert borders. Walk 1.0 units/s at 3.1 steps/s; wading at half speed.
Rounds 2–5 measured 60 fps on the laptop; round 6 widens the night pools (8 → 12), so **re-measure fps at night** with
`?hud=1&night=1` (the dev machine renders in software). MSAA 4× on every quality level.

Round 7: 24–30 draw calls (+ smoke, fireflies, footprints), ~7.8–12.8 k triangles, 12 programs; flicker on a still
camera (480×270, mean per-pixel σ over 10 frames) day 0.00382 → 0.00028, night pixels with σ > 0.04: 796 → 52. Day and
night numbers per biome: `CHANGELOG.md` round 7.

Round 8: scene pass 24–37 draw calls (village roads with lamps are the highest), plus the water mirror pass when open
water is within ~6 tiles: 11–15 calls at a quarter of the pixels (half-res), refreshed every other frame in live play, so
about +6–8 calls per frame on average; 14 programs. Flicker on a still river (480×270, 10 frames): mean σ 0.00027 with
reflections, 0.00028 without (round 7 still day: 0.00028), so the flowing strokes do not read as flicker. Cards: 0
intersecting pairs. Day farmland vs the reference: flat 45 %, edge density 0.090, local contrast 0.086 (round 7:
46 / 0.086 / 0.084). Night farmland vs its night frame: P5/P50/P95 0.044 / 0.224 / 0.658, shadow #1B0E18. Round 8
adds a mirror pass and more lamps: **re-measure fps** near water and on a village road at night.

Round 9 (final): day, `--target` the day reference; night, `--profile night --target` its night frame:

| Frame (t = 1.5 s) | lumaP50 | satMean | flat % | edge density | local contrast | draw calls |
|---|---|---|---|---|---|---|
| farm | 0.518 | 0.70 | 46 | 0.087 | 0.084 | 26 |
| pine | 0.442 | 0.62 | 53 | 0.067 | 0.077 | 33 |
| snow | 0.635 | 0.23 | 41 | 0.094 | 0.107 | 31 |
| desert | 0.567 | 0.66 | 43 | 0.082 | 0.091 | 31 |
| rainforest | 0.403 | 0.76 | 44 | 0.075 | 0.084 | 27 |
| spring | 0.607 | 0.43 | 55 | 0.071 | 0.083 | 37 |

| Night | P5 / P50 / P95 | shadow | corner/centre |
|---|---|---|---|
| farm | 0.033 / 0.175 / 0.517 | #180B17 | 0.39 |
| pine (in a shower) | 0.007 / 0.084 / 0.291 | #060112 | 0.24 |
| snow | 0.020 / 0.127 / 0.488 | #0C071B | 0.25 |
| desert | 0.037 / 0.158 / 0.347 | #140B17 | 0.28 |
| rainforest | 0.008 / 0.074 / 0.213 | #060112 | 0.37 |
| spring | 0.035 / 0.191 / 0.469 | #160C1E | 0.38 |

The rainforest night is deliberately the darkest (no lamps: the lantern, fireflies, owls' eyes, moonlit mist). Draw calls:
scene pass incl. shadow map (+1 post pass, + the water mirror pass near water); 30 at the rainforest night, 38 at a
spring pond with ducklings. Cards: 0 intersecting pairs over 32×32 tiles (18.5 k); 0 clashing biome borders; 0 lamps
and 0 houses on rainforest tiles. **Re-measure fps** in the spring wood near water (the busiest frame).

## Credits

Thanks to Shikhar for [papertrails](https://github.com/xikhar/papertrails) and
[papercraft](https://github.com/xikhar/papercraft) (MIT License, © 2026 Shikhar), where the idea of this demo comes from.
Some techniques, numbers and template code are adapted from them: chunked tiles, the paper surface, ambient life, the
traveller's way of moving, the night light, the water strokes and the flat pop-up fold; the files say where. The six
lands, the printed art and the rest of the code are this demo's own. Notice: [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

Three.js r170 (MIT) is loaded from jsDelivr.
