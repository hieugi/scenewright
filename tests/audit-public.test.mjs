// Tests for scripts/audit-public.mjs. Strings the audit must catch are assembled from fragments, so this file does
// not itself fail the audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPath, auditText, auditRepo, bannedNameRule, BASE_CONTENT_RULES, machineRules } from '../scripts/audit-public.mjs';

const j = (...p) => p.join('');
const rules = (findings) => findings.map((f) => f.rule);

test('paths that must stay local are flagged', () => {
  assert.deepEqual(auditPath('CLAUDE.md'), ['local-instructions']);
  assert.deepEqual(auditPath('demos/09-x/CLAUDE.md'), ['local-instructions']);
  assert.deepEqual(auditPath(j('docs/ai', '-context/plan.md')), ['internal-docs']);
  assert.deepEqual(auditPath('project-init.yml'), ['project-init']);
  assert.deepEqual(auditPath('.env'), ['env-file']);
  assert.deepEqual(auditPath('app/.env.prod'), ['env-file']);
  assert.deepEqual(auditPath('.env.dev'), ['env-file']);
  assert.deepEqual(auditPath('scripts/private/public-rules.json'), ['private-dir']);
  assert.deepEqual(auditPath('director-workspace/round1/a.png'), ['test-workspace']);
  assert.deepEqual(auditPath('demos/local/07b/index.html'), ['local-demo']);
  assert.deepEqual(auditPath('plugin/scenewright/skills/scenewright-models/evals/kettle/files/ref.jpg'), ['eval-input-file']);
});

test('paths that may be published pass', () => {
  for (const p of ['README.md', '.env.example', 'docs/README.md', 'demos/09-paper/index.html',
    'plugin/scenewright/skills/scenewright-models/evals/kettle/fetch-files.sh', 'plugin/scenewright/skills/scenewright-procedural/evals/x/files/index.html',
    'plugin/scenewright/skills/scenewright-procedural/references/recipes/crt-screen.md']) {
    assert.deepEqual(auditPath(p), [], p);
  }
});

test('content rules catch personal and machine details', () => {
  assert.deepEqual(rules(auditText(j('see /ho', 'me/alice/projects/x'))), ['home-path']);
  assert.deepEqual(rules(auditText(j('open http://192', '.168.1.20:7000'))), ['lan-ip']);
  assert.deepEqual(rules(auditText(j('mail me: alice', '@', 'mail.com'))), ['email']);
  assert.deepEqual(rules(auditText(j('-----BEGIN RSA PRIV', 'ATE KEY-----'))), ['private-key']);
  assert.deepEqual(rules(auditText(j('const api', 'Key = "', 'abcdefghijklmnopqrstuvwxyz12"'))), ['secret-assignment']);
  const withNames = [...BASE_CONTENT_RULES, ...bannedNameRule(['Zorblax Labs'])];
  assert.deepEqual(rules(auditText('learned from zorblax labs', withNames)), ['banned-name']);
  assert.deepEqual(bannedNameRule([]), []);
  assert.equal(auditText('a\nb\n' + j('x /Us', 'ers/bob/y')).at(0).line, 3);
});

test('content rules leave ordinary text alone', () => {
  const ok = [
    'Co-Authored-By: Claude <noreply@anthropic.com>',
    'write to user@example.com',
    'bind to 127.0.0.1 or 0.0.0.0 with a timeout',
    'version 10.2 of the spec, three.js r170',
    'const tokenCount = 12;',
    'the file lives in ~/projects or $HOME/.cache',
  ];
  for (const s of ok) assert.deepEqual(auditText(s), [], s);
});

test('machine details are checked locally and skipped on CI', () => {
  assert.deepEqual(machineRules({ CI: 'true' }), []);
  const local = machineRules({});
  assert.ok(local.length === 1 && local[0].id === 'this-machine');
});

test('what the repository would publish passes the audit', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const found = auditRepo({ cwd: root });
  assert.deepEqual(found.map((f) => `${f.path}:${f.line} ${f.rule}`), []);
});
