// js/stats.js — 统计层：月汇总、分类占比、每日序列、月度趋势、预算进度、账户余额、常用分类、本月报告
// 另有：分类预算进度（categoryBudgetProgress）与近 N 个月净资产序列（netWorthSeries）
// 全部是纯函数：不碰 DOM 和存储、不取全局状态、不修改入参（唯一例外：budgetProgress 省略 today 时读系统时钟）。
// 金额一律为整数分（见 money.js）。参数约定：年月、收支类型等查询参数不合法时抛中文 Error（调用方的 bug 应尽早暴露）；
// 记录、分类里的坏条目（金额不是正整数、日期不存在、找不到分类等）则跳过或用占位值，不让一条脏数据拖垮整个统计页。
// 转账（kind = 'transfer'）不是收支：所有收支统计都跳过它，只有 accountBalances 用它调整转出 / 转入账户的余额。
import { isValidDate } from './domain.js';

// 参与收支统计的类型（转账不计入）
const KINDS = ['expense', 'income'];
// 'YYYY-MM' 或 'YYYY-MM-DD'
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})(?:-\d{2})?$/;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// 记录引用了分类表里没有的分类时使用的占位颜色
const UNKNOWN_COLOR = '#999999';

// ---------- 内部小工具 ----------

function pad(value, length) {
  return String(value).padStart(length, '0');
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

// 'YYYY-MM'（年份补足 4 位、月份补足 2 位）
function monthId(year, month) {
  return `${pad(year, 4)}-${pad(month, 2)}`;
}

// 参数省略（undefined / null）时返回 true
function isAbsent(value) {
  return value === undefined || value === null;
}

// 日期降序比较（同为 'YYYY-MM-DD' 格式，直接按字符串比较）
function descend(a, b) {
  return a < b ? 1 : a > b ? -1 : 0;
}

// 把年月参数统一成 { year, month }：接受 { year, month }、'YYYY-MM'、'YYYY-MM-DD' 或 Date（取本地年月）；不合法时抛中文 Error
function toYearMonth(value, label = '年月') {
  let year;
  let month;
  if (value instanceof Date) {
    if (!Number.isNaN(value.getTime())) {
      year = value.getFullYear();
      month = value.getMonth() + 1;
    }
  } else if (typeof value === 'string') {
    const m = YEAR_MONTH_RE.exec(value);
    if (m) {
      year = Number(m[1]);
      month = Number(m[2]);
    }
  } else if (value && typeof value === 'object') {
    year = value.year;
    month = value.month;
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`${label}不合法：year 应为整数、month 应为 1–12 的整数，收到：year=${String(year)}、month=${String(month)}`);
  }
  return { year, month };
}

// Date → 本地时区的 'YYYY-MM-DD'
function localDateKey(date) {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

// 把截止日期统一成 'YYYY-MM-DD'：接受 'YYYY-MM-DD'、'YYYY-MM'（取当月最后一天）或 Date（本地时区的日期）；
// 省略时取系统时钟的今天；不合法时抛中文 Error
function toEndDay(value, label = '截止日期') {
  const raw = isAbsent(value) ? new Date() : value;
  let key = raw instanceof Date ? localDateKey(raw) : raw;
  const m = typeof key === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key) : null;
  if (m) key = monthRange(Number(m[1]), Number(m[2])).to;
  if (typeof key !== 'string' || !isValidDate(key)) throw new Error(`${label}不合法，应为 YYYY-MM-DD`);
  return key;
}

// 记录的金额与日期是否可用于统计：金额为正整数（分）、日期是真实存在的日历日期（与 domain.js 的 validateRecord 一致）
function hasValidAmountDate(record) {
  return !!record && typeof record === 'object'
    && Number.isInteger(record.amountCents) && record.amountCents > 0
    && isValidDate(record.date);
}

// 记录可用于收支统计的条件：收支类型为支出 / 收入、金额为正整数（分）、日期是真实存在的日历日期。
// 转账不是收支，不参与任何收支统计（汇总、分类占比、每日序列、趋势、预算、常用分类、本月报告都经由此处或 recordsOfMonth 跳过）
function isCountable(record) {
  return hasValidAmountDate(record) && KINDS.includes(record.kind);
}

