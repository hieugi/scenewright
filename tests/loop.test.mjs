// Tests for the closed review loop bookkeeping (scenewright-director/scripts/loop.mjs): gate parsing and the continue/stop decision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { failingGates, decide, initState, recordRound, bestRound, inputProblems, acceptanceSection, loosenedLimits } from '../plugin/scenewright/skills/scenewright-director/scripts/loop.mjs';

const gatesOk = { hard: { pageErrors: 0, cardIntersections: 0, invariants: [{ name: 'no-sheep-at-night', ok: true }] }, warn: 1 };
const gatesBad = { hard: { pageErrors: 0, invariants: [{ name: 'lamps-on-verge', ok: false }] } };
const crit = (wow, severe = 0) => ({ wow, defects: Array.from({ length: severe }, (_, i) => ({ what: `d${i}`, severity: 8, cheapFix: true })) });

test('failingGates reads numbers, booleans and invariant lists', () => {
  assert.deepEqual(failingGates(gatesOk.hard), []);
  assert.deepEqual(failingGates({ pageErrors: 2, flat: false, inv: [{ name: 'a', ok: false }, { name: 'b', ok: true }], obj: { ok: false } }), ['pageErrors', 'flat', 'inv:a', 'obj']);
});

test('continues while severe cheap defects remain, stops at the round cap', () => {
  const s = initState({ maxRounds: 3 });
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(3, 2) });
  assert.equal(decide(s).action, 'CONTINUE');
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(5, 1), judge: 'better' });
  assert.equal(decide(s).action, 'CONTINUE');
  recordRound(s, { round: 3, gates: gatesOk, critics: crit(6, 1), judge: 'better' });
  const d = decide(s); assert.equal(d.action, 'STOP'); assert.match(d.reason, /round cap/); assert.equal(d.best, 3);
});

test('stops on a score plateau', () => {
  const s = initState({ maxRounds: 9, patience: 2, plateau: 1 });
  [3, 3, 3, 3].forEach((w, i) => recordRound(s, { round: i + 1, gates: gatesOk, critics: crit(w, 1), judge: 'better' }));
  const d = decide(s); assert.equal(d.action, 'STOP'); assert.match(d.reason, /plateau/);
});

test('stops when gates pass, nothing severe is left and the judge sees no gain', () => {
  const s = initState();
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(4, 1) });
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(6, 0), judge: 'same' });
  assert.equal(decide(s).action, 'STOP');
});

test('a regression reverts to the best passing round', () => {
  const s = initState();
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(5, 2) });
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(4, 2), judge: 'worse' });
  const d = decide(s); assert.equal(d.action, 'CONTINUE'); assert.equal(d.revertTo, 1);
});

test('the same hard gate failing twice asks the user; manual mode always asks', () => {
  const s = initState();
  recordRound(s, { round: 1, gates: gatesBad, critics: crit(5) });
  assert.equal(decide(s).action, 'CONTINUE');
  recordRound(s, { round: 2, gates: gatesBad, critics: crit(6), judge: 'better' });
  const d = decide(s); assert.equal(d.action, 'ASK_USER'); assert.match(d.reason, /lamps-on-verge/);
  const m = initState({ mode: 'manual' });
  m.mode = 'manual'; recordRound(m, { round: 1, gates: gatesOk, critics: crit(3, 3) });
  assert.equal(decide(m).action, 'ASK_USER');
});

test('the time budget stops the loop', () => {
  const s = initState({ minutes: 60 });
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(3, 2), minutes: 35 });
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(5, 2), judge: 'better', minutes: 30 });
  assert.match(decide(s).reason, /time budget/);
});

test('a round the judge rejected is never the revert target, even on an equal score', () => {
  const s = initState({ maxRounds: 5, minutes: 999 });
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(5, 1) });
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(6, 0), judge: 'better' });
  recordRound(s, { round: 3, gates: gatesOk, critics: crit(6, 0), judge: 'worse' });
  const d3 = decide(s); assert.equal(d3.action, 'CONTINUE'); assert.equal(d3.revertTo, 2); assert.equal(d3.best, 2);
  recordRound(s, { round: 4, gates: gatesOk, critics: crit(7, 0), judge: 'better' });
  recordRound(s, { round: 5, gates: gatesOk, critics: crit(7.3, 0), judge: 'better' });
  const d5 = decide(s); assert.equal(d5.action, 'STOP'); assert.equal(d5.best, 5);
});

