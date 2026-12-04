# Changelog — demo 11, Rain at the lantern shop

Five autopilot rounds (scenewright v0.35.0 loop), newest first. Each round: one builder or fixer per owner on disjoint files
(core, town, materials, fx, ui) with a written module contract, then hard gates (`__check()` invariants run in a
browser), `measure.mjs`, a blind regression judge per view and 3–4 fresh critics (shapes, composition, light,
world logic) on contact sheets. The loop's decision came from `scripts/loop.mjs`. Total 172 of 180 budget minutes.

| Round | Critics' wow (median) | Judge vs previous | Invariants | Decision |
|---|---|---|---|---|
| 10 (manual) | — | — | 53/53 | load time |
| 9 (manual) | — | — | 53/53 | user note: water inside the boats |
| 8 (manual) | — | — | — | user note: title font |
| 7 (manual) | — | — | 52/52 | user notes |
| 6 (manual) | — | — | 48/48 | user note after hand-over |
| 5 | 7.3 | better (quay, window) | 47/47 | STOP: round cap; deliver round 5 |
| 4 | 7 | better (quay vs rounds 2 and 3; window) | 44/44 | continue |
| 3 | 6 | **worse** on the quay (window better) | 40/40 | partial revert next round |
| 2 | 6 | better (quay, window) | 35/35 | continue |
| 1 | 5 | — | 27/27, 2 page errors | continue |

## Round 10 (manual, load time)

- **Finding:** on a desktop GPU with Chromium on Windows (D3D11) the page took about 11.5 s to be ready, longer than on software
  rendering (about 8.5 s). About 9 s of it was the page waiting for shader programs; the network was done at 1.8 s. Measured one program
  at a time, the material shaders were the expensive ones (the 14 slowest 0.7–1.7 s each), and in three of them `tbFbm`
  (value noise: 4 octaves × 8 hashes, about 100 calls in 18 programs) was 70–80 % of the compile time. Lights, shadows, rain and
  `q=low` changed little, and `compileAsync` did not shorten the wait.
- **Changes:** `tbNoise` in `materials.js` reads a 64³ code-made RGBA texture (two `texelFetch`, blended in the shader) instead of
  computing eight hashes. One call that picks a discrete value (a jar's colour) keeps the hash, as its result must not move.
- **Checks:** ready 11.5 → 6.3 s (median of five alternating runs); 53/53 invariants before and after; frame rate unchanged
  within noise; most samplers in a program 7 → 8. Against the old build, 0.11 % of colour channels differ by more than 24 (at most, over
  five views); same-build repeats differ by 0.00 %. Paint chips and moss patches sit in slightly different places.
- **Review (user):** none recorded. Not measured on an integrated GPU.
- **Not yet in the skills:** noise called many times in a material's shader costs compile time on D3D11 (probably the
  inlined code; the frame rate did not change), so read it from a small texture; blend in the shader when the noise feeds a
  derivative (hardware filtering blends with 8-bit weights).

## Round 9 (manual, user note)

- **Review (user):** "a serious bug: there is water inside the boats" — the hull bottoms sat below the river plane, so
  the water surface showed inside every boat; a floating hull displaces the water and its inside is dry. A reasoning
  error in the build, not a technique problem.
- **Changes:** the water shader discards fragments inside each hull's waterline footprint (an oriented superellipse),
  tested at the end of the shader so the derivatives above keep uniform control flow. The waterline comes from the
  hull's own shape in `town.js` (keel crossing for the length, shell width at the water level for the beam), a hair
  inside the outer planking. New gate `waterInsideHulls` (0), read from the shader's uniforms.
- **The first attempt did not work, and the checks said it did.** The user still saw water inside the boats. A
  comment appended to one line had swallowed the next statement on that line, the one that switched the cut on, so
  no hull was ever cut; the gate counted hulls passed in (4 of 4) instead of reading the cut flags, and a before/after
  pair judged by eye looked better only because the reflections differed. Found with a pixel diff of two frames
  looking into a boat, with and without the water mesh; that also showed the first footprint (gunwale width) cut a
  pale band of river beside the hull. After the fix no pixel inside the hull changes when the water is hidden.

## Round 8 (manual, user note)

- **Review (user):** "much better"; one bug: the title rendered "Lồng" with its marks split off, a font problem with
  Vietnamese.