// 某年某月的可统计记录（返回新数组，不修改入参）
function recordsOfMonth(records, year, month) {
  const prefix = `${monthId(year, month)}-`;
  return records.filter((record) => isCountable(record) && record.date.startsWith(prefix));
}

// 把一条记录的金额累加到 { expense, income } 上
function addByKind(total, record) {
  if (record.kind === 'expense') total.expense += record.amountCents;
  else total.income += record.amountCents;
}

function checkRecords(records) {
  if (!Array.isArray(records)) throw new Error('records 必须是记录数组');
}

function checkKind(kind) {
  if (!KINDS.includes(kind)) throw new Error('收支类型不合法，只能是 expense 或 income');
}

// 分类表 → Map(id → 分类)；没有 id 的条目忽略，id 重复时先出现的优先
function categoryIndex(categories) {
  const index = new Map();
  if (!Array.isArray(categories)) return index;
  for (const category of categories) {
    if (category && typeof category === 'object' && typeof category.id === 'string' && !index.has(category.id)) {
      index.set(category.id, category);
    }
  }
  return index;
}

// ---------- 月份工具 ----------

/**
 * 取日期所在的月份键。
 * @param {string|Date} date 'YYYY-MM-DD'（记录的 date）、'YYYY-MM' 或 Date（取本地年月）
 * @returns {string} 'YYYY-MM'
 */
export function monthKey(date) {
  const { year, month } = toYearMonth(date, '日期');
  return monthId(year, month);
}

/**
 * 某年某月的起止日期（闭区间，闰年正确）。
 * @param {number} year 整数
 * @param {number} month 1–12
 * @returns {{from: string, to: string}} { from: 'YYYY-MM-01', to: 'YYYY-MM-<当月最后一天>' }
 */
export function monthRange(year, month) {
  const ym = toYearMonth({ year, month });
  const head = `${monthId(ym.year, ym.month)}-`;
  return { from: `${head}01`, to: `${head}${pad(daysInMonth(ym.year, ym.month), 2)}` };
}

/**
 * 某年某月的天数。
 * @param {number} year 整数
 * @param {number} month 1–12
 * @returns {number} 28 / 29 / 30 / 31
 */
export function daysInMonth(year, month) {
  const ym = toYearMonth({ year, month });
  return ym.month === 2 && isLeapYear(ym.year) ? 29 : MONTH_DAYS[ym.month - 1];
}

/**
 * 月份的展示文案。
 * @param {number} year 整数
 * @param {number} month 1–12
 * @returns {string} 形如 "2026年12月"
 */
export function monthLabel(year, month) {
  const ym = toYearMonth({ year, month });
  return `${ym.year}年${ym.month}月`;
}

/**
 * 月份偏移：返回新的 { year, month }（month 为 1–12，跨年正确），不修改入参。
 * @param {{year: number, month: number}} ym 起始年月
 * @param {number} delta 偏移量，可为负
 * @returns {{year: number, month: number}}
 */
export function shiftMonth(ym, delta) {
  const { year, month } = toYearMonth(ym);
  if (!Number.isInteger(delta)) throw new Error('月份偏移量必须是整数');
  const index = year * 12 + (month - 1) + delta;
  const newYear = Math.floor(index / 12);
  return { year: newYear, month: index - newYear * 12 + 1 };
}

// ---------- 统计 ----------

/**
 * 某月的收支汇总（只统计该月的记录）。
 * @param {Array<object>} records 记录数组；金额不是正整数、日期不合法等坏记录会被跳过
 * @param {{year: number, month: number}} ym 目标年月
 * @returns {{expense: number, income: number, balance: number, count: number}}
 *   单位均为分；balance = income - expense；count 为当月记录条数；无记录时全部为 0
 */
