// Tests for scenewright-director scripts/lib/glsl-lint-core.mjs (static GLSL lint) and a gate: the GLSL the skills ship
// (templates, references, recipes) has no lint error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lintGlsl, lintFile, extractGlsl, templateLiterals, stripComments } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/glsl-lint-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rules = (src) => lintGlsl(src).map((f) => `${f.rule}:${f.severity}`);

test('reversed smoothstep edges are errors, increasing and non-literal edges are not', () => {
  assert.deepEqual(rules('float a = smoothstep(1.0, 0.5, x);'), ['reversed-range:error']);
  assert.deepEqual(rules('float a = smoothstep(.3, .3, x);'), ['reversed-range:error']); // equal edges: undefined too
  assert.deepEqual(rules('float a = smoothstep(-0.2, -0.7, x);'), ['reversed-range:error']);
  assert.deepEqual(rules('float a = smoothstep(2e1, 1e1, x);'), ['reversed-range:error']);
  assert.deepEqual(rules('float a = smoothstep(0.5, 1.0, x) + smoothstep(-0.7, -0.2, y);'), []);
  assert.deepEqual(rules('float a = smoothstep(uHi, uLo, x) + 1.0 - smoothstep(0.5, 1.0, x);'), []);
});

test('clamp with literal bounds out of order is an error, even when x has calls and commas', () => {
  assert.deepEqual(rules('float a = clamp(dot(n, l), 1.0, 0.0);'), ['reversed-range:error']);
  assert.deepEqual(rules('float a = clamp(max(a, b), 0.0, 1.0);'), []);
  assert.deepEqual(rules('vec3 c = clamp(col, vec3(0.0), vec3(1.0));'), []);
});

test('pow of a negative literal is an error; sine hash is a warning, once per line', () => {
  assert.deepEqual(rules('float a = pow(-2.0, 2.0);'), ['pow-negative:error']);
  assert.deepEqual(rules('float a = pow(x, -2.0);'), []);
  assert.deepEqual(rules('float h = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);'), ['sine-hash:warning']);
});

test('comments are ignored and line/column numbers survive them', () => {
  assert.deepEqual(rules('// smoothstep(1.0, 0.0, x)\n/* pow(-1.0, 2.0) */ float a = 1.0;'), []);
  const [f] = lintGlsl('/* a\n b */\nfloat a =\n  smoothstep(1.0, 0.0, x);', 10);
  assert.equal(f.line, 14);
  assert.equal(f.col, 3);
  assert.equal(stripComments('a // b\nc').split('\n')[1], 'c');
});

test('GLSL is found in template literals that look like GLSL, not in plain JavaScript', () => {
  const js = [
    "const smoothstep = (a, b, x) => 0; smoothstep(1, 0, 0.5); // JS helper, not linted",
    'const label = `smoothstep(1.0, 0.0, x)`; // no GLSL hint: not linted',
    'const frag = /* glsl */ `',
    '  uniform float uT;',
    '  void main() { float k = smoothstep(${hi}, 0.0, uT) + smoothstep(1.0, 0.0, uT); }`;',
  ].join('\n');
  const found = lintFile(js, 'scene.js');
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.equal(found[0].line, 5);
  assert.equal(templateLiterals('a = `x\\`y`; b = `z`').length, 2);
});

test('Markdown: glsl fences and GLSL inside js fences are linted; other fences and prose are not', () => {
  const md = [
    'Prose: smoothstep(1.0, 0.0, x) is wrong.', // line 1
    '```glsl',
    'float a = smoothstep(1.0, 0.0, x);',       // line 3
    '```',
    '```js',
    'const s = `uniform float u; float b = smoothstep(2.0, 1.0, u);`;', // line 6
    '```',
    '```python',
    'smoothstep(1.0, 0.0, x)',
    '```',
  ].join('\n');
  assert.deepEqual(lintFile(md, 'r.md').map((f) => f.line), [3, 6]);
  assert.equal(extractGlsl('void main(){}', 'a.frag').length, 1);
});

test('HTML x-shader script blocks are linted', () => {
  const html = '<html>\n<script type="x-shader/x-fragment">\nvoid main(){ float a = smoothstep(1.0, 0.0, 0.5); }\n</script>';
  assert.deepEqual(lintFile(html, 'p.html').map((f) => f.line), [3]);
});

test('the GLSL shipped in the skills has no lint error', () => {
  const tool = path.join(ROOT, 'plugin/scenewright/skills/scenewright-director/scripts/glsl-lint.mjs');
  let out;
  try {
    out = execFileSync(process.execPath, [tool, path.join(ROOT, 'plugin/scenewright/skills'), '--errors-only', '--json'], { encoding: 'utf8' });
  } catch (e) {
    out = e.stdout;
  }
  const r = JSON.parse(out);
  assert.equal(r.errors, 0, r.findings.map((f) => `${path.relative(ROOT, f.file)}:${f.line} ${f.msg}`).join('\n'));
});
