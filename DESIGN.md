# 轻记 v2 · 视觉与体验规范（lead 维护，实现者必须遵守）

目标：像一款“拿得出手”的安卓记账 App —— 干净、有层次、有品牌感；不再是“骨架 + emoji”。
原则：**所有既有测试选择器与文案不变**（`tests/t204–t210.mjs` 必须继续全绿）；新选择器见各卡测试；本文与 `css/app.css` / `js/icons.js` 保持一致，改代码时同步改这里。

## 1. 设计令牌（css/app.css 顶部，浅色 `:root` / `[data-theme="light"]`，深色 `[data-theme="dark"]`）

主题为 `auto` 时由 `@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {…} }` 跟随系统深色，取值与 `[data-theme="dark"]` 完全相同。

| 令牌 | 浅色 | 深色 | 用途 |
|---|---|---|---|
| `--bg` | `#f3f5f9` | `#0f1115` | 页面背景、键盘区毛玻璃底 |
| `--surface` | `#ffffff` | `#1a1d24` | 卡片 / 列表行 / 弹层 / segmented 选中项 |
| `--surface-2` | `#f1f3f8` | `#242933` | 键盘按键、chip 底色、segmented 底、按压态底色 |
| `--text` | `#161a23` | `#f3f4f6` | 主文字（也是 toast 的底色，toast 文字用 `--bg`） |
| `--text-2` | `#6b7280` | `#a3a9b6` | 次级文字 |
| `--text-3` | `#9aa0ad` | `#6f7684` | 三级文字 / 未选中 Tab |
| `--border` | `#e6e9f0` | `#2a2f3a` | 分隔线、输入框边框、sheet 把手 |
| `--primary` | `#4f46e5` | `#8b8cf8` | 主色（选中态、链接、图标、进度条） |
| `--primary-soft` | `rgba(79,70,229,.12)` | `rgba(139,140,248,.18)` | 选中态底色、图标圆默认底 |
| `--grad-primary` | `linear-gradient(135deg,#4f46e5 0%,#7c3aed 100%)` | `linear-gradient(135deg,#3f38c9 0%,#5b21b6 100%)` | 主按钮、明细 / 统计 / 设置头卡 |
| `--expense` | `#f0555a` | `#ff6b70` | 支出色（图表、金额） |
| `--income` | `#16a34a` | `#34d399` | 收入色 |
| `--grad-expense` | `linear-gradient(135deg,#ff8a7a 0%,#f0555a 100%)` | `linear-gradient(135deg,#ff8a7a 0%,#ef4f55 100%)` | 记一笔 · 支出头卡 |
| `--grad-income` | `linear-gradient(135deg,#34d399 0%,#16a34a 100%)` | `linear-gradient(135deg,#34d399 0%,#159a44 100%)` | 记一笔 · 收入头卡 |
| `--transfer` | `#4f5be8` | `#7c88ff` | 转账色：转账行金额与图标圆、类型切换选中文字、编辑框“从 → 到”箭头 |
| `--grad-transfer` | `linear-gradient(135deg,#38bdf8 0%,#6366f1 100%)` | `linear-gradient(135deg,#2563eb 0%,#6d5ce7 100%)` | 记一笔 · 转账头卡（中性蓝紫，区别于支出的暖色与收入的绿） |
| `--radius-card` | `20px` | 同 | 卡片圆角 |
| `--radius-tile` | `14px` | 同 | 按键 / chip / 按钮圆角 |
| `--shadow-card` | `0 6px 20px rgba(20,24,40,.06)` | `0 6px 20px rgba(0,0,0,.35)` | 卡片阴影 |
| `--shadow-hero` | `0 10px 30px rgba(79,70,229,.28)` | `0 10px 30px rgba(79,70,229,.45)` | 头卡阴影（各页面头卡可局部覆盖为对应色） |
| `--ease` | `cubic-bezier(.2,.8,.2,1)` | 同 | 全部过渡的缓动 |
| `--dur` | `.25s` | 同 | 全部过渡的默认时长 |
| `--tabbar-bg` | `#ffffff` | `rgba(26,29,36,.86)` | 底部 Tab 栏底色 |
| `--glass` | `none` | `blur(18px)` | 底部 Tab 栏毛玻璃（`backdrop-filter`） |
| `--danger` / `--on-danger` | `#dc2626` / `#ffffff` | `#f87171` / `#2a0a0a` | 删除按钮、超预算 |
| `--success` | `#16a34a` | `#4ade80` | 正向余额 / 结余 |
| `--warning` | `#f59e0b` | `#fbbf24` | 分类预算接近上限（已用 ≥ 80%）的进度条 |

旧变量名保留为别名，现有样式继续使用：`--muted`（= `--text-2`）、`--on-primary`、`--radius` `12px` / `--radius-sm` `8px` / `--radius-lg` `16px`、`--shadow`（对话框 / toast）、`--tabbar-h` `56px`。

组件局部变量（只在对应选择器内有效）：`--hero-grad`（记一笔头卡按支出 / 收入 / 转账切换）、`--shadow-hero`（各头卡按颜色覆盖）、`--i`（卡片 / 图标选项错峰动画的序号）、`--tile` / `--tile-tint`（本月报告四宫格的主题色与淡底）、`--keydock-h`（记一笔页吸底键盘区高度，178px，矮屏 172px）。

- 字体：`-apple-system, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif`，正文 16px / 行高 1.5；数字一律 `font-variant-numeric: tabular-nums`；标题 600，金额 600–700。
- 间距刻度：4 / 8 / 12 / 16 / 20 / 24；页面左右留白 16px；卡片间距 12px；页面内容最大宽度 640px（`.page`）。
- 可点尺寸：所有可点控件（含 `select`、`input`）**最小 46×46**，而不是 44——因为按压缩放 `scale(.96)`，46 × .96 ≈ 44.2，保证按下的一瞬间仍不小于 44×44；`input, select, textarea` 字号 16px（防安卓聚焦自动缩放）。
- 动效：视图进入 `.view` 200–250ms；底部弹层滑入 280ms、滑出 240ms；`@media (prefers-reduced-motion: reduce)` 下全部 animation / transition 关闭。

## 2. 图标（js/icons.js）

- 全部为 24×24 viewBox 的**线性图标**，图形抓取自 iconfont.cn（阿里巴巴矢量图标库）的线性（`t=linear`）搜索结果，已等比缩放到 24 网格并居中（最长边 20，四周留 2）。iconfont 的线性图标是“描边转填充”的轮廓，所以**靠 `fill` 着色而不是 stroke**：`icon()` 输出 `<svg viewBox="0 0 24 24" … class="icon" fill="currentColor" aria-hidden="true" focusable="false">`，文件里不出现任何颜色值；个别原作偏细的图标用 `<g stroke="currentColor" stroke-width="0.2～0.8" stroke-linejoin="round">` 包一层，把线宽补到整套的约 1.8。由代码字符串拼接（`PATHS` 表），不用 emoji、不引外部文件；模块顶层不访问 `document`，Node 可直接 import。
- 生成方式：`PATHS` 表由 `node icons/fetch-iconfont.mjs build` 写入（`// PATHS-BEGIN` / `// PATHS-END` 之间不要手改），选型表在该脚本底部的 `PICKS`；`search <关键词…>` 抓候选、`sheet <关键词…>` 渲染候选对照表、`user <作者id…>` 看同一作者的整套；`pwa [--icon wallet]` 重新渲染应用图标。来源逐个记录在 `icons/SOURCES.md`（图标名｜iconfont id｜作者｜关键词），版权归原作者，商用前需核对授权。开发时用 `icons/preview.html` 总览全部图标（24 / 32 可切换，浅 / 深色，下方有分类圆底、底栏、列表行三种上下文）。
- 共 **60 个**：20 个分类 + 36 个功能图标（其中 `add` / `list` / `stats` / `settings` 兼作底部 Tab 图标）；第 5 个 Tab「首页」（T-229）复用分类图标 `house`，不新增图标。
- API：`icon(name, { size = 24, className = '' } = {})` → `<svg … aria-hidden="true" class="icon …">…</svg>` 字符串；`iconEl(name, options)` → `SVGSVGElement`；`ICON_NAMES`（数组）；`hasIcon(name)`；`categoryIconName(category)`：内置分类返回其 id，自定义分类的 `icon` 若是图标名则返回它，否则支出 → `other`、收入 → `other-income`；未知图标名一律回退 `other`。
- 分类图标（20）：food 餐锅、transport 公交车（正视）、shopping 手提袋、house 房子、fun 麦克风、medical 医药箱、edu 学士帽、phone 手机、gift 礼盒、pet 狗头、travel 拉杆箱、digital 相机、clothes T 恤、other 四宫格、salary 钱包（¥）、bonus 奖章（¥）、invest 折线上升、redpacket 红包、parttime 公文包、other-income 钱袋（¥）。其中 12 个取自同一作者（iconfont 用户 132904）的圆角记账套图，其余按形状相似度挑选并用描边补到相近线宽（整套归一化线宽约 1.7～2.2）。
- 功能图标（36）：add 记一笔（带清单的写字板）、list 明细（三行列表）、stats 统计（圆内柱状）、settings 设置（齿轮）、backspace、calendar、search、filter（漏斗）、chevron-left/right/down、close、check、trash、pencil、download、upload、moon、sun、wallet、cash（纸币）、wechat、alipay、card、plus、minus、info、budget（计算器 ¥）、category、palette（调色盘）、database、sparkles、receipt、chart（柱状图）、sort、exclamation（三角警告）、empty-box、repeat、arrow-up、arrow-down。
- 图标基础样式 `.icon`：24×24、`fill: currentColor`、`color: inherit`（颜色跟随文字，可用 `color` / `--tile` 调色）。
- 图标圆 `.icon-circle`：40px 圆，默认底 `--primary-soft`，图标 22px；分类图标圆的底色与图标颜色由视图按分类颜色写入行内样式（底色为分类颜色的 14% 透明）。明细行图标圆 `.record-icon` 42px / 图标 22px。
- 设置页分类图标选择器（`.icon-picker` / `.icon-option`）：5 列网格，每项是 ≥ 44 的正方形按钮，选中项 `--primary-soft` 底 + `--primary` 描边 + 右上角圆点对勾（纯 CSS）。分类图标**只能点选**（没有手填图标名的输入框）：选中的图标名保存在编辑器内部变量里；选中项 `aria-pressed="true"`、其余 `"false"`，再点同一项保持选中；编辑器打开时默认选中第一个图标，提示文字写明“默认选中「…」，点图标可更换”，所以保存时一定有图标。
- 新增图标：先在 `icons/fetch-iconfont.mjs` 的 `PICKS` 里加一行 `[图标名, 关键词, iconfont id, { pad, zoom }]`，运行 `build` 重新生成 `PATHS`（24×24 网格、四周留 2 单位、不写 `fill` 颜色），`ICON_NAMES` / `hasIcon()` 自动包含；要出现在选择器里还需加进 `js/views/settings.js` 的 `PICKER_ICONS` 与 `ICON_LABELS`。

