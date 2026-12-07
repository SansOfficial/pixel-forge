import { GIFEncoder, quantize, applyPalette } from 'gifenc';

/** 多帧编码为 GIF（透明像素保留为透明）。delayMs 为每帧时长。 */
export function encodeGif(frames: ImageData[], delayMs = 100, scale = 1): Blob {
  const gif = GIFEncoder();
  for (const f0 of frames) {
    const f = scale === 1 ? f0 : scaleFrame(f0, scale);
    const palette = quantize(f.data, 256, { format: 'rgba4444', oneBitAlpha: true });
    const index = applyPalette(f.data, palette, 'rgba4444');
    const ti = palette.findIndex((p) => p[3] === 0);
    gif.writeFrame(index, f.width, f.height, {
      palette,
      delay: delayMs,
      transparent: ti >= 0,
      transparentIndex: ti >= 0 ? ti : 0,
    });
  }
  gif.finish();
  return new Blob([gif.bytes() as BlobPart], { type: 'image/gif' });
}

function scaleFrame(src: ImageData, k: number): ImageData {
  const w = src.width * k, h = src.height * k;
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const si = ((Math.floor(y / k)) * src.width + Math.floor(x / k)) * 4;
    const di = (y * w + x) * 4;
    out.data.set(src.data.subarray(si, si + 4), di);
  }
  return out;
}
