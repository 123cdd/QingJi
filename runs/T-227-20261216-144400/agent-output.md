# T-227 实现报告（implementer：impl-t227）

时间：2026-12-17 09:34　状态：**已完成，`node tests/run-all.mjs t227` 5/5 通过，未 commit**

## 改动文件（仅 allowed_paths 内的 5 个文件）

| 文件 | 改动 | 内容 |
|---|---|---|
| `js/stats.js` | +83 | 新增 `netWorthSeries(records, accounts, endDate, months = 12)`（各账户 `initialCents` 之和 + 截至各月月末的记录净额；收入 +、支出 −、转账不计；`endDate` 之后的记录忽略）和 `categoryBudgetProgress(records, budgets, ym)`（只统计当月支出，返回 `{ categoryId, limitCents, spentCents, pct }`，`pct = round(spent * 100 / limit)` 不封顶）。 |
| `js/store.js` | +56 / −1 | `settings.categoryBudgets: { 分类 id: 每月预算（分） }`；新增 `getCategoryBudgets()`（返回浅拷贝）和 `setCategoryBudget(categoryId, cents)`（`0` = 删除该键；没有变化时返回 `false`）；`normalizeSettings` 负责清洗；删除分类时顺带删掉它的预算；`clearAll` 通过重置 settings 清空预算。 |
| `js/views/stats.js` | +345 / −1 | 月视图新增两张卡：**分类预算卡**（分类占比卡之后）和**净资产卡**（每日支出卡之后、趋势卡之前）。 |
| `css/app.css` | +380 | 文件末尾新增一节 `/* ===== T-227 净资产卡 / 分类预算卡 ===== */`；设计令牌新增 `--warning`（浅色 `#f59e0b`，深色 `#fbbf24`）。 |
| `DESIGN.md` | +14 / −2 | 令牌表加 `--warning`；统计页清单补上分类预算卡（含对话框与数据约定）和净资产卡（含数据约定），原第 3–6 项顺延为 4、6、7、8。 |

`git status` 里的 `tests/t227.mjs` 是 lead 修测试留下的改动，不是我改的；`runs/probe-features.mjs` 是开工前就有的未跟踪文件，我没有动它。

## 做了什么

**分类预算卡**（`cat-budgets`）
- 卡头右侧是「设置预算」按钮 `cat-budget-open`（不带 `data-category`）；没有任何预算时显示空态「还没有分类预算 / 点右上角设置预算」加同一个按钮。
- 每个设了预算的支出分类一行 `cat-budget-row`，带 `data-category` / `data-spent` / `data-limit`（单位：分），顺序跟随分类表：分类图标、名称、「已用 / 预算」、进度条 `cat-budget-bar`（`role="progressbar"`，`aria-valuemin=0`，`aria-valuemax=100`，`aria-valuenow` 为已用百分比整数，填充宽度封顶 100%）、「已用 N% · 还剩 ¥x」、行尾修改按钮 `cat-budget-open[data-category]`。
- 已用 ≥ 80% 时进度条用 `--warning`；超支时进度条和文字用 `--danger`，文案改为「已超支 ¥x」。
- 已用金额按统计页当前查看的月份计算，切换月份后即时重算。

**预算对话框**（`cat-budget-dialog`，用 `openModal` 打开）
- 分类下拉 `cat-budget-category` 只列支出分类；从行内打开时选中该分类，从卡头打开时默认第一个支出分类。切换分类时，金额框跟着显示该分类现有的预算。
- 金额框 `cat-budget-amount`（`inputmode="decimal"`，占位文字「留空则取消预算」，打开后自动聚焦）。
- 金额格式不对时，`cat-budget-error` 显示「金额格式不正确，最多两位小数」，对话框保持打开。
- 保存后对话框关闭、卡片刷新，并提示「已设置「分类」的每月预算 ¥x」。金额留空保存即取消该分类的预算，对应行消失，并提示「已取消「分类」的预算」。

**净资产卡**（`net-worth`）
- 卡头右侧提示「近 12 个月」；摘要 `net-worth-latest` 显示「最新净资产 ¥x」和「较上月 +¥x / −¥x / 与上月持平」。
- 折线图 `net-worth-chart` 有 12 个 `<circle>` 数据点；纵轴范围按数据自适应，带三条刻度线和一条 0 值线；有描边入场动画，深色模式下可读。
- 每个月是一列可点区域，带 `<title>`「YYYY-MM ¥x」；点选后该列高亮，节点旁显示当月金额。

