// Static GLSL lint, no browser (references/verify-gates.md §8): reversed smoothstep / clamp ranges, pow of a negative
// literal, sine hashes. Rules and where GLSL is found: lib/glsl-lint-core.mjs.
//
//   node glsl-lint.mjs <file or dir> [more ...] [--json] [--errors-only]
//
// Directories are walked (skipping node_modules, .git, dot folders and eval input files, evals/*/files/). Exit 0 when
// there is no error (warnings are printed), 1 when there is at least one error, 2 on usage error.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { lintFile } from './lib/glsl-lint-core.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json'), errorsOnly = args.includes('--errors-only');
const roots = args.filter((a) => !a.startsWith('--'));
if (!roots.length) { console.error('usage: node glsl-lint.mjs <file or dir> [...] [--json] [--errors-only]'); process.exit(2); }

const EXT = /\.(?:glsl|frag|vert|vs|fs|comp|m?js|html?|md)$/i;
function* walk(p) {
  const st = statSync(p);
  if (st.isFile()) { yield p; return; }
  for (const name of readdirSync(p)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const q = path.join(p, name);
    if (/[\\/]evals[\\/][^\\/]+[\\/]files$/.test(q)) continue;
    if (statSync(q).isDirectory()) yield* walk(q);
    else if (EXT.test(name)) yield q;
  }
}

const findings = [];
for (const r of roots) for (const f of walk(r)) {
  for (const x of lintFile(readFileSync(f, 'utf8'), f)) if (!errorsOnly || x.severity === 'error') findings.push({ file: f, ...x });
}
const errors = findings.filter((x) => x.severity === 'error').length;
if (json) console.log(JSON.stringify({ errors, warnings: findings.length - errors, findings }, null, 1));
else {
  for (const x of findings) console.log(`${x.file}:${x.line}:${x.col}  ${x.severity}  ${x.rule}  ${x.msg}`);
  console.log(`${errors} error(s), ${findings.length - errors} warning(s)`);
}
process.exit(errors ? 1 : 0);
