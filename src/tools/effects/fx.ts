// 各种特效的逐帧生成。每个效果：用 rng(seed) 预生成粒子，再按帧进度 t 绘制到强度缓冲。
import { rng, hexToRgb, shade, type RGB } from '../../lib/pixel';
import { Buf, TAU, clamp01, easeOut, render } from './draw';

export interface FxParams {
  size: number;
  frames: number;
  seed: number;
  /** 粒子数量 1..10 */
  amount: number;
}

type FrameFn = (b: Buf, t: number, i: number) => void;

export interface FxDef {
  id: string;
  name: string;
  /** 循环动画：t = i/n，首尾衔接；否则 t = i/(n-1)，一次性播放 */
  loop: boolean;
  /** 烟雾类用去饱和色阶 */
  smoke?: boolean;
  make(p: FxParams): FrameFn;
}

const rnd = (r: () => number, a: number, b: number) => a + r() * (b - a);
const frac = (v: number) => v - Math.floor(v);

const explosion: FxDef = {
  id: 'explosion', name: '爆炸', loop: false,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2, R = S * 0.36;
    const blobs = Array.from({ length: 5 + amount }, (_, k) => ({
      a: r() * TAU, d: k === 0 ? 0 : rnd(r, 0.25, 0.75), s: k === 0 ? 0.75 : rnd(r, 0.35, 0.6), delay: k === 0 ? 0 : r() * 0.25,
    }));
    const debris = Array.from({ length: 4 + amount * 2 }, () => ({ a: r() * TAU, sp: rnd(r, 0.6, 1.1), sz: r() < 0.3 ? 1 : 0 }));
    return (b, t) => {
      if (t < 0.15) b.glow(c, c, R * (0.3 + t * 3), 1, 0.85);
      for (const bl of blobs) {
        const lt = clamp01((t - bl.delay) / (1 - bl.delay));
        if (lt <= 0) continue;
        const g = easeOut(Math.min(1, lt * 1.8));
        const rad = R * bl.s * (0.4 + 0.6 * g);
        const x = c + Math.cos(bl.a) * bl.d * R * g, y = c + Math.sin(bl.a) * bl.d * R * g - lt * S * 0.08;
        const vc = 1.05 - lt * 0.95;
        b.glow(x, y, rad, vc, vc - 0.45);
      }
      if (t < 0.55) b.circle(c, c, R * 1.25 * easeOut(t / 0.55), 0.85 - t);
      if (t > 0.05) for (const d of debris) {
        const e = easeOut(t) * d.sp * S * 0.46;
        b.disc(c + Math.cos(d.a) * e, c + Math.sin(d.a) * e + t * t * S * 0.1, d.sz, 0.95 - t * 0.8);
      }
      if (t > 0.4) b.erode((t - 0.4) / 0.6 * 0.95, seed, S >= 64 ? 3 : 2);
    };
  },
};

const fire: FxDef = {
  id: 'fire', name: '火焰', loop: true,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2;
    const parts = Array.from({ length: 10 + amount * 3 }, () => ({
      ph: r(), x0: rnd(r, -0.5, 0.5), sz: rnd(r, 0.6, 1.1), wob: r() * TAU, k: 1 + Math.floor(r() * 2),
    }));
    const sparks = Array.from({ length: 2 + Math.round(amount / 2) }, () => ({ ph: r(), x0: rnd(r, -0.35, 0.35), wob: r() * TAU }));
    return (b, t) => {
      const base = S * 0.84, H = S * 0.72;
      b.glow(c, base, S * 0.17 * (1 + 0.08 * Math.sin(TAU * t * 2)), 1, 0.65);
      for (const p of parts) {
        const life = frac(t * p.k + p.ph);
        const y = base - life * H * (0.7 + p.sz * 0.3);
        const x = c + p.x0 * S * 0.4 * (1 - life * 0.7) + Math.sin(p.wob + TAU * life * 1.5) * S * 0.035;
        const rad = S * 0.13 * p.sz * Math.pow(1 - life, 0.8) + 0.3;
        const vc = 1 - life * 0.8;
        b.glow(x, y, rad, vc, vc - 0.3);
      }
      for (const s of sparks) {
        const life = frac(t * 2 + s.ph);
        b.set(c + s.x0 * S + Math.sin(s.wob + TAU * life) * 2, base - life * S * 0.85, 0.85 - life * 0.5);
      }
    };
  },
};

