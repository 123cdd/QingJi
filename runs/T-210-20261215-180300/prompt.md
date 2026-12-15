# 任务卡 T-210 · 安卓适配总审计 + README

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能修改这些文件（allowed_paths）：`README.md`（新建）、`css/app.css`、`index.html`、`js/` 目录下的现有文件（`js/app.js`、`js/ui.js`、`js/views/*.js`、`js/charts.js`、`js/keypad.js` 等）。可以修复缺陷，但**不得改变已有测试依赖的 testid、文案和交互契约**。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`sw.js`、`manifest.webmanifest`、`icons/`。
3. 可以**读**测试、**运行**测试，不能改。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/run-all.mjs`（全量 9 个测试文件）退出码 0 才算完成。改完自己跑到 0。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案中文；交互一律监听 `click`。
6. 不要 `git commit`。

## 背景

应用已完成 T-201…T-209：记账 PWA「轻记」，四个页面（记一笔 `#/add`、明细 `#/list`、统计 `#/stats`、设置 `#/settings`），底部 Tab 栏，localStorage 存储，hash 路由，Service Worker 离线缓存，主题 auto/light/dark（`<html data-theme>`）。先快速浏览 `index.html`、`css/app.css`、`js/app.js`、`js/ui.js`、`js/views/*.js`、`package.json`、`server.mjs`、`tests/t210.mjs`、`tests/e2e.mjs`（辅助函数 `noOverflow`、`tapTargets`）。

## 任务 A：安卓适配审计与修复（以 `tests/t210.mjs` 为验收标准，共 7 个用例）

逐项运行并修复（先用 `node tests/t210.mjs` 看红灯，再定位）：

1. **五种视口无横向溢出**：320×568、360×640、393×851、412×915、851×393（横屏），四个页面都要 `scrollWidth <= clientWidth`。常见问题：长金额、长备注、统计图 SVG 固定宽度、`min-width`、不换行的 flex 行、`white-space: nowrap` 过宽。用 `min-width: 0`、`overflow-wrap: anywhere`、`text-overflow: ellipsis`、`max-width: 100%`、SVG `viewBox` + `width: 100%` 等手段。
2. **点击目标 ≥ 44×44**：四个页面 + 编辑对话框 + 确认对话框内所有可点控件（按钮、链接、`select`、`input`、自定义开关、键盘按键、Tab）。`<select>` 用 `min-height: 44px`，不要用 `transform: scale` 动画导致测量时变小。
3. **深色模式（系统深色 + 主题 auto）**：`@media (prefers-color-scheme: dark)` 下 `:root`（无 `data-theme`）必须有深色变量，且 `body`/`html` 背景用变量；`[data-theme="light"]` 覆盖回浅色，`[data-theme="dark"]` 强制深色。检查统计图颜色（SVG 中不要写死浅色）、对话框、键盘、toast 在深色下可读。
4. **返回键**：页面间按历史回退（Tab 切换用 `location.hash` 赋值即可产生历史）；对话框打开时按返回只关闭对话框、不离开当前页（`js/ui.js` 的 `openModal` 已通过 `pushState({modal:true})` + `popstate` 实现，请复核）。
   - 已知遗留问题需修复：**对话框打开时直接点底部 Tab 切换路由**，`js/app.js` 调用 `closeAllModals()` 不会回退历史，导致遗留一条 modal 历史条目，用户需要多按一次返回。请修复（例如 `closeAllModals` 在有存活的 modal 条目时用 `history.go(-n)` 回退并等待 popstate，或在路由切换时正确处理），并保证 t204…t210 全部仍通过。
5. **极端数据**：200 字备注、金额 9999999.99 在明细页/统计页正常显示不溢出（备注用省略号 + `title`，或允许换行）。
6. **完整流程回归**：记一笔 → 明细 → 统计。
7. 运行全量 `node tests/run-all.mjs`，任何红灯都要处理。

另请顺手检查：横屏（851×393）时内容区不被底部 Tab 遮挡（`padding-bottom` 含 `env(safe-area-inset-bottom)`）；`<meta name="viewport">` 含 `viewport-fit=cover`；输入框字号 ≥ 16px（防 iOS/安卓自动缩放）。

## 任务 B：README.md（中文）

新建 `README.md`，必须包含（测试用正则检查这些关键词）：

- 项目简介（轻记 · 安卓记账 PWA，无构建、无依赖、localStorage）。
- **启动方式**：`npm install`（只装 playwright-core 用于测试）→ `npm start` → 浏览器打开 `http://localhost:5173`（以 `server.mjs` 实际端口为准）。
- **安卓安装为 PWA 的步骤**：手机与电脑同一 Wi-Fi，`npm start` 后终端会打印一个 `phone : http://<局域网IP>:5173/` 地址，用手机 Chrome 打开 → 菜单“添加到主屏幕 / 安装应用”→ 从主屏幕启动可离线使用（Service Worker 已缓存全部文件）。
- **数据存储说明**：全部数据存浏览器 `localStorage`（键 `qingji.v1`），换浏览器/清除站点数据会丢失；设置页可导出 JSON/CSV 备份与导入恢复。
- **运行测试**：`npm test`（= `node tests/run-all.mjs`，需要本机 Chrome/Edge，不下载浏览器；单卡 `node tests/run-all.mjs t205`）。
- 目录结构、四页面功能简介、卡片/测试对照（T-201…T-210 一句话）。

## 自检

```
node tests/t210.mjs
node tests/run-all.mjs
```

两者退出码都为 0 才算完成。

## 汇报（≤8 行中文）

- 修了哪些缺陷（按用例编号）、改了哪些文件
- verify 命令与退出码
- 与卡片/测试不一致之处、自主决定的细节
- 未完成/有疑问之处（没有写“无”）
