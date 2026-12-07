// Sprite Sheet 与视频转序列帧共用的界面组件：帧条、动画预览、导出面板。
import { autoZoom, button, checkbox, downloadBlob, downloadPng, group, h, slider, toast } from '../../lib/ui';
import { ctx2d, imageDataToCanvas } from '../../lib/pixel';
import { encodeGif } from '../../lib/gif';
import { composeSheet, newFrame, pngBytes, sheetJson, uniformize, type Frame, type Proc } from './frames';
import { makeZip } from './zip';

const CSS = `
.ss-section { display: flex; flex-direction: column; gap: 8px; }
.ss-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.ss-head h3 { margin: 0; font-size: 14px; }
.ss-hint { font-size: 12px; color: var(--ink-2); }
.ss-strip { display: flex; gap: 8px; overflow-x: auto; padding: 4px 2px 8px; min-height: 40px; }
.ss-item { flex: 0 0 auto; width: 84px; display: flex; flex-direction: column; gap: 4px; padding: 4px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; cursor: grab; user-select: none; }
.ss-item.off { opacity: .45; }
.ss-item.over { border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); }
.ss-item.dragging { opacity: .3; }
.ss-thumb { width: 74px; height: 74px; display: grid; place-items: center; overflow: hidden; }
.ss-thumb canvas { image-rendering: pixelated; }
.ss-item-bar { display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: var(--ink-2); }
.ss-item-bar input { margin: 0; accent-color: var(--accent); }
.ss-mini { font: inherit; font-size: 11px; padding: 0 4px; border: 1px solid var(--line); background: transparent; color: var(--ink-2); border-radius: 3px; cursor: pointer; line-height: 16px; }
.ss-mini:hover { color: var(--accent); border-color: var(--accent); }
.ss-player { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.ss-player .checker { max-width: 100%; }
.ss-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 16px; width: 100%; max-width: 560px; align-items: end; }
.ss-info { font-size: 12px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
.ss-section > .checker { align-self: flex-start; }
.ss-overlay { max-width: 100%; height: auto; image-rendering: pixelated; display: block; }
.ss-progress { height: 8px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; overflow: hidden; }
.ss-progress > div { height: 100%; width: 0; background: var(--accent); transition: width .1s; }
`;

export function sharedStyle(): HTMLStyleElement {
  return h('style', {}, CSS);
}

export function section(title: string, ...children: Node[]): { el: HTMLElement; head: HTMLElement; title: HTMLElement } {
  const t = h('h3', {}, title);
  const head = h('div', { class: 'ss-head' }, t);
  return { el: h('div', { class: 'ss-section' }, head, ...children), head, title: t };
}

// ---------- 动画预览 ----------

export interface Player {
  el: HTMLElement;
  setFrames(imgs: ImageData[]): void;
  fps(): number;
  pingpong(): boolean;
  destroy(): void;
}