- **Changes:** the title, the subtitle, the shop banner and the hall plaque used Georgia first; Georgia lacks the
  Vietnamese letters with two diacritics (ồ, ố, Ộ), so the browser built them from a fallback font and placed the
  marks apart. Font stacks now start with fonts that cover Vietnamese (Times New Roman, Cambria, Palatino Linotype,
  Noto Serif); the curved title is split into grapheme clusters after NFC (`Intl.Segmenter`), so a mark can never
  become a glyph of its own. Checked on the dev machine (DejaVu Serif); the user's laptop fonts still to confirm.

## Round 7 (manual, user notes)

- **Review (user):** (1) the camera was locked to a small angle, so the café neon on the far bank could never be seen —
  a layout bug: the contract put the far bank behind the quay camera's ±35° orbit (the lightning, behind that bank,
  was never in frame either); (2) the liquid-metal Enter button did not read as metal, and on hover curved bands ran
  along it; (3) a curved band of light cut across the lantern shop's window with no visible source; (4) moss and the
  silk weave could not be seen from the far camera; (5) the painted boat eyes ignored light and glowed.
  **Praised:** the sound; the rain (rings on the river, splashes and drops); the gate's 3D design and curved roof;
  the puddle reflections on the street; the lightning flash lighting the dark scene.
