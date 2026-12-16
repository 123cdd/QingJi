# 任务卡 T-221：模板记账 —— 把当前一笔存为命名模板，记一笔页一键套用

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t221.mjs`（本卡契约，以它为准）、`js/store.js`（state 结构、normalize、exportJSON/importJSON、clearAll、commit/subscribe 的写法——照同样模式新增 templates）、`js/views/add.js`（类型/金额/分类/账户/备注的状态：`state.kind`、金额、`state.categoryId`、`state.account`、note 输入；`renderBlocks` 的常用分类/最近记录两块是现成的「块」写法）、`js/ui.js`（`openModal`、`confirmDialog`、`toast`、`h`）、`css/app.css` 中 `.add-block`、`.chip`、`.recent-item`、`.freq-row` 相关规则、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/store.js`、`js/views/add.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t221`。

## 数据契约

- store 新增 `templates: Array<{ id, name, kind, amountCents, categoryId, account, note, createdAt, updatedAt }>`，持久化在 `qingji.v1.templates`；旧数据没有该字段 → `[]`。
- API：`listTemplates()`（按 createdAt 升序的浅拷贝）、`addTemplate({ id?, name, kind, amountCents, categoryId, account, note })`（name 去首尾空格、1～12 字，否则抛中文 Error；kind ∈ expense|income；amountCents ≥ 0 整数；id 自动生成 `t-N`）、`deleteTemplate(id)`；`clearAll()` 重置 templates；`exportJSON()` 带 `templates`；`importJSON` 两种模式都合并/替换 templates（旧备份没有该字段 → 不动现有模板）；`subscribe` 的 type 增加 `templates`。

## 必须做到（以 tests/t221.mjs 为准）

1. 记一笔页底部操作区加「存为模板」按钮 `[data-testid="template-save"]`（与「保存」「再记一笔」同排或紧随其后，≥44px）。点击打开 `[data-testid="template-dialog"]`（openModal，表单）：`[data-testid="template-name"]`（text，maxlength 12，placeholder「模板名称，如 打车」）、取消、`[data-testid="template-save-confirm"]`。名称为空 → 行内中文错误。保存成功 → toast「已存为模板」，模板区立即出现。
2. 模板区 `[data-testid="templates"]`：**没有模板时整块不渲染**；有模板时放在「常用分类」块之前，标题「模板」+ 右侧 `[data-testid="template-manage"]` 图标按钮（管理/完成，aria-pressed 切换），内容为横向滚动的 chips：`[data-testid="template-chip"][data-name]`，显示名称 + 金额（有金额时，如「打车 ¥25.00」）。
3. 点 chip（非管理模式）→ 套用：设置类型（含 hero 的 data-kind/aria-pressed）、金额（有金额才覆盖，否则保留当前输入）、分类（模板分类已不存在则留空）、账户、备注；不保存，用户再按「保存」。套用后 toast「已套用模板」。
4. 管理模式：点 chip → `confirmDialog`（标题「删除模板」）→ 确定 → 删除；模板删空后整块消失；再点「完成」退出管理模式。
5. `tapTargets` 与 `noOverflow` 在模板区通过；chips ≥44px 高。

## 交付

完成后运行 `node tests/run-all.mjs t221 t205 t210 t213 t214`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t221-*.png`）、契约不合理之处。不要自己 commit。
