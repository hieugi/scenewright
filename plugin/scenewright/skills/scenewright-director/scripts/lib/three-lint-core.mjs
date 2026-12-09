// three-lint-disable-file (this file holds the patterns it looks for)
// Static Three.js API lint, no browser: code written from memory mixes releases, and each rule here is an API that was
// removed, renamed or never worked the way it reads. Every rule names the release where it changed and is judged against
// the release the page pins (importmap, CDN URL or package.json), so a page pinned to r170 is not told to use an API
// that arrives in r183, and `--target` shows what breaks before an upgrade.
//
// Severity: "error" = does not work at the pinned release (removed, does not resolve, cannot run under that renderer);
// "warning" = works but wrong in effect (passes in the wrong order, a setting that is undone) or deprecated at the pinned
// release; "note" = fine at the pinned release, changes at the target release.
//
// Rule list adapted from the "Common Mistakes" sections of threejs-skills (CloudAI-X, MIT,
// https://github.com/CloudAI-X/threejs-skills); release numbers checked against the three.js changelog. Code is newly
// written for scenewright.

/** A pinned release from text: 0.170.0 → 170. Looks for three@0.x, "three": "^0.x", three/r170. */
export function pinnedRelease(text) {
  const m = text.match(/three@\^?~?0\.(\d{2,3})(?:\.\d+)?/) || text.match(/"three"\s*:\s*"[\^~]?0\.(\d{2,3})/) || text.match(/three\.js\/r(\d{2,3})\b/);
  return m ? Number(m[1]) : null;
}

/** Blank JS comments (keeping line breaks and strings: import paths live in strings, and a string may hold slash-star). */
export function stripComments(code) {
  let out = '', i = 0, q = null;
  while (i < code.length) {
    const c = code[i], n = code[i + 1];
    if (q) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === q) q = null; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; out += c; i++; continue; }
    if (c === '/' && n === '/' && code[i - 1] !== ':') { while (i < code.length && code[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') { const e = code.indexOf('*/', i + 2), end = e < 0 ? code.length : e + 2; out += code.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    out += c; i++;
  }
  return out;
}
const strip = stripComments;

// line rules: one match per line. removed / deprecated: release numbers; always: severity whatever the release.
export const RULES = [
  { id: 'three-script-build', re: /<script[^>]+src\s*=\s*["'][^"']*\/three(?:\.min)?\.js["']/, removed: 161,
    msg: 'build/three.js and three.min.js were removed: load three as an ES module behind an import map' },
  { id: 'examples-jsm-path', re: /["'`]three\/examples\/jsm\//, always: 'warning',
    msg: 'import addons as "three/addons/..." (the import map maps three/addons/; three/examples/jsm/ does not resolve there)' },
  { id: 'output-encoding', re: /\.outputEncoding\b|\bsRGBEncoding\b|\bLinearEncoding\b|\.encoding\s*=(?!=)/, removed: 162,
    msg: 'the encoding API is gone: renderer.outputColorSpace / texture.colorSpace = THREE.SRGBColorSpace (output already defaults to sRGB)' },
  { id: 'legacy-lights', re: /\b(?:physicallyCorrectLights|useLegacyLights)\b/, removed: 165,
    msg: 'light units are always physical: delete the switch and give point and spot lights intensities in candela' },
  { id: 'shader-extension-flags', re: /extensions\s*:\s*\{[^}]*\b(?:derivatives|fragDepth|drawBuffers|shaderTextureLOD)\b/, removed: 163,
    msg: 'WebGL 1 extension flags are ignored: GLSL ES 3.00 has dFdx, gl_FragDepth and textureLod built in' },
  { id: 'smaa-size-args', re: /new\s+SMAAPass\s*\(\s*[^)\s]/, removed: 175,
    msg: 'SMAAPass takes no size: the composer sizes it' },
  { id: 'rgbe-loader', re: /\bRGBELoader\b/, deprecated: 180, msg: 'RGBELoader was renamed HDRLoader (three/addons/loaders/HDRLoader.js)' },
  { id: 'pcf-soft-shadows', re: /\bPCFSoftShadowMap\b/, deprecated: 182, msg: 'PCFSoftShadowMap is deprecated and falls back to PCFShadowMap, which is already soft' },
  { id: 'clock', re: /new\s+(?:THREE\.)?Clock\s*\(/, deprecated: 183, msg: 'Clock is deprecated: new THREE.Timer(), timer.connect(document), timer.update() once per frame' },
  { id: 'gamma-correction-pass', re: /\bGammaCorrectionShader\b/, always: 'warning',
    msg: 'end the composer with OutputPass: it applies tone mapping, exposure and the output colour space; the gamma shader only the sRGB curve' },
  { id: 'bloom-half-res', re: /new\s+UnrealBloomPass\s*\(\s*new\s+(?:THREE\.)?Vector2\s*\([^)]*\/\s*2/, always: 'warning',
    msg: 'addPass resizes UnrealBloomPass to the composer size, so a half-size resolution here is undone; size a separate composer instead' },
  { id: 'nodes-import', re: /["'`]three\/nodes["'`]/, always: 'error', msg: 'three/nodes does not exist: TSL from three/tsl, node materials from three/webgpu' },
];

// whole-page rules: they need what else the page does (renderer, composer), so they run on the joined files of a page.
function pageRules(files) {
  const out = [], all = files.map((f) => f.code).join('\n');
  const webgpu = /\bWebGPURenderer\b/.test(all);
  const at = (re) => { for (const f of files) { const lines = f.code.split('\n'); for (let i = 0; i < lines.length; i++) if (re.test(lines[i])) return { file: f.name, line: i + 1 }; } return null; };
  if (webgpu) {
    const g = at(/\b(?:ShaderMaterial|RawShaderMaterial)\b|\.onBeforeCompile\s*=/);
    if (g) out.push({ ...g, rule: 'glsl-under-webgpu', severity: 'error', msg: 'ShaderMaterial, RawShaderMaterial and onBeforeCompile do not run under WebGPURenderer: write node materials in TSL, or keep WebGLRenderer (scenewright-procedural threejs.md §11)' });
    const c = at(/\bEffectComposer\b/);
    if (c) out.push({ ...c, rule: 'composer-under-webgpu', severity: 'error', msg: 'EffectComposer passes run only under WebGLRenderer; WebGPURenderer uses node post-processing' });
  }
  // pass order: FXAA after OutputPass (needs sRGB input), SMAA before it (linear)
  for (const f of files) {
    const lines = f.code.split('\n'), passes = [];
    lines.forEach((l, i) => { for (const m of l.matchAll(/addPass\s*\(\s*([^)]*)\)/g)) passes.push({ arg: m[1], line: i + 1 }); });
    const out_ = passes.findIndex((p) => /output/i.test(p.arg));
    if (out_ < 0) continue;
    passes.forEach((p, i) => {
      if (/fxaa/i.test(p.arg) && i < out_) out.push({ file: f.name, line: p.line, rule: 'fxaa-before-output', severity: 'warning', msg: 'FXAA needs sRGB input: add it after OutputPass' });
      if (/smaa/i.test(p.arg) && i > out_) out.push({ file: f.name, line: p.line, rule: 'smaa-after-output', severity: 'warning', msg: 'SMAA works in linear space: add it before OutputPass' });
    });
  }
  // render counters reset at the start of every render call: with a composer, read them after the scene pass
  if (/info\.render\.(?:calls|triangles)/.test(all) && /composer\w*\.render\s*\(/i.test(all) && !/info\.autoReset\s*=\s*false/.test(all)) {
    const r = at(/info\.render\.(?:calls|triangles)/);
    out.push({ ...r, rule: 'info-after-post', severity: 'warning', msg: 'with a composer, renderer.info is reset by every pass: read it right after the scene pass, or set info.autoReset = false and call info.reset() once per frame (conventions.md §3)' });
  }
  if (/info\.autoReset\s*=\s*false/.test(all) && !/info\.reset\s*\(/.test(all)) {
    out.push({ ...at(/info\.autoReset\s*=\s*false/), rule: 'info-never-reset', severity: 'warning', msg: 'info.autoReset = false and no info.reset(): the counters grow forever' });
  }
  return out;
}

const severityAt = (rule, release) => {
  if (rule.always) return rule.always;
  if (rule.removed) return release >= rule.removed ? 'error' : 'note';
  if (rule.deprecated) return release >= rule.deprecated ? 'warning' : 'note';
  return 'warning';
};

/**
 * Lint the files of one page: [{ name, code }]. `release` = pinned release (null: read from the files, else 186);
 * `target` = a release to upgrade to (rules that change by then are reported at the target's severity, marked).
 */
export function lintPage(files, { release = null, target = null } = {}) {
  files = files.filter((f) => !/three-lint-disable-file/.test(f.code));
  const pinned = release ?? files.map((f) => pinnedRelease(f.code)).find((r) => r != null) ?? null;
  const at = pinned ?? 186, out = [];
  for (const f of files) {
    const lines = strip(f.code).split('\n');
    for (const rule of RULES) {
      for (let i = 0; i < lines.length; i++) {
        if (!rule.re.test(lines[i])) continue;
        let sev = severityAt(rule, at), upgrade = false;
        if (target && sev === 'note') { const s = severityAt(rule, target); if (s !== 'note') { sev = s; upgrade = true; } }
        const when = rule.removed ? `removed in r${rule.removed}` : rule.deprecated ? `deprecated in r${rule.deprecated}` : '';
        out.push({ file: f.name, line: i + 1, rule: rule.id, severity: sev, msg: rule.msg + (when ? ` (${when}${upgrade ? `; breaks on the upgrade to r${target}` : ''})` : '') });
      }
    }
  }
  out.push(...pageRules(files.map((f) => ({ ...f, code: strip(f.code) }))));
  const usesThree = files.some((f) => /from\s+["']three(?:\/[\w/.-]*)?["']|["']three["']\s*:|three@\d|\bTHREE\.\w/.test(f.code));
  return { pinned, usesThree, assumed: pinned == null && usesThree ? at : null, findings: out };
}
