# 任务卡 T-224：多账本 —— 新建/重命名/删除/切换账本，记录归属账本，列表只显示当前账本

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t224.mjs`（本卡契约，以它为准）、`js/store.js`（books 的存法照 templates；`listRecords` 当前直接返回 `state.records`；`normalizeRecord`、`addRecord`、`exportJSON/importJSON`、`clearAll`）、`js/views/settings.js`（`row()`、分组、账户管理弹层 `openAccountsSheet` 的结构——账本弹层照此实现）、`js/views/add.js`（保存时给记录带 bookId）、`js/views/list.js`（列表标题/副标题可显示当前账本名）、`js/views/stats.js`（统计只用当前账本记录）、`js/ui.js`、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/views/settings.js`、`js/views/add.js`、`js/views/list.js`、`js/views/stats.js`、`js/store.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t224`。

## 数据契约

- `books: Array<{ id, name, createdAt, updatedAt }>`，持久化在 `qingji.v1.books`；首次启动若无 books 则写入默认 `{ id: 'default', name: '日常', createdAt, updatedAt }` 并把 `activeBookId` 设为 `'default'`（旧数据迁移：所有无 `bookId` 的记录补 `bookId: 'default'`）。
- 记录新增 `bookId`（`normalizeRecord` 保留，缺省 `'default'`；`RECORD_FIELDS` 不含它，`createRecord(input)` 透传 `input.bookId`，缺省当前账本）。
- API：`listBooks()`、`addBook({ name })`（name 1～12 字，去重，中文 Error）、`renameBook(id, name)`、`deleteBook(id)`（默认账本 `'default'` 或仍有记录的账本不可删，抛中文 Error）、`setActiveBook(id)`、`getActiveBookId()`。
- `listRecords(filter)`：`filter.book === 'all'` 时返回全部账本的记录；否则只返回 `bookId === activeBookId` 的记录。**其他统计 API（`summarize`、`breakdownByCategory` 等）接收的是 records 数组，不需要改**——调用方传入的 records 已经按当前账本过滤。
- `exportJSON()` 带 `books` 与 `activeBookId`；`importJSON` 两种模式都恢复 books/records 的 bookId；`clearAll` 重置为默认账本；`subscribe` type 增加 `books`。

## 必须做到（以 tests/t224.mjs 为准）

1. 设置页「账本」组（`data-name="ledger"`）顶部新增行 `[data-testid="book-open"]`：图标 `book`（没有就用 `layers`），标题「账本」，副标题为当前账本名。点击打开底部弹层 `[data-testid="book-sheet"]`（标题「账本」+ 关闭 `[data-testid="book-close"]` + 账本列表 + 底部「新建账本」`[data-testid="book-add"]`）。
2. 账本行 `[data-testid="book-row"][data-name]`：名称 + 记录笔数；当前账本高亮并带勾选图标；点行 → `setActiveBook` → 关闭弹层 → toast「已切换到 <账本名>」→ 列表与统计刷新。
3. 新建/重命名共用表单 `[data-testid="book-dialog"]`：`[data-testid="book-name"]`、取消、`[data-testid="book-save"]`；重命名入口为行右侧 `[data-testid="book-rename"]`，删除为 `[data-testid="book-delete"]`（→ confirmDialog；有记录时被拒绝并 toast 中文原因）。
4. 记一笔保存的记录 `bookId` = 当前账本；列表页顶部（标题区）显示当前账本名（切换后变化）。
5. 全部控件 ≥44px、`noOverflow` 通过、深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t224 t203 t208 t211 t212 t216`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t224-*.png`）、契约不合理之处。不要自己 commit。
