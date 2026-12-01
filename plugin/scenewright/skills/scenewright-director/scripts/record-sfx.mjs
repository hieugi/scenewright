// Record a page's sound effects by pressing its buttons: captures raw PCM from Web Audio, exports WAV + metrics.
// Usage: node record-sfx.mjs <file.html> <out_dir>
// How: before the page runs, patch AudioNode.prototype.connect so any node connected to ctx.destination is also connected
// to a ScriptProcessor that records samples (its own output is muted). No speakers needed; works in headless Chromium.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');
const [file, out] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const SOUNDS = [ // name, button-label regex (matches English and Vietnamese labels), record time (s), takes (variants)
  ['jump', /nh[ảa]y|jump/i, 1.2, 3], ['coin', /xu|coin/i, 1.2, 3], ['hit', /tr[úu]ng|đòn|hit|hurt|damage/i, 1.2, 4],
  ['explosion', /n[ổo]|explo|boom/i, 4, 2], ['footstep', /b[ướu]ớ?c|ch[âa]n|step|foot|grass/i, 1.0, 4], ['rain', /m[ưu]a|rain/i, 10, 1]];
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] });
const p = await b.newPage(); const errs = [];
p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await p.addInitScript(() => {
  const orig = AudioNode.prototype.connect; const recs = new Map(); window.__rec = { on: false, L: [], R: [], sr: 0, ctxs: 0 };
  AudioNode.prototype.connect = function (dest, ...rest) {
    const r = orig.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode) {
      const ctx = this.context; let sp = recs.get(ctx);
      if (!sp) {
        sp = ctx.createScriptProcessor(4096, 2, 2); const mute = ctx.createGain(); mute.gain.value = 0;
        orig.call(sp, mute); orig.call(mute, ctx.destination); window.__rec.sr = ctx.sampleRate; window.__rec.ctxs++;
        sp.onaudioprocess = (e) => { if (!window.__rec.on) return; const ib = e.inputBuffer;
          window.__rec.L.push(new Float32Array(ib.getChannelData(0))); window.__rec.R.push(new Float32Array(ib.numberOfChannels > 1 ? ib.getChannelData(1) : ib.getChannelData(0))); };
        recs.set(ctx, sp);
      }
      orig.call(this, sp);
    }
    return r;
  };
});
await p.goto('file://' + path.resolve(file)); await p.waitForTimeout(1500);
const buttons = await p.$$eval('button, [role=button], input[type=button]', els => els.map((e, i) => {
  const own = (e.innerText || e.value || e.getAttribute('aria-label') || e.title || '').trim(); let ctx = own, a = e.parentElement;
  // text of the enclosing element (walk up until there is more text), to identify generic buttons such as "Play"
  let near = null;
  for (let k = 0; k < 7 && a; k++, a = a.parentElement) {
    const ds = a.dataset || {}, named = ds.sound || ds.sfx || ds.name || ds.key;
    if (named) { ctx = named; near = null; break; }
    const h = a.querySelector('h1,h2,h3,h4,h5,legend,.title,.name');
    if (h && a.querySelectorAll('h1,h2,h3,h4,h5,legend,.title,.name').length === 1) { ctx = (h.innerText || '').trim(); near = null; break; }
    if (!near) { const t = (a.innerText || '').trim(); if (t.length > own.length + 2) near = t.slice(0, 80); }
  }
  if (near && ctx === own) ctx = near;
  return { i, text: own, ctx: (e.dataset && (e.dataset.sound || e.dataset.sfx)) || ctx };
}));
// labels of variant/utility buttons to skip (English and Vietnamese)
const VARIANT = /\b5\b|liền|nhỏ|xa\b|liên tục|tải|download|stop|dừng|tắt|loop all|copy|sao chép/i;
const pick = (re) => buttons.find(x => re.test(x.text) && !VARIANT.test(x.text)) || buttons.find(x => re.test(x.ctx) && !VARIANT.test(x.text));
const loc = (i) => p.locator('button, [role=button], input[type=button]').nth(i);
const ensureAudio = async () => { await p.mouse.click(5, 5); await p.waitForTimeout(300); };
await ensureAudio();
const start = () => p.evaluate(() => { window.__rec.L = []; window.__rec.R = []; window.__rec.on = true; });
const stop = () => p.evaluate(() => { window.__rec.on = false; const cat = a => { const n = a.reduce((s, x) => s + x.length, 0), o = new Float32Array(n); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return Array.from(o); };
  return { sr: window.__rec.sr, L: cat(window.__rec.L), R: cat(window.__rec.R) }; });
const wav = (L, R, sr) => { const n = L.length, ab = Buffer.alloc(44 + n * 4), s = (o, t) => ab.write(t, o, 'ascii');
  s(0, 'RIFF'); ab.writeUInt32LE(36 + n * 4, 4); s(8, 'WAVE'); s(12, 'fmt '); ab.writeUInt32LE(16, 16); ab.writeUInt16LE(1, 20); ab.writeUInt16LE(2, 22);
  ab.writeUInt32LE(sr, 24); ab.writeUInt32LE(sr * 4, 28); ab.writeUInt16LE(4, 32); ab.writeUInt16LE(16, 34); s(36, 'data'); ab.writeUInt32LE(n * 4, 40);
  for (let i = 0, o = 44; i < n; i++, o += 4) { ab.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), o); ab.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), o + 2); } return ab; };
