# T-233 设置页分页 · implementer 报告

时间：2026-12-17 15:13（Asia/Shanghai）
结论：**实现完成**。T-233 契约 6/6 通过；任务卡 verify 命令 10/10 文件通过；全量 `node tests/run-all.mjs` 32/32 文件通过（退出码 0）；T-232 保持 4/4 通过。未 commit。

## 1. 改动文件与行号

仅改 `allowed_paths` 内三个文件（`git diff --stat`：3 files changed, 192 insertions(+), 29 deletions(-)）；未改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`js/` 其他文件；未 commit。`?? runs/probe-features.mjs` 是开工前就存在的未跟踪文件，非本次产生。

### `js/views/settings.js`

| 位置（最终行号） | 改动 |
|---|---|
| `js/views/settings.js:1-16`、`31-35` | 头部注释：文件概览改为“页签栏（5 组，同刻只挂载当前页签）”；补 `tests/t233.mjs` 契约条目与页签设计约定（不写 hash / 不压 history、默认账本、导入清空后留在数据页） |
| `js/views/settings.js:78-88` | 新增模块级 `TABS`（`ledger/账本`、`prefs/偏好`、`security/安全`、`data/数据`、`about/关于`）与 `pendingSettingsTab`（同路由 `ctx.refresh()` 前记下当前页签，`mount()` 读取后立即清空） |
| `js/views/settings.js:227-228` | `mount()` 内新增 `let activeTab = null;` |
| `js/views/settings.js:1450-1451` | `runImport` 成功分支：`pendingSettingsTab = activeTab;` 后再 `ctx.refresh()`（导入后仍停在「数据」页签） |
| `js/views/settings.js:1469-1470` | `clearRow`：`store.clearAll()` 后 `pendingSettingsTab = activeTab;` 再 `ctx.refresh()` |
| `js/views/settings.js:1958-2039` | 新增「页签与挂载（T-233）」段：`groups` 一次构建 5 组卡片（`1964-1975`，沿用 `group()`/`row()`，闭包、`sync()` 与各 `render*` 继续更新同一批节点）；`groupsHost`（`.settings-groups`）与 `tabButtons`；`onTabKeydown`（`1977-1994`：←/→ 循环、Home/End）；`tabBar`（`1996-2021`：`.settings-tabs[role=tablist][aria-label=设置分区]`，5 个 `button[role=tab][data-testid=settings-tab][data-tab]`，带 `aria-selected` / `aria-controls` / roving `tabindex`）；`activateTab(name, {instant})`（`2023-2037`：离开账本先 `collapseEditor()`、更新 `.is-active`/`aria-selected`/tabIndex、`.is-instant` 开关、`replaceChildren` 只挂当前组） |
| `js/views/settings.js:2042-2045` | `mountView` 改为 `section > h1 + heroEl + tabBar + groupsHost`，不再一次挂 5 组 |
| `js/views/settings.js:2046-2050` | 挂载后确定初始页签：`pendingSettingsTab` 优先（`instant: true`），否则缺省 `ledger`（首屏保留错峰进场动画）；读取后清零 |

### `css/app.css`

| 位置（最终行号） | 改动 |
|---|---|
| `css/app.css:5340-5347` | 设置页 2.0 结构注释：头卡 → `.settings-tabs` → `.settings-group` → 行 / 面板；动效说明补 `.is-instant` |
| `css/app.css:5553-5609` | 新增「页签栏（T-233）」：`.settings-tabs`（`5555`，`margin: 12px 16px 0`、`padding: 4px`、`gap: 4px`、`--surface-2` 底、999px 胶囊、`inset 0 0 0 1px var(--border)` 内描边）；`.settings-tab`（`5566`，`flex: 1 1 0; min-width: 0; min-height: 46px; white-space: nowrap; font-size: 14px/600`，5 等分、单行不换行、360px 不溢出）；`:focus-visible`（`5586`）；`.is-active, [aria-selected="true"]`（`5591`：`--surface` 底 + `--primary` 字 + 轻阴影）；深色 `[data-theme="dark"]` 与 `prefers-color-scheme: dark` 各一条加深阴影覆盖 |
| `css/app.css:5611-5621` | `.settings-group` 原规则不动；其后新增 `.settings-group.is-instant { animation: none; }`（`5619`，切页签与导入/清空后的重挂载不重播错峰上浮） |

