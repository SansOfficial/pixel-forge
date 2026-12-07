import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'palette',
  title: '调色板工具',
  desc: '提取图片配色、整体换色、套用经典调色板',
  icon: '◐',
  category: '处理',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
