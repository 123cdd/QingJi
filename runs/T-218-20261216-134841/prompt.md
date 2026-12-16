# 任务卡 T-218：分类图标只能点选 —— 去掉“手填图标名”输入框与重复的添加/保存按钮

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t208.mjs`（用例 2 已改为点选图标流程）、`tests/t216.mjs`（用例 4 已改为：DOM 中不得有 `input[data-testid="cat-icon"]`、点选后 `aria-pressed="true"`、保存后 `storeCategories()` 里该分类 `icon === 'receipt'`）、`tests/t217.mjs`（返回键用例依赖 `cat-add` 展开 / `cat-add-save` 收起后不在 DOM）、`js/views/settings.js`（第 541–620 行附近的分类编辑器）、`css/app.css` 中 `.cat-editor*`/`.icon-picker*`/`.cat-icon-input` 规则、`DESIGN.md` 的分类编辑器一节。

## 背景

用户在设置页看到分类编辑器里有一个占位文字为“图标名，如 food”的文本框，问“图标怎么是通过文件添加的”。原因是为了迁就旧测试契约保留了隐形输入框和“添加/保存”两个按钮。现在契约已改（lead 已入库），请把交互改干净：

## 允许修改的文件（仅这些）

- `js/views/settings.js`
- `css/app.css`
- `DESIGN.md`

**禁止**修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`js/` 下其他文件。可以读、可以跑测试。

## 必须做到

1. **删除 `cat-icon` 文本输入框**（DOM 中不得存在 `input[data-testid="cat-icon"]`），同时删掉 `.cat-icon-input`、`is-stealth`、“上面没选图标时，也可以手动填图标名”等相关代码与样式。图标名只由 `icon-picker` 点选决定（保存在编辑器内部的变量里）。
2. **单一提交按钮**：编辑器展开后只有 `cat-add-save`（文案「添加分类」或「保存」）一个提交按钮；`cat-add` 只负责展开编辑器（放在“分类管理”行或收起态的编辑器上，文案如「新增分类」），不再是 submit。删掉重复的按钮逻辑。
3. **选中态**：点选的 `icon-option` 带 `aria-pressed="true"`，其余为 `"false"`；再次点同一图标保持选中；切换支出/收入时如果当前图标不属于该类型的推荐集合，可自动换一个推荐图标（非必须，但不要出现“没有选中任何图标就保存”的情况——未选中时默认选第一个图标，并在提示文字里说明）。
4. **编辑器收起/返回键行为不变**：`cat-add-save` 只在展开时存在于 DOM；收起按钮与安卓返回键都走 `collapseEditor()`；保存成功后自动收起并弹出 toast。
5. **DESIGN.md**：把分类编辑器一节的描述改成与实现一致（点选图标、单按钮）。
6. 深色模式与 360px 宽度下编辑器不溢出、按钮 ≥44。

## 完成标准

`node tests/run-all.mjs t208 t216 t217` 三份契约全绿，且 `node tests/run-all.mjs t204 t210 t211` 不回归。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。完成后用 `read_image` 看 `runs/screenshots/t216-settings*.png` 与 `t217-*.png` 里编辑器的样子。

## 约束

纯 ES modules；UTF-8 无 BOM；不改路由与存储格式；不改任何现有 `data-testid` 与文案（新增可以）；不渲染 emoji；所有可点控件 ≥44；`input` 字号 ≥16px。

## 交付

写 `runs/T-218-20261216-134841/agent-output.md`：改了什么、测试结果、截图自评。最后回复一段简短总结。
