# 任务卡 T-201 · 领域模型：金额 / 分类 / 记录

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`js/money.js`、`js/categories.js`、`js/domain.js`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`，也不要创建任何其他文件。
3. 可以**读**测试、**运行**测试（`node tests/t201.mjs`），但不能改测试。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t201.mjs` 退出码 0 才算完成。改完必须自己跑到 0。
5. 不引入 npm 依赖、不加构建步骤；纯 ES modules（`export` 语法），Node 可直接 `import`；文件 UTF-8 无 BOM；所有错误文案为中文。
6. 不要 `git commit`（由 lead 的 loop 脚本负责）。

## 契约（唯一事实来源：`tests/t201.mjs`，请先完整读一遍）

### js/money.js

- `parseAmount(str)` → 整数分或 `null`：只接受字符串；格式 `整数[.小数]`，最多 9 位整数、2 位小数；`'.5'`→50、`'12.'`→1200、`'007'`→700、`'0'`→0；`''`、`'abc'`、负数、3 位小数、千分位、前后空格、科学计数、`'.'`、多个点、非字符串 → `null`。
- `formatAmount(cents)` → `'12.50'`（始终两位小数）；非整数或负数 → 抛 `Error`。
- `formatMoney(cents, symbol = '¥')` → `'¥12.50'`。
- `sumCents(arr)` → 整数分之和（空数组 0）。

### js/categories.js

- `defaultCategories()` → **20 个内置分类的深拷贝**，字段 `{ id, name, icon, kind, color, builtin: true, hidden: false, order }`，`color` 形如 `#rrggbb`，`order` 为整数（从 1 递增）。id、类型、中文名、图标固定如下（名称必须完全一致，后续页面会显示）：

| id | 名称 | 图标 | 类型 |
|---|---|---|---|
| food | 餐饮 | 🍜 | expense |
| transport | 交通 | 🚌 | expense |
| shopping | 购物 | 🛍️ | expense |
| house | 居住 | 🏠 | expense |
| fun | 娱乐 | 🎮 | expense |
| medical | 医疗 | 💊 | expense |
| edu | 教育 | 📚 | expense |
| phone | 通讯 | 📱 | expense |
| gift | 人情 | 🎁 | expense |
| pet | 宠物 | 🐾 | expense |
| travel | 旅行 | ✈️ | expense |
| digital | 数码 | 💻 | expense |
| clothes | 服饰 | 👔 | expense |
| other | 其他 | 📦 | expense |
| salary | 工资 | 💰 | income |
| bonus | 奖金 | 🎉 | income |
| invest | 理财 | 📈 | income |
| redpacket | 红包 | 🧧 | income |
| parttime | 兼职 | 🛠️ | income |
| other-income | 其他 | ➕ | income |

  每个分类一个不同的颜色（后续统计环图按分类着色），支出用暖色系、收入用冷色系即可，自行搭配。
- `makeCategoryId(categories)` → `'c-N'`：N = 现有 `c-数字` id 的最大 N + 1（没有则为 1）；不要修改传入数组。
- `validateCategory(cat)` → `null`（合法）或中文错误文案：去空格后名称 1–8 个字；`icon` 非空字符串；`kind` ∈ `expense|income`；`color` 匹配 `/^#[0-9a-f]{6}$/i`。

### js/domain.js

- `export const ACCOUNTS = ['现金', '微信', '支付宝', '银行卡']`。
- `createRecord(input)` → 新对象 `{ id, kind, amountCents, categoryId, date, note, account, createdAt, updatedAt }`：`id` 为 ≥6 位字符且每次调用都不同（例如时间戳 + 随机数）；`createdAt`/`updatedAt` 为 ISO 字符串；`note`/`account` 缺省为 `''`。本函数**不做**校验（校验在 `validateRecord`）。
- `validateRecord(rec, categories)` → `null` 或中文错误文案：`kind` ∈ `expense|income`；`amountCents` 为正整数；`categoryId` 必须是 `categories` 里存在且 `kind` 相同的分类（被隐藏的分类仍然有效）；`date` 为真实日历日期 `YYYY-MM-DD`；`note` ≤ 200 字；`account` 为 `''` 或 ∈ `ACCOUNTS`。
- `isValidDate(str)` → 布尔：`YYYY-MM-DD` 且真实存在（闰年正确）。

## 自检

```
node tests/t201.mjs
```

退出码 0 才算完成；每个用例失败都会打印原因。

## 汇报（≤5 行中文）

- 改了哪些文件
- verify 命令与退出码
- 未完成/有疑问之处（没有写“无”）
