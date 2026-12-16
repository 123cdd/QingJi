# T-212 agent-output — 数据层扩展（账户初始余额、账户余额、常用分类、本月报告）

- 角色：implementer（impl-t212）
- 时间：2026-12-15 19:54 ～ 2026-12-16 00:35
- 修改文件：`js/store.js`、`js/stats.js`（仅 allowed_paths 内的两个文件；未改动 tests/、prd.json、progress.txt 等任何其他文件）
- 规模：`git diff --stat` → 2 files changed, 244 insertions(+), 18 deletions(-)

## 一、改了什么

### js/store.js（数据层：账户的存储、读写、导入导出）

1. **持久化结构**扩展为 `{ version: 1, records, categories, accounts, budgets, settings }`（`qingji.v1`），文件头注释同步更新。
2. **默认账户**：从 `domain.js` 的 `ACCOUNTS`（现金 / 微信 / 支付宝 / 银行卡）生成，id 与 name 相同，`initialCents: 0`，`order` 1..4。账户名作为单一事实来源放在 `domain.js`，不在 store 里重复写死。
3. **读取容错**：`loadState()` 对 `accounts` 做 `normalizeAccounts()`——旧数据没有该字段、字段不是数组、或里面没有一条合法账户时，回退为默认四账户，读取不报错；单条账户缺 `name` / `order` / `initialCents` 或值非法时分别回退为 id / 传入顺序 / 0；重复 id 只保留第一条。
4. **新增 API**：`getAccounts()`、`setAccountInitial(id, cents)`（见下）。
5. **导入导出**：`exportJSON()` 导出含 `accounts`；`importJSON()` 解析并校验 `accounts`，`replace` / `merge` 两种模式都会恢复；导入不含 `accounts` 的旧备份时使用默认四账户。
6. **清空**：`clearAll()` 把 `accounts` 重置为默认四账户。

### js/stats.js（统计层：三个新的纯函数）

新增 `accountBalances`、`frequentCategories`、`monthReport` 三个导出函数，以及一个内部小工具 `descend(a, b)`（日期字符串降序比较）。复用文件内已有的 `checkRecords` / `isCountable` / `toYearMonth` / `recordsOfMonth` / `addByKind` / `summarize` / `shiftMonth` / `categoryIndex` / `daysInMonth`，保持与现有统计函数一致的约定：坏记录跳过、坏参数抛中文 Error。

## 二、函数签名与行为

### js/store.js

```js
getAccounts()  // → Array<{ id: string, name: string, initialCents: number, order: number }>
```
- 返回深拷贝（修改返回值不影响 store 内部状态）。
- 顺序：按 `order` 升序，`order` 相同（或缺失）时按存储顺序。
- 旧数据无 `accounts` 字段时返回默认四账户（现金 / 微信 / 支付宝 / 银行卡，order 1..4，initialCents 0）。

```js
setAccountInitial(id, cents)  // → { id, name, initialCents, order }（更新后的账户拷贝）
```
- `id` 不是现有账户 → 抛 `Error('找不到账户「<id>」')`（信息含“账户”）。
- `cents` 不是不小于 0 的整数（负数、小数、非数字、NaN）→ 抛 `Error('初始余额必须是不小于 0 的整数（单位：分）')`（信息含“余额”）。
- 合法：写入该账户的 `initialCents`，立即持久化到 `qingji.v1`，并通过 `commit('accounts', 'update')` 通知所有订阅者（事件对象 `{ type: 'accounts', action: 'update' }`）。

```js
exportJSON()  // → string；JSON 内含 accounts: getAccounts()
importJSON(json, 'replace' | 'merge')
```
- `replace`：用备份里的 `accounts` 整体替换；备份不含 `accounts`（或为空数组）时使用默认四账户。
- `merge`：按 `id` 对备份里的账户做 upsert（已有则覆盖，没有则追加），备份里没提到的现有账户保留。
- 校验（在写入任何数据之前完成，失败时整体不写入，与现有导入逻辑一致）：
  - `accounts` 不是数组或某一项不是 `{ id: string }` → `导入失败：文件里的账户数据不合法`
  - id 重复 → `导入失败：账户 id「<id>」重复`
  - `initialCents` 不是不小于 0 的整数 → `导入失败：账户「<name>」的初始余额不合法（应为不小于 0 的整数，单位：分）`
- `clearAll()`：重置为默认四账户。

内部新增（不导出）：`normalizeAccount(raw, fallbackOrder)`、`defaultAccounts()`、`normalizeAccounts(raw)`、`parseFileAccounts(raw)`、`findAccountIndex(state, id)`。

### js/stats.js

```js
accountBalances(records, accounts)
// → Array<{ id, name, initialCents, incomeCents, expenseCents, balanceCents }>
```
- 按 `accounts` 的 `order` 升序返回（缺失 `order` 的排最后，再按传入顺序）；id 重复的账户只保留第一个。
- `balanceCents = initialCents + incomeCents − expenseCents`，单位均为分。
- 记录的 `account` 字段与账户的 `id` 或 `name` 相同即计入该账户；匹配不到任何账户的记录（含未知账户名、空串）忽略。
- 坏记录（金额非正整数、日期不合法等）跳过；`accounts` 不是数组时抛 `账户表不合法，应为账户数组`。

