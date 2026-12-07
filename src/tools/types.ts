export interface Tool {
  /** 路由 id，出现在 URL #/id */
  id: string;
  title: string;
  desc: string;
  /** 首页卡片图标（一个 emoji 或短字符） */
  icon: string;
  /** 分类：生成 / 处理 / 动画 */
  category: '生成' | '处理' | '动画';
  /** 可选角标，如「新手友好」「AI」 */
  badge?: string;
  /** 渲染到 root；返回的函数在离开页面时调用（清理定时器等）。 */
  mount(root: HTMLElement): void | (() => void);
}
