# 任务卡 T-213：记一笔页 2.0 —— 渐变头卡、常用分类、最近记录、一键再记、账户余额（好看、炫酷）

你是本项目的 implementer。先读：`AGENTS.md`（规则）、`DESIGN.md`（设计规范，重点 §4、§4.1 动效、§5 记一笔）、`tests/t213.mjs`（本卡契约）与 `tests/t205.mjs`（旧契约，必须继续通过）、`js/icons.js`（图标 API：`icon(name,{size,className})`、`categoryIconName(cat)`）、`js/stats.js`（`accountBalances`、`frequentCategories`）、`js/store.js`（`getAccounts`）。

用户原话：“图标和 UI 太丑”“UI 搞得好看一点，炫酷一点”“别光搭个骨架，写得丰满一点”。本卡是视觉改造的核心页面，请把它做成一个让人愿意打开的记账页。

## 允许修改的文件（仅这些）

- `js/views/add.js`
- `css/app.css`
- `js/app.js`
- `index.html`

**禁止**修改其他任何文件（`tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`DESIGN.md`、`js/store.js`、`js/stats.js`、`js/domain.js`、`js/icons.js`、其他 views）。可以读、可以跑测试。

## 必须实现（以 tests/t213.mjs 为准，旧选择器/文案一个都不能丢）

1. **头卡 hero** `[data-testid="hero"]`：放在页面顶部，支出模式用 `--grad-expense`、收入模式用 `--grad-income`（测试要求两者 computed backgroundImage 不同），叠加径向高光 `radial-gradient(...)`（测试要求同时含 radial-gradient 与 linear-gradient），白色文字，`--shadow-hero` 光晕。卡内包含：金额显示 `[data-testid="amount"]`（字号 ≥32px，建议 40px/700、等宽数字 `font-variant-numeric: tabular-nums`，整数部分千分位）、“¥”符号、当前分类名/账户/日期的小字摘要、以及支出/收入切换（`kind-expense` / `kind-income`，带滑块动画的 segmented）。
2. **常用分类** `[data-testid="frequent"]`：`stats.frequentCategories(records, categories, { limit: 8 })`，渲染为 `[data-testid="freq-item"][data-id]` chips（图标 + 名称，≤8 个，至少 2 个才显示；无记录时整个区块不渲染）。点击 = 选中该分类（与网格选中态同步）。
3. **最近记录** `[data-testid="recent"]`：最近 3 笔 `[data-testid="recent-item"]`（新→旧），每项显示分类图标、备注（无备注则分类名）、账户、金额。点击 = 回填金额/分类/账户/备注到当前表单，保存后生成**今天**的记录（日期重置为今天）。
4. **分类网格**：保持 5 列、`[data-testid="category"][data-id]`、SVG 图标（T-211 已做）；选中态明显。
5. **备注 / 账户 / 日期**：`note`、`account[data-id]`、`date` 保持；账户 chips 内显示 `[data-testid="account-balance"]`（来自 `stats.accountBalances(records, store.getAccounts())`，如 `-17.00`；负数用 `--expense` 色，正数 `--income` 色）。
6. **键盘与保存**：keypad `[data-key]` 保持；两个保存键：`[data-testid="save"]` 文案“保存”，`[data-testid="save-again"]` 文案以“再记”开头（如“再记一笔”）。“再记”保存后保留分类/账户/备注，金额清零。
7. **首屏可用**：在 393×851 视口，键盘的“保存/再记”一行必须不滚动即可点到（键盘区做成 sticky 底部，或压缩网格/最近区块高度）；`noOverflow`、`tapTargets` 必须通过。
8. **动效（DESIGN.md §4.1，测试 8 会检查）**：保存成功后金额 `.pop` 弹跳一次（测试在保存后 500ms 内轮询 `[data-testid="hero"] [data-testid="amount"]` 的 class 含 `pop` 或 animationName ≠ none）；chips 选中弹性；页面进入动画（T-211 已有）；`:active` 缩放（T-211 已有）；`@keyframes` 总数 ≥3；`prefers-reduced-motion` 降级。
9. 深色模式下同样好看：截图 `runs/screenshots/t213-add-dark.png` 由测试生成，完成后请自己用 `read_image` 看一眼浅色/深色截图（测试会生成 `t213-add*.png`），不好看就继续调。

## 完成标准

`node tests/run-all.mjs t213` 全绿，并且 `node tests/run-all.mjs t205 t204 t211`（与本页相关的旧契约）不回归。全量 `node tests/run-all.mjs` 中 t214～t217 为未开工卡片，失败是预期的。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；不引入依赖；不改路由；不改任何现有 `data-testid` 与文案（新增的可以）；不要把 emoji 渲染出来。

## 交付

写 `runs/T-213-20261216-084522/agent-output.md`：布局与动效说明、改了哪些文件、测试结果摘要、看了截图后的自我评价与不足。最后回复一段简短总结。
