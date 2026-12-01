# Test toolkit

Headless Chromium through Playwright. On a machine without a GPU, WebGL and WebGPU run in software (SwiftShader), so these
tools **check the image, not fps**.

Run every `.mjs` script through `tb-run.sh` (sets extra system libraries for Chromium and a time limit):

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
| `shot.sh` / `shot.mjs` | Screenshots a page at given seconds after load; writes console output and page errors to `console.log`; if the page has `window.__check()`, writes `check.json` after the last shot. Pages with module imports or external files: pass `http://127.0.0.1:<port>/...` instead of a file path | `shot.sh <file.html \| url> <out> [secs...] [--size=WxH] [--query=a=1&b=2]` |
| `grade.mjs` | Static file checks (external references, data URIs, seed), synchronised shots, warmth, brightness, contrast, frame-to-frame difference | `tb-run.sh grade.mjs <run folder>` (reads `outputs/index.html`) |
| `compare-look.mjs` | Compares two versions at the same `t` via `?manual=1` + `__renderAt`; writes side-by-side images and `look.json` | `tb-run.sh compare-look.mjs <base.html> <new.html> <out> [t...]` |
| `flicker.mjs` | Flicker: N consecutive frames, per-pixel standard deviation over time | `tb-run.sh flicker.mjs <file.html \| url> <t0> [N]` |
| `sheet.mjs` | Tiles several images into one labelled grid | `tb-run.sh sheet.mjs <out.png> <columns> <images...>` |
| `variants.mjs` | Captures variants via `__setVariant` + `__renderAt`, with measurements | `tb-run.sh variants.mjs <file.html> <out> --list=...` |
| `record-sfx.mjs` | Records Web Audio per button press (raw PCM, no speakers needed), exports WAV and metrics | `tb-run.sh record-sfx.mjs <file.html> <out>` |
| `ab-visual.mjs` | Blind A/B image comparison page for two runs `with_skill` / `without_skill` | `tb-run.sh ab-visual.mjs <case> <page out> <key file> "<title>" [secs...] [--base=<HTTP URL of the case>]` (pages loading local modules need `--base`) |
| `listen-page.mjs` | Blind A/B listening page from two recording folders | `node listen-page.mjs <case> <key file>` |
| `lanfwd.py` | TCP forward from a LAN IP to a port that only listens on `127.0.0.1` | `python3 -I lanfwd.py <LAN IP> <outer port> <inner port>` |

Notes:
- Keep the A/B label key **outside** the folder served over HTTP.
- Put the A/B page and the `A/`, `B/` symlinks outside the `iteration-N` folder, so skill-creator's benchmark aggregation
  doesn't treat them as configurations.
- A heavy scene can take more than 30 seconds per frame in software; `shot.mjs` waits up to 240 seconds per screenshot.
