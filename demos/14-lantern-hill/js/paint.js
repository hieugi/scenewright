// Shared material factory (contract §3b), owned by the light-and-look builder.
//   make({ color, kind?, vertexColors?, side?, transparent?, opacity?, glow? }) -> THREE.Material
//   kind: 'wall' | 'roof' | 'ground' | 'path' | 'foliage' | 'wood' | 'stone' | 'water' | 'cat' | 'flower' | 'lantern'
//         | 'glow' (unlit flat paint, e.g. lit windows)
//
// Round 2 look: old Soviet cut-out animation (the line of Khitruk's Winnie-the-Pooh, 1969), brief §2.
// - FLAT gouache: one flat tone per surface plus at most one flat shadow shape. The shadow shape comes from the key
//   light (wrap + threshold) with a hard-ish, slightly irregular brush edge in object space (it sticks to the object).
// - Dry-brush / crayon texture INSIDE the fill: streaks, hatching, scratches, mottling (object/world space) and slight
//   uneven opacity (paper peeking through the dry brush).
// - Palette pushed warmer and ~18 % less saturated than the authored colours (ochre, mustard, sage, dusty teal...).
// - Night swaps pigments to flat indigo / lilac / deep teal washes (uNight), not just darker.
// - Cast shadows are painted, not mapped: a flat ground-shadow mask baked from the layout (houses, trees, posts) and a
//   flat ellipse under the cat, both only on ground-like kinds (uKind.y). No shadow map (draw-call budget).
// - Lantern light = coloured light, never a white blob: the pool multiplies a warm ochre over the surface and brings
//   back the surface's own (day) colour, with a flat ragged edge; lit lantern paper turns amber-orange.
// - Output is pigment transmittance on paper (1 = bare paper; post.js multiplies by the paper colour), so nothing is
//   brighter than the paper. Reveal on start: the colour spreads outward from the path.
// One program per (vertexColors, side, transparent, instancing, skinning) combination; kinds are uniforms.
import * as THREE from 'three';

export const MAX_LANTERNS = 10;
const PATH_PTS = 14;

// shared uniforms: lights.js, lanterns.js and post.js write them; every paint material reads the same objects
export const uniforms = {
  uNight: { value: 0 },
  uTime: { value: 0 },
  uKeyDir: { value: new THREE.Vector3(-0.55, 0.45, 0.7).normalize() },   // world, towards the light
  uKeyStrength: { value: 1 },            // 0..1, how much the key models the forms
  uLitTint: { value: new THREE.Color(1.0, 0.97, 0.9) },     // glaze on lit faces (warm at dusk, cool at night)
  uShadowTint: { value: new THREE.Color(0.58, 0.74, 0.82) }, // glaze multiplying the pigment in shadow (teal -> violet)
  uLanterns: { value: Array.from({ length: MAX_LANTERNS }, () => new THREE.Vector4(0, -100, 0, 0)) },
  uPoolTint: { value: new THREE.Color(1.0, 0.86, 0.62) },   // bare warm paper (#fbe3b0 over the paper)
  uPoolStrength: { value: 1 },
  uRevealR: { value: 1e4 },              // reveal front distance from the path (m); 1e4 = fully painted
  uRevealOn: { value: 0 },               // 1 while the reveal runs or before start
  uPathPts: { value: Array.from({ length: PATH_PTS }, () => new THREE.Vector2()) },
  uClay: { value: 0 },
  uGroundShadow: { value: null },        // R = flat cast-shadow amount, baked by lights.js from the layout
  uGroundBox: { value: new THREE.Vector4(-16, -16, 32, 32) },   // minX, minZ, sizeX, sizeZ (world)
  uCatShadow: { value: new THREE.Vector4(0, 0, 0.45, 0) },       // x, z, radius, amount
  uShadowAmt: { value: 1 },              // strength of the painted cast shadows (lower at night)
  uLampLit: { value: new THREE.Color(0.95, 0.45, 0.12) },        // lit lantern paper (amber-orange, linear)
  uPastel: { value: 0 },                 // round 5: white gouache mixed into the pigments at dusk (pastel reference)
};
{
  const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  t.needsUpdate = true;
  uniforms.uGroundShadow.value = t;
}

