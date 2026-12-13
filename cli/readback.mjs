// 伪像素大图 → 1 倍像素：去背 → 识别像素格 → 每格取色读回 →（可选）限色 → 补描边 → 裁边。
// 像素格在原图（带底色）上识别和对齐，和网站一致：去背后留下的半截模糊边会在非格线处制造假边缘，把格子大小带偏。
// 命令行和 game-line 的美术工位共用这一个流程；每一步只调用 src/ 里网站也在用的纯函数。
import * as pf from './api.mjs';

const r2 = (v) => Math.round(v * 100) / 100;

/** 找出精灵后，按格子大小留一圈边再裁，给偏移对齐留出背景。 */
function cropWithPad(img, b, pad) {
  return pf.cropImage(img, b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
}

/**
 * @param {ImageData} img 原图
 * @param {object} o
 * @param {number} [o.cell]   手动指定像素格大小（原图像素）；不给就自动识别
 * @param {'auto'|'none'} [o.bg] auto：从四角取底色去背（品红底全图去除）；none：不去背
 * @param {number} [o.tol]    去背容差（RGB 欧氏距离）
 * @param {boolean} [o.split] 姿势表 / 精灵表：先找出每个精灵，用同一个格子大小分别读回（各自对齐偏移）
 * @param {number} [o.colors] 限色上限；0 或不给不限色。多帧共用一套调色板
 * @param {boolean} [o.outline] 补描边（把缺描边处涂成最暗色）
 * @returns {{ ok: boolean, error?: string, grid?: object, frames: ImageData[], boxes?: object[], colors?: number, steps: string[] }}
 */
export function readback(img, o = {}) {
  const steps = [];
  const tol = o.tol ?? 48;
  let src = img;
  if ((o.bg ?? 'auto') === 'auto') {
    const corner = [img.data[0], img.data[1], img.data[2], img.data[3]];
    src = pf.toImageData(pf.removeBackground(img, tol));
    const cleared = pf.alphaStats(img).transparent, now = pf.alphaStats(src).transparent;
    steps.push(`remove background: corner color ${pf.rgbToHex(corner.slice(0, 3))}${corner[3] < 128 ? ' (already transparent)' : ''}, tol ${tol}, ${now - cleared} px cleared`);
  }

  let boxes = null, crops = [src], rawCrops = [img];
  if (o.split) {
    boxes = pf.findSprites(src, 2, Math.max(8, Math.round(Math.min(src.width, src.height) / 64)));
    if (!boxes.length) return { ok: false, error: 'no sprite found after background removal (is the background a flat color?)', frames: [], steps };
    const pad = Math.max(4, Math.round(Math.min(...boxes.map((b) => Math.min(b.w, b.h))) * 0.08));
    crops = boxes.map((b) => cropWithPad(src, b, pad));
    rawCrops = boxes.map((b) => cropWithPad(img, b, pad));
    steps.push(`split: ${boxes.length} sprite(s) found by empty rows/columns: ${boxes.map((b) => `${b.w}x${b.h}@${b.x},${b.y}`).join(' ')}`);
  }

  let cell = o.cell, confidence = null, perCrop = [];
  if (!cell) {
    perCrop = rawCrops.map((c) => pf.detectGrid(c));
    const found = perCrop.filter(Boolean);
    if (!found.length) {
      return { ok: false, error: 'no regular pixel grid detected', frames: [], boxes, steps, grid: { cell: null, confidence: 0 } };
    }
    // 同一张图（或同一张表的各个姿势）用同一个格子大小：取各块识别结果的中位数
    const ps = found.map((d) => d.grid.px).sort((a, b) => a - b);
    cell = ps[ps.length >> 1];
    const cs = found.map((d) => d.confidence).sort((a, b) => a - b);
    confidence = cs[cs.length >> 1];
    steps.push(`detect grid: cell ${r2(cell)} px, confidence ${r2(confidence)}${crops.length > 1 ? ` (median of ${found.length}/${crops.length} sprites: ${perCrop.map((d) => (d ? `${r2(d.grid.px)}@${r2(d.confidence)}` : 'none')).join(' ')})` : ''}`);
  } else {
    steps.push(`grid: cell ${cell} px given by --cell (offset still auto-aligned to edges)`);
  }

  const grids = rawCrops.map((c) => pf.gridForSize(c, cell));
  let frames = crops.map((c, i) => pf.trimTransparent(pf.sampleGrid(c, grids[i], 'mode')).img);
  steps.push(`sample: mode color per cell → ${frames.map((f) => `${f.width}x${f.height}`).join(' ')} (trimmed), ${pf.countColors(pf.packSheet(frames, frames.length))} colors`);

  let colors = pf.countColors(pf.packSheet(frames, frames.length));
  if (o.colors && colors > o.colors) {
    const sheet = pf.packSheet(frames, frames.length);
    // 感知距离平方 < 1200 算同一种颜色（与 despeckle 判「相近色」同一口径）：AI 图同一块颜色的噪声不占调色板位置。
    // 相近色聚类后不超过上限就直接用聚类结果；超过才用中位切分，两种都再用 k-means 微调。
    const clusters = pf.clusterColors(sheet, 1200);
    const init = clusters.length <= o.colors ? clusters : pf.extractPalette(sheet, o.colors);
    const pal = pf.refinePalette(sheet, init, 10, 1200);
    frames = frames.map((f) => pf.applyPalette(f, pal));
    colors = pf.countColors(pf.packSheet(frames, frames.length));
    steps.push(`quantize: ${clusters.length} color clusters (near-identical noise merged) → ${clusters.length <= o.colors ? 'used as palette' : 'median cut'} + k-means, shared by all frames, ${colors} colors (limit ${o.colors})`);
  }

  if (o.outline) {
    let added = 0, color = null;
    frames = frames.map((f) => {
      const padded = pf.cropImage(f, -1, -1, f.width + 2, f.height + 2);
      const r = pf.fixOutline(padded);
      added += r.added; color = r.color ?? color;
      return pf.trimTransparent(r.img).img;
    });
    steps.push(added ? `outline: ${added} px of darkest color ${pf.rgbToHex(color)} added outside light edge pixels` : 'outline: edge already dark, nothing added');
  }

  return {
    ok: true,
    grid: { cell: r2(cell), confidence: confidence === null ? null : r2(confidence), offset: grids.map((g) => [r2(g.ox), r2(g.oy)]), cells: grids.map((g) => [g.cols, g.rows]) },
    frames, boxes, colors, steps,
  };
}