## 3. 应用图标（icons/）

- `icon-192.png` / `icon-512.png` / `icon-maskable-512.png`，PNG，由 `node icons/fetch-iconfont.mjs pwa [--icon wallet]` 用 Playwright 驱动系统浏览器渲染矢量图形得到（自带抗锯齿）；禁止“纯色方块 + 一个字符”。
- 构图：底色 `--grad-primary`，中央一个白色的 `wallet` 图标（与 `js/icons.js` 同一图形，占画布约 56%）；192 / 512 是圆角方形（半径 22%，圆角外透明），maskable 版本底色铺满四角、图形缩进安全区（约 50%）。旧的 `icons/make-icons.py`（Pillow 版）保留但不再是生成入口。

## 4. 通用组件（css/app.css）

布局：`.app` 为 `#view` 容器，底部留出 `--tabbar-h + safe-area`；`.page` 最大宽 640px 居中；所有容器 `min-width: 0` + `overflow-wrap: anywhere`，任何视口都不出现横向滚动。

| 组件 | 选择器 | 规格 |
|---|---|---|
| 卡片 | `.card` | `--surface` + `--radius-card` + `--shadow-card`，内边距 16，外边距 `12px 16px`；`.card-title` 16px / 600；`.list-card` 无内边距（包住记录行列表） |
| 按钮 | `.btn` | 最小 46×46、`--radius-tile`、16px / 500、`--surface-2` 底；`.btn-primary`（`--grad-primary` + `--on-primary` + 主色光晕）、`.btn-ghost`（透明底 + `--border`）、`.btn-danger`（`--danger` + `--on-danger`）、`.btn-block`（宽 100%）；`aria-disabled="true"` 时半透明且不可点 |
| 圆形图标按钮 | `.icon-btn` | 46×46 圆形、透明底、`--text`，用于月份切换、弹层关闭、编辑器收起 |
| 分段切换 | `.segmented` | `--surface-2` 底 + 4px 内边距 + pill 圆角；子项最小高 46；`aria-pressed="true"` 的项 `--surface` 白底 + 阴影 + `--primary` 字 + 600；记一笔头卡内的版本改为半透明白底，为支出 / 收入 / 转账三段（轨道宽 180，滑块按 `data-kind` 移到三处之一，选中项文字用类型色） |
| chip | `.chip` | pill，最小高 36（`button` / `a` / `[role=button]` 为 46），`--surface-2` 底 + `--text-2` 字；`aria-pressed` / `aria-selected` / `aria-checked` / `.is-active` → `--primary-soft` 底 + `--primary` 字 + 1px `--primary` 边框；chip 内图标 18px |
| 图标 / 图标圆 | `.icon` / `.icon-circle` | 见 §2 |
| 列表行 | `.list-row` | 最小高 56，左 40px 图标圆、中间标题 / 副标题、右侧金额；`:active` 底 `--surface-2` |
| 记录行 | `.record-row`（明细页） | 最小高 64，`分类图标圆 42px｜备注 / 分类 · 账户｜金额` 三列，金额不换行、长备注在中间列折行，底边 `--border`；转账行（`data-kind="transfer"`）：`repeat` 图标圆与金额用 `--transfer`，标题为备注否则“转账”，副标题“现金 → 微信”，金额不带正负号 |
| 标签 | `.tag-field` / `.tag-add` / `.tag-chip` / `.tag-suggest` / `.record-tag` | 标签输入行 `.tag-field`（输入框 + 右侧“添加”按钮 `.tag-add`，flex、间距 8）；`.tag-add`：高 **46** 的 pill、`--primary-soft` 底 + `--primary` 字 + 600（按压时反色）；已添加的标签 `.tag-chip[data-tag]`：基于 `.chip`、高 46，**整颗是按钮**（点一下移除，`aria-label="移除标签 x"`），`--primary-soft` 底 + `--primary` 字，右侧 `×` 只是装饰；历史建议 `.tag-suggest[data-tag]`：透明底 + 1px 虚线 `--border` + `--text-2` 字，前置 CSS 画的 `+`；两类 chip 各占一行可换行容器（`.tag-chips` / `.tag-suggest-row`），没有内容时 `[hidden]` 不占位；明细行上的小标签 `.record-tag[data-tag]`：12px / 行高 18、`--primary-soft` 底 + `--primary` 字、**纯文字不带 svg**（行内仍然只有一个 `<svg>`），排在副标题下方的 `.record-tags`（可换行）。记一笔页的输入胶囊左侧没有标签图标，用 CSS 文字 `#`（`.add-pill-mark`，聚焦时变主色）代替 |
| 对话框 | `.dialog-backdrop` + `.dialog` | 居中模态：遮罩 `rgba(0,0,0,.45)` + 150ms 淡入；面板 `--surface`、`--radius-lg`、最大宽 `min(420px, 100%)`、最大高 `100dvh - 48px`、内部滚动、180ms 上浮淡入（只位移不缩放，避免面板内按钮短暂小于 44px）；`.dialog-title` 18px / 600、`.dialog-message` `--muted`、`.dialog-actions` 右对齐且按钮等分 |
| 底部弹层 | `.dialog.sheet` | 贴底：圆角 `24px 24px 0 0`、最大高 `100dvh - 56px`、顶部 36×4 把手 `.sheet-handle`（`--border`）；结构 `.sheet-head`（`.sheet-title` 18px / 700、`.sheet-sub` 13px）→ `.sheet-scroll`（内部滚动，标题与底部按钮始终可见）→ `.sheet-section`（底部 `--border` 分隔，`.sheet-legend` 13px / 600 小标题）→ `.sheet-actions`；滑入 `sheet-in` 280ms `--ease`、滑出 `.is-closing` `sheet-out` 240ms；深色模式下 sheet 与 Tab 栏半透明 + `backdrop-filter: blur` |
| 提示 | `.toast-host` + `.toast` | 固定在 Tab 栏上方 12px（记一笔页抬到键盘区上方）、`pointer-events: none` 不拦截点击；深色 pill（底 `--text`、字 `--bg`）、14px、180ms 上滑淡入、200ms 淡出 |
| 空状态 | `.empty` | 居中线性插画（SVG，复用 icons，如 `empty-box`）+ 标题 + 说明 + 一个主按钮；最小高 160 |
| 设置页页签 | `.settings-tabs` > `.settings-tab` | 头卡之下的分段胶囊页签栏（T-233）：`role="tablist"`，5 个等宽页签（账本 / 偏好 / 安全 / 数据 / 关于；`role="tab"`、`data-tab`、`aria-selected`、`aria-controls`），单个高 46、`--surface-2` 底 + 4px 内边距 + 1px `--border` 内描边；选中项 `.is-active`（`aria-selected="true"`）：`--surface` 底 + `--primary` 字 + 轻阴影（深色加深）；`←/→/Home/End` 切换（roving tabindex，只当前页签可 Tab 聚焦）；同一时刻只挂载当前页签的分组卡片，切页签不写 hash、不压 history |
| 设置页分组 | `.card.settings-group` | 每组一张卡（同一时刻只有当前页签的一组在 DOM 里）：`.settings-group-title`（12px / 700、字距 .14em、`--muted`、左侧 3×12 主色竖条）；组内行之间 `--border` 分隔线；首屏进场 `stats-rise-in` 500ms，按 `--i` 错峰 70ms；切页签与「导入 / 清空」后的重新挂载加 `.is-instant`，不重播进场动画 |
| 设置页行 | `.settings-row` > `.settings-row-inner`（可点时为 `button.settings-row-btn`） | 最小高 60；`.settings-row-icon` 40px 圆角（14px）着色图标方块（颜色 `--row-color` 14% 透明底，深色 24%；图标 20px）｜ `.settings-row-main`（`.settings-row-title` / `.settings-row-sub`）｜ `.settings-row-end`（`.settings-row-value` 含 `.is-strong` / `.is-muted` / `.is-danger`、`.settings-row-select` 原生下拉、CSS 画的箭头 / 对勾，每行只有一个 `<svg>`）；行下方的功能面板放 `.settings-row-block`（预算 `.budget-editor`、分类 `.cat-panel`、导入 `.import-panel`、关于 `.about-brand`） |
| 分类编辑器 | `form.cat-editor`（设置页） | `grid 1fr auto`、`--surface-2` 底、`--radius-lg`；收起时只露出名称输入 + 类型下拉 + 底部按钮“新增分类”（`.cat-add`，`type=button`，只负责展开编辑器）；展开后 `.cat-editor-more`（`grid-template-rows 0fr → 1fr` 过渡 300ms）显示图标选择器（图标只能点选，没有手填图标名的输入框），底部按钮换成“保存”（`.cat-add-save`，唯一的提交按钮；两者由常驻的 `.cat-editor-actions` 容器按展开状态互换，所以 `.cat-add-save` 只在展开时存在于 DOM）；右上角 `.cat-editor-close`（46×46）与安卓返回键都走 `collapseEditor()` 收起；保存成功后自动收起并 toast |
| 金额键盘区 | `.keydock` > `.keypad` + `.dock-actions` | `position: sticky` 贴在 Tab 栏上方、`--bg` 86% 半透明 + `blur(18px)` 毛玻璃；键盘 4 列、键高 50、`--radius-tile`、`surface → surface-2` 渐变底、22px / 600；退格键用 backspace 图标；右侧 `.dock-actions` 上下叠放“再记一笔”（`.add-save-again`，`--primary-soft` 底）与“保存”（`.add-save`，`--grad-primary`） |
| 底部 Tab 栏 | `.tabbar` > `.tab` | 固定底部，高 `--tabbar-h + safe-area`，`--tabbar-bg` + `--glass` + 顶部 `--border`；5 个 Tab（T-229 起，从左到右：首页 `tab-home`（`href="#/"`，图标 `house`，默认选中）/ 记一笔 `tab-add` / 明细 `tab-list` / 统计 `tab-stats` / 设置 `tab-settings`；最小 56×46）：`.tab-icon` 48×32 胶囊 + 10px 文字；选中项胶囊 `--primary-soft` 底、图标与文字 `--primary`（`aria-current="page"`），未选中 `--text-3`。点击 Tab 的当下 `js/app.js` 就按目标 hash 渲染新页面（`render(目标 hash)`），不等下一帧才派发的 `hashchange`，切换页面没有空白帧；随后的 `hashchange` 发现该 hash 已渲染（`renderedHash`）就不再重复挂载 |
| 头卡 | `.add-hero` / `.list-hero` / `.stats-hero` / `.settings-hero` | 渐变底、白字、圆角 24、内边距 18–20、`--shadow-hero`；叠加径向高光（左上 `rgba(255,255,255,.3)`、右下 `.14`）与底部 14% 暗角；右下角半透明大水印图标缓慢漂浮；主数字 40px / 700 + 千分位（记一笔 ≥ 32px），过长时 `.is-long` / `.is-very-long` 逐级缩小；副信息两到三列 12–13px（明细 `.hero-stats`、设置 `.settings-hero-stats` 三栏毛玻璃数字条） |
| 开关 | `input[type="checkbox"].switch-input`（设置页“每日提醒”） | 原生 checkbox **自身就是 56×46 的点击区域**（不用 `opacity: 0` 的隐藏 input，所以 tapTargets 也量得到它）；轨道（52×28 pill）与圆点（22px 白圆）用两层背景图画在中间，未选中 `--border` 底，选中 `--primary` 底且圆点滑到右侧（`background-position` 过渡 0.18s）；`focus-visible` 2px 主色外框；禁用 / 提醒关闭时所在的 `.settings-row.is-muted` 整体 55% 不透明 |
| 锁屏 | `.lock-screen`（`js/app.js` 挂在 `body` 下） | `position: fixed; inset: 0`，`z-index: 300`（压在对话框 100 与 toast 200 之上），`--bg` 底；纵向居中：应用图标 `.lock-logo` 64px 圆角 → “轻记已锁定” `.lock-title` 22px / 700 → 提示 `.lock-hint` → 输入指示点 `.lock-dots`（每 PIN 位一个 14px 圆点 `.lock-dot`，输入一位点亮一个 `.is-filled`；输错时整排 `lock-shake` 抖动）→ 错误文字 `.lock-error`（`--danger`，隐藏时保留高度）→ 数字键盘 `.lock-keypad`（3 列，键 `.lock-key` 为 72px 圆形按钮、26px / 600，`1–9`、空位、`0`、退格图标 `backspace`）。视口高度 ≤ 700px 时整体收紧（键 64px、顶部对齐），避免键盘被裁掉；锁定期间 `html.has-lock` 禁止滚动，`#app` 设为 `inert` |

