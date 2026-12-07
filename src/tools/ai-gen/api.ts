// AI 生图接口：请求构造与响应解析（纯函数，不依赖 DOM，可在 node 里自测）。
// 发请求、读文件等副作用在 ai-gen.ts 里做。

export type Provider = 'gemini' | 'openai';

export interface RefImage {
  mime: string;
  /** 不带 data: 前缀的 base64 */
  base64: string;
}

export interface HttpRequestSpec {
  url: string;
  headers: Record<string, string>;
  /** JSON 请求体；multipart 时为 undefined，改用 form */
  json?: unknown;
  /** multipart 字段；值为 'ref-image' 的字段由调用方替换成参考图文件 */
  form?: Record<string, string>;
}

/** 解析结果：成功给出 base64 图片；失败给出中文原因。 */
export type ParseResult =
  | { ok: true; images: { mime: string; base64: string }[]; text: string }
  | { ok: false; message: string };

// ---------------- Google Gemini ----------------
// 文档：https://ai.google.dev/gemini-api/docs/image-generation
// POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
// Header: x-goog-api-key；REST 请求体字段同时接受 snake_case（inline_data/mime_type）与 camelCase，
// 响应里固定是 camelCase（inlineData/mimeType）。
// 截至 2026-12：Google 新文档主推 Interactions API（/v1beta/interactions），generateContent 仍可用；
// gemini-2.5-flash-image 已标为 legacy/deprecated，Firebase 迁移指南给的替代是 gemini-3.1-flash-image。
// gemini-nano-banana-2.1 在 AI Studio 文档里只见于 Interactions API 示例，未核实能否走 generateContent。

export const GEMINI_DEFAULT_MODEL = 'gemini-3.1-flash-image';
export const GEMINI_MODELS = ['gemini-3.1-flash-image', 'gemini-3-pro-image', 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-2.1', 'gemini-2.5-flash-image'];

export function buildGeminiRequest(opts: { apiKey: string; model: string; prompt: string; ref?: RefImage; aspectRatio?: string }): HttpRequestSpec {
  const model = opts.model.trim() || GEMINI_DEFAULT_MODEL;
  const parts: unknown[] = [{ text: opts.prompt }];
  if (opts.ref) parts.push({ inline_data: { mime_type: opts.ref.mime, data: opts.ref.base64 } });
  const generationConfig: Record<string, unknown> = { responseModalities: ['TEXT', 'IMAGE'] };
  // imageConfig.aspectRatio：gemini-2.5-flash-image 起支持（如 "16:9"）。未在所有模型上核实，
  // 只在非 1:1 时才带，避免老模型/中转因未知字段报 400。
  if (opts.aspectRatio && opts.aspectRatio !== '1:1') generationConfig.imageConfig = { aspectRatio: opts.aspectRatio };
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': opts.apiKey.trim() },
    json: { contents: [{ role: 'user', parts }], generationConfig },
  };
}

// finishReason 取值（v1beta 的 FinishReason 枚举，部分）：STOP / MAX_TOKENS / SAFETY / RECITATION / OTHER /
// BLOCKLIST / PROHIBITED_CONTENT / SPII / IMAGE_SAFETY / IMAGE_PROHIBITED_CONTENT / IMAGE_OTHER / NO_IMAGE 等。
// 图像相关的几个值是较新加入的，名字以官方枚举为准；这里按前缀/关键词归类，不依赖完整列表。
const BLOCK_WORDS = ['SAFETY', 'PROHIBITED', 'BLOCKLIST', 'SPII', 'RECITATION'];

export function parseGeminiResponse(body: unknown): ParseResult {
  const b = body as {
    candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string }; inline_data?: { mime_type?: string; data?: string } }[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
    error?: { message?: string };
  } | null;
  if (!b || typeof b !== 'object') return { ok: false, message: '服务商返回的内容不是有效 JSON' };
  if (b.error) return { ok: false, message: `接口报错：${b.error.message ?? '未知错误'}` };
  if (b.promptFeedback?.blockReason) {
    return { ok: false, message: `提示词被 Gemini 内容审核拦截（${b.promptFeedback.blockReason}），请换个描述或去掉敏感内容` };
  }
  const cand = b.candidates?.[0];
  if (!cand) return { ok: false, message: 'Gemini 没有返回任何结果（candidates 为空）' };
  const images: { mime: string; base64: string }[] = [];
  let text = '';
  for (const p of cand.content?.parts ?? []) {
    const inl = p.inlineData ?? (p.inline_data ? { mimeType: p.inline_data.mime_type, data: p.inline_data.data } : undefined);
    if (inl?.data) images.push({ mime: inl.mimeType ?? 'image/png', base64: inl.data });
    else if (p.text) text += p.text;
  }
  if (images.length) return { ok: true, images, text };
  const fr = cand.finishReason ?? '';
  if (BLOCK_WORDS.some((w) => fr.includes(w))) {
    return { ok: false, message: `生成结果被 Gemini 内容审核拦截（${fr}），请调整描述后重试` };
  }
  const extra = text ? `；模型回复：「${text.slice(0, 200)}」` : '';
  return { ok: false, message: `Gemini 没有返回图片${fr && fr !== 'STOP' ? `（${fr}）` : ''}。可能是模型名不支持出图，或模型只回了文字${extra}` };
}