## 测试结果

| 命令 | 结果 |
|---|---|
| `node tests/run-all.mjs t227` | **PASS**（T-227.1 至 T-227.5 全部通过）；焦点问题修复后共运行 11 次（含两次全量）全部通过 |
| `node tests/run-all.mjs t203 t215 t216 t225 t226` | 5/5 PASS |
| `node tests/run-all.mjs`（全量，最后一轮在全部改动之后） | **26/27 PASS**；唯一失败的是 `t228.mjs`，它测的是安全锁、记账提醒、shortcuts，这些功能尚未实现，与本卡无关 |
| 尺寸与截图探针（浅色 / 深色各一遍） | 新增控件实测高度全部 ≥ 46px；`tapTargets(page, 'stats', 46)` 和 `noOverflow` 通过；进度条 `aria-valuenow` 与填充宽度符合约定 |

实测尺寸：卡头「设置预算」112×46，空态按钮 112×46，行尾修改按钮 46×46，对话框分类下拉 46 高，金额框 46 高，「取消」「保存」46 高。

## 截图（`runs/screenshots/`）

- 测试生成：`t227-net-worth.png`、`t227-cat-budgets.png`
- 空态：`t227-budget-empty-light.png`、`t227-budget-empty-dark.png`
- 三种进度状态（超支 / 接近 / 正常）：`t227-cat-budgets-states-light.png`、`t227-cat-budgets-states-dark.png`
- 净资产卡：`t227-net-worth-full-light.png`、`t227-net-worth-full-dark.png`，以及点选某月后的 `t227-net-worth-selected-light.png`、`t227-net-worth-selected-dark.png`
- 预算对话框：`t227-budget-dialog-light.png`、`t227-budget-dialog-dark.png`，以及错误态 `t227-budget-dialog-error-light.png`、`t227-budget-dialog-error-dark.png`

## 契约问题

1. **测试期望值算错（lead 已修）。** T-227.1 和 T-227.2 原来期望最新净资产为 193950，这漏掉了种子记录 a5（交通 700）。按卡片定义应为 500000 − 300000 − 6750 = 193250。lead 已把 `tests/t227.mjs` 改为 1932.50。
2. **卡片里的函数名与现有代码冲突（卡片文字需要改）。** 卡片写的是 `budgetProgress(records, budgets, ym)`，但 `js/stats.js` 里已经有同名函数 `budgetProgress(records, options)`，它是总预算功能用的，签名不同。测试没有引用这个函数名，所以我保留了原函数，新函数命名为 `categoryBudgetProgress(records, budgets, ym)`，返回结构与卡片一致。建议把卡片和 DESIGN 里的名字统一成 `categoryBudgetProgress`。
3. **T-227.4 偶发失败的定位结论（实现侧已修）。** 原因不在 `fill` 辅助函数：`openModal` 会在下一帧把焦点移到对话框面板上（`js/ui.js` 里 `requestAnimationFrame(() => (panel.querySelector('[autofocus]') || panel).focus())`）。`fill('')` 的做法是先聚焦并全选输入框，再按 Delete；如果焦点在这中间被面板抢走，Delete 就按不到输入框里，金额没有被清空，保存时又把旧预算存了回去。
   - 复现数据：去掉金额框的 `autofocus` 后循环 40 次，有 8 次出错，例如 `rows=2 budgets={"food":10000,"transport":5000}`，出错时 Delete 落在 `cat-budget-dialog` 上，提交的金额是 `"100.00"`。
   - 修复：金额框加上 `autofocus`（打开对话框后聚焦金额框，本来也是应有的交互）。加上之后循环 30 次，0 次出错。
   - 提醒：以后凡是用 `openModal` 打开、里面带输入框的对话框，输入框都要带 `autofocus`，否则 `fill('')` 可能清不掉。这条已写进 `DESIGN.md`。
4. **测试没有覆盖到的行为（已实现，靠探针验证）。** 包括：点选净资产图的某个月；金额格式错误时的提示；`aria-valuemin` 和 `aria-valuemax`；删除分类时顺带删除预算。如果需要，可以在测试里补断言。

## 备注

- 净资产图里折线、面积、节点和刻度都画在点击区域之上，我给它们设了 `pointer-events: none`，所以点击一定会落到对应月份的列上。
- 月份标签共 12 个，每位数字的月份（10 月至 12 月）在窄屏上会挤在一起，我把字号调到 10px，并收紧了字距，实测没有超出各自的位置。
