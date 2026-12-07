import { open, check, setSelect, btn, mainText } from './h.mjs';
const R = [];
const { b, p, errs } = await open('ai-gen');
const net = [];
p.on('response', (r) => { if (/googleapis|openai/.test(r.url())) net.push(`${r.status()} ${r.url().replace(/key=[^&]+/, 'key=***').slice(0, 110)}`); });
p.on('requestfailed', (r) => { if (/googleapis|openai/.test(r.url())) net.push(`FAILED ${r.failure()?.errorText} ${r.url().slice(0, 100)}`); });
async function tryGen(label) {
  await p.locator('textarea').first().fill('a small knight with a red helmet');
  await p.getByRole('button', { name: '生成', exact: true }).click();
  for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); const t = await mainText(p); if (i > 1 && !/正在生成/.test(t)) break; }
  await p.waitForTimeout(500);
  const toasts = await p.locator('.toast').allInnerTexts();
  const t = await mainText(p);
  console.log(`   [${label}] toast: ${toasts.join(' | ')}\n   [${label}] main: ${t.slice(0, 220)}`);
  return toasts.join(' ') + ' ' + t;
}
await p.locator('input[type=password]').fill('AIzaSyFAKE-not-a-real-key-000000000000');
let out = await tryGen('gemini');
check(R, 'ai-gen(Gemini 真实接口, 假 Key): 浏览器拿到响应并提示 Key 无效', /Key.{0,12}(无效|错误|不对)|无效.{0,6}Key|API key not valid/i.test(out) && !/网络请求失败/.test(out), net.join(' ; '));
net.length = 0;
await setSelect(p, '服务商', 'openai'); await p.waitForTimeout(300);
await p.locator('input[type=password]').fill('sk-fake-not-a-real-key');
out = await tryGen('openai');
check(R, 'ai-gen(OpenAI 官方接口, 假 Key): 提示里点明可能是 Key 填错', /Key 填错/.test(out), net.join(' ; '));
console.log('   errs:', errs.join(' / '));
await b.close();
// 模拟 Gemini 返回一张带噪点的伪像素图，检查后处理
{
  const fs = await import('node:fs');
  const { FX, decode, dl } = await import('./h.mjs');
  const o = await open('ai-gen');
  const b64 = fs.readFileSync(`${FX}/pseudo-24x10.png`).toString('base64');
  await o.p.route('**/generativelanguage.googleapis.com/**', (route) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: b64 } }] }, finishReason: 'STOP' }] }) });
  });
  await o.p.locator('input[type=password]').fill('AIzaSyFAKE-mock');
  await o.p.locator('textarea').first().fill('knight');
  await o.p.getByRole('button', { name: '生成', exact: true }).click();
  await o.p.waitForTimeout(2500);
  const t = (await o.p.locator('.tool-main').innerText()).replace(/\s+/g, ' ');
  console.log('   [mock] main:', t.slice(0, 200));
  check(R, 'ai-gen(模拟返回伪像素图): 检测到 10px 格并缩回 24×24', /缩回 24×24/.test(t), t.match(/检测[^；]*|未检测[^。]*/)?.[0]);
  const f = await dl(o.p, o.p.locator('.tool-main button', { hasText: /导出.*PNG|下载.*PNG|PNG/ }).first(), 'ai-mock');
  const d = await decode(o.p, f, [[0, 0], [48, 48]]);
  check(R, 'ai-gen(模拟): 导出图去背后四角透明、主体保留', d.pts[0][3] === 0 && d.pts[1][3] === 255, `${d.w}×${d.h} ${JSON.stringify(d.pts)}`);
  check(R, 'ai-gen(模拟): 无 JS 报错', o.errs.length === 0, o.errs.join(' / '));
  await o.b.close();
}

