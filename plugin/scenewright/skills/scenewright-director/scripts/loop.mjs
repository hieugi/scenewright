// Round bookkeeping for the closed review loop (references/autopilot.md). Pure Node, no browser.
// State lives in one JSON file next to the brief (default LOOP.json), so a loop survives a context reset or a new session.
//
//   node loop.mjs estimate --scene small|medium|large [--max-rounds 5] [--builders 1] [--critics 4]
//        what an autopilot loop will use, in tokens and time, to show the user before they agree
//   node loop.mjs init --mode autopilot --scene small|medium|large --max-rounds 5 --minutes 180 --agreed "<the user's yes, quoted>"
//        [--brief SCENE-BRIEF.md]   autopilot needs the brief's acceptance section (heading "Acceptance ..."), written
//        before round 1: the script keeps its hash and notices when a gate is changed after the data came in
//   node loop.mjs init --mode manual [--brief SCENE-BRIEF.md]   (tracked when the file exists)
//   node loop.mjs gates --check r2/check.json [--check r2-night/check.json ...] [--max calls=200,triangles=400000]
//        [--also measureWarn=0,flicker=0] [--marginal triangles] --out gates.json
//        hard gates read from what the page reported (check.json and the console.log next to it); numbers of other tools
//        given with --also are typed by the agent and marked so in `record` and `show`: name them in the hand-over
//   node loop.mjs record --round 2 --gates gates.json --critics critics.json [--judge better|same|worse] [--note "..."]
//        [--gates-changed "<the user's yes, quoted>"]   only when the acceptance section or a --max budget changed
//        since init and the user agreed to the change (autopilot refuses the round without it; manual warns)
//   node loop.mjs decide      prints CONTINUE / STOP / ASK_USER with the reason; exit 0, 10, 20
//   node loop.mjs resume --answer "<what the user said>" [--drop <check>]   after ASK_USER, once the user has answered;
//        --drop only for a check the user said is wrong
//   node loop.mjs show        the round table
//   every command takes [--file LOOP.json]; init also [--plateau 1] [--patience 2] [--force]
//
// In autopilot the script, not the agent, holds what the user relies on: it does not start without the quoted agreement,
// reads the gates again from their source files, refuses a round that drops a check of an earlier round, times the
// rounds itself, takes no round after STOP or before the answer to ASK_USER, and notices a LOOP.json edited by hand.
// Gates are declared before the data and not lowered after it (references/verify-gates.md §8): the acceptance section
// of the brief is hashed at init and the first round's --max budgets are kept; a later change to either is refused in
// autopilot unless the user agreed, and every change is listed by `show`.
//
// gates.json (written by `gates`): { "hard": { "pageErrors": 0, "invariants": [ {"name": "...", "ok": true} ], ... },
//                 "marginal": ["triangles"], "source": { how it was read, with file hashes } }
//               any hard entry that is a non-zero number, false, or an object/array item with ok:false fails the round.
//               "marginal" names failing gates (numbers such as a budget, never a yes/no invariant) that miss by a hair (a budget exceeded by a few percent, a flaky bot run
//               in 1 of many): they still go on the fix list, but a round the judge rated better is not disqualified
//               from "best" by them (in one run, round 4 beat round 3 in 7/8 blind views, failed only a 1 % triangle
//               overshoot and a 1-in-16 bot stall, and the script still named round 1 the best).
// Malformed or missing input is an error (exit 2, nothing recorded), never a pass: the loop runs unattended, so a check
// that was not read must not look like a check that passed. Critics may be left out only when a hard gate failed.
// critics.json: { "wow": 4, "defects": [ {"what": "...", "severity": 7, "cheapFix": true} ] }
//               wow = the candidate's score (median of the critics); severity 1-10 as in critic-prompts.md.
import { readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = { maxRounds: 5, minutes: 180, plateau: 1, patience: 2, severeAt: 7, sameFailureAsk: 2 };

/** Flatten hard gates into failing names. */
export function failingGates(hard = {}) {
  const out = [];
  for (const [k, v] of Object.entries(hard)) {
    if (Array.isArray(v)) { for (const it of v) if (it && it.ok === false) out.push(`${k}:${it.name ?? '?'}`); }
    else if (v && typeof v === 'object') { if (v.ok === false) out.push(k); }
    else if (v === false || (typeof v === 'number' && v !== 0)) out.push(k);
  }
  return out;
}

const JUDGE = ['better', 'same', 'worse'], isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

/** Names of all hard gates, as failingGates would report them. */
function gateNames(hard) { return Object.entries(hard).flatMap(([k, v]) => (Array.isArray(v) ? v.map((it) => `${k}:${it.name}`) : [k])); }

/** Problems with the input of one round; an empty list means it can be recorded. */
export function inputProblems({ round, gates, critics, judge = null, minutes = 0 }, { rounds = [], droppedByUser = [] } = {}) {
  const out = [];
  if (round !== undefined && (!Number.isInteger(round) || round < 1 || round > rounds.length + 1)) out.push(`round must be 1..${rounds.length + 1}`);
  if (!finite(minutes) || minutes < 0) out.push('minutes must be a number >= 0');
  if (judge !== null && !JUDGE.includes(judge)) out.push(`judge must be one of ${JUDGE.join(', ')}`);
  const hard = isObj(gates) ? gates.hard : undefined;
  if (!isObj(hard) || !Object.keys(hard).length) return [...out, 'gates must be { "hard": { <gate>: ... } } with at least one gate'];
  for (const [k, v] of Object.entries(hard)) {
    if (Array.isArray(v)) {
      if (!v.length) out.push(`gate "${k}" is an empty list: nothing was checked`);
      for (const it of v) if (!isObj(it) || typeof it.name !== 'string' || typeof it.ok !== 'boolean') out.push(`gate "${k}": every item needs a name and ok: true|false`);
    } else if (isObj(v) ? typeof v.ok !== 'boolean' : !(typeof v === 'boolean' || finite(v))) out.push(`gate "${k}" must be a number, true|false, { ok: true|false } or a list of { name, ok }`);
  }
  if (out.length) return out;
  const marginal = gates.marginal ?? [], names = gateNames(hard);
  if (!Array.isArray(marginal)) out.push('marginal must be a list of gate names');
  else for (const m of marginal) {
    if (!names.includes(m)) out.push(`marginal names an unknown gate: ${m}`);
    else if (!finite(hard[m])) out.push(`marginal: "${m}" is a yes/no check; only a number can miss by a hair`);
  }
  const dropped = [...new Set(rounds.flatMap((r) => r.checks || []))].filter((c) => !names.includes(c) && !(droppedByUser || []).includes(c));
  if (dropped.length) out.push(`checks of an earlier round are missing: ${dropped.join(', ')}`);
  if (gates.warn !== undefined && !finite(gates.warn)) out.push('warn must be a number');
  const skipped = critics === undefined || critics === null;
  if (skipped && !failingGates(hard).length) out.push('critics are missing (they may be skipped only when a hard gate failed)');
  if (!skipped) {
    if (!isObj(critics) || !finite(critics.wow) || critics.wow < 0 || critics.wow > 10) out.push('critics.wow must be a number from 0 to 10');
    if (!Array.isArray(critics?.defects)) out.push('critics.defects must be a list');
    else for (const d of critics.defects) if (!isObj(d) || typeof d.what !== 'string' || !finite(d.severity) || d.severity < 1 || d.severity > 10) out.push('every defect needs what and severity 1..10');
    if ((round ?? rounds.length + 1) > 1 && judge === null) out.push('judge is missing: from round 2 on, the regression judge compares with the previous build');
  }
  return [...new Set(out)];
}

const sha = (data) => createHash('sha256').update(data).digest('hex');

/** The brief's acceptance section: from a "## Acceptance..." heading (numbered or not) to the next heading of the same
 *  or a higher level. Ticked boxes and trailing spaces are normalised, so ticking a check off is not a change. */
export function acceptanceSection(text) {
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => /^#{2,3}\s+(?:\d+[a-z]?\.?\s+)?Acceptance\b/i.test(l));
  if (i < 0) return null;
  const level = lines[i].match(/^#+/)[0].length;
  let j = i + 1;
  while (j < lines.length && !(/^#+\s/.test(lines[j]) && lines[j].match(/^#+/)[0].length <= level)) j++;
  const body = lines.slice(i, j).map((l) => l.replace(/\[[xX]\]/g, '[ ]').trimEnd()).join('\n').trim();
  return body.split('\n').length > 1 ? body : null;
}

/** Budgets raised since the first round (a lowered gate): [{ name, from, to }]. */
export function loosenedLimits(first = {}, now = {}) {
  return Object.entries(first).filter(([k, v]) => finite(now[k]) && now[k] > v).map(([name, from]) => ({ name, from, to: now[name] }));
}

/** Hard gates from check.json files (one per captured view or mode). A gate passes only if it passes in every file. */
export function buildGates({ checks, max = {}, also = {}, marginal = [] }) {
  if (!checks?.length) throw new Error('gates: give at least one --check <dir>/check.json');
  const hard = { pageErrors: 0, overlaps: 0, fuzz: 0 }, inv = new Map(), files = [], noRender = [];
  for (const file of checks) {
    const log = path.join(path.dirname(file), 'console.log'), text = readFileSync(file, 'utf8'), con = readFileSync(log, 'utf8');
    files.push({ file: path.resolve(file), sha256: sha(text) }, { file: path.resolve(log), sha256: sha(con) });
    const c = JSON.parse(text);
    if (!isObj(c) || c.error) throw new Error(`gates: ${file}: __check() failed: ${c?.error ?? 'no result'}`);
    hard.pageErrors += (Array.isArray(c.errors) ? c.errors.length : 0) + con.split('\n').filter((l) => /^\[(pageerror|error)\]/.test(l)).length;
    for (const k of ['overlaps', 'fuzz']) hard[k] += Array.isArray(c[k]) ? c[k].length : 0;
    const list = c.info?.invariants;
    if (!Array.isArray(list) || !list.length) throw new Error(`gates: ${file}: __check().info.invariants must list the acceptance checks as { name, ok } (open the page with ?check=1)`);
    for (const it of list) {
      if (!isObj(it) || typeof it.name !== 'string' || typeof it.ok !== 'boolean') throw new Error(`gates: ${file}: every invariant needs a name and ok: true|false`);
      inv.set(it.name, (inv.get(it.name) ?? true) && it.ok);
    }
    // a mode that draws nothing with the GPU (a no-WebGL fallback) says so with info.render: null; a missing field is an error
    if (c.info?.render === null) { if (Object.keys(max).length) noRender.push(path.resolve(file)); continue; }
    for (const [k, limit] of Object.entries(max)) {
      const v = c.info?.render?.[k];
      if (!finite(v) || !finite(limit)) throw new Error(`gates: ${file}: no number for info.render.${k}`);
      hard[k] = Math.max(hard[k] ?? 0, v > limit ? v - limit : 0);
    }
  }
  if (Object.keys(max).length && noRender.length === checks.length) throw new Error('gates: every --check reports info.render: null, so no budget was measured');
  for (const [k, v] of Object.entries(also)) { if (!finite(v)) throw new Error(`gates: --also ${k} must be a number`); hard[k] = v; }
  hard.invariants = [...inv].map(([name, ok]) => ({ name, ok }));
  return { hard, marginal, source: { files, checks: checks.map((c) => path.resolve(c)), max, also, ...(noRender.length ? { noRender } : {}) } };
}

/** Autopilot only: the gates must be exactly what their source files say now. */
export function gatesProblems(gates) {
  const src = gates?.source;
  if (!isObj(src) || !Array.isArray(src.checks)) return ['gates must come from `loop.mjs gates` (no source files listed)'];
  try {
    const again = buildGates({ checks: src.checks, max: src.max, also: src.also, marginal: gates.marginal });
    if (JSON.stringify(again) !== JSON.stringify(gates)) return ['gates do not match their source files: run `loop.mjs gates` again instead of editing the file'];
  } catch (e) { return [e.message]; }
  return [];
}

/** What an autopilot loop uses, per agent, in millions of new tokens (input not read from the cache, plus output) and
 *  minutes. Processed tokens also count cache reads: about 12–25 times the new tokens (measured 21 times over a whole
 *  four-round loop, the lead included).
 *  Round 1 builds from nothing: one build per builder (in parallel), plus a foundation pass when several builders share
 *  a page. Later rounds only fix a defect list: one fixer per owner touched. A lone builder fixes the whole list, so its
 *  fix round costs about as much as its first build; with several owners each fixer gets a share of the list.
 *  Every round adds the critics (focused, world-logic, regression judge: count each one) and the lead's own work.
 *  Calibration, new tokens from the agents' own usage records:
 *  - large, six builders and a foundation pass, round 1: each first build 0.28–0.37 M, 54–104 tool calls, about 90
 *    minutes in parallel; fix rounds: 0.16–0.24 M per fixer; critics and judge about 0.075 M each;
 *  - medium, one builder, three critics and a judge, four rounds: first build 0.38 M (23 min); fixes 0.26–0.51 M
 *    (14–16 min); each critic or judge 0.05–0.07 M; the lead about 0.09 M a round; loop 2.76 M new tokens, 58 M
 *    processed, 87 minutes.
 *  Small figures are scaled from medium; treat every figure as a range, not a promise. */
export const ESTIMATE = {
  small: { build: [0.1, 0.25], foundation: [0.04, 0.08], fix: [0.08, 0.25], critic: [0.04, 0.06], lead: [0.03, 0.08],
    buildMin: [10, 30], foundationMin: [5, 10], fixMin: [8, 20], verifyMin: [4, 10] },
  medium: { build: [0.25, 0.45], foundation: [0.08, 0.15], fix: [0.2, 0.5], critic: [0.05, 0.07], lead: [0.05, 0.12],
    buildMin: [20, 60], foundationMin: [8, 15], fixMin: [12, 30], verifyMin: [5, 15] },
  large: { build: [0.25, 0.4], foundation: [0.12, 0.2], fix: [0.1, 0.25], critic: [0.05, 0.08], lead: [0.08, 0.2],
    buildMin: [60, 100], foundationMin: [10, 20], fixMin: [25, 50], verifyMin: [15, 30] },
};
const PROCESSED = [12, 25];
export function estimate(scene, rounds, { builders = 1, critics = 4 } = {}) {
  const e = ESTIMATE[scene];
  if (!e) throw new Error('scene must be small, medium or large');
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error('max-rounds must be a whole number >= 1');
  if (!Number.isInteger(builders) || builders < 1) throw new Error('builders must be a whole number >= 1');
  if (!Number.isInteger(critics) || critics < 0) throw new Error('critics must be a whole number >= 0');
  const add = (...rs) => rs.reduce((a, r) => [a[0] + r[0], a[1] + r[1]], [0, 0]);
  const mul = (r, k) => [r[0] * k, r[1] * k];
  const shared = add(mul(e.critic, critics), e.lead);
  const first = add(mul(e.build, builders), builders > 1 ? e.foundation : [0, 0], shared);
  const later = add(mul(e.fix, builders), shared);
  const tokens = add(first, mul(later, rounds - 1));
  const firstMin = add(e.buildMin, builders > 1 ? e.foundationMin : [0, 0], e.verifyMin);
  const laterMin = add(e.fixMin, e.verifyMin);
  const minutesR = add(firstMin, mul(laterMin, rounds - 1));
  const r = ([a, b], d) => `${+a.toFixed(d)}–${+b.toFixed(d)}`;
  const newTokensM = r(tokens, 1), processedTokensM = r([tokens[0] * PROCESSED[0], tokens[1] * PROCESSED[1]], 0);
  const minutes = r(minutesR, 0);
  const split = rounds > 1 ? ` Round 1 builds from nothing (${r(first, 1)} million, ${r(firstMin, 0)} min); each later round fixes (${r(later, 1)} million, ${r(laterMin, 0)} min).` : '';
  return { scene, rounds, builders, critics, newTokensM, processedTokensM, minutes, firstRoundM: r(first, 1), laterRoundM: r(later, 1),
    text: `Autopilot on a ${scene} scene with ${builders} builder(s) and ${critics} critic(s), up to ${rounds} round(s), rough estimate: ${newTokensM} million new tokens (${processedTokensM} million processed, counting what is read again from the cache) and ${minutes} minutes.${split} It counts toward the usage limits of your plan. Manual rounds use one round at a time and stop for your notes.` };
}

/** The round to deliver or revert to. A round the regression judge rated `worse` is never the best while another
 *  round exists (in one run, with equal critic scores the newest round won the tie, so the script said "revert to round
 *  3", the very round the judge had just rejected). Passing rounds first; on equal scores a later round wins only if
 *  the judge rated it `better`, otherwise the earlier one is kept.
 *  Round 0 is the build the loop started from: when the judge compared round 1 with it and every round came out worse,
 *  it is what gets delivered (in a test run the judge preferred it to both rounds and the script still named round 1). */
export function bestRound(R) {
  if (!R.length) return null;
  const notWorse = R.filter((r) => r.judge !== 'worse');
  if (!notWorse.length && R[0].judge === 'worse') return { round: 0, wow: null, failing: [], judge: null };
  const pool0 = notWorse.length ? notWorse : R;
  const passing = pool0.filter((r) => !r.failing.filter((f) => !(r.marginal || []).includes(f)).length);
  const pool = passing.length ? passing : pool0;
  return pool.reduce((b, r) => ((r.wow ?? -1) > (b.wow ?? -1) || (r.wow === b.wow && r.round > b.round && r.judge === 'better') ? r : b));
}

/** The decision after the last recorded round. Returns { action: 'CONTINUE'|'STOP'|'ASK_USER', reason, best }. */
export function decide(state) {
  const o = { ...DEFAULTS, ...state.options }, R = state.rounds;
  if (!R.length) return { action: 'CONTINUE', reason: 'no round recorded yet', best: null };
  const last = R[R.length - 1], minutes = R.reduce((a, r) => a + (r.minutes || 0), 0);
  const best = bestRound(R);
  const severeCheap = (last.defects || []).filter((d) => d.severity >= o.severeAt && d.cheapFix !== false);
  // the same hard gate failing round after round: the fixer cannot solve it alone (or the gate is wrong) -> the user decides
  if (last.failing.length && R.length >= o.sameFailureAsk) {
    const prev = R.slice(-o.sameFailureAsk).map((r) => new Set(r.failing));
    const stuck = last.failing.filter((f) => prev.every((s) => s.has(f)));
    if (stuck.length) return { action: 'ASK_USER', reason: `hard gate failing ${o.sameFailureAsk} rounds in a row: ${stuck.join(', ')}`, best: best.round };
  }
  if (state.mode === 'manual') return { action: 'ASK_USER', reason: 'manual mode: show the round and wait for the user', best: best.round };
  if (last.judge === 'worse') {
    if (R.length >= o.maxRounds || minutes >= o.minutes) return { action: 'STOP', reason: `last round regressed and the budget is spent; deliver ${best.round === 0 ? 'round 0, the build the loop started from' : `round ${best.round}`}`, best: best.round };
    if (best.round === 0) return { action: 'CONTINUE', reason: 'the judge prefers the build the loop started from to every round: revert to it (round 0) and fix from there, smaller', best: 0, revertTo: 0 };
    if (best.round !== last.round) return { action: 'CONTINUE', reason: `regression judge preferred the previous build: revert to round ${best.round} (or revert only the regressed owner's files) and fix from there`, best: best.round, revertTo: best.round };
    return { action: 'CONTINUE', reason: 'regression judge preferred the previous build but no earlier round is better: partial revert of the regressed owner\'s files', best: best.round, revertTo: null };
  }
  if (R.length >= o.maxRounds) return { action: 'STOP', reason: `round cap reached (${o.maxRounds})`, best: best.round };
  if (minutes >= o.minutes) return { action: 'STOP', reason: `time budget used (${minutes} of ${o.minutes} min)`, best: best.round };
  if (!last.failing.length && !severeCheap.length && last.judge !== 'better' && R.length > 1)
    return { action: 'STOP', reason: 'gates pass, no severe cheap defect left, and the judge sees no gain', best: best.round };
  // plateau: the best score has not risen by `plateau` points over the last `patience` rounds
  const scored = R.filter((r) => r.wow !== null);
  if (scored.length > o.patience) {
    const before = Math.max(...scored.slice(0, -o.patience).map((r) => r.wow)), recent = Math.max(...scored.slice(-o.patience).map((r) => r.wow));
    if (recent < before + o.plateau && !last.failing.length) return { action: 'STOP', reason: `score plateau: best ${before} before, ${recent} in the last ${o.patience} rounds`, best: best.round };
  }
  return { action: 'CONTINUE', reason: last.failing.length ? `fix failing gates: ${last.failing.join(', ')}` : `${severeCheap.length} severe cheap defect(s) left`, best: best.round };
}

export function initState({ mode = 'autopilot', ...options } = {}) {
  if (mode !== 'autopilot' && mode !== 'manual') throw new Error(`mode must be autopilot or manual, not ${mode}`);
  const o = { ...DEFAULTS, ...options };
  for (const [k, v] of Object.entries(o)) if (!finite(v) || v < 0 || (k === 'maxRounds' && !(v >= 1)) || (k === 'minutes' && !(v > 0))) throw new Error(`${k} must be a positive number`);
  return { mode, options: o, rounds: [] };
}

export function recordRound(state, input) {
  const problems = inputProblems(input, state);
  if (problems.length) throw new Error(`round not recorded:\n  - ${problems.join('\n  - ')}`);
  const { round, gates, critics, judge = null, minutes = 0, note = '' } = input;
  const failing = failingGates(gates.hard), marginal = (gates.marginal || []).filter((m) => failing.includes(m));
  const r = { round: round ?? state.rounds.length + 1, checks: gateNames(gates.hard), failing, marginal, warn: gates.warn ?? 0, wow: critics ? critics.wow : null,
    defects: critics ? critics.defects : [], judge, minutes, note };
  state.rounds = state.rounds.filter((x) => x.round !== r.round).concat(r).sort((a, b) => a.round - b.round);
  return state;
}

// ---- CLI ----
// Real paths are compared: through a symlink or a folder with a space the plain comparison fails, and a script that does
// nothing exits 0, which means CONTINUE.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [cmd, ...rest] = process.argv.slice(2), f = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) { const k = rest[i].slice(2); f[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; }
  const list = (k) => process.argv.slice(3).reduce((a, x, i, all) => (x === `--${k}` && all[i + 1] ? a.concat(all[i + 1].split(',')) : a), []);
  const pairs = (k) => Object.fromEntries(list(k).map((x) => { const [n, v] = x.split('='); return [n, Number(v)]; }));
  const file = f.file || 'LOOP.json', now = Date.now();
  const seal = (s) => { const { seal: _, ...rest } = s; return sha(`loop.mjs ${JSON.stringify(rest)}`); };
  const save = (s) => writeFileSync(file, JSON.stringify({ ...s, seal: seal(s) }, null, 2) + '\n');
  const load = () => {
    const s = JSON.parse(readFileSync(file, 'utf8'));
    if (s.seal !== seal(s)) throw new Error(`${file} was changed outside loop.mjs (or is from an older version): tell the user; start again with init --force only after they agree`);
    initState({ mode: s.mode, ...s.options }); delete s.seal; return s;
  };
  const num = (k, d) => (f[k] != null ? Number(f[k]) : d);
  const rd = (k) => { if (f[k] == null) return undefined; return JSON.parse(readFileSync(f[k], 'utf8')); };
  const quote = (k) => (typeof f[k] === 'string' && f[k].trim().length > 1 ? f[k].trim() : null);
  try {
    if (cmd === 'estimate') {
      console.log(estimate(f.scene, num('max-rounds', DEFAULTS.maxRounds), { builders: num('builders', 1), critics: num('critics', 4) }).text);
      console.log('Show this to the user in their language, then end your turn and wait. A request for autopilot is not yet a yes to this.');
    } else if (cmd === 'init') {
      if (existsSync(file) && !f.force) throw new Error(`${file} exists (--force to reset)`);
      const s = initState({ mode: f.mode || 'manual', maxRounds: num('max-rounds', DEFAULTS.maxRounds), minutes: num('minutes', DEFAULTS.minutes), plateau: num('plateau', DEFAULTS.plateau), patience: num('patience', DEFAULTS.patience) });
      if (s.mode === 'autopilot') {
        if (f['max-rounds'] == null || f.minutes == null) throw new Error('autopilot needs --max-rounds and --minutes: the user agrees to both');
        const e = estimate(f.scene, s.options.maxRounds, { builders: num('builders', 1), critics: num('critics', 4) }), agreed = quote('agreed');
        if (!agreed) throw new Error(`autopilot needs --agreed "<the user's own words>", said after they saw the estimate. Not agreed yet: show it and end your turn.\n  ${e.text}`);
        s.agreement = { user: agreed, shown: e.text, minutesCap: s.options.minutes };
      }
      const briefFile = typeof f.brief === 'string' ? f.brief : 'SCENE-BRIEF.md';
      if (existsSync(briefFile)) {
        const sec = acceptanceSection(readFileSync(briefFile, 'utf8'));
        if (!sec && s.mode === 'autopilot') throw new Error(`${briefFile} has no acceptance section ("## 5. Acceptance criteria" with its checks): write the checks, each with why, before round 1`);
        if (sec) s.brief = { file: path.resolve(briefFile), sha256: sha(sec), text: sec };
      } else if (s.mode === 'autopilot') throw new Error(`autopilot needs the brief (${briefFile}, or --brief <file>) with its acceptance checks written before round 1`);
      save({ ...s, clock: now, status: 'running' }); console.log(`${file}: ${s.mode} loop initialised${s.agreement ? `; the user agreed: "${s.agreement.user}"` : ''}${s.brief ? `; acceptance checks of ${path.basename(s.brief.file)} recorded` : ''}`);
    } else if (cmd === 'gates') {
      const g = buildGates({ checks: list('check'), max: pairs('max'), also: pairs('also'), marginal: list('marginal') });
      writeFileSync(f.out || 'gates.json', JSON.stringify(g, null, 2) + '\n');
      console.log(`${f.out || 'gates.json'}: ${gateNames(g.hard).length} checks, failing [${failingGates(g.hard).join(', ')}]`);
    } else if (cmd === 'record') {
      const s = load(), gates = rd('gates'), auto = s.mode === 'autopilot', n = s.rounds.length + 1;
      if (s.status === 'asked') throw new Error('waiting for the user: ask, end your turn, then `resume --answer "..."`');
      if (s.status === 'stopped') throw new Error('the loop has stopped: hand over. More rounds need a new agreement (init --force)');
      if (f.round != null && Number(f.round) !== n) throw new Error(`the next round is ${n}; recorded rounds are not rewritten`);
      if (f.minutes != null && f.minutes !== true) throw new Error('--minutes is not taken from the command line: the script times the rounds');
      const bad = auto && isObj(gates) ? gatesProblems(gates) : [];
      if (bad.length) throw new Error(`round not recorded:\n  - ${bad.join('\n  - ')}`);
      // gates declared before the data: the acceptance section and the first round's budgets
      const changes = [];
      if (s.brief) {
        const sec = existsSync(s.brief.file) ? acceptanceSection(readFileSync(s.brief.file, 'utf8')) : null;
        if (!sec || sha(sec) !== s.brief.sha256) changes.push({ what: 'acceptance section', before: s.brief.text, after: sec ?? '(missing)' });
      }
      const limits = isObj(gates?.source?.max) ? gates.source.max : {};
      for (const l of loosenedLimits(s.limits, limits)) changes.push({ what: `budget ${l.name}`, before: l.from, after: l.to });
      const okd = quote('gates-changed');
      if (changes.length && auto && !okd) throw new Error(`round not recorded: gates changed after the data came in (${changes.map((c) => c.what + (typeof c.before === 'number' ? ` ${c.before} → ${c.after}` : '')).join('; ')}). A gate is not lowered to pass: fix the scene, or ask the user, show the change and why, end your turn, and record with --gates-changed "<their words>"`);
      if (changes.length) {
        s.gateChanges = [...(s.gateChanges || []), ...changes.map((c) => ({ round: n, ...c, user: okd ?? null }))];
        if (s.brief) { const sec = existsSync(s.brief.file) ? acceptanceSection(readFileSync(s.brief.file, 'utf8')) : null; if (sec) s.brief = { ...s.brief, sha256: sha(sec), text: sec }; }
        if (!okd) console.log(`WARNING: gates changed since they were declared (${changes.map((c) => c.what).join('; ')}): show the change and its reason to the user in this round`);
      }
      // a budget seen for the first time becomes its baseline; an agreed change moves the baseline
      s.limits = changes.length ? { ...(s.limits || {}), ...limits } : { ...limits, ...(s.limits || {}) };
      recordRound(s, { round: n, gates, critics: rd('critics'), judge: f.judge ?? null, minutes: Math.round((now - s.clock) / 6000) / 10, note: f.note || '' });
      s.clock = now; s.status = 'recorded';
      save(s); const r = s.rounds.at(-1); r.typed = Object.keys(gates.source?.also ?? {}); save(s);
      console.log(`round ${r.round}: wow ${r.wow ?? '-'}, failing [${r.failing.join(', ')}], judge ${r.judge ?? '-'}, ${r.minutes} min${r.typed.length ? `; typed by hand, not read from the page: ${r.typed.join(', ')}` : ''}`);
    } else if (cmd === 'decide') {
      const s = load(), d = decide(s); s.status = { CONTINUE: 'running', STOP: 'stopped', ASK_USER: 'asked' }[d.action]; save(s);
      console.log(`${d.action}: ${d.reason}${d.best != null ? ` (best: round ${d.best})` : ''}`);
      process.exitCode = d.action === 'CONTINUE' ? 0 : d.action === 'STOP' ? 10 : 20;
    } else if (cmd === 'resume') {
      const s = load(), answer = quote('answer');
      if (s.status !== 'asked') throw new Error('resume is for a loop that asked the user');
      if (!answer) throw new Error('resume needs --answer "<what the user said>"');
      s.answers = [...(s.answers || []), answer];
      for (const c of list('drop')) { if (!s.rounds.some((r) => r.checks.includes(c))) throw new Error(`--drop names an unknown check: ${c}`); s.droppedByUser = [...(s.droppedByUser || []), c]; }
      s.status = 'running'; s.clock = now; save(s); console.log('resumed');
    } else if (cmd === 'show') {
      const s = load(); console.log(`mode ${s.mode}, cap ${s.options.maxRounds} rounds / ${s.options.minutes} min${s.agreement ? `, agreed: "${s.agreement.user}"` : ''}`);
      for (const c of s.gateChanges || []) console.log(`gate change before round ${c.round}: ${c.what}${typeof c.before === 'number' ? ` ${c.before} → ${c.after}` : ''}; user: ${c.user ? `"${c.user}"` : 'not asked (manual round)'}`);
      for (const r of s.rounds) console.log(`round ${r.round}\twow ${r.wow ?? '-'}\tjudge ${r.judge ?? '-'}\tchecks ${r.checks.length}\tfailing ${r.failing.length}\t${r.minutes} min\t${r.note}${r.typed?.length ? `\t(typed by hand: ${r.typed.join(', ')})` : ''}`);
    } else throw new Error('usage: node loop.mjs estimate|init|gates|record|decide|resume|show [options]');
  } catch (e) { console.error(`loop.mjs: ${e.message}`); process.exitCode = 2; }
}
