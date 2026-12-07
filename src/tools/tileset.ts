import type { Tool } from './types';
import { h, toolLayout, group, button, select, slider, checkbox, colorInput, downloadPng, downloadBlob, toast } from '../lib/ui';
import { hashSeed, imageDataToCanvas, packSheet, createCanvas, ctx2d } from '../lib/pixel';
import { TERRAINS, genTile, edgeNoise, isAnimated, terrainName, type Terrain } from './tileset/gen';
import { buildSet, setCols, BLOB_MASKS, BLOB_INDEX, BLOB_LOWER_INDEX, canonBlob, blobBits, cornerBits, wangId, N, NE, E, SE, S, SW, W, NW, type SetKind } from './tileset/autotile';

const CSS = `
.tileset-sec { display: flex; flex-direction: column; gap: 10px; }
.tileset-sec h3 { margin: 0; font-size: 15px; }
.tileset-hint { margin: 0; font-size: 12px; color: var(--ink-2); }
.tileset-thumbs { display: flex; flex-wrap: wrap; gap: 6px; }
.tileset-thumb { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel-2); cursor: pointer; font-size: 11px; color: var(--ink-2); }
.tileset-thumb.on { border-color: var(--accent); color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.tileset-thumb canvas { width: 32px; height: 32px; }
.tileset-pair { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.tileset-map { touch-action: none; cursor: crosshair; max-width: 100%; height: auto; }
.tileset-legend { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 2px 10px; font-size: 12px; color: var(--ink-2); max-height: 180px; overflow: auto; padding: 6px 8px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; }
.tileset-legend b { color: var(--accent); font-variant-numeric: tabular-nums; }
.tileset-seg { display: inline-flex; border: 1px solid var(--accent); border-radius: 4px; overflow: hidden; }
.tileset-seg button { font: inherit; font-size: 13px; padding: 4px 10px; border: 0; background: transparent; color: var(--accent); cursor: pointer; }
.tileset-seg button.on { background: var(--accent); color: var(--accent-ink); }
`;

const MAP_W = 20, MAP_H = 14;

