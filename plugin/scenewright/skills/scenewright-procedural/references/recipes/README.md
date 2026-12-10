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
| [autotile-2d](autotile-2d.md) | tile map, autotile, cave edges, dungeon walls, platformer ground, bitmask, 47-tile | Edge pieces chosen by a 4- or 8-bit neighbour mask, tiles painted in code into an atlas | low |
| [caustic-photon-splat](caustic-photon-splat.md) | caustics, pool floor, shallow sea, light under water, glass of water, refracted sunlight | Refracted light packets from an analytic water surface splatted additively into a half-float map; focus and colour fringes follow the real waves | medium |
| [chladni-modes](chladni-modes.md) | Chladni, standing wave, nodal lines, bell, drum, vibration, audio visual | Mode patterns of plates and membranes with even nodal lines and strike rings | low |
| [crt-screen](crt-screen.md) | CRT, retro TV, arcade monitor, scanlines, phosphor, VHS glitch | Curved tube post pass with phosphor mask, scanlines, colour fringe and tape glitch | low |
| [crumble-rebuild-board](crumble-rebuild-board.md) | crumble, level collapse, board breaks apart, island falls, rebuild, level transition | Chunked board that falls in a diagonal sweep with props attached, then a new board rises | low |
| [dungeon-rooms](dungeon-rooms.md) | dungeon, crypt, cave, rooms, corridors, boss room, treasure room, roguelike | Seeded rooms joined by a spanning tree plus near loops, boss and hoard by walking distance, caves by warped lookup | low |
| [felt-toys](felt-toys.md) | felt, plush, appliqué, sewn toy, baby mobile, stitch, felt letters, craft title, handmade | Silhouettes that name the toy at phone size, stitches along the outline, letters as one smooth-union piece, flush details | low |
| [foreground-cutout](foreground-cutout.md) | foreground, framing, grass mound, bushes, cut-out layer, parallax depth | Code-painted foreground planes with feathered borders, sway by height and fog per layer | low |
| [fur-parting](fur-parting.md) | fur, moss, grass, carpet, hair, pointer, hover, parting, strands | Instanced strands that part along the surface under the pointer and spring back | medium |
| [heat-haze-distortion](heat-haze-distortion.md) | heat haze, shimmer, hot air, fire, exhaust, desert road, mirage, schlieren | Screen gradient of a half-res heat buffer shifts what lies behind the plume, scaled by depth parallax; road mirage | low |
| [ink-edges-one-sided](ink-edges-one-sided.md) | ink outline, pen lines, edge detection, silhouette, crease, G-buffer, hidden hero, x-ray outline, raymarched figure contour | One-sided silhouettes, creases and folds from normal/depth/family id, a ghost outline behind scenery, contours from the raymarch miss distance | low |
| [instanced-part-characters](instanced-part-characters.md) | many units, army, monsters, crowd, tower defense, rigid parts, shatter, debris | One InstancedMesh per body-part kind posed by matrix chains; death shatters the captured pose | low |
| [kelvin-wake](kelvin-wake.md) | boat wake, ship wake, V wake, Kelvin, swimming creature, water trail | Transverse and divergent wave families in the 19.47° wedge, spacing from speed, filtered by pixel footprint | low |
| [light-beam-laser](light-beam-laser.md) | laser, light rays, sunburst, beam, scanner, haze, spokes | Beams with Gaussian core, heavy-tailed haze halo, constant-width spokes and prism fringe | low |
| [lightning-arc](lightning-arc.md) | lightning, electric arc, spark gap, Tesla, magic bolt, pointer bolt | Jagged arc pinned at both ends, rational glow, one shape per strike | low |
| [neon-sign-2d](neon-sign-2d.md) | neon, glowing sign, shop sign, neon text, flicker, Canvas 2D | Stroked tube glyphs with baked spill, bloom and specular layers; flicker by dirty rectangle | low |
| [one-canvas-scroll-page](one-canvas-scroll-page.md) | product page, Apple-style scroll, hero grows to full screen, shrink into section, sticky stage, one WebGL context, FLIP, placeholders | One canvas over a sticky stage draws a view whose rect follows DOM placeholders: hero → full-screen film → section, equal handover frames | low |
| [oklab-gradients](oklab-gradients.md) | gradient, sky colours, time of day ramp, palette, fog tint, muddy middle, colour blend, Oklab, OkLCh | Ramps mixed in Oklab / OkLCh: even lightness, kept saturation, gamut clamp; baked to a lookup row | low |
| [parallax-layers-2d](parallax-layers-2d.md) | parallax, side-scroller background, layers, clouds, stars, 2D scrolling | Absolute-offset wrapped layers baked in code, tile count from the view, pixel snap | low |
| [pencil-hatching](pencil-hatching.md) | coloured pencil, ballpoint, hatching, sketch, drawn look, paper, cross-hatch shading, boil, night as indigo | Strokes of constant screen width by log2 detail levels, held in paper space on a camera basis, shade as a deeper same-hue pencil, light as bare paper | medium |
| [pencil-icons-canvas](pencil-icons-canvas.md) | item icons, inventory art, class plates, cards, hand-drawn UI, pen wobble, hatching in Canvas 2D | Seeded pen runs with pressure and overshoot, hatching through a keep(x, y) function in 3 Path2D buckets, cached per item | low |
| [pixel-art-dither](pixel-art-dither.md) | pixel art, retro, 8-bit, dither, Bayer, palette, low-res | Low-res buffer scaled by CSS, Bayer ordered dither and palette lookup | low |
| [pixel-diorama-render](pixel-diorama-render.md) | pixel 3D, isometric pixel, 2.5D, miniature pixel art, texel snap, sharp bilinear | Orthographic scene at a pixel budget, texel-snapped camera with sub-texel remainder, mild Bayer quantise, sharp-bilinear upscale | low |
| [pixel-font-hud](pixel-font-hud.md) | pixel font, bitmap font, HUD, retro UI, game counters, icons, health hearts | String glyphs and icons cached and drawn at whole scales, clipped-corner plates, HUD scale from screen size (`templates/pixel-font.js`) | low |
| [rain-rings-stateless](rain-rings-stateless.md) | rain on water, raindrops, pond in rain, puddle rings, drizzle | Per-cell drops from `fract(rate·t + hash)`, chirped ring packets with a splash, faded by pixel footprint | medium |
| [raymarch-cell-props](raymarch-cell-props.md) | ray-marched props, endless trees, SDF scatter, prop texture, chunk streaming, cellExit | One prop per cell marched with cell-exit clamped steps, bisected ground hit, toroidal chunk cache | medium |
| [ripple-water-reflection](ripple-water-reflection.md) | ripples, pond, puddle, reflecting pool, rain on water, planar reflection | Analytic radial ripple normals, mirrored-camera reflection with streaks, Fresnel and sun glint | medium |
| [scene-transition](scene-transition.md) | transition, wipe, cross-fade, cut between scenes, promo, intro, title card, gl-transitions | Two shots rendered into linear targets, one gl-transitions shader mixes them by progress, every parameter set | low |
| [scroll-segment-player](scroll-segment-player.md) | scroll page, scrollytelling, scroll to play, film on scroll, scroll bar, rest points, wheel, swipe | One gesture plays the film at 1x to the next rest point, the scroll bar driven from `t`; extend, reverse, drag and settle, cross-fades | low |
| [spark-fringe-2d](spark-fringe-2d.md) | burning edge, sparks, flame outline, fur of light, badge, logo particles, curl noise | Canvas 2D particles born on a mask edge, moved by a precomputed curl field, batched strokes | medium |
| [sprite-to-voxels](sprite-to-voxels.md) | voxel, sprite to 3D, extrude pixel art, spinning pickup, 2.5D item | One cube per opaque pixel, hidden faces dropped, merged vertex-coloured mesh | low |
| [stateless-vortex-particles](stateless-vortex-particles.md) | vortex, swirl, embers, galaxy, particle storm, GPU particles | Particles as pure functions of time and seed: life phase, radius-driven spin, fades | low |
| [text-on-path](text-on-path.md) | text on path, curved text, circular text, logo outline, glyph morph | Arc-length tables, quantised glyph rotation for cache hits, polar-angle pairing for morphs | low |
| [typewriter-text](typewriter-text.md) | dialogue, typewriter, text reveal, NPC text, subtitles, typing sound | Fixed layout revealed with punctuation pauses, leftover-time carry, silent skip, per-glyph blip | low |
| [vfx-timeline-loop](vfx-timeline-loop.md) | spell, power-up, energy nova, shockwave, charge and release, seamless loop, looping noise | One phase function returns every envelope (build, snap, recovery); wrap-safe events; two-layer looping noise without contrast pulse | low |
