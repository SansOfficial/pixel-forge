// 完美像素：网格检测、按格采样、去杂点。纯函数，不碰 DOM（ImageData 除外）。
import { colorDist } from '../../lib/pixel';

export type SampleMethod = 'mode' | 'mean' | 'center';

export interface Grid {
  px: number; py: number;
  ox: number; oy: number;
  cols: number; rows: number;
}

/** 沿某个方向的边缘强度剖面：prof[i] = 第 i-1 与第 i 列（或行）之间的颜色差总和。 */
export function edgeProfile(img: ImageData, axis: 'x' | 'y'): Float64Array {
  const { width: w, height: hh, data: d } = img;
  const len = axis === 'x' ? w : hh;
  const other = axis === 'x' ? hh : w;
  const step = Math.max(1, Math.floor(other / 600));
  const prof = new Float64Array(len);
  for (let i = 1; i < len; i++) {
    let s = 0;
    for (let j = 0; j < other; j += step) {
      const a = axis === 'x' ? (j * w + i) * 4 : (i * w + j) * 4;
      const b = axis === 'x' ? a - 4 : a - w * 4;
      s += Math.abs(d[a] - d[b]) + Math.abs(d[a + 1] - d[b + 1]) + Math.abs(d[a + 2] - d[b + 2]) + Math.abs(d[a + 3] - d[b + 3]);
    }
    prof[i] = s;
  }
  return prof;
}

function sampleAt(prof: Float64Array, f: number): number {
  const i = Math.floor(f), t = f - i;
  if (i < 1 || i + 1 >= prof.length) return i >= 1 && i < prof.length ? prof[i] : 0;
  return prof[i] * (1 - t) + prof[i + 1] * t;
}

/** 剖面中有明显边缘的范围（去掉两端大片纯色背景，免得空白区稀释得分）。 */
function activeRange(prof: Float64Array): [number, number] {
  let max = 0;
  for (let i = 1; i < prof.length; i++) if (prof[i] > max) max = prof[i];
  const th = max * 0.05;
  let lo = 1, hi = prof.length - 1;
  while (lo < hi && prof[lo] <= th) lo++;
  while (hi > lo && prof[hi] <= th) hi--;
  return [lo, hi];
}

/** （格线处边缘强度之和 − 格子中线处之和）占总边缘能量的比例。
 * 真周期及其约数 ≈ 全部能量；偶数倍周期中线正好落在格线上 ≈ 0；奇数倍 ≈ 1/k。所以取得分接近最高的「最大」周期。 */
function gridScore(prof: Float64Array, p: number, o: number, lo: number, hi: number, wide = true): number {
  let on = 0, off = 0, n = 0;
  const half = p / 2;
  // AI 图格线常被模糊成几个像素宽，按窗口累加；窗口小于 p/4，格线和中线的窗口不重叠
  const r = wide ? Math.floor(Math.min(3, p / 5)) : 0;
  for (let f = o + Math.ceil((lo - 0.5 - o) / p) * p; f <= hi + 0.5; f += p) {
    for (let k = -r; k <= r; k++) {
      on += sampleAt(prof, f + k);
      off += sampleAt(prof, f + half + k);
    }
    n++;
  }
  return n >= 2 ? on - off : 0;
}

interface AxisProf { prof: Float64Array; lo: number; hi: number; /** 平方根压缩后、未减噪声底的剖面 */ raw: Float64Array }

/** 剖面做平方根压缩（避免少数强边缘主导），并按活动区总能量归一化。没有边缘时返回 null。 */
function prepAxis(raw: Float64Array): AxisProf | null {
  const prof = raw.map(Math.sqrt);
  const sq = prof.slice();
  let [lo, hi] = activeRange(prof);
  if (hi - lo < 6) return null;
  // 减去噪声底（中位数）：AI 图格子内部的细微噪点不该算作边缘能量
  const sorted = Array.from(prof.subarray(lo, hi + 1)).sort((x, y) => x - y);
  const floor = sorted[sorted.length >> 1] * 1.2;
  for (let i = 0; i < prof.length; i++) prof[i] = Math.max(0, prof[i] - floor);
  [lo, hi] = activeRange(prof);
  if (hi - lo < 6) return null;
  let total = 0;
  for (let i = lo; i <= hi; i++) total += prof[i];
  if (total <= 0) return null;
  for (let i = 0; i < prof.length; i++) prof[i] /= total;
  return { prof, lo, hi, raw: sq };
}

