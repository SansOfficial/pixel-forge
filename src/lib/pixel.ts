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

/** 把相近的颜色聚成一类（按出现次数从多到少，离已有类中心的感知距离平方 < mergeBelow 就并进去，否则另起一类），返回各类的加权平均色，按像素数从多到少。
 * AI 伪像素图读回后常是「少数几种真颜色 + 每种周围一圈噪声」：类数不超过限色数时直接用它当调色板，小面积的真颜色（眼白、高光）不会被中位切分并掉。 */
export function clusterColors(src: ImageData, mergeBelow: number): RGB[] {
  const hist = new Map<number, number>();
  const d = src.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; hist.set(k, (hist.get(k) ?? 0) + 1); }
  const cl: { c: RGB; s: [number, number, number]; n: number }[] = [];
  for (const [k, n] of [...hist].sort((a, b) => b[1] - a[1])) {
    const r = k >> 16, g = (k >> 8) & 255, b = k & 255;
    const hit = cl.find((q) => colorDist(r, g, b, q.c[0], q.c[1], q.c[2]) < mergeBelow);
    if (hit) { hit.s[0] += r * n; hit.s[1] += g * n; hit.s[2] += b * n; hit.n += n; hit.c = hit.s.map((v) => Math.round(v / hit.n)) as RGB; }
    else cl.push({ c: [r, g, b], s: [r * n, g * n, b * n], n });
  }
  return cl.sort((a, b) => b.n - a.n).map((q) => q.c);
}

/** 用 k-means 迭代微调调色板（以中位切分的结果为初值）：小面积但显眼的颜色（肤色、金饰）不容易被大块颜色吞掉。按颜色直方图算，与图片像素数无关。
 * mergeBelow > 0 时，感知距离平方（colorDist）小于它的两色合并成一色再迭代：AI 图里同一块颜色的细微噪声不再占掉几个调色板位置。 */
export function refinePalette(src: ImageData, palette: RGB[], iters = 10, mergeBelow = 0): RGB[] {
  const hist = new Map<number, number>();
  const d = src.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; hist.set(k, (hist.get(k) ?? 0) + 1); }
  let pal = palette.map((c) => [...c] as RGB);
  let pop: number[] = [];
  for (;;) {
    for (let it = 0; it < iters; it++) {
      const acc = pal.map(() => [0, 0, 0, 0]);
      for (const [k, n] of hist) {
        const r = k >> 16, g = (k >> 8) & 255, b = k & 255;
        let bi = 0, bd = Infinity;
        pal.forEach((p, j) => { const dd = colorDist(r, g, b, p[0], p[1], p[2]); if (dd < bd) { bd = dd; bi = j; } });
        const a = acc[bi]; a[0] += r * n; a[1] += g * n; a[2] += b * n; a[3] += n;
      }
      pop = acc.map((a) => a[3]);
      const next = pal.map((p, j) => (acc[j][3] ? [acc[j][0], acc[j][1], acc[j][2]].map((v) => Math.round(v / acc[j][3])) as RGB : p));
      const same = next.every((p, j) => p[0] === pal[j][0] && p[1] === pal[j][1] && p[2] === pal[j][2]);
      pal = next;
      if (same) break;
    }
    if (!(mergeBelow > 0) || pal.length < 2) return pal;
    let bi = -1, bj = -1, bd = Infinity;
    for (let i = 0; i < pal.length; i++) for (let j = i + 1; j < pal.length; j++) {
      const dd = colorDist(pal[i][0], pal[i][1], pal[i][2], pal[j][0], pal[j][1], pal[j][2]);
      if (dd < bd) { bd = dd; bi = i; bj = j; }
    }
    if (bd >= mergeBelow) return pal;
    const n = pop[bi] + pop[bj] || 1;
    pal[bi] = [0, 1, 2].map((c) => Math.round((pal[bi][c] * pop[bi] + pal[bj][c] * pop[bj]) / n)) as RGB;
    pal.splice(bj, 1);
  }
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

/** 裁出矩形区域（超出原图的部分为透明）。纯像素拷贝，不经过 canvas，Node 里也能用。 */
export function cropImage(src: ImageData, x: number, y: number, w: number, h: number): ImageData {
  const out = new ImageData(Math.max(1, w), Math.max(1, h));
  for (let yy = 0; yy < h; yy++) {
    const sy = y + yy;
    if (sy < 0 || sy >= src.height) continue;
    const sx0 = Math.max(0, x), sx1 = Math.min(src.width, x + w);
    if (sx1 <= sx0) continue;
    out.data.set(src.data.subarray((sy * src.width + sx0) * 4, (sy * src.width + sx1) * 4), (yy * w + (sx0 - x)) * 4);
  }
  return out;
}

