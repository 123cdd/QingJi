# T-211 实现报告：设计系统 + SVG 图标库 + 应用图标（去掉全部 emoji）

实现者：impl-t211　时间：2026-12-15 19:20–19:53　状态：t211 6/6 通过，t201～t210 无回归

## 一、改了哪些文件（全部在 allowed_paths 内）

| 文件 | 改动 |
|---|---|
| `js/icons.js`（新建） | 60 个 24×24 线性 SVG 图标；导出 `icon(name, { size, className })`、`iconEl(name, opts)`（返回 DOM 元素）、`ICON_NAMES`、`hasIcon(name)`、`categoryIconName(category)`。无 emoji、无外链。 |
| `css/app.css` | ① 设计令牌（浅色 `:root,[data-theme="light"]`，深色 `[data-theme="dark"]` + `prefers-color-scheme` 两处同步）：`--bg --surface --surface-2 --text --text-2 --text-3 --border --primary --primary-soft --grad-primary --expense --income --grad-expense --grad-income --radius-card:20px --radius-tile:14px --shadow-card --shadow-hero --ease --dur --tabbar-bg --glass`；旧名（`--muted --radius --radius-sm --radius-lg --danger --success --shadow --tabbar-h`）保留为别名。② `.card`（surface + radius-card + shadow-card）、`.chip`（胶囊，选中态 primary-soft + primary 边框）、`.icon`（SVG 基础样式）、`.icon-circle`、`.list-row` 基础样式。③ 动效地基：`@keyframes view-in`（translateY 12px→0、opacity 0→1）+ `.view{animation:view-in var(--dur) var(--ease)}`；所有可点元素 `transition: transform .12s var(--ease), box-shadow .2s var(--ease), background-color .2s var(--ease)` + `:active{transform:scale(.96)}`；`prefers-reduced-motion` 下全部关闭。④ 可点控件最小尺寸 44→46（46 × .96 ≈ 44.2，按下仍 ≥ 44）。⑤ Tab 栏：`.tab-icon` 48×32 胶囊底（选中/按下 primary-soft），深色模式 `backdrop-filter: blur(18px)` + 半透明底。⑥ 记一笔页：分类网格固定 5 列、`.category-icon` 40px 圆 + 22px 图标、选中态双层描边环（`0 0 0 2px primary-soft, 0 0 0 4px primary`）；账户 pill 未选中中性底、选中渐变主色。⑦ 按钮 `.btn-primary` 渐变 + 主色光晕；segmented 胶囊圆角。现有选择器全部保留。 |
| `js/app.js` | `import { icon }`；`TAB_ICONS` 映射；`decorateTabs()` 给四个 Tab 注入 SVG（`.tab-icon` 胶囊 + `icon()`），保留 `data-testid`、文字、`aria-current`；`playViewIn()` 路由切换时重播进入动画；`THEME_COLORS.light` 改为新 `--bg`；`upgradeLegacyIcons()` + `observeLegacyIcons()`（见“过渡桥接”）。 |
| `js/views/add.js` | 分类网格用 `categoryIconEl()`：40px 圆形淡色底（分类色 14%）+ `categoryIconName()` 对应的 SVG，颜色为分类色；退格键用 `iconEl('backspace')`。不再输出任何 emoji；`data-testid="category"`、`data-id`、`aria-pressed` 不变。 |
| `js/views/settings.js` | 分类管理列表每行的图标改为 SVG（`categoryIconEl`）；`cat-icon` 输入框 placeholder `图标，如 ☕` → `图标名，如 food`（无测试断言该文案）。`DEFAULT_ICON = '🏷️'` 保留，只作为新增分类未填图标时写入数据的值，不再渲染。 |
| `index.html` | theme-color → `#f3f5f9`；`<link rel="icon">` 增加 192/512 两个尺寸；Tab 栏四个内联旧 SVG 删除（改由 app.js 注入）；`<main id="view" class="view">` 保留。 |
| `manifest.webmanifest` | `theme_color`/`background_color` → `#f3f5f9`（与新 `--bg` 一致）；name/short_name 含“轻记”、icons 三项原本已正确。 |
| `icons/make-icons.py`（新建） | Pillow 脚本，4 倍超采样后 LANCZOS 缩小；渐变圆角方块（半径 22%）+ 白色圆角账页卡片 + 两行短横线 + 橙色圆点 + 右下角金色 ¥ 硬币（¥ 用线段绘制，不依赖字体）；运行 `python icons/make-icons.py` 重新生成三张图。 |
| `icons/icon-512.png`、`icons/icon-192.png`、`icons/icon-maskable-512.png`（新建） | 512/192 圆角方块（圆角外透明）；maskable 版背景铺满四角不透明、图形缩进到中心安全区。已用 Pillow 校验尺寸与四角 alpha，并目检。 |

## 二、过渡桥接（请 lead 知悉）

