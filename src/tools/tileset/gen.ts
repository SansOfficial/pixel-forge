// 程序化地形瓦片：所有噪声都按瓦片尺寸周期化，保证四边无缝。
import { hexToRgb, rng, type RGB } from '../../lib/pixel';

export type Terrain = 'grass' | 'dirt' | 'sand' | 'stone' | 'wood' | 'water' | 'lava' | 'snow' | 'wall' | 'flowers';

export const TERRAINS: { id: Terrain; name: string; color: string; animated?: boolean }[] = [
  { id: 'grass', name: '草地', color: '#5a9e3a' },
  { id: 'dirt', name: '泥土', color: '#8a5a34' },
  { id: 'sand', name: '沙地', color: '#d9b86c' },
  { id: 'stone', name: '石砖地面', color: '#8c8c96' },
  { id: 'wood', name: '木地板', color: '#a0673a' },
  { id: 'water', name: '水面', color: '#3a7ec9', animated: true },
  { id: 'lava', name: '岩浆', color: '#d9481c', animated: true },
  { id: 'snow', name: '雪地', color: '#d6e2ee' },
  { id: 'wall', name: '石墙', color: '#6e6a73' },
  { id: 'flowers', name: '草丛/花', color: '#4f9a3a' },
];

export const terrainName = (t: Terrain) => TERRAINS.find((x) => x.id === t)!.name;

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as RGB;
const DARK: RGB = [28, 18, 44];
const LIGHT: RGB = [255, 250, 222];

/** 由主色派生 5 级色阶（暗部偏冷、亮部偏暖）。 */
export function rampFrom(hex: string): RGB[] {
  const b = hexToRgb(hex);
  return [mix(b, DARK, 0.6), mix(b, DARK, 0.32), b, mix(b, LIGHT, 0.22), mix(b, LIGHT, 0.45)];
}

/** 周期化值噪声。lattice 周期 = size / cell，因此采样在瓦片边界首尾相接。 */
class Field {
  private cache = new Map<string, Float32Array>();
  constructor(private seed: number, private size: number) {}
  private lattice(px: number, py: number, salt: number): Float32Array {
    const k = `${px},${py},${salt}`;
    let l = this.cache.get(k);
    if (!l) {
      const r = rng(this.seed * 31 + salt * 977 + px * 13 + py * 7);
      l = new Float32Array(px * py).map(() => r());
      this.cache.set(k, l);
    }
    return l;
  }
  noise(x: number, y: number, cx: number, cy: number, salt = 0): number {
    const px = Math.max(1, Math.round(this.size / cx)), py = Math.max(1, Math.round(this.size / cy));
    const l = this.lattice(px, py, salt);
    const fx = x / cx, fy = y / cy;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const g = (i: number, j: number) => l[(((j % py) + py) % py) * px + (((i % px) + px) % px)];
    const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * sx;
    const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  }
  fbm(x: number, y: number, cell: number, oct = 3, salt = 0): number {
    let v = 0, amp = 1, tot = 0, c = cell;
    for (let o = 0; o < oct && c >= 1; o++) {
      v += this.noise(x, y, c, c, salt + o) * amp;
      tot += amp; amp *= 0.5; c /= 2;
    }
    return v / tot;
  }
}

interface Gen { s: number; n: Field; r: () => number; d: number; p: RGB[]; f: number; out: ImageData }

function put(g: Gen, x: number, y: number, c: RGB) {
  const s = g.s;
  const i = ((((y % s) + s) % s) * s + (((x % s) + s) % s)) * 4;
  g.out.data[i] = c[0]; g.out.data[i + 1] = c[1]; g.out.data[i + 2] = c[2]; g.out.data[i + 3] = 255;
}
function each(g: Gen, fn: (x: number, y: number) => RGB) {
  for (let y = 0; y < g.s; y++) for (let x = 0; x < g.s; x++) put(g, x, y, fn(x, y));
}
const count = (g: Gen, base: number) => Math.round(((g.s * g.s) / 256) * base * (0.25 + g.d * 1.5));
const ri = (g: Gen, n: number) => Math.floor(g.r() * n);

