import type { Tool } from './types';
import { button, checkbox, dropZone, empty, group, h, select, slider, toast, toolLayout } from '../lib/ui';
import { ctx2d, imageDataToCanvas } from '../lib/pixel';
import { autoRects, cropRects, gridFromRects, gridRects, isEmpty, newFrame, readImageFile, processFrames, sizeRects, type Frame, type ProcOpts, type Rect } from './sprite-sheet/frames';
import { createPlayer, createStrip, exportPanel, section, sharedStyle, stripTools } from './sprite-sheet/components';

type Mode = 'grid' | 'size' | 'auto';

const tool: Tool = {
  id: 'sprite-sheet',
  title: 'Sprite Sheet',
  desc: '切分序列帧、重排、合成精灵表与 GIF',
  icon: '▤',
  category: '动画',
  mount(root) {
    let sheet: ImageData | null = null;
    let baseName = 'sprite';
    let importMode: 'sheet' | 'frames' = 'sheet';
    let mode: Mode = 'grid';
    let cols = 4, rows = 1, fw = 32, fh = 32;
    let rects: Rect[] = [];
    const proc: ProcOpts = { trim: false, uniform: true, bottom: true };

    root.append(sharedStyle());
    const { side, main } = toolLayout(root);

    const player = createPlayer();
    const enabledItems = () => processFrames(strip.frames().filter((f) => f.enabled).map((f) => f.img), proc);
    const strip = createStrip(() => refresh(), '还没有帧：上传精灵表后点「切分到帧列表」，或直接上传多张单帧图片');

    // ---------- 左侧：输入 ----------
    const dropHint = h('div', { class: 'ss-hint' });
    const drop = dropZone('点击或拖入图片', 'image/*', (files) => void onFiles(files), true);
    const updateDropHint = () => {
      dropHint.textContent = importMode === 'sheet'
        ? '上传一张精灵表，按行列 / 单帧尺寸 / 透明间隔切分。'
        : '可一次选多张单帧图片，按文件名排序追加到帧列表末尾。';
    };
    updateDropHint();
    side.append(group('输入',
      select('导入方式', [['sheet', '精灵表（切分）'], ['frames', '多张单帧图片']], importMode, (v) => { importMode = v as typeof importMode; updateDropHint(); }),
      drop,
      dropHint,
    ));

    const sliceBox = h('div', { class: 'group' });
    side.append(sliceBox);

    side.append(group('帧处理',
      checkbox('裁掉透明边', proc.trim, (v) => { proc.trim = v; refresh(); }),
      checkbox('统一帧尺寸（按最大帧）', proc.uniform, (v) => { proc.uniform = v; refresh(); }),
      checkbox('底部对齐（否则垂直居中）', proc.bottom, (v) => { proc.bottom = v; refresh(); }),
      h('div', { class: 'ss-hint' }, '只作用于预览和导出，不改动帧列表里的原图。'),
    ));

    side.append(exportPanel({
      items: enabledItems,
      fps: () => player.fps(),
      pingpong: () => player.pingpong(),
      name: () => baseName,
    }));

    // ---------- 右侧 ----------
    const emptyEl = empty('上传一张精灵表或多张单帧图片开始');
    const overlay = h('canvas', { class: 'ss-overlay' });
    const sliceSec = section('切分预览', h('div', { class: 'checker' }, overlay));
    const sliceInfo = h('span', { class: 'ss-hint' });
    sliceSec.head.append(sliceInfo);
    const stripSec = section('帧列表', strip.el);
    stripSec.head.append(stripTools(strip));
    const playSec = section('动画预览', player.el);
    main.append(emptyEl, sliceSec.el, stripSec.el, playSec.el);

    function refresh(): void {
      const all = strip.frames();
      const has = all.length > 0 || !!sheet;
      emptyEl.style.display = has ? 'none' : '';
      sliceSec.el.style.display = sheet ? '' : 'none';
      stripSec.el.style.display = has ? '' : 'none';
      playSec.el.style.display = all.length ? '' : 'none';
      stripSec.title.textContent = `帧列表（启用 ${all.filter((f) => f.enabled).length} / ${all.length}）`;
      player.setFrames(enabledItems().map((p) => p.img));
    }

    function computeRects(): void {
      if (!sheet) { rects = []; return; }
      rects = mode === 'grid' ? gridRects(sheet.width, sheet.height, cols, rows)
        : mode === 'size' ? sizeRects(sheet.width, sheet.height, fw, fh)
        : autoRects(sheet);
      drawOverlay();
    }

    function drawOverlay(): void {
      if (!sheet) return;
      const { width: W, height: H } = sheet;
      const z = Math.max(1, Math.min(8, Math.floor(720 / Math.max(W, H))));
      overlay.width = W * z;
      overlay.height = H * z;
      const ctx = ctx2d(overlay);
      ctx.clearRect(0, 0, overlay.width, overlay.height);
      ctx.drawImage(imageDataToCanvas(sheet), 0, 0, W * z, H * z);
      ctx.lineWidth = 1;
      ctx.font = '10px monospace';
      rects.forEach((r, i) => {
        ctx.strokeStyle = 'rgba(180,83,42,0.95)';
        ctx.strokeRect(r.x * z + 0.5, r.y * z + 0.5, r.w * z - 1, r.h * z - 1);
        if (r.w * z >= 18 && r.h * z >= 14) {
          ctx.fillStyle = 'rgba(180,83,42,0.85)';
          const label = String(i + 1);
          ctx.fillRect(r.x * z + 1, r.y * z + 1, ctx.measureText(label).width + 4, 12);
          ctx.fillStyle = '#fff';
          ctx.fillText(label, r.x * z + 3, r.y * z + 11);
        }
      });
      sliceInfo.textContent = rects.length
        ? `${W}×${H} → ${rects.length} 帧` + (mode !== 'auto' && rects[0] ? `，每帧 ${rects[0].w}×${rects[0].h}` : '')
        : '当前参数切不出帧';
    }

    function renderSlice(): void {
      sliceBox.replaceChildren();
      if (!sheet) return;
      const W = sheet.width, H = sheet.height;
      const params = h('div', { class: 'group' });
      const renderParams = () => {
        params.replaceChildren();
        if (mode === 'grid') {
          params.append(
            slider('列数', { min: 1, max: Math.min(64, W), value: Math.min(cols, W), onInput: (v) => { cols = v; computeRects(); } }),
            slider('行数', { min: 1, max: Math.min(64, H), value: Math.min(rows, H), onInput: (v) => { rows = v; computeRects(); } }),
          );
        } else if (mode === 'size') {
          params.append(
            slider('单帧宽', { min: 1, max: W, value: Math.min(fw, W), onInput: (v) => { fw = v; computeRects(); } }),
            slider('单帧高', { min: 1, max: H, value: Math.min(fh, H), onInput: (v) => { fh = v; computeRects(); } }),
          );
        } else {
          params.append(h('div', { class: 'ss-hint' }, '按全透明的行和列自动找出每一帧，适合帧之间留有透明间隔的精灵表。'));
        }
      };
      renderParams();
      sliceBox.append(
        h('div', { class: 'group-title' }, '切分'),
        select('切分方式', [['grid', '按行列数'], ['size', '按单帧宽高'], ['auto', '自动检测（透明分隔）']], mode, (v) => {
          mode = v as Mode;
          renderParams();
          computeRects();
          if (mode === 'auto' && rects.length <= 1) toast('没检测到透明分隔，请改用行列或尺寸切分', 'error');
        }),
        params,
        button('切分到帧列表', () => {
          if (!sheet || !rects.length) { toast('当前参数切不出帧', 'error'); return; }
          const cut = cropRects(sheet, rects).filter((d) => !isEmpty(d));
          if (!cut.length) { toast('切出的帧全是透明的', 'error'); return; }
          strip.set(cut.map((d) => newFrame(d)));
          toast(`已切出 ${cut.length} 帧`);
        }),
        h('div', { class: 'ss-hint' }, '切分会替换当前帧列表。'),
      );
    }

    async function onFiles(files: File[]): Promise<void> {
      const imgs = files.filter((f) => f.type.startsWith('image/'));
      if (!imgs.length) { toast('请上传图片文件（PNG / JPG / WebP 等）', 'error'); return; }
      try {
        if (importMode === 'sheet') {
          const f = imgs[0];
          sheet = await readImageFile(f);
          baseName = f.name.replace(/\.[^.]+$/, '') || 'sprite';
          // 初始猜测：透明分隔出的帧落在规则网格上就按网格切（保留整格），对不上再按内容自动检测，都没有就按正方形帧横排
          const auto = autoRects(sheet);
          const g = gridFromRects(sheet.width, sheet.height, auto);
          if (g) {
            mode = 'grid';
            cols = g.cols; rows = g.rows;
            fw = sheet.width / g.cols; fh = sheet.height / g.rows;
          } else if (auto.length > 1) mode = 'auto';
          else {
            mode = 'grid';
            const W = sheet.width, H = sheet.height;
            cols = W >= H ? Math.max(1, Math.round(W / H)) : 1;
            rows = H > W ? Math.max(1, Math.round(H / W)) : 1;
            fw = Math.floor(W / cols); fh = Math.floor(H / rows);
          }
          renderSlice();
          computeRects();
          const cut = rects.length ? cropRects(sheet, rects).filter((d) => !isEmpty(d)) : [];
          if (cut.length) strip.set(cut.map((d) => newFrame(d)));
          toast(`已载入 ${sheet.width}×${sheet.height}，切出 ${cut.length} 帧`);
        } else {
          imgs.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
          const datas = await Promise.all(imgs.map((f) => readImageFile(f)));
          if (!strip.frames().length) baseName = imgs[0].name.replace(/[_-]?\d*\.[^.]+$/, '') || 'sprite';
          const added: Frame[] = datas.map((d) => newFrame(d));
          strip.set([...strip.frames(), ...added]);
          toast(`已添加 ${added.length} 帧`);
        }
      } catch (e) {
        console.error(e);
        toast(`读取失败：${(e as Error).message}`, 'error');
      }
      refresh();
    }

    refresh();
    return () => player.destroy();
  },
};
export default tool;
