# 任务卡 T-208 · 设置页 js/views/settings.js（预算、分类管理、主题、货币符号、导出/导入、清空）

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`js/views/settings.js`、`css/app.css`、`js/ui.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json` 以及 `js/` 下不在 allowed_paths 里的文件；也不要创建其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t208.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t208.mjs` 退出码 0 才算完成（9 个 Playwright 真浏览器用例，Pixel 5 仿真、中文、Asia/Shanghai；用例 6 会触发真实浏览器下载，用例 7 会上传文件）。改完必须自己跑到 0，并跑 `node tests/run-all.mjs t204 t205 t206 t207` 确认前序页面仍通过。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案中文。交互一律监听 `click`（不要只监听 touchstart）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（先读这些文件，以代码为准）

- `js/app.js`：`mount(container, ctx)`；`ctx = { store, ui, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings() }`；`store.subscribe` 时 app.js 会自动应用主题到 `<html data-theme>`（主题存于 `store.getSettings().theme`，`auto` 时移除属性）。
- `js/ui.js`：`h`、`mountView`、`clear`、`toast`、`openModal(content, { onClose, testId })`、`confirmDialog({ title, message, confirmText, cancelText, danger })` → `Promise<boolean>`（testid `confirm-dialog` / `confirm-ok` / `confirm-cancel`，栈式可嵌套）、`todayISO()`、`formatMoney`。
- `js/store.js`：`setBudget(month, cents)`、`getBudget(month)`、`getCategories()`、`addCategory({ name, icon, kind, color })`、`updateCategory(id, patch)`、`setCategoryHidden(id, hidden)`、`deleteCategory(id)`、`updateSettings({ theme, currency })`、`exportJSON()`、`exportCSV()`、`importJSON(text, 'merge'|'replace')` → `{ added, updated }`（失败抛中文 Error，且不改动数据）、`clearAll()`、`listRecords()`。
- `js/stats.js`：`budgetProgress(records, { year, month, budgetCents, today })` → `{ budget, spent, remaining, ratio, daysTotal, daysLeft, dailyAllowance }`。
- `js/money.js`：`parseAmount(str)`、`formatMoney(cents, symbol)`。
- `css/app.css`：主题变量与基础类；本页样式**追加到文件末尾**。文件中 `.tab {}` 与 `input, select, textarea {}` 两条规则必须保持原位（紧跟上一条规则的 `}`，中间不能加注释）。

## 契约（唯一事实来源：`tests/t208.mjs`，9 个用例，请先完整读一遍；测试预置本月 3 条支出共 21450 分）

### 页面结构（`export function mount(container, ctx)`，按卡片分组）

1. **本月预算**：`<input data-testid="budget-input" type="text" inputmode="decimal" placeholder="如 1000">`、`<button data-testid="budget-save">保存</button>`、`budget-spent`（“已花 ¥214.50”）、`budget-remaining`（“剩余 ¥785.50”，为负时显示“超支 ¥x”亦可，但要含金额）、`budget-bar`（进度条，`role="progressbar"`，宽度 = ratio）。预算针对**当前月**（`YYYY-MM`）。保存：`parseAmount` 为 `null` 或 < 0 → `ctx.toast('请输入正确的预算金额')`（必须含“预算”），不保存；合法 → `store.setBudget(month, cents)`，toast“预算已保存”，刷新显示。留空保存 = 设为 0（取消预算）。
2. **分类管理**：新增区 `cat-name`（`<input maxlength="8" placeholder="分类名称">`）、`cat-icon`（`<input placeholder="图标，如 ☕">`，留空则用默认图标）、`cat-kind`（`<select>`：`expense` 支出 / `income` 收入）、`cat-add`（“添加”）。列表：每个分类一行 `[data-testid="cat-item"][data-id="<id>"]`，显示图标、名称、类型、是否内置；行内有 `[data-testid="cat-toggle"]`（隐藏/显示开关按钮或 checkbox，`aria-pressed` 或 `aria-checked`，宽度 ≥ 44px），自定义分类行另加“删除”按钮（`cat-delete`，被使用时 toast 提示不可删）。颜色自动分配（自定义分类从一组预设色里轮换）。添加成功 toast“已添加”；重名/非法 → toast 错误文案。隐藏只影响记一笔页的可选分类。
3. **外观**：`theme-select`（`<select>`：`auto` 跟随系统 / `light` 浅色 / `dark` 深色），改变即 `store.updateSettings({ theme })`（app.js 会自动应用 `<html data-theme>`）；`currency-select`（`<select>`：`¥` 人民币 / `$` 美元 / `€` 欧元 / `£` 英镑，value 就是符号），改变即 `updateSettings({ currency })`。
4. **导出**：`export-json`、`export-csv` 两个按钮：用 `store.exportJSON()` / `exportCSV()` 生成内容，通过 `Blob` + `<a download>` 触发浏览器下载（文件名如 `轻记-备份-YYYY-MM-DD.json` / `.csv`；必须真的触发 Playwright 能捕获的 `download` 事件，用 `a.click()`，并 `URL.revokeObjectURL`）。
5. **导入**：`<input type="file" data-testid="import-file" accept=".json,application/json">`（可视觉隐藏但必须在 DOM 中）；单选 `import-mode-merge`（value=merge，**默认选中**）与 `import-mode-replace`（value=replace）；`import-run`（“导入”）按钮：读取所选文件文本（`File.text()`），`store.importJSON(text, mode)`；成功 toast“导入完成：新增 N 条，更新 M 条”，然后 `ctx.refresh()`；失败 toast 错误文案。未选文件点导入 → toast“请先选择文件”。
6. **清空数据**：`clear-all` 按钮 → `ctx.confirm({ title: '清空所有数据？', message: '记录、预算、设置都会被删除，且无法恢复。建议先导出备份。', danger: true, confirmText: '清空' })`（内部弹出 `confirm-dialog`）；确认后 `store.clearAll()`，toast“已清空”，`ctx.refresh()`；取消不做任何事。

### 安卓适配（用例 9 会检查）

- 设置页无横向溢出；所有可点控件（含 `select`、`input`、开关）≥ 44×44；`select` 字号 ≥ 16px；无控制台错误、无未处理 Promise 拒绝。

## 自检

```
node tests/t208.mjs
node tests/run-all.mjs t204 t205 t206 t207
```

退出码 0 才算完成。失败时会打印页面控制台错误与失败断言。

## 汇报（≤6 行中文）

- 改了哪些文件
- verify 命令与退出码
- 与卡片/测试不一致之处、自主决定的细节
- 未完成/有疑问之处（没有写“无”）
