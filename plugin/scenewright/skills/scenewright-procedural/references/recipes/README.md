# Recipes — scenewright-procedural

Read this when: you are building one specific object or effect and want a proven recipe for it. Open only the recipe
whose keywords match; general principles stay in the topic files under `references/`.

Each recipe is one file of at most 80 lines with the same sections: **When to use**, **Principle and why**,
**Minimal code**, **Knobs**, **Cost**, **Pitfalls**, **How to verify**. Numbers in a recipe are starting points: tune
them in the scene's own check rounds, never treat them as a fixed look. Cost is for an integrated-GPU laptop at
DPR ≤ 1.5: low (well under 1 ms), medium (1–3 ms), high (more; small screen areas only).

| Recipe | Keywords | What it gives | Cost |
|---|---|---|---|
| [asian-curved-roof](asian-curved-roof.md) | temple, pagoda, pavilion, gate, curved roof, eaves, swept corners | Hip roof with sagging slopes and corner-only uplift, underside and fascia from one height function | low |
| [chladni-modes](chladni-modes.md) | Chladni, standing wave, nodal lines, bell, drum, vibration, audio visual | Mode patterns of plates and membranes with even nodal lines and strike rings | low |
| [crt-screen](crt-screen.md) | CRT, retro TV, arcade monitor, scanlines, phosphor, VHS glitch | Curved tube post pass with phosphor mask, scanlines, colour fringe and tape glitch | low |
| [foreground-cutout](foreground-cutout.md) | foreground, framing, grass mound, bushes, cut-out layer, parallax depth | Code-painted foreground planes with feathered borders, sway by height and fog per layer | low |
| [fur-parting](fur-parting.md) | fur, moss, grass, carpet, hair, pointer, hover, parting, strands | Instanced strands that part along the surface under the pointer and spring back | medium |
| [light-beam-laser](light-beam-laser.md) | laser, light rays, sunburst, beam, scanner, haze, spokes | Beams with Gaussian core, heavy-tailed haze halo, constant-width spokes and prism fringe | low |
| [lightning-arc](lightning-arc.md) | lightning, electric arc, spark gap, Tesla, magic bolt, pointer bolt | Jagged arc pinned at both ends, rational glow, one shape per strike | low |
| [neon-sign-2d](neon-sign-2d.md) | neon, glowing sign, shop sign, neon text, flicker, Canvas 2D | Stroked tube glyphs with baked spill, bloom and specular layers; flicker by dirty rectangle | low |
| [pixel-art-dither](pixel-art-dither.md) | pixel art, retro, 8-bit, dither, Bayer, palette, low-res | Low-res buffer scaled by CSS, Bayer ordered dither and palette lookup | low |
| [ripple-water-reflection](ripple-water-reflection.md) | ripples, pond, puddle, reflecting pool, rain on water, planar reflection | Analytic radial ripple normals, mirrored-camera reflection with streaks, Fresnel and sun glint | medium |
| [spark-fringe-2d](spark-fringe-2d.md) | burning edge, sparks, flame outline, fur of light, badge, logo particles, curl noise | Canvas 2D particles born on a mask edge, moved by a precomputed curl field, batched strokes | medium |
| [stateless-vortex-particles](stateless-vortex-particles.md) | vortex, swirl, embers, galaxy, particle storm, GPU particles | Particles as pure functions of time and seed: life phase, radius-driven spin, fades | low |
| [text-on-path](text-on-path.md) | text on path, curved text, circular text, logo outline, glyph morph | Arc-length tables, quantised glyph rotation for cache hits, polar-angle pairing for morphs | low |
