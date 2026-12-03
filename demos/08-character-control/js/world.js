// world.js — a small courtyard drawn in code: paved circle, grass, low stone wall, stylized trees, training dummy.
// Lights in physical units through scenewright-lighting helpers (sun lux, sky lux, EV100 exposure, pre-exposed intensities).
import { sunDirection, sunLight, skyLux, ev100FromLux, preExpose, kelvinToRGB } from './light-units.js';
import { fitShadow } from './lighting-rig.js';

export function buildWorld(THREE, scene, renderer, { quality = 'med' } = {}) {
  const T = THREE;
  let seed = 20261123; const R = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };   // seeded: same textures every load
  // ---------------------------------------------------------------- light (late morning, clear sky)
  const elev = 38, azim = 35;
  const sun = sunLight(elev), sky = skyLux(elev);
  const horiz = sun.lux * Math.sin(elev * Math.PI / 180) + sky;
  const ev = ev100FromLux(horiz) - 0.6;                 // expose a touch brighter than the incident reading: the scene is mostly mid-tones
  const sunL = new T.DirectionalLight(new T.Color(...kelvinToRGB(sun.kelvin)), preExpose(sun.lux, ev));
  const d = sunDirection(elev, azim);
  sunL.position.set(d[0] * 20, d[1] * 20, d[2] * 20);
  sunL.castShadow = true;
  sunL.shadow.mapSize.set(quality === 'low' ? 1024 : 2048, quality === 'low' ? 1024 : 2048);
  sunL.shadow.bias = -0.0004; sunL.shadow.normalBias = 0.02;
  scene.add(sunL, sunL.target);
  const hemi = new T.HemisphereLight(new T.Color(0.62, 0.74, 0.95), new T.Color(0.42, 0.38, 0.3), preExpose(sky / Math.PI, ev) * 1.15);
  scene.add(hemi);
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;

  // ---------------------------------------------------------------- sky dome + fog
  const skyGeo = new T.SphereGeometry(120, 24, 12);
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: { top: { value: new T.Color(0.32, 0.52, 0.86) }, hor: { value: new T.Color(0.8, 0.86, 0.92) }, sunDir: { value: new T.Vector3(...d) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 top, hor, sunDir; varying vec3 vP;
      void main(){ float h = max(vP.y, 0.); vec3 c = mix(hor, top, pow(h, 0.55));
        float s = max(dot(normalize(vP), sunDir), 0.); c += vec3(1.,0.92,0.75) * (pow(s, 900.) * 6. + pow(s, 12.) * 0.12);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyMesh = new T.Mesh(skyGeo, skyMat); skyMesh.frustumCulled = false; scene.add(skyMesh);
  scene.fog = new T.Fog(new T.Color(0.78, 0.84, 0.9), 26, 90);

  // ---------------------------------------------------------------- ground: grass + paved circle
  const grassTex = canvasTex(T, 256, (g, s) => {
    for (let i = 0; i < 9000; i++) {
      const x = R() * s, y = R() * s, k = 0.75 + R() * 0.5;
      g.fillStyle = `rgb(${70 * k | 0},${112 * k | 0},${48 * k | 0})`; g.fillRect(x, y, 1.6, 3.2);
    }
  }, [0.27, 0.42, 0.19], 24);
  const ground = new T.Mesh(new T.CircleGeometry(60, 48), new T.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const paveTex = canvasTex(T, 512, (g, s) => {
    // irregular flagstones: jittered grid cells with dark joints
    const n = 6, cs = s / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = 0.82 + R() * 0.22, off = (j % 2) * cs * 0.5;
      g.fillStyle = `rgb(${168 * k | 0},${160 * k | 0},${146 * k | 0})`;
      g.fillRect(i * cs + off + 3, j * cs + 3, cs - 6, cs - 6);
      for (let q = 0; q < 90; q++) { g.fillStyle = `rgba(60,55,45,${R() * 0.08})`; g.fillRect(i * cs + off + R() * cs, j * cs + R() * cs, 3, 3); }
    }
  }, [0.27, 0.25, 0.22], 3.2);
  const plaza = new T.Mesh(new T.CircleGeometry(6, 64), new T.MeshStandardMaterial({ map: paveTex, roughness: 0.88 }));
  plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.004; plaza.receiveShadow = true; scene.add(plaza);

  // ---------------------------------------------------------------- low wall ring with gaps, trees, crates
  const stoneMat = new T.MeshStandardMaterial({ color: 0x8d877c, roughness: 0.9 });
  const colliders = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    if (i % 7 === 0) continue;                                     // gaps
    const blk = new T.Mesh(new T.BoxGeometry(1.55, 0.45 + (i % 3) * 0.05, 0.5), stoneMat);
    blk.position.set(Math.sin(a) * 9.5, 0.23, Math.cos(a) * 9.5); blk.rotation.y = a;
    blk.castShadow = blk.receiveShadow = true; scene.add(blk);
    colliders.push({ x: blk.position.x, z: blk.position.z, r: 0.75, h: 0.5 });
  }
  const trunkMat = new T.MeshStandardMaterial({ color: 0x5a4433, roughness: 0.9 });
  const leafMat = new T.MeshStandardMaterial({ color: 0x3f6b35, roughness: 0.85 });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.3, r = 13 + (i % 4) * 2.2;
    const tr = new T.Group(); tr.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
    const h = 2.4 + (i % 3) * 0.6;
    const trunk = new T.Mesh(new T.CylinderGeometry(0.12, 0.18, h, 8), trunkMat); trunk.position.y = h / 2;
    const crown = new T.Mesh(new T.IcosahedronGeometry(1.2 + (i % 2) * 0.35, 1), leafMat); crown.position.y = h + 0.6; crown.scale.y = 1.15;
    tr.add(trunk, crown); tr.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); scene.add(tr);
  }
  const crateMat = new T.MeshStandardMaterial({ color: 0x9a7448, roughness: 0.85 });
  for (const [x, z, s, ry] of [[-4.2, 3.6, 0.55, 0.3], [-4.8, 3.0, 0.45, 0.8], [5.2, -3.4, 0.6, -0.2]]) {
    const c = new T.Mesh(new T.BoxGeometry(s, s, s), crateMat); c.position.set(x, s / 2, z); c.rotation.y = ry;
    c.castShadow = c.receiveShadow = true; scene.add(c); colliders.push({ x, z, r: s * 0.75, h: s });
  }

  // ---------------------------------------------------------------- training dummy (wobbles on a damped spring when hit)
  const dummy = new T.Group(); dummy.position.set(1.6, 0, 3.2); scene.add(dummy);
  const post = new T.Mesh(new T.CylinderGeometry(0.05, 0.06, 1.0, 10), trunkMat); post.position.y = 0.5;
  const pivot = new T.Group(); pivot.position.y = 0.95;
  const strawMat = new T.MeshStandardMaterial({ color: 0xc9a85a, roughness: 0.95 });
  const body = new T.Mesh(new T.CylinderGeometry(0.17, 0.2, 0.55, 14), strawMat); body.position.y = 0.25;
  const head = new T.Mesh(new T.SphereGeometry(0.13, 14, 10), strawMat); head.position.y = 0.66;
  const arm = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 0.85, 8), trunkMat); arm.rotation.z = Math.PI / 2; arm.position.y = 0.38;
  const rope = new T.Mesh(new T.TorusGeometry(0.19, 0.015, 6, 20), new T.MeshStandardMaterial({ color: 0x6b4f2e })); rope.rotation.x = Math.PI / 2; rope.position.y = 0.1;
  pivot.add(body, head, arm, rope); dummy.add(post, pivot);
  dummy.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  colliders.push({ x: dummy.position.x, z: dummy.position.z, r: 0.3, h: 1.7 });
  const dummyState = { ax: 0, az: 0, vx: 0, vz: 0 };
  function hitDummy(dirX, dirZ, strength) { dummyState.vx += dirZ * strength * 6; dummyState.vz += -dirX * strength * 6; }
  function updateDummy(dt) {
    for (const k of ['x', 'z']) {
      const a = 'a' + k, v = 'v' + k;
      dummyState[v] += (-dummyState[a] * 60 - dummyState[v] * 4.5) * dt;
      dummyState[a] += dummyState[v] * dt;
    }
    pivot.rotation.x = dummyState.ax; pivot.rotation.z = dummyState.az;
  }

  // shadow frustum around the play area (follows the player, refit each frame by main.js)
  const shadowBox = new T.Box3(new T.Vector3(-4, 0, -4), new T.Vector3(4, 2.2, 4));
  fitShadow(T, sunL, shadowBox);
  function followShadow(center) {
    shadowBox.min.set(center.x - 4.5, 0, center.z - 4.5); shadowBox.max.set(center.x + 4.5, 2.2, center.z + 4.5);
    sunL.position.set(center.x + d[0] * 20, d[1] * 20, center.z + d[2] * 20); sunL.target.position.set(center.x, 0, center.z);
    fitShadow(T, sunL, shadowBox);
  }
  return { sun: sunL, hemi, ev, colliders, dummy, hitDummy, updateDummy, followShadow, sunDir: d };
}

function canvasTex(T, size, paint, base, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = `rgb(${base[0] * 255 | 0},${base[1] * 255 | 0},${base[2] * 255 | 0})`; g.fillRect(0, 0, size, size);
  paint(g, size);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat, repeat);
  t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
