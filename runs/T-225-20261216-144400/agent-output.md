# T-225 标签 —— 实现报告（implementer：impl-t225）

## 改动文件（仅 allowed_paths 内的 6 个文件，未 commit）

| 文件 | 改动 |
|---|---|
| `js/domain.js` | 新增并导出 `TAG_MAX_COUNT = 6`、`TAG_MAX_LENGTH = 10`、`normalizeTags(tags)`（去首尾空格 / 去空 / 按顺序去重，非数组返回 `[]`）、`validateTags(tags)`（返回 `null` 或中文文案：「标签格式不正确」「标签最多 6 个」「标签不能为空」「标签不能超过 10 个字」）、`parseTagInput(text)`（把输入按空格 / 中英文逗号 / 顿号拆成多个标签并规范化）；`createRecord` 透传 `tags`（拷贝一份，缺省 `[]`）；`validateRecord` 在金额校验之后、转账分支之前调用 `validateTags`，三种类型都会检查，没有 `tags` 字段的旧数据视为合法 |
| `js/store.js` | `RECORD_FIELDS` 加入 `'tags'`；`normalizeRecord` 规范化 `tags`（读入 / 导入 / 回收站恢复都走这里）；`buildRecord` 与 `updateRecord` 先规范化再校验，不合法时抛中文 `Error` 且原记录不变；`listRecords({ keyword })` 除备注、分类名外还匹配任一 `tag.includes(keyword)`；新增 `listTags()` 返回 `[{ tag, count }]`（统计所有账本的记录，回收站不计，按次数倒序、次数相同按首次出现先后）并写进 JSDoc 的返回类型表；文件头注释补充标签说明 |
| `js/views/add.js` | 备注 / 日期下方新增「标签」区 `[data-testid="tags"]`：`tag-input`（placeholder「添加标签，回车确认」）+ `tag-add`（「添加」，高 46px）；回车（已阻止表单隐式提交）或点按钮添加，输入清空；已添加的标签为 `tag-chip[data-tag]`（整颗是按钮，点一下移除，`×` 为装饰）；下方为历史建议 `tag-suggest[data-tag]`（排除已添加，最多 8 个，点击添加）；超过上限时 toast 中文错误且不加入、输入框文字保留；保存时写入 `tags`，输入框里未确认的文字会先自动加入（不合法时提示并取消这次保存）；「保存」清空标签，「再记一笔」保留；点「最近」记录回填时带回标签 |
| `js/views/list.js` | 有标签的记录在副标题下方渲染 `record-tags` > `record-tag[data-tag]`（纯文字，不带 svg，行内仍只有一个 svg）；行的 `aria-label` 追加标签；编辑框备注下方新增「标签」字段：`edit-tags` 输入框 + `edit-tag-add` 按钮 + `tag-chip[data-tag]`，回车即添加（不提交表单），保存时未确认的文字自动加入，不合法时在 `edit-error` 显示并保持对话框打开；搜索框 placeholder / aria-label 改为「搜索备注、分类或标签」 |
| `css/app.css` | 文件末尾新增「标签」样式块：`.tag-field`、`.tag-add`（46px）、`.add-pill-mark`（胶囊左侧的 `#` 号）、`.tag-chips` / `.tag-suggest-row`（flex 换行，`[hidden]` 不占位）、`.tag-chip`（浅主色底）、`.tag-suggest`（虚线描边 + CSS 画的 `+`）、`.record-tags` / `.record-tag`（12px 小标签）。深色模式直接复用现有令牌 |
| `DESIGN.md` | §4 组件表新增「标签」一行；记一笔页新增第 8 条「标签」（原第 8 条键盘区顺延为第 9 条）；明细页第 3 条（搜索匹配标签）、第 5 条（行内小标签）、第 8 条（编辑框的标签字段与报错）补充说明 |

未改动：`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs` 及其他文件。`git status` 里的 `M tests/t225.mjs` 是 lead 修测试的改动，`?? runs/probe-features.mjs` 不是我创建的文件。

## 测试结果