### 4.1 动效与质感（用户要求“好看、炫酷”，这一节是硬要求）

- 令牌：`--ease: cubic-bezier(.2,.8,.2,1)`、`--dur: .25s`；所有过渡都用它们。
- 页面进入：`js/app.js` 在路由切换时给新视图根元素加 `.view` → `animation: view-in var(--dur) var(--ease)`（translateY 12px→0、opacity 0→1）；同一路由内的刷新不加、不重播。
- 按压反馈：按钮、chip、行、Tab、键盘键等可点元素 `:active { transform: scale(.96) }`，并有 `transition: transform .12s, box-shadow .2s, background-color .2s`；因此可点控件最小尺寸统一为 46px（见 §1）。
- 渐变与光晕：头卡叠加径向高光；主按钮 / 头卡阴影带主色光晕；支出 / 收入 / 转账分别用 `--grad-expense` / `--grad-income` / `--grad-transfer`（记一笔头卡切换时 `--hero-grad` 过渡）。
- 玻璃拟态：弹层遮罩带模糊；底部 Tab 栏、记一笔键盘区、设置页三栏数字条在深色模式下 `backdrop-filter: blur` + 半透明底。
- 数字动效：金额 / 合计变化时加 `.pop` 类（记一笔 `add-pop`、明细 `list-pop`、统计 `stats-pop`，scale 1→1.08→1，约 240–460ms）；保存成功后头卡数字必须 pop 一次。
- 图表动效：环图扇区 `stroke-dasharray / stroke-dashoffset` 过渡（`stats-donut-grow`）；每日柱 `transform-origin: bottom` + `scaleY` 0→1，逐根错峰；趋势线 `stroke-dashoffset` 描边动画（`stats-draw`）；图例占比条 `width` 过渡（`stats-legend-grow`）；预算进度条 / 数据条从 0 增长。
- 头卡微交互：进场后扫过一道高光（`*-sheen`）、水印漂浮（`*-mark-float`）、月份切换时数字 `is-next / is-prev` 滑动淡入、明细行逐条 `list-row-in` 上浮。
- 微交互：segmented 滑块位移过渡；toast 从下方滑入 + 淡出；chips 选中弹性（`add-bounce`）；图标选项错峰弹入；不需要骨架屏。
- 无障碍：`@media (prefers-reduced-motion: reduce)` 下关闭所有 animation / transition。
- 深色模式：背景更深（`#0f1115`）、渐变更亮、光晕更明显，文字对比度 ≥ 4.5。
- 克制：同屏渐变不超过两种（hero + 一个强调），不要彩虹堆砌，不要外链字体。

## 5. 返回键与历史记录（js/ui.js）

- `openModal(content, { onClose, attrs, testId, closeOnBackdrop })`：对话框 / 底部弹层 / 确认框统一入口。打开时 `history.pushState({ modal: true, id })` 压入一条记录并把当前 hash 记在 entry 上；`modals` 是一个栈，支持弹层之上再开对话框（初始余额、删除确认）。
- 关闭只有一条路径 `entry.close(result)`：先 `history.back()`，由 `popstate` 监听调用 `finishModal()` 移除遮罩、恢复焦点、触发 `onClose(result)`；遮罩点击、“关闭 / 取消 / 确定”按钮与安卓返回键都走它，因此不会出现“点关闭后再按返回连退两页”。多层弹层同时关闭时用 `ignoredPops` 抵消多余的 popstate。
- `openHistoryLayer({ onClose })`：没有遮罩的“虚拟层”，用于设置页分类编辑器这类展开面板——同样压入一条历史记录，返回键只收起面板而不离开页面。
- 路由切换时 `js/app.js` 先 `closeAllModals()`；若有尚未回退的记录（`staleEntries > 0`），用 `history.go(-(staleEntries + 1))` 一次回退到位再导航，保证历史栈里不残留弹层记录。
- 模态框打开时 `html.has-modal { overflow: hidden }` 锁定页面滚动。
- 底栏 Tab 的点击只提前渲染视图、不改历史：链接的默认行为照常新增一条历史记录；有对话框打开着点 Tab（需要先回退弹层条目，`pendingNav`）或处于锁定时，点击处理不抢跑，仍走 `hashchange` → `popstate` 的原流程。视图内的链接（如首页「查看统计」）没有这个处理，照常由 `hashchange` 渲染。

## 6. 页面布局

