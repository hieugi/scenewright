// The Pages site must not hold a broken reference: a file a demo names but the site lacks is a 404 for every visitor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, checkDemo, checkSite, refsInHtml, refsInJs } from '../scripts/build-site.mjs';

test('every demo on the site finds each local file it names', () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'site-'));
  try {
    const demos = build(out);
    assert.ok(demos.length > 0);
    const report = checkSite(out);
    const problems = Object.entries(report).flatMap(([id, r]) => r.problems.map((p) => `${id}/${p}`));
    assert.deepEqual(problems, []);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

// A fake demo folder: files given as { 'rel/path': 'content' }
function fake(files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'demo-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const MAP = '<script type="importmap">{ "imports": { "three": "https://cdn.example/three.js", "three/addons/": "https://cdn.example/jsm/" } }</script>';

test('a working demo has no problem', () => {
  const dir = fake({
    'index.html': `${MAP}<!-- an old <script src="gone.js"> in a comment --><script type="text/plain">import x from './not-run.js'</script>
<link rel="stylesheet" href="./js/style.css?v=2"><script type="module" src="./js/main.js"></script>`,
    'js/main.js': "import * as THREE from 'three';\nimport { a } from './a.js';\nimport { O } from 'three/addons/x.js';\n// import gone from './gone.js'\nfetch('assets/data.json');\nnew URL('../assets/n.bin', import.meta.url);\nload('assets/m.glb');",
    'js/a.js': 'export const a = 1;',
    'js/style.css': 'body { background: url("../assets/bg.png") }',
    'assets/data.json': '{}', 'assets/n.bin': '', 'assets/m.glb': '', 'assets/bg.png': '',
  });
  try { assert.deepEqual(checkDemo(dir).problems, []); } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('each kind of broken reference is reported', () => {
  const dir = fake({
    'index.html': `${MAP}<script type="module" src="/js/main.js"></script><a href="README.md">notes</a><img src="shot.png">`,
    'js/main.js': "import { t } from '../../../plugin/templates/t.js';\nimport lil from 'lil-gui';\nimport { b } from './missing.js';",
  });
  try {
    const { problems } = checkDemo(dir);
    const has = (re) => assert.ok(problems.some((p) => re.test(p)), `expected ${re} in\n${problems.join('\n')}`);
    has(/"\/js\/main\.js" starts at the site root/);
    has(/"README\.md" is not on the site/);
    has(/"shot\.png" is not on the site/);
    has(/plugin\/templates\/t\.js" points outside the demo folder/);
    has(/"lil-gui" is a bare import/);
    has(/"\.\/missing\.js" is not on the site/);
    assert.equal(problems.length, 6);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a git-ignored file is local-only, not an error; names built at run time are counted', () => {
  const dir = fake({
    'index.html': '<script type="module" src="./js/main.js"></script>',
    'js/main.js': "load('assets/fox/fox.glb');\nconst m = await import(`./${name}.js`);",
  });
  try {
    const r = checkDemo(dir, (rel) => rel.startsWith('assets/fox/'));
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.localOnly, ['assets/fox/fox.glb']);
    assert.deepEqual(r.dynamic, ['js/main.js']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('reference finders read multi-line imports and skip comments', () => {
  assert.deepEqual(refsInJs("import {\n  a,\n  b,\n} from './x.js';\n/* import y from './y.js' */").map((r) => r.ref), ['./x.js']);
  const { refs, imports } = refsInHtml(`${MAP}<script type="module">import { c } from './js/c.js';</script>`);
  assert.ok('three' in imports);
  assert.ok(refs.some((r) => r.ref === './js/c.js'));
});
