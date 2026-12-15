# 任务卡 T-202 · 存储层 js/store.js

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这个文件（allowed_paths）：`js/store.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`js/money.js`、`js/categories.js`、`js/domain.js`，也不要创建任何其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t202.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t202.mjs` 退出码 0 才算完成。改完必须自己跑到 0。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；所有抛出的错误文案为中文。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（T-201 已完成，直接 import 使用，不要重复实现）

- `js/money.js`：`parseAmount`、`formatAmount(cents)`、`formatMoney(cents, symbol)`、`sumCents`。
- `js/categories.js`：`defaultCategories()`（20 个内置分类，字段 id/name/icon/kind/color/builtin/hidden/order）、`makeCategoryId(categories)` → `'c-N'`、`validateCategory(cat)` → `null | 中文错误`。
- `js/domain.js`：`ACCOUNTS`、`createRecord(input)`（不做校验）、`validateRecord(rec, categories)` → `null | 中文错误`、`isValidDate(str)`。

先读这三个文件确认实际导出，再读 `tests/t202.mjs`（唯一契约，12 个用例，逐条满足）。

## 设计要求（测试之外的约定）

- `createStore(storage?)`：`storage` 是 localStorage 兼容对象（getItem/setItem/removeItem）。未传入、或传入的对象不可用时，退回纯内存（内部 Map），所有功能照常可用。
- 持久化键 `qingji.v1`，内容 `{ version: 1, records, categories, budgets, settings }`，其中 `budgets` 是 `{ 'YYYY-MM': 整数分 }`，`settings` 默认 `{ currency: '¥', theme: 'auto' }`。每次变更后整体写回（写入异常如超配额不要抛出，静默忽略即可）。
- 启动时读取：JSON 解析失败、或结构不对（version 不是 1 / records、categories 不是数组）→ 回到默认状态（空记录 + 20 个默认分类），不抛错。
- 对外 API（全部同步）：`listRecords(filter?)`、`getRecord(id)`、`addRecord(input)`、`updateRecord(id, patch)`、`deleteRecord(id)`、`getCategories()`、`getCategory(id)`、`addCategory(input)`、`updateCategory(id, patch)`、`setCategoryHidden(id, hidden)`、`deleteCategory(id)`、`getBudget(month)`、`setBudget(month, cents)`、`getSettings()`、`updateSettings(patch)`、`exportJSON()`、`importJSON(text, mode)`、`exportCSV()`、`clearAll()`、`subscribe(listener)`。
- 记录校验用 `validateRecord`，校验失败抛 `Error`（文案来自 validateRecord，含“金额/分类/日期”等字样）；非法输入不得落库。`addRecord` 用 `createRecord` 生成 id 与时间戳；`updateRecord` 合并 patch 后整体校验，并更新 `updatedAt`。
- `listRecords(filter)`：先过滤再排序（日期降序，同日按 `createdAt` 降序）；filter 的 `keyword` 对 `note` 和分类名做不区分大小写的包含匹配；`from`/`to` 为闭区间。
- 自定义分类：`addCategory` 用 `makeCategoryId` 生成 id、`builtin: false`、`hidden: false`、`order` 排在现有之后；同类型下重名要拒绝（中文错误）。内置分类不能删除；仍被记录使用的分类不能删除；`deleteCategory` 成功返回 `true`，否则 `false`。
- 设置取值：`theme ∈ auto|light|dark`，`currency` 必须是长度为 1 的非空白字符（符号）。
- 导出 JSON：`{ app: 'qingji', version: 1, exportedAt: ISO字符串, records, categories, budgets, settings }`。
- `importJSON(text, mode)`：`mode` 为 `'merge'`（默认）或 `'replace'`。JSON 解析失败、信封不对（`app` 不是 `qingji` / `version` 不是 1 / `records` 不是数组）、文件里有非法记录或分类 → 抛中文 `Error`，并且**不改动**现有数据。`merge`：按 id 合并记录（已有则更新计 `updated`，没有则新增计 `added`），分类按 id 合并（文件里的自定义分类补充进来），预算按月合并，设置合法则应用；返回 `{ added, updated }`。`replace`：记录、分类、预算、设置整体替换为文件内容（分类缺失或为空时用默认分类），返回值同 merge。
- `exportCSV()`：首行表头 `id,kind,amount,date,category,account,note,createdAt`，每行一条记录（顺序同 `listRecords()`），金额用 `formatAmount`，`category` 列写分类中文名（找不到分类时写 id）；含逗号、双引号、换行的字段用双引号包裹并把内部双引号写成两个双引号。
- `subscribe(listener)`：返回取消订阅函数；每次成功变更后调用一次（读取不算变更），`clearAll` 也通知一次。变更 = 任何会让持久化内容变化的方法成功执行。
- `clearAll()`：清空记录、预算、设置恢复默认、分类恢复为 20 个内置分类。

## 自检

```
node tests/t202.mjs
```

退出码 0 才算完成；每个用例失败都会打印原因。

## 汇报（≤5 行中文）

- 改了哪些文件
- verify 命令与退出码
- 未完成/有疑问之处（没有写“无”）
