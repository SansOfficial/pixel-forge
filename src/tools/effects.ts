import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'effects',
  title: '特效生成',
  desc: '爆炸、火焰、魔法、拾取光效等序列帧',
  icon: '✸',
  category: '动画',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
