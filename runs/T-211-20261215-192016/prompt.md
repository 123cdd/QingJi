# 任务卡 T-211：设计系统 + SVG 图标库 + 应用图标（去掉全部 emoji）

你是本项目的 implementer。先读 `C:\Users\29359\Desktop\多智能体协同\子智能体\AGENTS.md`（规则）、`DESIGN.md`（设计规范）与 `tests/t211.mjs`（契约，测试即验收标准）。

## 目标

用户反馈“图标和 UI 太丑”。本卡只做**地基**：设计令牌、SVG 图标库、tab 图标、分类网格去 emoji、应用图标。页面 2.0 的布局留给后续卡片（T-213～T-216），本卡不要重排页面结构。

## 允许修改的文件（仅这些）

- `css/app.css`
- `js/icons.js`（新建）
- `js/app.js`（tab 栏图标、注入图标相关的小改动）
- `js/views/add.js`（分类网格用 SVG 图标替换 emoji）
- `js/views/settings.js`（设置行图标，可选）
- `index.html`、`manifest.webmanifest`
- `icons/`（新建：icon-192.png、icon-512.png、icon-maskable-512.png）

**禁止**修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`，以及任何未列出的文件（包括 `js/store.js`、`js/stats.js`、其他 views）。可以读、可以跑测试。

## 必须实现（以 tests/t211.mjs 为准）

1. `js/icons.js`
   - `export function icon(name, { size, className } = {})` → 返回字符串 `<svg viewBox="0 0 24 24" aria-hidden="true" [width="size" height="size"] class="icon [className]" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">…</svg>`。每个图标用 1～3 个基本形状（path/circle/rect/line/polyline…）画出可辨识的线性图标，不要用空壳。
   - `export const ICON_NAMES`（数组）、`export function hasIcon(name)`、`export function categoryIconName(cat)`（内置分类 id 就是图标名；自定义分类的 `icon` 若是已知图标名则用它；否则支出 → `other`，收入 → `other-income`）。
   - 必须包含这些名字（共 60 个）：
     `add list stats settings`（tab）、`food transport shopping house fun medical edu phone gift pet travel digital clothes other salary bonus invest redpacket parttime other-income`（分类）、`backspace calendar search filter chevron-left chevron-right chevron-down close check trash pencil download upload moon sun wallet cash wechat alipay card plus minus info budget category palette database sparkles receipt chart sort exclamation empty-box repeat arrow-up arrow-down`（工具）。
   - 图标必须是 ES module 中导出的纯字符串，无 emoji，无外部依赖。
2. `css/app.css`
   - 顶部 `:root` 定义 DESIGN.md 中的全部令牌：`--bg --surface --surface-2 --text --text-2 --text-3 --border --primary --primary-soft --grad-primary --expense --income --grad-expense --grad-income --radius-card(≥16px) --radius-tile --shadow-card --shadow-hero`；`html[data-theme="dark"]` 下覆盖（含不同的 `--bg`）。不要 `@import url(...)`，不要外链字体。
   - 加入 `.card`、`.chip`、`.icon` 基础样式（后续卡片会复用），保持现有类名/选择器全部不变。
3. tab 栏与分类网格
   - `js/app.js` 渲染 tab 栏时用 `icon()` 输出四个 SVG（保留原 `data-testid`、文字标签、`aria` 属性）。
   - `js/views/add.js` 的分类网格：每个分类显示圆形/圆角底色 + SVG 图标（用 `categoryIconName`），**不再输出任何 emoji**；网格 5 列；选中态有明显的描边或阴影（`box-shadow` 或非 transparent 的 `border`）。分类的 `data-testid="category"`、`data-id` 等保持不变。
   - 设置页分类列表里的图标同理（可选，但若做了不要改 `data-testid`）。
4. 应用图标
   - 用 Python（已安装 Pillow：`python`）生成：`icons/icon-512.png`（512×512，渐变圆角方块背景 + 白色账本卡片 + 金色 ¥ 硬币，参照 DESIGN.md“应用图标”一节，4 倍超采样后缩小，圆角外透明）、`icons/icon-maskable-512.png`（同图但背景铺满到四角、无透明）、`icons/icon-192.png`（192×192）。把生成脚本保存为 `icons/make-icons.py` 以便复现。
   - `manifest.webmanifest`：`name`/`short_name` 含“轻记”，`icons` 列出 192、512 以及 `purpose: "maskable"` 的 512。
   - `index.html` 引用这些图标（apple-touch-icon 可用 192）。
5. 完成后运行 `node tests/run-all.mjs t211` 与 `node tests/run-all.mjs`（全量），确认 t211 全绿、旧测试（t201～t210）不回归。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

- 纯 ES modules，无构建、无运行时依赖；文件 UTF-8 无 BOM。
- 不要动 `js/store.js` 里分类数据的 `icon` 字段（旧测试断言 `food.icon === '🍜'`，运行时只是不再把它渲染出来）。
- 不要修改任何现有 `data-testid`、文案、路由。

## 交付

写 `runs/T-211-20261215-192016/agent-output.md`：改了哪些文件、图标清单、测试结果（贴 run-all 摘要）、未解决的问题。最后回复一段简短总结。
