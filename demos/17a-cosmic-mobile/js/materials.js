// materials.js — felt, satin-painted pale oak, painted wooden stars, cotton and thread, all made in code (Canvas 2D
// textures from a seeded random generator, so every load draws the same pixels). No image files.
//
// Felt reads as fabric through sheen (soft bright rim at grazing angles), roughness near 1, a fibre bump, and a thin
// transparent "fuzz shell" whose opacity rises at the silhouette so the outline looks soft instead of cut.
// Wood: rings of a flat-sawn board (radius from the pith, earlywood rising slowly, latewood falling sharply) under a
// satin coat (low clearcoat with a broad highlight). Stars: butter paint on the faces, thinner on the edges so the
// grain shows through there.
import * as THREE from 'three';

// Light: a warm key from the upper left (the night-light), a cool low fill from the night side, a warm cream rim from
// behind so felt silhouettes stand off the violet, and a weak hemisphere. Warm and cool must read as two lights.
export const PALETTES = {
  warm: {
    skyTop: '#363170', skyBottom: '#4A4380', glow: '#FFD3A0', glowStrength: 0.14, star: '#FFF4D6',
    shadow: '#1A1640', shadowStrength: 0.2, vignette: 0.28,
    key: '#FFE0B8', keyI: 4.6, fill: '#6F7BD8', fillI: 0.55, rim: '#FFE6C4', rimI: 1.9,
    hemiSky: '#8C90D8', hemiGround: '#F2CFA4', hemiI: 1.0, exposure: 1.1,
  },
  dusk: {
    skyTop: '#221F4E', skyBottom: '#3A3272', glow: '#F7A98A', glowStrength: 0.13, star: '#E6E8FF',
    shadow: '#100D30', shadowStrength: 0.22, vignette: 0.34,
    key: '#FFC99A', keyI: 3.6, fill: '#6470D0', fillI: 0.65, rim: '#FFD9BC', rimI: 1.7,
    hemiSky: '#7178C8', hemiGround: '#CFA88E', hemiI: 0.85, exposure: 1.0,
  },
};

export const FELT = { coral: '#F2A7A0', mint: '#9FD3C7', apricot: '#F6C88F', lilac: '#B9A6E0', moon: '#F4ECD8', cream: '#F8E3C4', sky: '#A9C6EA' };
export const WOOD = '#D9B98C', STAR = '#F7D774', STRING = '#EDE4D3';

// ---------------------------------------------------------------------------------------------------------------
// Seeded helpers
// ---------------------------------------------------------------------------------------------------------------

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function valueNoise1(seed) {
  const r = rng(seed), table = Array.from({ length: 256 }, r);
  return (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return table[i & 255] * (1 - u) + table[(i + 1) & 255] * u; };
}
const canvas2d = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

// ---------------------------------------------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------------------------------------------

/** Felt fibres: near-white so material.color carries the hue; short curved strands, tileable. */
function feltCanvas(size = 256, seed = 7, contrast = 1, blots = 40) {
  const [c, g] = canvas2d(size, size), r = rng(seed);
  g.fillStyle = 'rgb(226,226,226)'; g.fillRect(0, 0, size, size);
  // density mottling (felt is pressed, not woven)
  for (let i = 0; i < blots; i++) {
    const x = r() * size, y = r() * size, rad = 12 + r() * 40, l = r() < 0.5 ? 255 : 170;
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      gr.addColorStop(0, `rgba(${l},${l},${l},${0.1 * contrast})`); gr.addColorStop(1, `rgba(${l},${l},${l},0)`);
      g.fillStyle = gr; g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
  g.lineCap = 'round';
  for (let i = 0; i < 2600; i++) {
    const x = r() * size, y = r() * size, a = r() * Math.PI * 2, len = 3 + r() * 9, bend = (r() - 0.5) * 6;
    const l = r() < 0.6 ? 255 : 176, al = (0.1 + r() * 0.2) * contrast;
    g.strokeStyle = `rgba(${l},${l},${l},${al})`; g.lineWidth = 0.5 + r() * 0.8;
    const oxs = [...new Set([0, x < 12 ? size : x > size - 12 ? -size : 0])], oys = [...new Set([0, y < 12 ? size : y > size - 12 ? -size : 0])];
    for (const ox of oxs) for (const oy of oys) {
      const x0 = x + ox, y0 = y + oy, x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + bend * Math.sin(a), (y0 + y1) / 2 - bend * Math.cos(a), x1, y1); g.stroke();
    }
  }
  return c;
}