export function summarize(records, ym) {
  checkRecords(records);
  const { year, month } = toYearMonth(ym);
  const total = { expense: 0, income: 0 };
  let count = 0;
  for (const record of recordsOfMonth(records, year, month)) {
    count += 1;
    addByKind(total, record);
  }
  return { expense: total.expense, income: total.income, balance: total.income - total.expense, count };
}

/**
 * 某月某类（支出 / 收入）按分类的金额占比，按金额降序。
 * @param {Array<object>} records 记录数组
 * @param {Array<{id: string, name?: string, icon?: string, color?: string, order?: number}>} categories 分类表（含隐藏分类）
 * @param {{year: number, month: number, kind: string}} query 目标年月与收支类型（'expense' | 'income'）
 * @returns {Array<{categoryId: string, name: string, icon: string, color: string, total: number, count: number, ratio: number}>}
 *   只含当月、该类型且金额 > 0 的分类；ratio = total / 该月该类型总额（总额为 0 时为 0）；
 *   金额相同时按分类表的 order 升序、再按 categoryId 升序；
 *   name / icon / color 取自分类表，找不到分类时 name 用 id、icon 用 ''、color 用 '#999999'
 */
export function breakdownByCategory(records, categories, query) {
  checkRecords(records);
  const { year, month, kind } = query && typeof query === 'object' ? query : {};
  checkKind(kind);
  const ym = toYearMonth({ year, month });
  const index = categoryIndex(categories);
  const groups = new Map();
  let overall = 0;
  for (const record of recordsOfMonth(records, ym.year, ym.month)) {
    if (record.kind !== kind) continue;
    overall += record.amountCents;
    const group = groups.get(record.categoryId) || { total: 0, count: 0 };
    group.total += record.amountCents;
    group.count += 1;
    groups.set(record.categoryId, group);
  }
  const items = [];
  for (const [categoryId, group] of groups) {
    if (group.total <= 0) continue;
    const category = index.get(categoryId);
    items.push({
      categoryId,
      name: category && typeof category.name === 'string' ? category.name : categoryId,
      icon: category && typeof category.icon === 'string' ? category.icon : '',
      color: category && typeof category.color === 'string' ? category.color : UNKNOWN_COLOR,
      total: group.total,
      count: group.count,
      ratio: overall > 0 ? group.total / overall : 0,
    });
  }
  // 分类表里的 order（没有则排在最后），用于金额相同时的稳定排序
  const orderOf = (item) => {
    const order = index.get(item.categoryId)?.order;
    return Number.isInteger(order) ? order : Infinity;
  };
  const compareId = (a, b) => (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0);
  items.sort((a, b) => b.total - a.total || orderOf(a) - orderOf(b) || compareId(a, b));
  return items;
}

/**
 * 某月某类（支出 / 收入）的每日金额序列，旧 → 新。
 * @param {Array<object>} records 记录数组
 * @param {{year: number, month: number, kind: string}} query 目标年月与收支类型（'expense' | 'income'）
 * @returns {Array<{day: number, date: string, total: number}>} 长度 = 当月天数；date 为 'YYYY-MM-DD'；total 单位为分
 */
export function dailySeries(records, query) {
  checkRecords(records);
  const { year, month, kind } = query && typeof query === 'object' ? query : {};
  checkKind(kind);
  const ym = toYearMonth({ year, month });
  const days = daysInMonth(ym.year, ym.month);
  const head = `${monthId(ym.year, ym.month)}-`;
  const series = Array.from({ length: days }, (_, i) => ({ day: i + 1, date: `${head}${pad(i + 1, 2)}`, total: 0 }));
  for (const record of recordsOfMonth(records, ym.year, ym.month)) {
    if (record.kind !== kind) continue;
    series[Number(record.date.slice(8, 10)) - 1].total += record.amountCents;
  }
  return series;
}

/**
 * 最近几个月的收支趋势（含 endDate 所在月），旧 → 新。
 * @param {Array<object>} records 记录数组
 * @param {string|Date} [endDate] 截止日期 'YYYY-MM-DD'（也接受 'YYYY-MM' 或 Date）；省略时取系统时钟的今天（本地时区）
 * @param {number} [months=6] 月数
 * @returns {Array<{month: string, expense: number, income: number}>} month 为 'YYYY-MM'；金额单位为分
 */