/** 格子中线（o + p/2 + k·p）上明显高于附近噪声的边缘数。真实格子的中线落在格内，不该有边缘。
 * 参照取中线两侧的格内位置：背景和主体的噪声水平常常不同，不能用全图统一阈值。 */
function midlineHits(a: AxisProf, p: number, o: number): { hits: number; slots: number } {
  let hits = 0, slots = 0;
  const half = Math.floor(p / 2) - 2;
  const start = o + p / 2;
  for (let f = start + Math.ceil((a.lo - 0.5 - start) / p) * p; f <= a.hi + 0.5; f += p) {
    const c = Math.round(f);
    const ref: number[] = [];
    for (let d = 3; d <= half; d++) {
      if (c - d >= 1) ref.push(a.raw[c - d]);
      if (c + d < a.raw.length) ref.push(a.raw[c + d]);
    }
    if (ref.length < 4) continue;
    slots++;
    ref.sort((x, y) => x - y);
    const med = ref[ref.length >> 1];
    const mad = ref.map((v) => Math.abs(v - med)).sort((x, y) => x - y)[ref.length >> 1];
    let e = 0;
    for (let k = -1; k <= 1; k++) if (c + k >= 1 && c + k < a.raw.length) e = Math.max(e, a.raw[c + k]);
    if (e > med + Math.max(5 * mad, 0.1 * med)) hits++;
  }
  return { hits, slots };
}

function bestOffset(a: AxisProf, p: number, wide = true): { o: number; s: number } {
  let bs = -Infinity, bo = 0;
  const ostep = p < 8 || !wide ? 0.25 : 0.5;
  for (let o = 0; o < p; o += ostep) {
    const s = gridScore(a.prof, p, o, a.lo, a.hi, wide);
    if (s > bs) { bs = s; bo = o; }
  }
  return { o: bo, s: bs };
}

/** 检测伪像素图的像素格（支持小数周期，AI 伪像素图常见）。两轴联合打分，像素按正方形处理。置信度不足时返回 null。 */
export function detectGrid(img: ImageData, minP = 2, maxP = 96): { grid: Grid; confidence: number } | null {
  const ax = prepAxis(edgeProfile(img, 'x'));
  const ay = prepAxis(edgeProfile(img, 'y'));
  const axes = [ax, ay].filter((a): a is AxisProf => !!a);
  if (!axes.length) return null;
  maxP = Math.min(maxP, ...axes.map((a) => Math.floor((a.hi - a.lo) / 2)));
  if (maxP < minP) return null;

  const cand: { p: number; s: number }[] = [];
  let best = 0;
  for (let p = minP; p <= maxP + 1e-9; p += p < 16 ? 0.02 : 0.05) {
    let s = 0;
    for (const a of axes) s += bestOffset(a, p).s;
    s /= axes.length;
    cand.push({ p, s });
    if (s > best) best = s;
  }
  if (best <= 0) return null;
  // 约数周期得分同样高：取得分接近最高的最大周期，再在其邻域内取最优。
  let last = cand[0];
  for (const c of cand) if (c.s >= best * 0.75) last = c;
  let pick = last;
  for (const c of cand) if (c.p >= last.p * 0.97 && c.p <= last.p * 1.03 && c.s > pick.s) pick = c;
  if (pick.s < 0.25) return null;
  // 精修：在 ±2% 内用单点采样找最准的周期和偏移（宽窗口只用于粗找，精度不够）
  let p = pick.p, fineBest = -Infinity;
  for (let q = pick.p * 0.98; q <= pick.p * 1.02; q += 0.01) {
    let sc = 0;
    for (const a of axes) sc += bestOffset(a, q, false).s;
    if (sc > fineBest) { fineBest = sc; p = q; }
  }
  let ox = ax ? bestOffset(ax, p, false).o : 0;
  let oy = ay ? bestOffset(ay, p, false).o : 0;
  // 大色块都按 2 格对齐时，2 倍周期的得分也会超过阈值；当前格子的中线上若还有不少真边缘，说明真实格子是一半大小。
  while (p / 2 >= Math.max(minP, 6)) {
    let hits = 0, slots = 0;
    for (const [a, o] of [[ax, ox], [ay, oy]] as [AxisProf | null, number][]) if (a) { const m = midlineHits(a, p, o); hits += m.hits; slots += m.slots; }
    if (hits < 3 || hits < slots * 0.05) break;
    p /= 2;
    ox = ax ? bestOffset(ax, p, false).o : 0;
    oy = ay ? bestOffset(ay, p, false).o : 0;
  }
  // 格线数量太少（比如只有一个大色块的两条边）不算像素网格
  let hits = 0, slots = 0;
  for (const [a, o] of [[ax, ox], [ay, oy]] as [AxisProf | null, number][]) {
    if (!a) continue;
    for (let f = o + Math.ceil((a.lo - 0.5 - o) / p) * p; f <= a.hi + 0.5; f += p) {
      slots++;
      let e = 0;
      for (let k = -2; k <= 2; k++) e += sampleAt(a.prof, f + k);
      if (e > 0) hits++;
    }
  }
  if (hits < 6 || hits / slots < 0.3) return null;
  return { grid: makeGrid(img.width, img.height, p, p, ox, oy), confidence: pick.s };
}

