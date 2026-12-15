// js/views/stats.js — 统计页：月份切换、月汇总、分类占比（环图 + 图例）、每日支出柱状图、近 6 个月收支趋势
// 契约：导出 mount(container, ctx)。
// 数据：ctx.store.listRecords() 取全部记录，交给 stats.js 的纯函数按“当前显示月”筛选；分类与货币符号来自 ctx.categories() / ctx.settings()。
// 月份：默认当前月（本地时区）；切换月份只改本页状态并重渲染，不改 hash。趋势图始终以当前显示月为终点（近 6 个月）。
// 类型切换（支出 / 收入）只影响环图与图例；每日柱状图固定显示支出。
// 图表：js/charts.js 的 donutChart / barChart / trendChart（纯函数，创建元素时传入 document）；本页负责取数、文案与排版。
// 空数据：所有 data-testid 容器都保留（环图为灰色底环、柱子高度为 0），并显示“本月还没有支出 / 收入”。

import { h, clear, mountView, setAmountText, formatMoney } from '../ui.js';
import { breakdownByCategory, dailySeries, monthlyTrend, monthLabel, shiftMonth, summarize } from '../stats.js';
import { barChart, donutChart, trendChart } from '../charts.js';

const KIND_TEXT = { expense: '支出', income: '收入' };
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
const TREND_MONTHS = 6;

// 分类颜色 → 图标底色：给颜色加约 13% 的透明度
function tint(color) {
  return HEX_COLOR_RE.test(color) ? `${color}22` : `${FALLBACK_COLOR}22`;
}