export function monthlyTrend(records, endDate, months = 6) {
  checkRecords(records);
  if (!Number.isInteger(months) || months < 0) throw new Error('月数必须是不小于 0 的整数');
  const end = toYearMonth(isAbsent(endDate) ? new Date() : endDate, '结束日期');
  // 先按月聚合一次，避免每个月都把全部记录扫一遍
  const byMonth = new Map();
  for (const record of records) {
    if (!isCountable(record)) continue;
    const key = record.date.slice(0, 7);
    const bucket = byMonth.get(key) || { expense: 0, income: 0 };
    addByKind(bucket, record);
    byMonth.set(key, bucket);
  }
  const trend = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const { year, month } = shiftMonth(end, -offset);
    const key = monthId(year, month);
    const bucket = byMonth.get(key);
    trend.push({ month: key, expense: bucket ? bucket.expense : 0, income: bucket ? bucket.income : 0 });
  }
  return trend;
}

/**
 * 某月的预算执行进度。
 * @param {Array<object>} records 记录数组
 * @param {{year: number, month: number, budgetCents?: number, today?: string|Date}} options
 *   budgetCents 为月预算（分，省略按 0）；today 为 'YYYY-MM-DD'（也接受 Date），省略时取系统时钟的今天（本地时区）
 * @returns {{budget: number, spent: number, remaining: number, ratio: number, daysTotal: number, daysLeft: number, dailyAllowance: number}}
 *   spent 为当月支出合计；remaining = budget - spent（可为负）；ratio = spent / budget（不截断，budget 为 0 时为 0）；
 *   daysTotal 为当月天数；daysLeft 为从 today 到月末的天数（含 today；today 早于当月取整月天数，晚于当月取 0）；
 *   dailyAllowance = remaining > 0 且 daysLeft > 0 时 floor(remaining / daysLeft)，否则为 0
 */
export function budgetProgress(records, options) {
  checkRecords(records);
  const { year, month, budgetCents, today } = options && typeof options === 'object' ? options : {};
  const ym = toYearMonth({ year, month });
  const budget = isAbsent(budgetCents) ? 0 : budgetCents;
  if (!Number.isInteger(budget) || budget < 0) throw new Error('预算金额必须是不小于 0 的整数（单位：分）');
  const todayValue = isAbsent(today) ? new Date() : today;
  const todayKey = todayValue instanceof Date ? localDateKey(todayValue) : todayValue;
  if (typeof todayKey !== 'string' || !isValidDate(todayKey)) throw new Error('今天日期不合法，应为 YYYY-MM-DD');
  const spent = summarize(records, ym).expense;
  const daysTotal = daysInMonth(ym.year, ym.month);
  const { from, to } = monthRange(ym.year, ym.month);
  // 同为 'YYYY-MM-DD' 格式，直接按字符串比较先后
  const daysLeft = todayKey < from ? daysTotal : todayKey > to ? 0 : daysTotal - (Number(todayKey.slice(8, 10)) - 1);
  const remaining = budget - spent;
  return {
    budget,
    spent,
    remaining,
    ratio: budget > 0 ? spent / budget : 0,
    daysTotal,
    daysLeft,
    dailyAllowance: remaining > 0 && daysLeft > 0 ? Math.floor(remaining / daysLeft) : 0,
  };
}

/**
 * 各分类预算在某月的执行进度。
 * @param {Array<object>} records 记录数组；坏记录会被跳过
 * @param {Object<string, number>} budgets 分类预算表 { 分类 id: 预算（分） }；预算不是正整数的分类忽略
 * @param {{year: number, month: number}|string|Date} ym 统计月份（{ year, month }、'YYYY-MM'、'YYYY-MM-DD' 或 Date）
 * @returns {Array<{categoryId: string, limitCents: number, spentCents: number, pct: number}>}
 *   只统计该月的支出（收入、转账不算）；spentCents 为该分类当月支出合计；
 *   pct = round(spentCents / limitCents × 100)（不截断，超支时大于 100）；按 categoryId 升序
 */
