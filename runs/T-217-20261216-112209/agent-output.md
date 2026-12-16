# T-217 收尾审计 2.0 · 实现者报告（impl-t217）

时间：2026-12-16 ｜ 工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`
改动文件（全部在 allowed_paths 内）：`js/ui.js`、`js/views/settings.js`、`css/app.css`、`README.md`、`DESIGN.md`。未触碰 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`。

## 一、基线与结论

- 基线 `node tests/run-all.mjs t217`：4/6。红灯两项：T-217.3（返回键）、T-217.6（README / DESIGN.md）。
- 最终：`node tests/run-all.mjs t217` **6/6，exit 0**（`runs/T-217-20261216-112209/final-t217.log`）；回归 `node tests/run-all.mjs t204 t208 t210 t211 t213 t214 t215 t216` **8/8 文件 PASS，exit 0**（`final-regress.log`）。

## 二、修了什么

### 1. T-217.3 返回键 —— 实现错，已修

现象：设置页点开「分类管理」展开编辑器后按返回键，直接退出了设置页（`#/settings` → `#/list`），而不是收起编辑器。

原因：分类编辑器是页内的展开面板，不经过 `ui.openModal()`，打开时没有压入任何 history 记录；而 Android 返回键只认 history。

修法（不改路由、不改存储格式、不改任何现有 data-testid 与文案）：

- `js/ui.js` 新增导出 `openHistoryLayer({ onClose })`：一个“没有遮罩的虚拟层”，与 `openModal()` 共用同一个 `modals` 栈、同一个 `popstate` 监听和同一个关闭函数 `historyCloser(entry)`（从 `openModal` 里原样抽出）。打开时 `history.pushState({ modal: true, id })`；返回键触发 `popstate` → `finishModal()` → `onClose()`。
  - `finishModal` 与 `openModal` 做了两处小改以兼容虚拟层：`entry.backdrop` 可能不存在（用 `if (entry.backdrop)` 守卫）；`html.has-modal`（锁滚动）改为 `modals.some((item) => !item.virtual)`，虚拟层不锁滚动。
- `js/views/settings.js`：
  - 展开编辑器 `expandEditor()` 时调用 `openHistoryLayer()`；`collapseEditor()`（关闭按钮）先取回 layer 再 `layer.close()`，两条路径（关闭按钮 / 返回键）最终都走 `history.back()` + `popstate`，不会出现“点关闭后再按返回连退两页”。
  - 编辑器右上角新增关闭按钮 `button.icon-btn.cat-editor-close[data-testid="cat-editor-close"]`（aria-label“收起分类编辑器”），与返回键行为一致；编辑器 `form` 加 `id="settings-cat-editor"`，「分类管理」行按钮加 `aria-controls` / `aria-expanded`。
  - `cat-add-save`（保存）现在只在展开时才插入 DOM，收起后移除——满足契约“返回后 `cat-add-save` 数量为 0”；`t216` 用例里展开后点保存的流程不受影响。
  - 添加分类成功后自动收起编辑器；`unmount()` 时先 `closeAllModals()`，若有尚未回退的记录就 `history.go(-staleEntries)`，保证同一路由内 `ctx.refresh()` 重新挂载时历史栈也是干净的（路由切换的情况 `js/app.js` 已有处理）。
- `css/app.css`：`.cat-picker-head` 改为垂直居中，新增 `.cat-editor-close` 样式（沿用 `.icon-btn` 的 46×46，满足可点尺寸）。

### 2. T-217.6 README / DESIGN.md —— 文档已重写；测试本身有错，已上报 lead 并由 lead 修复

