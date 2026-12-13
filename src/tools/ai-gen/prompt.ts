// 素材预设与风格 → 英文像素风提示词（纯函数）。

export interface Preset {
  id: string;
  label: string;
  /** 主体说明 + 视角 + 构图 */
  subject: string;
  view: string;
  size: string;
  /** 是否要求纯色背景（瓦片和场景铺满画面，不要） */
  solidBg: boolean;
  /** OpenAI size 参数 */
  openaiSize: string;
  /** Gemini imageConfig.aspectRatio */
  aspect: string;
  /** 有参考图时追加的说明 */
  refHint: string;
}

export const PRESETS: Preset[] = [
  {
    id: 'portrait', label: '角色立绘',
    subject: 'a single full-body game character, centered, standing pose',
    view: 'front view', size: 'designed at 64x64 pixels', solidBg: true, openaiSize: '1024x1024', aspect: '1:1',
    refHint: 'Keep the exact same character design, outfit and colors as the attached reference image.',
  },
  {
    id: 'walk', label: '行走精灵表（4 方向）',
    subject: 'a character walking animation sprite sheet laid out as a 4x4 grid: row 1 facing down, row 2 facing left, row 3 facing right, row 4 facing up; 4 walk-cycle frames per row; same character in every frame, evenly spaced, frames not overlapping',
    view: 'top-down 3/4 RPG view', size: 'each frame 32x32 pixels', solidBg: true, openaiSize: '1024x1024', aspect: '1:1',
    refHint: 'Use the character in the attached reference image; keep the same design, outfit and colors in every frame.',
  },
  {
    id: 'item', label: '道具图标',
    subject: 'a single game item icon, centered, filling most of the canvas, with a dark 1-pixel outline',
    view: 'front view, slight 3/4 angle', size: '32x32 pixels', solidBg: true, openaiSize: '1024x1024', aspect: '1:1',
    refHint: 'Follow the shape and colors of the attached reference image.',
  },
  {
    id: 'tile', label: '地形瓦片',
    subject: 'a seamless tileable terrain tile that fills the whole canvas edge to edge, no border, no objects cut off',
    view: 'top-down view', size: '32x32 pixels', solidBg: false, openaiSize: '1024x1024', aspect: '1:1',
    refHint: 'Match the material and colors of the attached reference image.',
  },
  {
    id: 'scene', label: '场景背景',
    subject: 'a game background scene, full composition, layered depth suitable for parallax',
    view: 'side view', size: '320x180 pixels', solidBg: false, openaiSize: '1536x1024', aspect: '16:9',
    refHint: 'Match the mood, palette and layout of the attached reference image.',
  },
  {
    id: 'fx', label: '特效序列帧',
    subject: 'a visual effect animation sprite sheet: one horizontal row of 6 frames showing the effect from start to end, evenly spaced, frames not overlapping',
    view: 'side view', size: 'each frame 32x32 pixels', solidBg: true, openaiSize: '1536x1024', aspect: '3:2',
    refHint: 'Match the shape and colors of the effect in the attached reference image.',
  },
  {
    id: 'button', label: 'UI 按钮',
    subject: 'a game UI button in three states side by side in one row: normal, hover, pressed; rectangular with a clear border and bevel, no text',
    view: 'front view, flat', size: 'each button 48x16 pixels', solidBg: true, openaiSize: '1536x1024', aspect: '3:2',
    refHint: 'Match the frame style and colors of the attached reference image.',
  },
];

export interface Style {
  id: string;
  label: string;
  text: string;
  /** 默认限色数量 */
  colors: number;
}

export const STYLES: Style[] = [
  { id: '8bit', label: '8-bit（FC/NES）', text: '8-bit NES era style, very limited palette of at most 16 colors, chunky simple shapes', colors: 16 },
  { id: '16bit', label: '16-bit（SNES）', text: '16-bit SNES era style, palette of at most 32 colors, careful pixel shading', colors: 32 },
  { id: 'hd2d', label: 'HD-2D', text: 'HD-2D style detailed pixel art sprite, rich but limited palette of at most 48 colors, clean shading', colors: 48 },
  { id: 'gb', label: 'Game Boy 4 色', text: 'original Game Boy style, strictly only 4 shades of green: #0f380f, #306230, #8bac0f, #9bbc0f', colors: 4 },
];

/** 覆盖预设和风格里的个别字段（命令行按游戏规格出提示词时用）；extra 是追加在末尾的行。网站不传，输出不变。 */
export interface PromptOverrides {
  subject?: string;
  view?: string;
  size?: string;
  styleText?: string;
  extra?: string[];
}

export function buildPrompt(opts: { presetId: string; styleId: string; desc: string; hasRef: boolean; overrides?: PromptOverrides }): string {
  const o = opts.overrides ?? {};
  const base = PRESETS.find((x) => x.id === opts.presetId) ?? PRESETS[0];
  const p = { ...base, subject: o.subject ?? base.subject, view: o.view ?? base.view, size: o.size ?? base.size };
  const baseStyle = STYLES.find((x) => x.id === opts.styleId) ?? STYLES[1];
  const s = { ...baseStyle, text: o.styleText ?? baseStyle.text };
  const desc = opts.desc.trim() || '(describe the subject here)';
  const bg = !p.solidBg
    ? ''
    : s.id === 'gb'
      ? 'Plain solid flat background using only the lightest palette green, no texture, no shadow on the background.'
      : 'Plain solid flat magenta (#FF00FF) background, completely uniform, no gradient, no ground shadow, so it can be keyed out easily.';
  return [
    `Pixel art, ${s.text}.`,
    `Subject: ${desc}.`,
    `Composition: ${p.subject}.`,
    `View: ${p.view}. Target resolution: ${p.size}, upscaled with nearest neighbor so every pixel is a crisp square on an exact uniform grid.`,
    bg,
    'Hard pixel edges, no anti-aliasing, no blur, no soft gradients, no noise, no text, no watermark.',
    opts.hasRef ? p.refHint : '',
    ...(o.extra ?? []),
  ].filter(Boolean).join('\n');
}
