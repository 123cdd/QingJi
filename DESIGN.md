# 轻记 v2 · 视觉与体验规范（lead 维护，实现者必须遵守）

目标：像一款“拿得出手”的安卓记账 App —— 干净、有层次、有品牌感；不再是“骨架 + emoji”。
原则：**所有既有测试选择器与文案不变**（`tests/t204–t210.mjs` 必须继续全绿）；新选择器见各卡测试。

## 1. 设计令牌（css/app.css 顶部，浅色 `:root`/`[data-theme="light"]`，深色 `[data-theme="dark"]`）

| 令牌 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--bg` | `#f3f5f9` | `#0f1115` | 页面背景 |
| `--surface` | `#ffffff` | `#1a1d24` | 卡片 / 列表行 |
| `--surface-2` | `#f1f3f8` | `#242933` | 键盘按键、chip 底色 |
| `--text` | `#161a23` | `#f3f4f6` | 主文字 |
| `--text-2` | `#6b7280` | `#a3a9b6` | 次级文字 |
| `--text-3` | `#9aa0ad` | `#6f7684` | 三级文字 / 占位 |
| `--border` | `#e6e9f0` | `#2a2f3a` | 分隔线 |
| `--primary` | `#4f46e5` | `#8b8cf8` | 主色（选中态、链接、图标） |
| `--primary-soft` | `rgba(79,70,229,.12)` | `rgba(139,140,248,.18)` | 选中态底色 |
| `--grad-primary` | `linear-gradient(135deg,#4f46e5 0%,#7c3aed 100%)` | `linear-gradient(135deg,#3f38c9 0%,#5b21b6 100%)` | 中性 hero 卡 |
| `--expense` | `#f0555a` | `#ff6b70` | 支出色（图表、金额、渐变） |
| `--income` | `#16a34a` | `#34d399` | 收入色 |
| `--grad-expense` | `linear-gradient(135deg,#ff8a7a 0%,#f0555a 100%)` | 同（略暗） | 记一笔·支出 hero |
| `--grad-income` | `linear-gradient(135deg,#34d399 0%,#16a34a 100%)` | 同（略暗） | 记一笔·收入 hero |
| `--radius-card` | `20px` | | 卡片圆角 |
| `--radius-tile` | `14px` | | 按键 / chip 圆角 |
| `--shadow-card` | `0 6px 20px rgba(20,24,40,.06)` | `0 6px 20px rgba(0,0,0,.35)` | 卡片阴影 |
| `--shadow-hero` | `0 10px 30px rgba(79,70,229,.28)` | 同 | hero 阴影 |
| `--danger` / `--on-danger` | 保留既有 | | 删除按钮 |

- 字体：`-apple-system, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`；数字一律 `font-variant-numeric: tabular-nums`；标题 600，金额 600–700。
- 间距刻度：4 / 8 / 12 / 16 / 20 / 24；页面左右留白 16px；卡片间距 12px。
- 动效：视图切换淡入 200ms；底部弹层滑入 240ms；`@media (prefers-reduced-motion: reduce)` 下全部关闭。
- 按压反馈：只有高度 ≥ 48px 的元素可用 `transform: scale(.97)`；按钮用底色变化，**不得让可点控件在 `:active` 时小于 44×44**。

## 2. 图标（js/icons.js）

- 全部为 24×24 viewBox 的**线性 SVG**（`stroke="currentColor"`、`stroke-width="1.8"`、圆角端点），由代码字符串拼接，不用 emoji、不引外部文件。
- API：`icon(name, { size = 24, className = '' } = {})` → `<svg … aria-hidden="true" class="icon …">…</svg>`；`ICON_NAMES`（数组）；`hasIcon(name)`；`categoryIconName(category)`：内置分类返回其 id，自定义分类的 `icon` 若是图标名则返回它，否则支出 → `other`、收入 → `other-income`。
- 分类图标（20）：food 面碗、transport 公交、shopping 购物袋、house 房子、fun 手柄、medical 药丸、edu 书本、phone 手机、gift 礼物、pet 爪印、travel 飞机、digital 笔记本、clothes T 恤、other 箱子、salary 钱袋、bonus 奖杯、invest 折线上升、redpacket 红包、parttime 扳手、other-income 加号圆。
- 功能图标：add 记一笔（带 + 的账单）、list 明细（三行列表）、stats 统计（柱状）、settings 设置（齿轮）、backspace、calendar、search、filter、chevron-left/right/down、close、check、trash、pencil、download、upload、moon、sun、wallet、cash、wechat、alipay、card、plus、minus、info、budget、category、palette、database、sparkles、receipt、chart、sort、exclamation、empty-box、repeat、arrow-up、arrow-down。
- 分类图标圆：40px 圆，底色为分类颜色的 14% 透明（`color-mix(in srgb, <cat color> 14%, transparent)` 或 rgba 换算），图标 22px 描边用分类颜色本身。

