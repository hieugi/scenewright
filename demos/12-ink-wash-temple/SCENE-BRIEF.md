# Scene brief — 12 · Ink wash world (expansion step)

> Precedence when sources disagree: the user's explicit word > standing decisions (§6b) > style line > target >
> other references > critics > metrics.

## 1. Purpose and profile
- **Purpose:** a walkable Chinese ink wash painting seen in first person: an invisible brush paints the world as the
  viewer approaches and draws the ink back as they leave. Grown from the feasibility step (temple, bamboo, stairs).
- **Profile:** light (integrated-GPU laptop, 1080p, Chrome). Target ≥ 30 fps at `?q=low`.
- **Loop:** autopilot (closed loop), cap 4 rounds, 180 minutes, no checkpoint (the user tests the final result).

## 2. Style and references
- Ink wash on paper: black ink and greys; **red ink only for the sun and the peach blossoms** (and the seal stamp).
- References: the user's seven pictures (swirling ink sky over a river valley; peach branch, pagoda, red sun, lake;
  pagoda behind bamboo with a mountain wash; boat and pavilion on a still lake with a red sun; two-tier temple on a mound
  with stone steps). Learn the visual language, never copy a composition.
- **Features of shan shui painting used here:** the three distances (near rocks and trees, a middle ground of water
  and buildings, far mountains in layers that grow paler); wide blank paper and mist between the layers; mountains dark
  at the ridge, dissolving downwards; still water left as bare paper with a few horizontal strokes and soft reflections;
  a lone fisherman's boat; a pavilion on a rocky islet; a waterfall as a white gap between dark cliffs; pines on rocks
  with flat clouds of needles; bamboo; peach or plum blossom as red dots on dark crooked branches; geese in a line across
  the sky; carp under the water; a red sun low over far hills; a seal stamp.
- **Motion style:** calm. Still air = a painting (nothing moved by wind); light breeze = bamboo and grass sway, leaves
  flutter, blossom petals fall and drift downwind, water ripples and reflections waver, mist drifts, smoke leans
  downwind, the boat rocks. Gravity and living things move in both (waterfall, geese, fish).

## 3. Technical choices
- Three.js r170 (CDN), all in code; data scene pass (density, line strength, red, part id) + painting post
  (`README.md`). Planar reflection at half resolution for the lake.
- **Near / far rule (user):** what the viewer can reach is 3D; out of reach can be a 2D card. Ground washes (shrubs,
  ground marks) are the reverse of the reveal rule: shown from afar, withdrawn when the viewer comes close.
- **Reveal:** per object, outline strokes first then the wash, in the order a painter would (plants bottom-up, buildings
  top-down); withdraw in reverse. On page load the paper is blank and the brush paints far to near. Near objects: drawn
  within 22 m, withdrawn beyond 30 m. Far objects stay once painted.

## 4. Content
| Item | Where | Kind | Notes |
|---|---|---|---|
| Temple, mound, stairs | centre | near 3D | from the feasibility step |
| Bamboo clumps (4) | round the mound | near 3D | |
| Peach trees (3), scholar rock | west | near 3D | red blossom dots; petals in the breeze |
| Pines (2) | south-west, east shore | near 3D | needle pads |
| Rocks, grass, reeds | shore, paths | near 3D | blades as quads in space |
| Incense burner + smoke | front of the temple | near 3D | smoke leans downwind |
| Boat + fisherman | lake, east | near 3D | rocks in the breeze |
| Lake / southern water | east and south | far | reflections, ripples in the breeze |
| Islet + pavilion | lake, east | far | |
| Waterfall between cliffs | north-west | far | |
| Mountains (4 ranges), red sun | far | far | sun only red thing in the sky |
| Far pines, far bamboo | 26–120 m | far 2D cards | |
| Shrubs, ground marks | round the mound | ground 2D (reverse reveal) | |
| Geese, carp | sky, lake | creatures | |

## 5. Acceptance checks (machine)
- `errors` empty; `info.render.calls` ≤ 250, `triangles` ≤ 500 k.
- `red.sources` ⊆ {sun, blossom, petals}.
- Still air: `wind.current` = 0 after 2 s and `petals.visible` = 0.
- Reveal steady state (after the intro, at any view): `reveal.nearMissing` = 0 (near objects within 22 m not fully
  drawn), `reveal.farLeft` = 0 (near objects beyond 30 m not withdrawn), `reveal.groundNear` = 0 (ground washes within
  5 m still shown).
- `camera.onLand` = true on the scripted tour.
- Blank paper ≥ 40 % of every main view (measured from the frame); ≥ 30 % in the peach grove view (the user asked for a
  grove).

## 6. Praised list (keep)
- From step 1–2 (user: "good enough for now"): front view of the temple on its mound with 3D bamboo, mountain wash behind, far pines
  in mist; side view; hand wobble of the lines; bent bamboo culms with dark nodes.

## 6b. Standing decisions and vetoes
- Only ink black/greys plus red for the sun and peach blossoms.
- Static sky, no swirling ink.
- Brush strokes: dark and pale, thick and thin, slight bleed; nothing ruler straight; uneven strokes with stray marks
 .
- Near is 3D, far may be 2D; ground washes withdraw when close.
- HUD offers two states: still air (a still painting) and light breeze (objects respond logically to the wind)
 .
- First person, small walkable area with an invisible bound, far views visible.
- The user does not like the peach and pine shapes yet and handed every further decision to the loop.
- Peach trees as in the references: gnarled, twisting trunks; dense canopies of blossom dots (critics asking for sparse
  blossom are overridden); a grove in one corner of
  the area; few falling petals.
- Pines: crooked, gnarled trunks; foliage in tiers of needle-wheel clusters; scattered but forming a pine wood; rocks
  and grass at their feet.
- No bamboo in the background: pines and peach trees.
- Far mountains like the references: karst cliffs, and hazy ranges in mist.
- Reeds and grass clumps along the water's edge.

## 7. Round log
See `CHANGELOG.md`.