// per-kind look: x dry-brush texture strength, y receives painted ground shadows (1), z wrap, w unlit (1 = flat)
const KINDS = {
  generic: [0.7, 0, 0.2, 0], wall: [0.8, 0, 0.15, 0], roof: [1.0, 0, 0.15, 0], ground: [0.9, 1, 0.5, 0],
  path: [1.0, 1, 0.5, 0], foliage: [0.9, 0, 0.25, 0], wood: [0.9, 0, 0.2, 0], stone: [1.0, 0, 0.2, 0],
  water: [0.6, 1, 0.5, 0], cat: [0.55, 0, 0.3, 0], flower: [0.5, 0, 0.4, 0], lantern: [0.5, 0, 0.5, 0],
  glow: [0.35, 0, 0, 1],
};

const ZERO = { value: 0 };

export function setPath(points) {
  // resample the path polyline into PATH_PTS points (the reveal spreads outward from it)
  const n = points.length;
  for (let i = 0; i < PATH_PTS; i++) {
    const p = points[Math.min(n - 1, Math.round(i / (PATH_PTS - 1) * (n - 1)))];
    uniforms.uPathPts.value[i].set(p.x, p.z);
  }
}

const VERT_PARS = /* glsl */`
varying vec3 vPW;
varying vec3 vPO;
`;
const VERT_MAIN = /* glsl */`
#include <project_vertex>
{
  vec4 pwp = vec4( transformed, 1.0 );
  vPO = transformed;
  #ifdef USE_BATCHING
    pwp = batchingMatrix * pwp;
  #endif
  #ifdef USE_INSTANCING
    pwp = instanceMatrix * pwp;
    vPO += instanceMatrix[3].xyz * 0.37;
  #endif
  vPW = ( modelMatrix * pwp ).xyz;
}
`;

const FRAG_PARS = /* glsl */`
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec3 vPW;
varying vec3 vPO;
uniform float uNight, uTime, uKeyStrength, uPoolStrength, uRevealR, uRevealOn, uClay, uGlow;
uniform vec3 uKeyDir, uLitTint, uShadowTint, uPoolTint, uLampLit;
uniform sampler2D uGroundShadow;
uniform vec4 uGroundBox, uCatShadow;
uniform float uShadowAmt, uPastel;
uniform vec4 uKind;
uniform vec4 uKindB;   // x: ink rim (cat), y: paler path
uniform vec4 uLanterns[ ${MAX_LANTERNS} ];
uniform vec2 uPathPts[ ${PATH_PTS} ];
float pHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float pNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( pHash( i ), pHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( pHash( i + vec3( 0, 1, 0 ) ), pHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( pHash( i + vec3( 0, 0, 1 ) ), pHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( pHash( i + vec3( 0, 1, 1 ) ), pHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float pFbm( vec3 x ) { return 0.55 * pNoise( x ) + 0.3 * pNoise( x * 2.07 + 3.1 ) + 0.15 * pNoise( x * 4.13 + 7.7 ); }
float pLuma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
float pathDist( vec2 p ) {
  float d = 1e4;
  for ( int i = 0; i < ${PATH_PTS - 1}; i ++ ) {
    vec2 a = uPathPts[ i ], b = uPathPts[ i + 1 ], ab = b - a;
    float t = clamp( dot( p - a, ab ) / max( dot( ab, ab ), 1e-4 ), 0.0, 1.0 );
    d = min( d, length( p - a - ab * t ) );
  }
  return d;
}
// night pigment swap: toward indigo / lilac washes (brief §2 night target), keeping some of the hue
// gouache palette: warmer and ~18 % less saturated than the authored colour
vec3 gouache( vec3 a ) {
  vec3 g = mix( vec3( pLuma( a ) ), a, 0.82 );
  return clamp( g * vec3( 1.04, 1.0, 0.9 ), 0.0, 1.0 );
}
vec3 nightPigment( vec3 a ) {
  // round 3: keep each surface's own hue under the night (pink -> lilac, yellow -> ochre-grey, terracotta -> rust,
  // blue -> dusty teal) with a light indigo wash on top, so houses stay distinguishable; greens lean deep teal
  float green = clamp( ( a.g - max( a.r, a.b ) ) * 4.0, 0.0, 1.0 );
  vec3 mul = a * vec3( 0.36, 0.40, 0.64 );
  vec3 washC = mix( vec3( 1.08, 0.84, 2.43 ), vec3( 0.2, 1.0, 1.48 ), green );
  vec3 wash = washC * pLuma( a ) * 0.4;
  return mix( mul, wash, mix( 0.28, 0.5, green ) );
}
`;

