import type { Tool } from './types';
import { h, toolLayout, group, slider, select, checkbox, dropZone, empty, toast, button } from '../lib/ui';
import { rgbToHex, type RGB } from '../lib/pixel';
import { floodMask, colorMask, erodeMask, keepLargest, applyMask, cornerSeeds, pixelColor } from './bg-remove/core';
import { loadImageFile, fitScale, pairWidth, canvasView, canvasPoint, scheduler, exportControls, baseName } from './pixelate/common';

const css = `
.bg-remove-pick { cursor: crosshair; }
.bg-remove-seeds { display: flex; flex-wrap: wrap; gap: 6px; }
.bg-remove-seed { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; padding: 2px 6px 2px 2px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-2); cursor: pointer; font-family: ui-monospace, monospace; }
.bg-remove-seed:hover { border-color: var(--accent); color: var(--accent); }
.bg-remove-seed i { width: 16px; height: 16px; border-radius: 2px; border: 1px solid var(--line); display: inline-block; }
.bg-remove-hint { font-size: 12px; color: var(--ink-2); }
.bg-remove-stats { font-size: 12px; color: var(--ink-2); }
`;

type Mode = 'flood' | 'global';
interface Seed { x: number; y: number; color: RGB }

const BG: Record<string, string> = { checker: '', black: '#000', white: '#fff', magenta: '#ff00ff', green: '#00c060' };

const tool: Tool = {
  id: 'bg-remove',
  title: '抠图去背',
  desc: '按颜色或边缘连通抠掉背景，导出透明 PNG',
  icon: '✂',
  category: '处理',
  mount(root) {
    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);
    const st = {
      file: null as File | null,
      src: null as ImageData | null,
      mode: 'flood' as Mode,
      tol: 12,
      seeds: [] as Seed[],
      erode: false,
      largest: false,
      bg: 'checker',
    };
    let result: ImageData | null = null;

    const seedBox = h('div', { class: 'bg-remove-seeds' });
    const modeHint = h('div', { class: 'bg-remove-hint' });

    function syncHint() {
      modeHint.textContent = st.mode === 'flood'
        ? '从背景点向外扩散，只删除与之相连的相近颜色，主体内部同色不受影响。'
        : '删除整张图里所有相近颜色，适合主体内部也有背景色的镂空区域。';
    }

    function renderSeeds() {
      seedBox.replaceChildren(...(st.seeds.length
        ? st.seeds.map((s, i) => h('span', {
            class: 'bg-remove-seed', title: '点击移除',
            onclick: () => { st.seeds.splice(i, 1); renderSeeds(); update(); },
          }, h('i', { style: `background:${rgbToHex(s.color)}` }), `${rgbToHex(s.color)} ×`))
        : [h('span', { class: 'bg-remove-hint' }, '还没有背景色，点击预览图取色')]));
    }

    side.append(
      group('图片', dropZone('点击或拖入图片', 'image/*', (f) => void onFile(f[0]))),
      group('抠图方式',
        select('模式', [['flood', 'A · 连通填充（从背景点扩散）'], ['global', 'B · 全局按颜色删除']], st.mode, (v) => { st.mode = v as Mode; syncHint(); update(); }),
        modeHint,
        slider('容差', { min: 0, max: 100, value: st.tol, onInput: (v) => { st.tol = v; update(); } })),
      group('背景色',
        h('div', { class: 'bg-remove-hint' }, '点击左侧或右侧预览图上的像素，添加为背景色；点色块移除。'),
        seedBox,
        h('div', { class: 'row' },
          button('重置为四角', () => { if (st.src) { st.seeds = cornersOf(st.src); renderSeeds(); update(); } }, 'ghost'),
          button('清空', () => { st.seeds = []; renderSeeds(); update(); }, 'ghost'))),
      group('清理',
        checkbox('边缘收缩 1px（去杂边）', st.erode, (v) => { st.erode = v; update(); }),
        checkbox('只保留最大连通主体', st.largest, (v) => { st.largest = v; update(); })),
      group('预览',
        select('结果背景', [['checker', '棋盘格'], ['black', '黑色'], ['white', '白色'], ['magenta', '品红（看杂边）'], ['green', '绿色']], st.bg, (v) => { st.bg = v; update(); })),
      group('导出', exportControls(() => result, () => `${baseName(st.file, 'image')}-nobg.png`)),
    );
    syncHint();
    renderSeeds();
    main.append(empty('上传一张图片开始。默认从四个角取背景色，点击预览图可以添加更多背景色。'));

    function cornersOf(img: ImageData): Seed[] {
      return cornerSeeds(img).map(([x, y]) => ({ x, y, color: pixelColor(img, x, y) }));
    }

    async function onFile(f: File) {
      const img = await loadImageFile(f, 4096);
      if (!img) return;
      st.file = f;
      st.src = img;
      st.seeds = cornersOf(img);
      renderSeeds();
      run();
    }

    function pick(c: HTMLCanvasElement, e: MouseEvent) {
      if (!st.src) return;
      const [x, y] = canvasPoint(c, e);
      const color = pixelColor(st.src, x, y);
      if (st.src.data[(y * st.src.width + x) * 4 + 3] < 128) { toast('这里已经是透明的了'); return; }
      st.seeds.push({ x, y, color });
      renderSeeds();
      run();
    }

    function run() {
      const src = st.src;
      if (!src) return;
      try {
        const { width: w, height: hh } = src;
        let mask: Uint8Array;
        if (!st.seeds.length) mask = colorMask(src, [], 0); // 只保留原有透明
        else if (st.mode === 'flood') mask = floodMask(src, st.seeds.map((s) => [s.x, s.y] as [number, number]), st.tol);
        else mask = colorMask(src, st.seeds.map((s) => s.color), st.tol);
        if (st.erode) mask = erodeMask(mask, w, hh, 1);
        if (st.largest) mask = keepLargest(mask, w, hh);
        result = applyMask(src, mask);
        let removed = 0;
        for (let p = 0; p < mask.length; p++) removed += mask[p];
        render(src, result, removed / mask.length);
      } catch (e) {
        console.error(e);
        toast('处理失败：' + (e as Error).message, 'error');
      }
    }

    function render(src: ImageData, out: ImageData, ratio: number) {
      const s = fitScale(src.width, src.height, pairWidth(main, 460), 520);
      const dw = Math.round(src.width * s), dh = Math.round(src.height * s);
      const a = canvasView(src, dw, dh, `原图 ${src.width}×${src.height} · 点击取背景色`, s < 1);
      const b = canvasView(out, dw, dh, `结果 · 已删除 ${(ratio * 100).toFixed(1)}%`, s < 1);
      for (const v of [a, b]) {
        v.canvas.classList.add('bg-remove-pick');
        v.canvas.addEventListener('click', (e) => pick(v.canvas, e));
      }
      const box = b.canvas.parentElement as HTMLElement;
      if (BG[st.bg]) { box.style.background = BG[st.bg]; }
      main.replaceChildren(h('div', { class: 'previews' }, a.fig, b.fig),
        h('div', { class: 'bg-remove-stats' }, ratio > 0.97 ? '几乎整张图都被删除了，试试调低容差或移除部分背景色' : '提示：容差过大会吃掉主体边缘，过小会残留杂边，可配合「边缘收缩 1px」。'));
    }

    const sched = scheduler(run, () => !!st.src && st.src.width * st.src.height > 800_000, 150);
    function update() { if (st.src) sched.request(); }
    return () => sched.cancel();
  },
};
export default tool;