T-232 的 `--safe-top: env(safe-area-inset-top, 0px)`（`:root`）与 `.header/.add-form/.settings-hero/.home-header` 安全区写法均未改动；页签栏用 `margin: 12px 16px 0`，不依赖安全区。`css/app.css:5553+` 的插入位置在设置页段内，未挤动其他规则语义。

### `DESIGN.md`

| 位置（最终行号） | 改动 |
|---|---|
| `DESIGN.md:86-87` | §4 组件表：新增「设置页页签 `.settings-tabs` > `.settings-tab`」行；改写「设置页分组」行（同刻只挂载当前组 + `.is-instant`） |
| `DESIGN.md:172-173` | §6 设置：新增第 2 条页签栏设计（5 页签、无 hash/无 history、重挂载回账本、导入/清空保持数据、离开账本收起编辑器）；原“分组卡片”改为第 3 条并注明同刻只挂载当前组 |
| `DESIGN.md:174-185` | 原第 3–9 条顺延为 4–10（每行 / 账户管理 / 分类管理 / 周期记账 / 回收站 / 多账本 / 安全与提醒），正文未删改 |

文件均为 UTF-8 无 BOM；`git diff --check` 退出码 0（无空白错误）。

## 2. 测试结果

任务卡 verify 命令：`node tests/run-all.mjs t233 t216 t208 t217 t223 t228 t219 t220 t224 t229`

| 文件 | 结果 | 明细 |
|---|---|---|
| `t233.mjs` | **PASS** | 6/6 checks（T-233.1–6：页签栏顺序/默认账本/aria、分页隔离、各页签行与 SVG、5 组名恰好各一次且总行 ≥9、偏好页改主题生效、5 页签截图 + 无溢出 + ≥44px + 无报错） |
| `t216.mjs` | **PASS** | 5/5 checks（分组分页逐页可见、账户/分类/视觉） |
| `t208.mjs` | **PASS** | 9/9 checks（预算、分类、隐藏、主题、货币、导出、导入 merge/replace、清空需确认、适配；含两次 `ctx.refresh()` 后再导入 / 清空流程） |
| `t217.mjs` | **PASS** | 6/6 checks（5 视口 × 4 页、深色、返回键、零 emoji、导出导入入口、README/DESIGN） |
| `t223.mjs` | **PASS** | 5/5 checks（回收站行在「数据」页签，进入后恢复/彻底删除/清空） |
| `t228.mjs` | **PASS** | 6/6 checks（安全锁/提醒在「安全」页签，重载后仍可操作） |
| `t219.mjs` | **PASS** | 5/5 checks（图标集回归） |
| `t220.mjs` | **PASS** | 5/5 checks（转账回归） |
| `t224.mjs` | **PASS** | 5/5 checks（账本行在默认账本页签、切回后直接操作） |
| `t229.mjs` | **PASS** | 7/7 checks（主页面回归） |

- 补充回归 `node tests/run-all.mjs t232`：**4/4 PASS**（T-232.1–4，安全区未破坏）。
- 全量 `node tests/run-all.mjs`：**32/32 files passed**，退出码 0（t201–t233 全部 PASS；t231 APK 打包检查亦通过）。
- 截图（`runs/screenshots/`）：
  - `runs/screenshots/t233-settings-ledger.png`（483,792 B）
  - `runs/screenshots/t233-settings-prefs.png`（352,166 B）
  - `runs/screenshots/t233-settings-security.png`（354,112 B）
  - `runs/screenshots/t233-settings-data.png`（354,424 B）
  - `runs/screenshots/t233-settings-about.png`（353,779 B）
  - 相关回归测试同时刷新了 `t216-settings*.png`、`t208-settings*.png`、`t217-*.png`、`t223-trash-empty.png`、`t232-*.png` 等留证。

