# Formats: aspect ratios, sizes, safe areas, video export

One scene, many frames: a 16:9 film, a 9:16 Reel, a square or 4:5 post, a 4K master, an ultrawide still, a phone page.
What changes per shape, the standard sizes, where vertical platforms cover the frame, what scales with resolution and an
encode every platform accepts, and how a film page is cut and recorded (§6a, `scripts/record.mjs`). Frame-exact capture
inside a page (WebCodecs, fixed time step): `scenewright-procedural` `references/animation-video.md` §4.

Read this when: the brief names a platform, screen or size (Reels, TikTok, Shorts, YouTube, a poster, 4K, "for mobile"),
or any frame that is not 16:9; before capturing deliverables; before exporting a video.

Adapted from papercraft's `references/formats.md` (https://github.com/xikhar/papercraft, MIT, (c) 2026 Shikhar).

Contents
1. One scene, many frames
2. Framing a shape
3. Composition by shape
4. Standard sizes and vertical safe areas
5. What scales with resolution
6. Video encode (6a. Films: storyboard, transitions, recording)
7. Interactive pages on phones
8. Checks

## 1. One scene, many frames

- **Author for 16:9, deliver in any shape.** Write the views for 16:9 and derive every other shape from them, so one
  scene serves a film, a Reel and a square post without three sets of numbers.
- **The same world in every format.** A format only decides how much of the world the frame shows. Seed generated
  content per cell or per object (`scenewright-procedural` principle 1), never from one running stream, or each format builds a
  different world.
- **Name the format in `SCENE-BRIEF.md`** (aspect, pixel size, fps, length, platform) before the first capture, and
  capture review frames at that shape: a frame checked at 16:9 says little about the Reel.

## 2. Framing a shape

The page takes its output frame from `?size=1080x1920` (exact pixels, shown scaled to fit) or `?aspect=9:16` (the
largest frame of that shape in the window), else the window.

| Shape | What the frame shows | Subject |
|---|---|---|
| Wider than 16:9 (21:9, 2.39:1) | same vertical field, more world at the sides | where you put it |
| 16:9 | the authored view | off-centre, on a third |
| 16:10 … 1:1 | same vertical field, less at the sides | swings toward the middle as the frame narrows |
| 4:5, 3:4 | the short side keeps the lens, slightly closer | near the middle, lifted a little |
| 9:16 | the 16:9 camera turned upright, ~1.33× closer | near the middle, ~42 % from the top |

- **The short side keeps the lens.** In a tall frame the horizontal field equals the 16:9 vertical field, so perspective
  and subject size against the short side stay as designed (Three.js: set `camera.fov` from the short side when
  `aspect < 1`).
- **Tall frames come closer** (about 1.33× at 9:16, less toward square): a phone frame is a few centimetres wide.
- **Narrow frames swing toward the subject** (the hero or landmark), so a subject on the right third of 16:9 does not
  fall off a 9:16 frame.
- **Things that scale with pixels scale with the short side** (§5).
- **Lay out by aspect ratio, never by pixels.** Every block on the frame (a title card, a caption zone, the clear box
  around the subject) is a fraction of the frame's width or height, recomputed on every resize and every capture size;
  never a CSS px height measured once. Keep a margin on every "stays on screen" quantity (≥ 10 % of its limit), not an
  exact fit. *Why:* in a film page two checks passed at 960×540 and failed at 1920×1080: a title block kept its height
  in CSS px from the first layout while the checks re-laid the page out at another size, and a word in the tall frame
  had zero margin at its edge.
- **Nothing pops at the frame edges at wide aspects.** Whatever is in frame at a cut or a rest point either enters
  from outside the frame or is there from the start; nothing appears or vanishes while visible. Place the world for the
  widest supported frame (21:9, even 32:9), not for 16:9. *Why:* a 21:9 frame shows sides that 16:9 never showed, so
  props parked "off screen" at 16:9 blink in and out there; on an ultrawide monitor planets vanished as they left the
  16:9 composition. Check by projecting each object's bounds per frame at 4:3, 16:9, 21:9, 32:9 and 9:16: count the
  frames where an object's visible area jumps from 0 or to 0 away from the frame edge.

