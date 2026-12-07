import type { Tool } from './types';
import { h, toolLayout, group, slider, select, checkbox, colorInput, dropZone, empty, toast } from '../lib/ui';
import { applyPalette, extractPalette, addOutline, hexToRgb, type RGB } from '../lib/pixel';
import { PALETTES, PALETTE_NAMES } from '../lib/palettes';
import { detectGrid, gridForSize, sampleGrid, despeckle, countColors, type Grid, type SampleMethod } from './pixelate/core';
import { loadImageFile, fitScale, pairWidth, canvasView, scheduler, exportControls, baseName } from './pixelate/common';

const css = `
.pixelate-info { font-size: 12px; color: var(--ink-2); background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; padding: 6px 8px; }
.pixelate-info b { color: var(--accent); font-weight: 600; }
.pixelate-hide { display: none !important; }
.pixelate-stats { font-size: 12px; color: var(--ink-2); }
`;

type Mode = 'auto' | 'width' | 'cell';

const tool: Tool = {
  id: 'pixelate',
  title: '完美像素',
  desc: '任意图片转像素风：自动识别 AI 伪像素网格、限色、抖动、描边',
  icon: '▣',
  category: '处理',
  mount(root) {
    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);

    const st = {
      file: null as File | null,
      src: null as ImageData | null,
      mode: 'auto' as Mode,
      width: 64,
      cell: 8,
      method: 'mode' as SampleMethod,
      colorMode: 'none', // none | auto | 调色板名
      nColors: 16,
      dither: false,
      despeckle: false,
      outline: false,
      outlineColor: '#1a1420',
      outlineDiag: false,
      alphaCut: 128,
    };
    let detected: { grid: Grid; confidence: number } | null = null;
    let sampleKey = '';
    let sampled: ImageData | null = null;
    let result: ImageData | null = null;

    // ---- 参数面板 ----
    const info = h('div', { class: 'pixelate-info' }, '上传图片后自动检测像素格');
    const widthField = slider('目标宽度（格数）', { min: 8, max: 256, value: st.width, onInput: (v) => { st.width = v; update(); } });
    const cellField = slider('格子大小（原图像素）', { min: 2, max: 64, value: st.cell, onInput: (v) => { st.cell = v; update(); } });
    const modeSel = select('尺寸方式', [['auto', '自动检测像素格（AI 伪像素图）'], ['width', '指定目标宽度'], ['cell', '手动格子大小']], st.mode, (v) => { st.mode = v as Mode; syncVis(); update(); });
    const nField = slider('颜色数', { min: 2, max: 64, value: st.nColors, onInput: (v) => { st.nColors = v; update(); } });
    const ditherField = checkbox('抖动（有序 Bayer）', st.dither, (v) => { st.dither = v; update(); });
    const colorSel = select('限色', [['none', '不限色'], ['auto', '自动提取 N 色'], ...PALETTE_NAMES.map((n) => [n, `调色板：${n}`] as [string, string])], st.colorMode, (v) => { st.colorMode = v; syncVis(); update(); });
    const outlineColorField = colorInput('描边颜色', st.outlineColor, (v) => { st.outlineColor = v; update(); });
    const outlineDiagField = checkbox('包含对角（更粗）', st.outlineDiag, (v) => { st.outlineDiag = v; update(); });

    function syncVis() {
      widthField.classList.toggle('pixelate-hide', st.mode !== 'width');
      cellField.classList.toggle('pixelate-hide', st.mode !== 'cell');
      info.classList.toggle('pixelate-hide', st.mode !== 'auto');
      nField.classList.toggle('pixelate-hide', st.colorMode !== 'auto');
      ditherField.classList.toggle('pixelate-hide', st.colorMode === 'none');
      outlineColorField.classList.toggle('pixelate-hide', !st.outline);
      outlineDiagField.classList.toggle('pixelate-hide', !st.outline);
    }

    side.append(
      group('图片', dropZone('点击或拖入图片（支持 AI 生成的伪像素图）', 'image/*', (f) => void onFile(f[0]))),
      group('尺寸', modeSel, info, widthField, cellField,
        select('采样方式', [['mode', '众数（推荐，抗噪）'], ['mean', '均值（平滑）'], ['center', '中心点（最快）']], st.method, (v) => { st.method = v as SampleMethod; update(); })),
      group('颜色', colorSel, nField, ditherField,
        checkbox('去除孤立杂点', st.despeckle, (v) => { st.despeckle = v; update(); }),
        slider('透明阈值（alpha 低于此值变透明）', { min: 1, max: 255, value: st.alphaCut, onInput: (v) => { st.alphaCut = v; update(); } })),
      group('描边', checkbox('外描边 1px（需透明背景）', st.outline, (v) => { st.outline = v; syncVis(); update(); }), outlineColorField, outlineDiagField),
      group('导出', exportControls(() => result, () => `${baseName(st.file, 'pixel')}-pixel.png`)),
    );
    syncVis();

    main.append(empty('上传一张图片开始。AI 生成的「伪像素图」会自动识别像素格并还原成真正的 1 格 1 像素。'));

    async function onFile(f: File) {
      const img = await loadImageFile(f, 2048);
      if (!img) return;
      st.file = f;
      st.src = img;
      sampleKey = '';
      detected = detectGrid(img);
      if (detected) {
        const g = detected.grid;
        info.innerHTML = `检测到像素格 <b>${g.px.toFixed(2)}×${g.py.toFixed(2)}</b> px，输出 <b>${g.cols}×${g.rows}</b> 像素`;
        st.cell = Math.max(2, Math.min(64, Math.round(g.px)));
      } else {
        info.textContent = '未检测到明显的像素网格（可能不是伪像素图），已按目标宽度处理，可改用「指定目标宽度」调整';
        st.cell = Math.max(2, Math.min(64, Math.round(img.width / 64)));
      }
      (cellField.querySelector('input') as HTMLInputElement).value = String(st.cell);
      (cellField.querySelector('.field-val') as HTMLElement).textContent = String(st.cell);
      run();
    }

    function currentGrid(src: ImageData): Grid {
      if (st.mode === 'auto' && detected) return detected.grid;
      if (st.mode === 'cell') return gridForSize(src, st.cell);
      const w = st.mode === 'auto' ? Math.min(64, src.width) : Math.min(st.width, src.width);
      const p = src.width / w;
      return { px: p, py: p, ox: 0, oy: 0, cols: w, rows: Math.max(1, Math.round(src.height / p)) };
    }

    function run() {
      const src = st.src;
      if (!src) return;
      try {
        const g = currentGrid(src);
        const key = [g.px, g.py, g.ox, g.oy, g.cols, g.rows, st.method, st.alphaCut].join('|');
        if (key !== sampleKey || !sampled) { sampled = sampleGrid(src, g, st.method, st.alphaCut); sampleKey = key; }
        let out = sampled;
        if (st.colorMode === 'auto') out = applyPalette(out, extractPalette(out, st.nColors), st.dither);
        else if (st.colorMode !== 'none') out = applyPalette(out, PALETTES[st.colorMode] as RGB[], st.dither);
        if (st.despeckle) out = despeckle(out);
        if (st.outline) out = addOutline(out, hexToRgb(st.outlineColor), st.outlineDiag);
        result = out;
        render(src, out);
      } catch (e) {
        console.error(e);
        toast('处理失败：' + (e as Error).message, 'error');
      }
    }

    function render(src: ImageData, out: ImageData) {
      // 原图和结果按相同显示尺寸并排，方便对比
      const s = fitScale(src.width, src.height, pairWidth(main, 460), 460);
      const dw = Math.round(src.width * s), dh = Math.round(src.height * s);
      const a = canvasView(src, dw, dh, `原图 ${src.width}×${src.height}`, s < 1);
      const rs = Math.min(dw / out.width, dh / out.height);
      const b = canvasView(out, Math.round(out.width * rs), Math.round(out.height * rs), `结果 ${out.width}×${out.height}`);
      const stats = h('div', { class: 'pixelate-stats' }, `结果 ${out.width}×${out.height} 像素 · ${countColors(out)} 色`);
      const one = canvasView(out, out.width, out.height, '1x 原尺寸');
      main.replaceChildren(h('div', { class: 'previews' }, a.fig, b.fig), stats, h('div', { class: 'previews' }, one.fig));
    }

    const sched = scheduler(run, () => !!st.src && st.src.width * st.src.height > 600_000, 150);
    function update() { if (st.src) sched.request(); }

    return () => sched.cancel();
  },
};
export default tool;
