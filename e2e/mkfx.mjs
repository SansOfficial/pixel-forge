import fs from 'node:fs';
import { open, FX } from './h.mjs';
const { b, p } = await open(null);
await p.goto('about:blank');
const files = await p.evaluate(() => {
  const out = {};
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); return [c, x]; };
  // 24x24 sprite on magenta, 6 colors
  const [s, sx] = mk(24, 24);
  sx.fillStyle = '#ff00ff'; sx.fillRect(0, 0, 24, 24);
  const R = (col, x, y, w, h) => { sx.fillStyle = col; sx.fillRect(x, y, w, h); };
  R('#1a1420', 7, 2, 10, 20); R('#f6d3b3', 8, 3, 8, 7); R('#1a1420', 10, 5, 1, 2); R('#1a1420', 13, 5, 1, 2);
  R('#c0392b', 8, 11, 8, 6); R('#2e5a9e', 8, 17, 3, 4); R('#2e5a9e', 13, 17, 3, 4); R('#f1c40f', 11, 12, 2, 2);
  out['pseudo-truth.png'] = s.toDataURL();
  const noisy = (srcC, W, H, off, noise) => {
    const [c, x] = mk(W, H); x.fillStyle = '#ff00ff'; x.fillRect(0, 0, W, H);
    x.imageSmoothingEnabled = false; x.filter = 'blur(1.2px)'; x.drawImage(srcC, off, off, W - 2 * off, H - 2 * off); x.filter = 'none';
    const d = x.getImageData(0, 0, W, H); let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < d.data.length; i += 4) for (let k = 0; k < 3; k++) d.data[i + k] = Math.max(0, Math.min(255, d.data[i + k] + (rnd() - 0.5) * 2 * noise));
    x.putImageData(d, 0, 0); return c.toDataURL();
  };
  out['pseudo-24x10.png'] = noisy(s, 240, 240, 0, 14);   // 10px cells, blurred edges, noise
  // 32x32 sprite → 1000px (31.25px cells)
  const [t, tx] = mk(32, 32); tx.fillStyle = '#ff00ff'; tx.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 32; y++) for (let x2 = 0; x2 < 32; x2++) { if ((x2 - 16) ** 2 + (y - 16) ** 2 < 140) { tx.fillStyle = (x2 * 7 + y * 3) % 5 < 2 ? '#2e5a9e' : '#f1c40f'; tx.fillRect(x2, y, 1, 1); } }
  out['pseudo32-truth.png'] = t.toDataURL();
  out['pseudo-32x31.25.png'] = noisy(t, 1000, 1000, 0, 10);
  // 4-frame sheet 64x16, transparent bg, bouncing ball
  const [sh, shx] = mk(64, 16); const ys = [4, 7, 10, 7];
  ys.forEach((y, i) => { shx.fillStyle = '#1a1420'; shx.fillRect(i * 16 + 5, y - 1, 6, 6); shx.fillStyle = '#e43b44'; shx.fillRect(i * 16 + 6, y, 4, 4); });
  out['sheet-4x1.png'] = sh.toDataURL();
  ys.forEach((y, i) => { const [f, fx] = mk(16, 16); fx.drawImage(sh, i * 16, 0, 16, 16, 0, 0, 16, 16); out[`frame${i + 1}.png`] = f.toDataURL(); });
  // white-bg subject 200x150 with an enclosed white "eye"
  const [w, wx] = mk(200, 150); wx.fillStyle = '#ffffff'; wx.fillRect(0, 0, 200, 150);
  wx.fillStyle = '#1a1420'; wx.fillRect(60, 30, 80, 90); wx.fillStyle = '#c0392b'; wx.fillRect(64, 34, 72, 82); wx.fillStyle = '#ffffff'; wx.fillRect(90, 60, 20, 20);
  out['subject-white.png'] = w.toDataURL();
  // 白底中间一根贯穿上下的竖条：背景被切成互不相连的左右两块
  const [sp, spx] = mk(80, 60); spx.fillStyle = '#ffffff'; spx.fillRect(0, 0, 80, 60); spx.fillStyle = '#2e5a9e'; spx.fillRect(36, 0, 8, 60);
  out['split-white.png'] = sp.toDataURL();
  // 铺满画面的草地纹理，没有纯色底
  const [gt, gtx] = mk(64, 64); let gs = 11;
  const gr = () => { gs = (gs * 1103515245 + 12345) & 0x7fffffff; return gs / 0x7fffffff; };
  for (let y = 0; y < 64; y++) for (let x2 = 0; x2 < 64; x2++) { gtx.fillStyle = `rgb(${40 + Math.floor(gr() * 20)},${120 + Math.floor(gr() * 60)},${50 + Math.floor(gr() * 20)})`; gtx.fillRect(x2, y, 1, 1); }
  out['grass-tile.png'] = gt.toDataURL();
  // 6 color blocks 60x40
  const [cb, cbx] = mk(60, 40); ['#1a1c2c', '#b13e53', '#ffcd75', '#38b764', '#3b5dc9', '#f4f4f4'].forEach((col, i) => { cbx.fillStyle = col; cbx.fillRect((i % 3) * 20, Math.floor(i / 3) * 20, 20, 20); });
  out['colors6.png'] = cb.toDataURL();
  return out;
});
for (const [n, url] of Object.entries(files)) fs.writeFileSync(`${FX}/${n}`, Buffer.from(url.split(',')[1], 'base64'));
await b.close();
console.log(Object.keys(files).join(' '));
