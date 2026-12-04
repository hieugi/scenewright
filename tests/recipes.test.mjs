// Structure checks for the recipe layer: plugin/scenewright/skills/<skill>/references/recipes/.
// A recipe is one short file for one object or effect, read only when that object is requested; the README in each
// recipes folder is the index. These tests keep the index and the files in step and the files short enough to be
// read whole.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const skillsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugin', 'scenewright', 'skills');
const MAX_LINES = 80;
const SECTIONS = ['When to use', 'Principle and why', 'Minimal code', 'Knobs', 'Cost', 'Pitfalls', 'How to verify'];
const COSTS = new Set(['low', 'medium', 'high']);
// Vietnamese-only letters: everything published under plugin/ is English.
const VIETNAMESE = /[ăâđêôơưĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/;

const recipeDirs = readdirSync(skillsDir)
  .map((s) => ({ skill: s, dir: join(skillsDir, s, 'references', 'recipes') }))
  .filter(({ dir }) => existsSync(dir));

function indexRows(readme) {
  // Table rows of the form | [name](name.md) | keywords | what | cost |
  return readme.split('\n')
    .map((l) => l.match(/^\|\s*\[([^\]]+)\]\(([^)]+\.md)\)\s*\|([^|]*)\|([^|]*)\|([^|]*)\|\s*$/))
    .filter(Boolean)
    .map((m) => ({ name: m[1].trim(), file: m[2].trim(), keywords: m[3].trim(), what: m[4].trim(), cost: m[5].trim() }));
}

test('recipe folders exist for the skills that own recipes', () => {
  const names = recipeDirs.map((d) => d.skill);
  for (const s of ['scenewright-procedural', 'scenewright-materials', 'scenewright-animation']) assert.ok(names.includes(s), `missing recipes/ in ${s}`);
});

for (const { skill, dir } of recipeDirs) {
  const readmePath = join(dir, 'README.md');
  const files = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();

  test(`${skill}: README index matches the recipe files`, () => {
    assert.ok(existsSync(readmePath), `${skill}: recipes/README.md missing`);
    const rows = indexRows(readFileSync(readmePath, 'utf8'));
    const listed = rows.map((r) => r.file).sort();
    assert.deepEqual(listed, files, `${skill}: index and files differ`);
    for (const r of rows) {
      assert.ok(r.keywords.length > 0 && r.what.length > 0, `${skill}/${r.file}: empty keywords or description`);
      assert.ok(COSTS.has(r.cost), `${skill}/${r.file}: cost must be low|medium|high, got "${r.cost}"`);
      assert.equal(r.name, r.file.replace(/\.md$/, ''), `${skill}/${r.file}: link text must be the file name`);
    }
  });

  for (const f of files) {
    test(`${skill}/${f}: short, complete, English`, () => {
      const text = readFileSync(join(dir, f), 'utf8');
      const lines = text.trimEnd().split('\n');
      assert.ok(lines.length <= MAX_LINES, `${f}: ${lines.length} lines (max ${MAX_LINES})`);
      assert.match(lines[0], /^# \S/, `${f}: first line must be a "# Title"`);
      assert.ok(lines.some((l) => l.startsWith('Read this when: ')), `${f}: needs a "Read this when: " line`);
      const headings = lines.filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim());
      for (const s of SECTIONS) assert.ok(headings.some((h) => h.startsWith(s)), `${f}: missing section "${s}"`);
      assert.ok(!VIETNAMESE.test(text), `${f}: contains Vietnamese text`);
    });
  }
}
