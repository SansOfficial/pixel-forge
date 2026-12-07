// 自动拼接：16 格角掩码（Wang corner）与 47 格 blob（8 邻接）。
import { shade, type RGB } from '../../lib/pixel';

export type SetKind = '16' | '47';

// 16 格：bit0 左上、bit1 右上、bit2 左下、bit3 右下（该角为上层时置 1）。
export const C_TL = 1, C_TR = 2, C_BL = 4, C_BR = 8;
// 47 格：8 邻接，角只在两条相邻边都是上层时计入。
export const N = 1, NE = 2, E = 4, SE = 8, S = 16, SW = 32, W = 64, NW = 128;

export function canonBlob(m: number): number {
  if (!(m & N && m & E)) m &= ~NE;
  if (!(m & S && m & E)) m &= ~SE;
  if (!(m & S && m & W)) m &= ~SW;
  if (!(m & N && m & W)) m &= ~NW;
  return m;
}

export const BLOB_MASKS: number[] = [...new Set(Array.from({ length: 256 }, (_, i) => canonBlob(i)))].sort((a, b) => a - b);
export const BLOB_INDEX = new Map(BLOB_MASKS.map((m, i) => [m, i]));
/** 47 格集里第 48 格放纯下层，方便 Tiled 填充。 */
export const BLOB_LOWER_INDEX = 47;

/** 按覆盖图合成：上层边缘压暗一圈，下层贴边处投一圈阴影。 */
function composite(cov: Uint8Array, up: ImageData, low: ImageData, size: number): ImageData {
  const out = new ImageData(size, size);
  const at = (x: number, y: number) => cov[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const c = cov[y * size + x];
    const src = c ? up : low;
    let rgb: RGB = [src.data[i], src.data[i + 1], src.data[i + 2]];
    const border = at(x - 1, y) !== c || at(x + 1, y) !== c || at(x, y - 1) !== c || at(x, y + 1) !== c;
    if (border) rgb = shade(rgb, c ? -0.22 : -0.35);
    else if (!c && at(x, y - 2) === 1) rgb = shade(rgb, -0.15);
    out.data[i] = rgb[0]; out.data[i + 1] = rgb[1]; out.data[i + 2] = rgb[2]; out.data[i + 3] = 255;
  }
  return out;
}

export function cornerTile(mask: number, up: ImageData, low: ImageData, en: Float32Array, size: number): ImageData {
  const tl = mask & C_TL ? 1 : 0, tr = mask & C_TR ? 1 : 0, bl = mask & C_BL ? 1 : 0, br = mask & C_BR ? 1 : 0;
  const cov = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5) / size, v = (y + 0.5) / size;
    const f = tl * (1 - u) * (1 - v) + tr * u * (1 - v) + bl * (1 - u) * v + br * u * v;
    cov[y * size + x] = f + (en[y * size + x] - 0.5) * 0.5 > 0.5 ? 1 : 0;
  }
  return composite(cov, up, low, size);
}

export function blobTile(mask: number, up: ImageData, low: ImageData, en: Float32Array, size: number): ImageData {
  const m = size * 0.28, R = m * 2;
  const cov = new Uint8Array(size * size);
  const has = (b: number) => (mask & b) !== 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const e = (en[y * size + x] - 0.5) * size * 0.32;
    const px = x + 0.5, py = y + 0.5, qx = size - px, qy = size - py;
    let low = (!has(N) && py < m + e) || (!has(S) && qy < m + e) || (!has(W) && px < m + e) || (!has(E) && qx < m + e);
    // 外角圆化
    const outer = (a: boolean, b: boolean, dx: number, dy: number) => !a && !b && dx < R && dy < R && Math.hypot(R - dx, R - dy) > R - m + e;
    low ||= outer(has(N), has(W), px, py) || outer(has(N), has(E), qx, py) || outer(has(S), has(W), px, qy) || outer(has(S), has(E), qx, qy);
    // 内角缺口
    const inner = (a: number, b: number, c: number, dx: number, dy: number) => has(a) && has(b) && !has(c) && Math.hypot(dx, dy) < m + e;
    low ||= inner(N, W, NW, px, py) || inner(N, E, NE, qx, py) || inner(S, W, SW, px, qy) || inner(S, E, SE, qx, qy);
    cov[y * size + x] = low ? 0 : 1;
  }
  return composite(cov, up, low, size);
}

/** 生成整套瓦片（按集内顺序）。 */
export function buildSet(kind: SetKind, up: ImageData, low: ImageData, en: Float32Array, size: number): ImageData[] {
  if (kind === '16') return Array.from({ length: 16 }, (_, m) => cornerTile(m, up, low, en, size));
  return [...BLOB_MASKS.map((m) => blobTile(m, up, low, en, size)), low];
}

export const setCols = (kind: SetKind) => (kind === '16' ? 4 : 8);

/** 47 格 blob 的邻接掩码 → 文字说明。 */
export function blobBits(m: number): string {
  const names: [number, string][] = [[N, '上'], [NE, '右上'], [E, '右'], [SE, '右下'], [S, '下'], [SW, '左下'], [W, '左'], [NW, '左上']];
  const on = names.filter(([b]) => m & b).map(([, n]) => n);
  return on.length ? on.join('·') : '孤立';
}
export function cornerBits(m: number): string {
  const names: [number, string][] = [[C_TL, '左上'], [C_TR, '右上'], [C_BL, '左下'], [C_BR, '右下']];
  const on = names.filter(([b]) => m & b).map(([, n]) => n);
  return on.length ? on.join('·') : '全下层';
}

/** Tiled wangid：top,topright,right,bottomright,bottom,bottomleft,left,topleft；1=下层 2=上层。 */
export function wangId(kind: SetKind, idx: number): string {
  if (kind === '16') {
    const m = idx, c = (b: number) => (m & b ? 2 : 1);
    return [0, c(C_TR), 0, c(C_BR), 0, c(C_BL), 0, c(C_TL)].join(',');
  }
  if (idx === BLOB_LOWER_INDEX) return '1,1,1,1,1,1,1,1';
  const m = BLOB_MASKS[idx], c = (b: number) => (m & b ? 2 : 1);
  return [c(N), c(NE), c(E), c(SE), c(S), c(SW), c(W), c(NW)].join(',');
}
