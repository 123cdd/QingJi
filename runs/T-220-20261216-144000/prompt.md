# 任务卡 T-220：转账 —— 记一笔页新增「转账」类型（从 → 到），不计收支

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t220.mjs`（本卡契约，以它为准）、`js/domain.js`（`createRecord/validateRecord`）、`js/store.js`（记录的 normalize/校验/导入导出/CSV）、`js/stats.js`（`isCountable`、`summarize`、`accountBalances` 等）、`js/views/add.js`（类型切换、分类区、账户区、保存流程）、`js/views/list.js`（行渲染、编辑框、筛选面板的「类型」chips）、`css/app.css` 中 `.add-hero[data-kind]`、`.record-row`、`.chip` 相关规则、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/domain.js`、`js/store.js`、`js/stats.js`、`js/views/add.js`、`js/views/list.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件（含 `tests/`、`prd.json`、`progress.txt`、`js/app.js`）。可以读测试、运行 `node tests/run-all.mjs t220`。

## 数据契约

- 新类型 `kind: 'transfer'`：`account` = 转出账户 id，新增字段 `toAccount` = 转入账户 id，`categoryId` 为空字符串 `''`，`note` 可选。
- `js/domain.js`：`createRecord(input)` 透传 `toAccount`（非 transfer 时为 `''`）；`validateRecord(rec, categories)` 在 `kind === 'transfer'` 时要求 `account` 与 `toAccount` 都是合法账户名且 **两者不同**、`amountCents > 0`，不校验分类；错误文案中文（如「转出账户与转入账户不能相同」）。`KINDS`/类型枚举加入 `transfer`。
- `js/store.js`：`normalizeRecord` 保留 `toAccount`（字符串，缺省 `''`）；`RECORD_FIELDS` 加入 `toAccount`（updateRecord 可改）；`exportJSON/importJSON` 自然带上；`exportCSV` 列不变（转账行 category 为空即可），但 `importJSON` 要能读回含 transfer 的备份。旧数据无 `toAccount` 字段 → `''`。
- `isCountable(record)` 与所有统计：`transfer` **不计入**收支（summarize / breakdownByCategory / dailySeries / monthlyTrend / monthReport / budgetProgress / frequentCategories 全部跳过）。
- `accountBalances`：`transfer` 对 `account` 减、对 `toAccount` 加（两边都按 account id 或 name 匹配，与现有逻辑一致）；返回行结构不变。

## 必须做到（以 tests/t220.mjs 为准）

1. 记一笔页类型切换加第三个按钮 `[data-testid="kind-transfer"]`「转账」，与「支出/收入」同一组分段控件，`aria-pressed` 互斥；hero 的 `data-kind` 同步为 `transfer`，标题文案「转账金额」。
2. 选中转账时：显示 `[data-testid="transfer-from"]`（从）与 `[data-testid="transfer-to"]`（到）两个 `<select>`（默认 现金 → 微信，选项来自 store 的账户表，文字「从 现金」「到 微信」），**分类区（`[data-testid="category"]` 的整块）不渲染**，常用分类/最近记录两块也隐藏；两个 select 与标签 ≥ 44px 高，字号 ≥ 16px。
3. 保存：金额 > 0、from ≠ to，否则 toast 中文错误；成功后与其他类型一样 toast 并按「保存/再记一笔」处理。
4. 列表行：`record-row` 加 `data-kind="transfer"`（现有 data-kind 已有，确认值正确），左侧图标圆用「转账」图标（icons.js 里有 `repeat`/`transfer` 类图标就用，没有就用 `repeat`），标题为备注或「转账」，副标题「现金 → 微信」，`record-amount` 文本为**不带正负号**的两位小数。
5. 编辑框：`[data-testid="edit-kind-transfer"]` 按钮；转账时显示 `[data-testid="edit-from"]`（可复用现有 `edit-account`，但测试要求 `edit-to`）——提供 `edit-to` select；保存校验同上，错误显示在 `edit-error`（已存在）。
6. 筛选面板「类型」chips 增加「转账」（`filter-kind` data-value="transfer"）。
7. 其余既有测试必须继续通过（verify 命令会跑 t201/202/203/205/211/212）。
8. 设计：沿用 `DESIGN.md` 的色彩与间距体系；转账类型 hero 的渐变色与支出（暖）/收入（冷）区分，用中性蓝紫系，深浅色模式都要可读。

## 交付

完成后运行 `node tests/run-all.mjs t220 t201 t202 t203 t205 t211 t212`，全绿后在最终回复里给出：改动文件清单、每个测试的结果摘要、截图路径（`runs/screenshots/t220-*.png`，至少一张转账模式的记一笔页与一张列表页）、以及任何你认为契约不合理的地方。不要自己 commit。
