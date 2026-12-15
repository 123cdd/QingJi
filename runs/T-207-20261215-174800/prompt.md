# 任务卡 T-207 · 统计页：js/charts.js（纯函数，SVG）+ js/views/stats.js（SVG 环图 / 每日柱状 / 6 个月趋势）

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`js/charts.js`、`js/views/stats.js`、`css/app.css`、`js/ui.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json` 以及 `js/` 下不在 allowed_paths 里的文件；也不要创建其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t207.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t207.mjs` 退出码 0 才算完成（7 个 Playwright 真浏览器用例，Pixel 5 仿真、中文、Asia/Shanghai）。改完必须自己跑到 0，并跑 `node tests/run-all.mjs t204 t205 t206` 确认前序页面仍通过。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案中文。交互一律监听 `click`（不要只监听 touchstart）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（先读这些文件，以代码为准）

- `js/app.js`：`mount(container, ctx)`；`ctx = { store, ui, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings() }`。
- `js/ui.js`：`h`、`mountView`、`clear`、`toast`、`openModal`、`formatMoney` 等（若需给 `h` 增加 SVG 命名空间支持，可在本卡内修改 `js/ui.js`，但要保证 t204/t205/t206 仍通过）。
- `js/stats.js`：`summarize(records, {year, month})` → `{expense, income, balance, count}`；`breakdownByCategory(records, categories, {year, month, kind})` → `[{ categoryId, name, icon, color, total, count, ratio }]`（按金额降序）；`dailySeries(records, {year, month, kind})` → `[{day, date, total}]`；`monthlyTrend(records, endDate, months=6)` → `[{month:'YYYY-MM', expense, income}]`；`shiftMonth({year, month}, delta)`；`monthLabel(year, month)`。
- `js/store.js`：`store.listRecords()`、`store.getCategories()`、`store.getSettings().currency`。
- `css/app.css`：主题变量（`--primary --border --text --muted --surface` 等）与基础类；本页样式**追加到文件末尾**。文件中 `.tab {}` 与 `input, select, textarea {}` 两条规则必须保持原位（紧跟上一条规则的 `}`，中间不能加注释）。

## 契约（唯一事实来源：`tests/t207.mjs`，7 个用例，请先完整读一遍；测试预置 8 条记录：本月支出 23950 分 / 收入 800000 分，上月支出 1000 / 收入 500000，上上月支出 500）

### js/charts.js —— 纯函数，不访问 document/window（Node 可 import）

导出（返回 SVG 元素的创建统一走 `document.createElementNS`，因此这些函数接收一个 `doc` 参数或由调用方传入创建函数——二选一，但模块顶层不得访问 `document`）：

- `donutChart(segments, { size = 160, thickness = 22, doc })` → `<svg data-testid="donut">`：`segments = [{ categoryId, name, color, ratio, total }]`，每个分段一个 `<path>`（或 `<circle>` 用 stroke-dasharray），带 `data-cat="<categoryId>"`、`fill`/`stroke` = 分类颜色；分段之间留 2px 间隙；ratio 为 0 的分段不画；无数据时画一圈灰色底环。
- `barChart(values, { width, height, doc })` → `<svg data-testid="daily-bars">`：`values = [{day, date, total}]`，每天一根 `<rect data-day="<n>" data-total="<分>" class="bar">`，有数据的柱高度 > 0，`data-total` 为整数分字符串；宽度自适应容器（`width: 100%`，`viewBox` 固定，`preserveAspectRatio="none"` 或按比例计算），柱子之间留 1–2px。
- `trendChart(months, { width, height, doc })` → `<svg data-testid="trend">`：`months = [{month, expense, income}]`，每月一个 `<g data-month="YYYY-MM">`，其内含 `<rect class="expense" data-total="…">` 与 `<rect class="income" data-total="…">`（两根柱并排，或收入用折线亦可，但两根 rect 必须有），并附月份标签（如“12月”）。
- 可选：`legend(segments, { doc, formatMoney })` 之类辅助，但图例也可直接在视图里用 `h` 生成。

### js/views/stats.js —— `export function mount(container, ctx)`

1. 月份栏：`month-prev` / `month-label`（“2026年12月”）/ `month-next`，默认当前月（本地时区）。
2. 汇总卡片三项：`stat-expense`（“支出 ¥239.50”）、`stat-income`（“收入 ¥8000.00”）、`stat-balance`（“结余 ¥7760.50”）—— 数字用 `formatMoney(cents, currency)`，不含千分位（测试检查包含 `239.50` / `8000.00` / `7760.50`）。
3. 类型切换：`stat-kind-expense` / `stat-kind-income`（`aria-pressed`），只影响环图与图例（柱状图始终显示支出；也可提供切换，但每月天数根柱必须始终存在）。
4. 分类占比：`donutChart` 输出 `[data-testid="donut"]`，其内每个分段 `[data-cat]`；图例 `<ul data-testid="legend">`，每项 `<li data-cat="food">`，显示“图标 名称”“¥37.50”“15.7%”（百分比一位小数，`ratio*100` 四舍五入）。
5. 每日支出柱状图：`[data-testid="daily-bars"]`，当月每天一根 `rect[data-day][data-total]`（天数 = 当月实际天数）。
6. 近 6 个月趋势：`[data-testid="trend"]`，6 个 `g[data-month]`（旧 → 新），当月那组的 `rect.expense data-total="23950"`、`rect.income data-total="800000"`。
7. 切换月份后汇总、环图、图例、柱状图全部更新（趋势图始终以当前显示月为终点）。切换只改本页状态并重渲染，不改 hash。

### 安卓适配（用例 7 会检查）

- 图表随宽度自适应，无横向溢出；所有可点控件 ≥ 44×44；无控制台错误。颜色要用分类的 `color`，在深色模式下仍可辨认（可给柱状图加轻微透明度）。空数据时显示友好提示（如“本月还没有支出”），但仍保留各 `data-testid` 容器。

## 自检

```
node tests/t207.mjs
node tests/run-all.mjs t204 t205 t206
```

退出码 0 才算完成。失败时会打印页面控制台错误与失败断言。

## 汇报（≤6 行中文）

- 改了哪些文件
- verify 命令与退出码
- charts.js 实际导出的函数签名
- 与卡片/测试不一致之处、未完成/有疑问之处（没有写“无”）
