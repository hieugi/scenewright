# Changelog — demo 12, Ink wash world

Newest first. Steps 1–2 were manual rounds; the expansion step ran as a closed autopilot loop.

## Round 19 — no striped snakes, no clones; a real inscription and seal (scenewright v0.36.2)

- **User:** the twisted trunks of round 18 looked worse than the round before: the twist drew striped lines coiling
  round the trunk like snakes, not an ink painting; the peach trees looked like clones. Fix it, or roll part of the code
  back. The seal looked good but its characters meant nothing: find an ink painting with peach and pine, copy its seal
  into code, and add a short poem in a free Chinese calligraphy font (Li Bai or similar, on peach and pine).
- **Trunks:** the two spiral grain strokes were removed (with screen-widened strokes in round 18 they always showed at
  full width and read as the striped snakes); a single darker stroke runs along one side of the trunk instead, as in
  round 16. The trunk's path keeps its bends.
- **Clones:** each tree picks a manner — leaning, upright, reclining (a long level stretch) or twin (a second trunk from
  the same foot, tested against the first) — and its height (±30 %), thickness, number of limbs (2–4), reach and how
  heavily it flowers vary per tree.
- **Seal:** not copied. A seal is a real painter's mark (a name or a studio name), so copying one from an existing
  painting would put that painter's mark on this picture. Cut instead: an original leisure seal, white characters in
  cinnabar, 别有天地 ("a world apart"), read right column first, from the inscribed poem.
- **Inscription:** Li Bai, *Question and answer in the mountains*, the last two lines: 桃花流水杳然去，别有天地非人间
  ("peach blossom on the flowing water goes far away; here is a world apart, not the world of men"), in two vertical
  columns at the right with 李白句, above the seal; Ma Shan Zheng (SIL OFL 1.1) from Fontsource. The font has no glyphs
  for 窅, 別, 間 (its unicode-range lists them, but they render as boxes): the common variant 杳 and simplified 别, 间
  are used. The poem has peach blossom and mountains, not pine.
- **Second pass (after a critic):** the critic still saw stripes (the round-18 bark texture, smoothed bristles running
  the whole length of the stroke, coiled round a winding trunk like the spiral strokes did) and some trees alike;
  inscription and seal 5/10, both lost where a dark trunk stood behind them.
  - Bark texture: one even wash with short dry breaks; the breaks are value noise along each bristle (a product of
    sines drew a regular lattice that read as zigzag stripes on a trunk close to the eye).
  - Per tree: flower size, red strength, trunk ink and the number of knots vary as well as the manner.
  - A pale patch of paper behind the inscription and behind the seal (wider than the seal, soft rim), above the
    painting and below the text, so a dark trunk behind them never makes them unreadable.
- **Review:** blind pairs (judge saw A/B only): the grove against round 17 → round 19 (trunks round 19, variety round
  17); round 19 first pass against second pass → second pass on trunks, variety and painting; the north-west view →
  second pass. Gates: no errors, 494 objects painted, red only from the sun and the blossoms, 95 calls and 271 k
  triangles in the grove view, limbs tested 341 / rerouted 73 / dropped 0, music max gap 0.75 s.
- **Third pass (user):** the trunks looked worse than before, and pine and peach had changed together. They share
  one bark texture (pine trunk, peach trunk, roots and main limbs), so the fix for the peach also repainted the pines.
  The stroke atlas is the round-17 one again, for both. The user: brush, ink and paper make strokes of uneven darkness,
  and round 17 had that; the even wash of this round read as a tube. The snakes of round 18 came from the smoothed
  bristles and the spiral strokes, not from the streaks.
  - Tried and dropped: a pine bark of its own (staggered plates of bark with broken cracks, three bands along the
    trunk). The user judged it wrong for a pine; the pine trunk is the round-17 one, second stroke included.
- **Skill updates:** none this round (v0.36.2 stays). Not yet in the skills: a stroke texture for a thick winding
  stroke (a trunk) must not be smoothed into continuous bands, and an even wash loses the brush: keep the hard
  bristles and the dark / pale load. A texture shared by several plants changes all of them: check every user of it
  after a change. Text and seals over a moving 3D picture need a paper patch of their own.

## Round 18 — P2 (folded, banded strokes) and P4 (limbs through limbs) (scenewright v0.36.2)

- **User:** fix P2 and P4 from round 17.
- **P2, folds:** the brush ribbon was widened in 3D along cross(tangent, view), which turns over where a limb bends hard
  or points at the eye. Strokes are now widened **on the screen**, perpendicular to the projected centreline, by a
  width in pixels (never under 2.2 px), so a stroke cannot roll over. The bake of the far impostors sets its own
  viewport for this.
- **P2, bands:** a zoomed crop showed the stair-stepped blocks were in the bark stroke texture, not the geometry: 16 hard
  bristle columns and dry streaks switched on and off. Bristles now blend into each other across the stroke and dry
  streaks fade in and out. Also: knots smaller, softer and greyer; the hollow a soft wash; root tips dive into the
  ground; limbs narrower where they leave the trunk (a square limb end poked out as a pointed flap); ground ink pools
  fade before the edge of their quad (their dry drags were cut by it into ruled lines).
- **P4:** an occupancy grid shared by the whole grove; every limb (and first-level branch) is tested against trunks and
  limbs already grown, its own tree's and its neighbours'; it grows another way up to six times, then shorter, then
  (first-level branches) not at all. New gate `limbCollisions`: 332 limbs tested, 64 rerouted, 0 dropped, 0 main limbs
  left touching.
- **Critic:** P2 partly (bands now read as bark grain; flaps at limb joints remained, then narrowed), P4 "yes" in stills
  — the 3D test finds no touching limbs, so what remains are limbs that cross in the picture at different depths;
  black blobs mostly gone; ground streaks partly. Ancient tree 4, trunk 4, limbs 3 (round 17 critic: 3 / 4 / 3).
