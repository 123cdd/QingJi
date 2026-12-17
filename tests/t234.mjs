// T-234 自定义选择器：全站原生 <select> 弹窗替换为应用内选择面板（picker-sheet）
import { suite, test, finish, assert, eq, ROOT } from './harness.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, settingsTab, pickOption, storeSettings } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];

suite('T-234', '自定义选择器');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);
  const noNativeSelect = async (label) => eq(await page.locator('select').count(), 0, `${label}: no native select`);

  await test('1', '源码与运行时都看不到原生 <select>：首页/记一笔（含转账）/明细编辑/统计预算/设置五页签/规则弹窗逐一检查', async () => {
    for (const f of ['js/ui.js', 'js/views/add.js', 'js/views/list.js', 'js/views/settings.js', 'js/views/stats.js']) {
      const src = await readFile(path.join(ROOT, f), 'utf8');
      assert(!/<select\b/.test(src), `${f}: no native <select> tag`);
      assert(!/h\(\s*['"]select['"]/.test(src), `${f}: no h('select')`);
    }
    await noNativeSelect('home');
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await noNativeSelect('add');
    await tap(page, 'kind-transfer');
    await noNativeSelect('add-transfer');
    await tap(page, 'kind-expense');

    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"]').first();
    await row.waitFor();
    await row.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    await noNativeSelect('list-edit');
    await tap(page, 'edit-cancel');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });

    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    await tap(page, 'cat-budget-open');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor();
    await noNativeSelect('cat-budget-dialog');
    await tap(page, 'cat-budget-cancel');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor({ state: 'detached' });

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    for (const tab of ['ledger', 'prefs', 'security', 'data', 'about']) {
      await settingsTab(page, tab);
      await noNativeSelect(`settings-${tab}`);
    }
    await settingsTab(page, 'ledger');
    await tap(page, 'rules-open');
    await page.locator('[data-testid="rules-sheet"]').waitFor();
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    await noNativeSelect('rule-dialog');
    await tap(page, 'rule-cancel');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    await tap(page, 'rules-close');
    await page.locator('[data-testid="rules-sheet"]').waitFor({ state: 'detached' });
  });

  await test('2', '外观选择器：触发按钮显示当前值（data-value=auto），面板含 3 个选项与选中态；选深色后主题生效并持久化，切回 auto 移除属性', async () => {
    await settingsTab(page, 'prefs');
    const trigger = page.locator('[data-testid="theme-select"]');
    await trigger.waitFor();
    eq(await trigger.evaluate((el) => el.tagName), 'BUTTON', 'trigger is a button');
    eq(await trigger.getAttribute('data-value'), 'auto', 'initial value');
    assert((await trigger.innerText()).includes('跟随系统'), 'initial label');
    await trigger.tap();
    const sheet = page.locator('[data-testid="picker-sheet"]');
    await sheet.waitFor({ state: 'visible' });
    eq(await sheet.locator('[data-testid="picker-option"]').count(), 3, '3 options');
    const labels = await sheet.locator('[data-testid="picker-option"]').evaluateAll((els) => els.map((e) => (e.innerText || '').trim()));
    eq(labels.join('|'), '跟随系统|浅色模式|深色模式', 'option order');
    eq(await sheet.locator('[data-testid="picker-option"][data-value="auto"]').getAttribute('aria-selected'), 'true', 'current option selected');
    eq(await sheet.locator('[data-testid="picker-option"][data-value="dark"]').getAttribute('aria-selected'), 'false', 'other option unselected');
    await tapTargets(page, 'picker sheet');
    await noOverflow(page, 'picker sheet');
    await shot(page, 't234-theme-picker');
    await sheet.locator('[data-testid="picker-option"][data-value="dark"]').tap();
    await sheet.waitFor({ state: 'detached' });
    eq(await trigger.getAttribute('data-value'), 'dark', 'value updated');
    assert((await trigger.innerText()).includes('深色模式'), 'label updated');
    eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', 'dark applied');
    eq((await storeSettings(page)).theme, 'dark', 'store theme dark');
    await pickOption(page, 'theme-select', 'light');
    eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light', 'light applied');
    await pickOption(page, 'theme-select', 'auto');
    eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), null, 'auto removes attribute');
    eq((await storeSettings(page)).theme, 'auto', 'store theme auto');
  });

  await test('3', '关闭方式：取消按钮、安卓返回键关闭面板且不改变当前值；选择后才回调', async () => {
    const trigger = page.locator('[data-testid="theme-select"]');
    const before = await trigger.getAttribute('data-value');
    await trigger.tap();
    const sheet = page.locator('[data-testid="picker-sheet"]');
    await sheet.waitFor({ state: 'visible' });
    await tap(page, 'picker-cancel');
    await sheet.waitFor({ state: 'detached' });
    eq(await trigger.getAttribute('data-value'), before, 'cancel keeps value');
    await trigger.tap();
    await sheet.waitFor({ state: 'visible' });
    await page.evaluate(() => history.back());
    await sheet.waitFor({ state: 'detached' });
    eq(await trigger.getAttribute('data-value'), before, 'back keeps value');
    eq(await page.evaluate(() => location.hash), '#/settings', 'still on settings after closing sheet');
  });

  await test('4', '其余下拉同类行为：货币、分类类型、明细编辑分类/账户、分类预算分类、转账从/到、周期规则分类/账户/频率', async () => {
    await settingsTab(page, 'prefs');
    await pickOption(page, 'currency-select', '$');
    eq(await page.locator('[data-testid="currency-select"]').getAttribute('data-value'), '$', 'currency value');
    eq((await storeSettings(page)).currency, '$', 'currency stored');
    await pickOption(page, 'currency-select', '¥');

    await settingsTab(page, 'ledger');
    await tap(page, 'cat-add');
    await page.locator('[data-testid="icon-picker"]').first().waitFor();
    await pickOption(page, 'cat-kind', 'income');
    eq(await page.locator('[data-testid="cat-kind"]').getAttribute('data-value'), 'income', 'cat-kind value');
    await pickOption(page, 'cat-kind', 'expense');

    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"]').first();
    await row.waitFor();
    await row.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    eq(await page.locator('[data-testid="edit-category"]').getAttribute('data-value'), 'transport', 'edit category initial');
    await pickOption(page, 'edit-category', 'food');
    eq(await page.locator('[data-testid="edit-category"]').getAttribute('data-value'), 'food', 'edit category changed');
    eq(await page.locator('[data-testid="edit-account"]').getAttribute('data-value'), '现金', 'edit account initial');
    await pickOption(page, 'edit-account', '微信');
    eq(await page.locator('[data-testid="edit-account"]').getAttribute('data-value'), '微信', 'edit account changed');
    await tap(page, 'edit-cancel');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });

    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    await tap(page, 'cat-budget-open');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor();
    await pickOption(page, 'cat-budget-category', 'transport');
    eq(await page.locator('[data-testid="cat-budget-category"]').getAttribute('data-value'), 'transport', 'budget category changed');
    await tap(page, 'cat-budget-cancel');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor({ state: 'detached' });

    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await tap(page, 'kind-transfer');
    eq(await page.locator('[data-testid="transfer-from"]').getAttribute('data-value'), '现金', 'transfer from initial');
    await pickOption(page, 'transfer-from', '微信');
    await pickOption(page, 'transfer-to', '现金');
    eq(await page.locator('[data-testid="transfer-from"]').getAttribute('data-value'), '微信', 'transfer from changed');
    eq(await page.locator('[data-testid="transfer-to"]').getAttribute('data-value'), '现金', 'transfer to changed');

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'ledger');
    await tap(page, 'rules-open');
    await page.locator('[data-testid="rules-sheet"]').waitFor();
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    await pickOption(page, 'rule-category', 'house');
    eq(await page.locator('[data-testid="rule-category"]').getAttribute('data-value'), 'house', 'rule category changed');
    await pickOption(page, 'rule-account', '微信');
    eq(await page.locator('[data-testid="rule-account"]').getAttribute('data-value'), '微信', 'rule account changed');
    await pickOption(page, 'rule-freq', 'weekly');
    eq(await page.locator('[data-testid="rule-freq"]').getAttribute('data-value'), 'weekly', 'rule freq changed');
    await tap(page, 'rule-cancel');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    await tap(page, 'rules-close');
    await page.locator('[data-testid="rules-sheet"]').waitFor({ state: 'detached' });
  });

  await test('5', '深色模式下打开选择面板：无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await settingsTab(page, 'prefs');
    await pickOption(page, 'theme-select', 'dark');
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await tap(page, 'kind-transfer');
    await tap(page, 'transfer-from');
    const sheet = page.locator('[data-testid="picker-sheet"]');
    await sheet.waitFor({ state: 'visible' });
    await noOverflow(page, 'dark picker sheet');
    await tapTargets(page, 'dark picker sheet');
    await shot(page, 't234-picker-dark');
    await tap(page, 'picker-cancel');
    await sheet.waitFor({ state: 'detached' });
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'prefs');
    await pickOption(page, 'theme-select', 'auto');
    noErrors('custom picker');
  });
} finally {
  await app.close();
}
finish();
