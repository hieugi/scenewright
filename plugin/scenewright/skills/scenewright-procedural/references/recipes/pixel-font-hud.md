# Pixel font and pixel HUD drawn in code

Read this when: a pixel-art game or a pixel-rendered scene needs counters, banners, menus, tooltips, damage numbers
or dialogue in a crisp bitmap font with matching icons, without font files or image atlases.
Owner: scenewright-procedural. Code: `templates/pixel-font.js` (font, icons, plate, HUD scale; tested by
`tests/pixel-font.test.mjs`). Related: `typewriter-text.md`, `canvas-type.md` §4 and §12, `scenewright-gameplay` `feedback.md` §7.

## When to use
Any HUD over a pixel style: classic 2D games, pixel dioramas, retro screens. For smooth vector text use
`canvas-type.md` instead.

## Principle and why
- **Glyphs as strings:** `'.###./#...#/...'`, rows joined by `/`; an `N:` prefix drops a glyph N rows (lower case,
  punctuation). The whole font is readable and editable in the source, with no file to load.
- **Draw once, scale whole:** each (string, colour, shadow, outline) is rasterised once at scale 1 into a small cached
  canvas, then drawn at an integer scale with smoothing off and rounded coordinates. Fractional scales or positions
  blur bitmap text.
- **Icons the same way:** rows of palette keys (`'oYGGGGgo'`), one character per colour, `.` transparent.
- **HUD scale from physical size:** `cssH / 430` CSS px per font pixel (clamped to 1.6–4), times DPR, rounded to a
  whole number of device px and never below 2; step it down until the widest row fits between the safe-area insets.
- **Plates with clipped corners** (two overlapping rectangles per layer) read as pixel UI without any image.

## Minimal code
```js
import * as PX from './pixel-font.js';
const s = PX.hudScale({ cssW: innerWidth, cssH: innerHeight, dpr: devicePixelRatio, needW: 230,
  safeL: insetL, safeR: insetR });                       // device px per font pixel
ctx.imageSmoothingEnabled = false;
const w = (PX.measure('Wave 4') + 8) * s, h = (PX.LINE + 4) * s;
PX.plate(ctx, 12 * s, 12 * s, w, h, s, { border: '#5d4c35', fill: 'rgba(9,11,17,.86)', hi: '#e8b04a' });
PX.icon(ctx, 'flame', 16 * s, 14 * s, s);
PX.text(ctx, 'Wave 4', 26 * s, 14 * s, s, '#e8b04a', { shadow: '#0b0d14' });
PX.text(ctx, `${gold}`, x, y, s, '#efe4cd', { align: 'r', outline: '#0b0d14' }); // numbers right-aligned
```

## Knobs
Scale 2–5 device px; outline for text over the scene, shadow for text on plates; banner text one or two scales larger
than the HUD; plate fill alpha 0.8–0.94; cache size about 500 entries (numbers that change every frame churn it).

## Cost
Low: one `drawImage` per string after the first draw. Rasterising a new string costs a few hundred `fillRect`s once.

## Pitfalls
- Drawing on a canvas that is CSS-scaled by a non-integer factor blurs everything: size the HUD canvas in device
  pixels (`width = innerWidth * dpr`) and draw at whole scales.
- A counter that changes every frame creates a new cache entry each time; cache digits separately or draw per glyph.
- The font is ASCII plus a few symbols. Missing characters show one replacement box; Vietnamese and other scripts
  need precomposed glyphs and two more rows above the cap line (`canvas-type.md` §12).
- Tweening a bitmap glyph's scale (typewriter pop-ins) blurs it; animate position and alpha only.
- Text that must stay readable over a moving scene needs an outline or a plate, never colour alone.

## How to verify
Screenshot at DPR 1 and with phone emulation at DPR 3 (`tb-run.sh shot`); crop with `ab-sheet.mjs --crop ... --nearest`:
every glyph pixel is a square of exactly `s` device pixels, with no grey edge pixels. Narrow the window until the HUD
steps its scale down instead of clipping.
