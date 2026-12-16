// js/views/stats.js — 统计页 2.0
// 职责：月模式（分类环图 + 图例占比条 / 每日支出柱 / 近 6 个月趋势折线 / 本月报告）
//      与年模式（12 个月分组柱 + 年度合计 + 月均支出）。
// 约定：
//   - 图表全部手写 SVG（viewBox 固定、宽度自适应），不依赖 js/charts.js；
//   - 金额一律以「分」计算，展示时才格式化；data-total 属性为整数字符串（分），供测试与调试读取；
//   - 所有可点控件 ≥ 44×44：细柱 / 年柱本身不做可点角色，改为整列透明热区承接触摸；
//   - 页面内部的状态切换（月份 / 类型 / 模式）都就地重绘，不重新挂载视图；
//   - 不渲染 emoji：分类图标一律走 icons.js。
import { h, mountView, setAmountText, formatMoney, clear } from '../ui.js';
import {
  breakdownByCategory, dailySeries, monthlyTrend, monthReport, monthLabel, shiftMonth, summarize, daysInMonth,
} from '../stats.js';
import { icon, iconEl, categoryIconName } from '../icons.js';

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

const pad2 = (n) => String(n).padStart(2, '0');
const keyOf = (ym) => `${ym.year}-${pad2(ym.month)}`;

function percentText(ratio, digits = 1) {
  return `${(Math.max(0, Number(ratio) || 0) * 100).toFixed(digits)}%`;
}

