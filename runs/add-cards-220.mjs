// 一次性脚本：把 T-220…T-228 卡片追加进 prd.json（lead 使用）
import { readFileSync, writeFileSync } from 'node:fs';
const file = new URL('../prd.json', import.meta.url);
const prd = JSON.parse(readFileSync(file, 'utf8'));
const BASE = ['js/store.js', 'css/app.css', 'DESIGN.md'];
const cards = [
  {
    id: 'T-220', title: '转账：记一笔页新增「转账」类型（从→到两个账户），不计收支，列表/编辑/余额/统计正确',
    priority: 14, passes: false, attempted: 0,
    allowed_paths: ['js/domain.js', 'js/stats.js', 'js/views/add.js', 'js/views/list.js', ...BASE],
    verify: 'node tests/run-all.mjs t220 t201 t202 t203 t205 t211 t212',
    acceptance: [
      'kind=transfer 记录：account=转出账户、toAccount=转入账户、categoryId 为空；validateRecord 要求 from≠to',
      '记一笔页 kind-transfer 按钮；transfer-from / transfer-to 两个 select（≥44px）；转账时分类区隐藏',
      '列表行 data-kind="transfer" 显示「转账」，金额不带正负号；编辑框有 edit-kind-transfer 与 edit-to',
      'summarize / breakdown / dailySeries / monthlyTrend / monthReport 全部排除 transfer；accountBalances 转出减、转入加',
      '导出 CSV/JSON 与导入兼容 transfer 记录；筛选面板「类型」加「转账」',
    ],
  },
  {
    id: 'T-221', title: '模板记账：把当前一笔存为命名模板，记一笔页模板区一键套用，可管理删除，随备份导出/导入',
    priority: 15, passes: false, attempted: 0,
    allowed_paths: ['js/views/add.js', ...BASE],
    verify: 'node tests/run-all.mjs t221 t205 t210 t213 t214',
    acceptance: [
      'store：listTemplates / addTemplate / deleteTemplate；持久化到 qingji.v1.templates；exportJSON/importJSON 带 templates（旧备份无此字段不报错）',
      '记一笔页：template-save 打开 template-dialog（template-name），保存后 toast「已存为模板」',
      'templates 模板区（无模板时整块不渲染）：template-chip[data-name] 一键套用类型/金额/分类/账户/备注；template-manage 进入管理模式，点 chip 确认后删除',
      '模板里的分类已删除时套用后分类留空；所有可点控件 ≥44px',
    ],
  },
  {
    id: 'T-222', title: '周期记账：每日/每周/每月规则，启动时自动补记到期记录（带 ruleId、幂等），设置页可增删',
    priority: 16, passes: false, attempted: 0,
    allowed_paths: ['js/app.js', 'js/views/settings.js', ...BASE],
    verify: 'node tests/run-all.mjs t222 t216 t217 t218',
    acceptance: [
      'store：listRules / addRule / deleteRule / applyDueRules(now)（返回新建条数）；规则 {id, kind, amountCents, categoryId, note, account, toAccount?, freq: daily|weekly|monthly, day, until?}',
      '启动与 visibilitychange 时调用 applyDueRules：为每个到期但尚未生成的日期创建普通记录（date=发生日、ruleId=规则 id）；同一发生日绝不重复；超过 until 的不再生成',
      '设置页「账本」组 rules-open 行（副标题 N 条）→ rules-sheet（rule-row[data-id]、rule-add、rule-delete、rules-close）→ rule-dialog（rule-kind-expense/income、rule-amount、rule-category、rule-account、rule-note、rule-freq、rule-day、rule-until、rule-save）',
      '删除规则不删除已生成的记录；rules 随 exportJSON/importJSON 往返',
    ],
  },
  {
    id: 'T-223', title: '回收站 + 批量操作：删除先进回收站（可恢复/彻底删除/清空，30 天自动清理）；明细页编辑模式多选后批量改分类/删除',
    priority: 17, passes: false, attempted: 0,
    allowed_paths: ['js/views/list.js', 'js/views/settings.js', ...BASE],
    verify: 'node tests/run-all.mjs t223 t206 t207 t212 t216',
    acceptance: [
      'store：deleteRecord 改为软删除（trash: [{record, deletedAt}]）；listTrash / restoreRecord / purgeRecord / emptyTrash；applyDueRules 顺带清理 31 天前的回收站条目',
      '明细页 edit-mode 切换：编辑模式下每行 record-check[data-id]（≥44px），底部 batch-bar（batch-count、batch-category、batch-delete）',
      'batch-category 打开 batch-category-sheet（batch-category-option[data-id]）→ 批量改分类；batch-delete 确认后进回收站',
      '设置页「数据」组 trash-open 行（副标题 N 笔）→ trash-sheet（trash-row[data-id]、trash-restore、trash-delete、trash-empty）',
      'exportJSON 不导出回收站；importJSON replace 清空回收站；回收站条目在删除分类/账户时不报错',
    ],
  },
  {
    id: 'T-224', title: '多账本：默认账本「日常」，可新建/改名/切换/删除；所有页面只看当前账本，备份含全部账本',
    priority: 18, passes: false, attempted: 0,
    allowed_paths: ['js/views/settings.js', 'js/views/add.js', 'js/views/list.js', 'js/views/stats.js', ...BASE],
    verify: 'node tests/run-all.mjs t224 t203 t208 t211 t212 t216',
    acceptance: [
      'store：books（默认 [{id:"default", name:"日常", order:1}]）、listBooks / addBook / renameBook / deleteBook / setActiveBook / getActiveBookId；记录带 bookId',
      'listRecords() 只返回当前账本的记录；listRecords({ book: "all" }) 返回全部；addRecord 写入当前账本；旧数据（无 bookId）迁移到 default',
      '设置页「账本」组 book-open 行（副标题=当前账本名）→ book-sheet（book-row[data-name]、book-add、book-rename、book-delete）→ book-dialog（book-name、book-save）',
      '切换后 toast「已切换到「X」」并刷新所有页面；有记录的账本与默认账本不能删除（中文错误）',
      'exportJSON 含 books 与全部记录；importJSON 兼容旧备份',
    ],
  },
  {
    id: 'T-225', title: '标签：记录可带多个标签（输入/建议/点 chip 移除），列表行显示，搜索可按标签找记录',
    priority: 19, passes: false, attempted: 0,
    allowed_paths: ['js/store.js', 'js/views/add.js', 'js/views/list.js', ...BASE],
    verify: 'node tests/run-all.mjs t225 t204 t206 t207 t213',
    acceptance: [
      '记录新增 tags: string[]（去首尾空格、去重、最多 6 个、每个 ≤10 字；违规抛中文 Error）；旧记录 tags 为 []',
      '记一笔页 tags 区：tag-input + tag-add → tag-chip[data-tag]（再点一次移除）；tag-suggest[data-tag] 列出已有标签',
      '列表行 record-tags 显示标签；搜索框匹配标签文字；编辑框 edit-tags（空格/逗号分隔）',
      'exportJSON / exportCSV / importJSON 带 tags（CSV 追加 tags 列，旧文件无此列仍可导入）',
    ],
  },
  {
    id: 'T-226', title: '日历视图：明细页「明细 / 日历」切换；月历显示每天支出，点某天看当天明细',
    priority: 20, passes: false, attempted: 0,
    allowed_paths: ['js/views/list.js', ...BASE],
    verify: 'node tests/run-all.mjs t226 t204 t206 t207 t210',
    acceptance: [
      'view-mode-list / view-mode-calendar（aria-pressed 互斥，≥44px）；日历视图 calendar-day[data-date]（data-total=当日支出分，今天 aria-current="date"），格子 ≥44px',
      'calendar-total 显示本月支出合计；无支出的日子不显示金额',
      '点某天 → day-panel（day-panel-title + 当天全部记录行，含收入；空日显示 empty）',
      'month-prev/next/month-today 在日历视图下同样生效；筛选/搜索不影响日历金额',
    ],
  },
  {
    id: 'T-227', title: '资产走势 + 分类预算：统计页新增净资产卡片（近 12 个月月末折线）与分类预算卡片（可设置/清除）',
    priority: 21, passes: false, attempted: 0,
    allowed_paths: ['js/stats.js', 'js/store.js', 'js/views/stats.js', ...BASE],
    verify: 'node tests/run-all.mjs t227 t203 t215 t216',
    acceptance: [
      'stats.netWorthSeries(records, accounts, endDate, months=12) → [{ym, cents}]（月末净资产：初始余额 + 收入 − 支出，转账不影响总额）',
      'store：getCategoryBudgets / setCategoryBudget(id, cents|null)；持久化 categoryBudgets；随导出/导入往返',
      '统计页月视图 net-worth 卡片：net-worth-chart（12 个点）+ net-worth-latest；cat-budgets 卡片：cat-budget-row[data-category][data-spent][data-limit] + cat-budget-bar（aria-valuenow 百分比）',
      'cat-budget-open → cat-budget-dialog（cat-budget-category、cat-budget-amount、cat-budget-save）；金额留空保存=清除该分类预算',
    ],
  },
  {
    id: 'T-228', title: '安全锁 + 记账提醒 + 桌面快捷记账：PIN 锁（盐+SHA-256）启动锁屏；每日提醒设置；manifest shortcuts 与 ?shortcut= 直达',
    priority: 22, passes: false, attempted: 0,
    allowed_paths: ['js/store.js', 'js/app.js', 'js/views/settings.js', 'js/reminders.js', 'sw.js', 'manifest.webmanifest', 'index.html', ...BASE],
    verify: 'node tests/run-all.mjs t228 t209 t216 t217',
    acceptance: [
      'settings.lock = { salt, hash }（SHA-256(salt + pin)，crypto.subtle；绝不存明文）；有 lock 时启动渲染 lock-screen（lock-digit-0…9、lock-delete、lock-error），解锁前不渲染业务页面',
      '设置页「偏好」组 lock-open 行（未开启/已开启）→ lock-dialog（lock-pin、lock-confirm、lock-save）；已开启时 lock-disable → 输入 PIN → lock-disable-confirm',
      'reminder-toggle / reminder-time → settings.reminder = { enabled, time }；开启时请求通知权限并 best-effort 注册 periodicSync（失败不报错）',
      'manifest.shortcuts 两条（记一笔支出 ?shortcut=expense、记一笔收入 ?shortcut=income）；app 读到 shortcut 参数后直接进入记一笔页并选中类型',
      'sw.js 监听 periodicsync（tag daily-reminder）并在提醒时间 showNotification',
    ],
  },
];
for (const card of cards) {
  if (prd.stories.some((s) => s.id === card.id)) throw new Error(`${card.id} exists`);
  prd.stories.push(card);
}
writeFileSync(file, JSON.stringify(prd, null, 2) + '\n');
console.log('added', cards.map((c) => c.id).join(','));