### 首页 `#/`（T-229，`js/views/home.js`）
启动页与默认路由：`#/`、`#/home`、空 hash 都进入首页；冷启动解锁后也落在首页（见 §7）。根元素 `.page.home`（`home`），卡片 `margin: 0 16px`、间距 12px、内边距 16px，进入时按 `--i` 逐张错峰上浮（`.home-rise` / `home-rise-in`，每张 80ms）。数据只看当前账本（与明细 / 统计页一致），日期用设备本地时区。自上而下：
1. 页头 `.home-header`：问候语 `home-greeting`（按小时段：5–8 早上好 / 8–11 上午好 / 11–13 中午好 / 13–18 下午好 / 18–23 晚上好 / 其余「夜深了」）+ 日期 `home-date`（「12月17日 周四」）；右上角主色渐变圆钮 `home-add`（46×46，`aria-label="记一笔"`，进入 `#/add`）；下方胶囊 `home-streak`「本月已记 N 笔 · 连续记账 N 天」（连续天数从今天往前数，今天没有记录为 0）。
2. 本月概览 `.home-hero`（`home-month`，`--grad-primary` 渐变卡 + 钱包水印 + 扫光，整张卡是进入 `#/stats` 的链接）：标题「本月概览」+ 月份胶囊 +「查看统计 ›」；三栏毛玻璃数字条 `.home-hero-stats`：支出 `home-month-expense` / 收入 `home-month-income`（薄荷色 `.is-in`）/ 结余 `home-month-balance`（负数珊瑚红 `.is-out`，否则 `.is-in`），过长时 `is-long` / `is-very-long` 缩小。口径 = `monthReport`（与统计页「本月」一致，转账不计），结余 = 收入 − 支出。
3. 今日支出 `.home-today`：左侧「今日支出」+ 金额 `home-today-expense`（30px / 700，只算今天的支出）；右侧环比胶囊 `home-expense-delta`：「比上月多 / 少 N%」（多 `is-up` 橙、少 `is-down` 绿）+ 小字「上月 ¥200.00」；上月没有支出「上月无支出」、持平「与上月持平」（`is-flat`）。百分比取 `monthReport.momRatio`：≥ 10% 取整，否则保留一位小数。
4. 快捷操作 `.home-quick`（`home-quick`，4 列，图标圆 40px、按钮最小高 46）：`home-quick-expense`「记支出」/ `home-quick-income`「记收入」/ `home-quick-transfer`「转账」分别进入 `#/add?kind=expense|income|transfer`（记一笔页挂载后由 `js/app.js` 点对应的类型按钮并去掉地址栏里的参数）；`home-quick-stats`「看统计」进入 `#/stats`。
5. 最近记录 `.home-recent`（`home-recent`）：标题「最近记录」+ 小字「本月 N 笔」+「查看全部 ›」`home-recent-all`（进入 `#/list`）。只列**本月**的记录（日期降序，最多 5 条），每行是与明细页相同的 `.record-row`（`record-row` / `record-amount`，带 `data-kind` / `data-id`；金额支出带「−」、收入带「+」、转账不带符号），点行进入明细页（不打开编辑框）。本月没有记录时显示空态 `home-empty`（账本一笔都没有：「还没有记录」「记下第一笔，开始轻松记账」；只是本月还没记：「本月还没有记录」「记下本月第一笔，接着轻松记账」；均带主按钮 `home-empty-add`「记一笔」），快捷操作仍在。
6. 账户 `.home-accounts-card`：标题「账户 · 本月」+「管理 ›」`home-accounts-all`（进入 `#/settings`）；2 列账户格 `home-account[data-id=账户名]`（现金 / 微信 / 支付宝 / 银行卡用各自图标，其余 `wallet`），余额 `home-account-balance` = `accountBalances(本月记录)`：初始余额 + 本月收入 − 本月支出，转账不计；负数 `is-negative` 红、0 `is-zero` 灰，负号用 ASCII「-」。
7. 本周支出 `.home-week`：标题「本周支出 · 周一至周日」+ 周合计 `home-week-total`；`.home-week-chart`（`role="img"`，`aria-label` 逐日报数）7 根柱 `home-week-bar[data-day][data-total]`（`data-day`：1–6 = 周一至周六，0 = 周日；`data-total` 为当天支出，单位分），高度 = 当天支出 ÷ 本周最高；今天 `aria-current="date"` 且用主色渐变、未来几天描边空心、其余淡主色；有支出时在柱顶标出去掉尾零的金额（`15.5`）。
8. 预算条 `.home-budget`（`home-budget`）：已设预算时显示「月预算 · N月」+「调整 ›」`home-budget-edit`、进度条（`role="progressbar"`；已用 ≥ 80% `is-near` 橙、超支 `is-over` 红）、「本月预算 X · 已用 Y / X」与「剩余 … · 还可用 N 天 · 日均 …」（超支时「已超支 … · 本月还剩 N 天」）；未设置预算时显示「未设置预算 / 设一个每月预算，这里会显示进度」+ 按钮 `home-budget-set`「去设置」（进入 `#/settings`）。

### 记一笔 `#/add`
1. 头卡 `.add-hero` 内：顶部 `.segmented` 支出 / 收入 / 转账（`kind-expense` / `kind-income` / `kind-transfer`），支出用 `--grad-expense`，收入用 `--grad-income`，转账用 `--grad-transfer`（头卡的 `data-kind`）。
2. 头卡主数字 `.add-amount`（`amount` 保留，**千分位**，字号 ≥ 32px），上方小标签“支出金额 / 收入金额 / 转账金额”，下方 `.hero-summary` 一行“餐饮 · 微信 · 今天”（转账为“现金 → 微信 · 今天”）。
   - 转账类型（`kind-transfer`，`data-kind="transfer"`）下不渲染分类网格、常用、最近与账户 chip，改为一行 `.add-transfer`：“从 [账户▾] → 到 [账户▾]”（`transfer-from` / `transfer-to`，原生 `select`，选项来自账户表 `getAccounts()`，整块 ≥ 46px；默认 现金 → 微信，之前选中了账户 chip 则从它转出；把一侧改成与另一侧相同的账户时两者对调）。保存的记录 `kind = 'transfer'`、`categoryId = ''`、`account` 为转出账户、`toAccount` 为转入账户，**不计收支**（所有统计跳过，只影响账户余额）；转出 = 转入时提示“转出账户与转入账户不能相同”。“保存”后回到默认方向，“再记一笔”保留方向。
3. “常用”横滑 chip 行（`frequent`）：按笔数排序、最多 8 个，图标 + 名称；无记录时整块不渲染。
4. “最近”横滑卡片行（`recent`）：最多 3 条，图标圆 + 金额 + 备注；点一下把金额 / 分类 / 账户 / 备注填入（日期仍为今天）；无记录时不渲染。转账记录也会出现在这里（标题为备注否则“转账”，账户一行显示“现金 → 微信”，金额不带符号），点一下回填金额 / 转出与转入账户 / 备注。
5. 模板（`templates`，T-221）：有模板时显示在“常用”之前，没有模板时整块不渲染。标题“模板”+ 右侧管理按钮 `template-manage`（46×46 图标按钮，`aria-pressed` 表示是否处于管理模式；管理模式下按钮文字变为“完成”，标题旁提示“点模板可删除”）；内容是一行横滑 chips `template-chip`（`data-name` = 模板名）：分类图标圆 + 名称 + 金额（金额为 0 的模板不显示金额；支出 `--expense`、收入 `--income`）。点 chip 把模板的类型 / 金额 / 分类 / 账户 / 备注填入表单（**不保存**，由用户再按“保存”；金额为 0 时保留当前金额；分类已不存在时不选中任何分类），toast“已套用模板”。管理模式下点 chip 弹确认框“删除模板”（`confirm-dialog`，与 `confirmDialog` 同外观，但删除在点“删除”的 click 里同步完成，之后立刻读 store 也是新值）；删空后整块消失并自动退出管理模式。转账类型下不显示模板区。
6. 分类网格 5 列（`category` 保留）：`.category-btn` 图标圆 + 名称，选中时图标圆外圈 2px `--primary` 环 + 名称变色。
7. 备注（`note`，带 pencil 图标的 `.add-pill` 输入）、账户 chip（`account` 保留，`.add-account` 两行：名称 / 余额，余额 `account-balance`，负数为 `--expense`）、日期（`date` 保留，pill 样式，显示“今天 / 12月3日 周三”）。
8. 标签（`tags`，T-225）：紧接在备注 / 日期下方（账户 chip 之上）的 `.tag-block`：标题“标签”+ 右侧提示“最多 6 个，每个不超过 10 字”；下一行输入胶囊（带 `#` 号的 `.add-pill`，输入框 `tag-input`，placeholder“添加标签，回车确认”）+ “添加”按钮 `tag-add`（高 46）。回车或点“添加”把输入框里的文字加为标签：空格、逗号（中英文）、顿号都可作为分隔符一次加多个，去首尾空格、空串与重复的自动忽略，成功后输入框清空；已添加的标签显示为 `tag-chip[data-tag]`（**点 chip 本身移除**，`×` 是装饰）；再往下是历史标签建议 `tag-suggest[data-tag]`（来自 `store.listTags()`，按使用次数倒序、排除已添加的、最多 8 个，点一下添加）。上限：最多 6 个、每个 1～10 个字，超出时 toast “标签最多 6 个” / “标签不能超过 10 个字”并且**不加入**（输入框里的文字保留，方便修改）。保存时把当前标签写入记录的 `tags`；输入框里还没确认的文字会先自动加进去（不合法时提示并取消这次保存）。“保存”清空标签，“再记一笔”保留标签（与备注一致）；点“最近”记录回填时也带回它的标签。导出：JSON 备份自然带 `tags`（旧备份里没有 `tags` 的记录导入后为空标签）；CSV（全部账本）的最后一列是 `tags`，多个标签用「;」连接、没有标签为空，含逗号 / 引号时整格按 CSV 规则加引号；CSV 只导出不导入。
9. `.keydock`：左侧键盘 4 列、键高 50、数字 22px / 600，退格键是 backspace 图标；右侧 `.dock-actions` 自上而下叠放“存为模板”（`template-save`：描边次要按钮，高 46，把当前表单存为模板——弹窗 `template-dialog` 里填写名称 `template-name`（maxlength 12，预填备注否则分类名），`template-cancel` / `template-save-confirm`；名称不合法时行内提示 `template-error`；成功后 toast“已存为模板”；转账下不可用）、“再记一笔”（`save-again`：保存后保留分类 / 账户 / 备注并清零金额）与“保存”（`save`，渐变主色）。

