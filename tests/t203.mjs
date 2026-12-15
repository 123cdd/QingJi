// T-203 统计层：js/stats.js（纯函数：月汇总、分类占比、每日序列、趋势、预算进度）
import { suite, test, finish, assert, eq, deepEq, approx } from './harness.mjs';

const tryImport = async (p) => {
  try {
    return await import(p);
  } catch (e) {
    return { __error: e.message };
  }
};
const stats = await tryImport('../js/stats.js');
const { defaultCategories } = await import('../js/categories.js');
const CATS = defaultCategories();

const R = (id, kind, amountCents, categoryId, date) => ({ id, kind, amountCents, categoryId, date, note: '', account: '', createdAt: `${date}T00:00:00.000Z`, updatedAt: `${date}T00:00:00.000Z` });
const RECS = [
  R('1', 'expense', 1200, 'food', '2026-12-01'),
  R('2', 'expense', 3000, 'food', '2026-12-15'),
  R('3', 'expense', 500, 'transport', '2026-12-15'),
  R('4', 'income', 500000, 'salary', '2026-12-10'),
  R('5', 'expense', 800, 'food', '2026-11-20'),
  R('6', 'income', 10000, 'bonus', '2026-11-05'),
];

suite('T-203', '统计层 js/stats.js');

await test('1', 'monthKey / monthRange / daysInMonth / monthLabel / shiftMonth', () => {
  assert(!stats.__error, `js/stats.js cannot be imported: ${stats.__error}`);
  eq(stats.monthKey('2026-12-15'), '2026-12');
  deepEq(stats.monthRange(2026, 12), { from: '2026-12-01', to: '2026-12-31' });
  eq(stats.monthRange(2024, 2).to, '2024-02-29');
  eq(stats.monthRange(2026, 2).to, '2026-02-28');
  eq(stats.daysInMonth(2024, 2), 29);
  eq(stats.daysInMonth(2026, 12), 31);
  eq(stats.monthLabel(2026, 12), '2026年12月');
  deepEq(stats.shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 });
  deepEq(stats.shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 });
});

await test('2', 'summarize(records, {year, month}) -> { expense, income, balance, count }（只统计当月）', () => {
  const s = stats.summarize(RECS, { year: 2026, month: 12 });
  eq(s.expense, 4700);
  eq(s.income, 500000);
  eq(s.balance, 495300);
  eq(s.count, 4);
  const none = stats.summarize(RECS, { year: 2025, month: 1 });
  deepEq(none, { expense: 0, income: 0, balance: 0, count: 0 });
});

await test('3', 'breakdownByCategory(records, categories, {year, month, kind})：按金额降序，带 name/icon/color/total/count/ratio，不含零', () => {
  const b = stats.breakdownByCategory(RECS, CATS, { year: 2026, month: 12, kind: 'expense' });
  eq(b.length, 2);
  eq(b[0].categoryId, 'food');
  eq(b[0].name, '餐饮');
  eq(b[0].icon, '🍜');
  eq(b[0].total, 4200);
  eq(b[0].count, 2);
  approx(b[0].ratio, 4200 / 4700);
  eq(b[1].categoryId, 'transport');
  approx(b[1].ratio, 500 / 4700);
  eq(stats.breakdownByCategory([], CATS, { year: 2026, month: 12, kind: 'expense' }).length, 0);
  const inc = stats.breakdownByCategory(RECS, CATS, { year: 2026, month: 12, kind: 'income' });
  eq(inc.length, 1);
  eq(inc[0].categoryId, 'salary');
  approx(inc[0].ratio, 1);
});

await test('4', 'dailySeries(records, {year, month, kind})：长度=当月天数，每项 {day, date, total}', () => {
  const d = stats.dailySeries(RECS, { year: 2026, month: 12, kind: 'expense' });
  eq(d.length, 31);
  eq(d[0].day, 1);
  eq(d[0].date, '2026-12-01');
  eq(d[0].total, 1200);
  eq(d[14].total, 3500);
  eq(d[14].date, '2026-12-15');
  eq(d[1].total, 0);
  eq(d.filter((x) => x.total > 0).length, 2);
  eq(stats.dailySeries(RECS, { year: 2024, month: 2, kind: 'expense' }).length, 29);
});

await test('5', 'monthlyTrend(records, endDate, months=6)：最近 N 个月（含 endDate 所在月），旧→新', () => {
  const t = stats.monthlyTrend(RECS, '2026-12-15', 6);
  eq(t.length, 6);
  eq(t[0].month, '2026-07');
  eq(t[5].month, '2026-12');
  eq(t[5].expense, 4700);
  eq(t[5].income, 500000);
  eq(t[4].month, '2026-11');
  eq(t[4].expense, 800);
  eq(t[4].income, 10000);
  eq(t[0].expense, 0);
  const three = stats.monthlyTrend(RECS, '2027-01-31', 3);
  deepEq(three.map((x) => x.month), ['2026-11', '2026-12', '2027-01']);
});

await test('6', 'budgetProgress(records, {year, month, budgetCents, today})：已花/剩余/比例/剩余天数/日均可用', () => {
  const p = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 10000, today: '2026-12-15' });
  deepEq(p, { budget: 10000, spent: 4700, remaining: 5300, ratio: 0.47, daysTotal: 31, daysLeft: 17, dailyAllowance: 311 });
  const zero = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 0, today: '2026-12-15' });
  eq(zero.ratio, 0);
  eq(zero.dailyAllowance, 0);
  const past = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 10000, today: '2027-01-05' });
  eq(past.daysLeft, 0);
  eq(past.dailyAllowance, 0);
  const future = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 10000, today: '2026-11-20' });
  eq(future.daysLeft, 31);
  eq(future.dailyAllowance, 170);
  const over = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 4000, today: '2026-12-15' });
  eq(over.remaining, -700);
  approx(over.ratio, 1.175);
  eq(over.dailyAllowance, 0);
  const defaults = stats.budgetProgress(RECS, { year: 2026, month: 12, budgetCents: 10000 });
  eq(defaults.daysTotal, 31, 'today defaults to the real clock');
});

finish();