## 3. 应用图标（icons/）

- 192 / 512 / maskable-512，PNG，用 **Python Pillow 4 倍超采样后缩小**生成，抗锯齿；禁止“纯色方块 + 一个字符”。
- 构图：圆角方形（半径 22%）底色 `--grad-primary`，中央一张白色圆角“账页”卡片，卡片上有两行短横线和一个橙色小圆点；右下角叠一枚金色圆币，币面白色“¥”。maskable 版本底色铺满、图形缩进安全区（中心 66%）。

## 4. 通用组件

- `.card`：surface + `--radius-card` + `--shadow-card`，内边距 16。
- `.hero`：渐变底、白字、圆角 24、内边距 20、`--shadow-hero`；主数字 40px/700；副信息两列 13px。
- `.segmented`：底 `--surface-2` 圆角 pill，选中项白底 + 阴影（滑块动画），`aria-pressed`。
- `.chip`：pill，高 ≥ 36，选中态 `--primary-soft` 底 + `--primary` 字 + 1px 边框。
- `.list-row`：高 ≥ 56，左 40px 图标圆，中间标题/副标题，右侧金额。
- `.sheet`（对话框/弹层）：从底部滑入，圆角 24 顶边，顶部 36×4 的把手，遮罩 `rgba(10,12,20,.45)` + `backdrop-filter: blur(4px)`。
- `.toast`：深色 pill，底部悬浮在 Tab 栏之上 16px，淡入淡出。
- `.empty`：居中线性插画（SVG，复用 icons）+ 标题 + 说明 + 一个主按钮。
- 底部 Tab 栏：4 个 Tab，图标 24px + 10px 文字；选中 Tab 图标外有 48×32 的 `--primary-soft` 胶囊底，图标与文字 `--primary`；未选中 `--text-3`；保留 `env(safe-area-inset-bottom)`。

### 4.1 动效与质感（用户要求“好看、炫酷”，这一节是硬要求）

- 令牌：`--ease: cubic-bezier(.2,.8,.2,1)`、`--dur: .25s`；所有过渡都用它们。
- 页面进入：`.view` 挂 `animation: view-in var(--dur) var(--ease)`（translateY 12px→0、opacity 0→1）。切换 Tab 时旧视图不闪烁。
- 按压反馈：所有可点元素（按钮、chip、行、tab、 keypad 键）`:active { transform: scale(.96) }`，并有 `transition: transform .12s, box-shadow .2s, background-color .2s`。
- 渐变与光晕：hero 叠加径向高光 `radial-gradient(circle at 20% 0%, rgba(255,255,255,.28), transparent 60%)`；主按钮/hero 阴影带主色光晕（如 `0 10px 30px rgba(79,70,229,.35)`）；支出/收入分别用 `--grad-expense`/`--grad-income`。
- 玻璃拟态：sheet 遮罩 `backdrop-filter: blur(6px)`；sheet 本体与底部 Tab 栏在深色模式下 `backdrop-filter: blur(18px)` + 半透明 surface。
- 数字动效：金额/合计变化时加 `.pop` 类（scale 1→1.08→1，240ms）；保存成功后 hero 数字必须 pop 一次。
- 图表动效：环图扇区用 `stroke-dasharray/stroke-dashoffset` 过渡（600ms）；每日柱 `transform-origin: bottom` + `scaleY` 0→1，逐根 `animation-delay: 18ms`；趋势线 `stroke-dashoffset` 描边动画 800ms；图例占比条 `width` 过渡 500ms。
- 微交互：segmented 滑块位移过渡；toast 从下方滑入 + 淡出；chips 选中弹性（scale 1.05→1）；骨架屏不需要。
- 无障碍：`@media (prefers-reduced-motion: reduce)` 下关闭所有 animation/transition。
- 深色模式：背景更深（#0f1115）、渐变更亮、光晕更明显，文字对比度 ≥ 4.5。
- 克制：同屏渐变不超过两种（hero + 一个强调），不要彩虹堆砌，不要外链字体。

## 5. 页面布局

