// T-212 账户余额 + 常用分类 + 月度报告（纯函数 / 存储层，不依赖浏览器）
import { suite, test, finish, assert, eq, rejects } from './harness.mjs';

const { createStore } = await import('../js/store.js');
const stats = await import('../js/stats.js');
const { defaultCategories } = await import('../js/categories.js');

const R = (id, kind, cents, cat, date, account = '', note = '') => ({ id, kind, amountCents: cents, categoryId: cat, date, account, note, createdAt: `${date}T00:00:00.000Z`, updatedAt: `${date}T00:00:00.000Z` });
const cats = defaultCategories();

suite('T-212', '账户余额 / 常用分类 / 月度报告');

await test('1', 'store.getAccounts()：默认四个账户（现金/微信/支付宝/银行卡，id 同名，initialCents 0，order 1..4），返回深拷贝', () => {
  const s = createStore();
  const a = s.getAccounts();
  eq(a.map((x) => x.id).join(','), '现金,微信,支付宝,银行卡');
  for (const x of a) eq(x.initialCents, 0, `${x.id} initial`);
  eq(a.map((x) => x.order).join(','), '1,2,3,4');
  a[0].initialCents = 999;
  eq(s.getAccounts()[0].initialCents, 0, 'deep copy');
});

await test('2', 'store.setAccountInitial(id, cents)：校验（未知账户 / 非整数 / 负数 → 中文错误），持久化，通知订阅者，随 exportJSON / importJSON 往返', () => {
  const s = createStore();
  rejects(() => s.setAccountInitial('不存在的', 100), /账户/, 'unknown account');
  rejects(() => s.setAccountInitial('现金', -1), /余额/, 'negative');
  rejects(() => s.setAccountInitial('现金', 12.5), /余额/, 'fraction');
  rejects(() => s.setAccountInitial('现金', '100'), /余额/, 'string');
  const events = [];
  s.subscribe((e) => events.push(e.type));
  s.setAccountInitial('现金', 100000);
  eq(s.getAccounts().find((x) => x.id === '现金').initialCents, 100000);
  assert(events.includes('accounts'), `subscriber notified: ${events}`);
  const json = JSON.parse(s.exportJSON());
  assert(Array.isArray(json.accounts) && json.accounts.find((x) => x.id === '现金').initialCents === 100000, 'exportJSON includes accounts');
  const fresh = createStore();
  fresh.importJSON(s.exportJSON(), 'replace');
  eq(fresh.getAccounts().find((x) => x.id === '现金').initialCents, 100000, 'import replace keeps accounts');
  const old = createStore();
  old.importJSON(JSON.stringify({ app: 'qingji', version: json.version, records: [], categories: [] }), 'replace');
  eq(old.getAccounts().length, 4, 'backup without accounts falls back to defaults');
});

await test('3', 'stats.accountBalances(records, accounts)：按 order 排序，balance = initial + income − expense，忽略未知账户', () => {
  const accounts = [
    { id: '现金', name: '现金', initialCents: 5000, order: 2 },
    { id: '微信', name: '微信', initialCents: 0, order: 1 },
    { id: '支付宝', name: '支付宝', initialCents: 0, order: 3 },
  ];
  const records = [
    R('1', 'expense', 1250, 'food', '2026-12-01', '现金'),
    R('2', 'income', 800000, 'salary', '2026-12-02', '微信'),
    R('3', 'expense', 300, 'transport', '2026-12-03', '微信'),
    R('4', 'expense', 999, 'other', '2026-12-03', '不存在的账户'),
    R('5', 'expense', 777, 'other', '2026-12-03'),
  ];
  const b = stats.accountBalances(records, accounts);
  eq(b.map((x) => x.id).join(','), '微信,现金,支付宝');
  eq(b[0].incomeCents, 800000); eq(b[0].expenseCents, 300); eq(b[0].balanceCents, 799700);
  eq(b[1].balanceCents, 3750); eq(b[1].expenseCents, 1250);
  eq(b[2].balanceCents, 0);
  eq(stats.accountBalances([], accounts).map((x) => x.balanceCents).join(','), '0,5000,0');
  eq(stats.accountBalances(records, []).length, 0);
});