- **Blind judge:** each step of the round beat the one before it in every view compared (trunk crop, grove,
  north-west) up to the smoothed bark; the last pass (narrower limb bases, faded pool edges) is the same as the one
  before it in the grove and slightly worse in the trunk crop (low confidence: "more blocky banded shading"); it was
  kept because it removes the two artefacts the critic named (pointed flaps at limb joints, ruled cuts on the ground).
- **Caught on the way:** a comment inserted in the middle of a code line swallowed the rest of the line; `node --check`
  did not catch it (the trap of `verify.md` §1, demo 11); only loading the page did.

## Round 17 — the whole grove as old, bonsai-like peach trees (scenewright v0.36.2)

- **User:** asked whether more bend and twist in trunks and limbs, an old bonsai-like peach, would cost more (answer:
  almost nothing — the bends are where the skeleton's points go, only tight bends need more samples, a few hundred
  vertices per tree; the far impostors are baked once), then asked for the whole grove in that manner.
- **Changes:**
  - Trunk: short and thick (1.7–2.5 m before the limbs), it winds round as it climbs with one nearly level stretch and
    rises again; 60 samples instead of 36; two strokes spiral round it as twisted grain; a swollen foot; burls, knots,
    moss and a dark hollow as ink dots; a broken stub with a ragged end.
  - Limbs: two or three long winding limbs in seven bends that reach out rather than up, plus a leader; every limb end
    tapers to a point in its last 15 %.
  - **Trees inside the walkable area keep their limbs above eye height** (taller trunk, limbs from 78 % of the trunk,
    rising at least 0.12): otherwise the viewer walked through level limbs at 1–2 m. New gate `limbsAtEye`: stroke
    samples of walkable-grove trees between 0.4 and 1.9 m high, more than 1 m from their base, inside the bound — 13
    (the leaning trunks themselves), was several hundred with level limbs.
  - Flowers in clusters of two or three at the twig's nodes with dark twig between them.
- **Critic (first pass):** ancient 3, trunk 4, limbs 3, blossom on branch 5; seven defects P1–P7. Worked: P1 walkable
  trees looked young (thicker trunks tried), P3 blunt limb ends (fixed: tapered), P5 roots like flat boards (shorter
  arched roots tried), P6 flowers like stickers (fixed: clusters at nodes). Not done: P2 ribbons fold where a limb crosses
  the trunk and show stair-stepped bands, P4 limbs pass through each other (needs a collision test while growing), P7.
- **Blind judge:** the old trees beat round 16's in both views ("thick twisting trunks, hard bends, a swollen knotted
  foot"); the thicker trunks and new roots of the second pass lost to the first (they magnified the ribbon folds and
  read as boards) and were reverted; the delivered pass (first-pass trunks and roots, tapered tips, clustered flowers)
  is split against the first pass (grove slightly worse, north-west better, both low confidence).
- **Gates:** no page errors; up to 103 draw calls, 304 k triangles in the grove view; everything painted after the
  opening; red only from the sun, blossoms and petals.
- **The main remaining artefact** is P2: the camera-facing brush ribbons fold and band on thick, sharply bent trunks.
  Fixing it means building trunk strokes with a frame that does not roll, or drawing the thickest parts differently.

## Round 16 — the sun, the islet, turning round, no smoke, music (scenewright v0.36.2)

- **User:** the sun had clear cuts at its rim, as if a square cut off the soft edge; the islet under the far pavilion
  had vanished (bare white); the camera could not turn a full circle, it stopped somewhere behind; remove the smoke
  from the incense burner; add music.
- **Causes and fixes:**
  - **Sun:** the wet halo reached past the quad it was drawn on, so the quad's square edges cut it; the quad is now 1.7×
    the disc. The sun is also blended now (its opaque halo had painted paper over the hills behind it).
  - **Islet:** it shared the cliffs' material, which fades everything below 4 m to paper, and the mound is about 4 m
    high; it has its own material now.
  - **Turning:** most likely the view was turned by dragging (without pointer lock), which stopped at the window edge
    after about 240°. One drag across the window now turns a full circle; **Q / E** turn as well (arrows already did).
  - **Smoke** removed.
  - **Music** (`js/audio.js`, all generated): a zither in the pentatonic gong mode (D, E, F♯, A, B over three octaves),
    strings rendered once by Karplus–Strong, played in slow phrases of 3–7 mostly stepwise notes with left-hand pitch
    bends, now and then a quick run or a low note beneath, then rests of 3–8 s; a soft hall reverb; a quiet wind bed of
    brown noise through a moving band-pass, its level following the breeze. Starts on the first click or key; **M**
    mutes.
- **Gates:** no page errors; the audio starts on a key press with no errors; everything painted after the opening; red
  only from the sun, blossoms and petals.
- **User note after the round:** the music was slow and broken up. Cause: phrases of 3–7 slow notes (0.45–1.2 s each)
  followed by 3–8 s of silence, and the scheduler ran from the render loop. Rewritten: 80 bpm in eighth notes, phrases
  of 8–14 notes with a breath of one to three beats, a low arpeggio (root, fifth, octave) under it that never stops, a
  glissando sweep every third phrase, longer-ringing strings, and a timer that schedules 1.5 s ahead of the audio clock.
  Measured over 30 s: 103 notes, longest gap between notes 0.75 s (was up to 8 s).

## Round 15 — painted once on load; the critics' list worked through (scenewright v0.36.2)

- **User:** asked whether painting and withdrawing by distance costs performance and chose to drop it: paint the whole
  picture once when the page has loaded. And: "this time do the critics' list; for several rounds you have not".
  That was true — rounds 10–14 followed the user's notes and logged the critics' defects without working them.
- **Cost answer:** the distance manager itself is tiny (a loop over ~460 objects and an 8 KB texture upload per
  frame); the real cost was the noise in every fragment shader that decides how far a stroke has been painted, which
  ran even when everything was painted.
- **Changes (reveal):** everything is brushed in once during the opening; afterwards the shaders skip the reveal noise
  (`p = 1`), and nothing is uploaded per frame. The one distance rule kept: shrubs and dry ground marks fade out within
  4–8 m of the viewer (the user found them scribble-like up close), in their own shader, with no state.
