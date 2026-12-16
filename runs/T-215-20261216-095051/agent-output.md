# T-215 统计页 2.0 —— 实现报告

实现者：impl-t215　　时间：2026-12-16 10:32

## 结论

- `node tests/run-all.mjs t215` → **7/7 PASS**（4.5s）。
- 回归：`node tests/run-all.mjs t207 t204 t210 t211 t213 t214` → **全部 PASS**（7/7、6/6、7/7、6/6、8/8、6/6）。
- 测试期间无 `pageerror` / `console.error`；无横向溢出；可点控件均 ≥ 44×44。
- 用例 4 的期望值已由 lead 改为按“今天”动态计算（见 lead 消息），实现无需改动。

## 改动的文件（仅 allowed_paths 内两个）

| 文件 | 改动 |
|---|---|
| `js/views/stats.js` | 整体重写（852 行）。图表全部手写 SVG，不再引用 `js/charts.js`；旧选择器与旧文案全部保留。 |
| `css/app.css` | 统计页样式段整体重写：`css/app.css:3141`–`css/app.css:4545`（“统计页 2.0”）。类名一律带统计页自己的前缀（`.stats-` `.seg` `.donut-` `.legend-` `.daily` `.bar` `.trend-` `.report-` `.year-`），不与明细页的 `.list-hero .hero-*` 冲突。沿用同一套设计令牌（`--primary` `--expense` `--income` `--surface-2` `--radius-tile` `--ease` 等）。 |

未改动：`index.html`、`js/app.js`（`upgradeLegacyIcons()` 只处理 `.category-icon` 与 `select option`，新统计页不再产生这类节点，对统计页已是空操作，故保留不动）；`tests/`、`js/stats.js`、`js/store.js`、`js/icons.js` 等一律未碰。

## 布局（月模式，从上到下）

1. **吸顶头部**：标题“统计” + 胶囊分段切换（月 / 年，`data-testid="stat-mode-month|stat-mode-year"`，`aria-pressed` 表示当前项，滑块滑动过渡）。
2. **渐变头卡** `section.stats-hero[data-testid="stats-hero"]`：
   - 月份导航（`month-prev` / `month-label` / `month-next` 保持原 testid，左右滑动头卡也能切换月份）；
   - 右上角小结胶囊：“共 N 笔 · 最高 12月” / “还没有记录”；
   - 支出大数字（`stat-expense`，金额变化时数字弹跳 `.pop`，超长自动缩小 `.is-long` / `.is-very-long`）；
   - 毛玻璃面板：收入（`stat-income`）｜结余（`stat-balance`）；
   - 背景有水印图标（缓慢漂浮）与一道扫光。
3. **分类占比卡** `stat-breakdown`：标题 + 支出/收入分段切换（`stat-kind-expense|income`）；环图 `donut`（中心显示合计 + “支出 · 共 N 笔”）；图例 `legend`：每行 `legend-row[data-id]` = 分类图标（SVG，分类色淡底）+ 名称 + “N 笔” + 占比条 `legend-bar`（`style.width` = 百分比）+ 金额 + 百分比。按金额降序。点按某行（或某个扇区）→ 该分类高亮、其余扇区变淡，再点一次取消。
4. **每日支出卡**：`daily-bars` 内整月每天一根 `bar[data-day]`（`data-future="true"` 的未来日期为最低灰柱，`data-today="true"` 高亮并带光晕，最大的一根用渐变色）；每根柱子内含 `rect[data-day][data-total]`（兼容 t207）。下方两行标签：星期（一…日，周末标红）与稀疏日号（1 / 5 / 10 … / 月末 / 今天，今天做成药丸）。点按柱子弹出气泡 `bar-value`：“12月5日 周六 · ¥89.00 · 1 笔”。
5. **近 6 个月趋势卡**：`trend` 内一张 SVG：虚线网格、每月一列可点热区 `g.trend-col[data-month]`（含 `rect.expense|income[data-total]`，兼容 t207）、支出/收入两条平滑曲线 `path.trend-line[data-series]`、渐变面积 `path.trend-area`、12 个节点、选中月份的两个数值标签；下方月份标签“7月 … 12月”。卡片顶部显示选中月份的支出 / 收入金额。
6. **本月报告卡** `report`：2×2 瓦片 —— 日均支出 `report-avg`、最大单笔 `report-max`（点按跳到明细页）、较上月 `report-mom`（↓ / ↑ + 颜色）、结余率 `report-rate`；底部通栏 `report-projected`：预计月末支出 + 进度条（已过天数 / 当月天数）+ “已过 N 天 · 还剩 M 天 · 按日均 ¥x 估算”。全部由 `stats.monthReport()` 计算；历史月份按整月计算，并在标题旁注明“截至 M月D日”。

## 布局（年模式）

