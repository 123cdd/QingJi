// js/views/home.js — 主页面（首页，T-229）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }；根元素 [data-testid="home"]（tests/t229.mjs）。
// 结构（自上而下）：页头（问候 + 日期 +「本月已记 N 笔（含转账 M 笔）· 连续记账 N 天」；今天未记时连续天数截至昨天并提示「今天记一笔」续记）
//      → 今日额度签（T-256 天气小票卡：今日弹性额度 / 天气氛围 / 主金额 / 口语化文案 / 弹性额度池；有预算且启用提示时显示）
//      → 本月概览渐变卡（支出 / 收入 / 结余，点进 #/stats）
//      → 今日支出行（今日合计 + 较昨日）→ 快捷操作（记支出 / 记收入 / 转账 / 看统计）→ 最近记录（本月最多 5 条，与明细页相同的 record-row）
//      → 账户余额 → 本周小图（周一到周日）→ 预算条。卡片之间 12px、内边距 16px、进入时错峰淡入上移（css/app.css「主页面」一节）。
// 数据：只看当前账本（与明细 / 统计页一致）。本月概览 = monthReport（与统计页「本月」一致，转账不计）；今日支出 = 今天的支出合计；
//      较昨日 = 今天支出与昨天支出比较（昨天无支出时显示「昨日无支出」）；账户 = accountBalances(全部记录)：初始余额 + 全部收入 − 全部支出
//      （含上月记录与转账，即当前余额，与记一笔 / 设置账户弹层同口径）；预算 = store.getBudget('YYYY-MM')（为 0 时显示「未设置预算」+「去设置」）。
// 时间：与项目其他页面一样用设备本地时区（js/ui.js 的 todayISO、js/stats.js 的 monthKey / shiftMonth），手机上即北京时间。
// 跳转：快捷记账按钮进入 #/add?kind=expense|income|transfer，由 js/app.js 在记一笔页挂载后切到对应类型并去掉参数；其余入口直接 navigate。
import { icon, iconEl, categoryIconName } from '../icons.js';
import { formatAmount, formatMoney, parseAmount } from '../money.js';
import { accountBalances, budgetProgress, monthKey, monthReport } from '../stats.js';
import { buildTipSnapshot, dailyBaseForBudget, weeklyBaseSummary } from '../tips.js';
import { buildTipCopy, loadWeatherForDate, readWeatherDay, weatherInfoForCode } from '../weather.js';
import { syncDailyTipNotification } from '../reminders.js';

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
const MINUS = '\u2212';
const TRANSFER_ICON = 'repeat';
const RECENT_LIMIT = 5; // 「最近记录」最多显示的条数
const ACCOUNT_ICONS = { 现金: 'cash', 微信: 'wechat', 支付宝: 'alipay', 银行卡: 'card' };
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']; // 周一到周日
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']; // 下标 = getUTCDay()
// 快捷操作：前三个进入记一笔页并切到对应类型，第四个进入统计页
const QUICK_ACTIONS = [
  { testid: 'home-quick-expense', label: '记支出', icon: 'plus', tone: 'primary', to: '#/add?kind=expense' },
  { testid: 'home-quick-income', label: '记收入', icon: 'download', tone: 'income', to: '#/add?kind=income' },
  { testid: 'home-quick-transfer', label: '转账', icon: 'sort', tone: 'transfer', to: '#/add?kind=transfer' },
  { testid: 'home-quick-stats', label: '看统计', icon: 'stats', tone: 'muted', to: '#/stats' },
];
// T-256：天气 tone → 图标名（chip 与水印共用；chip 文案只放中文 label）。
const TIP_WEATHER_ICONS = {
  clear: 'sun',
  cloudy: 'cloud',
  rain: 'cloud-rain',
  snow: 'cloud-snow',
  fog: 'cloud-fog',
  storm: 'cloud-lightning',
};

function pad2(value) {
  return String(value).padStart(2, '0');
}

// 按小时段的问候语：5–8 早上好 / 8–11 上午好 / 11–13 中午好 / 13–18 下午好 / 18–23 晚上好 / 其他 夜深了
// 每个时段带 period（页头柔光与徽标配色用：.home-header[data-period] / .home-greeting[data-period]）
// 与 icon（问候语旁的小徽章：白天太阳、傍晚与夜里月亮）。
const GREETING_SLOTS = [
  { from: 5, to: 8, greeting: '早上好', period: 'morning', icon: 'sun' },
  { from: 8, to: 11, greeting: '上午好', period: 'forenoon', icon: 'sun' },
  { from: 11, to: 13, greeting: '中午好', period: 'noon', icon: 'sun' },
  { from: 13, to: 18, greeting: '下午好', period: 'afternoon', icon: 'sun' },
  { from: 18, to: 23, greeting: '晚上好', period: 'evening', icon: 'moon' },
];
const NIGHT_GREETING = { greeting: '夜深了', period: 'night', icon: 'moon' };