// 与明细页一致的月份切换箭头（兼作 data-key 的触摸目标）
function chevron(direction, doc) {
  return h('svg', { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: direction === 'prev' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6' }));
}

// 结余：正数不加符号，负数前面加负号（结余为 0 时显示 0.00）
function signedMoney(cents, symbol) {
  const abs = Math.abs(cents);
  return cents < 0 ? `-${formatMoney(abs, symbol)}` : formatMoney(abs, symbol);
}

// 占比 → 百分比文字（保留 1 位小数）
function percent(ratio) {
  return `${(ratio * 100).toFixed(1)}%`;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

export function mount(container, ctx) {
  const store = ctx.store;
  const doc = container.ownerDocument;
  const now = new Date();
  const state = { year: now.getFullYear(), month: now.getMonth() + 1, kind: 'expense' };

  // ---------- 骨架（只建一次；之后只更新内容，这样月份按钮的焦点与页面滚动位置都不会丢） ----------
  const labelEl = h('span', { class: 'month-label', 'data-testid': 'month-label', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const prevButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-prev', 'aria-label': '上一个月', onclick: () => shift(-1) }, chevron('prev', doc));
  const nextButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-next', 'aria-label': '下一个月', onclick: () => shift(1) }, chevron('next', doc));
  const expenseEl = h('span', { class: 'summary-value' });
  const incomeEl = h('span', { class: 'summary-value' });
  const balanceEl = h('span', { class: 'summary-value' });
  const kindButtons = {
    expense: h('button', { type: 'button', 'data-testid': 'stat-kind-expense', 'aria-pressed': 'true', onclick: () => setKind('expense') }, '支出'),
    income: h('button', { type: 'button', 'data-testid': 'stat-kind-income', 'aria-pressed': 'false', onclick: () => setKind('income') }, '收入'),
  };
  const donutEl = h('div', { class: 'donut-wrap' });
  const legendEl = h('ul', { class: 'legend', 'data-testid': 'legend' });
  const dailyEl = h('div', { class: 'chart-box' });
  const trendEl = h('div', { class: 'chart-box' });

  // 切换月份：只改本页状态，不改 hash
  function shift(delta) {
    const next = shiftMonth({ year: state.year, month: state.month }, delta);
    state.year = next.year;
    state.month = next.month;
    render();
  }

  // 切换统计类型（支出 / 收入）：只影响环图与图例
  function setKind(kind) {
    if (kind === state.kind) return;
    state.kind = kind;
    for (const name of ['expense', 'income']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
    render();
  }

  // 当前显示月的全部数据：汇总、分类占比、每日支出、趋势
  function render() {
    const records = store.listRecords();
    const currency = ctx.settings().currency || '¥';
    const ym = { year: state.year, month: state.month };
    const summary = summarize(records, ym);
    labelEl.textContent = monthLabel(ym.year, ym.month);
    // 金额很长（如 ¥10000201.99）时由 setAmountText 缩小字号，避免在窄格子里折行
    setAmountText(expenseEl, formatMoney(summary.expense, currency));
    setAmountText(incomeEl, formatMoney(summary.income, currency));
    setAmountText(balanceEl, signedMoney(summary.balance, currency));
    balanceEl.classList.toggle('negative', summary.balance < 0);
    renderBreakdown(records, ym, currency);
    renderDaily(records, ym, currency);
    renderTrend(records, ym);
  }

  // 分类占比：环图（中心显示合计）+ 图例
  function renderBreakdown(records, ym, currency) {
    const segments = breakdownByCategory(records, ctx.categories(), { ...ym, kind: state.kind });
    const total = segments.reduce((sum, item) => sum + item.total, 0);
    const kindText = KIND_TEXT[state.kind];
    const svg = donutChart(segments, { doc });
    const totalText = formatMoney(total, currency);
    svg.setAttribute('aria-label', segments.length
      ? `分类占比（${kindText}）：${segments.map((item) => `${item.name} ${percent(item.ratio)}`).join('，')}`
      : `本月还没有${kindText}`);
    clear(donutEl);
    donutEl.appendChild(svg);
    donutEl.appendChild(h('div', { class: 'donut-center' },
      // 金额位数多时（如 ¥10000191.99）改用小一号字，尽量保持在环内不折行
      h('span', { class: totalText.length > 9 ? 'donut-center-amount is-long' : 'donut-center-amount' }, totalText),
      h('span', { class: 'donut-center-label' }, `${kindText}合计`)));

    clear(legendEl);
    if (!segments.length) {
      legendEl.appendChild(h('li', { class: 'legend-empty', 'data-testid': 'legend-empty' }, `本月还没有${kindText}`));
      return;
    }
    for (const item of segments) {
      legendEl.appendChild(h('li', { class: 'legend-item', 'data-cat': item.categoryId },
        h('span', { class: 'category-icon legend-icon', style: { background: tint(item.color) }, 'aria-hidden': 'true' }, item.icon || '🏷️'),
        h('span', { class: 'legend-name' }, item.name),
        h('span', { class: 'legend-amount' }, formatMoney(item.total, currency)),
        h('span', { class: 'legend-ratio' }, percent(item.ratio))));
    }
  }

  // 每日支出：柱状图 + 横轴刻度；本月没有支出时柱子高度为 0 并显示提示
  function renderDaily(records, ym, currency) {
    const series = dailySeries(records, { ...ym, kind: 'expense' });
    const total = series.reduce((sum, item) => sum + item.total, 0);
    const svg = barChart(series, { doc });
    svg.setAttribute('aria-label', total > 0 ? `每日支出柱状图，本月共支出 ${formatMoney(total, currency)}` : '本月还没有支出');
    clear(dailyEl);
    dailyEl.appendChild(svg);
    dailyEl.appendChild(axis(series.length));
    if (total === 0) dailyEl.appendChild(h('p', { class: 'chart-empty', 'data-testid': 'daily-empty' }, '本月还没有支出'));
  }

  // 趋势：始终以当前显示月为终点，往前取近 6 个月
  function renderTrend(records, ym) {
    const months = monthlyTrend(records, `${ym.year}-${pad2(ym.month)}`, 6);
    const svg = trendChart(months, { doc });
    svg.setAttribute('aria-label', `近 ${TREND_MONTHS} 个月收支趋势`);
    clear(trendEl);
    trendEl.appendChild(svg);
  }

  // 横轴刻度：1 日、每 5 天、月末；按天数百分比定位，与拉伸后的柱子对齐
  function axis(days) {
    const marks = [1];
    for (let day = 5; day < days; day += 5) marks.push(day);
    if (days > 1) marks.push(days);
    return h('div', { class: 'chart-axis', 'aria-hidden': 'true' }, ...marks.map((day, index) => h('span', {
      class: index === 0 ? 'is-first' : index === marks.length - 1 ? 'is-last' : null,
      style: { left: `${((day - 0.5) / days) * 100}%` },
    }, String(day))));
  }

  mountView(container, h('section', { class: 'page stats-page', 'data-testid': 'stats-view' },
    h('header', { class: 'header stats-header' }, h('h1', { class: 'visually-hidden' }, '统计'), prevButton, labelEl, nextButton),
    h('div', { class: 'card month-summary stats-summary' },
      h('div', { class: 'summary-item', 'data-testid': 'stat-expense' }, h('span', { class: 'summary-label' }, '支出'), expenseEl),
      h('div', { class: 'summary-item income', 'data-testid': 'stat-income' }, h('span', { class: 'summary-label' }, '收入'), incomeEl),
      h('div', { class: 'summary-item', 'data-testid': 'stat-balance' }, h('span', { class: 'summary-label' }, '结余'), balanceEl)),
    h('div', { class: 'card stats-chart', 'data-testid': 'stat-breakdown' },
      h('div', { class: 'chart-head' },
        h('h2', { class: 'card-title' }, '分类占比'),
        h('div', { class: 'segmented stats-kind', role: 'group', 'aria-label': '统计类型' }, kindButtons.expense, kindButtons.income)),
      donutEl, legendEl),
    h('div', { class: 'card stats-chart' }, h('h2', { class: 'card-title' }, '每日支出'), dailyEl),
    h('div', { class: 'card stats-chart' },
      h('h2', { class: 'card-title' }, `近 ${TREND_MONTHS} 个月趋势`), trendEl,
      h('div', { class: 'chart-legend', 'aria-hidden': 'true' },
        h('span', null, h('i', { class: 'expense' }), '支出'),
        h('span', null, h('i', { class: 'income' }), '收入')))));

  render();
}
