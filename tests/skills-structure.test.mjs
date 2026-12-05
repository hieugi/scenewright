// Structure rules for the skills, so the suite keeps its shape as it grows (see README "How the skills are organised").
// - name: lowercase words joined by hyphens, at most 64 characters, equal to the folder name;
// - description: what the skill does and when to use it, at most 700 characters (triggers, not a list of techniques:
//   adding a technique must never require editing the description);
// - SKILL.md body under 500 lines; every reference file at most 2,500 words, with a Contents list when over 100 lines;
// - every reference file is listed in its SKILL.md (no orphans), and every sibling sentence names every skill.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'scenewright', 'skills');
const skills = readdirSync(skillsDir).filter((s) => existsSync(join(skillsDir, s, 'SKILL.md')));
const read = (...p) => readFileSync(join(skillsDir, ...p), 'utf8');
const frontmatter = (text) => Object.fromEntries(
  text.split('\n---')[0].split('\n').filter((l) => /^[a-z_]+: /.test(l)).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]),
);
const words = (t) => t.split(/\s+/).filter(Boolean).length;

test('the suite has its skills', () => {
  assert.ok(skills.length >= 8, `found ${skills.length}`);
});

for (const skill of skills) {
  const text = read(skill, 'SKILL.md');
  const fm = frontmatter(text);

  test(`${skill}: name and description`, () => {
    assert.equal(fm.name, skill, 'name must equal the folder name');
    assert.match(fm.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(fm.name.length <= 64);
    assert.ok(fm.description && fm.description.length <= 700,
      `description is ${fm.description?.length} chars (max 700): describe triggers, not techniques`);
  });

  test(`${skill}: SKILL.md stays under 500 lines`, () => {
    assert.ok(text.split('\n').length < 500);
  });

  test(`${skill}: sibling sentence names every skill`, () => {
    const line = text.split('\n').find((l) => l.startsWith('Sibling skills are named')) || '';
    for (const other of skills) {
      const short = other.replace(/^scenewright-/, '');
      assert.ok(line.includes(`-${short}`), `sibling sentence misses ${other}`);
    }
  });

  const refDir = join(skillsDir, skill, 'references');
  const refs = existsSync(refDir) ? readdirSync(refDir).filter((f) => f.endsWith('.md')) : [];
  for (const ref of refs) {
    test(`${skill}: references/${ref} size and contents`, () => {
      const body = read(skill, 'references', ref);
      assert.ok(words(body) <= 2500, `${words(body)} words (max 2,500): split it by section, keep the numbers`);
      if (body.split('\n').length > 100) {
        assert.ok(body.split('\n').slice(0, 20).some((l) => /^Contents\b/.test(l)), 'over 100 lines needs a Contents list');
      }
    });
    test(`${skill}: references/${ref} is listed in SKILL.md`, () => {
      assert.ok(text.includes(`references/${ref}`), `SKILL.md has no row for references/${ref}`);
    });
  }
}
