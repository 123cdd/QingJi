// T-202 存储层：js/store.js（localStorage 持久化、CRUD、分类、预算、设置、导入导出、订阅）
import { suite, test, finish, assert, eq, deepEq, rejects } from './harness.mjs';

const tryImport = async (p) => {
  try {
    return await import(p);
  } catch (e) {
    return { __error: e.message };
  }
};
const storeMod = await tryImport('../js/store.js');
const cats = await tryImport('../js/categories.js');
const KEY = 'qingji.v1';
const mem = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), _map: m };
};
const R = (kind, amountCents, categoryId, date, extra = {}) => ({ kind, amountCents, categoryId, date, note: '', account: '', ...extra });

suite('T-202', '存储层 js/store.js');

await test('1', 'createStore(storage?)：无 storage 时纯内存；首次加载带 20 个默认分类、记录为空', () => {
  assert(!storeMod.__error, `js/store.js cannot be imported: ${storeMod.__error}`);
  const s = storeMod.createStore();
  eq(s.listRecords().length, 0);
  eq(s.getCategories().length, 20);
  eq(s.getBudget('2026-12'), 0);
});

await test('2', 'addRecord/getRecord/listRecords：返回带 id 的记录；非法输入抛中文 Error', () => {
  const s = storeMod.createStore();
  const r = s.addRecord(R('expense', 1250, 'food', '2026-12-15', { note: '午饭', account: '微信' }));
  assert(typeof r.id === 'string' && r.id, 'id');
  eq(s.getRecord(r.id).note, '午饭');
  eq(s.listRecords().length, 1);
  rejects(() => s.addRecord(R('expense', 0, 'food', '2026-12-15')), /金额/, 'amount 0');
  rejects(() => s.addRecord(R('expense', 100, 'nope', '2026-12-15')), /分类/, 'unknown category');
  rejects(() => s.addRecord(R('expense', 100, 'food', '2026-02-30')), /日期/, 'invalid date');
  eq(s.listRecords().length, 1, 'invalid adds must not persist');
});

await test('3', 'listRecords 排序：日期降序，同日按创建时间降序', () => {
  const s = storeMod.createStore();
  s.addRecord(R('expense', 100, 'food', '2026-12-01'));
  s.addRecord(R('expense', 200, 'food', '2026-11-30'));
  s.addRecord(R('expense', 300, 'food', '2026-12-15'));
  s.addRecord(R('expense', 400, 'food', '2026-12-15'));
  deepEq(s.listRecords().map((r) => r.amountCents), [400, 300, 100, 200]);
});

await test('4', 'listRecords(filter)：year/month、kind、categoryId、keyword（备注或分类名）、from/to', () => {
  const s = storeMod.createStore();
  s.addRecord(R('expense', 100, 'food', '2026-12-15', { note: '午饭' }));
  s.addRecord(R('income', 500000, 'salary', '2026-12-10'));
  s.addRecord(R('expense', 200, 'transport', '2026-11-30', { note: '地铁' }));
  s.addRecord(R('expense', 300, 'food', '2026-11-12'));
  eq(s.listRecords({ year: 2026, month: 12 }).length, 2);
  eq(s.listRecords({ kind: 'income' }).length, 1);
  eq(s.listRecords({ categoryId: 'food' }).length, 2);
  eq(s.listRecords({ keyword: '午饭' }).length, 1);
  eq(s.listRecords({ keyword: '餐饮' }).length, 2, 'keyword matches category name');
  eq(s.listRecords({ keyword: 'zzz' }).length, 0);
  eq(s.listRecords({ from: '2026-12-01', to: '2026-12-31' }).length, 2);
  eq(s.listRecords({ from: '2026-11-30', to: '2026-12-10' }).length, 2);
});

