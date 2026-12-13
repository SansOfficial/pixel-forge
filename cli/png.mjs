// 命令行用的图片读写：PNG 用 node:zlib 自己解/编，其他格式（JPEG、WebP、GIF 首帧……）交给 ffmpeg 转成 PNG 再读。不引入 npm 依赖。
import zlib from 'node:zlib';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 解码 PNG 字节为 RGBA。支持全部颜色类型、1/2/4/8/16 位深、调色板 tRNS；隔行扫描的抛错（由调用方交给 ffmpeg）。 */
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG');
  let pos = 8, w = 0, h = 0, bd = 8, ct = 6, inter = 0, plte = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (type === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); bd = body[8]; ct = body[9]; inter = body[12]; }
    else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
  }
  if (inter) throw new Error('interlaced PNG');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
  if (!ch) throw new Error(`unsupported PNG color type ${ct}`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bitsPP = ch * bd, stride = Math.ceil((w * bitsPP) / 8), bpp = Math.max(1, bitsPP >> 3);
  const out = new Uint8ClampedArray(w * h * 4);
  let prev = new Uint8Array(stride), line = new Uint8Array(stride);
  const maxV = (1 << bd) - 1;
  for (let y = 0, i = 0; y < h; y++) {
    const ft = raw[i++];
    for (let x = 0; x < stride; x++) {
      const v = raw[i++], a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let p = 0;
      if (ft === 1) p = a; else if (ft === 2) p = b; else if (ft === 3) p = (a + b) >> 1;
      else if (ft === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = (v + p) & 255;
    }
    const sample = (k) => {
      if (bd === 8) return line[k];
      if (bd === 16) return Math.min(255, (((line[k * 2] << 8) | line[k * 2 + 1]) + 128) >> 8); // 与 ffmpeg 的 16→8 位取整一致
      const per = 8 / bd, byte = line[Math.floor(k / per)], sh = 8 - bd * ((k % per) + 1);
      return (byte >> sh) & maxV;
    };
    const scale = (v) => (bd < 8 ? Math.round((v * 255) / maxV) : v);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (ct === 6) { out[o] = sample(x * 4); out[o + 1] = sample(x * 4 + 1); out[o + 2] = sample(x * 4 + 2); out[o + 3] = sample(x * 4 + 3); }
      else if (ct === 2) {
        const r = sample(x * 3), g = sample(x * 3 + 1), b2 = sample(x * 3 + 2);
        out[o] = r; out[o + 1] = g; out[o + 2] = b2; out[o + 3] = 255;
        if (trns && trns.length >= 6 && bd === 8 && trns[1] === r && trns[3] === g && trns[5] === b2) out[o + 3] = 0;
      } else if (ct === 0) { const v = scale(sample(x)); out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = 255; }
      else if (ct === 4) { const v = sample(x * 2); out[o] = out[o + 1] = out[o + 2] = v; out[o + 3] = sample(x * 2 + 1); }
      else { const k = sample(x); out[o] = plte[k * 3]; out[o + 1] = plte[k * 3 + 1]; out[o + 2] = plte[k * 3 + 2]; out[o + 3] = trns && k < trns.length ? trns[k] : 255; }
    }
    [prev, line] = [line, prev];
  }
  return { width: w, height: h, data: out };
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(buf) { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}

/** 编码 RGBA 为 8 位 PNG（每行用 Sub 过滤，像素图压得很小）。 */
export function encodePng(img) {
  const { width: w, height: h, data } = img;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const r = y * (w * 4 + 1), s = y * w * 4;
    raw[r] = 1;
    for (let x = 0; x < w * 4; x++) raw[r + 1 + x] = (data[s + x] - (x >= 4 ? data[s + x - 4] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** 读任意图片为 RGBA。PNG 直接解；其他格式或解不了的 PNG 用 ffmpeg 转码（需要本机 ffmpeg）。 */
export function readImage(path) {
  if (!fs.existsSync(path)) throw new Error(`file not found: ${path}`);
  const buf = fs.readFileSync(path);
  if (buf.subarray(0, 8).equals(SIG)) {
    try { return decodePng(buf); } catch (e) { if (!/interlaced/.test(e.message)) throw e; }
  }
  let png;
  try {
    png = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'image2pipe', '-vcodec', 'png', '-'], { maxBuffer: 1 << 30 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`cannot decode ${path}: only PNG is read natively; JPEG/WebP need ffmpeg on PATH (brew install ffmpeg)`);
    throw new Error(`ffmpeg could not decode ${path}: ${String(e.stderr || e.message).trim()}`);
  }
  return decodePng(png);
}

export function writePng(path, img) { fs.writeFileSync(path, encodePng(img)); }