const smoke: FxDef = {
  id: 'smoke', name: '烟雾', loop: false, smoke: true,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2;
    const puffs = Array.from({ length: 6 + amount * 2 }, () => ({
      x0: rnd(r, -0.2, 0.2), delay: r() * 0.35, sz: rnd(r, 0.5, 1), drift: rnd(r, -0.25, 0.25), rise: rnd(r, 0.3, 0.5),
    }));
    return (b, t) => {
      for (const p of puffs) {
        const lt = clamp01((t - p.delay) / (1 - p.delay) * 1.15);
        if (lt <= 0 || lt >= 1) continue;
        const rad = S * 0.15 * p.sz * (0.45 + easeOut(lt) * 0.9);
        const y = S * 0.74 - lt * S * p.rise, x = c + p.x0 * S + p.drift * S * lt;
        const vc = 0.9 - lt * 0.45;
        b.glow(x, y, rad, vc, vc * 0.5);
      }
      if (t > 0.3) b.erode((t - 0.3) / 0.7 * 0.9, seed, S >= 64 ? 3 : 2);
    };
  },
};

const magic: FxDef = {
  id: 'magic', name: '魔法法阵', loop: true,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2, cy = S * 0.62, R = S * 0.45, sq = 0.5;
    const motes = Array.from({ length: 4 + amount * 2 }, () => ({ a: r() * TAU, d: r(), ph: r(), k: 1 + Math.floor(r() * 2) }));
    return (b, t) => {
      const pulse = 0.72 + 0.2 * Math.sin(TAU * t);
      b.ellipse(c, cy, R, R * sq, pulse + 0.1);
      b.ellipse(c, cy, R * 0.8, R * 0.8 * sq, pulse);
      b.ellipse(c, cy, R * 0.28, R * 0.28 * sq, pulse);
      // 六芒星，60° 对称，一个循环转 60°
      const rot = (t * TAU) / 6;
      const pts = Array.from({ length: 6 }, (_, k) => {
        const a = rot + (k * TAU) / 6;
        return [c + Math.cos(a) * R * 0.8, cy + Math.sin(a) * R * 0.8 * sq];
      });
      for (let k = 0; k < 6; k++) b.line(pts[k][0], pts[k][1], pts[(k + 2) % 6][0], pts[(k + 2) % 6][1], pulse - 0.15);
      // 符文：12 个，反向转 30°，高光绕圈
      for (let k = 0; k < 12; k++) {
        const a = -(t * TAU) / 12 + (k * TAU) / 12;
        const x = c + Math.cos(a) * R * 0.9, y = cy + Math.sin(a) * R * 0.9 * sq;
        const v = 0.55 + 0.45 * Math.max(0, Math.cos(a - t * TAU));
        if (k % 3 === 0) b.plus(x, y, S >= 48 ? 1 : 0, v);
        else if (k % 3 === 1) b.line(x, y - 1, x, y + (S >= 64 ? 1 : 0), v);
        else b.set(x, y, v);
      }
      // 上升光点
      for (const m of motes) {
        const life = frac(t * m.k + m.ph);
        const x = c + Math.cos(m.a) * R * 0.8 * m.d, y = cy + Math.sin(m.a) * R * 0.8 * m.d * sq - life * S * 0.5;
        b.set(x, y, Math.sin(Math.PI * life) * 0.95);
      }
    };
  },
};

const beam: FxDef = {
  id: 'beam', name: '传送光柱', loop: true,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2, bottom = Math.round(S * 0.86);
    const streak = Array.from({ length: S }, () => ({ ph: r(), len: rnd(r, 0.1, 0.25), k: 1 + Math.floor(r() * 2) }));
    const motes = Array.from({ length: 4 + amount * 2 }, () => ({ x: rnd(r, -1, 1), ph: r(), k: 1 + Math.floor(r() * 2) }));
    return (b, t) => {
      const half = S * 0.15 * (1 + 0.12 * Math.sin(TAU * t * 2));
      for (let x = 0; x < S; x++) {
        const d = Math.abs(x - c) / half;
        if (d > 1) continue;
        const st = streak[x];
        for (let y = 0; y <= bottom; y++) {
          const top = Math.min(1, y / (S * 0.3));
          let v = (1 - d * 0.6) * (0.55 + 0.45 * top);
          const s = frac(y / S + t * st.k + st.ph);
          if (s < st.len && d < 0.8) v = Math.min(1, v + 0.3);
          b.set(x, y, d > 0.85 ? v * 0.6 : v);
        }
      }
      b.ellipse(c, bottom, half * 1.5, Math.max(1, half * 0.45), 0.85);
      for (let k = 0; k < 2; k++) {
        const ph = frac(t + k / 2);
        b.ellipse(c, bottom, half * (1.5 + ph * 1.6), Math.max(1, half * (0.45 + ph * 0.5)), 0.75 * (1 - ph) + 0.1);
      }
      for (const m of motes) {
        const life = frac(t * m.k + m.ph);
        b.set(c + m.x * half * 2.2, bottom - life * S * 0.8, Math.sin(Math.PI * life) * 0.9);
      }
    };
  },
};

