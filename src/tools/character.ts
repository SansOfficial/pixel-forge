import type { Tool } from './types';
import { h, toolLayout, group, button, slider, select, textInput, checkbox, colorInput, downloadPng, downloadBlob, toast } from '../lib/ui';
import { hashSeed, imageDataToCanvas } from '../lib/pixel';
import { encodeGif } from '../lib/gif';
import {
  ACTION_NAMES, ACTIONS, CLOTH_COLORS, DEFAULT_CFG, DIR_NAMES, DIRS, FRAMES, FRAME_MS, HAIR_COLORS, OPT, SHOE_COLORS, SKINS,
  buildSheet, drawFrame, randomCfg, sheetRows, type Action, type CharCfg, type Dir, type LockKey,
} from './character/draw';

const css = `
.ch-lockrow { display: grid; grid-template-columns: 1fr auto; gap: 6px; align-items: end; }
.ch-lock { font-size: 12px; color: var(--ink-2); display: flex; align-items: center; gap: 3px; cursor: pointer; padding-bottom: 6px; user-select: none; }
.ch-lock input { margin: 0; accent-color: var(--accent); }
.ch-colors { display: flex; flex-wrap: wrap; gap: 3px; margin-top: -2px; }
.ch-colors .swatch { width: 16px; height: 16px; }
.ch-colors .swatch.on { outline: 2px solid var(--accent); outline-offset: 1px; }
.ch-dirs { display: flex; flex-wrap: wrap; gap: 14px; }
.ch-dir { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; color: var(--ink-2); }
.ch-thumbs { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
.ch-thumb { padding: 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-2); cursor: pointer; display: grid; place-items: center; }
.ch-thumb:hover { border-color: var(--accent); }
.ch-thumb.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.ch-legend { font-size: 12px; color: var(--ink-2); line-height: 1.5; display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 0 12px; }
.ch-h { font-weight: 600; font-size: 14px; }
`;

