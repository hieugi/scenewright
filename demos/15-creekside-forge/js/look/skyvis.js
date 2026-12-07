// Creekside Forge: analytic sky visibility inside the open-fronted shed (owner B5, lighting).
// Why: hemisphere, ambient and env light know nothing about the roof and walls (scenewright-lighting principle 4: cheap
// bounce always comes with occlusion). Without this the shed interior is as bright as the open bank. The shed is a box open
// on +z, so the sky a point inside can see is the part of the sky seen through that opening: we approximate it in closed
// form from the opening's angular width and the elevation of the eave edge, and weight it by how much the normal faces
// the opening. Reflections test whether the reflected ray leaves through the opening.
//
// Patched into THREE.ShaderChunk (global, every lit built-in material, compiled after install()):
//   - lights_pars_begin: the functions (fragment only);
//   - lights_fragment_begin: the sun (identified by its fixed direction) is blocked inside the shed unless its ray leaves
//     through the opening; the forge bounce (marker distance 3.217 m) becomes a soft wrapped fill inside the shed only, added
//     to the indirect diffuse; the bed glow (2.4173 m), the forge key (6.0127 m) and the r5 opening spill (5.5137 m) reach
//     outside only through the open front;
//   - lights_fragment_end: ambient + hemisphere + light probe irradiance *= vis; env diffuse is dropped (the hemisphere
//     light carries the sky's diffuse, env carries reflections only: no double counting); env radiance *= specular vis.
// Opt out per material: material.defines = { TB_NO_SKYVIS: 1 } (keeps env diffuse too).
// World position from view space without a new varying: p = R^T (v - t) with viewMatrix = [R t].

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(5)));

export function skyVisGLSL(shed, sunDir) {
  const I = shed.inner;
  const x0 = I.x0 - 0.025, x1 = I.x1 + 0.025, z0 = I.z0 - 0.025;   // half a wall out: inner faces count as inside
  const zWall = I.z1, zEdge = I.z1 + (shed.overhang ?? 0.45);
  // r2: the real roof underside as B3 builds it (shed.js roofPlanes): y = eaveY + (zFront − z)·slope, zFront = d/2 + overhang,
  // zBack = −d/2 − 0.2 (r1 used a line from the back wall to the front wall, up to 8 cm low at the front)
  const zFrontR = shed.d / 2 + (shed.overhang ?? 0.45), zBackR = -shed.d / 2 - 0.2;
  const slope = -(shed.backEaveY - shed.eaveY) / (zFrontR - zBackR);
  const cx = (I.x0 + I.x1) / 2, halfW = (I.x1 - I.x0) / 2;
  const s = sunDir;
  return /* glsl */ `
// ---- tb sky visibility (B5, look/skyvis.js) ----
float tbRoofY(float z) { return ${f(shed.eaveY)} + (z - (${f(zFrontR)})) * (${f(slope)}); }
float tbInsideShed(vec3 p) {
  float d = min(min(p.x - (${f(x0)}), (${f(x1)}) - p.x), min(p.z - (${f(z0)}), (${f(zEdge)}) - p.z));
  d = min(d, tbRoofY(p.z) + 0.02 - p.y);
  d = min(d, p.y - (${f(shed.floorY - 0.4)}));
  return smoothstep(0.0, 0.015, d);
}
// cosine-weighted sky fraction seen through the opening, for a point inside and a world normal
float tbSkyVisAt(vec3 p, vec3 n) {
  float ins = tbInsideShed(p);
  if (ins <= 0.0) return 1.0;
  float dz = max((${f(zEdge)}) - p.z, 0.05);
  float h = max(tbRoofY(${f(zEdge)}) - p.y, 0.0);
  float sa = h / sqrt(h * h + dz * dz);                       // sin(elevation of the eave edge)
  float w = atan(${f(halfW)}, dz) / 3.14159265;                // azimuth share of the opening, 0..0.5
  vec3 o = vec3(${f(cx)}, 0.5 * (${f(shed.floorY)} + tbRoofY(${f(zEdge)})), ${f(zEdge)}) - p;
  float fc = 0.5 + 0.5 * dot(n, o / max(length(o), 1e-3));
  float vis = clamp(2.0 * w * (0.3 + 0.7 * sa) * (0.35 + 0.65 * fc) * 1.25, 0.04, 1.0);
  return mix(1.0, vis, ins);
}
// 1 if a ray from p along d leaves the shed through the open front (soft edges), else small
float tbRayOut(vec3 p, vec3 d) {
  float ins = tbInsideShed(p);
  if (ins <= 0.0) return 1.0;
  float t = ((${f(zEdge)}) - p.z) / max(d.z, 1e-4);
  vec3 q = p + d * t;
  float okX = 1.0 - smoothstep(${f(halfW - 0.1)}, ${f(halfW + 0.05)}, abs(q.x - (${f(cx)})));
  float okY = 1.0 - smoothstep(-0.1, 0.05, q.y - tbRoofY(${f(zEdge)}));
  // r2 (B4): a ray crossing the opening plane below the floor hits the floor (or the ground outside), not the sky
  float okF = smoothstep(${f(shed.floorY - 0.05)}, ${f(shed.floorY + 0.05)}, q.y);
  float out1 = d.z > 0.02 ? okX * okY * okF : 0.0;
  return mix(1.0, mix(0.05, 1.0, out1), ins);
}
// r3: forge light reaching p from a light at lp inside the shed: inside, the shadow map handles occluders; outside, only rays
// that leave through the open front (above the floor edge, below the eave, between the side walls) arrive. The walls are
// too big to cast into the one forge shadow map, so without this the bed glow and the key leaked through the closed walls
// (orange smears beside the shed, at the wall base by the door, beside the trough).
float tbForgeReach(vec3 p, vec3 lp) {
  float ins = tbInsideShed(p);
  vec3 d = p - lp;
  float out1 = 0.0;
  if (d.z > 1e-4) {
    float t = ((${f(zWall)}) - lp.z) / d.z;
    if (t < 1.0) {
      vec3 q = lp + d * t;
      float okX = smoothstep(${f(I.x0 - 0.02)}, ${f(I.x0 + 0.06)}, q.x) * (1.0 - smoothstep(${f(I.x1 - 0.06)}, ${f(I.x1 + 0.02)}, q.x));
      float okY = smoothstep(${f(shed.floorY - 0.03)}, ${f(shed.floorY + 0.03)}, q.y) * (1.0 - smoothstep(-0.06, 0.02, q.y - tbRoofY(${f(zWall)})));
      out1 = okX * okY;
    }
  }
  return max(ins, out1);
}
vec3 tbWorldPos(vec3 viewPos) { return (vec4(viewPos - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz; }
vec3 tbWorldDir(vec3 viewDir) { return (vec4(viewDir, 0.0) * viewMatrix).xyz; }
const vec3 TB_SUN_DIR = vec3(${f(s[0])}, ${f(s[1])}, ${f(s[2])});
`;
}