export function categoryBudgetProgress(records, budgets, ym) {
  checkRecords(records);
  if (!budgets || typeof budgets !== 'object' || Array.isArray(budgets)) throw new Error('分类预算表不合法，应为 { 分类 id: 预算 } 对象');
  const { year, month } = toYearMonth(ym, '年月');
  const spent = new Map();
  for (const record of recordsOfMonth(records, year, month)) {
    if (record.kind !== 'expense' || typeof record.categoryId !== 'string' || !record.categoryId) continue;
    spent.set(record.categoryId, (spent.get(record.categoryId) || 0) + record.amountCents);
  }
  return Object.keys(budgets)
    .filter((categoryId) => Number.isInteger(budgets[categoryId]) && budgets[categoryId] > 0)
    .sort()
    .map((categoryId) => {
      const limitCents = budgets[categoryId];
      const spentCents = spent.get(categoryId) || 0;
      // 先乘后除：全是整数运算，避免 6050 / 10000 × 100 的浮点误差把 60.5 算成 60
      return { categoryId, limitCents, spentCents, pct: Math.round((spentCents * 100) / limitCents) };
    });
}

// ---------- 账户余额 / 常用分类 / 本月报告 ----------

/**
 * 各账户的余额汇总。
 * @param {Array<object>} records 记录数组；金额不是正整数、日期不合法等坏记录会被跳过
 * @param {Array<{id: string, name?: string, initialCents?: number, order?: number}>} accounts 账户表
 * @returns {Array<{id: string, name: string, initialCents: number, incomeCents: number, expenseCents: number, balanceCents: number}>}
 *   按账户的 order 升序（没有 order 的排在最后，再按传入顺序）；id 重复的账户只保留第一个；
 *   记录的 account 字段与账户的 id 或 name 相同即计入该账户，匹配不到任何账户的记录忽略；
 *   转账记录不计入收支统计，但会改变余额：转出账户的 expenseCents 加上转账金额、转入账户的 incomeCents 加上转账金额
 *   （余额公式仍是 初始 + 收入 − 支出；转出、转入任一匹配不到账户的转账忽略，两个账户相同的转账也忽略）；
 *   单位均为分；balanceCents = initialCents + incomeCents - expenseCents；initialCents 不是非负整数时按 0
 */
export function accountBalances(records, accounts) {
  checkRecords(records);
  if (!Array.isArray(accounts)) throw new Error('账户表不合法，应为账户数组');
  const entries = [];
  const seen = new Set();
  accounts.forEach((account, index) => {
    if (!account || typeof account !== 'object' || typeof account.id !== 'string' || !account.id || seen.has(account.id)) return;
    seen.add(account.id);
    entries.push({ account, index });
  });
  // 记录的 account 字段存的是账户名；默认账户的 id 与 name 相同，两种写法都能匹配
  const lookup = new Map();
  const rows = entries.map(({ account }) => {
    const initialCents = Number.isInteger(account.initialCents) && account.initialCents >= 0 ? account.initialCents : 0;
    const row = {
      id: account.id,
      name: typeof account.name === 'string' && account.name ? account.name : account.id,
      initialCents,
      incomeCents: 0,
      expenseCents: 0,
      balanceCents: initialCents,
    };
    for (const key of [account.id, account.name]) {
      if (typeof key === 'string' && key && !lookup.has(key)) lookup.set(key, row);
    }
    return row;
  });
  for (const record of records) {
    if (!hasValidAmountDate(record)) continue;
    if (record.kind === 'transfer') {
      const from = lookup.get(record.account);
      const to = lookup.get(record.toAccount);
      // 半个转账（只有一个账户能匹配）与转出 = 转入的转账都不应改变任何余额
      if (!from || !to || from === to) continue;
      from.expenseCents += record.amountCents;
      to.incomeCents += record.amountCents;
      continue;
    }
    if (!KINDS.includes(record.kind)) continue;
    const row = lookup.get(record.account);
    if (!row) continue;
    if (record.kind === 'expense') row.expenseCents += record.amountCents;
    else row.incomeCents += record.amountCents;
  }
  for (const row of rows) row.balanceCents = row.initialCents + row.incomeCents - row.expenseCents;
  // 分类式的稳定排序：order 升序（没有则排最后），再按传入顺序
  const orderOf = (account) => (Number.isInteger(account.order) ? account.order : Infinity);
  return entries
    .map((entry, position) => ({ ...entry, row: rows[position] }))
    .sort((a, b) => orderOf(a.account) - orderOf(b.account) || a.index - b.index)
    .map(({ row }) => row);
}

