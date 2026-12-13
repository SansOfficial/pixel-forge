// 命令行入口 cli/pixel-forge.mjs：不开浏览器，用网站同一份算法读回真实 AI 图、合成伪像素图，读 PNG/JPEG、统计指标。
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { check, FX, OUT } from './h.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REAL = ROOT + 'e2e/real/';
const pf = await import('../cli/api.mjs');
const R = [];
const cli = (...args) => {
  const c = spawnSync(process.execPath, [ROOT + 'cli/pixel-forge.mjs', ...args], { encoding: 'utf8' });
  let json = null;
  try { json = JSON.parse(c.stdout); } catch { /* prompt / help 是纯文本 */ }
  return { code: c.status, json, out: c.stdout, err: c.stderr };
};
const near = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
const magenta = (img) => { let n = 0; for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] > 0 && img.data[i] > 200 && img.data[i + 2] > 200 && img.data[i + 1] < 70) n++; return n; };
const dir = OUT + '/cli';
fs.mkdirSync(dir, { recursive: true });

// ---------- 真实 AI 图（e2e/real，网站 t-real 用的同 4 张） ----------
let r = cli('readback', REAL + 'portrait-knight-16bit.png', '--out', dir);
let img = r.json?.files ? pf.readImageData(r.json.files[0]) : null;
check(R, 'cli real: 骑士立绘 → 约 19.6px 一格、64×64 格、裁边后 36×54', r.code === 0 && near(r.json.grid.cell, 19.3, 19.9) && r.json.grid.cells[0].join() === '64,64' && r.json.sprites[0].join() === '36,54', JSON.stringify(r.json?.grid));
check(R, 'cli real: 骑士读回没有残留品红、四角透明、alpha 只有 0/255', img && magenta(img) === 0 && img.data[3] === 0 && pf.alphaStats(img).semi === 0, img ? `magenta=${magenta(img)}` : r.err);
check(R, 'cli real: --out 写出 1 倍图和 8 倍预览', img && pf.readImageData(r.json.files[1]).width === img.width * 8);
r = cli('readback', REAL + 'portrait-slime-gb.png', '--colors', '9', '--outline');
check(R, 'cli real: Game Boy 史莱姆 → 约 34px 一格、28×23、相近色合并后 ≤ 9 色', r.code === 0 && near(r.json.grid.cell, 33, 35.5) && r.json.sprites[0].join() === '28,23' && r.json.colors <= 9, `${r.json?.grid?.cell} ${r.json?.sprites} colors=${r.json?.colors}`);
r = cli('readback', REAL + 'item-potion-16bit.png');
check(R, 'cli real: 药水 → 约 19.6px 一格、64×64 格、40×59', r.code === 0 && near(r.json.grid.cell, 19.3, 19.9) && r.json.grid.cells[0].join() === '64,64' && r.json.sprites[0].join() === '40,59', JSON.stringify(r.json?.grid));
r = cli('readback', REAL + 'walk-knight-16bit.png');
check(R, 'cli real: 行走表（各帧网格不对齐）不加 --split 识别不到，退出码 1 并提示 --split / --cell', r.code === 1 && /no regular pixel grid/.test(r.json?.error) && r.json.next.some((n) => /--split/.test(n)) && r.json.next.some((n) => /--cell/.test(n)), r.out.slice(0, 200));
r = cli('readback', REAL + 'walk-knight-16bit.png', '--split', '--colors', '12', '--outline', '--out', dir);
const sizes = r.json?.sprites ?? [];
check(R, 'cli real: 行走表 --split → 16 个精灵、同一格子约 7.8px、每帧约 20×28', r.code === 0 && sizes.length === 16 && near(r.json.grid.cell, 7.6, 8.0) && sizes.every(([w, h]) => near(w, 17, 22) && near(h, 26, 31)), `${r.json?.grid?.cell} ${JSON.stringify(sizes)}`);
const walkFrames = (r.json?.files ?? []).filter((f) => !f.includes('@')).map((f) => pf.readImageData(f));
check(R, 'cli real: 行走表 16 帧共用一套 ≤ 12 色调色板、外轮廓全是近黑、无品红', walkFrames.length === 16 && pf.colorSet(pf.packSheet(walkFrames, 16)).size <= 12 && walkFrames.every((f) => pf.outlineStats(f).ratio >= 0.9 && magenta(f) === 0));

