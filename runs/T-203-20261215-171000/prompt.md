# 任务卡 T-203 · 统计层 js/stats.js（纯函数）

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这个文件（allowed_paths）：`js/stats.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json` 以及 `js/` 下的其他文件，也不要创建任何其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t203.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t203.mjs` 退出码 0 才算完成。改完必须自己跑到 0。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；全部是**纯函数**（不读 localStorage、不取全局状态，除了下面说明的 `today` 默认值）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 契约（唯一事实来源：`tests/t203.mjs`，6 个用例，请先完整读一遍）

已有基础：`js/money.js`（`sumCents` 等）、`js/categories.js`（`defaultCategories()`）。记录结构 `{ id, kind, amountCents, categoryId, date:'YYYY-MM-DD', note, account, createdAt, updatedAt }`。

要导出的函数：

- `monthKey(date)` → `'YYYY-MM'`
- `monthRange(year, month)` → `{ from: 'YYYY-MM-01', to: 'YYYY-MM-<当月最后一天>' }`（闰年正确）
- `daysInMonth(year, month)` → 28/29/30/31
- `monthLabel(year, month)` → `'2026年12月'`
- `shiftMonth({ year, month }, delta)` → 新的 `{ year, month }`（month 1–12，跨年正确；不要修改入参）
- `summarize(records, { year, month })` → `{ expense, income, balance, count }`，只统计该月记录，`balance = income - expense`，`count` 为当月记录条数；无记录时全部为 0。
- `breakdownByCategory(records, categories, { year, month, kind })` → 数组，按金额**降序**，每项 `{ categoryId, name, icon, color, total, count, ratio }`；只含当月、该类型且金额 > 0 的分类；`ratio = total / 该月该类型总支出`（总额为 0 时为 0）；`name/icon/color` 取自分类表（找不到分类时 name 用 id、icon 用 ''、color 用 '#999999'）。
- `dailySeries(records, { year, month, kind })` → 长度 = 当月天数，每项 `{ day, date, total }`，旧 → 新。
- `monthlyTrend(records, endDate, months = 6)` → 最近 `months` 个月（含 `endDate` 所在月），旧 → 新，每项 `{ month: 'YYYY-MM', expense, income }`。
- `budgetProgress(records, { year, month, budgetCents, today })` → `{ budget, spent, remaining, ratio, daysTotal, daysLeft, dailyAllowance }`，其中：
  - `spent` = 当月支出合计；`remaining = budgetCents - spent`（可为负）；`ratio = budgetCents > 0 ? spent / budgetCents : 0`（不截断，可 > 1）；
  - `daysTotal` = 当月天数；`daysLeft` = 从 `today` 到月末的天数（含 `today`）；`today` 早于当月则为整月天数，晚于当月则为 0；
  - `dailyAllowance` = `remaining > 0 && daysLeft > 0 ? Math.floor(remaining / daysLeft) : 0`；
  - `today` 省略时取真实系统日期（`YYYY-MM-DD`，本地时区）。

## 自检

```
node tests/t203.mjs
```

退出码 0 才算完成；每个用例失败都会打印原因。

## 汇报（≤5 行中文）

- 改了哪些文件
- verify 命令与退出码
- 未完成/有疑问之处（没有写“无”）
