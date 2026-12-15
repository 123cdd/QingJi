# 任务卡 T-205 · 记一笔页：js/keypad.js（纯状态机）+ js/views/add.js

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`js/keypad.js`、`js/views/add.js`、`css/app.css`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json` 以及 `js/` 下不在 allowed_paths 里的文件；也不要创建其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t205.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t205.mjs` 退出码 0 才算完成（5 个用例是 Playwright 真浏览器 E2E，Pixel 5 仿真、中文、Asia/Shanghai）。改完必须自己跑到 0。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules；文件 UTF-8 无 BOM；界面文案中文。交互一律监听 `click`（不要只监听 touchstart）。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 已有基础（T-201～T-204 已完成，先读这些文件）

- `js/ui.js`：`h(tag, attrs, ...children)`（`data-testid`、`data-*`、`onclick` 等通过 attrs 传）、`toast`、`confirmDialog`、`openModal`、`clear`、`mountView`、`formatMoney`。
- `js/app.js` 路由调用 `mount(container, ctx)`，`ctx = { store, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings(), ui }`。**先读 js/app.js 与 js/ui.js 确认实际导出**，如有出入以代码为准并在汇报里说明。
- `js/store.js`：`store.addRecord({ kind, amountCents, categoryId, date, note, account })`（校验失败抛中文 Error）、`store.getCategories()`（含 `hidden` 字段）。
- `js/domain.js`：`ACCOUNTS = ['现金', '微信', '支付宝', '银行卡']`（已冻结，用 `[...ACCOUNTS]`）。
- `css/app.css`：主题变量与基础类（`.card .row .btn .btn-primary .segmented .pill .muted .field` 等），可追加本页样式（追加在文件末尾；不要改动文件开头 `.tab…`/`input…` 开头的前几条规则）。

## 契约（唯一事实来源：`tests/t205.mjs`，6 个用例，请先完整读一遍）

### js/keypad.js —— 纯状态机，不访问 DOM

`createAmountInput()` → 对象 `{ value: '0', press(key), clear(), cents() }`：

- `value` 为字符串，初始 `'0'`；`press(key)` 接受 `'0'`–`'9'`、`'.'`、`'back'`，其他键忽略。
- 规则：最多两位小数（第三个数字忽略、第二个小数点忽略）；整数部分最多 9 位；前导 0 被替换（`'0'` + `'5'` → `'5'`）；退格删最后一位，删空回到 `'0'`（`'5.'` 退格 → `'5'`）；`'.'` 在 `'0'` 后得 `'0.'`。
- `clear()` 回到 `'0'`；`cents()` → 整数分（`'12.55'` → 1255，`'5.'` → 500，`'0'` → 0），不要用浮点运算（按字符串拆整数/小数部分计算）。

### js/views/add.js —— `export function mount(container, ctx)`

页面从上到下（单列、移动优先，360px 宽下一屏内尽量放得下，不得横向溢出）：

1. 收支切换：两个按钮 `data-testid="kind-expense"`（支出）、`data-testid="kind-income"`（收入），用 `aria-pressed="true|false"` 表示当前选中，样式类可用 `.segmented`。切换类型时分类网格切换，并把选中分类重置为该类型的第一个分类。
2. 金额显示：`data-testid="amount"`，文本就是 `keypad.value`（初始 `'0'`，测试会比较 `textContent.trim()`），右侧可显示货币符号（放在 amount 元素**外面**，保证 amount 文本只有数字）。
3. 分类网格：每个分类一个按钮 `data-testid="category"`、`data-id="<分类id>"`、`aria-pressed`，显示图标 + 中文名；只显示当前类型且**未隐藏**的分类（按 `order` 排序，自定义分类也包含在内）；默认选中第一个（支出时为 `food` 餐饮，收入时为 `salary` 工资）。点击即选中（单选）。
4. 备注：`<input data-testid="note" placeholder="备注（可选）" maxlength="200">`。
5. 账户：四个 chip 按钮 `data-testid="account"`、`data-id="现金|微信|支付宝|银行卡"`、`aria-pressed`，默认都不选中；点选选中，再点取消选中（账户为空字符串时也能保存）。
6. 日期：`<input type="date" data-testid="date">`，默认今天（用本地时区的 `Date` 生成 `YYYY-MM-DD`，测试环境时区为 Asia/Shanghai）。
7. 自定义金额键盘：容器 `data-testid="keypad"`，12 个按键 `<button data-key="0" … data-key="9">`、`data-key="."`、`data-key="back"`（图标 ⌫ 或文字“删除”），每个按键 ≥ 44×44（4 列布局：`7 8 9 ⌫` / `4 5 6 .` … 任选，但 12 个键都要有且各只出现一次）。按 `data-key` 调用 `keypad.press`，然后更新金额显示。按键用 `click`。
8. 保存按钮：`data-testid="save"`，文字“保存”（建议底部通栏大按钮，≥ 48px 高）。

保存逻辑：

- `keypad.cents() > 0`：`ctx.store.addRecord({ kind, amountCents, categoryId, date, note: 备注.trim(), account })`；成功后 `ctx.toast('已记一笔')`（文案必须包含“已记”），键盘 `clear()` 并更新金额显示；备注清空、账户取消选中；分类与类型保持不变，留在本页方便连记。
- 金额为 0：`ctx.toast('请输入金额')`（文案必须包含“金额”），不写入。
- `addRecord` 抛错（如日期为空/非法）：`ctx.toast(err.message)`，不写入。
- 保存后不要调用 `ctx.refresh()` 重新挂载本页（避免打断输入）；数据已持久化，其他页面进入时会自行读取。

### 安卓适配（用例 6 会检查）

- 360×800 视口无横向溢出（`document.scrollingElement.scrollWidth <= clientWidth`）；分类网格用 `display: grid; grid-template-columns: repeat(4, 1fr)` 之类自适应布局，文字过长时省略。
- 所有可点控件（按钮、input、chip、`[data-key]`）实际尺寸 ≥ 44×44。
- 无控制台错误、无未处理的 Promise 拒绝。

## 自检

```
node tests/t205.mjs
```

退出码 0 才算完成。失败时会打印页面控制台错误与失败断言；可先跑 `node tests/run-all.mjs t204` 确认外壳仍通过。

## 汇报（≤6 行中文）

- 改了哪些文件
- verify 命令与退出码
- 与卡片/测试不一致之处、自主决定的细节
- 未完成/有疑问之处（没有写“无”）