export function createPlayer(initFps = 8): Player {
  let frames: ImageData[] = [];
  let W = 0, H = 0, idx = 0, dir = 1, fps = initFps, zoom = 4, pp = false, playing = true, timer = 0;
  const canvas = h('canvas', { class: 'pix' });
  const ctx = ctx2d(canvas);
  const info = h('span', { class: 'ss-info' });
  const playBtn = button('暂停', () => { playing = !playing; playBtn.textContent = playing ? '暂停' : '播放'; schedule(); }, 'ghost');
  const prev = button('◀', () => { playing = false; playBtn.textContent = '播放'; idx = (idx - 1 + frames.length) % Math.max(1, frames.length); draw(); schedule(); }, 'ghost');
  const next = button('▶', () => { playing = false; playBtn.textContent = '播放'; idx = (idx + 1) % Math.max(1, frames.length); draw(); schedule(); }, 'ghost');
  const zoomField = slider('缩放倍数', { min: 1, max: 16, value: zoom, onInput: (v) => { zoom = v; draw(); } });
  const zoomInput = zoomField.querySelector('input')!;
  const zoomVal = zoomField.querySelector('.field-val')!;

  const el = h('div', { class: 'ss-player' },
    h('div', { class: 'checker' }, canvas),
    h('div', { class: 'row' }, prev, playBtn, next, info),
    h('div', { class: 'ss-controls' },
      slider('FPS', { min: 1, max: 30, value: fps, onInput: (v) => { fps = v; schedule(); } }),
      zoomField,
      checkbox('乒乓循环（往返播放）', pp, (v) => { pp = v; dir = 1; }),
    ),
  );

  function draw(): void {
    if (!frames.length) { canvas.width = 1; canvas.height = 1; canvas.style.width = canvas.style.height = '0'; info.textContent = '没有启用的帧'; return; }
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    const f = frames[idx];
    ctx.clearRect(0, 0, W, H);
    ctx.putImageData(f, Math.floor((W - f.width) / 2), H - f.height);
    canvas.style.width = `${W * zoom}px`;
    canvas.style.height = `${H * zoom}px`;
    info.textContent = `${idx + 1} / ${frames.length} · ${W}×${H}`;
  }
  function step(): void {
    const n = frames.length;
    if (n <= 1) { idx = 0; return; }
    if (!pp) { idx = (idx + 1) % n; return; }
    idx += dir;
    if (idx >= n) { dir = -1; idx = n - 2; } else if (idx < 0) { dir = 1; idx = 1; }
  }
  function schedule(): void {
    clearTimeout(timer);
    if (playing && frames.length > 1) timer = window.setTimeout(() => { step(); draw(); schedule(); }, 1000 / fps);
  }

  return {
    el,
    setFrames(imgs) {
      frames = imgs;
      const nw = imgs.length ? Math.max(...imgs.map((f) => f.width)) : 0;
      const nh = imgs.length ? Math.max(...imgs.map((f) => f.height)) : 0;
      if (nw !== W || nh !== H) {
        W = nw; H = nh;
        if (W && H) { zoom = Math.min(16, autoZoom(W, H, 256)); zoomInput.value = String(zoom); zoomVal.textContent = String(zoom); }
      }
      if (idx >= frames.length) idx = 0;
      draw();
      schedule();
    },
    fps: () => fps,
    pingpong: () => pp,
    destroy() { clearTimeout(timer); },
  };
}

// ---------- 帧条：拖动重排 / 删除 / 复制 / 启用 ----------

export interface Strip {
  el: HTMLElement;
  set(frames: Frame[]): void;
  frames(): Frame[];
}

export function createStrip(onChange: (frames: Frame[]) => void, emptyText = '还没有帧'): Strip {
  let list: Frame[] = [];
  let dragIdx = -1;
  const box = h('div', { class: 'ss-strip' });

  function commit(): void { render(); onChange(list); }

  function thumb(img: ImageData): HTMLElement {
    const c = imageDataToCanvas(img);
    const k = Math.min(74 / img.width, 74 / img.height);
    const s = k >= 1 ? Math.floor(k) : k;
    c.style.width = `${img.width * s}px`;
    c.style.height = `${img.height * s}px`;
    return h('div', { class: 'ss-thumb checker' }, c);
  }

  function render(): void {
    box.replaceChildren();
    if (!list.length) { box.append(h('span', { class: 'ss-hint' }, emptyText)); return; }
    list.forEach((f, i) => {
      const chk = h('input', { type: 'checkbox', checked: f.enabled, title: '启用这一帧' });
      chk.addEventListener('change', () => { f.enabled = chk.checked; commit(); });
      chk.addEventListener('mousedown', (e) => e.stopPropagation());
      const dup = h('button', { class: 'ss-mini', title: '复制一帧', onclick: () => { list.splice(i + 1, 0, newFrame(f.img, f.src)); list[i + 1].enabled = f.enabled; commit(); } }, '复制');
      const del = h('button', { class: 'ss-mini', title: '删除', onclick: () => { list.splice(i, 1); commit(); } }, '✕');
      const item = h('div', { class: `ss-item${f.enabled ? '' : ' off'}`, draggable: 'true', title: `第 ${i + 1} 帧 · ${f.img.width}×${f.img.height} · 拖动可重排` },
        thumb(f.img),
        h('div', { class: 'ss-item-bar' }, chk, h('span', {}, `#${i + 1}`)),
        h('div', { class: 'ss-item-bar' }, dup, del),
      );
      item.addEventListener('dragstart', (e) => { dragIdx = i; item.classList.add('dragging'); e.dataTransfer?.setData('text/plain', String(i)); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; });
      item.addEventListener('dragend', () => { dragIdx = -1; item.classList.remove('dragging'); });
      item.addEventListener('dragover', (e) => { if (dragIdx < 0) return; e.preventDefault(); item.classList.add('over'); });
      item.addEventListener('dragleave', () => item.classList.remove('over'));
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        item.classList.remove('over');
        if (dragIdx < 0 || dragIdx === i) return;
        const [m] = list.splice(dragIdx, 1);
        list.splice(i, 0, m);
        dragIdx = -1;
        commit();
      });
      box.append(item);
    });
  }

  render();
  return {
    el: box,
    set(frames) { list = frames; render(); onChange(list); },
    frames: () => list,
  };
}

