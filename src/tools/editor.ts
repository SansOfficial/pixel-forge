import type { Tool } from './types';
import { h, toolLayout, group, button, select, checkbox, dropZone, downloadPng, downloadBlob, toast, autoZoom } from '../lib/ui';
import { PALETTES, PALETTE_NAMES } from '../lib/palettes';
import { fileToImageData, scaleNearest, packSheet, rgbToHex, hexToRgb, createCanvas, ctx2d, type RGB } from '../lib/pixel';
import { encodeGif } from '../lib/gif';
import { CSS } from './editor/style';
import { bresenham, floodFill, rectCells, type Buf, type Color } from './editor/draw';

type ToolId = 'pencil' | 'eraser' | 'bucket' | 'picker' | 'line' | 'rect' | 'select';
interface Snap { w: number; h: number; frames: Buf[]; cur: number }
interface Rect { x: number; y: number; w: number; h: number }
interface Float { data: Buf; w: number; h: number; x: number; y: number }

const TOOLS: { id: ToolId; name: string; key: string }[] = [
  { id: 'pencil', name: '铅笔', key: 'B' },
  { id: 'eraser', name: '橡皮', key: 'E' },
  { id: 'bucket', name: '油漆桶', key: 'G' },
  { id: 'picker', name: '吸管', key: 'I' },
  { id: 'line', name: '直线', key: 'L' },
  { id: 'rect', name: '矩形', key: 'U' },
  { id: 'select', name: '选区移动', key: 'M' },
];
const MIN = 8, MAX = 128, HISTORY = 80;
const TRANSPARENT: Color = [0, 0, 0, 0];

/** 本地数字滑块：可从外部 set 值（ui.slider 不支持回写）。 */
function rangeField(label: string, min: number, max: number, value: number, onInput: (v: number) => void) {
  const val = h('span', { class: 'field-val' }, String(value));
  const input = h('input', { type: 'range', min, max, step: 1, value });
  input.addEventListener('input', () => { val.textContent = input.value; onInput(Number(input.value)); });
  const el = h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, val), input);
  return { el, set(v: number) { input.value = String(v); val.textContent = String(v); } };
}