/** 把 src 画到 dst 的 (x, y)（原地修改 dst）。over=false 时整块覆盖（同 putImageData）；over=true 时只画 alpha > 0 的像素。 */
export function paste(dst: ImageData, src: ImageData, x: number, y: number, over = false): ImageData {
  for (let sy = 0; sy < src.height; sy++) {
    const dy = y + sy;
    if (dy < 0 || dy >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = x + sx;
      if (dx < 0 || dx >= dst.width) continue;
      const si = (sy * src.width + sx) * 4, di = (dy * dst.width + dx) * 4;
      if (over && src.data[si + 3] === 0) continue;
      dst.data[di] = src.data[si]; dst.data[di + 1] = src.data[si + 1]; dst.data[di + 2] = src.data[si + 2]; dst.data[di + 3] = src.data[si + 3];
    }
  }
  return dst;
}

/** alpha ≥ alphaMin 的像素的包围盒；没有就返回 null。 */
export function opaqueBounds(src: ImageData, alphaMin = 1): { x: number; y: number; w: number; h: number } | null {
  let x0 = src.width, y0 = src.height, x1 = -1, y1 = -1;
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    if (src.data[(y * src.width + x) * 4 + 3] >= alphaMin) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** 裁掉四周全透明的边，返回新图和偏移。 */
export function trimTransparent(src: ImageData): { img: ImageData; x: number; y: number } {
  const b = opaqueBounds(src);
  if (!b) return { img: new ImageData(1, 1), x: 0, y: 0 };
  return { img: cropImage(src, b.x, b.y, b.w, b.h), x: b.x, y: b.y };
}

/** 把多帧横向/网格拼成 sprite sheet。 */
export function packSheet(frames: ImageData[], cols: number): ImageData {
  if (!frames.length) return new ImageData(1, 1);
  const fw = Math.max(...frames.map((f) => f.width));
  const fh = Math.max(...frames.map((f) => f.height));
  const rows = Math.ceil(frames.length / cols);
  const out = new ImageData(fw * Math.min(cols, frames.length), fh * rows);
  frames.forEach((f, i) => paste(out, f, (i % cols) * fw, Math.floor(i / cols) * fh));
  return out;
}

/** 按网格切 sprite sheet。 */
export function sliceSheet(src: ImageData, cols: number, rows: number): ImageData[] {
  const fw = Math.floor(src.width / cols), fh = Math.floor(src.height / rows);
  const out: ImageData[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push(cropImage(src, c * fw, r * fh, fw, fh));
  return out;
}

// ---------- 验收统计（口径与量参考游戏时的 pxstat.py / lum.py 一致） ----------

/** 亮度（Rec.601 加权，0–255）。描边「近黑」按它 < 64 判。 */
export function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 不透明 / 全透明 / 半透明（0 < alpha < 255）像素数。 */
export function alphaStats(src: ImageData): { opaque: number; transparent: number; semi: number } {
  let opaque = 0, transparent = 0, semi = 0;
  for (let i = 3; i < src.data.length; i += 4) {
    const a = src.data[i];
    if (a === 255) opaque++; else if (a === 0) transparent++; else semi++;
  }
  return { opaque, transparent, semi };
}

const solidAt = (src: ImageData, x: number, y: number) => x >= 0 && y >= 0 && x < src.width && y < src.height && src.data[(y * src.width + x) * 4 + 3] >= 128;

/** 外轮廓像素：不透明、且上下左右至少一个邻居透明（或在图外）。 */
export function isEdgePixel(src: ImageData, x: number, y: number): boolean {
  return solidAt(src, x, y) && !(solidAt(src, x - 1, y) && solidAt(src, x + 1, y) && solidAt(src, x, y - 1) && solidAt(src, x, y + 1));
}

/** 描边统计：外轮廓像素数、其中亮度 < darkLuma 的数量和比例，以及不够黑的轮廓像素坐标（最多 limit 个）。 */
export function outlineStats(src: ImageData, darkLuma = 64, limit = 20): { edge: number; dark: number; ratio: number; light: [number, number][] } {
  let edge = 0, dark = 0;
  const light: [number, number][] = [];
  for (let y = 0; y < src.height; y++) for (let x = 0; x < src.width; x++) {
    if (!isEdgePixel(src, x, y)) continue;
    edge++;
    const i = (y * src.width + x) * 4;
    if (luma(src.data[i], src.data[i + 1], src.data[i + 2]) < darkLuma) dark++;
    else if (light.length < limit) light.push([x, y]);
  }
  return { edge, dark, ratio: edge ? dark / edge : 0, light };
}

/** 孤立单像素：不透明、且周围 8 格里没有一个同色不透明像素（「噪点」）。返回数量、占不透明像素的比例和坐标（最多 limit 个）。 */
export function isolatedPixels(src: ImageData, limit = 20): { count: number; ratio: number; points: [number, number][] } {
  const { width: w, height: h, data: d } = src;
  let count = 0, total = 0;
  const points: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 128) continue;
    total++;
    let alone = true;
    for (let dy = -1; dy <= 1 && alone; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = (ny * w + nx) * 4;
      if (d[j + 3] >= 128 && d[j] === d[i] && d[j + 1] === d[i + 1] && d[j + 2] === d[i + 2]) { alone = false; break; }
    }
    if (!alone) continue;
    count++;
    if (points.length < limit) points.push([x, y]);
  }
  return { count, ratio: total ? count / total : 0, points };
}

