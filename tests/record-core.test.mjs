// Tests for scenewright-director scripts/lib/record-core.mjs: the pure parts (WAV header, luma statistics, the
// first-frame check, the ffmpeg arguments). Recording itself needs a browser and ffmpeg and is checked by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wavFromPcm16, lumaStats, firstFrameCheck, ffmpegArgs } from '../plugin/scenewright/skills/scenewright-director/scripts/lib/record-core.mjs';

test('wavFromPcm16 writes a 44-byte PCM header that matches the data', () => {
  const pcm = Buffer.alloc(48000 * 2 * 2); const w = wavFromPcm16(pcm, 2, 48000);
  assert.equal(w.length, 44 + pcm.length);
  assert.equal(w.toString('latin1', 0, 4), 'RIFF'); assert.equal(w.readUInt32LE(4), 36 + pcm.length);
  assert.equal(w.readUInt16LE(20), 1, 'PCM'); assert.equal(w.readUInt16LE(22), 2); assert.equal(w.readUInt32LE(24), 48000);
  assert.equal(w.readUInt32LE(28), 48000 * 4, 'byte rate'); assert.equal(w.readUInt16LE(32), 4); assert.equal(w.readUInt16LE(34), 16);
  assert.equal(w.readUInt32LE(40), pcm.length);
});

const img = (fn, w = 64, h = 32) => { const data = new Uint8Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(fn(x, y), (y * w + x) * 3); return { width: w, height: h, data }; };

test('lumaStats uses Rec. 709 weights', () => {
  assert.deepEqual(lumaStats(img(() => [0, 255, 0]), 1), { mean: 182.38, sd: 0 });
  const s = lumaStats(img((x) => (x < 32 ? [0, 0, 0] : [255, 255, 255])), 1); assert.equal(s.mean, 127.5); assert.equal(s.sd, 127.5);
});

test('firstFrameCheck accepts a complete frame and names black, blank and fade-in starts', () => {
  const scene = lumaStats(img((x, y) => [(x * 4) & 255, 90 + y, 60]));
  assert.deepEqual(firstFrameCheck(scene, scene), { ok: true, problems: [] });
  assert.match(firstFrameCheck({ mean: 3, sd: 2 }, scene).problems.join(), /near black.*nearly uniform/);
  assert.match(firstFrameCheck({ mean: 40, sd: 10 }, { mean: 110, sd: 30 }).problems.join(), /fade-in/);
  assert.equal(firstFrameCheck({ mean: 60, sd: 40 }, { mean: 160, sd: 45 }).ok, true, 'a darker colour with full contrast is content, not a fade');
  assert.equal(firstFrameCheck({ mean: 80, sd: 20 }, { mean: 110, sd: 30 }).ok, true, 'a darker opening that is not a fade passes');
  assert.equal(firstFrameCheck({ mean: 30, sd: 25 }, { mean: 35, sd: 25 }).ok, true, 'a dark night scene that stays dark passes');
});

test('ffmpegArgs: H.264 High yuv420p BT.709, half-second GOP, faststart, audio ramp in, optional fade out', () => {
  const a = ffmpegArgs({ fps: 60, out: 'o.mp4', audio: 's.wav', duration: 30, fadeOut: 0.4 }), s = a.join(' ');
  for (const k of ['-profile:v high', '-g 30', '-movflags +faststart', '-c:a aac', '-ar 48000', '-t 30', '-framerate 60', '-c:v png']) assert.ok(s.includes(k), k);
  assert.match(s, /out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=color_primaries=bt709/);
  assert.match(s, /fade=t=out:st=29\.600:d=0\.4/); assert.match(s, /afade=t=in:st=0:d=0\.02,afade=t=out:st=29\.600:d=0\.4/);
  assert.ok(!/fade=t=in/.test(a[a.indexOf('-vf') + 1]), 'no fade-in on the picture: the first frame is the preview');
  const b = ffmpegArgs({ fps: 30, out: 'o.mp4', duration: 5, image: 'jpeg' }).join(' ');
  assert.ok(b.includes('-c:v mjpeg') && b.includes('-g 15') && !b.includes('-af') && !b.includes(' -i s.wav'));
  assert.equal(a.at(-1), 'o.mp4');
});
