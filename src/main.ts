import './style.css';
import { TOOLS } from './tools/registry';
import type { Tool } from './tools/types';
import { h } from './lib/ui';

const app = document.getElementById('app')!;
let cleanup: (() => void) | void;

function header(): HTMLElement {
  return h('header', { class: 'top' },
    h('a', { class: 'brand', href: '#/' },
      h('span', { class: 'brand-mark' }),
      h('span', { class: 'brand-name' }, 'PixelForge'),
      h('span', { class: 'brand-sub' }, '像素工坊 · 游戏美术素材生成与处理'),
    ),
    h('nav', { class: 'top-nav' },
      ...TOOLS.filter((t) => t.category === '生成').map((t) => h('a', { href: `#/${t.id}` }, t.title)),
    ),
  );
}

function card(t: Tool): HTMLElement {
  return h('a', { class: 'card', href: `#/${t.id}` },
    h('div', { class: 'card-icon' }, t.icon),
    h('div', { class: 'card-title' }, t.title, t.badge ? h('span', { class: 'badge' }, t.badge) : null),
    h('div', { class: 'card-desc' }, t.desc),
  );
}

function home(): HTMLElement {
  const cats: Tool['category'][] = ['生成', '处理', '动画'];
  const catDesc: Record<string, string> = {
    生成: '从零做出角色、地形，或用 AI 出图',
    处理: '把现有图片变成干净可用的像素素材',
    动画: '特效、序列帧、精灵表与 GIF',
  };
  return h('main', { class: 'home' },
    h('section', { class: 'hero' },
      h('h1', {}, '做游戏用的像素素材，在浏览器里一站搞定'),
      h('p', {}, '角色、瓦片、特效直接生成；已有图片一键像素化、抠图、限色；序列帧切分合成导出 GIF。全部在本地运行，图片不上传。'),
    ),
    ...cats.map((c) => h('section', { class: 'cat' },
      h('div', { class: 'cat-head' }, h('h2', {}, c), h('span', {}, catDesc[c])),
      h('div', { class: 'grid' }, ...TOOLS.filter((t) => t.category === c).map(card)),
    )),
    h('footer', { class: 'foot' }, 'PixelForge · 素材可自由用于商业或个人游戏'),
  );
}

function toolPage(t: Tool): HTMLElement {
  const body = h('div', { class: 'tool-body' });
  const page = h('main', { class: 'tool-page' },
    h('div', { class: 'tool-head' },
      h('a', { class: 'back', href: '#/' }, '← 全部工具'),
      h('h1', {}, h('span', { class: 'tool-icon' }, t.icon), t.title),
      h('p', {}, t.desc),
    ),
    body,
  );
  try {
    cleanup = t.mount(body);
  } catch (e) {
    console.error(e);
    body.append(h('div', { class: 'empty' }, `加载失败：${(e as Error).message}`));
  }
  return page;
}

function route(): void {
  if (typeof cleanup === 'function') cleanup();
  cleanup = undefined;
  const id = location.hash.replace(/^#\/?/, '');
  const t = TOOLS.find((x) => x.id === id);
  app.replaceChildren(header(), t ? toolPage(t) : home());
  document.title = t ? `${t.title} · PixelForge` : '像素工坊 PixelForge';
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
