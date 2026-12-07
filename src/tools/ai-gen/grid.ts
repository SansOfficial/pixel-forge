// 伪像素图 → 真实像素：检测像素格大小，按格取众数色缩回；以及四角取色洪水填充去背。
// 只依赖 {width,height,data} 结构，不用 ImageData 构造函数，可在 node 里自测。

export interface Px {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface AxisGrid {
  size: number;
  offset: number;
  /** 落在格线上的边缘能量占比 0..1 */
  score: number;
}

export interface GridResult {
  x: AxisGrid;
  y: AxisGrid;
}

const NOISE = 14;

/** 沿某个轴的相邻像素差分能量：E[i] = 第 i-1 与第 i 列（或行）之间的差异总和，小于噪声阈值的差异忽略。 */
export function diffProfile(img: Px, axis: 'x' | 'y'): Float64Array {
  const { width: w, height: h, data } = img;
  const len = axis === 'x' ? w : h;
  const E = new Float64Array(len);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const pos = axis === 'x' ? x : y;
      if (pos === 0) continue;
      const i = (y * w + x) * 4;
      const j = axis === 'x' ? i - 4 : i - w * 4;
      const d = Math.max(
        Math.abs(data[i] - data[j]),
        Math.abs(data[i + 1] - data[j + 1]),
        Math.abs(data[i + 2] - data[j + 2]),
        Math.abs(data[i + 3] - data[j + 3]),
      );
      if (d > NOISE) E[pos] += d;
    }
  }
  return E;
}

/**
 * 格线对齐度：把边缘能量位置按周期 p 映射到圆周上求合向量长度（等价于差分能量在频率 1/p 处的 DFT 幅值 / 总能量）。
 * 边缘全落在 o + k·p 上时为 1；p 取真实格的 2 倍时奇偶格线相位相反互相抵消，接近 0；随机图接近 0。
 * p 可以是小数，能处理 1024 宽画 30 格（34.13 px/格）这类非整数格。
 */
export function periodScore(E: Float64Array, p: number): { score: number; offset: number } {
  let re = 0, im = 0, total = 0;
  const w = (2 * Math.PI) / p;
  for (let i = 1; i < E.length; i++) {
    const e = E[i];
    if (!e) continue;
    re += e * Math.cos(w * i);
    im += e * Math.sin(w * i);
    total += e;
  }
  if (!total) return { score: 0, offset: 0 };
  let ph = Math.atan2(im, re);
  if (ph < 0) ph += 2 * Math.PI;
  return { score: Math.hypot(re, im) / total, offset: (ph / (2 * Math.PI)) * p };
}

/**
 * 周期估计：在 2..maxSize 上按足够细的步长扫 p。真实格大小及其约数（谐波）得分都接近 1，
 * 倍数得分低，所以取「得分达到最高分 75% 的峰里 p 最大的那个」。
 */
export function estimatePeriod(E: Float64Array, maxSize = 64): AxisGrid | null {
  const L = E.length;
  const top = Math.min(maxSize, L / 4);
  if (top < 2) return null;
  const ps: number[] = [];
  const sc: number[] = [];
  for (let p = 2; p <= top; p += Math.max(0.002, (p * p) / (8 * L))) {
    ps.push(p);
    sc.push(periodScore(E, p).score);
  }
  const max = Math.max(...sc);
  if (!(max >= 0.5)) return null;
  for (let i = sc.length - 1; i >= 0; i--) {
    const isPeak = (i === 0 || sc[i] >= sc[i - 1]) && (i === sc.length - 1 || sc[i] >= sc[i + 1]);
    if (isPeak && sc[i] >= max * 0.75) return refine(E, ps[i], ps[Math.max(0, i - 1)], ps[Math.min(ps.length - 1, i + 1)], L);
  }
  return null;
}

/** 在相邻采样点之间细化峰位，再尝试吸附到整数格宽或「整幅图整数格数」的格宽（得分不降就吸附）。 */
function refine(E: Float64Array, p: number, lo: number, hi: number, L: number): AxisGrid {
  let best = p, bestS = periodScore(E, p).score;
  for (let k = 0; k <= 40; k++) {
    const q = lo + ((hi - lo) * k) / 40;
    const s = periodScore(E, q).score;
    if (s > bestS) { best = q; bestS = s; }
  }
  let snap = 0, snapS = 0;
  for (const q of [Math.round(best), L / Math.round(L / best)]) {
    if (q < 2 || Math.abs(q - best) > 0.03 * best) continue;
    const s = periodScore(E, q).score;
    if (s >= bestS * 0.97 && s > snapS) { snap = q; snapS = s; }
  }
  if (snap) { best = snap; bestS = snapS; }
  const off = periodScore(E, best).offset;
  return { size: best, offset: off, score: bestS };
}

