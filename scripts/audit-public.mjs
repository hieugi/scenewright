#!/usr/bin/env node
// init-project: audit-public project-owned (based on v1): this project keeps its own rules and tests
// Publication audit: fails on files and personal or machine details that must never be published. Paths marked
// export-ignore in .gitattributes are not published and not checked.
//
//   node scripts/audit-public.mjs --export        files `git archive HEAD` would publish (CI on the source, before pushing)
//   node scripts/audit-public.mjs --dir <tree>    every file of an exported tree (scripts/export-public.mjs, public CI)
//   add --json for machine-readable output
//
// Path rules are a second net under export-ignore (a forgotten attribute or a renamed folder is still caught).
// Content rules look for home paths, LAN addresses, e-mail addresses, private keys, secret-looking assignments and
// names that must not be published. Those names live in scripts/private/public-rules.json (export-ignored), never
// here. The current machine's details (home folder, user and host name, git identity) are read at run time.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Built from fragments so this file does not match its own rules.
const j = (...parts) => parts.join('');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const PATH_RULES = [
  { id: 'local-instructions', re: /(^|\/)CLAUDE(\.local)?\.md$/ },
  { id: 'internal-docs', re: new RegExp(j('^docs/ai', '-context/')) },
  { id: 'project-init', re: /(^|\/)project-init\.ya?ml$/ },
  { id: 'private-dir', re: /(^|\/)scripts\/private\// },
  { id: 'env-file', re: /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]+)?$/ },
  { id: 'test-workspace', re: /(^|\/)[a-z]+-workspace\// },
  { id: 'scratch', re: /(^|\/)(scratch\/|review\.html$)/ },
  { id: 'local-demo', re: /^demos\/local\// },
  {
    id: 'eval-input-file',
    re: /^plugin\/[^/]+\/skills\/[^/]+\/evals\/[^/]+\/files\//,
    allow: /^plugin\/[^/]+\/skills\/scenewright-procedural\/evals\/[^/]+\/files\/index\.html$/,
  },
];

export const BASE_CONTENT_RULES = [
  { id: 'home-path', re: /(?<![\w.])\/(home|Users)\/[A-Za-z_][\w.-]*\//g },
  { id: 'lan-ip', re: /\b(192\.168|10\.\d{1,3}|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g },
  {
    id: 'email',
    re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    allow: /^(noreply@|[^@]+@users\.noreply\.github\.com$|[^@]+@example\.(com|org|net)$)/i,
  },
  { id: 'private-key', re: new RegExp(j('-----BEGIN [A-Z ]*PRIV', 'ATE KEY-----'), 'g') },
  {
    id: 'secret-assignment',
    re: /\b(secret|token|api[_-]?key|passw(or)?d)\w*["']?\s*[:=]\s*["'][A-Za-z0-9_\-/+=.]{20,}["']/gi,
  },
];

export function bannedNameRule(names) {
  return names.length ? [{ id: 'banned-name', re: new RegExp(names.map(escapeRe).join('|'), 'gi') }] : [];
}

function readJson(file) { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } }

// Rules for a root: base rules + names from scripts/private/public-rules.json (when present).
export function loadRules(root = process.cwd(), { requirePrivate = false } = {}) {
  const priv = readJson(path.join(root, 'scripts/private/public-rules.json'));
  if (requirePrivate && !priv && existsSync(path.join(root, '.git'))) {
    console.warn('audit-public: no scripts/private/public-rules.json (banned names not checked)');
  }
  return { pathRules: PATH_RULES, contentRules: [...BASE_CONTENT_RULES, ...bannedNameRule((priv && priv.bannedNames) || [])] };
}

// Details of the machine running the audit; skipped on CI runners, where they are generic ("runner").
export function machineRules(env = process.env) {
  if (env.CI) return [];
  const values = new Set();
  const add = (v) => { if (v && String(v).trim().length >= 4) values.add(String(v).trim()); };
  add(os.homedir());
  try { add(os.userInfo().username); } catch { /* no user info */ }
  add(os.hostname());
  for (const key of ['user.email', 'user.name']) {
    try { add(execFileSync('git', ['config', key], { encoding: 'utf8' })); } catch { /* not set */ }
  }
  if (values.size === 0) return [];
  return [{ id: 'this-machine', re: new RegExp([...values].map(escapeRe).join('|'), 'g') }];
}

export function auditPath(p, pathRules = PATH_RULES) {
  return pathRules.filter((r) => r.re.test(p) && !(r.allow && r.allow.test(p))).map((r) => r.id);
}

export function auditText(text, rules = BASE_CONTENT_RULES) {
  const findings = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      for (const m of lines[i].matchAll(rule.re)) {
        if (rule.allow && rule.allow.test(m[0])) continue;
        findings.push({ line: i + 1, rule: rule.id, match: m[0] });
      }
    }
  }
  return findings;
}

