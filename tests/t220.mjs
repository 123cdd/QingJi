// T-220 转账：记一笔页新增「转账」类型（从→到两个账户，不计收支），列表行标识转账，统计与账户余额正确
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, storeList } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'), rec('a2', 'income', 500000, 'salary', now.date, '工资', '微信')];

suite('T-220', '转账');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '记一笔页有「转账」按钮；点选后出现「从」「到」两个账户选择（≥44px），分类区隐藏，类型按钮 aria-pressed 正确', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await tap(page, 'kind-transfer');
    eq(await page.locator('[data-testid="kind-transfer"]').getAttribute('aria-pressed'), 'true', 'transfer pressed');
    eq(await page.locator('[data-testid="kind-expense"]').getAttribute('aria-pressed'), 'false', 'expense not pressed');
    eq(await page.locator('[data-testid="transfer-from"]').count(), 1, 'from select');
    eq(await page.locator('[data-testid="transfer-to"]').count(), 1, 'to select');
    eq(await page.locator('[data-testid="category"]').count(), 0, 'category hidden');
    await tapTargets(page, 'transfer selects');
    await noOverflow(page, 'transfer mode');
  });

  await test('2', '保存转账 300.00 现金→微信：记录 kind=transfer、toAccount=微信、无分类；列表行标「转账」且金额不带正负号', async () => {
    const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    for (const k of ['3', '0', '0']) await key(k);
    await page.locator('[data-testid="transfer-from"]').selectOption('现金');
    await page.locator('[data-testid="transfer-to"]').selectOption('微信');
    await tap(page, 'save');
    const list = await storeList(page);
    const t = list.find((r) => r.kind === 'transfer');
    assert(t, 'transfer record saved');
    eq(t.amountCents, 30000, 'amount');
    eq(t.account, '现金', 'from');
    eq(t.toAccount, '微信', 'to');
    eq(t.categoryId, '', 'no category');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"][data-kind="transfer"]');
    await row.first().waitFor();
    eq(await row.count(), 1, 'transfer row');
    assert((await row.innerText()).includes('转账'), 'row says 转账');
    assert(!/[+-]\d/.test(await row.locator('[data-testid="record-amount"]').innerText()), 'unsigned amount');
  });

  await test('3', '转账不计收支：统计页本月支出仍为 3.00、收入 5000.00；账户余额 现金 -303.00、微信 5300.00', async () => {
    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    assert((await text(page, 'stat-expense')).includes('3.00'), `expense ${await text(page, 'stat-expense')}`);
    assert((await text(page, 'stat-income')).includes('5000.00'), 'income');
    const balances = await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const { accountBalances } = await import('/js/stats.js');
      const s = createStore(window.localStorage);
      return accountBalances(s.listRecords(), s.getAccounts());
    });
    const pick = (id) => balances.find((b) => b.id === id)?.balanceCents;
    eq(pick('现金'), -30300, 'cash');
    eq(pick('微信'), 530000, 'wechat');
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await tap(page, 'accounts-open');
    await page.locator('[data-testid="account-row"]').first().waitFor();
    const txt = await page.locator('[data-testid="accounts-sheet"]').innerText();
    assert(txt.includes('-303.00') && txt.includes('5300.00'), `balances: ${txt}`);
    await shot(page, 't220-transfer-balances');
  });

  await test('4', '编辑转账记录：编辑框有「转账」类型按钮；改金额为 50 后保存生效；从=到 时保存报中文错误', async () => {
    await tap(page, 'accounts-close');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    await page.locator('[data-testid="record-row"][data-kind="transfer"]').click();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    eq(await page.locator('[data-testid="edit-kind-transfer"]').getAttribute('aria-pressed'), 'true', 'edit transfer pressed');
    await fill(page, 'edit-amount', '50');
    await tap(page, 'edit-save');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });
    eq((await storeList(page)).find((r) => r.kind === 'transfer').amountCents, 5000, 'updated');
    await page.locator('[data-testid="record-row"][data-kind="transfer"]').click();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    await page.locator('[data-testid="edit-to"]').selectOption('现金');
    await tap(page, 'edit-save');
    assert(/[\u4e00-\u9fa5]/.test(await text(page, 'edit-error')), 'chinese error');
    await tap(page, 'edit-cancel');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
