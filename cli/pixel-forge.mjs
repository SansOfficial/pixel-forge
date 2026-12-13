#!/usr/bin/env node
// PixelForge 命令行：不开浏览器，用网站同一份算法把 AI 伪像素大图读回 1 倍像素、统计像素图指标。
// 输出给人和 AI 读：结果一律是 stdout 上的 JSON（prompt 除外），出错时 JSON 里写明下一步。
import fs from 'node:fs';
import path from 'node:path';

const HELP = `pixel-forge — PixelForge command line (same algorithms as the website, no browser)

Usage:
  node cli/pixel-forge.mjs readback <image> [options]
      Background removal → pixel grid detection → one pixel per cell → (optional) color limit → (optional) outline fix → trim.
      Reads PNG natively; JPEG / WebP / GIF via ffmpeg.
      --out <dir>        write <dir>/<name>.png (1x) and <name>@<scale>x.png (preview); default: no files, JSON only
      --scale <n>        preview zoom, nearest neighbor (default 8)
      --cell <px>        force the grid cell size in source pixels (offset still auto-aligned); use when detection fails
      --split            pose sheet / sprite sheet: find each sprite by empty rows/columns, read all with ONE cell size
                         (median of per-sprite detection), each with its own offset. Writes <name>_<i>.png
      --colors <n>       limit colors (median cut + k-means, one palette shared by all sprites)
      --outline          paint the darkest color outside edge pixels that are not near-black (luma < 64)
      --bg auto|none     auto (default): key out the corner color (magenta keyed globally); none: keep background
      --tol <n>          background tolerance, RGB distance (default 48)
  node cli/pixel-forge.mjs stats <png>... [--ground <#hex>]
      Per image: size, opaque bbox, colors, semi-transparent px, outline near-black ratio, isolated single pixels,
      mean relative luminance (and contrast vs --ground). Same definitions as the art QA.
  node cli/pixel-forge.mjs prompt --desc "<subject>" [--preset portrait|walk|item|tile|scene|fx|button] [--style 8bit|16bit|hd2d|gb]
      Print the website's image-model prompt.
  node cli/pixel-forge.mjs upscale <png> --scale <n> --out <file>
      Nearest-neighbor zoom.
  node cli/pixel-forge.mjs help

Exit codes: 0 ok; 1 could not read back / bad input (JSON has "error" and "next"); 2 bad arguments.
Example:
  node cli/pixel-forge.mjs readback e2e/real/portrait-slime-gb.png --colors 9 --outline --out /tmp/pf
`;

function parseArgs(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const k = a.slice(2);
    if (['split', 'outline'].includes(k)) opt[k] = true;
    else if (i + 1 < argv.length) opt[k] = argv[++i];
    else usage(`option --${k} needs a value`);
  }
  return { pos, opt };
}

function usage(msg) {
  process.stderr.write(`error: ${msg}\nrun: node cli/pixel-forge.mjs help\n`);
  process.exit(2);
}

const num = (v, name, min = 0) => {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= min) usage(`--${name} must be a number > ${min}, got "${v}"`);
  return n;
};

let pf;
const out = (o) => process.stdout.write(pf.formatJson(o) + '\n');

const [cmd, ...rest] = process.argv.slice(2);
if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP); process.exit(0); }
const known = ['readback', 'stats', 'prompt', 'upscale'];
if (!known.includes(cmd)) usage(`unknown command "${cmd}"; commands: ${known.join(', ')}, help`);

pf = await import('./api.mjs');
const { pos, opt } = parseArgs(rest);

