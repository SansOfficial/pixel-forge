import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'editor',
  title: '像素画板',
  desc: '逐像素绘制与修图，支持多帧和洋葱皮',
  icon: '✎',
  category: '处理',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
