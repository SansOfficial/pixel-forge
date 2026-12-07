// 像素角色程序化绘制：部件化，四方向 × 动作。
import { addOutline, hexToRgb, rng, shade, type RGB } from '../../lib/pixel';

export type Dir = 'down' | 'left' | 'right' | 'up';
export type Action = 'idle' | 'walk' | 'attack';
export const DIRS: Dir[] = ['down', 'left', 'right', 'up'];
export const DIR_NAMES: Record<Dir, string> = { down: '下', left: '左', right: '右', up: '上' };
export const ACTIONS: Action[] = ['idle', 'walk', 'attack'];
export const ACTION_NAMES: Record<Action, string> = { idle: '站立', walk: '行走', attack: '攻击' };
export const FRAMES: Record<Action, number> = { idle: 2, walk: 4, attack: 3 };
export const FRAME_MS: Record<Action, number> = { idle: 450, walk: 150, attack: 120 };

export interface CharCfg {
  body: string; skin: string;
  hair: string; hairColor: string;
  top: string; topColor: string;
  bottom: string; bottomColor: string;
  shoes: string; shoeColor: string;
  head: string; glasses: boolean; weapon: string; pack: boolean;
}

export const OPT = {
  body: [['thin', '瘦'], ['normal', '标准'], ['stout', '壮']],
  hair: [['short', '短发'], ['buzz', '寸头'], ['spiky', '刺猬头'], ['long', '长发'], ['pony', '马尾'], ['bob', '波波头'], ['bald', '光头']],
  top: [['tee', 'T 恤'], ['robe', '长袍'], ['armor', '铠甲'], ['jacket', '夹克'], ['cape', '斗篷']],
  bottom: [['pants', '长裤'], ['shorts', '短裤'], ['skirt', '裙子']],
  shoes: [['shoes', '布鞋'], ['boots', '靴子']],
  head: [['none', '无'], ['cap', '帽子'], ['wizard', '巫师帽'], ['helmet', '头盔']],
  weapon: [['none', '无'], ['sword', '剑'], ['staff', '法杖']],
} as const satisfies Record<string, readonly (readonly [string, string])[]>;

export const SKINS: [string, string][] = [['#f6d3b3', '浅'], ['#eab68c', '自然'], ['#c98a5e', '小麦'], ['#8d5a3b', '深'], ['#5c3a26', '黝黑'], ['#9cc97e', '绿皮'], ['#9fb4d8', '蓝皮']];
export const HAIR_COLORS = ['#2b2220', '#5a3a24', '#a0642c', '#e8c46a', '#c8402c', '#e9e4dc', '#5b6bd6', '#d36aa8', '#3f8f5a'];
export const CLOTH_COLORS = ['#b4402f', '#3f6fb4', '#4f8a3b', '#7a4fa0', '#d39a2b', '#2f8f8a', '#5a5f6a', '#e8e0d0', '#8a5a3a', '#262b44', '#c95b8a'];
export const SHOE_COLORS = ['#4a2f22', '#2b2b33', '#7a5232', '#8b8f99', '#6a2f2f'];

export type LockKey = 'body' | 'skin' | 'hair' | 'top' | 'bottom' | 'shoes' | 'head' | 'glasses' | 'weapon' | 'pack';

/** 按种子随机配置；locked 里的部件保持 base 的值。 */
export function randomCfg(seed: number, base: CharCfg, locked: Set<LockKey>): CharCfg {
  const r = rng(seed);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const id = (a: readonly (readonly [string, string])[]) => pick(a)[0];
  const c = { ...base };
  // 每个部件都消耗固定次数的随机数，保证锁定与否不影响其他部件结果
  const body = id(OPT.body), skin = r() < 0.85 ? pick(SKINS.slice(0, 5))[0] : pick(SKINS.slice(5))[0];
  const hair = id(OPT.hair), hairColor = pick(HAIR_COLORS);
  const top = id(OPT.top), topColor = pick(CLOTH_COLORS);
  const bottom = r() < 0.6 ? 'pants' : id(OPT.bottom), bottomColor = pick(CLOTH_COLORS);
  const shoes = id(OPT.shoes), shoeColor = pick(SHOE_COLORS);
  const hr = r(), head = hr < 0.5 ? 'none' : hr < 0.67 ? 'cap' : hr < 0.84 ? 'wizard' : 'helmet';
  const glasses = r() < 0.18;
  const wr = r(), weapon = wr < 0.45 ? 'none' : wr < 0.75 ? 'sword' : 'staff';
  const pack = r() < 0.25;
  if (!locked.has('body')) c.body = body;
  if (!locked.has('skin')) c.skin = skin;
  if (!locked.has('hair')) { c.hair = hair; c.hairColor = hairColor; }
  if (!locked.has('top')) { c.top = top; c.topColor = topColor; }
  if (!locked.has('bottom')) { c.bottom = bottom; c.bottomColor = bottomColor; }
  if (!locked.has('shoes')) { c.shoes = shoes; c.shoeColor = shoeColor; }
  if (!locked.has('head')) c.head = head;
  if (!locked.has('glasses')) c.glasses = glasses;
  if (!locked.has('weapon')) c.weapon = weapon;
  if (!locked.has('pack')) c.pack = pack;
  return c;
}

