// 像素画板私有样式（类名 editor- 前缀）。
export const CSS = `
.editor-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.editor-tool { font: inherit; font-size: 13px; padding: 5px 10px; border: 1px solid var(--line); background: var(--panel-2); color: var(--ink); border-radius: 4px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }
.editor-tool:hover { border-color: var(--accent); }
.editor-tool.on { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
.editor-tool kbd { font: 11px/1 inherit; opacity: .65; padding: 1px 3px; border: 1px solid currentColor; border-radius: 3px; }
.editor-sep { width: 1px; height: 22px; background: var(--line); margin: 0 4px; }
.editor-stage { overflow: auto; max-height: 72vh; padding: 12px; background: var(--panel-2); border: 1px solid var(--line); border-radius: 4px; text-align: center; }
.editor-stage .editor-checker { max-width: none; overflow: visible; }
.editor-view { touch-action: none; cursor: crosshair; user-select: none; -webkit-user-select: none; }
.editor-status { font-size: 12px; color: var(--ink-2); font-variant-numeric: tabular-nums; margin-top: -8px; }
.editor-anim { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-start; }
.editor-frames { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 6px; flex: 1 1 300px; min-width: 0; align-items: flex-start; }
.editor-frame { position: relative; flex: none; border: 2px solid var(--line); border-radius: 4px; cursor: pointer; }
.editor-frame.on { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.editor-frame span { position: absolute; left: 0; top: 0; font-size: 10px; line-height: 1; padding: 2px 4px; background: var(--ink); color: var(--bg); border-bottom-right-radius: 3px; }
.editor-player { display: flex; gap: 10px; align-items: flex-start; }
.editor-player-ctl { display: flex; flex-direction: column; gap: 8px; width: 150px; }
.editor-cur { display: flex; align-items: center; gap: 10px; }
.editor-cur-box { width: 34px; height: 34px; border: 1px solid var(--line); border-radius: 4px; box-shadow: inset 0 0 0 2px var(--panel); }
.editor-cur-hex { font-family: monospace; font-size: 13px; flex: 1; }
.editor-color { width: 44px; height: 26px; border: 1px solid var(--line); border-radius: 4px; padding: 0; background: none; }
.editor-hint { font-size: 12px; color: var(--ink-2); }
.swatch.on { outline: 2px solid var(--accent); outline-offset: 1px; }
`;
