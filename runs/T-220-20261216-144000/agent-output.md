# T-220 转账 · 实现报告（implementer：impl-t220）

时间：2026-12-16 16:06（Asia/Shanghai）　工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`

## 1. 改动文件清单（仅 allowed_paths 内的 7 个文件，未 commit）

`git status --short`：只有下面 7 个文件被修改（` M`），另有一个未跟踪文件 `runs/probe-features.mjs` 是 14:22 由 lead 侧产生的，不是本次改动，未触碰。

| 文件 | 增/删行 | 改了什么 |
|---|---|---|
| `js/domain.js` | +34/−4 | `KINDS` 增加 `transfer`；`validateRecord`：转账必须带 `toAccount`（须是真实账户）且 `categoryId` 为空、转出与转入不能相同（中文报错「转出账户与转入账户不能相同」）；`createRecord` 透传 `toAccount`（默认 `''`） |
| `js/store.js` | +12/−1 | `addRecord`/`updateRecord` 走新的校验；`listRecords(filter)` 的 `kind` 过滤支持 `transfer`；导出 / 导入往返保留 `toAccount` |
| `js/stats.js` | +25/−2 | `accountBalances`：转账记入转出账户的支出、转入账户的收入（余额 = 初始 + 收入 − 支出）；`summarize`、`breakdownByCategory`、`dailySeries`、`monthReport` 只统计 `expense` / `income`，转账不计入收支 |
| `js/views/add.js` | +196/−22 | 记一笔页类型切换改为三段「支出 / 收入 / 转账」（`data-testid="kind-transfer"`）；转账模式显示「从 → 到」两个账户选择（`transfer-from` / `transfer-to`，≥44px），隐藏分类区，头卡显示「转账金额」、摘要「转出 → 转入 · 日期」、水印换成 `repeat` 图标、渐变换成转账蓝紫；保存写入 `kind: 'transfer'` 记录；默认 现金 → 微信；再记一笔 / 键盘复位同步 |
| `js/views/list.js` | +150/−33 | 转账行：标题为备注否则「转账」，副标题「转出账户 → 转入账户」，金额不带正负号、用转账色，`data-kind="transfer"`，图标 `repeat`；筛选「类型」增加「转账」；当日「支 / 收」合计不含转账；编辑框增加「转账」类型按钮（`edit-kind-transfer`）、转出 / 转入账户下拉（转出沿用原有的 `edit-account`，转入为 `edit-to`）、行内错误元素 `edit-error`（替代 toast，保存失败时显示中文错误并保持编辑框打开） |
| `css/app.css` | +140/−2 | 新令牌 `--transfer`（浅色 `#4f5be8`、深色 `#7c88ff`，auto 深色媒体查询里同步定义）与 `--grad-transfer`；头卡转账态样式、三段分段控件、转账「从 → 到」行、转账行配色、编辑框 `[hidden]` 兼容、`.edit-error`、`.edit-kind button` |
| `DESIGN.md` | +17/−8 | 令牌表补 `--transfer` / `--grad-transfer`；记一笔页、明细页、编辑框各节补转账相关说明 |

## 2. 测试结果

命令：`node tests/run-all.mjs t220 t201 t202 t203 t205 t211 t212`

| 文件 | 结果 |
|---|---|
| t201 / t202 / t203 / t205 / t211 / t212 | 全部 PASS（6/6、12/12、6/6、6/6、6/6、5/5），无回归 |
| t220 | 2/5：T-220.1 ok、T-220.5 ok；T-220.2 / 3 / 4 FAIL |

t220 的三个 FAIL 都来自测试本身（见第 4 节），不是实现问题。为确认这一点，我用一个临时脚本（`%TEMP%\t220-recheck.mjs`，不属于项目）按 `tests/t220.mjs` 的步骤原样执行了测试 2–4，只把两处与卡片语义矛盾的数字改正（金额 30000 分、微信余额 530000 分 / 「5300.00」），结果：

