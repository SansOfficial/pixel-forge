import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { open, dl, decode, gifInfo, check, setRange, setSelect, setCheck, btn, mainText, FX } from './h.mjs';
const R = [];
const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
async function run(name, fn) { try { await fn(); } catch (e) { check(R, `${name}: 脚本异常`, false, e.message.split('\n')[0]); } }
const only = process.argv[2];
// ---------- character
if (!only || only === 'character') await run('character', async () => {
  const { b, p, errs } = await open('character');
  await setSelect(p, '导出倍数', '1');
  let d = await decode(p, await dl(p, btn(p, '导出精灵表 PNG'), 'char-default'));
  check(R, 'character: 32px 含攻击 精灵表 4 列×12 行 = 128×384', d.w === 128 && d.h === 384, `${d.w}×${d.h}`);
  check(R, 'character: 精灵表有角色像素且背景透明', d.opaque > 1000 && d.corner[3] === 0, `opaque=${d.opaque} corner=${d.corner}`);
  await setCheck(p, '精灵表包含攻击动作', false);
  d = await decode(p, await dl(p, btn(p, '导出精灵表 PNG'), 'char-noatk'));
  check(R, 'character: 不含攻击 → 8 行 128×256', d.w === 128 && d.h === 256, `${d.w}×${d.h}`);
  const js = JSON.parse(fs.readFileSync(await dl(p, btn(p, '导出行顺序说明 JSON'), 'char-json'), 'utf8'));
  console.log('   json:', JSON.stringify(js).slice(0, 200));
  await setSelect(p, '帧尺寸', '16');
  d = await decode(p, await dl(p, btn(p, '导出精灵表 PNG'), 'char16'));
  check(R, 'character: 16px → 64×128', d.w === 64 && d.h === 128, `${d.w}×${d.h}`);
  await setSelect(p, '帧尺寸', '32');
  await setSelect(p, '预览动作', 'walk'); await setSelect(p, 'GIF 方向', 'left');
  let g = gifInfo(await dl(p, btn(p, '导出当前动作 GIF'), 'char-walk'));
  check(R, 'character: 行走 GIF 4 帧 32×32', g.frames === 4 && g.w === 32, JSON.stringify(g));
  await setSelect(p, '预览动作', 'attack');
  g = gifInfo(await dl(p, btn(p, '导出当前动作 GIF'), 'char-atk'));
  check(R, 'character: 攻击 GIF 3 帧', g.frames === 3, JSON.stringify(g));
  // 种子可复现
  await p.locator('label', { hasText: '种子' }).filter({ has: p.locator('input[type=text]') }).first().locator('input').fill('abc');
  await btn(p, '按种子生成').click(); await p.waitForTimeout(300);
  const h1 = md5(await dl(p, btn(p, '导出精灵表 PNG'), 'seedA1'));
  await btn(p, '随机一个').click(); await p.waitForTimeout(300);
  const h2 = md5(await dl(p, btn(p, '导出精灵表 PNG'), 'seedRand'));
  await p.locator('label', { hasText: '种子' }).filter({ has: p.locator('input[type=text]') }).first().locator('input').fill('abc');
  await btn(p, '按种子生成').click(); await p.waitForTimeout(300);
  const h3 = md5(await dl(p, btn(p, '导出精灵表 PNG'), 'seedA2'));
  check(R, 'character: 同种子结果一致、随机会变', h1 === h3 && h1 !== h2, `${h1.slice(0, 6)} ${h2.slice(0, 6)} ${h3.slice(0, 6)}`);
  await btn(p, '随机 12 个').click(); await p.waitForTimeout(800);
  const cands = await p.evaluate(() => [...document.querySelectorAll('.tool-main *')].filter((e) => getComputedStyle(e).cursor === 'pointer' && e.querySelector('canvas')).length);
  check(R, 'character: 随机 12 个候选', cands >= 12, `clickable=${cands}`);
  check(R, 'character: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
});
// ---------- effects
if (!only || only === 'effects') await run('effects', async () => {
  const { b, p, errs } = await open('effects');
  await setSelect(p, '导出倍数', '1');
  const types = ['explosion', 'fire', 'smoke', 'magic', 'beam', 'lightning', 'sparkle', 'slash', 'heal', 'ice'];
  const bad = [];
  for (const t of types) {
    await setSelect(p, '类型', t); await p.waitForTimeout(250);
    const d = await decode(p, await dl(p, btn(p, '精灵表 PNG'), 'fx-' + t));
    const okSize = d.w === 640 && d.h === 64, okContent = d.opaque + d.semi > 30, okAlpha = d.transparent > 0;
    if (!(okSize && okContent && okAlpha)) bad.push(`${t}:${d.w}×${d.h},op=${d.opaque},tr=${d.transparent}`);
  }
  check(R, 'effects: 10 种特效 精灵表 640×64 有内容、背景透明', bad.length === 0, bad.join(' ') || 'all ok');
  const g = gifInfo(await dl(p, btn(p, 'GIF'), 'fx-gif'));
  check(R, 'effects: GIF 10 帧', g.frames === 10, JSON.stringify(g));
  await setSelect(p, '尺寸', '32'); await setRange(p, '帧数', 6); await p.waitForTimeout(300);
  const d = await decode(p, await dl(p, btn(p, '精灵表 PNG'), 'fx-32x6'));
  check(R, 'effects: 32px×6 帧 → 192×32', d.w === 192 && d.h === 32, `${d.w}×${d.h}`);
  check(R, 'effects: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
});
// ---------- tileset
if (!only || only === 'tileset') await run('tileset', async () => {
  const { b, p, errs } = await open('tileset');
  await setSelect(p, '放大倍数', '1');
  let d = await decode(p, await dl(p, btn(p, '瓦片集 PNG'), 'ts16'));
  check(R, 'tileset: 16 格瓦片集 = 16 个 16px 瓦片', d.w * d.h === 16 * 256, `${d.w}×${d.h}`);
  const tsxPath = await dl(p, btn(p, 'Tiled .tsx'), 'ts16');
  const tsx = fs.readFileSync(tsxPath, 'utf8');
  const attr = (n) => (tsx.match(new RegExp(`[\\s<]${n}="([^"]+)"`)) || [])[1];
  check(R, 'tileset: .tsx 与 PNG 尺寸一致', Number(attr('tilecount')) === 16 && Number(attr('width')) === d.w && Number(attr('height')) === d.h, `tilecount=${attr('tilecount')} columns=${attr('columns')} image=${attr('source')} ${attr('width')}×${attr('height')}`);
  await setSelect(p, '瓦片集类型', '47'); await p.waitForTimeout(400);
  d = await decode(p, await dl(p, btn(p, '瓦片集 PNG'), 'ts47'));
  check(R, 'tileset: 47 格瓦片集 = 48 个瓦片', d.w * d.h === 48 * 256, `${d.w}×${d.h}`);
  d = await decode(p, await dl(p, btn(p, '单瓦片 PNG'), 'tile-grass'));
  check(R, 'tileset: 单瓦片 16×16', d.w === 16 && d.h === 16, `${d.w}×${d.h}`);
  await setSelect(p, '地形类型', 'water'); await p.waitForTimeout(300);
  d = await decode(p, await dl(p, btn(p, '单瓦片 PNG'), 'tile-water'));
  check(R, 'tileset: 水面动画单瓦片 4 帧横条 64×16', d.w === 64 && d.h === 16, `${d.w}×${d.h}`);
  d = await decode(p, await dl(p, btn(p, '全部地形 PNG'), 'ts-all'));
  check(R, 'tileset: 全部地形 PNG 含 10 种', d.w * d.h >= 10 * 256, `${d.w}×${d.h}`);
  // 地图：清空后在地图画布上拖动涂抹
  await btn(p, '清空').click(); await p.waitForTimeout(200);
  const empty = await decode(p, await dl(p, btn(p, '导出地图 PNG'), 'map-empty'));
  const canv = p.locator('.tool-main canvas').last();
  await canv.scrollIntoViewIfNeeded(); const box = await canv.boundingBox();
  await p.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5); await p.mouse.down();
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 12 }); await p.mouse.up();
  await p.waitForTimeout(300);
  const painted = await decode(p, await dl(p, btn(p, '导出地图 PNG'), 'map-painted'));
  check(R, 'tileset: 地图 20×14 格 = 320×224', painted.w === 320 && painted.h === 224, `${painted.w}×${painted.h} (canvas box ${Math.round(box.width)}×${Math.round(box.height)})`);
  const cmp = await p.evaluate(() => 0); const diff = fs.readFileSync(fs.readdirSync('out').filter((f) => f.startsWith('map-empty')).map((f) => 'out/' + f)[0]).equals(fs.readFileSync(fs.readdirSync('out').filter((f) => f.startsWith('map-painted')).map((f) => 'out/' + f)[0]));
  check(R, 'tileset: 拖动涂抹后地图改变', !diff, `empty center ${empty.center} painted center ${painted.center}`);
  await p.screenshot({ path: 'out/shot-tileset-map.png' });
  check(R, 'tileset: 无 JS 报错', errs.length === 0, errs.join(' / '));
  await b.close();
});
function OUTDIR() { return 'out'; }
fs.writeFileSync(`out/r-gen-${only || 'all'}.json`, JSON.stringify(R, null, 1));
console.log(`\n${R.filter((r) => r.ok).length}/${R.length} passed`);
