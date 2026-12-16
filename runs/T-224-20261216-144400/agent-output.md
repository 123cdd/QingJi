# T-224 多账本 · implementer 报告

状态：实现完成，`node tests/run-all.mjs t224` 5/5，卡片要求的回归全绿。未 commit。

## 改动文件（全部在 allowed_paths 内）

| 文件 | 改动 |
|---|---|
| `js/store.js` | 新增 `books` / `activeBookId` 存储与账本接口；`listRecords` 默认只返回当前账本的记录；导出 / 导入 / 清空支持账本 |
| `js/views/settings.js` | 「账本」入口行、账本底部弹层、新建 / 改名对话框、删除确认；`row()` 支持自定义图标节点 |
| `js/views/list.js` | 多于一个账本时，头卡说明带上当前账本名（如“本月支出 · 旅行”）；只有一个账本时文案不变 |
| `css/app.css` | 账本弹层、账本行、对勾、新建 / 改名对话框的样式；线描图标通用类 `.icon-stroke` |
| `DESIGN.md` | 设置页第 2 条补充「账本」行；新增第 8 条“多账本（T-224）” |

未改动：`js/views/add.js`、`js/views/stats.js`。它们本来就只调用 `store.listRecords()` / `store.addRecord()`，记录归入哪个账本由 store 决定（不传 `bookId` 就记到当前账本），所以不需要改。

## 实现

- 数据（`js/store.js`）：`qingji.v1` 新增 `books` 数组与 `activeBookId`。账本 `{ id, name, createdAt, updatedAt }`，默认账本 `id = 'default'`（`DEFAULT_BOOK_ID`）、名称“日常”，可改名、不能删除。旧数据没有账本时，加载后自动补上默认账本，原有记录与周期规则都归入它。
- 记录与周期规则都带 `bookId`。`listRecords()` 不传参数只返回当前账本的记录，`listRecords({ book: 'all' })` 返回全部账本的记录；`addRecord` 不传 `bookId` 时记到当前账本。
- 接口：`listBooks()`、`getBook(id)`、`getActiveBookId()`、`addBook({ name })`、`renameBook(id, name)`、`deleteBook(id)`、`setActiveBook(id)`。名称规则：去掉首尾空格后 1～12 个字，不能与其它账本重名，否则抛中文错误。`deleteBook` 只能删空账本（默认账本也不能删），该账本的周期规则改归默认账本。
- 导出 JSON 含 `books`、`activeBookId` 与全部账本的记录；导入旧版备份（没有 `books`）时归入默认账本。导出 CSV 是全部账本的记录。清空数据会连同账本一起重置。
- 界面（`js/views/settings.js`）：设置页「账本」组第一行“账本”（副标题“当前「日常」 · 共 N 本”）→ 底部弹层（标题“账本”，关闭按钮，“新建账本”）。每个账本一行：点行中央切换到它（toast“已切换到「X」”），右侧是改名与删除两个图标按钮，默认账本没有删除按钮。新建 / 改名对话框的名称为空、超长或重名时，错误显示在表单内。删除账本先弹确认框；账本里还有记录时提示“账本「X」里还有 N 笔记录，请先删除这些记录”。
- 新增控件高度均 ≥ 46px（`tapTargets` 在弹层与对话框打开时均通过）。

## 测试结果

- `node tests/run-all.mjs t224 t203 t208 t211 t212 t216`（卡片要求的回归）加 `t206 t214 t222 t223`（明细页与设置页相关）：10/10 文件通过，分别为 t224 5/5、t203 6/6、t206 6/6、t208 9/9、t211 6/6、t212 5/5、t214 6/6、t216 5/5、t222 6/6、t223 5/5。
- 全量 `node tests/run-all.mjs`：23/27 文件通过。未通过的 t225、t226、t227、t228 是尚未实现的后续卡片（标签、日历、净资产、安全锁），与本卡无关。t218 不存在。
- 页面无 JS 错误、无横向溢出。

## 截图（`runs/screenshots/`）

- `t224-01-settings-entry.png`：设置页「账本」入口行
- `t224-02-sheet-single.png`：只有一个账本时的弹层（无删除按钮）
- `t224-03-dialog-new.png`：新建账本对话框
- `t224-04-sheet-two-books.png`：两个账本的弹层（当前账本高亮带对勾）
- `t224-05-dialog-rename.png`：修改账本名称对话框
- `t224-06-list-travel.png`：切换到「旅行」后的明细页（“本月支出 · 旅行”）
- `t224-07-settings-travel-active.png`：当前账本为「旅行」时的设置页
- `t224-01-settings-entry-dark.png`、`t224-02-sheet-single-dark.png`：深色模式
- `t224-books.png`：测试 t224 自动截的弹层

## 契约问题与需要 lead 决定的事

1. **测试错（已由 lead 修复）**：`tests/t224.mjs` 第 71 行原为 `eq(await storeEval(...).length, 2, …)`，成员访问先于 `await` 求值，这一句实际是 `await (promise.length)`，恒为 `undefined`。lead 已改为 `(await storeEval(...)).length`，重跑 5/5。
2. **卡片要求的图标不存在**：卡片写图标用 `book`（没有就用 `layers`），但 `js/icons.js` 的 60 个图标里两者都没有，且 `js/icons.js` 不在 allowed_paths。我在 `js/views/settings.js` 里内联了一个线描笔记本图标（`.icon-stroke`）。建议后续把 `book` 图标加进 `js/icons.js`。
3. **月预算没有按账本区分**：预算仍是全局的，而记录按账本分开，所以明细页与设置页的“已花”只是当前账本的支出，却拿去和全局预算比较。是否改成每个账本各自设预算，需要产品决定。
4. **回收站是全局的**：回收站不按账本筛选。删除空账本后，回收站里属于它的记录保持不动，之后恢复时归入默认账本。
5. **CSV 没有账本一列**：为了不改表头，导出 CSV 只有全部账本的记录，无法区分属于哪个账本；需要按账本导出时请用 JSON。