export const DEFAULT_CFG: CharCfg = {
  body: 'normal', skin: '#eab68c', hair: 'short', hairColor: '#5a3a24', top: 'tee', topColor: '#3f6fb4',
  bottom: 'pants', bottomColor: '#5a5f6a', shoes: 'boots', shoeColor: '#4a2f22', head: 'none', glasses: false, weapon: 'sword', pack: false,
};

// ---------- 网格 ----------
const AUTO = 99;
const R = { head: 1, hair: 2, eye: 3, torso: 4, armL: 5, armR: 6, legL: 7, legR: 8, shoeL: 9, shoeR: 10, hat: 11, weapon: 12, pack: 13, cape: 14, lower: 15, detail: 16 } as const;

class Grid {
  reg: Int16Array; col: (RGB | null)[]; tone: Int8Array;
  constructor(public s: number) {
    this.reg = new Int16Array(s * s);
    this.col = new Array(s * s).fill(null);
    this.tone = new Int8Array(s * s).fill(AUTO);
  }
  set(x: number, y: number, c: RGB, r: number, t: number = AUTO): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.s || y >= this.s) return;
    const i = y * this.s + x;
    this.reg[i] = r; this.col[i] = c; this.tone[i] = t;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, r: number, t: number = AUTO): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c, r, t);
  }
  line(x0: number, y0: number, x1: number, y1: number, cb: (x: number, y: number, k: number, n: number) => void): void {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const pts: [number, number][] = [];
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      pts.push([x0, y0]);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    pts.forEach(([x, y], k) => cb(x, y, k, pts.length));
  }
  regAt(x: number, y: number): number {
    return x < 0 || y < 0 || x >= this.s || y >= this.s ? 0 : this.reg[y * this.s + x];
  }
  flip(): void {
    const s = this.s;
    for (let y = 0; y < s; y++) for (let x = 0; x < s >> 1; x++) {
      const a = y * s + x, b = y * s + (s - 1 - x);
      [this.reg[a], this.reg[b]] = [this.reg[b], this.reg[a]];
      [this.col[a], this.col[b]] = [this.col[b], this.col[a]];
      [this.tone[a], this.tone[b]] = [this.tone[b], this.tone[a]];
    }
  }
  /** 自动明暗：光从左上来，右/下边缘一阶暗面，上边缘一阶亮面；再加深色描边。 */
  render(): ImageData {
    const s = this.s, img = new ImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = y * s + x, r = this.reg[i], c = this.col[i];
      if (!r || !c) continue;
      let t = this.tone[i];
      if (t === AUTO) {
        t = this.regAt(x + 1, y) !== r || this.regAt(x, y + 1) !== r ? -1 : this.regAt(x, y - 1) !== r || this.regAt(x - 1, y) !== r ? 1 : 0;
      }
      const out = t === 0 ? c : t === 1 ? shade(c, 0.2) : t === -1 ? shade(c, -0.25) : t === 2 ? shade(c, 0.45) : shade(c, -0.45);
      img.data.set([out[0], out[1], out[2], 255], i * 4);
    }
    return addOutline(img, OUTLINE);
  }
}

const OUTLINE: RGB = [32, 22, 30];
const EYE: RGB = [30, 24, 40];
const METAL: RGB = [160, 168, 182];
const GOLD: RGB = [214, 172, 66];
const LEATHER: RGB = [107, 74, 47];
const BLADE: RGB = [222, 228, 238];
const WOOD: RGB = [122, 82, 50];
const GEM: RGB = [96, 220, 255];
const LENS: RGB = [190, 228, 242];

interface Pose { dy: number; liftL: number; liftR: number; swing: number; arm: number; atk: number }

