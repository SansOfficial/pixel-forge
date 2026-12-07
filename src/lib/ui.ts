// 工具页面通用控件。样式类名见 src/style.css。
import { imageDataToCanvas, upscale } from './pixel';

type Attrs = Record<string, string | number | boolean | EventListener | undefined>;

/** 创建元素：h('div', {class: 'x', onclick: fn}, child1, 'text') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') e.className = String(v);
    else if (k === 'html') e.innerHTML = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

/** 两栏布局：左侧参数面板，右侧结果区。返回两个容器。 */
export function toolLayout(root: HTMLElement): { side: HTMLElement; main: HTMLElement } {
  const side = h('aside', { class: 'tool-side' });
  const main = h('section', { class: 'tool-main' });
  root.append(h('div', { class: 'tool-layout' }, side, main));
  return { side, main };
}

/** 带标题的参数分组。 */
export function group(title: string, ...children: Node[]): HTMLElement {
  return h('div', { class: 'group' }, h('div', { class: 'group-title' }, title), ...children);
}

export function button(label: string, onClick: () => void, variant: 'primary' | 'ghost' = 'primary'): HTMLButtonElement {
  return h('button', { class: `btn btn-${variant}`, onclick: onClick }, label);
}

/** 数字滑块，带当前值显示。 */
export function slider(label: string, opts: { min: number; max: number; step?: number; value: number; onInput: (v: number) => void }): HTMLElement {
  const val = h('span', { class: 'field-val' }, String(opts.value));
  const input = h('input', { type: 'range', min: opts.min, max: opts.max, step: opts.step ?? 1, value: opts.value });
  input.addEventListener('input', () => { val.textContent = input.value; opts.onInput(Number(input.value)); });
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, val), input);
}

export function select(label: string, options: (string | [string, string])[], value: string, onChange: (v: string) => void): HTMLElement {
  const s = h('select', {});
  for (const o of options) {
    const [v, t] = Array.isArray(o) ? o : [o, o];
    s.append(h('option', { value: v, selected: v === value }, t));
  }
  s.addEventListener('change', () => onChange(s.value));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), s);
}

export function textInput(label: string, value: string, onInput: (v: string) => void, placeholder = ''): HTMLElement {
  const i = h('input', { type: 'text', value, placeholder });
  i.addEventListener('input', () => onInput(i.value));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), i);
}

export function checkbox(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const i = h('input', { type: 'checkbox', checked });
  i.addEventListener('change', () => onChange(i.checked));
  return h('label', { class: 'field field-check' }, i, h('span', {}, label));
}

export function colorInput(label: string, value: string, onInput: (v: string) => void): HTMLElement {
  const i = h('input', { type: 'color', value });
  i.addEventListener('input', () => onInput(i.value));
  return h('label', { class: 'field field-color' }, h('span', { class: 'field-label' }, label), i);
}

/** 拖放/点击上传区。accept 例：'image/*'、'video/*'。 */
export function dropZone(text: string, accept: string, onFiles: (files: File[]) => void, multiple = false): HTMLElement {
  const input = h('input', { type: 'file', accept, multiple, hidden: true });
  const zone = h('div', { class: 'drop', onclick: () => input.click() }, h('div', { class: 'drop-icon' }, '⬆'), h('div', {}, text), input);
  input.addEventListener('change', () => { if (input.files?.length) onFiles([...input.files]); input.value = ''; });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length) onFiles(multiple ? files : files.slice(0, 1));
  });
  return zone;
}

/** 像素图预览：按 zoom 倍数最近邻放大显示，背景为透明棋盘格。 */
export function preview(img: ImageData, zoom = 4, caption?: string): HTMLElement {
  const c = imageDataToCanvas(img);
  c.className = 'pix';
  c.style.width = `${img.width * zoom}px`;
  c.style.height = `${img.height * zoom}px`;
  return h('figure', { class: 'preview' }, h('div', { class: 'checker' }, c), caption ? h('figcaption', {}, caption) : null);
}

/** 根据图尺寸挑一个合适的预览倍数（让长边约 maxPx）。 */
export function autoZoom(w: number, h: number, maxPx = 512): number {
  return Math.max(1, Math.floor(maxPx / Math.max(w, h)));
}

export function downloadBlob(blob: Blob, filename: string): void {
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** 导出 PNG，scale>1 时最近邻放大。 */
export function downloadPng(img: ImageData, filename: string, scale = 1): void {
  const c = imageDataToCanvas(scale === 1 ? img : upscale(img, scale));
  c.toBlob((b) => b && downloadBlob(b, filename), 'image/png');
}

/** 右上角短提示。 */
export function toast(msg: string, kind: 'info' | 'error' = 'info'): void {
  let box = document.querySelector<HTMLElement>('.toasts');
  if (!box) { box = h('div', { class: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: `toast toast-${kind}` }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
}

/** 空状态提示。 */
export function empty(text: string): HTMLElement {
  return h('div', { class: 'empty' }, text);
}