/** 手动指定格子大小：偏移仍按边缘自动对齐。 */
export function gridForSize(img: ImageData, p: number): Grid {
  const ax = prepAxis(edgeProfile(img, 'x'));
  const ay = prepAxis(edgeProfile(img, 'y'));
  const ox = ax ? bestOffset(ax, p, false).o : 0;
  const oy = ay ? bestOffset(ay, p, false).o : 0;
  return makeGrid(img.width, img.height, p, p, ox, oy);
}

/** 根据周期和偏移算出格数。起点前不足半格的部分丢弃，超过半格的算一格。 */
export function makeGrid(w: number, hgt: number, px: number, py: number, ox = 0, oy = 0): Grid {
  const norm = (o: number, p: number) => { let v = ((o % p) + p) % p; if (v >= p / 2) v -= p; return v; };
  const fx = norm(ox, px), fy = norm(oy, py);
  return {
    px, py, ox: fx, oy: fy,
    cols: Math.max(1, Math.round((w - fx) / px)),
    rows: Math.max(1, Math.round((hgt - fy) / py)),
  };
}

/** 按网格采样，每格输出一个像素。alpha < alphaCut 的格子变透明，其余不透明。 */
export function sampleGrid(img: ImageData, g: Grid, method: SampleMethod, alphaCut = 128): ImageData {
  const { width: w, height: hh, data: d } = img;
  const out = new ImageData(g.cols, g.rows);
  const o = out.data;
  const keyIdx = new Map<number, number>();
  let cnt = new Uint32Array(256), sr = new Float64Array(256), sg = new Float64Array(256), sb = new Float64Array(256);
  for (let cy = 0; cy < g.rows; cy++) {
    const y0f = g.oy + cy * g.py, y1f = y0f + g.py;
    for (let cx = 0; cx < g.cols; cx++) {
      const x0f = g.ox + cx * g.px, x1f = x0f + g.px;
      const oi = (cy * g.cols + cx) * 4;
      if (method === 'center') {
        const x = Math.min(w - 1, Math.max(0, Math.floor((x0f + x1f) / 2)));
        const y = Math.min(hh - 1, Math.max(0, Math.floor((y0f + y1f) / 2)));
        const i = (y * w + x) * 4;
        if (d[i + 3] >= alphaCut) { o[oi] = d[i]; o[oi + 1] = d[i + 1]; o[oi + 2] = d[i + 2]; o[oi + 3] = 255; }
        continue;
      }
      // 内缩 15%，避开 AI 图格线处的模糊过渡色
      const mx = g.px >= 4 ? g.px * 0.15 : 0, my = g.py >= 4 ? g.py * 0.15 : 0;
      let x0 = Math.max(0, Math.round(x0f + mx)), x1 = Math.min(w, Math.round(x1f - mx));
      let y0 = Math.max(0, Math.round(y0f + my)), y1 = Math.min(hh, Math.round(y1f - my));
      if (x1 <= x0) { x0 = Math.max(0, Math.min(w - 1, Math.floor((x0f + x1f) / 2))); x1 = x0 + 1; }
      if (y1 <= y0) { y0 = Math.max(0, Math.min(hh - 1, Math.floor((y0f + y1f) / 2))); y1 = y0 + 1; }
      // 大格子跳着采，保证每格最多约 400 个样本
      const stepX = Math.max(1, Math.floor((x1 - x0) / 20)), stepY = Math.max(1, Math.floor((y1 - y0) / 20));
      if (method === 'mean') {
        let r = 0, gg = 0, b = 0, a = 0, n = 0;
        for (let y = y0; y < y1; y += stepY) for (let x = x0; x < x1; x += stepX) {
          const i = (y * w + x) * 4, al = d[i + 3];
          r += d[i] * al; gg += d[i + 1] * al; b += d[i + 2] * al; a += al; n++;
        }
        if (n && a / n >= alphaCut) { o[oi] = r / a; o[oi + 1] = gg / a; o[oi + 2] = b / a; o[oi + 3] = 255; }
        continue;
      }
      // 众数：颜色量化到每通道 5 bit 分桶，透明像素单独一桶；取最大桶内真实颜色的均值
      keyIdx.clear();
      let nb = 0;
      for (let y = y0; y < y1; y += stepY) for (let x = x0; x < x1; x += stepX) {
        const i = (y * w + x) * 4;
        const key = d[i + 3] < alphaCut ? -1 : ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3);
        let k = keyIdx.get(key);
        if (k === undefined) {
          k = nb++;
          keyIdx.set(key, k);
          if (k >= cnt.length) {
            const grow = <T extends Uint32Array | Float64Array>(a: T, C: new (n: number) => T): T => { const z = new C(a.length * 2); z.set(a); return z; };
            cnt = grow(cnt, Uint32Array); sr = grow(sr, Float64Array); sg = grow(sg, Float64Array); sb = grow(sb, Float64Array);
          }
          cnt[k] = 0; sr[k] = 0; sg[k] = 0; sb[k] = 0;
        }
        cnt[k]++; sr[k] += d[i]; sg[k] += d[i + 1]; sb[k] += d[i + 2];
      }
      let bk = -2, bc = 0;
      for (const [key, k] of keyIdx) if (cnt[k] > bc) { bc = cnt[k]; bk = key; }
      if (bk === -1 || bk === -2) continue;
      const k = keyIdx.get(bk)!;
      // 噪点会把同一颜色拆进相邻桶：以最大桶均值为中心，把相近的样本都纳入再取均值
      const mr = sr[k] / cnt[k], mg = sg[k] / cnt[k], mb = sb[k] / cnt[k];
      let r = 0, gg = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y += stepY) for (let x = x0; x < x1; x += stepX) {
        const i = (y * w + x) * 4;
        if (d[i + 3] < alphaCut) continue;
        if (Math.abs(d[i] - mr) <= 28 && Math.abs(d[i + 1] - mg) <= 28 && Math.abs(d[i + 2] - mb) <= 28) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
      }
      if (!n) { r = mr; gg = mg; b = mb; n = 1; }
      o[oi] = r / n; o[oi + 1] = gg / n; o[oi + 2] = b / n; o[oi + 3] = 255;
    }
  }
  return out;
}