function pose(action: Action, f: number): Pose {
  const p: Pose = { dy: 0, liftL: 0, liftR: 0, swing: 0, arm: 0, atk: -1 };
  if (action === 'idle') p.dy = f === 1 ? 1 : 0;
  else if (action === 'walk') {
    if (f === 1) { p.dy = 1; p.liftL = 1; p.swing = 1; p.arm = 1; }
    if (f === 3) { p.dy = 1; p.liftR = 1; p.swing = -1; p.arm = -1; }
  } else { p.atk = f; p.dy = f === 0 ? 0 : 1; }
  return p;
}

export function drawFrame(cfg: CharCfg, S: number, dir: Dir, action: Action, f: number): ImageData {
  const g = new Grid(S);
  const view = dir === 'left' || dir === 'right' ? 'side' : dir;
  drawChar(g, cfg, S, view, pose(action, f));
  if (dir === 'right') g.flip();
  return g.render();
}

function drawChar(g: Grid, cfg: CharCfg, S: number, view: 'down' | 'side' | 'up', p: Pose): void {
  const b = ['thin', 'normal', 'stout'].indexOf(cfg.body);
  const bi = b < 0 ? 1 : b;
  const L = S >= 32 ? { hw: 12, hh: 11, tw: [8, 10, 12][bi], th: 7, aw: 2, lh: 5, lw: [3, 3, 4][bi], sh: 2, eh: 2, gap: 2 }
    : S >= 24 ? { hw: 10, hh: 9, tw: [6, 8, 10][bi], th: 5, aw: 2, lh: 3, lw: [2, 2, 3][bi], sh: 2, eh: 2, gap: 2 }
      : { hw: 8, hh: 7, tw: [4, 6, 8][bi], th: 4, aw: 1, lh: 2, lw: 2, sh: 1, eh: 1, gap: 0 };
  const big = S >= 24;
  const skin = hexToRgb(cfg.skin), hairC = hexToRgb(cfg.hairColor), topC = hexToRgb(cfg.topColor);
  const botC = hexToRgb(cfg.bottomColor), shoeC = hexToRgb(cfg.shoeColor);
  const inner = shade(topC, 0.55), tunic = shade(topC, 0.35);
  const cx = S / 2;
  const bot = S - 2, shoeTop = bot - L.sh + 1, legTop = shoeTop - L.lh;
  const torsoTop = legTop - L.th, headTop = torsoTop - L.hh;
  const dy = p.dy, tt = torsoTop + dy;
  const side = view === 'side';
  const tw = side ? Math.max(4, L.tw - 2) : L.tw;
  const tx0 = cx - tw / 2, tx1 = tx0 + tw - 1;
  const hw = L.hw, hx0 = cx - hw / 2, hx1 = hx0 + hw - 1, ht = headTop + dy, hb = ht + L.hh - 1;
  const hr = Math.round(L.hh * 0.36), eyeY = ht + Math.round(L.hh * 0.55);
  const robe = cfg.top === 'robe';
  const sleeveC = cfg.top === 'armor' ? METAL : cfg.top === 'cape' ? tunic : topC;
  const sleeveFrac = cfg.top === 'tee' ? 0.4 : 1;
  const handLen = S >= 32 ? 2 : 1;
  const sw = big ? 2 : 1;

  // 手的位置与武器角度
  const armBase = tt + L.th; // 自然下垂时手的位置
  let hand: [number, number], shoulder: [number, number], ang: number;
  const A = p.atk;
  if (view === 'down') {
    shoulder = [tx0 - L.aw, tt];
    hand = A === 0 ? [tx0 - L.aw - 1, tt - 2] : A === 1 ? [tx0, armBase - 1] : A === 2 ? [tx0 - L.aw + 1, armBase + 1] : [tx0 - L.aw, armBase - (p.arm > 0 ? 1 : 0)];
    ang = A === 0 ? -140 : A === 1 ? 25 : A === 2 ? 80 : -100;
  } else if (side) {
    const ax = cx - Math.floor(L.aw / 2);
    shoulder = [ax, tt + 1];
    hand = A === 0 ? [ax + 2, tt - 2] : A === 1 ? [ax - (big ? 5 : 3), tt + 2] : A === 2 ? [ax - (big ? 3 : 2), armBase] : [ax - p.arm * sw, armBase];
    ang = A === 0 ? -55 : A === 1 ? 180 : A === 2 ? 130 : -115;
  } else {
    shoulder = [tx1 + 1, tt];
    hand = A === 0 ? [tx1 + L.aw + 1, tt - 2] : A === 1 ? [tx1, tt - 1] : A === 2 ? [tx1 - 1, armBase - 2] : [tx1 + 1, armBase - (p.arm < 0 ? 1 : 0)];
    ang = A === 0 ? -40 : A === 1 ? -95 : A === 2 ? -150 : -80;
  }

  const armLine = (from: [number, number], to: [number, number], r: number, t: number = AUTO) => {
    const horiz = Math.abs(to[0] - from[0]) > Math.abs(to[1] - from[1]);
    for (let k = 0; k < L.aw; k++) {
      const ox = horiz ? 0 : k, oy = horiz ? k : 0;
      g.line(from[0] + ox, from[1] + oy, to[0] + ox, to[1] + oy, (x, y, i, n) => {
        const isHand = i >= n - handLen;
        const c = isHand || i / Math.max(1, n - 1) > sleeveFrac ? skin : sleeveC;
        g.set(x, y, c, isHand ? R.detail : r, t);
      });
    }
  };

  const weapon = () => {
    if (cfg.weapon === 'none') return;
    const rad = (ang * Math.PI) / 180, ux = Math.cos(rad), uy = Math.sin(rad);
    const [hx, hy] = [hand[0] + (L.aw > 1 ? 0.5 : 0), hand[1] + (handLen > 1 ? 0.5 : 0)];
    if (cfg.weapon === 'sword') {
      const len = Math.round(S * 0.36);
      g.line(hx - ux, hy - uy, hx + ux, hy + uy, (x, y) => g.set(x, y, LEATHER, R.weapon, 0));
      const gd = big ? 2 : 1;
      g.line(hx + ux * 2 - uy * gd, hy + uy * 2 + ux * gd, hx + ux * 2 + uy * gd, hy + uy * 2 - ux * gd, (x, y) => g.set(x, y, GOLD, R.weapon, 0));
      g.line(hx + ux * 3, hy + uy * 3, hx + ux * len, hy + uy * len, (x, y, k, n) => g.set(x, y, BLADE, R.weapon, k === n - 1 ? 1 : 0));
      if (big) g.line(hx + ux * 3 + 0.6 * -uy, hy + uy * 3 + 0.6 * ux, hx + ux * (len - 1) + 0.6 * -uy, hy + uy * (len - 1) + 0.6 * ux, (x, y) => { if (g.regAt(x, y) !== R.weapon) g.set(x, y, shade(BLADE, -0.3), R.weapon, 0); });
    } else {
      const len = Math.round(S * 0.42);
      g.line(hx - ux * len * 0.55, hy - uy * len * 0.55, hx + ux * len, hy + uy * len, (x, y) => g.set(x, y, WOOD, R.weapon, 0));
      const gx = Math.round(hx + ux * (len + 1)), gy = Math.round(hy + uy * (len + 1));
      if (big) { g.rect(gx - 1, gy - 1, 2, 2, GEM, R.weapon, 0); g.set(gx - 1, gy - 1, [235, 252, 255], R.weapon, 0); }
      else g.set(gx, gy, GEM, R.weapon, 0);
    }
  };

  // ===== 背后的东西 =====
  if (view === 'up') weapon();
  if (cfg.top === 'cape' && view !== 'up') {
    if (side) g.rect(tx1 - 1, tt + 1, big ? 4 : 2, shoeTop - tt - 1 + (p.swing ? 0 : 0), topC, R.cape);
    else g.rect(tx0 - L.aw - 1, tt + 1, tw + L.aw * 2 + 2, shoeTop - tt - 1, shade(topC, -0.2), R.cape);
  }
  if (cfg.hair === 'long' && view === 'down' && cfg.head !== 'helmet') g.rect(hx0, ht + hr, hw, tt + Math.ceil(L.th / 2) - ht - hr, shade(hairC, -0.25), R.hair);
  if (side && cfg.pack) g.rect(tx1 + 1, tt + 1, big ? 3 : 2, L.th - 1, LEATHER, R.pack);
  if (side && cfg.hair === 'long' && cfg.head !== 'helmet') g.rect(hx1 - 3, ht + 2, 4, tt + Math.ceil(L.th / 2) - ht - 2, hairC, R.hair);

  // ===== 腿与鞋 =====
  const legC = (k: number) => cfg.bottom === 'pants' || (cfg.bottom === 'shorts' && k < Math.ceil(L.lh / 2)) ? botC : skin;
  const drawLeg = (x: number, lift: number, rl: number, rs: number, t: number = AUTO, toe = 0) => {
    const sTop = shoeTop - lift;
    for (let y = legTop; y < sTop; y++) g.rect(x, y, L.lw, 1, legC(y - legTop), rl, t);
    const boot = cfg.shoes === 'boots' ? 1 : 0;
    g.rect(x + Math.min(0, toe), sTop - boot, L.lw + Math.abs(toe), L.sh + boot, shoeC, rs, t);
  };
  if (side) {
    const lx = cx - Math.ceil(L.lw / 2);
    drawLeg(lx + 1 + sw * p.swing, 0, R.legR, R.shoeR, -1, -1);
    drawLeg(lx - sw * p.swing, 0, R.legL, R.shoeL, AUTO, -1);
  } else {
    const gap = L.gap / 2;
    drawLeg(cx - gap - L.lw, p.liftL, R.legL, R.shoeL);
    drawLeg(cx + gap, p.liftR, R.legR, R.shoeR);
  }

  // ===== 躯干 =====
  const torsoC = cfg.top === 'armor' ? METAL : cfg.top === 'cape' ? tunic : topC;
  g.rect(tx0, tt, tw, L.th, torsoC, R.torso);
  const fold = shade(torsoC, -0.25);
  if (cfg.bottom !== 'skirt' && !robe && cfg.top !== 'armor') g.rect(tx0, tt + L.th - 1, tw, 1, botC, R.torso, -1);
  if (view === 'down') {
    if (cfg.top === 'tee') { g.rect(cx - 1, tt, 2, 1, skin, R.torso, 0); if (big) { g.set(cx - 2, tt + 3, fold, R.torso, 0); g.set(cx + 1, tt + 4, fold, R.torso, 0); } }
    if (cfg.top === 'jacket') { g.rect(cx - 1, tt, 2, L.th - 1, inner, R.torso, 0); if (big) { g.set(cx - 2, tt, inner, R.torso, 1); g.set(cx + 1, tt, inner, R.torso, 1); g.set(tx0 + 1, tt + 3, fold, R.torso, 0); } }
    if (cfg.top === 'armor') { g.rect(tx0, tt + L.th - 2, tw, 1, LEATHER, R.torso, 0); g.set(cx - 1, tt + L.th - 2, GOLD, R.torso, 0); g.rect(cx - 1, tt + 1, 2, big ? 3 : 1, topC, R.torso, 0); }
    if (cfg.top === 'cape') { g.rect(tx0, tt, tw, 1, topC, R.cape); g.set(cx - 1, tt, GOLD, R.cape, 0); }
    if (robe) { g.rect(cx - 1, tt, 2, 1, skin, R.torso, 0); g.rect(tx0, tt + L.th - 2, tw, 1, GOLD, R.torso, 0); }
    if (cfg.pack) { g.rect(tx0 + 1, tt, 1, L.th - 2, LEATHER, R.torso, 0); g.rect(tx1 - 1, tt, 1, L.th - 2, LEATHER, R.torso, 0); }
  } else if (side) {
    if (cfg.top === 'jacket') g.rect(tx0, tt, big ? 2 : 1, L.th - 1, inner, R.torso, 0);
    if (cfg.top === 'tee' || robe) g.set(tx0 + 1, tt, skin, R.torso, 0);
    if (cfg.top === 'armor') g.rect(tx0, tt + L.th - 2, tw, 1, LEATHER, R.torso, 0);
    if (cfg.top === 'cape') g.rect(tx0 + 1, tt, tw, 2, topC, R.cape);
    if (robe) g.rect(tx0, tt + L.th - 2, tw, 1, GOLD, R.torso, 0);
    if (cfg.pack) g.rect(tx0 + Math.floor(tw / 2), tt, 1, L.th - 2, LEATHER, R.torso, 0);
    if (big) g.set(tx1 - 1, tt + 3, fold, R.torso, 0);
  } else {
    if (cfg.top === 'armor') g.rect(tx0, tt + L.th - 2, tw, 1, LEATHER, R.torso, 0);
    if (robe) g.rect(tx0, tt + L.th - 2, tw, 1, GOLD, R.torso, 0);
    if (big) { g.set(cx - 2, tt + 2, fold, R.torso, 0); g.set(cx + 1, tt + 3, fold, R.torso, 0); }
  }
  // 长袍下摆 / 裙子
  if (robe || cfg.bottom === 'skirt') {
    const c = robe ? topC : botC, rows = robe ? shoeTop - legTop : Math.max(1, Math.ceil(L.lh * 0.6));
    for (let k = 0; k < rows; k++) {
      const ex = k >= rows / 2 ? 2 : 1;
      const sx = side ? tx0 - ex + 1 - (k >= rows / 2 ? p.swing : 0) : tx0 - ex;
      g.rect(sx, legTop + k, tw + ex * 2 - (side ? 1 : 0), 1, c, R.lower);
    }
    if (big) for (let k = 1; k < rows; k++) g.set(cx - 1 + (k % 2) * (side ? 0 : 0) + (p.swing && !side ? p.swing : 0), legTop + k, shade(c, -0.28), R.lower, 0);
  }
  if (cfg.top === 'cape' && view === 'up') {
    g.rect(tx0 - L.aw, tt, tw + L.aw * 2, shoeTop - tt - 1, topC, R.cape);
    if (big) for (let y = tt + 3; y < shoeTop - 1; y++) { g.set(cx - 3, y, shade(topC, -0.28), R.cape, 0); g.set(cx + 2, y, shade(topC, -0.28), R.cape, 0); }
  }
  if (view === 'up' && cfg.pack) {
    g.rect(tx0 + 1, tt + 1, tw - 2, L.th - 1, LEATHER, R.pack);
    g.rect(tx0 + 1, tt + 1, tw - 2, 1, shade(LEATHER, -0.3), R.pack, 0);
    if (big) g.set(cx - 1, tt + 2, GOLD, R.pack, 0);
  }

  // ===== 手臂 =====
  if (view === 'down') {
    armLine(shoulder, hand, R.armL);
    armLine([tx1 + 1, tt], [tx1 + 1, armBase - (p.arm < 0 ? 1 : 0)], R.armR);
    if (cfg.top === 'armor') { g.rect(tx0 - L.aw - 1, tt, L.aw + 1, 2, METAL, R.hat); g.rect(tx1 + 1, tt, L.aw + 1, 2, METAL, R.hat); }
  } else if (side) {
    armLine(shoulder, hand, R.armL);
    if (cfg.top === 'armor') g.rect(shoulder[0] - 1, tt, L.aw + 2, 2, METAL, R.hat);
  } else if (cfg.top !== 'cape') {
    armLine([tx0 - L.aw, tt], [tx0 - L.aw, armBase - (p.arm > 0 ? 1 : 0)], R.armL);
    armLine(shoulder, hand, R.armR);
    if (cfg.top === 'armor') { g.rect(tx0 - L.aw - 1, tt, L.aw + 1, 2, METAL, R.hat); g.rect(tx1 + 1, tt, L.aw + 1, 2, METAL, R.hat); }
  } else {
    // 披风盖住背和手臂，只露出手
    g.rect(tx0 - L.aw, armBase - handLen + 1, L.aw, handLen, skin, R.detail);
    g.rect(hand[0], hand[1] - handLen + 1, L.aw, handLen, skin, R.detail);
  }
  if (view !== 'up') weapon();

  // ===== 头 =====
  const rad = big ? 2 : 1;
  for (let y = ht; y <= hb; y++) for (let x = hx0; x <= hx1; x++) {
    const dx = Math.min(x - hx0, hx1 - x), dyy = Math.min(y - ht, hb - y);
    if (dx + dyy < rad) continue;
    g.set(x, y, skin, R.head);
  }
  const exL = hx0 + Math.round(hw * 0.28), exR = hx1 - Math.round(hw * 0.28);
  const bs = Math.ceil(hw * 0.5);
  if (view === 'down') {
    g.rect(exL, eyeY, 1, L.eh, EYE, R.eye, 0); g.rect(exR, eyeY, 1, L.eh, EYE, R.eye, 0);
    if (S >= 32) {
      const blush: RGB = [Math.min(255, skin[0] + 30), Math.max(0, skin[1] - 25), Math.max(0, skin[2] - 15)];
      g.set(exL - 1, eyeY + 2, blush, R.head, 0); g.set(exR + 1, eyeY + 2, blush, R.head, 0);
      g.rect(cx - 1, eyeY + 3, 2, 1, shade(skin, -0.3), R.head, 0);
    }
  } else if (side) {
    g.rect(hx0 + (big ? 2 : 1), eyeY, 1, L.eh, EYE, R.eye, 0);
    g.set(hx0 - 1, eyeY + (big ? 2 : 1), skin, R.head); // 鼻子
    if (S >= 32) g.set(hx0 + 1, eyeY + 3, shade(skin, -0.3), R.head, 0);
  }

  // ----- 头发 -----
  const H = (x: number, y: number, w: number, h: number, c: RGB = hairC, t: number = AUTO) => g.rect(x, y, w, h, c, R.hair, t);
  const style = cfg.hair;
  if (style !== 'bald') {
    const dome = style !== 'buzz';
    const band = style === 'buzz' ? Math.max(1, hr - 1) : hr;
    // 顶部一圈（圆角）
    for (let y = ht; y < ht + band; y++) for (let x = hx0; x <= hx1; x++) {
      const dx = Math.min(x - hx0, hx1 - x);
      if (dx + (y - ht) < rad) continue;
      g.set(x, y, hairC, R.hair);
    }
    if (dome) H(hx0 + rad, ht - 1, hw - rad * 2, 1);
    if (style === 'spiky') {
      for (let x = hx0 + 1; x < hx1; x += big ? 3 : 2) { H(x, ht - 2, 1, 1); if (big) H(x + 1, ht - 2, 1, 1), H(x + 1, ht - 3, 1, 1); }
    }
    if (view === 'down') {
      const fr = ht + band;
      if (style === 'short' || style === 'pony' || style === 'spiky') {
        H(hx0, fr, 1, Math.max(1, eyeY - fr)); H(hx1, fr, 1, Math.max(1, eyeY - fr));
        if (style === 'spiky') for (let x = hx0 + 1; x < hx1; x += 2) H(x, fr, 1, 1);
        else H(hx0 + 1, fr, Math.ceil(hw * 0.55), 1);
        if (style === 'pony') H(hx1 + 1, ht + 2, 1, big ? 4 : 2);
      } else if (style === 'long' || style === 'bob') {
        H(hx0, fr, hw, 1);
        if (style === 'long') g.rect(cx - 1, fr, 2, 1, skin, R.head);
        const sideEnd = style === 'long' ? tt + Math.ceil(L.th / 2) : hb - 1;
        H(hx0 - 1, ht + 2, 2, sideEnd - ht - 1); H(hx1, ht + 2, 2, sideEnd - ht - 1);
      }
    } else if (view === 'up') {
      const end = style === 'long' ? tt + Math.ceil(L.th / 2) : style === 'bob' ? hb : hb - (big ? 2 : 1);
      for (let y = ht; y <= end; y++) for (let x = hx0; x <= hx1; x++) {
        const dx = Math.min(x - hx0, hx1 - x);
        if (y <= hb && dx + Math.min(y - ht, hb - y) < rad && y < hb) continue;
        g.set(x, y, hairC, R.hair);
      }
      if (style === 'pony') { H(cx - 1, hb - 2, 2, 1, topC, 0); H(cx - 1, hb - 1, 2, tt + 3 - hb + 1); }
      if (style === 'long') H(cx - 1, ht + 2, 1, end - ht - 3, shade(hairC, -0.25), 0);
    } else {
      // 侧面：后脑勺在右侧
      const end = style === 'bob' ? hb - 1 : style === 'long' ? hb : eyeY + (big ? 1 : 0);
      for (let y = ht + band; y <= end; y++) for (let x = hx0 + bs; x <= hx1; x++) {
        const dx = hx1 - x;
        if (y >= hb - rad + 1 && dx + (hb - y) < rad) continue;
        g.set(x, y, hairC, R.hair);
      }
      H(hx0, ht + band, big ? 3 : 2, 1); // 刘海
      if (style !== 'long' && style !== 'bob' && big) g.set(hx0 + bs, eyeY, skin, R.head, 0); // 耳朵
      if (style === 'pony') { H(hx1 + 1, ht + band - 1, 1, 1, topC, 0); H(hx1 + 1, ht + band, big ? 2 : 1, big ? 5 : 3); }
      if (style === 'spiky' && big) { H(hx1, ht - 1, 2, 1); H(hx1 + 1, ht + 1, 1, 2); }
    }
  }

  // ----- 眼镜 -----
  if (cfg.glasses && view !== 'up') {
    const frame: RGB = [40, 34, 44];
    const lens = (x: number) => { g.rect(x - 1, eyeY - 1, 3, 1, frame, R.eye, 0); g.set(x - 1, eyeY, LENS, R.eye, 0); g.set(x + 1, eyeY, LENS, R.eye, 0); if (big) g.rect(x - 1, eyeY + L.eh, 3, 1, LENS, R.eye, 0); };
    if (view === 'down') { lens(exL); lens(exR); g.rect(exL + 2, eyeY - 1, exR - exL - 3, 1, frame, R.eye, 0); }
    else { lens(hx0 + (big ? 2 : 1)); g.rect(hx0 + (big ? 4 : 3), eyeY - 1, bs - (big ? 4 : 3), 1, frame, R.eye, 0); }
  }

  // ----- 头饰 -----
  if (cfg.head === 'cap') {
    const capC = shade(botC, 0.1);
    for (let y = ht - 1; y < ht + hr; y++) for (let x = hx0; x <= hx1; x++) {
      const dx = Math.min(x - hx0, hx1 - x);
      if (dx + (y - ht + 1) < rad + 1) continue;
      g.set(x, y, capC, R.hat);
    }
    if (view === 'down') g.rect(hx0 - 1, ht + hr - 1, hw + 2, 1, capC, R.detail, -1);
    else if (side) g.rect(hx0 - (big ? 3 : 2), ht + hr - 1, big ? 5 : 3, 1, capC, R.detail, -1);
  } else if (cfg.head === 'wizard') {
    const brimY = ht + hr - 1, brimW = hw + (big ? 4 : 2);
    g.rect(cx - brimW / 2, brimY, brimW, 1, topC, R.detail, -1);
    g.rect(cx - (hw - 2) / 2, brimY - 1, hw - 2, 1, GOLD, R.hat, 0);
    const hgt = Math.max(3, brimY - 1);
    for (let k = 0; k < hgt; k++) {
      const y = brimY - 2 - k;
      const w = Math.max(1, Math.round((hw - 2) * (1 - k / hgt)));
      const lean = view === 'side' ? Math.round((k / hgt) ** 2 * (big ? 4 : 2)) : view === 'down' ? Math.round((k / hgt) ** 2 * (big ? 2 : 1)) : 0;
      g.rect(cx - w / 2 + lean, y, w, 1, topC, R.hat);
    }
  } else if (cfg.head === 'helmet') {
    for (let y = ht - 1; y < (view === 'up' ? hb : eyeY - (big ? 1 : 0)); y++) for (let x = hx0 - 1; x <= hx1 + 1; x++) {
      const dx = Math.min(x - hx0 + 1, hx1 + 1 - x);
      if (dx + (y - ht + 1) < rad + 1) continue;
      g.set(x, y, METAL, R.hat);
    }
    if (view === 'down') {
      g.rect(hx0 - 1, eyeY - 1, 2, hb - eyeY, METAL, R.hat); g.rect(hx1, eyeY - 1, 2, hb - eyeY, METAL, R.hat);
      if (big) g.rect(cx - 1, eyeY - 1, 2, 3, METAL, R.detail);
      g.rect(hx0 + 1, ht + 1, 1, 1, [235, 240, 248], R.hat, 0);
    } else if (side) {
      g.rect(hx0 + bs - 1, eyeY - 1, hw - bs + 2, hb - eyeY, METAL, R.hat);
    } else {
      g.rect(cx - 1, ht - 2, 2, 2, topC, R.detail);
    }
    if (big && view !== 'up') g.rect(cx - 1, ht - 2, 2, 1, topC, R.detail, 0);
  }
}

/** 一个精灵表的行定义（方向 × 动作）。 */
export function sheetRows(withAttack: boolean): { dir: Dir; action: Action }[] {
  const acts = withAttack ? ACTIONS : ACTIONS.filter((a) => a !== 'attack');
  return DIRS.flatMap((dir) => acts.map((action) => ({ dir, action })));
}

export function buildSheet(cfg: CharCfg, S: number, withAttack: boolean): ImageData {
  const rows = sheetRows(withAttack);
  const cols = Math.max(...rows.map((r) => FRAMES[r.action]));
  const out = new ImageData(cols * S, rows.length * S);
  rows.forEach((r, ri) => {
    for (let f = 0; f < FRAMES[r.action]; f++) {
      const fr = drawFrame(cfg, S, r.dir, r.action, f);
      for (let y = 0; y < S; y++) out.data.set(fr.data.subarray(y * S * 4, (y + 1) * S * 4), ((ri * S + y) * cols * S + f * S) * 4);
    }
  });
  return out;
}