// 带符号金额：结余为负时前面加负号
function signedMoney(cents, symbol) {
  return cents < 0 ? `-${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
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
    day: 0, // 每日柱中选中的日期（0 = 未选中）
    focusCat: '', // 图例中高亮的分类
    trendKey: '', // 趋势图中选中的月份（YYYY-MM）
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
  const heroChip = h('span', { class: 'stats-hero-chip' });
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

  // ---------- 每日支出柱 ----------
  const barValueEl = h('div', { class: 'bar-value', 'data-testid': 'bar-value', role: 'status', 'aria-live': 'polite', hidden: true });
  const dailySvg = svgRoot('daily-svg', DAILY.w, DAILY.h, {},
    h('defs', {}, gradient('daily-grad-today', 'grad-today'), gradient('daily-grad-max', 'grad-max')));
  const wdayEl = h('div', { class: 'daily-labels' });
  const dayEl = h('div', { class: 'daily-labels daily-days' });
  const dailyEl = h('div', { class: 'daily', 'data-testid': 'daily-bars' }, barValueEl, dailySvg, wdayEl, dayEl);
  const dailyCard = h('section', { class: 'card stats-card', 'data-testid': 'daily-card', style: { '--i': 1 } },
    cardHead('每日支出', null, '点按柱子查看金额'),
    dailyEl);

  // ---------- 近 6 个月趋势 ----------
  const trendSvg = svgRoot('trend-svg', TREND.w, TREND.h, { 'aria-label': '近 6 个月收支趋势' },
    h('defs', {}, gradient('stats-grad-expense', 'grad-expense'), gradient('stats-grad-income', 'grad-income')));
  const trendLabels = h('div', { class: 'trend-labels' });
  const trendEl = h('div', { class: 'trend', 'data-testid': 'trend' }, trendSvg, trendLabels);
  const trendKeyExpense = h('strong');
  const trendKeyIncome = h('strong');
  const trendTitle = h('span');
  const trendCard = h('section', { class: 'card stats-card', 'data-testid': 'trend-card', style: { '--i': 2 } },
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
  const reportCard = h('section', { class: 'card stats-card report', 'data-testid': 'report', style: { '--i': 3 } },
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
  const yearCard = h('section', { class: 'card stats-card', 'data-testid': 'year-chart', style: { '--i': 0 } },
    h('div', { class: 'stats-card-head' }, yearTitle, yearAvgChip),
    yearSvg,
    yearLabels,
    h('p', { class: 'trend-note' }, '各按自身峰值缩放 · 点按某月查看该月明细'));

  const monthCards = [breakdownCard, dailyCard, trendCard, reportCard];
  const section = h('section', { class: 'page stats-page', 'data-testid': 'stats-view' },
    header, hero, ...monthCards);
  mountView(container, section);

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

  function selectTrend(month) {
    state.trendKey = month;
    renderTrend();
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

  // ---------- 绘制 ----------
  function syncMode() {
    const year = state.mode === 'year';
    yearBody.hidden = !year;
    monthBody.hidden = year;
    if (year) {
      monthCards.forEach((el) => el.remove());
      if (!yearCard.isConnected) section.appendChild(yearCard);
    } else {
      yearCard.remove();
      monthCards.forEach((el) => {
        if (!el.isConnected) section.appendChild(el);
      });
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
    heroLabel.textContent = isCurrent ? '本月支出' : `${state.month}月支出`;
    heroChip.textContent = summary.count > 0 ? `共 ${summary.count} 笔` : '还没有记录';
    setAmount(expenseEl, formatMoney(summary.expense, symbol));
    setAmount(incomeEl, formatMoney(summary.income, symbol));
    setAmount(balanceEl, signedMoney(summary.balance, symbol));
    balanceEl.classList.toggle('negative', summary.balance < 0);

    renderBreakdown();
    renderDaily(records, ym, symbol, isCurrent);
    renderTrend();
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

    clear(dailySvg);
    // 清空时连同渐变定义一起去掉了，这里补回
    dailySvg.appendChild(h('defs', {}, gradient('daily-grad-today', 'grad-today'), gradient('daily-grad-max', 'grad-max')));
    clear(wdayEl);
    clear(dayEl);
    wdayEl.style.gridTemplateColumns = `repeat(${days}, minmax(0, 1fr))`;
    dayEl.style.gridTemplateColumns = `repeat(${days}, minmax(0, 1fr))`;
    dailySvg.setAttribute('aria-label', `每日支出柱状图，${state.month}月共支出 ${formatMoney(series.reduce((s, item) => s + item.total, 0), symbol)}`);

    series.forEach((item, i) => {
      const isToday = isCurrent && item.day === today;
      const future = isFutureMonth || (isCurrent && item.day > today);
      const height = item.total > 0 ? Math.max(DAILY.least, (item.total / max) * DAILY.plot) : DAILY.stub;
      const x = i * pitch + (pitch - barW) / 2;
      const y = DAILY.h - DAILY.base - height;
      const isMax = item.total > 0 && item.total === max;
      const g = h('g', {
        class: 'bar',
        'data-testid': 'bar',
        'data-day': item.day,
        style: { '--i': String(i) },
        onclick: () => selectDay(item.day),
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

      const weekday = WEEKDAY_CHARS[(firstWeekday + i) % 7];
      wdayEl.appendChild(h('span', { class: `daily-wday${[0, 6].includes((firstWeekday + i) % 7) ? ' is-weekend' : ''}` }, weekday));
      // 日号只在 1 / 5 / 10 … / 月末和今天标出（每格只有 10px 宽，两位数全标会挤成两行）；
      // 今天的药丸比一格宽，所以紧挨今天的两天不标号，免得被盖住
      const nearToday = isCurrent && Math.abs(item.day - today) === 1;
      const showNumber = isToday || (!nearToday && (item.day === 1 || item.day === days || item.day % 5 === 0));
      dayEl.appendChild(h('span', { class: `daily-day${isToday ? ' is-today' : ''}${future ? ' is-future' : ''}` }, showNumber ? String(item.day) : ''));
    });
    renderBarTip();
  }

  function renderBarTip() {
    barValueEl.hidden = state.day === 0;
    dailySvg.classList.toggle('has-selected', state.day !== 0);
    for (const g of dailySvg.querySelectorAll('.bar')) {
      g.classList.toggle('is-selected', Number(g.getAttribute('data-day')) === state.day);
    }
    if (state.day === 0) return;
    const item = series[state.day - 1];
    if (!item) return;
    const symbol = currency();
    const weekday = WEEKDAY_NAMES[new Date(state.year, state.month - 1, state.day).getDay()];
    const count = dayCounts[state.day - 1];
    barValueEl.textContent = item.total > 0
      ? `${state.month}月${state.day}日 ${weekday} · ${formatMoney(item.total, symbol)} · ${count} 笔`
      : `${state.month}月${state.day}日 ${weekday} · 没有支出`;
    // 气泡居中到所选柱子上方，并夹在图表范围内（两端不会超出屏幕）
    const days = series.length;
    const center = ((state.day - 0.5) / days) * dailyEl.clientWidth;
    const half = barValueEl.offsetWidth / 2;
    const left = Math.min(Math.max(center, half), dailyEl.clientWidth - half);
    barValueEl.style.left = `${left}px`;
    barValueEl.style.setProperty('--arrow-x', `${Math.min(Math.max(center - left, 12), barValueEl.offsetWidth - 12)}px`);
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
    let count = 0;
    for (const record of records) {
      if (!record.date.startsWith(yearKey)) continue;
      count += 1;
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
    heroChip.textContent = count > 0 ? `共 ${count} 笔${peak.expense > 0 ? ` · 最高 ${peak.month}月` : ''}` : '还没有记录';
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
      const g = h('g', {
        class: `year-bar${current ? ' is-current' : ''}`,
        'data-testid': 'year-bar',
        'data-month': item.month,
        style: { '--i': String(i) },
        onclick: () => jumpToMonth(item.month),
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
  }

  render();
  return {
    unmount() {},
  };
}