## 3. 实现要点

- **一次构建、按页签换挂载**：5 组卡片在 `mount()` 里一次构建并保留节点引用；切页签只 `groupsHost.replaceChildren(groups[name])`。因此非当前页签的行/控件 `count() === 0`（不是隐藏），`sync()`、预算渲染、分类编辑器、回收站/账本列表等闭包逻辑无需改动。
- **不写 hash / 不压 history**：页签切换是纯内部状态 + DOM 变更；`location.hash` 始终 `#/settings`。路由重挂载（底栏切走再回来、刷新）由 `activateTab` 缺省回到 `ledger`。
- **导入 / 清空的重新挂载**：`runImport` 与 `clearRow` 调 `ctx.refresh()`（应用级 `render()` → 卸载并重新 `mount` 同一路由），若缺省回账本，`t208.7` 第二次 `setInputFiles` 与 `t208.8` 清空按钮会找不到元素。解法是模块级 `pendingSettingsTab = activeTab` 在 `ctx.refresh()` 前赋值、`mount()` 读取后立即清空；路由切换不经过这两个入口，故不会残留。
- **离开「账本」时收起分类编辑器**：编辑器展开时占一条 `openHistoryLayer` 历史记录；若把展开态的账本卡片留在内存，返回键会“没反应”。`activateTab` 在 `activeTab === 'ledger' && name !== 'ledger'` 时先 `collapseEditor()`。
- **动效**：首屏挂载保留 `stats-rise-in` 错峰上浮（`--i` 延迟不变）；切页签 / 重挂载的卡片带 `.is-instant` 直接可见，避免每次点页签都等 0.5s 才出来。
- **无障碍**：`role="tablist"` + `aria-label="设置分区"`、`role="tab"`、`aria-selected`、`aria-controls="settings-group-<name>"`、roving tabindex（只有当前页签可 Tab 聚焦）、`←/→/Home/End` 切换并转移焦点；卡片带 `id` 与 `data-testid="group"` / `data-name` 不变，标题与 `data-testid` 全部保留。
- **键盘/触摸**：页签是原生 `button`，`click` 监听（`onclick`），高 46px（≥44），5 等分 `flex: 1 1 0` + `min-width: 0` + `white-space: nowrap`，360px 视口不换行不溢出（t233.6、t217.1 实测）。

## 4. 契约问题 / 需 lead 知悉

- **卡片文字与 `tests/t233.mjs` 无冲突**：页签顺序与文案、缺省账本、同刻只挂载当前组、不写 hash、重挂载回账本、现有交互在各自页签可用、5 页签各 1 个 `settings-tab` 且 `aria-selected` 互斥、账本行 `svg` 数不变，均已按测试实现；未改动任何测试。
- **语义提醒（非冲突）**：`t208.7` / `t208.8` 依赖“导入/清空后的 `ctx.refresh()` 重新挂载保持数据页签”，而 `t233`/`t216`/`t217.3` 与卡片要求“路由重新挂载（切走再回来、刷新）默认回账本”。两者靠 `pendingSettingsTab` 区分：只有 `runImport` / `clearRow` 的 `ctx.refresh()` 保留页签；底栏切走、`location.hash` 变化、`page.reload()` 都会重新从 `ledger` 开始。当前所有测试均按此通过；若后续新卡要求“任何 `ctx.refresh()` 都回账本”，需同步调整 `t208.7/8` 与 `DESIGN.md:172`。
- **测试口径**：`t233.6` 的 `tapTargets` 只检查高度 ≥44，不检查宽度；页签在 360px 下约 `(360-32-8-16)/5 ≈ 60px` 宽，满足 ≥44。页签按钮 `min-height: 46px`；`t217.1` 的 320px 视口测试不经过设置页页签（它只访问四个主页面），如未来在 320px 下加页签的 44×44 检查，5 等分宽度约 `(320-32-8-16)/5 ≈ 52.8px` 仍满足。
- **其他**：未发现测试错误；未 git commit；`runs/probe-features.mjs` 为开工前已有未跟踪文件，未触碰。
