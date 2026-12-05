# Stylized looks: what to ask, what to pick

Read this when: the user asks for a stylized look (cartoon, anime, low-poly, painted, papercraft): asking for a style line, the table of lines with cost and technique, the default, rules that carry across lines.

Use when the user says "cartoon", "stylized", "anime", "cute", "like a film", "low-poly", or names a film or studio.
"Cartoon" is not a style: the user usually has one famous line in mind, and the skill's default may be another.

*Why:* in the stylized forest-flight demo the user asked for "an animated-film style" picturing Ghibli-like painted
backgrounds (3D that reads as 2D); the low-poly toon delivery was "a bit off-brief" and the style was redone in round 2.

Contents
1. How to ask
2. Common lines
3. Default and traps
4. Rules that carry across stylized lines

## 1. How to ask

- One question inside the stage-1 round, not a separate round.
- Offer 3–4 lines that fit the brief, by **names the user recognises** (film, studio), each with one sentence on the look and
  one on the cost on the profile's reference device.
- With a subject (animal, character, product), ask in the same question: **same style** or **real inside the stylized scene**?
- No choice, or "other" without a description → the **default** (§3), noted in `SCENE-BRIEF.md`. "Your call" → pick the line
  that fits profile and brief, with a one-sentence reason.

## 2. Common lines

Names point at the **visual language of a genre**; never copy characters, settings, logos or frames from a specific work.

| Line | Recognised by | Cost (integrated GPU) | Main technique |
|---|---|---|---|
| **Hand-painted anime backgrounds** (Ghibli tradition), 3D that reads as 2D | Gouache-like masses, warm lit side, cool shadows; brush-edged leaf clumps; big cumulus; layered aerial perspective; no outlines on the set | Light | Two-tone shading with a brush-broken edge (noise attached to the object, not the screen); brush-edged leaf cards with normals bent from the clump centre; far trees as flat layers in haze |
| **Black-outline cel shading** (action anime, comics) | 2–3 flat tones, bold outlines, hard shaped highlights | Light to medium (outline pass or edge post) | Hard ramp; inverted-hull outlines near, depth/normal edge detection far |
| **Low-poly 3D toon** (indie games, dioramas) | Faceted forms, flat colour per face, 2–3 toon bands | Very light | Flat shading, ramp, little post. **Default** |
| **Feature-film 3D** (Pixar-like) | Exaggerated round forms, soft near-real materials, soft light, subsurface in skin and leaves | Heaviest; reduced version on the light profile | Real PBR on stylized forms; baked GI and AO; soft shadows |
| **Watercolour, picture book** | Bleeding edges, textured paper, pale transparent colour, fine pencil lines | Medium (bleed post) | Bleed and edge darkening by depth; paper grain fixed to the screen |
| **Pop-up papercraft / paper diorama** (storybook pop-ups, tabletop models) | Printed card pieces with thin cut edges standing on a printed ground, soft shadows coloured by the world, tilt-shift miniature lens looking down | Medium on the light profile **only with the low tier** (DPR 1, 1024 shadow map, no AO pass, 14-tap tilt-shift, one atlas material, MSAA 4× with alpha-to-coverage on cut-outs, or the thin cut edge stair-steps); full template settings are showcase | Diffuse-only paper with fibre (`scenewright-materials` `families-paper.md`), wrap + leak shadows (`scenewright-lighting` `shadows-outdoor.md` §13), cut edge (procedural `stylized-post.md` §11), tilt-shift (§10), calm hinge motion (`scenewright-animation` `game-feel.md`). Full pop-up build: the external MIT skill papercraft, https://github.com/xikhar/papercraft |
| **Classic 2D pixel game** (minimal, 8/16-bit feel) | Small virtual resolution (about 256–480 px tall) blown up by a whole number, few flat colours, no lighting or atmosphere, crisp pixel font, sprites and tiles on a strict pixel grid | Very light | Integer upscale of a low-res canvas, camera and sprites rounded to whole pixels; sprites, tiles and icons drawn in code (procedural `characters.md` §1, `recipes/autotile-2d.md`), `recipes/pixel-font-hud.md`, `recipes/typewriter-text.md`, `recipes/parallax-layers-2d.md`. The feel carries the game: hits, flashes, i-frames, knockback (`scenewright-gameplay` `feedback.md`, `scenewright-animation` `game-feel.md`) |
| **Strict-palette pixel art with dither** (retro posters, demoscene, dithered backgrounds) | 6–16 fixed colours, gradients as regular cross-hatch dither, no off-palette pixels | Very light | Bayer ordered dither before a palette lookup (procedural `recipes/pixel-art-dither.md`) |
| **Pixel-rendered 3D diorama** (2.5D isometric miniature) | A lit 3D board seen from an orthographic isometric camera, drawn at about half resolution with square texels, soft dither, firelight pools, film grain, a shallow miniature lens | Light to medium | Orthographic camera snapped to texels, nearest low-res target, sharp-bilinear upscale, Bayer quantise to ~28 levels, grain after the upscale (procedural `recipes/pixel-diorama-render.md`, `game-camera.md` §12); texel-art textures and one world material (`scenewright-materials` `recipes/texel-art-textures.md`); firelight pool and shadow rota (`scenewright-lighting` `rigs-night.md` §5, `shadows-soft.md` §8); tilt-shift that never blurs the play area (procedural `stylized-post.md` §10); sprites as voxels, characters from instanced parts, a board that crumbles and rebuilds (procedural `recipes/sprite-to-voxels.md`, `instanced-part-characters.md`, `crumble-rebuild-board.md`) |
| **Ballpoint and coloured pencil on paper** (sketchbook RPG, travel journal) | Cream paper with tooth, visible hatching at one slant with paper showing through, shade as a second deeper pencil of the same hue, a sepia pen on scenery and a bold dark contour on figures, indigo pencils at night, figures posed on twos | Medium (G-buffer edge pass plus 2–3 stroke lays per pixel; world at adaptive internal resolution) | Strokes at constant screen width held in paper space (procedural `recipes/pencil-hatching.md`); one-sided ink edges, ghost outline for a hidden hero, contours of raymarched figures (`recipes/ink-edges-one-sided.md`); item art in the same hand (`recipes/pencil-icons-canvas.md`); key light clamped high so shadows never graze (`scenewright-lighting` `sky-sun.md` §6); posing on twos and expression moments (`scenewright-animation` `game-feel.md` §7) |

