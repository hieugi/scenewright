# Test toolkit

Headless Chromium through Playwright. On a machine without a GPU, WebGL and WebGPU run in software (SwiftShader), so these
tools **check the image, not fps**.

`measure.mjs` and `ab-sheet.mjs` need only Node (they read and write PNG themselves). Run every other `.mjs` script through `tb-run.sh` (sets extra system libraries for Chromium and a time limit):

```bash
scripts/tb-run.sh <script.mjs> [args...]
```

Environment variables (all optional, no machine-specific defaults):

| Variable | Meaning | If unset |
|---|---|---|
| `TB_PLAYWRIGHT_DIR` | A `node_modules` folder that contains `playwright-core` | Node resolves `playwright-core` normally from the scripts folder |
| `TB_CHROME` | Path to a Chromium executable | Playwright uses its bundled Chromium (`npx playwright install chromium`) |
| `TB_CHROME_LIBS` | Extra system library folder for Chromium (prepended to `LD_LIBRARY_PATH`) | Nothing added |
| `TB_TIMEOUT` | Time limit in seconds | 900 |

| Script | What it does | Usage |
|---|---|---|
| `shot.sh` / `shot.mjs` | Screenshots a page at given seconds after load; writes console output and page errors to `console.log`; if the page has `window.__check()`, writes `check.json` after the last shot and prints `info.render` (calls, triangles). **Exits 3 when the page logged errors** (`--allow-errors` to ignore). Named sizes: `hd reel story square feed 4k ultrawide scope` (`references/formats.md`), `--scale=0.5` for quick software checks. Pages with module imports or external files: pass `http://127.0.0.1:<port>/...` instead of a file path | `shot.sh <file.html \| url> <out> [secs...] [--size=WxH\|reel...] [--scale=0.5] [--query=a=1&b=2]` |
| `measure.mjs` | **Pure Node, no browser.** Frame metrics with PASS/WARN gates and fix hints (`references/verify-gates.md` §8): exposure, colour of shadows and highlights, corner falloff, sharp band and depth of field, grain, detail, palette distance. Profiles `day night flat`; `--target` (target or approved baseline), `--palette "#hex,..."`, `--calibrate` (ranges from approved frames), `--ranges`, `--compact`, `--json`, `--strict` (exit 1 on WARN). The JSON also carries `nonGrayPx` / `grayMax` for strict-grey frames (`scenewright-lighting` `references/verify.md` §2) | `node measure.mjs <frames.png...> [options]` |
| `ab-sheet.mjs` | **Pure Node.** Blind A/B sheet for a critic subagent: one PNG on grey, labels A/B/C only, order seeded from the file contents (byte-identical re-runs), crop rows (`--crop X,Y,W,H --nearest`), key in `keys/`; `--reveal` for a labelled sheet for people | `node ab-sheet.mjs [--ref target.png] <imgs...> --out ab/sheet_NN.png` |
| `grade.mjs` | Static file checks (external references, data URIs, seed), synchronised shots, warmth, brightness, contrast, frame-to-frame difference | `tb-run.sh grade.mjs <run folder>` (reads `outputs/index.html`) |
| `frames.mjs` | Frame-exact captures via `?manual=1` + `__renderAt(t)` (page clock, not wall time): walking characters and scripted runs (`--query=reel=<name>`) land at the same place on any machine; writes `check.json`; exits 3 on page errors | `tb-run.sh frames.mjs <url> <out> <t...> [--size=...] [--query=...]` |
| `loop.mjs` | **Pure Node.** Keeps a manual or autopilot review loop (`references/autopilot.md`): `estimate` (tokens and time to show the user; counts builders and critics, round 1 builds, later rounds fix), `init` (autopilot only with the user's quoted agreement and caps), `gates` (hard gates read from `check.json` and `console.log`), `record` (gates, critic scores, regression judge; the script times the round), `decide` → CONTINUE / STOP / ASK_USER (exit 0 / 10 / 20), `resume`, `show`; refuses incomplete, hand-written or edited input (exit 2); state in `LOOP.json` | `node loop.mjs estimate --scene large --max-rounds 5 --builders 6` |
| `compare-look.mjs` | Compares two versions at the same `t` via `?manual=1` + `__renderAt`; writes side-by-side images, both frames, and `look.json` (mean, contrast, pixel parity: `maxDiff`, PSNR, `pctGt3`, MAD; `references/verify.md` §5) | `tb-run.sh compare-look.mjs <base.html\|url> <new.html\|url> <out> [t...]` (module pages: HTTP URLs) |
| `flicker.mjs` | Flicker: N consecutive frames, per-pixel standard deviation over time. `--orbit=2`: camera stability instead, the camera steps 2° per frame at a fixed `t` (needs `window.__ctx`); prints `mad1` and `mad2` (`references/verify-gates.md` §12) | `tb-run.sh flicker.mjs <file.html \| url> <t0> [N] [--orbit=2] [--out=dir]` |
| `glsl-lint.mjs` | Static GLSL lint without a browser: reversed `smoothstep`/`clamp` literal ranges and `pow` of a negative literal (errors), sine hashes (warning), in `.glsl` files, GLSL template literals of `.js`/`.html` and `glsl` fences of `.md` (`references/verify-gates.md` §8). Exit 0 no error, 1 errors | `node glsl-lint.mjs <file or dir> [...] [--errors-only] [--json]` |
| `glsl-check.mjs` | WebGL2 compile gate (`--compile-only`, prints the compiler log) and known-answer shader checks: one test group per channel of a small RGBA8 target, all white = pass, a negative control per channel via `CHECK_BREAK`; `--self-test` shows the pattern (`references/verify-gates.md` §8). Exit 0 pass, 1 fail, 2 compile error, 4 a control that cannot fail | `tb-run.sh glsl-check.mjs [--compile-only] <frag.glsl> [more.glsl...] [--size=64x32]` |
| `screen-lock.mjs` | Objects glued to the screen: turns the camera 15° and lists every object whose screen position does not move while the scene does; objects that follow the camera on purpose declare `userData.followsCamera`. Needs `window.__ctx` {scene, camera, THREE} and `window.__setCamera` (`references/conventions.md`); exits 1 on undeclared screen-locked objects, 3 on page errors (`references/verify-gates.md` §12) | `tb-run.sh screen-lock.mjs <url> [--deg=15] [--query=...]` |
| `sheet.mjs` | Tiles several images into one labelled grid | `tb-run.sh sheet.mjs <out.png> <columns> <images...>` |
| `variants.mjs` | Captures variants via `__setVariant` + `__renderAt`, with measurements | `tb-run.sh variants.mjs <file.html> <out> --list=...` |
| `record-sfx.mjs` | Records Web Audio per button press (raw PCM, no speakers needed), exports WAV and metrics | `tb-run.sh record-sfx.mjs <file.html> <out>` |
| `ab-visual.mjs` | Blind A/B image comparison page for two runs `with_skill` / `without_skill` | `tb-run.sh ab-visual.mjs <case> <page out> <key file> "<title>" [secs...] [--base=<HTTP URL of the case>]` (pages loading local modules need `--base`) |
| `listen-page.mjs` | Blind A/B listening page from two recording folders | `node listen-page.mjs <case> <key file>` |
| `lanfwd.py` | TCP forward from a LAN IP to a port that only listens on `127.0.0.1` | `python3 -I lanfwd.py <LAN IP> <outer port> <inner port>` |

Notes:
- Keep the A/B label key **outside** the folder served over HTTP, and out of critic prompts; name sheets neutrally
  (`sheet_07.png`), since the critic sees the path.
- Put the A/B page and the `A/`, `B/` symlinks outside the `iteration-N` folder, so skill-creator's benchmark aggregation
  doesn't treat them as configurations.
- A heavy scene can take more than 30 seconds per frame in software; `shot.mjs` waits up to 240 seconds per screenshot.
