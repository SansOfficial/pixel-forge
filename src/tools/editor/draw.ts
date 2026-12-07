// 画板用的纯像素算法。
export type Buf = Uint8ClampedArray;
export type Color = [number, number, number, number];

/** Bresenham 直线经过的格子。 */
export function bresenham(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, x = x0, y = y0;
  for (;;) {
    out.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  return out;
}

/** 矩形（描边或填充）覆盖的格子。 */
export function rectCells(x0: number, y0: number, x1: number, y1: number, fill: boolean): [number, number][] {
  const out: [number, number][] = [];
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1);
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) {
    if (fill || x === ax || x === bx || y === ay || y === by) out.push([x, y]);
  }
  return out;
}

/** 4 连通油漆桶：替换与起点颜色完全相同（含透明）的连通区域。 */
export function floodFill(buf: Buf, w: number, h: number, x: number, y: number, c: Color): void {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const i0 = (y * w + x) * 4;
  const t = [buf[i0], buf[i0 + 1], buf[i0 + 2], buf[i0 + 3]];
  const same = (i: number) => t[3] === 0 ? buf[i + 3] === 0 : buf[i] === t[0] && buf[i + 1] === t[1] && buf[i + 2] === t[2] && buf[i + 3] === t[3];
  if (t[0] === c[0] && t[1] === c[1] && t[2] === c[2] && t[3] === c[3]) return;
  const seen = new Uint8Array(w * h);
  const stack = [y * w + x];
  while (stack.length) {
    const p = stack.pop()!;
    if (seen[p]) continue;
    seen[p] = 1;
    const i = p * 4;
    if (!same(i)) continue;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = c[3];
    const px = p % w, py = (p - px) / w;
    if (px > 0) stack.push(p - 1);
    if (px < w - 1) stack.push(p + 1);
    if (py > 0) stack.push(p - w);
    if (py < h - 1) stack.push(p + w);
  }
}