- `tests/t217.mjs` 第 104、108 行原来写的是 `const readme = read('README.md')`（没有 `await`），而 `tests/harness.mjs:76` 的 `read` 是 `async function`，返回 Promise。于是 `/2\.0/.test(...)` 实际匹配的是字符串 `[object Promise]`，无论文档怎么写都会在第一条断言 `README mentions 2.0` 失败。
- 证据：用 harness 的 `read` 加上 `await` 重跑同样的 6 条断言，全部为 true；不加 `await` 时结果为 false。
- 按“测试错不改测试”的约定，我未修改 `tests/`，已把定位和修法（两行各补 `await`）发给 lead；lead 已修复并入库。修复后 T-217.6 转绿。

### 3. 其余各项（T-217.1 / .2 / .4 / .5）

基线即为绿灯，本轮未改动相关代码；多视口、深色、零 emoji、导入导出的断言在最终状态继续通过。

## 三、文档改了哪些章节

### README.md（整体重写，1.0 → 2.0）

- 顶部简介：补 2.0 能力（账户余额与初始余额、常用分类、筛选、本月报告、分类自定义图标）、安卓适配与“零 emoji”约定。
- **新增「2.0 改版要点」**：记一笔（金额大数字头卡、常用分类、最近记录回填、账户 chip 余额、再记一笔）、明细（头卡汇总与预算进度、筛选弹层与摘要角标、空状态）、统计（月模式环图 / 每日柱 / 趋势、本月报告、年模式）、设置（概览头卡、分组卡片、账户初始余额、分类图标选择器、预算面板）、「返回键与历史记录」、「动效与质感」。
- **新增「图标体系」**：`js/icons.js` 60 个图标（4 Tab + 20 分类 + 36 功能）的完整清单、`icon / iconEl / ICON_NAMES / hasIcon / categoryIconName` API 代码块、回退规则、**如何新增图标**（`PATHS` 加一行；要进选择器再加 `PICKER_ICONS` / `ICON_LABELS`）。
- 「运行测试」：改为全部 17 张卡（t201 … t217），补 `npm test -- t217` 与多卡写法、截图位置。
- 「目录结构」：加入 `js/icons.js`，按现状更新各模块与四个 view 的描述（并纠正：年度分组柱状图在 `views/stats.js` 内绘制，`charts.js` 只导出 `donutChart / barChart / trendChart`）。
- 「四个页面」表格、「卡片 / 测试对照」表补齐 T-211 … T-217。

### DESIGN.md（与代码逐项核对后重写）

- **§1 设计令牌**：补齐 `:root` 全部令牌的浅色 / 深色取值表（新增 `--ease`、`--dur`、`--tabbar-bg`、`--glass`、`--danger / --on-danger`、`--success`，并把原来写“同 / 略暗”的深色渐变写成实际值），列出旧别名变量与组件局部变量（`--hero-grad`、`--i`、`--tile`、`--keydock-h`）；写明“可点控件最小 46px（因为按压 `scale(.96)`）”、页面最大宽 640px、`auto` 主题跟随系统的媒体查询。
- **§2 图标**：补 60 个的数量与分组、`iconEl`、未知名回退、`.icon` 基础样式、图标圆 40px / 22px、明细行图标圆 42px、图标选择器的选中态与“如何新增图标”。
- **§4 通用组件**：改为一张对照表，按实际选择器描述 `.card`、`.btn*`、`.icon-btn`、`.segmented`、`.chip`、`.icon / .icon-circle`、`.list-row`、`.record-row`、`.dialog`（居中模态）、`.dialog.sheet`（底部弹层：把手、`.sheet-head / .sheet-scroll / .sheet-section / .sheet-actions`、滑入 280ms / 滑出 240ms）、`.toast`、`.empty`、设置页 `.settings-group / .settings-row*`、`.cat-editor`、`.keydock / .keypad / .dock-actions`、底部 Tab 栏、四页头卡（代码里没有通用 `.hero` 类，实际是 `.add-hero / .list-hero / .stats-hero / .settings-hero`）。
- **§4.1 动效**：按现有 `@keyframes` 名称更正（`add-pop / list-pop / stats-pop`、`stats-donut-grow / stats-legend-grow / stats-draw`、`*-sheen / *-mark-float` 等）。
- **新增 §5 返回键与历史记录**：`openModal` / `openHistoryLayer` / `historyCloser` / `closeAllModals` 的约定，以及 `js/app.js` 路由切换时清理历史栈的规则。
- **§6 页面布局**：按现状更正选择器与结构（例如设置行图标方块是 40px 圆角而非 36px；图标选择器对勾在右上角；统计头卡 40px 数字及 `.is-long` 缩小档位）。

