# T-226 实现报告：日历视图（列表 / 日历两种查看方式）

implementer：impl-t226　时间：2026-12-17　未 commit（按卡片要求）

## 改动文件清单（仅 allowed_paths 内 4 个文件中的 3 个）

| 文件 | 改动 | 说明 |
|---|---|---|
| `js/views/list.js` | +327 / −30 | 新增「列表 / 日历」分段控件、日历渲染、当日明细面板、头卡滑动逻辑改为可复用（日历卡片上左右滑也能切月份） |
| `css/app.css` | +269（全部追加在文件末尾） | 工具栏、分段控件、日历网格、当日面板与空态样式；深色模式只用已有主题变量，无需额外规则 |
| `DESIGN.md` | +1 | 「明细 #/list」一节追加第 10 条「查看方式与日历视图」 |
| `js/store.js` | 未改 | 查看方式不写入设置（原因见下） |

`git diff --stat`：`3 files changed, 567 insertions(+), 30 deletions(-)`。未触碰 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs` 等任何其他文件。

## 实现要点

- **分段控件**：月份栏正下方的 `.list-toolbar` 里放 `[data-testid="view-mode-list"]`「列表」与 `[data-testid="view-mode-calendar"]`「日历」，`aria-pressed` 互斥，默认列表，高 46px。位置固定在两种查看方式下都不变，切换时不跳位。
- **日历模式下隐藏**头卡、编辑开关和记录列表（批量栏随之不可用）；进入日历时若处于编辑模式会先退出。列表模式下日历与面板节点从 DOM 移除（`calendar` 计数为 0）。
- **日历 `[data-testid="calendar"]`**：从周一开始排；周标题一～日（`aria-hidden`）；`[data-testid="calendar-day"][data-date][data-total]` 覆盖整行（含前后补位的相邻月真实日期，`data-date` 为真实日期）；`data-total` = 当天支出合计（分，整数，只算支出，收入与转账不计；无支出为 `"0"`）；今天 `aria-current="date"`。无支出不显示金额；有支出显示去掉尾零的金额（15.50 → 15.5、48.00 → 48）。当月支出合计 `[data-testid="calendar-total"]` 两位小数（83.50），旁边有「N 天有支出」。日历复用了 `stats.js` 的 `dailySeries`。
- **当日明细面板** `[data-testid="day-panel"]`：标题 `[data-testid="day-panel-title"]` 为「12月01日」+「周二 · 3 笔」，右侧「支 ¥15.50 · 收 ¥5000.00」，面板内是普通 `record-row`（沿用列表的行组件，编辑模式规则不变）；没有记录（或被搜索/筛选过滤光）时显示空态 `[data-testid="empty"]`，并提供「去记一笔」/「清除搜索和筛选」。
- **默认选中**：进入日历或切换月份后默认选中今天；切到其他月份则不选中（面板不显示）。
- **搜索与筛选**对日历格子的金额和当日面板生效（与列表一致）；顶部的「本月支出」在筛选时标注「筛选后支出」。头卡的整月合计不受影响。
- **月份切换** `month-prev` / `month-next` / `month-today` 与头卡滑动在日历模式下同样生效；在日历卡片上左右滑也能切月份（纵向滚动不受影响）。
- **查看方式不写入 `store`**：`store.updateSettings` 只接受 `currency` / `theme`，传其他键会抛中文错误，数据契约里也没有这一项，所以只在页面会话内记住（切换 Tab 再回来保持，刷新后回到列表）。
- **可达性**：格子是 `button`（47.56×52，≥44×44），`aria-label` 如「12月1日 周二，支出 15.50，今天」；有 `:focus-visible` 焦点环；动画只做透明度与位移（不改尺寸），并尊重 `prefers-reduced-motion`。

## 测试结果

卡片要求的命令 `node tests/run-all.mjs t226 t204 t206 t207 t210`：

```
PASS  t204.mjs  6/6
PASS  t206.mjs  6/6
PASS  t207.mjs  7/7
PASS  t210.mjs  7/7
PASS  t226.mjs  5/5
5/5 files passed，退出码 0
```

`tapTargets(page, 'calendar')` 与 `noOverflow` 均通过（T-226.1）。

附带跑了全量 `node tests/run-all.mjs`：27 个文件 23 过，**与本次改动无关的失败**：

- `t227`（1/5）、`t228`（1/6）：尚未实现的后续卡，按预期失败。
- `t221`（T-221.2「saved amount: expected 2500, got 300」）、`t225`（T-225.2「tags saved: expected "出差,报销", got ""」、T-225.3、T-225.4 等待 `record-row[data-id="a1"]` / `tag-suggest` 超时）：**用 `git stash` 回到 HEAD `6ad1c14`（不含本次改动）复跑，同样失败**，所以不是本卡引入的。这几步都在「记一笔」页保存 25.00 时出错；T-225 昨天（12-16）还是 PASS，今天 2026-12-17 变红，疑似与日期有关，建议 lead 排查（记一笔页的金额输入/模板套用）。

## 截图（`runs/screenshots/`，Pixel 5 仿真）

- `runs/screenshots/t226-calendar.png`：日历视图（今天 17 日高亮并默认选中）
- `runs/screenshots/t226-day-panel.png`：点 1 日后的当日明细（3 笔：工资 +5000.00、午饭 −12.50、地铁 −3.00；支 ¥15.50 · 收 ¥5000.00）
- `runs/screenshots/t226-calendar-dark.png`、`runs/screenshots/t226-day-panel-dark.png`：深色模式

## 契约问题（卡片文字与测试的差异）

1. 卡片写「有「明细 / 日历」切换按钮」（测试 T-226.1 的描述），而实际控件文案按卡片第 1 条是「列表」/「日历」——测试只检查 `aria-pressed` 与 testid，不检查文案，所以不冲突，但测试描述文字与卡片用语不一致（「明细」vs「列表」）。
2. 卡片要求 `noOverflow` 通过，测试 T-226.1 确实检查了，一致。
3. 卡片第 2 条说「格子覆盖当月每一天（含前后补位的相邻月份日期）」，测试断言的是「当月的格子数 = 当月天数」（按 `data-date` 前缀过滤），两者兼容；补位格子的 `data-total` 测试没有检查，实现里按真实日期统计了支出。
4. 卡片没有规定查看方式是否持久化，测试也没有检查；实现选择不持久化（见上文原因）。如果希望刷新后保留，需要 lead 在数据契约（`store` 的 settings）里加字段，本卡的 `js/store.js` 在 allowed_paths 内，可以顺手做，但当前契约下没有依据，所以未做。
5. 卡片让 implementer「运行 `node tests/run-all.mjs t226 t204 t206 t207 t210`，全绿后……」，这句话与测试不冲突，照做了，全绿。
