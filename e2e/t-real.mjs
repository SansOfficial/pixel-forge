// 真实 AI 出图（e2e/real/，用网站提示词让 GPT 生成的原图）走「上传 AI 图」流程。
import { fileURLToPath } from 'node:url';
import { open, dl, decode, check, setSelect } from './h.mjs';
const REAL = fileURLToPath(new URL('./real/', import.meta.url));
const R = [];
const { b, p, errs } = await open('ai-gen');
async function upload(file, style) {
  await setSelect(p, '风格', style);
  const before = await p.locator('.aig-hist img').count();
  await p.locator('.drop', { hasText: '上传 AI 图' }).locator('input[type=file]').setInputFiles(REAL + file);
  await p.waitForFunction((n) => document.querySelectorAll('.aig-hist img').length > n, before, { timeout: 20000 });
  await p.waitForTimeout(300);
  return (await p.locator('.aig-info').innerText()).replace(/\s+/g, ' ');
}
const cell = (t) => Number((t.match(/像素格 ([\d.]+)×/) || [])[1]);
let t = await upload('portrait-knight-16bit.png', '16bit');
check(R, 'real: 骑士立绘 → 64×64（约 19.6px 一格）', /缩回 64×64/.test(t), t);
await setSelect(p, '导出倍数', '1');
let d = await decode(p, await dl(p, p.locator('.tool-main button', { hasText: '导出处理后 PNG' }), 'real-knight'), [[0, 0], [63, 63], [32, 20]]);
check(R, 'real: 骑士导出四角透明、头盔保留', d.w === 64 && d.pts[0][3] === 0 && d.pts[1][3] === 0 && d.pts[2][3] === 255, `${d.w}×${d.h} ${JSON.stringify(d.pts)}`);
check(R, 'real: 骑士身上没有残留品红（含被手臂围住的背景）', d.magenta === 0, `magenta=${d.magenta}`);
check(R, 'real: 默认限色到 32 色以内', d.colors <= 32, `colors=${d.colors}`);
t = await upload('item-potion-16bit.png', '16bit');
check(R, 'real: 药水图标 → 64×64', /缩回 64×64/.test(t), t);
t = await upload('portrait-slime-gb.png', 'gb');
check(R, 'real: Game Boy 史莱姆 → 约 34px 一格', cell(t) > 33 && cell(t) < 35.5, t);
t = await upload('walk-knight-16bit.png', '16bit');
check(R, 'real: 行走表（各帧网格不对齐）提示手动指定', /未检测到/.test(t) && /手动指定/.test(t), t);
check(R, 'real: 无 JS 报错', errs.length === 0, errs.join(' / '));
await b.close();
console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed`);