Offer the 3–4 lines that fit, not the whole table.

## 3. Default and traps

- **Default:** low-poly 3D toon, cheapest and least risky on an integrated GPU.
- **Brush strokes or paper grain fixed to the screen** slide over objects as the camera moves and read as a dirty window.
  Attach them to the object or world; only a very faint static paper grain may stay screen-fixed.
- **Accidental half-real, half-stylized** (real PBR next to toon trees) is a bug. A real subject in a stylized scene is right
  only when chosen, and it still takes the scene's sun, sky and ground colour so it doesn't look pasted on.
- **Learning a look from an older game that ships image assets:** take its effects, timings and techniques, and draw the
  sprites, tiles, icons, shadows and fonts in code. Today's code-drawn versions match or beat those files and keep the
  scene free of asset licences.
- A real photo as reference with a stylized look requested: take **composition, lighting and palette** from the photo, shapes
  and strokes from the chosen line.

## 4. Rules that carry across stylized lines

Measured in papercraft's paper look (© 2026 Shikhar, MIT, `references/look.md`, `palettes.md`, `worlds.md`) and true of
painted, toon and diorama looks alike:

- **Detail inside surfaces beats more grading.** Each piece carries drawn or printed detail (3–5 inks, motifs that
  contrast with their base, a few dark accents); flat colour reads as stickers. *Why:* illustrated prints won 6 of 6
  blind comparisons, and a 33-minute art pass beat 7.7 hours of light and grade fixes.
- **Shadows take the world's colour**, never grey or black (`scenewright-lighting` `shadows-outdoor.md` §13).
- **Palette by roles:** a background/page colour, a two-tone ground, one lead colour family on the pieces, accents that
  contrast with their base, an ink for lines, a shadow (leak) colour, a haze colour. The ground sits 0.16–0.22 brighter
  and 0.16–0.25 less saturated than the pieces on it (author it paler still: a warm key and ACES push it warmer); the
  warm accent stays under ~5 % of the frame; no pure white or black anywhere.
- **Density you can count:** 100–250 pieces of ~20 kinds in a frame, in groups of 4–8 different pieces each anchored
  to something, at most 3 identical pieces in view, the sharp part of the frame at most ~55 % bare, one leading line
  (path, river) that bends at least twice in frame. *Why:* "a flat map with tiny scattered pieces" was the commonest
  critic complaint against early builds.
- **An outline the line asks for:** black inverted hull for cel shading; a thin warm cut edge lit on the key side for
  paper and toys (procedural `stylized-post.md` §11); none for painted backgrounds.
- **Miniature reads need the lens:** tilt-shift plus a long lens looking down (procedural `stylized-post.md` §10). In a
  game the lens **never blurs the play area**: start the blur at the board's front edge and keep the far blur light.
  *Why:* an isometric tower-defense case study first softened the bottom of the board, then moved the blur to start past
  the slab's front edge so nothing the player acts on is soft.
- **In drawn media the paper is the lightest value** (pencil, ink, watercolour): light is less pigment, a lamp is a
  pool of bare paper, night swaps pigments (indigo) instead of darkening; no bloom or additive glow. *Why:* any pixel
  brighter than the page reads as a screen, not a drawing (pencil action-RPG case study).
- **Calm beats busy** for looks meant to be watched for minutes: bold motion once, subtle always (`scenewright-animation`
  `game-feel.md`).
- Write these numbers into `SCENE-BRIEF.md` §5 as acceptance criteria and into the critic's rubric (`verify.md`).
