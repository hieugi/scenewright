// Post chain (module 'post', contract §3b). Sets ctx.post = { render() }.
//   scene pass -> HalfFloat target with depth (pigment transmittance, 1 = bare paper)
//   pass 1     -> half-res (× quality.postScale): a light FAR-only tilt-shift blur (stylized-post.md §10); the play area
//                 and everything nearer than the cat stay sharp; most pixels exit early
//   pass 2     -> screen: hand-inked outlines (silhouettes from depth jumps, creases from kinks in 1/z; ~1–1.5 px at
//                 1080p, width and position wobble from low-frequency noise; brown #3b2a20 -> indigo-brown at night),
//                 soft old-film grain (24 fps), faint paper tooth, slight warm cast, soft corners, tone map, paper.
// Two full-screen passes on every tier (budget ≤ 3 at ?q=low). Round 2 look: old Soviet cut-out animation (brief §2).
// Tone mapping (scenewright-lighting tonemapping-post.md §8): Khronos PBR Neutral normalised so transmittance 1.0 maps
// to 1.0, then multiplied by the paper colour: nothing can be brighter than the paper. No bloom.
import * as THREE from 'three';
import { uniforms as paintU } from './paint.js';

const PAPER = '#f6f0e2';
const TAPS = 8;

export function create(ctx) {
  const { renderer, scene, camera, quality, params } = ctx;
  const checkOn = params.has('check') && params.get('check') !== '0';
  renderer.toneMapping = THREE.NoToneMapping;     // tone mapping is done once, in pass 2

  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  // round 5: depth + stencil (lanterns.js draws overlapping halos once per pixel through the stencil: max, not sum)
  const depthTex = new THREE.DepthTexture(size.x, size.y);
  depthTex.format = THREE.DepthStencilFormat;
  depthTex.type = THREE.UnsignedInt248Type;
  const rtScene = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType, depthTexture: depthTex, depthBuffer: true, stencilBuffer: true,
    samples: Math.min(4, quality.msaa | 0),
  });
  const blurScale = () => 0.5 * (quality.postScale || 1);
  const rtBlur = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  rtBlur.texture.minFilter = rtBlur.texture.magFilter = THREE.LinearFilter;
  const CW = 160, CH = 90;
  const rtCheck = new THREE.WebGLRenderTarget(CW, CH, { type: THREE.UnsignedByteType, depthBuffer: false });

  const paperLin = new THREE.Color(PAPER);           // THREE.Color stores linear

  const common = {
    tScene: { value: rtScene.texture },
    tDepth: { value: depthTex },
    uRes: { value: new THREE.Vector2(size.x, size.y) },
    uNear: { value: camera.near }, uFar: { value: camera.far },
  };
  const coc = {
    uFocusY: { value: 0.45 }, uFocusDepth: { value: 30 }, uKDepth: { value: 1.5 },
    uBand: { value: 0.32 }, uRamp: { value: 0.4 }, uMaxPx: { value: 4 }, uNearBoost: { value: 1.4 }, uMixDepth: { value: 0.8 },
    uBleedPx: { value: 2.0 },
  };
  const GLSL_COMMON = /* glsl */`
    uniform sampler2D tScene, tDepth;
    uniform vec2 uRes;
    uniform float uNear, uFar;
    float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
    float ign(vec2 px) { return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715)))); }
    float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float n2(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  `;
  const VS = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

  // ---- pass 1: light far blur only (the play area and everything nearer than the cat stays sharp) -----------
  const pass1 = new THREE.ShaderMaterial({
    uniforms: { ...common, ...coc },
    vertexShader: VS,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      uniform float uFocusY, uFocusDepth, uKDepth, uBand, uRamp, uMaxPx, uNearBoost, uMixDepth, uBleedPx;
      varying vec2 vUv;
      float cocPx(vec2 uv) {
        float dd = texture2D(tDepth, uv).x;
        if (dd > 0.99999) return 0.0;                                // paper / sky backdrop: never lens-blurred
        float z = viewZ(dd);
        float c = mix(uv.y - uFocusY, (z - uFocusDepth) / uFocusDepth * uKDepth, uMixDepth);
        return smoothstep(uBand, uBand + uRamp, max(c, 0.0)) * uMaxPx;   // far side only
      }
      void main() {
        float c0 = cocPx(vUv);
        vec3 S = texture2D(tScene, vUv).rgb;
        if (c0 < 0.3) { gl_FragColor = vec4(S, 0.0); return; }
        vec3 acc = S; float wsum = 1.0;
        float rot = ign(floor(vUv * uRes)) * 6.2831853;              // fixed per pixel (no boiling)
        for (int i = 0; i < ${TAPS}; i++) {
          float fi = float(i) + 0.5;
          float r = sqrt(fi / ${TAPS}.0);
          float a = fi * 2.39996323 + rot;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * r * c0 / uRes;
          float ct = cocPx(uv);
          float w = smoothstep(r * c0 - 1.0, r * c0 + 0.5, ct + 0.5);   // scatter-as-gather: no sharp halos
          acc += texture2D(tScene, uv).rgb * w; wsum += w;
        }
        gl_FragColor = vec4(acc / wsum, c0 / max(uMaxPx, 1e-3));
      }`,
    depthTest: false, depthWrite: false,
  });

  // ---- pass 2: inked outlines, film grain, warm cast, tone map onto the paper ---------------------------------
  const lineDusk = new THREE.Color('#3b2a20'), lineNight = new THREE.Color('#2a2440');
  const fin = {
    tBlur: { value: rtBlur.texture },
    uPaper: { value: new THREE.Vector3(paperLin.r, paperLin.g, paperLin.b) },
    uLineDusk: { value: new THREE.Vector3(lineDusk.r / paperLin.r, lineDusk.g / paperLin.g, lineDusk.b / paperLin.b) },
    uLineNight: { value: new THREE.Vector3(lineNight.r / paperLin.r, lineNight.g / paperLin.g, lineNight.b / paperLin.b) },
    uLineW: { value: 1.5 },
    uCat: { value: new THREE.Vector3(0.5, 0.5, 0) },   // cat centre (uv) and radius (uv height): its line is the strongest
    uFrame: { value: 0 },
    uNight: paintU.uNight,
    uClay: paintU.uClay,
  };
  const pass2 = new THREE.ShaderMaterial({
    uniforms: { ...common, ...fin },
    vertexShader: VS,
    fragmentShader: /* glsl */`
      ${GLSL_COMMON}
      uniform sampler2D tBlur;
      uniform vec3 uPaper, uLineDusk, uLineNight;
      uniform float uNight, uClay, uLineW, uFrame;
      uniform vec3 uCat;
      varying vec2 vUv;
      // Khronos PBR Neutral (linear in, linear out)
      vec3 neutral(vec3 color) {
        const float startCompression = 0.8 - 0.04, desaturation = 0.15;
        float x = min(color.r, min(color.g, color.b));
        float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
        color -= offset;
        float peak = max(color.r, max(color.g, color.b));
        if (peak < startCompression) return color;
        const float d = 1.0 - startCompression;
        float newPeak = 1.0 - d * d / (peak + d - startCompression);
        color *= newPeak / peak;
        float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
        return mix(color, vec3(newPeak), g);
      }
      vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      float invZ(vec2 uv) { return 1.0 / viewZ(texture2D(tDepth, uv).x); }
      void main() {
        vec2 px = 1.0 / uRes;
        vec2 gp = gl_FragCoord.xy;
        vec4 B = texture2D(tBlur, vUv);
        vec3 S = texture2D(tScene, vUv).rgb;
        vec3 col = mix(S, B.rgb, smoothstep(0.0, 0.5, B.a));
        if (any(isnan(col)) || any(isinf(col))) col = vec3(1.0);      // NaN guard (tonemapping-post.md §9)
        // ---- hand-inked outline: silhouettes (depth jumps) and creases (kinks in 1/z), wobbly width and position
        float sc = uRes.y / 1080.0;
        vec2 dc = (vUv - uCat.xy) * vec2(uRes.x / uRes.y, 1.0);
        float nearCat = 1.0 - smoothstep(uCat.z * 1.05, uCat.z * 1.35, length(dc));
        float w = uLineW * sc * (0.75 + 0.5 * n2(gp / (95.0 * sc) + 3.0)) * (1.0 + 0.7 * nearCat);
        vec2 wob = (vec2(n2(gp / (150.0 * sc)), n2(gp / (150.0 * sc) + 17.0)) - 0.5) * 1.8 * sc * px;
        vec2 uv0 = vUv + wob;
        float ic = invZ(uv0);
        float il = invZ(uv0 - vec2(w, 0.0) * px), ir = invZ(uv0 + vec2(w, 0.0) * px);
        float id = invZ(uv0 - vec2(0.0, w) * px), iu = invZ(uv0 + vec2(0.0, w) * px);
        // silhouette: a neighbour much farther away (smaller 1/z) -> this pixel is the near edge
        float far = max(max(ic - il, ic - ir), max(ic - id, ic - iu)) / ic;
        float sil = smoothstep(0.02, 0.05, far);
        // crease: second difference of 1/z (zero on any plane in screen space)
        float lap = max(abs(il + ir - 2.0 * ic), abs(id + iu - 2.0 * ic)) / ic;
        float crease = smoothstep(0.006, 0.014, lap) * (1.0 - sil);
        float ink = max(sil, crease * 0.75) * (0.8 + 0.2 * n2(gp / 7.0));
        ink *= 1.0 - smoothstep(0.2, 0.9, B.a) * 0.6;                    // softer lines in the far blur
        vec3 inkCol = mix(uLineDusk, uLineNight, uNight);
        col = mix(col, inkCol * (1.0 - 0.35 * nearCat), clamp(ink * (1.0 + nearCat), 0.0, 1.0) * 0.92);
        // ---- old-film look: soft grain changing at 24 fps, faint paper tooth, very slight warm cast, soft corners
        float fr = floor(uFrame);
        float grain = (h2(gp * 0.73 + fr * 17.31) + h2(gp * 0.51 + fr * 7.7 + 3.1)) * 0.5 - 0.5;
        float tooth = n2(gp / 2.3) * 0.6 + n2(gp / 7.0) * 0.4 - 0.5;
        col *= 1.0 + grain * 0.06 + tooth * 0.03;
        col *= vec3(1.0, 0.985, 0.94);
        vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
        col *= 1.0 - 0.10 * smoothstep(0.55, 1.1, length(q));
        // ---- tone map (Neutral normalised to 1 at transmittance 1), then onto the paper
        vec3 tm = neutral(max(col, 0.0)) / neutral(vec3(1.0)).r;
        vec3 o = toSrgb(min(tm, vec3(1.0)) * uPaper);
        float dth = ign(gp) + ign(gp + 37.0) - 1.0;
        gl_FragColor = vec4(clamp(o + dth / 255.0, 0.0, 1.0), 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });

  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), pass1);
  quad.frustumCulled = false;

  function resize() {
    renderer.getDrawingBufferSize(size);
    rtScene.setSize(size.x, size.y);
    depthTex.image.width = size.x; depthTex.image.height = size.y;
    const s = blurScale();
    rtBlur.setSize(Math.max(1, Math.round(size.x * s)), Math.max(1, Math.round(size.y * s)));
    common.uRes.value.set(size.x, size.y);
    coc.uMaxPx.value = 4 * Math.min(size.x, size.y) / 1080;
    coc.uBleedPx.value = 2.2 * Math.min(size.x, size.y) / 1080;
  }
  resize();
  const offResize = ctx.events.on('resize', resize);
  const offQ = ctx.events.on('quality:changed', resize);

  // focus band follows the cat (screen height and depth), smoothed so it never jumps
  const v = new THREE.Vector3(), v2 = new THREE.Vector3(), dir = new THREE.Vector3();
  let focusInit = false;
  function updateFocus() {
    const c = ctx.state.cat;
    v.set(c.x, c.y + 0.35, c.z);
    const depth = -v2.copy(v).applyMatrix4(camera.matrixWorldInverse).z;
    v.project(camera);
    const fy = Math.max(0.1, Math.min(0.9, v.y * 0.5 + 0.5));
    const k = focusInit ? Math.min(1, ctx.time.dt * 4) : 1;
    focusInit = true;
    coc.uFocusY.value += (fy - coc.uFocusY.value) * k;
    coc.uFocusDepth.value += (Math.max(1, depth) - coc.uFocusDepth.value) * k;
    {
      const cu = v.x * 0.5 + 0.5, cv = v.y * 0.5 + 0.5;            // v = projected cat centre (NDC) from above
      v2.set(c.x, c.y + 0.85, c.z).project(camera);
      fin.uCat.value.set(cu, cv, Math.abs(v2.y * 0.5 + 0.5 - cv) * 0.75);
    }
    camera.getWorldDirection(dir);
    const pitch = Math.asin(Math.min(1, Math.max(-1, -dir.y)));
    const fovY = camera.fov * Math.PI / 180;
    coc.uKDepth.value = Math.tan(Math.max(0.2, pitch)) / fovY;          // tiltDepthScale
    common.uNear.value = camera.near; common.uFar.value = camera.far;
  }

  let warmed = false;
  function drawFinal(target) {
    quad.material = pass2;
    renderer.setRenderTarget(target);
    renderer.render(quad, quadCam);
  }
  function render() {
    updateFocus();
    fin.uFrame.value = ctx.time.t * 24;
    // first frame: compile every program now in the scene graph (incl. close-view / night-only pieces) before
    // main.js counts programsAtReady (perf-scale.md §9)
    if (!warmed) {
      // hidden pieces (tree fade proxies, mode-only meshes) are skipped by compile(): show them for this one call
      const hidden = [];
      scene.traverse((o) => { if (o.visible === false) { hidden.push(o); o.visible = true; } });
      // compile INTO the scene target: the program key includes the output colour space (screen 'srgb' vs target
      // 'srgb-linear'); compiling against the screen warmed the wrong variant, so the hidden tree fade proxies compiled
      // late in round 2 (programsStable 40/39 in the reels)
      renderer.setRenderTarget(rtScene);
      try { renderer.compile(scene, camera); } catch (e) { ctx.logError('post warm-up', e); }
      for (const o of hidden) o.visible = false;
    }
    renderer.setRenderTarget(rtScene);
    renderer.render(scene, camera);
    ctx.markSceneRendered();
    quad.material = pass1;
    renderer.setRenderTarget(rtBlur);
    renderer.render(quad, quadCam);
    if (!warmed) { drawFinal(rtCheck); warmed = true; }   // compile the check variant at load (programsStable)
    drawFinal(null);
  }
  ctx.post = { render };

  // ---- check: read back a small copy of the final frame -------------------------------------------
  const buf = new Uint8Array(CW * CH * 4);
  const paperSrgb = new THREE.Color(PAPER).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
  const lumS = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const paperLum = lumS(paperSrgb.r * 255, paperSrgb.g * 255, paperSrgb.b * 255);
  let duskLuma = null;
  function meter() {
    drawFinal(rtCheck);
    renderer.setRenderTarget(null);
    renderer.readRenderTargetPixels(rtCheck, 0, 0, CW, CH, buf);
    let bright = 0, sr = 0, sg = 0, sb = 0, n = CW * CH;
    const regions = { frame: [], centre: [], edges: [] };
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const i = (y * CW + x) * 4, r = buf[i], g = buf[i + 1], b = buf[i + 2];
      const L = lumS(r, g, b);
      if (L > paperLum + 2.5) bright++;
      sr += r; sg += g; sb += b;
      const l01 = L / 255;
      regions.frame.push(l01);
      const cx = Math.abs(x / CW - 0.5), cy = Math.abs(y / CH - 0.5);
      if (cx < 0.2 && cy < 0.2) regions.centre.push(l01); else if (cx > 0.4 || cy > 0.4) regions.edges.push(l01);
    }
    const stat = (a) => { const s = a.slice().sort((p, q) => p - q); const m = s.reduce((p, q) => p + q, 0) / Math.max(1, s.length);
      return { n: s.length, mean: +m.toFixed(3), p05: +(s[Math.floor(s.length * 0.05)] ?? 0).toFixed(3), p95: +(s[Math.floor(s.length * 0.95)] ?? 0).toFixed(3) }; };
    const R = { frame: stat(regions.frame), centre: stat(regions.centre), edges: stat(regions.edges) };
    const mean = [sr / n / 255, sg / n / 255, sb / n / 255];
    return { brightFrac: bright / n, mean, R };
  }

  function check() {
    if (!checkOn) return { invariants: [], info: { meter: 'only with ?check=1' } };
    const m = meter();
    const night = ctx.time.night;
    if (night <= 0.05) duskLuma = m.R.frame.mean;
    const blueLean = m.mean[2] > m.mean[0] && m.mean[2] >= m.mean[1] * 0.98;
    const warnings = [];
    if (night >= 0.9 && (m.R.frame.mean < 0.12 || m.R.frame.mean > 0.45)) warnings.push(`night mean luma ${m.R.frame.mean} outside 0.12–0.45 (watercolour night keeps the paper)`);
    if (m.brightFrac > 0.002) warnings.push(`pixels brighter than the paper: ${(m.brightFrac * 100).toFixed(2)} %`);
    const stops = (a, b) => +(Math.log2(Math.max(1e-4, a) / Math.max(1e-4, b))).toFixed(2);
    const invariants = [
      { name: 'pixelsBrighterThanPaper', ok: m.brightFrac <= 0.002, value: +(m.brightFrac * 100).toFixed(3) },
    ];
    if (night >= 0.9) invariants.push({ name: 'nightBlueLean', ok: blueLean, value: m.mean.map((x) => +x.toFixed(3)) });
    return {
      invariants,
      info: { meanRGB: m.mean.map((x) => +x.toFixed(3)), duskLuma, passes: 2, toneMapping: 'Neutral normalised -> paper', outlines: 'depth silhouettes + 1/z creases', scene: { samples: rtScene.samples, stencil: rtScene.stencilBuffer }, focus: { y: +coc.uFocusY.value.toFixed(3), depth: +coc.uFocusDepth.value.toFixed(2) } },
      light: { regions: m.R, ratios: { 'centre/edges': stops(m.R.centre.mean, m.R.edges.mean) }, warnings },
    };
  }

  function dispose() {
    offResize(); offQ();
    ctx.post = null;
    rtScene.dispose(); rtBlur.dispose(); rtCheck.dispose(); pass1.dispose(); pass2.dispose(); depthTex.dispose();
  }
  return { check, dispose };
}
