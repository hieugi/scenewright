// Frame-exact video recording of a scenewright page (references/formats.md §6): every frame from the page's own clock
// (`?manual=1` + `window.__renderAt(t, warm)`), the DOM's CSS animations set to the same t (css-seek.mjs), piped into
// ffmpeg as images, so a slow machine gives the same film as a fast one, only later. Sound comes from the page's
// `window.__renderAudio(from, seconds, sampleRate)` (an OfflineAudioContext render on video time, resolving to an
// AudioBuffer) or from a WAV file. `recordPage` takes any object with Playwright's page methods (evaluate, screenshot),
// so a remote browser can be driven the same way; record.mjs is the command-line front end with a local Chrome.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { seekCss, warmCss } from './css-seek.mjs';
import { decodePNG } from './png.mjs';

/** WAV (16-bit PCM) from interleaved little-endian Int16 samples. */
export function wavFromPcm16(pcm, channels, sampleRate) {
  const h = Buffer.alloc(44), bytes = pcm.length;
  h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(36 + bytes, 4); h.write('WAVE', 8, 'latin1'); h.write('fmt ', 12, 'latin1');
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(channels, 22); h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * channels * 2, 28); h.writeUInt16LE(channels * 2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1'); h.writeUInt32LE(bytes, 40);
  return Buffer.concat([h, pcm]);
}

/** Luma statistics of an RGB image ({ width, height, data } as png.mjs gives), Rec. 709 weights, 0–255. */
export function lumaStats(img, step = 4) {
  let n = 0, s = 0, s2 = 0;
  for (let y = 0; y < img.height; y += step) for (let x = 0; x < img.width; x += step) {
    const i = (y * img.width + x) * 3, l = 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
    n++; s += l; s2 += l * l;
  }
  const mean = s / n; return { mean: +mean.toFixed(2), sd: +Math.sqrt(Math.max(0, s2 / n - mean * mean)).toFixed(2) };
}

/**
 * The first frame is the preview image on every platform: it must be complete, not black, blank or the start of a
 * fade-in. `first` and `later` are lumaStats of frame 0 and of a frame ~1 s in.
 */
export function firstFrameCheck(first, later) {
  const problems = [];
  if (first.mean < 12) problems.push(`frame 0 is near black (mean luma ${first.mean})`);
  if (first.sd < 6) problems.push(`frame 0 is nearly uniform (luma sd ${first.sd}): a blank or a solid colour`);
  // A fade from black scales brightness and contrast together; a change of content (a darker colour) need not.
  if (later && later.mean > 20 && first.mean < 0.6 * later.mean && first.sd < 0.6 * later.sd)
    problems.push(`frame 0 is much darker and flatter than 1 s in (mean ${first.mean} vs ${later.mean}, sd ${first.sd} vs ${later.sd}): a fade-in`);
  return { ok: problems.length === 0, problems };
}

/** ffmpeg arguments: images on stdin to H.264 High yuv420p BT.709, closed GOP of half a second, +faststart. */
export function ffmpegArgs({ fps, out, image = 'png', audio = null, crf = 18, fadeOut = 0, duration, audioFadeIn = 0.02 }) {
  const vf = ['scale=out_color_matrix=bt709:out_range=tv', 'format=yuv420p',
    'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'];
  if (fadeOut > 0) vf.push(`fade=t=out:st=${(duration - fadeOut).toFixed(3)}:d=${fadeOut}`);
  const a = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', image === 'jpeg' ? 'mjpeg' : 'png', '-framerate', String(fps), '-i', '-'];
  if (audio) a.push('-i', audio);
  a.push('-vf', vf.join(','), '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'slow', '-crf', String(crf),
    '-g', String(Math.max(1, Math.round(fps / 2))), '-bf', '2', '-r', String(fps));
  if (audio) {
    const af = [`afade=t=in:st=0:d=${audioFadeIn}`]; if (fadeOut > 0) af.push(`afade=t=out:st=${(duration - fadeOut).toFixed(3)}:d=${fadeOut}`);
    a.push('-af', af.join(','), '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k');
  }
  a.push('-t', String(duration), '-movflags', '+faststart', out);
  return a;
}

