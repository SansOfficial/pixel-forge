// 特效用的硬边像素绘制：所有图形写进强度缓冲（0..1），最后量化到 4–6 阶调色板。
// 不用 canvas 路径/arc，保证无抗锯齿。
import type { RGB } from '../../lib/pixel';

export const TAU = Math.PI * 2;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeOut = (t: number) => 1 - (1 - clamp01(t)) * (1 - clamp01(t));

/** 整数坐标哈希噪声，返回 0..1。 */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class Buf {
  v: Float32Array;
  constructor(public w: number, public h: number) {
    this.v = new Float32Array(w * h);
  }

  /** 取最大值混合写入一个像素。 */
  set(x: number, y: number, val: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || val <= 0) return;
    const i = y * this.w + x;
    if (val > this.v[i]) this.v[i] = val;
  }

  /** Bresenham 直线。 */
  line(x0: number, y0: number, x1: number, y1: number, val: number): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 4096; guard++) {
      this.set(x0, y0, val);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  /** 中点画圆（空心，1px）。 */
  circle(cx: number, cy: number, r: number, val: number): void {
    cx = Math.round(cx); cy = Math.round(cy); r = Math.round(r);
    if (r <= 0) { this.set(cx, cy, val); return; }
    let x = r, y = 0, err = 1 - r;
    while (x >= y) {
      this.set(cx + x, cy + y, val); this.set(cx - x, cy + y, val);
      this.set(cx + x, cy - y, val); this.set(cx - x, cy - y, val);
      this.set(cx + y, cy + x, val); this.set(cx - y, cy + x, val);
      this.set(cx + y, cy - x, val); this.set(cx - y, cy - x, val);
      y++;
      if (err < 0) err += 2 * y + 1;
      else { x--; err += 2 * (y - x) + 1; }
    }
  }

  /** 中点椭圆（空心，1px）。 */
  ellipse(cx: number, cy: number, rx: number, ry: number, val: number): void {
    cx = Math.round(cx); cy = Math.round(cy); rx = Math.round(rx); ry = Math.round(ry);
    if (rx <= 0 || ry <= 0) { this.line(cx - rx, cy, cx + rx, cy, val); return; }
    const p4 = (x: number, y: number) => {
      this.set(cx + x, cy + y, val); this.set(cx - x, cy + y, val);
      this.set(cx + x, cy - y, val); this.set(cx - x, cy - y, val);
    };
    const rx2 = rx * rx, ry2 = ry * ry;
    let x = 0, y = ry, px = 0, py = 2 * rx2 * y;
    let p = ry2 - rx2 * ry + 0.25 * rx2;
    while (px < py) {
      p4(x, y);
      x++; px += 2 * ry2;
      if (p < 0) p += ry2 + px;
      else { y--; py -= 2 * rx2; p += ry2 + px - py; }
    }
    p = ry2 * (x + 0.5) * (x + 0.5) + rx2 * (y - 1) * (y - 1) - rx2 * ry2;
    while (y >= 0) {
      p4(x, y);
      y--; py -= 2 * rx2;
      if (p > 0) p += rx2 - py;
      else { x++; px += 2 * ry2; p += rx2 - py + px; }
    }
  }

  /** 实心圆。 */
  disc(cx: number, cy: number, r: number, val: number): void {
    this.glow(cx, cy, r, val, val);
  }

  /** 实心圆，强度从中心 vc 线性过渡到边缘 ve（量化后形成同心色阶）。 */
  glow(cx: number, cy: number, r: number, vc: number, ve: number): void {
    const ix = Math.round(cx), iy = Math.round(cy);
    if (r < 0.5) { this.set(ix, iy, vc); return; }
    const ri = Math.ceil(r), lim = r * r + r * 0.6;
    for (let dy = -ri; dy <= ri; dy++) for (let dx = -ri; dx <= ri; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 > lim) continue;
      this.set(ix + dx, iy + dy, vc + (ve - vc) * Math.min(1, Math.sqrt(d2) / r));
    }
  }

  /** 实心三角形（边函数判定，像素中心采样）。 */
  tri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, val: number): void {
    const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx));
    const y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy));
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 0.01) { this.line(ax, ay, bx, by, val); this.line(bx, by, cx, cy, val); return; }
    const s = area > 0 ? 1 : -1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x, py = y;
      const w0 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * s;
      const w1 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * s;
      const w2 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * s;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) this.set(x, y, val);
    }
  }

  /** 十字星：中心 val，臂长 s，臂端略暗。 */
  plus(x: number, y: number, s: number, val: number): void {
    this.set(x, y, val);
    for (let k = 1; k <= s; k++) {
      const v = val * (1 - (k / (s + 1)) * 0.45);
      this.set(x + k, y, v); this.set(x - k, y, v); this.set(x, y + k, v); this.set(x, y - k, v);
    }
  }

  /** 按块噪声挖洞，k ∈ 0..1 越大洞越多（同 seed 时洞随 k 单调扩大，用于消散）。 */
  erode(k: number, seed: number, cell = 2): void {
    if (k <= 0) return;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = y * this.w + x;
      if (this.v[i] <= 0) continue;
      const n = hash2(Math.floor(x / cell), Math.floor(y / cell), seed) * 0.75 + hash2(x, y, seed + 1) * 0.25;
      if (n < k) this.v[i] = 0;
    }
  }
}

/** 强度缓冲 → ImageData：按 ramp 阶数硬量化，gain 调整整体亮度。 */
export function render(buf: Buf, ramp: RGB[], gain = 1): ImageData {
  const out = new ImageData(buf.w, buf.h);
  const n = ramp.length;
  for (let i = 0; i < buf.v.length; i++) {
    const v = buf.v[i] * gain;
    if (v < 0.06) continue;
    const c = ramp[Math.min(n - 1, Math.floor(v * n))];
    const o = i * 4;
    out.data[o] = c[0]; out.data[o + 1] = c[1]; out.data[o + 2] = c[2]; out.data[o + 3] = 255;
  }
  return out;
}
