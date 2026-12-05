# Paper and card: cardstock, pages, kraft, pop-up pieces

Read this when: the surface is paper or card: papercraft and diorama looks, books, posters, boxes.

Contents
1. What makes a surface read as paper
2. Fibre fixed to the surface (code, no scans)
3. Thickness and the cut edge
4. Printed art inside every silhouette
5. Light response
6. Budget, checks and limits

Difficulty: **medium**. The family is mostly shading discipline: diffuse only, a quiet two-scale fibre, a visible cut edge
and printed detail. It serves the papercraft / paper diorama style line (`scenewright-director` `references/styles.md` §2) and any
paper object in a realistic scene (books, posters, boxes, menus).

Sources: papertrails (`src/render/materials.js`) and papercraft (`references/look.md` §2–3, `procedural-art.md` §0–3),
© 2026 Shikhar, MIT. `templates/paper.js` adapts papertrails' fibre generator. For a full pop-up build (hinges, fold-flat
stacking, a measured harness) the external MIT skill papercraft (https://github.com/xikhar/papercraft) goes further; this
file keeps what transfers to any scene.

---

## 1. What makes a surface read as paper

Four cues, strongest first: **printed detail inside the silhouette** (§4), **a thin cut edge lit on its key side** (§3),
**matte light with no specular and soft, coloured shadows** (§5), **a quiet fibre fixed to the surface** (§2).
Fake-paper tells to ban: plastic sheen, screen-fixed grain, an even white rim round every piece, bare flat colour, felt
or a woven texture, long curly dark strands (they read as leather or veins).

## 2. Fibre fixed to the surface (code, no scans)

`paperFibre(N)` (`templates/paper.js`) builds one tileable field: Worley "pebbles" at two scales (the embossed tooth of
heavy paper) + value noise at two scales + ~2600 short curved fibres (per 1024², 72 % raised, the rest pressed in),
normalised; plus a separate soft cloud (mottle). Packed RGBA8: RG = tangent normal, B = tooth, A = cloud
(`NoColorSpace`, `RepeatWrapping`, mipmaps). It replaces scanned albedo, normal and roughness maps of paper.

Shader use:
- `albedo *= 2·mix(0.5, tooth, toothAmt) · mix(1, 2·cloud, cloudAmt)`: the detail averages to 1, so authored colours stay
  right. Aim for an on-screen fibre RMS of ~0.010–0.025 of luma on flat areas; under ~0.009 the surface reads as plastic
  (papercraft measured 0.009 on an early render against 0.012–0.019 on shipped frames).
- **Two scales of one texture**, ×1 and ×3.73 with an offset, so the repeat never lines up.
- Size features for the **texels per screen pixel** they are seen at: a soft cloud ~1/3 of the hero's height, a tooth of
  2–4 % of it. Sub-pixel fibres vanish and only blotches remain ("felt").
- **Creases in the normal only**, at ~4× the fibre scale; their albedo effect near zero.
- **Per-sheet tone:** ±4–6 % value per piece from a seeded hash of the piece (brighter sheets slightly warmer), never
  per frame.
- Light profile: N = 512, one fetch per scale; showcase: 1024.
- **Fade the fibre by pixel footprint** (`fwidth` of the fibre UV): visible at the close view, gone before it turns into
  noise at the default view, where only the large calm mottle remains. *Why:* critics called the round-5 ground "noisy and
  blurry" at the default view (demo 09).

## 3. Thickness and the cut edge

- **Every card is a slab**: extrude the outline to 1.5–3 % of the hero's height; front, back and side strip are separate
  surfaces.
- **Cut edge, printed once per silhouette:** a thin dark-brown line at the silhouette (~1.5–2.5 px on screen) plus a pale
  highlight just inside it **only where the edge faces the key** (up to ~1.5 % of the hero's height, clamped 1–2.2 px).
  Both colours come from the surface's own mean colour: a warm light tone of it and a dark warm brown, never black, so
  no per-mood tuning is needed. **Folds and joins get no edge.** A die-cut variant samples the mip-blurred alpha in a
  6-tap ring to find the edge, width 0.016 world units clamped 1.5–3.4 px, ±30 % noise wobble, anti-aliased with
  alpha-to-coverage (papertrails).
- **Side faces** = the print darkened to ~0.5× value, 6–10 % toward the cream core; dark pieces (pines, timber) get a dark
  kraft side so an edge-on card never shows a white line.
- **Stacks and book blocks:** side faces multiplied by `sheetLines()` (3–10 px sheets with darker wobbly gaps).
- **Paper thickness is a world size, capped by the piece's height**, not a share of the card: as a share, 3-hero-height
  trees got an edge twice as thick as normal ones and their crowns read as snow-capped (demo 09 round 9).
- **Thickness as geometry, not a painted rim:** a same-silhouette back copy offset toward the lit side, in the card-core
  colour (cream, darker than the lit print), shows as a thin edge that shades with the light; flip the offset per
  instance for mirrored cards. Never paint a pale band round the print. *Why:* round-5 critics read the painted pale rim
  as "stickers" (demo 09).
- **Cheap thickness for flat cards:** a slightly larger card-stock copy behind each card. Keep its rim near 1 % of the card
  height and darker than the front's highlight; above ~1.5 % it reads as snow caps on round crowns, and a pale even rim
  all round reads as a white sticker halo (demo 09 rounds 1–2, papercraft's own "what failed").
- **Kraft backs** on cards seen only from the front: ~45 % show-through of the front print.
- Post outlines for the same look: procedural `stylized-post.md` §11; never a second rim on top of the printed one.

## 4. Printed art inside every silhouette

The biggest single gain. Flat-colour cut-outs read as "confetti, stickers"; an illustrated print inside the same shape
reads as a paper model.
- Draw prints on a canvas in code (`bake-and-shade.md` §5): **3–5 inks** per piece, 3+ value steps, one ornament.
- **Motifs contrast with their base** by ≥ 20 L*, at 1/6–1/8 of the card's width, in tens (shingles, bricks, leaves,
  planks), each with a lit-side lip and a 1–2 px shadow.
- Dark accents cover 8–16 % of the sharp area of the frame.
- **4–6 seeded variants per kind**, at most 3 identical pieces in view.
*Why:* papercraft's illustrated prints won 6 of 6 blind comparisons, and a 33-minute art pass improved the look more
than 7.7 hours of light and grade fixes before it (`procedural-art.md` §0, MIT).

## 5. Light response

- **Diffuse only:** no specular, clearcoat, sheen or environment reflection (a Lambert term you own, or PBR roughness 1
  and specular 0, which is still worse). Under ~1 % clipped pixels, only small lit panes may clip.
- **Wrap and leak:** soft terminator (wrap 0.16–0.3 day, ~0.4 night) and shadows that fade toward the world's colour
  instead of black: `scenewright-lighting` `references/shadows-outdoor.md` §13 (`WRAP_LEAK_GLSL`).
- **Back light through thin card:** warm by day (× 0.3, tint `#ffb070`), cool and weak at night (× 0.12); thick stacks and
  cards behind other cards don't glow.
- **Lit windows at night without extra meshes:** take the window mask from the printed glass colour in the atlas (or a
  per-vertex `aGlow` on the wall) and add emission × the night factor in the same material. *Why:* a separate glowing
  quad over each window showed yellow by day too (demo 09).
- **Foot AO only on pieces that stand:** never darken the water print or flat ground prints with it (the water lost its
  teal under the contact darkening in demo 09).
- **Falling and floating particles (snow, rain, petals, smoke) need a material without the foot AO:** the contact darkening
  works on local height, so a piece smaller than its band (a 3–6 cm flake under a 0.1-unit band) is darkened and tinted
  whole; demo 09's snow read as grey ash and its rain as invisible brown streaks until they got their own material.
- **Floating pieces (smoke, sparks, leaves in the air) need a material without the foot AO** (the contact darkening
  turned paper smoke brown), and paper smoke vanishes by shrinking, not by fading (paper is opaque).
- **Keep other print colours away from the glass key** used for the window mask (≥ ~0.1 in linear RGB), or use a separate
  mask channel: a grey lamp post close to the glass colour lit up from top to bottom at night (demo 09).
- **Author albedo only:** falloff, haze, contact darkening, edges, vignette and grade are applied to the final image
  for every material; nothing bakes light into a print.

## 6. Budget, checks and limits

| | Light | Showcase |
|---|---|---|
| Fibre texture | 512², one shared material, prints in one atlas | 1024² |
| Prints | Canvas atlas, 4–6 variants per kind | More variants, larger atlas |
| Draw calls | One atlas material for all pieces (papercraft: 400–660 calls → ~40) | Same |

Checks in the lookdev room (`lookdev.md`) **and** under the scene's own stylized light: fibre visible at 1:1, at play
distance and at 6× zoom; no sheen while orbiting; cut edge dark at the silhouette and lit only on the key side; no
white halo; shadows tinted, not grey (`shadowRatios`).
Limit: wet paper, torn fibres and folded crease highlights up close are beyond this recipe; tell the user if the camera
will get that close.
