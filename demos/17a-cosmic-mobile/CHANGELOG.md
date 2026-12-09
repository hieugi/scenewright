# Changelog — demo 17a, Cosmic Mobile

Newest first. Built with scenewright v0.44.0 (in progress) to test what that version adds:
- one scene for three uses: an embedded section of a normal page, a recorded video, light interaction
  (`scenewright-director` `conventions.md` §10);
- DOM text and buttons captured at the canvas's time (`scripts/lib/css-seek.mjs`, `frames.mjs`), one-frame pops found
  in dense runs (`motion.mjs jumps`);
- timing from size (`scenewright-procedural` `templates/physical-timing.js`);
- gates declared before the data (`loop.mjs` hashes the brief's acceptance section);
- a static Three.js API lint (`three-lint.mjs`).

Three rounds ran as one closed autopilot loop (`autopilot.md`, `loop.mjs`) with no stop for the user, who agreed to
the cost in advance: one builder, then one fixer per round. Each round:
- the lead captured six modes (desktop at four times, phone, scripted gust, no WebGL, reduced motion, live scroll);
- `loop.mjs gates` read the in-page invariants, the budget and the tool gates (props, CSS/canvas sync, jumps, lints);
- three image-only critics scored the round: shapes and surfaces, composition and type, light and atmosphere;
- from round 2, a blind judge compared the new round with the previous one;
- `loop.mjs record` and `decide` closed the round.

| Round | Median wow | Judge vs previous | Gates failing | Loop minutes |
|---|---|---|---|---|
| 1 | 4 | — | 1 of 19 (`propsChangeImage`) | 36.8 |
| 2 | 5 | better (hero) | 0 of 19 | 23.1 |
| 3 | 4 | better, 4 of 5 views | 0 of 19 | 20.4 |
| colour pass | — | — | 0 of 19 | about 12 |

## Round 4: the wait and the entrance (v0.44.1, manual, after publication)

- **Why:** on the published page the user saw an empty night sky while Three.js and the materials loaded, then the
  mobile popped in. They asked for a loading effect in the page's own style (no progress bar), then an entrance of
  the mobile, for example dropping on its strings.
- **Changes:**
  - Five acceptance checks declared first (`SCENE-BRIEF.md` §5b), before any code.
  - The wait (`js/loader.js`): a felt crescent is sewn with a running stitch where the mobile will hang. The stitch
    follows the real load stages (module, Three.js, materials) and creeps slowly between them; a needle dips in and
    out at its end; the felt fills in; a sleepy face appears near the end. It shows only if the wait passes 0.25 s
    from navigation start, and lifts away as the mobile comes down. Never in `?manual=1` or under the fallback.
  - The entrance (`motion.js` `introLift`, `introLength`, `introYaw`): the frame is lowered from above the hero on the
    top string, the pieces wound up short; once it arrives, each piece drops in free fall down its own string, one
    every 0.12 s, bounces on the cotton and unwinds. Lengths and turns change, never the swing angles. At rest by
    3.5 s. `?intro=0` skips it; `mount(..., { intro })` in the embed API.
  - The live scene clock now starts when the scene is first drawn, not at page load, so a slow load no longer skips
    the start of the motion.
  - `__check().info` reports the loader's timing and when the page became ready.
- **Gates:** 24 checks; all pass but `introNoJumps`. Its one flagged step (1.258 → 1.267 s) is the headline's CSS
  text snapping a pixel row under the capture's seek. The same step is in the `?intro=0` control. It lands on the
  fastest frame of a falling planet. On an 8 × 8 grid the jump is only in the headline's tiles, and the mobile's own
  region is a smooth ramp. The check is reported as failing, not loosened.
- **On an RTX 3070 laptop:** first load ready at 0.81 s with the loader shown from 0.25 s; cached reloads ready at
  0.32 s with no loader at all; 60 fps after the entrance.
- **Found while building:**
  - the stitch stalled because an exponential approach never reaches its target;
  - a CSS `filter` on the redrawn SVG nearly stopped the loader on software rendering.
- **Skill updates (v0.44.1):**
  - `scenewright-director` `conventions.md` §10: the wait and the entrance in the embedded checklist; the live clock
    starts when the scene first runs;
  - `verify-live.md` §12: how to read a `jumps` flag (lone spike vs ramp, seeked CSS text, localise by tiles or
    `--crop` in the frames' pixel size).
- **Not yet in the skills:** a capture-side fix for seeked text snapping to whole pixels (for example compositing the
  text layer during the seek); a tool that tiles a `jumps` flag automatically.

## Rounds 1–3 and the colour pass

The loop stopped at its round cap. The script named round 2 the best: it ranks rounds by the critics' median wow,
and round 3 lost one point on one critic. The blind judge preferred round 3 in 4 of 5 views, and round 3 had fixed
round 2's worst defect, which all three critics had named. The user chose round 3 plus one colour pass outside the cap.

## Colour pass (after the loop, the user's choice)

- **Why:** in round 3 the stars, bars, strings, beads and moon drifted to one beige. Under the strong warm key their
  pale albedos reached the shoulder of the tone curve, where the colour washes out, so four materials rendered alike.
- **Changes:**
  - stars butter (lit face about `#F3CD69`–`#F7D170`), light wood edges;
  - honey-oak bars with long fibre grain and a satin highlight along the bar; the grain texture cross-fades where it
    repeats, so the seam is gone;
  - greyer, 28 % thinner cotton strings;
  - the moon as a rounded stuffed tube that shades across the crescent (about 23 % darker on the far side);
  - 'For parents' on apricot with stitched cards.
- **Gates:** all pass, the same as round 3.

## Round 3

- **Changes:**
  - no string shadows; bar shadows at 40 % with soft ends;
  - a blue-violet sky top with a local lamp pool up-left of the mobile, a faint cool window, a slightly darker bottom;
  - a brand bar (felt moon, wordmark, a "For parents" link);
  - the parents grid at full width;
  - felt motifs in the cards, a dotted thread joining the four steps;
  - felt sheen and wrapped diffuse, a seam groove with puffed panels, finer sphere meshes (28 calls, 116 k triangles).
- **Review:**
  - Wow 4: shapes 4, composition 5, light 4.
  - The judge preferred this round for the hero, 'What children learn', 'How a lesson works' and the closing band.
  - It preferred the previous 'For parents'.
  - New defect (severity 7): one beige for wood, cotton, paint and felt.

## Round 2

- **Changes:**
  - `?pieces=9` adds two clearly visible pieces;
  - the moon is a stitched felt pillow;
  - a soft shadow on the wall behind, drawn in the sky pass (no extra draw call);
  - a warm key and a cool fill;
  - every bar hangs from its weighted balance point, so pivots move when pieces are added;
  - beads and cotton wraps at every join;
  - an inline SVG fallback of the same mobile;
  - felt-styled sections and a closing band.
- **Review:**
  - Wow 5.
  - The judge preferred this round's hero.
  - All three critics named the bar shadows (long dark bands on a sky with no wall) as the worst defect.

## Round 1

- **Build:** the page DOM-first, the mobile in pale oak and felt, the timing from physical-timing.js, the in-page
  acceptance checks.
- **Review:**
  - Wow 4 from all three critics.
  - `propsChangeImage` failed: `pieces=9` changed 0.20 % of the pixels.
  - Top defects:
    - the moon read as plaster;
    - no shadow or contact;
    - no nursery cue;
    - printed seams;
    - template sections below the hero;
    - a 3-column grid with a lone fourth item.

## Skill updates

What this demo changed in the skills, besides the v0.44.0 features it was built to test:
- `scenewright-director` `scripts/lib/ready.mjs` (new, tested), used by `compare-look.mjs` and `flicker.mjs`.
  - **The bug:** both tools accepted a page as soon as `__renderAt` existed. This page defines its hooks before an
    `await import`, so every variant was captured at the first frame, and `spin`, `wind` and `pieces` all read
    "changes nothing".
  - **The fix:** tools now wait for `__ready === true`; a page that never sets it is accepted 3 s after load, with a
    warning. `conventions.md` §3 now says to set `window.__ready = false` first.
- `loop.mjs gates`:
  - a mode that draws with no GPU (the no-WebGL fallback) reports `info.render: null` and is skipped by `--max`; a
    missing value is still an error;
  - a budget first given in a later round becomes its baseline;
  - tested in `tests/loop.test.mjs`.
- `conventions.md` §10: a fallback draws the same subject in the same place (an inline SVG from the scene's layout
  data). A gradient with one token shape reads as broken.
- `critic-prompts.md` §3: a long page gets one judge sheet per section. A whole scrolled page shrank to a 578 px strip,
  and the judge preferred the older version from it while the critics, on full-size images, did the opposite.

Not yet in the skills:
- **When the judge and the score disagree.** `bestRound` ranks by median wow and uses the judge only to break ties.
  The judge preferred round 3, which lost one point on one critic.
- **Pale albedos under a strong warm key.** Several pale materials under a strong warm key converge after tone mapping.
  Keep albedos apart in value as well as hue, or check the materials in the lit frame, not by their hex values.
- **A background builder dies with the session.** The first builder of this demo was lost when the session ended, and
  78 minutes of the loop clock went with it.