function grass(g: Gen) {
  const { p, n } = g;
  each(g, (x, y) => { const v = n.fbm(x, y, 8, 3); return v < 0.36 ? p[1] : v < 0.62 ? p[2] : p[3]; });
  for (let k = count(g, 14); k > 0; k--) {
    const x = ri(g, g.s), y = ri(g, g.s);
    put(g, x, y, g.r() < 0.5 ? p[3] : p[4]);
    put(g, x, y + 1, p[1]);
  }
}

function dirt(g: Gen) {
  const { p, n } = g;
  each(g, (x, y) => { const v = n.fbm(x, y, 8, 3); return v < 0.33 ? p[1] : v < 0.68 ? p[2] : p[3]; });
  for (let k = count(g, 6); k > 0; k--) {
    const x = ri(g, g.s), y = ri(g, g.s);
    put(g, x, y, p[3]); put(g, x + 1, y, p[3]); put(g, x, y + 1, p[0]); put(g, x + 1, y + 1, p[1]);
  }
  for (let k = count(g, 8); k > 0; k--) put(g, ri(g, g.s), ri(g, g.s), p[0]);
}

function sand(g: Gen) {
  const { p, n, s } = g;
  each(g, (x, y) => {
    const v = n.fbm(x, y, 8, 2);
    const w = Math.sin(2 * Math.PI * ((3 * y + x) / s) + v * 5);
    return w > 0.86 ? p[3] : w < -0.93 ? p[1] : v > 0.7 ? p[3] : p[2];
  });
  for (let k = count(g, 8); k > 0; k--) put(g, ri(g, s), ri(g, s), g.r() < 0.5 ? p[4] : p[1]);
}

function stone(g: Gen) {
  const { p, n, s } = g;
  const bw = s / 2, bh = s / 4;
  const tones = Array.from({ length: 8 }, () => g.r());
  each(g, (x, y) => {
    const row = Math.floor(y / bh), ly = y % bh;
    const ox = (x + (row % 2) * (bw / 2)) % s;
    const col = Math.floor(ox / bw), lx = ox % bw;
    if (lx === 0 || ly === 0) return p[0];
    const t = tones[row * 2 + col];
    let idx = t < 0.3 ? 1 : t < 0.8 ? 2 : 3;
    if (ly === 1 || lx === 1) idx = Math.min(4, idx + 1);
    if (ly === bh - 1 || lx === bw - 1) idx = Math.max(0, idx - 1);
    if (n.fbm(x, y, 4, 2, 5) > 0.72 - g.d * 0.12) idx = Math.max(1, idx - 1);
    return p[idx];
  });
}

function wood(g: Gen) {
  const { p, n, s } = g;
  const ph = s / 4;
  const joints = Array.from({ length: 4 }, () => ri(g, s));
  const tones = Array.from({ length: 4 }, () => (g.r() < 0.5 ? 2 : 3));
  each(g, (x, y) => {
    const row = Math.floor(y / ph), ly = y % ph;
    if (ly === ph - 1 || x === joints[row]) return p[0];
    const gr = n.noise(x, y, 8, 1, 3) * 0.7 + n.noise(x, y, 4, 2, 4) * 0.3;
    let idx = tones[row];
    if (gr < 0.3) idx -= 1;
    if (ly === 0) idx += 1;
    return p[Math.max(0, Math.min(4, idx))];
  });
  for (let k = count(g, 2); k > 0; k--) {
    const x = ri(g, s), y = ri(g, s);
    if (y % ph !== ph - 1 && (y + 1) % ph !== ph - 1) { put(g, x, y, p[0]); put(g, x + 1, y, p[1]); }
  }
}

function water(g: Gen) {
  const { p, n, s, f } = g;
  const shift = (f * s) / 4;
  each(g, (x, y) => {
    const v = n.fbm(x + shift, y, 8, 3);
    const w = Math.sin(2 * Math.PI * ((2 * y) / s) + (f * Math.PI) / 2 + v * 6);
    if (w > 0.9) return v > 0.55 ? p[4] : p[3];
    if (w < -0.75) return p[1];
    return v < 0.32 ? p[1] : p[2];
  });
  const r = rng(99 + f);
  for (let k = count(g, 3); k > 0; k--) put(g, Math.floor(r() * s), Math.floor(r() * s), p[4]);
}