test('equal scores keep the earlier round unless the judge rated the later one better', () => {
  const R = [{ round: 1, wow: 6, failing: [], judge: null }, { round: 2, wow: 6, failing: [], judge: 'same' }];
  assert.equal(bestRound(R).round, 1);
  R[1].judge = 'better'; assert.equal(bestRound(R).round, 2);
});

test('marginal gate failures do not hide a later round the judge preferred', () => {
  const s = initState({ mode: 'autopilot', maxRounds: 3, minutes: 999 });
  recordRound(s, { round: 1, gates: { hard: { pageErrors: 0, triangles: 0 } }, critics: crit(4.5) });
  recordRound(s, { round: 2, gates: { hard: { pageErrors: 0, triangles: 1 } }, critics: crit(5.5), judge: 'better' });
  assert.equal(bestRound(s.rounds).round, 1);                       // a real failure still disqualifies
  recordRound(s, { round: 3, gates: { hard: { pageErrors: 0, triangles: 1 }, marginal: ['triangles'] }, critics: crit(5.5), judge: 'better' });
  assert.deepEqual(s.rounds[2].marginal, ['triangles']);
  assert.equal(bestRound(s.rounds).round, 3);
  assert.equal(decide(s).best, 3);                                   // (same gate twice in a row still asks the user)
});

test('when the judge rejects every round, the build the loop started from is the best (a real run named round 1)', () => {
  const s = initState({ maxRounds: 2, minutes: 30 });
  recordRound(s, { round: 1, gates: gatesOk, critics: crit(6, 1), judge: 'worse', minutes: 9.6 });
  const d = decide(s); assert.equal(d.action, 'CONTINUE'); assert.equal(d.revertTo, 0); assert.equal(d.best, 0);
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(6), judge: 'worse', minutes: 7.3 });
  const e = decide(s); assert.equal(e.action, 'STOP'); assert.equal(e.best, 0); assert.match(e.reason, /round 0, the build the loop started from/);
});

test('round 0 is a candidate only when round 1 was compared with it', () => {
  const s = initState(); recordRound(s, { round: 1, gates: gatesOk, critics: crit(5, 1) });
  recordRound(s, { round: 2, gates: gatesOk, critics: crit(6, 1), judge: 'worse' });
  assert.equal(decide(s).best, 1);
  const u = initState(); recordRound(u, { round: 1, gates: gatesOk, critics: crit(5, 1), judge: 'worse' });
  recordRound(u, { round: 2, gates: gatesOk, critics: crit(6, 1), judge: 'better' });
  assert.equal(bestRound(u.rounds).round, 2);
});

// ---- input that was not read must never look like a pass ----
const ok = { round: 1, gates: gatesOk, critics: crit(5) };
test('a complete round has no problems', () => assert.deepEqual(inputProblems(ok), []));

test('malformed gates are refused', () => {
  for (const gates of [undefined, null, {}, { hard: {} }, { invariants: [{ name: 'x', ok: false }] }, { hard: { invariants: [] } },
    { hard: { invariants: [{ name: 'x' }] } }, { hard: { invariants: [{ ok: true }] } }, { hard: { a: 'false' } }, { hard: { a: null } }, { hard: { a: NaN } },
    { hard: { a: { passed: false } } }, { hard: { a: 0 }, marginal: ['b'] }, { hard: { a: 0 }, marginal: 'a' }]) {
    assert.notDeepEqual(inputProblems({ ...ok, gates }), [], JSON.stringify(gates));
    const s = initState(); assert.throws(() => recordRound(s, { ...ok, gates })); assert.equal(s.rounds.length, 0);
  }
});

test('malformed critics, judge, minutes and round are refused', () => {
  for (const bad of [{ critics: undefined }, { critics: {} }, { critics: { wow: 5 } }, { critics: { wow: '5', defects: [] } }, { critics: { wow: 11, defects: [] } },
    { critics: { wow: 5, defects: [{ what: 'a' }] } }, { critics: { wow: 5, defects: [{ severity: 8 }] } }, { judge: 'Better' }, { minutes: NaN }, { minutes: -1 }, { round: 3 }, { round: 0 }])
    assert.notDeepEqual(inputProblems({ ...ok, ...bad }), [], JSON.stringify(bad));
});

