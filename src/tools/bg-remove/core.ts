// 抠图去背：洪水填充 / 全局按色删除 / 收边 / 保留最大主体。纯函数。
import type { RGB } from '../../lib/pixel';

/** 容差 0–100 换算为 RGB 欧氏距离平方阈值。 */
export function tolToDist2(tol: number): number {
  const t = (tol / 100) * 441.7;
  return t * t;
}

function near(d: Uint8ClampedArray, i: number, c: RGB, max2: number): boolean {
  const dr = d[i] - c[0], dg = d[i + 1] - c[1], db = d[i + 2] - c[2];
  return dr * dr + dg * dg + db * db <= max2;
}

/** 从种子点做 4 连通洪水填充，返回要删除的掩码（1 = 背景）。已透明的像素视为背景并可穿过。 */
export function floodMask(img: ImageData, seeds: [number, number][], tol: number): Uint8Array {
  const { width: w, height: hh, data: d } = img;
  const mask = new Uint8Array(w * hh);
  const max2 = tolToDist2(tol);
  const stack = new Int32Array(w * hh);
  for (const [sx, sy] of seeds) {
    if (sx < 0 || sy < 0 || sx >= w || sy >= hh) continue;
    const si = sy * w + sx;
    if (mask[si]) continue;
    const c: RGB = [d[si * 4], d[si * 4 + 1], d[si * 4 + 2]];
    const seedTransparent = d[si * 4 + 3] < 128;
    let sp = 0;
    stack[sp++] = si;
    mask[si] = 1;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      const tryPush = (q: number) => {
        if (mask[q]) return;
        const a = d[q * 4 + 3] < 128;
        if (a || (!seedTransparent && near(d, q * 4, c, max2))) { mask[q] = 1; stack[sp++] = q; }
      };
      if (x > 0) tryPush(p - 1);
      if (x < w - 1) tryPush(p + 1);
      if (y > 0) tryPush(p - w);
      if (y < hh - 1) tryPush(p + w);
    }
  }
  return mask;
}

/** 全局删除：与任一颜色相近的像素都删除。 */
export function colorMask(img: ImageData, colors: RGB[], tol: number): Uint8Array {
  const { width: w, height: hh, data: d } = img;
  const mask = new Uint8Array(w * hh);
  const max2 = tolToDist2(tol);
  for (let p = 0; p < w * hh; p++) {
    const i = p * 4;
    if (d[i + 3] < 128) { mask[p] = 1; continue; }
    for (const c of colors) if (near(d, i, c, max2)) { mask[p] = 1; break; }
  }
  return mask;
}

/** 收缩 n 像素：与背景相邻的前景像素变为背景（4 邻域）。 */
export function erodeMask(mask: Uint8Array, w: number, hh: number, n = 1): Uint8Array {
  let cur = mask;
  for (let k = 0; k < n; k++) {
    const next = new Uint8Array(cur);
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (cur[p]) continue;
      if ((x > 0 && cur[p - 1]) || (x < w - 1 && cur[p + 1]) || (y > 0 && cur[p - w]) || (y < hh - 1 && cur[p + w])) next[p] = 1;
    }
    cur = next;
  }
  return cur;
}

/** 只保留最大的 8 连通前景区域。 */
export function keepLargest(mask: Uint8Array, w: number, hh: number): Uint8Array {
  const label = new Int32Array(w * hh);
  const stack = new Int32Array(w * hh);
  let bestLabel = 0, bestSize = 0, cur = 0;
  for (let s = 0; s < w * hh; s++) {
    if (mask[s] || label[s]) continue;
    cur++;
    let sp = 0, size = 0;
    stack[sp++] = s;
    label[s] = cur;
    while (sp) {
      const p = stack[--sp];
      size++;
      const x = p % w, y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= hh) continue;
        const q = ny * w + nx;
        if (!mask[q] && !label[q]) { label[q] = cur; stack[sp++] = q; }
      }
    }
    if (size > bestSize) { bestSize = size; bestLabel = cur; }
  }
  const out = new Uint8Array(mask);
  if (!bestLabel) return out;
  for (let p = 0; p < w * hh; p++) if (!out[p] && label[p] !== bestLabel) out[p] = 1;
  return out;
}

/** 按掩码输出透明图。 */
export function applyMask(img: ImageData, mask: Uint8Array): ImageData {
  const out = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  for (let p = 0; p < mask.length; p++) if (mask[p]) {
    const i = p * 4;
    out.data[i] = 0; out.data[i + 1] = 0; out.data[i + 2] = 0; out.data[i + 3] = 0;
  }
  return out;
}

/** 四角像素位置，去掉颜色相近的重复项。 */
export function cornerSeeds(img: ImageData): [number, number][] {
  const { width: w, height: hh, data: d } = img;
  const pts: [number, number][] = [[0, 0], [w - 1, 0], [0, hh - 1], [w - 1, hh - 1]];
  const out: [number, number][] = [];
  for (const p of pts) {
    const i = (p[1] * w + p[0]) * 4;
    const dup = out.some(([x, y]) => {
      const j = (y * w + x) * 4;
      return Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) < 12;
    });
    if (!dup) out.push(p);
  }
  return out;
}

export function pixelColor(img: ImageData, x: number, y: number): RGB {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