- **Changes:**
  - Camera: the quay orbit turns ±160° (collision on the street and the gate's lower eave); a new **Far bank** view
    (`?view=far`, `V` cycles views) stands on the quay edge looking across the river at the café sign, its reflection,
    the far houses and the lightning sky; wheel zoom down to 3 m toward the cursor, with colliders for the tree crown.
  - Enter button rebuilt as a **reflection**, not contour bands: capsule normals with a slow drift and a pointer dent,
    reflecting a code-built night studio (bright sky, sharp horizon, warm dark ground, two hot highlights), Fresnel rim.
  - Light shafts and opening-glow planes removed: seen from the quay, a shaft leaving a facade toward the viewer lies
    over that facade as a band. The pavement streaks stay.
  - Boat eyes painted with a lit material, no emission. Moss as lumpy cushions on the roots, trunk foot, tile channels
    and quay waterline; silk thread size in metres with an anisotropic sheen along the threads. Far bank rebuilt as lit
    shophouses with pentroofs, lantern pairs, trees and a lit café front under the sign (no new draw calls).
  - Gates: `farBankSignInView`, `selfLitDecals`, `beamsCrossingFacade`, `minOrbitDistance`.
- **Seen on the dev machine:** far-bank view with the sign and its reflection; the button reads as a chrome capsule
  (the warm "ground" band at its foot still looks a little like brown liquid); boat eyes darken with the hull; moss
  cushions read at 3 m but look like overlapping scales more than soft moss. **Not seen:** the silk sheen up close,
  the zoom near the trunk after the last fix, motion and fps.

## Round 6 (manual, after the autopilot hand-over)

- **Review (user):** the two dark shapes at the top corners were foreground leaf cut-outs parented to the camera: they
  stayed glued to the screen whatever the camera did, where a branch should stay where it grows and leave the frame
  when the view turns away.
- **Changes:** the cut-outs are now bougainvillea fixed in the world, spilling over both ends of the lantern shop's
  balcony rail onto its pentroof, lit by the balcony lanterns, swaying a little about their top edge. New hard gate
  `screenLockedObjects`: turn the camera 15° and list every object whose screen position does not move while the rest
  of the frame does; objects that follow the camera on purpose must say so (`userData.followsCamera`). It reports 2 on
  the round-5 build (the two cut-outs) and 0 after the fix.
- **Why the loop missed it:** every critic judged still frames, and no acceptance check covered camera-relative
  placement; critics did flag the shapes as "stuck-on" and "clipping the corner" at severity 3, below the fix line.

## Round 5 (final autopilot round)

- **Changes:** focal grade on the lantern shop (its lights +28 %, neighbours and gate −15 %, bloom and vignette lean to
  it); warm town glow on the cloud bases, teal lift in the deepest shadows; every light within 0.5 m of a fixture;
  wooden louvred shutters on three upper floors, a wider gate with panelled studded doors and tile rows on its lower
  roof; four figures (umbrellas, a conical hat and carrying pole, a cyclist) and a parked bicycle; quay wall stone
  courses and a wet waterline; rain alpha +22 % with warm backlit drops, warm vertical streaks on the wet pavement,
  more ripple distortion in the reflections.
- **Review:** judge prefers round 5 in both views; critic wow 7.3 (closeness 7.8). Open: figures are small dark
  silhouettes, the gate is dimmer than in round 4, rings barely visible from the quay distance, the lantern shop has
  no sign board of its own, a hard yellow wall edge in the window view.

## Round 4

- **Changes:** partial revert of round 3's water and rain: reflection columns back to round-2 length with the gain
  still ≤ 1, rain −40 % and cool-tinted; gate plaque "HỘI QUÁN", ridge and eave highlights, jade glaze and gilt
  fascia; ropes and bollards, varied hulls; lantern overlap removed in the window view; camera lower and tighter.
- **Review:** judges prefer round 4 over rounds 2 and 3 (quay) and round 3 (window); wow 7.

## Round 3

- **Changes:** facade depth (eaves 0.75–0.9 m with rafters and soffits, recessed windows), distinct goods per shop,
  lanterns on three clear wires, double-eave gate with pillars, Hoi An sampans parallel to the quay, varied jars, the
  TV moved forward; teal height fog, stronger bloom, gate light, shop-front pools; 2× rain, thin rings, capped
  reflections.
- **Review:** critics all said "better than before" (wow 6, light 7), but the **blind judge preferred round 2 on the
  quay**: the doubled rain read as a white curtain and the capped reflections as dim smudges.

## Round 2

- **Changes:** fill and rim doubled, camera reframed so the gate is in shot, clouds and grade; open lit shop fronts,
  tile seams, 145 lanterns on wires, Hoi An sampans; a code-built night environment so wet ground and puddles have
  something to reflect; long reflections, rings, light shafts that start at a lit opening, depth rain; a smooth
  liquid-metal Enter button and a lighter intro veil.
- **Review:** judge prefers round 2 in both views; wow 6.

## Round 1

- **Changes:** first build by five builders in parallel from a module contract (36 min).
- **Review:** wow 5: the quay mostly black, roofs and facades unreadable, a hard stage-light cone, no wet look,
  lanterns floating, the gate out of frame, the Enter button striped like a rendering bug.

## Skill updates

Shipped in scenewright **v0.36.0** (all from this demo; the evidence for each is in the rounds above):
- `scenewright-director` `scripts/loop.mjs`: a round the regression judge rated worse is never the best round; ties do not go
  to a regressed round; with no better earlier round the reason asks for a partial revert (`tests/loop.test.mjs`
  replays this demo: after round 3 the revert target is round 2).
- `scenewright-director` new `scripts/screen-lock.mjs` (two camera poses; exit 1 on undeclared screen-locked objects);
  `references/conventions.md` §9 hooks for the test tools (`__ctx`, `__setCamera`, `userData.followsCamera`,
  `<thing>InView`); `references/verify.md` §12 "Checks a still frame cannot make" (screen lock, camera reach, hover and
  press frames, close views, self-lit decals, light volumes from the viewer's side, water inside hulls, font
  coverage); `templates/scene-brief.md` §5 examples.
- `scenewright-director` `references/autopilot.md` §2 written module contract for parallel builders; §4 trust the blind judge
  over non-blind critics, answer a rejection with a partial revert, re-list repeated low-severity flags; §7 what the
  user found after hand-over; §8 background work dies with the lead session (detached captures, a DONE file, keep the
  turn alive, no `pkill -f` on a pattern in your own command line).
- `scenewright-materials` `recipes/liquid-metal-bands.md` rewritten: chrome is a reflected environment through the shape's
  normals, not contour bands; `recipes/satin-weave.md` thread size in metres; `references/approach.md` §6 painted
  details use lit materials.
- `scenewright-procedural` recipes: `foreground-cutout.md` (layers live in the world, never on the camera; light them at
  night), `light-beam-laser.md` (no shaft toward the viewer), `crt-screen.md` (lift the black level at night),
  `ripple-water-reflection.md` (rings at distance, cap the mirror term, boats cut out), `text-on-path.md` (graphemes
  after NFC, font coverage); `references/canvas-type.md` §12 Vietnamese diacritics and font coverage;
  `references/animation-video.md` §8 rain density; `references/scene-assembly.md` §8 a floating hull displaces water.