test('from round 2 on the regression judge is required; critics may be skipped only on a failing gate', () => {
  const s = initState(); recordRound(s, ok);
  assert.throws(() => recordRound(s, { ...ok, round: 2 }), /judge is missing/);
  assert.throws(() => recordRound(s, { round: 2, gates: gatesOk }), /critics are missing/);
  recordRound(s, { round: 2, gates: { hard: { ...gatesOk.hard, pageErrors: 1 } } });
  assert.equal(s.rounds[1].wow, null);
  assert.equal(bestRound(s.rounds).round, 1);
  assert.match(decide(s).reason, /fix failing gates/);
});

test('a cap that is not a number is refused (it would never be reached)', () => {
  for (const o of [{ maxRounds: NaN }, { maxRounds: 0 }, { minutes: NaN }, { minutes: 0 }, { mode: 'auto' }]) assert.throws(() => initState(o), JSON.stringify(o));
});

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../plugin/scenewright/skills/scenewright-director/scripts/loop.mjs');
function sandbox(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'loop-')), dir = path.join(root, 'with space');
  try {
    cpSync(SRC, path.join(dir, 'loop.mjs'), { recursive: true });
    symlinkSync(path.join(dir, 'loop.mjs'), path.join(dir, 'link.mjs'));
    const run = (...a) => spawnSync(process.execPath, [path.join(dir, 'link.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
    const put = (n, v) => { mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); writeFileSync(path.join(dir, n), typeof v === 'string' ? v : JSON.stringify(v)); };
    const page = (n, inv, extra = {}, log = '') => { put(`${n}/check.json`, { errors: [], overlaps: [], fuzz: [], info: { invariants: Object.entries(inv).map(([name, ok]) => ({ name, ok })), render: { calls: 100, triangles: 5000 } }, ...extra }); put(`${n}/console.log`, log); };
    const read = (n) => JSON.parse(readFileSync(path.join(dir, n), 'utf8'));
    put('SCENE-BRIEF.md', BRIEF);
    fn({ run, put, page, read, dir });
  } finally { rmSync(root, { recursive: true, force: true }); }
}
const BRIEF = '# Scene brief\n\n## 4. Content\n\nx\n\n## 5. Acceptance criteria\n\n- [ ] `lampsOffRoad = 0` (why: lamps stand on verges)\n- [ ] calls ≤ 200 (why: integrated GPU)\n\n## 6. Praised\n\n- y\n';
const START = ['init', '--mode', 'autopilot', '--scene', 'small', '--max-rounds', '3', '--minutes', '60', '--agreed', 'yes, go ahead'];
const REC = ['record', '--gates', 'g.json', '--critics', 'c.json'];

test('command line (through a symlink, in a folder with a space): a wrong call exits 2, which is none of the decisions', () => sandbox(({ run, put }) => {
  assert.equal(run('decide').status, 2, 'no LOOP.json');
  assert.equal(run().status, 2);
  assert.equal(run('init', '--max-rounds', 'abc').status, 2);
  assert.equal(run(...START).status, 0);
  put('bad.json', '{'); put('c.json', crit(5));
  for (const a of [['--gates', 'bad.json', '--critics', 'c.json'], ['--critics', 'c.json'], ['--gates', 'missing.json', '--critics', 'c.json']]) assert.equal(run('record', ...a).status, 2, a.join(' '));
}));

test('autopilot does not start without caps, a scene size and the user\'s quoted agreement; the default mode is manual', () => sandbox(({ run, read, dir }) => {
  const without = (k) => { const a = [...START]; a.splice(a.indexOf(k), 2); return a; };
  for (const k of ['--agreed', '--max-rounds', '--minutes', '--scene']) assert.equal(run(...without(k)).status, 2, k);
  for (const v of ['', ' ', '--force']) { const a = [...START]; a[a.length - 1] = v; assert.equal(run(...a).status, 2, JSON.stringify(v)); }
  assert.match(run(...without('--agreed')).stderr, /tokens.*minutes[\s\S]*Manual rounds/);
  assert.equal(existsSync(path.join(dir, 'LOOP.json')), false);
  assert.equal(run(...START).status, 0);
  assert.equal(read('LOOP.json').agreement.user, 'yes, go ahead');
  assert.equal(run('init', '--force').status, 0); assert.equal(read('LOOP.json').mode, 'manual');
}));

test('the estimate states tokens and time, no money, and tells the agent to wait', () => sandbox(({ run }) => {
  for (const scene of ['small', 'medium', 'large']) {
    const o = run('estimate', '--scene', scene, '--max-rounds', '2').stdout;
    assert.match(o, /million new tokens/); assert.match(o, /million processed/); assert.match(o, /minutes/); assert.match(o, /end your turn and wait/);
    assert.doesNotMatch(o, /\$|usd|dollar/i);
  }
  assert.equal(run('estimate').status, 2);
  const num = (o) => o.match(/rough estimate: ([\d.]+)–([\d.]+) million new tokens/).slice(1).map(Number);
  const one = num(run('estimate', '--scene', 'large', '--max-rounds', '5').stdout);
  const six = run('estimate', '--scene', 'large', '--max-rounds', '5', '--builders', '6').stdout;
  assert.ok(num(six)[0] > one[0] * 2, 'several builders cost more');
  assert.match(six, /Round 1 builds from nothing.*each later round fixes/);
  // Calibration: round 1 of a large scene with six builders and a foundation pass measured about 2.3 M new tokens
  // before its critics; the first-round range must contain it.
  const r1 = six.match(/Round 1 builds from nothing \(([\d.]+)–([\d.]+) million/).slice(1).map(Number);
  assert.ok(r1[0] <= 2.3 && 2.6 <= r1[1], r1.join('–'));
  // Calibration: a four-round loop on a medium scene with one builder, three critics and a judge measured 2.76 M new
  // tokens, 58 M processed and 87 minutes in all; the ranges must contain each figure.
  const med = run('estimate', '--scene', 'medium', '--max-rounds', '4', '--critics', '4').stdout;
  const m = num(med), p = med.match(/\(([\d.]+)–([\d.]+) million processed/).slice(1).map(Number);
  const t = med.match(/ and ([\d.]+)–([\d.]+) minutes/).slice(1).map(Number);
  assert.ok(m[0] <= 2.76 && 2.76 <= m[1], m.join('–'));
  assert.ok(p[0] <= 58 && 58 <= p[1], p.join('–'));
  assert.ok(t[0] <= 87 && 87 <= t[1], t.join('–'));
  for (const bad of [['--builders', '0'], ['--builders', '1.5'], ['--critics', '-1']]) assert.equal(run('estimate', '--scene', 'small', ...bad).status, 2, bad.join(' '));
}));

test('gates are read from the page report; errors, overlaps, budgets and every view count', () => sandbox(({ run, page, read, put }) => {
  page('day', { a: true, b: true }); page('night', { a: true, b: false }, { overlaps: [1] }, '[pageerror] x\n[log] fine\n[error] y\n');
  assert.equal(run('gates', '--check', 'day/check.json', '--check', 'night/check.json', '--max', 'calls=90', '--also', 'measureWarn=2', '--out', 'g.json').status, 0);
  assert.deepEqual(failingGates(read('g.json').hard).sort(), ['calls', 'invariants:b', 'measureWarn', 'overlaps', 'pageErrors']);
  assert.equal(read('g.json').hard.pageErrors, 2);
  assert.equal(run('gates').status, 2, 'no check file');
  put('none/check.json', { errors: [], info: {} }); put('none/console.log', ''); assert.equal(run('gates', '--check', 'none/check.json').status, 2, 'no invariants');
  put('err/check.json', { error: 'boom' }); put('err/console.log', ''); assert.equal(run('gates', '--check', 'err/check.json').status, 2);
  put('nolog/check.json', read('day/check.json')); assert.equal(run('gates', '--check', 'nolog/check.json').status, 2, 'console.log missing');
  assert.equal(run('gates', '--check', 'day/check.json', '--max', 'fps=30').status, 2, 'a budget the page does not report');
}));

test('autopilot refuses gates typed or edited by hand, and gates whose source changed', () => sandbox(({ run, put, page, read }) => {
  run(...START); put('c.json', crit(5)); put('g.json', gatesOk);
  assert.match(run(...REC).stderr, /must come from/);
  page('r1', { a: false }); run('gates', '--check', 'r1/check.json', '--out', 'g.json');
  const g = read('g.json'); g.hard.invariants[0].ok = true; put('g.json', g);
  assert.match(run(...REC).stderr, /do not match/);
  run('gates', '--check', 'r1/check.json', '--out', 'g.json'); page('r1', { a: true });
  assert.match(run(...REC).stderr, /do not match/);
  run('gates', '--check', 'r1/check.json', '--out', 'g.json'); assert.equal(run(...REC).status, 0);
  assert.equal(read('LOOP.json').rounds.length, 1);
}));

test('a later round cannot drop a check, rewrite a round, or call a yes/no check marginal', () => sandbox(({ run, put, page }) => {
  run(...START); put('c.json', crit(5, 1));
  page('r', { a: true, b: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json'); assert.equal(run(...REC).status, 0); run('decide');
  page('r', { a: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.match(run(...REC, '--judge', 'better').stderr, /missing: invariants:b/);
  page('r', { a: true, b: false }); run('gates', '--check', 'r/check.json', '--marginal', 'invariants:b', '--out', 'g.json');
  assert.match(run(...REC, '--judge', 'better').stderr, /yes\/no/);
  page('r', { a: true, b: true, c: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.equal(run(...REC, '--round', '1', '--judge', 'better').status, 2);
  assert.equal(run(...REC, '--judge', 'better').status, 0);
}));

test('the script keeps the time, and an edited LOOP.json is noticed by every command', () => sandbox(({ run, put, page, read }) => {
  run(...START); put('c.json', crit(5, 1)); page('r', { a: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.equal(run(...REC, '--minutes', '50').status, 2);
  const s = read('LOOP.json'); s.clock -= 12 * 60000; put('LOOP.json', s);
  for (const c of [REC, ['decide'], ['show'], ['resume', '--answer', 'ok go']]) assert.match(run(...c).stderr, /changed outside/, c[0]);
  run(...START, '--force'); assert.equal(run(...REC).status, 0); assert.ok(read('LOOP.json').rounds[0].minutes < 1);
}));

test('no round after STOP, and none before the user has answered ASK_USER', () => sandbox(({ run, put, page }) => {
  run(...START.map((x) => (x === '3' ? '1' : x))); put('c.json', crit(5, 1)); page('r', { a: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  run(...REC); assert.equal(run('decide').status, 10);
  assert.match(run(...REC, '--judge', 'better').stderr, /has stopped/);
  run(...START, '--force'); page('r', { a: false }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  run(...REC); run('decide'); run(...REC, '--judge', 'same'); assert.equal(run('decide').status, 20);
  assert.match(run(...REC, '--judge', 'same').stderr, /waiting for the user/);
  assert.equal(run('resume').status, 2); assert.equal(run('resume', '--answer', 'the check is wrong, drop it').status, 0);
  page('r', { other: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.match(run(...REC, '--judge', 'same').stderr, /missing: invariants:a/);
  page('r', { a: false }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.equal(run(...REC, '--judge', 'same').status, 0);
}));

test('a check leaves the list only when the user, asked, says so', () => sandbox(({ run, put, page, read }) => {
  run(...START); put('c.json', crit(5, 1));
  page('r', { a: false, b: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  run(...REC); run('decide'); run(...REC, '--judge', 'same'); assert.equal(run('decide').status, 20);
  assert.equal(run('resume', '--answer', 'drop it', '--drop', 'invariants:zzz').status, 2);
  assert.equal(run('resume', '--answer', 'the check is wrong, drop it', '--drop', 'invariants:a').status, 0);
  page('r', { b: true }); run('gates', '--check', 'r/check.json', '--out', 'g.json');
  assert.equal(run(...REC, '--judge', 'better').status, 0);
  assert.deepEqual(read('LOOP.json').droppedByUser, ['invariants:a']);
}));

test('numbers typed with --also are marked as typed', () => sandbox(({ run, put, page }) => {
  run(...START); put('c.json', crit(5, 1)); page('r', { a: true }); run('gates', '--check', 'r/check.json', '--also', 'flicker=0', '--out', 'g.json');
  assert.match(run(...REC).stdout, /typed by hand.*flicker/); assert.match(run('show').stdout, /typed by hand: flicker/);
}));

test('acceptance section: found by heading, ticks and trailing spaces ignored, ends at the next section', () => {
  const sec = acceptanceSection(BRIEF);
  assert.match(sec, /^## 5\. Acceptance criteria\n/); assert.doesNotMatch(sec, /Praised/);
  assert.equal(acceptanceSection(BRIEF.replace('- [ ] `lamps', '- [x] `lamps').replace('verges)', 'verges)   ')), sec);
  assert.equal(acceptanceSection('# x\n## Acceptance\n'), null, 'a heading with nothing under it');
  assert.deepEqual(loosenedLimits({ calls: 200, triangles: 4e5 }, { calls: 250, triangles: 3e5 }), [{ name: 'calls', from: 200, to: 250 }]);
});

test('autopilot needs the brief\'s acceptance checks before round 1', () => sandbox(({ run, put, dir }) => {
  rmSync(path.join(dir, 'SCENE-BRIEF.md'));
  assert.match(run(...START).stderr, /needs the brief/);
  put('SCENE-BRIEF.md', '# Scene brief\n\n## 5. Acceptance criteria\n\n## 6. Praised\n');
  assert.match(run(...START).stderr, /no acceptance section/);
  put('other.md', BRIEF); assert.equal(run(...START, '--brief', 'other.md').status, 0);
  assert.equal(run('init', '--mode', 'manual', '--force', '--brief', 'missing.md').status, 0, 'manual runs without a brief');
}));

test('a gate changed after the data came in is refused in autopilot unless the user agreed, and listed by show', () => sandbox(({ run, put, page, read }) => {
  run(...START); put('c.json', crit(5, 1));
  page('r', { a: true }); run('gates', '--check', 'r/check.json', '--max', 'calls=200', '--out', 'g.json');
  assert.equal(run(...REC).status, 0); run('decide');
  put('SCENE-BRIEF.md', BRIEF.replace('- [ ] `lamps', '- [x] `lamps'));
  run('gates', '--check', 'r/check.json', '--max', 'calls=200', '--out', 'g.json');
  assert.equal(run(...REC, '--judge', 'better').status, 0, 'ticking a box is not a change'); run('decide');
  put('SCENE-BRIEF.md', BRIEF.replace('calls ≤ 200', 'calls ≤ 300'));
  assert.match(run(...REC, '--judge', 'better').stderr, /gates changed after the data came in \(acceptance section\)/);
  put('SCENE-BRIEF.md', BRIEF); run('gates', '--check', 'r/check.json', '--max', 'calls=300', '--out', 'g.json');
  assert.match(run(...REC, '--judge', 'better').stderr, /budget calls 200 → 300/);
  assert.equal(run(...REC, '--judge', 'better', '--gates-changed', 'yes, 300 calls is fine on the target').status, 0);
  assert.equal(read('LOOP.json').gateChanges[0].user, 'yes, 300 calls is fine on the target');
  assert.match(run('show').stdout, /gate change before round 3: budget calls 200 → 300; user: "yes/);
}));

test('manual mode records a changed gate with a warning to show the user', () => sandbox(({ run, put, page, read }) => {
  run('init', '--mode', 'manual'); put('c.json', crit(5, 1)); page('r', { a: true });
  run('gates', '--check', 'r/check.json', '--out', 'g.json'); assert.equal(run(...REC).status, 0); run('decide'); run('resume', '--answer', 'next round');
  put('SCENE-BRIEF.md', BRIEF.replace('(why: integrated GPU)', ''));
  const o = run(...REC, '--judge', 'same'); assert.equal(o.status, 0); assert.match(o.stdout, /WARNING: gates changed/);
  assert.equal(read('LOOP.json').gateChanges[0].user, null);
  assert.match(run('show').stdout, /not asked \(manual round\)/);
}));

test('a mode with no GPU renderer says info.render: null and skips the budget; a missing render is still an error', () => sandbox(({ run, put, page, read }) => {
  page('gl', { a: true }); put('fb/check.json', { errors: [], overlaps: [], fuzz: [], info: { render: null, invariants: [{ name: 'fallback', ok: true }] } }); put('fb/console.log', '');
  assert.equal(run('gates', '--check', 'gl/check.json', '--check', 'fb/check.json', '--max', 'calls=200', '--out', 'g.json').status, 0);
  assert.equal(read('g.json').hard.calls, 0); assert.equal(read('g.json').source.noRender.length, 1);
  assert.equal(run('gates', '--check', 'fb/check.json', '--max', 'calls=200', '--out', 'g.json').status, 2, 'no budget measured at all');
  put('miss/check.json', { errors: [], info: { invariants: [{ name: 'x', ok: true }] } }); put('miss/console.log', '');
  assert.equal(run('gates', '--check', 'gl/check.json', '--check', 'miss/check.json', '--max', 'calls=200').status, 2);
}));

test('a budget first given in a later round becomes the baseline, and raising it then is refused', () => sandbox(({ run, put, page }) => {
  run(...START); put('c.json', crit(5, 1)); page('r', { a: true });
  run('gates', '--check', 'r/check.json', '--out', 'g.json'); assert.equal(run(...REC).status, 0); run('decide');
  run('gates', '--check', 'r/check.json', '--max', 'calls=200', '--out', 'g.json'); assert.equal(run(...REC, '--judge', 'better').status, 0); run('decide');
  run('gates', '--check', 'r/check.json', '--max', 'calls=300', '--out', 'g.json');
  assert.match(run(...REC, '--judge', 'better').stderr, /budget calls 200 → 300/);
}));
