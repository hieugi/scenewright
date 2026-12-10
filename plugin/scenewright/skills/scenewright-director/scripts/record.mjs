// Record a scenewright page to MP4, frame-exact, with its own sound (references/formats.md §6 Video encode, §6a Film).
//
//   node record.mjs <url | file.html> <out.mp4> [--duration=30] [--from=0] [--fps=60] [--size=hd|reel|1920x1080]
//        [--query=a=1&b=2] [--warm=3] [--audio=page|none|file.wav] [--fade-out=0.4] [--crf=18] [--jpeg[=92]]
//        [--css=off] [--css-offset=0] [--gpu] [--allow-errors]
//
// The page loads with ?manual=1 and must set window.__ready and window.__renderAt(t, warm) (conventions.md §3). The
// duration defaults to window.__film.duration when the page declares its storyboard there ({ duration, shots: [{ t,
// name }] }). Sound: --audio=page (default) calls window.__renderAudio(from, seconds, 48000), which renders the sound on
// video time in an OfflineAudioContext and resolves to an AudioBuffer; it is written next to the video as <out>.wav and
// its loudness is measured (target about -16 LUFS, true peak <= -1 dBTP). The first frame must be complete (no fade-in:
// platforms use it as the preview); a 20 ms audio ramp in avoids a click; --fade-out fades picture and sound at the end.
// ffmpeg comes from $FFMPEG or the PATH and needs libx264. --gpu drops the software-rendering flags (headless Chrome
// on a machine with a GPU); without it, rendering runs in SwiftShader, correct but slow (seconds per frame).
// Writes <out>, <out>.wav (when there is sound) and <out>.json (frames, ms per frame, first-frame check, loudness, page
// errors). Exit 1 when the first frame or the loudness check fails, 2 on usage, 3 on page errors.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { recordPage, recordAudio, loudness } from './lib/record-core.mjs';
const require = createRequire(process.env.TB_PLAYWRIGHT_DIR || import.meta.url);
const { chromium } = require('playwright-core');

const args = process.argv.slice(2), has = (k) => args.some((a) => a === `--${k}` || a.startsWith(`--${k}=`));
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const SIZES = { hd: '1920x1080', reel: '1080x1920', story: '1080x1920', square: '1080x1080', feed: '1080x1350', '4k': '3840x2160' };
const [page, out] = args.filter((a) => !a.startsWith('--'));
if (!page || !out || !/\.mp4$/i.test(out)) { console.error('usage: node record.mjs <url|file.html> <out.mp4> [--duration=s] [--fps=60] [--size=hd|reel|WxH] [--audio=page|none|file.wav] [--fade-out=0.4] [--gpu]'); process.exit(2); }
const [W, H] = (SIZES[opt('size', 'hd')] || opt('size', 'hd')).split('x').map(Number);
const fps = +opt('fps', 60), from = +opt('from', 0), ffmpeg = process.env.FFMPEG || 'ffmpeg', audioOpt = opt('audio', 'page');
const soft = ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
const b = await chromium.launch({ executablePath: process.env.TB_CHROME || undefined, headless: true,
  args: [...(has('gpu') ? ['--ignore-gpu-blocklist', '--enable-gpu'] : soft), '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }), log = [];
p.on('console', (m) => log.push(`[${m.type()}] ${m.text()}`)); p.on('pageerror', (e) => log.push(`[pageerror] ${e.message}`));
const base = /^https?:\/\//.test(page) ? page : 'file://' + path.resolve(page), q = opt('query', '');
await p.goto(base + (base.includes('?') ? '&' : '?') + 'manual=1' + (q ? '&' + q : ''));
await p.waitForFunction(() => window.__ready && typeof window.__renderAt === 'function', null, { timeout: 240000 });
const film = await p.evaluate(() => window.__film || null);
const duration = +opt('duration', film && film.duration ? film.duration : 0);
if (!(duration > 0)) { console.error('no --duration and no window.__film.duration'); await b.close(); process.exit(2); }
mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
const report = { page, size: `${W}x${H}`, fps, from, duration, film, renderer: await p.evaluate(() => { try { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER); } catch { return null; } }) };
let wav = null;
if (audioOpt === 'page') {
  report.audio = await recordAudio(p, out.replace(/\.mp4$/i, '.wav'), { from, seconds: duration });
  wav = report.audio && report.audio.file; if (!wav) report.audio = 'page has no __renderAudio: silent video';
} else if (audioOpt !== 'none') { wav = audioOpt; report.audio = { file: wav }; }
if (wav) report.loudness = await loudness(ffmpeg, wav);
const jpeg = has('jpeg'), t0 = Date.now();
const rec = await recordPage(p, { ffmpeg, out, from, duration, fps, warm: +opt('warm', 3), css: opt('css', 'on') !== 'off',
  cssOffset: +opt('css-offset', 0), image: jpeg ? 'jpeg' : 'png', quality: +(opt('jpeg', '') || 92), audio: wav, crf: +opt('crf', 18),
  fadeOut: +opt('fade-out', 0), onProgress: (i, n) => process.stdout.write(`\r${i}/${n} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s`) });
process.stdout.write('\n');
Object.assign(report, rec, { wallSeconds: Math.round((Date.now() - t0) / 1000) });
const errors = log.filter((l) => /^\[(pageerror|error)\]/.test(l));
report.pageErrors = errors.slice(0, 20);
const L = report.loudness, loudOk = !L || L.lufs === null || (L.lufs >= -19 && L.lufs <= -13 && L.truePeakDb <= -1);
if (!loudOk) report.loudnessNote = 'outside about -16 LUFS / true peak <= -1 dBTP (scenewright-audio synthesis.md)';
writeFileSync(out.replace(/\.mp4$/i, '.json'), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ out, frames: rec.frames, msPerFrame: rec.msPerFrame, firstFrame: rec.firstFrame, loudness: report.loudness || null, pageErrors: errors.length }, null, 1));
await b.close();
process.exit(errors.length && !has('allow-errors') ? 3 : rec.firstFrame.ok === false || !loudOk ? 1 : 0);
