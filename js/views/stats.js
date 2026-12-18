// js/views/stats.js — 统计页 2.0
// 职责：月模式（分类环图 + 图例占比条 / 分类预算进度 / 每日支出柱 / 近 12 个月净资产折线 / 近 6 个月趋势折线 / 本月报告）
//      与年模式（12 个月分组柱 + 年度合计 + 月均支出）。
// 约定：
//   - 图表全部手写 SVG（viewBox 固定、宽度自适应），不依赖 js/charts.js；
//   - 金额一律以「分」计算，展示时才格式化；data-total 属性为整数字符串（分），供测试与调试读取；
//   - 所有可点控件 ≥ 44×44：细柱 / 年柱本身不做可点角色，改为整列透明热区承接触摸（净资产图的月份热区同理）；
//   - 页面内部的状态切换（月份 / 类型 / 模式）都就地重绘，不重新挂载视图；
//   - 不渲染 emoji：分类图标一律走 icons.js。
import { h, mountView, setAmountText, formatMoney, clear, openModal, openPicker, pickerTrigger, setPickerTrigger } from '../ui.js';
import {
  breakdownByCategory, dailySeries, monthlyTrend, monthReport, monthLabel, shiftMonth, summarize, daysInMonth,
  netWorthSeries, categoryBudgetProgress,
} from '../stats.js';
import { icon, iconEl, categoryIconName } from '../icons.js';
import { parseAmount, formatAmount } from '../money.js';

const WEEKDAY_CHARS = ['日', '一', '二', '三', '四', '五', '六'];
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
// 头卡左右滑动切换月份的最小距离 / 最长时长（与明细页一致）
const SWIPE_MIN_DISTANCE = 48;
const SWIPE_MAX_MS = 600;
// 环图：viewBox 200×200，半径 80，扇区用 stroke-dasharray 画在圆周上
const DONUT_R = 80;
const DONUT_C = 2 * Math.PI * DONUT_R;
const DONUT_GAP = 3;
// 每日柱 / 趋势 / 年度图表的 viewBox 尺寸（绘图区上下留白）
const DAILY = { w: 341, h: 120, base: 4, stub: 4, least: 7, plot: 92 };
const TREND = { w: 330, h: 150, top: 18, bottom: 112 };
const YEAR = { w: 341, h: 150, top: 12, bottom: 112 };
// 净资产折线：viewBox 330×150，左侧留出纵轴刻度的位置，共 12 个月
const NET_WORTH = { w: 330, h: 150, left: 52, right: 6, top: 20, bottom: 112, months: 12 };
// 统计分区页签（T-236）：头卡之下按「分类 / 趋势 / 资产 / 报告」分页，只显示当前页，缩短整页篇幅。
// 顺序即展示顺序；「报告」仅月模式可见（年模式隐藏并在需要时回落到分类页）。
const STATS_TABS = [
  ['category', '分类'],
  ['trend', '趋势'],
  ['asset', '资产'],
  ['report', '报告'],
];

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (ym) => `${ym.year}-${pad2(ym.month)}`;

function percentText(ratio, digits = 1) {
  return `${(Math.max(0, Number(ratio) || 0) * 100).toFixed(digits)}%`;
}

/**
 * 每日支出横轴要标出的日号集合（T-238）。
 *  - 只标 1 日、10 的倍数（10/20/30…）与今天（仅当月）；
 *  - 今天前后 3 天内（|day - today| <= 3，今天本身除外）不标，给今天的药丸（min-width 24px）让位；
 *  - 相邻标签不同时出现：月末与已标日号相差 ≥ 2 才补标（31 天的月份 30 已标，31 就不再显示）；
 *  - 31 天的月份最多 1/10/20/30/今天 加月末，总数 ≤ 6。
 * today 传 0 表示当前显示的不是本月（不标今天、也不考虑药丸占位）。
 */
function dailyLabelDays(days, today) {
  const candidates = new Set([1, days]);
  for (let day = 10; day <= days; day += 10) candidates.add(day);
  const isCurrent = today > 0 && today <= days;
  if (isCurrent) candidates.add(today);
  const labels = new Set();
  let last = -Infinity;
  for (const day of [...candidates].sort((a, b) => a - b)) {
    if (isCurrent && day !== today && Math.abs(day - today) <= 3) continue;
    if (day - last < 2) continue;
    labels.add(day);
    last = day;
  }
  return labels;
}