/** Fuzz strands for the silhouette shell: dark background (transparent), bright strands (opaque). */
function fuzzCanvas(size = 256, seed = 11) {
  const [c, g] = canvas2d(size, size), r = rng(seed);
  g.fillStyle = '#000'; g.fillRect(0, 0, size, size); g.lineCap = 'round';
  for (let i = 0; i < 1400; i++) {
    const x = r() * size, y = r() * size, a = r() * Math.PI * 2, len = 4 + r() * 10, l = 120 + Math.floor(r() * 135);
    g.strokeStyle = `rgb(${l},${l},${l})`; g.lineWidth = 0.6 + r() * 0.7;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  return c;
}

/**
 * Quarter-sawn pale oak, grain running along the canvas height (v): the distance to the pith changes only very slowly
 * along the board, so the rings run as thin, nearly straight fibres (a sine of the pith distance inside one tile
 * drew cathedral ovals that read as burl). Low contrast: on a satin-painted toy the grain is a whisper.
 */
function woodCanvas(w = 128, h = 512, seed = 3) {
  const [c, g] = canvas2d(w, h), img = g.createImageData(w, h), n1 = valueNoise1(seed), n2 = valueNoise1(seed + 9), n3 = valueNoise1(seed + 21);
  const early = [0xe4, 0xd2, 0xb4], late = [0x9a, 0x7c, 0x5a], S = 0.0028; // ring spacing 2.8 mm
  const tileW = 0.03; // the canvas covers 3 cm across the grain
  const K = (x, y) => { // grain amount at texel (x, y): 0 = earlywood, 1 = latewood or fibre
    const d = 0.03 + 0.0012 * n2(y * 0.004); // pith far away and nearly constant along the board
    const across = (x / w - 0.5) * tileW, rr = Math.sqrt(across * across + d * d) + 0.00025 * n1(x * 0.3 + y * 0.004);
    const yr = rr / S, f = yr + 0.3 * n1(yr * 0.35) - Math.floor(yr + 0.3 * n1(yr * 0.35));
    const lateW = smooth(0.55, 0.88, f) * (1 - smooth(0.88, 0.97, f));
    // fibres: streaks a few texels wide (a bar shows only ~64 texels of its round face, so finer streaks average
    // away) and a few hundred long, wandering slowly; plus a hairline layer for the close-up
    const fibre = 1.7 * Math.max(0, n3(x * 0.075 + 1.6 * n1(y * 0.002) + y * 0.0006) - 0.48) + 0.12 * n3(x * 0.6 + y * 0.004);
    const pore = n2(x * 1.9 + y * 0.05) > 0.9 ? 0.18 : 0;
    return Math.min(1, lateW * 0.45 + fibre + pore);
  };
  const B = 96; // the tile repeats along the bar: cross-fade the first rows into the rows after the last, so no seam
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y < B ? K(x, y + h) + (K(x, y) - K(x, y + h)) * smooth(0, 1, y / B) : K(x, y), i = (y * w + x) * 4;
      for (let ch = 0; ch < 3; ch++) img.data[i + ch] = early[ch] + (late[ch] - early[ch]) * k;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
function smooth(a, b, x) { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }

/** Satin paint over wood: near white, grain showing faintly through. */
function paintCanvas(wood) {
  const [c, g] = canvas2d(wood.width, wood.height);
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.globalAlpha = 0.16; g.drawImage(wood, 0, 0); g.globalAlpha = 1;
  return c;
}

function tex(canvas, { srgb = true, repeat = [1, 1], aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso;
  return t;
}

// ---------------------------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------------------------

/** Builds every material and texture the mobile uses. Returns { felt(name), fuzz(name), wood, starFace, starSide, ... , dispose }. */
export function makeMaterials() {
  const feltC = feltCanvas(), feltB = feltCanvas(256, 7, 1, 0), woodC = woodCanvas(), fuzzC = fuzzCanvas(), moonC = feltCanvas(256, 19, 0.45, 6);
  const textures = {
    feltMap: tex(feltC, { repeat: [3, 2] }),
    feltBump: tex(feltB, { srgb: false, repeat: [3, 2] }),
    moonMap: tex(moonC, { repeat: [1, 1] }),
    fuzz: tex(fuzzC, { srgb: false, repeat: [5, 3] }),
    wood: tex(woodC, { repeat: [1, 3] }),
    woodSide: tex(woodC, { repeat: [10, 3] }),
    paint: tex(paintCanvas(woodC), { repeat: [18, 18] }),
  };
  const felts = {}, fuzzes = {};
  for (const [k, hex] of Object.entries(FELT)) {
    const col = new THREE.Color(hex);
    // the moon (own planar UVs): fine, low fibre relief, as strong bump on a pale felt reads as cracked plaster. A cool
    // cream (the warm key adds the warmth), kept below the tone-mapping shoulder so it turns from lit to shaded across
    // the crescent instead of clipping to one flat peach
    const fine = k === 'moon', base = fine ? new THREE.Color('#EEF1F2') : col;
    felts[k] = wrapDiffuse(new THREE.MeshPhysicalMaterial({ // the fibre map darkens about 12 %: the pale moon is lifted to stay cream
      name: `felt-${k}`, color: base, map: fine ? textures.moonMap : textures.feltMap, bumpMap: fine ? textures.moonMap : textures.feltBump,
      bumpScale: fine ? 0.35 : k === 'cream' ? 0.5 : 0.8, roughness: 0.94, metalness: 0, sheen: fine ? 0.3 : 0.6, sheenRoughness: 0.8,
      sheenColor: col.clone().lerp(new THREE.Color('#FFF4E4'), 0.75),
      emissive: fine ? new THREE.Color('#F4ECD8') : new THREE.Color(0x000000), emissiveIntensity: fine ? 0.02 : 0,
    }), fine ? 0 : 0.3);
    fuzzes[k] = fuzzMaterial(col, textures.fuzz, k);
  }
  const wood = new THREE.MeshPhysicalMaterial({
    // honey oak, a step darker and browner than the butter stars; a satin coat whose highlight runs along the bar
    name: 'wood-satin', color: '#E4E0DA', map: textures.wood, roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.32,
  });
  // butter paint: a clear yellow kept below the tone-mapping shoulder (pale paint under the warm key clipped to peach);
  // wrapped diffuse and a little self-light so a star turned away from the key stays a light painted wood, never brown
  const starFace = wrapDiffuse(new THREE.MeshPhysicalMaterial({
    name: 'star-paint', color: '#F2EA88', map: textures.paint, roughness: 0.5,
    clearcoat: 0.2, clearcoatRoughness: 0.45, emissive: new THREE.Color(STAR), emissiveIntensity: 0.06,
  }), 0.4);
  const starSide = wrapDiffuse(new THREE.MeshPhysicalMaterial({ // paint thins on the edges: lighter wood with faint grain shows
    name: 'star-edge', color: '#F4E8D2', map: textures.woodSide, roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.45,
    emissive: new THREE.Color('#EED9AE'), emissiveIntensity: 0.1,
  }), 0.4);
  // cotton: a greyer off-white than the cream felt so the strings sit back against the night instead of glowing
  const string = new THREE.MeshStandardMaterial({ name: 'cotton', color: '#B0ACA6', roughness: 1, metalness: 0 });
  const thread = wrapDiffuse(new THREE.MeshStandardMaterial({ name: 'thread', vertexColors: true, roughness: 0.8, metalness: 0 }), 0.3);
  const hook = new THREE.MeshStandardMaterial({ name: 'hook', color: '#D9BE86', roughness: 0.42, metalness: 0.65 });
  const all = [...Object.values(felts), ...Object.values(fuzzes), wood, starFace, starSide, string, thread, hook];
  return {
    felts, fuzzes, wood, starFace, starSide, string, thread, hook, textures,
    /** Mark textures for re-upload (after a restored WebGL context: canvases are still in memory). */
    refresh() { for (const t of Object.values(textures)) t.needsUpdate = true; },
    dispose() { for (const m of all) m.dispose(); for (const t of Object.values(textures)) t.dispose(); },
  };
}

/**
 * Wrapped diffuse for soft, light-scattering surfaces (felt, painted wood): N.L is shifted by `w` and renormalised, so
 * the terminator is gentle and the shadow side stays readable instead of the hard clay or vinyl falloff. Only the
 * diffuse term changes; specular, sheen and clearcoat keep the physical N.L.
 */
const LAMBERT_LINE = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
function wrapDiffuse(m, w) {
  m.onBeforeCompile = (shader) => {
    const chunk = THREE.ShaderChunk.lights_physical_pars_fragment;
    if (!chunk.includes(LAMBERT_LINE)) { console.info('sw-mobile: wrapped diffuse not applied (lighting chunk changed)'); return; }
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk.replace(LAMBERT_LINE,
      `reflectedLight.directDiffuse += saturate( ( dot( geometryNormal, directLight.direction ) + ${w.toFixed(2)} ) / ${(1 + w).toFixed(2)} ) * directLight.color * BRDF_Lambert( material.diffuseColor );`));
  };
  m.customProgramCacheKey = () => `sw-mobile-wrap-${w.toFixed(2)}`;
  return m;
}

/** Transparent shell slightly outside a felt piece: strands from the fuzz map, opacity rising towards the silhouette. */
function fuzzMaterial(col, fuzzTex, k) {
  const m = new THREE.MeshStandardMaterial({
    name: `fuzz-${k}`, color: col.clone().lerp(new THREE.Color('#FFF0D8'), 0.3), alphaMap: fuzzTex, transparent: true,
    depthWrite: false, roughness: 1, metalness: 0, opacity: 0.85,
  });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      float swRim = 1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0);
      diffuseColor.a *= smoothstep(0.15, 0.85, swRim);`);
  };
  m.customProgramCacheKey = () => 'sw-mobile-fuzz';
  return m;
}