/** Integrated loudness and true peak of a sound file with ffmpeg's ebur128 filter. */
export function loudness(ffmpeg, file) {
  return new Promise((resolve) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-']);
    let err = ''; p.stderr.on('data', (d) => { err += d; });
    p.on('close', () => {
      const tail = err.slice(err.lastIndexOf('Summary:')), I = tail.match(/I:\s+(-?[\d.]+) LUFS/), TP = tail.match(/Peak:\s+(-?[\d.]+) dBFS/);
      resolve({ lufs: I ? +I[1] : null, truePeakDb: TP ? +TP[1] : null });
    });
  });
}

// Runs in the page: the AudioBuffer from __renderAudio as interleaved 16-bit PCM in base64.
const AUDIO_IN_PAGE = async ({ from, seconds, sampleRate }) => {
  if (typeof window.__renderAudio !== 'function') return null;
  const buf = await window.__renderAudio(from, seconds, sampleRate);
  const ch = Math.min(2, buf.numberOfChannels), n = buf.length, pcm = new Int16Array(n * ch), data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); pcm[i * ch + c] = v < 0 ? v * 32768 : v * 32767; }
  const bytes = new Uint8Array(pcm.buffer); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  let peak = 0; for (const d of data) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  return { channels: ch, sampleRate: buf.sampleRate, b64: btoa(s), clipped: peak > 1, peak };
};

/** Render the page's own sound for [from, from + seconds) to a WAV file; null when the page has no __renderAudio. */
export async function recordAudio(page, file, { from = 0, seconds, sampleRate = 48000 }) {
  const r = await page.evaluate(AUDIO_IN_PAGE, { from, seconds, sampleRate });
  if (!r) return null;
  writeFileSync(file, wavFromPcm16(Buffer.from(r.b64, 'base64'), r.channels, r.sampleRate));
  return { file, channels: r.channels, sampleRate: r.sampleRate, peak: +r.peak.toFixed(4), clipped: r.clipped };
}

/**
 * Record frames t = from + i / fps for i < duration · fps into ffmpeg. The page is already loaded with ?manual=1 and
 * __ready. Returns per-frame timing and the first-frame check; throws when ffmpeg fails.
 */
export async function recordPage(page, { ffmpeg = 'ffmpeg', out, from = 0, duration, fps = 60, warm = 3, css = true, cssOffset = 0,
  image = 'png', quality = 92, audio = null, crf = 18, fadeOut = 0, onProgress = null }) {
  const frames = Math.round(duration * fps), args = ffmpegArgs({ fps, out, image, audio, crf, fadeOut, duration });
  const ff = spawn(ffmpeg, args, { stdio: ['pipe', 'inherit', 'pipe'] }); let ffErr = '';
  ff.stderr.on('data', (d) => { ffErr += d; });
  const done = new Promise((res) => ff.on('close', res));
  let pipeErr = null; ff.stdin.on('error', (e) => { pipeErr = e; });
  const write = (buf) => new Promise((res) => { if (pipeErr || ff.stdin.write(buf)) res(); else ff.stdin.once('drain', res); });
  const ms = [], stats = {}; const at1 = Math.min(frames - 1, Math.round(fps));
  for (let i = 0; i < frames; i++) {
    const t = +(from + i / fps).toFixed(6), t0 = Date.now();
    await page.evaluate(([t, w]) => window.__renderAt(t, w), [t, warm]);
    if (css) { if (i === 0) await warmCss(page, t, cssOffset); await seekCss(page, t, cssOffset); }
    const shot = await page.screenshot(image === 'jpeg' ? { type: 'jpeg', quality } : { type: 'png' });
    if ((i === 0 || i === at1) && image === 'png') stats[i] = lumaStats(decodePNG(Buffer.from(shot)));
    await write(Buffer.from(shot)); ms.push(Date.now() - t0);
    if (onProgress && (i % fps === 0 || i === frames - 1)) onProgress(i + 1, frames);
  }
  ff.stdin.end(); const code = await done;
  if (code !== 0 || pipeErr) throw new Error(`ffmpeg exited ${code}: ${ffErr.trim().slice(-800)}`);
  const sorted = [...ms].sort((a, b) => a - b), q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return { frames, fps, from, duration, msPerFrame: { median: q(0.5), p95: q(0.95), max: sorted.at(-1) },
    firstFrame: stats[0] ? { ...firstFrameCheck(stats[0], stats[at1]), frame0: stats[0], at1s: stats[at1] } : { ok: null, note: 'checked on PNG frames only' } };
}
