import type { Tool } from './types';
import { h, toolLayout, group, slider, select, checkbox, dropZone, button, preview, autoZoom, downloadPng, downloadBlob, toast, empty } from '../lib/ui';
import { fileToImageData, imageDataToCanvas, scaleNearest, applyPalette, extractPalette } from '../lib/pixel';
import { PALETTES } from '../lib/palettes';
import {
  buildGeminiRequest, parseGeminiResponse, buildOpenAIRequest, parseOpenAIResponse, describeHttpError,
  GEMINI_DEFAULT_MODEL, OPENAI_DEFAULT_MODEL, OPENAI_DEFAULT_BASE, GEMINI_MODELS, OPENAI_MODELS, type Provider, type RefImage, type ParseResult,
} from './ai-gen/api';
import { PRESETS, STYLES, buildPrompt } from './ai-gen/prompt';
import { removeBackground, type Px } from './ai-gen/background';
import { detectGrid, gridForSize, sampleGrid, type Grid } from './pixelate/core';
import { loadSettings, saveSettings, loadHistory, addHistory, clearHistory, type Settings, type HistoryItem } from './ai-gen/store';

const css = `
.aig-note { font-size: 12px; color: var(--ink-2); background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; padding: 8px; line-height: 1.55; }
.aig-note a { color: var(--accent); text-decoration: underline; }
.aig-note b { color: var(--ink); }
.aig-guide { border-left: 3px solid var(--accent); }
.aig-prompt { min-height: 150px; resize: vertical; font: 12px/1.5 ui-monospace, Menlo, monospace !important; }
.aig-desc { min-height: 64px; resize: vertical; }
.aig-ref { display: flex; align-items: center; gap: 10px; font-size: 12px; color: var(--ink-2); }
.aig-ref img { width: 56px; height: 56px; object-fit: contain; image-rendering: pixelated; border: 1px solid var(--line); background: var(--panel-2); }
.aig-hide { display: none !important; }
.aig-status { padding: 10px 12px; border-radius: 4px; font-size: 13px; border: 1px solid var(--line); background: var(--panel-2); }
.aig-status.err { border-color: #a3261b; color: #a3261b; background: transparent; }
.aig-status.busy { border-color: var(--accent); color: var(--accent); }
.aig-spin { display: inline-block; width: 10px; height: 10px; margin-right: 8px; background: var(--accent); animation: aig-blink .6s steps(2) infinite; vertical-align: middle; }
@keyframes aig-blink { 50% { opacity: .2; } }
.aig-compare { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
.aig-raw img { display: block; max-width: min(360px, 100%); height: auto; border: 1px solid var(--line); }
.aig-raw figcaption, .aig-info { font-size: 12px; color: var(--ink-2); }
.aig-info b { color: var(--accent); font-weight: 600; }
.aig-hist { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 8px; }
.aig-hist button { padding: 0; border: 2px solid var(--line); border-radius: 4px; background: var(--panel-2); cursor: pointer; aspect-ratio: 1; overflow: hidden; }
.aig-hist button.on { border-color: var(--accent); }
.aig-hist img { width: 100%; height: 100%; object-fit: contain; image-rendering: pixelated; display: block; }
.aig-text { font-size: 12px; color: var(--ink-2); white-space: pre-wrap; }
`;

const GRID_SIZES = [2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32];

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function blobToBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function toImageData(p: Px): ImageData {
  return new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
}

/** 参考图统一转 PNG，长边不超过 1024，避免请求体过大。 */
async function prepareRef(file: File): Promise<{ blob: Blob; ref: RefImage }> {
  let img = await fileToImageData(file);
  const max = Math.max(img.width, img.height);
  if (max > 1024) {
    const k = 1024 / max;
    img = scaleNearest(img, Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  }
  const blob = await new Promise<Blob>((resolve, reject) => imageDataToCanvas(img).toBlob((b) => (b ? resolve(b) : reject(new Error('参考图转换失败'))), 'image/png'));
  return { blob, ref: { mime: 'image/png', base64: await blobToBase64(blob) } };
}

function passwordField(label: string, value: string, onInput: (v: string) => void, placeholder: string): HTMLElement {
  const i = h('input', { type: 'password', value, placeholder, autocomplete: 'off', spellcheck: 'false' });
  i.addEventListener('input', () => onInput(i.value.trim()));
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), i);
}

