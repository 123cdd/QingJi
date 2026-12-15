// T-201 领域模型：js/money.js + js/categories.js + js/domain.js
import { suite, test, finish, assert, eq, deepEq, rejects, read, exists, cssBlock, pxValue } from './harness.mjs';

const tryImport = async (p) => {
  try {
    return await import(p);
  } catch (e) {
    return { __error: e.message };
  }
};
const money = await tryImport('../js/money.js');
const cats = await tryImport('../js/categories.js');
const domain = await tryImport('../js/domain.js');
const ok = (m, name) => assert(!m.__error, `${name} cannot be imported: ${m.__error}`);

suite('T-201', '领域模型：js/money.js + js/categories.js + js/domain.js');

await test('1', 'js/money.js: parseAmount 把用户输入解析为整数分（最多两位小数、最多 9 位整数）', () => {
  ok(money, 'js/money.js');
  eq(money.parseAmount('12.5'), 1250);
  eq(money.parseAmount('12.50'), 1250);
  eq(money.parseAmount('0.03'), 3);
  eq(money.parseAmount('1000'), 100000);
  eq(money.parseAmount('12.'), 1200);
  eq(money.parseAmount('.5'), 50);
  eq(money.parseAmount('0'), 0);
  eq(money.parseAmount('007'), 700);
  for (const bad of ['', 'abc', '-5', '1.234', '1,234', ' 12.5', '1e3', '.', '12.3.4', '12345678901']) eq(money.parseAmount(bad), null, `parseAmount(${JSON.stringify(bad)})`);
  for (const bad of [null, undefined, 12, NaN, {}]) eq(money.parseAmount(bad), null, `parseAmount(${String(bad)})`);
});

await test('2', 'js/money.js: formatAmount / formatMoney / sumCents', () => {
  eq(money.formatAmount(1250), '12.50');
  eq(money.formatAmount(5), '0.05');
  eq(money.formatAmount(100000), '1000.00');
  eq(money.formatAmount(0), '0.00');
  rejects(() => money.formatAmount(12.5));
  rejects(() => money.formatAmount(-1));
  rejects(() => money.formatAmount('12'));
  eq(money.formatMoney(1250), '¥12.50');
  eq(money.formatMoney(1250, '$'), '$12.50');
  eq(money.formatMoney(0), '¥0.00');
  eq(money.sumCents([]), 0);
  eq(money.sumCents([100, 200, 50]), 350);
});