const FRAG_MAIN = /* glsl */`
{
  vec3 Nw = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
  vec3 A = gouache( diffuseColor.rgb );
  A = mix( A, vec3( 1.0, 0.96, 0.9 ), uPastel * ( 1.0 - uKind.w ) );              // round 5: pastel lift at dusk
  if ( uKindB.y > 0.5 ) A = mix( A, vec3( 0.95, 0.80, 0.42 ), 0.35 );          // path: paler, yellower than the ginger cat
  if ( uClay > 0.5 ) A = vec3( 0.55 );
  // brush frame on the surface: T1 horizontal along the surface, T2 up the slope
  vec3 T1 = normalize( cross( vec3( 0.0, 1.0, 0.0 ), Nw ) + vec3( 1e-4, 0.0, 0.0 ) );
  vec3 T2 = cross( Nw, T1 );
  vec3 P = uKindB.x > 0.5 ? vPO : vPW;                                           // the cat's strokes ride with it
  float u1 = dot( P, T1 ), u2 = dot( P, T2 );
  float slope = smoothstep( 0.3, 0.45, abs( Nw.y ) ) * ( 1.0 - smoothstep( 0.85, 0.95, abs( Nw.y ) ) );
  // walls: strokes run horizontally; roof slopes: strokes run down the slope; ground: loose diagonal drags
  vec2 sc2 = mix( vec2( u1 * 2.5, u2 * 30.0 ), vec2( u1 * 30.0, u2 * 2.5 ), slope );
  float streak = pNoise( vec3( sc2, dot( P, Nw ) * 3.0 ) );
  // flat fill: posterise value in ~0.1 steps of sqrt(luma), threshold broken by the strokes (no smooth gradients)
  {
    float L = max( pLuma( A ), 1e-4 ), sL = sqrt( L );
    float qL = floor( sL * 7.0 + 0.5 + ( streak - 0.5 ) * 0.5 ) / 7.0;
    A *= mix( 1.0, clamp( qL * qL / L, 0.6, 1.5 ), 0.75 );
  }
  vec3 q = vPO;
  float hatchN = pNoise( q * 2.2 + 5.0 );
  float hatch = smoothstep( 0.82, 0.97, abs( sin( ( q.x + q.y * 0.9 - q.z * 0.6 ) * 46.0 ) ) ) * smoothstep( 0.55, 0.8, hatchN );
  float mottle = pNoise( vPW * 1.3 );
  float scratch = smoothstep( 0.93, 0.985, pNoise( vec3( q.x * 60.0, q.y * 4.0, q.z * 60.0 ) ) );
  float tex = 1.0 - uKind.x * ( 0.11 * ( streak - 0.5 ) + 0.07 * hatch + 0.05 * ( mottle - 0.5 ) + 0.06 * scratch );
  float gap = uKind.x * smoothstep( 0.78, 0.95, streak ) * smoothstep( 0.5, 0.8, mottle );   // paper through the dry brush
  // ---- night: flat indigo / lilac / teal pigments
  vec3 An = mix( A, nightPigment( A ), uClay > 0.5 ? 0.0 : uNight );
  vec3 col;
  float flatShadow = 0.0, catShadow = 0.0;
  if ( uKind.w > 0.5 ) {
    col = mix( An, A, uGlow );
  } else {
    // one flat shadow shape: thresholded wrap term with an irregular brush edge in object space
    float nl = dot( Nw, uKeyDir );
    float wrapT = clamp( ( nl + uKind.z ) / ( 1.0 + uKind.z ), 0.0, 1.0 );
    float brush = ( pFbm( q * 2.6 + 1.7 ) - 0.5 ) * 0.22 + ( pNoise( q * 14.0 ) - 0.5 ) * 0.05;
    flatShadow = ( 1.0 - smoothstep( 0.27, 0.31, wrapT + brush ) ) * ( 1.0 - uKind.y );   // ground: painted casts only
    // painted cast shadows on ground-like surfaces (baked from the layout) and the cat's flat ellipse
    if ( uKind.y > 0.5 ) {
      vec2 gu = ( vPW.xz - uGroundBox.xy ) / uGroundBox.zw;
      float gs = texture2D( uGroundShadow, gu ).r;
      vec2 cd = ( vPW.xz - uCatShadow.xy ) / vec2( uCatShadow.z, uCatShadow.z * 0.75 );
      float cs = uCatShadow.w * ( 1.0 - smoothstep( 0.85, 1.0, length( cd ) + ( pNoise( vPW * 7.0 ) - 0.5 ) * 0.12 ) );
      float g = smoothstep( 0.42, 0.58, gs + ( pNoise( vPW * 3.3 ) - 0.5 ) * 0.25 );
      flatShadow = g * uShadowAmt;
      catShadow = cs;
    }
    flatShadow *= uKeyStrength;
    vec3 shadowC = An * uShadowTint;
    // round 5: at dusk the flat shadow leans to a warm violet-grey of the same value instead of olive/teal
    shadowC = mix( shadowC, vec3( pLuma( shadowC ) ) * vec3( 1.1, 0.94, 1.06 ), uPastel * 2.5 );   // 0.15 of the way at dusk
    col = mix( An * uLitTint, shadowC, flatShadow );
    col *= 1.0 - 0.42 * catShadow;                                   // the cat's flat shadow: separates it from the path
  }
  col *= tex;
  // ---- lantern pools: warm ochre light over the surface, flat with a ragged edge (never a white blob) -----------
  float pool = 0.0;
  for ( int i = 0; i < ${MAX_LANTERNS}; i ++ ) {
    vec4 L = uLanterns[ i ];
    if ( L.w <= 0.001 ) continue;
    vec3 d = L.xyz - vPW;
    float hd = length( d.xz );
    float r = 1.38 + 0.25 * L.w;                    // round 4: between round 2 (1.6) and round 3 (1.15)
    float fall = 1.0 - hd / r - max( 0.0, -d.y - 0.3 ) * 0.25;
    float face = uKind.y > 0.5 ? 1.0 : clamp( dot( Nw, normalize( d + vec3( 0.0, 0.3, 0.0 ) ) ) * 0.6 + 0.6, 0.0, 1.0 );
    float above = 1.0 - smoothstep( 0.3, 1.2, -d.y );
    pool = max( pool, min( 1.0, L.w ) * fall * face * above );
  }
  #if NUM_POINT_LIGHTS > 0
  for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
    IncidentLight il;
    getPointLightInfo( pointLights[ i ], geometryPosition, il );
    float ndl = clamp( ( dot( geometryNormal, il.direction ) + 0.3 ) / 1.3, 0.0, 1.0 );
    pool = max( pool, min( 0.9, pLuma( il.color ) * ndl * 0.5 ) );
  }
  #endif
  float rag = ( pNoise( vPW * 2.1 ) - 0.5 ) * 0.14 + ( pNoise( vPW * 9.0 ) - 0.5 ) * 0.06;
  float poolIn = smoothstep( 0.42, 0.46, pool + rag ) * uPoolStrength;           // inner flat pool
  float poolOut = smoothstep( 0.12, 0.16, pool + rag ) * uPoolStrength;          // outer flat ring
  vec3 warmDay = A * tex * uPoolTint;                                             // own colour, warmed by the lamp
  warmDay = mix( vec3( pLuma( warmDay ) ), warmDay, 0.8 );                        // muted ochre, not neon
  col = mix( col, mix( col, warmDay * 0.72, 0.38 ), clamp( poolOut, 0.0, 1.0 ) );  // round 4: visible warm flat tint,
  col = mix( col, mix( col, warmDay * 0.86, 0.72 ), clamp( poolIn, 0.0, 1.0 ) );   // between r2 and r3, darker than the bulb
  // lit lantern paper: amber-orange (darker than the paper), the ribs and caps keep their own colour
  if ( uKind.w < 0.5 && uGlow > 0.0 ) {
    float paperMask = 1.0;
    #ifdef USE_COLOR
      paperMask = smoothstep( 0.6, 0.9, vColor.g );
    #endif
    vec3 lamp = uLampLit * mix( vec3( 1.0 ), A / max( pLuma( A ), 0.05 ) * 0.5 + 0.5, 0.25 ) * tex;
    col = mix( col, min( lamp, vec3( 0.97 ) ), uGlow * paperMask );
  }
  col = mix( col, vec3( 1.0 ), gap * 0.18 * ( 1.0 - uNight * 0.7 ) );            // slight uneven opacity
  if ( uKindB.x > 0.5 ) {
    float rimC = 1.0 - abs( dot( Nw, normalize( cameraPosition - vPW ) ) );
    float ink = smoothstep( 0.62, 0.72, rimC + ( pNoise( vPO * 11.0 ) - 0.5 ) * 0.08 );
    col = mix( col, mix( vec3( 0.18, 0.10, 0.06 ), vec3( 0.10, 0.08, 0.16 ), uNight ), ink );
  }
  // ---- reveal: pale underpainting until the colour front passes (spreads outward from the path)
  if ( uRevealOn > 0.5 ) {
    float d = pathDist( vPW.xz );
    float front = uRevealR + ( pFbm( vPW * 0.8 ) - 0.5 ) * 2.2;
    float amt = 1.0 - smoothstep( front - 0.5, front, d );
    vec3 pale = mix( vec3( 1.0 ), col, 0.2 );
    col = mix( pale, col, amt );
  }
  diffuseColor.rgb = col;
  outgoingLight = clamp( col, 0.0, 1.0 );
}
#include <opaque_fragment>
`;

