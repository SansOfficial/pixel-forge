// 三个「处理」工具（完美像素 / 抠图去背 / 调色板）共用的小工具。
import { createCanvas, ctx2d, canvasToImageData, imageDataToCanvas, loadImage } from '../../lib/pixel';
import { h, button, downloadPng, toast } from '../../lib/ui';

/** 读取图片文件；长边超过 maxSide 时等比缩小。失败时 toast 并返回 null。 */
export async function loadImageFile(file: File, maxSide: number): Promise<ImageData | null> {
  if (file.type && !file.type.startsWith('image/')) {
    toast('请上传图片文件（PNG / JPG / WebP / GIF）', 'error');
    return null;
  }
  try {
    const img = await loadImage(file);
    let w = img.naturalWidth, hgt = img.naturalHeight;
    if (!w || !hgt) throw new Error('empty');
    const s = Math.min(1, maxSide / Math.max(w, hgt));
    if (s < 1) {
      w = Math.max(1, Math.round(w * s));
      hgt = Math.max(1, Math.round(hgt * s));
      toast(`图片较大，已缩小到 ${w}×${hgt} 处理`);
    }
    const c = createCanvas(w, hgt);
    const ctx = ctx2d(c);
    ctx.imageSmoothingEnabled = s < 1;
    ctx.drawImage(img, 0, 0, w, hgt);
    return canvasToImageData(c);
  } catch {
    toast('图片加载失败，请换一张试试', 'error');
    return null;
  }
}

/** 让图片显示在 maxW×maxH 内的缩放倍数（可为小数；小图放大为整数倍）。 */
export function fitScale(w: number, hgt: number, maxW = 480, maxH = 480): number {
  const s = Math.min(maxW / w, maxH / hgt);
  return s >= 1 ? Math.floor(s) : s;
}

/** 原图和结果左右并排时，每张预览可用的最大宽度：按主区实际宽度算（扣掉内边距、.previews 间距和棋盘格边框），不超过 cap；窄屏下限 240，放不下就换行。 */
export function pairWidth(main: HTMLElement, cap: number): number {
  const cs = getComputedStyle(main);
  const inner = main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (!(inner > 0)) return cap;
  return Math.max(240, Math.min(cap, Math.floor((inner - 16) / 2) - 2));
}

/** 带棋盘格背景的画布预览，显示尺寸 dispW×dispH。 */
export function canvasView(img: ImageData, dispW: number, dispH: number, caption: string, smooth = false): { fig: HTMLElement; canvas: HTMLCanvasElement } {
  const c = imageDataToCanvas(img);
  c.className = smooth ? '' : 'pix';
  c.style.width = `${dispW}px`;
  c.style.height = `${dispH}px`;
  c.style.display = 'block';
  c.style.maxWidth = 'none';
  const fig = h('figure', { class: 'preview' }, h('div', { class: 'checker' }, c), h('figcaption', {}, caption));
  return { fig, canvas: c };
}

/** 换算预览画布上的点击坐标到图片像素坐标。 */
export function canvasPoint(c: HTMLCanvasElement, e: MouseEvent): [number, number] {
  const r = c.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * c.width);
  const y = Math.floor(((e.clientY - r.top) / r.height) * c.height);
  return [Math.max(0, Math.min(c.width - 1, x)), Math.max(0, Math.min(c.height - 1, y))];
}

/** 节流调度：小图下一帧执行，大图延迟 delay 毫秒合并多次调用。 */
export function scheduler(run: () => void, isLarge: () => boolean, delay = 120): { request: () => void; cancel: () => void } {
  let timer = 0, raf = 0;
  const cancel = () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  return {
    request() {
      cancel();
      if (isLarge()) timer = window.setTimeout(run, delay);
      else raf = requestAnimationFrame(run);
    },
    cancel,
  };
}

/** 导出行：倍数选择 + 下载按钮。getImg 返回 null 时提示先上传。 */
export function exportControls(getImg: () => ImageData | null, filename: () => string, scales = [1, 2, 4, 8]): HTMLElement {
  let scale = 1;
  const sel = h('select', {});
  for (const s of scales) sel.append(h('option', { value: s, selected: s === 1 }, `${s}x`));
  sel.addEventListener('change', () => { scale = Number(sel.value); });
  const btn = button('导出 PNG', () => {
    const img = getImg();
    if (!img) { toast('请先上传图片', 'error'); return; }
    const big = img.width * scale * img.height * scale;
    if (big > 64e6) { toast('放大后尺寸过大，请选小一点的倍数', 'error'); return; }
    downloadPng(img, filename().replace(/\.png$/, '') + (scale > 1 ? `@${scale}x` : '') + '.png', scale);
  });
  return h('div', { class: 'row' }, h('label', { class: 'field field-check' }, h('span', { style: 'white-space:nowrap' }, '放大倍数'), sel), btn);
}

/** 去掉扩展名的文件名。 */
export function baseName(file: File | null, fallback: string): string {
  return file ? file.name.replace(/\.[^.]+$/, '') || fallback : fallback;
}