export function stripTools(strip: Strip): HTMLElement {
  const mini = (label: string, fn: () => void) => h('button', { class: 'ss-mini', onclick: fn }, label);
  return h('div', { class: 'row' },
    mini('全部启用', () => { strip.frames().forEach((f) => (f.enabled = true)); strip.set(strip.frames()); }),
    mini('全部停用', () => { strip.frames().forEach((f) => (f.enabled = false)); strip.set(strip.frames()); }),
    mini('反转顺序', () => strip.set(strip.frames().reverse())),
    mini('清空', () => strip.set([])),
  );
}

// ---------- 导出面板 ----------

export interface ExportSource {
  items(): Proc[];
  fps(): number;
  pingpong(): boolean;
  name(): string;
}

export function exportPanel(src: ExportSource, defaultCols = 8): HTMLElement {
  let cols = defaultCols, pad = 0, gifScale = 2;
  let busy = false;

  const need = (): Proc[] | null => {
    const it = src.items();
    if (!it.length) { toast('没有可导出的帧（请先载入并启用帧）', 'error'); return null; }
    return it;
  };
  const run = async (fn: () => Promise<void> | void) => {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (e) { console.error(e); toast(`导出失败：${(e as Error).message}`, 'error'); } finally { busy = false; }
  };

  return group('导出',
    slider('精灵表列数', { min: 1, max: 32, value: cols, onInput: (v) => (cols = v) }),
    slider('帧间距 padding（px）', { min: 0, max: 16, value: pad, onInput: (v) => (pad = v) }),
    slider('GIF 放大倍数', { min: 1, max: 8, value: gifScale, onInput: (v) => (gifScale = v) }),
    h('div', { class: 'row' },
      button('精灵表 PNG', () => run(() => {
        const it = need(); if (!it) return;
        const { sheet } = composeSheet(it, cols, pad);
        downloadPng(sheet, `${src.name()}_sheet.png`);
        toast(`已导出 ${sheet.width}×${sheet.height} 精灵表`);
      })),
      button('GIF', () => run(() => {
        const it = need(); if (!it) return;
        let imgs = uniformize(it.map((i) => i.img), true);
        if (src.pingpong() && imgs.length > 2) imgs = [...imgs, ...imgs.slice(1, -1).reverse()];
        downloadBlob(encodeGif(imgs, Math.round(1000 / src.fps()), gifScale), `${src.name()}.gif`);
        toast(`已导出 GIF（${imgs.length} 帧）`);
      })),
    ),
    h('div', { class: 'row' },
      button('单帧 ZIP', () => run(async () => {
        const it = need(); if (!it) return;
        const entries = await Promise.all(it.map(async (p, i) => ({ name: `${src.name()}_${String(i).padStart(3, '0')}.png`, data: await pngBytes(p.img) })));
        downloadBlob(makeZip(entries), `${src.name()}_frames.zip`);
        toast(`已打包 ${entries.length} 帧`);
      }), 'ghost'),
      button('JSON 坐标', () => run(() => {
        const it = need(); if (!it) return;
        const { sheet, rects } = composeSheet(it, cols, pad);
        const json = sheetJson(it, rects, sheet, `${src.name()}_sheet.png`, src.name(), Math.round(1000 / src.fps()));
        downloadBlob(new Blob([json], { type: 'application/json' }), `${src.name()}_sheet.json`);
        toast('已导出 JSON（与当前列数、间距对应的精灵表配套）');
      }), 'ghost'),
    ),
    h('div', { class: 'ss-hint' }, 'JSON 为 Aseprite / TexturePacker 通用的 frames(hash) 格式，坐标对应同参数导出的精灵表 PNG。'),
  );
}