function patch(shader) {
  const m = this;
  for (const k in uniforms) shader.uniforms[k] = uniforms[k];
  shader.uniforms.uKind = m.userData.uKind;
  shader.uniforms.uKindB = m.userData.uKindB;
  shader.uniforms.uGlow = m.userData.uGlow || ZERO;
  let vs = shader.vertexShader, fs = shader.fragmentShader;
  const vs0 = vs, fs0 = fs;
  vs = vs.replace('#include <common>', '#include <common>\n' + VERT_PARS);
  vs = vs.replace('#include <project_vertex>', VERT_MAIN);
  fs = fs.replace('#include <shadowmap_pars_fragment>', FRAG_PARS);
  fs = fs.replace('#include <opaque_fragment>', FRAG_MAIN);
  // shadows-outdoor.md §13: a silent miss leaves stock shading; say so
  if (vs === vs0 || fs === fs0 || !fs.includes('nightPigment') || !vs.includes('vPW = ')) console.warn('paint.js: shader patch did not apply (three version?)');
  shader.vertexShader = vs; shader.fragmentShader = fs;
}

const all = new Set();
export function materials() { return all; }

export function make({ color = '#ffffff', kind = 'generic', vertexColors = false, side = THREE.FrontSide, transparent = false, opacity = 1, glow } = {}) {
  const m = new THREE.MeshLambertMaterial({ color: new THREE.Color(color), vertexColors, side, transparent, opacity });
  m.userData.paintKind = kind;
  m.userData.uKind = { value: new THREE.Vector4(...(KINDS[kind] || KINDS.generic)) };
  m.userData.uKindB = { value: new THREE.Vector4(kind === 'cat' ? 1 : 0, kind === 'path' ? 1 : 0, 0, 0) };
  if (glow !== undefined || kind === 'glow' || kind === 'lantern') m.userData.uGlow = { value: glow ?? 0 };
  m.onBeforeCompile = patch;
  m.customProgramCacheKey = () => 'paint-v3';
  all.add(m);
  return m;
}