function greetingFor(hour) {
  return GREETING_SLOTS.find((slot) => hour >= slot.from && hour < slot.to) || NIGHT_GREETING;
}

// 'YYYY-MM-DD' 是星期几：0 = 周日 … 6 = 周六（按日期字符串算，不受设备时区影响）
function weekdayOf(date) {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

// 'YYYY-MM-DD' 加减 n 天
function shiftDate(date, delta) {
  const [year, month, day] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + delta * 86400000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

function yearMonthOf(date) {
  const [year, month] = date.split('-').map(Number);
  return { year, month };
}

// 支出合计（分）：转账、收入与金额不合法的记录不计
function expenseTotal(records) {
  return records.reduce((sum, record) => (record.kind === 'expense' && Number.isInteger(record.amountCents) ? sum + record.amountCents : sum), 0);
}

// 带符号的金额（两位小数、不带货币符号）：负数前用 ASCII 减号「-」——tests/t229.mjs 用 '-3.00' 这样的文本断言账户余额
function signedAmount(cents) {
  return cents < 0 ? `-${formatAmount(-cents)}` : formatAmount(cents);
}

// 环比变化的百分比文字：0.015 → '1.5%'，-0.9 → '90%'，0 → '0%'
function percentText(ratio) {
  const pct = Math.abs(ratio) * 100;
  return pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

// 去掉尾零的紧凑金额（柱子上方的小标签用）：1550 → '15.5'，2000 → '20'
function compactAmount(cents) {
  const text = formatAmount(cents);
  if (text.endsWith('.00')) return text.slice(0, -3);
  return text.endsWith('0') ? text.slice(0, -1) : text;
}

// 连续记账天数：今天已记时从今天往前数；今天未记时从昨天往前数（显示截至昨天的连续天数），中间缺一天就停。
// 返回 { days, todayRecorded, pending }：todayRecorded = 今天已有记录；pending = 今天未记但截至昨天仍有连续天数（页头要提示续记）。
function streakInfo(dates, today) {
  const todayRecorded = dates.has(today);
  let streak = 0;
  for (let cursor = todayRecorded ? today : shiftDate(today, -1); dates.has(cursor); cursor = shiftDate(cursor, -1)) streak += 1;
  return { days: streak, todayRecorded, pending: !todayRecorded && streak > 0 };
}

// 明细行金额：支出带减号、收入带加号；转账不带符号（与 js/views/list.js 一致）
function rowAmountText(record) {
  const text = formatAmount(record.amountCents);
  if (record.kind === 'income') return `+${text}`;
  return record.kind === 'transfer' ? text : `${MINUS}${text}`;
}

export function mount(container, ctx) {
  const { store, ui } = ctx;
  const h = ui.h;
  const navigate = (hash) => () => ctx.navigate(hash);

  const now = new Date();
  const today = ui.todayISO(now);
  const ym = yearMonthOf(today);
  const monthText = monthKey(today); // 'YYYY-MM'
  // T-252：进入首页先结算今天之前未结算的快照日（同步生效）；结算完再生成今日快照 / 渲染额度池
  store.settleTipPool(today).catch(() => {});
  const accounts = store.getAccounts();
  const categories = new Map(store.getCategories().map((category) => [category.id, category]));
  const currency = ctx.settings().currency || '¥';

  const records = store.listRecords(); // 当前账本的全部记录（已按日期降序）
  const monthRecords = records.filter((record) => record.date.slice(0, 7) === monthText);
  const report = monthReport(records, records, { year: ym.year, month: ym.month, today: Number(today.slice(8, 10)) });
  const todayExpense = expenseTotal(monthRecords.filter((record) => record.date === today));
  const yesterdayExpense = expenseTotal(records.filter((record) => record.date === shiftDate(today, -1)));
  const streak = streakInfo(new Set(records.map((record) => record.date)), today);
  const greeting = greetingFor(now.getHours());
  // 本月已记：全部记录（含收入与转账）；有转账时注明其中转账的笔数
  const monthTransferCount = monthRecords.filter((record) => record.kind === 'transfer').length;
  const monthCountText = `本月已记 ${monthRecords.length} 笔${monthTransferCount > 0 ? `（含转账 ${monthTransferCount} 笔）` : ''}`;
  // 页头连续记账文案：今天已记 →「连续记账 N 天」；今天未记但截至昨天有连续 → 注明「（截至昨天）」并提示续记；
  // 今天与昨天都无记录 →「连续记账 0 天」+ 鼓励今天记一笔（不把更早的记录算作连续）。
  let streakText = `连续记账 ${streak.days} 天`;
  let streakHint = '';
  if (!streak.todayRecorded) {
    if (streak.pending) {
      streakText += '（截至昨天）';
      streakHint = '今天记一笔可续上';
    } else {
      streakHint = '今天记一笔开始连续记账';
    }
  }

  // ---------- 页头 ----------
  const header = h(
    'header',
    { class: 'home-header', 'data-period': greeting.period },
    h(
      'div',
      { class: 'home-header-top' },
      h(
        'div',
        { class: 'home-heading' },
        h(
          'h1',
          { class: 'home-greeting', 'data-testid': 'home-greeting', 'data-period': greeting.period },
          h(
            'span',
            { class: 'home-greeting-icon', 'aria-hidden': 'true', 'data-icon': greeting.icon },
            iconEl(greeting.icon, { size: 22 }),
          ),
          h('span', { class: 'home-greeting-text' }, greeting.greeting),
        ),
        h('p', { class: 'home-date', 'data-testid': 'home-date' }, `${ym.month}月${Number(today.slice(8, 10))}日 ${WEEKDAY_NAMES[weekdayOf(today)]}`),
      ),
      h(
        'button',
        { type: 'button', class: 'icon-btn home-add-btn', 'data-testid': 'home-add', 'aria-label': '记一笔', onclick: navigate('#/add') },
        iconEl('plus', { size: 24 }),
      ),
    ),
    h(
      'p',
      {
        class: 'home-streak',
        'data-testid': 'home-streak',
        // 续记提示独占胶囊第二行：.home-streak 默认是 nowrap 单行胶囊，带提示时允许换行并留出上下内边距，避免窄屏横向溢出
        style: streakHint ? { flexWrap: 'wrap', whiteSpace: 'normal', maxWidth: '100%', padding: '6px 12px', rowGap: '2px' } : null,
      },
      iconEl('sparkles', { size: 14 }),
      `${monthCountText} · ${streakText}`,
      streakHint ? h('span', { class: 'home-streak-hint', style: { flexBasis: '100%', paddingLeft: '20px' } }, streakHint) : null,
    ),
  );

  // ---------- 本月概览（渐变卡，点进统计页）----------
  const stat = (label, cents, testid, tone) =>
    h(
      'div',
      { class: `home-stat${tone ? ` ${tone}` : ''}` },
      h('span', { class: 'home-stat-label' }, label),
      h(
        'span',
        { class: 'home-stat-row' },
        h('span', { class: 'home-stat-cur', 'aria-hidden': 'true' }, currency),
        (() => {
          const value = h('span', { class: 'home-stat-value', 'data-testid': testid });
          ui.setAmountText(value, cents < 0 ? `${MINUS}${formatAmount(-cents)}` : formatAmount(cents));
          return value;
        })(),
      ),
    );
  const balance = report.incomeCents - report.expenseCents;
  const hero = h(
    'a',
    {
      class: 'home-hero home-rise',
      style: { '--i': '1' },
      href: '#/stats',
      'data-testid': 'home-month',
      'aria-label': `本月概览：支出 ${currency}${formatAmount(report.expenseCents)}，收入 ${currency}${formatAmount(report.incomeCents)}，结余 ${currency}${signedAmount(balance)}，点按查看统计`,
    },
    h('span', { class: 'home-hero-mark', 'aria-hidden': 'true' }, iconEl('wallet', { size: 156 })),
    h(
      'div',
      { class: 'home-hero-top' },
      h('span', { class: 'home-hero-title' }, '本月概览'),
      h('span', { class: 'home-hero-month' }, `${ym.month}月`),
      h('span', { class: 'home-hero-more' }, '查看统计', iconEl('chevron-right', { size: 16 })),
    ),
    h(
      'div',
      { class: 'home-hero-stats' },
      stat('支出', report.expenseCents, 'home-month-expense'),
      h('span', { class: 'home-stat-sep', 'aria-hidden': 'true' }),
      stat('收入', report.incomeCents, 'home-month-income', 'is-in'),
      h('span', { class: 'home-stat-sep', 'aria-hidden': 'true' }),
      stat('结余', balance, 'home-month-balance', balance < 0 ? 'is-out' : 'is-in'),
    ),
  );

  // ---------- 今日支出 + 较昨日 ----------
  let delta;
  if (yesterdayExpense <= 0) delta = { tone: 'is-flat', icon: 'minus', text: '昨日无支出' };
  else if (todayExpense === yesterdayExpense) delta = { tone: 'is-flat', icon: 'minus', text: '与昨日持平' };
  else {
    const up = todayExpense > yesterdayExpense;
    delta = { tone: up ? 'is-up' : 'is-down', icon: up ? 'arrow-up' : 'arrow-down', text: `比昨日${up ? '多' : '少'} ${percentText((todayExpense - yesterdayExpense) / yesterdayExpense)}` };
  }
  const todayCard = h(
    'section',
    { class: 'card home-today home-rise', style: { '--i': '2' }, 'data-testid': 'home-today' },
    h(
      'div',
      { class: 'home-today-main' },
      h('div', { class: 'home-today-label' }, iconEl('receipt', { size: 18 }), '今日支出'),
      h(
        'div',
        { class: 'home-today-amount', 'data-testid': 'home-today-expense' },
        h('span', { class: 'home-today-cur', 'aria-hidden': 'true' }, currency),
        formatAmount(todayExpense),
      ),
    ),
    h(
      'div',
      { class: `home-delta ${delta.tone}`, 'data-testid': 'home-expense-delta' },
      h('span', { class: 'home-delta-line' }, iconEl(delta.icon, { size: 16 }), delta.text),
      yesterdayExpense > 0 ? h('span', { class: 'home-delta-sub' }, `昨日 ${currency}${formatAmount(yesterdayExpense)}`) : null,
    ),
  );

  // ---------- 快捷操作 ----------
  const quick = h(
    'section',
    { class: 'home-quick home-rise', style: { '--i': '3' }, 'data-testid': 'home-quick', 'aria-label': '快捷操作' },
    QUICK_ACTIONS.map((action) =>
      h(
        'button',
        { type: 'button', class: `home-quick-btn tone-${action.tone}`, 'data-testid': action.testid, onclick: navigate(action.to) },
        h('span', { class: 'home-quick-icon', 'aria-hidden': 'true' }, iconEl(action.icon, { size: 22 })),
        h('span', { class: 'home-quick-label' }, action.label),
      ),
    ),
  );

  // ---------- 最近记录（本月，最多 RECENT_LIMIT 条）----------
  // 与明细页相同的 record-row：分类色图标圆 | 备注（无备注时为分类名）/ 分类 · 账户 | 金额；点行进入明细页
  const recordRow = (record) => {
    const isTransfer = record.kind === 'transfer';
    const isIncome = record.kind === 'income';
    const category = isTransfer ? null : categories.get(record.categoryId) || { name: record.categoryId || '未分类', kind: record.kind, color: '' };
    const note = typeof record.note === 'string' ? record.note.trim() : '';
    const title = isTransfer ? note || '转账' : note || category.name;
    const tags = Array.isArray(record.tags) ? record.tags.filter((tag) => typeof tag === 'string') : [];
    const meta = [];
    if (isTransfer) meta.push(`${record.account || '未选账户'} → ${record.toAccount || '未选账户'}`);
    else {
      if (note) meta.push(category.name);
      if (record.account) meta.push(record.account);
    }
    const amountText = rowAmountText(record);
    const color = category && HEX_COLOR_RE.test(category.color || '') ? category.color : FALLBACK_COLOR;
    const iconWrap = isTransfer
      ? h('span', { class: 'icon-circle record-icon transfer-icon', 'aria-hidden': 'true' })
      : h('span', { class: 'icon-circle record-icon', style: { background: `${color}24`, color }, 'aria-hidden': 'true' });
    iconWrap.innerHTML = icon(isTransfer ? TRANSFER_ICON : categoryIconName(category), { size: 22 });
    const open = navigate('#/list');
    return h(
      'div',
      {
        class: 'record-row home-record-row',
        'data-testid': 'record-row',
        'data-kind': record.kind,
        'data-id': record.id,
        role: 'button',
        tabindex: '0',
        'aria-label': `${isTransfer ? '转账' : isIncome ? '收入' : '支出'} ${title}${meta.length ? `，${meta.join('，')}` : ''}${tags.length ? `，标签：${tags.join('、')}` : ''}，${amountText}，点按查看明细`,
        title,
        onclick: open,
        onkeydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            open();
          }
        },
      },
      iconWrap,
      h(
        'div',
        { class: 'record-main' },
        h('div', { class: 'record-title' }, title),
        meta.length ? h('div', { class: 'record-meta' }, meta.join(' · ')) : null,
        tags.length
          ? h(
              'div',
              { class: 'record-tags', 'data-testid': 'record-tags' },
              tags.map((tag) => h('span', { class: 'record-tag', 'data-testid': 'record-tag', 'data-tag': tag }, tag)),
            )
          : null,
      ),
      h('span', { class: `record-amount${isIncome ? ' income' : ''}${isTransfer ? ' transfer' : ''}`, 'data-testid': 'record-amount' }, amountText),
    );
  };
  const recentRecords = monthRecords.slice(0, RECENT_LIMIT);
  // 空态文案：账本里一笔都没有 →「还没有记录」；只是本月还没记（往月有记录）→「本月还没有记录」
  const emptyTitle = records.length ? '本月还没有记录' : '还没有记录';
  const sectionHead = (title, sub, end) =>
    h(
      'div',
      { class: 'home-section-head' },
      h('h2', { class: 'home-section-title' }, title, sub ? h('span', { class: 'home-section-sub' }, sub) : null),
      end,
    );
  const linkButton = (testid, label, hash) =>
    h(
      'button',
      { type: 'button', class: 'home-link-btn', 'data-testid': testid, onclick: navigate(hash) },
      label,
      iconEl('chevron-right', { size: 16 }),
    );
  const recentCard = h(
    'section',
    { class: 'card home-section home-recent home-rise', style: { '--i': '4' }, 'data-testid': 'home-recent' },
    sectionHead(
      '最近记录',
      monthRecords.length ? `本月 ${monthRecords.length} 笔` : null,
      monthRecords.length ? linkButton('home-recent-all', '查看全部', '#/list') : null,
    ),
    recentRecords.length
      ? h('div', { class: 'home-recent-list' }, recentRecords.map(recordRow))
      : h(
          'div',
          { class: 'empty home-empty', 'data-testid': 'home-empty' },
          h('div', { class: 'empty-art', 'aria-hidden': 'true' }, iconEl('empty-box', { size: 112 })),
          h('p', { class: 'empty-title' }, emptyTitle),
          h('p', { class: 'empty-text' }, records.length ? '记下本月第一笔，接着轻松记账' : '记下第一笔，开始轻松记账'),
          h(
            'div',
            { class: 'empty-actions' },
            h(
              'button',
              { type: 'button', class: 'btn btn-primary', 'data-testid': 'home-empty-add', onclick: navigate('#/add') },
              iconEl('plus', { size: 18 }),
              '记一笔',
            ),
          ),
        ),
  );

  // ---------- 账户余额（初始余额 + 全部收支与转账 = 当前余额）----------
  const balances = accountBalances(records, accounts);
  const accountsCard = h(
    'section',
    { class: 'card home-section home-accounts-card home-rise', style: { '--i': '5' }, 'data-testid': 'home-accounts-card' },
    sectionHead('账户', '当前余额', linkButton('home-accounts-all', '管理', '#/settings')),
    h(
      'div',
      { class: 'home-accounts', 'data-testid': 'home-accounts' },
      balances.map((item) =>
        h(
          'button',
          {
            type: 'button',
            class: 'home-account',
            'data-testid': 'home-account',
            'data-id': item.name,
            'data-balance': item.balanceCents,
            'aria-label': `${item.name}，当前余额 ${currency}${signedAmount(item.balanceCents)}，点按管理账户`,
            onclick: navigate('#/settings'),
          },
          h('span', { class: 'home-account-icon', 'aria-hidden': 'true' }, iconEl(Object.hasOwn(ACCOUNT_ICONS, item.name) ? ACCOUNT_ICONS[item.name] : 'wallet', { size: 20 })),
          h('span', { class: 'home-account-name' }, item.name),
          h(
            'span',
            { class: `home-account-balance${item.balanceCents < 0 ? ' is-negative' : item.balanceCents === 0 ? ' is-zero' : ''}`, 'data-testid': 'home-account-balance' },
            signedAmount(item.balanceCents),
          ),
        ),
      ),
    ),
  );

  // ---------- 本周小图（周一到周日）----------
  const monday = shiftDate(today, -((weekdayOf(today) + 6) % 7));
  const sunday = shiftDate(monday, 6);
  const totalsByDate = new Map();
  for (const record of records) {
    if (record.kind === 'expense' && record.date >= monday && record.date <= sunday && Number.isInteger(record.amountCents)) {
      totalsByDate.set(record.date, (totalsByDate.get(record.date) || 0) + record.amountCents);
    }
  }
  const week = WEEKDAY_LABELS.map((label, index) => {
    const date = shiftDate(monday, index);
    return { label, date, day: index === 6 ? 0 : index + 1, total: totalsByDate.get(date) || 0, isToday: date === today, isFuture: date > today };
  });
  const weekMax = Math.max(0, ...week.map((day) => day.total));
  const weekTotal = week.reduce((sum, day) => sum + day.total, 0);
  const weekCard = h(
    'section',
    { class: 'card home-section home-week home-rise', style: { '--i': '6' }, 'data-testid': 'home-week' },
    sectionHead('本周支出', `${WEEKDAY_NAMES[1]}至${WEEKDAY_NAMES[0]}`, h('span', { class: 'home-week-total', 'data-testid': 'home-week-total' }, currency, formatAmount(weekTotal))),
    h(
      'div',
      {
        class: 'home-week-chart',
        'data-testid': 'home-week-chart',
        role: 'img',
        'aria-label': `本周支出：${week.map((day) => `${WEEKDAY_NAMES[weekdayOf(day.date)]} ${currency}${formatAmount(day.total)}`).join('，')}`,
      },
      week.map((day, index) =>
        h(
          'div',
          { class: `home-week-col${day.isToday ? ' is-today' : ''}${day.isFuture ? ' is-future' : ''}` },
          h('span', { class: 'home-week-value', 'aria-hidden': 'true' }, day.total > 0 && (day.isToday || day.total === weekMax) ? compactAmount(day.total) : ''),
          h(
            'span',
            { class: 'home-week-track', 'aria-hidden': 'true' },
            h('span', {
              class: 'home-week-bar',
              'data-testid': 'home-week-bar',
              'data-day': String(day.day),
              'data-total': day.total,
              'aria-current': day.isToday ? 'date' : null,
              style: { '--h': String(weekMax > 0 ? Math.round((day.total / weekMax) * 100) : 0), '--i': String(index) },
              title: `${WEEKDAY_NAMES[weekdayOf(day.date)]} ${Number(day.date.slice(5, 7))}月${Number(day.date.slice(8, 10))}日 · ${currency}${formatAmount(day.total)}`,
            }),
          ),
          h('span', { class: 'home-week-label' }, day.label),
        ),
      ),
    ),
  );

  // ---------- 预算条 ----------
  const budgetCents = store.getBudget(monthText);
  const goalCents = store.getMonthGoal(monthText);
  let tipCard = null;
  let budgetCard;
  let weatherStart = null;
  let disposed = false;
  if (budgetCents > 0) {
    const progress = budgetProgress(monthRecords, { year: ym.year, month: ym.month, budgetCents, today });
    // 月预算卡的日均随目标与已花实时重算（T-251）
    const dailyBase = dailyBaseForBudget({
      budgetCents,
      goalCents,
      spentCents: progress.spent,
      daysLeft: progress.daysLeft,
    });
    const pct = Math.round(progress.ratio * 100);
    const state = progress.ratio > 1 ? ' is-over' : progress.ratio >= 0.8 ? ' is-near' : '';
    const sub = progress.remaining >= 0
      ? `剩余 ${formatMoney(progress.remaining, currency)} · 还可用 ${progress.daysLeft} 天 · 日均 ${formatMoney(dailyBase, currency)}`
      : `已超支 ${formatMoney(progress.spent - progress.budget, currency)} · 本月还剩 ${progress.daysLeft} 天`;
    budgetCard = h(
      'section',
      { class: `card home-section home-budget${state} home-rise`, style: { '--i': '7' }, 'data-testid': 'home-budget' },
      sectionHead('月预算', `${ym.month}月`, linkButton('home-budget-edit', '调整', '#/settings')),
      h(
        'div',
        { class: 'home-budget-track' },
        h('span', {
          class: 'home-budget-fill',
          role: 'progressbar',
          'aria-label': '本月预算使用进度',
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(Math.min(100, pct)),
          'aria-valuetext': `已用 ${pct}%`,
          style: { '--w': `${Math.min(100, pct)}%` },
        }),
      ),
      h('p', { class: 'home-budget-text' }, `本月预算 ${formatMoney(progress.budget, currency)} · 已用 ${formatMoney(progress.spent, currency)} / ${formatMoney(progress.budget, currency)}`),
      h('p', { class: 'home-budget-sub' }, sub),
    );

    // 今日提示：有预算且提示启用时显示；当天快照只构建一次并保存，之后支出 / 切换页面都不重算
    if (store.getTipSettings().enabled) {
      const tipSettings = store.getTipSettings();
      let snapshot = store.getTipDay(today);
      if (!snapshot) {
        snapshot = buildTipSnapshot({
          date: today,
          budgetCents,
          goalCents,
          spentCents: progress.spent,
          daysLeft: progress.daysLeft,
        });
        store.setTipDay(today, snapshot);
      }
      const weekly = weeklyBaseSummary({ baseCents: snapshot.baseCents, date: today });
      // T-253 / T-256：天气只改文案与卡片氛围，不参与快照 / 随机金额。同一本地日期已有缓存时直接展示，不再请求；
      // 当天已失败（未缓存成功结果）时也不自动重试，等用户在设置里重新打开天气开关。
      let weatherCode = null;
      const cachedWeather = tipSettings.weather ? readWeatherDay(today) : null;
      if (cachedWeather && cachedWeather.status === 'ok') weatherCode = Number(cachedWeather.weatherCode);
      const initialWeather = weatherInfoForCode(weatherCode);
      const tipCopyEl = h(
        'p',
        { class: 'home-tip-copy', 'data-testid': 'home-tip-copy' },
        buildTipCopy({ percent: snapshot.percent, weatherCode }),
      );
      // T-256：天气 chip（图标 + 中文 label）只在天气成功可用时渲染；无天气 / 失败 / 关闭时保持空节点。
      const weatherSlot = h('span', { class: 'home-tip-weather-slot' });
      const tipMark = h('span', { class: 'home-tip-mark', 'aria-hidden': 'true' });
      const applyWeather = (info) => {
        const iconName = info && info.tone ? TIP_WEATHER_ICONS[info.tone] : null;
        const usable = Boolean(iconName && info.label);
        tipCard.setAttribute('data-weather', usable ? info.tone : 'unknown');
        if (!usable) {
          weatherSlot.replaceChildren();
          tipMark.replaceChildren();
          return;
        }
        weatherSlot.replaceChildren(
          h(
            'span',
            { class: 'home-tip-weather', 'data-testid': 'home-tip-weather' },
            iconEl(iconName, { size: 16 }),
            h('span', { class: 'home-tip-weather-label' }, info.label),
          ),
        );
        tipMark.replaceChildren(iconEl(iconName, { size: 132 }));
      };
      if (tipSettings.weather && !cachedWeather) {
        weatherStart = async () => {
          const result = await loadWeatherForDate(today);
          if (result.status === 'denied') {
            // 定位被拒：持久化关闭天气提示，不自动再次申请；用户重新勾选开关才算手动重试。
            try {
              if (store.getTipSettings().weather) store.setTipSettings({ weather: false });
            } catch {
              // 设置写入失败时不打断页面；下次进入首页会重新按现设置处理。
            }
            return;
          }
          if (result.status === 'ok' && !disposed && store.getTipSettings().weather) {
            // 加载中先显示无天气版；成功后原位同步 copy、chip 与卡片氛围，不重建卡片、不改快照。
            tipCopyEl.textContent = buildTipCopy({ percent: snapshot.percent, weatherCode: result.code });
            applyWeather(weatherInfoForCode(result.code));
          }
        };
      }
      // T-252：今日预留（不扣池余额，只提高今日可花上限）与弹性额度池
      const reservedCents = store.getTipUse(today);
      const tipPool = store.getTipPool();
      const poolBalanceCents = tipPool.month === monthText ? tipPool.balanceCents : 0;
      const poolInput = h('input', {
        type: 'text',
        id: 'home-tip-pool-input',
        class: 'home-tip-pool-input',
        'data-testid': 'home-tip-pool-input',
        inputmode: 'decimal',
        autocomplete: 'off',
        enterkeyhint: 'done',
        value: reservedCents > 0 ? formatAmount(reservedCents) : '',
        placeholder: '0.00',
        'aria-label': '今日预留金额（元）',
      });
      const poolMessage = h('p', {
        class: 'home-tip-pool-msg',
        'data-testid': 'home-tip-pool-message',
        role: 'status',
        'aria-live': 'polite',
      });
      const setPoolError = (message) => {
        poolMessage.textContent = message;
        poolMessage.classList.add('is-error');
        poolInput.setAttribute('aria-invalid', 'true');
      };
      const submitPool = async () => {
        const cents = parseAmount(poolInput.value.trim());
        if (cents === null) {
          setPoolError('请输入正确的金额（元），最多两位小数');
          return;
        }
        try {
          await store.reserveTipUse(today, cents);
        } catch (error) {
          setPoolError(error && error.message ? error.message : '预留失败，请稍后重试');
          return;
        }
        ctx.refresh();
      };
      poolInput.addEventListener('input', () => {
        poolMessage.textContent = '';
        poolMessage.classList.remove('is-error');
        poolInput.removeAttribute('aria-invalid');
      });
      poolInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          submitPool();
        }
      });
      const poolSave = h(
        'button',
        { type: 'button', class: 'btn btn-primary home-tip-pool-save', 'data-testid': 'home-tip-pool-save', onclick: submitPool },
        '预留',
      );
      tipCard = h(
        'section',
        {
          class: 'card home-section home-tip home-rise',
          style: { '--i': '0' },
          'data-testid': 'home-tip',
          'data-weather': 'unknown',
        },
        tipMark,
        sectionHead('今日弹性额度', `${Number(today.slice(5, 7))}月${Number(today.slice(8, 10))}日`, weatherSlot),
        h('p', { class: 'home-tip-label' }, '今天能花'),
        h(
          'p',
          { class: 'home-tip-amount', 'data-testid': 'home-tip-amount' },
          formatMoney(snapshot.tipCents, currency),
        ),
        tipCopyEl,
        h(
          'div',
          { class: 'home-tip-meta' },
          h('p', { class: 'home-tip-diff' }, `平时一天 ${formatMoney(snapshot.baseCents, currency)}`),
          h(
            'p',
            { class: 'home-tip-week' },
            `本周还有 ${weekly.days} 天，照平时算约 ${formatMoney(weekly.totalCents, currency)}`,
          ),
        ),
        h(
          'div',
          { class: 'home-tip-pool-panel' },
          h(
            'p',
            { class: 'home-tip-today', 'data-testid': 'home-tip-today' },
            `今日可花 ${formatMoney(snapshot.tipCents + reservedCents, currency)}${reservedCents > 0 ? ` · 已预留 ${formatMoney(reservedCents, currency)}` : ''}`,
          ),
          h(
            'p',
            { class: 'home-tip-pool', 'data-testid': 'home-tip-pool' },
            `弹性额度池 ${formatMoney(poolBalanceCents, currency)}`,
          ),
          h('p', { class: 'home-tip-pool-hint' }, '每天没花完的弹性额度会自动存入；多花的部分从池里补。'),
          h('label', { class: 'home-tip-pool-label', for: 'home-tip-pool-input' }, '今日预留（元）'),
          h('div', { class: 'home-tip-pool-row' }, poolInput, poolSave),
          poolMessage,
        ),
      );
      applyWeather(initialWeather);
    }
  } else {
    budgetCard = h(
      'section',
      { class: 'card home-section home-budget is-unset home-rise', style: { '--i': '7' }, 'data-testid': 'home-budget' },
      h(
        'div',
        { class: 'home-budget-empty' },
        h('span', { class: 'home-budget-icon', 'aria-hidden': 'true' }, iconEl('budget', { size: 20 })),
        h(
          'span',
          { class: 'home-budget-empty-text' },
          h('span', { class: 'home-budget-empty-title' }, '未设置预算'),
          h('span', { class: 'home-budget-empty-sub' }, '设一个每月预算，这里会显示进度'),
        ),
        h(
          'button',
          { type: 'button', class: 'btn btn-ghost home-budget-go', 'data-testid': 'home-budget-set', onclick: navigate('#/settings') },
          '去设置',
        ),
      ),
    );
  }

  // T-256：今日额度签紧跟页头、在首屏第一张卡；其余卡片顺序不变。tipCard 为 null 时 h 会忽略。
  ui.mountView(container, h('section', { class: 'page home', 'data-testid': 'home' }, header, tipCard, hero, todayCard, quick, recentCard, accountsCard, weekCard, budgetCard));
  // T-254：每日预算提示通知。有当月预算 + tips.enabled + tips.notify 时才走到权限判断；
  // 首页同时要定位时先等定位结果（geo-ok → notify），再申请通知权限；拒绝后由回调持久化 tips.notify=false，不自动重弹。
  const startTipNotification = async () => {
    if (weatherStart) {
      try {
        await weatherStart();
      } catch {
        // 定位失败不阻断下面按当前设置进行的权限判断
      }
    }
    if (disposed) return;
    try {
      await syncDailyTipNotification({
        tipSettings: store.getTipSettings(),
        budgetCents,
        requestPermission: true,
        onDenied: () => {
          try {
            if (store.getTipSettings().notify) store.setTipSettings({ notify: false });
          } catch {
            // 设置写入失败时不打断页面
          }
        },
      });
    } catch {
      // 通知是增强功能：任何失败都不影响首页
    }
  };
  startTipNotification().catch(() => {});
  return {
    unmount() {
      disposed = true;
    },
  };
}
