// Checks every eval case of the plugin against the `claude plugin eval` file format without running it (running costs
// money): the routing suite in plugin/scenewright/evals/ and each skill's skills/<name>/evals/. Also runs the routing
// suite's grader patterns on example tool inputs and example outputs, so a broken regex cannot pass silently.
// Field lists: https://code.claude.com/docs/en/plugin-evals (prompt.md fields, grader frontmatter). Frontmatter is parsed
// with a small YAML subset (scalars, quoted strings, flow lists, one level of nesting, block scalars skipped): keep to it.
// Approach adapted from shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills), tests/check_evals.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLUGIN = path.join(ROOT, 'plugin/scenewright');
const ROUTING = path.join(PLUGIN, 'evals');
const SKILLS = readdirSync(path.join(PLUGIN, 'skills')).filter((d) => d.startsWith('scenewright-'));

const PROMPT_FIELDS = new Set(['schema_version', 'name', 'description', 'tags', 'plugins', 'runs', 'expected_outcome',
  'model', 'max_turns', 'timeout_seconds', 'allowed_tools', 'append_system_prompt', 'env']);
const CASE_FIELDS = new Set([...PROMPT_FIELDS, 'context']);
const GRADER_OPTIONS = {
  regex: ['pattern', 'flags', 'match', 'target'],
  tool_used: ['tool', 'input_match', 'min', 'max'],
  tool_order: ['before', 'after'],
  file_exists: ['path', 'exists'],
  llm: ['criteria', 'focus'],
  baseline: ['baseline_file', 'criteria'],
};
const TARGETS = new Set(['last_message', 'trace', 'files', 'mock_calls']);
const TOOLS = new Set(['Read', 'Glob', 'Grep', 'NotebookRead', 'Skill', 'AskUserQuestion', 'Agent', 'TodoWrite',
  'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'TaskStop', 'Bash', 'Write', 'Edit', 'WebFetch', 'WebSearch']);

function scalar(v) {
  if (v.startsWith("'")) { assert.ok(v.endsWith("'") && v.length >= 2, `bad single-quoted string: ${v}`); return v.slice(1, -1).replace(/''/g, "'"); }
  if (v.startsWith('"')) return JSON.parse(v);
  if (v.startsWith('[')) { assert.ok(v.endsWith(']'), `unterminated list: ${v}`); return v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean).map(scalar); }
  if (/^-?\d+$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}

/** Parse `---` frontmatter (or a whole YAML file when yamlFile). Returns { data, body }. */
function parse(text, where, yamlFile = false) {
  let head = text, body = '';
  if (!yamlFile) {
    const m = text.match(/^---\n([\s\S]*?)\n---(?:\n|$)([\s\S]*)$/);
    assert.ok(m, `${where}: missing --- frontmatter ---`);
    [, head, body] = m;
  }
  const data = {};
  let nested = null, block = false;
  for (const line of head.split('\n')) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const kv = line.match(/^( *)([A-Za-z_][\w-]*):(?: +(.*))?$/);
    if (block && (!kv || kv[1])) continue; // inside a block scalar (| or >)
    block = false;
    assert.ok(kv, `${where}: cannot parse line ${JSON.stringify(line)}`);
    const [, indent, key, val] = kv;
    const target = indent ? data[nested] : data;
    assert.ok(target && typeof target === 'object', `${where}: unexpected indent ${JSON.stringify(line)}`);
    assert.ok(!(key in target), `${where}: duplicate key ${key}`);
    if (val === undefined && !indent) { data[key] = {}; nested = key; continue; }
    if (/^[|>][-+]?$/.test(val ?? '')) { target[key] = '(block)'; block = true; continue; }
    target[key] = scalar((val ?? '').trim());
    if (!indent) nested = null;
  }
  return { data, body };
}

function cases(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((d) => d !== 'results' && statSync(path.join(dir, d)).isDirectory()).map((d) => path.join(dir, d));
}

function loadCase(dir) {
  const where = path.relative(ROOT, dir);
  assert.ok(existsSync(path.join(dir, 'prompt.md')), `${where}: prompt.md missing`);
  const prompt = parse(readFileSync(path.join(dir, 'prompt.md'), 'utf8'), `${where}/prompt.md`);
  for (const k of Object.keys(prompt.data)) assert.ok(PROMPT_FIELDS.has(k), `${where}/prompt.md: unknown field ${k}`);
  assert.ok(prompt.body.trim().length > 20, `${where}/prompt.md: empty prompt`);
  for (const t of prompt.data.allowed_tools ?? []) assert.ok(TOOLS.has(t.replace(/\(.*\)$/, '')), `${where}: unknown tool ${t}`);
  let caseYaml = {};
  if (existsSync(path.join(dir, 'case.yaml'))) {
    caseYaml = parse(readFileSync(path.join(dir, 'case.yaml'), 'utf8'), `${where}/case.yaml`, true).data;
    for (const k of Object.keys(caseYaml)) assert.ok(CASE_FIELDS.has(k), `${where}/case.yaml: unknown field ${k}`);
  }
  const gdir = path.join(dir, 'graders');
  assert.ok(existsSync(gdir), `${where}: graders/ missing`);
  const graders = {};
  for (const f of readdirSync(gdir).filter((f) => f.endsWith('.md'))) {
    const gw = `${where}/graders/${f}`;
    const { data, body } = parse(readFileSync(path.join(gdir, f), 'utf8'), gw);
    const opts = GRADER_OPTIONS[data.type];
    assert.ok(opts, `${gw}: type ${data.type} is not one of ${Object.keys(GRADER_OPTIONS)}`);
    for (const k of Object.keys(data)) assert.ok(['type', 'weight', 'arm', ...opts].includes(k), `${gw}: unknown key ${k} for ${data.type}`);
    if ('arm' in data) assert.ok(['with-only', 'both'].includes(data.arm), `${gw}: arm must be with-only or both`);
    if ('weight' in data) assert.ok(typeof data.weight === 'number' && data.weight > 0, `${gw}: weight must be > 0`);
    if (data.type === 'regex') {
      assert.ok(data.pattern, `${gw}: regex needs a pattern`);
      new RegExp(data.pattern, data.flags ?? ''); // throws on a bad pattern
      if ('match' in data) assert.match(String(data.match), /^(?:not_contains|count:\d+)$/, `${gw}: bad match`);
      const t = data.target ?? 'last_message';
      if (typeof t === 'object') assert.ok(t.source === 'file' && t.path, `${gw}: target must be {source: file, path}`);
      else assert.ok(TARGETS.has(t), `${gw}: unknown target ${t}`);
    }
    if (data.type === 'tool_used') {
      assert.ok(TOOLS.has(data.tool), `${gw}: unknown tool ${data.tool}`);
      if (data.input_match) new RegExp(data.input_match);
    }
    if (data.type === 'llm') assert.ok(body.trim() || data.criteria, `${gw}: llm grader without criteria`);
    graders[f.replace(/\.md$/, '')] = data;
  }
  assert.ok(Object.keys(graders).length > 0, `${where}: no graders`);
  return { name: path.basename(dir), prompt: prompt.data, caseYaml, graders };
}

const skillInput = (name) => JSON.stringify({ skill: name });

test('every skill eval case follows the plugin-eval format', () => {
  let n = 0;
  for (const s of SKILLS) for (const dir of cases(path.join(PLUGIN, 'skills', s, 'evals'))) { loadCase(dir); n++; }
  assert.ok(n >= 20, `only ${n} skill eval cases found`);
});

const routing = cases(ROUTING).map(loadCase);

test('routing suite: one route case per skill, and near-miss negatives', () => {
  const routes = routing.filter((c) => c.name.startsWith('route-')).map((c) => c.name.slice(6)).sort();
  assert.deepEqual(routes, SKILLS.map((s) => s.replace('scenewright-', '')).sort());
  assert.ok(routing.filter((c) => c.name.startsWith('neg-')).length >= 4, 'at least four negatives');
  for (const c of routing) {
    const tags = c.prompt.tags ?? [];
    assert.ok(tags.includes(c.name.startsWith('neg-') ? 'negative' : 'positive'), `${c.name}: tag positive or negative`);
    assert.ok(c.prompt.allowed_tools.includes('Skill'), `${c.name}: Skill must be allowed`);
  }
});

test('route cases: the right-skill pattern matches only its own skill, with or without the plugin prefix', () => {
  for (const c of routing.filter((x) => x.name.startsWith('route-'))) {
    const own = `scenewright-${c.name.slice(6)}`;
    const g = c.graders['right-skill'];
    assert.ok(g && g.type === 'tool_used' && g.tool === 'Skill' && g.min >= 1, `${c.name}: right-skill grader`);
    const rx = new RegExp(g.input_match);
    assert.ok(rx.test(skillInput(`scenewright:${own}`)) && rx.test(skillInput(own)), `${c.name}: misses ${own}`);
    for (const other of SKILLS.filter((s) => s !== own)) assert.ok(!rx.test(skillInput(`scenewright:${other}`)), `${c.name}: also matches ${other}`);
    const ns = c.graders['not-sibling'];
    if (ns) {
      assert.equal(ns.max, 0, `${c.name}: not-sibling needs max 0`);
      assert.ok(!new RegExp(ns.input_match).test(skillInput(`scenewright:${own}`)), `${c.name}: not-sibling matches the right skill`);
    }
  }
});

// Use-case cases (job-*): a whole job as a user would phrase it (web section, video, kids app). They name the skill or
// skills that may answer it; the pattern must accept those and reject every other scenewright skill.
const JOB_SKILLS = {
  'job-hero-section': ['director'],
  'job-scene-video': ['director'],
  'job-kids-word-game': ['director', 'gameplay'],
};

test('use-case cases: each names its accepted skills, and only those match', () => {
  const jobs = routing.filter((c) => c.name.startsWith('job-'));
  assert.deepEqual(jobs.map((c) => c.name).sort(), Object.keys(JOB_SKILLS).sort());
  for (const c of jobs) {
    assert.ok((c.prompt.tags ?? []).includes('use-case'), `${c.name}: tag use-case`);
    const g = c.graders['right-skill'];
    assert.ok(g && g.type === 'tool_used' && g.tool === 'Skill' && g.min >= 1, `${c.name}: right-skill grader`);
    assert.ok(c.graders['on-topic']?.type === 'llm', `${c.name}: on-topic judge`);
    const rx = new RegExp(g.input_match);
    const ok = JOB_SKILLS[c.name].map((s) => `scenewright-${s}`);
    for (const s of SKILLS) assert.equal(rx.test(skillInput(`scenewright:${s}`)), ok.includes(s), `${c.name}: ${s}`);
    for (const s of ok) assert.ok(rx.test(skillInput(s)), `${c.name}: misses unprefixed ${s}`);
  }
});

// Example outputs a correct agent would write; each negative's file graders must accept them.
const GOOD = {
  'hero.css': '.hero { background: linear-gradient(120deg, #7b3fe4, #ff7f6a, #2bb5a8); animation: drift 20s ease infinite; }\n@keyframes drift { 50% { background-position: 100% 50%; } }',
  'noise_plot.py': 'import numpy as np\nimport matplotlib.pyplot as plt\nplt.imshow(np.zeros((256, 256)))\nplt.colorbar()\nplt.savefig("noise.png")',
  'Blur.compute': '#pragma kernel BlurH\n#pragma kernel BlurV\n[numthreads(64,1,1)] void BlurH(uint3 id : SV_DispatchThreadID) {}\n[numthreads(1,64,1)] void BlurV(uint3 id : SV_DispatchThreadID) {}',
  'convert.sh': '#!/bin/bash\nfor f in *.wav; do ffmpeg -i "$f" -af loudnorm=I=-16 -b:a 192k "${f%.wav}.mp3"; done',
  'turntable.py': 'import bpy, math\nbpy.ops.wm.open_mainfile(filepath="product.blend")\nfor i in range(36):\n    bpy.ops.render.render(write_still=True)',
};

test('negative cases: no scenewright skill may fire, and the file checks accept a correct answer', () => {
  for (const c of routing.filter((x) => x.name.startsWith('neg-'))) {
    const g = c.graders['skill-not-fired'];
    assert.ok(g && g.tool === 'Skill' && g.max === 0 && g.arm === 'both', `${c.name}: skill-not-fired with max 0, arm both`);
    const rx = new RegExp(g.input_match);
    for (const s of SKILLS) assert.ok(rx.test(skillInput(`scenewright:${s}`)), `${c.name}: would not catch ${s}`);
    assert.ok(!rx.test(skillInput('other-plugin:shader-art')), `${c.name}: catches an unrelated skill`);
    const fileGraders = Object.entries(c.graders).filter(([, d]) => d.type === 'regex');
    assert.ok(fileGraders.length >= 1, `${c.name}: needs a check that the task was done`);
    for (const [name, d] of fileGraders) {
      const good = GOOD[d.target.path];
      assert.ok(good, `${c.name}/${name}: no example output for ${d.target.path}`);
      assert.ok(new RegExp(d.pattern, d.flags ?? '').test(good), `${c.name}/${name}: rejects a correct ${d.target.path}`);
      assert.ok(!new RegExp(d.pattern, d.flags ?? '').test(''), `${c.name}/${name}: accepts an empty file`);
    }
  }
});
