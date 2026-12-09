// component.js — the embeddable scene: mount(element, props) → { update(props), renderAt(t), dispose() }.
//
// DOM first: the element (the hero <section>) decides size and position with CSS; the canvas fills it from behind
// (ResizeObserver), is aria-hidden and takes no pointer events (the pointer gust listens on the element itself).
// One sync() decides whether the loop runs: on screen (IntersectionObserver), tab visible, reduced motion off, context
// alive; stopping always leaves one still frame. Everything visible is a function of the scene time t, the props and
// the input so far; wall time is read only in the loop that advances t.
import * as THREE from 'three';
import { makeMaterials, PALETTES } from './materials.js';
import { buildMobile, boundRings } from './mobile.js';
import { normalizeProps, makeReelGust, newGustStates, stepGust, PIECES, BARS, REDUCED_T } from './motion.js';

const DPR_CAP = 1.5, FOV = 24;

export function mount(el, props = {}, opts = {}) {
  // intro: the entrance of motion.js (lowered from the ceiling, pieces dropping on their strings) from scene t = 0.
  // Live, the scene clock starts when the scene first runs, so the entrance plays when it is ready, however long the
  // load took; recorded (`autoplay: false`), t = 0 is the first frame of the video.
  const { autoplay = true, reel = null, startT = 0, intro = true, onFail = null } = opts;
  let P = normalizeProps(props);
  const errors = [];

  const canvas = document.createElement('canvas');
  canvas.className = 'sw-mobile-canvas'; canvas.setAttribute('aria-hidden', 'true');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'default' });
  el.prepend(canvas);
  let shaderFailed = false;
  renderer.debug.onShaderError = (gl, program, vs, fs) => {
    shaderFailed = true;
    console.warn('sw-mobile: a shader failed to compile; showing the CSS fallback (scenewright-director conventions.md §10)', gl.getProgramInfoLog(program));
    if (onFail) onFail('shader');
  };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
  const mats = makeMaterials();
  const mobile = buildMobile(mats);
  scene.add(mobile.root);

  // background: full-frame gradient + instanced soft stars, both drawn in clip space behind everything
  const background = new THREE.Group(); background.name = 'background';
  // The wall: night gradient, a warm night-light glow, a gentle vignette, and the mobile's soft shadow, drawn in the
  // same full-frame pass (no extra draw). Shadow shapes are blurred discs and capsules in CSS px, offset down-right
  // as the key light (upper left) throws them onto a wall a little behind the mobile.
  // Strings cast no shadow (hair-thin lines on a sky with no wall read as streaks); bars only faintly.
  const N_DISC = PIECES.length, N_SEG = BARS.length;
  const skyMat = new THREE.ShaderMaterial({
    name: 'sw-mobile-sky', depthTest: false, depthWrite: false,
    uniforms: { uTop: { value: new THREE.Color() }, uBottom: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
      uGlowPos: { value: new THREE.Vector2(0.7, 0.6) }, uGlowStrength: { value: 0.15 }, uAspect: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) },
      uShadow: { value: new THREE.Color() }, uShadowStrength: { value: 0.2 }, uVignette: { value: 0.25 },
      uDisc: { value: Array.from({ length: N_DISC }, () => new THREE.Vector4(0, 0, 0, 1)) },
      uSegA: { value: Array.from({ length: N_SEG }, () => new THREE.Vector4()) },
      uSegB: { value: Array.from({ length: N_SEG }, () => new THREE.Vector4(0, 1, 0, 0)) } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      #define N_DISC ${N_DISC}
      #define N_SEG ${N_SEG}
      uniform vec3 uTop, uBottom, uGlow, uShadow; uniform vec2 uGlowPos, uRes;
      uniform float uGlowStrength, uAspect, uShadowStrength, uVignette;
      uniform vec4 uDisc[N_DISC]; uniform vec4 uSegA[N_SEG]; uniform vec4 uSegB[N_SEG];
      varying vec2 vUv;
      float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main() {
        vec3 col = mix(uBottom, uTop, smoothstep(0.0, 1.0, vUv.y));
        col *= 1.0 - 0.07 * (1.0 - smoothstep(0.0, 0.16, vUv.y)); // the room settles a touch darker towards the floor
        // the night-light's pool: a local warm glow upper left of the mobile (a wide one tinted the whole top mauve)
        vec2 d = (vUv - uGlowPos) * vec2(uAspect, 1.0);
        col += uGlow * uGlowStrength * exp(-dot(d, d) * 11.0);
        // a far-away window on the right: a very faint, very blurred cool rectangle with a soft cross bar
        vec2 wq = (vUv - vec2(0.955, 0.6)) * vec2(uAspect, 1.0);
        float win = (1.0 - smoothstep(0.05, 0.16, abs(wq.x))) * (1.0 - smoothstep(0.16, 0.3, abs(wq.y)));
        win *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.03, abs(wq.y - 0.02)));
        col += vec3(0.42, 0.48, 0.78) * 0.035 * win;
        // soft shadow of the mobile on the wall
        vec2 px = vUv * uRes; float sh = 0.0;
        for (int i = 0; i < N_DISC; i++) {
          vec4 c = uDisc[i];
          float dd = length(px - c.xy);
          sh = max(sh, 1.0 - smoothstep(c.z - c.w, c.z + c.w, dd));
        }
        for (int i = 0; i < N_SEG; i++) {
          vec4 a = uSegA[i], b = uSegB[i];
          vec2 pa = px - a.xy, ba = a.zw - a.xy;
          float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-3), 0.0, 1.0);
          float dd = length(pa - ba * h);
          float ends = smoothstep(0.0, 0.18, h) * (1.0 - smoothstep(0.82, 1.0, h)); // soft, rounded ends
          sh = max(sh, b.z * ends * (1.0 - smoothstep(b.x - b.y, b.x + b.y, dd)));
        }
        col = mix(col, uShadow, sh * uShadowStrength);
        vec2 q = (vUv - 0.5) * vec2(1.1, 1.0);
        col *= 1.0 - uVignette * smoothstep(0.32, 0.9, length(q));
        col += (hash12(gl_FragCoord.xy) - 0.5) * (0.6 / 255.0);
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMat); sky.name = 'sky'; sky.frustumCulled = false; sky.renderOrder = -10;
  const STARS = 46, starGeo = new THREE.PlaneGeometry(1, 1), aStar = new Float32Array(STARS * 4);
  { // seeded: same sky on every load; kept away from the very bottom where the next section starts. Sizes skewed:
    // many pin-pricks, a few larger soft stars (a painted ceiling, not a uniform dot grid)
    let s = 99; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < STARS; i++) { const k = r(); aStar.set([r() * 2 - 1, -0.55 + r() * 1.5, 2.2 + 9 * k * k * k, r()], i * 4); }
  }
  const starBase = aStar.slice();
  const starAttr = new THREE.InstancedBufferAttribute(aStar, 4).setUsage(THREE.DynamicDrawUsage);
  starGeo.setAttribute('aStar', starAttr);
  /** Hide the stars that would sit behind the copy block (a dot inside a letter reads as a typo). */
  function placeStars(boxes) {
    for (let i = 0; i < STARS; i++) {
      const x = (starBase[i * 4] + 1) / 2 * size.w, y = (1 - starBase[i * 4 + 1]) / 2 * size.h, m = 14;
      const hidden = boxes.some((b) => x > b.left - m && x < b.right + m && y > b.top - m && y < b.bottom + m);
      aStar[i * 4 + 2] = hidden ? 0 : starBase[i * 4 + 2];
    }
    starAttr.needsUpdate = true;
  }
  const starMat = new THREE.ShaderMaterial({
    name: 'sw-mobile-stars', depthTest: false, depthWrite: false, transparent: false, blending: THREE.AdditiveBlending, // opaque pass: drawn after the sky, before the pieces
    uniforms: { uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
    vertexShader: /* glsl */`
      attribute vec4 aStar; uniform vec2 uRes; uniform float uTime;
      varying vec2 vP; varying float vTw;
      void main() {
        vP = position.xy * 2.0;
        float bright = 0.4 + 0.6 * fract(aStar.w * 7.13);
        vTw = bright * (0.55 + 0.45 * sin(uTime * (0.35 + 0.6 * aStar.w) + aStar.w * 40.0));
        gl_Position = vec4(aStar.xy + position.xy * aStar.z * 2.0 / uRes, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying vec2 vP; varying float vTw;
      void main() {
        float d2 = dot(vP, vP);
        float a = exp(-d2 * 9.0) + 0.25 * exp(-d2 * 2.5);
        gl_FragColor = vec4(uColor * a * (0.35 + 0.45 * vTw), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const stars = new THREE.InstancedMesh(starGeo, starMat, STARS); stars.name = 'stars'; stars.frustumCulled = false; stars.renderOrder = -9;
  background.add(sky, stars);
  scene.add(background);

  // light: warm key from the upper left, cool fill from the right, warm cream rim from behind (upper right), weak
  // hemisphere; the only shadow is the soft wall shadow drawn in the sky pass
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); hemi.name = 'hemi';
  const key = new THREE.DirectionalLight(0xffffff, 1); key.name = 'key'; key.position.set(-1.3, 1.5, 1.6);
  const fill = new THREE.DirectionalLight(0xffffff, 1); fill.name = 'fill'; fill.position.set(1.5, 0.1, 0.9);
  const rim = new THREE.DirectionalLight(0xffffff, 1); rim.name = 'rim'; rim.position.set(1.0, 1.1, -1.5);
  const lights = new THREE.Group(); lights.name = 'lights'; lights.add(hemi, key, fill, rim); scene.add(lights);

  function applyPalette() {
    const c = PALETTES[P.palette] || PALETTES.warm;
    skyMat.uniforms.uTop.value.set(c.skyTop); skyMat.uniforms.uBottom.value.set(c.skyBottom);
    skyMat.uniforms.uGlow.value.set(c.glow); skyMat.uniforms.uGlowStrength.value = c.glowStrength;
    skyMat.uniforms.uShadow.value.set(c.shadow); skyMat.uniforms.uShadowStrength.value = c.shadowStrength; skyMat.uniforms.uVignette.value = c.vignette;
    starMat.uniforms.uColor.value.set(c.star);
    hemi.color.set(c.hemiSky); hemi.groundColor.set(c.hemiGround); hemi.intensity = c.hemiI;
    key.color.set(c.key); key.intensity = c.keyI; fill.color.set(c.fill); fill.intensity = c.fillI;
    rim.color.set(c.rim); rim.intensity = c.rimI; renderer.toneMappingExposure = c.exposure;
  }
  applyPalette();

  // ---------------------------------------------------------------------------------------------------------
  // Layout: the copy block decides where the mobile may go (right of it on wide heroes, above it on tall ones)
  // ---------------------------------------------------------------------------------------------------------
  const copyEl = el.querySelector('.sw-mobile-copy'), barEl = el.querySelector('.sw-mobile-bar');
  const size = { w: 1, h: 1 };
  let region = null, introLiftM = 2;
  function computeRegion() {
    const hr = el.getBoundingClientRect(), cr = copyEl ? copyEl.getBoundingClientRect() : null, W = hr.width, H = hr.height;
    const wide = W >= 700 && W / H >= 20 / 21; // same rule as the CSS media query of the tall layout
    if (wide) {
      const x0 = Math.max(W * 0.46, cr ? cr.right - hr.left + W * 0.03 : W * 0.5);
      return { wide, x0, x1: W * 0.975, y0: H * 0.025, y1: H * 0.965 };
    }
    const y1 = cr ? Math.max(H * 0.3, cr.top - hr.top - H * 0.015) : H * 0.55;
    const br = barEl ? barEl.getBoundingClientRect() : null, y0 = br && br.height ? Math.max(H * 0.015, br.bottom - hr.top + 4) : H * 0.015;
    return { wide, x0: W * 0.03, x1: W * 0.97, y0, y1 };
  }
  const ndc = new THREE.Vector3();
  function bboxPx(points) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of points) {
      ndc.copy(p).project(camera);
      const x = (ndc.x + 1) / 2 * size.w, y = (1 - ndc.y) / 2 * size.h;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }
  function fit() {
    region = computeRegion();
    const rings = boundRings(P.pieces), pts = [];
    for (const r of rings) for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r.rho, r.y, Math.sin(a) * r.rho)); }
    const yTop = Math.max(...rings.map((r) => r.y)), yBot = Math.min(...rings.map((r) => r.y)), yc = (yTop + yBot) / 2;
    const rw = region.x1 - region.x0, rh = region.y1 - region.y0;
    camera.aspect = size.w / size.h; camera.clearViewOffset();
    let D = 3, b = null;
    for (let it = 0; it < 7; it++) {
      camera.position.set(0, yc - 0.12, D); camera.lookAt(0, yc, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      b = bboxPx(pts);
      const k = Math.max(b.w / rw, b.h / rh);
      if (Math.abs(k - 1) < 0.002) break;
      D = Math.max(1, (D - 0.6) * k + 0.6);
    }
    camera.position.set(0, yc - 0.12, D * 1.015); camera.lookAt(0, yc, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    b = bboxPx(pts);
    const ox = b.x0 - (region.x0 + (rw - b.w) / 2), oy = b.y0 - (region.y0 + (rh - b.h) * (region.wide ? 0.4 : 0.35));
    camera.setViewOffset(size.w, size.h, ox, oy, size.w, size.h); camera.updateMatrixWorld();
    // entrance start height: a whole view height (at the mobile's distance) and a fifth more, so all of it starts above
    introLiftM = 2 * camera.position.distanceTo(new THREE.Vector3(0, yc, 0)) * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * 1.2;
    // warm night-light glow up and to the left of the mobile (it motivates the key light), stars in pixels
    ndc.set(-0.3, yTop - 0.1, 0).project(camera);
    skyMat.uniforms.uGlowPos.value.set((ndc.x + 1) / 2, (ndc.y + 1) / 2); skyMat.uniforms.uAspect.value = size.w / size.h;
    skyMat.uniforms.uRes.value.set(size.w, size.h);
    starMat.uniforms.uRes.value.set(size.w, size.h);
    const hr = el.getBoundingClientRect(), boxes = [];
    for (const e of [copyEl, ...(barEl ? barEl.querySelectorAll('a') : [])]) if (e) {
      const cr = e.getBoundingClientRect(); boxes.push({ left: cr.left - hr.left, right: cr.right - hr.left, top: cr.top - hr.top, bottom: cr.bottom - hr.top });
    }
    placeStars(boxes);
  }

  // ---------------------------------------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------------------------------------
  const reelGust = reel === 'gust' ? makeReelGust() : null;
  const liveGust = newGustStates();
  let drive = 0, driveTarget = 0;
  let t = startT, lost = false, frames = 0, lastRender = { calls: 0, triangles: 0, programs: 0 };
  const zeroGust = PIECES.map(() => 0);
  function gustAt(time) {
    if (reelGust) return reelGust(time, P);
    if (!autoplay) return zeroGust;
    return liveGust.map((s) => s.x);
  }
  // wall shadow: every shape moved along the key light onto a wall SHADOW_Z behind the axis; blur grows with distance
  const SHADOW_Z = 0.6, SHADOW_DIR = new THREE.Vector3(0.27, -0.32, 0), sw = new THREE.Vector3(), sw2 = new THREE.Vector3();
  const wallGap = (z) => 0.14 + 0.16 * Math.min(1, Math.max(0, (z + SHADOW_Z) / (2 * SHADOW_Z))); // 0.14-0.3 m, never negative
  const toWall = (out, p) => out.copy(p).addScaledVector(SHADOW_DIR, wallGap(p.z)).setZ(p.z);
  const toPx = (v) => { v.project(camera); return [(v.x + 1) / 2 * size.w, (v.y + 1) / 2 * size.h]; };
  const pxPerM = (p) => { sw2.copy(p).project(camera); const a = sw2.x; sw2.copy(p).x += 0.1; sw2.project(camera); return Math.abs(sw2.x - a) / 2 * size.w / 0.1; };
  function updateShadow() {
    const U = skyMat.uniforms;
    mobile.pieceObj.forEach((o, i) => {
      const D = U.uDisc.value[i];
      if (!o.g.visible) { D.set(-1e4, -1e4, 0, 1); return; }
      const far = wallGap(o.centre.z), k = o.p.kind === 'star' ? 0.78 : o.p.kind === 'moon' ? 0.82 : o.p.ring ? 1.2 : 1.0;
      toWall(sw, o.centre); const s = pxPerM(sw), [x, y] = toPx(sw);
      D.set(x, y, o.p.r * k * s, Math.max(1.5, (0.3 * o.p.r + 0.06 * far) * s));
    });
    let n = 0;
    const seg = (p0, p1, halfW, w) => {
      const A = U.uSegA.value[n], B = U.uSegB.value[n]; n++;
      toWall(sw, p0); const s = pxPerM(sw), far = wallGap(p0.z), [ax, ay] = toPx(sw);
      toWall(sw, p1); const [bx, by] = toPx(sw);
      A.set(ax, ay, bx, by); B.set(Math.max(0.6, halfW * s), Math.max(1.5, (0.012 + 0.06 * far) * s), w, 0); // blur as the balls'
    };
    for (const b of BARS) { const m = mobile.barWorld[b.id]; seg(sw.set(-b.half, 0, 0).applyMatrix4(m).clone(), sw.set(b.half, 0, 0).applyMatrix4(m).clone(), 0.006, 0.4); }
    while (n < N_SEG) { U.uSegB.value[n].set(0, 1, 0, 0); n++; }
  }
  const introAt = () => ({ on: intro, lift: introLiftM });
  function draw(time) {
    if (lost || shaderFailed) return false;
    mobile.pose(time, P, gustAt(time), P.pieces, introAt());
    updateShadow();
    starMat.uniforms.uTime.value = time;
    renderer.render(scene, camera);
    lastRender = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs ? renderer.info.programs.length : 0 };
    frames++;
    return true;
  }

  // ---------------------------------------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------------------------------------
  const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  let rafId = 0, last = 0, onScreen = true, started = false;
  const life = { loopFrames: 0, framesWhileOff: 0, wasOffscreen: false, cameBack: false, framesAfterBack: 0, offSince: 0, frameMs: [] };

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    t += dt;
    try {
      if (!reelGust) { // pointer gust: a driven spring per piece, stepped with dt (sub-stepped at 120 Hz)
        driveTarget *= Math.pow(0.04, dt);
        drive += (driveTarget - drive) * (1 - Math.pow(0.002, dt));
        stepGust(liveGust, dt, drive, P);
      }
    } catch (e) { errors.push(`gust: ${e.message}`); }
    try { draw(t); } catch (e) { errors.push(`draw: ${e.message}`); if (errors.length > 20) { cancelAnimationFrame(rafId); rafId = 0; } }
    life.loopFrames++;
    if (!onScreen && now - life.offSince > 500) life.framesWhileOff++;
    if (life.cameBack && onScreen) life.framesAfterBack++;
    const fm = life.frameMs; fm.push(dt * 1000); if (fm.length > 240) fm.shift();
  }
  function drawStill() { if (!lost) { try { draw(t); } catch (e) { errors.push(`still: ${e.message}`); } } }
  function sync() {
    const reduced = reducedMq.matches;
    if (reduced && autoplay) t = REDUCED_T;
    const run = autoplay && !lost && !shaderFailed && onScreen && !document.hidden && !reduced;
    if (run && !rafId) {
      if (!started) { started = true; t = startT; } // live: the scene clock (and the entrance) starts when it first runs
      last = performance.now(); rafId = requestAnimationFrame(frame);
    }
    if (!run && rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (!run) drawStill();
  }

  const io = new IntersectionObserver((entries) => {
    const e = entries[entries.length - 1];
    onScreen = e.isIntersecting;
    if (!onScreen) { life.wasOffscreen = true; life.offSince = performance.now(); } else if (life.wasOffscreen) life.cameBack = true;
    sync();
  });
  io.observe(el);
  const onVis = () => sync();
  document.addEventListener('visibilitychange', onVis);
  reducedMq.addEventListener('change', sync);

  function resize() {
    const r = el.getBoundingClientRect();
    size.w = Math.max(1, Math.round(r.width)); size.h = Math.max(1, Math.round(r.height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    renderer.setSize(size.w, size.h, false);
    fit();
    if (!rafId) drawStill();
  }
  const ro = new ResizeObserver(() => resize());
  ro.observe(el); if (copyEl) ro.observe(copyEl); if (barEl) ro.observe(barEl);

  // pointer / touch: sideways speed (hero widths per second) becomes the gust drive
  let lastX = null, lastTs = 0;
  const onMove = (e) => {
    if (lastX !== null && e.timeStamp > lastTs) {
      const vx = (e.clientX - lastX) / Math.max(1, size.w) / ((e.timeStamp - lastTs) / 1000);
      driveTarget = Math.max(-1.5, Math.min(1.5, driveTarget * 0.5 + vx * 0.45));
    }
    lastX = e.clientX; lastTs = e.timeStamp;
  };
  const onLeave = () => { lastX = null; };
  el.addEventListener('pointermove', onMove, { passive: true });
  el.addEventListener('pointerleave', onLeave, { passive: true });

  const onLost = (e) => { e.preventDefault(); lost = true; el.classList.remove('sw-mobile--gl'); sync(); };
  const onRestored = () => { lost = false; mats.refresh(); resize(); el.classList.add('sw-mobile--gl'); sync(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  resize();
  renderer.compile(scene, camera);
  drawStill();
  sync();

  const api = {
    update(next = {}) {
      const before = P.pieces; P = normalizeProps(next, P); applyPalette();
      if (P.pieces !== before) fit();
      if (!rafId) drawStill();
      return { ...P };
    },
    renderAt(time) { t = time; return draw(t); },
    dispose() {
      if (rafId) cancelAnimationFrame(rafId); rafId = 0;
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis); reducedMq.removeEventListener('change', sync);
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      mobile.dispose(); mats.dispose(); skyMat.dispose(); starMat.dispose(); sky.geometry.dispose(); starGeo.dispose(); stars.dispose();
      renderer.dispose(); canvas.remove(); el.classList.remove('sw-mobile--gl');
    },
    /** For the page's check API and HUD (not part of the embed contract). */
    internals: {
      THREE, scene, camera, renderer, mobile, canvas, errors, life,
      get props() { return { ...P }; }, get t() { return t; }, get frames() { return frames; }, get running() { return !!rafId; },
      get onScreen() { return onScreen; }, get lost() { return lost; }, get shaderFailed() { return shaderFailed; },
      get render() { return { ...lastRender }; }, get region() { return region; }, get reduced() { return reducedMq.matches; }, autoplay,
      pose: (time, gust = null, withIntro = true) => mobile.pose(time, P, gust, P.pieces, withIntro ? introAt() : null),
      get intro() { return { on: intro, liftM: Math.round(introLiftM * 1000) / 1000 }; },
      restore: () => draw(t),
    },
  };
  return api;
}