// ---------- 合成伪像素图：读回必须逐像素等于真值 ----------
const same = (a, b) => {
  if (a.width !== b.width || a.height !== b.height) return `size ${a.width}x${a.height} vs ${b.width}x${b.height}`;
  let bad = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const oa = a.data[i + 3] >= 128, ob = b.data[i + 3] >= 128;
    if (oa !== ob || (oa && Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 40)) bad++;
  }
  return bad;
};
for (const [src, truth, cell] of [['pseudo-24x10.png', 'pseudo-truth.png', 10], ['pseudo-32x31.25.png', 'pseudo32-truth.png', 31.25]]) {
  r = cli('readback', `${FX}/${src}`, '--out', dir);
  const t = pf.trimTransparent(pf.toImageData(pf.removeBackground(pf.readImageData(`${FX}/${truth}`), 48))).img;
  const res = r.json?.files ? same(pf.readImageData(r.json.files[0]), t) : r.out;
  check(R, `cli 合成 ${src}: 格子 ${cell}、逐像素等于真值（与网站同算法）`, r.code === 0 && Math.abs(r.json.grid.cell - cell) < 0.1 && res === 0, `cell ${r.json?.grid?.cell} diff ${res}`);
}

// ---------- 图片格式 ----------
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', REAL + 'item-potion-16bit.png', '-q:v', '3', dir + '/potion.jpg']);
r = cli('readback', dir + '/potion.jpg');
check(R, 'cli JPEG 输入（经 ffmpeg 解码）→ 同样的格子和尺寸', r.code === 0 && near(r.json.grid.cell, 19.3, 19.9) && r.json.sprites[0].join() === '40,59', JSON.stringify(r.json?.grid));
// 调色板 / 灰度 / 灰度+alpha / 16 位 / 带 alpha 的调色板：我们的 PNG 解码要和 ffmpeg 解出来的 RGBA 逐字节一致
const fmts = ['pal8', 'gray', 'ya8', 'rgb48be', 'rgba64be', 'monob'];
const dec = fmts.map((fmt) => {
  const f = `${dir}/sheet-${fmt}.png`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', FX + '/sheet-4x1.png', '-pix_fmt', fmt, f]);
  const mine = pf.decodePng(fs.readFileSync(f));
  const ref = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  return [fmt, mine.width === 64 && Buffer.from(mine.data.buffer).equals(ref)];
});
check(R, `cli PNG 解码: ${fmts.join(' / ')} 与 ffmpeg 解码逐字节一致`, dec.every(([, ok]) => ok), JSON.stringify(dec));
r = cli('stats', FX + '/colors6.png', '--ground', '#3a3846');
const a = pf.readImageData(FX + '/sheet-4x1.png');
fs.writeFileSync(dir + '/rt.png', pf.encodePng(a));
const b = pf.readImageData(dir + '/rt.png');
check(R, 'cli PNG 编码: 写出再读回逐字节一致', a.width === b.width && a.data.every((v, i) => v === b.data[i]));

// ---------- stats / prompt / 参数错 ----------
const st = r.json?.[0];
check(R, 'cli stats: 颜色、半透明、描边比例、孤立像素、对地面对比度都有', st && st.colors === 6 && st.semi_transparent === 0 && 'ratio' in st.outline && 'ratio' in st.isolated && st.contrast_vs_ground > 1, JSON.stringify(st));
r = cli('prompt', '--desc', 'green slime', '--preset', 'portrait', '--style', '16bit');
check(R, 'cli prompt: 与网站同一个提示词（品红底、64×64）', r.code === 0 && /#FF00FF/.test(r.out) && /64x64/.test(r.out) && /green slime/.test(r.out));
r = cli('readback', REAL + 'portrait-slime-gb.png', '--bg', 'pink');
check(R, 'cli 参数错: 回显错值和合法值，退出码 2', r.code === 2 && /"pink"/.test(r.err) && /auto or none/.test(r.err), r.err.trim());
r = cli('help');
check(R, 'cli help: 列出全部命令', r.code === 0 && ['readback', 'stats', 'prompt', 'upscale'].every((c) => r.out.includes(c)));

console.log(`\n${R.filter((x) => x.ok).length}/${R.length} passed`);
