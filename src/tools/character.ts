import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'character',
  title: '像素角色生成',
  desc: '随机/自定义像素角色，四方向行走动画一键导出',
  icon: '☺',
  category: '生成',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
