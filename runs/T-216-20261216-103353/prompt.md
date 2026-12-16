# 任务卡 T-216：设置页 2.0 —— 账户管理（初始余额/余额）、分类管理（图标选择器）、关于卡片（好看、炫酷）

你是本项目的 implementer。先读：`AGENTS.md`（规则）、`DESIGN.md`（§4、§4.1 动效、§5 设置）、`tests/t216.mjs`（本卡契约）与 `tests/t208.mjs`（旧契约，必须继续通过）、`js/views/settings.js`、`js/views/list.js` + `js/views/stats.js` + `css/app.css`（T-213～T-215 的 2.0 风格与动效类名，请沿用同一套令牌；弹层参考 list.js 的筛选弹层与 T-208 的对话框）、`js/icons.js`、`js/store.js`（accounts、setAccountInitial、getAccounts、categories CRUD）、`js/stats.js`（accountBalances）。

用户要求：“UI 好看一点、炫酷一点”“别光搭骨架，写得丰满一点”。

## 允许修改的文件（仅这些）

- `js/views/settings.js`
- `css/app.css`
- `index.html`

**禁止**修改其他任何文件（`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`、`js/store.js`、`js/stats.js`、`js/domain.js`、`js/icons.js`、其他 views）。可以读、可以跑测试。

## 必须实现（以 tests/t216.mjs 为准，旧选择器/文案一个都不能丢）

1. **个人资料头卡**：应用图标（SVG/渐变）、「轻记」、记账天数/记录数等 2～3 个统计数字（至少含 `记录 N 笔`，`N` 为今日后的记录数，测试期望 `2 笔` 与今日合计 `15.50`），渐变头卡风格与明细页/统计页一致（类名用自己的前缀，如 `.settings-hero`）。
2. **分组卡片** `[data-testid="group"][data-name="ledger|prefs|data|about"]`：每张卡至少 9 行 `[data-testid="row"]`（共 ≥4 组），每行左侧 SVG 图标 + 标题 + 右侧值/副标题或 chevron；保留 t208 的所有 `data-testid` 与文案。
3. **预算摘要**：`budget-summary` 行显示本月预算 `200.00`（已有）。
4. **账户管理**：点 `accounts-open` → 底部弹层 `[data-testid="accounts-sheet"]`，列出 4 个账户 `[data-testid="account-row"][data-id]`（图标 + 名称 + 余额 `account-row-balance`，现金余额 = 初始余额 + 收入 − 支出 = `-3.00`）；点某行 → 编辑初始余额对话框 `account-initial`（输入 `abc` → 中文错误 toast 含「余额」；输入 `500` → 保存后余额 `497.00`，`store.getAccounts()` 中现金 `initialCents` 为 `50000`）；`accounts-close` 关闭并从 DOM 移除弹层；弹层从底部滑入 + 遮罩模糊，与明细页筛选弹层同款。
5. **分类管理**：点 `cat-add` → 新建分类表单：`icon-picker` 内 ≥20 个 `icon-option`（全部 SVG，按 `data-name` 选中态有描边+对勾），`cat-name`、`cat-kind`（支出/收入 segmented），`cat-add-save` 保存 → `cat-item[data-id^="c-"]` 带 SVG 图标；记一笔页分类网格中该分类也带 SVG（无 emoji）。
6. **关于卡片** `about`：版本 `about-version`、存储占用 `about-storage`、数据条形图/小徽章等装饰；「轻记」品牌色渐变。
7. **动效**：卡片逐张上浮、行按压反馈、弹层滑入、数字 pop；`prefers-reduced-motion` 降级；深色模式同样好看。测试生成 `runs/screenshots/t216-settings*.png`，完成后用 `read_image` 看浅色/深色截图，不好看就继续调。

## 完成标准

`node tests/run-all.mjs t216` 全绿，且 `node tests/run-all.mjs t208 t204 t210 t211 t213` 不回归；t217 为未开工卡片，失败是预期的。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；不改路由；不改任何现有 `data-testid` 与文案（新增可以）；不渲染 emoji；所有可点控件 ≥44；`input` 字号 ≥16px。

## 交付

写 `runs/T-216-20261216-103353/agent-output.md`：布局与动效说明、改了哪些文件、测试结果摘要、看了截图后的自我评价与不足。最后回复一段简短总结。
