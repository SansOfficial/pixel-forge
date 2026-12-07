import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'pixelate',
  title: '完美像素',
  desc: '任意图片转像素风：缩放、限色、抖动、描边',
  icon: '▣',
  category: '处理',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
