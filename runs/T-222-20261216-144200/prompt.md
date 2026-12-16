# 任务卡 T-222：周期记账 —— 每日/每周/每月规则，启动时自动补记到期记录

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t222.mjs`（本卡契约，以它为准）、`js/store.js`（照 templates/records 的写法新增 rules；`addRecord` 可直接复用；`applyDueRules` 放在 store 里，纯逻辑、可用 `now` 参数注入时间）、`js/app.js`（启动流程、`visibilitychange`/`pageshow` 钩子在哪里）、`js/views/settings.js`（`row()`、分组、`openAccountsSheet` 弹层与 `openModal` 表单的写法——周期记账的弹层与表单照此实现）、`js/ui.js`、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/app.js`、`js/store.js`、`js/views/settings.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t222`。

## 数据契约

- `rules: Array<{ id, kind: 'expense'|'income'|'transfer', amountCents, categoryId, note, account, toAccount, freq: 'daily'|'weekly'|'monthly', day, until, lastApplied }>`
  - `freq='monthly'`：`day` ∈ 1～28，表示每月几号；`freq='weekly'`：`day` ∈ 0～6（周日=0）；`freq='daily'`：`day` 忽略。
  - `until`：'YYYY-MM-DD' 或 `''`（不限）；`lastApplied`：'YYYY-MM-DD'，最近一次补记到的日期。
- API：`listRules()`、`addRule(input)`（校验：kind/amountCents/category（transfer 可空）/account/freq/day 合法，否则中文 Error）、`deleteRule(id)`、`applyDueRules(now = new Date())` → 返回本次新建的记录条数。
- 补记算法（幂等）：对每条规则，从 `max(lastApplied + 1 天, 规则创建日)` 到 `min(今天, until)` 枚举符合 freq/day 的日期；每个日期生成一条普通记录：`date` = 该日期，其余字段来自规则，`ruleId` = 规则 id（`normalizeRecord` 保留 `ruleId`，`RECORD_FIELDS` 不含它），`createdAt/updatedAt` = now；然后 `lastApplied = 今天`。同一天多次启动绝不重复（测试 3 会连续调用两次，第二次必须返回 0）。
- 启动时（`js/app.js` 初始化 store 之后、渲染视图之前）与 `visibilitychange` 变为可见时各调用一次 `applyDueRules()`；有新建时 toast「周期记账：已补记 N 笔」。
- `rules` 随 `exportJSON/importJSON` 往返；`clearAll` 重置；`subscribe` 的 type 增加 `rules`。

## 必须做到（以 tests/t222.mjs 为准）

1. 设置页「账本」组（`data-name="ledger"`）新增行 `[data-testid="rules-open"]`：图标 `repeat`，标题「周期记账」，副标题「N 条」。点击打开底部弹层 `[data-testid="rules-sheet"]`（照账户管理弹层的结构：标题 + 关闭按钮 `[data-testid="rules-close"]` + 列表 + 底部「新增规则」`[data-testid="rule-add"]`）。空态文案「还没有周期规则」。
2. 规则行 `[data-testid="rule-row"][data-id]`：左侧类型色点/图标，主文字「每月 1 日 · 房租」，副文字「¥1500.00 · 现金」，右侧删除图标按钮 `[data-testid="rule-delete"]`（≥44px）→ `confirmDialog` → 删除（不影响已生成记录）。
3. 新增/编辑表单 `[data-testid="rule-dialog"]`（openModal，`closeOnBackdrop: false`）：类型分段 `rule-kind-expense` / `rule-kind-income` / `rule-kind-transfer`（transfer 时出现 `rule-to` 账户选择）、`[data-testid="rule-amount"]`（inputmode decimal）、`[data-testid="rule-category"]`（select，按类型过滤分类）、`[data-testid="rule-account"]`（select，账户表）、`[data-testid="rule-note"]`、`[data-testid="rule-freq"]`（select：daily/weekly/monthly，文案 每日/每周/每月）、`[data-testid="rule-day"]`（number，随 freq 调整范围与标签：每月几号 1～28 / 周几 0～6；daily 时隐藏）、`[data-testid="rule-until"]`（date，可空）、取消、`[data-testid="rule-save"]`。校验失败在表单内显示中文错误。
4. 全部控件 ≥44px、`input` 字号 ≥16px、`noOverflow` 通过；深色模式可读。

## 交付

完成后运行 `node tests/run-all.mjs t222 t216 t217 t218`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t222-*.png`，至少弹层与表单各一张）、契约不合理之处。不要自己 commit。
