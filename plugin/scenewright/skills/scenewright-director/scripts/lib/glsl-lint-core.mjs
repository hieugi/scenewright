// Static GLSL lint: finds constructs the GLSL ES spec leaves undefined, or that draw differently between GPUs, without
// a browser. It complements glsl-check.mjs (which compiles and runs shaders in headless WebGL2): a compiler accepts all of
// these, and software rendering often draws a plausible pixel where a real GPU does not.
//
// Rules (each finding: { rule, severity, line, col, text, msg }):
//   reversed-range  error    smoothstep(e0, e1, x) with literal e0 >= e1, clamp(x, lo, hi) with literal lo > hi:
//                            undefined by the GLSL ES 3.00 spec (§8.3). Write 1.0 - smoothstep(e1, e0, x).
//   pow-negative    error    pow() of a negative literal: undefined for x < 0, even for an even exponent. Multiply.
//   sine-hash       warning  fract(sin(...) * 43758.5453)-style hash: the pattern depends on the GPU's sin precision
//                            and turns to blocks at large inputs under mediump. Use an integer hash (PCG).
// Rules adapted from shader-skills (Gökay Aydoğan, MIT, https://github.com/gokayfem/shader-skills),
// skills/shader-art-coding/scripts/glsl_tools.py (check): sine hash and literal smoothstep edge checks. Code is the suite's own.
//
// Where GLSL is found: whole .glsl/.frag/.vert/.vs/.fs/.comp files; ```glsl fences in Markdown (and GLSL template
// literals inside ```js / ```html fences); in .js/.mjs/.html, template literals that look like GLSL and
// <script type="x-shader/..."> blocks. Plain JavaScript (a JS smoothstep helper) is not linted.

