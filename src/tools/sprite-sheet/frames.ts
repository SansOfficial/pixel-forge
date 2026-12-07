// 帧数据：切分、检测、统一尺寸、合成精灵表、导出 JSON。
import { canvasToImageData, createCanvas, ctx2d, imageDataToCanvas, trimTransparent } from '../../lib/pixel';

/** src 为可选的原始图（视频工具里后处理前的帧），复制帧时一并带上。 */
export interface Frame { id: number; img: ImageData; enabled: boolean; src?: ImageData }
export interface Rect { x: number; y: number; w: number; h: number }

let seq = 0;
export function newFrame(img: ImageData, src?: ImageData): Frame {
  return { id: ++seq, img, enabled: true, src };
}

/** 按行列数切。 */
export function gridRects(W: number, H: number, cols: number, rows: number): Rect[] {
  const fw = Math.floor(W / cols), fh = Math.floor(H / rows);
  if (fw < 1 || fh < 1) return [];
  const out: Rect[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: c * fw, y: r * fh, w: fw, h: fh });
  return out;
}

/** 按单帧宽高切（剩余不足一帧的边丢弃）。 */
export function sizeRects(W: number, H: number, fw: number, fh: number): Rect[] {
  if (fw < 1 || fh < 1) return [];
  const cols = Math.floor(W / fw), rows = Math.floor(H / fh);
  return gridRects(cols * fw, rows * fh, cols, rows);
}

/** 自动检测：先按全透明行分出行带，再在每个行带里按全透明列分帧。 */
export function autoRects(img: ImageData): Rect[] {
  const { width: w, height: h, data } = img;
  const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 0;
  const runs = (n: number, filled: (i: number) => boolean): [number, number][] => {
    const out: [number, number][] = [];
    let s = -1;
    for (let i = 0; i <= n; i++) {
      const f = i < n && filled(i);
      if (f && s < 0) s = i;
      else if (!f && s >= 0) { out.push([s, i]); s = -1; }
    }
    return out;
  };
  const rects: Rect[] = [];
  for (const [y0, y1] of runs(h, (y) => { for (let x = 0; x < w; x++) if (solid(x, y)) return true; return false; })) {
    for (const [x0, x1] of runs(w, (x) => { for (let y = y0; y < y1; y++) if (solid(x, y)) return true; return false; })) {
      rects.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  return rects;
}

/** 透明分隔检测出的帧若正好各占规则网格的一格（标准精灵表），返回该网格的行列数；
 * 按网格切能保留整格大小和帧在格内的位置，避免动画抖动。对不上时返回 null。 */
export function gridFromRects(W: number, H: number, rects: Rect[]): { cols: number; rows: number } | null {
  if (rects.length < 2) return null;
  const perBand = new Map<number, number>();
  for (const r of rects) perBand.set(r.y, (perBand.get(r.y) ?? 0) + 1);
  const cols = Math.max(...perBand.values()), rows = perBand.size;
  if (W % cols || H % rows) return null;
  const fw = W / cols, fh = H / rows, used = new Set<number>();
  for (const r of rects) {
    const c = Math.floor(r.x / fw), rr = Math.floor(r.y / fh);
    if (Math.floor((r.x + r.w - 1) / fw) !== c || Math.floor((r.y + r.h - 1) / fh) !== rr) return null;
    if (used.has(rr * cols + c)) return null;
    used.add(rr * cols + c);
  }
  return { cols, rows };
}

export function isEmpty(img: ImageData): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) return false;
  return true;
}

export function cropRects(img: ImageData, rects: Rect[]): ImageData[] {
  const ctx = ctx2d(imageDataToCanvas(img));
  return rects.map((r) => ctx.getImageData(r.x, r.y, r.w, r.h));
}