await test('4', 'stats.frequentCategories(records, categories, { limit, sinceDate })：sinceDate（含）之后按笔数降序，并列按最近日期，再按 order；排除隐藏分类；返回分类对象', () => {
  const records = [
    R('1', 'expense', 100, 'food', '2026-11-01', '现金'),
    R('2', 'expense', 100, 'food', '2026-12-02', '现金'),
    R('3', 'expense', 100, 'transport', '2026-12-03', '现金'),
    R('4', 'expense', 100, 'transport', '2026-12-04', '现金'),
    R('5', 'income', 100, 'salary', '2026-12-05', '现金'),
    R('6', 'expense', 100, 'pet', '2026-12-06', '现金'),
  ];
  const hidden = cats.map((c) => (c.id === 'pet' ? { ...c, hidden: true } : c));
  const f = stats.frequentCategories(records, hidden, { sinceDate: '2026-12-01' });
  eq(f.map((c) => c.id).join(','), 'transport,salary,food', 'pet hidden, 11月 record excluded, tie food/salary → later date first');
  eq(stats.frequentCategories(records, hidden, { limit: 2, sinceDate: '2026-12-01' }).length, 2);
  eq(stats.frequentCategories([], hidden, { sinceDate: '2026-12-01' }).length, 0);
  const all = stats.frequentCategories([...records, R('7', 'expense', 100, 'food', '2026-12-07', '现金')], cats, { sinceDate: '2026-01-01', limit: 1 });
  eq(all[0].id, 'food', 'limit 1 → most frequent (food 3)');
  assert(all[0].name === '餐饮' && all[0].color === '#e8590c', 'returns category objects with name/color');
});

await test('5', 'stats.monthReport(records, prevRecords, { year, month, daysInMonth, today })：只统计该月支出/收入，给出日均、最大单笔、环比、结余率、预计月末支出', () => {
  const cur = [
    R('1', 'expense', 1000, 'food', '2026-12-01', '现金'),
    R('2', 'expense', 4500, 'shopping', '2026-12-02', '现金'),
    R('3', 'expense', 500, 'food', '2026-12-02', '现金'),
    R('4', 'income', 10000, 'salary', '2026-12-03', '现金'),
    R('5', 'expense', 99999, 'food', '2026-11-30', '现金'), // 不属于本月
  ];
  const prev = [R('p1', 'expense', 2000, 'food', '2026-11-10', '现金')];
  const r = stats.monthReport(cur, prev, { year: 2026, month: 12, daysInMonth: 31, today: 2 });
  eq(r.expenseCents, 6000); eq(r.incomeCents, 10000); eq(r.expenseCount, 3);
  eq(r.avgDailyCents, 3000, '6000 / 2 days');
  eq(r.maxExpenseCents, 4500); eq(r.maxExpenseRecordId, '2');
  approxEq(r.momRatio, 2, '(6000-2000)/2000');
  approxEq(r.savingsRate, 0.4, '(10000-6000)/10000');
  eq(r.projectedExpenseCents, 93000, '3000 × 31');
  const empty = stats.monthReport([], [], { year: 2026, month: 12, daysInMonth: 31, today: 2 });
  eq(empty.expenseCents, 0); eq(empty.avgDailyCents, 0); eq(empty.momRatio, null); eq(empty.savingsRate, null); eq(empty.maxExpenseRecordId, null);
  const noPrev = stats.monthReport(cur, [], { year: 2026, month: 12, daysInMonth: 31, today: 2 });
  eq(noPrev.momRatio, null, 'no previous expense → null');
});

function approxEq(a, b, msg) {
  assert(typeof a === 'number' && Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);
}

finish();
