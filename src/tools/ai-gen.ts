import type { Tool } from './types';
import { empty } from '../lib/ui';

const tool: Tool = {
  id: 'ai-gen',
  title: 'AI 生图',
  desc: '描述你要的素材，AI 生成后自动转成干净像素图',
  icon: '✦',
  category: '生成',
  mount(root) {
    root.append(empty('开发中'));
  },
};
export default tool;
