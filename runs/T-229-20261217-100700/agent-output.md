# T-229 实现报告 —— 主页面（首页）

实现者：impl-t229　时间：2026-12-17　未 commit（按规则交给 verify）

## 一、改动文件（仅 allowed_paths 内）

| 文件 | 改动 |
|---|---|
| `js/views/home.js`（新建，472 行） | 首页视图：导出 `mount(container, ctx)`，根元素 `[data-testid="home"]`。自上而下：页头（问候 `home-greeting`、日期 `home-date`、右上角「记一笔」圆钮 `home-add`、胶囊 `home-streak`「本月已记 N 笔 · 连续记账 N 天」）→ 本月概览渐变卡 `home-month`（支出 / 收入 / 结余三栏，整卡进入 `#/stats`）→ 今日支出 `home-today-expense` + 环比 `home-expense-delta` → 快捷操作 `home-quick-expense` / `home-quick-income` / `home-quick-transfer` / `home-quick-stats` → 最近记录 `home-recent`（本月、日期降序、最多 5 条，每行是 `record-row`，「查看全部」`home-recent-all`；空态 `home-empty`）→ 账户 `home-accounts` / `home-account[data-id]`（「管理」`home-accounts-all`）→ 本周支出 `home-week-chart`（7 根 `home-week-bar[data-day][data-total]`）→ 预算条 `home-budget`（`role="progressbar"`；未设置时「未设置预算」+ `home-budget-set`「去设置」）。 |
| `js/app.js` | 新增路由 `home`（`#/`、`#/home`、空 hash 都进入首页）；`DEFAULT_HASH = '#/'`；`TAB_ICONS.home = 'house'`；`parseHash('')` → `'home'`；`tabHref(name)` 让 `updateTabs` 把 `href="#/"` 的 tab 当作当前项；404 页「回到首页」；冷启动解锁后进入首页。**底栏点击当下渲染**：`tabbar` 的 click 监听调用 `render(目标 hash)`，`hashchange` 发现 `renderedHash` 已等于当前 hash 就不再重复挂载（锁定中 / 回退弹层条目中不抢跑）。**桌面快捷方式**：启动读到 `?shortcut=` 且地址栏没有指定其他页面时 `location.replace('#/add')` 直达记一笔页（有锁时仍由 `unlock()` 跳转）。 |
| `index.html` | 底栏新增首页 tab（第一个）：`tab-home`、`href="#/"`、默认 `active` + `aria-current="page"`；记一笔 tab 不再默认选中。顺序：首页 / 记一笔 / 明细 / 统计 / 设置。 |
| `css/app.css` | 文件末尾新增「主页面（首页，T-229）」一节（+782 行）：`.home*` 全部样式（渐变卡 + 水印 + 扫光、三栏毛玻璃数字条、环比胶囊、四列快捷按钮、账户格、本周柱状图、预算条及 `is-near` / `is-over` 状态、空态），卡片间距 12px、内边距 16px、页头到第一张卡 8px，卡片按 `--i` 每 80ms 错峰上浮（`prefers-reduced-motion` 下由全局规则禁用）。 |
| `DESIGN.md` | §2 图标数量说明（首页 tab 复用 `house`，总数仍 60）；§4 底部 Tab 栏改为 5 个并写明「点击当下渲染」；§5 新增底栏点击与历史记录的说明；§6 新增「首页 `#/`」一节（结构、选择器、数据口径、文案）；§7 冷启动解锁后进入首页。 |