- `node tests/run-all.mjs t225`：**5/5 通过**（PASS）。
- 卡片要求的回归 `t204 t206 t207 t213`：4 个文件全部 PASS（t206 6/6、t207 7/7、t213 8/8；t204 通过，输出只看到了 PASS 汇总行）。
- 额外跑的 `t214`（明细行 svg 数契约）、`t219`、`t221`、`t223` 等也通过。
- 全量 `node tests/run-all.mjs`：**t201–t225 共 24 个文件全部 PASS**（其中 t218 不存在）；t226 / t227 / t228 失败，是尚未实现的后续卡（日历视图、资产走势、安全锁），与本卡无关。
- 另外用临时脚本（stdin 传入，未落盘）在浅色和深色下各验证了一遍：明细页 / 编辑框 / 记一笔页的 `noOverflow` 与 `tapTargets`（≥44px）均通过，页面 JS 错误为 0；编辑框输入「加班，周末」回车后得到 2 个 chip、输入框清空；输入 11 个字的标签再保存 → `edit-error` 显示「标签不能超过 10 个字」且对话框保持打开；记一笔页同样提示「标签不能超过 10 个字」且标签数不变。

## 截图（`runs/screenshots/`）

- `t225-tags.png` —— 契约测试产出的记一笔页（已添加的标签被移除后的状态 + 建议区）
- `t225-add-tags.png` / `t225-add-tags-dark.png` —— 记一笔页：3 个已添加标签 + 5 个建议 chip
- `t225-list-tags.png` / `t225-list-tags-dark.png` —— 明细页：带标签的记录行（含 10 字长标签、长备注折行）
- `t225-edit-tags.png` / `t225-edit-tags-dark.png` —— 编辑框的「标签」字段（输入框 + 添加 + chip）
- `t225-edit-tags-error.png` / `t225-edit-tags-error-dark.png` —— 编辑框里标签超长时的 `edit-error` 提示
- `t225-search-tag.png` / `t225-search-tag-dark.png` —— 搜索「报销」只命中靠标签匹配的那一条

## 契约问题与需要 lead 知道的事

1. **已由 lead 修复的测试错**：原 `tests/t225.mjs` 第 48–49 行先 `fill('search', '')` 再 `tap('search-clear')`。搜索框为空时清除按钮本来就隐藏（`js/views/list.js` 的 `syncSearchClear`），所以点击必然超时。lead 采用了方案 A（删掉 `fill('')`，保留点击清除按钮并等待 a1 行重新出现），我没有为了迁就测试去改清除按钮的显隐规则。
2. **卡片文字与测试不一致**：卡片写的是 `searchRecords(q)` 和「`validateRecord` 所在的 domain（`js/store.js`）」，实际代码里没有 `searchRecords`，搜索是 `store.listRecords({ keyword })`，`validateRecord` / `createRecord` 在 `js/domain.js`。我按实际代码实现：标签匹配加在 `listRecords`，纯函数（`normalizeTags` / `validateTags` / `parseTagInput` / 上限常量）放在 `js/domain.js`，需要读记录的 `listTags()` 放在 `js/store.js`。卡片写的错误文案「标签最多 6 个」「标签不能超过 10 个字」原样采用，测试只断言“包含中文且不等于 ok」。
3. **卡片没写、我按测试补上的行为**：T-225.3 是在 `edit-tags` 里输入「通勤」后直接点保存（没有点添加、没有回车），所以编辑框保存时会把输入框里未确认的文字自动加入；记一笔页保存时也做了同样处理，两处保持一致。
4. **建议卡片文字与测试的差异**：卡片写建议区「最多 8 个」，测试只检查了 `tag-suggest[data-tag="通勤"]` 可点；我按卡片实现为 8 个。
5. **超出卡片范围、没有做的事**：CSV 导出不包含标签列（`CSV_HEADER` 没有这一列，卡片只要求 JSON 导入导出带上 tags）；模板（「存为模板」）不保存标签；明细行上的小标签不可点击（卡片只要求显示）。
6. **不在我权限内的文档**：`README.md` 第 169 行仍写「搜索备注或分类」，现在搜索也匹配标签，建议 lead 顺手更新。

## 补充 1：CSV 的 tags 列 —— 上报与 lead 的决定（19:05）