/**
 * 近 N 个月的净资产序列（各月末时点的总资产）。
 * @param {Array<object>} records 记录数组；坏记录会被跳过
 * @param {Array<{id?: string, initialCents?: number}>} accounts 账户表；id 重复的账户只保留第一个（与 accountBalances 一致），
 *   initialCents 不是非负整数时按 0
 * @param {string|Date} [endDate] 截止日期：'YYYY-MM-DD'（也接受 'YYYY-MM' 取当月最后一天，或 Date 取本地日期），省略取系统时钟的今天；
 *   晚于截止日期的记录一律忽略（所以截止日期所在月显示的是截至当天的净资产）
 * @param {number} [months=12] 返回的月数
 * @returns {Array<{ym: string, cents: number}>} 由旧到新，最后一项为截止日期所在月；
 *   cents = 各账户 initialCents 之和 + 截至该月最后一天的全部记录净额（收入为正、支出为负；转账只是钱在账户间移动，不改变总资产）
 */
export function netWorthSeries(records, accounts, endDate, months = 12) {
  checkRecords(records);
  if (!Array.isArray(accounts)) throw new Error('账户表不合法，应为账户数组');
  if (!Number.isInteger(months) || months < 0) throw new Error('月数必须是不小于 0 的整数');
  const endKey = toEndDay(endDate);
  let initial = 0;
  const seen = new Set();
  for (const account of accounts) {
    if (!account || typeof account !== 'object' || typeof account.id !== 'string' || !account.id || seen.has(account.id)) continue;
    seen.add(account.id);
    if (Number.isInteger(account.initialCents) && account.initialCents > 0) initial += account.initialCents;
  }
  // 各月净额：收入为正、支出为负；截止日期之后的记录不计
  const netByMonth = new Map();
  for (const record of records) {
    if (!isCountable(record) || record.date > endKey) continue;
    const key = record.date.slice(0, 7);
    netByMonth.set(key, (netByMonth.get(key) || 0) + (record.kind === 'income' ? record.amountCents : -record.amountCents));
  }
  const end = toYearMonth(endKey, '截止日期');
  const series = [];
  let cents = initial;
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const { year, month } = shiftMonth(end, -offset);
    const ym = monthId(year, month);
    cents += netByMonth.get(ym) || 0;
    series.push({ ym, cents });
  }
  return series;
}

/**
 * 常用分类：某日期之后各分类的记录笔数排名（收入、支出都算）。
 * @param {Array<object>} records 记录数组；坏记录会被跳过
 * @param {Array<{id: string, order?: number, hidden?: boolean}>} categories 分类表
 * @param {{limit?: number, sinceDate?: string}} [options] limit 为最多返回的个数（默认 8）；sinceDate 为起始日期 'YYYY-MM-DD'（含当天），省略表示不限
 * @returns {Array<object>} 分类对象的浅拷贝数组，按笔数降序；笔数相同时最近一笔更近者在前，再按分类表的 order 升序、id 升序；
 *   hidden 分类以及分类表里没有的分类不返回；没有符合条件的记录时为 []
 */
