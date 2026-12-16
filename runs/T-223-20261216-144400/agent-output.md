# T-223 回收站 + 批量操作 · 实现报告

- 执行者：impl-t223（implementer）
- 时间：2026-12-16 17:42 – 17:56
- 契约：`tests/t223.mjs`（5 项全部通过）；未 commit

## 改动文件清单（仅 allowed_paths 内的 5 个文件）

| 文件 | 改动 |
|---|---|
| `js/store.js` | `deleteRecord()` 改为软删除：记录移入 `state.trash`（`[{ record, deletedAt }]`，同一 id 不重复）；新增 `listTrash()`（按删除时间倒序，返回浅拷贝）、`restoreRecord(id)`（id 冲突或记录已不合法时抛中文错误，回收站不变）、`purgeRecord(id)`、`emptyTrash()`；`applyDueRules(now)` 顺带清除 `deletedAt` 早于 30 天（`TRASH_KEEP_DAYS = 30`）的条目；持久化结构加 `trash` 并做归一化（`normalizeTrash`）；订阅通知新增 `trash` 类型（只动回收站时发出，删除 / 恢复仍按 `records` 发出）；回收站不进导出文件、不随导入改变，清空数据会连同回收站一起清空。 |
| `js/views/list.js` | 月份栏最右侧新增编辑开关 `edit-mode`（铅笔图标按钮，`aria-pressed`）；编辑模式下每行左侧出现复选框 `record-check`（`role="checkbox"` + `aria-checked`，46×46 热区），选中行加 `is-selected`；选中 ≥ 1 行时底部浮出批量操作条 `batch-bar`（`batch-count`「已选 N 笔」、`batch-category`「改分类」、`batch-delete`「删除」）；改分类弹层 `batch-category-sheet`（支出 / 收入两组 `batch-category-option`，含已隐藏分类，点选即写回并关闭弹层，保持编辑模式、清空选择）；批量删除走 `confirm-dialog`，确认后逐条 `deleteRecord`（进回收站）并 toast「已删除 N 笔，可在回收站恢复」；编辑框删除的确认文案改为「删除后进入回收站，30 天内可在设置页恢复」，toast「已删除，可在回收站恢复」。 |
| `js/views/settings.js` | 「数据」组新增「回收站」入口行 `trash-open`（amber 色块 + 垃圾桶图标，副标题「N 笔」，位于导入备份与清空所有数据之间）；新增回收站弹层 `trash-sheet`（复用 `presentSheet` 外壳：标题 + 副标题「删除的记录保留 30 天，到期自动清除」+ 关闭 `trash-close`），每条 `trash-row`：分类色图标圆 + 标题 + 副标题「金额 · 分类 · 删除于 M月D日」+ 「恢复」`trash-restore` / 「彻底删除」`trash-delete`（图标在上文字在下的 46px 高按钮）；空态「回收站是空的」；底部说明「共 N 笔 · 最早删除的一笔将于 M月D日 自动清除」+「清空回收站」`trash-empty`（确认框；为空时禁用）；恢复 / 彻底删除 / 清空后同步刷新设置页、明细与统计并 toast。 |
| `css/app.css` | 新增「编辑模式（批量操作）」与「回收站弹层」两段样式：`.edit-btn`、`.record-row.is-editing / .is-selected`、`.record-check`（方框与对勾用 `::before` / `::after` 纯 CSS 绘制）、`.batch-bar`（固定在 Tab 栏上方 12px，`batch-bar-in` 入场动画）+ `body.has-batch-bar .toast-host` 抬高提示、`.trash-body / .trash-sheet / .trash-list / .trash-row* / .trash-restore / .trash-delete / .trash-empty-state / .trash-nowrap`（含深色模式图标底色）。所有新增可点控件高度 ≥ 46px。 |
| `DESIGN.md` | 明细页新增第 9 条「编辑模式与批量操作（T-223）」；第 8 条补充删除进回收站；设置页「数据」组补 `trash-open`，新增第 7 条「回收站（T-223）」及 store 数据说明。 |