const NUM = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?`;
const GLSL_HINT = /\b(?:vec[234]|mat[234]|uniform|varying|gl_FragColor|gl_Position|gl_FragCoord|sampler2D|void\s+main|precision\s+(?:high|medium|low)p)\b/;
const GLSL_EXT = /\.(?:glsl|frag|vert|vs|fs|comp)$/i;

/** Replace comments with spaces, keeping line breaks and columns. */
export function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (m) => m.replace(/[^\n]/g, ' '));
}

function lineCol(code, index) {
  const before = code.slice(0, index);
  const line = before.split('\n').length;
  return { line, col: index - before.lastIndexOf('\n') };
}

/** Lint one GLSL source. `lineOffset` is added to line numbers (where the source starts in its file). */
export function lintGlsl(source, lineOffset = 0) {
  const code = stripComments(source);
  const out = [];
  const add = (rule, severity, index, text, msg) => {
    const { line, col } = lineCol(code, index);
    out.push({ rule, severity, line: line + lineOffset, col, text, msg });
  };
  for (const m of code.matchAll(new RegExp(String.raw`\bsmoothstep\s*\(\s*(${NUM})\s*,\s*(${NUM})\s*,`, 'g'))) {
    const e0 = Number(m[1]), e1 = Number(m[2]);
    if (e0 >= e1) add('reversed-range', 'error', m.index, m[0],
      `smoothstep edges ${m[1]}, ${m[2]} must increase (undefined when edge0 >= edge1): write 1.0 - smoothstep(${m[2]}, ${m[1]}, x)`);
  }
  // clamp(x, lo, hi): x may contain calls and commas, so find the last two top-level arguments by walking parentheses
  for (const m of code.matchAll(/\bclamp\s*\(/g)) {
    const args = topLevelArgs(code, m.index + m[0].length);
    if (!args || args.length !== 3) continue;
    const lo = args[1].trim(), hi = args[2].trim();
    if (new RegExp(`^${NUM}$`).test(lo) && new RegExp(`^${NUM}$`).test(hi) && Number(lo) > Number(hi))
      add('reversed-range', 'error', m.index, `clamp(..., ${lo}, ${hi})`, `clamp bounds ${lo} > ${hi} (undefined when minVal > maxVal)`);
  }
  for (const m of code.matchAll(new RegExp(String.raw`\bpow\s*\(\s*-\s*(?:\d|\.\d)`, 'g')))
    add('pow-negative', 'error', m.index, m[0], 'pow() of a negative base is undefined; multiply instead (x * x)');
  const seen = new Set();
  for (const m of code.matchAll(/\bfract\s*\(\s*sin\s*\(|43758\.5453/g)) {
    const { line } = lineCol(code, m.index);
    if (seen.has(line)) continue; // one finding per line
    seen.add(line);
    add('sine-hash', 'warning', m.index, m[0], 'sine hash: the pattern differs between GPUs and breaks into blocks under mediump; use an integer (PCG) hash');
  }
  return out;
}

/** Split the arguments of a call whose '(' ends just before `start`; null when the parentheses do not close. */
function topLevelArgs(code, start) {
  const args = [];
  let depth = 0, cur = '';
  for (let i = start; i < code.length; i++) {
    const c = code[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') {
      if (depth === 0) { args.push(cur); return args; }
      depth--;
    } else if (c === ',' && depth === 0) { args.push(cur); cur = ''; continue; }
    cur += c;
  }
  return null;
}

/** Template literals of a JS source, with the line where each starts (1-based). Escapes and ${} are respected. */
export function templateLiterals(js) {
  const out = [];
  let i = 0;
  const n = js.length;
  const skipString = (q) => { i++; while (i < n && js[i] !== q) { if (js[i] === '\\') i++; if (js[i] === '\n') return; i++; } i++; };
  while (i < n) {
    const c = js[i];
    if (c === '/' && js[i + 1] === '/') { while (i < n && js[i] !== '\n') i++; continue; }
    if (c === '/' && js[i + 1] === '*') { const e = js.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'") { skipString(c); continue; }
    if (c === '`') {
      const start = i + 1;
      let body = '', depth = 0;
      i++;
      while (i < n) {
        if (js[i] === '\\') { body += js[i] + (js[i + 1] ?? ''); i += 2; continue; }
        if (depth === 0 && js[i] === '`') break;
        if (js[i] === '$' && js[i + 1] === '{') { depth++; body += '  '; i += 2; continue; }
        if (depth > 0 && js[i] === '}') { depth--; body += ' '; i++; continue; }
        body += depth > 0 ? (js[i] === '\n' ? '\n' : ' ') : js[i];
        i++;
      }
      out.push({ code: body, line: js.slice(0, start).split('\n').length });
      i++;
      continue;
    }
    i++;
  }
  return out;
}

/** GLSL sources in a file: [{ code, line }] where line is the 1-based line of the source's first character. */
export function extractGlsl(text, filename) {
  if (GLSL_EXT.test(filename)) return [{ code: text, line: 1 }];
  const out = [];
  if (/\.md$/i.test(filename)) {
    for (const m of text.matchAll(/^([ \t]*)```(\w*)[^\n]*\n([\s\S]*?)^\1```/gm)) {
      const lang = m[2].toLowerCase(), line = text.slice(0, m.index).split('\n').length + 1;
      if (lang === 'glsl' || lang === 'frag' || lang === 'vert') out.push({ code: m[3], line });
      else if (['js', 'javascript', 'mjs', 'html'].includes(lang))
        for (const s of extractGlsl(m[3], `fence.${lang === 'html' ? 'html' : 'js'}`)) out.push({ code: s.code, line: line + s.line - 1 });
    }
    return out;
  }
  if (/\.(?:m?js|html?)$/i.test(filename)) {
    for (const t of templateLiterals(text)) if (GLSL_HINT.test(t.code)) out.push(t);
    if (/\.html?$/i.test(filename))
      for (const m of text.matchAll(/<script[^>]*type\s*=\s*["']x-shader\/[^"']*["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        const start = m.index + m[0].indexOf('>') + 1;
        out.push({ code: m[1], line: text.slice(0, start).split('\n').length });
      }
  }
  return out;
}

/** Lint every GLSL source in one file. */
export function lintFile(text, filename) {
  return extractGlsl(text, filename).flatMap((s) => lintGlsl(s.code, s.line - 1));
}