- 测试 2：记录 `kind=transfer`、`amountCents=30000`、`account=现金`、`toAccount=微信`、`categoryId=''`；明细页 1 行、文字含「转账」、金额 `300.00` 无正负号 —— 全部符合卡片。
- 测试 3：统计页支出「¥3.00」、收入「¥5000.00」；余额 现金 `-30300`、微信 `530000`；账户弹层显示「¥-303.00」「¥5300.00」 —— 全部符合卡片。
- 测试 4：`edit-kind-transfer` 的 `aria-pressed=true`；金额改 50 后存为 `5000`；从 = 到 时 `edit-error` 显示「转出账户与转入账户不能相同」；取消后编辑框关闭 —— 全部通过。
- 无 JS 错误。

## 3. 截图（`runs/screenshots/`，Pixel 5 视口，已逐张目视检查）

- `t220-transfer-add.png`：记一笔页转账模式（浅色）：三段切换选中「转账」，头卡「转账金额 ¥300」、摘要「现金 → 微信 · 今天」、repeat 水印，「从 现金 → 到 微信」两个下拉，分类区隐藏。
- `t220-transfer-list.png`：明细页转账行「转账 / 现金 → 微信 / 300.00」（无正负号），当日合计「支 ¥15.50 · 收 ¥5000.00」不含转账。
- `t220-transfer-edit.png`：编辑框的转账类型按钮、转出 / 转入账户下拉。
- `t220-transfer-add-dark.png`、`t220-transfer-list-dark.png`：以上两页的深色模式。

## 4. 契约问题（卡片 / 测试与卡片文字冲突，以卡片语义实现，请 lead 修测试）

1. **`tests/t220.mjs:37`** `eq(t.amountCents, 300, 'amount')` 与同一测试的标题「保存转账 300.00」矛盾：按键 3-0-0 是 300.00 元 = 30000 分。应为 `30000`。
2. **`tests/t220.mjs:61-62, 68`** 微信余额应为 5000.00 + 300.00 = 5300.00 元：`eq(pick('微信'), 500300, 'wechat')` 应为 `530000`，第 68 行 `'5003.00'` 应为 `'5300.00'`。现金 `-30300` / `'-303.00'` 是对的。
3. **`tests/t220.mjs:43-44`** `eq(await row.count(), 1, 'transfer row')` 在 `waitHash` 之后立即取 `count()`，没有等列表渲染。实测 5 次里 5 次 `count()` 为 0，转账行在 30–79 ms 后才出现（明细页由 `hashchange` 异步渲染）。其它测试（t223、t225、t226、t228）在计数前都有 `await page.locator('[data-testid="record-row"]').first().waitFor()`，这里漏了；修掉第 1 条后测试 2 会在这里再红一次。
4. **T-220.4 的 FAIL 是级联**：测试 3 在第 62 行断言处中断，账户弹层没关闭，测试 4 第一行 `tap(page, 'accounts-close')` 等不到元素而超时。测试 3 修好后测试 4 即可执行（手工复核已通过）。
5. 卡片写「编辑框里已有 toast / 错误提示元素 `edit-error`」，实际原实现没有 `edit-error` 元素（编辑失败原来走 toast）。本次按卡片新增了 `edit-error` 行内错误元素，未改动任何测试依赖的 toast 文案。

## 5. 实现过程中顺手修掉的三个显示问题（截图发现）

- 切到转账时「到」下拉为空、头卡摘要显示「现金 → · 今天」：`initTransferSelection()` 里 `valid(state.to) !== from` 在 `state.to` 为空时恒成立，已改为先判断非空。
- 切到转账后头卡水印仍是上一个分类的图标：`setKind()` 在转账态补调 `renderMark()`。
- 明细页当日「收」合计把转账算了进去（显示「收 ¥5300.00」）：`dayGroup()` 改为只累加 `expense` / `income`。

## 6. 说明

- 没有修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`js/app.js` 及 allowed_paths 之外的任何文件；没有 git commit。
- 临时脚本放在 `%TEMP%`（`t220-shots.mjs`、`t220-recheck.mjs`、`t220-probe.mjs`），不在项目目录内。
