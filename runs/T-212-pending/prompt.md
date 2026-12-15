# 任务卡 T-212：数据层扩展（账户初始余额、账户余额、常用分类、本月报告）

你是本项目的 implementer。先读 `C:\Users\29359\Desktop\多智能体协同\子智能体\AGENTS.md`（规则）与 `tests/t212.mjs`（契约，纯 Node 测试，不需要浏览器）。本卡只改数据层，不碰界面。

## 允许修改的文件（仅这些）

- `js/store.js`
- `js/stats.js`

**禁止**修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`、`css/`、`index.html`、`js/views/`、`js/app.js`、`js/icons.js`。可以读、可以跑测试。

## 必须实现（以 tests/t212.mjs 为准，逐条读它的断言）

1. `store.getAccounts()`：默认四个账户 `[{ id:'现金' }, { id:'微信' }, { id:'支付宝' }, { id:'银行卡' }]`，每个含 `name`（与 id 相同）、`initialCents: 0`、`order`（1..4），返回深拷贝。数据存到 localStorage（键 `qingji.v1`）的 `accounts` 字段；旧数据没有该字段时回退默认值，不要在读取时报错。
2. `store.setAccountInitial(id, cents)`：
   - 未知账户 → 抛错，信息含“账户”；
   - 金额非法（负数、小数、非数字）→ 抛错，信息含“余额”；
   - 合法 → 写入 `initialCents`，持久化，并通知订阅者（事件对象 `type: 'accounts'`）。
   - `exportJSON()` 的导出对象含 `accounts`；`importJSON(json, 'replace')` 恢复 accounts；导入不含 accounts 的旧备份时使用默认四账户。
3. `stats.accountBalances(records, accounts)`：按账户 `order` 升序返回 `{ id, name, initialCents, incomeCents, expenseCents, balanceCents }`，`balanceCents = initialCents + incomeCents − expenseCents`；记录里出现未知账户名时忽略。
4. `stats.frequentCategories(records, categories, { limit = 8, sinceDate } = {})`：统计 `sinceDate`（含当天）之后各分类的笔数，按笔数降序，同票数时取最近一笔日期更近者在前；排除 `hidden` 的分类；返回分类对象数组，最多 `limit` 个。没有任何记录时返回 `[]`。
5. `stats.monthReport(records, prevRecords, { year, month, daysInMonth, today })`：
   - 只统计 `year-month` 这个月内的记录（`date` 形如 `YYYY-MM-DD`）；
   - 返回 `{ expenseCents, incomeCents, expenseCount, avgDailyCents, maxExpenseCents, maxExpenseRecordId, momRatio, savingsRate, projectedExpenseCents }`；
   - `avgDailyCents = round(expenseCents / today)`，`projectedExpenseCents = avgDailyCents × daysInMonth`；
   - `momRatio = (本月支出 − 上月支出) / 上月支出`，上月支出为 0 时为 `null`；
   - `savingsRate = (incomeCents − expenseCents) / incomeCents`，收入为 0 时为 `null`；
   - `maxExpenseRecordId` 为本月最大支出的记录 id，无支出时为 `null`。
   具体期望值以测试里的数字为准（测试会给出固定数据，请先运行测试看每条断言的“期望/实际”）。

## 完成标准

`node tests/run-all.mjs t212` 全绿，且 `node tests/run-all.mjs`（全量）不回归。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 交付

写 `runs/T-212-<时间戳>/agent-output.md`（目录已存在，用 `Get-ChildItem runs -Directory -Filter "T-212-*"` 找到它）：改了什么、每个函数的签名与行为、测试结果摘要、未解决的问题。最后回复一段简短总结。