/** WCAG 相对亮度（线性化 sRGB）。 */
export function relLuminance(r: number, g: number, b: number): number {
  const ch = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** 不透明像素（alpha ≥ 128）的平均相对亮度；没有不透明像素返回 0。 */
export function meanRelLuminance(src: ImageData): number {
  let s = 0, n = 0;
  for (let i = 0; i < src.data.length; i += 4) if (src.data[i + 3] >= 128) { s += relLuminance(src.data[i], src.data[i + 1], src.data[i + 2]); n++; }
  return n ? s / n : 0;
}

/** 对比度 (亮 + 0.05) / (暗 + 0.05)，≥ 1。 */
export function contrastRatio(l1: number, l2: number): number {
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 不透明像素用到的颜色（0xRRGGBB）。 */
export function colorSet(src: ImageData): Set<number> {
  const s = new Set<number>();
  for (let i = 0; i < src.data.length; i += 4) if (src.data[i + 3] >= 128) s.add((src.data[i] << 16) | (src.data[i + 1] << 8) | src.data[i + 2]);
  return s;
}

/** 整像素平移第 y0..y1-1 行（一条横带）dx、dy 像素，盖在其余部分上面；不重采样、不产生新颜色。用来做呼吸、起伏这类部件位移帧。 */
export function moveBand(src: ImageData, y0: number, y1: number, dx: number, dy: number): ImageData {
  const band = cropImage(src, 0, y0, src.width, y1 - y0);
  const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height);
  out.data.fill(0, y0 * src.width * 4, y1 * src.width * 4);
  return paste(out, band, dx, y0 + dy, true);
}

/** 补描边：外轮廓上亮度 ≥ darkLuma 的像素（缺描边的地方），把它上下左右的透明邻格涂成图里最暗的颜色。不引入新颜色；最暗色本身不够黑时也照涂，由验收报出。
 * 贴着图边的轮廓没有地方往外涂：调用前先四周各留 1 像素透明边。 */
export function fixOutline(src: ImageData, darkLuma = 64): { img: ImageData; added: number; color: RGB | null } {
  const { width: w, height: h, data: d } = src;
  let best = -1, bl = Infinity;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) { const l = luma(d[i], d[i + 1], d[i + 2]); if (l < bl) { bl = l; best = i; } }
  const out = new ImageData(new Uint8ClampedArray(d), w, h);
  if (best < 0) return { img: out, added: 0, color: null };
  const color: RGB = [d[best], d[best + 1], d[best + 2]];
  let added = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!isEdgePixel(src, x, y)) continue;
    const i = (y * w + x) * 4;
    if (luma(d[i], d[i + 1], d[i + 2]) < darkLuma) continue;
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = (ny * w + nx) * 4;
      if (d[j + 3] >= 128 || out.data[j + 3] === 255) continue;
      out.data[j] = color[0]; out.data[j + 1] = color[1]; out.data[j + 2] = color[2]; out.data[j + 3] = 255;
      added++;
    }
  }
  return { img: out, added, color };
}
