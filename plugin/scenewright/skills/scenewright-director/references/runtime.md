# Choosing the renderer (runtime)

Settled in stages 1–2 and written into `SCENE-BRIEF.md` §3. It decides which sibling helpers apply: `scenewright-lighting` helpers and
the `scenewright-materials` lookdev room are Three.js; in hand-written WebGPU or WebGL2 the siblings keep their principles and write
them in shaders.

## Who chooses

- The user named it ("use Three.js", "a 2D game") → do that.
- The brief answers it (a full-screen raymarched scene needs no engine) → pick it, one-sentence reason.
- Otherwise, if the choice changes the result a lot → **offer 2–3 options with trade-offs** (size, build speed, looks, weak
  machines, network) in the stage-1 round, e.g. "2D Canvas: light, fast, flat" / "hand-written 3D: small file, full shader
  control" / "Three.js: PBR, shadows, skeletons built in, +700–900 KB".

The profile narrows the options first (`profiles.md`): **light** uses WebGL2 or Canvas 2D, WebGPU only with a fallback.

## Options

| Renderer | Choose when |
|---|---|
| Hand-written WebGPU | Very small (under 100 KB), full shader control, compute, millions of instances; scenes to watch or export. Showcase or video profile. |
| Three.js (WebGL2/WebGPU) | 3D games with physics, many mesh types, rigged characters, PBR + shadows + environment out of the box, models (`scenewright-models`), fast to build; about 700–900 KB of engine. Details: `scenewright-procedural` `references/threejs.md`. |
| Hand-written WebGL2 | Must run everywhere: old machines, browsers without WebGPU, plain `http://` in the LAN (WebGPU needs https or localhost). Full-screen raymarching (sky, clouds, heightmap terrain) doesn't need WebGPU; both versions of the sky-flight demo used WebGL2. |
| Canvas 2D | 2D games (rigged vector characters, sprite atlases drawn at load: `scenewright-procedural` `references/characters.md`), UI, and text, logos, signs and decals drawn as textures for 3D. |

## Runtime checks

- No WebGPU: check `navigator.gpu`, show a clear message or fall back to WebGL2.
- No Web Audio: run silently, don't crash.
