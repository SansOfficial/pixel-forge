import fs from 'node:fs';
import { open, dl, decode, gifInfo, check, compare, btn, setRange, FX } from './h.mjs';
const R = [];
const { b, p, errs } = await open('sprite-sheet');
const mk = await p.evaluate(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 32; const x = c.getContext('2d');
  for (let i = 0; i < 7; i++) { const cx = (i % 4) * 16, cy = Math.floor(i / 4) * 16; x.fillStyle = '#1a1420'; x.fillRect(cx + 4, cy + 4 + (i % 3), 6, 8); x.fillStyle = '#e43b44'; x.fillRect(cx + 5, cy + 5 + (i % 3), 4, 6); if (i === 2) { x.fillStyle = '#c0cbdc'; x.fillRect(cx + 10, cy + 8, 5, 1); } }
  return c.toDataURL().split(',')[1];
});
fs.writeFileSync(`${FX}/sheet-7in4x2.png`, Buffer.from(mk, 'base64'));
await p.locator('input[type=file]').setInputFiles(`${FX}/sheet-7in4x2.png`); await p.waitForTimeout(800);
const t = (await p.locator('.tool-main').innerText()).replace(/\s+/g, ' ');
check(R, 'sprite-sheet: 4×2 网格 7 帧（末格空）→ 帧列表 7 帧', /启用 7 \/ 7/.test(t), t.slice(0, 80));
await setRange(p, '精灵表列数', 4); await p.waitForTimeout(300);
const s = await dl(p, btn(p, '精灵表 PNG'), 'ss7');
const d = await decode(p, s);
const cmp = await compare(p, s, `${FX}/sheet-7in4x2.png`, 0);
check(R, 'sprite-sheet: 重新合成与原图逐像素一致（含挥剑帧更宽）', cmp.sameSize && cmp.bad === 0, `${d.w}×${d.h} ${JSON.stringify(cmp)}`);
const js = JSON.parse(fs.readFileSync(await dl(p, btn(p, 'JSON 坐标'), 'ss7json'), 'utf8'));
const fr = Object.values(js.frames || {});
check(R, 'sprite-sheet: JSON 7 帧、每帧 16×16', fr.length === 7 && fr.every((x) => x.frame.w === 16 && x.frame.h === 16), JSON.stringify(fr.map((x) => x.frame)).slice(0, 120));
const g = gifInfo(await dl(p, btn(p, 'GIF'), 'ss7gif'));
check(R, 'sprite-sheet: GIF 7 帧', g.frames === 7, JSON.stringify(g));
check(R, 'sprite-sheet: 无 JS 报错', errs.length === 0, errs.join(' / '));
await b.close();
console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed`);
