# T-222 周期记账 · 实现报告（implementer：impl-t222）

## 改动文件（仅 allowed_paths）

| 文件 | 改动 |
|---|---|
| `js/store.js` | 新增规则数据与 API：`listRules()` / `addRule(input)` / `deleteRule(id)` / `applyDueRules(now = new Date())`；`validateRule`（中文报错）、`normalizeRule`；记录构造抽成 `buildRecord`（`addRecord` 与补记共用），`normalizeRecord` 保留 `ruleId`（不计入 `RECORD_FIELDS`）。`state.rules` 进入持久化、`exportJSON`、`importJSON`（merge 按 id 合并、replace 整体覆盖、旧备份没有 `rules` 字段时 merge 保留 / replace 清空）、`clearAll`；`subscribe` 的变更类型新增 `'rules'`。 |
| `js/app.js` | `boot()` 里初始化 store 之后、渲染视图之前调用 `applyDueRules()`；补记到记录时 toast「周期记账：已补记 N 笔」；`visibilitychange`（回到可见）与 `pageshow` 时再补记一次（幂等）。 |
| `js/views/settings.js` | 「账本」组新增行 `rules-open`（repeat 图标，副标题「N 条」）；底部弹层 `rules-sheet`（标题 / 关闭 `rules-close` / 规则列表 / 空态「还没有周期规则」/ 底部「新增规则」`rule-add`）；规则行 `rule-row`（类型色块 + 「每月 1 日 · 房租」+「¥1500.00 · 现金」+ 删除 `rule-delete` → 确认框）；新增规则对话框 `rule-dialog`（类型分段 `rule-kind-*`、`rule-amount`、`rule-category`、`rule-account`、转账时 `rule-to`、`rule-note`、`rule-freq`、`rule-day`、`rule-until`、`rule-error`、`rule-cancel` / `rule-save`）。账户弹层与周期弹层共用新抽出的 `presentSheet()` 外壳（点遮罩 / Escape / 关闭按钮 / 返回键，120ms 滑出动画）。 |
| `css/app.css` | 新增「周期记账」样式段：`.rules-body` / `.rules-sheet` / `.rule-list` / `.rule-row*` / `.rule-empty` / `.rule-dialog` / `.rule-grid` / `.rule-hint` / `.rule-error`；全部用现有令牌（`--surface-2`、`--muted`、`--danger`、`--primary`），深色模式自动适配；`.rule-dialog [hidden]` 修正了 `.field` 的 flex 盖掉 `[hidden]` 的问题。 |
| `DESIGN.md` | 设置页一节补充第 6 条「周期记账」：入口行、弹层、规则行、对话框各字段与数据契约。 |

未改动：`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`。没有 git commit。

## 测试结果

`node tests/run-all.mjs t222 t216 t217 t218`

- `t222.mjs` **6/6 通过**（T-222.1 ～ T-222.6）
- `t216.mjs` 5/5 通过（回归）
- `t217.mjs` 6/6 通过（回归：五种视口无溢出、可点控件 ≥ 44、深色模式、返回键、零 emoji）
- `t218.mjs` **不存在**（tests/ 里是 t217 → t219），所以命令实际只跑了上面三个文件；`3/3 files passed`。
- 额外回归 `t208.mjs` 9/9 通过（预算 / 分类 / 主题 / 货币 / 导入导出 / 清空）。

额外的自检脚本（放在系统临时目录，不在项目内）用 46px 的门槛检查了新界面，30 项全部通过：
弹层（空态 / 有规则）与对话框（默认 / 转账 / 深色）里的可点控件都 ≥ 46×46、无横向溢出；类型切换（转账时出现「转入账户」且默认与转出不同、分类隐藏、账户标签改为「转出账户」）；频率切换（每月「每月几号」1～28、每周「星期几」0～6，每日隐藏几号并让重复下拉占满整行，31 夹到 6）；校验（空金额 / 三位小数 / 转出 = 转入 都在表单内显示中文错误并保持对话框打开）；保存后 toast、规则行文案「每天 · 日薪 / ¥100.00 · 微信」；返回键先只关对话框、再按一次关弹层；无 JS 错误。

## 截图（runs/screenshots/）

- `t222-rules.png`（测试 .2 保存规则后的弹层）
- `t222-rules-sheet-empty.png`（空态）
- `t222-rules-sheet.png`（一条规则，浅色）
- `t222-rules-sheet-dark.png`（三条规则：支出 / 转账 / 带截止日期，深色）
- `t222-rule-form.png`（新增规则对话框，默认）
- `t222-rule-form-transfer.png`（转账类型：转出 / 转入账户）
- `t222-rule-form-error.png`（校验错误）
- `t222-rule-form-dark.png`（深色）

## 契约问题与需要 lead 知道的设计决定

1. **测试错（已由 lead 修复）**：T-222.5 原先取 `listRecords().filter(r => r.ruleId)` 的最后一个元素并要求是周一，但 `listRecords()` 是日期降序（`js/store.js` 的 `listRecords`），最后一个其实是 T-222.2 遗留的 12 月 1 日（星期二）记录，任何实现都过不了。lead 已改为按 `listRules()[0].id` 过滤后取 `created[0]`，重跑 6/6 通过。
2. **卡片写明的 `t218` 不存在**：`tests/t218.mjs` 没有这个文件，建议卡片改为 `t216 t217`（或补上 t218）。
3. **补记起点**：按卡片「从 max(lastApplied + 1, 规则创建日) 到今天」，但「规则创建日」按周期取整——新规则是在它被创建的那一周 / 那个月起算，所以月中新建「每月 1 日」的规则会立刻补记本月 1 日这一笔（T-222.2 / .3 要求重新加载后恰好 1 条，与此一致）。副作用：一条 20 天前创建、截止日期是 5 天前的规则会一次补记 16 笔，这是按契约行事，提请知悉。
4. **规则引用了已删除分类**：这种规则在 `applyDueRules` 里会被跳过（不抛错、不改 `lastApplied`、不生成记录），其余规则照常补记；导入含失效分类的规则时会被拒绝（「导入失败：周期规则不合法（…）」）。界面上暂时没有提示这类规则「不会生效」，是否需要提示由 lead 决定。
5. **`applyDueRules` 的提交类型**：有新记录时提交 `'all'`，只更新了 `lastApplied` 时提交 `'rules'`；新增 / 删除规则提交 `'rules'`。
6. 卡片文字与测试之间没有发现其他冲突；卡片要求的文案（「周期记账」「N 条」「还没有周期规则」「每月 1 日 · 房租」「¥1500.00 · 现金」）都已实现。