## 3. Composition by shape

- **16:9 and wider:** subject on a third, a leading line crossing the frame. Ultrawide adds world at the sides: fill it.
- **1:1 and 4:5 (feed posts):** centred and stacked: landmark above, subject in the middle, the leading line entering
  from a bottom corner. Profile grids crop posts to 3:4.
- **9:16 (Reels, Stories, TikTok, Shorts):** read top to bottom: far things at the top, subject and action around 40 %
  from the top, the lower third calm (captions and buttons go there), everything that matters inside the safe box (§4).
  A tall frame sees further: the far rows need content.

## 4. Standard sizes and vertical safe areas

Masters as of November 2026 (check the platform's current spec before a delivery). `scripts/shot.sh --size=<name>`
knows the names in bold.

| Destination | Aspect | Size |
|---|---|---|
| YouTube, web film | 16:9 | **hd** 1920×1080, 2560×1440, **4k** 3840×2160 |
| Shorts, Reels, Stories, TikTok | 9:16 | **reel** / **story** 1080×1920 (Meta ads: 1440×2560) |
| Instagram / Facebook feed | 4:5, 1:1 | **feed** 1080×1350, **square** 1080×1080 |
| Ultrawide | ~21:9 | **ultrawide** 2560×1080 |
| Cinema scope | 2.39:1 | **scope** 2048×858 |

On a 1080×1920 frame the platforms cover: top ≈ 288 px (15 %), bottom ≈ 672 px (35 %), left ≈ 120 px, right ≈ 192 px
(button column). **The box every platform leaves clear: x 120–888, y 288–1248.** Keep the subject, the landmark and any
burned-in text inside it. Feed crops of a 9:16 frame (centred): 4:5 keeps y 285–1635, 1:1 y 420–1500. A `?safe=1` overlay
that draws the box is a preview aid, never in a deliverable. **The box is for social video only**: on a web page in a
portrait phone nothing covers the frame, so captions sit at the bottom (above `env(safe-area-inset-bottom)`) and an
end card is centred. *Why:* a promo page that used the platform box put its captions and tagline mid-screen on phones.

Frame rates: 30 or 60 for web and social, 24 for a film look, 25/50 in PAL regions.

## 5. What scales with resolution

- **Blur radii, line widths, grain, outline widths** scale with the frame's short side (pick one calibration, e.g.
  1080 px), so a 4K frame and a 1080p frame look the same, one sharper.
- **Procedural detail** (texture bake size, print density) follows the resolution in video; a live page keeps 1× so
  phones build fast.
- **Cost per frame** grows with pixels; video is captured on the fixed clock, so real fps does not matter.
- **Limits:** a canvas side above ~16k px or a texture above the device maximum fails; above 4K render tiles
  (`camera.setViewOffset`) or stay at 4K.

## 6. Video encode

H.264 High, yuv420p, BT.709 tagged, limited range, closed GOP of half a second, `+faststart`: what YouTube, Meta, TikTok
and X all accept.

```text
ffmpeg -framerate 30 -i f_%05d.png -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv" -c:v libx264 -profile:v high -preset slow -crf 18 -g 15 -bf 2 -movflags +faststart out.mp4
ffmpeg -i out.mp4 -i sound.wav -c:v copy -c:a aac -ar 48000 -b:a 192k -shortest final.mp4
```

- Loudness about **−16 LUFS** integrated for the web, true peak ≤ −1 dBTP (`scenewright-audio` (`references/synthesis.md`)).
- CRF 18 is visually clean; for a bitrate target: 1080p ≈ 8 Mbps (12 at 60 fps), 2160p ≈ 35–45 Mbps.
- **The first frame is complete**: every platform shows it as the preview before play, so no fade-in from black or
  from a blank; the shot is already lit and composed at `t = 0`. Fade out at the end if wanted (~0.4 s, picture and
  sound together), and ramp the sound in over 20 ms so the first sample does not click.
