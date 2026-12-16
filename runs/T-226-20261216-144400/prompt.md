# 任务卡 T-226：日历视图 —— 列表页「列表 / 日历」两种查看方式，日历按天显示支出合计，点某天看当日明细

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t226.mjs`（本卡契约，以它为准）、`js/views/list.js`（工具栏、月份切换 `month-prev`/`month-today`/`month-next`、记录行渲染 `record-row`、筛选、`render` 流程；`state` 中的年月）、`js/stats.js`（`dailySeries`/按日汇总的现成函数可复用；日合计只统计 **expense**）、`js/ui.js`、`css/app.css`（日历网格需要新的样式：7 列、周标题、格子里的日期与金额、当天高亮、深色适配）、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/views/list.js`、`js/store.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t226`。

## 必须做到（以 tests/t226.mjs 为准）

1. 工具栏新增分段控件：`[data-testid="view-mode-list"]`「列表」与 `[data-testid="view-mode-calendar"]`「日历」，`aria-pressed` 互斥，默认列表。切换不改变已有的筛选/编辑模式逻辑（日历模式下隐藏编辑模式按钮与批量栏）。
2. 日历 `[data-testid="calendar"]`：
   - 周标题一～日；格子 `[data-testid="calendar-day"][data-date="YYYY-MM-DD"]` 覆盖当月 **每一天**（含前后补位的相邻月份日期，data-date 为真实日期），`data-total` = 当天支出合计（分，整数，无支出为 `"0"`）。
   - 今天：`aria-current="date"`。无支出的日子不显示金额文字；有支出的日子在格内显示金额（如「83.5」或「¥83.50」，取整到分，去掉无意义的尾零也可）。
   - 点击任意一天 → 底部出现当日明细面板 `[data-testid="day-panel"]`，标题 `[data-testid="day-panel-title"]` 含「M月D日」与笔数；面板内是普通 `record-row` 列表；没有记录的日子面板显示空态 `[data-testid="empty"]`。
3. 日历上方（或面板内）显示当月支出合计 `[data-testid="calendar-total"]`（两位小数）。
4. 月份切换（`month-prev`/`month-next`/`month-today`）在日历模式下同样生效，格子随之变化。
5. 格子可点击热区 ≥44×44；`noOverflow` 通过；深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t226 t204 t206 t207 t210`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t226-*.png`，日历视图与当日明细各一张）、契约不合理之处。不要自己 commit。
