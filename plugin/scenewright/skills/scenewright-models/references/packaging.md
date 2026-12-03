# Packaging and release

Read this when: you deliver a page with models: single file vs folder, base64 embedding, credits on release.

Three options, chosen by how the user will open the page. If they haven't said, use a **folder** and say so.

| Option | Layout | Fits when | Caveats |
|---|---|---|---|
| **Folder** (default) | `index.html`, `models/*.glb`, `CREDITS.md`, (`libs/` for Draco/KTX2) | Served, deployed to the web | Not openable via `file://` |
| **Single file** | `index.html` with Three.js + code + base64 GLB | Sending one file, offline, demos | GLB grows 33 %; fine below about 10 MB of models; meshopt only (no Draco/KTX2) |
| **Remote** | Small page, models at another URL (CDN, separate store) | Large models shared by several pages | Needs network; CORS must allow it; pin URLs by version |

## Folder

- Optimized models in `models/`; originals (`models/src/`) **never** go to the web.
- Local test: `python3 -m http.server 8000` in the folder, open `http://localhost:8000/`.
- A real server should enable gzip/brotli for `.glb` (meshopt compresses well on top of HTTP compression) and send
  `Content-Type: model/gltf-binary`.
- Deploy: the web root holds only public files; notes, config and `models/src/` stay outside it.

## Single file

Embed the meshopt-compressed GLB as base64 and load with `GLTFLoader.parse` instead of `load`:

```html
<script type="application/octet-stream" id="glb-pizza">BASE64...</script>
<script type="module">
  const b64 = document.getElementById('glb-pizza').textContent.trim();
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const gltf = await loader.parseAsync(bytes.buffer, '');
</script>
```

Packing script (Node, build machine, no dependencies) — replaces `<!--GLB:name-->` in the HTML with the tag above:

```js
// node pack.mjs src.html out.html models/
import { readFileSync, writeFileSync } from 'node:fs';
const [src, out, dir] = process.argv.slice(2);
const html = readFileSync(src, 'utf8').replace(/<!--GLB:([\w-]+)-->/g, (_, name) =>
  `<script type="application/octet-stream" id="glb-${name}">${readFileSync(`${dir}/${name}.glb`).toString('base64')}</script>`);
writeFileSync(out, html);
```

- Three.js must be inside the file too (bundle with esbuild/Vite, see `scenewright-procedural` `threejs.md` §2); `MeshoptDecoder`
  already embeds its wasm.
- Textures in the GLB are already WebP/JPEG and base64 doesn't compress them: for a smaller file, shrink textures.
- Measure opening time: decoding tens of MB of base64 blocks the main thread; show a loading screen first.

## Credits on release

- `CREDITS.md` ships with the folder; in a single file, copy its content into an HTML comment at the top.
- CC-BY models: add a visible credit line (screen corner, an "About" panel), not only in the file.
- User-provided models: no visible line needed unless the user wants one.