- 头卡变为：左右切换年份、“2026年支出”大数字、面板三格（收入 / 结余 / 月均支出），对应 `year-total`（月模式时该节点不在 DOM）。
- 月模式的四张卡片（分类 / 每日 / 趋势 / 报告）从 DOM 中移除，`report` 不在 DOM 中；换成年卡 `year-chart`：12 组柱子 `year-bar[data-month]`（收入浅绿、支出珊瑚，当前月带背景高亮与 `data-current="true"`），月均支出虚线，月份标签“1月 … 12月”，右上角胶囊显示“月均支出 ¥x”。点按某月 → 切回月模式并跳到该月。
- 切回月模式时四张卡片重新插入，报告恢复。

## 动效清单

| 效果 | 实现 |
|---|---|
| 卡片错峰上浮入场 | `.stats-card` → `@keyframes stats-rise-in`，延迟 `calc(var(--i) * 70ms + 60ms)` |
| 环图入场 | `.donut-svg` → `stats-spin-in`（旋转 + 放大）；新扇区 `.donut-seg.is-new` → `stats-donut-grow`（`stroke-dasharray` 从 0 长到目标长度）；切换支出/收入或月份时只改 `stroke-dasharray` / `stroke-dashoffset`，走 CSS 过渡 |
| 图例占比条 | `style.width` 直接写入百分比；入场用 `stats-legend-grow`（`scaleX` 0 → 1），之后宽度变化走 `transition: width` |
| 每日柱逐根生长 | `.bar-col`：`transform-origin: 50% 100%` + `@keyframes stats-bar-grow`（`scaleY` 0 → 1），延迟按 `--i` 每根 16ms |
| 趋势线描边 | `pathLength="1"` + `stroke-dasharray: 1`，`@keyframes stats-draw` 让 `stroke-dashoffset` 1 → 0；面积 `stats-fade-in`；节点 `stats-node-in`；数值标签延迟淡入，切换月份时沿图平滑滑动 |
| 数字弹跳 | 金额变化时 `.pop` → `@keyframes stats-pop` |
| 分段切换滑块 | `.seg-thumb` 通过 `transform` / `width` 过渡滑动 |
| 月份切换 | 头卡主体 `is-next` / `is-prev` → `stats-slide-next` / `stats-slide-prev`，月份标签 `is-shift` |
| 空状态 | 没有数据时环图轨道变成缓慢旋转的点线环（`stats-spin-slow`），中心图标轻轻浮动（`stats-mark-bob`） |
| 降级 | 文件前方的全局 `@media (prefers-reduced-motion: reduce)` 规则停掉全部动画与过渡；各元素基态即终态，不影响可读性 |

动效全部不依赖 `requestAnimationFrame`：终值直接写进 DOM（属性 / 行内样式），动画只负责“从 0 到终值”的视觉过程，测试与辅助技术随时能读到正确数值。

## 兼容旧契约（t207）的处理

- 环图扇区仍是带 `data-cat` 的 SVG 元素，并带 `stroke-dasharray` / `stroke-dashoffset`。
- 每日柱：`[data-testid="bar"][data-day]` 是容器，内部第一个子元素是 `rect[data-day][data-total]`。
- 趋势图：`[data-testid="trend"]` 内的 SVG 保留 6 个 `g[data-month]`（各含 `rect.expense|income[data-total]`），同时新增两条 `path[data-series="expense|income"]`。
- `data-total` 一律为整数分；三格合计、月份导航、支出/收入切换的 testid 与文案未变。

## 截图自评

用 Playwright 在 Pixel 5 仿真下看了浅色 / 深色的整页与各卡片局部截图（数据较多的月份、空月份、图例选中态、年模式）。

**满意的地方**
- 头卡的渐变、水印、毛玻璃面板与明细页 2.0 风格一致，浅色与深色都耐看。
- 环图 + 图例占比条 + 报告瓦片的层次清楚；深色模式下颜色对比充足。
- 趋势图有渐变面积、节点与选中月份的数值标签，切换月份时高亮与标签平滑移动。
- 空月份不再是空白：头卡显示“还没有记录”，环图变成点线环并提示“这个月还没有支出”。

**不足**
- 31 天的月份里，每日柱下方的星期字（10px）偏密；为了不挤成两行，日号只标了 1 / 5 / 10 … 与今天。
- 趋势图与年度图里收入、支出各按自身峰值缩放（否则 ¥8000 的收入会把支出压成一条直线），这一点只写在图表下方的小字说明里。
- 分类很多时图例会很长，没有做折叠。
- 环图扇区与每日柱只支持点按，不支持键盘聚焦（图例行与趋势图的月份列支持键盘）。
- 只在 Pixel 5 仿真下验证过，更宽的屏幕上图表会随卡片宽度拉伸。

## 实现过程中修掉的问题

1. `h()` 会把特性名转成 kebab-case，SVG 的 `viewBox` / `pathLength` 必须单独 `setAttribute`（见 `svgRoot()` / `trendLine()`）。
2. 图例占比条与环图扇区最初靠两步 `requestAnimationFrame` 写入终值，测试偶尔读到 0；已改成终值直接写入、动画由 CSS 完成。
3. 日号两位数全标会挤成两行、今天的药丸会盖住相邻日号，已改为稀疏标注并空出今天前后两天。
4. 气泡被夹在图表两端时箭头会偏离柱子，已用 `--arrow-x` 让箭头跟随柱子。