### 明细 `#/list`
1. `.list-header`：月份导航（`month-prev` / `month-label` / `month-next` 保留，`.month-label` 切换时左右滑动）+ 右侧筛选按钮（`filter-open`，有生效筛选时显示数量角标 `.filter-count`）。
2. `.list-hero`（`--grad-primary`）：“本月支出”大数字；`.hero-stats` 两列“收入 / 结余”；设置了预算时 `.list-budget` 显示进度条 + “剩余 ¥x · 还可用 N 天”，超预算 `.is-over` 变 `--danger`。
3. 搜索栏（`search` 保留，带 search 图标与清空按钮）：关键词匹配备注、分类名或**任一标签**（T-225 起，搜“报销”能找到只在标签里写了“报销”的记录）；下方可出现 `.filter-summary`（“筛选：支出 · 餐饮 · 共 2 笔” + 一键清除 `filter-clear`）与 `.month-jump`（不在本月且无记录时“回到本月”）。
4. 按日分组（`day-group` 保留，组头仍含“15日”与当日支出金额）：左侧“今天 · 12月15日 周三”，右侧“支 ¥12.00 收 ¥50.00”。
5. 行 `.record-row`（`record-row` 保留，`data-kind`）：图标圆（分类色）+ 标题（备注，无备注则分类名）+ 副标题“分类 · 账户”+ 右侧金额（支出 `−¥12.50` 用 `−` U+2212，收入 `+¥8,000.00` 用 `--income`）；**注意既有断言要求文本包含 `12.50`、`8000.00` 等**。转账行（`data-kind="transfer"`）：`repeat` 图标圆（`--transfer`）+ 标题（备注，无备注则“转账”）+ 副标题“现金 → 微信”+ 不带正负号的金额（`--transfer`）；转账不计入当日“支 / 收”合计与头卡汇总。记录有标签时，副标题下方多一行 `.record-tags`（`record-tags`），内含小标签 `record-tag[data-tag]`（纯文字，不可点，行内仍只有一个 svg）；没有标签时不渲染这一行。
6. 筛选弹层 `.sheet`（`filter-sheet`）：类型（全部 / 支出 / 收入 / 转账）/ 分类 / 账户 / 金额区间（`filter-min`、`filter-max`）/ 排序（日期↓ 金额↓ 金额↑）；`filter-reset`、`filter-apply`；应用后 `filter-summary` 显示摘要，搜索与筛选可叠加。
7. 空状态（`empty` 保留）：插画 + “本月还没有记录” + “去记一笔”按钮。
8. 点行打开编辑对话框 `edit-dialog`（`openModal`，占一条历史记录，返回键关闭），可修改或删除（删除需确认 `confirm-dialog`，文案写明“删除后进入回收站，30 天内可在设置页恢复”）。类型可切换为支出 / 收入 / 转账（`edit-kind-expense` / `edit-kind-income` / `edit-kind-transfer`）；转账时隐藏分类、账户标题变为“转出账户”（必选）并多出“转入账户”下拉 `edit-to`；备注下方是“标签”字段（T-225）：输入框 `edit-tags` + “添加”按钮 `edit-tag-add`（输入框内回车也是添加，不提交表单），已添加的标签为 `tag-chip[data-tag]`（点一下移除，与记一笔页同一套 chip，这里没有历史建议）；保存时输入框里还没确认的文字会先加进去。金额不合法、转出 = 转入、标签超过上限（“标签最多 6 个” / “标签不能超过 10 个字”）或保存失败时，错误显示在底部按钮上方的 `edit-error`（红色小字，同时 toast 一份），对话框保持打开。
9. 编辑模式与批量操作（T-223）：月份栏最右侧是编辑开关 `edit-mode`（`.icon-btn.edit-btn`，铅笔图标，46×46；开启时 `aria-pressed="true"`、`--primary-soft` 底 + `--primary` 图标）。开启后每个 `.record-row` 加 `is-editing`，行首出现复选框 `record-check`（`.record-check`，`role="checkbox"` + `aria-checked`，46×46 热区，方框与对勾全用 CSS `::before` / `::after` 画，行内仍只有一个 `<svg>`）；选中行加 `is-selected`（`--primary-soft` 底）。选中 ≥ 1 行时底部浮出批量操作条 `batch-bar`（`.batch-bar`，固定在 Tab 栏上方 12px、`--surface` 卡片、`batch-bar-in` 240ms 上滑；`body.has-batch-bar` 让 toast 抬到它上方）：左侧“已选 N 笔”`batch-count` + 描边按钮“改分类”`batch-category` + `--danger` 按钮“删除”`batch-delete`。改分类弹出底部弹层 `batch-category-sheet`（“改分类 · 已选 N 笔，选一个分类”，支出 / 收入两组 chip `batch-category-option`，含已隐藏分类；点选即写回并关闭弹层，**保持编辑模式、清空选择**）；批量删除先弹 `confirm-dialog`，确认后记录进入回收站。退出编辑模式（再点开关）时清空选择并移除复选框。
10. 查看方式与日历视图（T-226）：月份栏正下方是查看方式切换 `.list-toolbar` > `.segmented.view-mode`（`role="group"`，`view-mode-list`「列表」/ `view-mode-calendar`「日历」，18px 图标 + 15px 文字，子项高 46、宽度随内容；`aria-pressed` 互斥，默认列表；切换时按钮位置不变）。日历模式下**隐藏**头卡 `.list-hero`、编辑开关 `edit-mode` 与记录列表 `record-list`（批量操作随之不可用：切到日历时自动退出编辑模式并清空选中），保留搜索框、筛选按钮、筛选摘要与“回到本月”——搜索与筛选对日历格子和当日面板同样生效（头卡的整月合计本来就不受它们影响，与列表模式一致）。日历卡片 `.calendar`（`calendar`，卡片质感，左右滑动可切换月份）：顶部 `.cal-head` 左侧“本月支出 / N月支出”（有筛选条件时为“筛选后支出”）+ 两位小数的当月支出合计 `calendar-total`（只算支出），右侧淡主色胶囊“N 天有支出”（没有支出时“本月还没有支出”）；周标题 一～日（12px，周末用 `--expense`）；`.cal-grid` 7 列等分、从周一开始、前后用相邻月份的日期补齐整行。每格是按钮 `calendar-day[data-date][data-total]`（最小高 52、宽随列等分，Pixel 5 下约 47px，按下 scale(.96) 后仍 ≥ 44×44）：`data-date` 为真实日期（补位格子也一样），`data-total` 为当天支出合计（单位分，整数；收入与转账不计；无支出为 `"0"`）。格内上方是日期数字（14px / 600），有支出时下方再显示金额（11px / 600，`--expense`，去掉尾零：`15.5` / `48`，超过 6 个字符缩到 10px 并省略）；无支出不显示金额。今天 `aria-current="date"` 且日期数字在 `--grad-primary` 圆里（白字）；选中格 `is-selected`（`--primary-soft` 底 + `--primary` 内描边，`aria-pressed="true"`）；相邻月份的补位格 `is-outside`（`--text-3`）。点任意一天 → 日历下方出现当日明细面板 `.day-panel`（`day-panel`，`data-date`）：标题 `day-panel-title`“12月01日 · 周二 · 3 笔”（日补零两位；今天显示“今天”；没有记录显示“没有记录”），右侧“支 ¥15.50 · 收 ¥5000.00”；下面是该日的普通 `record-row` 卡片（点行同样打开编辑框，保存 / 删除后日历与面板同步更新），没有记录时是紧凑空态 `empty`（日历图标 + “这一天还没有记账” + “去记一笔”；搜索 / 筛选导致为空时提示并给出“清除搜索和筛选” `empty-clear`）。进入日历时默认选中今天（不在本月时不选中任何一天），切换月份后同样重置；面板出现时平滑滚到可见处（避开吸顶月份栏与 Tab 栏）。查看方式只在页面会话内记住（切换 Tab 再回来保持），不写入设置与备份。

### 统计 `#/stats`
1. `.stats-hero`（`--grad-primary`）：月份导航（`month-prev` / `month-label` / `month-next`）+ 模式切换 `.segmented`（`stat-mode-month` 月 / `stat-mode-year` 年）+ 支出 / 收入切换（`stat-kind-expense` / `stat-kind-income` 保留）+ 合计与笔数。
2. 分类占比卡：环图（`donut` 保留）中心显示合计与“共 N 笔”（`.donut-center`）；图例（`legend` 保留）每行：色点 + 名称 + 笔数 + 金额 + 百分比 + 细进度条 `.legend-bar`（按占比）。
3. 分类预算卡（T-227，`cat-budgets`，位于分类占比卡之后）：卡头右侧是描边按钮“设置预算” `cat-budget-open`（铅笔图标，高 ≥ 46）；还没有任何分类预算时显示紧凑空态（`budget` 图标圆 + “还没有分类预算” + “点右上角设置预算” + 同名的 `cat-budget-open` 按钮）。每个设了预算的支出分类一行 `li.cb-row`（`cat-budget-row`，`data-category` / `data-spent` / `data-limit`，顺序跟随分类表）：40px 分类色图标方块 `.cb-icon`（图标走 icons.js，不渲染 emoji）+ 名称 + “已用 / 预算”（已用加粗，超支时 `--danger`）+ 进度条 `.cb-track`（`cat-budget-bar`，`role="progressbar"`，`aria-valuenow` 为已用百分比整数，填充宽度 = 已用百分比、封顶 100%）+ 小字“已用 N% · 还剩 ¥x”（超支时为“已超支 ¥x”）+ 行尾修改按钮 `cat-budget-open[data-category]`（铅笔，46×46）。状态类：`is-near`（已用 ≥ 80%，填充用 `--warning`）、`is-over`（超支，填充与小字用 `--danger`）。只统计当月的支出（转账不计），切换月份即时重算。
   - 对话框 `cat-budget-dialog`（`openModal`，`closeOnBackdrop: false`，返回键关闭）：分类 `cat-budget-category`（下拉，只列支出分类；从行内打开时选中该分类，从卡头打开时默认第一个支出分类；切换分类时金额框跟着显示该分类现有的预算）→ 每月预算 `cat-budget-amount`（`inputmode="decimal"`，前缀货币符号，**自动聚焦** —— `openModal` 会在下一帧聚焦 `[autofocus]`，必须落在金额框本身，否则会抢走正在编辑的焦点，placeholder“留空则取消预算”）→ 错误文字 `cat-budget-error`（为空时不占位）→ 取消 `cat-budget-cancel` / 保存 `cat-budget-save`。金额格式不正确时错误显示在表单内并聚焦金额框，对话框保持打开；保存成功后关闭对话框、刷新卡片并 toast“已设置「分类」的每月预算 ¥x”；**金额留空保存即取消该分类的预算**，对应行消失并 toast“已取消「分类」的预算”。
   - 数据（`js/store.js`）：预算存在 `settings.categoryBudgets`（`{ 分类 id: 每月预算（分） }`），接口 `getCategoryBudgets()`（返回副本）/ `setCategoryBudget(id, cents)`（传 `0` = 取消；没有变化时返回 `false`）；随 settings 一起导出 / 导入，分类被删除时其预算一并清除。进度计算在 `js/stats.js` 的 `categoryBudgetProgress(records, budgets, ym)`。