/** Install once, before materials compile. Returns { uninstall } for tests. */
// r4: falloff of the forge bounce, 1 / (1 + K d²) (K in 1/m²). r3 used 0.25 (a 2 m soft source): the far walls and the bench
// sat about as bright as the wall behind the forge (light critic: "an evenly lit room"). 1.0 with the source low at the hearth
// front puts the far walls and bench ~1.5–2.5 stops below the forge area. forge.js evaluates the same law (BOUNCE_K).
export const BOUNCE_K = 1.0;
export function installSkyVis(THREE, shed, sunDir, bounceDist = 3.217, forgeDists = [2.4173, 6.0127, 5.5137]) {
  const SC = THREE.ShaderChunk;
  if (SC.lights_pars_begin.includes('tb sky visibility')) return { installed: false };
  const orig = { pars: SC.lights_pars_begin, begin: SC.lights_fragment_begin, end: SC.lights_fragment_end };
  const dirFrom = 'getDirectionalLightInfo( directionalLight, directLight );';
  const pointFrom = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  const spotFrom = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  if (!orig.begin.includes(dirFrom) || !orig.begin.includes(pointFrom) || !orig.begin.includes(spotFrom) || !orig.end.includes('#if defined( RE_IndirectDiffuse )')) {
    console.warn('skyvis: three.js chunks changed (written for r170); sky visibility not installed');
    return { installed: false };
  }
  SC.lights_pars_begin = orig.pars + '\n' + skyVisGLSL(shed, sunDir);
  // r3: the forge bounce (marker distance) is a soft, wrapped fill from a large source (the lit floor, hearth and hood): its
  // colour × intensity is the irradiance (lux, scene units) at the source, falling as 1 / (1 + K d²) (r4: K = BOUNCE_K = 1 m⁻², was 0.25), wrap 0.55 + 0.45 n·l,
  // inside the shed only, added to the indirect diffuse (so AO maps darken it in corners). r2 used a bare point light
  // (1/d², 3.2 m cutoff): the bench and the tank corner were near black. The bed glow and the key (marker distances) reach
  // outside only through the open front (tbForgeReach).
  SC.lights_fragment_begin = 'vec3 tbBounceIrr = vec3( 0.0 );\n' + orig.begin.replace(pointFrom, pointFrom + `
		#ifndef TB_NO_SKYVIS
		if ( abs( pointLight.distance - ${f(bounceDist)} ) < 1e-3 ) {
			vec3 tbPp = tbWorldPos( geometryPosition );
			vec3 tbDv = tbWorldPos( pointLight.position ) - tbPp;
			float tbD2 = dot( tbDv, tbDv );
			float tbWrap = 0.55 + 0.45 * dot( normalize( tbWorldDir( geometryNormal ) ), tbDv * inversesqrt( max( tbD2, 1e-4 ) ) );
			tbBounceIrr += pointLight.color * tbWrap / ( 1.0 + ${f(BOUNCE_K)} * tbD2 ) * tbInsideShed( tbPp );
			directLight.color = vec3( 0.0 );
		}
		if ( abs( pointLight.distance - ${f(forgeDists[0])} ) < 1e-3 ) directLight.color *= tbForgeReach( tbWorldPos( geometryPosition ), tbWorldPos( pointLight.position ) );
		#endif`).replace(spotFrom, spotFrom + `
		#ifndef TB_NO_SKYVIS
		if ( abs( spotLight.distance - ${f(forgeDists[1])} ) < 1e-3 || abs( spotLight.distance - ${f(forgeDists[2])} ) < 1e-3 ) directLight.color *= tbForgeReach( tbWorldPos( geometryPosition ), tbWorldPos( spotLight.position ) );
		#endif`).replace(dirFrom, dirFrom + `
		#ifndef TB_NO_SKYVIS
		if ( dot( directionalLight.direction, normalize( ( viewMatrix * vec4( TB_SUN_DIR, 0.0 ) ).xyz ) ) > 0.9999 )
			directLight.color *= tbRayOut( tbWorldPos( geometryPosition ), TB_SUN_DIR );
		#endif`);
  SC.lights_fragment_end = `
#ifndef TB_NO_SKYVIS
#if defined( RE_IndirectDiffuse )
{
	vec3 tbP = tbWorldPos( geometryPosition );
	vec3 tbN = normalize( tbWorldDir( geometryNormal ) );
	float tbV = tbSkyVisAt( tbP, tbN );
	irradiance *= tbV;
	irradiance += tbBounceIrr;
	iblIrradiance *= 0.0;
	#if defined( RE_IndirectSpecular )
		vec3 tbR = normalize( tbWorldDir( reflect( - geometryViewDir, geometryNormal ) ) );
		float tbS = mix( tbRayOut( tbP, tbR ), tbV, clamp( material.roughness * material.roughness, 0.0, 1.0 ) );
		radiance *= tbS;
		clearcoatRadiance *= tbS;
	#endif
}
#endif
#endif
` + orig.end;
  return { installed: true, uninstall() { SC.lights_pars_begin = orig.pars; SC.lights_fragment_begin = orig.begin; SC.lights_fragment_end = orig.end; } };
}

