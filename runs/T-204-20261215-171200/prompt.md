# 任务卡 T-204 · 应用外壳：index.html + css/app.css + js/app.js（hash 路由）+ js/ui.js + 视图占位

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`index.html`、`css/app.css`、`js/app.js`、`js/ui.js`、`js/views/add.js`、`js/views/list.js`、`js/views/stats.js`、`js/views/settings.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`js/money.js`、`js/categories.js`、`js/domain.js`、`js/store.js`、`js/stats.js`，也不要创建其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t204.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t204.mjs` 退出码 0 才算完成。改完必须自己跑到 0（其中两个用例是 Playwright 真浏览器 E2E，启动系统 Chrome/Edge；失败时会打印页面控制台错误）。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案为中文。交互一律监听 `click`（不要只监听 touchstart）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（直接 import 使用）

- `js/store.js`：`createStore(storage)` → 同步 API（listRecords/getRecord/addRecord/updateRecord/deleteRecord、getCategories/addCategory/updateCategory/setCategoryHidden/deleteCategory、getBudget/setBudget、getSettings/updateSettings、exportJSON/importJSON/exportCSV、clearAll、subscribe）。
- `js/stats.js`、`js/money.js`（formatMoney 等）、`js/categories.js`、`js/domain.js`（ACCOUNTS 等）。

## 契约（唯一事实来源：`tests/t204.mjs`，6 个用例，请先完整读一遍；另请读 `tests/e2e.mjs` 了解测试如何点按和截图）

### index.html

- `<!doctype html>`、`<html lang="zh-CN">`、`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`、`<meta name="theme-color" ...>`（可同时给 light/dark 两个 media 变体）、`<title>轻记</title>`。
- 结构：`<div id="app" class="app">` → `<main id="view"></main>` + `<nav class="tabbar" data-testid="tabbar">`，Tab 是四个 `<a class="tab" data-testid="tab-add" href="#/add">`（记一笔）、`tab-list` → `#/list`（明细）、`tab-stats` → `#/stats`（统计）、`tab-settings` → `#/settings`（设置），每个 Tab 内含图标 + 文字，文字可读。
- `<link rel="stylesheet" href="css/app.css">` 与 `<script type="module" src="js/app.js"></script>`（路径必须正是这两个）。PWA 的 manifest / service worker 由后续卡片添加，本卡不做。

### css/app.css

- 主题变量 `--bg --surface --text --muted --primary --border --radius`（可再加 `--danger --success --primary-soft` 等），深色模式同时支持 `@media (prefers-color-scheme: dark)` 与 `[data-theme="dark"]`，`[data-theme="light"]` 强制浅色。
- 必须出现：`env(safe-area-inset-bottom)`（底部 Tab 栏与页面底部留白）、`100vh` 以及 `100dvh`（`.app` 或 `body` 的最小高度，先 vh 后 dvh 作为渐进增强）、`touch-action: manipulation`、`-webkit-tap-highlight-color: transparent`。
- **测试用正则找“选择器以 `.tab` 开头的第一条规则”**，要求其 `min-height` ≥ 44px —— 所以 `.tab { min-height: 44px; ... }` 这条要放在文件中所有 `.tab…` 选择器（例如 `.tabbar`）之前；同理，**第一条以 `input` 开头的规则**要含 `font-size: 16px`（写成 `input, select, textarea { font-size: 16px; ... }`，放在其他 `input…` 规则之前）。
- 所有可点控件（含 `select`、`input`、按钮、链接、`[role="button"]`、`[data-key]`）实际渲染尺寸 ≥ 44×44 CSS px；表单控件字号 ≥ 16px（避免安卓聚焦时缩放）。
- 请一并提供后续页面会复用的样式类：`.card`、`.row`、`.btn`、`.btn-primary`、`.btn-ghost`、`.btn-danger`、`.muted`、`.amount`、`.pill`、`.empty`（空状态）、`.dialog-backdrop`、`.dialog`、`.dialog-actions`、`.toast-host`、`.toast`、`.field`、`.segmented`（分段切换）、`.list-group-item`、`.header`、`.fab`。Tab 栏固定在底部（`position: fixed`），`#view` 底部留出 Tab 栏高度 + 安全区；`#view` 不得出现横向滚动（`overflow-x: hidden`，子元素用 `min-width: 0`、`max-width: 100%`、长文本 `overflow-wrap: anywhere`）。

