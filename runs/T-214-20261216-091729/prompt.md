# 任务卡 T-214：明细页 2.0 —— 渐变头卡 + 预算进度、记录行图标、按日分组（今天/星期）、筛选弹层、空状态引导（好看、炫酷）

你是本项目的 implementer。先读：`AGENTS.md`（规则）、`DESIGN.md`（§4、§4.1 动效、§5 明细）、`tests/t214.mjs`（本卡契约）与 `tests/t206.mjs`（旧契约，必须继续通过）、`js/views/add.js` + `css/app.css`（T-213 刚做完的 2.0 风格：hero、chips、卡片、动效类名，请沿用同一套类与令牌，保持页面间一致）、`js/icons.js`（`icon()`、`categoryIconName()`）、`js/stats.js`（`accountBalances` 等）、`js/store.js`（预算 `getBudget`/`setBudget`，看现有 API）。

用户要求：“UI 好看一点、炫酷一点”“别光搭骨架，写得丰满一点”。

## 允许修改的文件（仅这些）

- `js/views/list.js`
- `css/app.css`
- `js/app.js`（如需删掉 T-211 的 `upgradeLegacyIcons()` 中针对明细页的兜底，可以；其他视图的兜底保留）
- `index.html`

**禁止**修改其他任何文件（`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`、`js/store.js`、`js/stats.js`、`js/domain.js`、`js/icons.js`、其他 views）。可以读、可以跑测试。

## 必须实现（以 tests/t214.mjs 为准，旧选择器/文案一个都不能丢）

1. **月份导航 + 筛选入口**：`month-label` / `month-prev` / `month-next` 保持；新增 `[data-testid="filter-open"]`（筛选图标按钮，激活筛选时显示 `data-count` 角标与数量）。
2. **头卡** `[data-testid="hero"]`：渐变（叠加径向高光）+ 光晕，显示本月支出（如 `131.40`）与收入（`8000.00`）、笔数；预算进度条 `[data-testid="list-budget"]`：设置预算后显示“已用 68.60 · 剩余/可用 xx”、可见的进度条（宽度 = 已用比例，超过 100% 变 `--expense` 色），带数字 pop 与进度条过渡动画。
3. **搜索** `search` 保持。
4. **按日分组** `day-group`：组头含日期（`15日`）、星期、当天合计；今天的组头含“今天”。
5. **记录行** `[data-testid="record-row"][data-kind]`：左侧分类 SVG 图标圆（分类色），中间备注/分类名 + 账户，右侧 `[data-testid="record-amount"]`（支出 `−12.50`，收入 `+8000.00`，**统一两位小数**，测试会逐行正则检查）；行有 transition、`:active` 缩放；点击打开编辑弹层（`edit-dialog` 等旧契约不变）。
6. **筛选弹层** `[data-testid="filter-sheet"]`：从底部滑入（sheet 动画，遮罩 `backdrop-filter: blur`），含 `filter-kind[data-value=all|expense|income]`、`filter-category[data-id]`、`filter-account[data-id]`、`filter-min` / `filter-max`、`filter-sort[data-value=date-desc|amount-desc|amount-asc]`、`filter-reset`、`filter-apply`；应用后列表按条件过滤，显示筛选摘要 `[data-testid="filter-summary"]`（含“筛选”与“N 笔”），`filter-open` 带 `data-count`（激活的筛选条件数，无筛选为 `0`）；搜索词与筛选可叠加；重置清空全部条件并隐藏摘要。
7. **空状态** `[data-testid="empty"]`：SVG 插画（复用 icons）+ 文案 + `[data-testid="empty-cta"]`（点击跳转 `#/add`）。
8. **动效**：行进入时逐条淡入上移（stagger）、sheet 滑入、进度条过渡、数字 pop；`prefers-reduced-motion` 降级。
9. 深色模式同样好看：测试会生成 `runs/screenshots/t214-list*.png`，完成后用 `read_image` 看浅色/深色截图，不好看就继续调。

## 完成标准

`node tests/run-all.mjs t214` 全绿，且 `node tests/run-all.mjs t206 t204 t210 t211` 不回归；t215～t217 为未开工卡片，失败是预期的。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；无依赖；不改路由；不改任何现有 `data-testid` 与文案（新增可以）；不渲染 emoji；所有可点控件 ≥44。

## 交付

写 `runs/T-214-20261216-091729/agent-output.md`：布局与动效说明、改了哪些文件、测试结果摘要、看了截图后的自我评价与不足。最后回复一段简短总结。