const tool: Tool = {
  id: 'character',
  title: '像素角色生成',
  desc: '随机/自定义像素角色，四方向行走动画一键导出',
  icon: '☺',
  category: '生成',
  mount(root) {
    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);
    let cfg: CharCfg = { ...DEFAULT_CFG };
    let size = 32, zoom = 5, action: Action = 'walk', withAttack = true, exportScale = 4, gifDir: Dir = 'down';
    let seedStr = 'hero';
    const locked = new Set<LockKey>();
    let thumbSeeds: string[] = [];

    // ---------- 侧栏 ----------
    const seedField = textInput('种子', seedStr, (v) => { seedStr = v; });
    const seedInput = seedField.querySelector('input')!;
    const newSeed = () => Math.random().toString(36).slice(2, 8);
    const applySeed = (s: string) => {
      seedStr = s; seedInput.value = s;
      cfg = randomCfg(hashSeed(s), cfg, locked);
      renderForm(); redraw();
    };
    side.append(group('随机',
      seedField,
      h('div', { class: 'row' },
        button('随机一个', () => applySeed(newSeed())),
        button('按种子生成', () => applySeed(seedStr || '0'), 'ghost'),
        button('随机 12 个', () => makeThumbs(), 'ghost')),
      h('div', { class: 'field-label', style: 'font-size:12px;color:var(--ink-2)' }, '勾选「锁」的部件在随机时保持不变'),
    ));
    const form = h('div', { class: 'group' });
    side.append(form);
    side.append(group('帧尺寸与动作',
      select('帧尺寸', [['16', '16×16'], ['24', '24×24'], ['32', '32×32']], String(size), (v) => { size = Number(v); zoom = size === 16 ? 8 : size === 24 ? 6 : 5; zoomSlider.querySelector('input')!.value = String(zoom); zoomSlider.querySelector('.field-val')!.textContent = String(zoom); redraw(); }),
      select('预览动作', ACTIONS.map((a) => [a, ACTION_NAMES[a]] as [string, string]), action, (v) => { action = v as Action; frame = 0; }),
    ));
    const zoomSlider = slider('预览缩放', { min: 2, max: 12, value: zoom, onInput: (v) => { zoom = v; redraw(); } });
    side.lastElementChild!.append(zoomSlider);
    side.append(group('导出',
      checkbox('精灵表包含攻击动作', withAttack, (v) => { withAttack = v; redraw(); }),
      select('导出倍数', ['1', '2', '4', '8'].map((v) => [v, `${v}×`] as [string, string]), String(exportScale), (v) => { exportScale = Number(v); }),
      button('导出精灵表 PNG', () => { downloadPng(buildSheet(cfg, size, withAttack), `character_${size}px_${seedStr || 'custom'}.png`, exportScale); toast('已导出精灵表'); }),
      button('导出行顺序说明 JSON', () => {
        const rows = sheetRows(withAttack).map((r, i) => ({ row: i, direction: r.dir, action: r.action, frames: FRAMES[r.action], frameMs: FRAME_MS[r.action] }));
        downloadBlob(new Blob([JSON.stringify({ frameSize: size * exportScale, rows, config: cfg }, null, 2)], { type: 'application/json' }), `character_${size}px_${seedStr || 'custom'}.json`);
      }, 'ghost'),
      select('GIF 方向', DIRS.map((d) => [d, `朝${DIR_NAMES[d]}`] as [string, string]), gifDir, (v) => { gifDir = v as Dir; }),
      button('导出当前动作 GIF', () => {
        const frames = Array.from({ length: FRAMES[action] }, (_, f) => drawFrame(cfg, size, gifDir, action, f));
        downloadBlob(encodeGif(frames, FRAME_MS[action], exportScale), `character_${gifDir}_${action}.gif`);
        toast('已导出 GIF');
      }, 'ghost'),
    ));

    function lockBox(key: LockKey): HTMLElement {
      const i = h('input', { type: 'checkbox', checked: locked.has(key) });
      i.addEventListener('change', () => { if (i.checked) locked.add(key); else locked.delete(key); });
      return h('label', { class: 'ch-lock', title: '随机时保持不变' }, i, '锁');
    }
    function swatches(colors: string[], cur: string, on: (c: string) => void): HTMLElement {
      return h('div', { class: 'ch-colors' }, ...colors.map((c) => h('span', { class: `swatch${c === cur ? ' on' : ''}`, style: `background:${c}`, title: c, onclick: () => on(c) })));
    }
    const set = <K extends keyof CharCfg>(k: K, v: CharCfg[K]) => { cfg = { ...cfg, [k]: v }; renderForm(); redraw(); };
    const opts = (a: readonly (readonly [string, string])[]) => a.map(([v, t]) => [v, t] as [string, string]);

    function partRow(key: LockKey, field: HTMLElement, extra?: HTMLElement): HTMLElement {
      return h('div', {}, h('div', { class: 'ch-lockrow' }, field, lockBox(key)), extra ?? null);
    }
    function colorPart(key: LockKey, label: string, optKey: 'hair' | 'top' | 'bottom' | 'shoes', colorKey: 'hairColor' | 'topColor' | 'bottomColor' | 'shoeColor', presets: string[]): HTMLElement {
      const col = colorInput('颜色', cfg[colorKey], (v) => { cfg = { ...cfg, [colorKey]: v }; redraw(); });
      return partRow(key, select(label, opts(OPT[optKey]), cfg[optKey], (v) => set(optKey, v)),
        h('div', { class: 'ch-lockrow' }, swatches(presets, cfg[colorKey], (c) => set(colorKey, c)), col));
    }
    function renderForm() {
      form.replaceChildren(
        h('div', { class: 'group-title' }, '外观部件'),
        partRow('body', select('体型', opts(OPT.body), cfg.body, (v) => set('body', v))),
        partRow('skin', select('肤色', SKINS.map(([c, n]) => [c, n] as [string, string]), cfg.skin, (v) => set('skin', v)),
          swatches(SKINS.map((s) => s[0]), cfg.skin, (c) => set('skin', c))),
        colorPart('hair', '发型', 'hair', 'hairColor', HAIR_COLORS),
        colorPart('top', '上衣', 'top', 'topColor', CLOTH_COLORS),
        colorPart('bottom', '下装', 'bottom', 'bottomColor', CLOTH_COLORS),
        colorPart('shoes', '鞋', 'shoes', 'shoeColor', SHOE_COLORS),
        partRow('head', select('头饰', opts(OPT.head), cfg.head, (v) => set('head', v))),
        partRow('weapon', select('武器', opts(OPT.weapon), cfg.weapon, (v) => set('weapon', v))),
        partRow('glasses', checkbox('眼镜', cfg.glasses, (v) => set('glasses', v))),
        partRow('pack', checkbox('背包', cfg.pack, (v) => set('pack', v))),
      );
    }

    // ---------- 主区 ----------
    const dirBox = h('div', { class: 'ch-dirs' });
    const thumbBox = h('div', { class: 'ch-thumbs' });
    const sheetBox = h('div', {});
    const legend = h('div', { class: 'ch-legend' });
    main.append(
      h('div', { class: 'ch-h' }, '四方向预览'), dirBox,
      h('div', { class: 'ch-h' }, '随机候选（点一个套用）'), thumbBox,
      h('div', { class: 'ch-h' }, '精灵表（行 = 方向 × 动作，列 = 帧）'), sheetBox, legend,
    );

    let dirCanvases: { dir: Dir; c: HTMLCanvasElement }[] = [];
    let frameCache = new Map<string, ImageData>();
    const getFrame = (dir: Dir, a: Action, f: number) => {
      const k = `${dir}|${a}|${f}`;
      let fr = frameCache.get(k);
      if (!fr) { fr = drawFrame(cfg, size, dir, a, f); frameCache.set(k, fr); }
      return fr;
    };

    function redraw() {
      frameCache = new Map();
      dirBox.replaceChildren();
      dirCanvases = DIRS.map((dir) => {
        const c = document.createElement('canvas');
        c.width = size; c.height = size; c.className = 'pix';
        c.style.width = c.style.height = `${size * zoom}px`;
        dirBox.append(h('div', { class: 'ch-dir' }, h('div', { class: 'checker' }, c), `朝${DIR_NAMES[dir]}`));
        return { dir, c };
      });
      paint();
      const sheet = buildSheet(cfg, size, withAttack);
      const sc = imageDataToCanvas(sheet);
      sc.className = 'pix';
      const sz = Math.max(1, Math.min(3, Math.floor(480 / sheet.width), Math.floor(900 / sheet.height)));
      sc.style.width = `${sheet.width * sz}px`; sc.style.height = `${sheet.height * sz}px`;
      sheetBox.replaceChildren(h('div', { class: 'checker' }, sc), h('div', { style: 'font-size:12px;color:var(--ink-2);margin-top:4px' }, `${sheet.width}×${sheet.height}px，每帧 ${size}×${size}；空格为透明`));
      legend.replaceChildren(...sheetRows(withAttack).map((r, i) => h('div', {}, `第 ${i + 1} 行：朝${DIR_NAMES[r.dir]} · ${ACTION_NAMES[r.action]}（${FRAMES[r.action]} 帧）`)));
    }

    let frame = 0;
    function paint() {
      for (const { dir, c } of dirCanvases) c.getContext('2d')!.putImageData(getFrame(dir, action, frame % FRAMES[action]), 0, 0);
    }
    let last = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (now - last >= FRAME_MS[action]) { last = now; frame = (frame + 1) % FRAMES[action]; paint(); }
    }, 30);

    function makeThumbs() {
      thumbSeeds = Array.from({ length: 12 }, newSeed);
      thumbBox.replaceChildren(...thumbSeeds.map((s) => {
        const c2 = randomCfg(hashSeed(s), cfg, locked);
        const c = imageDataToCanvas(drawFrame(c2, size, 'down', 'idle', 0));
        c.className = 'pix';
        const z = Math.max(2, Math.floor(72 / size));
        c.style.width = c.style.height = `${size * z}px`;
        const el = h('div', { class: 'ch-thumb', title: `种子 ${s}`, onclick: () => {
          thumbBox.querySelectorAll('.ch-thumb').forEach((t) => t.classList.remove('on'));
          el.classList.add('on');
          seedStr = s; seedInput.value = s; cfg = c2; renderForm(); redraw();
        } }, c);
        return el;
      }));
    }

    cfg = randomCfg(hashSeed(seedStr), cfg, locked);
    renderForm();
    redraw();
    makeThumbs();
    return () => window.clearInterval(timer);
  },
};
export default tool;