const lightning: FxDef = {
  id: 'lightning', name: '闪电', loop: false,
  make({ size: S, seed, amount, frames }) {
    const pathOf = (r: () => number, x0: number, y0: number, x1: number, y1: number, disp: number, depth: number): number[][] => {
      let pts = [[x0, y0], [x1, y1]];
      for (let d = 0; d < depth; d++) {
        const next: number[][] = [pts[0]];
        for (let i = 1; i < pts.length; i++) {
          const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
          next.push([(ax + bx) / 2 + (r() - 0.5) * disp, (ay + by) / 2 + (r() - 0.5) * disp * 0.3], pts[i]);
        }
        pts = next;
        disp *= 0.55;
      }
      return pts;
    };
    const base = rng(seed);
    const sx = S / 2 + (base() - 0.5) * S * 0.3, ex = S / 2 + (base() - 0.5) * S * 0.2, ey = S * 0.88;
    const strikeEnd = Math.max(1, Math.round(frames * 0.15));
    return (b, t, i) => {
      // 每 2 帧换一次形状，保持闪烁感
      const r = rng(seed + Math.floor(i / 2) * 7919);
      const main = pathOf(r, sx, 0, ex, ey, S * 0.45, 5);
      const grow = i < strikeEnd ? (i + 1) / (strikeEnd + 1) : 1;
      const fade = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
      const v = (i % 2 === 0 ? 1 : 0.8) * (0.4 + 0.6 * fade);
      const nSeg = Math.ceil((main.length - 1) * grow);
      const drawPath = (pts: number[][], segs: number, val: number, wide: boolean) => {
        for (let k = 1; k <= segs && k < pts.length; k++) {
          const [ax, ay] = pts[k - 1], [bx, by] = pts[k];
          if (wide) { b.line(ax - 1, ay, bx - 1, by, val * 0.5); b.line(ax + 1, ay, bx + 1, by, val * 0.5); }
          b.line(ax, ay, bx, by, val);
        }
      };
      drawPath(main, nSeg, v, S >= 48);
      const branches = 1 + Math.round(amount / 3);
      for (let k = 0; k < branches; k++) {
        const at = 2 + Math.floor(r() * (main.length - 6));
        if (at > nSeg) continue;
        const [bx, by] = main[at];
        const br = pathOf(r, bx, by, bx + (r() - 0.5) * S * 0.6, by + rnd(r, 0.15, 0.35) * S, S * 0.2, 3);
        drawPath(br, br.length, v * 0.75, false);
      }
      if (grow >= 1) {
        b.glow(ex, ey, S * 0.08 * fade + 1, v, v * 0.5);
        for (let k = 0; k < amount; k++) {
          const a = Math.PI + r() * Math.PI, d = rnd(r, 0.05, 0.2) * S * (0.5 + t);
          b.set(ex + Math.cos(a) * d, ey + Math.sin(a) * d * 0.6, v * 0.8);
        }
      }
      if (t > 0.7) b.erode((t - 0.7) / 0.3 * 0.7, seed, 1);
    };
  },
};

const sparkle: FxDef = {
  id: 'sparkle', name: '拾取闪光', loop: false,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = Math.floor(S / 2);
    const tw = Array.from({ length: 3 + amount * 2 }, () => ({
      a: r() * TAU, d: rnd(r, 0.15, 0.45), ts: rnd(r, 0.1, 0.6), dur: rnd(r, 0.25, 0.4), s: r() < 0.4 ? 2 : 1,
    }));
    return (b, t) => {
      const env = Math.sin(Math.PI * Math.min(1, t * 1.25));
      const L = Math.round(S * 0.42 * env), Ld = Math.round(S * 0.16 * env);
      for (let k = 0; k <= L; k++) {
        const v = 1 - (k / (L + 1)) * 0.75;
        b.set(c + k, c, v); b.set(c - k, c, v); b.set(c, c + k, v); b.set(c, c - k, v);
        if (k < L * 0.25 && S >= 48) {
          b.set(c + k, c + 1, v * 0.75); b.set(c - k, c - 1, v * 0.75); b.set(c + 1, c - k, v * 0.75); b.set(c - 1, c + k, v * 0.75);
        }
      }
      for (let k = 1; k <= Ld; k++) {
        const v = 0.8 - (k / (Ld + 1)) * 0.5;
        b.set(c + k, c + k, v); b.set(c - k, c - k, v); b.set(c + k, c - k, v); b.set(c - k, c + k, v);
      }
      b.glow(c, c, S * 0.05 * env + 0.5, 1, 0.9);
      if (t > 0.1 && t < 0.85) {
        const lt = (t - 0.1) / 0.75;
        b.circle(c, c, S * 0.45 * easeOut(lt), 0.75 * (1 - lt) + 0.2);
      }
      for (const w of tw) {
        const lt = (t - w.ts) / w.dur;
        if (lt <= 0 || lt >= 1) continue;
        const e = Math.sin(Math.PI * lt);
        b.plus(c + Math.cos(w.a) * w.d * S, c + Math.sin(w.a) * w.d * S, Math.round(e * w.s), 0.5 + 0.5 * e);
      }
    };
  },
};

