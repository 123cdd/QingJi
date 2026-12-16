# 任务卡 T-215：统计页 2.0 —— 月/年模式、环图中心合计、图例占比条、每日柱、趋势折线、本月报告（好看、炫酷）

你是本项目的 implementer。先读：`AGENTS.md`（规则）、`DESIGN.md`（§4、§4.1 动效、§5 统计）、`tests/t215.mjs`（本卡契约）与 `tests/t207.mjs`（旧契约，必须继续通过）、`js/views/list.js` + `js/views/add.js` + `css/app.css`（T-213/T-214 的 2.0 风格与动效类名，请沿用同一套类与令牌；注意 list 用的是 `.list-hero .hero-*` 限定，统计页请用 `.stats-hero`/自己的前缀避免冲突）、`js/icons.js`、`js/stats.js`（`monthReport`、`accountBalances` 等已就绪）、`js/store.js`。

用户要求：“UI 好看一点、炫酷一点”“别光搭骨架，写得丰满一点”。

## 允许修改的文件（仅这些）

- `js/views/stats.js`
- `css/app.css`
- `js/app.js`（如需删掉 `upgradeLegacyIcons()` 中针对统计页的兜底可以）
- `index.html`

**禁止**修改其他任何文件（`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`、`js/store.js`、`js/stats.js`、`js/domain.js`、`js/icons.js`、其他 views）。可以读、可以跑测试。

## 必须实现（以 tests/t215.mjs 为准，旧选择器/文案一个都不能丢）

1. **顶部**：月份导航（`month-label`/`month-prev`/`month-next` 保持）、支出/收入切换（`stat-kind-expense`/`stat-kind-income`，segmented 滑块动画）、模式切换 `[data-testid="stat-mode-month"]`（默认 `aria-pressed="true"`）/ `[data-testid="stat-mode-year"]`。
2. **三格合计** `stat-expense` / `stat-income` / `stat-balance` 保持（t207 契约）。
3. **环图** `[data-testid="donut"]`：SVG 圆环，扇区用 `stroke-dasharray/stroke-dashoffset`（有过渡动画），中心文字显示合计（`131.40`）与笔数（`共 4 笔`）；切换支出/收入时重算。
4. **图例** `[data-testid="legend"] [data-testid="legend-row"][data-id]`：按金额降序，每行：分类色点 + 名称 + 金额 + 百分比（`67.7%`）+ 占比条 `[data-testid="legend-bar"]`（`style.width` ≈ 百分比，带过渡）。
5. **每日支出柱** `[data-testid="daily-bars"] [data-testid="bar"][data-day]`：整月每天一根（含未来日期，`data-future="true"`，高度为最小值），今天 `data-today="true"` 高亮，底部星期标签（一/二/…/日），`transform-origin: bottom` + `scaleY` 逐根生长动画；点按柱子显示 `[data-testid="bar-value"]`（如 `5日 · ¥89.00`），再次点同一根可隐藏。
6. **趋势图** `[data-testid="trend"]`：SVG 折线，两条线 `[data-series="expense"]` 与 `[data-series="income"]`（最近 6 个月，path 用 `M…L…` 或平滑曲线 `C`），带渐变面积填充与描边动画（`stroke-dashoffset`），下方月份标签（含“月”）。
7. **本月报告** `[data-testid="report"]`：卡片网格，瓦片 `report-avg`（日均 `8.76`）、`report-max`（最大单笔 `89.00`，点击可跳到明细/编辑该笔）、`report-mom`（较上月 `↓34%`/`上升`，`monthReport().momRatio`）、`report-rate`（结余率 `98%`）、`report-projected`（预计月末 `271.56`）；数字用 `stats.monthReport()` 计算。
8. **年模式**：点 `stat-mode-year` → 显示 `[data-testid="year-chart"]`（12 根月柱 `[data-testid="year-bar"]`，带月份标签，当前月高亮，点击某月跳到该月的月模式）与 `[data-testid="year-total"]`（年度支出 `330.40`、收入 `8000.00`、月均支出 = 年度支出/12 = `27.53`）；年模式下隐藏 `report`（DOM 中不存在），切回月模式恢复。
9. **动效**（测试 3 会检查 CSS/ donut 含 `stroke-dash(array|offset)`、CSS 含 `scaleY` 或 bar/grow 的 `@keyframes`、每日柱 computed 有 animation 或 transition）：环图过渡、柱状逐根生长、趋势线描边、图例条宽度过渡、数字 pop；`prefers-reduced-motion` 降级。
10. 深色模式同样好看：测试生成 `runs/screenshots/t215-stats*.png`，完成后用 `read_image` 看浅色/深色截图，不好看就继续调。

## 完成标准

`node tests/run-all.mjs t215` 全绿，且 `node tests/run-all.mjs t207 t204 t210 t211` 不回归；t216/t217 为未开工卡片，失败是预期的。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；无依赖（图表全部手写 SVG，不用图表库）；不改路由；不改任何现有 `data-testid` 与文案（新增可以）；不渲染 emoji；所有可点控件 ≥44（柱子/扇区如果可点，点击热区要 ≥44 高）。

## 交付

写 `runs/T-215-20261216-095051/agent-output.md`：布局与动效说明、改了哪些文件、测试结果摘要、看了截图后的自我评价与不足。最后回复一段简短总结。
