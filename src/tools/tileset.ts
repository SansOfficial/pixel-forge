import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'tileset',
  title: '瓦片地形生成',
  desc: '无缝地形瓦片与 16 格自动拼接瓦片集',
  icon: '▦',
  category: '生成',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