4. 每日支出卡：`daily-bars` 保留；柱子圆角、今天 / 最大值高亮、未来日期低柱；柱下有星期标注；点柱子显示 `bar-value`“12月15日 · ¥12.00”。
5. 净资产卡（T-227，`net-worth`，位于每日支出卡之后、趋势卡之前；卡头右侧提示“近 12 个月”）：摘要行 `.nw-summary`（`net-worth-latest`）“最新净资产” + 金额 `.nw-amount`（两位小数；负债时用 `−` U+2212 并着 `--danger`）+ 较上月的变化 `.nw-delta`（“较上月 +¥x” / “较上月 −¥x” / “与上月持平”）；折线 `[data-testid="net-worth-chart"]`（`svg.nw-svg`，viewBox 330×150）：左侧纵轴三条刻度线与紧凑金额 `.nw-tick`（¥1234.5 / ¥1.23万，范围按数据自适应、上下各留 15%），有 0 值时加一条略深的 0 值线 `.is-zero`；主色描边折线 `.nw-line`（与趋势线同一套描边动画）+ 渐变面积 `.nw-area`（画到 0 值线）+ 12 个节点 `circle.nw-node`（最新一期略大）。每个月是一列透明热区 `g.nw-col[data-month]`（列宽不足 44px，不做可点角色，与年视图的柱子一致；`<title>` 显示“YYYY-MM ¥x”），点选后该列加 `is-active`、节点放大，节点旁的数值标签 `.nw-value` 平滑移动到该月；下方 `.nw-labels` 是 12 个“N月”标签（选中项淡主色胶囊）。
   - 数据（`js/stats.js`）：`netWorthSeries(records, accounts, endDate, months = 12)` 返回 `[{ ym: 'YYYY-MM', cents }]`，`cents` = 各账户 `initialCents` 之和 + 截至该月月末的全部记录净额（收入 +，支出 −，转账对总资产无影响；`endDate` 之后的记录忽略），最后一项是 `endDate` 所在月。
6. 趋势卡（`trend` 保留）：折线 + 面积渐变（支出珊瑚、收入绿），月份标签、节点。
7. 本月报告卡（`report`）：`.report-grid` 四宫格 —— 日均支出、最大单笔、较上月（↑/↓ 百分比，无上月数据显示“—”，`.down` / `.up` 着色）、结余率；下方 `.report-projected` 一行“预计月末支出 ¥x”+ 进度条。
8. 年视图：12 个月分组柱状图（`year-chart`，支出 / 收入双色）+ 年度合计三列（`year-total`）+ “月均支出”；年模式下隐藏本月报告。

### 设置 `#/settings`
1. 品牌头卡 `.settings-hero`（`profile`）：logo + “轻记” + 一句话、`.settings-hero-chip`（记账 N 天 · 共 M 笔 · 累计支出）、`.settings-hero-stats` 三栏（今日支出 / 本月支出 / 净资产，净资产为负时 `is-negative`）。
2. 页签栏 `.settings-tabs`（`settings-tabs`，`role="tablist"`，`aria-label="设置分区"`）：头卡之下 5 个等宽页签 `.settings-tab[data-tab]`（`role="tab"`、`aria-selected`、`aria-controls`），从左到右 **账本** `ledger`（缺省，`.is-active`）、**偏好** `prefs`、**安全** `security`、**数据** `data`、**关于** `about`；按钮文案依次“账本 / 偏好 / 安全 / 数据 / 关于”，高 46、`nowrap`、5 等分（360px 视口不换行不溢出）；`←/→/Home/End` 键盘切换。切页签只改内部状态与 DOM：**不写 `location.hash`（始终 `#/settings`）、不压 history**；路由重新挂载（底栏切走再回来、刷新页面）回到缺省“账本”；“导入 / 清空”成功后的 `ctx.refresh()` 重新挂载保持“数据”页签；离开“账本”时自动收起展开着的分类编辑器（连同它占的历史记录）。
3. 分组卡片 `.card.settings-group`（`group`，`data-name`）：每组一张卡，**同一时刻只挂载当前页签的一组**（其余组留在内存里、不在 DOM 中，所以非当前页签的行 / 控件查不到，`count() === 0`）；切换时用 `replaceChildren` 换挂载的卡片并加 `.is-instant` 停掉进场动画。5 组：**账本** `ledger`（账本 `book-open`、预算 `budget-*`、账户管理 `accounts-open`、分类管理 `cat-open`、周期记账 `rules-open`）、**偏好** `prefs`（外观 `theme-select`、货币 `currency-select`）、**安全与提醒** `security`（应用锁 `lock-open`、每日提醒 `reminder-toggle`、提醒时间 `reminder-time`，T-228）、**数据** `data`（`export-json`、`export-csv`、`import-*`、回收站 `trash-open`、`clear-all`）、**关于** `about`（版本、存储占用、数据构成）。
4. 每行 `.settings-row`：40px 圆角着色图标方块 `.settings-row-icon` + 标题 / 副标题 + 右侧当前值 / 原生下拉 / 箭头；行高 ≥ 60。
5. 账户管理弹层 `.sheet.accounts-sheet`（`accounts-sheet`）：每个账户一行 `.account-row` —— 图标、名称、余额（初始余额 + 收入 − 支出；转账记为转出账户的支出、转入账户的收入，所以余额正确）；点击行弹出“初始余额”对话框 `account-dialog`（输入 `account-initial` + 保存 `account-save` / 取消 `account-cancel`）。
6. 分类管理 `.cat-panel`：筛选 chip（`cat-filter`：全部 / 支出 / 收入）、内联编辑器 `.cat-editor`（名称 `cat-name`、类型 `cat-kind`、图标网格选择器 `icon-picker` / `icon-option`：图标只能点选，选中项 `aria-pressed="true"`，默认选中第一个图标；“新增分类”`cat-add` 只负责展开编辑器，展开后换成唯一的提交按钮“保存”`cat-add-save`；收起 `cat-editor-close`）；列表 `cat-item` 每行：图标圆 + 名称 + 隐藏开关 `cat-toggle`（`role="switch"`）+ 删除 `cat-delete`（仅自定义分类）。展开编辑器时占一条历史记录（`openHistoryLayer`），返回键与收起按钮都收起编辑器而不离开设置页。
7. 周期记账（T-222）：入口行“周期记账”`rules-open`（`repeat` 图标，teal 色块，副标题“N 条”）→ 底部弹层 `.sheet.rules-sheet`（`rules-sheet`，与账户弹层共用 `presentSheet` 外壳：标题 + 关闭 `rules-close` + 规则列表 + 底部“新增规则”`rule-add`；点遮罩 / 返回键 / 关闭按钮都带 120ms 滑出动画）。空态文案“还没有周期规则”。每条规则一行 `.rule-row`（`rule-row`，`data-id` / `data-kind`）：左侧 40px 类型色块（支出 `#e8590c`、收入 `#1971c2`、转账 `#6366f1`，图标为分类图标，转账用 `repeat`）+ 主文字“每月 1 日 · 房租”（周期：每天 / 每周一 / 每月 1 日；名称取备注，无备注取分类名，转账无备注写“转账”）+ 副文字“¥1500.00 · 现金”（转账为“现金 → 微信”，有截止日期再接“ · 至 YYYY-MM-DD”）+ 右侧删除图标按钮 `rule-delete`（`--danger`，≥ 46px，点击先弹确认框 `confirm-dialog`，删除只删规则、已生成的记录保留）。
   - 新增规则对话框 `rule-dialog`（`openModal`，`closeOnBackdrop: false`，返回键关闭）：类型分段 `rule-kind-expense` / `rule-kind-income` / `rule-kind-transfer`（`aria-pressed`）→ 金额 `rule-amount`（`inputmode="decimal"`，前缀货币符号）→ 分类 `rule-category`（按类型过滤）与账户 `rule-account` 两列；转账时分类隐藏、账户改名“转出账户”并多出“转入账户” `rule-to`（默认选一个不同的账户）→ 备注 `rule-note`（maxlength 200）→ 重复 `rule-freq`（每日 / 每周 / 每月）与几号 `rule-day` 两列：每月为“每月几号”1～28、每周为“星期几”0～6（周日为 0，下方有提示文字 `.rule-hint`），每日时隐藏几号、重复下拉占满整行 → 截止日期 `rule-until`（`type="date"`，可空）→ 错误文字 `rule-error`（红色小字，为空时不占位）→ 取消 `rule-cancel` / 保存 `rule-save`。金额不合法、转出 = 转入等校验失败时错误显示在表单内并聚焦出错的控件，对话框保持打开；保存成功后关闭对话框、刷新列表与头卡，并 toast“已添加规则”（当场补记了记录时为“已添加规则，并补记 N 笔”）。
   - 数据（`js/store.js`）：规则 `{ id: 'r-N', kind, amountCents, categoryId, note, account, toAccount, freq: 'daily' | 'weekly' | 'monthly', day, until, lastApplied, createdAt }`，接口 `listRules()` / `addRule(input)` / `deleteRule(id)` / `applyDueRules(now)`；补记生成的记录带 `ruleId`，其余字段与普通记录一致，可在明细中修改或删除。`applyDueRules` 在应用启动和页面回到前台时调用（`js/app.js`），补记到记录时 toast“周期记账：已补记 N 笔”。规则随导出 JSON 一起备份，导入 merge 时按 id 合并，replace 时整体覆盖。
