// js/views/list.js — 明细页 2.0：渐变头卡（本月支出 / 收入 / 结余 / 预算进度）、搜索、筛选弹层（类型 / 分类 / 账户 / 金额区间 / 排序）、
//      按日分组的记录列表（分类 SVG 图标圆、今天 / 星期标注、当日合计）、空状态插画 + “去记一笔”、编辑对话框（保存 / 删除二次确认）
//      转账（kind = 'transfer'）：行标题为备注否则“转账”，副标题“转出账户 → 转入账户”，金额不带正负号，不计入当日支 / 收合计；
//      筛选弹层的类型多一个“转账”；编辑框多一个“转账”类型与“转入账户”下拉（edit-to），校验错误显示在 edit-error
// 契约：导出 mount(container, ctx)，可返回 { unmount() }。
// 数据：ctx.store.listRecords({ year, month, keyword })（已按日期降序、同日按创建时间降序）、summarize / shiftMonth / monthLabel / budgetProgress（stats.js）、
//       ctx.store.getBudget('YYYY-MM')。
// 月份：默认当前月（本地时区）；切换月份只改本页状态并重建列表，不改 hash；头卡上左右滑动也可切换。
// 金额：头卡（同时是 [data-testid="month-summary"]）用 formatMoney——带货币符号、不带千分位，始终是整月合计，不受搜索 / 筛选影响；
//       头卡右上角的 list-count「共 N 笔」只统计支出（收入与转账不计）；
//       明细行 [data-testid="record-amount"] 只放“符号 + 两位小数”（支出 −12.50、收入 +8000.00，不带千分位与货币符号）。
// 筛选：弹层（底部滑入，复用 openModal 的遮罩与历史栈：返回键只关弹层）内的修改只作用于草稿，点“应用”才生效；“重置”清空草稿；
//       点遮罩 / 返回键 / Esc 放弃草稿。搜索与筛选叠加；按日期排序时按日分组，按金额排序时平铺并在行内显示日期。
// 编辑：点行 → openModal 打开编辑框（data-testid="edit-dialog"）；保存 → store.updateRecord；
//       删除 → ctx.confirm 二次确认（编辑框保持打开）后 store.deleteRecord（软删除：进回收站，30 天内可在设置页恢复）。
//       保存 / 删除成功后先关闭编辑框（走 history.back()），再在本页内重建列表并提示；不调用 ctx.refresh()，
//       这样搜索框内容与滚动位置都保留，也不会在历史里遗留模态框的条目。
// 标签（T-225）：有标签的记录在副标题下方多一行 record-tags（纯文字小标签 record-tag[data-tag]，行内仍然只有一个 svg）；
//       搜索关键词也会匹配标签（见 store.listRecords）。编辑框里备注下方有标签编辑：输入框 edit-tags 回车或点“添加”加成 chip（点 chip 移除），
//       保存时输入框里还没确认的文字也会加进去；超过 6 个或单个超过 10 个字时在 edit-error 里提示并保持对话框打开。
// 编辑模式（批量操作）：标题栏 edit-mode 开关。进入后每行左侧出现复选框 record-check[data-id]（行内仍然只有一个 svg，
//       勾选态用 CSS 画），点行或点复选框切换选中；选中至少一行时底部浮出 batch-bar（batch-count「已选 N 笔」、batch-category、batch-delete）。
//       batch-category → batch-category-sheet（batch-category-option[data-id]，现有分类全部可选）→ 批量改分类；
//       batch-delete → ctx.confirm 确认后逐条 deleteRecord（进回收站）。两种批量操作完成后都留在编辑模式并清空选中。
// 安卓返回键：由 openModal 的历史栈负责（只关栈顶对话框，不离开 #/list）；unmount() 里 closeAllModals() 兜底。
// 查看方式与日历视图（T-226）：月份栏下方 view-mode-list「列表」/ view-mode-calendar「日历」（segmented，aria-pressed 互斥，默认列表）。
//       日历模式下隐藏头卡、编辑开关与记录列表（批量操作随之不可用），显示日历卡片 [data-testid="calendar"]：
//       当月支出合计 calendar-total（两位小数）+ 周标题一～日 + 7 列格子 calendar-day[data-date][data-total]（从周一开始，
//       前后用相邻月份的真实日期补位；data-total 为当天支出合计，单位分，只算支出，收入与转账不计；无支出为 "0" 且不显示金额；
//       今天 aria-current="date"）。搜索与筛选对日历与当日面板同样生效（头卡的整月合计不受影响，与列表模式一致）。
//       点某一天 → 日历下方的当日明细面板 day-panel（标题 day-panel-title「M月DD日 · 周几 · N 笔」+ 支 / 收合计 + 普通 record-row；
//       没有记录时为空态 empty）。进入日历或切换月份后默认选中今天（不在本月时不选中）。查看方式只在页面会话内记住，不写入设置。
import { h, clear, mountView, setAmountText, openModal, closeAllModals, openPicker, openDatePicker, pickerTrigger, setPickerTrigger, formatDateText, todayISO, formatMoney } from '../ui.js';
import { formatAmount, parseAmount } from '../money.js';
import { monthLabel, shiftMonth, summarize, budgetProgress, dailySeries } from '../stats.js';
import { icon, iconEl, categoryIconName } from '../icons.js';
import { ACCOUNTS, isValidDate, parseTagInput, validateTags } from '../domain.js';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
// 与 domain.js 的 NOTE_MAX_LENGTH 一致（未导出，这里单独声明）
const NOTE_MAX_LENGTH = 200;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
// 支出金额前的减号（U+2212，与 DESIGN.md §5 的 “−¥12.50” 一致）
const MINUS = '\u2212';
// 筛选弹层里的类型选项：键与 data-value 一致（转账 records 的 kind = 'transfer'）
const KINDS = { all: '全部', expense: '支出', income: '收入', transfer: '转账' };
// 转账行 / 头卡水印用的图标（icons.js 的 repeat：两个方向的箭头）
const TRANSFER_ICON = 'repeat';
// 排序选项：键与 data-value 一致；short 用于筛选摘要，默认排序不出现在摘要里
const SORTS = {
  'date-desc': { main: '日期', sub: '最新在前', short: '' },
  'amount-desc': { main: '金额', sub: '从高到低', short: '金额从高到低' },
  'amount-asc': { main: '金额', sub: '从低到高', short: '金额从低到高' },
};
// 账户图标：按账户名（默认账户的 id 与名称相同）
const ACCOUNT_ICONS = { 现金: 'cash', 微信: 'wechat', 支付宝: 'alipay', 银行卡: 'card' };
// 行逐条淡入：错峰间隔与最大序号（行很多时不让最后一行等太久）
const STAGGER_STEP_MS = 32;
const STAGGER_LIMIT = 10;
// 筛选弹层滑出动画时长（与 css/app.css 的 sheet-out 一致），到点后无论如何都完成关闭
const SHEET_OUT_MS = 240;
// 头卡上左右滑动切换月份的最小距离（px）与最长按压时间（ms）
const SWIPE_MIN_DISTANCE = 56;
const SWIPE_MAX_MS = 700;
// 编辑框 / 弹层内标题的 id 序号：每次打开递增，避免页面上出现重复 id
let dialogSeq = 0;
// 日历的周标题：从周一开始
const CAL_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
// 上次的查看方式（'list' | 'calendar'）：只在页面会话内记住（切换 Tab 再回来不必重新选），不写入 store——数据契约里没有这一项
let lastViewMode = 'list';

// 某年某月的日历格子：从周一开始，前后用相邻月份的日期补齐整行。
// 每格 { date: 'YYYY-MM-DD', day, inMonth, isToday }；补位格子的 date 是真实日期
function calendarCells(year, month, today) {
  const lead = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const days = new Date(year, month, 0).getDate();
  const count = Math.ceil((lead + days) / 7) * 7;
  const cells = [];
  for (let index = 0; index < count; index += 1) {
    const date = new Date(year, month - 1, 1 - lead + index);
    const key = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    cells.push({ date: key, day: date.getDate(), inMonth: date.getMonth() === month - 1, isToday: key === today });
  }
  return cells;
}

// 日历格子里的金额：去掉无意义的尾零（15.50 → 15.5，48.00 → 48）——格子只有四十多像素宽，越短越好
function compactAmount(cents) {
  const text = formatAmount(cents);
  if (text.endsWith('.00')) return text.slice(0, -3);
  return text.endsWith('0') ? text.slice(0, -1) : text;
}

// 分类图标底色：分类颜色 + 约 14% 不透明度（与 add.js 一致）
function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}24`;
}

function categoryColor(category) {
  return HEX_COLOR_RE.test(category.color || '') ? category.color : FALLBACK_COLOR;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

// 月份切换按钮里的箭头（内联 SVG，避免依赖字体里的 ‹ › 字形）
function chevron(direction) {
  const svg = h(
    'svg',
    { width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    h('path', { d: direction === 'prev' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6' }),
  );
  // h() 把特性名转成 kebab-case，而 SVG 只认驼峰的 viewBox，这里单独设置
  svg.setAttribute('viewBox', '0 0 24 24');
  return svg;
}

// 带货币符号的金额：负数时在符号前加减号（formatMoney 只接受非负整数）
function signedMoney(cents, symbol) {
  return cents < 0 ? `${MINUS}${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
}

// 明细行金额：支出带减号、收入带加号，两位小数，不带货币符号与千分位；转账只是账户之间移动金额，不带符号
function rowAmountText(record) {
  if (record.kind === 'transfer') return formatAmount(record.amountCents);
  const text = formatAmount(record.amountCents);
  return record.kind === 'income' ? `+${text}` : `${MINUS}${text}`;
}

// 头卡「共 N 笔」的支出笔数：只算支出，收入与转账不计
function expenseCountOf(records) {
  return records.filter((record) => record.kind === 'expense').length;
}

// 转账行的副标题：转出账户 → 转入账户
function transferPath(record) {
  return `${record.account || '未选账户'} → ${record.toAccount || '未选账户'}`;
}

function emptyFilter() {
  return { kind: 'all', categoryId: '', account: '', min: null, max: null, sort: 'date-desc' };
}

