// Tests for scenewright-procedural templates/gl-transition.js (the pure part: parse, parameter values, wrapper).
// The fixture shader is the suite's own, written in the gl-transitions file format (header comments, `// @param`,
// `uniform T name; // = default`); no transition from the collection is copied here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTransition, paramValues, wrapTransition, wrapTransitionThree, gltUrl, GLT_VERSION, easeInOut } from '../plugin/scenewright/skills/scenewright-procedural/templates/gl-transition.js';

const FIXTURE = `// IrisTest — GLSL ES 3.00, test fixture
// Author: scenewright
// License: MIT
// Description: A circle grows from a centre point
// Tags: test

// @param Centre of the circle
uniform vec2 center; // = vec2(0.5, 0.4)
// @param Soft edge width
uniform float smoothness; // = 0.25
uniform bool opening; // = true
uniform vec3 tint /* = vec3(0.5) */;
uniform float edge; // = 0.4 ; // a note after the default
uniform float strength;
uniform sampler2D noiseTex;

vec4 transition(vec2 uv) {
  float d = distance(uv * vec2(ratio, 1.0), center * vec2(ratio, 1.0));
  float m = smoothstep(progress * 1.5 - smoothness, progress * 1.5, d);
  return mix(getToColor(uv), getFromColor(uv), opening ? m : 1.0 - m);
}
`;

test('parseTransition reads the header, the parameters with their types and defaults, textures and missing defaults', () => {
  const p = parseTransition(FIXTURE);
  assert.equal(p.name, 'IrisTest');
  assert.equal(p.author, 'scenewright');
  assert.equal(p.license, 'MIT');
  assert.equal(p.description, 'A circle grows from a centre point');
  assert.deepEqual(p.params.map((x) => [x.name, x.type, x.def]), [
    ['center', 'vec2', [0.5, 0.4]], ['smoothness', 'float', 0.25], ['opening', 'bool', true], ['tint', 'vec3', [0.5, 0.5, 0.5]], ['edge', 'float', 0.4], ['strength', 'float', undefined],
  ]);
  assert.equal(p.params[0].doc, 'Centre of the circle');
  assert.equal(p.params[2].doc, null, 'a @param line belongs only to the uniform right after it');
  assert.deepEqual(p.textures, ['noiseTex']);
  assert.deepEqual(p.missing, ['strength']);
});

test('paramValues sets every parameter, and refuses an unset one, an unknown name and a wrong size', () => {
  const p = parseTransition(FIXTURE);
  assert.throws(() => paramValues(p), /strength.*no default/);
  const v = paramValues(p, { strength: 2, smoothness: 0.1 });
  assert.deepEqual(v, { center: [0.5, 0.4], smoothness: 0.1, opening: true, tint: [0.5, 0.5, 0.5], edge: 0.4, strength: 2 });
  assert.throws(() => paramValues(p, { strength: 1, smoothnes: 0.2 }), /unknown parameter "smoothnes"/);
  assert.throws(() => paramValues(p, { strength: 1, center: [0.5] }), /center.*2 numbers/);
  v.center[0] = 9; assert.deepEqual(paramValues(p, { strength: 1 }).center, [0.5, 0.4], 'defaults are copied, not shared');
});

test('a bad default is an error, not a silent 0', () => {
  assert.throws(() => parseTransition('uniform float k; // = fast'), /bad float default/);
  assert.throws(() => parseTransition('uniform vec2 k; // = vec2(1.0, 2.0, 3.0)'), /vec2 default needs 2/);
  assert.throws(() => parseTransition('uniform mat3 k; // = mat3(1.0)'), /unsupported uniform type mat3/);
});

test('wrapTransition provides the host side of the contract once, with the source inside', () => {
  const w = wrapTransition(FIXTURE);
  for (const s of ['uniform sampler2D from, to;', 'uniform float progress, ratio;', 'vec4 getFromColor(vec2 uv) { return texture(from, uv); }',
    'vec4 getToColor(vec2 uv) { return texture(to, uv); }', 'void main() { fragColor = transition(vUv); }']) assert.ok(w.includes(s), s);
  assert.ok(w.startsWith('#version 300 es\n'), 'the raw wrapper is a complete GLSL ES 3.00 shader');
  assert.ok(w.indexOf('getToColor(vec2 uv)') < w.indexOf('vec4 transition('), 'the helpers come before the transition');
});

test('wrapTransitionThree leaves #version and the output to Three.js and applies its tone mapping and colour space', () => {
  const w = wrapTransitionThree(FIXTURE);
  assert.ok(!w.includes('#version') && !/\bout vec4\b/.test(w), 'Three.js adds #version 300 es and gl_FragColor');
  const main = w.slice(w.indexOf('void main()'));
  assert.ok(main.indexOf('gl_FragColor = transition(vUv);') < main.indexOf('#include <tonemapping_fragment>'));
  assert.ok(main.indexOf('#include <tonemapping_fragment>') < main.indexOf('#include <colorspace_fragment>'), 'tone map, then encode');
  assert.ok(w.indexOf('vec4 getFromColor') < w.indexOf('vec4 transition('));
});

test('gltUrl pins the package version and keeps the case of the name', () => {
  assert.equal(gltUrl('DirectionalWipe'), `https://cdn.jsdelivr.net/npm/gl-transitions@${GLT_VERSION}/glsl3/DirectionalWipe.glsl`);
  assert.match(GLT_VERSION, /^\d+\.\d+\.\d+$/);
});

test('easeInOut is clamped and symmetric', () => {
  assert.equal(easeInOut(-1), 0); assert.equal(easeInOut(2), 1); assert.equal(easeInOut(0.5), 0.5);
  assert.ok(Math.abs(easeInOut(0.2) + easeInOut(0.8) - 1) < 1e-12);
});
