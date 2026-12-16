# T-221 模板记账 — implementer 报告

**结论：已完成。** `node tests/run-all.mjs t221 t205 t210 t213 t214` 全部 PASS（t221 5/5），未 commit，未改动 allowed_paths 之外的任何文件。
第 2 轮（verify 红灯 T-210.3）已修复，`node tests/run-all.mjs t210 t221` 连跑 3 次全绿，详见文末「verify 红灯修复」。

## 改动文件清单（仅 allowed_paths 内 4 个）

| 文件 | 改动量 | 内容 |
|---|---|---|
| `js/store.js` | +139 / −5 | 模板数据层：持久化、校验、CRUD、导入导出、清空、订阅 |
| `js/views/add.js` | +266 / −4 | 「存为模板」按钮与弹窗、模板区（套用 / 管理 / 删除） |
| `css/app.css` | +158 | 模板区、弹窗、「存为模板」按钮样式 |
| `DESIGN.md` | +4 / −3 | 「记一笔」小节补充模板与「存为模板」 |

## 实现说明

### js/store.js（数据层）
- 持久化结构新增 `templates` 数组（`qingji.v1.templates`）；旧数据没有该字段时读成空表。加载时容错：字段不是数组、条目不是对象或没有 id 的跳过，id 重复时先出现的优先。
- 模板字段：`{ id, name, kind, amountCents, categoryId, account, note, createdAt, updatedAt }`，id 形如 `t-1`（现有最大序号 + 1，删除后不复用）。
- 新增 API：
  - `listTemplates()`：按创建时间升序，返回浅拷贝。
  - `addTemplate(input)`：name 去首尾空格后 1~12 个字；kind 只能是 `expense` / `income`；amountCents 可不填或为不小于 0 的整数（分）。不合法时抛中文 Error：`请输入模板名称`、`模板名称最多 12 个字`、`模板类型不合法，只能是支出或收入`、`模板金额必须是不小于 0 的整数（单位：分）`。返回新模板的拷贝。
  - `deleteTemplate(id)`：返回 boolean，id 不存在时返回 false。
- `exportJSON()` 的输出含 `templates`。`importJSON`：`replace` 模式以文件为准，旧备份没有 `templates` 字段时模板清空；`merge` 模式按 id 覆盖、没有的追加，没有字段时不动现有模板；文件里的模板不合法时抛中文错误且不改动任何数据。
- `clearAll()` 同时清空模板。`subscribe` 通知的 `type` 增加 `'templates'`（action 为 `add` / `delete`）。

### js/views/add.js（记一笔页）
- 吸底操作区 `.dock-actions` 自上而下为「存为模板」（`template-save`，`type=button`，高 46px，与 `.btn` / `.icon-btn` 一致）、「再记一笔」、「保存」。键盘一侧更高，所以键盘区总高度和 `--keydock-h` 都不变。转账类型下「存为模板」置灰（`disabled`）。
- 「存为模板」弹窗（`openModal` 表单，`template-dialog`）：标题下预览将保存的内容（如「将保存 支出 · 交通 · 微信 · ¥25.00」）；名称输入框 `template-name`（maxlength 12，预填备注，备注为空时预填分类名，聚焦后自动全选）；「取消」`template-cancel` / 「保存」`template-save-confirm`，键盘回车也可提交。名称不合法时在输入框下方显示行内红字 `template-error` 并设置 `aria-invalid`。成功后 toast「已存为模板」，模板区立即出现；表单内容保持不动，可以接着按「保存」。
- 模板区（`templates`）：有模板时才渲染，排在「常用」之前。标题「模板」，右侧管理按钮 `template-manage`（46×46，`aria-pressed` 表示是否在管理模式，`aria-label` 在「管理模板」与「完成」之间切换）。内容是一行横向滑动的 chips `template-chip`（带 `data-id`、`data-name`）：分类图标圆 + 名称 + 金额（金额为 0 的模板不显示金额）。模板的分类已被删除时用中性的小票图标，读屏文案里标为「已删除分类」。
- 套用：切换类型 → 金额大于 0 才覆盖（否则保留当前金额）→ 分类仍存在才选中，否则不选中任何分类 → 账户仍存在才选中 → 填入备注；日期不变；不会保存记录。toast「已套用模板」。
- 管理：进入后按钮变成「完成」，标题旁出现提示「点模板可删除」，每个 chip 右上角出现红色删除角标。此时点 chip 弹出确认框（`confirm-dialog`，标题「删除模板」，红色「删除」按钮 `confirm-ok`）。删除在点「删除」时同步完成，toast「已删除模板」。删空后整块消失并自动退出管理模式；也可以点「完成」退出。

### css/app.css
新增「模板（T-221）」样式段：`.template-head`、`.template-manage`、`.template-row`、`.template-chip`、`.template-icon`、`.template-icon-generic`、`.template-amount`、`.template-delete-mark`、`.template-preview`、`.template-error`，以及 `.add-save-template`。全部使用既有的令牌变量，深色模式自动适配。

### DESIGN.md
「记一笔 `#/add`」小节新增第 5 条「模板」，原第 5~7 条顺延为第 6~8 条，`.keydock` 一条补充了「存为模板」。