`js/views/list.js:192`、`js/views/stats.js:123`、`js/views/list.js:257` 仍把分类数据的 `icon` 字段（emoji）直接渲染成文本，这三个文件不在本卡 allowed_paths 内，所以没有改它们。为了“全站零 emoji”，我在 `js/app.js` 加了 `upgradeLegacyIcons()`：挂载后 + `MutationObserver` 兜底，把 `#view` 里 `.category-icon` 的 emoji 文本换成对应 SVG（内置分类按 emoji 反查图标名，描边色 = 分类色），并去掉 `<select>` 选项文本里的 emoji 前缀。后续卡片（t214/t215）重写列表与统计页后，这个函数会自动变成空操作，可以删除。

## 三、图标清单（60 个，`ICON_NAMES`）

- 分类（20）：food 面碗、transport 公交、shopping 购物袋、house 房子、fun 手柄、medical 药丸、edu 书本、phone 手机、gift 礼物、pet 爪印、travel 飞机、digital 笔记本、clothes T 恤、other 箱子、salary 钱袋、bonus 奖杯、invest 折线上升、redpacket 红包、parttime 扳手、other-income 加号圆
- 功能（40）：add、list、stats、settings、backspace、calendar、search、filter、chevron-left、chevron-right、chevron-down、close、check、trash、pencil、download、upload、moon、sun、wallet、cash、wechat、alipay、card、plus、minus、info、budget、category、palette、database、sparkles、receipt、chart、sort、exclamation、empty-box、repeat、arrow-up、arrow-down

`categoryIconName(cat)`：内置分类 → 其 id；自定义分类的 `icon` 若是已知图标名 → 用它；否则支出 → `other`，收入 → `other-income`。

## 四、测试结果

`node tests/run-all.mjs t211`：

```
  ok   T-211.1  js/icons.js：icon(name) 返回 24×24 线性 SVG …
  ok   T-211.2  css/app.css 令牌 …
  ok   T-211.3  运行时：:root 计算样式含设计令牌 … Tab 栏 4 个图标为 SVG，无 emoji；所有可点控件 ≥44
  ok   T-211.4  记一笔页分类网格：每个分类是 SVG 图标圆（无 emoji），5 列，选中项有可见环
  ok   T-211.5  应用图标：icon-512.png 为 512×512 圆角（角透明）、颜色丰富；icon-maskable-512.png 角不透明；manifest 引用的图标都存在
  ok   T-211.6  回归：Tab 切换四个页面无横向溢出、无控制台错误
6/6 checks passed
PASS  t211.mjs
```

`node tests/run-all.mjs`（全量，最终一次）：

```
PASS  t201.mjs  0.1s
PASS  t202.mjs  0.1s
PASS  t203.mjs  0.1s
PASS  t204.mjs  3.5s
PASS  t205.mjs  3.3s
PASS  t206.mjs  3.7s
PASS  t207.mjs  2.2s
PASS  t208.mjs  4.3s
PASS  t209.mjs  1.9s
PASS  t210.mjs  15.3s
PASS  t211.mjs  2.5s
FAIL  t212.mjs  0.1s   ← 尚未开工的后续卡片（store 账户/统计函数），与本卡无关
FAIL  t213.mjs  32.9s  ← 后续卡片
FAIL  t214.mjs  62.5s  ← 后续卡片
FAIL  t215.mjs  62.5s  ← 后续卡片
FAIL  t216.mjs  38.0s  ← 后续卡片
FAIL  t217.mjs  10.2s  ← 后续卡片（其中 T-217.4 “全站零 emoji” 已因本卡变为通过）
```

t201～t210 全部 PASS，无回归。完整日志：`runs/T-211-20261215-192016/full-run.log`。

额外的视觉 QA（临时脚本 `runs/T-211-20261215-192016/qa-visual.mjs`，不属于测试套件）：浅色 + 深色各跑一遍四个页面 —— 正文零 emoji、所有分类图标圆均为 SVG、Tab 图标 4 个、每页可点控件 ≥ 44、无横向溢出、无控制台错误、`#view` 进入动画 `view-in 0.25s`、按下保存按钮时 `transform: matrix(0.96,…)` 且尺寸 ≥ 44。截图：`runs/screenshots/qa-t211-{add,list,stats,settings,income}.png` 与 `qa-t211-dark-*.png`。

## 五、未解决问题 / 备注

1. `js/views/list.js`、`js/views/stats.js` 仍在渲染 emoji 文本（靠 app.js 的桥接换成 SVG），建议在 t214/t215 重写这两个视图时直接使用 `iconEl(categoryIconName(category))`，然后删掉 `upgradeLegacyIcons`。
2. `js/store.js`/`js/categories.js` 中分类数据的 `icon` 字段仍是 emoji（按要求未改；旧测试断言 `food.icon === '🍜'`）。`settings.js` 的 `DEFAULT_ICON = '🏷️'` 同理只写入数据、不渲染。
3. `--on-primary` 在深色模式下保持白色：渐变主色按钮（`.btn-primary`、选中的 pill）底色在深色下仍是深紫，白字对比度更高。
4. 文案改动仅一处：设置页 cat-icon 输入框 placeholder 由 `图标，如 ☕` 改为 `图标名，如 food`（为去掉 emoji，且与 t216 图标选择器写入图标名的约定一致）。
