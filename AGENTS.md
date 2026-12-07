# PixelForge 开发约定

- Vite + 原生 TypeScript，无框架。`pnpm build`（tsc --noEmit + vite build）必须通过。
- 每个工具是 `src/tools/<id>.ts`，默认导出 `Tool`（见 `src/tools/types.ts`），在 `mount(root)` 里渲染，返回清理函数。工具内部可再拆文件到 `src/tools/<id>/` 目录。
- UI 用 `src/lib/ui.ts` 的控件（toolLayout/group/slider/select/button/dropZone/preview/downloadPng/toast），样式类在 `src/style.css`。工具私有样式写在工具文件里用 `h('style', {}, css)` 注入，类名加工具 id 前缀。
- 像素处理用 `src/lib/pixel.ts`，调色板 `src/lib/palettes.ts`，GIF 用 `src/lib/gif.ts`。
- 全部在浏览器本地运行，不上传图片。界面文字用简体中文。
- 不新增 npm 依赖。
