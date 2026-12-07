import fs from 'node:fs';
import { open, dl, decode, check, setRange, setSelect, setCheck, btn, mainText, compare, sideBySide, FX } from './h.mjs';
const R = [];
// ---------- pixelate
{
  const { b, p, errs } = await open('pixelate');
  check(R, 'pixelate: 空状态有提示', (await mainText(p)).length > 4, await mainText(p));
  await p.locator('input[type=file]').setInputFiles(`${FX}/pseudo-24x10.png`);
  await p.waitForTimeout(1500);
  console.log('   main:', await mainText(p));
  await setSelect(p, '放大倍数', '1');
  let f = await dl(p, btn(p, '导出 PNG'), 'pix24');
  let d = await decode(p, f);
  check(R, 'pixelate: 240px 伪像素(10px格,模糊+噪点) → 24×24', d.w === 24 && d.h === 24, `${d.w}×${d.h}`);
  if (d.w === 24) { const c = await compare(p, f, `${FX}/pseudo-truth.png`); check(R, 'pixelate: 还原像素与原图一致', c.bad === 0, JSON.stringify(c)); }
  await setSelect(p, '放大倍数', '4');
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pix24x4'));
  check(R, 'pixelate: 4x 导出 96×96', d.w === 96 && d.h === 96, `${d.w}×${d.h}`);
  await setSelect(p, '放大倍数', '1');
  await setSelect(p, '限色', 'auto'); await setRange(p, '颜色数', 3); await p.waitForTimeout(800);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pix24c3'));
  check(R, 'pixelate: 自动限色 3 色', d.colors <= 3, `colors=${d.colors}`);
  await setSelect(p, '限色', 'Game Boy'); await p.waitForTimeout(800);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pixgb'));
  check(R, 'pixelate: Game Boy 调色板 ≤4 色', d.colors <= 4, `colors=${d.colors}`);
  await setSelect(p, '限色', 'none');
  await setSelect(p, '尺寸方式', 'width'); await setRange(p, '目标宽度', 48); await p.waitForTimeout(800);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pixw48'));
  check(R, 'pixelate: 指定目标宽度 48', d.w === 48, `${d.w}×${d.h}`);
  await setSelect(p, '尺寸方式', 'cell'); await setRange(p, '格子大小', 10); await p.waitForTimeout(800);
  let mf = await dl(p, btn(p, '导出 PNG'), 'pixcell10'); d = await decode(p, mf);
  const mc = await compare(p, mf, `${FX}/pseudo-truth.png`);
  check(R, 'pixelate: 手动格子 10px → 24×24 且与原图一致', d.w === 24 && mc.bad === 0, `${d.w}×${d.h} ${JSON.stringify(mc)}`);
  await setSelect(p, '尺寸方式', 'auto');
  const t0 = Date.now();
  await p.locator('input[type=file]').setInputFiles(`${FX}/pseudo-32x31.25.png`);
  await p.waitForTimeout(2500);
  f = await dl(p, btn(p, '导出 PNG'), 'pix32');
  d = await decode(p, f);
  check(R, 'pixelate: 1000px 非整数格(31.25px) → 32×32', d.w === 32 && d.h === 32, `${d.w}×${d.h}, 含等待 ${Date.now() - t0}ms`);
  if (d.w === 32) { const c = await compare(p, f, `${FX}/pseudo32-truth.png`); check(R, 'pixelate: 32 格还原一致', c.bad === 0, JSON.stringify(c)); }
  const sb = await sideBySide(p);
  check(R, 'pixelate: 1000px 大图在 1440 宽屏下原图与结果左右并排', sb.ok, JSON.stringify(sb.r));
  await p.locator('input[type=file]').setInputFiles(`${FX}/frame1.png`); await p.waitForTimeout(800);
  await setSelect(p, '尺寸方式', 'cell'); await setRange(p, '格子大小', 1); await p.waitForTimeout(500);
  const before = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pixol0'));
  await setCheck(p, '外描边', true); await p.waitForTimeout(600);
  const after = await decode(p, await dl(p, btn(p, '导出 PNG'), 'pixol1'));
  check(R, 'pixelate: 外描边增加不透明像素', after.opaque > before.opaque, `${before.opaque} → ${after.opaque}`);
  await p.locator('input[type=file]').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await p.waitForTimeout(800);
  check(R, 'pixelate: 坏文件弹错误提示', await p.locator('.toast').count() > 0, await p.locator('.toast').allInnerTexts().then((x) => x.join('|')));
  check(R, 'pixelate: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
}
// ---------- bg-remove
{
  const { b, p, errs } = await open('bg-remove');
  await p.locator('input[type=file]').setInputFiles(`${FX}/subject-white.png`); await p.waitForTimeout(1000);
  console.log('   main:', await mainText(p));
  await setSelect(p, '放大倍数', '1');
  let d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'bgflood'), [[0, 0], [199, 149], [70, 40], [100, 70], [61, 31]]);
  check(R, 'bg-remove: 连通模式 四角透明', d.pts[0][3] === 0 && d.pts[1][3] === 0, JSON.stringify(d.pts));
  check(R, 'bg-remove: 主体红色保留', d.pts[2][3] === 255 && d.pts[2][0] > 150, JSON.stringify(d.pts[2]));
  check(R, 'bg-remove: 被包围的白色不删', d.pts[3][3] === 255, JSON.stringify(d.pts[3]));
  check(R, 'bg-remove: 尺寸不变 200×150', d.w === 200 && d.h === 150, `${d.w}×${d.h}`);
  await setSelect(p, '模式', 'global'); await p.waitForTimeout(600);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'bgglobal'), [[100, 70], [70, 40]]);
  check(R, 'bg-remove: 全局模式 包围的白色也删', d.pts[0][3] === 0 && d.pts[1][3] === 255, JSON.stringify(d.pts));
  await setSelect(p, '模式', 'flood'); await p.waitForTimeout(400);
  const pre = await decode(p, await dl(p, btn(p, '导出 PNG'), 'bgpre'), [[60, 50], [61, 50]]);
  await setCheck(p, '边缘收缩', true); await p.waitForTimeout(600);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'bgerode'), [[60, 50], [61, 50]]);
  check(R, 'bg-remove: 边缘收缩去掉外圈 1px', pre.pts[0][3] === 255 && d.pts[0][3] === 0 && d.pts[1][3] === 255, JSON.stringify([pre.pts, d.pts]));
  await setCheck(p, '边缘收缩', false);
  await p.locator('input[type=file]').setInputFiles(`${FX}/split-white.png`); await p.waitForTimeout(1000);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'bgsplit'), [[0, 0], [79, 0], [10, 30], [70, 30], [40, 30]]);
  check(R, 'bg-remove: 竖条把白底切成左右两块，两块都删掉、竖条保留', d.pts.slice(0, 4).every((x) => x[3] === 0) && d.pts[4][3] === 255, JSON.stringify(d.pts));
  await p.locator('input[type=file]').setInputFiles(`${FX}/pseudo-32x31.25.png`); await p.waitForTimeout(1500);
  const sb = await sideBySide(p);
  check(R, 'bg-remove: 1000px 大图在 1440 宽屏下原图与结果左右并排', sb.ok, JSON.stringify(sb.r));
  check(R, 'bg-remove: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
}
// ---------- palette
{
  const { b, p, errs } = await open('palette', { permissions: ['clipboard-read', 'clipboard-write'] });
  await p.locator('input[type=file]').setInputFiles(`${FX}/colors6.png`); await p.waitForTimeout(1000);
  console.log('   main:', await mainText(p));
  const hexPath = await dl(p, btn(p, '.hex 文件'), 'pal');
  const hex = fs.readFileSync(hexPath, 'utf8').trim().split(/\s+/).map((x) => x.toLowerCase().replace('#', ''));
  const want = ['1a1c2c', 'b13e53', 'ffcd75', '38b764', '3b5dc9', 'f4f4f4'];
  check(R, 'palette: .hex 提取出 6 个原色', hex.length === 6 && want.every((w) => hex.includes(w)), hex.join(','));
  const pp = await decode(p, await dl(p, btn(p, '调色板 PNG'), 'palpng'));
  check(R, 'palette: 调色板 PNG 为 6×1', pp.w === 6 && pp.h === 1, `${pp.w}×${pp.h}`);
  await btn(p, '复制 HEX').click(); await p.waitForTimeout(300);
  const clip = await p.evaluate(() => navigator.clipboard.readText()).catch((e) => 'ERR ' + e.message);
  check(R, 'palette: 复制 HEX 到剪贴板', want.every((w) => clip.toLowerCase().includes(w)), clip.replace(/\s+/g, ' ').slice(0, 80));
  await setSelect(p, '目标调色板', 'Game Boy'); await p.waitForTimeout(600);
  await setSelect(p, '放大倍数', '1');
  let d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'palgb'));
  check(R, 'palette: 换成 Game Boy ≤4 色, 尺寸 60×40', d.colors <= 4 && d.w === 60 && d.h === 40, `colors=${d.colors} ${d.w}×${d.h}`);
  await setSelect(p, '目标调色板', 'keep'); await setRange(p, '色相偏移', 120); await p.waitForTimeout(600);
  d = await decode(p, await dl(p, btn(p, '导出 PNG'), 'palhue'), [[5, 5], [25, 5]]);
  check(R, 'palette: 色相偏移改变颜色', JSON.stringify(d.pts[1].slice(0, 3)) !== JSON.stringify([0xb1, 0x3e, 0x53]), JSON.stringify(d.pts));
  await p.locator('input[type=file]').setInputFiles(`${FX}/pseudo-32x31.25.png`); await p.waitForTimeout(1500);
  const sb = await sideBySide(p);
  check(R, 'palette: 1000px 大图在 1440 宽屏下原图与结果左右并排', sb.ok, JSON.stringify(sb.r));
  check(R, 'palette: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
}
fs.writeFileSync('out/r-process.json', JSON.stringify(R, null, 1));
console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed`);