8. 回收站（T-223）：入口行“回收站”`trash-open`（`trash` 图标，amber 色块，位于“数据”组、清空数据之前；副标题“N 笔”）→ 底部弹层 `.sheet.trash-sheet`（`trash-sheet`，与账户 / 周期规则弹层共用 `presentSheet` 外壳：标题“回收站” + 副标题“删除的记录保留 30 天，到期自动清除” + 关闭 `trash-close`；点遮罩 / 返回键 / 关闭按钮都带 120ms 滑出动画）。每条一行 `li.trash-row`（`trash-row`，`data-id`）：40px 分类色图标圆 `.trash-row-icon`（转账用 `repeat` 与 `--transfer`）+ 标题（备注，无备注取分类名，转账无备注写“转账”）+ 副标题“金额 · 分类 · 删除于 M月D日”（每段 `.trash-nowrap` 不折行，只在段间换行）+ 右侧两个图标在上、文字在下的 46px 高按钮：恢复 `trash-restore`（`--primary`，“恢复”）与彻底删除 `trash-delete`（`--danger`，“彻底删除”，先弹 `confirm-dialog`）。空态 `.trash-empty-state`（空盒子图标 + “回收站是空的”）。底部 `.sheet-foot` 写“共 N 笔 · 最早删除的一笔将于 M月D日 自动清除”，操作区是 `--danger` 的“清空回收站”`trash-empty`（先弹确认框；回收站为空时 `disabled`）。恢复 / 彻底删除 / 清空后立即刷新入口行、列表与统计，并 toast。
   - 数据（`js/store.js`）：删除的记录进入 `qingji.v1` 的 `trash` 数组，每项 `{ record, deletedAt }`（`deletedAt` 为 ISO 时间）；接口 `listTrash()`（按删除时间倒序）/ `restoreRecord(id)`（原 id 回到记录列表；若已有同 id 记录则报中文错误）/ `purgeRecord(id)` / `emptyTrash()`。`deleteRecord()` 仍是唯一的删除入口，只是改为移入回收站；`getRecord()` / `listRecords()` 不再返回回收站里的记录。`applyDueRules(now)` 启动时顺带清除 `deletedAt` 超过 30 天的条目。回收站不参与导出 / 导入（导出的是现有记录），清空数据会连同回收站一起清空。
9. 多账本（T-224）：入口行“账本”`book-open`（账本组第一行；行首是 `js/views/settings.js` 内联的线描笔记本图标 `<svg class="icon icon-stroke">`，indigo 色块；副标题“当前「日常」 · 共 N 本”）→ 底部弹层 `.sheet.books-sheet`（`book-sheet`，与账户 / 周期规则 / 回收站弹层共用 `presentSheet` 外壳：标题“账本” + 副标题“点账本切换到它，各账本的记录分开记、分开统计” + 关闭 `book-close` + 账本列表 + 底部“新建账本”`book-add`；点遮罩 / 返回键 / 关闭按钮都带 120ms 滑出动画）。每个账本一行 `li.book-row`（`book-row`，`data-id` / `data-name`；行本身不是按钮）：左侧是占满名称区域的切换按钮 `.book-row-main`（≥ 46px，点行中央即切换；`aria-pressed` 表示是否为当前账本）—— 40px 图标块 `.book-row-icon`（当前账本用 `--primary`，其余 `--slate`）+ 名称 + 副文字“N 笔记录 · 当前账本”（非当前账本只有“N 笔记录”）+ 对勾 `.book-row-check`（CSS 画：圆形底 + 两条边，非当前账本时隐藏但占位）；当前账本整行 `is-active`（细描边 + 淡主题色底）。右侧两个 46px 圆形图标按钮：改名 `book-rename`（`pencil`）与删除 `book-delete`（`trash`，`--danger`；默认账本没有这个按钮）。切换后关闭弹层、toast“已切换到「X」”并刷新本页汇总；明细 / 统计 / 记一笔在进入时按当前账本重新读取。
   - 新建 / 改名账本对话框 `book-dialog`（`openModal`，`closeOnBackdrop: false`，返回键关闭；与 `rule-dialog` 共用纵向表单骨架）：标题“新建账本” / “修改账本名称” → 名称输入 `book-name`（`type="text"`，自动聚焦，maxlength 24）→ 错误文字 `book-error`（红色小字，为空时不占位）→ 取消 `book-cancel` / 提交 `book-save`（“新建” / “保存”）。名称为空、超过 12 个字或与其它账本重名时，错误显示在表单内并保持对话框打开；成功后关闭对话框并刷新列表。
   - 数据（`js/store.js`）：`qingji.v1` 新增 `books` 数组与 `activeBookId`；账本 `{ id, name, createdAt, updatedAt }`，默认账本 `id` 为 `default`、名称“日常”（可改名，不能删除）。记录与周期规则都带 `bookId`（旧数据没有 `bookId` 时归入默认账本）。接口 `listBooks()` / `getBook(id)` / `getActiveBookId()` / `addBook({ name })` / `renameBook(id, name)` / `deleteBook(id)`（只有空账本能删，否则报“账本「X」里还有 N 笔记录，请先删除这些记录”；该账本的周期规则移到默认账本）/ `setActiveBook(id)`。`listRecords()` 不传 `book` 时只返回当前账本的记录，`listRecords({ book: 'all' })` 返回全部账本的记录；`addRecord` 不传 `bookId` 时记到当前账本，周期规则补记的记录归规则所在的账本。导出 JSON 含 `books` / `activeBookId` 与全部账本的记录（旧版备份没有 `books`，导入后归入默认账本），导出 CSV 也是全部账本的记录；清空数据会连同账本一起重置。
10. 安全与提醒（T-228，“安全与提醒”组 `security`，位于“偏好”之后、“数据”之前）：
   - 应用锁入口行 `lock-open`（“应用锁”；行首是 `js/views/settings.js` 内联的挂锁图标 `<svg class="icon">`，rose 色块；副标题“安全锁 · 未开启 / 已开启”；整行是按钮）→ 对话框 `lock-dialog`（`openModal`，`closeOnBackdrop: false`，返回键关闭；与 `rule-dialog` 共用纵向表单骨架，同一时刻表单里只有一个 `lock-pin`）。没有锁时是“设置应用锁”：PIN `lock-pin`（`type="password"` + `inputmode="numeric"`，maxlength 8，**自动聚焦**）→ 确认 PIN `lock-confirm` → 说明文字 → 取消 / 保存 `lock-save`；PIN 不是 4～8 位数字时提示“PIN 应为 4～8 位数字”，两次不一致时提示“两次输入的 PIN 不一致”（错误文字 `lock-error` 显示在表单内并聚焦出错的输入框）；成功后关闭对话框、刷新入口行并 toast“应用锁已开启”。已有锁时对话框先是状态页（“应用锁已开启 · 打开轻记或回到前台时需要输入 N 位 PIN 码”）+ 两个入口：“关闭应用锁” `lock-disable`（`--danger` 描边）→ 输入当前 PIN `lock-pin`（自动聚焦）→ “确认关闭” `lock-disable-confirm`（PIN 错误时提示“PIN 错误”并保持打开；成功后 toast“应用锁已关闭”）；“修改 PIN 码” `lock-change` → 与设置相同的两栏表单（“返回”回到状态页；成功后 toast“PIN 码已更新”）。
   - 数据（`js/store.js`）：`settings.lock = { salt, hash, length }` 或 `null`——**绝不保存明文 PIN**：`setLock(pin)`（`async`，4～8 位数字，否则报“PIN 应为 4～8 位数字”）生成 16 位十六进制随机盐，`hash = SHA-256(salt + pin)` 的 64 位十六进制（优先 Web Crypto，不可用时用纯 JS 实现，两者结果一致），`length` 只记位数（用于画指示点）；`verifyPin(pin)`（`async` → boolean，常数时间比较）、`clearLock()`、`getLock()`（返回副本，不含明文）。`updateSettings` / 导入不会丢掉 `lock`。
   - 每日提醒行“每日提醒”：右侧是开关 `reminder-toggle`（原生 checkbox，见 §4“开关”）；副标题“到点提醒你记下今天的账”。打开时先请求通知权限（`js/reminders.js` 的 `requestReminderPermission()`），被拒绝时开关拨回去并 toast“未获得通知权限，无法开启每日提醒”；成功则保存 `{ enabled: true, time }`、恢复排期并 toast“每日提醒已开启 · HH:MM”。关闭时保存 `{ enabled: false }`（时间保留）、注销周期同步并 toast“每日提醒已关闭”。下一行“提醒时间” `reminder-time`（`type="time"`，右侧原生控件，≥ 46px）：改动即时保存（提醒已开启时同时重新排期）；提醒关闭时该行 `is-muted`、输入框 `disabled`。数据：`settings.reminder = { enabled, time: 'HH:MM' }`，缺省 `{ enabled: false, time: '21:30' }`，接口 `getReminder()` / `setReminder({ enabled, time })`（时间格式错误报“提醒时间格式应为 HH:MM”）。
   - 提醒的投递（`js/reminders.js` + `sw.js`，页面不可见时的兜底）：开启后 `scheduleDailyReminder(time)` 把 `{ enabled, time }` 写进 Cache Storage 的 `qingji-reminder`（供 Service Worker 读取），注册 `periodicSync`（tag `daily-reminder`，最小间隔 12 小时，manifest 声明了 `periodicBackgroundSync` 权限；浏览器不支持时静默跳过）；`sw.js` 的 `periodicsync` 事件只在已到提醒时间、且当天还没提醒过时调用 `showNotification`（“轻记 · 记账提醒”，每天最多一次），点通知打开记一笔页。页面可见时每分钟检查一次，到点后 30 分钟内补发。关闭提醒时 `unregisterDailyReminder()` 注销周期同步并停掉检查。