// Show enough to find the spot, not enough to republish a secret in a CI log.
function mask(s) { return s.length <= 8 ? s : `${s.slice(0, 4)}…${s.slice(-3)}`; }

// Files `git archive HEAD` would publish: tracked files whose export-ignore attribute is not set.
export function exportFiles(cwd = process.cwd()) {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf8' }).split('\0').filter(Boolean);
  if (!files.length) return [];
  const out = execFileSync('git', ['check-attr', '-z', 'export-ignore', '--stdin'], { cwd, input: files.join('\0'), encoding: 'utf8' }).split('\0');
  const ignored = new Set();
  for (let i = 0; i + 2 < out.length; i += 3) if (out[i + 2] === 'set') ignored.add(out[i]);
  return files.filter((f) => !ignored.has(f));
}

export function dirFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else if (e.isFile()) out.push(r);
    }
  };
  walk(dir, '');
  return out;
}

export function audit({ root, files, rulesRoot = root, env = process.env }) {
  const { pathRules, contentRules } = loadRules(rulesRoot, { requirePrivate: true });
  const rules = [...contentRules, ...machineRules(env)];
  const results = [];
  for (const f of files) {
    for (const rule of auditPath(f, pathRules)) results.push({ path: f, line: 0, rule, match: f });
    let buf;
    try {
      if (statSync(path.join(root, f)).size > 5e6) continue;
      buf = readFileSync(path.join(root, f));
    } catch { continue; } // deleted in the work tree
    if (buf.subarray(0, 8000).includes(0)) continue; // binary
    for (const r of auditText(buf.toString('utf8'), rules)) results.push({ path: f, ...r });
  }
  return results;
}

export function auditRepo({ cwd = process.cwd(), env = process.env } = {}) {
  return audit({ root: cwd, files: exportFiles(cwd), env });
}

export function report(results, count, json = false) {
  if (json) console.log(JSON.stringify(results.map((r) => ({ ...r, match: mask(r.match) })), null, 2));
  else if (results.length === 0) console.log(`audit-public: ok (${count} files)`);
  else {
    for (const r of results) console.log(`${r.path}${r.line ? `:${r.line}` : ''}  ${r.rule}  ${mask(r.match)}`);
    console.log(`audit-public: ${results.length} finding(s)`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const di = args.indexOf('--dir');
  let root; let files; let rulesRoot;
  if (di >= 0) {
    root = path.resolve(args[di + 1]);
    files = dirFiles(root);
    const ri = args.indexOf('--rules');
    rulesRoot = ri >= 0 ? path.resolve(args[ri + 1]) : root;
  } else if (args.includes('--export')) {
    root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    files = exportFiles(root);
    rulesRoot = root;
  } else {
    console.error('usage: audit-public.mjs --export | --dir <exported tree> [--rules <source repo>] [--json]');
    process.exit(2);
  }
  const results = audit({ root, files, rulesRoot });
  report(results, files.length, args.includes('--json'));
  process.exit(results.length ? 1 : 0);
}