/** 清理孤立杂点：周围 8 格没有相近色、且大多数邻居是同一种颜色（或透明）的像素，替换为该颜色。 */
export function despeckle(src: ImageData, minMajority = 5): ImageData {
  const { width: w, height: hh, data: d } = src;
  const out = new ImageData(new Uint8ClampedArray(d), w, hh);
  const o = out.data;
  const near = (i: number, j: number) => {
    const ta = d[i + 3] < 128, tb = d[j + 3] < 128;
    if (ta || tb) return ta === tb;
    return colorDist(d[i], d[i + 1], d[i + 2], d[j], d[j + 1], d[j + 2]) < 1200;
  };
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (d[i + 3] < 128) continue;
    const ns: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= hh) continue;
      ns.push((ny * w + nx) * 4);
    }
    if (ns.some((j) => near(i, j))) continue;
    // 邻居中最多的一类
    let bestJ = -1, bestN = 0;
    for (const j of ns) {
      let n = 0;
      for (const k of ns) if (near(j, k)) n++;
      if (n > bestN) { bestN = n; bestJ = j; }
    }
    if (bestJ < 0 || bestN < Math.min(minMajority, ns.length - 1)) continue;
    o[i] = d[bestJ]; o[i + 1] = d[bestJ + 1]; o[i + 2] = d[bestJ + 2]; o[i + 3] = d[bestJ + 3] < 128 ? 0 : 255;
  }
  return out;
}

/** 统计不透明像素的颜色数。 */
export function countColors(img: ImageData): number {
  const s = new Set<number>();
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) s.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  return s.size;
}