const slash: FxDef = {
  id: 'slash', name: '斩击弧光', loop: false,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2;
    const dir = r() < 0.5 ? 1 : -1, rot = rnd(r, -0.5, 0.5);
    const a0 = -2.3, a1 = 1.0, R = S * 0.43, thick = S * 0.17;
    const sparks = Array.from({ length: 2 + amount }, () => ({ at: rnd(r, 0.15, 0.6), sp: rnd(r, 0.1, 0.3), off: rnd(r, -0.4, 0.4) }));
    return (b, t) => {
      const head = a0 + (a1 - a0) * easeOut(Math.min(1, t * 1.7));
      const tail = a0 + (a1 - a0) * Math.pow(clamp01((t - 0.12) / 0.8), 1.3);
      const span = head - tail;
      const fade = t > 0.55 ? 1 - (t - 0.55) / 0.45 * 0.6 : 1;
      if (span > 0.02) for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = x - c, dy = y - c, rad = Math.hypot(dx, dy);
        if (rad > R + 0.5 || rad < R - thick - 1) continue;
        let la = (Math.atan2(dy, dx) - rot) * dir;
        la = ((la + Math.PI) % TAU + TAU) % TAU - Math.PI;
        if (la < tail || la > head) continue;
        const u = (la - tail) / span;
        const th = thick * Math.pow(Math.sin(Math.PI * Math.min(0.98, u * 0.85 + 0.08)), 0.7);
        if (rad < R - th) continue;
        const rim = R - rad < 1.2 ? 1 : 0.4 + 0.5 * u * (1 - (R - rad) / (th + 1));
        b.set(x, y, rim * fade);
      }
      for (const s of sparks) {
        const lt = (t - s.at) / 0.35;
        if (lt <= 0 || lt >= 1) continue;
        const a = (a0 + (a1 - a0) * easeOut(Math.min(1, s.at * 1.7))) * dir + rot;
        const rr = R + s.sp * S * lt;
        const ta = a + dir * (0.3 + s.off) * lt;
        b.set(c + Math.cos(ta) * rr, c + Math.sin(ta) * rr, 0.95 - lt * 0.6);
      }
      if (t > 0.7) b.erode((t - 0.7) / 0.3 * 0.8, seed, 1);
    };
  },
};

const heal: FxDef = {
  id: 'heal', name: '治疗光点', loop: true,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2;
    const parts = Array.from({ length: 6 + amount * 2 }, () => ({
      x0: rnd(r, -0.32, 0.32), ph: r(), k: 1 + Math.floor(r() * 2), cross: r() < 0.45, wob: r() * TAU,
    }));
    return (b, t) => {
      b.ellipse(c, S * 0.86, S * 0.34, Math.max(2, S * 0.1), 0.45 + 0.2 * Math.sin(TAU * t));
      b.ellipse(c, S * 0.86, S * 0.2, Math.max(1, S * 0.06), 0.35 + 0.2 * Math.sin(TAU * t + 2));
      for (const p of parts) {
        const life = frac(t * p.k + p.ph);
        const y = S * 0.86 - life * S * 0.78, x = c + p.x0 * S + Math.sin(TAU * life + p.wob) * S * 0.03;
        const v = Math.sin(Math.PI * life);
        if (p.cross) b.plus(x, y, S >= 48 ? 2 : 1, 0.3 + 0.7 * v);
        else { b.set(x, y, 0.3 + 0.65 * v); if (S >= 64) b.set(x, y + 1, 0.2 + 0.4 * v); }
      }
    };
  },
};

