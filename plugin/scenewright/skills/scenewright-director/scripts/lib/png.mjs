// Minimal PNG reader/writer for the test toolkit (Node zlib only, no browser, no npm packages).
// Reads 8-bit non-interlaced greyscale, grey+alpha, RGB, RGBA and palette PNGs (what Chromium screenshots and most
// tools write); writes 8-bit RGB. Images are { width, height, data: Uint8Array RGB, 3 bytes per pixel }.
import { inflateSync, deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Decode a PNG buffer. Transparent pixels are composited on `bg` (default neutral grey 128). */
export function decodePNG(buf, bg = [128, 128, 128]) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG file');
  let pos = 8, width = 0, height = 0, depth = 0, ctype = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('latin1', pos + 4, pos + 8), body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; ctype = body[9]; interlace = body[12]; }
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8) throw new Error(`PNG bit depth ${depth} not supported (8 only)`);
  if (interlace) throw new Error('interlaced PNG not supported');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!ch) throw new Error(`PNG colour type ${ctype} not supported`);
  const raw = inflateSync(Buffer.concat(idat)), stride = width * ch, px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[o + x - ch] : 0, b = y ? px[o - stride + x] : 0, c = x >= ch && y ? px[o - stride + x - ch] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[o + x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 3);
  for (let i = 0, n = width * height; i < n; i++) {
    let r, g, b, al = 255;
    if (ctype === 0) { r = g = b = px[i]; }
    else if (ctype === 4) { r = g = b = px[2 * i]; al = px[2 * i + 1]; }
    else if (ctype === 2) { r = px[3 * i]; g = px[3 * i + 1]; b = px[3 * i + 2]; }
    else if (ctype === 6) { r = px[4 * i]; g = px[4 * i + 1]; b = px[4 * i + 2]; al = px[4 * i + 3]; }
    else { const k = px[i]; r = palette[3 * k]; g = palette[3 * k + 1]; b = palette[3 * k + 2]; if (trns && k < trns.length) al = trns[k]; }
    const t = al / 255;
    data[3 * i] = Math.round(r * t + bg[0] * (1 - t)); data[3 * i + 1] = Math.round(g * t + bg[1] * (1 - t)); data[3 * i + 2] = Math.round(b * t + bg[2] * (1 - t));
  }
  return { width, height, data };
}

export const readPNG = (file, bg) => decodePNG(readFileSync(file), bg);

/** Encode an RGB image as PNG (filter 0, deterministic bytes). */
export function encodePNG({ width, height, data }) {
  const stride = width * 3, raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  const chunk = (type, body) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(body.length, 0); head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

export const writePNG = (file, img) => writeFileSync(file, encodePNG(img));

/** Area-average (down) / bilinear (up) resize of an RGB image; `nearest` keeps hard pixels. */
export function resize(img, w, h, nearest = false) {
  const { width: W, height: H, data } = img, out = new Uint8Array(w * h * 3);
  if (nearest) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = Math.min(W - 1, Math.floor((x + 0.5) * W / w)), sy = Math.min(H - 1, Math.floor((y + 0.5) * H / h));
      for (let c = 0; c < 3; c++) out[3 * (y * w + x) + c] = data[3 * (sy * W + sx) + c];
    }
  } else if (w <= W && h <= H) {
    for (let y = 0; y < h; y++) {
      const y0 = y * H / h, y1 = (y + 1) * H / h;
      for (let x = 0; x < w; x++) {
        const x0 = x * W / w, x1 = (x + 1) * W / w; let s0 = 0, s1 = 0, s2 = 0, wt = 0;
        for (let sy = Math.floor(y0); sy < Math.min(H, Math.ceil(y1)); sy++) {
          const fy = Math.min(sy + 1, y1) - Math.max(sy, y0);
          for (let sx = Math.floor(x0); sx < Math.min(W, Math.ceil(x1)); sx++) {
            const f = fy * (Math.min(sx + 1, x1) - Math.max(sx, x0)), i = 3 * (sy * W + sx);
            s0 += data[i] * f; s1 += data[i + 1] * f; s2 += data[i + 2] * f; wt += f;
          }
        }
        const o = 3 * (y * w + x); out[o] = Math.round(s0 / wt); out[o + 1] = Math.round(s1 / wt); out[o + 2] = Math.round(s2 / wt);
      }
    }
  } else {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(W - 1, (x + 0.5) * W / w - 0.5)), fy = Math.max(0, Math.min(H - 1, (y + 0.5) * H / h - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      for (let c = 0; c < 3; c++) {
        const v = (data[3 * (y0 * W + x0) + c] * (1 - tx) + data[3 * (y0 * W + x1) + c] * tx) * (1 - ty) + (data[3 * (y1 * W + x0) + c] * (1 - tx) + data[3 * (y1 * W + x1) + c] * tx) * ty;
        out[3 * (y * w + x) + c] = Math.round(v);
      }
    }
  }
  return { width: w, height: h, data: out };
}

/** Cut a rectangle (pixels, clamped) out of an RGB image. */
export function crop(img, x, y, w, h) {
  x = Math.max(0, Math.min(img.width - 1, Math.round(x))); y = Math.max(0, Math.min(img.height - 1, Math.round(y)));
  w = Math.max(1, Math.min(img.width - x, Math.round(w))); h = Math.max(1, Math.min(img.height - y, Math.round(h)));
  const out = new Uint8Array(w * h * 3);
  for (let r = 0; r < h; r++) out.set(img.data.subarray(3 * ((y + r) * img.width + x), 3 * ((y + r) * img.width + x + w)), 3 * r * w);
  return { width: w, height: h, data: out };
}