// 生效中的筛选条件数（排序不计入）
function countConditions(filter) {
  let count = 0;
  if (filter.kind !== 'all') count += 1;
  if (filter.categoryId) count += 1;
  if (filter.account) count += 1;
  if (filter.min !== null && filter.min !== undefined) count += 1;
  if (filter.max !== null && filter.max !== undefined) count += 1;
  return count;
}

// 类型 / 分类 / 账户 / 金额区间筛选 + 排序。records 为某月（可含关键字）的记录，已按日期降序
function applyFilter(records, filter) {
  const out = [];
  for (const record of records) {
    if (filter.kind !== 'all' && record.kind !== filter.kind) continue;
    if (filter.categoryId && record.categoryId !== filter.categoryId) continue;
    if (filter.account && record.account !== filter.account) continue;
    if (filter.min !== null && filter.min !== undefined && record.amountCents < filter.min) continue;
    if (filter.max !== null && filter.max !== undefined && record.amountCents > filter.max) continue;
    out.push(record);
  }
  // Array.prototype.sort 是稳定排序：金额相同的记录保持原有的“日期降序”
  if (filter.sort === 'amount-desc') out.sort((a, b) => b.amountCents - a.amountCents);
  else if (filter.sort === 'amount-asc') out.sort((a, b) => a.amountCents - b.amountCents);
  return out;
}

// 日期 → 组头用的各段文字：{ day: '15日', weekday: '周三', isToday, short: '12月15日' }
function dateParts(date, today) {
  if (!isValidDate(date)) return { day: date || '—', weekday: '', isToday: false, short: date || '—' };
  const day = Number(date.slice(8, 10));
  const weekday = WEEKDAYS[new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, day).getDay()] || '';
  return { day: `${day}日`, weekday, isToday: date === today, short: `${Number(date.slice(5, 7))}月${day}日` };
}

// 把已按日期降序排好的记录按日期分组
function groupByDate(records) {
  const groups = [];
  for (const record of records) {
    const last = groups[groups.length - 1];
    if (last && last.date === record.date) last.records.push(record);
    else groups.push({ date: record.date, records: [record] });
  }
  return groups;
}

// 四角星（空状态插画里的闪光）：以 (x, y) 为中心、半径 r
function starPath(x, y, r) {
  return `M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`;
}

function reducedMotion() {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * 挂载明细页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, confirm: Function, categories: Function, settings: Function, navigate: Function }} ctx app.js 注入的上下文
 * @returns {{ unmount: Function }}
 */