await test('3', 'js/categories.js: 20 个内置分类字段完整、id 唯一、返回深拷贝；makeCategoryId / validateCategory', () => {
  ok(cats, 'js/categories.js');
  const c = cats.defaultCategories();
  eq(c.length, 20);
  eq(new Set(c.map((x) => x.id)).size, 20);
  const expenseIds = ['food', 'transport', 'shopping', 'house', 'fun', 'medical', 'edu', 'phone', 'gift', 'pet', 'travel', 'digital', 'clothes', 'other'];
  const incomeIds = ['salary', 'bonus', 'invest', 'redpacket', 'parttime', 'other-income'];
  for (const id of expenseIds) eq(c.find((x) => x.id === id)?.kind, 'expense', `category ${id}`);
  for (const id of incomeIds) eq(c.find((x) => x.id === id)?.kind, 'income', `category ${id}`);
  eq(c.find((x) => x.id === 'food').name, '餐饮');
  for (const x of c) {
    assert(typeof x.id === 'string' && x.id, 'id');
    assert(typeof x.name === 'string' && x.name.trim(), 'name');
    assert(typeof x.icon === 'string' && x.icon.trim(), 'icon');
    assert(/^#[0-9a-f]{6}$/i.test(x.color), `color ${x.color}`);
    eq(x.builtin, true);
    eq(x.hidden, false);
    assert(Number.isInteger(x.order), 'order');
  }
  c.pop();
  eq(cats.defaultCategories().length, 20, 'must return a deep copy');
  eq(cats.makeCategoryId([]), 'c-1');
  eq(cats.makeCategoryId([{ id: 'c-3' }, { id: 'food' }]), 'c-4');
  eq(cats.makeCategoryId([{ id: 'c-1' }, { id: 'c-2' }]), 'c-3');
  const valid = { name: '咖啡', icon: '☕', kind: 'expense', color: '#123456' };
  eq(cats.validateCategory(valid), null);
  for (const bad of [{ name: '' }, { name: '九个字的名字啊啊啊' }, { icon: '' }, { kind: 'x' }, { color: 'red' }, { color: '#12345g' }, { name: '  ' }]) {
    assert(typeof cats.validateCategory({ ...valid, ...bad }) === 'string', `should be invalid: ${JSON.stringify(bad)}`);
  }
});

await test('4', 'js/domain.js: createRecord 生成完整记录、唯一 id、默认空备注/账户', () => {
  ok(domain, 'js/domain.js');
  const input = { kind: 'expense', amountCents: 1250, categoryId: 'food', date: '2026-12-15', note: '午饭', account: '微信' };
  const r = domain.createRecord(input);
  eq(r.kind, 'expense');
  eq(r.amountCents, 1250);
  eq(r.categoryId, 'food');
  eq(r.date, '2026-12-15');
  eq(r.note, '午饭');
  eq(r.account, '微信');
  assert(typeof r.id === 'string' && r.id.length >= 6, 'id');
  assert(!Number.isNaN(Date.parse(r.createdAt)), 'createdAt must be ISO');
  assert(!Number.isNaN(Date.parse(r.updatedAt)), 'updatedAt must be ISO');
  assert(domain.createRecord(input).id !== r.id, 'ids must be unique');
  const r3 = domain.createRecord({ kind: 'income', amountCents: 1, categoryId: 'salary', date: '2026-12-15' });
  eq(r3.note, '');
  eq(r3.account, '');
});

await test('5', 'js/domain.js: validateRecord 校验类型/金额/分类归属/真实日历日期/备注长度/账户', () => {
  const all = cats.defaultCategories();
  const base = { id: 'r1', kind: 'expense', amountCents: 1250, categoryId: 'food', date: '2026-12-15', note: '', account: '', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' };
  eq(domain.validateRecord(base, all), null);
  const bad = (patch) => assert(typeof domain.validateRecord({ ...base, ...patch }, all) === 'string', `should be invalid: ${JSON.stringify(patch)}`);
  bad({ kind: 'x' });
  bad({ amountCents: 0 });
  bad({ amountCents: -1 });
  bad({ amountCents: 12.5 });
  bad({ amountCents: '12' });
  bad({ categoryId: 'nope' });
  bad({ categoryId: 'salary' }); // income category used with kind=expense
  bad({ date: '2026-02-30' });
  bad({ date: '2026-13-01' });
  bad({ date: '2026/01/01' });
  bad({ date: '2026-12-15T00:00' });
  bad({ note: 'x'.repeat(201) });
  bad({ account: '比特币' });
  eq(domain.validateRecord({ ...base, account: '微信' }, all), null);
  eq(domain.validateRecord({ ...base, categoryId: 'food' }, all.map((x) => (x.id === 'food' ? { ...x, hidden: true } : x))), null, 'hidden categories stay valid');
});

await test('6', 'js/domain.js: isValidDate 闰年/格式；ACCOUNTS 固定四种', () => {
  assert(domain.isValidDate('2024-02-29'));
  assert(!domain.isValidDate('2023-02-29'));
  assert(domain.isValidDate('2026-12-15'));
  assert(!domain.isValidDate('2026-12-15T00:00'));
  assert(!domain.isValidDate(''));
  deepEq([...domain.ACCOUNTS].sort(), ['现金', '微信', '支付宝', '银行卡'].sort());
});

finish();
