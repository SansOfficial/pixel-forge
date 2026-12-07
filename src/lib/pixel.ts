// 像素图通用处理：所有工具共享。只放纯函数，不碰 DOM 布局。

export type RGB = [number, number, number];

/** 可复现的随机数（mulberry32）。同一 seed 生成同一结果。 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串转 seed，方便用户输入任意文字当种子。 */
export function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: RGB): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** 加亮/压暗颜色，amt ∈ [-1, 1]。 */
export function shade([r, g, b]: RGB, amt: number): RGB {
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  return [r + (t - r) * p, g + (t - g) * p, b + (t - b) * p].map(Math.round) as RGB;
}

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas 2d 不可用');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

export function imageDataToCanvas(img: ImageData): HTMLCanvasElement {
  const c = createCanvas(img.width, img.height);
  ctx2d(c).putImageData(img, 0, 0);
  return c;
}

export function canvasToImageData(c: HTMLCanvasElement): ImageData {
  return ctx2d(c).getImageData(0, 0, c.width, c.height);
}

export function loadImage(src: string | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = url;
  });
}

export async function fileToImageData(file: Blob): Promise<ImageData> {
  const img = await loadImage(file);
  const c = createCanvas(img.naturalWidth, img.naturalHeight);
  ctx2d(c).drawImage(img, 0, 0);
  return canvasToImageData(c);
}

/** 最近邻缩放（放大预览、导出倍数图用）。 */
export function scaleNearest(src: ImageData, w: number, h: number): ImageData {
  const out = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w));
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      out.data[di] = src.data[si];
      out.data[di + 1] = src.data[si + 1];
      out.data[di + 2] = src.data[si + 2];
      out.data[di + 3] = src.data[si + 3];
    }
  }
  return out;
}

export function upscale(src: ImageData, factor: number): ImageData {
  return scaleNearest(src, src.width * factor, src.height * factor);
}

/** 感知加权的颜色距离平方。 */
export function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

export function nearestColor(r: number, g: number, b: number, palette: RGB[]): RGB {
  let best = palette[0], bd = Infinity;
  for (const p of palette) {
    const d = colorDist(r, g, b, p[0], p[1], p[2]);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** 把图片映射到给定调色板；dither=true 时用有序抖动（Bayer 4x4）。alpha < alphaCut 的像素变全透明。 */
export function applyPalette(src: ImageData, palette: RGB[], dither = false, alphaCut = 128): ImageData {
  const out = new ImageData(src.width, src.height);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const i = (y * src.width + x) * 4;
      if (src.data[i + 3] < alphaCut) continue;
      let r = src.data[i], g = src.data[i + 1], b = src.data[i + 2];
      if (dither) {
        const t = (bayer[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 32;
        r += t; g += t; b += t;
      }
      const c = nearestColor(r, g, b, palette);
      out.data[i] = c[0]; out.data[i + 1] = c[1]; out.data[i + 2] = c[2]; out.data[i + 3] = 255;
    }
  }
  return out;
}

/** 中位切分，从图片提取至多 n 色调色板（忽略透明像素）。 */
export function extractPalette(src: ImageData, n: number): RGB[] {
  const px: RGB[] = [];
  const step = Math.max(1, Math.floor((src.width * src.height) / 40000));
  for (let i = 0; i < src.width * src.height; i += step) {
    if (src.data[i * 4 + 3] < 128) continue;
    px.push([src.data[i * 4], src.data[i * 4 + 1], src.data[i * 4 + 2]]);
  }
  if (!px.length) return [[0, 0, 0]];
  let boxes: RGB[][] = [px];
  while (boxes.length < n) {
    let bi = -1, bRange = -1, bCh = 0;
    boxes.forEach((box, idx) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let lo = 255, hi = 0;
        for (const p of box) { lo = Math.min(lo, p[ch]); hi = Math.max(hi, p[ch]); }
        if (hi - lo > bRange) { bRange = hi - lo; bi = idx; bCh = ch; }
      }
    });
    if (bi < 0 || bRange <= 0) break;
    const box = boxes[bi].sort((a, b) => a[bCh] - b[bCh]);
    const mid = box.length >> 1;
    boxes.splice(bi, 1, box.slice(0, mid), box.slice(mid));
  }
  return boxes.map((box) => {
    const s = [0, 0, 0];
    for (const p of box) { s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; }
    return s.map((v) => Math.round(v / box.length)) as RGB;
  });
}

/** 给不透明区域外围描一圈 1px 轮廓。 */
export function addOutline(src: ImageData, color: RGB, diagonal = false): ImageData {
  const { width: w, height: h } = src;
  const out = new ImageData(new Uint8ClampedArray(src.data), w, h);
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src.data[(y * w + x) * 4 + 3] >= 128;
  const dirs = diagonal
    ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
    : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (solid(x, y)) continue;
    if (dirs.some(([dx, dy]) => solid(x + dx, y + dy))) {
      const i = (y * w + x) * 4;
      out.data[i] = color[0]; out.data[i + 1] = color[1]; out.data[i + 2] = color[2]; out.data[i + 3] = 255;
    }
  }
  return out;
}

/** 裁掉四周全透明的边，返回新图和偏移。 */
export function trimTransparent(src: ImageData): { img: ImageData; x: number; y: number } {
  let x0 = src.width, y0 = src.height, x1 = -1, y1 = -1;
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    if (src.data[(y * src.width + x) * 4 + 3] > 0) {
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
  }
  if (x1 < 0) return { img: new ImageData(1, 1), x: 0, y: 0 };
  const c = imageDataToCanvas(src);
  return { img: ctx2d(c).getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1), x: x0, y: y0 };
}

/** 把多帧横向/网格拼成 sprite sheet。 */
export function packSheet(frames: ImageData[], cols: number): ImageData {
  if (!frames.length) return new ImageData(1, 1);
  const fw = Math.max(...frames.map((f) => f.width));
  const fh = Math.max(...frames.map((f) => f.height));
  const rows = Math.ceil(frames.length / cols);
  const c = createCanvas(fw * Math.min(cols, frames.length), fh * rows);
  const ctx = ctx2d(c);
  frames.forEach((f, i) => ctx.putImageData(f, (i % cols) * fw, Math.floor(i / cols) * fh));
  return canvasToImageData(c);
}

/** 按网格切 sprite sheet。 */
export function sliceSheet(src: ImageData, cols: number, rows: number): ImageData[] {
  const fw = Math.floor(src.width / cols), fh = Math.floor(src.height / rows);
  const ctx = ctx2d(imageDataToCanvas(src));
  const out: ImageData[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(ctx.getImageData(c * fw, r * fh, fw, fh));
  return out;
}
