import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'video-frames',
  title: '视频转序列帧',
  desc: '从视频抽帧、去背、生成精灵表',
  icon: '▶',
  category: '动画',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