export function frequentCategories(records, categories, options) {
  checkRecords(records);
  const { limit, sinceDate } = options && typeof options === 'object' ? options : {};
  const max = isAbsent(limit) ? 8 : limit;
  if (!Number.isInteger(max) || max < 0) throw new Error('数量上限必须是不小于 0 的整数');
  if (!isAbsent(sinceDate) && (typeof sinceDate !== 'string' || !isValidDate(sinceDate))) throw new Error('起始日期不合法，应为 YYYY-MM-DD');
  const index = categoryIndex(categories);
  // categoryId → { count, last }：笔数与最近一笔的日期
  const groups = new Map();
  for (const record of records) {
    if (!isCountable(record)) continue;
    if (typeof sinceDate === 'string' && record.date < sinceDate) continue;
    const group = groups.get(record.categoryId) || { count: 0, last: '' };
    group.count += 1;
    if (record.date > group.last) group.last = record.date;
    groups.set(record.categoryId, group);
  }
  const items = [];
  for (const [categoryId, group] of groups) {
    const category = index.get(categoryId);
    if (!category || category.hidden === true) continue;
    items.push({ categoryId, category, ...group });
  }
  // 分类表里的 order（没有则排在最后），用于笔数、最近日期都相同时的稳定排序
  const orderOf = (item) => (Number.isInteger(item.category.order) ? item.category.order : Infinity);
  const compareId = (a, b) => (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0);
  items.sort((a, b) => b.count - a.count || descend(a.last, b.last) || orderOf(a) - orderOf(b) || compareId(a, b));
  return items.slice(0, max).map((item) => ({ ...item.category }));
}

/**
 * 本月报告：只统计 year-month 这个月的记录，并用上个月的记录计算环比。
 * @param {Array<object>} records 记录数组；坏记录会被跳过
 * @param {Array<object>} prevRecords 记录数组（只会取其中属于上个月的记录；直接传全部记录也可以）
 * @param {{year: number, month: number, daysInMonth?: number, today: number}} options
 *   today 为本月已过的天数（1 起的整数）；daysInMonth 为当月天数，省略时按 year / month 计算
 * @returns {{expenseCents: number, incomeCents: number, expenseCount: number, avgDailyCents: number,
 *   maxExpenseCents: number, maxExpenseRecordId: string|null, momRatio: number|null, savingsRate: number|null, projectedExpenseCents: number}}
 *   金额单位均为分；avgDailyCents = round(expenseCents / today)；projectedExpenseCents = avgDailyCents × daysInMonth；
 *   momRatio = (本月支出 − 上月支出) / 上月支出，上月支出为 0 时为 null；
 *   savingsRate = (incomeCents − expenseCents) / incomeCents，收入为 0 时为 null；
 *   maxExpenseRecordId 为本月最大支出记录的 id（金额并列取先遇到的那条），没有支出时为 null、maxExpenseCents 为 0
 */
export function monthReport(records, prevRecords, options) {
  checkRecords(records);
  checkRecords(prevRecords);
  const opts = options && typeof options === 'object' ? options : {};
  const ym = toYearMonth(opts);
  if (!Number.isInteger(opts.today) || opts.today < 1) throw new Error('今天日期不合法，应为不小于 1 的整数（本月第几天）');
  const total = isAbsent(opts.daysInMonth) ? daysInMonth(ym.year, ym.month) : opts.daysInMonth;
  if (!Number.isInteger(total) || total < 1) throw new Error('当月天数不合法，应为正整数');
  const sum = { expense: 0, income: 0 };
  let expenseCount = 0;
  let max = null;
  for (const record of recordsOfMonth(records, ym.year, ym.month)) {
    addByKind(sum, record);
    if (record.kind === 'expense') {
      expenseCount += 1;
      if (!max || record.amountCents > max.amountCents) max = record;
    }
  }
  const prevExpense = summarize(prevRecords, shiftMonth(ym, -1)).expense;
  const avgDailyCents = Math.round(sum.expense / opts.today);
  return {
    expenseCents: sum.expense,
    incomeCents: sum.income,
    expenseCount,
    avgDailyCents,
    maxExpenseCents: max ? max.amountCents : 0,
    maxExpenseRecordId: max ? max.id : null,
    momRatio: prevExpense > 0 ? (sum.expense - prevExpense) / prevExpense : null,
    savingsRate: sum.income > 0 ? (sum.income - sum.expense) / sum.income : null,
    projectedExpenseCents: avgDailyCents * total,
  };
}