// ---------------- OpenAI 兼容 ----------------
// 文档：https://platform.openai.com/docs/api-reference/images
// 生成：POST {base}/v1/images/generations  JSON {model, prompt, n, size}
// 改图：POST {base}/v1/images/edits        multipart {model, prompt, image(文件), n, size}
// 返回：{ created, data: [{ b64_json, revised_prompt? }] }
// GPT image 系列固定返回 b64_json，不支持 response_format（官方标为「已退役模型的遗留参数」）；
// dall-e-2/3 默认返回 url，需显式 response_format=b64_json（中转可能还挂着这些老模型）。
// 截至 2026-12 官方 API 参考：gpt-image-1 已于 2026-10-23 下线；现行有 gpt-image-2.5/2.6 的 sunburst（精修）与 flare（快速）。
// 中转站可能仍把 gpt-image-1 映射到别的模型，所以模型名可改。

export const OPENAI_DEFAULT_MODEL = 'gpt-image-2.6-flare';
export const OPENAI_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-1-mini', 'gpt-image-1', 'dall-e-3'];
export const OPENAI_DEFAULT_BASE = 'https://api.openai.com';

/** 允许用户填 https://x.com、https://x.com/、https://x.com/v1，统一成不带 /v1 的根。 */
export function normalizeBase(base: string): string {
  let b = (base.trim() || OPENAI_DEFAULT_BASE).replace(/\/+$/, '');
  if (b.endsWith('/v1')) b = b.slice(0, -3);
  return b;
}

export function buildOpenAIRequest(opts: { apiKey: string; baseURL: string; model: string; prompt: string; size: string; hasRef: boolean }): HttpRequestSpec {
  const model = opts.model.trim() || OPENAI_DEFAULT_MODEL;
  const base = normalizeBase(opts.baseURL);
  const auth = { Authorization: `Bearer ${opts.apiKey.trim()}` };
  const fields: Record<string, string> = { model, prompt: opts.prompt, n: '1', size: opts.size };
  if (model.startsWith('dall-e')) fields.response_format = 'b64_json';
  if (opts.hasRef) {
    // multipart 的 Content-Type（含 boundary）由浏览器 fetch 自动生成，不能手写。
    // 单张图字段名用 image（官方单图示例 -F image=@x）；多张时官方示例用 image[]。
    return { url: `${base}/v1/images/edits`, headers: auth, form: { ...fields, image: 'ref-image' } };
  }
  const json: Record<string, unknown> = { ...fields, n: 1 };
  return { url: `${base}/v1/images/generations`, headers: { ...auth, 'Content-Type': 'application/json' }, json };
}

export function parseOpenAIResponse(body: unknown): ParseResult {
  const b = body as { data?: { b64_json?: string; url?: string; revised_prompt?: string }[]; error?: { message?: string; code?: string } } | null;
  if (!b || typeof b !== 'object') return { ok: false, message: '服务商返回的内容不是有效 JSON' };
  if (b.error) return { ok: false, message: `接口报错：${b.error.message ?? b.error.code ?? '未知错误'}` };
  const images = (b.data ?? []).filter((d) => d.b64_json).map((d) => ({ mime: 'image/png', base64: d.b64_json as string }));
  if (images.length) return { ok: true, images, text: b.data?.[0]?.revised_prompt ?? '' };
  if (b.data?.some((d) => d.url)) {
    return { ok: false, message: '接口返回的是图片链接而不是 base64，浏览器跨域取不到。请换用 GPT image 系列模型，或确认中转支持 response_format=b64_json' };
  }
  return { ok: false, message: '接口没有返回图片（data 为空）' };
}

// ---------------- HTTP 错误 → 中文原因 ----------------

/** 把非 2xx 响应翻译成用户能看懂的中文。body 是已解析的 JSON 或原始文本。 */
export function describeHttpError(provider: Provider, status: number, body: unknown): string {
  const err = (body && typeof body === 'object' ? (body as { error?: { message?: string; code?: string | number; status?: string; type?: string } }).error : undefined) ?? undefined;
  const raw = err?.message ?? (typeof body === 'string' ? body.slice(0, 200) : '');
  const code = String(err?.code ?? '') + ' ' + String(err?.status ?? '') + ' ' + String(err?.type ?? '');
  const lower = (raw + ' ' + code).toLowerCase();
  const tail = raw ? `（服务商原话：${raw}）` : '';
  const name = provider === 'gemini' ? 'Gemini' : 'OpenAI 接口';

  if (status === 401 || lower.includes('api key not valid') || lower.includes('invalid_api_key') || lower.includes('incorrect api key') || lower.includes('api_key_invalid')) {
    return `API Key 无效或已失效，请检查是否复制完整${tail}`;
  }
  if (lower.includes('moderation') || lower.includes('content_policy') || lower.includes('safety') || lower.includes('blocked')) {
    return `内容被 ${name} 的安全审核拒绝，请修改描述后重试${tail}`;
  }
  if (status === 403) return `没有权限调用该模型（Key 所在项目未开通、地区不支持或账号未验证）${tail}`;
  if (status === 404) return `找不到该模型或接口地址：模型名可能写错或已下线（可从输入框下拉里选新模型）${provider === 'openai' ? '，也请检查 Base URL' : ''}${tail}`;
  if (status === 429) return `请求太频繁或额度已用完（429），稍后再试或检查账户余额/配额${tail}`;
  if (status === 400) return `请求参数被拒绝（400），可能是模型不支持出图或尺寸参数不被接受${tail}`;
  if (status >= 500) return `${name} 服务端出错（${status}），稍后重试${tail}`;
  return `请求失败（HTTP ${status}）${tail}`;
}
