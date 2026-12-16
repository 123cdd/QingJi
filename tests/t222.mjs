// T-222 周期记账：设置页可添加/删除周期规则（每日/每周/每月），应用启动时把到期的一次性补记为普通记录（带 ruleId，幂等）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const pad2 = (n) => String(n).padStart(2, '0');
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];
const storeEval = (page, fn, arg) => page.evaluate(async ({ src, arg }) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', 'arg', `return (${src})(s, arg)`)(s, arg); }, { src: fn.toString(), arg });

suite('T-222', '周期记账');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '设置页「账本」组有「周期记账」行（副标题 0 条）；打开弹层为空态，有「新增规则」按钮', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    const row = page.locator('[data-testid="rules-open"]');
    await row.waitFor();
    assert((await row.innerText()).includes('周期记账'), 'row title');
    assert((await row.innerText()).includes('0'), 'count 0');
    await row.tap();
    await page.locator('[data-testid="rules-sheet"]').waitFor();
    eq(await page.locator('[data-testid="rule-row"]').count(), 0, 'empty');
    await tapTargets(page, 'rules sheet');
    await noOverflow(page, 'rules sheet');
  });

  await test('2', '新增规则：每月 1 日 · 房租 1500 · 分类 house · 现金；保存后弹层出现一行，副标题 1 条', async () => {
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    await fill(page, 'rule-amount', '1500');
    await page.locator('[data-testid="rule-category"]').selectOption('house');
    await page.locator('[data-testid="rule-account"]').selectOption('现金');
    await fill(page, 'rule-note', '房租');
    await page.locator('[data-testid="rule-freq"]').selectOption('monthly');
    await fill(page, 'rule-day', '1');
    await tap(page, 'rule-save');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    eq(await page.locator('[data-testid="rule-row"]').count(), 1, 'one rule');
    const r = await storeEval(page, (s) => s.listRules());
    eq(r.length, 1, 'stored');
    eq(r[0].freq, 'monthly', 'freq');
    eq(r[0].day, 1, 'day');
    eq(r[0].amountCents, 150000, 'amount');
    eq(r[0].categoryId, 'house', 'category');
    await tap(page, 'rules-close');
    await page.locator('[data-testid="rules-sheet"]').waitFor({ state: 'detached' });
    assert((await page.locator('[data-testid="rules-open"]').innerText()).includes('1'), 'count 1');
    await shot(page, 't222-rules');
  });

  await test('3', '重新加载（启动补记）：自动生成本月 1 日的房租记录（ruleId 指向规则、备注 房租）；再次 applyDueRules 不重复', async () => {
    await page.reload({ waitUntil: 'load' });
    const created = await storeEval(page, (s) => s.listRecords().filter((r) => r.ruleId));
    eq(created.length, 1, 'one generated');
    eq(created[0].date, `${now.year}-${pad2(now.month)}-01`, 'dated the 1st');
    eq(created[0].note, '房租', 'note');
    eq(created[0].amountCents, 150000, 'amount');
    eq(created[0].kind, 'expense', 'kind');
    const again = await storeEval(page, (s) => s.applyDueRules(new Date()));
    eq(again, 0, 'idempotent');
  });

  await test('4', '删除规则不影响已生成的记录', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await tap(page, 'rules-open');
    await page.locator('[data-testid="rule-row"]').first().waitFor();
    await tap(page, 'rule-delete');
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    eq((await storeEval(page, (s) => s.listRules())).length, 0, 'rule gone');
    eq((await storeEval(page, (s) => s.listRecords().filter((r) => r.ruleId))).length, 1, 'record kept');
  });

  await test('5', '每周规则：每周 1（周一）· 金额 20；applyDueRules(now) 生成的最近一次日期是本周或上周的周一', async () => {
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    await fill(page, 'rule-amount', '20');
    await page.locator('[data-testid="rule-freq"]').selectOption('weekly');
    await fill(page, 'rule-day', '1');
    await tap(page, 'rule-save');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    // 只看刚建的每周规则生成的记录（旧规则的遗留记录按日期降序会排在最后，不能取 last）
    const created = await storeEval(page, (s) => {
      const ruleId = s.listRules()[0].id;
      return s.listRecords().filter((r) => r.ruleId === ruleId);
    });
    assert(created.length >= 1, 'weekly rule created a record');
    const last = created[0];
    const dow = new Date(`${last.date}T12:00:00Z`).getUTCDay();
    eq(dow, 1, `monday: ${last.date}`);
  });

  await test('6', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