await test('5', 'updateRecord / deleteRecord', () => {
  const s = storeMod.createStore();
  const r = s.addRecord(R('expense', 1250, 'food', '2026-12-15'));
  const u = s.updateRecord(r.id, { amountCents: 999, note: '改' });
  eq(u.amountCents, 999);
  eq(u.note, '改');
  eq(s.getRecord(r.id).amountCents, 999);
  rejects(() => s.updateRecord('nope', { note: 'x' }), /不存在|找不到/, 'unknown id');
  rejects(() => s.updateRecord(r.id, { amountCents: -1 }), /金额/, 'invalid patch');
  eq(s.deleteRecord(r.id), true);
  eq(s.deleteRecord(r.id), false);
  eq(s.listRecords().length, 0);
});

await test('6', '持久化：写入 localStorage 兼容对象，键 qingji.v1，JSON 含 version:1/records；新实例读回；损坏数据不抛错', () => {
  const storage = mem();
  const s = storeMod.createStore(storage);
  s.addRecord(R('expense', 1250, 'food', '2026-12-15'));
  s.setBudget('2026-12', 300000);
  const raw = storage._map.get(KEY);
  assert(raw, 'nothing persisted under ' + KEY);
  const parsed = JSON.parse(raw);
  eq(parsed.version, 1);
  eq(parsed.records.length, 1);
  eq(parsed.budgets['2026-12'], 300000);
  eq(storeMod.createStore(storage).listRecords().length, 1);
  const broken = mem();
  broken.setItem(KEY, '{not json');
  const s2 = storeMod.createStore(broken);
  eq(s2.listRecords().length, 0);
  eq(s2.getCategories().length, 20);
});

await test('7', '分类：addCategory（自定义 id c-N、不可与同类型重名）/updateCategory/setCategoryHidden/deleteCategory（内置或使用中不可删）', () => {
  const s = storeMod.createStore();
  const c = s.addCategory({ name: '咖啡', icon: '☕', kind: 'expense', color: '#123456' });
  assert(/^c-\d+$/.test(c.id), `custom id ${c.id}`);
  eq(c.builtin, false);
  eq(c.hidden, false);
  eq(s.getCategories().length, 21);
  rejects(() => s.addCategory({ name: '咖啡', icon: '🥤', kind: 'expense', color: '#123456' }), /重名|已存在|重复/, 'duplicate name in same kind');
  s.addCategory({ name: '咖啡', icon: '🥤', kind: 'income', color: '#123456' }); // same name in another kind is fine
  rejects(() => s.addCategory({ name: '', icon: '☕', kind: 'expense', color: '#123456' }), /./, 'invalid category');
  eq(s.updateCategory(c.id, { name: '咖啡豆' }).name, '咖啡豆');
  eq(s.setCategoryHidden(c.id, true).hidden, true);
  eq(s.setCategoryHidden(c.id, false).hidden, false);
  eq(s.deleteCategory('food'), false, 'builtin cannot be deleted');
  const r = s.addRecord(R('expense', 1500, c.id, '2026-12-15'));
  eq(s.deleteCategory(c.id), false, 'category in use cannot be deleted');
  s.deleteRecord(r.id);
  eq(s.deleteCategory(c.id), true);
  eq(s.getCategories().length, 21);
});

await test('8', '预算：getBudget 默认 0，setBudget 校验月份与整数分', () => {
  const s = storeMod.createStore();
  eq(s.getBudget('2026-12'), 0);
  s.setBudget('2026-12', 300000);
  eq(s.getBudget('2026-12'), 300000);
  rejects(() => s.setBudget('2026-13', 1), /月份/, 'bad month');
  rejects(() => s.setBudget('2026-12', -5), /预算/, 'negative');
  rejects(() => s.setBudget('2026-12', 12.5), /预算/, 'non-integer');
  s.setBudget('2026-12', 0);
  eq(s.getBudget('2026-12'), 0);
});

await test('9', '设置：默认 currency ¥ / theme auto；updateSettings 校验取值', () => {
  const s = storeMod.createStore();
  eq(s.getSettings().currency, '¥');
  eq(s.getSettings().theme, 'auto');
  eq(s.updateSettings({ theme: 'dark' }).theme, 'dark');
  eq(s.updateSettings({ currency: '$' }).currency, '$');
  rejects(() => s.updateSettings({ theme: 'neon' }), /主题/, 'bad theme');
  rejects(() => s.updateSettings({ currency: 'xx' }), /货币|符号/, 'bad currency');
  eq(storeMod.createStore(mem()).getSettings().theme, 'auto');
});