### js/ui.js（工具库；**顶层不得访问 `document`/`window`**，只在函数内访问）

- `h(tag, attrs, ...children)`：创建 DOM 元素。`attrs` 可为 `null`；支持 `class`、`id`、`type`、`placeholder`、`value`、`disabled`、`title`、`data-*`（如 `'data-testid'`）、`style`（对象）、`aria-*`、`for`、事件 `onclick`/`oninput`/`onchange` 等（`on` 开头的键作为事件监听器）；`children` 可为字符串、数字、Node、`null`/`undefined`/`false`（忽略）、数组（递归展开）。
- `toast(message, ms = 2200)`：在页面底部（Tab 栏上方）显示中文提示，自动消失；可叠加。
- `confirmDialog({ title, message = '', confirmText = '确定', cancelText = '取消', danger = false })` → `Promise<boolean>`：模态确认框，确定 → `true`，取消/点遮罩/系统返回键 → `false`。
- `openModal(content, { onClose })` → `{ el, close(result) }`：通用模态框（遮罩 + 居中面板），供后续页面的“编辑记录”“编辑分类”等对话框使用。**返回键约定**：打开时 `history.pushState({ modal: true }, '')`，使安卓返回键只关闭对话框而不离开当前路由；无论是返回键还是调用 `close()`，最终都通过同一个清理函数移除 DOM 并调用 `onClose(result)`（`close()` 内部用 `history.back()` 触发清理，避免残留历史条目；若打开时检测到已有未关闭的 modal，先把它关掉）。`confirmDialog` 基于 `openModal` 实现。
- `clear(el)` 与 `mountView(container, ...children)`：清空容器并挂载新内容（后续页面用）。
- `formatMoney(cents, symbol)` 可直接从 `js/money.js` 转发。

### js/app.js（入口）

- 创建唯一 store：`createStore(window.localStorage)`（localStorage 不可用时退回无参调用）。
- hash 路由：解析 `location.hash`（`#/add` `#/list` `#/stats` `#/settings`），空 hash 或 `#/` 时用 `location.replace('#/add')` 进入默认页；未知路由在 `#view` 内显示“页面不存在”提示（不改变 hash、不报错）。监听 `hashchange` 切换视图，并给当前 Tab 加 `active` 类（`aria-current="page"`）。
- 每个视图模块导出 `mount(container, ctx)`，可返回 `{ unmount() }`；切换路由前先调用上一个视图的 `unmount`（若有）。
- `ctx`（后续卡片全部依赖，字段名必须一致）：`{ store, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings(), ui }`，其中 `categories()` = `store.getCategories()`，`settings()` = `store.getSettings()`，`refresh()` = 重新挂载当前视图（页面修改数据后调用它刷新），`confirm(opts)` = `confirmDialog(opts)`，`ui` = `js/ui.js` 的模块对象。
- 主题：根据 `settings().theme`（`auto|light|dark`）设置 `document.documentElement.dataset.theme`（`auto` 时删除该属性）；启动时和 store 变化（`store.subscribe`）时都应用；`theme-color` meta 可随之更新。
- 启动：立即渲染当前路由；不要在模块顶层访问 `document`（放到 `DOMContentLoaded` 或直接执行均可，但脚本以 `type="module"` 在 body 末尾加载）。

### js/views/{add,list,stats,settings}.js（本卡只做占位）

每个文件导出 `mount(container, ctx)`，渲染一个带标题的简单占位卡片，例如 `<h1>记一笔</h1><p class="muted">开发中</p>`；并包含一个 `data-testid`（`add-view` / `list-view` / `stats-view` / `settings-view`）。后续卡片会重写这些文件。

## 自检

```
node tests/t204.mjs
```

退出码 0 才算完成。若 E2E 用例失败，先看打印出的页面错误（常见原因：模块 404 路径大小写、顶层访问 document、横向溢出、Tab 高度不足）。可用 `node tests/run-all.mjs t204` 单独跑本卡。

## 汇报（≤6 行中文）

- 改了哪些文件
- verify 命令与退出码
- 对后续页面开发者重要的约定（ui.js 实际导出的函数名、ctx 字段）
- 未完成/有疑问之处（没有写“无”）