## 7. 应用锁、桌面快捷方式（T-228）

- 锁屏 `.lock-screen`（`lock-screen`）：设置了 PIN 后，**冷启动**先显示锁屏（不挂载业务视图，`#app` 设为 `inert`，所以锁定期间页面上没有任何记录）；数字键盘 `lock-digit-0` … `lock-digit-9` 与删除键 `lock-delete`（每个键 ≥ 44×44，见 §4“锁屏”），输满位数自动校验：输错时 `lock-error` 显示“PIN 错误”并清空重输，输对后锁屏移除。**冷启动解锁后进入首页**（T-229 起；首页的「最近记录」同样是 `record-row`，`tests/t228.mjs` 的「解锁后即可看到记录」仍然成立），从桌面快捷方式进入时则是记一笔页；解锁时用 `location.replace` 替换当前历史条目，所以解锁后按返回键 = 离开应用。
- 回到前台重新上锁：`visibilitychange` 回到前台、且距上次解锁 ≥ 1 分钟时重新显示锁屏（关闭残留的对话框并回退它们占的历史记录）；这次解锁后留在原来的页面。
- 桌面快捷方式：`manifest.webmanifest` 的 `shortcuts` 有两项——“记一笔支出”（`/?shortcut=expense`）与“记一笔收入”（`/?shortcut=income`），图标复用 `icons/icon-192.png`。`js/app.js` 启动时读取 `location.search` 里的 `shortcut`：`expense` / `income` 分别把记一笔页切到支出 / 收入（`kind-expense` / `kind-income` 的 `aria-pressed="true"`），随后用 `history.replaceState` 把参数从地址栏去掉；有锁时该参数在解锁后仍然生效。没有参数时行为不变。

## 8. 存储适配层（T-230，js/storage.js）

- 分层：`js/store.js` 仍是同步纯数据层，只读写传给 `createStore(storage)` 的 localStorage 兼容门面，不直接接触 `window.localStorage`（无参调用 = 纯内存，测试用）；`js/storage.js` 负责「同步门面 → 异步落盘」的适配，`js/app.js` 启动时 `const storage = await createAppStorage(); const store = createStore(storage);`（`boot()` 改为 async，其余启动流程不变）。
- 门面 `createStorageFacade({ load, save, onError, debounceMs = 30 })`：`getItem` 同步读内存 Map（load 预填 + 本次会话写入），`setItem` / `removeItem` 同步改内存并标脏、防抖 30ms（≤ 50ms）后合并成一次 `save(Map)`；`flush()` 立即落盘并在完成（或失败被 `onError` 消化）后 resolve、永不 reject；`ready` 在 load 已应用（成功或失败）后 resolve、永不 reject，load 完成前的写入/删除不会被 load 覆盖或复活。`save` 抛错：`onError` 调用一次（默认用 `console.warn` 而非 `console.error`，避免被 e2e 的 `noErrors` 当作页面错误）、门面不抛、内存保留脏标记、下次 flush 重试、同一时刻不并发重复 save。`load` 抛错或返回非法数据：`onError` 一次、以空映射启动。
- 三种后端与数据落点（`createAppStorage(win = window)` 按顺序判断，并设置 `win.__QINGJI_STORAGE_KIND__ = kind` 与 `win.__qingjiStorage = { flush, kind }`）：

| 模式 | 判断条件 | 落点（键） | kind |
|---|---|---|---|
| 原生壳 | `window.Capacitor?.isNativePlatform?.() === true` | 原生桥 `window.__QINGJI_NATIVE_BRIDGE__` 或动态 `import('./native-bridge.js')` 的 default（T-231 生成，经 Capacitor Preferences；本卡不创建该文件，浏览器不会加载）；桥不可用 / import 失败退回 local | `native`（退回时 `local`） |
| 异步测试后端 | 地址栏 `?storage=async` | `localStorage['qingji.async.v1:qingji.v1']`（内存 Map + localStorage 前缀 `'qingji.async.v1:'`，每次读写延迟 20~40ms；绝不读写 `'qingji.v1'`；删除的键在 save 时从前缀键里清掉） | `async` |
| 默认 | 其他（含普通浏览器、PWA） | `localStorage['qingji.v1']`（直接包装 `window.localStorage`，与旧版行为一致；localStorage 不可用时退回会话内存） | `local` |

- 落盘时机：可见期间连续修改由门面防抖 ≤ 30ms 自动合并落盘；页面隐藏 / 卸载时（`visibilitychange → hidden`、`pagehide`、`beforeunload`）`js/app.js` 立即 `storage.flush()`；启动时 `createAppStorage()` 先等数据加载完再交给 store（`__QINGJI_STORAGE_KIND__` 在同步阶段就写好，早于 `load` 事件）。`__qingjiStorage.flush` 会等待本页创建过的所有存储实例落盘（测试在 reload 后先 `createAppStorage()` 再建临时实例的场景下也能刷到应用自己的存储）。
- 已知边界（不在 T-230 范围）：`js/views/settings.js` 的「存储占用 / 数据构成」仍直接读 `window.localStorage['qingji.v1']`，async / native 模式下会显示 0 B（T-230 的 allowed_paths 不含该文件，留待后续卡改为经门面统计）；`index.html` 首屏主题预读也直接读 `localStorage['qingji.v1']`（async / native 下退回默认主题，待后续改为读 `__QINGJI_STORAGE_KIND__` 时跳过）；`sw.js` 预缓存清单未含 `js/storage.js`（由后续缓存版本更新覆盖）。

## 9. 原生权限、原生桥与本地优先交付（T-255）

- 权限清单（android/app/src/main/AndroidManifest.xml）：声明 INTERNET 与 ACCESS_COARSE_LOCATION；不声明 ACCESS_FINE_LOCATION / ACCESS_BACKGROUND_LOCATION。@capacitor/local-notifications 插件合并进来的 SCHEDULE_EXACT_ALARM 用 tools:node="remove" 移除；POST_NOTIFICATIONS 由插件 manifest 合并。最终 APK 只允许 INTERNET、ACCESS_COARSE_LOCATION、POST_NOTIFICATIONS 以及插件必需的非敏感权限，不得出现精确/后台定位或 SCHEDULE_EXACT_ALARM / USE_EXACT_ALARM。
- 原生定位：native/geo.js 用 @capacitor/geolocation 的 checkPermissions / requestPermissions / getCurrentPosition，permissions:['coarseLocation']，enableHighAccuracy:false，timeout 8 秒；getCoarsePosition() 先检查、必要时申请，拒绝抛 code=1 的错误。js/weather.js 只在 window.Capacitor?.isNativePlatform?.() === true && window.androidBridge 时动态 import('./geo.js')，浏览器仍用 navigator.geolocation；T-253 的按天缓存与静默降级不变。
- 原生通知：js/reminders.js 在 native 壳动态 import('./notifications.js') 并调用 T-254 的 syncNativeNotifications / requestNativeNotificationPermission；记住 reminder / tipSettings / budgetCents 三份状态，设置开关、时间、预算变化（settings reconcile / app scheduleReminders）都经 syncNativeDailyNotifications 重排。记账提醒 id 1001、每日预算提示 id 1002、isExactNotification:false、allowWhileIdle:true 与既有文案保持；没有原生壳时仍走原来的 Service Worker / Cache Storage / Notification 路径。
- 启动：app.js 的 scheduleReminders() 在启动时恢复已开启的每日记账提醒、每日预算提示（有当月预算时）；首页首次授权仍是先定位（如需要）再通知。
- 构建：scripts/build-www.mjs 放行且只放行 api.open-meteo.com 这个外部域名，用 esbuild 把 native/notifications.js 打成 www/js/notifications.js，把 native/geo.js 打成 www/js/geo.js；计数与日志含新增文件。sw.js 的 PRECACHE 补齐 js/tips.js、js/weather.js、js/views/home.js、js/icons.js、js/storage.js 等全部 js/ 运行时模块（共 19 个）。
- 文档口径：README.md、DESIGN.md、dist/INSTALL.md 与 scripts/build-apk.mjs 安装说明统一为「本地优先 APK；账目/预算/设置只存本机（Capacitor Preferences）；仅每日预算提示的天气文案会联网 Open-Meteo；使用大致定位（ACCESS_COARSE_LOCATION），不申请精确/后台定位与精确闹钟；通知权限 POST_NOTIFICATIONS」。README 的依赖列出 @capacitor/geolocation 与 @capacitor/local-notifications。build-apk 的合并权限自检会读 merged manifest 拒绝 FINE/BACKGROUND/精确闹钟。
- 关于/帮助：设置页保持 4 页签、5 分组；关于页说明「不是催你省钱」的产品理念，帮助弹层补充每日预算提示、月储蓄目标、弹性额度、月宽限上限 109%、Open-Meteo、大致定位、后台定位、精确闹钟、通知权限与本机数据口径。
