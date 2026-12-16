# 任务卡 T-217：收尾审计 2.0 —— 多视口/深色/返回键/零 emoji/导入导出回归 + README 与 DESIGN.md

你是本项目的 implementer，这是 2.0 改版的最后一张卡。先读：`AGENTS.md`、`tests/t217.mjs`（本卡契约）、`tests/t208.mjs`/`t210.mjs`（历史契约，必须继续通过）、`js/app.js`（路由、历史栈、返回键处理）、`js/views/*.js`、`css/app.css`、`README.md`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `README.md`
- `DESIGN.md`
- `css/app.css`
- `js/`（所有模块）
- `index.html`

**禁止**修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`。可以读、可以跑测试。

## 必须做到（以 tests/t217.mjs 为准）

1. **五种视口 × 四页**（360×640、393×851、412×915、360×780、414×896）：无横向溢出，所有可点控件 ≥44×44。用 `node tests/run-all.mjs t217` 看哪些页面/视口红灯，逐个修（常见：头卡大数字溢出、筛选弹层按钮被顶出、320/360 宽度下文案折行、底栏图标 + 文案高度）。
2. **深色模式四页**同样达标并截图留证（测试自动生成 `runs/screenshots/t217-dark-*.png` 与 `t217-light-*.png`，用 `read_image` 逐张看，不好看就调）。
3. **Android 返回键**（`page.goBack()`）：
   - 明细页编辑弹层打开 → 返回键关闭弹层（不离开明细页）；
   - 设置页分类新增表单打开 → 返回键关闭表单（不离开设置页）；
   - 设置页 → 返回键回到明细页（`#/list`）。
   - 这要求弹层/表单打开时压入一条 history 记录、关闭时（返回键或关闭按钮）正确弹出，不能留下脏历史。实现时注意 `hashchange` 与 `popstate` 的配合，关闭按钮用 `history.back()` 还是直接渲染要保持一致，避免“点关闭后再按返回键连退两页”。
4. **零 emoji**：四页正文与所有 SVG 内不得有 emoji 字符（`\p{Extended_Pictographic}`），图标一律用 `js/icons.js` 的 SVG。
5. **导入导出**：导出 JSON/CSV 触发下载；`import-file`、`import-mode-merge`、`import-mode-replace`、`clear-all` 各存在 1 个；全程无 console.error / pageerror。
6. **文档**：`README.md` 写明 2.0 功能（四页改版要点、动效、账户初始余额、分类自定义图标、统计页月/年模式与本月报告、筛选）、图标体系（`js/icons.js`、60 个图标、如何新增）、运行/测试方式；`DESIGN.md` 已存在，补齐令牌（`--primary` 等）、图标、组件（`card`、`sheet` 等）章节，使其与代码一致。

## 完成标准

`node tests/run-all.mjs t217` 6/6 全绿，且 `node tests/run-all.mjs t204 t208 t210 t211 t213 t214 t215 t216` 全部不回归。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；不改路由与存储格式；不改任何现有 `data-testid` 与文案（新增可以）；不渲染 emoji；所有可点控件 ≥44；`input` 字号 ≥16px。

## 交付

写 `runs/T-217-20261216-112209/agent-output.md`：修了什么、文档改了哪些章节、测试结果摘要、看了截图后的自我评价与剩余不足。最后回复一段简短总结。
