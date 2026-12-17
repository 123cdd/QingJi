# T-233 设置页分页：5 个页签（账本/偏好/安全/数据/关于），缩短单页篇幅

你是「轻记（qingji）」安卓记账 PWA 项目的 implementer。工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`

## 背景

用户反馈：设置页太长，要求缩短并分页（消息 m02901）。当前 `js/views/settings.js` 一次性挂载 5 个分组（ledger / prefs / security / data / about）共 ~1972 行页面代码，页面很长。

设计（lead 已定，测试已写好）：设置页顶部保留概览头卡 `[data-testid="profile"]`，其下是 5 个页签，下面只挂载当前页签对应的一组。

## 必读

- `tests/t233.mjs`（本卡契约，以它为准）
- `tests/e2e.mjs` 中新增的 `settingsTab(page, name)` 辅助函数
- 已按分页契约预改的旧测试：`tests/t216.mjs`（test 2/3）、`tests/t208.mjs`（test 4-8）、`tests/t217.mjs`（test 5）、`tests/t223.mjs`（test 3）、`tests/t228.mjs`（test 1/3/4）
- `js/views/settings.js` 全文（重点：`group` 辅助函数、`mountView` 挂载段约 1932-1972 行、`sync()` 与所有闭包引用）
- `css/app.css` 中 `.settings-page`（约 4978 行）、`.settings-hero`（5347 行）、`.settings-group` 等相关样式
- `tests/t217.mjs` test 1：360/393/412/414 视口下设置页不得横向溢出、可点控件 ≥44px
- `AGENTS.md`（实现要求）

## 允许修改的文件（allowed_paths）

- `js/views/settings.js`
- `css/app.css`
- `DESIGN.md`

不要修改 tests/、js 下其他文件（如需 `js/ui.js` 变动，先在报告里说明，不要动）。

## 必须做到（契约）

1. **页签栏**：在 `[data-testid="profile"]` 头卡下方渲染
   `<div class="settings-tabs" role="tablist" data-testid="settings-tabs">`，内含 5 个按钮，顺序与文案固定：
   - `<button type="button" role="tab" data-testid="settings-tab" data-tab="ledger" aria-selected="true">账本</button>`
   - `data-tab="prefs"` 文案「偏好」
   - `data-tab="security"` 文案「安全」
   - `data-tab="data"` 文案「数据」
   - `data-tab="about"` 文案「关于」
   默认选中 `ledger`（`aria-selected="true"`、class `is-active`，其余为 `"false"`）。按钮为原生 `<button>`，可点击（click），高度 ≥44px（5 个等宽，360px 宽屏下也不溢出、不换行）。
2. **只渲染当前页签的组**：同一时刻 DOM 中只有 1 个 `[data-testid="group"]`，其 `data-name` 等于当前页签；其余组的行/控件**不得存在于 DOM**（`count() === 0`，不是仅仅隐藏）。组标题保持原样（ledger 账本、prefs 偏好、security 安全与提醒、data 数据、about 关于轻记）。
   推荐实现：照旧用 `group(name, title, idx, ...children)` 一次性构建 5 个组元素并保存在变量里，挂载到一个 `groupsHost` 容器，切页签时把当前组换成目标组（`replaceChildren`/append）；所有闭包引用（`sync()`、`renderBudget`、`renderCategories`、`renderBooks`、`renderRules`、`renderTrash`、`renderAbout`、`renderSecurity` 等）继续更新同一批节点，不重建 DOM，避免状态/引用丢失。
3. **切换页签**：只改内部状态/DOM，**不修改 `location.hash`（始终 `#/settings`），不 pushState / 不写 history**。路由重新挂载（切到别的 tab 再回来、刷新）默认回到 `ledger`。
4. **既有交互全部保持可用**（在对应页签内）：账本页 accounts-open / book-open / rules-open / cat-add / budget-input 等；偏好页 theme-select / currency-select；安全页 lock-open / reminder-toggle / reminder-time；数据页 export-json / export-csv / import-file / import-mode-merge / import-mode-replace / trash-open / clear-all；关于页 about-version / about-storage。头部概览 `[data-testid="profile"]` 始终可见（t216 test 1 只测默认页）。
5. **返回键行为不变**：打开的分类编辑器/弹层仍走 history，`t217` test 3「设置子页 → 设置 → 明细」要保持通过；页签切换不产生历史记录。
6. **CSS**：新增 `.settings-tabs` / `.settings-tab` 样式（在 `css/app.css`，跟随现有设计令牌与深色模式变量）：横向 5 等分、`white-space: nowrap`、清晰选中态、最小高度 44px。不得造成横向溢出（t217 test 1 会在 360px 宽度下检查设置页默认页）。
7. 不改设置项的功能/存储/文案，只调整设置页结构与样式。

## 验证（必须全部通过）

```
node tests/run-all.mjs t233 t216 t208 t217 t223 t228 t219 t220 t224 t229
```

注意：`tests/t216.mjs` test 2 现在会逐个点 5 个页签检查；t219 在默认账本页点 cat-add；t220/t224 也默认在账本页；t229 检查底栏/布局。

## 交付

- 报告写到 `runs/T-233-20261217-145300/agent-output.md`：改动文件与行号、测试结果、截图路径（t233-settings-*）、`git diff --check`、契约问题（如有）。
- 不要 git commit。
- 最终回复给出摘要。