- **Changes (critics' list from round 14, D1–D7 and W1–W4):**
  - D1 trunks: bark streaks repeat every 9 widths (was 4.5) and are softer; broad swells instead of ripples; stroke
    edges cut at a lower alpha.
  - D2 flowers: sizes vary 0.6–1.6×; a red heart and dark-red stamens instead of a black star.
  - D3 / W3 ground: faint blotchy washes over the paper; an ink pool at the foot of every rock as well as every tree;
    the pools stay at any distance (only shrubs and ground marks fade close up).
  - D4 rocks: faceted planes, stronger texture strokes, a wider value range.
  - D5 pines: flatter tiers, dark cores with pale rims.
  - D6 mountains: fewer outlines, more of them dissolves into the paper, a higher mist band at their feet.
  - D7 / W4 east view: the foreground rock smaller and moved out of the corner; the view turned so the boat sits inside
    the frame.
  - W1 breeze: larger sway on branch tips, pine tops, grass and reeds; far cards sway up to 1.6–1.7 m at the top.
- **Verification of the list (fresh critic, after the fixes):** D7 gone; D1–D6 all "partly" (still visible, less so);
  W1 and W2 partly, W3 partly. Overall 4–5.
- **Blind judge vs round 14:** grove better (darker ink pools at the roots); north-west better at first (more mist), then
  round 14 slightly after the second pass; temple the same; lake: round 14 preferred (its larger ink-stroked foreground
  rock), a trade-off against the critics' D7.
- **Gates:** no page errors; up to 104 draw calls, 281 k triangles in the front view; all 495 objects painted after the
  opening and the reveal stops; red only from the sun, blossoms and petals; still air 14 pixels change in 1 s, breeze
  about 83 000. Blank paper: front 42 %, east 64 %, south 53 %, north-west 39 % (just under the 40 % gate), grove 34 %
  (gate 30 %), bamboo view 30 % (under 40 % since the view was reframed on the temple in round 8).
- **What this approach does not get past:** trunks are brush-textured ribbons along 3D skeletons and still read partly
  as 3D; flowers at a distance still read as repeated stamps; the ground is paper by design and stays mostly blank.

## Round 14 — the outer half of each twig in bud; no gap between near and far woods (scenewright v0.36.2)

- **User:** fix what the critics flagged; the outer half of each twig should be buds and half-open flowers (open flowers
  still too many); more near peach trees just outside the bound, because near trees inside and far trees outside left
  an empty band between the two layers; the same for the pine wood.
- **Changes:**
  - The outer half of every twig is buds and half-open flowers (the last 18 %: 70 % buds, the rest half open; from 50 %
    to 82 %: 25 % buds, 62 % half open, 13 % open); open flowers only on the inner half.
  - **A ring of 3D trees outside the bound**, painted once and kept (so it never leaves a gap whichever side the viewer
    stands on): 16 peach trees from 1 to 16 m past the bound in the grove's corner (was 6, up to 9 m), and 12 pines (a
    third with a twin trunk) from 2 to 15 m past the bound all round, except the grove's corner and the water.
  - A middle band of 18 far pine cards 14–30 m past the bound; the far peach impostors start a little further out,
    behind the 3D ring.
  - Twigs never thinner than 2.2 px on screen (they aliased at 1.6 px).
- **Critics:** ink fidelity peach 5, **blossom 6** (the best so far), pine 4, far forest 4, overall 5, west 6;
  composition 6, life 4, breeze 4, logic 4.
- **Blind judge vs round 13:** the grove better (more distinct flowers and buds along the outer twigs); the north-west
  better ("round 13 has a clear empty white gap between the pines and the far rocks"); the front worse (low confidence:
  sparser, fainter blossom, the cost of more buds). After the middle band was added the north-west was judged again and
  won ("one continuous band of pines and peach trees from the near trees out to a far forest that fades into mist").
- **Gates:** no page errors; up to 100 draw calls, 282 k triangles in the front view (budget 500 k); red only from the
  sun, blossoms and petals; still air 9 pixels change in 1 s, breeze about 55 000; reveal steady on the tour.
- **Still flagged:** trunks read as extruded bark (stair-stepped edges); flowers still look like stamps from a distance;
  bare ground and plastic rocks; pines as needle lollipops; flat mountain slabs; breeze small in stills.

## Round 13 — buds and half-open flowers at the tips, denser blossom, mist over the far grove (scenewright v0.36.2)

- **User:** fix what the critics flagged; mist over the far peach forest (the far pines had it, the far peaches did not);
  to look real, the outer third of each twig should be buds and half-open flowers, there were too many open flowers,
  and the blossom was a little sparse.
- **Changes:**
  - The outer third of every twig is buds and half-open flowers (the last 14 %: 70 % buds, the rest half open; the 19 %
    before it: 30 % buds, 55 % half open, 15 % open); open flowers further in; about 50 % more flowers (a spot every
    11 cm instead of 16 cm, higher chance per spot, two flowers at 40 % of spots).
  - Mist banks over the far peach forest, the impostors take some ground mist again (their trunks still show).
  - Six baked far-peach variants instead of four; grass at the feet of the grove trees; branch tips sway further in the
    breeze.
- **Critics:** ink fidelity peach 5, blossom 5, pine 4, far forest 4, overall 5, west and north-west 6 (judged on a
  full-size 1080p frame this time; the best scores of the demo); composition 6, life 4, breeze 4, logic 5.
- **Blind judge vs round 12:** north-west better (denser clusters, far forest fading softly into mist); the grove about
  the same (low confidence for round 12); the blossom close-up worse ("more flowers but they blur into a pink haze").
  Denser blossom was the user's request, so it stays; the close-up crop is from a 1280 px frame.
- **Gates:** no page errors; up to 100 draw calls, 230 k triangles in the front view; red only from the sun, blossoms
  and petals; still air 29 pixels change in 1 s, breeze about 44 000; reveal steady on the tour.