## 四、测试结果摘要

| 命令 | 结果 | 日志 |
|---|---|---|
| `node tests/run-all.mjs t217`（基线） | 4/6，FAIL .3 .6 | `baseline-t217.log` |
| `node tests/run-all.mjs t217`（返回键修好后） | 5/6，仅 .6（测试缺 await） | `run2-t217.log`、`run3-t217.log` |
| `node tests/run-all.mjs t217`（lead 修测试后，最终） | **6/6，exit 0** | `final-t217.log` |
| `node tests/run-all.mjs t204 t208 t210 t211 t213 t214 t215 t216`（最终） | **8/8 文件 PASS，exit 0**（t204 6/6、t208 9/9、t210 7/7、t211 6/6、t213 8/8、t214 6/6、t215 7/7、t216 5/5） | `final-regress.log` |

## 五、截图自我评价与剩余不足

逐张看了 `runs/screenshots/t217-light-{add,list,stats,settings}.png` 与 `t217-dark-{add,list,stats,settings}.png`（393×851）：

- **整体**：浅色 / 深色两套都干净、层次清楚。头卡的渐变 + 径向高光 + 水印、卡片阴影、分类图标圆的彩色淡底、Tab 栏选中胶囊在两种主题下都成立；深色模式背景够深、文字对比充足、Tab 栏与头卡数字条的毛玻璃效果正常；四页没有横向溢出、没有 emoji、没有被截断的按钮。没有需要为了“好看”再调样式的地方。
- **明细页**：头卡的“收入 / 结余”玻璃面板、“共 N 笔”角标、虚线的“设置月预算”引导、今天分组头的“今天”胶囊与“支 / 收”小计，信息密度合适；记录行图标圆 + 正负号金额一眼可读。
- **统计页**：环图中心合计 + 笔数、图例占比条、月份导航与月 / 年切换排布合理。
- **设置页**：品牌头卡 + 三栏数字条 + 分组卡片，预算编辑面板信息完整。

剩余不足（都不影响契约，供 lead 决定是否另开卡）：

1. **记一笔页首屏账户 chip 行被吸底键盘区遮住一半**：`#/add` 在 393×851 滚动到顶时，账户 chip 行（现金 / 微信 / 支付宝 / 银行卡）正好落在吸底的 `.keydock` 后面，只露出上半截，需要稍微上滑才能完整看到。这是 T-213“键盘 sticky 贴在 Tab 栏上方、首屏即可点到保存”的设计代价；矮屏（360×640）会更明显。可选的后续方案是把账户行并入吸底区或在首屏隐藏「最近」块，但会改变 T-213 的布局，本卡未动。
2. **浅色设置页截图里头卡三栏数字偏淡**：截图是在进场动画（`list-rise-in`，延迟 0.15s、时长 0.5s）进行中抓的，数字条还在淡入；动画结束后对比度正常（深色截图可见完整状态）。如果希望截图留证更准确，可以在测试截图前等待约 700ms。
3. **「最近记录」里的支出金额用的是半角 `-`**（如 `-12.50`），而明细页用的是减号 `−`（U+2212）。两处格式不同但都是既有文案 / 格式，本卡约定不改文案，未动。
4. 本卡为返回键新增了 `data-testid="cat-editor-close"` 与 `id="settings-cat-editor"`（新增，不改既有）；`README.md` 的「如何新增图标」里提到的 `PICKER_ICONS` / `ICON_LABELS` 是 `js/views/settings.js` 的内部常量，若后续重命名需同步文档。