await test('10', 'exportJSON / importJSON(merge|replace)', () => {
  const s = storeMod.createStore();
  const a = s.addRecord(R('expense', 1250, 'food', '2026-12-15', { note: 'A' }));
  s.setBudget('2026-12', 100000);
  const exported = JSON.parse(s.exportJSON());
  eq(exported.app, 'qingji');
  eq(exported.version, 1);
  assert(typeof exported.exportedAt === 'string' && !Number.isNaN(Date.parse(exported.exportedAt)), 'exportedAt');
  eq(exported.records.length, 1);
  eq(exported.categories.length, 20);
  eq(exported.budgets['2026-12'], 100000);
  eq(exported.settings.currency, '¥');

  const t = storeMod.createStore();
  deepEq(t.importJSON(s.exportJSON(), 'merge'), { added: 1, updated: 0 });
  eq(t.listRecords().length, 1);
  const changed = JSON.parse(s.exportJSON());
  changed.records[0].note = 'B';
  changed.records.push({ ...a, id: 'r-new', note: 'new' });
  deepEq(t.importJSON(JSON.stringify(changed), 'merge'), { added: 1, updated: 1 });
  eq(t.getRecord(a.id).note, 'B');
  eq(t.listRecords().length, 2);
  const only = JSON.parse(s.exportJSON());
  only.records = [{ ...a, id: 'only-1' }];
  only.budgets = {};
  t.importJSON(JSON.stringify(only), 'replace');
  deepEq(t.listRecords().map((r) => r.id), ['only-1']);
  eq(t.getBudget('2026-12'), 0, 'replace mode also replaces budgets');
  rejects(() => t.importJSON('not json', 'merge'), /./, 'invalid JSON');
  rejects(() => t.importJSON(JSON.stringify({ foo: 1 }), 'merge'), /格式|数据/, 'wrong envelope');
  rejects(() => t.importJSON(JSON.stringify({ ...only, records: [{ id: 'x', kind: 'expense', amountCents: -1 }] }), 'merge'), /./, 'invalid record in file');
});

await test('11', 'exportCSV：表头 + 金额两位小数 + 分类名 + 逗号/引号转义', () => {
  const s = storeMod.createStore();
  s.addRecord(R('expense', 1250, 'food', '2026-12-15', { note: '午饭, "好吃"' }));
  const lines = s.exportCSV().trim().split(/\r?\n/);
  eq(lines[0], 'id,kind,amount,date,category,account,note,createdAt,tags');
  assert(lines[1].includes(',12.50,2026-12-15,餐饮,'), lines[1]);
  assert(lines[1].includes('"午饭, ""好吃"""'), lines[1]);
});

await test('12', 'clearAll 清空记录/预算/设置并恢复默认分类；subscribe 在每次变更后回调、可取消', () => {
  const s = storeMod.createStore();
  let calls = 0;
  const off = s.subscribe(() => void calls++);
  const r = s.addRecord(R('expense', 1250, 'food', '2026-12-15'));
  s.updateRecord(r.id, { note: 'x' });
  s.deleteRecord(r.id);
  const c = s.addCategory({ name: '咖啡', icon: '☕', kind: 'expense', color: '#123456' });
  s.setCategoryHidden(c.id, true);
  s.setBudget('2026-12', 1);
  s.updateSettings({ theme: 'dark' });
  eq(calls, 7, 'one notification per mutation');
  off();
  s.clearAll();
  eq(calls, 7, 'unsubscribed listener must not fire');
  eq(s.listRecords().length, 0);
  eq(s.getCategories().length, 20);
  eq(s.getBudget('2026-12'), 0);
  eq(s.getSettings().theme, 'auto');
});

finish();