export function cloneImage(img: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

export interface ProcOpts { trim: boolean; uniform: boolean; bottom: boolean }
/** 处理后的帧：img 为最终图，src* 为它在原始帧中的位置（JSON 的 spriteSourceSize 用）。 */
export interface Proc { img: ImageData; offX: number; offY: number; srcW: number; srcH: number; trimmed: boolean }

/** 把不同尺寸的帧放到同一画布尺寸里：水平居中，bottom=true 时底部对齐，否则垂直居中。 */
export function uniformize(imgs: ImageData[], bottom: boolean): ImageData[] {
  if (!imgs.length) return [];
  const W = Math.max(...imgs.map((f) => f.width));
  const H = Math.max(...imgs.map((f) => f.height));
  return imgs.map((f) => {
    if (f.width === W && f.height === H) return f;
    const c = createCanvas(W, H);
    ctx2d(c).putImageData(f, Math.floor((W - f.width) / 2), bottom ? H - f.height : Math.floor((H - f.height) / 2));
    return canvasToImageData(c);
  });
}

export function processFrames(imgs: ImageData[], o: ProcOpts): Proc[] {
  let items: Proc[] = imgs.map((img) => {
    if (!o.trim) return { img, offX: 0, offY: 0, srcW: img.width, srcH: img.height, trimmed: false };
    const t = trimTransparent(img);
    const trimmed = t.img.width !== img.width || t.img.height !== img.height;
    return { img: t.img, offX: t.x, offY: t.y, srcW: img.width, srcH: img.height, trimmed };
  });
  if (o.uniform && items.length) {
    const u = uniformize(items.map((i) => i.img), o.bottom);
    items = u.map((img) => ({ img, offX: 0, offY: 0, srcW: img.width, srcH: img.height, trimmed: false }));
  }
  return items;
}

/** 按列数排布（每行高度取该行最高帧），padding 为帧间距。 */
export function composeSheet(items: Proc[], cols: number, pad: number): { sheet: ImageData; rects: Rect[] } {
  if (!items.length) return { sheet: new ImageData(1, 1), rects: [] };
  cols = Math.max(1, Math.min(cols, items.length));
  const rects: Rect[] = [];
  let y = 0, sheetW = 0;
  for (let i = 0; i < items.length; i += cols) {
    const row = items.slice(i, i + cols);
    const rowH = Math.max(...row.map((r) => r.img.height));
    let x = 0;
    for (const it of row) {
      rects.push({ x, y, w: it.img.width, h: it.img.height });
      x += it.img.width + pad;
    }
    sheetW = Math.max(sheetW, x - pad);
    y += rowH + pad;
  }
  const c = createCanvas(sheetW, y - pad);
  const ctx = ctx2d(c);
  items.forEach((it, i) => ctx.putImageData(it.img, rects[i].x, rects[i].y));
  return { sheet: canvasToImageData(c), rects };
}

/** Aseprite / TexturePacker 通用的 hash 格式。 */
export function sheetJson(items: Proc[], rects: Rect[], sheet: ImageData, image: string, base: string, durationMs: number): string {
  const frames: Record<string, unknown> = {};
  items.forEach((it, i) => {
    const r = rects[i];
    frames[`${base}_${i}.png`] = {
      frame: { x: r.x, y: r.y, w: r.w, h: r.h },
      rotated: false,
      trimmed: it.trimmed,
      spriteSourceSize: { x: it.offX, y: it.offY, w: r.w, h: r.h },
      sourceSize: { w: it.srcW, h: it.srcH },
      duration: durationMs,
    };
  });
  return JSON.stringify({
    frames,
    meta: {
      app: 'PixelForge',
      version: '1.0',
      image,
      format: 'RGBA8888',
      size: { w: sheet.width, h: sheet.height },
      scale: '1',
      frameTags: [],
    },
  }, null, 2);
}

export function pngBytes(img: ImageData): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    imageDataToCanvas(img).toBlob((b) => {
      if (!b) { reject(new Error('PNG 编码失败')); return; }
      b.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)), reject);
    }, 'image/png');
  });
}

/** 读图片文件为 ImageData，读完立即释放 objectURL。 */
export async function readImageFile(file: Blob): Promise<ImageData> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('图片无法解码'));
      i.src = url;
    });
    const c = createCanvas(img.naturalWidth, img.naturalHeight);
    ctx2d(c).drawImage(img, 0, 0);
    return canvasToImageData(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}