/** JS mirror of tbForgeReach (light math, the warm-leak check): 1 inside the shed or when the ray from the forge light lp
 *  to p leaves through the open front, else 0 (hard edges). */
export function forgeReachJS(shed, p, lp) {
  const I = shed.inner;
  if (skyVisJS(shed, p) < 0.999 || (p[0] > I.x0 && p[0] < I.x1 && p[2] > I.z0 && p[2] < I.z1 && p[1] > shed.floorY)) return 1;
  const d = [p[0] - lp[0], p[1] - lp[1], p[2] - lp[2]];
  if (d[2] <= 1e-4) return 0;
  const t = (I.z1 - lp[2]) / d[2];
  if (t >= 1) return 0;
  const q = [lp[0] + d[0] * t, lp[1] + d[1] * t];
  const zFrontR = shed.d / 2 + (shed.overhang ?? 0.45), zBackR = -shed.d / 2 - 0.2;
  const slope = -(shed.backEaveY - shed.eaveY) / (zFrontR - zBackR);
  const roofW = shed.eaveY + (I.z1 - zFrontR) * slope;
  return q[0] > I.x0 && q[0] < I.x1 && q[1] > shed.floorY && q[1] < roofW ? 1 : 0;
}

/** Same model in JS (for light math: forgeSpillRatio, metering notes). n: world normal. */
export function skyVisJS(shed, p, n = [0, 1, 0]) {
  const I = shed.inner;
  const x0 = I.x0 - 0.025, x1 = I.x1 + 0.025, z0 = I.z0 - 0.025, zWall = I.z1, zEdge = I.z1 + (shed.overhang ?? 0.45);
  const zFrontR = shed.d / 2 + (shed.overhang ?? 0.45), zBackR = -shed.d / 2 - 0.2;
  const slope = -(shed.backEaveY - shed.eaveY) / (zFrontR - zBackR);
  const roofY = (z) => shed.eaveY + (z - zFrontR) * slope;            // real underside (B3 roofPlanes)
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let d = Math.min(p[0] - x0, x1 - p[0], p[2] - z0, zEdge - p[2], roofY(p[2]) + 0.02 - p[1], p[1] - (shed.floorY - 0.4));
  const ins = ss(0, 0.015, d);
  if (ins <= 0) return 1;
  const dz = Math.max(zEdge - p[2], 0.05), h = Math.max(roofY(zEdge) - p[1], 0);
  const sa = h / Math.hypot(h, dz), w = Math.atan2((I.x1 - I.x0) / 2, dz) / Math.PI;
  const o = [(I.x0 + I.x1) / 2 - p[0], 0.5 * (shed.floorY + roofY(zEdge)) - p[1], zEdge - p[2]];
  const ol = Math.hypot(...o) || 1;
  const fc = 0.5 + 0.5 * (n[0] * o[0] + n[1] * o[1] + n[2] * o[2]) / ol;
  const vis = Math.min(1, Math.max(0.04, 2 * w * (0.3 + 0.7 * sa) * (0.35 + 0.65 * fc) * 1.25));
  return 1 + (vis - 1) * ins;
}