function lava(g: Gen) {
  const { p, n, s, f } = g;
  const shift = (f * s) / 8;
  const hot = hexToRgb('#ffe066'), warm = hexToRgb('#ff9a2a');
  each(g, (x, y) => {
    const v = n.fbm(x + shift, y + shift, 8, 3);
    const ridge = 1 - Math.abs(v - 0.5) * 2;
    if (ridge > 0.9) return hot;
    if (ridge > 0.76) return warm;
    return v > 0.5 ? p[2] : v > 0.3 ? p[1] : p[0];
  });
  for (let k = count(g, 2); k > 0; k--) put(g, ri(g, s), ri(g, s), hot);
}

function snow(g: Gen) {
  const { p, n, s } = g;
  each(g, (x, y) => { const v = n.fbm(x, y, 8, 3); return v < 0.3 ? p[2] : v < 0.6 ? p[3] : p[4]; });
  for (let k = count(g, 5); k > 0; k--) put(g, ri(g, s), ri(g, s), g.r() < 0.6 ? [255, 255, 255] : p[1]);
}

function wall(g: Gen) {
  const { p, s, n } = g;
  const cell = 8, cn = s / cell;
  const pts: [number, number, number][] = [];
  for (let j = 0; j < cn; j++) for (let i = 0; i < cn; i++) pts.push([i * cell + 1.5 + g.r() * (cell - 3), j * cell + 1.5 + g.r() * (cell - 3), g.r()]);
  const id = new Int16Array(s * s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let d1 = Infinity, d2 = Infinity, b = 0;
    pts.forEach(([px, py], k) => {
      let dx = Math.abs(x + 0.5 - px), dy = Math.abs(y + 0.5 - py);
      dx = Math.min(dx, s - dx); dy = Math.min(dy, s - dy);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; b = k; } else if (d < d2) d2 = d;
    });
    id[y * s + x] = d2 - d1 < 1.1 ? -1 : b;
  }
  const at = (x: number, y: number) => id[(((y % s) + s) % s) * s + (((x % s) + s) % s)];
  each(g, (x, y) => {
    const k = at(x, y);
    if (k < 0) return p[0];
    let idx = pts[k][2] < 0.35 ? 1 : pts[k][2] < 0.8 ? 2 : 3;
    if (at(x - 1, y) < 0 || at(x, y - 1) < 0) idx++;
    else if (at(x + 1, y) < 0 || at(x, y + 1) < 0) idx--;
    if (n.fbm(x, y, 4, 2, 9) > 0.74 - g.d * 0.1) idx--;
    return p[Math.max(0, Math.min(4, idx))];
  });
}

function flowers(g: Gen) {
  grass(g);
  const cols = ['#ff5b6e', '#ffd93d', '#f4f4f4', '#b77ce0'].map(hexToRgb);
  const center = hexToRgb('#ffb02e');
  for (let k = Math.max(1, Math.round(count(g, 3))); k > 0; k--) {
    const x = ri(g, g.s), y = ri(g, g.s);
    const c = cols[ri(g, cols.length)];
    put(g, x, y + 2, g.p[0]);
    put(g, x - 1, y, c); put(g, x + 1, y, c); put(g, x, y - 1, c); put(g, x, y + 1, c);
    put(g, x, y, c === cols[1] ? cols[2] : center);
  }
}

const GENS: Record<Terrain, (g: Gen) => void> = { grass, dirt, sand, stone, wood, water, lava, snow, wall, flowers };

/** 生成一张无缝瓦片。density ∈ [0,1]，frame 用于水/岩浆动画（4 帧循环）。 */
export function genTile(t: Terrain, size: number, seed: number, density: number, color: string, frame = 0): ImageData {
  const out = new ImageData(size, size);
  const tSalt = TERRAINS.findIndex((x) => x.id === t) + 1;
  const g: Gen = { s: size, n: new Field(seed + tSalt * 101, size), r: rng(seed * 7 + tSalt), d: density, p: rampFrom(color), f: frame, out };
  GENS[t](g);
  return out;
}

export function isAnimated(t: Terrain): boolean { return !!TERRAINS.find((x) => x.id === t)?.animated; }

/** 过渡边缘用的周期噪声（相邻瓦片在共享边上取值连续）。 */
export function edgeNoise(size: number, seed: number): Float32Array {
  const f = new Field(seed + 4242, size);
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] = f.noise(x, y, size / 4, size / 4, 1) * 0.65 + f.noise(x, y, 2, 2, 2) * 0.35;
  return out;
}