- **Still flagged:** trunks read as 3D cylinders with a striped texture; twigs aliased at constant width; far forest
  wants more wash layering; ground blank, rocks plastic; karst edges hard; breeze sway small in stills.

## Round 12 — painted flowers on the twigs; flowers in front of the branches; petals on the ground (scenewright v0.36.2)

- **User:** the round 11 variants were not pretty, "a squirming mass of coloured dots", while the references show each
  stage clearly on the branch; close up the flowers looked like a layer *under* the branches. Asked whether drawing
  real flowers attached to the twigs would cost more (answer: no, fewer and larger flowers are lighter than the dot
  clouds), and asked for petals fallen under the far trees and for fallen petals that look like the petals in the air
  and on the water.
- **Cause of "flowers under the branches":** the blossom dots wrote no depth, so the outline pass still saw the branches
  behind them and drew their lines across the flowers, and the ink-bleed pass pulled the branches' black into the
  flowers' pixels.
- **Changes:**
  - **A painted flower atlas** (Canvas 2D, 16 cells): three buds (a closed teardrop on its calyx, one loosening),
    three half-open cups with stamen tips, four open flowers face-on (five notched petals, deeper at the base, a wet
    edge, a red heart, stamens with dark tips), two seen from the side (a fan, stamens rising), two from behind (paler
    petals over a dark star calyx and stalk), two single petals.
  - **Flowers on short stalks along the twigs**, about 150–250 per tree: buds at the tips, half-open flowers behind
    them, open flowers further in (face-on 55 %, side 25 %, back 20 %); pale, pink and deep red; each a quad that faces
    the eye with its base turned toward the twig; it writes depth, draws after the branch strokes, and the post pass
    keeps black ink (outline, bleed, wet-in-wet spread) off red pixels.
  - **Fallen petals** use the atlas petal: 110 under each near tree, 34 under each far tree, facing the eye and squashed
    like the petals afloat (flat quads on the ground read as slivers).
  - The far impostors are baked with the same flowers.
- **Critics:** ink fidelity peach 4, blossom 4, pine 3, far forest 3, overall 4; composition 6, life 4, breeze 4,
  logic 5.
