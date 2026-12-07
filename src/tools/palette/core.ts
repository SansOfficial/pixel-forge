// 调色板工具：提取、映射、HSL 偏移。纯函数。
import { extractPalette, colorDist, hexToRgb, rgbToHex, type RGB } from '../../lib/pixel';

export function luma([r, g, b]: RGB): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** 提取至多 n 色。图中颜色数不超过 n 时直接用原色（真像素图不失真），按明度从暗到亮排序。 */
export function extractColors(img: ImageData, n: number): RGB[] {
  const d = img.data;
  const uniq = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    uniq.set(k, (uniq.get(k) ?? 0) + 1);
    if (uniq.size > n) break;
  }
  const pal: RGB[] = uniq.size <= n && uniq.size > 0
    ? [...uniq.keys()].map((k) => [(k >> 16) & 255, (k >> 8) & 255, k & 255] as RGB)
    : extractPalette(img, n);
  // 去重（中位切分可能产生相同颜色）
  const seen = new Set<string>();
  return pal.filter((c) => { const h = rgbToHex(c); if (seen.has(h)) return false; seen.add(h); return true; })
    .sort((a, b) => luma(a) - luma(b));
}

function nearestIdx(r: number, g: number, b: number, pal: RGB[]): number {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < pal.length; i++) {
    const p = pal[i];
    const dd = colorDist(r, g, b, p[0], p[1], p[2]);
    if (dd < bd) { bd = dd; bi = i; }
  }
  return bi;
}

/** 每个像素对应的调色板下标，完全透明为 -1。 */
export function indexImage(img: ImageData, pal: RGB[]): Int16Array {
  const d = img.data;
  const out = new Int16Array(img.width * img.height);
  const cache = new Map<number, number>();
  for (let p = 0; p < out.length; p++) {
    const i = p * 4;
    if (d[i + 3] === 0) { out[p] = -1; continue; }
    const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = cache.get(k);
    if (v === undefined) { v = nearestIdx(d[i], d[i + 1], d[i + 2], pal); cache.set(k, v); }
    out[p] = v;
  }
  return out;
}

export type MapMethod = 'nearest' | 'luma';

/** 把源调色板每个颜色映射到目标调色板：最近色，或按明暗顺序一一对应（换色更整齐）。 */
export function mapColors(src: RGB[], target: RGB[], method: MapMethod): RGB[] {
  if (!target.length) return src.map((c) => [...c] as RGB);
  if (method === 'nearest') return src.map((c) => target[nearestIdx(c[0], c[1], c[2], target)]);
  const ts = [...target].sort((a, b) => luma(a) - luma(b));
  const order = src.map((c, i) => [luma(c), i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const out: RGB[] = new Array(src.length);
  order.forEach(([, i], rank) => {
    const t = order.length === 1 ? Math.floor((ts.length - 1) / 2) : Math.round((rank * (ts.length - 1)) / (order.length - 1));
    out[i] = ts[t];
  });
  return out;
}

export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, s, l];
}

export function hslToRgb(hh: number, s: number, l: number): RGB {
  hh = ((hh % 360) + 360) % 360 / 360;
  if (s === 0) return [l * 255, l * 255, l * 255].map(Math.round) as RGB;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)].map((v) => Math.round(v * 255)) as RGB;
}

/** 整体偏移：色相加 dh 度，饱和度/明度按 -100..100 向 0 或 1 推。 */
export function shiftHsl(c: RGB, dh: number, ds: number, dl: number): RGB {
  if (!dh && !ds && !dl) return c;
  let [hh, s, l] = rgbToHsl(c);
  hh += dh;
  s = ds >= 0 ? s + (1 - s) * (ds / 100) : s * (1 + ds / 100);
  l = dl >= 0 ? l + (1 - l) * (dl / 100) : l * (1 + dl / 100);
  return hslToRgb(hh, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l)));
}

/** 用下标图和颜色表生成图片，保留原图 alpha。 */
export function renderIndexed(src: ImageData, idx: Int16Array, colors: RGB[]): ImageData {
  const out = new ImageData(src.width, src.height);
  const o = out.data, d = src.data;
  for (let p = 0; p < idx.length; p++) {
    const k = idx[p];
    if (k < 0) continue;
    const c = colors[k], i = p * 4;
    o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2]; o[i + 3] = d[i + 3];
  }
  return out;
}

/** 解析用户输入的 HEX 列表（空格、逗号、换行分隔，# 可省略）。 */
export function parseHexList(text: string): RGB[] {
  return (text.match(/#?\b[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) ?? []).map((s) => hexToRgb(s));
}

/** 1px 一格的调色板图（n×1）。 */
export function paletteImage(pal: RGB[]): ImageData {
  const out = new ImageData(Math.max(1, pal.length), 1);
  pal.forEach((c, i) => { out.data.set([c[0], c[1], c[2], 255], i * 4); });
  return out;
}