const tool: Tool = {
  id: 'tileset',
  title: '瓦片地形生成',
  desc: '无缝地形瓦片与 16/47 格自动拼接瓦片集',
  icon: '▦',
  category: '生成',
  mount(root) {
    root.append(h('style', {}, CSS));
    const { side, main } = toolLayout(root);

    const st = {
      terrain: 'grass' as Terrain,
      size: 16,
      seed: 'pixel',
      density: 50,
      anim: true,
      colors: Object.fromEntries(TERRAINS.map((t) => [t.id, t.color])) as Record<Terrain, string>,
      upper: 'grass' as Terrain,
      lower: 'dirt' as Terrain,
      kind: '16' as SetKind,
      labels: true,
      scale: 1,
      brush: 1 as 0 | 1,
      frame: 0,
    };
    // 地图数据：16 格模式按顶点（21x15），47 格模式按格子（20x14）。
    let verts = new Uint8Array((MAP_W + 1) * (MAP_H + 1));
    let cells = new Uint8Array(MAP_W * MAP_H);
    const seedNum = () => hashSeed(st.seed);
    const dens = () => st.density / 100;

    // 生成缓存
    let tileFrames: ImageData[] = [];
    let setFrames: ImageData[][] = [];

    function regenTile() {
      const n = st.anim && isAnimated(st.terrain) ? 4 : 1;
      tileFrames = Array.from({ length: n }, (_, f) => genTile(st.terrain, st.size, seedNum(), dens(), st.colors[st.terrain], f));
    }
    function regenSet() {
      const animU = st.anim && isAnimated(st.upper), animL = st.anim && isAnimated(st.lower);
      const n = animU || animL ? 4 : 1;
      const en = edgeNoise(st.size, seedNum());
      setFrames = Array.from({ length: n }, (_, f) => {
        const up = genTile(st.upper, st.size, seedNum(), dens(), st.colors[st.upper], animU ? f : 0);
        const low = genTile(st.lower, st.size, seedNum() + 1, dens(), st.colors[st.lower], animL ? f : 0);
        return buildSet(st.kind, up, low, en, st.size);
      });
    }

    // ---------- 侧栏 ----------
    const terrainOpts = TERRAINS.map((t) => [t.id, t.name] as [string, string]);
    const colorSlot = h('div', {});
    function renderColor() {
      colorSlot.replaceChildren(
        colorInput(`${terrainName(st.terrain)} 主色`, st.colors[st.terrain], (v) => { st.colors[st.terrain] = v; refreshAll(); }),
      );
    }
    const terrainSel = h('div', {});
    function renderTerrainSel() {
      terrainSel.replaceChildren(select('地形类型', terrainOpts, st.terrain, (v) => { st.terrain = v as Terrain; renderColor(); renderThumbs(); refreshTile(); }));
    }
    const seedInput = h('input', { type: 'text', value: st.seed });
    seedInput.addEventListener('input', () => { st.seed = seedInput.value; refreshAll(); });

    side.append(
      group('地形',
        terrainSel,
        colorSlot,
        h('div', { class: 'row' },
          button('恢复默认配色', () => { st.colors[st.terrain] = TERRAINS.find((t) => t.id === st.terrain)!.color; renderColor(); refreshAll(); }, 'ghost'),
        ),
      ),
      group('参数',
        select('瓦片尺寸', [['16', '16 × 16'], ['32', '32 × 32']], String(st.size), (v) => { st.size = Number(v); refreshAll(); }),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, '种子'), seedInput),
        h('div', { class: 'row' }, button('随机种子', () => { st.seed = Math.random().toString(36).slice(2, 8); seedInput.value = st.seed; refreshAll(); }, 'ghost')),
        slider('细节密度', { min: 0, max: 100, value: st.density, onInput: (v) => { st.density = v; refreshAll(); } }),
        checkbox('水面/岩浆 4 帧动画', st.anim, (v) => { st.anim = v; refreshAll(); }),
      ),
      group('自动拼接',
        select('上层地形（覆盖）', terrainOpts, st.upper, (v) => { st.upper = v as Terrain; refreshSet(); }),
        select('下层地形（底）', terrainOpts, st.lower, (v) => { st.lower = v as Terrain; refreshSet(); }),
        select('瓦片集类型', [['16', '16 格（4 角掩码）'], ['47', '47 格 blob（8 邻接）']], st.kind, (v) => { st.kind = v as SetKind; refreshSet(); }),
        checkbox('瓦片集上显示掩码编号', st.labels, (v) => { st.labels = v; drawSet(); }),
      ),
      group('导出',
        select('放大倍数', [['1', '1×'], ['2', '2×'], ['4', '4×'], ['8', '8×']], '1', (v) => { st.scale = Number(v); }),
        h('div', { class: 'row' },
          button('瓦片集 PNG', exportSet),
          button('Tiled .tsx', exportTsx, 'ghost'),
        ),
        h('div', { class: 'row' },
          button('单瓦片 PNG', exportTile, 'ghost'),
          button('全部地形 PNG', exportAll, 'ghost'),
        ),
        h('p', { class: 'tileset-hint' }, '.tsx 引用同名瓦片集 PNG，两个文件放同一目录即可在 Tiled 中使用（含 Wang 自动拼接规则）。动画地形导出单瓦片时输出 4 帧横条。'),
      ),
    );

    // ---------- 主区：单瓦片 ----------
    const thumbs = h('div', { class: 'tileset-thumbs' });
    const tileCv = createCanvas(16, 16); tileCv.className = 'pix';
    const tiledCv = createCanvas(96, 96); tiledCv.className = 'pix';
    main.append(h('div', { class: 'tileset-sec' },
      h('h3', {}, '单瓦片与 6×6 平铺'),
      thumbs,
      h('div', { class: 'tileset-pair' },
        h('figure', { class: 'preview' }, h('div', { class: 'checker' }, tileCv), h('figcaption', {}, '单瓦片')),
        h('figure', { class: 'preview' }, h('div', { class: 'checker' }, tiledCv), h('figcaption', {}, '6×6 平铺：看不到接缝即为无缝')),
      ),
    ));

    function renderThumbs() {
      thumbs.replaceChildren(...TERRAINS.map((t) => {
        const c = imageDataToCanvas(genTile(t.id, 16, seedNum(), dens(), st.colors[t.id]));
        c.className = 'pix';
        return h('div', {
          class: `tileset-thumb${t.id === st.terrain ? ' on' : ''}`,
          title: t.name,
          onclick: () => { st.terrain = t.id; renderTerrainSel(); renderColor(); renderThumbs(); refreshTile(); },
        }, c, t.name);
      }));
    }

    function drawTile() {
      const img = tileFrames[st.frame % tileFrames.length];
      const s = st.size, z = s === 16 ? 8 : 4;
      tileCv.width = s; tileCv.height = s;
      ctx2d(tileCv).putImageData(img, 0, 0);
      tileCv.style.width = tileCv.style.height = `${s * z}px`;
      tiledCv.width = tiledCv.height = s * 6;
      const tc = ctx2d(tiledCv), one = imageDataToCanvas(img);
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) tc.drawImage(one, x * s, y * s);
      const tz = s === 16 ? 4 : 2;
      tiledCv.style.width = tiledCv.style.height = `${s * 6 * tz}px`;
    }

    // ---------- 主区：瓦片集 ----------
    const setCv = createCanvas(1, 1); setCv.className = 'pix';
    const legend = h('div', { class: 'tileset-legend' });
    const setTitle = h('h3', {});
    const setHint = h('p', { class: 'tileset-hint' });
    main.append(h('div', { class: 'tileset-sec' }, setTitle, setHint, h('div', { class: 'checker', style: 'align-self:flex-start' }, setCv), legend));

    function drawSet() {
      const tiles = setFrames[st.frame % setFrames.length];
      const cols = setCols(st.kind), s = st.size;
      const rows = Math.ceil(tiles.length / cols);
      const z = st.kind === '16' ? (s === 16 ? 4 : 2) : (s === 16 ? 3 : 2);
      setCv.width = cols * s * z; setCv.height = rows * s * z;
      const c = ctx2d(setCv);
      c.clearRect(0, 0, setCv.width, setCv.height);
      tiles.forEach((t, i) => c.drawImage(imageDataToCanvas(t), (i % cols) * s * z, Math.floor(i / cols) * s * z, s * z, s * z));
      c.strokeStyle = 'rgba(0,0,0,.25)';
      for (let i = 1; i < cols; i++) { c.beginPath(); c.moveTo(i * s * z + 0.5, 0); c.lineTo(i * s * z + 0.5, setCv.height); c.stroke(); }
      for (let j = 1; j < rows; j++) { c.beginPath(); c.moveTo(0, j * s * z + 0.5); c.lineTo(setCv.width, j * s * z + 0.5); c.stroke(); }
      if (st.labels) {
        c.font = 'bold 10px monospace';
        c.textBaseline = 'top';
        tiles.forEach((_, i) => {
          const label = st.kind === '16' ? String(i) : i === BLOB_LOWER_INDEX ? '底' : String(BLOB_MASKS[i]);
          const x = (i % cols) * s * z + 2, y = Math.floor(i / cols) * s * z + 2;
          const w = c.measureText(label).width + 4;
          c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(x, y, w, 12);
          c.fillStyle = '#fff'; c.fillText(label, x + 2, y + 1);
        });
      }
      setCv.style.width = `${setCv.width}px`;
    }

    function renderLegend() {
      const up = terrainName(st.upper), low = terrainName(st.lower);
      if (st.kind === '16') {
        setTitle.textContent = `16 格角掩码瓦片集：${up} 覆盖 ${low}`;
        setHint.textContent = '掩码 = 左上×1 + 右上×2 + 左下×4 + 右下×8（该角为上层时计入）。第 i 格（从 0 起按行排列）就是掩码 i，0 为纯下层、15 为纯上层。地图按格子四个角的顶点取掩码。';
        legend.replaceChildren(...Array.from({ length: 16 }, (_, i) => h('span', {}, h('b', {}, `#${i}`), ` 掩码 ${i}：${cornerBits(i)}`)));
      } else {
        setTitle.textContent = `47 格 blob 瓦片集：${up} 覆盖 ${low}`;
        setHint.textContent = '8 邻接掩码：上1 右上2 右4 右下8 下16 左下32 左64 左上128（邻格为上层时计入）；斜角只在两条相邻边都为上层时才计入，共 47 种。格内数字为掩码值，最后一格“底”是纯下层。';
        legend.replaceChildren(...BLOB_MASKS.map((m, i) => h('span', {}, h('b', {}, `#${i}`), ` 掩码 ${m}：${blobBits(m)}`)),
          h('span', {}, h('b', {}, `#${BLOB_LOWER_INDEX}`), ' 纯下层'));
      }
    }

    // ---------- 主区：地图演示 ----------
    const mapCv = createCanvas(1, 1); mapCv.className = 'pix tileset-map';
    const segUp = h('button', { class: 'on', onclick: () => setBrush(1) }, '涂上层');
    const segLow = h('button', { onclick: () => setBrush(0) }, '擦成下层');
    function setBrush(b: 0 | 1) { st.brush = b; segUp.classList.toggle('on', b === 1); segLow.classList.toggle('on', b === 0); }
    main.append(h('div', { class: 'tileset-sec' },
      h('h3', {}, `地图演示（${MAP_W}×${MAP_H}）`),
      h('p', { class: 'tileset-hint' }, '按住鼠标或手指涂抹，实时按自动拼接规则选格。右键涂抹 = 擦成下层。'),
      h('div', { class: 'row' },
        h('div', { class: 'tileset-seg' }, segUp, segLow),
        button('清空', () => { verts.fill(0); cells.fill(0); drawMap(); }, 'ghost'),
        button('随机岛屿', randomMap, 'ghost'),
        button('导出地图 PNG', () => downloadPng(ctx2d(mapCv).getImageData(0, 0, mapCv.width, mapCv.height), `map-${st.upper}-${st.lower}.png`, st.scale)),
      ),
      h('div', { class: 'checker', style: 'align-self:flex-start;max-width:100%' }, mapCv),
    ));

    function tileFor(x: number, y: number): number {
      if (st.kind === '16') {
        const v = (i: number, j: number) => verts[j * (MAP_W + 1) + i];
        return v(x, y) | (v(x + 1, y) << 1) | (v(x, y + 1) << 2) | (v(x + 1, y + 1) << 3);
      }
      const c = (i: number, j: number) => (i < 0 || j < 0 || i >= MAP_W || j >= MAP_H ? 1 : cells[j * MAP_W + i]);
      if (!c(x, y)) return BLOB_LOWER_INDEX;
      let m = 0;
      if (c(x, y - 1)) m |= N; if (c(x + 1, y - 1)) m |= NE; if (c(x + 1, y)) m |= E; if (c(x + 1, y + 1)) m |= SE;
      if (c(x, y + 1)) m |= S; if (c(x - 1, y + 1)) m |= SW; if (c(x - 1, y)) m |= W; if (c(x - 1, y - 1)) m |= NW;
      return BLOB_INDEX.get(canonBlob(m))!;
    }

    let tileCanvases: HTMLCanvasElement[] = [];
    let tileCanvasFrame = -1;
    function drawMap() {
      const s = st.size;
      const fi = st.frame % setFrames.length;
      if (tileCanvasFrame !== fi || tileCanvases.length !== setFrames[fi].length) {
        tileCanvases = setFrames[fi].map((t) => imageDataToCanvas(t));
        tileCanvasFrame = fi;
      }
      if (mapCv.width !== MAP_W * s) { mapCv.width = MAP_W * s; mapCv.height = MAP_H * s; }
      const c = ctx2d(mapCv);
      for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) c.drawImage(tileCanvases[tileFor(x, y)], x * s, y * s);
      const z = s === 16 ? 3 : 1.5;
      mapCv.style.width = `${MAP_W * s * z}px`;
    }

    function paintAt(ev: PointerEvent, val: number) {
      const r = mapCv.getBoundingClientRect();
      const fx = ((ev.clientX - r.left) / r.width) * MAP_W, fy = ((ev.clientY - r.top) / r.height) * MAP_H;
      let changed = false;
      if (st.kind === '16') {
        const vx = Math.round(fx), vy = Math.round(fy);
        if (vx < 0 || vy < 0 || vx > MAP_W || vy > MAP_H) return;
        const i = vy * (MAP_W + 1) + vx;
        if (verts[i] !== val) { verts[i] = val; changed = true; }
      } else {
        const cx = Math.floor(fx), cy = Math.floor(fy);
        if (cx < 0 || cy < 0 || cx >= MAP_W || cy >= MAP_H) return;
        const i = cy * MAP_W + cx;
        if (cells[i] !== val) { cells[i] = val; changed = true; }
      }
      if (changed) drawMap();
    }
    let painting = -1;
    mapCv.addEventListener('contextmenu', (e) => e.preventDefault());
    mapCv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      mapCv.setPointerCapture(e.pointerId);
      painting = e.button === 2 ? 0 : st.brush;
      paintAt(e, painting);
    });
    mapCv.addEventListener('pointermove', (e) => { if (painting >= 0) paintAt(e, painting); });
    const stop = () => { painting = -1; };
    mapCv.addEventListener('pointerup', stop);
    mapCv.addEventListener('pointercancel', stop);

    function randomMap() {
      verts.fill(0); cells.fill(0);
      const r = Math.random;
      const blobs = Array.from({ length: 4 }, () => [r() * MAP_W, r() * MAP_H, 2 + r() * 3.5]);
      const inside = (x: number, y: number) => blobs.some(([bx, by, br]) => Math.hypot(x - bx, (y - by) * 1.2) < br + (r() - 0.5));
      for (let y = 0; y <= MAP_H; y++) for (let x = 0; x <= MAP_W; x++) verts[y * (MAP_W + 1) + x] = inside(x, y) ? 1 : 0;
      for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) cells[y * MAP_W + x] = inside(x + 0.5, y + 0.5) ? 1 : 0;
      drawMap();
    }

    // ---------- 导出 ----------
    const setName = () => `${st.upper}-on-${st.lower}-${st.kind}-${st.size}px`;
    function setSheet(): ImageData {
      return packSheet(setFrames[0], setCols(st.kind));
    }
    function exportSet() { downloadPng(setSheet(), `${setName()}${st.scale > 1 ? `@${st.scale}x` : ''}.png`, st.scale); }
    function exportTile() {
      const img = tileFrames.length > 1 ? packSheet(tileFrames, tileFrames.length) : tileFrames[0];
      downloadPng(img, `${st.terrain}-${st.size}px${tileFrames.length > 1 ? '-4frames' : ''}.png`, st.scale);
    }
    function exportAll() {
      const all = TERRAINS.map((t) => genTile(t.id, st.size, seedNum(), dens(), st.colors[t.id]));
      downloadPng(packSheet(all, 5), `terrains-${st.size}px.png`, st.scale);
    }
    function exportTsx() {
      const cols = setCols(st.kind), n = setFrames[0].length, ts = st.size * st.scale;
      const rows = Math.ceil(n / cols);
      const img = `${setName()}${st.scale > 1 ? `@${st.scale}x` : ''}.png`;
      const up = terrainName(st.upper), low = terrainName(st.lower);
      const fullUp = st.kind === '16' ? 15 : BLOB_INDEX.get(255)!;
      const fullLow = st.kind === '16' ? 0 : BLOB_LOWER_INDEX;
      const wt: string[] = [];
      for (let i = 0; i < n; i++) {
        if (st.kind === '47' && i === 0) continue; // 孤立块与纯下层在 Wang 规则里无法区分，不登记
        wt.push(`   <wangtile tileid="${i}" wangid="${wangId(st.kind, i)}"/>`);
      }
      const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tileset version="1.10" tiledversion="1.10.2" name="${setName()}" tilewidth="${ts}" tileheight="${ts}" tilecount="${n}" columns="${cols}">
 <image source="${img}" width="${cols * ts}" height="${rows * ts}"/>
 <wangsets>
  <wangset name="${up}-${low}" type="${st.kind === '16' ? 'corner' : 'mixed'}" tile="${fullUp}">
   <wangcolor name="${low}" color="${st.colors[st.lower]}" tile="${fullLow}" probability="1"/>
   <wangcolor name="${up}" color="${st.colors[st.upper]}" tile="${fullUp}" probability="1"/>
${wt.join('\n')}
  </wangset>
 </wangsets>
</tileset>
`;
      downloadBlob(new Blob([xml], { type: 'application/xml' }), `${setName()}.tsx`);
      toast('已导出 .tsx，请同时导出同倍数的瓦片集 PNG');
    }

    // ---------- 刷新与动画 ----------
    function refreshTile() { regenTile(); drawTile(); }
    function refreshSet() { regenSet(); tileCanvasFrame = -1; renderLegend(); drawSet(); drawMap(); }
    function refreshAll() { renderThumbs(); refreshTile(); refreshSet(); }

    const timer = window.setInterval(() => {
      if (tileFrames.length < 2 && setFrames.length < 2) return;
      st.frame = (st.frame + 1) % 4;
      if (tileFrames.length > 1) drawTile();
      if (setFrames.length > 1) { drawSet(); drawMap(); }
    }, 220);

    renderTerrainSel();
    renderColor();
    regenTile(); regenSet();
    renderThumbs(); drawTile(); renderLegend(); drawSet();
    randomMap();

    return () => { window.clearInterval(timer); };
  },
};
export default tool;