export function mount(container, ctx) {
  const store = ctx.store;
  const now = new Date();
  const today = todayISO();
  const state = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    keyword: '',
    filter: emptyFilter(),
    // 查看方式：'list'（按日分组的列表）| 'calendar'（日历 + 当日明细面板）
    view: lastViewMode === 'calendar' ? 'calendar' : 'list',
    // 日历里选中的日期（'YYYY-MM-DD'）；为 null 时不显示当日面板
    selectedDate: null,
  };
  const current = { year: state.year, month: state.month };
  // 打开中的筛选弹层（{ el, backdrop, close }），同一时刻最多一个
  let sheet = null;
  let sheetTimer = 0;
  // 编辑模式（批量操作）：editing 为真时每行左侧出现复选框；selected 为选中的记录 id（只含当前列表里可见的记录）
  const batch = { editing: false, selected: new Set() };
  // 日历当前显示的全部日期，以及每个日期的记录（已按日期、创建时间降序；含补位的相邻月份）——点格子时重建当日面板用
  let gridDates = new Set();
  let recordsByDate = new Map();

  // ---------- 元素 ----------

  const labelEl = h('span', { class: 'month-label', 'data-testid': 'month-label', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const prevButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-prev', 'aria-label': '上一个月', onclick: () => shift(-1) }, chevron('prev'));
  const nextButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-next', 'aria-label': '下一个月', onclick: () => shift(1) }, chevron('next'));
  const filterCountEl = h('span', { class: 'filter-count', 'aria-hidden': 'true' });
  // data-count 始终存在：生效中的筛选条件数（排序不计入），没有筛选时为 "0"
  const filterButton = h(
    'button',
    { class: 'icon-btn filter-btn', type: 'button', 'data-testid': 'filter-open', 'data-count': '0', 'aria-label': '筛选与排序', onclick: () => openFilterSheet() },
    iconEl('filter', { size: 22 }),
    filterCountEl,
  );
  // 编辑模式开关（data-testid="edit-mode"）：进入后每行左侧出现复选框，可批量改分类 / 删除
  const editButton = h(
    'button',
    { class: 'icon-btn edit-btn', type: 'button', 'data-testid': 'edit-mode', 'aria-pressed': 'false', 'aria-label': '编辑', onclick: () => setEditing(!batch.editing) },
    iconEl('pencil', { size: 22 }),
  );
  // 批量操作条：选中至少一行时浮在 Tab 栏上方（固定定位）；没有选中时隐藏
  const batchCountEl = h('span', { class: 'batch-count', 'data-testid': 'batch-count', 'aria-live': 'polite' });
  const batchBar = h(
    'div',
    { class: 'batch-bar', 'data-testid': 'batch-bar', role: 'group', 'aria-label': '批量操作', hidden: true },
    batchCountEl,
    h('button', { class: 'btn btn-ghost batch-btn', type: 'button', 'data-testid': 'batch-category', onclick: () => openBatchCategorySheet() }, iconEl('category', { size: 18 }), '改分类'),
    h('button', { class: 'btn btn-danger batch-btn', type: 'button', 'data-testid': 'batch-delete', onclick: () => batchDelete() }, iconEl('trash', { size: 18 }), '删除'),
  );

  const currencyEl = h('span', { class: 'hero-currency', 'aria-hidden': 'true' });
  const amountEl = h('span', { class: 'amount hero-amount', 'data-testid': 'hero-amount' });
  const countEl = h('span', { class: 'hero-chip', 'data-testid': 'list-count' });
  const incomeEl = h('span', { class: 'amount hero-stat-value income' });
  const balanceEl = h('span', { class: 'amount hero-stat-value' });
  const budgetEl = h('div', { class: 'hero-budget' });
  const heroLabelEl = h('span', { class: 'hero-label' });
  // 头卡正文同时是月汇总：整月的支出 / 收入 / 结余，不受搜索与筛选影响
  const heroBody = h(
    'div',
    { class: 'hero-body', 'data-testid': 'month-summary' },
    h('div', { class: 'hero-amount-row' }, currencyEl, amountEl),
    h(
      'div',
      { class: 'hero-stats' },
      h('div', { class: 'hero-stat' }, h('span', { class: 'hero-stat-label' }, '收入'), incomeEl),
      h('span', { class: 'hero-divider', 'aria-hidden': 'true' }),
      h('div', { class: 'hero-stat' }, h('span', { class: 'hero-stat-label' }, '结余'), balanceEl),
    ),
    budgetEl,
  );
  const heroMark = h('span', { class: 'hero-mark', 'aria-hidden': 'true' });
  heroMark.innerHTML = icon('chart', { size: 156 });
  const heroEl = h('section', { class: 'list-hero', 'data-testid': 'hero', 'aria-label': '本月概览' }, heroMark, h('div', { class: 'hero-top' }, heroLabelEl, countEl), heroBody);

  const searchEl = h('input', {
    type: 'search',
    'data-testid': 'search',
    placeholder: '搜索备注、分类或标签',
    'aria-label': '搜索备注、分类或标签',
    autocomplete: 'off',
    enterkeyhint: 'search',
    oninput: () => {
      state.keyword = searchEl.value;
      syncSearchClear();
      refresh();
    },
  });
  const searchClear = h('button', {
    class: 'icon-btn search-clear',
    type: 'button',
    'data-testid': 'search-clear',
    'aria-label': '清除搜索',
    hidden: true,
    onclick: () => {
      searchEl.value = '';
      state.keyword = '';
      syncSearchClear();
      refresh();
      searchEl.focus();
    },
  }, iconEl('close', { size: 20 }));
  const searchWrap = h('div', { class: 'list-search' }, iconEl('search', { size: 20 }), searchEl, searchClear);
  // 筛选摘要（有生效的筛选或非默认排序时出现）
  const summaryEl = h('div', { class: 'list-summary' });
  // 不在看本月时的“回到本月”
  const jumpEl = h('div', { class: 'month-jump' });
  const listEl = h('div', { class: 'record-list', 'data-testid': 'record-list' });
  // 查看方式（T-226）：列表 / 日历 分段控件，aria-pressed 互斥。放在月份栏正下方，两种查看方式下位置固定，切换时不会跳位
  const listModeButton = h('button', { type: 'button', 'data-testid': 'view-mode-list', 'aria-pressed': 'false', onclick: () => setView('list') }, iconEl('list', { size: 18 }), '列表');
  const calendarModeButton = h('button', { type: 'button', 'data-testid': 'view-mode-calendar', 'aria-pressed': 'false', onclick: () => setView('calendar') }, iconEl('calendar', { size: 18 }), '日历');
  const toolbarEl = h('div', { class: 'list-toolbar' }, h('div', { class: 'segmented view-mode', role: 'group', 'aria-label': '查看方式' }, listModeButton, calendarModeButton));
  // 日历卡片与当日明细面板的容器（日历模式下显示；列表模式下清空并隐藏，页面上不存在 calendar / day-panel）
  const calendarEl = h('div', { class: 'calendar-view' });
  const panelEl = h('div', { class: 'day-panel-wrap' });

  function syncSearchClear() {
    searchClear.hidden = searchEl.value === '';
  }

  // ---------- 月份 ----------

  function isCurrentMonth() {
    return state.year === current.year && state.month === current.month;
  }

  // 切换月份：只改本页状态，不改 hash；头卡正文与月份标签按方向重新入场
  function shift(delta) {
    const next = shiftMonth({ year: state.year, month: state.month }, delta);
    if (next.year === state.year && next.month === state.month) return;
    state.year = next.year;
    state.month = next.month;
    // 日历：换了月份就重新从“今天”开始（不在本月时不选中任何一天）
    state.selectedDate = isCurrentMonth() ? today : null;
    heroBody.classList.remove('is-next', 'is-prev');
    labelEl.classList.remove('is-shift');
    void heroBody.offsetWidth;
    heroBody.classList.add(delta > 0 ? 'is-next' : 'is-prev');
    labelEl.classList.add('is-shift');
    if (window.scrollY > 0) window.scrollTo(0, 0);
    refresh({ animate: true });
  }

  function jumpToCurrent() {
    if (isCurrentMonth()) return;
    shift((current.year - state.year) * 12 + (current.month - state.month));
  }

  // 头卡与日历卡片上左右滑动切换月份（纵向滚动不受影响）
  function attachSwipe(el) {
    let swipe = null;
    el.addEventListener('pointerdown', (event) => {
      swipe = { x: event.clientX, y: event.clientY, time: Date.now(), id: event.pointerId };
    });
    el.addEventListener('pointerup', (event) => {
      const start = swipe;
      swipe = null;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (Date.now() - start.time > SWIPE_MAX_MS) return;
      if (Math.abs(dx) >= SWIPE_MIN_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1);
    });
    el.addEventListener('pointercancel', () => {
      swipe = null;
    });
  }
  attachSwipe(heroEl);
  attachSwipe(calendarEl);

  // ---------- 刷新 ----------

  function categoryMap() {
    return new Map(ctx.categories().map((category) => [category.id, category]));
  }

  // 写入金额并在数值变化时弹一下（.pop）
  function setAmount(el, text) {
    if (el.textContent === text) return;
    setAmountText(el, text);
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }

  // 当前账本的名称（找不到时返回空串，说明文字里就不带账本名）
  function activeBookName() {
    const book = store.getBook(store.getActiveBookId());
    return book ? book.name : '';
  }

  // 重建月份标签、头卡（含预算进度）、筛选摘要与记录列表
  function refresh({ animate = false } = {}) {
    const ym = { year: state.year, month: state.month };
    const currency = ctx.settings().currency || '¥';
    // 整月记录：头卡与预算进度用，不受搜索 / 筛选影响
    const monthRecords = store.listRecords(ym);
    const summary = summarize(monthRecords, ym);
    const visible = applyFilter(store.listRecords({ ...ym, keyword: state.keyword }), state.filter);
    const conditions = countConditions(state.filter);

    labelEl.textContent = monthLabel(ym.year, ym.month);
    currencyEl.textContent = currency;
    // 多账本：不止一个账本时，大数字上方的说明带上当前账本名（只有一个账本时保持原文案）
    const bookName = store.listBooks().length > 1 ? activeBookName() : '';
    heroLabelEl.textContent = (isCurrentMonth() ? '本月支出' : `${ym.month}月支出`) + (bookName ? ` · ${bookName}` : '');
    countEl.textContent = `共 ${expenseCountOf(monthRecords)} 笔`;
    // 货币符号单独放在左侧的小号 .hero-currency 里，大数字本身不再带符号
    setAmount(amountEl, formatAmount(summary.expense));
    setAmount(incomeEl, formatMoney(summary.income, currency));
    setAmount(balanceEl, signedMoney(summary.balance, currency));
    renderBudget(monthRecords, ym, currency);

    clear(jumpEl);
    // 空状态下“回到本月”放进空状态卡片里（见 emptyState），不再单独占一行
    // 日历模式没有空状态卡片，不在本月时总是显示这一行
    if (!isCurrentMonth() && (visible.length > 0 || state.view === 'calendar')) {
      jumpEl.appendChild(
        h('button', { class: 'btn btn-ghost month-jump-btn', type: 'button', 'data-testid': 'month-today', onclick: () => jumpToCurrent() }, iconEl('calendar', { size: 18 }), '回到本月'),
      );
    }

    renderSummary(visible.length);
    if (state.view === 'calendar') {
      clear(listEl);
      renderCalendar(visible, ym, currency, animate);
    } else {
      clear(calendarEl);
      clear(panelEl);
      renderList(visible, currency, animate);
    }
    syncBatch();

    filterButton.setAttribute('data-count', String(conditions));
    filterCountEl.textContent = String(conditions);
    filterButton.classList.toggle('is-active', conditions > 0);
    filterButton.setAttribute('aria-label', conditions > 0 ? `筛选与排序，已启用 ${conditions} 个条件` : '筛选与排序');
  }

  // 预算：设置了月预算时显示进度条；没设置时给出“设置月预算”的入口
  function renderBudget(monthRecords, ym, currency) {
    clear(budgetEl);
    const budgetCents = store.getBudget(`${ym.year}-${pad2(ym.month)}`);
    if (!budgetCents) {
      budgetEl.appendChild(
        h(
          'button',
          { class: 'budget-set', type: 'button', 'data-testid': 'budget-set', onclick: () => ctx.navigate('settings') },
          iconEl('budget', { size: 18 }),
          h('span', null, '设置月预算，掌握还剩多少'),
          h('span', { class: 'budget-set-arrow', 'aria-hidden': 'true' }, '›'),
        ),
      );
      return;
    }
    const progress = budgetProgress(monthRecords, { ...ym, budgetCents, today });
    const ratio = progress.ratio;
    const over = ratio > 1;
    const percent = Math.round(ratio * 100);
    const fill = h('span', { class: 'budget-fill' });
    const track = h(
      'div',
      { class: 'budget-track', role: 'progressbar', 'aria-label': '预算使用进度', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.min(100, Math.max(0, percent))) },
      fill,
    );
    budgetEl.appendChild(
      h(
        'div',
        { class: `list-budget${over ? ' is-over' : ''}`, 'data-testid': 'list-budget' },
        h('div', { class: 'budget-head' }, h('span', { class: 'budget-label' }, `月预算 ${formatMoney(progress.budget, currency)}`), h('span', { class: 'budget-usage' }, `已用 ${percent}%`)),
        track,
        h(
          'div',
          { class: 'budget-foot' },
          h('span', { class: 'budget-left' }, over ? `超支 ${formatMoney(progress.spent - progress.budget, currency)}` : `剩余 ${formatMoney(progress.remaining, currency)}`),
          h('span', { class: 'budget-days' }, budgetNote(progress, currency, ym)),
        ),
      ),
    );
    // 进度条先停在 0，下一帧再设为实际比例，由 CSS 过渡画出增长动画
    fill.style.width = '0%';
    requestAnimationFrame(() => {
      fill.style.width = `${Math.min(100, Math.max(0, ratio * 100))}%`;
    });
  }

  function budgetNote(progress, currency, ym) {
    if (today > `${ym.year}-${pad2(ym.month)}-${pad2(progress.daysTotal)}`) return '本月已结束';
    if (today < `${ym.year}-${pad2(ym.month)}-01`) return `整月日均可用 ${formatMoney(progress.dailyAllowance, currency)}`;
    if (progress.remaining <= 0) return `后 ${progress.daysLeft} 天没有预算可用`;
    return `还可用 ${progress.daysLeft} 天 · 日均 ${formatMoney(progress.dailyAllowance, currency)}`;
  }

  // 筛选摘要：第一行“筛选 · N 个条件 · 共 2 笔”，第二行灰色小字列出条件；
  // 只改了排序时为 “排序：金额从高到低 · 共 4 笔”
  function renderSummary(count) {
    clear(summaryEl);
    const filter = state.filter;
    const conditions = countConditions(filter);
    if (!conditions && filter.sort === 'date-desc') return;
    const parts = [];
    const details = [];
    if (filter.kind !== 'all') parts.push(KINDS[filter.kind]);
    if (filter.categoryId) {
      const category = ctx.categories().find((item) => item.id === filter.categoryId);
      parts.push(category ? category.name : '已删除的分类');
    }
    if (filter.account) parts.push(filter.account);
    if (filter.min !== null && filter.min !== undefined) parts.push(`${formatAmount(filter.min)} 以上`);
    if (filter.max !== null && filter.max !== undefined) parts.push(`${formatAmount(filter.max)} 以内`);
    details.push(...parts);
    if (conditions && filter.sort !== 'date-desc') details.push(SORTS[filter.sort].short);
    const headline = conditions
      ? `筛选 · ${conditions} 个条件 · 共 ${count} 笔`
      : `排序：${SORTS[filter.sort].short} · 共 ${count} 笔`;
    summaryEl.appendChild(
      h(
        'div',
        { class: 'filter-summary', 'data-testid': 'filter-summary', role: 'status' },
        iconEl('filter', { size: 18 }),
        h(
          'span',
          { class: 'filter-summary-text' },
          h('strong', { class: 'filter-summary-head' }, headline),
          details.length ? h('span', { class: 'filter-summary-detail' }, details.join(' · ')) : null,
        ),
        h('button', { class: 'filter-clear', type: 'button', 'data-testid': 'filter-clear', onclick: () => clearFilter() }, iconEl('close', { size: 16 }), '清除'),
      ),
    );
  }

  function clearFilter() {
    state.filter = emptyFilter();
    refresh({ animate: true });
  }

  // ---------- 列表 ----------

  function renderList(visible, currency, animate) {
    clear(listEl);
    // 编辑模式下只保留仍在列表里的选中项（切换月份 / 改搜索词 / 删除后，不在眼前的记录不再参与批量操作）
    if (batch.editing) {
      const shown = new Set(visible.map((record) => record.id));
      for (const id of batch.selected) {
        if (!shown.has(id)) batch.selected.delete(id);
      }
    }
    if (!visible.length) {
      listEl.appendChild(emptyState());
      return;
    }
    const categories = categoryMap();
    const seq = { index: 0 };
    if (state.filter.sort === 'date-desc') {
      for (const group of groupByDate(visible)) listEl.appendChild(dayGroup(group, categories, currency, animate, seq));
      return;
    }
    // 按金额排序：平铺在一张卡片里，日期显示在行的副标题里
    listEl.appendChild(h('div', { class: 'day-group flat-group' }, h('div', { class: 'card list-card' }, ...visible.map((record) => recordRow(record, categories, currency, animate, seq, true)))));
  }

  // 某一天的分组：组头（日期 + 今天 / 星期 + 当日支出 / 收入合计）+ 该日的记录行卡片
  function dayGroup(group, categories, currency, animate, seq) {
    const parts = dateParts(group.date, today);
    let expense = 0;
    let income = 0;
    // 当日合计只算支出与收入；转账不是收支，不计入
    for (const record of group.records) {
      if (record.kind === 'expense') expense += record.amountCents;
      else if (record.kind === 'income') income += record.amountCents;
    }
    const totals = [];
    if (expense > 0) totals.push(h('span', { class: 'out' }, `支 ${formatMoney(expense, currency)}`));
    if (income > 0) totals.push(h('span', { class: 'in' }, `收 ${formatMoney(income, currency)}`));
    const header = h(
      'h2',
      { class: `day-header${animate ? ' is-in' : ''}`, style: animate ? { '--i': String(Math.min(seq.index, STAGGER_LIMIT)) } : null },
      h('span', { class: 'day-date' }, parts.day),
      ' ',
      h('span', { class: 'day-sub' }, parts.isToday ? h('span', { class: 'day-today' }, '今天') : null, parts.isToday && parts.weekday ? ' ' : null, parts.weekday ? h('span', { class: 'day-weekday' }, parts.weekday) : null),
      totals.length ? h('span', { class: 'day-total' }, ...totals.flatMap((node, index) => (index ? [' · ', node] : [node]))) : null,
    );
    return h(
      'section',
      { class: 'day-group', 'data-testid': 'day-group', 'data-date': group.date },
      header,
      h('div', { class: 'card list-card' }, ...group.records.map((record) => recordRow(record, categories, currency, animate, seq, false))),
    );
  }

  // 一条记录：分类 SVG 图标圆 | 备注（无备注时为分类名）/ 分类 · 账户 | 金额（支出带减号，收入带加号并用收入色）
  // 转账行：repeat 图标圆（--transfer 色）| 备注（无备注时为“转账”）/ 转出账户 → 转入账户 | 不带符号的金额（--transfer 色）
  // 有标签时副标题下方多一行小标签（record-tags）；行内只有一个 <svg>（契约 tests/t214.mjs：每行的 svg 数等于行数），所以标签不带图标
  function recordRow(record, categories, currency, animate, seq, flat) {
    const isTransfer = record.kind === 'transfer';
    const isIncome = record.kind === 'income';
    const category = isTransfer ? null : categories.get(record.categoryId) || { name: record.categoryId || '未分类', kind: record.kind, color: '' };
    const note = typeof record.note === 'string' ? record.note.trim() : '';
    const title = isTransfer ? note || '转账' : note || category.name;
    const tags = Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === 'string') : [];
    const meta = [];
    if (flat) meta.push(dateParts(record.date, today).short);
    if (isTransfer) meta.push(transferPath(record));
    else {
      if (note) meta.push(category.name);
      // 历史 / 导入记录可能没有账户（T-242）：明细里显式标出“未指定账户”，不留空白，也不改动 store 对空账户的兼容
      meta.push(record.account || '未指定账户');
    }
    const amountText = rowAmountText(record);
    const iconWrap = isTransfer
      ? h('span', { class: 'icon-circle record-icon transfer-icon', 'aria-hidden': 'true' })
      : h('span', { class: 'icon-circle record-icon', style: { background: tint(categoryColor(category)), color: categoryColor(category) }, 'aria-hidden': 'true' });
    // 转账图标圆用 repeat 图标，颜色由 CSS 的 .transfer-icon（--transfer）决定；其他类型为分类颜色
    iconWrap.innerHTML = icon(isTransfer ? TRANSFER_ICON : categoryIconName(category), { size: 22 });
    const index = seq.index;
    seq.index += 1;
    // 编辑模式：行左侧多一个复选框；点行 / 回车 / 空格 改为切换选中，不再打开编辑框
    const editing = batch.editing;
    const selected = editing && batch.selected.has(record.id);
    const activate = () => (editing ? toggleSelected(record.id) : openEditor(record.id));
    return h(
      'div',
      {
        class: `record-row${animate ? ' is-in' : ''}${editing ? ' is-editing' : ''}${selected ? ' is-selected' : ''}`,
        style: animate ? { '--i': String(Math.min(index, STAGGER_LIMIT)) } : null,
        'data-testid': 'record-row',
        'data-kind': record.kind,
        'data-id': record.id,
        role: 'button',
        tabindex: '0',
        'aria-pressed': editing ? String(selected) : null,
        'aria-label': `${isTransfer ? '转账' : isIncome ? '收入' : '支出'} ${title}${meta.length ? `，${meta.join('，')}` : ''}${tags.length ? `，标签：${tags.join('、')}` : ''}，${amountText}`,
        // 备注最多两行（见 .record-title），超长部分用 title 展示完整内容
        title,
        onclick: activate,
        // 键盘可达：Enter / 空格 等同于点击
        onkeydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            activate();
          }
        },
      },
      editing ? recordCheck(record, selected, title) : null,
      iconWrap,
      h(
        'div',
        { class: 'record-main' },
        h('div', { class: 'record-title' }, title),
        meta.length ? h('div', { class: 'record-meta' }, meta.join(' · ')) : null,
        tags.length
          ? h('div', { class: 'record-tags', 'data-testid': 'record-tags' }, tags.map((tag) => h('span', { class: 'record-tag', 'data-testid': 'record-tag', 'data-tag': tag }, tag)))
          : null,
      ),
      h('span', { class: `record-amount${isIncome ? ' income' : ''}${isTransfer ? ' transfer' : ''}`, 'data-testid': 'record-amount' }, amountText),
    );
  }

  // 编辑模式下每行左侧的复选框：46×46 的按钮（role = checkbox），勾选态由 CSS 画（.record-check）。
  // 自己不挂点击处理：点它产生的 click 冒泡到所在行，由行的 onclick 统一切换选中，避免同一次点击切换两次
  function recordCheck(record, checked, title) {
    return h('button', {
      class: 'record-check',
      type: 'button',
      role: 'checkbox',
      'data-testid': 'record-check',
      'data-id': record.id,
      'aria-checked': String(checked),
      'aria-label': `选择 ${title}`,
      tabindex: '-1',
    });
  }

  // 空状态：插画 + 说明 + “去记一笔”；
  // 是搜索 / 筛选导致没有结果时，额外给出“清除搜索和筛选”；浏览的不是本月时，额外给出“回到本月”
  function emptyState() {
    const narrowed = state.keyword.trim() !== '' || countConditions(state.filter) > 0 || state.filter.sort !== 'date-desc';
    const art = h('div', { class: 'empty-art', 'aria-hidden': 'true' });
    art.innerHTML = [
      '<svg viewBox="0 0 200 140" width="200" height="140" focusable="false">',
      '<defs>',
      '<linearGradient id="list-empty-band" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#a855f7"/></linearGradient>',
      '<linearGradient id="list-empty-coin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#34d399"/><stop offset="1" stop-color="#16a34a"/></linearGradient>',
      '</defs>',
      '<ellipse cx="100" cy="112" rx="80" ry="20" fill="var(--primary-soft)"/>',
      '<g class="art-float">',
      '<rect x="50" y="28" width="100" height="78" rx="18" fill="var(--surface)" stroke="var(--border)" stroke-width="1.5"/>',
      '<path d="M50 46a18 18 0 0 1 18-18h64a18 18 0 0 1 18 18v10H50z" fill="url(#list-empty-band)"/>',
      '<circle cx="64" cy="42" r="5" fill="#ffffff" fill-opacity="0.85"/>',
      '<rect x="62" y="70" width="44" height="7" rx="3.5" fill="var(--border)"/>',
      '<rect x="62" y="86" width="62" height="7" rx="3.5" fill="var(--border)"/>',
      '</g>',
      '<g class="art-coin">',
      '<circle cx="150" cy="94" r="23" fill="url(#list-empty-coin)"/>',
      '<circle cx="150" cy="94" r="23" fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2"/>',
      '<text x="150" y="102" text-anchor="middle" font-size="24" font-weight="700" fill="#ffffff">¥</text>',
      '</g>',
      `<path class="art-spark" d="${starPath(44, 76, 7)}" fill="var(--primary)"/>`,
      `<path class="art-spark art-spark-2" d="${starPath(166, 44, 5)}" fill="var(--primary)"/>`,
      `<path class="art-spark art-spark-3" d="${starPath(112, 14, 4)}" fill="var(--primary)"/>`,
      '</svg>',
    ].join('');
    return h(
      'div',
      { class: 'empty list-empty', 'data-testid': 'empty' },
      art,
      h('h2', { class: 'empty-title' }, narrowed ? '没有找到匹配的记录' : '这个月还没有记账'),
      h('p', { class: 'empty-text' }, narrowed ? '换个关键词，或清除筛选条件再试试' : '记下第一笔，看看这个月都花在了哪里'),
      h(
        'div',
        { class: 'empty-actions' },
        h('a', { class: 'btn btn-primary', href: '#/add', 'data-testid': 'empty-cta' }, iconEl('plus', { size: 20 }), '去记一笔'),
        narrowed
          ? h(
              'button',
              {
                class: 'btn btn-ghost',
                type: 'button',
                'data-testid': 'empty-clear',
                onclick: () => resetNarrowing(),
              },
              '清除搜索和筛选',
            )
          : null,
        !narrowed && !isCurrentMonth()
          ? h(
              'button',
              { class: 'btn btn-ghost', type: 'button', 'data-testid': 'month-today', onclick: () => jumpToCurrent() },
              iconEl('calendar', { size: 18 }),
              '回到本月',
            )
          : null,
      ),
    );
  }

  // 清空搜索词与筛选条件（空状态里的“清除搜索和筛选”）
  function resetNarrowing() {
    state.keyword = '';
    searchEl.value = '';
    state.filter = emptyFilter();
    syncSearchClear();
    refresh();
  }

  // ---------- 查看方式 / 日历视图（T-226） ----------

  // 切换查看方式：日历模式下没有编辑模式与批量操作（退出编辑并清空选中）；头卡与列表隐藏，显示日历与当日明细面板
  function setView(view) {
    const next = view === 'calendar' ? 'calendar' : 'list';
    if (state.view === next) return;
    state.view = next;
    lastViewMode = next;
    // 进入日历时默认选中今天（不在本月时先不选中任何一天）
    state.selectedDate = next === 'calendar' && isCurrentMonth() ? today : null;
    if (next === 'calendar') setEditingState(false);
    applyView();
    if (window.scrollY > 0) window.scrollTo(0, 0);
    refresh({ animate: true });
  }

  // 按当前查看方式显示 / 隐藏：头卡、编辑开关、记录列表只在列表模式；日历与当日面板只在日历模式
  function applyView() {
    const calendar = state.view === 'calendar';
    listModeButton.setAttribute('aria-pressed', String(!calendar));
    calendarModeButton.setAttribute('aria-pressed', String(calendar));
    heroEl.hidden = calendar;
    editButton.hidden = calendar;
    listEl.hidden = calendar;
    calendarEl.hidden = !calendar;
    panelEl.hidden = !calendar;
  }

  // 重建日历：当月支出合计 + 周标题 + 当月每一天一格（前后用相邻月份的日期补齐整行），然后是当日明细面板。
  // 格子的 data-total 是当天支出合计（分）：只算支出，收入与转账不计。搜索与筛选同样作用于日历与面板（与列表一致）
  function renderCalendar(visible, ym, currency, animate) {
    clear(calendarEl);
    const cells = calendarCells(ym.year, ym.month, today);
    gridDates = new Set(cells.map((cell) => cell.date));
    // 日期 → 该日的记录；补位格子所在的相邻月份也要取记录（同样经过搜索与筛选）
    const byDate = new Map();
    const collect = (records) => {
      for (const record of records) {
        const list = byDate.get(record.date);
        if (list) list.push(record);
        else byDate.set(record.date, [record]);
      }
    };
    collect(visible);
    const fetched = new Set([`${ym.year}-${pad2(ym.month)}`]);
    for (const cell of cells) {
      const key = cell.date.slice(0, 7);
      if (cell.inMonth || fetched.has(key)) continue;
      fetched.add(key);
      collect(applyFilter(store.listRecords({ year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)), keyword: state.keyword }), state.filter));
    }
    recordsByDate = byDate;
    // 当月的每日支出与当月支出合计（dailySeries 只统计支出；收入与转账不计入）
    const totals = new Map();
    let monthTotal = 0;
    let daysWithExpense = 0;
    for (const item of dailySeries(visible, { year: ym.year, month: ym.month, kind: 'expense' })) {
      totals.set(item.date, item.total);
      monthTotal += item.total;
      if (item.total > 0) daysWithExpense += 1;
    }
    // 补位的相邻月份日期：直接从该日的记录里累加支出
    for (const cell of cells) {
      if (totals.has(cell.date)) continue;
      let total = 0;
      for (const record of byDate.get(cell.date) || []) {
        if (record.kind === 'expense') total += record.amountCents;
      }
      totals.set(cell.date, total);
    }
    const narrowed = countConditions(state.filter) > 0;
    calendarEl.appendChild(
      h(
        'section',
        { class: `card calendar${animate ? ' is-in' : ''}`, 'data-testid': 'calendar', 'aria-label': `${monthLabel(ym.year, ym.month)}日历` },
        h(
          'div',
          { class: 'cal-head' },
          h(
            'div',
            { class: 'cal-total' },
            h('span', { class: 'cal-total-label' }, `${narrowed ? '筛选后' : isCurrentMonth() ? '本月' : `${ym.month}月`}支出`),
            h('span', { class: 'cal-total-value', 'data-testid': 'calendar-total' }, formatMoney(monthTotal, currency)),
          ),
          h('span', { class: 'cal-days' }, daysWithExpense ? `${daysWithExpense} 天有支出` : `${isCurrentMonth() ? '本' : '这个'}月还没有支出`),
        ),
        h('div', { class: 'cal-weekdays', 'aria-hidden': 'true' }, ...CAL_WEEKDAYS.map((name, index) => h('span', { class: `cal-weekday${index >= 5 ? ' is-weekend' : ''}` }, name))),
        h('div', { class: 'cal-grid' }, ...cells.map((cell) => calendarCell(cell, totals.get(cell.date) || 0))),
      ),
    );
    renderDayPanel(currency, animate);
  }

  // 一个日历格子：整格是按钮（≥ 44×44），里面是日期数字与当天的支出金额（没有支出时不显示金额）
  function calendarCell(cell, total) {
    const selected = state.selectedDate === cell.date;
    const parts = dateParts(cell.date, today);
    const amountText = total > 0 ? compactAmount(total) : '';
    return h(
      'button',
      {
        type: 'button',
        class: `cal-day${cell.inMonth ? '' : ' is-outside'}${cell.isToday ? ' is-today' : ''}${selected ? ' is-selected' : ''}`,
        'data-testid': 'calendar-day',
        'data-date': cell.date,
        'data-total': String(total),
        'aria-pressed': String(selected),
        'aria-current': cell.isToday ? 'date' : null,
        'aria-label': `${parts.short}${parts.weekday ? ` ${parts.weekday}` : ''}，${total > 0 ? `支出 ${formatAmount(total)}` : '没有支出'}${cell.isToday ? '，今天' : ''}`,
        onclick: () => selectDate(cell.date),
      },
      h('span', { class: 'cal-day-num' }, String(cell.day)),
      amountText ? h('span', { class: `cal-day-amount${amountText.length > 6 ? ' is-long' : ''}` }, amountText) : null,
    );
  }

  // 点某一天：日历不重建，只移动选中态并重建当日明细面板，再把面板滚到可见处
  function selectDate(date) {
    // 滑动切换月份后，旧格子的点击可能晚到：不在当前格子里的日期忽略
    if (!gridDates.has(date)) return;
    if (state.selectedDate !== date) {
      state.selectedDate = date;
      for (const cell of calendarEl.querySelectorAll('[data-testid="calendar-day"]')) {
        const selected = cell.getAttribute('data-date') === date;
        cell.classList.toggle('is-selected', selected);
        cell.setAttribute('aria-pressed', String(selected));
      }
      renderDayPanel(ctx.settings().currency || '¥', true);
    }
    scrollPanelIntoView();
  }

  // 当日明细面板：标题（M月DD日 · 周几 · N 笔）+ 右侧当日支 / 收合计，下面是该日的记录行卡片；没有记录时是紧凑的空状态。
  // 日期补零为两位（契约 tests/t226.mjs 用 includes('01') 判断标题里有日期）
  function renderDayPanel(currency, animate) {
    clear(panelEl);
    const date = state.selectedDate;
    if (!date) return;
    const records = recordsByDate.get(date) || [];
    const parts = dateParts(date, today);
    let expense = 0;
    let income = 0;
    // 当日合计只算支出与收入；转账不是收支，不计入
    for (const record of records) {
      if (record.kind === 'expense') expense += record.amountCents;
      else if (record.kind === 'income') income += record.amountCents;
    }
    const totals = [];
    if (expense > 0) totals.push(h('span', { class: 'out' }, `支 ${formatMoney(expense, currency)}`));
    if (income > 0) totals.push(h('span', { class: 'in' }, `收 ${formatMoney(income, currency)}`));
    const title = h(
      'h2',
      { class: 'day-panel-title', 'data-testid': 'day-panel-title' },
      h('span', { class: 'day-panel-date' }, `${Number(date.slice(5, 7))}月${date.slice(8, 10)}日`),
      h('span', { class: 'day-panel-sub' }, `${parts.isToday ? '今天' : parts.weekday} · ${records.length ? `${records.length} 笔` : '没有记录'}`),
    );
    const narrowed = state.keyword.trim() !== '' || countConditions(state.filter) > 0;
    const seq = { index: 0 };
    const body = records.length
      ? h('div', { class: 'card list-card' }, ...records.map((record) => recordRow(record, categoryMap(), currency, animate, seq, false)))
      : h(
          'div',
          { class: 'empty day-panel-empty', 'data-testid': 'empty' },
          iconEl('calendar', { size: 32 }),
          h('p', { class: 'empty-text' }, narrowed ? '这一天没有符合条件的记录' : '这一天还没有记账'),
          narrowed
            ? h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'empty-clear', onclick: () => resetNarrowing() }, '清除搜索和筛选')
            : h('a', { class: 'btn btn-primary', href: '#/add' }, iconEl('plus', { size: 20 }), '去记一笔'),
        );
    panelEl.appendChild(
      h(
        'section',
        { class: `day-panel${animate ? ' is-in' : ''}`, 'data-testid': 'day-panel', 'data-date': date, 'aria-label': `${parts.short}的记录` },
        h('div', { class: 'day-panel-head' }, title, totals.length ? h('span', { class: 'day-total' }, ...totals.flatMap((node, index) => (index ? [' · ', node] : [node]))) : null),
        body,
      ),
    );
  }

  // 把当日明细面板滚到可见处（上下留出吸顶的月份栏与底部 Tab 栏，见 .day-panel 的 scroll-margin）；
  // 面板已经完整可见时不滚动
  function scrollPanelIntoView() {
    const panel = panelEl.firstElementChild;
    if (!panel || typeof panel.scrollIntoView !== 'function') return;
    panel.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  // ---------- 筛选弹层 ----------

  // 弹层里的草稿：点“应用”才写回 state.filter；“重置”清空草稿；点遮罩 / 返回键 / Esc 直接放弃
  function openFilterSheet() {
    if (sheet) return;
    const draft = emptyFilter();
    Object.assign(draft, state.filter);
    const currency = ctx.settings().currency || '¥';
    const categories = ctx.categories();
    // 已隐藏的分类不再出现在筛选项里，但若它正是当前选中的条件则保留
    const visibleCategories = categories.filter((category) => !category.hidden || category.id === draft.categoryId);
    const accounts = Array.from(new Set(store.getAccounts().map((account) => account.name).filter(Boolean)));
    const titleId = `qingji-filter-title-${(dialogSeq += 1)}`;
    let modal = null;
    let closing = false;
    let finished = false;

    const countEl = h('p', { class: 'sheet-sub', 'data-testid': 'filter-count', 'aria-live': 'polite' });
    const minEl = h('input', { type: 'text', inputmode: 'decimal', 'data-testid': 'filter-min', placeholder: '最低', 'aria-label': '最低金额', autocomplete: 'off', value: draft.min !== null && draft.min !== undefined ? formatAmount(draft.min) : '', oninput: () => sync() });
    const maxEl = h('input', { type: 'text', inputmode: 'decimal', 'data-testid': 'filter-max', placeholder: '最高', 'aria-label': '最高金额', autocomplete: 'off', value: draft.max !== null && draft.max !== undefined ? formatAmount(draft.max) : '', oninput: () => sync() });
    const rangeHint = h('p', { class: 'range-hint', 'aria-live': 'polite' });

    const kindChips = Object.keys(KINDS).map((value) =>
      h('button', { class: 'chip sheet-chip', type: 'button', 'data-testid': 'filter-kind', 'data-value': value, 'aria-pressed': 'false', onclick: () => setKind(value) }, KINDS[value]),
    );
    // 点某个分类：再点一次取消；分类自带收支类型，选分类时类型随之切换（“全部”只清除分类）
    const categoryChips = [
      h('button', { class: 'chip sheet-chip', type: 'button', 'data-testid': 'filter-category', 'data-id': '', 'aria-pressed': 'false', onclick: () => setCategory('') }, '全部分类'),
      ...visibleCategories.map((category) =>
        h(
          'button',
          { class: 'chip sheet-chip', type: 'button', 'data-testid': 'filter-category', 'data-id': category.id, 'aria-pressed': 'false', onclick: () => setCategory(category.id) },
          iconEl(categoryIconName(category), { size: 18 }),
          category.name,
        ),
      ),
    ];
    const accountChips = [
      h('button', { class: 'chip sheet-chip', type: 'button', 'data-testid': 'filter-account', 'data-id': '', 'aria-pressed': 'false', onclick: () => setAccount('') }, '全部账户'),
      ...accounts.map((name) =>
        h('button', { class: 'chip sheet-chip', type: 'button', 'data-testid': 'filter-account', 'data-id': name, 'aria-pressed': 'false', onclick: () => setAccount(name) }, iconEl(ACCOUNT_ICONS[name] || 'wallet', { size: 18 }), name),
      ),
    ];
    const sortButtons = Object.keys(SORTS).map((value) =>
      h(
        'button',
        { type: 'button', 'data-testid': 'filter-sort', 'data-value': value, 'aria-pressed': String(value === draft.sort), onclick: () => setSort(value) },
        h('span', { class: 'seg-main' }, SORTS[value].main),
        h('span', { class: 'seg-sub' }, SORTS[value].sub),
      ),
    );
    const applyCountEl = h('span', { class: 'apply-count' });
    const applyButton = h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'filter-apply' }, h('span', null, '查看结果'), applyCountEl);

    function setKind(value) {
      draft.kind = value;
      sync();
    }

    function setCategory(id) {
      draft.categoryId = draft.categoryId === id ? '' : id;
      const category = categories.find((item) => item.id === draft.categoryId);
      if (category && (category.kind === 'expense' || category.kind === 'income')) draft.kind = category.kind;
      sync();
    }

    function setAccount(name) {
      draft.account = draft.account === name ? '' : name;
      sync();
    }

    function setSort(value) {
      draft.sort = value;
      sync();
    }

    // 读取金额区间：留空为不限；格式不正确或最低高于最高时给出提示，条件按留空处理
    function readRange() {
      const minText = minEl.value.trim();
      const maxText = maxEl.value.trim();
      let min = minText === '' ? null : parseAmount(minText);
      let max = maxText === '' ? null : parseAmount(maxText);
      let hint = '';
      if ((minText !== '' && min === null) || (maxText !== '' && max === null)) {
        hint = '金额格式不正确，这一项暂不生效';
      } else if (min !== null && max !== null && min > max) {
        hint = '最低金额高于最高金额，这一项暂不生效';
        min = null;
        max = null;
      }
      return { min, max, hint };
    }

    // 把草稿状态写回各个控件，并更新“符合条件 N 笔”
    function sync() {
      for (const chip of kindChips) chip.setAttribute('aria-pressed', String(chip.getAttribute('data-value') === draft.kind));
      for (const chip of categoryChips) chip.setAttribute('aria-pressed', String((chip.getAttribute('data-id') || '') === draft.categoryId));
      for (const chip of accountChips) chip.setAttribute('aria-pressed', String((chip.getAttribute('data-id') || '') === draft.account));
      for (const button of sortButtons) button.setAttribute('aria-pressed', String(button.getAttribute('data-value') === draft.sort));
      const range = readRange();
      draft.min = range.min;
      draft.max = range.max;
      rangeHint.textContent = range.hint;
      const count = applyFilter(store.listRecords({ year: state.year, month: state.month, keyword: state.keyword }), draft).length;
      countEl.textContent = count ? `符合条件 ${count} 笔` : '没有符合条件的记录';
      applyCountEl.textContent = `${count} 笔`;
    }

    function reset() {
      Object.assign(draft, emptyFilter());
      minEl.value = '';
      maxEl.value = '';
      sync();
    }

    // 关闭弹层：先播放滑出动画，再走 modal.close()（history.back() → popstate → 移除 DOM）。
    // applied 为真（点了“查看结果”）时立刻按新条件重建列表，弹层在已经更新的列表上滑出，不用等动画结束
    function closeSheet(applied) {
      if (closing) return;
      closing = true;
      if (applied) refresh({ animate: true });
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(sheetTimer);
        modal.close();
      };
      if (reducedMotion()) {
        finish();
        return;
      }
      modal.el.classList.add('is-closing');
      modal.backdrop.classList.add('is-closing');
      // animationend 会冒泡：只认面板自己的 sheet-out，忽略仍在进行的 sheet-in 与子元素的动画
      modal.el.addEventListener('animationend', (event) => {
        if (event.target === modal.el && event.animationName === 'sheet-out') finish();
      });
      sheetTimer = window.setTimeout(finish, SHEET_OUT_MS + 40);
    }

    const rangeField = (placeholder, input) => h('label', { class: 'range-field' }, h('span', { class: 'range-currency', 'aria-hidden': 'true' }, currency), input);
    const section = (legend, ...children) => h('fieldset', { class: 'sheet-section' }, h('legend', { class: 'sheet-legend' }, legend), ...children);
    const form = h(
      'form',
      {
        class: 'sheet-form',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          sync();
          state.filter = { ...draft };
          closeSheet(true);
        },
      },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '筛选与排序'), countEl),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'filter-close', 'aria-label': '关闭筛选', onclick: () => closeSheet() }, iconEl('close', { size: 22 })),
      ),
      h(
        'div',
        { class: 'sheet-scroll' },
        section('类型', h('div', { class: 'chip-wrap' }, ...kindChips)),
        section('分类', h('div', { class: 'chip-wrap' }, ...categoryChips)),
        section('账户', h('div', { class: 'chip-wrap' }, ...accountChips)),
        section('金额区间', h('div', { class: 'range-row' }, rangeField('最低', minEl), h('span', { class: 'range-dash', 'aria-hidden': 'true' }, '—'), rangeField('最高', maxEl)), rangeHint),
        section('排序', h('div', { class: 'segmented sort-seg', role: 'group', 'aria-label': '排序方式' }, ...sortButtons)),
      ),
      h(
        'div',
        { class: 'sheet-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'filter-reset', onclick: () => reset() }, iconEl('repeat', { size: 18 }), '重置'),
        applyButton,
      ),
    );

    // 复用 openModal：遮罩、历史条目（返回键只关弹层）、关闭后移除 DOM、路由切换时的历史清理都由它负责；
    // 面板换成底部滑入的 .sheet，点遮罩的关闭改为带滑出动画的 closeSheet()
    modal = openModal(form, {
      attrs: { class: 'sheet filter-sheet', 'data-testid': 'filter-sheet', 'aria-labelledby': titleId },
      closeOnBackdrop: false,
      onClose: () => {
        sheet = null;
        window.clearTimeout(sheetTimer);
      },
    });
    sheet = modal;
    modal.backdrop.classList.add('sheet-backdrop');
    modal.backdrop.addEventListener('click', (event) => {
      if (event.target === modal.backdrop) closeSheet();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
      }
    });
    sync();
  }

  // ---------- 编辑模式 / 批量操作 ----------

  // 只改编辑模式的状态（选中清空、开关按钮同步），不重建列表；切换到日历视图时直接调用它
  function setEditingState(on) {
    batch.editing = Boolean(on);
    batch.selected.clear();
    editButton.setAttribute('aria-pressed', String(batch.editing));
    editButton.setAttribute('aria-label', batch.editing ? '退出编辑' : '编辑');
  }

  // 进入 / 退出编辑模式：总是清空选中；列表重建后每行左侧出现 / 消失复选框
  function setEditing(on) {
    setEditingState(on);
    refresh();
  }

  // 切换一行的选中态：只改这一行的样式与复选框状态，不重建列表
  function toggleSelected(id) {
    if (batch.selected.has(id)) batch.selected.delete(id);
    else batch.selected.add(id);
    const selected = batch.selected.has(id);
    for (const row of listEl.querySelectorAll('[data-testid="record-row"]')) {
      if (row.getAttribute('data-id') !== id) continue;
      row.classList.toggle('is-selected', selected);
      row.setAttribute('aria-pressed', String(selected));
      const check = row.querySelector('[data-testid="record-check"]');
      if (check) check.setAttribute('aria-checked', String(selected));
    }
    syncBatch();
  }

  // 批量操作条：编辑模式且至少选中一行时显示；body 上的 has-batch-bar 让 toast 抬到操作条上方
  function syncBatch() {
    const count = batch.selected.size;
    const shown = batch.editing && count > 0;
    batchBar.hidden = !shown;
    batchCountEl.textContent = `已选 ${count} 笔`;
    document.body.classList.toggle('has-batch-bar', shown);
  }

  // 批量改分类：底部弹层列出全部现有分类（按支出 / 收入分组，含已隐藏的分类）；点选后立即写回并关闭弹层
  function openBatchCategorySheet() {
    if (sheet) return;
    const ids = Array.from(batch.selected);
    if (!ids.length) return;
    const titleId = `qingji-batch-category-title-${(dialogSeq += 1)}`;
    let modal = null;
    let closing = false;
    let finished = false;
    const groups = [
      { kind: 'expense', label: '支出' },
      { kind: 'income', label: '收入' },
    ];
    const sections = groups
      .map((group) => {
        const items = ctx.categories().filter((category) => category.kind === group.kind);
        if (!items.length) return null;
        return h(
          'fieldset',
          { class: 'sheet-section' },
          h('legend', { class: 'sheet-legend' }, group.label),
          h(
            'div',
            { class: 'chip-wrap' },
            ...items.map((category) =>
              h(
                'button',
                { class: 'chip sheet-chip', type: 'button', 'data-testid': 'batch-category-option', 'data-id': category.id, onclick: () => pick(category) },
                iconEl(categoryIconName(category), { size: 18 }),
                category.name,
              ),
            ),
          ),
        );
      })
      .filter(Boolean);

    // 先同步改数据，再关弹层：弹层一消失，store 与列表就都已是新值
    function pick(category) {
      applyBatchCategory(ids, category);
      closeSheet();
    }

    // 关闭弹层：先播放滑出动画，再走 modal.close()（history.back() → popstate → 移除 DOM），与筛选弹层一致
    function closeSheet() {
      if (closing) return;
      closing = true;
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(sheetTimer);
        modal.close();
      };
      if (reducedMotion()) {
        finish();
        return;
      }
      modal.el.classList.add('is-closing');
      modal.backdrop.classList.add('is-closing');
      // animationend 会冒泡：只认面板自己的 sheet-out
      modal.el.addEventListener('animationend', (event) => {
        if (event.target === modal.el && event.animationName === 'sheet-out') finish();
      });
      sheetTimer = window.setTimeout(finish, SHEET_OUT_MS + 40);
    }

    const form = h(
      'form',
      {
        class: 'sheet-form',
        novalidate: true,
        onsubmit: (event) => event.preventDefault(),
      },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '改分类'), h('p', { class: 'sheet-sub' }, `已选 ${ids.length} 笔，选一个分类`)),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'batch-category-close', 'aria-label': '关闭', onclick: () => closeSheet() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, ...sections),
    );

    modal = openModal(form, {
      attrs: { class: 'sheet batch-sheet', 'data-testid': 'batch-category-sheet', 'aria-labelledby': titleId },
      closeOnBackdrop: false,
      onClose: () => {
        sheet = null;
        window.clearTimeout(sheetTimer);
      },
    });
    sheet = modal;
    modal.backdrop.classList.add('sheet-backdrop');
    modal.backdrop.addEventListener('click', (event) => {
      if (event.target === modal.backdrop) closeSheet();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
      }
    });
  }

  // 把选中的记录改为某个分类：转账没有分类、记录类型与分类类型不一致的记录改不了，这些跳过并在提示里说明。
  // 完成后清空选中、重建列表，仍留在编辑模式
  function applyBatchCategory(ids, category) {
    let changed = 0;
    let skipped = 0;
    for (const id of ids) {
      const record = store.getRecord(id);
      if (!record || record.kind === 'transfer' || record.kind !== category.kind) {
        skipped += 1;
        continue;
      }
      try {
        store.updateRecord(id, { categoryId: category.id });
        changed += 1;
      } catch {
        skipped += 1;
      }
    }
    batch.selected.clear();
    refresh();
    ctx.toast(skipped ? `已把 ${changed} 笔改为“${category.name}”，${skipped} 笔类型不符未改` : `已把 ${changed} 笔改为“${category.name}”`);
  }

  // 批量删除：确认后逐条软删除（进回收站，可在设置页恢复）；完成后清空选中、重建列表，仍留在编辑模式
  async function batchDelete() {
    const ids = Array.from(batch.selected);
    if (!ids.length) return;
    const ok = await ctx.confirm({ title: `删除选中的 ${ids.length} 笔记录？`, message: '删除后进入回收站，30 天内可在设置页恢复', confirmText: '删除', danger: true });
    if (!ok) return;
    let deleted = 0;
    for (const id of ids) {
      try {
        if (store.deleteRecord(id)) deleted += 1;
      } catch {
        // 单条失败不影响其余记录
      }
    }
    batch.selected.clear();
    refresh();
    ctx.toast(deleted ? `已删除 ${deleted} 笔，可在回收站恢复` : '删除失败，请重试');
  }

  // ---------- 编辑对话框 ----------

  const field = (label, id, control) => h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), control);

  function openEditor(id) {
    const record = store.getRecord(id);
    // 记录已不存在（例如刚被删除）：刷新列表即可
    if (!record) {
      refresh();
      return;
    }
    const categories = ctx.categories();
    const currency = ctx.settings().currency || '¥';
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-edit-title-${seq}`, amount: `qingji-edit-amount-${seq}`, category: `qingji-edit-category-${seq}`, note: `qingji-edit-note-${seq}`, tags: `qingji-edit-tags-${seq}`, account: `qingji-edit-account-${seq}`, to: `qingji-edit-to-${seq}`, date: `qingji-edit-date-${seq}` };
    // 对话框内的编辑状态；picked 记住每种收支类型下选中的分类，来回切换类型时不丢失；account / toAccount 为转出 / 转入账户
    const edit = {
      kind: record.kind,
      categoryId: record.categoryId,
      account: record.account,
      toAccount: typeof record.toAccount === 'string' ? record.toAccount : '',
      date: record.date,
    };
    const picked = { expense: record.kind === 'expense' ? record.categoryId : '', income: record.kind === 'income' ? record.categoryId : '' };

    const kindButtons = {
      expense: h('button', { type: 'button', 'data-testid': 'edit-kind-expense', 'aria-pressed': String(record.kind === 'expense'), onclick: () => setKind('expense') }, '支出'),
      income: h('button', { type: 'button', 'data-testid': 'edit-kind-income', 'aria-pressed': String(record.kind === 'income'), onclick: () => setKind('income') }, '收入'),
      transfer: h('button', { type: 'button', 'data-testid': 'edit-kind-transfer', 'aria-pressed': String(record.kind === 'transfer'), onclick: () => setKind('transfer') }, '转账'),
    };
    const amountEl = h('input', { type: 'text', inputmode: 'decimal', 'data-testid': 'edit-amount', id: ids.amount, value: formatAmount(record.amountCents), autocomplete: 'off', enterkeyhint: 'done' });
    // 分类 / 账户 / 转入账户：应用内选择面板（picker-sheet）代替原生下拉；当前值统一放在 edit 里，触发按钮的 data-value 与文案随状态同步
    const categoryEl = pickerTrigger({
      id: ids.category,
      testId: 'edit-category',
      value: edit.categoryId,
      label: '',
      ariaLabel: '分类',
      onClick: () =>
        openPicker({
          title: '选择分类',
          options: categoryPickerOptions(),
          value: edit.categoryId,
          onPick: (value) => {
            edit.categoryId = value;
            picked[edit.kind] = value;
            syncCategoryTrigger();
          },
        }),
    });
    const noteEl = h('input', { type: 'text', 'data-testid': 'edit-note', id: ids.note, value: record.note || '', maxlength: NOTE_MAX_LENGTH, placeholder: '备注（可选）', autocomplete: 'off', enterkeyhint: 'done' });
    // 账户（转账时为转出账户）：选项随类型变化（见 renderAccountOptions），所以不在这里写死
    const accountEl = pickerTrigger({
      id: ids.account,
      testId: 'edit-account',
      value: edit.account,
      label: '',
      ariaLabel: '账户',
      onClick: () =>
        openPicker({
          title: edit.kind === 'transfer' ? '选择转出账户' : '选择账户',
          options: accountPickerOptions(edit.kind === 'transfer'),
          value: edit.account,
          onPick: (value) => {
            edit.account = value;
            syncAccountTrigger();
            hideError();
          },
        }),
    });
    // 转入账户：只在转账类型下显示
    const toEl = pickerTrigger({
      id: ids.to,
      testId: 'edit-to',
      value: edit.toAccount,
      label: '',
      ariaLabel: '转入账户',
      onClick: () =>
        openPicker({
          title: '选择转入账户',
          options: ACCOUNTS.map((name) => ({ value: name, label: name })),
          value: edit.toAccount,
          onPick: (value) => {
            edit.toAccount = value;
            syncToTrigger();
            hideError();
          },
        }),
    });
    // 日期：应用内日期选择器（T-235）；当前值放在 edit.date，选中后同步触发按钮并清掉旧的校验提示
    const dateEl = pickerTrigger({
      id: ids.date,
      testId: 'edit-date',
      value: edit.date,
      label: formatDateText(edit.date),
      ariaLabel: '日期',
      onClick: () =>
        openDatePicker({
          title: '选择日期',
          value: edit.date,
          onPick: (value) => {
            if (value) edit.date = value;
            syncDateTrigger();
            hideError();
          },
        }),
    });
    for (const control of [amountEl, noteEl]) control.addEventListener('input', hideError);
    // 标签（T-225）：输入框 + “添加”按钮，下面是标签 chip（点一下移除）。回车或点“添加”把输入框里的文字加为标签；
    // 保存时输入框里还没确认的文字也会加进去，所以“输入 → 直接保存”同样有效
    const editTags = Array.isArray(record.tags) ? [...record.tags] : [];
    const tagInputEl = h('input', { type: 'text', 'data-testid': 'edit-tags', id: ids.tags, placeholder: '添加标签，回车确认', maxlength: 40, autocomplete: 'off', enterkeyhint: 'done' });
    const tagAddButton = h('button', { class: 'tag-add', type: 'button', 'data-testid': 'edit-tag-add', onclick: () => commitTagInput() }, '添加');
    const tagChipRow = h('div', { class: 'tag-chips', role: 'group', 'aria-label': '已添加的标签', hidden: true });
    tagInputEl.addEventListener('input', hideError);
    tagInputEl.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      // 回车不提交表单，而是把输入框里的文字加为标签
      event.preventDefault();
      commitTagInput();
    });

    // 校验 / 保存失败的提示：显示在按钮上方的行内提示（edit-error），并同时 toast 一份
    const errorEl = h('p', { class: 'edit-error', 'data-testid': 'edit-error', role: 'alert', hidden: true });
    function showError(message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
      ctx.toast(message);
    }
    function hideError() {
      if (errorEl.hidden) return;
      errorEl.hidden = true;
      errorEl.textContent = '';
    }

    // 画出标签 chip；没有标签时整行隐藏
    function renderEditTags() {
      clear(tagChipRow);
      for (const tag of editTags) {
        tagChipRow.appendChild(
          h(
            'button',
            {
              class: 'chip tag-chip',
              type: 'button',
              'data-testid': 'tag-chip',
              'data-tag': tag,
              title: '点击移除',
              'aria-label': `移除标签 ${tag}`,
              onclick: () => {
                editTags.splice(editTags.indexOf(tag), 1);
                renderEditTags();
                hideError();
              },
            },
            h('span', { class: 'tag-name' }, tag),
            h('span', { class: 'tag-x', 'aria-hidden': 'true' }, '×'),
          ),
        );
      }
      tagChipRow.hidden = editTags.length === 0;
    }

    // 把输入框里的文字加为标签（按空格 / 逗号拆分，重复的跳过）。不合法（超过 6 个或单个超过 10 个字）时
    // 在 edit-error 里提示并保留输入的文字，返回 false
    function commitTagInput() {
      const names = parseTagInput(tagInputEl.value);
      for (const name of names) {
        if (editTags.includes(name)) continue;
        const error = validateTags([...editTags, name]);
        if (error) {
          showError(error);
          renderEditTags();
          return false;
        }
        editTags.push(name);
      }
      tagInputEl.value = '';
      renderEditTags();
      return true;
    }

    // 某种收支类型下的可选分类：同类型且未隐藏；记录自己的分类若已隐藏也要保留为选项
    function categoryOptions(kind, preferredId) {
      const list = categories.filter((category) => category.kind === kind && !category.hidden);
      if (preferredId === record.categoryId && !list.some((category) => category.id === preferredId)) {
        const own = categories.find((category) => category.id === preferredId && category.kind === kind);
        if (own) list.push(own);
      }
      return list;
    }

    // 触发按钮的文案：当前分类名 / 账户名；没有可选分类时显示“没有可选分类”（与旧下拉的占位选项一致）
    function syncCategoryTrigger() {
      const found = categories.find((category) => category.id === edit.categoryId);
      setPickerTrigger(categoryEl, edit.categoryId, found ? found.name : '没有可选分类');
    }

    function syncAccountTrigger() {
      setPickerTrigger(accountEl, edit.account, edit.account || '未指定账户');
    }

    function syncToTrigger() {
      setPickerTrigger(toEl, edit.toAccount, edit.toAccount);
    }

    function syncDateTrigger() {
      setPickerTrigger(dateEl, edit.date, formatDateText(edit.date));
    }

    // 分类选择面板的选项：只放分类名（分类数据里的 emoji 字段不渲染到页面上）；一个都没有时给出与旧下拉一致的占位项
    function categoryPickerOptions() {
      const list = categoryOptions(edit.kind, edit.categoryId);
      return list.length ? list.map((category) => ({ value: category.id, label: category.name })) : [{ value: '', label: '没有可选分类' }];
    }

    // 账户选择面板的选项：转账必须选转出账户（没有“未指定账户”），其他类型可保留空账户（显示“未指定账户”）
    function accountPickerOptions(transfer) {
      const list = transfer ? [...ACCOUNTS] : ['', ...ACCOUNTS];
      return list.map((name) => ({ value: name, label: name === '' ? '未指定账户' : name }));
    }

    // 选项只放分类名；之前的选择仍然有效则保留，否则取第一个可选分类
    function renderCategoryOptions() {
      const options = categoryOptions(edit.kind, edit.categoryId);
      if (!options.some((category) => category.id === edit.categoryId)) edit.categoryId = options.length ? options[0].id : '';
      picked[edit.kind] = edit.categoryId;
      syncCategoryTrigger();
    }

    // 原来的账户不在选项里时，转账取第一个账户、其他类型按空账户（触发按钮显示“未指定账户”）
    function renderAccountOptions() {
      const transfer = edit.kind === 'transfer';
      edit.account = ACCOUNTS.includes(edit.account) ? edit.account : transfer ? ACCOUNTS[0] : '';
      syncAccountTrigger();
    }

    // 转入账户：全部账户；与转出账户相同时换成第一个不同的账户
    function renderToOptions() {
      if (!ACCOUNTS.includes(edit.toAccount) || edit.toAccount === edit.account) {
        edit.toAccount = ACCOUNTS.find((name) => name !== edit.account) || '';
      }
      syncToTrigger();
    }

    // 按当前类型同步各个字段：转账隐藏分类、显示“转入账户”，账户改为必选的“转出账户”；其他类型显示分类、账户可选
    function syncKindFields() {
      const transfer = edit.kind === 'transfer';
      categoryField.hidden = transfer;
      toField.hidden = !transfer;
      accountLabelEl.textContent = transfer ? '转出账户' : '账户';
      renderAccountOptions();
      if (transfer) renderToOptions();
      else {
        edit.categoryId = picked[edit.kind];
        renderCategoryOptions();
      }
    }

    // 切换类型：按钮选中态与各个字段随之切换
    function setKind(kind) {
      if (kind === edit.kind) return;
      edit.kind = kind;
      for (const name of ['expense', 'income', 'transfer']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
      hideError();
      syncKindFields();
    }

    // 保存：金额不合法、转账的两个账户相同、标签不合法或 updateRecord 抛错时，在 edit-error 里提示（并 toast）并保持对话框打开
    function save() {
      const amountCents = parseAmount(amountEl.value.trim());
      hideError();
      if (amountCents === null || amountCents <= 0) {
        showError('请输入正确的金额');
        return;
      }
      const transfer = edit.kind === 'transfer';
      if (transfer) {
        if (!edit.account || !edit.toAccount) {
          showError('请选择转出账户和转入账户');
          return;
        }
        if (edit.account === edit.toAccount) {
          showError('转出账户与转入账户不能相同');
          return;
        }
      }
      // 输入框里还没确认的标签先加进去；不合法时 commitTagInput 已经提示过，保持对话框打开
      if (!commitTagInput()) return;
      try {
        store.updateRecord(record.id, {
          kind: edit.kind,
          amountCents,
          // 转账没有分类；转出 / 转入账户分别写入 account / toAccount
          categoryId: transfer ? '' : edit.categoryId,
          note: noteEl.value.trim(),
          account: edit.account,
          date: edit.date,
          toAccount: transfer ? edit.toAccount : '',
          tags: [...editTags],
        });
      } catch (error) {
        showError(error && error.message ? error.message : '保存失败，请重试');
        return;
      }
      modal.close();
      refresh();
      ctx.toast('已保存');
    }

    // 删除：先在编辑框之上弹确认框；取消时编辑框保持打开，确认后才删除并关闭编辑框
    async function remove() {
      const ok = await ctx.confirm({ title: '删除这笔记录？', message: '删除后进入回收站，30 天内可在设置页恢复', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        store.deleteRecord(record.id);
      } catch (error) {
        ctx.toast(error && error.message ? error.message : '删除失败，请重试');
        return;
      }
      modal.close();
      refresh();
      ctx.toast('已删除，可在回收站恢复');
    }

    // 分类 / 账户 / 转入账户三个字段：分类与转入账户按类型二选一显示，账户字段的标题在“账户 / 转出账户”之间切换
    const categoryField = field('分类', ids.category, categoryEl);
    const accountLabelEl = h('label', { class: 'field-label', for: ids.account }, '账户');
    const accountField = h('div', { class: 'field' }, accountLabelEl, accountEl);
    const toField = field('转入账户', ids.to, toEl);
    const tagsField = h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.tags }, '标签'), h('div', { class: 'tag-field' }, tagInputEl, tagAddButton), tagChipRow);
    const form = h(
      'form',
      {
        class: 'edit-form',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          save();
        },
      },
      h(
        'div',
        { class: 'dialog-body' },
        h('h2', { class: 'dialog-title', id: ids.title }, '编辑记录'),
        h('div', { class: 'segmented edit-kind', role: 'group', 'aria-label': '记录类型' }, kindButtons.expense, kindButtons.income, kindButtons.transfer),
        field('金额', ids.amount, h('div', { class: 'edit-amount' }, h('span', { class: 'edit-currency', 'aria-hidden': 'true' }, currency), amountEl)),
        categoryField,
        field('备注', ids.note, noteEl),
        tagsField,
        accountField,
        toField,
        field('日期', ids.date, dateEl),
        errorEl,
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'btn btn-outline-danger', type: 'button', 'data-testid': 'edit-delete', onclick: () => remove() }, '删除'),
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'edit-cancel', onclick: () => modal.close() }, '取消'),
          h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'edit-save' }, '保存'),
        ),
      ),
    );
    renderEditTags();
    syncKindFields();
    // 点遮罩不关闭：编辑到一半误触遮罩不应丢失输入
    const modal = openModal(form, { attrs: { 'data-testid': 'edit-dialog', 'aria-labelledby': ids.title }, closeOnBackdrop: false });
  }

  // ---------- 挂载 ----------
  mountView(
    container,
    h(
      'section',
      { class: 'page list-page', 'data-testid': 'list-view' },
      h('header', { class: 'header list-header' }, h('h1', { class: 'visually-hidden' }, '明细'), prevButton, labelEl, nextButton, filterButton, editButton),
      toolbarEl,
      heroEl,
      searchWrap,
      summaryEl,
      jumpEl,
      listEl,
      calendarEl,
      panelEl,
      batchBar,
    ),
  );
  // 进入页面时默认选中今天（日历模式下显示今天的明细面板）
  state.selectedDate = isCurrentMonth() ? today : null;
  applyView();
  refresh({ animate: true });

  return {
    // 路由切换时 app.js 已先关闭所有模态框；这里是兜底（例如 ctx.refresh() 重新挂载本页时）
    unmount() {
      window.clearTimeout(sheetTimer);
      closeAllModals();
      document.body.classList.remove('has-batch-bar');
    },
  };
}
