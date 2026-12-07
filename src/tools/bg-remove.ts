import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'bg-remove',
  title: '抠图去背',
  desc: '按颜色或边缘连通抠掉背景，导出透明 PNG',
  icon: '✂',
  category: '处理',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