const ice: FxDef = {
  id: 'ice', name: '冰霜碎裂', loop: false,
  make({ size: S, seed, amount }) {
    const r = rng(seed), c = (S - 1) / 2;
    const K = 5 + Math.round(amount / 2);
    const spikes = Array.from({ length: K }, (_, k) => ({ a: (k * TAU) / K + rnd(r, -0.25, 0.25), len: S * rnd(r, 0.22, 0.4), w: S * rnd(r, 0.05, 0.08) }));
    const shards = Array.from({ length: 8 + amount * 2 }, () => ({
      a: r() * TAU, sp: rnd(r, 0.5, 1), sz: S * rnd(r, 0.04, 0.08), spin: rnd(r, -6, 6), va: [r() * TAU, r() * TAU, r() * TAU], lit: r() < 0.5,
    }));
    const T1 = 0.4;
    return (b, t) => {
      if (t < T1) {
        const g = easeOut(t / T1);
        for (const s of spikes) {
          const ux = Math.cos(s.a), uy = Math.sin(s.a), px = -uy * s.w, py = ux * s.w;
          const tx = c + ux * s.len * g, ty = c + uy * s.len * g;
          b.tri(c + px, c + py, tx, ty, c, c, 0.92);
          b.tri(c, c, tx, ty, c - px, c - py, 0.6);
          b.line(c, c, tx, ty, 0.78);
        }
        b.glow(c, c, S * 0.07, 1, 0.8);
      } else {
        const p = (t - T1) / (1 - T1);
        if (p < 0.3) b.circle(c, c, S * (0.2 + p * 0.8), 0.9 - p * 1.5);
        for (const s of shards) {
          const e = easeOut(p) * s.sp * S * 0.46;
          const x = c + Math.cos(s.a) * e, y = c + Math.sin(s.a) * e + p * p * S * 0.18;
          const rr = s.sz * (1 - p * 0.4), sp = s.spin * p;
          const v = s.va.map((a) => [x + Math.cos(a + sp) * rr, y + Math.sin(a + sp) * rr]);
          b.tri(v[0][0], v[0][1], v[1][0], v[1][1], v[2][0], v[2][1], (s.lit ? 0.92 : 0.6) - p * 0.3);
          b.set(v[0][0], v[0][1], 1 - p * 0.3);
        }
        if (p > 0.45) b.erode((p - 0.45) / 0.55 * 0.9, seed, 1);
      }
    };
  },
};

export const EFFECTS: FxDef[] = [explosion, fire, smoke, magic, beam, lightning, sparkle, slash, heal, ice];

// 色阶：暗 → 亮，最亮接近白
const RAMP_HEX: Record<string, string[]> = {
  火: ['5a1a0e', 'b4321e', 'f07820', 'ffc83c', 'fff6d0'],
  冰: ['1a3a6a', '2e74c0', '5ab8f0', 'a8e8ff', 'f4ffff'],
  毒: ['1e4018', '3a8a26', '74c83a', 'c0f060', 'f4ffd0'],
  神圣: ['7a5a1a', 'c8962a', 'f0d050', 'fff0a0', 'ffffff'],
  暗影: ['1e0e30', '4a1e6a', '8a3cb4', 'c47ae8', 'f4d8ff'],
};
export const RAMP_NAMES = [...Object.keys(RAMP_HEX), '自选'];

export function getRamp(name: string, custom: string, levels: number): RGB[] {
  let base: RGB[];
  if (RAMP_HEX[name]) base = RAMP_HEX[name].map(hexToRgb);
  else {
    const c = hexToRgb(custom);
    base = [shade(c, -0.65), shade(c, -0.35), c, shade(c, 0.45), shade(c, 0.85)];
  }
  if (levels === 5) return base;
  // 4 阶去掉中间一阶；6 阶在最暗前补一阶更暗的
  if (levels === 4) return [base[0], base[1], base[3], base[4]];
  return [shade(base[0], -0.45), ...base];
}

/** 烟雾：色阶向灰色靠拢，去掉近白的最亮阶。 */
export function smokeRamp(ramp: RGB[]): RGB[] {
  return ramp.map((c, i) => {
    const l = (c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11) * 0.8 + 30 * (i / ramp.length);
    return [0, 1, 2].map((k) => Math.round(c[k] * 0.25 + l * 0.75)) as RGB;
  });
}

export function generate(fx: FxDef, p: FxParams, ramp: RGB[], gain: number): ImageData[] {
  const draw = fx.make(p);
  const n = p.frames;
  const rp = fx.smoke ? smokeRamp(ramp) : ramp;
  const out: ImageData[] = [];
  for (let i = 0; i < n; i++) {
    const t = fx.loop ? i / n : i / (n - 1);
    const b = new Buf(p.size, p.size);
    draw(b, t, i);
    out.push(render(b, rp, gain));
  }
  return out;
}
