// js/tips.js — 每日预算提示的纯函数（T-251）
// 只做日期种子、月宽限上限、日基准、今日快照与本周基准汇总的计算；不依赖 DOM、存储或运行环境。
// 金额一律为整数分；日期一律按 'YYYY-MM-DD' 的本地日历日处理（Date 入参取本地年月日）。
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function parseDate(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error('日期不合法，应为 YYYY-MM-DD');
    const year = value.getFullYear();
    const month = value.getMonth() + 1;
    const day = value.getDate();
    return { key: `${year}-${pad2(month)}-${pad2(day)}`, year, month, day };
  }
  if (typeof value !== 'string') throw new Error('日期不合法，应为 YYYY-MM-DD');
  const match = DATE_RE.exec(value);
  if (!match) throw new Error('日期不合法，应为 YYYY-MM-DD');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error('日期不合法，应为 YYYY-MM-DD');
  }
  return { key: value, year, month, day };
}

function checkCents(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label}必须是不小于 0 的整数（单位：分）`);
  return value;
}

function checkInput(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}参数不合法`);
  return value;
}

/**
 * 某一天的弹性百分比（FNV-1a 32 位日期种子）。
 * 80% 的日期在 [-12, 9]（普通日），20% 的日期在 [10, 30]（惊喜日）。
 * @param {string|Date} date 'YYYY-MM-DD' 或 Date（取本地日历日）
 * @returns {number} 整数百分比
 */
export function tipPercentForDate(date) {
  const { key } = parseDate(date);
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  if (h % 100 < 80) return -12 + (Math.floor(h / 100) % 22);
  return 10 + (Math.floor(h / 100) % 21);
}

/**
 * 月宽限上限：预算 × 109%，向下取整到分。
 * @param {number} budgetCents 月预算（分）
 * @returns {number}
 */
export function monthCapForBudget(budgetCents) {
  checkCents(budgetCents, '预算金额');
  return Math.floor((budgetCents * 109) / 100);
}

/**
 * 扣除月储蓄目标与当月已花后，剩余天数内的每日基准。
 * @param {{ budgetCents: number, goalCents: number, spentCents: number, daysLeft: number }} input
 * @returns {number} 向下取整的日基准（分）；daysLeft 为 0 时返回 0
 */
export function dailyBaseForBudget(input) {
  const data = checkInput(input, '日基准');
  checkCents(data.budgetCents, '预算金额');
  checkCents(data.goalCents, '储蓄目标金额');
  checkCents(data.spentCents, '已花金额');
  if (!Number.isInteger(data.daysLeft) || data.daysLeft < 0) throw new Error('剩余天数必须是不小于 0 的整数');
  if (data.daysLeft === 0) return 0;
  return Math.floor(Math.max(0, data.budgetCents - data.goalCents - data.spentCents) / data.daysLeft);
}

/**
 * 构建今日提示快照：把基准、日期种子、封顶后的提示金额与弹性额度一起锁定下来。
 * @param {{ date: string|Date, budgetCents: number, goalCents: number, spentCents: number, daysLeft: number }} input
 * @returns {{ date: string, budgetCents: number, goalCents: number, spentCents: number, daysLeft: number,
 *   capCents: number, baseCents: number, percent: number, tipCents: number, extraCents: number }}
 */
export function buildTipSnapshot(input) {
  const data = checkInput(input, '今日提示');
  const { key } = parseDate(data.date);
  const baseCents = dailyBaseForBudget({
    budgetCents: data.budgetCents,
    goalCents: data.goalCents,
    spentCents: data.spentCents,
    daysLeft: data.daysLeft,
  });
  const capCents = monthCapForBudget(data.budgetCents);
  const percent = tipPercentForDate(key);
  const rawTip = Math.floor((baseCents * (100 + percent)) / 100);
  const tipCents = Math.min(rawTip, Math.max(0, capCents - data.spentCents));
  const extraCents = Math.max(0, tipCents - baseCents);
  return {
    date: key,
    budgetCents: data.budgetCents,
    goalCents: data.goalCents,
    spentCents: data.spentCents,
    daysLeft: data.daysLeft,
    capCents,
    baseCents,
    percent,
    tipCents,
    extraCents,
  };
}

/**
 * 本周基准汇总：从今天到本周日（含今天），截到本月最后一天。
 * @param {{ baseCents: number, date: string|Date }} input
 * @returns {{ days: number, totalCents: number }}
 */
export function weeklyBaseSummary(input) {
  const data = checkInput(input, '周基准');
  checkCents(data.baseCents, '日基准金额');
  const { key, year, month, day } = parseDate(data.date);
  const weekday = new Date(`${key}T12:00:00Z`).getUTCDay(); // 周日 = 0
  const toSunday = (7 - weekday) % 7;
  const daysToSunday = toSunday + 1;
  const daysToMonthEnd = daysInMonth(year, month) - day + 1;
  const days = Math.min(daysToSunday, daysToMonthEnd);
  return { days, totalCents: data.baseCents * days };
}
