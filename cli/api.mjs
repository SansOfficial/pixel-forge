// 在 Node 里直接用网站的同一份 TypeScript 源码（不复制算法、不需要先构建）：
// Node ≥ 22.18 原生去掉类型注解运行 .ts；这里补上 Vite 风格的无扩展名导入解析，再给浏览器的 ImageData 垫一个同构实现。
// 用法：const pf = await import('<pixel-forge>/cli/api.mjs'); pf.detectGrid(pf.readImage('a.png'))
import { registerHooks } from 'node:module';
import { readImage, writePng, decodePng, encodePng } from './png.mjs';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 18)) throw new Error(`pixel-forge CLI needs Node >= 22.18 (runs the .ts sources directly); found ${process.version}`);

registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.endsWith('.ts')) return next(spec + '.ts', ctx);
    return next(spec, ctx);
  },
});

if (typeof globalThis.ImageData === 'undefined') {
  globalThis.ImageData = class ImageData {
    constructor(a, b, c) {
      if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
      else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; }
      this.colorSpace = 'srgb';
    }
  };
}

const src = new URL('../src/', import.meta.url);
const pixel = await import(new URL('lib/pixel.ts', src).href);
const core = await import(new URL('tools/pixelate/core.ts', src).href);
const bg = await import(new URL('tools/ai-gen/background.ts', src).href);
const prompt = await import(new URL('tools/ai-gen/prompt.ts', src).href);

/** {width,height,data} → ImageData（removeBackground 返回的是普通对象）。 */
export const toImageData = (p) => (p instanceof ImageData ? p : new ImageData(new Uint8ClampedArray(p.data), p.width, p.height));
export const readImageData = (path) => toImageData(readImage(path));

/** 缩进 2 的 JSON，但只含数字/短字符串的数组写在一行里（[w, h]、坐标），方便人和 AI 读。 */
export function formatJson(o) {
  let s = JSON.stringify(o, null, 2), prev;
  do { prev = s; s = s.replace(/\[\s+([^\[\]{}"]*?|(?:\[[^\[\]{}"]*\],?\s*)+)\s+\]/g, (_, inner) => '[' + inner.replace(/\s*\n\s*/g, ' ').trim() + ']'); } while (s !== prev);
  return s;
}

export const {
  rgbToHex, hexToRgb, colorDist, scaleNearest, upscale, applyPalette, extractPalette, addOutline, trimTransparent, packSheet, sliceSheet,
  cropImage, paste, opaqueBounds, luma, alphaStats, isEdgePixel, outlineStats, isolatedPixels, relLuminance, meanRelLuminance, contrastRatio,
  colorSet, moveBand, fixOutline, refinePalette, clusterColors,
} = pixel;
export const { detectGrid, gridForSize, makeGrid, sampleGrid, despeckle, countColors, findSprites } = core;
export const { removeBackground } = bg;
export const { buildPrompt, PRESETS, STYLES } = prompt;
export { readImage, writePng, decodePng, encodePng };
