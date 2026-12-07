import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'sprite-sheet',
  title: 'Sprite Sheet',
  desc: '切分序列帧、重排、合成精灵表与 GIF',
  icon: '▤',
  category: '动画',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