// 带符号金额：结余为负时前面加负号
function signedMoney(cents, symbol) {
  return cents < 0 ? `-${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
}

// 纵轴刻度用的紧凑金额：¥1234.5 / ¥1.23万 / ¥1.23亿（负数前面加负号）
function compactMoney(cents, symbol) {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  const trimZero = (value) => value.replace(/\.?0+$/, '');
  if (abs < 1000000) return `${sign}${symbol}${trimZero((abs / 100).toFixed(1))}`;
  if (abs < 10000000000) return `${sign}${symbol}${trimZero((abs / 1000000).toFixed(2))}万`;
  return `${sign}${symbol}${trimZero((abs / 10000000000).toFixed(2))}亿`;
}

// 净资产金额：负债时用 U+2212 的减号（与明细页的负数一致）
function netMoney(cents, symbol) {
  return cents < 0 ? `−${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
}

// 分类色（#rrggbb）→ 同色的 14% 淡色底；无法解析时用主色淡底
function tintOf(color) {
  const m = /^#([0-9a-f]{6})$/i.exec(typeof color === 'string' ? color : '');
  if (!m) return 'rgba(139, 140, 248, 0.14)';
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.14)`;
}

// 重启一个 CSS 动画：先移除类、强制回流，再加回来
function restart(el, ...classes) {
  el.classList.remove(...classes);
  void el.offsetWidth;
  el.classList.add(...classes);
}

// 数值变化时弹一下：文本没变则不动
function setAmount(el, text) {
  if (el.textContent === text) return;
  setAmountText(el, text);
  restart(el, 'pop');
}

// Catmull-Rom 样条 → 三次贝塞尔：比折线柔和，又不会像普通贝塞尔那样大幅偏离数据点；
// 控制点的纵坐标夹在绘图区内，避免曲线在 0 值附近越过基线或顶出上边。
function smoothPath(points, top, bottom) {
  const f = (n) => n.toFixed(1);
  const clamp = (n) => Math.min(bottom, Math.max(top, n));
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/**
 * 胶囊分段切换（带滑动滑块）。选中项用 aria-pressed="true" 表示；滑块位置由容器的 data-active 决定。
 */
function makeSeg({ label, className, items, value, onChange }) {
  const indexOf = (v) => Math.max(0, items.findIndex((item) => item.value === v));
  const thumb = h('span', { class: 'seg-thumb', 'aria-hidden': 'true' });
  const buttons = items.map((item) => h('button', {
    type: 'button',
    'data-testid': item.testid,
    'aria-pressed': String(item.value === value),
    onclick: () => onChange(item.value),
  }, item.text));
  const el = h('div', { class: `seg ${className}`, role: 'group', 'aria-label': label, 'data-active': String(indexOf(value)) }, thumb, ...buttons);
  return {
    el,
    set(v) {
      const index = indexOf(v);
      el.setAttribute('data-active', String(index));
      buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    },
  };
}

function cardHead(title, extra, hint) {
  return h('div', { class: 'stats-card-head' },
    h('h2', { class: 'card-title' }, title),
    extra || null,
    hint ? h('span', { class: 'stats-hint' }, hint) : null);
}

function statBlock(labelText, valueEl, className = '') {
  return h('div', { class: `stats-stat${className ? ` ${className}` : ''}` },
    h('span', { class: 'stats-stat-label' }, labelText),
    valueEl);
}

function gradient(id, className) {
  return h('linearGradient', { id, class: className, x1: 0, y1: 0, x2: 0, y2: 1 },
    h('stop', { offset: 0 }),
    h('stop', { offset: 1 }));
}

// h() 会把特性名转成 kebab-case，而 SVG 只认驼峰的 viewBox / pathLength，所以这两个特性单独设置
function svgRoot(className, width, height, attrs = {}, ...children) {
  const svg = h('svg', { class: className, role: 'img', ...attrs }, ...children);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  return svg;
}

/**
 * 挂载统计页。
 * @param {HTMLElement} container 视图容器
 * @param {{store: object, ui: object, navigate: Function, refresh: Function, toast: Function, confirm: Function, categories: Function, settings: Function}} ctx
 * @returns {{ unmount: Function }}
 */
export function mount(container, ctx) {
  const now = new Date();
  const state = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    kind: 'expense',
    mode: 'month',
    tab: 'category', // 当前页签：category / trend / asset / report
    day: 0, // 每日柱中选中的日期（0 = 未选中）
    focusCat: '', // 图例中高亮的分类
    trendKey: '', // 趋势图中选中的月份（YYYY-MM）
    nwKey: '', // 净资产图中选中的月份（YYYY-MM，默认最新一个月）
  };
  const categories = ctx.categories();
  const currency = () => ctx.settings().currency || '¥';
  let series = []; // 当前月份的每日支出序列（点按柱子时读取）
  let dayCounts = []; // 当前月份每天的支出笔数
  let dailyKey = ''; // 已绘制的每日柱所属月份（类型切换不重绘每日柱）

  // ---------- 头部：标题 + 月 / 年模式切换 ----------
  const modeSeg = makeSeg({
    label: '统计模式',
    className: 'stats-mode',
    value: state.mode,
    items: [
      { value: 'month', testid: 'stat-mode-month', text: '月' },
      { value: 'year', testid: 'stat-mode-year', text: '年' },
    ],
    onChange: setMode,
  });
  const header = h('header', { class: 'header stats-header' },
    h('h1', { class: 'header-title' }, '统计'),
    modeSeg.el);

  // ---------- 头卡：月份导航 + 支出大数字 + 收入 / 结余 ----------
  const labelEl = h('span', { class: 'month-label', 'data-testid': 'month-label', 'aria-live': 'polite' });
  const prevButton = h('button', {
    class: 'icon-btn', type: 'button', 'data-testid': 'month-prev', 'aria-label': '上一个月', onclick: () => shift(-1),
  }, iconEl('chevron-left', { size: 22 }));
  const nextButton = h('button', {
    class: 'icon-btn', type: 'button', 'data-testid': 'month-next', 'aria-label': '下一个月', onclick: () => shift(1),
  }, iconEl('chevron-right', { size: 22 }));
  const heroLabel = h('span', { class: 'stats-hero-label' });
  // 头卡右上角：stats-count 只放「共 N 笔」（支出笔数；没有支出时「还没有记录」），年模式的「最高 M月」放在同胶囊内的后一个节点
  const heroCountEl = h('span', { 'data-testid': 'stats-count' });
  const heroPeakEl = h('span');
  const heroChip = h('span', { class: 'stats-hero-chip' }, heroCountEl, heroPeakEl);
  const currencyEl = h('span', { class: 'stats-currency', 'aria-hidden': 'true' });
  const expenseEl = h('span', { class: 'stats-amount', 'data-testid': 'stat-expense' });
  const incomeEl = h('span', { class: 'stats-stat-value income', 'data-testid': 'stat-income' });
  const balanceEl = h('span', { class: 'stats-stat-value', 'data-testid': 'stat-balance' });
  const monthBody = h('div', { class: 'stats-hero-body', 'data-testid': 'month-summary' },
    h('div', { class: 'stats-amount-row' }, currencyEl, expenseEl),
    h('div', { class: 'stats-panel' },
      statBlock('收入', incomeEl),
      h('i', { class: 'stats-divider', 'aria-hidden': 'true' }),
      statBlock('结余', balanceEl)));
  const yearExpenseEl = h('span', { class: 'stats-amount' });
  const yearIncomeEl = h('span', { class: 'stats-stat-value income' });
  const yearBalanceEl = h('span', { class: 'stats-stat-value' });
  const yearAvgEl = h('span', { class: 'stats-stat-value' });
  const yearBody = h('div', { class: 'stats-hero-body', 'data-testid': 'year-total', hidden: true },
    h('div', { class: 'stats-amount-row' }, currencyEl, yearExpenseEl),
    h('div', { class: 'stats-panel cols-3' },
      statBlock('收入', yearIncomeEl),
      h('i', { class: 'stats-divider', 'aria-hidden': 'true' }),
      statBlock('结余', yearBalanceEl),
      h('i', { class: 'stats-divider', 'aria-hidden': 'true' }),
      statBlock('月均支出', yearAvgEl)));
  const heroMark = h('span', { class: 'stats-hero-mark', 'aria-hidden': 'true' });
  heroMark.innerHTML = icon('chart', { size: 156 });
  const hero = h('section', { class: 'stats-hero', 'data-testid': 'stats-hero' },
    heroMark,
    h('div', { class: 'stats-hero-nav' }, prevButton, labelEl, nextButton),
    h('div', { class: 'stats-hero-sub' }, heroLabel, heroChip),
    monthBody,
    yearBody);
  bindSwipe(hero);

  // ---------- 分类占比：环图 + 图例 ----------
  const kindSeg = makeSeg({
    label: '收支类型',
    className: 'stats-kind',
    value: state.kind,
    items: [
      { value: 'expense', testid: 'stat-kind-expense', text: '支出' },
      { value: 'income', testid: 'stat-kind-income', text: '收入' },
    ],
    onChange: setKind,
  });
  const segMap = new Map();
  const donutSvg = svgRoot('donut-svg', 200, 200, { 'aria-label': '分类占比环图' },
    h('circle', { class: 'donut-track', cx: 100, cy: 100, r: DONUT_R }));
  const donutAmountEl = h('span', { class: 'donut-amount' });
  const donutCountEl = h('span', { class: 'donut-count' });
  // 仅在没有数据时显示（.donut-wrap.is-empty）
  const donutMarkEl = h('span', { class: 'donut-mark', 'aria-hidden': 'true' });
  donutMarkEl.innerHTML = icon('chart', { size: 22 });
  const donutEl = h('div', { class: 'donut-wrap', 'data-testid': 'donut' },
    donutSvg,
    h('div', { class: 'donut-center' }, donutMarkEl, donutAmountEl, donutCountEl));
  const legendEl = h('ul', { class: 'legend', 'data-testid': 'legend' });
  const breakdownCard = h('section', { class: 'card stats-card', 'data-testid': 'stat-breakdown', style: { '--i': 0 } },
    cardHead('分类占比', kindSeg.el),
    donutEl,
    legendEl);

  // ---------- 分类预算：每个设了预算的分类一条进度（没有设置时显示空态） ----------
  const cbOpenButton = h('button', {
    class: 'btn btn-ghost cb-open', type: 'button', 'data-testid': 'cat-budget-open', onclick: () => openBudgetDialog(),
  }, iconEl('pencil', { size: 18 }), h('span', {}, '设置预算'));
  const cbList = h('ul', { class: 'cb-list', 'data-testid': 'cat-budget-list' });
  const cbEmptyMark = h('span', { class: 'cb-empty-mark', 'aria-hidden': 'true' });
  cbEmptyMark.innerHTML = icon('budget', { size: 28 });
  // 空态只保留卡片右上角这一个「设置预算」入口（T-247：不再放第二个重复按钮，文案也不再指向“右上角”）
  const cbEmpty = h('div', { class: 'empty cb-empty', hidden: true },
    cbEmptyMark,
    h('span', { class: 'empty-text' }, '还没有分类预算'),
    h('span', { class: 'cb-empty-hint' }, '设定每月预算后，这里会显示各类别的使用进度'));
  const catBudgetsCard = h('section', { class: 'card stats-card cat-budgets', 'data-testid': 'cat-budgets', style: { '--i': 1 } },
    h('div', { class: 'stats-card-head' }, h('h2', { class: 'card-title' }, '分类预算'), cbOpenButton),
    cbList,
    cbEmpty);

  // ---------- 每日支出柱（T-247：常驻详情卡 + 三档 y 轴 + 水平网格 + 摘要 + 大号日期按钮）----------
  // 固定详情卡始终可见：未选日期显示“点按日期”提示，选中后显示当天金额 / 没有支出。
  const barValueEl = h('div', {
    class: 'bar-value', 'data-testid': 'bar-value', role: 'status', 'aria-live': 'polite',
  }, '点按日期查看当天支出');
  const dailySummaryEl = h('span', { class: 'daily-summary', 'data-testid': 'daily-summary' });
  const dailyTickEls = ['is-top', 'is-mid', 'is-bottom'].map((cls) => h('span', {
    class: `daily-tick ${cls}`, 'data-testid': 'daily-tick', 'aria-hidden': 'true',
  }));
  const dailyYAxisEl = h('div', { class: 'daily-yaxis', 'aria-hidden': 'true' }, ...dailyTickEls);
  const dailySvg = svgRoot('daily-svg', DAILY.w, DAILY.h, {},
    h('defs', {}, gradient('daily-grad-today', 'grad-today'), gradient('daily-grad-max', 'grad-max')));
  const wdayEl = h('div', { class: 'daily-labels' });
  const dayEl = h('div', { class: 'daily-labels daily-days' });
  const dailyChartEl = h('div', { class: 'daily-chart' }, dailySvg, wdayEl, dayEl);
  const dailyPlotEl = h('div', { class: 'daily-plot' }, dailyYAxisEl, dailyChartEl);
  // 大号日期按钮：原生 button，≥44×44；点击 / Enter / Space 都能选日期（键盘由原生按钮触发 click）
  const dayPicksEl = h('div', { class: 'day-picks', role: 'group', 'aria-label': '选择日期查看当天支出' });
  const dailyEl = h('div', { class: 'daily', 'data-testid': 'daily-bars' }, barValueEl, dailyPlotEl, dayPicksEl);
  const dailyCard = h('section', { class: 'card stats-card', 'data-testid': 'daily-card', style: { '--i': 2 } },
    cardHead('每日支出', dailySummaryEl, '点按日期查看金额'),
    dailyEl);

  // ---------- 净资产：近 12 个月月末总资产折线 ----------
  const nwSvg = svgRoot('nw-svg', NET_WORTH.w, NET_WORTH.h, { 'data-testid': 'net-worth-chart', 'aria-label': '近 12 个月净资产折线' });
  const nwLabels = h('div', { class: 'nw-labels', 'aria-hidden': 'true' });
  // T-247：月份选择改为下方 12 个大号原生按钮，图表本身只负责展示与高亮
  const nwMonthsEl = h('div', { class: 'nw-months', role: 'group', 'aria-label': '选择月份查看净资产' });
  const nwAmountEl = h('span', { class: 'nw-amount' });
  const nwDeltaEl = h('span', { class: 'nw-delta' });
  const netWorthCard = h('section', { class: 'card stats-card net-worth', 'data-testid': 'net-worth', style: { '--i': 3 } },
    h('div', { class: 'stats-card-head' },
      h('h2', { class: 'card-title' }, '净资产'),
      h('span', { class: 'stats-hint' }, '近 12 个月')),
    h('div', { class: 'nw-summary', 'data-testid': 'net-worth-latest' },
      h('span', { class: 'nw-label' }, '最新净资产'),
      nwAmountEl,
      nwDeltaEl),
    h('div', { class: 'nw-chart' }, nwSvg, nwLabels),
    nwMonthsEl,
    h('p', { class: 'trend-note' }, '各账户余额合计（含初始余额，转账不计）· 点选月份查看金额'));

  // ---------- 近 6 个月趋势 ----------
  const trendSvg = svgRoot('trend-svg', TREND.w, TREND.h, { 'aria-label': '近 6 个月收支趋势' },
    h('defs', {}, gradient('stats-grad-expense', 'grad-expense'), gradient('stats-grad-income', 'grad-income')));
  const trendLabels = h('div', { class: 'trend-labels' });
  const trendEl = h('div', { class: 'trend', 'data-testid': 'trend' }, trendSvg, trendLabels);
  const trendKeyExpense = h('strong');
  const trendKeyIncome = h('strong');
  const trendTitle = h('span');
  const trendCard = h('section', { class: 'card stats-card', 'data-testid': 'trend-card', style: { '--i': 4 } },
    h('div', { class: 'stats-card-head' },
      h('h2', { class: 'card-title' }, trendTitle),
      h('div', { class: 'trend-key' },
        h('span', { class: 'trend-key-item expense' }, h('i', { 'aria-hidden': 'true' }), '支出 ', trendKeyExpense),
        h('span', { class: 'trend-key-item income' }, h('i', { 'aria-hidden': 'true' }), '收入 ', trendKeyIncome))),
    trendEl,
    h('p', { class: 'trend-note' }, '两条线各按自身峰值缩放 · 点按月份查看金额'));

  // ---------- 本月报告 ----------
  const reportTitle = h('h2', { class: 'card-title' });
  const reportHint = h('span', { class: 'stats-hint' });
  const avgValue = h('span', { class: 'report-value' });
  const avgNote = h('span', { class: 'report-note' });
  const maxValue = h('span', { class: 'report-value' });
  const maxNote = h('span', { class: 'report-note' });
  const momValue = h('span', { class: 'report-value' });
  const momNote = h('span', { class: 'report-note' });
  const rateValue = h('span', { class: 'report-value' });
  const rateNote = h('span', { class: 'report-note' });
  const projectedValue = h('span', { class: 'report-proj-value' });
  const projectedFill = h('i', { class: 'report-proj-fill' });
  const projectedFoot = h('span', { class: 'report-proj-foot' });
  const reportCard = h('section', { class: 'card stats-card report', 'data-testid': 'report', style: { '--i': 5 } },
    h('div', { class: 'stats-card-head' }, reportTitle, reportHint),
    h('div', { class: 'report-grid' },
      reportTile('report-avg', 'avg', 'calendar', '日均支出', avgValue, avgNote),
      reportTile('report-max', 'max', 'receipt', '最大单笔', maxValue, maxNote, () => ctx.navigate('#/list')),
      reportTile('report-mom', 'mom', 'repeat', '较上月', momValue, momNote),
      reportTile('report-rate', 'rate', 'sparkles', '结余率', rateValue, rateNote)),
    h('div', { class: 'report-projected', 'data-testid': 'report-projected' },
      h('div', { class: 'report-proj-head' }, h('span', { class: 'report-label' }, '预计月末支出'), projectedValue),
      h('div', { class: 'report-proj-track' }, projectedFill),
      projectedFoot));

  // ---------- 年度图表（年模式）----------
  const yearAvgChip = h('span', { class: 'stats-chip' });
  const yearTitle = h('h2', { class: 'card-title' });
  const yearSvg = svgRoot('year-svg', YEAR.w, YEAR.h, { 'aria-label': '每月收支柱状图' });
  const yearLabels = h('div', { class: 'year-labels' });
  // T-247：月份跳转改为下方 12 个大号原生按钮，旧年柱热区不再可交互
  const yearMonthsEl = h('div', { class: 'year-months', role: 'group', 'aria-label': '选择月份查看该月明细' });
  const yearCard = h('section', { class: 'card stats-card', 'data-testid': 'year-chart', style: { '--i': 0 } },
    h('div', { class: 'stats-card-head' }, yearTitle, yearAvgChip),
    yearSvg,
    yearLabels,
    yearMonthsEl,
    h('p', { class: 'trend-note' }, '各按自身峰值缩放 · 点选月份查看明细'));

  // ---------- 分区页签：分类 / 趋势 / 资产 / 报告（T-236）----------
  // 只显示当前页签的面板；切页签只切 hidden 可见性，不重新挂载，月份 / 类型 / 图表选中值全部保留。
  const tabButtons = new Map();
  const tabBar = h('div', { class: 'stats-tabs', role: 'tablist', 'aria-label': '统计分区', 'data-testid': 'stats-tabs' },
    ...STATS_TABS.map(([name, label]) => {
      const button = h('button', {
        class: 'stats-tab',
        type: 'button',
        role: 'tab',
        id: `stats-tab-${name}`,
        'data-testid': 'stats-tab',
        'data-tab': name,
        'aria-selected': 'false',
        'aria-controls': `stats-panel-${name}`,
        tabindex: '-1',
        onclick: () => setTab(name),
        onkeydown: (event) => onTabKeydown(event, name),
      }, label);
      tabButtons.set(name, button);
      return button;
    }));

  const makePanel = (name, ...cards) => h('div', {
    class: 'stats-pane',
    role: 'tabpanel',
    id: `stats-panel-${name}`,
    'data-testid': 'stats-panel',
    'data-panel': name,
    'aria-labelledby': `stats-tab-${name}`,
    hidden: true,
  }, ...cards);
  const panels = {
    category: makePanel('category', breakdownCard, catBudgetsCard),
    trend: makePanel('trend', dailyCard, trendCard, yearCard),
    asset: makePanel('asset', netWorthCard),
    report: makePanel('report', reportCard),
  };
  const section = h('section', { class: 'page stats-page', 'data-testid': 'stats-view' },
    header, hero, tabBar, ...Object.values(panels));
  syncMode();
  mountView(container, section);

  // 点日期按钮 / 柱图以外任意区域（hero、其他卡片、页签…）都清除日期选中并恢复固定详情卡的提示；
  // 日期按钮本身由 click 里的 selectDay 切换，这里命中日期按钮或旧 .bar 就直接放过（不拦截冒泡）。
  const clearOutsideBar = (event) => {
    const target = event.target;
    if (target && typeof target.closest === 'function' && target.closest('.bar, [data-testid="day-pick"]')) return;
    clearDaySelection();
  };
  section.addEventListener('pointerdown', clearOutsideBar);
  section.addEventListener('click', clearOutsideBar);

  function reportTile(testid, variant, iconName, labelText, valueEl, noteEl, onclick) {
    const attrs = {
      class: `report-tile ${variant}`, 'data-testid': testid,
      style: { '--i': ['avg', 'max', 'mom', 'rate'].indexOf(variant) },
    };
    if (onclick) {
      attrs.type = 'button';
      attrs.onclick = onclick;
      attrs['aria-label'] = `${labelText}，查看明细`;
    }
    const tile = h(onclick ? 'button' : 'div', attrs,
      h('span', { class: 'report-icon', 'aria-hidden': 'true' }),
      h('span', { class: 'report-label' }, labelText),
      valueEl,
      noteEl);
    tile.querySelector('.report-icon').innerHTML = icon(iconName, { size: 16 });
    return tile;
  }

  // ---------- 交互 ----------
  function shift(delta) {
    if (state.mode === 'year') {
      state.year += delta;
    } else {
      Object.assign(state, shiftMonth(state, delta));
    }
    state.day = 0;
    state.focusCat = '';
    restart(labelEl, 'is-shift');
    restart(monthBody, delta > 0 ? 'is-next' : 'is-prev');
    restart(yearBody, delta > 0 ? 'is-next' : 'is-prev');
    render();
  }

  function setKind(kind) {
    if (state.kind === kind) return;
    state.kind = kind;
    state.focusCat = '';
    kindSeg.set(kind);
    renderBreakdown();
  }

  function setMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    modeSeg.set(mode);
    syncMode();
    restart(mode === 'year' ? yearBody : monthBody, mode === 'year' ? 'is-next' : 'is-prev');
    render();
  }

  function jumpToMonth(month) {
    state.month = month;
    state.day = 0;
    state.focusCat = '';
    state.mode = 'month';
    modeSeg.set('month');
    syncMode();
    restart(monthBody, 'is-next');
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function selectDay(day) {
    state.day = state.day === day ? 0 : day;
    renderBarTip();
  }

  // 清除每日柱选中（气泡与 is-selected 一起收起）；点柱图外任意区域、切页签或切模式时调用。
  function clearDaySelection() {
    if (state.day === 0) return;
    state.day = 0;
    renderBarTip();
  }

  function selectTrend(month) {
    state.trendKey = month;
    renderTrend();
  }

  function selectNetWorth(month) {
    state.nwKey = month;
    applyNetWorthSelection();
  }

  function toggleFocus(categoryId) {
    state.focusCat = state.focusCat === categoryId ? '' : categoryId;
    renderBreakdown(true);
  }

  function bindSwipe(el) {
    let startX = 0;
    let startY = 0;
    let startAt = 0;
    el.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      startX = event.clientX;
      startY = event.clientY;
      startAt = Date.now();
    });
    el.addEventListener('pointerup', (event) => {
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dx) < SWIPE_MIN_DISTANCE || Math.abs(dy) > Math.abs(dx) || Date.now() - startAt > SWIPE_MAX_MS) return;
      shift(dx < 0 ? 1 : -1);
    });
  }

  // ---------- 页签切换 ----------
  // 只同步页签按钮与面板的可见状态；面板与卡片始终留在 DOM 里，切回时状态不丢。
  function applyTab(name) {
    clearDaySelection();
    state.tab = name;
    for (const [tabName, button] of tabButtons) {
      const selected = tabName === name;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [panelName, panel] of Object.entries(panels)) panel.hidden = panelName !== name;
  }

  // 点按页签：仅切可见性（不重绘、不重新挂载）；新页签首次显示时卡片直接出现（不重播首屏错峰上浮）。
  function setTab(name) {
    if (!panels[name] || state.tab === name) return;
    if (name === 'report' && state.mode === 'year') return;
    panels[name].classList.add('is-instant');
    applyTab(name);
  }

  // 页签键盘操作：←/→ 在可见页签间循环，Home/End 跳到首尾，焦点跟随新页签
  function onTabKeydown(event, name) {
    const visible = STATS_TABS.map(([tabName]) => tabName)
      .filter((tabName) => !(tabName === 'report' && state.mode === 'year'));
    const index = visible.indexOf(name);
    if (index < 0) return;
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % visible.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + visible.length) % visible.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = visible.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const nextName = visible[next];
    panels[nextName].classList.add('is-instant');
    applyTab(nextName);
    tabButtons.get(nextName).focus();
  }

  // ---------- 绘制 ----------
  // 月 / 年模式与页签联动：年模式只显示 trend 页里的年度图表，并隐藏「报告」页签；
  // 若切换时正停在报告页，则自动回落到分类页（改回月模式后报告页签恢复，当前页签保持不变）。
  function syncMode() {
    const year = state.mode === 'year';
    yearBody.hidden = !year;
    monthBody.hidden = year;
    // 趋势页：月模式显示每日支出 + 近 6 个月趋势，年模式只显示年度图表
    dailyCard.hidden = year;
    trendCard.hidden = year;
    yearCard.hidden = !year;
    tabButtons.get('report').hidden = year;
    if (year && state.tab === 'report') {
      panels.category.classList.add('is-instant');
      applyTab('category');
    } else {
      applyTab(state.tab);
    }
  }

  function render() {
    const ym = { year: state.year, month: state.month };
    const symbol = currency();
    const records = ctx.store.listRecords();
    const year = state.mode === 'year';
    labelEl.textContent = year ? `${state.year}年` : monthLabel(state.year, state.month);
    prevButton.setAttribute('aria-label', year ? '上一年' : '上一个月');
    nextButton.setAttribute('aria-label', year ? '下一年' : '下一个月');
    currencyEl.textContent = symbol;

    if (year) {
      renderYear(records, symbol);
      return;
    }

    const summary = summarize(records, ym);
    const isCurrent = ym.year === now.getFullYear() && ym.month === now.getMonth() + 1;
    // 头卡笔数只算支出（收入与转账不计），与报告卡的支出笔数同口径
    const report = monthReport(records, records, {
      year: ym.year, month: ym.month, today: isCurrent ? now.getDate() : daysInMonth(ym.year, ym.month),
    });
    heroLabel.textContent = isCurrent ? '本月支出' : `${state.month}月支出`;
    heroCountEl.textContent = report.expenseCount > 0 ? `共 ${report.expenseCount} 笔` : '还没有记录';
    heroPeakEl.textContent = '';
    setAmount(expenseEl, formatMoney(summary.expense, symbol));
    setAmount(incomeEl, formatMoney(summary.income, symbol));
    setAmount(balanceEl, signedMoney(summary.balance, symbol));
    balanceEl.classList.toggle('negative', summary.balance < 0);

    renderBreakdown();
    renderCatBudgets(records, ym, symbol);
    renderDaily(records, ym, symbol, isCurrent);
    renderTrend();
    renderNetWorth(records, symbol);
    renderReport(records, ym, symbol, isCurrent);
  }

  function renderBreakdown(keepRows) {
    const symbol = currency();
    const records = ctx.store.listRecords();
    const items = breakdownByCategory(records, categories, { year: state.year, month: state.month, kind: state.kind });
    const total = items.reduce((sum, item) => sum + item.total, 0);
    const count = items.reduce((sum, item) => sum + item.count, 0);
    if (state.focusCat && !items.some((item) => item.categoryId === state.focusCat)) state.focusCat = '';
    setAmount(donutAmountEl, formatMoney(total, symbol));
    donutCountEl.textContent = `${state.kind === 'expense' ? '支出' : '收入'} · 共 ${count} 笔`;
    donutSvg.setAttribute('aria-label', `${state.kind === 'expense' ? '支出' : '收入'}分类占比，合计 ${formatMoney(total, symbol)}`);

    // 环图扇区：按分类复用 circle，只改 dasharray / dashoffset（CSS 过渡）；新扇区带 .is-new，由入场动画从 0 长到目标长度
    const seen = new Set();
    let cum = 0;
    items.forEach((item) => {
      seen.add(item.categoryId);
      let seg = segMap.get(item.categoryId);
      const fresh = !seg;
      if (!seg) {
        // 新扇区带 .is-new：由 CSS 动画从 0 长到目标长度（不依赖 requestAnimationFrame）
        seg = h('circle', {
          class: 'donut-seg is-new',
          'data-cat': item.categoryId,
          cx: 100,
          cy: 100,
          r: DONUT_R,
          transform: 'rotate(-90 100 100)',
          style: { '--i': String(items.length) },
        });
        seg.addEventListener('click', () => toggleFocus(item.categoryId));
        segMap.set(item.categoryId, seg);
      }
      const length = item.ratio * DONUT_C;
      const single = items.length === 1;
      const dash = single ? DONUT_C : Math.max(length - DONUT_GAP, 0.6);
      const offset = single ? 0 : -(cum + DONUT_GAP / 2);
      cum += length;
      seg.setAttribute('stroke', item.color);
      seg.setAttribute('stroke-dashoffset', offset.toFixed(2));
      seg.setAttribute('stroke-dasharray', `${dash.toFixed(2)} ${DONUT_C.toFixed(2)}`);
      seg.classList.toggle('is-active', item.categoryId === state.focusCat);
      donutSvg.appendChild(seg);
    });
    for (const [categoryId, seg] of segMap) {
      if (!seen.has(categoryId)) {
        seg.remove();
        segMap.delete(categoryId);
      }
    }
    donutSvg.classList.toggle('has-focus', state.focusCat !== '');
    donutEl.classList.toggle('is-empty', items.length === 0);

    // 图例：按金额降序；每行 = 图标 + 名称 / 占比条 + 金额 / 百分比
    if (!keepRows) {
      clear(legendEl);
      if (items.length === 0) {
        legendEl.appendChild(h('li', { class: 'legend-empty' }, `这个月还没有${state.kind === 'expense' ? '支出' : '收入'}`));
      }
      items.forEach((item, index) => {
        const width = percentText(item.ratio);
        // 宽度直接写成目标百分比（style.width 随时可读），生长效果交给 CSS 的 scaleX 动画
        const bar = h('i', { class: 'legend-bar', 'data-testid': 'legend-bar', style: { width } });
        const row = h('li', {
          class: 'legend-row',
          'data-testid': 'legend-row',
          'data-id': item.categoryId,
          'data-cat': item.categoryId,
          role: 'button',
          tabindex: 0,
          'aria-pressed': String(item.categoryId === state.focusCat),
          style: { '--cat': item.color, '--cat-tint': tintOf(item.color), '--i': String(index) },
          onclick: () => toggleFocus(item.categoryId),
          onkeydown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              toggleFocus(item.categoryId);
            }
          },
        },
        h('span', { class: 'legend-icon' }),
        h('span', { class: 'legend-name' }, item.name, h('span', { class: 'legend-count' }, `${item.count} 笔`)),
        h('span', { class: 'legend-track' }, bar),
        h('span', { class: 'legend-right' },
          h('span', { class: 'legend-amount' }, formatMoney(item.total, symbol)),
          h('span', { class: 'legend-ratio' }, percentText(item.ratio))),
        );
        row.querySelector('.legend-icon').innerHTML = icon(categoryIconName({ id: item.categoryId, icon: item.icon, kind: state.kind }), { size: 18 });
        legendEl.appendChild(row);
      });
    } else {
      legendEl.querySelectorAll('.legend-row').forEach((row) => {
        row.setAttribute('aria-pressed', String(row.getAttribute('data-id') === state.focusCat));
      });
    }
  }

  function renderDaily(records, ym, symbol, isCurrent) {
    const key = keyOf(ym);
    if (dailyKey === key) return; // 类型切换 / 图例高亮不影响每日柱
    dailyKey = key;
    state.day = 0;
    series = dailySeries(records, { year: ym.year, month: ym.month, kind: 'expense' });
    dayCounts = new Array(series.length).fill(0);
    for (const record of records) {
      if (record.kind === 'expense' && record.date.slice(0, 7) === key) {
        const index = Number(record.date.slice(8, 10)) - 1;
        if (index >= 0 && index < dayCounts.length) dayCounts[index] += 1;
      }
    }
    const days = series.length;
    const today = now.getDate();
    const firstWeekday = new Date(ym.year, ym.month - 1, 1).getDay();
    const max = Math.max(1, ...series.map((item) => item.total));
    const pitch = DAILY.w / days;
    const barW = Math.min(pitch * 0.62, 12);
    const isFutureMonth = ym.year > now.getFullYear() || (ym.year === now.getFullYear() && ym.month > now.getMonth() + 1);
    const isFutureDay = (day) => isFutureMonth || (isCurrent && day > today);
    // 横轴只标少数日期（1 / 10 的倍数 / 今天 / 不与今天或已标日号相邻的月末），星期行跟随日号标注
    const labelDays = dailyLabelDays(days, isCurrent ? today : 0);
    const total = series.reduce((sum, item) => sum + item.total, 0);
    // 与 monthReport 同口径：日均 = round(当月总支出分 / 今天日期)；非当月按整月天数。
    const daysElapsed = isCurrent ? today : daysInMonth(ym.year, ym.month);
    const avgCents = Math.round(total / Math.max(1, daysElapsed));
    const peak = series.reduce((best, item) => (item.total > best.total ? item : best), series[0]);

    // y 轴三档刻度：顶 = 当月最高单日支出、中 = 其一半（四舍五入到分）、底 = 0；每个 tick 只输出一个数值
    const axisTop = total > 0 ? peak.total : 0;
    dailyTickEls[0].textContent = (axisTop / 100).toFixed(2);
    dailyTickEls[1].textContent = (Math.round(axisTop / 2) / 100).toFixed(2);
    dailyTickEls[2].textContent = '0';
    dailySummaryEl.textContent = peak.total > 0
      ? `最高 ${peak.day}日 ${formatMoney(peak.total, symbol)} · 日均 ${formatMoney(avgCents, symbol)}`
      : `最高 — · 日均 ${formatMoney(avgCents, symbol)}`;

    clear(dailySvg);
    // 清空时连同渐变定义一起去掉了，这里补回
    dailySvg.appendChild(h('defs', {}, gradient('daily-grad-today', 'grad-today'), gradient('daily-grad-max', 'grad-max')));
    // 水平网格线：与左侧三档刻度一一对齐（顶部 = 绘图区上沿 y=24，中部 y=70，底部基线 y=116）
    const topY = DAILY.h - DAILY.base - DAILY.plot;
    const baseY = DAILY.h - DAILY.base;
    dailySvg.appendChild(h('g', { class: 'daily-grid', 'data-testid': 'daily-grid', 'aria-hidden': 'true' },
      h('line', { x1: 0, y1: topY, x2: DAILY.w, y2: topY, class: 'is-top' }),
      h('line', { x1: 0, y1: ((topY + baseY) / 2).toFixed(1), x2: DAILY.w, y2: ((topY + baseY) / 2).toFixed(1), class: 'is-mid' }),
      h('line', { x1: 0, y1: baseY, x2: DAILY.w, y2: baseY, class: 'is-bottom' })));
    clear(wdayEl);
    clear(dayEl);
    wdayEl.style.gridTemplateColumns = `repeat(${days}, minmax(0, 1fr))`;
    dayEl.style.gridTemplateColumns = `repeat(${days}, minmax(0, 1fr))`;
    dailySvg.setAttribute('aria-label', `每日支出柱状图，${state.month}月共支出 ${formatMoney(total, symbol)}`);

    series.forEach((item, i) => {
      const isToday = isCurrent && item.day === today;
      const future = isFutureDay(item.day);
      const height = item.total > 0 ? Math.max(DAILY.least, (item.total / max) * DAILY.plot) : DAILY.stub;
      const x = i * pitch + (pitch - barW) / 2;
      const y = DAILY.h - DAILY.base - height;
      const isMax = item.total > 0 && item.total === max;
      // 旧柱子只负责展示（不再可点、无 tabindex / role / onclick），选日期交给下方大号日期按钮
      const g = h('g', {
        class: 'bar',
        'data-testid': 'bar',
        'data-day': item.day,
        style: { '--i': String(i) },
      },
      h('rect', {
        class: `bar-col${isToday ? ' is-today' : ''}${isMax ? ' is-max' : ''}`,
        'data-day': item.day,
        'data-total': item.total,
        x, y, width: barW, height, rx: barW / 2,
      }),
      h('rect', { class: 'bar-hit', x: i * pitch, y: 0, width: pitch, height: DAILY.h, fill: 'transparent' }));
      if (future) g.setAttribute('data-future', 'true');
      if (isToday) g.setAttribute('data-today', 'true');
      dailySvg.appendChild(g);

      // 星期行只跟随日号标注：没标日号的格子留空（仍保留 span 维持每天一格的列对齐）；
      // 日号只标 1 / 10 的倍数 / 今天 / 不相邻的月末（每格只有 ~10px 宽，两位数全标会挤成两行）
      const showNumber = labelDays.has(item.day);
      const isWeekend = [0, 6].includes((firstWeekday + i) % 7);
      const weekday = WEEKDAY_CHARS[(firstWeekday + i) % 7];
      wdayEl.appendChild(h('span', { class: `daily-wday${showNumber && isWeekend ? ' is-weekend' : ''}` }, showNumber ? weekday : ''));
      dayEl.appendChild(h('span', { class: `daily-day${isToday ? ' is-today' : ''}${future ? ' is-future' : ''}` }, showNumber ? String(item.day) : ''));
    });

    // 大号日期按钮：每天一个原生 button，≥44×44；aria-label 含日期与当天金额（无支出写“没有支出”）
    clear(dayPicksEl);
    dayPicksEl.setAttribute('aria-label', `${state.month}月日期，点按查看当天支出`);
    series.forEach((item) => {
      const isToday = isCurrent && item.day === today;
      const future = isFutureDay(item.day);
      const weekday = WEEKDAY_NAMES[new Date(ym.year, ym.month - 1, item.day).getDay()];
      const amountText = item.total > 0 ? `支出 ${formatMoney(item.total, symbol)}` : '没有支出';
      dayPicksEl.appendChild(h('button', {
        type: 'button',
        class: `day-pick${isToday ? ' is-today' : ''}${item.total > 0 ? ' has-expense' : ''}${future ? ' is-future' : ''}`,
        'data-testid': 'day-pick',
        'data-day': item.day,
        'aria-pressed': String(state.day === item.day),
        'aria-label': `${state.month}月${item.day}日 ${weekday}，${amountText}`,
        onclick: () => selectDay(item.day),
      }, h('span', { class: 'day-pick-num', 'aria-hidden': 'true' }, String(item.day))));
    });
    renderBarTip();
  }

  // 固定详情卡与选中态：未选日期显示“点按日期”提示；选中后显示日期、金额（或没有支出）与笔数。
  function renderBarTip() {
    dailySvg.classList.toggle('has-selected', state.day !== 0);
    for (const g of dailySvg.querySelectorAll('.bar')) {
      g.classList.toggle('is-selected', Number(g.getAttribute('data-day')) === state.day);
    }
    for (const button of dayPicksEl.querySelectorAll('.day-pick')) {
      const active = Number(button.getAttribute('data-day')) === state.day;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('is-selected', active);
    }
    const symbol = currency();
    const item = state.day > 0 ? series[state.day - 1] : null;
    if (!item) {
      barValueEl.textContent = '点按日期查看当天支出';
      barValueEl.classList.remove('is-selected');
      return;
    }
    const weekday = WEEKDAY_NAMES[new Date(state.year, state.month - 1, state.day).getDay()];
    const count = dayCounts[state.day - 1];
    barValueEl.textContent = item.total > 0
      ? `${state.month}月${state.day}日 ${weekday} · ${formatMoney(item.total, symbol)} · ${count} 笔`
      : `${state.month}月${state.day}日 ${weekday} · 没有支出`;
    barValueEl.classList.add('is-selected');
    restart(barValueEl, 'is-in');
  }

  // 趋势图：只在所在月份变化时整体重建（描边动画随之重播），之后点选月份只移动高亮与数值标签
  let trendBuilt = null;

  function renderTrend() {
    const key = keyOf(state);
    if (!trendBuilt || trendBuilt.key !== key) trendBuilt = buildTrend(key);
    applyTrendSelection();
  }

  function buildTrend(key) {
    const trend = monthlyTrend(ctx.store.listRecords(), key, 6);
    if (!trend.some((item) => item.month === state.trendKey)) state.trendKey = trend[trend.length - 1].month;
    const maxExpense = Math.max(1, ...trend.map((item) => item.expense));
    const maxIncome = Math.max(1, ...trend.map((item) => item.income));
    const colW = TREND.w / trend.length;
    const pointsOf = (field, max) => trend.map((item, i) => [
      colW * i + colW / 2,
      TREND.bottom - (item[field] / max) * (TREND.bottom - TREND.top),
    ]);
    const expensePoints = pointsOf('expense', maxExpense);
    const incomePoints = pointsOf('income', maxIncome);
    const expenseLine = smoothPath(expensePoints, TREND.top, TREND.bottom);
    const incomeLine = smoothPath(incomePoints, TREND.top, TREND.bottom);
    const area = (points, path) => `${path} L${points[points.length - 1][0].toFixed(1)} ${TREND.bottom} L${points[0][0].toFixed(1)} ${TREND.bottom} Z`;
    const cols = [];
    const nodes = [];
    const labels = [];

    trendTitle.textContent = '近 6 个月趋势';
    clear(trendSvg);
    trendSvg.appendChild(h('defs', {}, gradient('stats-grad-expense', 'grad-expense'), gradient('stats-grad-income', 'grad-income')));
    trendSvg.appendChild(h('g', { class: 'trend-grid', 'aria-hidden': 'true' },
      h('line', { x1: 0, y1: TREND.bottom, x2: TREND.w, y2: TREND.bottom }),
      h('line', { x1: 0, y1: (TREND.top + TREND.bottom) / 2, x2: TREND.w, y2: (TREND.top + TREND.bottom) / 2, class: 'is-mid' }),
      h('line', { x1: 0, y1: TREND.top, x2: TREND.w, y2: TREND.top, class: 'is-mid' })));
    // 每个月一列：透明热区承接触摸，rect.expense / rect.income 带 data-total（整月合计，单位分）
    trend.forEach((item, i) => {
      const g = h('g', {
        class: 'trend-col',
        'data-month': item.month,
        role: 'button',
        tabindex: 0,
        onclick: () => selectTrend(item.month),
        onkeydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            selectTrend(item.month);
          }
        },
      },
      h('rect', { class: 'trend-band', x: i * colW + 1, y: 2, width: colW - 2, height: TREND.h - 4, rx: 10 }),
      h('rect', { class: 'income', 'data-total': item.income, x: i * colW, y: 0, width: colW, height: TREND.h, fill: 'transparent' }),
      h('rect', { class: 'expense', 'data-total': item.expense, x: i * colW, y: 0, width: colW, height: TREND.h, fill: 'transparent' }));
      cols.push(g);
      trendSvg.appendChild(g);
    });
    trendSvg.appendChild(h('path', { class: 'trend-area', 'data-series': 'expense-area', d: area(expensePoints, expenseLine) }));
    trendSvg.appendChild(h('path', { class: 'trend-area', 'data-series': 'income-area', d: area(incomePoints, incomeLine) }));
    trendSvg.appendChild(trendLine('income', incomeLine));
    trendSvg.appendChild(trendLine('expense', expenseLine));
    trend.forEach((item, i) => {
      const pair = ['income', 'expense'].map((series) => {
        const point = series === 'income' ? incomePoints[i] : expensePoints[i];
        const node = h('circle', {
          class: 'trend-node',
          'data-series': series,
          cx: point[0].toFixed(1),
          cy: point[1].toFixed(1),
          r: 3.5,
          style: { '--i': String(i) },
        });
        trendSvg.appendChild(node);
        return node;
      });
      nodes.push(pair);
    });
    // 选中月份的两个数值直接标在节点旁（收入在节点上方，支出在节点下方，避免互相遮挡）
    const valueEls = {
      expense: h('text', { class: 'trend-value expense', x: 0, y: 0, 'text-anchor': 'middle' }),
      income: h('text', { class: 'trend-value income', x: 0, y: 0, 'text-anchor': 'middle' }),
    };
    trendSvg.appendChild(valueEls.expense);
    trendSvg.appendChild(valueEls.income);

    clear(trendLabels);
    trend.forEach((item) => {
      const month = Number(item.month.slice(5, 7));
      const label = h('span', {}, `${month}月`);
      labels.push(label);
      trendLabels.appendChild(label);
    });
    return { key, trend, expensePoints, incomePoints, cols, nodes, labels, valueEls };
  }

  function applyTrendSelection() {
    if (!trendBuilt) return;
    const { trend, expensePoints, incomePoints, cols, nodes, labels, valueEls } = trendBuilt;
    const symbol = currency();
    const sel = Math.max(0, trend.findIndex((item) => item.month === state.trendKey));
    const selected = trend[sel];
    trendKeyExpense.textContent = formatMoney(selected.expense, symbol);
    trendKeyIncome.textContent = formatMoney(selected.income, symbol);
    trend.forEach((item, i) => {
      const active = i === sel;
      cols[i].classList.toggle('is-active', active);
      cols[i].setAttribute('aria-pressed', String(active));
      cols[i].setAttribute('aria-label', `${Number(item.month.slice(5, 7))}月，支出 ${formatMoney(item.expense, symbol)}，收入 ${formatMoney(item.income, symbol)}`);
      nodes[i].forEach((node) => node.classList.toggle('is-active', active));
      labels[i].classList.toggle('is-active', active);
    });
    // 用 CSS transform 移动标签，切换月份时会平滑滑动
    valueEls.expense.style.transform = `translate(${expensePoints[sel][0].toFixed(1)}px, ${(expensePoints[sel][1] + 18).toFixed(1)}px)`;
    valueEls.income.style.transform = `translate(${incomePoints[sel][0].toFixed(1)}px, ${(incomePoints[sel][1] - 10).toFixed(1)}px)`;
    valueEls.expense.textContent = formatMoney(selected.expense, symbol);
    valueEls.income.textContent = formatMoney(selected.income, symbol);
  }

  // ---------- 分类预算 ----------
  function renderCatBudgets(records, ym, symbol) {
    // 只显示分类表里仍存在的分类，顺序跟随分类表
    const rows = categoryBudgetProgress(records, ctx.store.getCategoryBudgets(), ym)
      .map((row) => ({ row, index: categories.findIndex((item) => item.id === row.categoryId) }))
      .filter((item) => item.index !== -1)
      .sort((a, b) => a.index - b.index)
      .map((item) => item.row);
    clear(cbList);
    rows.forEach((row, index) => cbList.appendChild(budgetRow(row, index, symbol)));
    cbList.hidden = rows.length === 0;
    cbEmpty.hidden = rows.length > 0;
  }

  function budgetRow(row, index, symbol) {
    const category = categories.find((item) => item.id === row.categoryId) || {};
    const name = categoryName(row.categoryId);
    const status = row.spentCents > row.limitCents ? 'over' : row.pct >= 80 ? 'near' : 'ok';
    const color = /^#[0-9a-f]{6}$/i.test(category.color || '') ? category.color : 'var(--primary)';
    const iconTile = h('span', { class: 'cb-icon', style: { '--cat': color }, 'aria-hidden': 'true' });
    iconTile.innerHTML = icon(categoryIconName(category), { size: 20 });
    const note = row.spentCents > row.limitCents
      ? `已超支 ${formatMoney(row.spentCents - row.limitCents, symbol)}`
      : `还剩 ${formatMoney(row.limitCents - row.spentCents, symbol)}`;
    return h('li', {
      class: `cb-row is-${status}`,
      'data-testid': 'cat-budget-row',
      'data-category': row.categoryId,
      'data-spent': String(row.spentCents),
      'data-limit': String(row.limitCents),
      style: { '--i': String(index), '--width': `${Math.min(100, row.pct)}%` },
    },
      h('span', { class: 'cb-row-icon' }, iconTile),
      h('div', { class: 'cb-body' },
        h('div', { class: 'cb-line' },
          h('span', { class: 'cb-name' }, name),
          h('span', { class: 'cb-nums' },
            h('strong', {}, formatMoney(row.spentCents, symbol)), ` / ${formatMoney(row.limitCents, symbol)}`)),
        h('div', {
          class: 'cb-track',
          'data-testid': 'cat-budget-bar',
          role: 'progressbar',
          'aria-valuemin': 0,
          'aria-valuemax': 100,
          'aria-valuenow': row.pct,
          'aria-label': `${name}本月预算已用 ${row.pct}%`,
        }, h('i', { class: 'cb-fill' })),
        h('span', { class: 'cb-note' }, `已用 ${row.pct}% · ${note}`)),
      h('button', {
        class: 'icon-btn cb-edit', type: 'button', 'data-testid': 'cat-budget-open', 'data-category': row.categoryId,
        'aria-label': `修改${name}的预算`, onclick: () => openBudgetDialog(row.categoryId),
      }, iconEl('pencil', { size: 20 })));
  }

  // 分类预算对话框：分类 + 每月预算（元）。金额留空并保存 = 取消该分类的预算
  function openBudgetDialog(categoryId) {
    const ids = { title: 'cat-budget-title', category: 'cat-budget-category', amount: 'cat-budget-amount', error: 'cat-budget-error' };
    const symbol = currency();
    const expenseCategories = categories.filter((item) => item.kind === 'expense');
    const first = expenseCategories.some((item) => item.id === categoryId) ? categoryId : (expenseCategories[0] ? expenseCategories[0].id : '');
    // 分类：触发按钮 + 应用内选择面板（picker-sheet）代替原生下拉；selectedCategory 是当前分类 id
    let selectedCategory = first;
    const budgetCategoryName = (id) => {
      const found = expenseCategories.find((item) => item.id === id);
      return found ? found.name : '没有可选分类';
    };
    const categoryEl = pickerTrigger({
      id: ids.category,
      testId: 'cat-budget-category',
      value: selectedCategory,
      label: budgetCategoryName(selectedCategory),
      ariaLabel: '分类',
      attrs: { 'aria-describedby': ids.error },
      onClick: () =>
        openPicker({
          title: '选择分类',
          options: expenseCategories.length
            ? expenseCategories.map((item) => ({ value: item.id, label: item.name }))
            : [{ value: '', label: '没有可选分类' }],
          value: selectedCategory,
          onPick: (value) => {
            selectedCategory = value;
            setPickerTrigger(categoryEl, value, budgetCategoryName(value));
            errorEl.textContent = '';
            syncAmount();
          },
        }),
    });
    const amountInput = h('input', {
      type: 'text', id: ids.amount, 'data-testid': 'cat-budget-amount', inputmode: 'decimal', autocomplete: 'off',
      enterkeyhint: 'done', maxlength: 12, placeholder: '留空则取消预算', 'aria-describedby': ids.error,
      // openModal 会在下一帧聚焦 [autofocus]：必须是金额框本身。若聚焦落到面板上，恰好发生在输入框获焦与按键之间时会把焦点抢走
      autofocus: true,
    });
    const errorEl = h('p', { class: 'book-error', id: ids.error, 'data-testid': 'cat-budget-error', role: 'alert' });
    // 切换分类时，金额框跟着显示该分类现有的预算
    const syncAmount = () => {
      const cents = ctx.store.getCategoryBudgets()[selectedCategory];
      amountInput.value = cents ? formatAmount(cents) : '';
    };
    syncAmount();
    const dialogIcon = h('span', { class: 'cb-dialog-icon', 'aria-hidden': 'true' }, iconEl('budget', { size: 22 }));
    const form = h('form', {
      class: 'cat-budget-dialog',
      novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        save();
      },
    },
      h('div', { class: 'account-dialog-head' }, dialogIcon,
        h('div', { class: 'account-dialog-text' },
          h('h2', { class: 'dialog-title', id: ids.title }, '设置分类预算'),
          h('p', { class: 'dialog-message' }, '只统计当月的支出；金额留空并保存，即取消该分类的预算。'))),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.category }, '分类'), categoryEl),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.amount }, '每月预算（元）'),
        h('div', { class: 'account-amount' }, h('span', { class: 'account-currency', 'aria-hidden': 'true' }, symbol), amountInput)),
      errorEl,
      h('div', { class: 'dialog-actions' },
        h('button', {
          class: 'btn btn-ghost', type: 'button', 'data-testid': 'cat-budget-cancel',
          onclick: () => { modal.close(); },
        }, '取消'),
        h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'cat-budget-save' }, '保存')));
    const modal = openModal(form, {
      attrs: { 'data-testid': 'cat-budget-dialog', 'aria-labelledby': ids.title },
      closeOnBackdrop: false,
    });

    function save() {
      const id = selectedCategory;
      if (!id) {
        errorEl.textContent = '请先选择分类';
        return;
      }
      const text = amountInput.value.trim();
      if (text !== '') {
        const cents = parseAmount(text);
        if (cents === null) {
          errorEl.textContent = '金额格式不正确，最多两位小数';
          amountInput.focus();
          return;
        }
        ctx.store.setCategoryBudget(id, cents);
        ctx.toast(`已设置「${categoryName(id)}」的每月预算 ${formatMoney(cents, currency())}`);
      } else if (ctx.store.setCategoryBudget(id, 0)) {
        ctx.toast(`已取消「${categoryName(id)}」的预算`);
      } else {
        ctx.toast(`「${categoryName(id)}」还没有设置预算`);
      }
      modal.close();
      renderCatBudgets(ctx.store.listRecords(), { year: state.year, month: state.month }, currency());
    }
  }

  // ---------- 净资产 ----------
  // 数据或货币变了才整体重建（描边动画随之重播），之后点选月份只移动选中点与数值标签
  let nwBuilt = null;

  function renderNetWorth(records, symbol) {
    const series = netWorthSeries(records, ctx.store.getAccounts(), new Date(), NET_WORTH.months);
    const same = nwBuilt && nwBuilt.symbol === symbol && nwBuilt.series.length === series.length
      && nwBuilt.series.every((item, i) => item.ym === series[i].ym && item.cents === series[i].cents);
    if (!same) nwBuilt = buildNetWorth(series, symbol);
    applyNetWorthSelection();
  }

  function buildNetWorth(series, symbol) {
    if (!series.some((item) => item.ym === state.nwKey)) state.nwKey = series.length ? series[series.length - 1].ym : '';
    // 纵轴范围按数据自适应：上下各留 15% 余量；全部相等时在值的附近各留 10%
    const values = series.map((item) => item.cents);
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    const room = hi === lo ? Math.max(100, Math.abs(lo) / 10) : (hi - lo) * 0.15;
    lo -= room;
    hi += room;
    const plotW = NET_WORTH.w - NET_WORTH.left - NET_WORTH.right;
    const colW = plotW / Math.max(1, series.length);
    const valueAt = (y) => hi - ((y - NET_WORTH.top) / (NET_WORTH.bottom - NET_WORTH.top)) * (hi - lo);
    const yOf = (value) => NET_WORTH.bottom - ((value - lo) / (hi - lo)) * (NET_WORTH.bottom - NET_WORTH.top);
    const points = series.map((item, i) => [NET_WORTH.left + colW * i + colW / 2, yOf(item.cents)]);
    const line = smoothPath(points, NET_WORTH.top, NET_WORTH.bottom);
    // 面积画到 0 值线；0 不在范围内时画到底边
    const zeroY = yOf(0);
    const hasZero = zeroY >= NET_WORTH.top && zeroY <= NET_WORTH.bottom;
    const baseY = hasZero ? zeroY : NET_WORTH.bottom;
    const area = `${line} L${points[points.length - 1][0].toFixed(1)} ${baseY.toFixed(1)} L${points[0][0].toFixed(1)} ${baseY.toFixed(1)} Z`;
    const gridX2 = NET_WORTH.w - NET_WORTH.right;
    const ticks = [
      { y: NET_WORTH.top, class: 'is-top' },
      { y: (NET_WORTH.top + NET_WORTH.bottom) / 2, class: 'is-mid' },
      { y: NET_WORTH.bottom, class: 'is-bottom' },
    ];
    const cols = [];
    const nodes = [];
    const labels = [];

    clear(nwSvg);
    nwSvg.appendChild(h('defs', {}, gradient('nw-grad', 'grad-net')));
    nwSvg.appendChild(h('g', { class: 'nw-grid', 'aria-hidden': 'true' },
      ...ticks.map((tick) => h('line', { x1: NET_WORTH.left, y1: tick.y.toFixed(1), x2: gridX2, y2: tick.y.toFixed(1), class: tick.class })),
      hasZero
        ? h('line', { class: 'is-zero', x1: NET_WORTH.left, y1: zeroY.toFixed(1), x2: gridX2, y2: zeroY.toFixed(1) })
        : null,
      ...ticks.map((tick) => h('text', { class: 'nw-tick', x: NET_WORTH.left - 6, y: (tick.y + 3.5).toFixed(1), 'text-anchor': 'end' },
        compactMoney(Math.round(valueAt(tick.y)), symbol)))));
    // 每个月一列：只负责选中高亮与悬停提示（T-247：月份选择交给下方 ≥44px 的大号按钮，旧列不再可点）
    series.forEach((item, i) => {
      const g = h('g', {
        class: 'nw-col',
        'data-month': item.ym,
      },
        h('title', {}, `${item.ym} ${netMoney(item.cents, symbol)}`),
        h('rect', {
          class: 'nw-band',
          x: (NET_WORTH.left + colW * i + 1).toFixed(1),
          y: 2,
          width: Math.max(0, colW - 2).toFixed(1),
          height: NET_WORTH.h - 4,
          rx: 8,
        }),
        h('rect', {
          class: 'nw-hit',
          x: (NET_WORTH.left + colW * i).toFixed(1),
          y: 0,
          width: colW.toFixed(1),
          height: NET_WORTH.h,
          fill: 'transparent',
        }));
      cols.push(g);
      nwSvg.appendChild(g);
    });
    nwSvg.appendChild(h('path', { class: 'nw-area', d: area }));
    const path = h('path', { class: 'nw-line', d: line });
    path.setAttribute('pathLength', '1');
    nwSvg.appendChild(path);
    series.forEach((item, i) => {
      const latest = i === series.length - 1;
      const node = h('circle', {
        class: `nw-node${latest ? ' is-latest' : ''}`,
        cx: points[i][0].toFixed(1),
        cy: points[i][1].toFixed(1),
        r: latest ? 4.5 : 3,
        style: { '--i': String(i) },
      });
      nwSvg.appendChild(node);
      nodes.push(node);
    });
    // 选中月份的数值标在节点旁（位置由 CSS transform 写入）
    const valueEl = h('text', { class: 'nw-value', x: 0, y: 0, 'text-anchor': 'middle' });
    nwSvg.appendChild(valueEl);

    clear(nwLabels);
    const buttons = [];
    clear(nwMonthsEl);
    series.forEach((item) => {
      const month = Number(item.ym.slice(5, 7));
      const year = item.ym.slice(0, 4);
      const label = h('span', {}, `${month}月`);
      labels.push(label);
      nwLabels.appendChild(label);
      // 原生 button：≥44×44，aria-label 含“N月”和“净资产”，aria-pressed 与选中月同步
      const button = h('button', {
        type: 'button',
        class: 'nw-month',
        'data-testid': 'nw-month',
        'data-month': item.ym,
        'aria-pressed': String(item.ym === state.nwKey),
        'aria-label': `${year}年${month}月，净资产 ${netMoney(item.cents, symbol)}`,
        onclick: () => selectNetWorth(item.ym),
      }, `${month}月`);
      buttons.push(button);
      nwMonthsEl.appendChild(button);
    });
    return { series, symbol, points, cols, nodes, labels, valueEl, buttons };
  }

  function applyNetWorthSelection() {
    if (!nwBuilt || !nwBuilt.series.length) return;
    const { series, points, cols, nodes, labels, valueEl, buttons } = nwBuilt;
    const symbol = currency();
    const sel = Math.max(0, series.findIndex((item) => item.ym === state.nwKey));
    series.forEach((item, i) => {
      const active = i === sel;
      cols[i].classList.toggle('is-active', active);
      nodes[i].classList.toggle('is-active', active);
      labels[i].classList.toggle('is-active', active);
      buttons[i].setAttribute('aria-pressed', String(active));
      buttons[i].classList.toggle('is-selected', active);
    });
    // 靠近顶部时标在节点下方，其余标在上方
    const [x, y] = points[sel];
    valueEl.style.transform = `translate(${x.toFixed(1)}px, ${(y + (y < NET_WORTH.top + 18 ? 20 : -10)).toFixed(1)}px)`;
    valueEl.textContent = netMoney(series[sel].cents, symbol);
    const activeYm = series[sel].ym;
    nwSvg.setAttribute('aria-label', `近 12 个月净资产折线，${Number(activeYm.slice(0, 4))}年${Number(activeYm.slice(5, 7))}月为 ${netMoney(series[sel].cents, symbol)}`);

    const latest = series[series.length - 1];
    const prev = series[series.length - 2];
    const diff = latest.cents - (prev ? prev.cents : 0);
    setAmount(nwAmountEl, netMoney(latest.cents, symbol));
    nwAmountEl.classList.toggle('negative', latest.cents < 0);
    nwDeltaEl.className = `nw-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat'}`;
    nwDeltaEl.textContent = prev
      ? (diff === 0 ? '与上月持平' : `较上月 ${diff > 0 ? '+' : '−'}${formatMoney(Math.abs(diff), symbol)}`)
      : '';
  }

  function renderReport(records, ym, symbol, isCurrent) {
    const total = daysInMonth(ym.year, ym.month);
    const today = isCurrent ? now.getDate() : total;
    const report = monthReport(records, records, { year: ym.year, month: ym.month, today });
    reportTitle.textContent = isCurrent ? '本月报告' : `${ym.month}月报告`;
    reportHint.textContent = isCurrent ? `截至 ${ym.month}月${today}日` : `${ym.month}月共 ${total} 天`;
    setAmount(avgValue, formatMoney(report.avgDailyCents, symbol));
    avgNote.textContent = isCurrent ? `按已过 ${today} 天计算` : '按整月计算';
    setAmount(maxValue, formatMoney(report.maxExpenseCents, symbol));
    const maxRecord = report.maxExpenseRecordId ? records.find((record) => record.id === report.maxExpenseRecordId) : null;
    maxNote.textContent = maxRecord
      ? `${categoryName(maxRecord.categoryId)} · ${Number(maxRecord.date.slice(8, 10))}日`
      : '本月没有支出';

    if (report.momRatio === null) {
      momValue.textContent = '—';
      momValue.className = 'report-value';
      momNote.textContent = '上月没有支出';
    } else {
      const down = report.momRatio < 0;
      momValue.textContent = `${down ? '↓' : '↑'}${Math.abs(report.momRatio * 100).toFixed(0)}%`;
      momValue.className = `report-value ${down ? 'down' : 'up'}`;
      momNote.textContent = down ? '比上月省了' : '比上月多花了';
    }
    if (report.savingsRate === null) {
      rateValue.textContent = '—';
      rateValue.className = 'report-value';
      rateNote.textContent = '本月没有收入';
    } else {
      rateValue.textContent = percentText(report.savingsRate, 0);
      rateValue.className = 'report-value down';
      rateNote.textContent = `收入 ${formatMoney(report.incomeCents, symbol)}`;
    }
    setAmount(projectedValue, formatMoney(report.projectedExpenseCents, symbol));
    projectedFill.style.width = `${Math.min(100, (today / total) * 100)}%`;
    projectedFoot.textContent = isCurrent
      ? `已过 ${today} 天 · 还剩 ${total - today} 天 · 按日均 ${formatMoney(report.avgDailyCents, symbol)} 估算`
      : `日均 ${formatMoney(report.avgDailyCents, symbol)} × ${total} 天`;
  }

  // 趋势线：pathLength="1" 让描边动画只需在 0 ~ 1 之间过渡 stroke-dashoffset
  function trendLine(series, d) {
    const path = h('path', { class: 'trend-line', 'data-series': series, d });
    path.setAttribute('pathLength', '1');
    return path;
  }

  function categoryName(categoryId) {
    const category = categories.find((item) => item.id === categoryId);
    return category && typeof category.name === 'string' ? category.name : categoryId;
  }

  function renderYear(records, symbol) {
    const yearKey = `${state.year}-`;
    const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, expense: 0, income: 0 }));
    let expenseCount = 0;
    for (const record of records) {
      if (!record.date.startsWith(yearKey)) continue;
      if (record.kind === 'expense') expenseCount += 1;
      const bucket = months[Number(record.date.slice(5, 7)) - 1];
      if (!bucket) continue;
      bucket[record.kind === 'income' ? 'income' : 'expense'] += record.amountCents;
    }
    const yearExpense = months.reduce((sum, item) => sum + item.expense, 0);
    const yearIncome = months.reduce((sum, item) => sum + item.income, 0);
    const avg = Math.round(yearExpense / 12);
    const isCurrentYear = state.year === now.getFullYear();
    const currentMonth = isCurrentYear ? now.getMonth() + 1 : 0;
    const peak = months.reduce((best, item) => (item.expense > best.expense ? item : best), months[0]);

    heroLabel.textContent = `${state.year}年支出`;
    // 年模式头卡笔数同样只算支出；「最高 M月」放在胶囊内的后一个节点，stats-count 只保留笔数
    heroCountEl.textContent = expenseCount > 0 ? `共 ${expenseCount} 笔` : '还没有记录';
    heroPeakEl.textContent = expenseCount > 0 && peak.expense > 0 ? ` · 最高 ${peak.month}月` : '';
    setAmount(yearExpenseEl, formatMoney(yearExpense, symbol));
    setAmount(yearIncomeEl, formatMoney(yearIncome, symbol));
    setAmount(yearBalanceEl, signedMoney(yearIncome - yearExpense, symbol));
    yearBalanceEl.classList.toggle('negative', yearIncome < yearExpense);
    setAmount(yearAvgEl, formatMoney(avg, symbol));

    yearTitle.textContent = `${state.year}年每月收支`;
    yearAvgChip.textContent = `月均支出 ${formatMoney(avg, symbol)}`;

    const maxExpense = Math.max(1, ...months.map((item) => item.expense));
    const maxIncome = Math.max(1, ...months.map((item) => item.income));
    const colW = YEAR.w / 12;
    const barW = Math.min(colW * 0.34, 9);
    const heightOf = (value, max) => (value > 0 ? Math.max(2, (value / max) * (YEAR.bottom - YEAR.top)) : 2);
    const avgY = (YEAR.bottom - (avg / maxExpense) * (YEAR.bottom - YEAR.top)).toFixed(1);
    clear(yearSvg);
    yearSvg.appendChild(h('defs', {}, gradient('year-grad-expense', 'grad-max')));
    yearSvg.appendChild(h('line', { class: 'year-avg', x1: 0, y1: avgY, x2: YEAR.w, y2: avgY }));
    months.forEach((item, i) => {
      const cx = colW * i + colW / 2;
      const he = heightOf(item.expense, maxExpense);
      const hi = heightOf(item.income, maxIncome);
      const current = isCurrentYear && item.month === currentMonth;
      // 旧年柱只负责展示（不再可点、无 tabindex / role / onclick），跳转月份交给下方大号按钮
      const g = h('g', {
        class: `year-bar${current ? ' is-current' : ''}`,
        'data-testid': 'year-bar',
        'data-month': item.month,
        style: { '--i': String(i) },
      },
      current ? h('rect', { class: 'year-band', x: (colW * i + 1).toFixed(1), y: 2, width: (colW - 2).toFixed(1), height: YEAR.h - 4, rx: 8 }) : null,
      h('rect', { class: 'income', 'data-total': item.income, x: (cx + 1.5).toFixed(1), y: (YEAR.bottom - hi).toFixed(1), width: barW.toFixed(1), height: hi.toFixed(1), rx: 3 }),
      h('rect', { class: 'expense', 'data-total': item.expense, x: (cx - 1.5 - barW).toFixed(1), y: (YEAR.bottom - he).toFixed(1), width: barW.toFixed(1), height: he.toFixed(1), rx: 3 }),
      h('rect', { class: 'year-hit', x: (colW * i).toFixed(1), y: 0, width: colW.toFixed(1), height: YEAR.h, fill: 'transparent' }));
      if (current) g.setAttribute('data-current', 'true');
      yearSvg.appendChild(g);
    });
    clear(yearLabels);
    months.forEach((item) => {
      const current = isCurrentYear && item.month === currentMonth;
      yearLabels.appendChild(h('span', { class: current ? 'is-current' : '' }, `${item.month}月`));
    });
    // 大号月份按钮：原生 button，≥44×44；点击 / Enter / Space 跳到该月并切回月模式
    clear(yearMonthsEl);
    months.forEach((item) => {
      yearMonthsEl.appendChild(h('button', {
        type: 'button',
        class: 'year-month',
        'data-testid': 'year-month',
        'data-month': item.month,
        'aria-pressed': String(item.month === state.month),
        'aria-label': `${state.year}年${item.month}月，查看该月明细`,
        onclick: () => jumpToMonth(item.month),
      }, `${item.month}月`));
    });
  }

  render();
  return {
    unmount() {},
  };
}