这一轮**没有改任何代码**，原因如下，等 lead 决定后再动手：

1. **追加 `tags` 列会让两个既有契约测试变红。** `tests/t202.mjs` 第 181 行和 `tests/t208.mjs` 第 91 行都断言 CSV 第一行**完全等于** `id,kind,amount,date,category,account,note,createdAt`。表头加上 `,tags` 之后这两处必然失败，所以「追加 tags 列」和「t202 保持通过」无法同时成立。这两个测试只能由 lead 修改。另外，之前加账本功能时有意没有给 CSV 加列（`js/store.js` 里 `exportCSV` 上方的注释写着“CSV 里没有账本一列，表头保持不变”），是否为标签破例需要 lead 明确。
2. **`importCSV` 在代码里不存在。** 整个项目只有 `exportCSV`；设置页的「导入备份」只接受 `.json`（`js/views/settings.js` 里 `accept: '.json,application/json'`，调用 `store.importJSON`）。CSV 目前只能导出、不能导入，所以「importCSV 按 `;` 拆分并走 validateTags」没有可以修改的函数。卡片验收第 4 条括号里的「旧文件无此列仍可导入」按 JSON 备份理解已经成立：没有 `tags` 字段的旧记录经 `normalizeRecord` 得到 `tags: []`，`validateRecord` 放行（t202.10、t208.7 均通过）。

当时工作区状态不变：t225 5/5、t204 / t206 / t207 / t213 通过、t202 通过。

lead 的决定：选 A —— 加 `tags` 列，`tests/t202.mjs` 与 `tests/t208.mjs` 的表头期望值由 lead 修改；不做 CSV 导入（验收里的“旧文件可导入”按 JSON 备份理解）。结果见下一节。

## 补充 2：CSV 已加上 tags 列（19:07）

1. **改动**：只改了 `js/store.js`。
   - `CSV_HEADER` 改为 `id,kind,amount,date,category,account,note,createdAt,tags`。
   - `exportCSV` 在每行末尾追加标签列 `tags.join(';')`，没有标签时为空；沿用原有的 `csvCell` 转义（含逗号、引号或换行时整格加引号，引号写成两个）。
   - 文件头和 `exportCSV` 上方的两处注释同步更新。
2. **实际输出核对**（在 node 里直接调用 `createStore().exportCSV()`，脚本没有保存到项目里）：
   - 表头 9 列；标签 `["出差","报销"]` 导出为 `出差;报销`；没有标签的行以空字段结尾。
   - 标签 `["a,b", '说"好"']` 导出为 `"a,b;说""好"""`，按 CSV 规则解析后还原为 `a,b;说"好"`。
   - `tags` 不是数组时（例如字符串）导出为空；转账记录同样带标签列。
3. **已知限制**：标签里允许出现「;」（校验只限制个数和长度），所以 `["x;y"]` 和 `["x","y"]` 在 CSV 里都是 `x;y`，无法区分。CSV 只导出不导入，数据不会丢，只是在表格软件里看不出标签的边界。要避免可以在 `validateTags` 里禁止「;」，这属于校验规则的变更，我没有擅自修改。
4. **测试**：`node tests/run-all.mjs t225 t202 t204 t206 t207 t208 t213`，7 个文件全部通过（退出码 0）：t202 12/12、t204 6/6、t206 6/6、t207 7/7、t208 9/9、t213 8/8、t225 5/5。`tests/t202.mjs` 第 181 行和 `tests/t208.mjs` 第 91 行的表头期望值已由 lead 改成带 `,tags` 的新表头。
5. **文件检查**：`js/store.js`、`js/domain.js`、`js/views/add.js`、`js/views/list.js`、`css/app.css`、`DESIGN.md` 都是 UTF-8 无 BOM。
6. **文档**：`DESIGN.md` 记一笔页「标签」一条补充了导出说明（JSON 备份带 `tags`，旧备份导入后为空标签；CSV 最后一列是 `tags`，多个用「;」连接，只导出不导入）。`README.md` 不在 `allowed_paths`，没有改。
7. **截图**：这一轮只改了导出内容，界面没有变化，沿用上面的截图。