const tool: Tool = {
  id: 'editor',
  title: '像素画板',
  desc: '逐像素绘制与修图，支持多帧和洋葱皮',
  icon: '✎',
  category: '处理',
  mount(root) {
    // ---------- 状态 ----------
    let W = 32, H = 32;
    let frames: Buf[] = [new Uint8ClampedArray(W * H * 4)];
    let cur = 0;
    let color: Color = [255, 0, 77, 255];
    let toolId: ToolId = 'pencil';
    let prevTool: ToolId = 'pencil';
    let mirror = false, showGrid = true, onion = true, rectFill = false;
    let zoom = Math.min(24, autoZoom(W, H, 512));
    let fps = 8, playing = true, pIdx = 0;
    let exportScale = 4;
    let paletteName = 'PICO-8';
    const custom: RGB[] = [];
    let undoStack: Snap[] = [], redoStack: Snap[] = [];
    let sel: Rect | null = null;
    let float: Float | null = null;
    let hover: [number, number] | null = null;
    // 进行中的手势
    let drag: null | { kind: 'paint' | 'shape' | 'select' | 'move'; sx: number; sy: number; ex: number; ey: number; lx: number; ly: number; fx: number; fy: number } = null;

    const snap = (): Snap => ({ w: W, h: H, frames: frames.map((f) => f.slice()), cur });
    const pushUndo = () => {
      undoStack.push(snap());
      if (undoStack.length > HISTORY) undoStack.shift();
      redoStack = [];
    };
    const restore = (s: Snap) => {
      const sizeChanged = s.w !== W || s.h !== H;
      W = s.w; H = s.h; frames = s.frames; cur = Math.min(s.cur, frames.length - 1);
      float = null; sel = null;
      if (sizeChanged) { setZoom(Math.min(24, autoZoom(W, H, 512))); wSlider.set(W); hSlider.set(H); }
      refreshAll();
    };
    const undo = () => {
      if (drag) return;
      commitFloat();
      const s = undoStack.pop();
      if (!s) return toast('没有可撤销的操作');
      redoStack.push(snap());
      restore(s);
    };
    const redo = () => {
      if (drag) return;
      commitFloat();
      const s = redoStack.pop();
      if (!s) return toast('没有可重做的操作');
      undoStack.push(snap());
      restore(s);
    };

    // ---------- 像素操作 ----------
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
    const setPx = (buf: Buf, x: number, y: number, c: Color) => {
      if (!inside(x, y)) return;
      const i = (y * W + x) * 4;
      buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = c[3];
    };
    /** 画一个点；镜像开启时同时画水平对称点。 */
    const paint = (buf: Buf, x: number, y: number, c: Color) => {
      setPx(buf, x, y, c);
      if (mirror) setPx(buf, W - 1 - x, y, c);
    };
    const drawShape = (buf: Buf, x0: number, y0: number, x1: number, y1: number) => {
      const cells = toolId === 'line' ? bresenham(x0, y0, x1, y1) : rectCells(x0, y0, x1, y1, rectFill);
      for (const [x, y] of cells) paint(buf, x, y, color);
    };
    const toImg = (buf: Buf, w = W, hh = H) => { const img = new ImageData(w, hh); img.data.set(buf); return img; };

    const liftSelection = () => {
      if (!sel || float) return;
      pushUndo();
      const f = frames[cur];
      const data = new Uint8ClampedArray(sel.w * sel.h * 4);
      for (let y = 0; y < sel.h; y++) for (let x = 0; x < sel.w; x++) {
        const si = ((sel.y + y) * W + sel.x + x) * 4, di = (y * sel.w + x) * 4;
        data.set(f.subarray(si, si + 4), di);
        f[si] = f[si + 1] = f[si + 2] = f[si + 3] = 0;
      }
      float = { data, w: sel.w, h: sel.h, x: sel.x, y: sel.y };
    };
    const stampFloat = (buf: Buf, fl: Float) => {
      for (let y = 0; y < fl.h; y++) for (let x = 0; x < fl.w; x++) {
        const tx = fl.x + x, ty = fl.y + y;
        if (!inside(tx, ty)) continue;
        const si = (y * fl.w + x) * 4;
        if (fl.data[si + 3] === 0) continue;
        buf.set(fl.data.subarray(si, si + 4), (ty * W + tx) * 4);
      }
    };
    const commitFloat = () => {
      if (!float) return;
      stampFloat(frames[cur], float);
      float = null;
    };
    const deselect = () => { commitFloat(); sel = null; };

    // ---------- DOM ----------
    const style = h('style', {}, CSS);
    const { side, main } = toolLayout(root);
    root.prepend(style);

    const view = h('canvas', { class: 'pix editor-view' });
    const vctx = ctx2d(view);
    const off = createCanvas(W, H);
    const stage = h('div', { class: 'editor-stage' }, h('div', { class: 'checker editor-checker' }, view));
    const status = h('div', { class: 'editor-status' });

    const toolBtns = new Map<ToolId, HTMLButtonElement>();
    const bar = h('div', { class: 'editor-bar' });
    for (const t of TOOLS) {
      const b = h('button', { class: 'editor-tool', title: `${t.name}（${t.key}）`, onclick: () => setTool(t.id) }, t.name, h('kbd', {}, t.key));
      toolBtns.set(t.id, b);
      bar.append(b);
    }
    bar.append(
      h('span', { class: 'editor-sep' }),
      h('button', { class: 'editor-tool', title: '撤销（Ctrl+Z）', onclick: () => undo() }, '↶ 撤销'),
      h('button', { class: 'editor-tool', title: '重做（Ctrl+Shift+Z）', onclick: () => redo() }, '↷ 重做'),
    );
    const mirrorBtn = h('button', { class: 'editor-tool', title: '水平镜像绘制', onclick: () => { mirror = !mirror; syncToggles(); render(); } }, '⇋ 镜像');
    const gridBtn = h('button', { class: 'editor-tool', title: '网格线', onclick: () => { showGrid = !showGrid; syncToggles(); render(); } }, '# 网格');
    bar.append(mirrorBtn, gridBtn);

    const framesStrip = h('div', { class: 'editor-frames' });
    const animCanvas = h('canvas', { class: 'pix' });
    const playBtn = button('暂停', () => { playing = !playing; playBtn.textContent = playing ? '暂停' : '播放'; restartTimer(); }, 'ghost');
    const fpsSlider = rangeField('预览 FPS', 1, 30, fps, (v) => { fps = v; restartTimer(); });

    main.append(
      bar,
      stage,
      status,
      h('div', { class: 'group' },
        h('div', { class: 'group-title' }, '帧'),
        h('div', { class: 'row' },
          button('＋ 新帧', () => addFrame(false), 'ghost'),
          button('复制当前帧', () => addFrame(true), 'ghost'),
          button('删除当前帧', () => delFrame(), 'ghost'),
          button('← 前移', () => moveFrame(-1), 'ghost'),
          button('后移 →', () => moveFrame(1), 'ghost'),
        ),
        h('div', { class: 'editor-anim' },
          framesStrip,
          h('div', { class: 'editor-player' },
            h('div', { class: 'checker' }, animCanvas),
            h('div', { class: 'editor-player-ctl' }, playBtn, fpsSlider.el),
          ),
        ),
      ),
    );

    // 侧栏：画布
    let newW = W, newH = H;
    const wSlider = rangeField('宽', MIN, MAX, W, (v) => { newW = v; });
    const hSlider = rangeField('高', MIN, MAX, H, (v) => { newH = v; });
    let importMode = 'replace';
    side.append(group('画布',
      wSlider.el, hSlider.el,
      h('div', { class: 'row' },
        button('新建空白画布', () => newCanvas(newW, newH)),
        button('改变尺寸', () => resizeCanvas(newW, newH), 'ghost'),
      ),
      select('导入方式', [['replace', '替换为新画布（单帧）'], ['frame', '作为新帧（适配当前尺寸）']], importMode, (v) => { importMode = v; }),
      dropZone('点击或拖入图片导入（超过 128 会缩小）', 'image/*', (files) => { void importImage(files[0]); }),
    ));

    // 侧栏：颜色
    const curBox = h('div', { class: 'editor-cur-box' });
    const curHex = h('span', { class: 'editor-cur-hex' });
    const colorPicker = h('input', { type: 'color', class: 'editor-color' });
    colorPicker.addEventListener('input', () => { const [r, g, b] = hexToRgb(colorPicker.value); setColor([r, g, b, 255]); });
    const swatches = h('div', { class: 'swatches' });
    const customSw = h('div', { class: 'swatches' });
    side.append(group('颜色',
      h('div', { class: 'editor-cur' }, curBox, curHex, colorPicker),
      select('调色板', PALETTE_NAMES, paletteName, (v) => { paletteName = v; renderSwatches(); }),
      swatches,
      h('div', { class: 'field-label' }, '自定义颜色'),
      customSw,
      h('div', { class: 'row' },
        button('＋ 当前色存为自定义', () => {
          const rgb: RGB = [color[0], color[1], color[2]];
          if (!custom.some((c) => rgbToHex(c) === rgbToHex(rgb))) custom.push(rgb);
          renderSwatches();
        }, 'ghost'),
        button('从画布提取', () => {
          const seen = new Set(custom.map(rgbToHex));
          for (const f of frames) for (let i = 0; i < f.length; i += 4) {
            if (f[i + 3] === 0) continue;
            const hex = rgbToHex([f[i], f[i + 1], f[i + 2]]);
            if (!seen.has(hex) && seen.size < 64) { seen.add(hex); custom.push([f[i], f[i + 1], f[i + 2]]); }
          }
          renderSwatches();
        }, 'ghost'),
      ),
      h('div', { class: 'editor-hint' }, '提示：铅笔模式下按住 Alt 点击可临时吸色。'),
    ));

    // 侧栏：视图
    const zoomSlider = rangeField('缩放倍数', 1, 40, zoom, (v) => { zoom = v; render(); });
    const mirrorChk = checkbox('水平镜像绘制', mirror, (v) => { mirror = v; syncToggles(); render(); });
    const gridChk = checkbox('显示网格线', showGrid, (v) => { showGrid = v; syncToggles(); render(); });
    side.append(group('视图与绘制',
      zoomSlider.el,
      gridChk, mirrorChk,
      checkbox('洋葱皮（显示上一帧）', onion, (v) => { onion = v; render(); }),
      checkbox('矩形工具填充', rectFill, (v) => { rectFill = v; }),
    ));

    // 侧栏：导出
    side.append(group('导出',
      select('放大倍数', ['1', '2', '4', '8', '16'].map((s) => [s, `${s}x`] as [string, string]), String(exportScale), (v) => { exportScale = Number(v); }),
      h('div', { class: 'row' },
        button('当前帧 PNG', () => { commitFloat(); downloadPng(toImg(frames[cur]), `pixel-frame-${cur + 1}.png`, exportScale); }),
        button('精灵表 PNG', () => {
          commitFloat();
          downloadPng(packSheet(frames.map((f) => toImg(f)), frames.length), `pixel-sheet-${frames.length}f.png`, exportScale);
        }, 'ghost'),
        button('GIF 动画', () => {
          commitFloat();
          downloadBlob(encodeGif(frames.map((f) => toImg(f)), Math.round(1000 / fps), exportScale), 'pixel-anim.gif');
        }, 'ghost'),
      ),
      h('div', { class: 'editor-hint' }, 'GIF 帧时长取预览 FPS；精灵表为横向一行。'),
    ));

    // ---------- 渲染 ----------
    function render() {
      const cw = W * zoom, ch = H * zoom;
      if (view.width !== cw || view.height !== ch) { view.width = cw; view.height = ch; }
      if (off.width !== W || off.height !== H) { off.width = W; off.height = H; }
      const octx = ctx2d(off);
      vctx.imageSmoothingEnabled = false;
      vctx.clearRect(0, 0, cw, ch);
      if (onion && cur > 0) {
        octx.putImageData(toImg(frames[cur - 1]), 0, 0);
        vctx.globalAlpha = 0.3;
        vctx.drawImage(off, 0, 0, cw, ch);
        vctx.globalAlpha = 1;
      }
      let buf = frames[cur];
      if ((drag?.kind === 'shape') || float) {
        buf = buf.slice();
        if (drag?.kind === 'shape') drawShape(buf, drag.sx, drag.sy, drag.ex, drag.ey);
        if (float) stampFloat(buf, float);
      }
      octx.putImageData(toImg(buf), 0, 0);
      vctx.drawImage(off, 0, 0, cw, ch);

      if (showGrid && zoom >= 4) {
        vctx.strokeStyle = 'rgba(0,0,0,0.14)';
        vctx.lineWidth = 1;
        vctx.beginPath();
        for (let x = 1; x < W; x++) { vctx.moveTo(x * zoom + 0.5, 0); vctx.lineTo(x * zoom + 0.5, ch); }
        for (let y = 1; y < H; y++) { vctx.moveTo(0, y * zoom + 0.5); vctx.lineTo(cw, y * zoom + 0.5); }
        vctx.stroke();
      }
      if (mirror) {
        vctx.strokeStyle = 'rgba(41,173,255,0.8)';
        vctx.setLineDash([4, 4]);
        vctx.beginPath(); vctx.moveTo(cw / 2, 0); vctx.lineTo(cw / 2, ch); vctx.stroke();
        vctx.setLineDash([]);
      }
      if (hover && (toolId === 'pencil' || toolId === 'eraser' || toolId === 'bucket' || toolId === 'picker') && !drag) {
        const [hx, hy] = hover;
        vctx.strokeStyle = 'rgba(255,255,255,0.9)';
        vctx.strokeRect(hx * zoom + 0.5, hy * zoom + 0.5, zoom - 1, zoom - 1);
        vctx.strokeStyle = 'rgba(0,0,0,0.6)';
        vctx.strokeRect(hx * zoom - 0.5, hy * zoom - 0.5, zoom + 1, zoom + 1);
      }
      const r = float ? { x: float.x, y: float.y, w: float.w, h: float.h } : sel;
      if (r) {
        vctx.lineWidth = 1;
        vctx.setLineDash([4, 3]);
        vctx.strokeStyle = '#000';
        vctx.strokeRect(r.x * zoom + 0.5, r.y * zoom + 0.5, r.w * zoom - 1, r.h * zoom - 1);
        vctx.lineDashOffset = 4;
        vctx.strokeStyle = '#fff';
        vctx.strokeRect(r.x * zoom + 0.5, r.y * zoom + 0.5, r.w * zoom - 1, r.h * zoom - 1);
        vctx.lineDashOffset = 0;
        vctx.setLineDash([]);
      }
      const toolName = TOOLS.find((t) => t.id === toolId)!.name;
      status.textContent = `${W}×${H} · 帧 ${cur + 1}/${frames.length} · ${toolName}${mirror ? ' · 镜像' : ''}${hover ? ` · (${hover[0]}, ${hover[1]})` : ''}${sel ? ` · 选区 ${(float ?? sel).w}×${(float ?? sel).h}（拖动移动，Del 清除，Esc 取消）` : ''} · 撤销 ${undoStack.length}`;
    }

    function thumb(buf: Buf, max: number): HTMLCanvasElement {
      const k = Math.max(1, Math.floor(max / Math.max(W, H)));
      const c = createCanvas(W * k, H * k);
      const x = ctx2d(c);
      x.putImageData(k === 1 ? toImg(buf) : scaleNearest(toImg(buf), W * k, H * k), 0, 0);
      c.className = 'pix';
      return c;
    }
    function renderFrames() {
      framesStrip.replaceChildren(...frames.map((f, i) => {
        const el = h('div', { class: `editor-frame checker${i === cur ? ' on' : ''}`, title: `第 ${i + 1} 帧`, onclick: () => selectFrame(i) }, thumb(f, 56), h('span', {}, String(i + 1)));
        return el;
      }));
    }
    function updateCurThumb() {
      const el = framesStrip.children[cur];
      if (!el) return renderFrames();
      el.firstChild?.replaceWith(thumb(frames[cur], 56));
    }
    function drawAnim() {
      const n = frames.length;
      if (pIdx >= n) pIdx = 0;
      const k = Math.max(1, Math.floor(128 / Math.max(W, H)));
      if (animCanvas.width !== W * k || animCanvas.height !== H * k) { animCanvas.width = W * k; animCanvas.height = H * k; }
      const a = ctx2d(animCanvas);
      off.width = W; off.height = H;
      ctx2d(off).putImageData(toImg(frames[pIdx]), 0, 0);
      a.clearRect(0, 0, animCanvas.width, animCanvas.height);
      a.drawImage(off, 0, 0, animCanvas.width, animCanvas.height);
    }
    let timer = 0;
    function restartTimer() {
      clearInterval(timer);
      timer = 0;
      if (playing) timer = window.setInterval(() => { pIdx = (pIdx + 1) % frames.length; drawAnim(); }, 1000 / fps);
      else { pIdx = cur; drawAnim(); }
    }
    function renderSwatches() {
      const hex = rgbToHex([color[0], color[1], color[2]]);
      const mk = (c: RGB) => {
        const x = rgbToHex(c);
        return h('div', { class: `swatch${x === hex ? ' on' : ''}`, title: x, style: `background:${x}`, onclick: () => setColor([c[0], c[1], c[2], 255]) });
      };
      swatches.replaceChildren(...PALETTES[paletteName].map(mk));
      customSw.replaceChildren(...(custom.length ? custom.map(mk) : [h('span', { class: 'editor-hint' }, '暂无')]));
      curBox.style.background = hex;
      curHex.textContent = hex.toUpperCase();
      colorPicker.value = hex;
    }
    function syncToggles() {
      for (const [id, b] of toolBtns) b.classList.toggle('on', id === toolId);
      mirrorBtn.classList.toggle('on', mirror);
      gridBtn.classList.toggle('on', showGrid);
      (mirrorChk.querySelector('input') as HTMLInputElement).checked = mirror;
      (gridChk.querySelector('input') as HTMLInputElement).checked = showGrid;
      view.style.cursor = toolId === 'select' ? 'cell' : toolId === 'picker' ? 'copy' : 'crosshair';
    }
    function refreshAll() { syncToggles(); renderSwatches(); renderFrames(); render(); restartTimer(); }

    // ---------- 动作 ----------
    function setTool(t: ToolId) {
      if (t !== 'select') deselect();
      if (t !== toolId && toolId !== 'picker') prevTool = toolId;
      toolId = t;
      syncToggles(); render();
    }
    function setColor(c: Color) { color = c; renderSwatches(); }
    function setZoom(z: number) { zoom = Math.max(1, Math.min(40, z)); zoomSlider.set(zoom); render(); }
    function selectFrame(i: number) {
      deselect();
      cur = i;
      if (!playing) pIdx = cur;
      renderFrames(); render(); if (!playing) drawAnim();
    }
    function addFrame(dup: boolean) {
      deselect(); pushUndo();
      frames.splice(cur + 1, 0, dup ? frames[cur].slice() : new Uint8ClampedArray(W * H * 4));
      cur++;
      renderFrames(); render();
    }
    function delFrame() {
      if (frames.length <= 1) return toast('至少保留一帧');
      deselect(); pushUndo();
      frames.splice(cur, 1);
      cur = Math.min(cur, frames.length - 1);
      renderFrames(); render();
    }
    function moveFrame(d: number) {
      const j = cur + d;
      if (j < 0 || j >= frames.length) return;
      deselect(); pushUndo();
      [frames[cur], frames[j]] = [frames[j], frames[cur]];
      cur = j;
      renderFrames(); render();
    }
    function newCanvas(w: number, hh: number) {
      deselect(); pushUndo();
      W = w; H = hh; frames = [new Uint8ClampedArray(W * H * 4)]; cur = 0;
      setZoom(Math.min(24, autoZoom(W, H, 512)));
      refreshAll();
      toast(`已新建 ${W}×${H} 画布（Ctrl+Z 可撤销）`);
    }
    function resizeCanvas(w: number, hh: number) {
      if (w === W && hh === H) return;
      deselect(); pushUndo();
      frames = frames.map((f) => {
        const n = new Uint8ClampedArray(w * hh * 4);
        for (let y = 0; y < Math.min(H, hh); y++) n.set(f.subarray(y * W * 4, (y * W + Math.min(W, w)) * 4), y * w * 4);
        return n;
      });
      W = w; H = hh;
      setZoom(Math.min(24, autoZoom(W, H, 512)));
      refreshAll();
      toast(`画布已改为 ${W}×${H}（保留左上角内容）`);
    }
    async function importImage(file: File) {
      let img: ImageData;
      try { img = await fileToImageData(file); } catch { return toast('图片读取失败', 'error'); }
      deselect();
      if (importMode === 'frame') {
        const k = Math.min(W / img.width, H / img.height, 1);
        const sw = Math.max(1, Math.round(img.width * k)), sh = Math.max(1, Math.round(img.height * k));
        const s = k === 1 ? img : scaleNearest(img, sw, sh);
        const buf = new Uint8ClampedArray(W * H * 4);
        const ox = Math.floor((W - sw) / 2), oy = Math.floor((H - sh) / 2);
        for (let y = 0; y < sh; y++) buf.set(s.data.subarray(y * sw * 4, (y + 1) * sw * 4), ((oy + y) * W + ox) * 4);
        pushUndo();
        frames.splice(cur + 1, 0, buf);
        cur++;
        refreshAll();
        return toast('已作为新帧导入');
      }
      const k = Math.min(1, MAX / Math.max(img.width, img.height));
      const sw = Math.max(1, Math.round(img.width * k)), sh = Math.max(1, Math.round(img.height * k));
      const s = k === 1 ? img : scaleNearest(img, sw, sh);
      const nw = Math.max(MIN, sw), nh = Math.max(MIN, sh);
      const buf = new Uint8ClampedArray(nw * nh * 4);
      for (let y = 0; y < sh; y++) buf.set(s.data.subarray(y * sw * 4, (y + 1) * sw * 4), y * nw * 4);
      // 半透明像素二值化，保持像素画干净
      for (let i = 3; i < buf.length; i += 4) buf[i] = buf[i] >= 128 ? 255 : 0;
      for (let i = 0; i < buf.length; i += 4) if (buf[i + 3] === 0) buf[i] = buf[i + 1] = buf[i + 2] = 0;
      pushUndo();
      W = nw; H = nh; frames = [buf]; cur = 0;
      wSlider.set(W); hSlider.set(H); newW = W; newH = H;
      setZoom(Math.min(24, autoZoom(W, H, 512)));
      refreshAll();
      toast(k < 1 ? `已导入并缩小为 ${sw}×${sh}` : `已导入 ${sw}×${sh}`);
    }
    function pick(x: number, y: number) {
      if (!inside(x, y)) return;
      const f = frames[cur], i = (y * W + x) * 4;
      if (f[i + 3] === 0) return toast('这里是透明像素');
      setColor([f[i], f[i + 1], f[i + 2], 255]);
    }
    function clearSelection() {
      if (!sel) return;
      if (float) { float = null; render(); updateCurThumb(); return; }
      pushUndo();
      for (let y = sel.y; y < sel.y + sel.h; y++) for (let x = sel.x; x < sel.x + sel.w; x++) setPx(frames[cur], x, y, TRANSPARENT);
      render(); updateCurThumb();
    }
    function nudge(dx: number, dy: number) {
      if (!sel) return;
      liftSelection();
      if (!float) return;
      float.x += dx; float.y += dy;
      sel = { x: float.x, y: float.y, w: float.w, h: float.h };
      render();
    }

    // ---------- 指针 ----------
    const pos = (e: PointerEvent): [number, number] => {
      const r = view.getBoundingClientRect();
      return [Math.floor(((e.clientX - r.left) / r.width) * W), Math.floor(((e.clientY - r.top) / r.height) * H)];
    };
    const inSel = (x: number, y: number) => {
      const r = float ?? sel;
      return !!r && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
    };
    view.addEventListener('contextmenu', (e) => e.preventDefault());
    view.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      view.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      hover = inside(x, y) ? [x, y] : null;
      const d = { sx: x, sy: y, ex: x, ey: y, lx: x, ly: y, fx: 0, fy: 0 };
      if ((toolId === 'pencil' && e.altKey) || toolId === 'picker') {
        pick(x, y);
        if (toolId === 'picker') setTool(prevTool);
        return;
      }
      if (toolId === 'pencil' || toolId === 'eraser') {
        pushUndo();
        paint(frames[cur], x, y, toolId === 'eraser' ? TRANSPARENT : color);
        drag = { kind: 'paint', ...d };
      } else if (toolId === 'bucket') {
        if (!inside(x, y)) return;
        pushUndo();
        floodFill(frames[cur], W, H, x, y, color);
        if (mirror) floodFill(frames[cur], W, H, W - 1 - x, y, color);
        updateCurThumb();
      } else if (toolId === 'line' || toolId === 'rect') {
        drag = { kind: 'shape', ...d };
      } else if (toolId === 'select') {
        if (inSel(x, y)) {
          liftSelection();
          drag = { kind: 'move', ...d, fx: float!.x, fy: float!.y };
        } else {
          deselect();
          drag = { kind: 'select', ...d };
          sel = inside(x, y) ? { x, y, w: 1, h: 1 } : null;
        }
      }
      render();
    });
    view.addEventListener('pointermove', (e) => {
      const [x, y] = pos(e);
      hover = inside(x, y) ? [x, y] : null;
      if (drag) {
        if (drag.kind === 'paint') {
          const c = toolId === 'eraser' ? TRANSPARENT : color;
          for (const [px, py] of bresenham(drag.lx, drag.ly, x, y)) paint(frames[cur], px, py, c);
          drag.lx = x; drag.ly = y;
        } else if (drag.kind === 'shape') {
          drag.ex = x; drag.ey = y;
        } else if (drag.kind === 'select') {
          const cx = (v: number, m: number) => Math.max(0, Math.min(m - 1, v));
          const x0 = cx(Math.min(drag.sx, x), W), x1 = cx(Math.max(drag.sx, x), W);
          const y0 = cx(Math.min(drag.sy, y), H), y1 = cx(Math.max(drag.sy, y), H);
          sel = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        } else if (drag.kind === 'move' && float) {
          float.x = drag.fx + x - drag.sx; float.y = drag.fy + y - drag.sy;
          sel = { x: float.x, y: float.y, w: float.w, h: float.h };
        }
      }
      render();
    });
    const endDrag = () => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (d.kind === 'shape') {
        pushUndo();
        drawShape(frames[cur], d.sx, d.sy, d.ex, d.ey);
      }
      updateCurThumb();
      render();
    };
    view.addEventListener('pointerup', endDrag);
    view.addEventListener('pointercancel', endDrag);
    view.addEventListener('pointerleave', () => { if (!drag) { hover = null; render(); } });
    view.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(zoom + (e.deltaY < 0 ? 1 : -1));
    }, { passive: false });

    // ---------- 键盘 ----------
    const keyMap: Record<string, ToolId> = { b: 'pencil', e: 'eraser', g: 'bucket', i: 'picker', l: 'line', u: 'rect', m: 'select' };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
        else if (k === 'y') { e.preventDefault(); redo(); }
        return;
      }
      if (e.altKey) return;
      if (keyMap[k]) { e.preventDefault(); setTool(keyMap[k]); return; }
      if (k === 'delete' || k === 'backspace') { if (sel) { e.preventDefault(); clearSelection(); } return; }
      if (k === 'escape') { deselect(); render(); updateCurThumb(); return; }
      if (k === '=' || k === '+') { setZoom(zoom + 1); return; }
      if (k === '-') { setZoom(zoom - 1); return; }
      if (k === 'x') { mirror = !mirror; syncToggles(); render(); return; }
      if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
        if (!sel) return;
        e.preventDefault();
        nudge(k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0, k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0);
      }
    };
    window.addEventListener('keydown', onKey);

    refreshAll();
    return () => {
      window.removeEventListener('keydown', onKey);
      clearInterval(timer);
    };
  },
};
export default tool;