function textField(label: string, value: string, onInput: (v: string) => void, placeholder = '', suggestions: string[] = []): HTMLElement {
  const listId = suggestions.length ? `aig-list-${Math.random().toString(36).slice(2)}` : undefined;
  const i = h('input', { type: 'text', value, placeholder, spellcheck: 'false', list: listId });
  i.addEventListener('input', () => onInput(i.value));
  const list = listId ? h('datalist', { id: listId }, ...suggestions.map((s) => h('option', { value: s }))) : null;
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), i, list);
}

interface Current {
  raw: ImageData;
  blob: Blob;
  label: string;
  text: string;
  id: string;
  url: string;
}

const tool: Tool = {
  id: 'ai-gen',
  title: 'AI 生图',
  desc: '描述你要的素材，AI 生成后自动转成干净像素图',
  icon: '✦',
  category: '生成',
  badge: 'AI',
  mount(root) {
    root.append(h('style', {}, css));
    const { side, main } = toolLayout(root);
    let alive = true;
    const urls = new Set<string>();
    const objUrl = (b: Blob) => { const u = URL.createObjectURL(b); urls.add(u); return u; };

    const settings: Settings = loadSettings({
      provider: 'gemini', geminiKey: '', geminiModel: GEMINI_DEFAULT_MODEL,
      openaiKey: '', openaiBase: OPENAI_DEFAULT_BASE, openaiModel: OPENAI_DEFAULT_MODEL,
    });
    const st = {
      preset: PRESETS[0].id,
      style: STYLES[1].id,
      desc: '',
      ref: null as { blob: Blob; ref: RefImage; url: string } | null,
      prompt: '',
      promptDirty: false,
      clean: true,
      gridSize: 0,
      bg: true,
      tol: 48,
      limit: true,
      colors: STYLES[1].colors,
      scale: 4,
    };
    let controller: AbortController | null = null;
    let current: Current | null = null;
    let processed: ImageData | null = null;
    let gridCache: { key: string; g: Grid | null; img: Px | null } | null = null;
    let history: (HistoryItem & { url: string })[] = [];

    const hasKey = () => (settings.provider === 'gemini' ? settings.geminiKey : settings.openaiKey).length > 0;

    // ---------- API 设置 ----------
    const apiFields = h('div', { class: 'group' });
    const guide = h('div', { class: 'aig-note aig-guide' });
    function renderApi() {
      apiFields.replaceChildren();
      if (settings.provider === 'gemini') {
        apiFields.append(
          passwordField('Gemini API Key', settings.geminiKey, (v) => { settings.geminiKey = v; saveSettings(settings); syncKey(); }, '粘贴 AIza 开头的 Key'),
          textField('模型名（可改）', settings.geminiModel, (v) => { settings.geminiModel = v; saveSettings(settings); }, GEMINI_DEFAULT_MODEL, GEMINI_MODELS),
        );
      } else {
        apiFields.append(
          passwordField('API Key', settings.openaiKey, (v) => { settings.openaiKey = v; saveSettings(settings); syncKey(); }, 'sk-...'),
          textField('Base URL（可填中转地址）', settings.openaiBase, (v) => { settings.openaiBase = v; saveSettings(settings); }, OPENAI_DEFAULT_BASE),
          textField('模型名（可改）', settings.openaiModel, (v) => { settings.openaiModel = v; saveSettings(settings); }, OPENAI_DEFAULT_MODEL, OPENAI_MODELS),
        );
      }
      syncKey();
    }
    function syncKey() {
      guide.classList.toggle('aig-hide', hasKey());
      guide.innerHTML = (settings.provider === 'gemini'
        ? '还没有 Key？到 <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio</a> 用 Google 账号创建。注意：Gemini 接口的免费额度<b>不含图像模型</b>，出图要开通结算、按张计费；Google AI Pro / Ultra 订阅每月附带的 Cloud 额度可以抵扣。'
        : '还没有 Key？到 <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">OpenAI 平台</a> 创建。接口和 ChatGPT 订阅<b>分开计费</b>，需账户有余额，部分图像模型还要求完成组织验证。也可以填兼容 OpenAI 图像接口的中转服务地址和 Key。')
        + '<br><b>只有 ChatGPT / Gemini 订阅？</b>不用 Key，用下方「用订阅出图」。';
    }
    const providerSel = select('服务商', [['gemini', 'Google Gemini'], ['openai', 'OpenAI 兼容接口']], settings.provider, (v) => {
      settings.provider = v as Provider; saveSettings(settings); renderApi();
    });
    const privacy = h('div', { class: 'aig-note', html: 'Key <b>只保存在本机浏览器</b>（localStorage），生成时由你的浏览器<b>直接请求服务商</b>，不经过 PixelForge 的任何服务器。公用电脑用完请点「清除 Key」。' });
    const clearKeyBtn = button('清除 Key', () => {
      if (settings.provider === 'gemini') settings.geminiKey = ''; else settings.openaiKey = '';
      saveSettings(settings); renderApi(); toast('已清除本机保存的 Key');
    }, 'ghost');
    renderApi();

    // ---------- 素材描述 ----------
    const promptBox = h('textarea', { class: 'input aig-prompt', rows: 9, spellcheck: 'false' });
    promptBox.addEventListener('input', () => { st.prompt = promptBox.value; st.promptDirty = true; resetPromptBtn.classList.remove('aig-hide'); });
    const resetPromptBtn = button('恢复自动生成的提示词', () => { st.promptDirty = false; refreshPrompt(); }, 'ghost');
    resetPromptBtn.classList.add('aig-hide');
    function refreshPrompt() {
      if (st.promptDirty) return;
      st.prompt = buildPrompt({ presetId: st.preset, styleId: st.style, desc: st.desc, hasRef: !!st.ref });
      promptBox.value = st.prompt;
      resetPromptBtn.classList.add('aig-hide');
    }

    const descBox = h('textarea', { class: 'input aig-desc', rows: 3, placeholder: '例：戴红色兜帽的小骑士，手持短剑' });
    descBox.addEventListener('input', () => { st.desc = descBox.value; refreshPrompt(); });

    const limitSlider = slider('颜色数', { min: 2, max: 64, value: st.colors, onInput: (v) => { st.colors = v; rerender(); } });
    // 地形瓦片、场景背景铺满画面、没有纯色底，去背会把整张图抠空，切换素材类型时跟着开关
    const bgCheck = checkbox('去背（取四角背景色；品红底连被主体围住的也删）', st.bg, (v) => { st.bg = v; rerender(); });
    const presetSel = select('素材类型', PRESETS.map((p) => [p.id, p.label] as [string, string]), st.preset, (v) => {
      st.preset = v;
      st.bg = PRESETS.find((p) => p.id === v)?.solidBg ?? st.bg;
      const input = bgCheck.querySelector('input');
      if (input) input.checked = st.bg;
      refreshPrompt(); rerender();
    });
    const styleSel = select('风格', STYLES.map((s) => [s.id, s.label] as [string, string]), st.style, (v) => {
      st.style = v;
      st.colors = STYLES.find((s) => s.id === v)?.colors ?? st.colors;
      const input = limitSlider.querySelector('input'); const val = limitSlider.querySelector('.field-val');
      if (input) input.value = String(st.colors);
      if (val) val.textContent = String(st.colors);
      refreshPrompt(); rerender();
    });

    const refView = h('div', { class: 'aig-ref aig-hide' });
    function renderRef() {
      refView.replaceChildren();
      refView.classList.toggle('aig-hide', !st.ref);
      if (!st.ref) return;
      refView.append(h('img', { src: st.ref.url, alt: '参考图' }), h('span', {}, '已添加参考图，会随提示词一起发送'), button('移除', () => { st.ref = null; renderRef(); refreshPrompt(); }, 'ghost'));
    }
    const refDrop = dropZone('参考图（可选，1 张）：例如让 AI 照着这个角色出行走图', 'image/*', async (files) => {
      try {
        const r = await prepareRef(files[0]);
        if (!alive) return;
        st.ref = { ...r, url: objUrl(r.blob) };
        renderRef(); refreshPrompt();
      } catch (e) {
        toast(`参考图读取失败：${(e as Error).message}`, 'error');
      }
    });

    const genBtn = button('生成', () => void generate());
    const cancelBtn = button('取消', () => controller?.abort(), 'ghost');
    cancelBtn.classList.add('aig-hide');

    // ---------- 用订阅出图：复制提示词到 ChatGPT / Gemini，生成后上传回来 ----------
    const copyBtn = button('复制提示词', async () => {
      if (!st.desc.trim() && !st.promptDirty) { toast('先写一句描述，告诉 AI 要画什么', 'error'); return; }
      const text = `Generate one image based on the following description.\n\n${promptBox.value.trim()}`;
      try {
        await navigator.clipboard.writeText(text);
        toast('已复制，粘贴到 ChatGPT 或 Gemini 里生成');
      } catch {
        promptBox.focus(); promptBox.select();
        toast('浏览器不让自动复制，已选中提示词，请按 Ctrl/⌘+C', 'error');
      }
    }, 'ghost');
    const uploadDrop = dropZone('上传 AI 图：把生成好的图片拖到这里', 'image/*', async (files) => {
      const f = files[0];
      try {
        const raw = await fileToImageData(f);
        if (!alive) return;
        const id = Date.now().toString(36);
        const label = `上传：${f.name}`;
        const url = objUrl(f);
        current = { raw, blob: f, label, text: '', id, url };
        setStatus('info', `已载入 ${f.name}（${raw.width}×${raw.height}）`);
        rerender();
        const item: HistoryItem = { id, time: Date.now(), label, prompt: promptBox.value, blob: f };
        history.unshift({ ...item, url });
        renderHistory();
        void addHistory(item);
      } catch {
        toast('图片读取失败，请换一张试试', 'error');
      }
    });

    // ---------- 后处理 ----------
    const gridSel = select('像素格大小', [['0', '自动检测'], ...GRID_SIZES.map((s) => [String(s), `${s} px`] as [string, string])], '0', (v) => { st.gridSize = Number(v); rerender(); });
    const tolSlider = slider('去背容差', { min: 0, max: 160, value: st.tol, onInput: (v) => { st.tol = v; rerender(); } });

    side.append(
      group('接口设置', providerSel, apiFields, privacy, guide, h('div', { class: 'row' }, clearKeyBtn)),
      group('素材', presetSel, styleSel, h('label', { class: 'field' }, h('span', { class: 'field-label' }, '描述（中文或英文）'), descBox), refDrop, refView),
      group('最终发送的提示词（可编辑）', promptBox, h('div', { class: 'row' }, resetPromptBtn)),
      h('div', { class: 'row' }, genBtn, cancelBtn),
      group('用订阅出图（不需要 Key）',
        h('div', { class: 'aig-note', html: '① 写好描述后点「复制提示词」<br>② 粘贴到 ChatGPT 或 Gemini 里生成，下载图片<br>③ 拖到下面，照样自动转干净像素、去背、限色' }),
        h('div', { class: 'row' }, copyBtn), uploadDrop),
      group('后处理',
        checkbox('转成干净像素（检测伪像素格并缩回真实尺寸）', st.clean, (v) => { st.clean = v; rerender(); }), gridSel,
        bgCheck, tolSlider,
        checkbox('限色（自动提取调色板；Game Boy 风格用 4 色绿）', st.limit, (v) => { st.limit = v; rerender(); }), limitSlider,
      ),
    );
    refreshPrompt();

    // ---------- 结果区 ----------
    const status = h('div', { class: 'aig-status aig-hide' });
    const result = h('div', { class: 'group' });
    const histWrap = h('div', { class: 'aig-hist' });
    const histGroup = group('生成历史（本机保存最近 20 条，点击回看）', histWrap,
      h('div', { class: 'row' }, button('清空历史', async () => {
        await clearHistory();
        for (const it of history) { URL.revokeObjectURL(it.url); urls.delete(it.url); }
        history = []; renderHistory();
      }, 'ghost')));
    main.append(status, result, histGroup);

    function setStatus(kind: 'busy' | 'err' | 'info' | 'none', msg = '') {
      status.className = `aig-status ${kind === 'none' ? 'aig-hide' : kind === 'info' ? '' : kind}`;
      status.replaceChildren(...(kind === 'busy' ? [h('span', { class: 'aig-spin' })] : []), msg);
    }

    function process(raw: ImageData): { img: ImageData; info: string } {
      let cur: Px = raw;
      let info = '';
      if (st.clean) {
        // 检测格子较慢（1024 图约百毫秒），拖滑块时复用同一张图的结果
        const key = `${current?.id}|${st.gridSize}`;
        if (gridCache?.key !== key) {
          const g = st.gridSize ? gridForSize(raw, st.gridSize) : detectGrid(raw)?.grid ?? null;
          gridCache = { key, g, img: g ? sampleGrid(raw, g, 'mode') : null };
        }
        const { g } = gridCache;
        if (g && gridCache.img) {
          cur = gridCache.img;
          info = `${st.gridSize ? '手动' : '检测到'}像素格 <b>${fmt(g.px)}×${fmt(g.py)}</b>，缩回 <b>${cur.width}×${cur.height}</b> 像素`;
        } else {
          info = '未检测到规律的像素格，保留原尺寸。可在「像素格大小」里手动指定。';
        }
      }
      if (st.bg) cur = removeBackground(cur, st.tol);
      let img = toImageData(cur);
      if (st.limit) {
        const pal = st.style === 'gb' ? PALETTES['Game Boy'] : extractPalette(img, st.colors);
        img = applyPalette(img, pal);
        info += `${info ? '；' : ''}限色 <b>${pal.length}</b> 色`;
      }
      return { img, info: info || '未做后处理' };
    }

    function rerender() {
      result.replaceChildren();
      processed = null;
      if (!current) {
        result.append(empty(hasKey()
          ? '选好素材类型、写下描述，点「生成」。'
          : '有 API Key：填入左侧「接口设置」后点「生成」。只有 ChatGPT / Gemini 订阅：写好描述点「复制提示词」，到 ChatGPT 或 Gemini 里生成，再把图拖进左侧「上传 AI 图」。'));
        return;
      }
      const { img, info } = process(current.raw);
      processed = img;
      const rawFig = h('figure', { class: 'preview aig-raw' }, h('img', { src: current.url, alt: 'AI 原图' }), h('figcaption', {}, `AI 原图 ${current.raw.width}×${current.raw.height}`));
      const zoom = autoZoom(img.width, img.height, 360);
      const scaleSel = select('导出倍数', ['1', '2', '4', '8', '16'].map((s) => [s, s === '1' ? '原尺寸' : `${s}×`] as [string, string]), String(st.scale), (v) => { st.scale = Number(v); });
      result.append(
        h('div', { class: 'aig-compare' }, rawFig, preview(img, zoom, `处理后 ${img.width}×${img.height}（预览 ${zoom}× 最近邻放大）`)),
        h('div', { class: 'aig-info', html: info }),
        ...(current.text ? [h('div', { class: 'aig-text' }, `模型附带文字：${current.text.slice(0, 300)}`)] : []),
        h('div', { class: 'row' },
          scaleSel,
          button('导出处理后 PNG', () => processed && downloadPng(processed, `ai-${current?.id ?? 'img'}-${processed.width}x${processed.height}${st.scale > 1 ? `@${st.scale}x` : ''}.png`, st.scale)),
          button('导出 AI 原图', () => current && downloadBlob(current.blob, `ai-${current.id}-raw.png`), 'ghost'),
        ),
      );
    }

    function renderHistory() {
      histWrap.replaceChildren();
      if (!history.length) { histWrap.append(h('div', { class: 'aig-text' }, '还没有生成记录')); return; }
      for (const it of history) {
        const b = h('button', { title: `${new Date(it.time).toLocaleString()}\n${it.label}`, class: current?.id === it.id ? 'on' : undefined, onclick: () => void openHistory(it) }, h('img', { src: it.url, alt: it.label }));
        histWrap.append(b);
      }
    }

    async function openHistory(it: HistoryItem & { url: string }) {
      try {
        const raw = await fileToImageData(it.blob);
        if (!alive) return;
        current = { raw, blob: it.blob, label: it.label, text: '', id: it.id, url: it.url };
        setStatus('none'); rerender(); renderHistory();
      } catch {
        toast('这条记录的图片已损坏，无法打开', 'error');
      }
    }

    async function generate() {
      if (controller) return;
      if (!hasKey()) {
        setStatus('err', '还没有填 API Key。请在左侧「接口设置」里填入；只有 ChatGPT / Gemini 订阅的话，用「复制提示词」到订阅里生成，再上传图片。');
        return;
      }
      const prompt = promptBox.value.trim();
      if (!prompt) { setStatus('err', '提示词是空的'); return; }
      if (!st.desc.trim() && !st.promptDirty) { setStatus('err', '先写一句描述，告诉 AI 要画什么'); return; }

      controller = new AbortController();
      const signal = controller.signal;
      genBtn.disabled = true; cancelBtn.classList.remove('aig-hide');
      const t0 = Date.now();
      setStatus('busy', '正在生成，通常需要 10–60 秒…');
      const tick = setInterval(() => setStatus('busy', `正在生成…已等待 ${Math.round((Date.now() - t0) / 1000)} 秒`), 1000);
      const preset = PRESETS.find((p) => p.id === st.preset) ?? PRESETS[0];
      const provider = settings.provider;
      try {
        let res: Response;
        if (provider === 'gemini') {
          const spec = buildGeminiRequest({ apiKey: settings.geminiKey, model: settings.geminiModel, prompt, ref: st.ref?.ref, aspectRatio: preset.aspect });
          res = await fetch(spec.url, { method: 'POST', headers: spec.headers, body: JSON.stringify(spec.json), signal });
        } else {
          const spec = buildOpenAIRequest({ apiKey: settings.openaiKey, baseURL: settings.openaiBase, model: settings.openaiModel, prompt, size: preset.openaiSize, hasRef: !!st.ref });
          let body: BodyInit;
          if (spec.form) {
            const fd = new FormData();
            for (const [k, v] of Object.entries(spec.form)) {
              if (v === 'ref-image' && st.ref) fd.append(k, st.ref.blob, 'reference.png');
              else fd.append(k, v);
            }
            body = fd;
          } else {
            body = JSON.stringify(spec.json);
          }
          res = await fetch(spec.url, { method: 'POST', headers: spec.headers, body, signal });
        }
        const text = await res.text();
        let data: unknown = text;
        try { data = JSON.parse(text); } catch { /* 非 JSON（如中转返回 HTML 错误页） */ }
        if (!res.ok) throw new Error(describeHttpError(provider, res.status, data));
        if (typeof data === 'string') throw new Error(`服务商返回的不是 JSON：${data.slice(0, 120)}`);
        const parsed: ParseResult = provider === 'gemini' ? parseGeminiResponse(data) : parseOpenAIResponse(data);
        if (!parsed.ok) throw new Error(parsed.message);
        const first = parsed.images[0];
        const blob = base64ToBlob(first.base64, first.mime);
        let raw: ImageData;
        try { raw = await fileToImageData(blob); } catch { throw new Error('返回的图片数据无法解码'); }
        if (!alive) return;
        const id = Date.now().toString(36);
        const label = `${preset.label}：${st.desc.trim() || '自定义提示词'}`;
        const url = objUrl(blob);
        current = { raw, blob, label, text: parsed.text, id, url };
        setStatus('info', `生成完成，用时 ${Math.round((Date.now() - t0) / 1000)} 秒`);
        rerender();
        const item: HistoryItem = { id, time: Date.now(), label, prompt, blob };
        history.unshift({ ...item, url });
        renderHistory();
        void addHistory(item);
      } catch (e) {
        if (!alive) return;
        const err = e as Error;
        if (err.name === 'AbortError') setStatus('info', '已取消本次生成');
        else if (err instanceof TypeError) {
          // OpenAI 官方图片接口在 Key 无效（401）时不带跨域头，浏览器只能看到「Failed to fetch」
          const official = provider === 'openai' && /(^|\/\/)api\.openai\.com/.test(settings.openaiBase || 'https://api.openai.com');
          setStatus('err', `网络请求失败：连不上服务商。可能是网络不通、需要代理，或${provider === 'openai' ? '中转地址填错 / 该地址不允许浏览器跨域（CORS）' : '当前网络无法访问 Google 服务'}。${official ? '用官方 OpenAI 接口时，Key 填错也会显示成这个错误，请先核对 Key。' : ''}（${err.message}）`);
        } else setStatus('err', err.message);
      } finally {
        clearInterval(tick);
        controller = null;
        if (alive) { genBtn.disabled = false; cancelBtn.classList.add('aig-hide'); }
      }
    }

    rerender();
    renderHistory();
    void loadHistory().then((items) => {
      if (!alive || !items.length) return;
      const known = new Set(history.map((x) => x.id));
      history = [...history, ...items.filter((x) => !known.has(x.id)).map((x) => ({ ...x, url: objUrl(x.blob) }))];
      renderHistory();
    });

    return () => {
      alive = false;
      controller?.abort();
      for (const u of urls) URL.revokeObjectURL(u);
      urls.clear();
    };
  },
};
export default tool;
