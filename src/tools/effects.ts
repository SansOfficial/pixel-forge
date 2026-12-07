import type { Tool } from './types';
import { h, toolLayout, group, select, slider, textInput, colorInput, button, preview, downloadPng, downloadBlob, toast } from '../lib/ui';
import { hashSeed, packSheet, rgbToHex } from '../lib/pixel';
import { encodeGif } from '../lib/gif';
import { EFFECTS, RAMP_NAMES, generate, getRamp, type FxDef } from './effects/fx';

const css = `
.fx-stage { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
.fx-view { display: inline-block; line-height: 0; border: 1px solid var(--line); border-radius: 4px; }
.fx-bg-dark { background: #1a1420; }
.fx-bg-light { background: #f4efe6; }
.fx-bg-grass { background: #3f6b3a; }
.fx-meta { font-size: 12px; color: var(--ink-2); margin-top: 6px; }
.fx-section-title { font-size: 13px; font-weight: 600; color: var(--ink-2); }
.fx-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(112px, 1fr)); gap: 10px; }
.fx-cell { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-2); cursor: pointer; font: inherit; color: var(--ink); }
.fx-cell:hover { border-color: var(--accent); }
.fx-cell.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.fx-cell canvas { width: 96px; height: 96px; }
.fx-cell span { font-size: 12px; }
.fx-sheet { max-width: 100%; overflow-x: auto; }
`;