// 不用 Key：复制提示词 → 订阅里生成 → 上传回来
{
  const { FX, decode, dl, setSelect } = await import('./h.mjs');
  const o = await open('ai-gen', { permissions: ['clipboard-read', 'clipboard-write'] });
  const emptyText = (await o.p.locator('.tool-main').innerText()).replace(/\s+/g, ' ');
  check(R, 'ai-gen(无 Key): 空状态说明可以用订阅出图', /复制提示词/.test(emptyText) && /上传 AI 图/.test(emptyText), emptyText.slice(0, 90));
  await o.p.locator('.tool-body button', { hasText: '复制提示词' }).click();
  await o.p.locator('.tool-body button', { hasText: '复制提示词' }).click(); await o.p.waitForTimeout(300);
  check(R, 'ai-gen(无 Key): 没写描述就复制会提示', (await o.p.locator('.toast').allInnerTexts()).join(' ').includes('先写一句描述'));
  const ty = await o.p.locator('.toast').evaluateAll((ts) => ts.map((t) => Math.round(t.getBoundingClientRect().y)));
  check(R, '提示条: 两条同时出现时上下排开、不叠在一起', ty.length >= 2 && new Set(ty).size === ty.length, JSON.stringify(ty));
  await o.p.locator('textarea').first().fill('a small knight with a red helmet');
  await o.p.locator('.tool-body button', { hasText: '复制提示词' }).click(); await o.p.waitForTimeout(300);
  const clip = await o.p.evaluate(() => navigator.clipboard.readText()).catch((e) => 'ERR ' + e.message);
  check(R, 'ai-gen(无 Key): 复制出完整英文提示词', clip.startsWith('Generate one image') && clip.includes('a small knight with a red helmet') && clip.includes('#FF00FF'), clip.replace(/\s+/g, ' ').slice(0, 90));
  await o.p.locator('.drop', { hasText: '上传 AI 图' }).locator('input[type=file]').setInputFiles(`${FX}/pseudo-24x10.png`);
  await o.p.waitForTimeout(1500);
  const t = (await o.p.locator('.tool-main').innerText()).replace(/\s+/g, ' ');
  check(R, 'ai-gen(无 Key): 上传的图检测出 10px 格并缩回 24×24', /缩回 24×24/.test(t), t.match(/检测[^；]*?像素|未检测[^。]*/)?.[0]);
  check(R, 'ai-gen(无 Key): 上传记入生成历史', (await o.p.locator('.aig-hist img').count()) === 1);
  await setSelect(o.p, '导出倍数', '1');
  const d = await decode(o.p, await dl(o.p, o.p.locator('.tool-main button', { hasText: '导出处理后 PNG' }), 'ai-upload'), [[0, 0], [12, 12]]);
  check(R, 'ai-gen(无 Key): 导出 24×24，四角透明、主体保留', d.w === 24 && d.pts[0][3] === 0 && d.pts[1][3] === 255, `${d.w}×${d.h} ${JSON.stringify(d.pts)}`);
  // 地形瓦片铺满画面：切到该类型时去背自动关掉，导出不能被抠空
  const bgOn = () => o.p.locator('label', { hasText: '去背（' }).locator('input[type=checkbox]').isChecked();
  await setSelect(o.p, '素材类型', 'tile');
  check(R, 'ai-gen: 选「地形瓦片」自动关闭去背', (await bgOn()) === false);
  await o.p.locator('.drop', { hasText: '上传 AI 图' }).locator('input[type=file]').setInputFiles(`${FX}/grass-tile.png`);
  await o.p.waitForTimeout(1500);
  await setSelect(o.p, '导出倍数', '1');
  const g = await decode(o.p, await dl(o.p, o.p.locator('.tool-main button', { hasText: '导出处理后 PNG' }), 'ai-tile'));
  check(R, 'ai-gen: 铺满画面的瓦片导出后没有被抠透明', g.w > 0 && g.transparent === 0, `${g.w}×${g.h} transparent=${g.transparent}`);
  await setSelect(o.p, '素材类型', 'portrait');
  check(R, 'ai-gen: 切回「角色立绘」去背重新打开', (await bgOn()) === true);
  check(R, 'ai-gen(无 Key): 无 JS 报错', o.errs.length === 0, o.errs.join(' / '));
  await o.b.close();
}
console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed`);