### 记一笔 `#/add`
1. 顶部 `.segmented`：支出 / 收入（`kind-expense` / `kind-income` 保留）。
2. `.hero`（支出用 `--grad-expense`，收入用 `--grad-income`）：小标签“支出金额 / 收入金额”，大号金额 `¥1,280.00`（`amount` 保留，**数字用千分位**），下方一行“餐饮 · 微信 · 今天”。
3. “常用”横滑 chip 行（`frequent`）：最多 8 个，图标 + 名称；无记录时整块不渲染。
4. “最近”横滑卡片行（`recent`）：最多 3 条，图标圆 + 金额 + 备注；点一下把金额/分类/账户/备注填入（日期仍为今天）；无记录时不渲染。
5. 分类网格 5 列（`category` 保留）：图标圆 + 名称，选中时图标圆外圈 2px `--primary` 环 + 名称变色。
6. 备注（`note`，带 pencil 图标的 pill 输入）、账户 chip（`account` 保留，chip 内两行：名称 / 余额，余额 `account-balance`）、日期（`date` 保留，pill 样式，显示“今天 / 12月3日 周三”）。
7. 键盘：4 列，按键高 52、`--radius-tile`、数字 22px/600；退格键是 backspace 图标；第 4 列最下面两格合并为“保存”按钮（`save`，渐变主色），其上一格为“再记一笔”（`save-again`：保存后保留分类/账户/备注，清空金额）。

### 明细 `#/list`
1. 月份导航（`month-prev` / `month-label` / `month-next` 保留）+ 右侧筛选按钮（`filter-open`，有生效筛选时显示数量角标）。
2. `.hero`（`--grad-primary`）：“本月支出”大数字；两列“收入 / 结余”；设置了预算时显示进度条 + “剩余 ¥x · 还可用 N 天”（`list-budget`）。
3. 搜索栏（`search` 保留，带 search 图标）。
4. 按日分组（`day-group` 保留，组头仍含“15日”与当日支出金额）：左侧“今天 · 12月15日 周三”，右侧“支 ¥12.00 收 ¥50.00”。
5. 行（`record-row` 保留，`data-kind`）：图标圆（分类色）+ 标题（备注，无备注则分类名）+ 副标题“分类 · 账户”+ 右侧金额（支出 `−¥12.50`，收入 `+¥8,000.00` 用 `--income`）；**注意既有断言要求文本包含 `12.50`、`8000.00` 等**。
6. 筛选弹层（`filter-sheet`）：类型 / 分类 / 账户 / 金额区间（`filter-min`、`filter-max`）/ 排序（日期↓ 金额↓ 金额↑）；`filter-reset`、`filter-apply`；应用后 `filter-summary` 显示“筛选：支出 · 餐饮 · 共 2 笔”。
7. 空状态（`empty` 保留）：插画 + “本月还没有记录” + “去记一笔”按钮。

### 统计 `#/stats`
1. 月份导航 + 模式切换 `.segmented`（`stat-mode-month` 月 / `stat-mode-year` 年）。
2. `.hero`（同明细）。
3. 分类占比卡：`stat-kind-expense` / `stat-kind-income` 保留；环图（`donut` 保留）中心显示合计与“共 N 笔”；图例（`legend` 保留）每行：色点 + 名称 + 金额 + 百分比 + 细进度条（按占比）。
4. 每日支出卡：`daily-bars` 保留；柱子圆角、今天/最大值高亮；柱下有星期标注；点柱子显示 `bar-value`“12月15日 · ¥12.00”。
5. 趋势卡（`trend` 保留）：折线 + 面积渐变（支出珊瑚、收入绿），月份标签、节点。
6. 本月报告卡（`report`）：四宫格 —— 日均支出、最大单笔、较上月（↑/↓ 百分比，无上月数据显示“—”）、结余率；下方一行“预计月末支出 ¥x”。
7. 年视图：12 个月分组柱状图（`year-chart`，支出/收入双色）+ 年度合计三列（`year-total`）+“月均支出”。

### 设置 `#/settings`
1. 头部卡：产品名“轻记” + 一句话 + 使用概览（记账 N 天 · 共 M 笔 · 累计支出）。
2. 分组列表（`.group`）：**账本**（预算 `budget-*`、账户管理 `accounts-open`、分类管理 `cat-*`）、**偏好**（外观 `theme-select`、货币 `currency-select`）、**数据**（`export-json`、`export-csv`、`import-*`、`clear-all`）、**关于**（版本、存储占用）。
3. 每行：36px 着色图标方块 + 标题 + 右侧当前值/箭头；行高 ≥ 56。
4. 账户管理弹层（`accounts-sheet`）：每个账户一行 —— 图标、名称、余额；点击行弹出“初始余额”输入（`account-initial`）+ 保存（`account-save`）。
5. 分类管理：保留全部既有 testid；新增分类时图标为**图标网格选择器**（`icon-picker`，点击某项把图标名写入 `cat-icon` 输入框）。