5 个文件均为 UTF-8 无 BOM。

## 测试结果

要求的全量命令 `node tests/run-all.mjs t223 t206 t207 t212 t216`（最终代码上重跑）：

```
PASS  t206.mjs  6/6   PASS  t207.mjs  7/7   PASS  t212.mjs  5/5
PASS  t216.mjs  5/5   PASS  t223.mjs  5/5   5/5 files passed
```

- `tests/t223.mjs` 5 项：T-223.1 单条删除进回收站 ✓、T-223.2 批量改分类 / 批量删除 ✓、T-223.3 回收站恢复 / 彻底删除 / 清空 ✓、T-223.4 30 天自动清理 ✓、T-223.5 无 JS 错误 ✓。
- 额外跑了整套 `node tests/run-all.mjs`（在最后一次「回收站副标题换行」微调之前跑的）：t201–t223 共 22 个文件全部 PASS；t224–t228 共 5 个文件 FAIL，失败项等待的都是尚不存在的控件（`net-worth`、`cat-budgets`、`lock-open`、`reminder-toggle` 等），属于后续尚未实现的卡，与本卡改动无关。
- 额外用临时脚本（放在仓库外的 `%TEMP%`，已删除）对新增状态做了 `tapTargets`（≥ 44px）与 `noOverflow` 检查：编辑模式 + 批量操作条、改分类弹层、回收站弹层（浅色 / 深色）均通过，无 JS 错误。

## 截图（runs/screenshots/）

测试自带：

- `t223-batch-mode.png`：编辑模式（批量删除后选择已清空，所以没有批量操作条）
- `t223-trash-empty.png`：回收站空态

补充截图（浅色 + 深色）：

- `t223-list-edit-idle.png` / `-dark.png`：明细页月份栏右侧的编辑开关
- `t223-batch-bar.png` / `-dark.png`：编辑模式选中 3 行 + 底部批量操作条
- `t223-batch-category.png` / `-dark.png`：「改分类」弹层
- `t223-delete-confirm.png` / `-dark.png`：编辑框删除确认（文案提到回收站）
- `t223-settings-trash-row.png` / `-dark.png`：设置页「数据」组的「回收站 4 笔」入口行
- `t223-trash-sheet.png` / `-dark.png`：回收站弹层（4 条，恢复 / 彻底删除按钮、底部说明与「清空回收站」）

## 契约问题（卡片文字 vs 测试）

1. **编辑模式开关并不存在**：卡片写「列表工具栏已有 `edit-mode` 切换」「`edit-mode` 已有」，但代码里原本没有任何编辑模式；本次在月份栏右侧新增了 `edit-mode` 铅笔按钮（测试只要求 `tap('edit-mode')` 后出现 `record-check`，所以不冲突，但卡片描述与事实不符）。
2. **批量改分类后是否退出编辑模式**：卡片写的是改分类后退出编辑模式；测试 T-223.2 在改分类之后还要点 `record-check[data-id="a3"]`，要求仍处于编辑模式。以测试为准：改分类后**保持编辑模式、清空选择**，退出需再点一次开关。请 lead 修卡。
3. 卡片要求顺带跑 t218，但 `tests/t218.mjs` 不存在（按 lead 指示忽略）。
4. 测试自带截图 `t223-batch-mode.png` 是在批量删除、选择清空之后拍的，看不到批量操作条；上面补充了 `t223-batch-bar.png`。
5. 测试提示（非缺陷）：T-223.3 用第二个 store 实例删除 a4 后必须 `page.reload()` 才能让页面看到——store 的内存状态不跨实例共享，真实使用只有一个实例，不受影响。
6. 保留天数没有冲突：卡片、测试（T-223.4 用 31 天前来验证）与 `prd.json` 标题都是 30 天，界面文案统一写「保留 30 天」。

## 其他

- 仓库里有一个不属于本次改动的未跟踪文件 `runs/probe-features.mjs`（14:22 创建，早于本次任务），我没有动它。