## 测试结果

| 命令 | 结果 |
|---|---|
| `node tests/run-all.mjs t221` | **PASS** 5/5（T-221.1 ~ T-221.5） |
| `node tests/run-all.mjs t205 t210 t213 t214` | **PASS** 4/4 文件（6/6、7/7、8/8、6/6） |
| `node tests/run-all.mjs`（全量） | t201 ~ t221 共 20 个文件 PASS；t222 ~ t228 FAIL，与本卡无关，见下 |

全量运行里 t222 ~ t228 的失败不是本卡引起的：
- `tests/t222.mjs` 自身有语法错误：`SyntaxError: missing ) after argument list`，文件一加载就失败，需要 lead 修测试。
- t223 ~ t228 是尚未实现的后续卡（`listTrash`、`listBooks`、标签、日历、`netWorthSeries`、安全锁等 API 都还不存在），属于预期红灯。

额外自测（临时脚本放在系统临时目录，运行后已删除）：在 320×568、360×640 和 393×851 深色三种视口下，模板区、管理模式、删除确认框的 `noOverflow` 与 `tapTargets`（≥ 44px）都通过，没有 JS 错误。转账类型下模板区数量为 0、「存为模板」为 `disabled`；切回支出后模板区恢复。

## 截图路径

均在 `runs/screenshots/` 下（不入库）：

- `t221-templates.png` — 契约截图：模板区与「存为模板」按钮
- `t221-templates-many.png` — 多个模板横向滑动（含金额为 0、分类已删除的模板）
- `t221-template-dialog.png` — 「存为模板」弹窗（预填并全选「滴滴」）
- `t221-template-error.png` — 名称为空时的行内错误「请输入模板名称」
- `t221-manage.png` — 管理模式（「完成」、提示文字、删除角标）
- `t221-delete-dialog.png` — 删除确认框
- `t221-transfer.png` — 转账类型：没有模板区，「存为模板」置灰
- `t221-templates-dark.png`、`t221-delete-dialog-dark.png` — 深色模式
- `t221-templates-320.png`、`t221-delete-dialog-320.png`、`t221-templates-360.png`、`t221-delete-dialog-360.png` — 小屏

## 契约问题

1. **卡片写「管理模式点 chip → confirmDialog」，但不能直接用 `ui.confirmDialog`。** T-221.3 点 `confirm-ok` 之后不等待，立刻读取 `store.listTemplates()` 并要求为空；而 `confirmDialog` 要等对话框退场（`close` → `history.back()` → `popstate`）之后才 resolve，直接使用会读到还没删除的旧值而红灯。按「以测试为准」，实现为与 `confirmDialog` 外观相同、testid 相同（`confirm-dialog` / `confirm-ok` / `confirm-cancel`）的确认框，把删除放在「删除」按钮的 click 处理器里同步完成。如果希望统一走 `confirmDialog`，需要 lead 调整 `js/ui.js` 让「删除」按钮的 click 同步生效；`js/ui.js` 不在本卡的 allowed_paths 里。
2. 卡片里的这些要求测试没有断言，不冲突，只是未被覆盖：名称为空时显示行内中文错误、`aria-pressed` 切换、点「完成」退出管理、「存为模板」不小于 44px。这些均已实现，并在上面的额外自测和截图里验证过。
3. `tests/t221.mjs` 的 `storeEval` 新建了一个 store 实例，它与页面实例共用同一份 localStorage，写入是同步的，所以能读到页面的变更。这里没有问题，仅作说明。

## verify 红灯修复（第 2 轮）

- **现象**：verify 的 T-210.3 报 `#/add tap targets smaller than 44px: button[template-save]"存为模板" 82x44`，而我这边的 t210 都是绿的，属于偶发。
- **原因**：按钮原来正好是 44px。T-210.3 在点「记一笔」后立刻测量，这时视图进入动画 `view-in`（`translateY(12px)`）还在播放；动画期间 `getBoundingClientRect().height` 会有约 ±0.00003px 的浮点误差，正好 44px 的控件会被读成 43.99997 而 `< 44` 判负。项目里其他可点控件都是 46px 以上（`.btn`、`.icon-btn` 最小 46，按键 48 / 50），所以只有这个新按钮中招。实测（每帧采样 700ms）：按键 47.99997 ~ 48.00003，修复前的按钮同理会低于 44。
- **修复**：`css/app.css` 里 `.add-save-template` 改为 `height: 46px; min-height: 46px; flex-shrink: 0`，并更新注释；`DESIGN.md` 同步改为「高 46」。修复后实测为 45.99997 ~ 46.00003。键盘区总高度不变（默认视口下「保存」50px，高视口下 54px，都不小于 44）。
- **验证**：`node tests/run-all.mjs t210 t221` 连跑 3 次，t210 7/7、t221 5/5 全绿；另外模拟「切到记一笔后立刻 tapTargets」连做 12 次，0 次失败。

## 其他

- 未执行 `git commit`。
- `git status` 里另有一个未跟踪文件 `runs/probe-features.mjs`（14:22 创建，早于本卡），不是本卡的产物，没有触碰。
