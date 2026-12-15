# 任务卡 T-206 · 明细页 js/views/list.js（按日分组、月份切换、搜索、编辑对话框、删除二次确认）

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`js/views/list.js`、`css/app.css`、`js/ui.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json` 以及 `js/` 下不在 allowed_paths 里的文件；也不要创建其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t206.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t206.mjs` 退出码 0 才算完成（6 个 Playwright 真浏览器用例，Pixel 5 仿真、中文、Asia/Shanghai）。改完必须自己跑到 0，并跑 `node tests/run-all.mjs t204 t205` 确认外壳与记一笔页仍通过。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案中文。交互一律监听 `click`（不要只监听 touchstart）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（T-201～T-205 已完成，先读这些文件，以代码为准）

- `js/app.js`：路由调用 `mount(container, ctx)`；`ctx = { store, ui, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings() }`；`mount` 可返回 `{ unmount() }`（切换路由或 `refresh()` 前会被调用）。
- `js/ui.js` 导出：`h(tag, attrs, ...children)`、`clear(el)`、`mountView(container, ...children)`、`toast(message, ms=2200)`、`openModal(content, { onClose, attrs, testId, closeOnBackdrop })` → `{ el, backdrop, close(result) }`（栈式可嵌套：打开时 `pushState({modal:true})`，安卓返回键只关栈顶；`close()` 走 `history.back()`；三种关闭方式都清理 DOM 并调用 `onClose(result)`）、`confirmDialog({ title, message, confirmText, cancelText, danger })` → `Promise<boolean>`（testid `confirm-dialog` / `confirm-ok` / `confirm-cancel`）、`closeAllModals()`、`todayISO()`、`formatMoney`。
- `js/store.js`：`listRecords({ year, month, keyword })`（已按日期降序、同日按创建时间降序）、`updateRecord(id, patch)`、`deleteRecord(id)`、`getRecord(id)`、`getCategories()`。
- `js/stats.js`：`summarize(records, { year, month })` → `{ expense, income, balance, count }`、`shiftMonth({ year, month }, delta)`、`monthLabel(year, month)` → `'2026年12月'`（月份不补零）。
- `js/money.js`：`formatAmount(cents)` → `'25.00'`、`parseAmount(str)` → 整数分或 `null`、`formatMoney(cents, symbol)`；`ctx.settings().currency` 为货币符号。
- `css/app.css`：主题变量与基础类（`.card .row .btn .btn-primary .btn-ghost .btn-danger .muted .amount .pill .empty .dialog .dialog-actions .header .field` 等），本页样式**追加到文件末尾**。注意：文件中 `.tab {}` 与 `input, select, textarea {}` 两条规则必须保持原位（紧跟在上一条规则的 `}` 之后，中间不能加注释）；对话框进入动画不要用 `scale`（会让按钮短暂小于 44px 而被判定失败）。

## 契约（唯一事实来源：`tests/t206.mjs`，6 个用例，请先完整读一遍；测试用 `tests/e2e.mjs` 的 `seedRecords` 预置 5 条记录：本月 3 条（15 日两笔、1 日一笔），上月 2 条）

### 页面结构（`export function mount(container, ctx)`）

1. 月份栏：`<button data-testid="month-prev">`（上一月）、`<span data-testid="month-label">`（如“2026年12月”，用 `monthLabel`）、`<button data-testid="month-next">`（下一月）；默认显示**当前月**（用本地时区的 `Date`）。切换月份只改变本页状态并重渲染（不要改 hash）。
2. 月汇总：`<div data-testid="month-summary">`，显示“支出 ¥15.50”“收入 ¥8000.00”（数字用 `formatMoney`，不含千分位，测试会检查包含 `15.50` 与 `8000.00`）。
3. 搜索框：`<input data-testid="search" placeholder="搜索备注或分类">`，输入即按关键字过滤（关键字匹配备注或分类名，可直接用 `store.listRecords({ year, month, keyword })`）；无结果时显示 `<div data-testid="empty">`（如“没有找到相关记录”）。
4. 按日分组：每一天一个 `<section data-testid="day-group">`，组头含“15日”与当日支出合计（如“支 ¥12.50”），日期新的组在前；组内每条记录一行 `<div data-testid="record-row" data-kind="expense|income" data-id="<记录id>" role="button" tabindex="0">`，显示分类图标+名称、备注（无备注时显示分类名即可）、账户、金额（支出 `12.50`，收入可带 `+` 前缀并用不同颜色，如 `+8000.00`）。
5. 点行打开编辑对话框（见下）。

### 编辑对话框（用 `ui.openModal`，对话框元素带 `data-testid="edit-dialog"`）

- 字段：`edit-amount`（`<input type="text" inputmode="decimal">`，预填 `formatAmount(cents)`，如 `25.00`）、`edit-category`（`<select>`，`option.value` = 分类 id，显示“图标 名称”；只列出与记录类型相同且未隐藏的分类，但若记录的分类已被隐藏，也要把它作为选项包含进来）、`edit-note`、`edit-account`（`<select>`，含“不选”空值 + `ACCOUNTS`）、`edit-date`（`<input type="date">`）、收支类型切换（如需要可加 `edit-kind`，切换后分类下拉要跟随）。
- 按钮：`edit-save`（保存）、`edit-delete`（删除，危险样式）、`edit-cancel`（取消）。
- 保存：`parseAmount(edit-amount)` 为 `null` 或 ≤ 0 → `ctx.toast('请输入正确的金额')`，不关闭；否则 `ctx.store.updateRecord(id, patch)`，成功后关闭对话框并 `ctx.refresh()`（或自行重渲染列表），`ctx.toast('已保存')`；`updateRecord` 抛错 → toast 错误文案，不关闭。
- 删除：点 `edit-delete` → `ctx.confirm({ title: '删除这笔记录？', message: '删除后无法恢复', danger: true, confirmText: '删除' })`（内部会弹出 `confirm-dialog`）。**取消后编辑对话框必须仍然打开**（ui.js 的模态框是栈式的，直接调用即可，不要先关闭编辑框）；确认后 `ctx.store.deleteRecord(id)`，关闭编辑框，刷新列表，toast“已删除”。
- 对话框打开时，安卓返回键只关闭对话框、不离开 `#/list`（由 ui.openModal 负责；本页的 `unmount()` 里调用 `ui.closeAllModals()` 兜底）。

### 安卓适配（用例 6 会检查）

- 列表页与对话框均无横向溢出（长备注 `overflow-wrap: anywhere`；行内金额 `white-space: nowrap`）；所有可点控件（含行、按钮、select、input）≥ 44×44；无控制台错误、无未处理 Promise 拒绝。
- 截图名由测试决定（t205-edit / t205-list），无需处理。

## 自检

```
node tests/t206.mjs
node tests/run-all.mjs t204 t205
```

退出码 0 才算完成。失败时会打印页面控制台错误与失败断言。

## 汇报（≤6 行中文）

- 改了哪些文件
- verify 命令与退出码
- 与卡片/测试不一致之处、自主决定的细节（尤其对 ui.js 的改动）
- 未完成/有疑问之处（没有写“无”）