- Reels and Shorts loop: let the last frame lead back to the first.

### 6a. Films: storyboard, transitions, recording

A promo or an intro is one page that plays a film: shots on one clock, transitions between them, captions in the DOM.
- **Storyboard first, in the brief**: per shot its start, length, camera move, the one thing the viewer must read, the
  caption and its time on screen, the transition out and its length. Keep it in the page too as `window.__film`
  (`conventions.md` §3), so captures and gates read the same cut times as the film.
- **Captions**: DOM text over the canvas, animated with CSS on the same `t` (`frames.mjs` and `record.mjs` set the
  CSS to the frame's time). A caption stays at least 1.5 s plus 0.3 s per word, and leaves before a transition starts.
- **Transitions** between shots: `scenewright-procedural` `recipes/scene-transition.md` (gl-transitions, every frame
  through targets, checked with `glsl-check.mjs --transition`). Match the transition to the motion, one or two kinds
  per film.
- **Sound** follows the cuts: `__renderAudio` builds the same graph as the live page in an `OfflineAudioContext` and
  schedules every event on video time (`scenewright-audio`; `animation-video.md` §5).
- **Record**: `scripts/record.mjs page.html out.mp4 --size=hd --fps=60 [--fade-out=0.4] [--gpu]` draws each frame with
  `__renderAt(t)`, sets the CSS, pipes the frames to ffmpeg with the settings above, adds the page's sound, and checks
  the first frame (not black, not blank, not the start of a fade) and the loudness. One run per shape (`--size=reel`
  with its own framing, §2). Software rendering takes about 0.5 s per 960×540 frame; record finals on a GPU.
- **A film that is also a scroll page** plays one segment per gesture at 1x to the next rest point, the scroll bar
  driven from `t`, never a free scrub: `scenewright-procedural` `recipes/scroll-segment-player.md`
  (`templates/scroll-segments.js`). Mark the rest points in the storyboard and in `__film`.
- **Gates for a film**: the frame at each cut's start and end equals the shot alone (`recipes/scene-transition.md`,
  How to verify), no one-frame pop across each cut (`frames.mjs --dense` then `motion.mjs jumps`), every caption fully
  on screen for its time, and the contact sheet (`sheet.mjs`) read as a story before delivery.

## 7. Interactive pages on phones

- Portrait viewports ~19.5:9–20:9, CSS width ~360–414 px, device pixel ratio 2–3 (cap rendering at 2 on the light
  profile). Size with `100dvh` (or `svh`), not `vh`; keep HTML overlays inside `env(safe-area-inset-*)` with
  `viewport-fit=cover`.

## 8. Checks

- [ ] The brief names every deliverable format (aspect, size, fps, length, platform).
- [ ] Every format captured at its own size from the same scene (`shot.sh --size=reel`, `--scale=0.5` for quick software
      checks).
- [ ] Tall frames: subject inside the safe box, lower third calm, no empty top; narrow frames: subject still in frame.
- [ ] `measure.mjs` per format: it measures at the same short side, so numbers compare across shapes.
- [ ] Video: plays from the first frame (`+faststart`), first frame complete (no fade-in), right frame rate, BT.709,
      loudness checked; a contact sheet at 1 frame per second (`sheet.mjs`) looked at before delivery.
- [ ] Film: storyboard in the brief and in `window.__film`; every transition passes `glsl-check.mjs --transition`.
- [ ] Layout checks pass at the **real target sizes**, not only the capture size: 1920×1080, 2560×1080 (21:9),
      1080×1920 and a 390 px wide phone (390×844), plus any size the brief names (`verify.md` §1).
- [ ] No pops at the edges at 4:3, 16:9, 21:9, 32:9 and 9:16 (§2).
