// Tests for plugin/scenewright/skills/scenewright-procedural/templates/pixel-font.js — run: node --test "tests/*.test.mjs"
// Checks: every glyph fits the line cell, measure() matches the rasterised width, unknown characters fall back to
// one replacement glyph, wrap() respects the width, icons are rectangular and use only palette keys, HUD scale is a
// whole number that shrinks to fit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../plugin/scenewright/skills/scenewright-procedural/templates/pixel-font.js';

test('every glyph fits the LINE-row cell and has ink', () => {
  for (const [ch, def] of Object.entries(F.GLYPHS)) {
    const g = F.parseGlyph(def);
    const m = def.match(/^(\d):/), off = m ? +m[1] : 0;
    const rows = (m ? def.slice(2) : def).split('/');
    assert.ok(off + rows.length <= F.LINE, `glyph ${JSON.stringify(ch)} has ${off + rows.length} rows`);
    assert.ok(g.w > 0 && g.w <= 8, `glyph ${JSON.stringify(ch)} width ${g.w}`);
    assert.ok(g.bits.some((b) => b), `glyph ${JSON.stringify(ch)} is empty`);
  }
});

test('capitals and digits sit on the cap line (7 rows from the top)', () => {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
    const g = F.glyphOf(ch);
    assert.ok(g.bits[0] && g.bits[F.CAP - 1], `${ch} does not span rows 0..${F.CAP - 1}`);
    assert.equal(g.bits[F.CAP], 0, `${ch} has ink below the baseline`);
  }
});

test('measure matches the rasterised width; spaces and gaps count', () => {
  for (const s of ['A', 'Wave 4', 'Next wave in 5', 'gold: 89', 'x']) {
    const r = F.rasterize(s);
    assert.equal(r.w, F.measure(s));
    assert.equal(r.mask.length, r.w * F.LINE);
  }
  assert.equal(F.measure(''), 0);
  assert.equal(F.measure('AB'), F.glyphOf('A').w + F.GAP + F.glyphOf('B').w);
  assert.equal(F.measure(' '), F.SPACE_W);
});

test('unknown characters use one replacement glyph', () => {
  assert.equal(F.hasGlyph('\u0103'), false);
  assert.deepEqual(F.glyphOf('\u0103'), F.glyphOf('\u4e2d'));
  assert.ok(F.measure('\u0103') > 0);
});

test('wrap keeps every line within the width and loses no characters', () => {
  const s = 'Click a pad to take over the battle, or let the commander play';
  for (const maxW of [30, 60, 120]) {
    const lines = F.wrap(s, maxW);
    for (const l of lines) assert.ok(F.measure(l) <= maxW || !l.includes(' '), `"${l}" is wider than ${maxW}`);
    assert.equal(lines.join('').replace(/ /g, ''), s.replace(/ /g, ''));
  }
  const long = F.wrap('Supercalifragilistic', 20);
  assert.ok(long.length > 1);
  for (const l of long) assert.ok(F.measure(l) <= 20);
});

test('icons are rectangular and use only palette keys or transparent cells', () => {
  for (const [name, rows] of Object.entries(F.ICONS)) {
    const [w, h] = F.iconSize(name);
    assert.equal(h, rows.length);
    for (const r of rows) {
      assert.equal(r.length, w, `${name}: ragged row`);
      for (const c of r) assert.ok(c === '.' || c in F.PALETTE, `${name}: "${c}" is not in the palette`);
    }
  }
});

test('hudScale is a whole number of at least 2 and shrinks to fit the width', () => {
  const wide = F.hudScale({ cssW: 1920, cssH: 1080, dpr: 1, needW: 200 });
  assert.ok(Number.isInteger(wide) && wide >= 2);
  const phone = F.hudScale({ cssW: 390, cssH: 844, dpr: 3, needW: 200 });
  assert.ok(Number.isInteger(phone));
  assert.ok(200 * phone <= 390 * 3 || phone === Math.max(2, Math.ceil(1.3 * 3)));
  const tight = F.hudScale({ cssW: 390, cssH: 844, dpr: 3, needW: 400 });
  assert.ok(tight <= phone);
});