/** 检测像素格。像素是方的：两轴估计不一致时取两轴都解释得最好的那个。未检测到返回 null。 */
export function detectGrid(img: Px, maxSize = 64): GridResult | null {
  const Ex = diffProfile(img, 'x');
  const Ey = diffProfile(img, 'y');
  let gx = estimatePeriod(Ex, maxSize);
  let gy = estimatePeriod(Ey, maxSize);
  if (!gx && !gy) return null;
  if (!gx) gx = phaseFor(Ex, gy!.size);
  if (!gy) gy = phaseFor(Ey, gx.size);
  if (Math.abs(gx.size - gy.size) > 0.03 * Math.min(gx.size, gy.size)) {
    // 边缘稀疏的一轴容易估成别的值；并列时取小者（不丢细节）
    const fit = (s: number) => Math.min(periodScore(Ex, s).score, periodScore(Ey, s).score);
    const [a, b] = gx.size < gy.size ? [gx.size, gy.size] : [gy.size, gx.size];
    const fa = fit(a), fb = fit(b);
    if (Math.max(fa, fb) >= 0.4) {
      const s = fb > fa + 0.05 ? b : a;
      gx = phaseFor(Ex, s);
      gy = phaseFor(Ey, s);
    }
  }
  return { x: gx, y: gy };
}

/** 给定格大小，求最佳相位。 */
export function phaseFor(E: Float64Array, s: number): AxisGrid {
  const r = periodScore(E, s);
  return { size: s, offset: r.offset, score: r.score };
}

/** 格线切分（支持小数格宽）：返回每个格子的 [起, 止) 整数像素范围。首尾不足半格的碎边丢掉。 */
export function cellSpans(len: number, size: number, offset: number): [number, number][] {
  const spans: [number, number][] = [];
  let a = offset - Math.ceil(offset / size) * size;
  for (; a < len; a += size) {
    const lo = Math.max(0, Math.round(a)), hi = Math.min(len, Math.round(a + size));
    if (hi - lo >= size / 2) spans.push([lo, hi]);
  }
  return spans;
}

/** 按格取众数色缩回真实像素。只取格子中间区域采样，避开格线上的混色。 */
export function downsampleGrid(img: Px, grid: GridResult): Px {
  const xs = cellSpans(img.width, grid.x.size, grid.x.offset);
  const ys = cellSpans(img.height, grid.y.size, grid.y.offset);
  const out: Px = { width: xs.length, height: ys.length, data: new Uint8ClampedArray(xs.length * ys.length * 4) };
  const inner = ([lo, hi]: [number, number]): [number, number] => {
    const m = Math.floor((hi - lo) / 4);
    return hi - lo > 2 ? [lo + m, hi - m] : [lo, hi];
  };
  const counts = new Map<number, { n: number; r: number; g: number; b: number; a: number }>();
  for (let cy = 0; cy < ys.length; cy++) {
    const [y0, y1] = inner(ys[cy]);
    for (let cx = 0; cx < xs.length; cx++) {
      const [x0, x1] = inner(xs[cx]);
      counts.clear();
      let transparent = 0, total = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = (y * img.width + x) * 4;
        total++;
        if (img.data[i + 3] < 128) { transparent++; continue; }
        const key = ((img.data[i] >> 3) << 10) | ((img.data[i + 1] >> 3) << 5) | (img.data[i + 2] >> 3);
        const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0, a: 0 };
        c.n++; c.r += img.data[i]; c.g += img.data[i + 1]; c.b += img.data[i + 2]; c.a += img.data[i + 3];
        counts.set(key, c);
      }
      const o = (cy * out.width + cx) * 4;
      if (transparent * 2 > total || !counts.size) continue;
      let best = { n: 0, r: 0, g: 0, b: 0, a: 0 };
      for (const c of counts.values()) if (c.n > best.n) best = c;
      out.data[o] = Math.round(best.r / best.n);
      out.data[o + 1] = Math.round(best.g / best.n);
      out.data[o + 2] = Math.round(best.b / best.n);
      out.data[o + 3] = 255;
    }
  }
  return out;
}

/** 去背：取四角颜色作背景色，从边缘开始做容差洪水填充，连通的背景像素变透明。tol 为 RGB 欧氏距离（0–255）。 */
export function removeBackground(img: Px, tol: number): Px {
  const { width: w, height: h } = img;
  const data = new Uint8ClampedArray(img.data);
  const corners: [number, number, number][] = [];
  for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    const i = (y * w + x) * 4;
    if (data[i + 3] < 128) continue;
    const c: [number, number, number] = [data[i], data[i + 1], data[i + 2]];
    if (!corners.some((k) => k[0] === c[0] && k[1] === c[1] && k[2] === c[2])) corners.push(c);
  }
  if (!corners.length) return { width: w, height: h, data };
  const t2 = tol * tol;
  const isBg = (p: number) => {
    const i = p * 4;
    if (data[i + 3] < 128) return true;
    for (const c of corners) {
      const dr = data[i] - c[0], dg = data[i + 1] - c[1], db = data[i + 2] - c[2];
      if (dr * dr + dg * dg + db * db <= t2) return true;
    }
    return false;
  };
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (p: number) => { if (!seen[p] && isBg(p)) { seen[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const p = stack.pop()!;
    data[p * 4 + 3] = 0;
    const x = p % w, y = (p - x) / w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }
  return { width: w, height: h, data };
}

/** 手动指定格大小时用：相位仍自动找。 */
export function gridWithSize(img: Px, size: number): GridResult {
  return { x: phaseFor(diffProfile(img, 'x'), size), y: phaseFor(diffProfile(img, 'y'), size) };
}