没有改动 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs` 及其他文件。`runs/probe-features.mjs` 是 2026-12-16 就存在的未跟踪文件，不是本次产生的。

## 二、测试结果

- 卡片要求的命令 `node tests/run-all.mjs t229 t204 t217 t228 t213`：**5 个文件全部 PASS**（t229 7/7、t204 6/6、t213 8/8、t217 6/6、t228 6/6）。
- 受本卡影响的旧测试（lead 适配后复跑）：t205 6/6、t209 6/6、t210 7/7、t211 6/6、t219 5/5，全部 PASS。
- 全量 `node tests/run-all.mjs`：**t201–t229 共 28 个文件全部 PASS**；只有 t230、t231 两个文件 FAIL，它们是尚未实现的后续卡（存储适配层、APK 打包），与本卡无关。

## 三、截图（`runs/screenshots/`）

- `t229-home.png`：浅色首屏（测试生成）
- `t229-home-lower.png`：下半屏，账户 / 本周支出 / 预算（测试生成）
- `t229-home-empty.png`：清空数据后的空态（测试生成）
- `t229-home-dark.png`：深色模式首屏（补充）
- `t229-home-dark-full.png`：深色模式整页（补充）
- `t229-home-budget.png`：设置了本月预算 18.00 时的预算条（已用 86%，提醒色；货币符号切换为 $）（补充）

## 四、契约问题与处理

1. **tests/t229.mjs T-229.2 期望值笔误（测试错，lead 已修）**：原断言本月支出含「203.00」、结余含「4797.00」，但按测试自己的 SEED（本月支出 3.00 + 12.50）应为 15.50 / 4984.50；203.00 只能把上月的 b1 算进来，与 T-229.4「b1 不出现」、T-229.5「微信 5000.00」矛盾。已上报，lead 改为 15.50 / 4984.50 并增加「不含 203.00」断言（commit 93…）。我没有为了凑数去改口径。
2. **T-229.4 的时序（实现侧已解决，属于行为变化）**：测试在 `waitHash(page, '#/')` 之后立刻 `count()`，而浏览器的 `hashchange` 要到下一帧才派发，原来的「hashchange → render」必然数到 0 行。现在底栏 tab 在点击当下就渲染目标路由（见第一节），页面切换不再有空的一帧；随后的 `hashchange` 不会重复挂载。有对话框打开时点 tab、锁定中、`popstate` 回退弹层条目等流程保持原样（t210.5、t217.3 返回键用例全绿）。
3. **旧测试与新首页冲突（测试过时，lead 已修，commit 68d…）**：t204.5 / t209.5 / t211.3 断言「恰好 4 个 tab」，t205.2–.5、t210.7、t219.5 假设「启动即记一笔页」，都与卡片要求的「5 个 tab、`DEFAULT_HASH` 改为 `#/`」无法同时满足。我用 HEAD 基线副本确认这些用例在改动前全部通过，上报后由 lead 修改测试。
4. **t228.5 桌面快捷方式（实现错，已修）**：默认路由改成首页后，`/?shortcut=income` 会落在首页。现已在启动时直接 `location.replace('#/add')`，t228 6/6 通过。
5. **卡片措辞「`settings.budget > 0`」与数据不符**：store 里没有 `settings.budget`，预算是按月存的（`store.getBudget('YYYY-MM')`，与明细页、统计页同源）。实现按「本月预算 > 0」显示进度条，否则显示「未设置预算」。
6. **卡片「时间一律用项目已有的上海时区工具」**：`js/stats.js` 里没有时区工具（`monthKey` / `shiftMonth` / `monthReport` 都只做日期字符串运算）。「今天」沿用项目现有的 `ui.todayISO()`（设备本地日期），与明细页「今天」分组、统计页保持一致；测试浏览器时区是 Asia/Shanghai，所以结果一致。若将来需要强制按北京时间取「今天」，应先在公共模块里加工具，再让所有页面一起切换。
7. **其他按卡片实现、但与卡片示例文字不同的地方**：环比文案是「比上月少 92%」+ 小字「上月 ¥200.00」（卡片示例「本月已用 203.00 · 比上月少 90%」只是举例，测试只要求含「上月」）；本月没有记录但往月有记录时，空态标题显示「本月还没有记录」而不是「还没有记录」（都含「还没有」）；点最近记录行进入 `#/list`，没有做定位到该条（卡片写明不强求）。

## 五、给 verify 的提示

`git status -- <allowed_paths>` 应显示：`M DESIGN.md`、`M css/app.css`、`M index.html`、`M js/app.js`、`?? js/views/home.js`。
