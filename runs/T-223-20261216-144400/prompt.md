# 任务卡 T-223：回收站与批量操作 —— 删除进回收站（30 天自动清理）、恢复/彻底删除；列表批量改分类/删除

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t223.mjs`（本卡契约，以它为准）、`js/store.js`（records/trash 的存法照 templates 的模式；`deleteRecord` 目前是物理删除，要改为软删除；`applyDueRules` 已存在，在其中加清理逻辑）、`js/views/list.js`（工具栏、`edit-mode` 已有、行渲染、编辑框、筛选面板）、`js/views/settings.js`（`row()`、分组、弹层 `openAccountsSheet` 写法、data 组）、`js/ui.js`、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/views/list.js`、`js/views/settings.js`、`js/store.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t223`。

## 数据契约

- store 新增 `trash: Array<{ record, deletedAt }>`（`deletedAt` ISO 字符串），持久化在 `qingji.v1.trash`，旧数据 → `[]`。
- `deleteRecord(id)`：改为软删除——从 records 移除并放入 trash，返回 true；`getRecord(id)` 对已删除记录返回 `null`。`deleteRecord` 之外不得改变既有 API 行为（`listRecords` 不含回收站）。
- `listTrash()` → 按删除时间倒序的 `[{ record, deletedAt }]` 浅拷贝；`restoreRecord(id)` → 从 trash 移回 records（id 冲突或校验失败时抛中文 Error）；`purgeRecord(id)` → 彻底删除一条；`emptyTrash()` → 清空；`applyDueRules(now)` 开头增加：删除 `deletedAt` 早于 `now - 30 天` 的回收站条目。
- `exportJSON` 不含 trash；`importJSON` 不处理 trash；`clearAll` 清空 trash；`subscribe` type 增加 `trash`。

## 必须做到（以 tests/t223.mjs 为准）

1. 列表工具栏已有 `edit-mode` 切换。进入编辑模式后每行左侧出现复选框 `[data-testid="record-check"][data-id]`（≥44px 热区）；选中 ≥1 行时底部浮出 `[data-testid="batch-bar"]`：`[data-testid="batch-count"]` 文本「已选 N 笔」、`[data-testid="batch-category"]`（改分类）、`[data-testid="batch-delete"]`（删除）。
2. 批量改分类 → 打开分类选择弹层 `[data-testid="batch-category-sheet"]`，选项 `[data-testid="batch-category-option"][data-id]`（现有分类全部可选）；点选后批量更新这些记录的 categoryId，toast，退出编辑模式。
3. 批量删除 → `confirmDialog` → 确定后软删除所选记录，toast。
4. 设置页「数据」组（`data-name="data"`）新增行 `[data-testid="trash-open"]`：图标 `trash`，标题「回收站」，副标题「N 笔」。点击打开底部弹层 `[data-testid="trash-sheet"]`（标题 + 关闭 `[data-testid="trash-close"]` + 列表 + 底部 `[data-testid="trash-empty"]`「清空回收站」）。空态「回收站是空的」。
5. 回收站行 `[data-testid="trash-row"][data-id]`：显示记录标题/金额/分类 + 「删除于 M月D日」；右侧 `trash-restore`（恢复）与 `trash-delete`（彻底删除，→ confirmDialog）两个图标按钮。恢复后立即从回收站消失。
6. 全部控件 ≥44px、`noOverflow` 通过、深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t223 t206 t207 t212 t216`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t223-*.png`）、契约不合理之处。不要自己 commit。
