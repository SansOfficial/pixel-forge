// 视频抽帧与帧后处理（去背、限色）。
import { applyPalette, canvasToImageData, createCanvas, ctx2d, extractPalette, packSheet, type RGB } from '../../lib/pixel';

export const MAX_FRAMES = 600;

export interface ExtractOpts {
  start: number;
  end: number;
  by: 'fps' | 'count';
  fps: number;
  count: number;
  width: number;
  smooth: boolean;
}

export function frameTimes(o: ExtractOpts): number[] {
  const span = Math.max(0, o.end - o.start);
  const out: number[] = [];
  if (o.by === 'fps') {
    const n = Math.max(1, Math.floor(span * o.fps + 1e-6));
    for (let i = 0; i < n && out.length < MAX_FRAMES; i++) out.push(o.start + i / o.fps);
  } else {
    const n = Math.min(MAX_FRAMES, Math.max(1, o.count));
    for (let i = 0; i < n; i++) out.push(o.start + (span * i) / n);
  }
  return out;
}

export function outSize(vw: number, vh: number, width: number): { w: number; h: number } {
  const w = Math.max(1, Math.round(width));
  return { w, h: Math.max(1, Math.round((vh * w) / vw)) };
}

function seek(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2) { resolve(); return; }
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('视频跳转失败')); };
    const timer = window.setTimeout(() => { cleanup(); reject(new Error('视频跳转超时')); }, 8000);
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
    };
    video.addEventListener('seeked', done);
    video.addEventListener('error', fail);
    video.currentTime = t;
  });
}

export class Cancelled extends Error {}

export async function extractFrames(
  video: HTMLVideoElement,
  o: ExtractOpts,
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<ImageData[]> {
  const times = frameTimes(o);
  const { w, h } = outSize(video.videoWidth, video.videoHeight, o.width);
  const c = createCanvas(w, h);
  const ctx = ctx2d(c);
  ctx.imageSmoothingEnabled = o.smooth;
  ctx.imageSmoothingQuality = 'high';
  video.pause();
  const out: ImageData[] = [];
  for (let i = 0; i < times.length; i++) {
    if (isCancelled()) throw new Cancelled();
    await seek(video, Math.min(times[i], Math.max(0, video.duration - 0.001)));
    if (isCancelled()) throw new Cancelled();
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(video, 0, 0, w, h);
    out.push(canvasToImageData(c));
    onProgress(i + 1, times.length);
  }
  return out;
}

export interface PostOpts {
  key: boolean;
  keySource: 'green' | 'corner' | 'custom';
  keyColor: RGB;
  tolerance: number; // 0-100
  limit: boolean;
  colors: number;
}

/** 颜色距离在容差内的像素变透明。 */
export function chromaKey(src: ImageData, key: RGB, tolerance: number): ImageData {
  const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  const th = (tolerance / 100) * 441.7;
  const th2 = th * th;
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const dr = d[i] - key[0], dg = d[i + 1] - key[1], db = d[i + 2] - key[2];
    if (dr * dr + dg * dg + db * db <= th2) d[i + 3] = 0;
  }
  return out;
}

/** 绿幕：绿色明显高于红蓝的像素变透明；容差越大，越偏黄/偏青的绿也会被去掉。 */
export function greenKey(src: ImageData, tolerance: number): ImageData {
  const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  const need = 255 * (1 - tolerance / 100) * 0.5;
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = d[i + 1];
    if (g > 60 && g - Math.max(d[i], d[i + 2]) > need) d[i + 3] = 0;
  }
  return out;
}

/** 对一组帧做去背 + 限色。限色用所有帧共同提取的调色板，保证帧间颜色一致。 */
export function postProcess(frames: ImageData[], o: PostOpts): ImageData[] {
  let out = frames;
  if (o.key) {
    out = out.map((f) => o.keySource === 'green' ? greenKey(f, o.tolerance)
      : chromaKey(f, o.keySource === 'corner' ? [f.data[0], f.data[1], f.data[2]] : o.keyColor, o.tolerance));
  }
  if (o.limit && out.length) {
    const palette = extractPalette(packSheet(out, Math.ceil(Math.sqrt(out.length))), o.colors);
    out = out.map((f) => applyPalette(f, palette));
  }
  return out;
}
