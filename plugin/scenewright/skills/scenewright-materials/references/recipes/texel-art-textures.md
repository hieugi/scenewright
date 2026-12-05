# Texel-art textures: 64×64 code layers and one material for the whole world

Read this when: a pixel-rendered or low-res 3D world (isometric diorama, retro 3D, voxel-ish scene) needs ground, stone,
wood, metal and cloth that read as chunky texels, with few draw calls and no image files.
Owner: scenewright-materials. Template: `templates/texel-textures.js` (tested). Related: scenewright-procedural
`recipes/pixel-diorama-render.md` (the render path), `noise-patterns.md` §1 (seamless noise), `weathering.md` (cover by cause).

## When to use
Scenes drawn at roughly half resolution with a nearest upscale, where real PBR detail would only shimmer. Not for
close-up hero props or photoreal surfaces (use `pbr-bake.js`).

## Principle and why
- **Tiny tileable layers, all in one `DataArrayTexture`:** 11 layers of 64×64 (dirt, rock, masonry, wood, cobble,
  metal, slate, cloth, plain, bone, thatch). Every noise has an integer period that divides 64, so each layer tiles.
  RGB is an albedo **multiplier** (1.0 = byte 127.5), A is height.
- **Two filters over the same bytes:** albedo `NearestFilter` keeps the blocky texel look; height `LinearFilter`
  gives a smooth bump from screen derivatives, so the light still rolls across stones.
- **One material for everything:** geometry carries colour per vertex and a `vec4 aSurf = (layer, roughness, sway,
  emissive)`. The shader picks the layer, multiplies the vertex colour, sets roughness, sways leaves, adds glow. A whole
  board merges into a few meshes; draw calls stay in the tens.
- **Colour jitter per part (±7 %)**, not per vertex, so repeated crates and stones differ like hand-painted props.
- **Cover by world normal** (snow, moss, ash, sand): `smoothstep(level, level + 0.2, worldN.y + noise)`; for cobbles
  fill the joints first (low height) so snow settles between stones.

## Minimal code
```js
import { makeTexelLayers, toThree } from './texel-textures.js';
const tex = toThree(THREE, makeTexelLayers({ seed: 7 }));   // { albedo, height }
// per vertex: aSurf = [layer, rough, sway, emis]; colour = part colour * (1 + (rnd()*2-1) * 0.07)
mat.onBeforeCompile = (sh) => {                             // MeshStandardMaterial, vertexColors: true
  sh.uniforms.uTexA = { value: tex.albedo }; sh.uniforms.uTexH = { value: tex.height };
  // fragment, after <color_fragment>:
  //   float L = floor(vSurf.x + 0.5); vec4 T = texture(uTexA, vec3(vUv, L)); diffuseColor.rgb *= T.rgb * 2.0;
  // after <roughnessmap_fragment>:   roughnessFactor = clamp(vSurf.y * (1.15 - 0.3 * T.a), 0.045, 1.0);
  // after <normal_fragment_maps>:    float h0 = texture(uTexH, vec3(vUv, L)).a;
  //   float hx = texture(uTexH, vec3(vUv + dFdx(vUv), L)).a - h0, hy = texture(uTexH, vec3(vUv + dFdy(vUv), L)).a - h0;
  //   normal = bumpFromDerivatives(-vViewPosition, normal, hx, hy, 0.055);   // Mikkelsen surface gradient
  // after <emissivemap_fragment>:    totalEmissiveRadiance += diffuseColor.rgb * vSurf.w * 6.0;
};
mat.customProgramCacheKey = () => 'texel-world';
```
UVs come from a box projection on the dominant normal axis (`u,v = x,z` for floors, `z,y` or `x,y` for walls) times
~0.25, offset by a random multiple of 1/16 per part so neighbouring props don't share the same texels.

## Knobs
Bump scale 0.03–0.08; UV scale 0.2–0.35 per world unit (one texel ≈ one screen pixel at the base zoom); jitter 0.04–0.1;
cover level 0.5–0.7 with noise amplitude 0.3; emissive multiplier 4–8 for embers and windows.

## Cost
Low. Building 11 layers takes ~35 ms in JS once (Node, desktop CPU; build at load or in a worker); 180 kB of data (uploaded twice, once per filter); one texture fetch for albedo, three for the bump.

## Pitfalls
- Mipmaps on a nearest albedo still blur at distance; that is wanted (no sparkle). Do not switch `minFilter` to nearest.
- The bytes are data: keep `colorSpace = NoColorSpace`, or the multiplier is gamma-shifted and the world darkens.
- Jitter per vertex makes faces flicker in tone; draw one factor per part (`rnd()` once per `add`).
- Seams: a noise period that does not divide the size (x/7 over 64 texels) leaves a visible line every tile.
- Bump from derivatives needs `dFdx` on the UV, not on the height alone, or it breaks on box-projection seams.

## How to verify
`node --test tests/texel-textures.test.mjs` (seed, range, seams). In the scene: zoom a screenshot with
`ab-sheet.mjs --crop ... --nearest`: texels are square blocks, no tile line is visible over 3×3 repeats, stones keep a
lit and a shaded side under a moving light.
