import type { Tool } from './types';
import { button, checkbox, colorInput, dropZone, empty, group, h, select, slider, toast, toolLayout } from '../lib/ui';
import { hexToRgb } from '../lib/pixel';
import { newFrame, processFrames } from './sprite-sheet/frames';
import { createPlayer, createStrip, exportPanel, section, sharedStyle, stripTools } from './sprite-sheet/components';
import { Cancelled, MAX_FRAMES, extractFrames, frameTimes, outSize, postProcess, type ExtractOpts, type PostOpts } from './video-frames/extract';

const CSS = `
.vf-video { display: block; max-width: 100%; max-height: 320px; background: #000; border-radius: 4px; }
.vf-meta { font-size: 12px; color: var(--ink-2); }
`;

const tool: Tool = {
  id: 'video-frames',
  title: '视频转序列帧',
  desc: '从视频抽帧、去背、生成精灵表',
  icon: '▶',
  category: '动画',
  mount(root) {
    let url = '';
    let baseName = 'video';
    let duration = 0;
    let running = false;
    let cancelled = false;
    let postTimer = 0;
    const ex: ExtractOpts = { start: 0, end: 0, by: 'fps', fps: 10, count: 16, width: 64, smooth: false };
    const post: PostOpts = { key: false, keySource: 'green', keyColor: [0, 255, 0], tolerance: 40, limit: false, colors: 16 };

    root.append(sharedStyle(), h('style', {}, CSS));
    const { side, main } = toolLayout(root);

    const video = h('video', { class: 'vf-video', controls: true, muted: true, playsinline: true, preload: 'auto' });
    video.muted = true;
    const player = createPlayer(10);
    const strip = createStrip(() => refresh(), '还没有帧');

    // ---------- 左侧 ----------
    const meta = h('div', { class: 'vf-meta' }, '支持 mp4 / webm，视频只在本地读取。');
    side.append(group('视频', dropZone('点击或拖入视频文件', 'video/*', (f) => loadVideo(f[0])), meta));

    const paramBox = h('div', { class: 'group' });
    side.append(paramBox);

    const keyColorField = colorInput('去背颜色', '#00ff00', (v) => { post.keyColor = hexToRgb(v); schedulePost(); });
    keyColorField.style.display = 'none';
    side.append(group('去背（可选）',
      checkbox('按颜色去背', post.key, (v) => { post.key = v; schedulePost(); }),
      select('背景颜色来源', [['green', '绿幕'], ['corner', '取每帧左上角像素'], ['custom', '自定义颜色']], post.keySource, (v) => {
        post.keySource = v as PostOpts['keySource'];
        keyColorField.style.display = v === 'custom' ? '' : 'none';
        schedulePost();
      }),
      keyColorField,
      slider('容差 %', { min: 0, max: 100, value: post.tolerance, onInput: (v) => { post.tolerance = v; schedulePost(); } }),
    ));
    side.append(group('限色（可选）',
      checkbox('限制到 N 色', post.limit, (v) => { post.limit = v; schedulePost(); }),
      slider('颜色数 N', { min: 2, max: 64, value: post.colors, onInput: (v) => { post.colors = v; schedulePost(); } }),
      h('div', { class: 'ss-hint' }, '所有帧共用一套调色板，避免闪色。去背和限色改动后会自动重算，不必重新抽帧。'),
    ));
    side.append(exportPanel({
      items: () => processFrames(strip.frames().filter((f) => f.enabled).map((f) => f.img), { trim: false, uniform: true, bottom: true }),
      fps: () => player.fps(),
      pingpong: () => player.pingpong(),
      name: () => baseName,
    }));

    // ---------- 右侧 ----------
    const emptyEl = empty('上传一段视频开始（mp4 / webm）');
    const videoSec = section('视频', video);
    const bar = h('div', {});
    const progressText = h('span', { class: 'ss-hint' });
    const progressSec = section('抽帧进度', h('div', { class: 'ss-progress' }, bar));
    progressSec.head.append(progressText);
    const stripSec = section('帧列表', strip.el);
    stripSec.head.append(stripTools(strip));
    const playSec = section('动画预览', player.el);
    main.append(emptyEl, videoSec.el, progressSec.el, stripSec.el, playSec.el);

    function refresh(): void {
      const all = strip.frames();
      emptyEl.style.display = url ? 'none' : '';
      videoSec.el.style.display = url ? '' : 'none';
      stripSec.el.style.display = all.length ? '' : 'none';
      playSec.el.style.display = all.length ? '' : 'none';
      stripSec.title.textContent = `帧列表（启用 ${all.filter((f) => f.enabled).length} / ${all.length}）`;
      player.setFrames(all.filter((f) => f.enabled).map((f) => f.img));
    }

    function setProgress(done: number, total: number, text?: string): void {
      progressSec.el.style.display = '';
      bar.style.width = `${total ? (done / total) * 100 : 0}%`;
      progressText.textContent = text ?? `${done} / ${total}`;
    }

    function schedulePost(): void {
      clearTimeout(postTimer);
      postTimer = window.setTimeout(() => {
        const list = strip.frames().filter((f) => f.src);
        if (!list.length) return;
        const res = postProcess(list.map((f) => f.src!), post);
        list.forEach((f, i) => (f.img = res[i]));
        strip.set(strip.frames());
      }, 250);
    }

    function renderParams(): void {
      paramBox.replaceChildren();
      if (!url || !duration) return;
      const vw = video.videoWidth, vh = video.videoHeight;
      const step = 0.05;
      const sizeHint = h('div', { class: 'ss-hint' });
      const countHint = h('div', { class: 'ss-hint' });
      const updateHints = () => {
        const { w, h: hh } = outSize(vw, vh, ex.width);
        sizeHint.textContent = `输出单帧 ${w}×${hh}（原视频 ${vw}×${vh}）`;
        const n = frameTimes(ex).length;
        countHint.textContent = ex.end <= ex.start ? '结束时间需大于开始时间' : `将抽取 ${n} 帧${n >= MAX_FRAMES ? `（上限 ${MAX_FRAMES}）` : ''}`;
      };
      const fpsField = slider('抽帧 FPS', { min: 1, max: 60, value: ex.fps, onInput: (v) => { ex.fps = v; updateHints(); } });
      const countField = slider('总帧数', { min: 1, max: 200, value: ex.count, onInput: (v) => { ex.count = v; updateHints(); } });
      const showBy = () => { fpsField.style.display = ex.by === 'fps' ? '' : 'none'; countField.style.display = ex.by === 'count' ? '' : 'none'; };
      showBy();
      updateHints();
      const goBtn = button(running ? '取消' : '开始抽帧', () => (running ? (cancelled = true) : void run()));
      goBtn.id = 'vf-go';
      paramBox.append(
        h('div', { class: 'group-title' }, '抽帧参数'),
        slider('开始时间（秒）', { min: 0, max: duration, step, value: ex.start, onInput: (v) => { ex.start = v; video.currentTime = v; updateHints(); } }),
        slider('结束时间（秒）', { min: 0, max: duration, step, value: ex.end, onInput: (v) => { ex.end = v; video.currentTime = v; updateHints(); } }),
        select('抽帧方式', [['fps', '按 FPS'], ['count', '按总帧数（均匀分布）']], ex.by, (v) => { ex.by = v as ExtractOpts['by']; showBy(); updateHints(); }),
        fpsField,
        countField,
        countHint,
        slider('输出宽度（px）', { min: 8, max: Math.min(1024, vw), value: Math.min(ex.width, vw), onInput: (v) => { ex.width = v; updateHints(); } }),
        sizeHint,
        select('缩放方式', [['nearest', '最近邻（硬边像素）'], ['smooth', '平滑']], ex.smooth ? 'smooth' : 'nearest', (v) => (ex.smooth = v === 'smooth')),
        goBtn,
      );
    }

    function setGoLabel(): void {
      const b = paramBox.querySelector<HTMLButtonElement>('#vf-go');
      if (b) { b.textContent = running ? '取消' : '开始抽帧'; b.className = `btn btn-${running ? 'ghost' : 'primary'}`; }
    }

    async function run(): Promise<void> {
      if (!url || running) return;
      if (ex.end <= ex.start) { toast('结束时间需大于开始时间', 'error'); return; }
      running = true;
      cancelled = false;
      setGoLabel();
      setProgress(0, 1, '准备中…');
      try {
        const raw = await extractFrames(video, ex, (d, t) => setProgress(d, t), () => cancelled);
        const done = postProcess(raw, post);
        strip.set(raw.map((r, i) => newFrame(done[i], r)));
        setProgress(1, 1, `完成，共 ${raw.length} 帧`);
        toast(`已抽取 ${raw.length} 帧`);
      } catch (e) {
        if (e instanceof Cancelled) { setProgress(0, 1, '已取消'); }
        else { console.error(e); setProgress(0, 1, '失败'); toast(`抽帧失败：${(e as Error).message}`, 'error'); }
      } finally {
        running = false;
        setGoLabel();
      }
    }

    function loadVideo(file: File | undefined): void {
      if (!file) return;
      if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)) { toast('请上传视频文件（mp4 / webm）', 'error'); return; }
      if (running) cancelled = true;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file);
      baseName = file.name.replace(/\.[^.]+$/, '') || 'video';
      duration = 0;
      paramBox.replaceChildren();
      progressSec.el.style.display = 'none';
      meta.textContent = `读取中：${file.name}`;
      video.src = url;
      refresh();
    }

    video.addEventListener('loadedmetadata', () => {
      duration = Number.isFinite(video.duration) ? video.duration : 0;
      if (!duration || !video.videoWidth) { toast('读不到视频时长或画面尺寸，换一个文件试试', 'error'); return; }
      ex.start = 0;
      ex.end = Math.round(Math.min(duration, 3) * 100) / 100;
      ex.width = Math.min(64, video.videoWidth);
      meta.textContent = `${baseName} · ${video.videoWidth}×${video.videoHeight} · ${duration.toFixed(2)} 秒`;
      renderParams();
    });
    video.addEventListener('error', () => {
      if (!url) return;
      meta.textContent = '无法读取这个视频';
      toast('浏览器无法解码这个视频，请换 mp4(H.264) 或 webm', 'error');
    });

    progressSec.el.style.display = 'none';
    refresh();

    return () => {
      cancelled = true;
      clearTimeout(postTimer);
      player.destroy();
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (url) URL.revokeObjectURL(url);
      url = '';
    };
  },
};
export default tool;
