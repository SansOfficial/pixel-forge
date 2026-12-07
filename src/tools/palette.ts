import type { Tool } from './types';
import { h, toolLayout, group, slider, select, dropZone, empty, toast, button, downloadBlob, downloadPng } from '../lib/ui';
import { rgbToHex, hexToRgb, type RGB } from '../lib/pixel';
import { PALETTES, PALETTE_NAMES } from '../lib/palettes';
import { extractColors, indexImage, mapColors, shiftHsl, renderIndexed, parseHexList, paletteImage, type MapMethod } from './palette/core';
import { loadImageFile, fitScale, pairWidth, canvasView, scheduler, exportControls, baseName } from './pixelate/common';

const css = `
.palette-hide { display: none !important; }
.palette-hint { font-size: 12px; color: var(--ink-2); }
.palette-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.palette-head h3 { margin: 0; font-size: 14px; }
.palette-map { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
.palette-cell { display: flex; align-items: center; gap: 6px; padding: 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-2); font-family: ui-monospace, monospace; font-size: 11px; }
.palette-sw { width: 28px; height: 28px; border-radius: 3px; border: 1px solid var(--line); flex: none; }
.palette-dst { cursor: pointer; position: relative; }
.palette-dst:hover { outline: 2px solid var(--accent); }
.palette-dst.edited::after { content: ''; position: absolute; right: -3px; top: -3px; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
.palette-cell .arrow { color: var(--ink-2); }
.palette-cell .hex { display: flex; flex-direction: column; line-height: 1.3; }
.palette-target { display: flex; flex-wrap: wrap; gap: 2px; }
.palette-target i { width: 12px; height: 12px; display: inline-block; border-radius: 2px; }
.palette-custom { width: 100%; min-height: 70px; font-family: ui-monospace, monospace; font-size: 12px; }
`;

