# T-232 顶部安全区 · implementer 报告

时间：2026-12-17 14:56（Asia/Shanghai）
结论：**实现已完成（仅改 `css/app.css`），T-232 的 2 条失败是本卡测试 `tests/t232.mjs` 自身的 bug（读 `boundingBox().top`，应为 `.y`），实现无问题。需 lead 修测试后重跑 verify。**

## 1. 改动文件与行号

仅修改 `css/app.css`（`git diff --stat`：`1 file changed, 6 insertions(+), 4 deletions(-)`；未 commit）：

| 位置（最终行号） | 改动 |
|---|---|
| `css/app.css:56-57` | 在 `:root, [data-theme="light"]` 令牌区新增中文注释 + `--safe-top: env(safe-area-inset-top, 0px);` |
| `css/app.css:584` | `.header`：`padding-top: calc(8px + env(safe-area-inset-top));` → `padding-top: calc(8px + var(--safe-top));`（其余 `padding: 8px 16px` 不变） |
| `css/app.css:995` | `.add-form`：`padding: 8px 16px 0;` → `padding: calc(8px + var(--safe-top)) 16px 0;` |
| `css/app.css:5357` | `.settings-hero`：`margin: 12px 16px 0;` → `margin: calc(12px + var(--safe-top)) 16px 0;` |
| `css/app.css:8023` | `.home-header`：`padding: 10px 16px 0;` → `padding: calc(10px + var(--safe-top)) 16px 0;` |

- 文件 UTF-8 无 BOM；`git diff --check` 退出码 0（无输出，无空白错误）。
- `git status --short`：仅 ` M css/app.css`（`?? runs/probe-features.mjs` 为开工前已存在的未跟踪文件，非本次产生）。
- 未修改 `tests/`、`js/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs` 等任何其他文件；未 commit。
- 深色模式：`--safe-top` 定义在 `:root`，`[data-theme="dark"]` 与 `prefers-color-scheme` 媒体块未覆盖它，自动继承，无影响。
- 横向溢出、底部/左右 padding 均未改动；T-232.4 与 t210 全部视口/深色检查通过。

## 2. 测试结果

命令：`node tests/run-all.mjs t232 t204 t210`（按任务卡只跑这三张；T-233 相关测试未跑）

| 文件 | 结果 | 明细 |
|---|---|---|
| `t204.mjs` | **PASS** | checks 6/6（ok 1–6） |
| `t210.mjs` | **PASS** | checks 7/7（ok 1–7，含五种视口/深色/44px 触控/无溢出） |
| `t232.mjs` | **FAIL** | checks 2/4：T-232.1 ok、T-232.4 ok；T-232.2 FAIL `greeting top=undefined should be >= 44`；T-232.3 FAIL `add hero top=undefined` |

全量命令退出码 1（2/3 files passed），完全由 T-232.2/3 的两条断言导致，**不是 CSS 未生效**。

## 3. 契约问题（重要，需 lead 修 `tests/t232.mjs`）

**根因：Playwright 的 `locator.boundingBox()` 返回 `{ x, y, width, height }`，没有 `top` 字段；测试读的是 `.top`，恒为 `undefined`，任何实现都不可能通过。**

实测证据（不修改任何仓库文件，用 `node --input-type=module -` 探针）：

```
home: keys= [ 'x', 'y', 'width', 'height' ] greeting.y= 66 greeting.top= undefined home-add.y= 69.5
add: hero.y= 64 hero.top= undefined rectTop= 64
list: month-prev.y= 62.838645935058594 rectTop= 62.838645935058594
stats: title.y= 75 rectTop= 75
settings: profile.y= 82 rectTop= 82
```

即 `g.top`/`a.top`/`hero.top` 等为 `undefined` → `undefined >= 44` 为 false → 断言报 `top=undefined`。

**需修改的位置（`tests/t232.mjs`，共 14 处 `.top`：7 处断言 + 7 处错误消息插值）：**
- 第 31、32、37 行：`g.top` / `a.top` / `g0.top` → `g.y` / `a.y` / `g0.y`
- 第 46 行：`hero.top` → `hero.y`
- 第 51 行：`prev.top` → `prev.y`
- 第 56 行：`statsTitle.top` → `statsTitle.y`
- 第 61 行：`profile.top` → `profile.y`
- 各断言的错误消息里的 `${x.top}` 同改（或整文件 `.top` → `.y`；也可改用 `evaluate(el => el.getBoundingClientRect().top)`）。

**修正后验证（不改仓库内 tests/：把 t232.mjs 复制到 `%TEMP%` 并将 `.top` → `.y`、import 绝对路径化后运行）：**

```
== T-232 顶部安全区 ==
  ok   T-232.1
  ok   T-232.2
  ok   T-232.3
  ok   T-232.4
4/4 checks passed
```

探针在 `--safe-top: 44px` 内联覆盖下、等动画稳定后的实测布局（均 ≥ 44px）：

| 页面 | 元素 | 计算样式 | 实测 y |
|---|---|---|---|
| 首页 | `[data-testid=home-greeting]` | `.home-header` padding-top 54px | 54 |
| 首页 | `[data-testid=home-add]` | 同上 | 57.5 |
| 记一笔 | `[data-testid=hero]` | `.add-form` padding-top 52px | 52 |
| 明细 | `[data-testid=month-prev]` | `.header` padding-top 52px | 52 |
| 统计 | `.header .header-title` | `.header` padding-top 52px | 63 |
| 设置 | `[data-testid=profile]` | `.settings-hero` margin-top 56px | 56 |

恢复 `--safe-top: 0px`：首页 greeting y=10（<44，T-232.2 后半段要求成立）；设置 profile y=12（margin-top 12px）。无控制台错误、无横向溢出（T-232.4 通过）。

**其余契约核对**：卡片文字与测试无其他冲突；要求 1–6 全部满足。T-232.1 的 CSS 正则契约已通过（`:root` 中 `--safe-top: env(safe-area-inset-top, 0px)`；`.header/.home-header/.add-form/.settings-hero` 四个规则块均含 `var(--safe-top)`）。

## 4. 给 lead 的下一步

1. 请修 `tests/t232.mjs` 的 `.top` → `.y`（属 AGENTS.md 所述“测试错”，由 lead 修测试并记入 `progress.txt`），无需重做实现。
2. 修完测试后重跑 `node tests/run-all.mjs t232 t204 t210` 应全绿（已用临时副本验证 4/4）。
