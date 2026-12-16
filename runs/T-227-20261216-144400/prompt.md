# 任务卡 T-227：资产走势与分类预算 —— 统计页「净资产」12 个月折线 + 按分类设月预算并显示进度条

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t227.mjs`（本卡契约，以它为准）、`js/stats.js`（`accountBalances`、`monthlyTrend`、`monthReport`、`ym`/日期工具的写法）、`js/store.js`（settings 的存法：`getSettings`/`updateSettings` 或类似；`categoryBudgets` 的存法照 templates/preferences 模式）、`js/views/stats.js`（卡片结构、已有图表 `trend-chart` 的 SVG 画法——净资产折线照此画）、`js/ui.js`、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/stats.js`、`js/store.js`、`js/views/stats.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t227`。

## 数据契约

- `netWorthSeries(records, accounts, endDate, months = 12)` → 数组长度 `months`，每项 `{ ym: 'YYYY-MM', cents }`：`cents` = 各账户 `initialCents` 之和 + 截至该月月末的全部记录净额（收入 +，支出 −，转账对总资产无影响）；最后一项的 `ym` 等于 `endDate` 所在月；每月按该月最后一天截止（`endDate` 之后的记录忽略）。
- 分类预算：`settings.categoryBudgets: { [categoryId]: cents }`，`getCategoryBudgets()` 返回浅拷贝，`setCategoryBudget(categoryId, cents)`（`cents` 为 0/空 → 删除该键）；`clearAll` 清空。
- `budgetProgress(records, budgets, ym)` → `[{ categoryId, limitCents, spentCents, pct }]`：只统计 `ym` 当月支出；`pct` = `round(spent / limit * 100)`（limit>0）。

## 必须做到（以 tests/t227.mjs 为准）

1. 统计页在「趋势」卡之前新增卡 `[data-testid="net-worth"]`（标题「净资产」，副标题「近 12 个月」）：内含 SVG 折线 `[data-testid="net-worth-chart"]`，12 个数据点用 `<circle>` 表示（测试数 circle 数量），以及 `[data-testid="net-worth-latest"]` 显示最新一期金额（两位小数）。y 轴范围按数据自适应；深色可读；有 hover/点击数据点显示「YYYY-MM ¥N」提示（可选，但至少 title 属性）。
2. 统计页新增卡 `[data-testid="cat-budgets"]`（标题「分类预算」）：每个有预算的分类一行 `[data-testid="cat-budget-row"][data-category][data-spent][data-limit]`（spent/limit 为分的整数），含进度条 `[data-testid="cat-budget-bar"]`（role="progressbar"，`aria-valuenow` = pct，`aria-valuemin=0`，`aria-valuemax=100`），超支（pct>100）用警示色，接近（≥80%）用提醒色。
3. 行右侧 `[data-testid="cat-budget-open"][data-category]` → 打开 `[data-testid="cat-budget-dialog"]`（openModal）：`[data-testid="cat-budget-category"]`（select，当前分类；从卡片「设置预算」入口打开时可选分类）、`[data-testid="cat-budget-amount"]`（inputmode decimal，placeholder「留空则取消预算」）、取消、`[data-testid="cat-budget-save"]`。保存后卡片即时更新；金额留空保存 = 取消该分类预算，行消失。
4. 卡片空态（没有任何预算时）显示「点右上角设置预算」+ 按钮 `cat-budget-open`（无 data-category）。
5. 预算按 **当前查看的月份** 统计（统计页已有的月份切换同样影响预算卡的 spent）。
6. 全部控件 ≥44px、`noOverflow` 通过、深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t227 t203 t215 t216`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t227-*.png`）、契约不合理之处。不要自己 commit。
