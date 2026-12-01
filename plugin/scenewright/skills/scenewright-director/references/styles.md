# Stylized looks: what to ask, what to pick

Use when the user says "cartoon", "stylized", "anime", "cute", "like a film", "low-poly", or names a film or studio.
"Cartoon" is not a style: the user usually has one famous line in mind, and the skill's default may be another.

*Why:* in the stylized forest-flight demo the user asked for "an animated-film style" picturing Ghibli-like painted
backgrounds (3D that reads as 2D); the low-poly toon delivery was "a bit off-brief" and the style was redone in round 2.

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

Offer the 3–4 lines that fit, not the whole table.

## 3. Default and traps

- **Default:** low-poly 3D toon, cheapest and least risky on an integrated GPU.
- **Brush strokes or paper grain fixed to the screen** slide over objects as the camera moves and read as a dirty window.
  Attach them to the object or world; only a very faint static paper grain may stay screen-fixed.
- **Accidental half-real, half-stylized** (real PBR next to toon trees) is a bug. A real subject in a stylized scene is right
  only when chosen, and it still takes the scene's sun, sky and ground colour so it doesn't look pasted on.
- A real photo as reference with a stylized look requested: take **composition, lighting and palette** from the photo, shapes
  and strokes from the chosen line.
