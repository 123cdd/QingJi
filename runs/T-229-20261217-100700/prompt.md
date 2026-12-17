# 任务卡 T-229：主页面（首页）—— 问候与日期、本月概览、今日支出、快捷操作、最近记录、账户余额、本周小图、预算条

你是本项目的 implementer。先读：`AGENTS.md`、`DESIGN.md`、`tests/t229.mjs`（本卡契约，以它为准）、`tests/e2e.mjs`（seed 数据形状、`rec()`、`tap`/`text`/`waitHash` 等辅助）、`js/app.js`（路由：`DEFAULT_HASH`、`parseHash`、`ROUTES`、`updateTabs`、`render`；目前启动落在 `#/add`）、`index.html`（底栏 tab 结构）、`js/views/list.js`（`record-row` 行是怎么渲染的、日期分组、分类图标、金额颜色）、`js/views/stats.js`（卡片结构、`accountBalances`/`monthReport` 的用法、图表画法）、`js/stats.js`（`monthReport`、`accountBalances`、`categoryBudgetProgress`、`ym`）、`js/store.js`（`listRecords`、`getSettings().budget`、`getAccounts`、`listTemplates`）、`js/icons.js`、`css/app.css`。

## 允许修改的文件（仅这些）

- `index.html`、`js/app.js`、`js/views/home.js`（新建）、`js/icons.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件（含 `js/views/list.js`、`js/stats.js`、`js/store.js`、`tests/`）。可以读测试、运行 `node tests/run-all.mjs t229`。

## 路由与底栏（必须精确）

- 新增路由 `home`：`#/` 与 `#/home` 都进入首页；**底栏首页 tab 的 `href` 必须是 `#/`**（测试用 `waitHash(page, '#/')`）。`parseHash('')` 要能返回 `home`，`updateTabs` 要把 `href="#/"` 的 tab 当作当前项。
- `DEFAULT_HASH` 改为 `#/`：无 hash 启动时进入首页。底栏顺序：首页 `tab-home`、记一笔 `tab-add`、明细 `tab-list`、统计 `tab-stats`、设置 `tab-settings`（共 5 个 `.tab`）。首页 tab 图标用 `js/icons.js` 现有的 `house`。
- `window.__QINGJI_STORAGE_KIND__`、应用锁（T-228）、`?shortcut=` 快捷方式（T-228：`expense`/`income` 仍直达 `#/add`）、返回键逻辑等其他行为保持不变；`t204 t217 t228` 必须继续通过。
- 记住 `tests/t228.mjs` 在冷启动解锁后断言 `#/list` 页出现 `record-row` —— 若你把解锁后的落地页改为首页，首页最近记录也必须渲染 `record-row`（本卡要求如此），或保持解锁后仍进入原路由。两者任选，但不能让 t228 变红。

## 页面结构（`js/views/home.js`，根元素 `[data-testid="home"]`，`mount(ctx)` 接口与其他视图一致）

1. **页头**：`home-greeting`（按小时：5–8 早上好 / 8–11 上午好 / 11–13 中午好 / 13–18 下午好 / 18–23 晚上好 / 其他 夜深了）、`home-date`（如「12月17日 周三」，必须含「N月」）、副文案「本月已记 N 笔 · 连续记账 N 天」（连续天数按有记录的日期从今天往前数，没有则显示 0）。
2. **本月概览卡**（品牌渐变大卡，圆角 20，内含三列）：支出 `home-month-expense`、收入 `home-month-income`、结余 `home-month-balance`（金额两位小数，分节），卡片可点进入 `#/stats`。
3. **今日支出行**：`home-today-expense`（今日支出合计）+ `home-expense-delta`（文案必须含「上月」，例：「本月已用 203.00 · 比上月少 90%」，上月为 0 时写「上月无支出」；上升用警示色、下降用成功色，前面带箭头图标）。
4. **快捷操作**：一行圆角按钮（≥44px）：`home-quick-expense`「记支出」（图标 plus，主色）、`home-quick-income`「记收入」（图标 download，绿色）、`home-quick-transfer`「转账」（图标 sort/swap，蓝色）、`home-quick-stats`「看统计」（图标 stats，灰色）。前三个分别进入 `#/add` 并把类型切到 expense / income / transfer（`aria-pressed="true"`），第四个进入 `#/stats`。
5. **最近记录**：标题「最近记录」+ 右侧文字按钮 `home-recent-all`「查看全部」→ `#/list`。列表 `home-recent` 内每行使用与明细页相同的 `record-row`（含 `data-id`、分类图标、备注、账户、金额），只列 **本月** 记录（按日期倒序），最多 5 条；点行进入 `#/list`（若明细页支持定位到该条更好，不强求）。没有任何记录时显示 `home-empty`（文案必须含「还没有」，例：「还没有记录，记下第一笔吧」+ 主按钮「记一笔」→ `#/add`）。
6. **账户余额**：`home-accounts` 容器，每个账户 `home-account[data-id]`（图标 + 名称 + 余额，两位小数，负数红色），按 `order` 排序；点任一账户进入 `#/settings`。
7. **本周小图**：`home-week-chart`：7 根柱子 `home-week-bar[data-day][data-total]`（`data-day` 周一=1 … 周日=0；`data-total` 为当日支出分的整数），今天的柱子 `aria-current="date"` 并高亮；柱高按本周最大值自适应，最大值为 0 时给 4px 的底线；下方标签「一 二 三 四 五 六 日」。
8. **预算条** `home-budget`：`settings.budget > 0` 时显示进度条（`role="progressbar"`，`aria-valuenow` 为百分比，≥80% 提醒色、>100% 警示色）+ 文案「本月预算 X · 已用 Y / Z」；预算为 0 时显示「未设置预算」+「去设置」链接到 `#/settings`。
9. **细节要求**（用户明确要求 UI 细节多一点）：卡片之间 12px 间距、卡片内边距 16px、卡片阴影与圆角沿用 `DESIGN.md` 的 token；页头到第一张卡之间 8px；所有卡片进入时错峰淡入上移（80ms 间隔，`prefers-reduced-motion` 时禁用）；金额用 `font-variant-numeric: tabular-nums`；长备注单行省略；深色模式下渐变卡文字仍为白色、其余卡片对比度达标；页面整体不得横向溢出；所有可点区域 ≥ 44×44。
10. 空数据（无记录）时：本月概览三项均为 0.00、今日支出 0.00、本周柱子全 0、账户显示初始余额、`home-empty` 出现、快捷操作仍在。

## 数据口径

- 本月支出/收入/结余：与统计页「本月」一致（`monthReport`）；今日支出：`date === 今天(Asia/Shanghai)` 的支出合计；账户余额：`accountBalances`。
- 时间一律用项目已有的上海时区工具（`js/stats.js` 的 `ym`/日期函数），不要用 `new Date().getMonth()` 本地时间直接比较。

## 交付

完成后运行 `node tests/run-all.mjs t229 t204 t217 t228 t213`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t229-home.png`、`t229-home-lower.png`、`t229-home-empty.png` 由测试自动生成；另请补 `t229-home-dark.png`）、契约不合理之处。不要自己 commit。
