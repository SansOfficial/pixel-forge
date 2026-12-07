import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
export const BASE = process.env.BASE || 'http://localhost:5310/';
export const DIR = fileURLToPath(new URL('.', import.meta.url));
export const FX = DIR + 'fx', OUT = DIR + 'out';
fs.mkdirSync(FX, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
export async function open(id, ctxOpts = {}) {
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, ...ctxOpts });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push('console: ' + m.text()));
  if (id !== null) { await p.goto(BASE + '#/' + id); await p.waitForTimeout(600); }
  return { b, ctx, p, errs };
}
export async function dl(p, locator, name) {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), locator.click()]);
  const path = `${OUT}/${name}__${d.suggestedFilename()}`;
  await d.saveAs(path);
  return path;
}
export async function decode(p, path, pts = []) {
  const b64 = fs.readFileSync(path).toString('base64');
  const mime = path.endsWith('.gif') ? 'image/gif' : 'image/png';
  return p.evaluate(async ([b64, mime, pts]) => {
    const img = new Image(); img.src = `data:${mime};base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let op = 0, tr = 0, semi = 0, mag = 0; const set = new Set();
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; if (a === 255) op++; else if (a === 0) tr++; else semi++; if (a > 0) set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]); if (a > 0 && d[i] > 200 && d[i + 2] > 200 && d[i + 1] < 70) mag++; }
    const px = (X, Y) => { const i = (Y * c.width + X) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
    return { w: c.width, h: c.height, opaque: op, transparent: tr, semi, magenta: mag, colors: set.size, corner: px(0, 0), center: px(c.width >> 1, c.height >> 1), pts: pts.map(([X, Y]) => px(X, Y)) };
  }, [b64, mime, pts]);
}
export function gifInfo(path) {
  const o = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'csv=p=0', path]).toString().trim();
  const [w, h, n] = o.split(',').map(Number); return { w, h, frames: n };
}
export function check(results, name, ok, detail = '') { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); }
export const field = (p, label, sel) => p.locator('label', { hasText: label }).filter({ has: p.locator(sel) }).first();
export async function setRange(p, label, v) {
  await field(p, label, 'input[type=range]').locator('input[type=range]').evaluate((i, v) => { i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, v);
}
export async function setSelect(p, label, v) { await field(p, label, 'select').locator('select').selectOption(String(v)); }
export async function setCheck(p, label, v) { const c = field(p, label, 'input[type=checkbox]').locator('input[type=checkbox]'); if ((await c.isChecked()) !== v) await c.click(); }
/** 主区第一组 .previews 里前两张图是否左右并排（同一行、第二张在右边）。 */
export async function sideBySide(p) {
  const r = await p.locator('.tool-main .previews').first().locator('figure').evaluateAll((fs) => fs.slice(0, 2).map((f) => { const b = f.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)]; }));
  return { ok: r.length === 2 && r[0][1] === r[1][1] && r[1][0] > r[0][0], r };
}
export const btn = (p, name) => p.locator('.tool-body button', { hasText: name }).first();
export const mainText = (p) => p.locator('.tool-main').first().innerText().then((t) => t.replace(/\s+/g, ' ').slice(0, 400));
export async function compare(p, pathA, pathB, tol = 40) {
  const [a, bb] = [pathA, pathB].map((x) => fs.readFileSync(x).toString('base64'));
  return p.evaluate(async ([a, b, tol]) => {
    const load = async (s) => { const i = new Image(); i.src = 'data:image/png;base64,' + s; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, c.height); };
    const A = await load(a), B = await load(b);
    if (A.width !== B.width || A.height !== B.height) return { sameSize: false, a: [A.width, A.height], b: [B.width, B.height] };
    let bad = 0; for (let i = 0; i < A.data.length; i += 4) { const d = Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]); if (d > tol || (A.data[i + 3] > 127) !== (B.data[i + 3] > 127)) bad++; }
    return { sameSize: true, bad, total: A.width * A.height };
  }, [a, bb, tol]);
}