- **Blind judge:** blossom close-up better than round 10 for the first time ("sparse dark crooked twigs with small pink
  flowers standing apart and paper showing between them, plus buds at the tips"); the grove better than round 11
  ("distinct blossoms set along dark twigs"); the north-west view first worse than round 11 (fewer flowers, no petals
  visible on the ground); after the ground petals were made visible the judge preferred round 12 there too ("distinct
  five-petal flowers spread along dark crooked twigs").
- **Gates:** no page errors; up to 96 draw calls, 205 k triangles; red only from the sun, blossoms and petals; still air
  29 pixels change in 1 s, breeze about 31 000; reveal steady on the tour with the opening painting.
- **Still flagged:** branch sway reads small in stills; trunks still partly read as tubes; bare white ground; the far
  forest and far pines still look cloned at some distances; rocks shaded.

## Round 11 — flower stages and views; the far trees stand on their feet (scenewright v0.36.2)

- **User:** the far peach trees were still sunk half into the ground (no trunks, a hedge, as the critic said); and why
  the blossom still was not right: it lacked the variants of a peach flower — buds, half-open flowers and side views.
  On a twig a few buds sit at the tip, then half-open flowers, then full bloom; open flowers are seen face-on, from the
  side, or from behind (the calyx).
- **Cause of the sunk trees:** the impostors were baked with the ground mist on (the bake camera stood at the tree's
  height, so the lowest 1.4 m of trunk fell inside the mist and baked as bare paper), and the bake frustum was offset
  so the trunk's foot fell outside the texture. Fixed: mist off while baking, bake frustum from the tree's foot.
- **Changes:**
  - Five new blossom kinds in the dot shader: bud (a closed teardrop on a dark calyx), half open (three cupped petals
    over the calyx), open from the side (a squashed fan, stamens up), open from behind (paler petals, a dark star calyx),
    and the face-on flower (petals with deep clefts, a dark heart, stamen rays and a ring of stamen dots, crisp edges).
  - Order along each twig: buds near the tip, half-open flowers before them, full bloom further in, in all three views;
    flowers stand apart with paper between them (1–3 per spot, few washes); red bleeds less so the petal shapes hold.
  - Branch sway brought back to a light breeze (tips move tens of centimetres; round 10's gain made branches swing
    metres and read as "blossom changing" between frames).
  - Far forest: 72 impostor trees (was 46) spread over several rows in depth, mirrored and stretched so no two match;
    far pine cards mirrored, tilted, varied in size and jittered off any grid, their feet in the mist.
- **Critics** (on the intermediate build): ink fidelity peach 4, blossom 3, pine 4, far forest 4, overall 4.5;
  composition 6, life 4, breeze 4, logic 5.
- **Blind judge:** the grove and the north-west view better than round 10 ("separate trees with trunks standing on the
  ground"; round 10's far trees read as a hedge); the first blossom close-up worse (blurry merged blobs), answered with
  the crisper, separated flowers above and judged again: the grove view now beats the intermediate build, but in the
  blossom close-up the judge still slightly prefers round 10 ("both are still crowded clusters"). The stages and views
  stay (the user asked for them); thinning the clusters further is the open item.
- **Gates:** no page errors; up to 80 draw calls, 181 k triangles; red only from the sun, blossoms and petals; still air
  29 pixels change in 1 s, breeze about 30 000; reveal steady on the tour with the opening painting.

## Round 10 — blossom along the branches, petals on the ground, a peach forest that sways (scenewright v0.36.2)

- **User (with four blossom references):** fallen blossoms under the trees should be single petals; the far peach trees
  were sunk half into the ground (only the crowns showed); there should be many more of them (a peach forest); far
  2D peaches and pines should sway; the blossom still was not what the user wanted — it should look like the references.
- **Observed in the new references:** the blossom is not a cloud of dots: five-petal flowers (pink, deep red, a few
  nearly white) sit along the dark crooked branches and thin twigs, each with a dark heart and stamen rays; buds as dark
  red dots at the twig ends; the branch structure stays clearly visible; a pale wash only here and there; loose petals.
- **Changes:**
  - Blossom rebuilt: a third level of thin twigs; flowers placed along every branch and twig (2–4 per spot, several
    times a twig's width), five rounded petals with a dark heart and stamen rays, 55 % pink, 33 % deep red, 12 % nearly
    white; buds at the twig ends; a few pale washes. Far fewer points than the old clouds.
  - Under the trees: single fallen petals (a notched oval, turned at random) instead of whole flowers.
  - Far forest: 46 impostor trees (was 16), larger, spread in depth; their trunks show (the ground mist no longer
    swallows them, the foot fade is short); sway on far peach cards 0.7 m and on far pine cards 0.55 m at the top (was
    0.25 / 0.2, too small to see at 30–60 m).
- **Critics:** ink fidelity peach 4, blossom 3, pine 4, far forest 3, overall 4 (the critic, looking at the whole sheet,
  saw "uniform dots, no five-petal heads"); composition 6, life 5, still 6, breeze 5, logic 4.
- **Blind judge vs round 9:** all three views better: grove ("distinct five-petal clusters on dark crooked branches,
  dark centres readable"), north-west ("a peach forest in the distance among the pines"), front ("crisp five-petal
  blossoms on visible branch structure"). The judge sees each pair at a larger size than the critic's six-view sheet;
  the pairwise verdict is the stronger evidence.
- **Gates:** no page errors; up to 85 draw calls, 182 k triangles; red only from the sun, blossoms and petals; still air
  20 pixels change in 1 s, breeze about 42 000; reveal steady on the tour with the opening painting.
- **Still flagged:** far pine cards look like a sticker row (same silhouette, even spacing); the far peach forest reads
  as a hedge strip without visible trunks at some distances; bare white ground; rocks and the boat shaded; the bamboo
  view's white slope.

## Round 9 — far grove from real trees, blossom as ink and flower, mountain ridges (scenewright v0.36.2)

- **User:** would far peach trees as good as the near ones, in 2D, swaying and letting a few petals go, cost more? The
  far peaches still looked fake and stood near the bound, so walking up to them showed it. The blossom masses did not
  yet have the painting's freedom (at once ink dabs and flowers); petals on the water were too many on the pine side;
  improve the far mountains as the critics said.
- **Answer on cost:** almost nothing per frame. The far trees are **impostors baked from real 3D trees** at load: four
  peach trees (the same brush strokes and blossom dots as the near grove) are rendered once, flat-on, into textures;
  each far tree stays one swaying card; a few dozen extra petal points. The price is a little load time and about 16 MB
  of GPU memory for the four textures.
- **Changes:**
  - Far grove: 16 impostor cards baked from real trees, at least about 9 m past the bound; a ring of six 3D peach trees
    just outside the bound, so the viewer never stands close to a card; four petals per far tree in the breeze.
  - Blossom dots have kinds: wet dabs (pigment gathers at the rim, the middle stays paler), five-petal flowers with a dark
    heart, splattered specks round each mass, and pale wash blots with a wet edge behind.
  - Petals afloat: 170, gathered near the grove's bank, few by the pines.
  - Far mountains: broken ridge lines from the outline pass, darker ridges fading down, a third mist band between the far
    ranges.
- **Critics:** ink fidelity peach 4, blossom 5, pine 4, mountains 4, overall 4; composition 6, life 5, logic 5.
- **Blind judge vs round 8:** grove better ("soft pink ink dabs with brush-textured trunks read as ink and flower
  together"; round 8's far cards looked like stamped discs); southern water the same; front slightly worse (low
  confidence: round 8's blossom had more dark dabs).
- **Gates:** no page errors; up to 81 draw calls, 173 k triangles; red only from the sun, blossoms and petals; reveal
  steady on the tour with the opening painting.
- **User note during the round (not folded in, by the user's choice):** fallen blossoms under the trees should be
  single petals, not whole flowers. Next round.
- **Still flagged:** bare white ground (no wash pooling or grass) in places, trunks and rocks partly read as shaded
  meshes, far mountains still soft, water lacks a dark reflection mass, value range compressed.

## Round 8 — one closed round on the critics' list (scenewright v0.36.2)

- **User:** "much better than I imagined". Two lessons for the skills (now in scenewright v0.36.2): warn when the user adds notes
  while a closed loop is still running (the main mistake of the last loop was the user's own mid-loop notes), and ask
  the user for more references when an unfamiliar subject cannot be found well by search. For this round: fix what the
  critics flagged, a light breeze by default, no HUD buttons, and a few petals lying on the water.
- **Changes:** each stroke starts at its own place in the bark texture and each tree has its own ink weight (the bark
  no longer repeats in step); rocks as nearly flat ink washes (tones quantized, lit side near paper, a firm outline,
  more texture strokes); the reflection broken into horizontal bands across the view; the far peach grove spread in
  depth with varied sizes; gusts (sway swells and fades) and more sway at branch tips and pine tops; 260 petals afloat
  along the east and south banks, drifting with the wind (still in still air); breeze by default (`?wind=0` or **B**
  gives still air), the two wind buttons removed; calmer breeze ripples; a better bamboo view (the temple seen through
  the bamboo).
- **Critics:** ink fidelity peach 5 / pine 5 / overall 5 (round 7: 3 / 3 / 4, the best so far); composition 6, life 5,
  still air 6, breeze 4, logic 5.
- **Blind judge vs round 7:** lake better; grove and southern water worse at first (some trunks paler, busier breeze
  ripples), answered with a partial revert (trunk ink never paler than round 7, calmer ripples). After the revert the blind judge
  preferred the hand-over to round 7 in both views (denser blossom; painted ripples with reflections).
- **Gates:** no page errors; up to 81 draw calls, 168 k triangles; red only from the sun, blossoms and petals; breeze
  default; reveal steady on the tour with the opening painting.
- **Still flagged:** trunks still read partly as lit cylinders; blossom masses could be bolder with more paper between;
  ground lacks ink pooling in places; far ranges want harder ridges and mist bands; breeze sway small in stills.
- **Review (user):** pending.

## Rounds 5–7 — second autopilot loop (scenewright v0.35.1)

- **User:** still did not like the peach and pine shapes at all and handed every further decision to the loop ("I want
  to see a lively 3D ink wash world; it is still ugly"). Loop: autopilot, cap 4 rounds, 150 minutes.
- **Diagnosis:** the trees failed less on shape than on *how they were drawn*: trunks and branches were shaded 3D tubes,
  so they read as computer graphics from every side. Ink trees are made of brush strokes.

| Round | Ink critic (peach / pine / overall) | Composition / life / still / breeze / logic | Blind judge | Decision |
|---|---|---|---|---|
| 7 | 3 / 3 / 4 | 6 / 4 / 6 / 4 / 5 | grove, pines **and** lake all better than round 6 | STOP (score plateau) → hand over round 7 |
| 6 | 4 / 4 / 4 | 6 / 5 / 7 / 5 / 5 | grove better than round 4, pines better than round 5 | continue |
| 5 | 4 / 3 / 4 | 6 / 4 / 6 / 3 / 4 | grove worse than round 4 (pale lumpy trunks), pines better | continue |

- **Round 5:** trunks, limbs, twigs and roots of peach and pine are now **brush strokes along the 3D skeleton**: ribbons
  that turn to face the eye at every sample, never thinner than a hair line on screen, textured with a bristle stroke
  (ragged edges, flying white, a bark and a branch variant; they write depth so they hide each other correctly).
  Knots and moss as ink dots. Blossom masses with a pale pink wash behind each lobe. Wet ink washes on the ground under
  every tree (ground washes, withdrawn close up). Red shifted from orange cinnabar to crimson (deep where dense, peach
  pink where pale).
- **Round 6:** bark stroke rebuilt as long dry-brush streaks with one heavy edge and a pale side (the cross ticks read as
  hatching); smoother gnarl, stronger taper; blossom concentrated at the twig tips with bare tips; pines with a thicker
  trunk and larger, denser, darker needle wheels; branch-tip sway doubled.
- **Round 7:** the peach trunk is one leaning S instead of a spring; blossom mixes deep red, pale pink and paper-white
  flowers, the wash behind each mass is larger; then blossom made denser again (the user asked for dense blossom, which
  overrides a critic asking for sparse); pine wheels vary in size and value with a grey wash under each tier; far peach
  cards dissolve at the foot; a solid black boat hull; the sun's rim soaks into the paper with a faint halo.
- **Gates at hand-over:** no page errors; 41–80 draw calls, 94–169 k triangles; red only from the sun, blossoms and
  petals; still air 0 pixels change in 1 s, breeze about 82 000; reveal steady on the tour; blank paper 46–59 % in the
  main views, 35 % in the grove view (≥ 30 % by the user's grove decision).
- **Still flagged by critics, not fixed:** bark texture repeats along every trunk with one tone; rocks are smooth grey
  blobs; reflections are mirror copies; the far peach cards read as a flat band; breeze sway looks small in stills; the
  bamboo view and its railing are weak.
- **Review (user):** pending.

### Not yet in the skills (added)

- Trees in ink: draw trunks and branches as brush strokes along a 3D skeleton (camera-facing ribbons with a bristle
  texture and a minimum pixel width), not as shaded tubes; the skeleton keeps the 3D read, the stroke keeps the paint.
- A white blossom in ink is a dot that paints bare paper (density 0 with alpha), not a white colour.
- Trust the blind pairwise judge over absolute critic scores: in this loop the ink critic stayed at 3–4 for three rounds
  while the blind judge preferred the newer round in every pair.

## Round 4 (manual, user notes on the expansion)

- **Review (user):** the peach trees were not peach trees, wrong in shape and in how the blossoms sit: in the references
  the trunk is gnarled and twisting and the blossom is denser, dotted. Pines grow their foliage in tiers and their
  trunks are gnarled, never straight. No bamboo in the background: mostly pines and peach trees. Peach trees grow as a
  grove, best in one corner of the area, so fewer falling petals to avoid clutter; pines are scattered but still form
  a pine wood. The far mountains should look like the karst cliff painting the user sent. Added during the round: reeds
  and grass clumps along the water's edge; a riverside reference for the pine, the rocks and grass at its foot, and the
  hazy mountains in mist.
- **Observed in the references:** peach: a thick S-twisting trunk with bulges and root flare, roots over the ground,
  three or four heavy limbs fanning out, a dense canopy of blossom dabs in layers (pale behind, deep red in front, a few
  dark hearts) with dark branch lines showing through, a few fallen petals. Pine: a leaning, crooked, scaly trunk with
  dark knots, sparse near-level limbs that droop and turn up, foliage as small clusters of needle wheels at the ends of
  crooked twigs, rocks and grass at the foot. Far: karst pillars with vertical walls and dark tops dissolving into mist;
  behind them rounded ranges in layers, paler with distance.
- **Changes:**
  - **Peach tree** rebuilt: twisting gnarled trunk (radius ridges, bulges, root flare) with roots on the ground, 3–4
    kinked limbs, two levels of branches, blossom clouds of 60–120 dots at every twig end (front dots deep red, inner
    dots pale, 10 % dark hearts), about 70 fallen blossoms under each tree, at most 14 falling petals per tree.
  - **Peach grove** of 11 trees in the west / south-west corner (3D within reach), continued out of reach by 16 peach
    cards (black ink in R and red ink in G of the card texture).
  - **Pine** rebuilt: leaning crooked gnarled trunk with dark knots and bark strokes, drooping limbs that turn up,
    crooked sub-twigs ending in small clusters of needle-wheel quads (a new wheel atlas), a few crown clusters; eight
    pines round the area, half with a twin trunk; one or two rocks and grass tufts at each foot.
  - **Far layer:** no bamboo any more; 48 pine cards (a new tiered card with needle wheels and scaly bark) on the far
    banks, the north-west and behind the temple.
  - **Mountains:** karst ranges (pillar peaks with steep walls, uneven tops and ledges, vertical texture strokes)
    behind the temple and to the west; rounded misty ranges further out on all sides; the sun sits over the low eastern
    range.
  - **Water's edge:** reed tufts with grass clumps all along the east and south banks within reach.
  - Fixed on the way: the world now has 274 objects, more than the 256 reveal slots (later objects read the wrong
    slot); slots raised to 512 and the build now refuses to exceed them. Trunks of peach and pine darker (they read
    pale grey).
- **Gates:** no page errors; up to 81 draw calls and 276 k triangles in the front view; red only from the sun, the
  blossoms (3D and cards) and the petals; still air 9 pixels change in 0.5 s, breeze about 69 000 (branches now sway
  visibly); reveal steady on the tour; blank paper 46–60 % in the main views, 37 % in the dense grove view (gate there
  lowered to 30 % by the user's grove decision).
- **Review (user):** pending.

## Expansion step — autopilot loop, rounds 1–3 (scenewright v0.35.1)

- **Brief (user):** expand the world, after the earlier references or more ink wash paintings; red ink may be used for
  the sun and peach blossoms; features typical of ink wash painting; free hand on the content; the HUD offers two
  states, still air (a still ink painting) and a light breeze (objects respond logically to the wind); run it as a
  closed loop, the user tests only the final result.
- **Loop:** autopilot, cap 4 rounds, 180 minutes, no checkpoint. Each round: build or fix by the lead session, hard
  gates in the browser (`__check()`), the blank-paper gate, a still-vs-breeze frame pair, then fresh critics on blind
  sheets (ink-wash fidelity against the user's references, composition and wind, world logic) and a blind regression
  judge per view. Decisions by `scripts/loop.mjs`.

| Round | Ink critic (overall) | Composition / life / still / breeze | Judge | Gates | Decision |
|---|---|---|---|---|---|
| 3 | 3.5 (new unanchored scale) | 6 / 4 / 6 / 5 | front **better than step 2**; south and bamboo worse than round 2 | all pass | STOP: score plateau → hand over round 3 with a partial revert |
| 2 | 4 | 6 / 5 / 7 / 6 | front still worse than step 2; east better than round 1 | all pass | continue |
| 1 | 4 | 6 / 5 / 8 / 5 | front worse than step 2 | all pass | continue |

- **Round 1 (build):** the world grew from the temple test to a walkable area of about 19 m radius: a lake east with a
  moored boat and fisherman, an islet with a pavilion and a red sun low over far hills (red reflected in the water); a
  peach grove with a scholar rock and boulders west; a waterfall between cliffs north-west; open water south; 3D pines,
  grass and reeds; an incense burner with smoke; far pines and bamboo as cards in the mist; geese and carp. The reveal
  manager paints the page from blank paper far to near, then paints and withdraws by distance; ground washes do the
  reverse. Wind as an eased 0–1 value with per-vertex sway and integrated drift; petals as stateless particles; the
  HUD buttons. Fixed during the build: rocks shaded as flat facets (the stock icosahedron has split vertices; merged
  before displacing), and the dark mass under the temple read as a black floor up close (now gated by distance).
- **Round 2 (fixes from round 1):** petals capped in size (they were bokeh discs near the eye) and given a downwind
  fall; cliffs pushed back and paled; rocks with texture strokes (cun), grounded at the base; peach trunks darker with
  dry brush; thinner, uneven bamboo nodes; 2–3× more sway; short water dashes instead of long perspective lines;
  composition: a far skiff in the south, the east view framed on the boat, a smaller canopy, a near layer of tall grass
  at the start, tufts on the mound, a far range in the west.
- **Round 3 (fixes from round 2):** the cliffs moved out of the front view (the judge kept preferring the approved step
  2 front with nothing to its left); bamboo culms as one stroke per internode; the bank line broken (its noise ran only
  along z, so the east-west southern bank drew one long ruled line); larger petals for some; reflections smeared
  vertically; darker rocks; more sway on far cards and grass.
- **Hand-over:** the loop stopped on a plateau. Delivered round 3 with a **partial revert** of the two pieces the
  blind judge preferred from round 2 (the sharp reflection, the round 2 bamboo material) and a larger branch sway in the
  peach trees. The blind judge preferred the hand-over south view to round 2's; the front view beats step 2.
- **Gates at hand-over:** no page errors; 31–78 draw calls, 150–262 k triangles; red ink only from the sun, the
  blossoms and the petals; still air: wind 0, no petals, 41 pixels change in 0.5 s (fish, geese); breeze: about 14 000
  pixels change; reveal steady on the scripted tour (no near object in reach unpainted, none far away left painted, no
  ground wash left near the viewer, every far object painted); the viewer stays on land; blank paper 52–70 % of each
  main view.
- **What the critics still flag (not fixed):** no big wet ink masses or mist banks in most views (value range narrow,
  few true blacks); near rocks, boats and the temple read as shaded meshes; petals read as specks rather than a stream;
  bamboo culms still tube-like up close.
- **Review (user):** pending (the user tests the final result).
- **Skill updates:** none yet; candidates below.

### Not yet in the skills

- An "ink wash" style line for `scenewright-director` `references/styles.md` (value design first, lost and found edges, near 3D
  / far cards, the reveal brush).
- Recipes: data-pass ink post (density, line strength, red, id); world-anchored brush outlines; stroke coordinates that
  do not follow curvature (triplanar, roof-local); per-object reveal slots in a float texture (outline then wash, a wet
  head, reverse to withdraw); wind as per-vertex sway in metres plus integrated drift; stateless petals.
- Pitfalls: Three.js `IcosahedronGeometry` has split vertices (flat facets after displacement unless merged); a ground
  stroke at a grazing angle turns into one ruled line unless its noise runs along the line; a "dark mass under the
  building" that is right from afar becomes a black floor up close (gate it by distance); points sized in world units
  become huge discs near the eye (clamp in pixels).

## Round 2 — closer to the references; 3D bamboo near, 2D far (scenewright v0.35.1)

- **Review of round 1 (user):** the pictures are fine but do not yet feel like the references. Bamboo as 2D cards is
  fine, but it should follow a rule: trees and objects the camera can reach are built in 3D, because walking up to a
  card shows it is flat; those out of reach can stay 2D to spare the browser. Washes lying on the ground look odd up
  close (good from afar, like random scribbles near); acceptable in this step, and in the reveal step they should do the
  reverse of the rest: shown from afar, withdrawn when the viewer comes close.
- **Why it did not feel like the references** (side by side with them): the value range was flat (everything mid
  grey, a pencil look, while the references set solid blacks against bare paper); every edge was outlined evenly (an
  architectural drawing; the references keep lines only where dark meets light and let forms dissolve); the surface
  noise read as canvas weave instead of wet washes; the walls were white with dark frames (a paper-screen house; in
  the references the body is dark and the windows pale); the mound was white like snow (in the reference it is a dark
  mass under the temple fading down into mist); no mist across forms and no far layer; the camera stood close and looked
  up, so the temple filled the frame.
- **Changes:**
  - **Values:** a value range per part (walls from near paper to dark, wood and bamboo always dark, roofs dark with
    pale tops); light from the right so the left side of forms goes dark; dry-brush marks only where a wash runs light;
    eave undersides darker.
  - **Lost and found edges:** outline strength follows the darkness of the form, fades where it is light, and is gone
    in world-fixed patches; parts of the temple, stairs and platform dissolve into the paper (and lose their lines
    there); stairs nearly without outline, treads near paper, risers grey.
  - **Wet washes:** stronger wet edges and bleeding; wet-in-wet spreading in places (tied to the view direction).
  - **Temple:** walls are a dark body with pale window panels; slimmer roofs with the lift kept at the corners (`L`
    0.34 / 0.38, `q` 4, less overhang, thinner eaves).
  - **Mound:** a dark mass under the temple fading down; a patchy cloud belt lies across the mound below its top, a
    second one across the mountains' waists.
  - **Near / far rule:** the four reachable bamboo clumps are now **3D**: curved tapered culms, dark node rings,
    branches, and leaves as two-segment drooping quads that each carry one painted leaf stroke from an atlas (placed
    in space, not turned to the camera; one draw call for all leaves). Out of reach (26–72 m), a **2D far layer** of
    pines (leaning trunk, flat clouds of needle dabs) and bamboo cards stands in the mist.
  - **Mountains:** a large wash close behind the temple (like the reference), two paler ranges further back.
  - **Camera:** field of view 45° (was 50°), default start 18.5 m from the temple (was 16 m), so the temple sits
    smaller in more paper.
- **Review (user):** pending.
- **Skill updates:** none yet (candidates listed under round 1).

### Not yet in the skills

- Near/far rule for painted looks: what the viewer can reach is 3D (cards read flat up close); what is out of reach can
  be a card. Ground washes are the reverse case: they read well only from afar.
- In ink wash, value design matters more than line: set a value range per kind of part, keep lines where dark meets
  light, let forms dissolve into the paper in world-fixed patches.

## Round 1 — feasibility step (scenewright v0.35.1)

The user asked for a quick test before building the full world: one small temple, bamboo, shrubs, stairs up to the
temple and a misty far mountain, after two ink wash reference pictures (a pagoda behind bamboo with a mountain wash;
a two-tier temple on a mound with stone steps in mist).

- **Changes:** first build. Data scene pass (density, outline strength, part id) and a painting post pass (world-anchored
  outlines, wet edges, bleed, granulation, paper); ink shading for meshes; brush-drawn bamboo, shrub and grass cards;
  first-person walking with a soft circular bound; fixed views and an orbit for checks.
- **Self-review on the dev machine (four internal passes):**
  - The first pass read as a painting from the front and the side; the weak spots were the close view and the
    undersides of the eaves.
  - Stroke directions that follow a curved surface draw contour lines (marble on the mound and mountains, zebra and
    wood grain under the eaves). Fixed with triplanar coordinates on terrain and roof-local coordinates on roofs.
  - Hard four-step tone quantization drew contour bands on curved roofs; now half quantized.
  - The first roof corners lifted too far and the undersides went solid black, so the roofs read as hats; corner
    lift lowered (`L` 0.38 → 0.24, 0.42 → 0.28) and the underside is a dark wash with dry-brush marks.
  - Treads and risers had the same grey; risers and slab sides are darker now, treads near the paper.
- **User note during the round** (on the first screenshots): a brush on paper gives dark and pale, thick and thin
  strokes with a little bleed where the wet ink soaks in; hand-drawn things are never ruler straight (the bamboo was;
  this kind of bamboo bends a little); strokes are uneven and leave stray marks around them (dabbing by hand).
  Changes made for it:
  - **Hand wobble:** the whole drawing is read through a gentle warp (about 5 px at 1080p, two scales) driven by the
    view ray's world direction: continuous across silhouettes, fixed to the world when the head turns.
  - **Outlines:** width range 0.25–2.5× with breaks, ink tone from pale to black along a line, a soft bleed halo
    broken by the paper fibres, and now and then a pale second stroke offset beside the first.
  - **Bamboo:** culms bend towards the tip (some with a slight S), each internode is its own bowed stroke pressed
    harder at both ends, node marks vary in width and tilt, leaves vary more in size and ink, an occasional pale
    second leaf; spatter dots, flicks and pale dabs round the culms.
  - **Ground marks:** dry horizontal strokes with spatter at the foot of the mound, the plateau rim and beside the
    stairs. Shrub cards fade out at the foot so a slope no longer cuts them with a hard line.
- **Review (user):** pending.
- **Skill updates:** none yet. Candidates once the look is accepted: an "ink wash" line in `scenewright-director`
  `references/styles.md`; recipes for the data-pass ink post, world-anchored brush outlines, stroke coordinates that do
  not follow curvature, and brush-drawn bamboo cards.

### Not yet in the skills

- On curved surfaces, take stroke coordinates from the object's own frame (roof-local, triplanar), never from a
  tangent that follows the curvature.
