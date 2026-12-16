# 任务卡 T-225：标签 —— 记录可打多个标签（≤6 个，每个 ≤10 字），记一笔页输入/建议，列表行显示，搜索可按标签匹配

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t225.mjs`（本卡契约，以它为准）、`js/store.js`（`normalizeRecord`/`RECORD_FIELDS`/`validateRecord` 所在的 domain；搜索 `searchRecords` 的匹配逻辑；`exportJSON/importJSON`）、`js/domain.js`（`validateRecord`、`createRecord`）、`js/views/add.js`（备注输入区、`renderBlocks`、保存流程、编辑框在 `js/views/list.js`）、`js/views/list.js`（行渲染、编辑框 `edit-note` 旁加标签编辑）、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/store.js`、`js/domain.js`、`js/views/add.js`、`js/views/list.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t225`。

## 数据契约

- 记录新增 `tags: string[]`：`normalizeRecord` 规范化为去首尾空格、去空、去重（保留顺序）的数组；`validateRecord`：最多 6 个，每个 1～10 字，否则抛中文 Error（如「标签最多 6 个」「标签不能超过 10 个字」）；`createRecord(input)` 透传 `input.tags`（缺省 `[]`）；`RECORD_FIELDS` 加入 `tags`。
- `searchRecords(q)`：除现有字段外，匹配任一 `tag.includes(q)`。
- `listTags()`（可选）：返回所有记录出现过的标签及使用次数，按次数倒序——用于「建议」。
- `exportJSON/importJSON` 自然带上 tags。

## 必须做到（以 tests/t225.mjs 为准）

1. 记一笔页备注输入下方新增「标签」块 `[data-testid="tags"]`：输入框 `[data-testid="tag-input"]`（placeholder「添加标签，回车确认」）+ 按钮 `[data-testid="tag-add"]`（「添加」）；回车或点按钮添加到当前标签集，输入清空。
2. 当前标签以 chips 显示：`[data-testid="tag-chip"][data-tag]`，每个带 × 可移除（再点一次 chip 也移除）；超过 6 个或超长时 toast 中文错误且不添加。
3. 建议区 `[data-testid="tag-suggest"][data-tag]`（来自历史标签，排除已添加的，最多 8 个），点击添加。
4. 保存记录时把标签写入 `tags`。
5. 列表行：有标签时在副标题下显示 `record-tags`，内含小标签 `record-tag[data-tag]`。
6. 编辑框：`[data-testid="edit-tags"]`（同样的输入 + chips，可增删），保存后行上更新。
7. 搜索「报销」能找到只靠标签匹配的记录。
8. 全部控件 ≥44px、`noOverflow` 通过、深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t225 t204 t206 t207 t213`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t225-*.png`）、契约不合理之处。不要自己 commit。