```js
frequentCategories(records, categories, { limit = 8, sinceDate } = {})
// → Array<分类对象>
```
- 只统计 `date >= sinceDate`（含当天，`'YYYY-MM-DD'` 字符串比较）的记录；`sinceDate` 省略表示不限。
- 统计各分类的笔数（收入、支出都算），按 **笔数降序 → 并列时最近一笔日期更近者在前 → 再按分类 `order` 升序 → id 升序** 排序。
- 排除 `hidden: true` 的分类，以及分类表里不存在的分类。
- 返回分类对象的浅拷贝数组，最多 `limit` 个（默认 8）；`limit` 为 0 返回 `[]`；无符合条件的记录返回 `[]`。
- 参数校验：`limit` 非不小于 0 的整数 → `数量上限必须是不小于 0 的整数`；`sinceDate` 非合法日期 → `起始日期不合法，应为 YYYY-MM-DD`。

```js
monthReport(records, prevRecords, { year, month, daysInMonth, today })
// → { expenseCents, incomeCents, expenseCount, avgDailyCents,
//     maxExpenseCents, maxExpenseRecordId, momRatio, savingsRate, projectedExpenseCents }
```
- 只统计 `year`-`month` 这个月的记录（`date` 形如 `YYYY-MM-DD`）；`records` 之外月份的记录不计。
- `prevRecords` 只取其中属于上个月的记录计算上月支出（直接传全部记录也可以）；上月支出为 0 或没有上个月记录时 `momRatio = null`。
- `avgDailyCents = Math.round(expenseCents / today)`；`projectedExpenseCents = avgDailyCents × daysInMonth`。
- `momRatio = (本月支出 − 上月支出) / 上月支出`；`savingsRate = (incomeCents − expenseCents) / incomeCents`，收入为 0 时为 `null`。
- `maxExpenseRecordId` 为本月最大支出记录的 id（金额并列取先遇到的那条），本月没有支出时为 `null`、`maxExpenseCents = 0`。
- `daysInMonth` 省略时按 `year` / `month` 自动计算；`today` 必须是不小于 1 的整数，`daysInMonth` 必须是正整数，否则抛中文 Error。

## 三、测试结果摘要

| 命令 / 范围 | 结果 |
|---|---|
| `node tests/run-all.mjs t212` | **5/5 checks passed，PASS t212.mjs**（T-212.1 ～ T-212.5 全绿） |
| 纯 Node 回归：t201 / t202 / t203 | 6/6、12/12、6/6，全部 PASS |
| 浏览器回归（t204 ～ t211，逐文件带 150s 超时运行） | t204 6/6、t205 6/6、t206 6/6、t207 7/7、t208 9/9、t209 6/6、t210 7/7、t211 6/6，全部 PASS（单文件 2 ～ 16s） |
| 结论 | t201 ～ t212 共 12 个文件全部 PASS，无回归 |
| 全量 `node tests/run-all.mjs` | t213 ～ t217 为未开工卡片，失败符合预期；见“未解决的问题”第 2 条 |

补充的自测（临时脚本，不入库）：用 Map 模拟 localStorage 验证了旧数据无 `accounts` 字段时 `getAccounts()` 返回默认四账户、`setAccountInitial('微信', 12345)` 写入 `qingji.v1` 并在重新 `createStore` 后读到 12345、`merge` 导入按 id upsert（现金=77，新增 x=5，其余默认保留）、非法导入（负余额 / 重复 id / 非数组）均抛中文错误且不写入、`clearAll()` 后恢复默认；以及 `accountBalances` 忽略坏记录、三个 stats 函数对非法参数抛中文错误、2026 年 2 月省略 `daysInMonth` 时按 28 天计算、`frequentCategories` 默认 `limit` 为 8。

## 四、未解决的问题 / 需 lead 知悉

1. **tests/t212.mjs 的两处测试数据与卡片规则不一致，已由 lead 修正**（我未改测试）：
   - 原第 77 行期望 `'transport,food,salary'`，与卡片规则“同票数时最近一笔更近者在前”及该断言自己的提示文字相矛盾（food 最近一笔 12-02，salary 12-05），lead 改为 `'transport,salary,food'`。
   - 原第 80–81 行在 food 与 transport 同为 2 笔、且 transport 最近日期（12-04）更近的情况下期望 `'food'`；lead 改为在记录里追加一笔 food（12-07）后再取 `limit: 1`，期望仍为 `'food'`。
   - 实现严格按卡片规则：笔数降序 → 并列按最近日期 → 再按 order。
2. **`tests/run-all.mjs` 没有单文件超时**：全量运行在未开工卡片的 e2e（t215）上挂起了 4 小时以上（等待尚不存在的选择器），只能手动终止。t204 ～ t211 的浏览器回归因此改为逐文件、带超时单独运行。建议 lead 给 `run-all.mjs` 加每个文件的超时（不在本卡 allowed_paths 内，我未改）。
3. `git status` 显示 `D runs/T-212-pending/prompt.md`：这不是我删除的（应是 lead 把 pending 卡移入 `runs/T-212-20261215-195412/` 时产生的未提交变更），我保持原样未动。
4. 设计取舍说明（供后续卡片 t213+ 对接）：
   - 记录的 `account` 字段目前存的是账户名（如“现金”）；默认账户 id 与 name 相同，所以 `accountBalances` 同时按 id 和 name 匹配，两种写法都能对上。若将来允许用户自定义账户名，需约定记录里存 id 还是 name。
   - `getAccounts()` 返回按 `order` 排序后的拷贝，界面层直接按数组顺序渲染即可。
   - `setAccountInitial` 的事件为 `{ type: 'accounts', action: 'update' }`，订阅者可据此刷新余额显示。
