// Tests for scenewright-director scripts/lib/three-lint-core.mjs (static Three.js API lint): every rule has a case it
// catches and a clean case, severity follows the pinned release, and the demos lint clean (no error, no warning).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintPage, pinnedRelease, stripComments, RULES } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/three-lint-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lint = (code, opts = { release: 170 }) => lintPage([{ name: 'a.js', code }], opts).findings.map((f) => `${f.rule}:${f.severity}`);

// [rule, code it must catch, a clean version]
const CASES = [
  ['three-script-build', '<script src="https://cdn.example/three.min.js"></script>', '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"}}</script>'],
  ['examples-jsm-path', 'import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";', 'import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";'],
  ['output-encoding', 'renderer.outputEncoding = THREE.sRGBEncoding;', 'renderer.outputColorSpace = THREE.SRGBColorSpace;'],
  ['legacy-lights', 'renderer.physicallyCorrectLights = true;', 'const bulb = new THREE.PointLight(0xffffff, 100);'],
  ['shader-extension-flags', 'new THREE.ShaderMaterial({ extensions: { derivatives: true }, fragmentShader });', 'new THREE.ShaderMaterial({ fragmentShader });'],
  ['smaa-size-args', 'const p = new SMAAPass(innerWidth, innerHeight);', 'const p = new SMAAPass();'],
  ['rgbe-loader', 'new RGBELoader().load(url);', 'new HDRLoader().load(url);'],
  ['pcf-soft-shadows', 'renderer.shadowMap.type = THREE.PCFSoftShadowMap;', 'renderer.shadowMap.type = THREE.PCFShadowMap;'],
  ['clock', 'const clock = new THREE.Clock();', 'const timer = new THREE.Timer();'],
  ['gamma-correction-pass', 'composer.addPass(new ShaderPass(GammaCorrectionShader));', 'composer.addPass(new OutputPass());'],
  ['bloom-half-res', 'new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 1.5, 0.4, 0.85);', 'new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 1.5, 0.4, 0.85);'],
  ['nodes-import', 'import { texture } from "three/nodes";', 'import { texture } from "three/tsl";'],
  ['glsl-under-webgpu', 'const r = new THREE.WebGPURenderer(); const m = new THREE.ShaderMaterial({ fragmentShader });', 'const r = new THREE.WebGLRenderer(); const m = new THREE.ShaderMaterial({ fragmentShader });'],
  ['composer-under-webgpu', 'const r = new WebGPURenderer(); const c = new EffectComposer(r);', 'const r = new WebGLRenderer(); const c = new EffectComposer(r);'],
  ['fxaa-before-output', 'composer.addPass(fxaaPass);\ncomposer.addPass(outputPass);', 'composer.addPass(outputPass);\ncomposer.addPass(fxaaPass);'],
  ['smaa-after-output', 'composer.addPass(outputPass);\ncomposer.addPass(smaaPass);', 'composer.addPass(smaaPass);\ncomposer.addPass(outputPass);'],
  ['info-after-post', 'composer.render();\nhud(renderer.info.render.calls);', 'renderer.info.autoReset = false;\nrenderer.info.reset();\nrenderer.render(scene, camera);\nhud(renderer.info.render.calls);\ncomposer.render();'],
  ['info-never-reset', 'renderer.info.autoReset = false;', 'renderer.info.autoReset = false;\nrenderer.info.reset();'],
];

test('every rule catches its case and passes the clean version (at the newest release)', () => {
  const ids = new Set();
  for (const [rule, bad, good] of CASES) {
    ids.add(rule);
    assert.ok(lint(bad, { release: 186 }).some((r) => r.startsWith(rule + ':')), `${rule} misses: ${bad}`);
    assert.deepEqual(lint(good, { release: 186 }).filter((r) => r.startsWith(rule + ':')), [], `${rule} flags clean code: ${good}`);
  }
  for (const r of RULES) assert.ok(ids.has(r.id), `no test case for ${r.id}`);
});

test('severity follows the pinned release: removed = error, deprecated = warning, later change = note', () => {
  assert.deepEqual(lint('renderer.outputEncoding = x;', { release: 150 }), ['output-encoding:note']);
  assert.deepEqual(lint('renderer.outputEncoding = x;', { release: 170 }), ['output-encoding:error']);
  assert.deepEqual(lint('const c = new THREE.Clock();', { release: 170 }), ['clock:note']);
  assert.deepEqual(lint('const c = new THREE.Clock();', { release: 183 }), ['clock:warning']);
  const up = lintPage([{ name: 'a.js', code: 'new SMAAPass(w, h);' }], { release: 170, target: 186 }).findings[0];
  assert.equal(up.severity, 'error'); assert.match(up.msg, /breaks on the upgrade to r186/);
});

test('the pinned release is read from an import map, a CDN URL or package.json', () => {
  assert.equal(pinnedRelease('"three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js"'), 170);
  assert.equal(pinnedRelease('{ "dependencies": { "three": "^0.180.1" } }'), 180);
  assert.equal(pinnedRelease('nothing here'), null);
  const r = lintPage([{ name: 'index.html', code: '<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.165.0/build/three.module.js"}}</script>' }, { name: 'm.js', code: 'renderer.physicallyCorrectLights = true;' }]);
  assert.equal(r.pinned, 165); assert.equal(r.findings[0].severity, 'error');
  assert.equal(lintPage([{ name: 'x.js', code: 'a string about three things' }]).assumed, null, 'not a three page');
});

test('comments are ignored, strings that hold slash-star or a URL are kept', () => {
  assert.deepEqual(lint('// renderer.outputEncoding = x;\n/* new THREE.Clock() */'), []);
  const s = stripComments("const g = 'assets/*.glb'; info.reset(); const u = 'https://x/y'; // gone");
  assert.match(s, /info\.reset\(\)/); assert.match(s, /https:\/\/x\/y/); assert.doesNotMatch(s, /gone/);
  assert.deepEqual(lintPage([{ name: 'a.js', code: '// three-lint-disable-file\nrenderer.outputEncoding = x;' }]).findings, []);
});

test('the demos and the skills lint clean: no error and no warning at their pinned releases', () => {
  const S = path.join(ROOT, 'plugin/scenewright/skills/scenewright-director/scripts/three-lint.mjs');
  for (const dir of ['demos', 'plugin/scenewright/skills']) {
    const out = JSON.parse(execFileSync(process.execPath, [S, path.join(ROOT, dir), '--json'], { encoding: 'utf8' }));
    assert.equal(out.errors + out.warnings, 0, `${dir}: ${JSON.stringify(out.findings.slice(0, 3))}`);
  }
});
