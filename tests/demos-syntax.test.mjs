// Every script of every demo must parse: pages are not run in CI, and a text replacement once broke one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const demos = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demos');
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('demo scripts parse as ES modules', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'demos-syntax-'));
  const bad = [];
  let count = 0;
  const check = (label, code, ext) => {
    const f = path.join(tmp, `s${count++}.${ext}`);
    writeFileSync(f, code);
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad.push(`${label}: ${String(e.stderr).split('\n').find((l) => /Error/.test(l))}`); }
  };
  try {
    for (const f of walk(demos)) {
      if (/[\\/](local|node_modules)[\\/]/.test(f)) continue;
      const rel = path.relative(demos, f);
      if (/\.m?js$/.test(f)) check(rel, readFileSync(f), 'mjs');
      else if (/\.html$/.test(f)) {
        for (const [, attrs, code] of readFileSync(f, 'utf8').matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
          if (!/src=/.test(attrs) && !/type=["'](?!module|text\/javascript)/.test(attrs) && code.trim()) check(rel, code, /module/.test(attrs) ? 'mjs' : 'cjs');
        }
      }
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  assert.deepEqual(bad, []);
});