const db = x => x > 0 ? 20 * Math.log10(x) : -200;
function metrics(L, R, sr) {
  const n = L.length, m = new Float32Array(n); let pk = 0; for (let i = 0; i < n; i++) { m[i] = (L[i] + R[i]) / 2; pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i])); }
  const thr = Math.max(pk * 0.01, 1e-4); let a = 0, z = n - 1; while (a < n && Math.abs(m[a]) < thr) a++; while (z > a && Math.abs(m[z]) < thr) z--; // -40 dB below peak
  let s2 = 0, lo = 0, lp = 0, s2lo = 0, clip = 0; const k = 1 - Math.exp(-2 * Math.PI * 200 / sr);
  for (let i = a; i <= z; i++) { s2 += m[i] * m[i]; lp += (m[i] - lp) * k; s2lo += lp * lp; if (Math.abs(L[i]) >= 0.999 || Math.abs(R[i]) >= 0.999) clip++; }
  const cnt = Math.max(1, z - a + 1);
  // seams: sample steps unusually large compared with the median
  const d = []; for (let i = a + 1; i <= z; i += 1) d.push(Math.abs(m[i] - m[i - 1])); d.sort((x, y) => x - y);
  const med = d[Math.floor(d.length / 2)] || 0, p999 = d[Math.floor(d.length * 0.9995)] || 0;
  // 20 ms envelope: dip (min/median) and bump (max/median), used for the rain loop
  const w = Math.round(sr * 0.02), env = []; for (let i = a; i + w <= z; i += w) { let e = 0; for (let j = i; j < i + w; j++) e += m[j] * m[j]; env.push(Math.sqrt(e / w)); }
  const es = env.slice().sort((x, y) => x - y), emed = es[Math.floor(es.length / 2)] || 1e-9;
  const envDipDb = env.length > 10 ? +db(es[0] / emed).toFixed(2) : null, envBumpDb = env.length > 10 ? +db(es[es.length - 1] / emed).toFixed(2) : null;
  const maxStep = d.length ? d[d.length - 1] : 0;
  return { envDipDb, envBumpDb, maxStepOverP9995: +(maxStep / Math.max(p999, 1e-9)).toFixed(2), activeSec: +((z - a + 1) / sr).toFixed(3), onsetMs: +(a / sr * 1000).toFixed(0), peakDb: +db(pk).toFixed(2), rmsDb: +db(Math.sqrt(s2 / cnt)).toFixed(2),
    lowShare: +(s2lo / Math.max(s2, 1e-12)).toFixed(3), clippedSamples: clip, stepMedian: +med.toFixed(5), stepP9995: +p999.toFixed(5), silent: pk < 1e-3 };
}
const corr = (x, y) => { const n = Math.min(x.length, y.length); if (n < 10) return null; let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < n; i++) { sxy += x[i] * y[i]; sx += x[i] * x[i]; sy += y[i] * y[i]; } return +(sxy / Math.sqrt(sx * sy + 1e-12)).toFixed(4); };
const trim = (L) => { let pk = 0; for (const v of L) pk = Math.max(pk, Math.abs(v)); const t = pk * 0.0316; let a = 0; while (a < L.length && Math.abs(L[a]) < t) a++; return L.slice(a); };
const report = { file: path.resolve(file), buttons, errors: errs, sounds: {} };
for (const [name, re, secs, reps] of SOUNDS) {
  const btn = pick(re); if (!btn) { report.sounds[name] = { found: false }; continue; }
  const takes = [];
  for (let r = 0; r < reps; r++) {
    await start(); await loc(btn.i).click(); await p.waitForTimeout(secs * 1000);
    if (name === 'rain') { await loc(btn.i).click().catch(() => {}); await p.waitForTimeout(800); }
    const { sr, L, R } = await stop(); if (!sr) { report.sounds[name] = { found: true, error: 'no audio captured' }; break; }
    writeFileSync(path.join(out, `${name}-${r + 1}.wav`), wav(L, R, sr)); takes.push({ L, R, sr, m: metrics(L, R, sr) });
    await p.waitForTimeout(300);
  }
  if (!takes.length) continue;
  const cs = []; for (let r = 1; r < takes.length; r++) cs.push(corr(trim(takes[0].L), trim(takes[r].L)));
  report.sounds[name] = { found: true, button: btn.text + ' | ' + btn.ctx.slice(0, 40), takes: takes.map(t => t.m), corrWithFirst: cs };
  console.log(name, JSON.stringify(report.sounds[name].takes[0]), 'corr', JSON.stringify(cs));
}
// rapid presses: 20 coins 40 ms apart
const coinBtn = pick(SOUNDS[1][1]);
if (coinBtn) { await start(); for (let i = 0; i < 20; i++) { await loc(coinBtn.i).click(); await p.waitForTimeout(40); } await p.waitForTimeout(1500);
  const { sr, L, R } = await stop(); writeFileSync(path.join(out, 'coin-rapid20.wav'), wav(L, R, sr)); report.rapidCoin = metrics(L, R, sr); console.log('rapid', JSON.stringify(report.rapidCoin)); }
report.errors = errs; writeFileSync(path.join(out, 'audio-report.json'), JSON.stringify(report, null, 2)); console.log('errors', JSON.stringify(errs)); for (const [n, v] of Object.entries(report.sounds)) console.log('map', n, '->', v.button || 'NOT FOUND');
await b.close();