if (cmd === 'readback') {
  const file = pos[0];
  if (!file) usage('readback needs an image path, e.g. node cli/pixel-forge.mjs readback e2e/real/portrait-slime-gb.png');
  if (opt.bg && !['auto', 'none'].includes(opt.bg)) usage(`--bg must be auto or none, got "${opt.bg}"`);
  const scale = num(opt.scale, 'scale') ?? 8;
  let img;
  try { img = pf.readImageData(file); } catch (e) { out({ ok: false, input: file, error: e.message }); process.exit(1); }
  const { readback } = await import('./readback.mjs');
  const r = readback(img, { cell: num(opt.cell, 'cell', 1), split: !!opt.split, colors: num(opt.colors, 'colors'), outline: !!opt.outline, bg: opt.bg, tol: num(opt.tol, 'tol', -1) });
  const base = path.basename(file).replace(/\.[^.]+$/, '');
  const res = { ok: r.ok, input: file, source_size: [img.width, img.height], grid: r.grid, sprites: r.frames.map((f) => [f.width, f.height]), colors: r.colors, steps: r.steps };
  if (!r.ok) {
    res.error = r.error;
    res.next = opt.split
      ? [`the image may not be pixel art on a grid; if you know the design size, force the cell: --cell <sprite width in source px / sprite width in pixels>`]
      : [
          `if this is a sheet with several sprites drawn at different offsets: node cli/pixel-forge.mjs readback ${file} --split`,
          `if you know the design size (e.g. drawn at 64x64 on a ${img.width}px image): --cell ${(img.width / 64).toFixed(2)}`,
        ];
    out(res); process.exit(1);
  }
  if (opt.out) {
    fs.mkdirSync(opt.out, { recursive: true });
    res.files = [];
    r.frames.forEach((f, i) => {
      const n = r.frames.length > 1 ? `${base}_${i}` : base;
      const a = path.join(opt.out, `${n}.png`), b = path.join(opt.out, `${n}@${scale}x.png`);
      pf.writePng(a, f); pf.writePng(b, pf.upscale(f, scale));
      res.files.push(a, b);
    });
  }
  out(res);
} else if (cmd === 'stats') {
  if (!pos.length) usage('stats needs at least one PNG path');
  const ground = opt.ground ? pf.relLuminance(...pf.hexToRgb(opt.ground)) : null;
  const rows = pos.map((file) => {
    try {
      const img = pf.readImageData(file);
      const b = pf.opaqueBounds(img, 128), a = pf.alphaStats(img), o = pf.outlineStats(img), iso = pf.isolatedPixels(img);
      const lum = pf.meanRelLuminance(img);
      return {
        file, size: [img.width, img.height], bbox: b && [b.x, b.y, b.w, b.h], colors: pf.countColors(img), semi_transparent: a.semi,
        outline: { edge_px: o.edge, near_black: o.dark, ratio: +o.ratio.toFixed(3) },
        isolated: { count: iso.count, ratio: +iso.ratio.toFixed(3) },
        mean_rel_luminance: +lum.toFixed(4), ...(ground === null ? {} : { contrast_vs_ground: +pf.contrastRatio(lum, ground).toFixed(2) }),
      };
    } catch (e) { return { file, error: e.message }; }
  });
  out(rows);
  if (rows.some((r) => r.error)) process.exit(1);
} else if (cmd === 'prompt') {
  if (!opt.desc) usage('prompt needs --desc "<what to draw>"');
  if (opt.preset && !pf.PRESETS.some((p) => p.id === opt.preset)) usage(`--preset "${opt.preset}" unknown; one of ${pf.PRESETS.map((p) => p.id).join(', ')}`);
  if (opt.style && !pf.STYLES.some((s) => s.id === opt.style)) usage(`--style "${opt.style}" unknown; one of ${pf.STYLES.map((s) => s.id).join(', ')}`);
  process.stdout.write(pf.buildPrompt({ presetId: opt.preset ?? 'portrait', styleId: opt.style ?? '16bit', desc: opt.desc, hasRef: false }) + '\n');
} else if (cmd === 'upscale') {
  const scale = num(opt.scale, 'scale');
  if (!pos[0] || !scale || !opt.out) usage('upscale needs <png> --scale <n> --out <file>');
  const img = pf.readImageData(pos[0]);
  pf.writePng(opt.out, pf.upscale(img, scale));
  out({ ok: true, input: pos[0], output: opt.out, size: [img.width * scale, img.height * scale] });
}