const tool: Tool = {
  id: 'palette',
  title: '调色板工具',
  desc: '提取图片配色、整体换色、套用经典调色板',
  icon: '◐',
  category: '处理',
  mount(root) {
    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);
    const st = {
      file: null as File | null,
      src: null as ImageData | null,
      n: 8,
      target: 'keep',
      custom: '#1a1c2c #5d275d #b13e53 #ef7d57 #ffcd75 #a7f070 #38b764 #257179',
      method: 'luma' as MapMethod,
      dh: 0, ds: 0, dl: 0,
    };
    let extracted: RGB[] = [];
    let idx: Int16Array | null = null;
    let mapped: RGB[] = [];
    let finalColors: RGB[] = [];
    const overrides = new Map<number, RGB>();
    let result: ImageData | null = null;
    let dstEls: HTMLElement[] = [];
    let labelEls: HTMLElement[] = [];

    const targetSwatches = h('div', { class: 'palette-target' });
    const customBox = h('textarea', { class: 'input palette-custom', placeholder: '输入 HEX，空格/逗号/换行分隔' }, st.custom);
    customBox.addEventListener('input', () => { st.custom = customBox.value; remap(); });
    const methodField = select('映射方式', [['luma', '按明暗顺序对应（换色推荐）'], ['nearest', '最近颜色']], st.method, (v) => { st.method = v as MapMethod; remap(); });
    const colorPicker = h('input', { type: 'color', style: 'position:absolute;opacity:0;pointer-events:none;width:0;height:0' });
    let editing = -1;
    colorPicker.addEventListener('input', () => {
      if (editing < 0) return;
      overrides.set(editing, hexToRgb(colorPicker.value));
      refreshColors();
    });

    const sliders = {
      dh: slider('色相偏移（度）', { min: -180, max: 180, value: 0, onInput: (v) => { st.dh = v; refreshColors(); } }),
      ds: slider('饱和度', { min: -100, max: 100, value: 0, onInput: (v) => { st.ds = v; refreshColors(); } }),
      dl: slider('明度', { min: -100, max: 100, value: 0, onInput: (v) => { st.dl = v; refreshColors(); } }),
    };
    function setSlider(el: HTMLElement, v: number) {
      (el.querySelector('input') as HTMLInputElement).value = String(v);
      (el.querySelector('.field-val') as HTMLElement).textContent = String(v);
    }

    side.append(
      colorPicker,
      group('图片', dropZone('点击或拖入图片', 'image/*', (f) => void onFile(f[0]))),
      group('提取',
        slider('颜色数', { min: 2, max: 32, value: st.n, onInput: (v) => { st.n = v; reextract(); } }),
        h('div', { class: 'palette-hint' }, '图中颜色不超过该数量时保留原色；超过时用中位切分合并相近色。')),
      group('换色',
        select('目标调色板', [['keep', '保持原色'], ...PALETTE_NAMES.map((n) => [n, n] as [string, string]), ['custom', '自定义…']], st.target, (v) => { st.target = v; syncVis(); remap(); }),
        targetSwatches, customBox, methodField,
        h('div', { class: 'palette-hint' }, '点击右侧映射表里的目标色块可手动改色。'),
        button('撤销手动改色', () => { overrides.clear(); refreshColors(); }, 'ghost')),
      group('整体偏移（做换色变体）', sliders.dh, sliders.ds, sliders.dl,
        h('div', { class: 'row' },
          button('随机变体', () => { st.dh = Math.round(Math.random() * 300 + 30) - 180; setSlider(sliders.dh, st.dh); refreshColors(); }, 'ghost'),
          button('归零', () => { st.dh = st.ds = st.dl = 0; for (const s of Object.values(sliders)) setSlider(s, 0); refreshColors(); }, 'ghost'))),
      group('导出图片', exportControls(() => result, () => `${baseName(st.file, 'image')}-recolor.png`)),
      group('导出调色板',
        h('div', { class: 'palette-hint' }, '导出的是当前结果使用的颜色。'),
        h('div', { class: 'row' },
          button('复制 HEX', () => void copyHex(), 'ghost'),
          button('.hex 文件', exportHexFile, 'ghost'),
          button('调色板 PNG', exportPalPng, 'ghost'))),
    );
    syncVis();

    const palArea = h('div', {});
    const prevArea = h('div', {});
    main.append(empty('上传一张图片，提取它的调色板，或者一键换成经典配色、生成同一角色的不同配色版本。'));

    function syncVis() {
      customBox.classList.toggle('palette-hide', st.target !== 'custom');
      methodField.classList.toggle('palette-hide', st.target === 'keep');
      const tp = targetPalette();
      targetSwatches.replaceChildren(...tp.map((c) => h('i', { style: `background:${rgbToHex(c)}`, title: rgbToHex(c) })));
      targetSwatches.classList.toggle('palette-hide', !tp.length);
    }

    function targetPalette(): RGB[] {
      if (st.target === 'keep') return [];
      if (st.target === 'custom') return parseHexList(st.custom);
      return PALETTES[st.target] ?? [];
    }

    async function onFile(f: File) {
      const img = await loadImageFile(f, 2048);
      if (!img) return;
      st.file = f;
      st.src = img;
      main.replaceChildren(palArea, prevArea);
      reextract();
    }

    function reextract() {
      if (!st.src) return;
      extracted = extractColors(st.src, st.n);
      idx = indexImage(st.src, extracted);
      if (!extracted.length) toast('图片是全透明的，没有可提取的颜色', 'error');
      remap();
    }

    function remap() {
      if (!st.src) return;
      overrides.clear();
      if (st.target === 'custom') syncVis();
      const tp = targetPalette();
      mapped = st.target === 'keep' ? extracted.map((c) => [...c] as RGB) : mapColors(extracted, tp, st.method);
      renderMapping();
      refreshColors();
    }

    function renderMapping() {
      dstEls = [];
      labelEls = [];
      const cells = extracted.map((c, i) => {
        const dst = h('div', { class: 'palette-sw palette-dst', title: '点击修改目标颜色' });
        const label = h('span', {});
        dst.addEventListener('click', () => {
          editing = i;
          colorPicker.value = rgbToHex(finalColors[i] ?? c);
          colorPicker.click();
        });
        dstEls.push(dst);
        labelEls.push(label);
        return h('div', { class: 'palette-cell' },
          h('div', { class: 'palette-sw', style: `background:${rgbToHex(c)}`, title: rgbToHex(c) }),
          h('span', { class: 'arrow' }, '→'), dst,
          h('span', { class: 'hex' }, h('span', {}, rgbToHex(c)), label));
      });
      palArea.replaceChildren(
        h('div', { class: 'palette-head' }, h('h3', {}, `调色板 · ${extracted.length} 色`), h('span', { class: 'palette-hint' }, '左：提取的原色　右：结果颜色（可点击改）')),
        h('div', { class: 'palette-map' }, ...cells),
      );
    }

    function refreshColors() {
      if (!st.src || !idx) return;
      finalColors = mapped.map((c, i) => overrides.get(i) ?? shiftHsl(c, st.dh, st.ds, st.dl));
      dstEls.forEach((el, i) => {
        const hex = rgbToHex(finalColors[i]);
        el.style.background = hex;
        el.classList.toggle('edited', overrides.has(i));
        labelEls[i].textContent = hex;
      });
      sched.request();
    }

    function renderPreview() {
      const src = st.src;
      if (!src || !idx) return;
      try {
        result = renderIndexed(src, idx, finalColors);
        const s = fitScale(src.width, src.height, pairWidth(main, 440), 480);
        const dw = Math.round(src.width * s), dh = Math.round(src.height * s);
        const a = canvasView(src, dw, dh, `原图 ${src.width}×${src.height}`, s < 1);
        const b = canvasView(result, dw, dh, `结果 · ${new Set(finalColors.map(rgbToHex)).size} 色`, s < 1);
        prevArea.replaceChildren(h('div', { class: 'previews' }, a.fig, b.fig));
      } catch (e) {
        console.error(e);
        toast('处理失败：' + (e as Error).message, 'error');
      }
    }
    const sched = scheduler(renderPreview, () => !!st.src && st.src.width * st.src.height > 600_000, 120);

    function exportColors(): RGB[] | null {
      if (!finalColors.length) { toast('请先上传图片', 'error'); return null; }
      const seen = new Set<string>();
      return finalColors.filter((c) => { const k = rgbToHex(c); if (seen.has(k)) return false; seen.add(k); return true; });
    }
    async function copyHex() {
      const cs = exportColors();
      if (!cs) return;
      const text = cs.map(rgbToHex).join('\n');
      try {
        await navigator.clipboard.writeText(text);
        toast(`已复制 ${cs.length} 个颜色`);
      } catch {
        toast('复制失败，浏览器不允许访问剪贴板', 'error');
      }
    }
    function exportHexFile() {
      const cs = exportColors();
      if (!cs) return;
      downloadBlob(new Blob([cs.map((c) => rgbToHex(c).slice(1)).join('\n') + '\n'], { type: 'text/plain' }), `${baseName(st.file, 'palette')}.hex`);
    }
    function exportPalPng() {
      const cs = exportColors();
      if (!cs) return;
      downloadPng(paletteImage(cs), `${baseName(st.file, 'palette')}-palette.png`);
    }

    return () => { sched.cancel(); colorPicker.remove(); };
  },
};
export default tool;