const tool: Tool = {
  id: 'effects',
  title: '特效生成',
  desc: '爆炸、火焰、魔法、拾取光效等序列帧',
  icon: '✸',
  category: '动画',
  mount(root) {
    const st = {
      fx: 'explosion', size: 64, frames: 10, ramp: '火', custom: '#3cd0ff', levels: 5,
      seed: 'pixel', amount: 5, power: 100, fps: 12, zoom: 4, scale: 2, bg: 'dark',
    };
    let frames: ImageData[] = [];
    let thumbs: { fx: FxDef; frames: ImageData[] }[] = [];
    let tick = 0, timer = 0, raf = 0;

    const fxById = (id: string) => EFFECTS.find((e) => e.id === id) ?? EFFECTS[0];
    const ramp = () => getRamp(st.ramp, st.custom, st.levels);
    const params = () => ({ size: st.size, frames: st.frames, seed: hashSeed(st.seed), amount: st.amount });

    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);

    // ---- 参数 ----
    const swatches = h('div', { class: 'swatches' });
    const seedField = textInput('随机种子', st.seed, (v) => { st.seed = v; schedule(); }, '任意文字');
    const seedInput = seedField.querySelector('input') as HTMLInputElement;

    side.append(
      group('效果',
        select('类型', EFFECTS.map((e) => [e.id, e.name + (e.loop ? '（循环）' : '')] as [string, string]), st.fx, (v) => { st.fx = v; schedule(); }),
        select('尺寸', ['32', '48', '64', '96'].map((s) => [s, `${s}×${s}`] as [string, string]), String(st.size), (v) => { st.size = Number(v); schedule(); }),
        slider('帧数', { min: 4, max: 16, value: st.frames, onInput: (v) => { st.frames = v; schedule(); } }),
      ),
      group('配色',
        select('色系', RAMP_NAMES, st.ramp, (v) => { st.ramp = v; schedule(); }),
        colorInput('自选主色（色系选「自选」时生效）', st.custom, (v) => { st.custom = v; if (st.ramp === '自选') schedule(); }),
        select('色阶数', [['4', '4 阶'], ['5', '5 阶'], ['6', '6 阶']], String(st.levels), (v) => { st.levels = Number(v); schedule(); }),
        swatches,
      ),
      group('随机与强度',
        seedField,
        h('div', { class: 'row' }, button('换个种子', () => {
          st.seed = Math.random().toString(36).slice(2, 8);
          seedInput.value = st.seed;
          schedule();
        }, 'ghost')),
        slider('粒子数量', { min: 1, max: 10, value: st.amount, onInput: (v) => { st.amount = v; schedule(); } }),
        slider('亮度强度 %', { min: 50, max: 150, step: 5, value: st.power, onInput: (v) => { st.power = v; schedule(); } }),
      ),
      group('预览',
        slider('播放速度 FPS', { min: 4, max: 30, value: st.fps, onInput: (v) => { st.fps = v; restart(); } }),
        slider('缩放', { min: 1, max: 8, value: st.zoom, onInput: (v) => { st.zoom = v; layoutView(); } }),
        select('背景', [['dark', '深色'], ['light', '浅色'], ['grass', '草地'], ['checker', '透明棋盘']], st.bg, (v) => { st.bg = v; layoutView(); }),
      ),
      group('导出',
        select('导出倍数', [['1', '1×'], ['2', '2×'], ['4', '4×']], String(st.scale), (v) => { st.scale = Number(v); }),
        h('div', { class: 'row' },
          button('精灵表 PNG', () => {
            if (!frames.length) return;
            downloadPng(packSheet(frames, frames.length), `${st.fx}_${st.size}x${st.size}_${frames.length}f.png`, st.scale);
            toast(`已导出 ${frames.length} 帧精灵表（单行，每帧 ${st.size * st.scale}px）`);
          }),
          button('GIF', () => {
            if (!frames.length) return;
            downloadBlob(encodeGif(frames, Math.round(1000 / st.fps), st.scale), `${st.fx}_${st.size}.gif`);
          }, 'ghost'),
        ),
      ),
    );

    // ---- 结果区 ----
    const view = h('canvas', { class: 'pix' });
    const viewWrap = h('div', { class: 'fx-view' }, view);
    const meta = h('div', { class: 'fx-meta' });
    const sheetBox = h('div', { class: 'fx-sheet' });
    const grid = h('div', { class: 'fx-grid' });
    main.append(
      h('div', { class: 'fx-stage' }, h('div', {}, viewWrap, meta), h('div', { style: 'flex:1;min-width:200px' }, h('div', { class: 'fx-section-title' }, '全部帧（精灵表）'), sheetBox)),
      h('div', { class: 'fx-section-title' }, '全部效果（当前参数，点选切换）'),
      grid,
    );

    const thumbCanvases = new Map<string, HTMLCanvasElement>();
    for (const fx of EFFECTS) {
      const c = h('canvas', { class: 'pix' });
      thumbCanvases.set(fx.id, c);
      grid.append(h('button', { class: 'fx-cell', 'data-id': fx.id, onclick: () => { st.fx = fx.id; syncTypeSelect(); schedule(); } },
        h('div', { class: 'fx-view fx-bg-dark' }, c), h('span', {}, fx.name)));
    }
    function syncTypeSelect() {
      const s = side.querySelector('select') as HTMLSelectElement;
      s.value = st.fx;
    }

    function bgClass() {
      return st.bg === 'checker' ? 'fx-view checker' : `fx-view fx-bg-${st.bg}`;
    }
    function layoutView() {
      view.width = st.size; view.height = st.size;
      view.style.width = view.style.height = `${st.size * st.zoom}px`;
      viewWrap.className = bgClass();
      paint();
    }

    function put(c: HTMLCanvasElement, img: ImageData | undefined) {
      if (!img) return;
      if (c.width !== img.width) { c.width = img.width; c.height = img.height; }
      c.getContext('2d')?.putImageData(img, 0, 0);
    }
    function paint() {
      put(view, frames[tick % (frames.length || 1)]);
      for (const th of thumbs) put(thumbCanvases.get(th.fx.id)!, th.frames[tick % th.frames.length]);
    }

    function regen() {
      raf = 0;
      const p = params(), rp = ramp(), gain = st.power / 100;
      frames = generate(fxById(st.fx), p, rp, gain);
      thumbs = EFFECTS.map((fx) => ({ fx, frames: fx.id === st.fx ? frames : generate(fx, p, rp, gain) }));
      swatches.replaceChildren(...rp.map((c) => h('div', { class: 'swatch', title: rgbToHex(c), style: `background:${rgbToHex(c)}` })));
      for (const cell of grid.querySelectorAll<HTMLElement>('.fx-cell')) cell.classList.toggle('on', cell.dataset.id === st.fx);
      const zoomThumb = Math.max(1, Math.floor(96 / st.size));
      for (const c of thumbCanvases.values()) c.style.width = c.style.height = `${st.size * zoomThumb}px`;
      const fx = fxById(st.fx);
      meta.textContent = `${fx.name} · ${st.size}×${st.size} · ${frames.length} 帧 · ${fx.loop ? '循环' : '单次'} · ${rp.length} 色`;
      const sheetZoom = Math.max(1, Math.min(3, Math.floor(640 / (st.size * frames.length))));
      sheetBox.replaceChildren(preview(packSheet(frames, frames.length), sheetZoom, `导出为单行精灵表：${st.size * frames.length}×${st.size}px（1×）`));
      tick = 0;
      layoutView();
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(regen);
    }
    function restart() {
      clearInterval(timer);
      timer = window.setInterval(() => { tick++; paint(); }, 1000 / st.fps);
    }

    regen();
    restart();
    return () => {
      clearInterval(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  },
};
export default tool;
