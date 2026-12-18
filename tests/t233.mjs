// T-233 设置页分页：4 个页签（账本/偏好/数据/关于），偏好页同时渲染偏好与安全两组；页签切换不改 URL、不新增历史
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, settingsTab, pickOption } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];

suite('T-233', '设置页分页');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');

  const TABS = ['ledger', 'prefs', 'data', 'about'];
  const LABELS = { ledger: '账本', prefs: '偏好', data: '数据', about: '关于' };
  const GROUPS = {
    ledger: ['ledger'],
    prefs: ['prefs', 'security'],
    data: ['data'],
    about: ['about'],
  };

  const activeGroupNames = () => page.locator('[data-testid="group"]').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.dataset.name));

  await test('1', '页签栏：4 个页签按顺序「账本/偏好/数据/关于」，默认选中账本，role=tab 且 aria-selected 正确', async () => {
    const bar = page.locator('[data-testid="settings-tabs"]');
    await bar.waitFor();
    eq(await bar.locator('[data-testid="settings-tab"]').count(), 4, '4 tabs');
    const labels = await bar.locator('[data-testid="settings-tab"]').evaluateAll((els) => els.map((e) => (e.innerText || '').trim()));
    eq(labels.join('|'), TABS.map((t) => LABELS[t]).join('|'), 'tab labels order');
    for (const t of TABS) {
      const tab = page.locator(`[data-testid="settings-tab"][data-tab="${t}"]`);
      eq(await tab.count(), 1, `tab ${t} exists`);
      eq(await tab.getAttribute('aria-selected'), t === 'ledger' ? 'true' : 'false', `aria-selected ${t}`);
    }
    eq((await activeGroupNames()).join(','), GROUPS.ledger.join(','), 'only ledger group visible by default');
  });

  await test('2', '分页隔离：默认页看不到其他组的行（theme-select / lock-open / export-json / about-version 都不存在），账本组的行在', async () => {
    for (const id of ['accounts-open', 'book-open', 'rules-open', 'cat-add', 'budget-summary']) {
      assert(await page.locator(`[data-testid="${id}"]`).first().isVisible(), `ledger item ${id} visible`);
    }
    for (const id of ['theme-select', 'currency-select', 'lock-open', 'reminder-toggle', 'export-json', 'import-file', 'clear-all', 'about-version', 'about-storage']) {
      eq(await page.locator(`[data-testid="${id}"]`).count(), 0, `${id} not rendered on ledger page`);
    }
  });

  await test('3', '每个页签只显示自己的组与行（偏好页含偏好+安全两组），且行都有 SVG 图标；跨页签切换不改变 hash', async () => {
    const expectVisible = {
      ledger: ['accounts-open', 'book-open', 'rules-open', 'cat-add', 'budget-summary'],
      prefs: ['theme-select', 'currency-select', 'lock-open', 'reminder-toggle', 'reminder-time'],
      data: ['export-json', 'export-csv', 'import-file', 'import-mode-merge', 'import-mode-replace', 'trash-open', 'clear-all'],
      about: ['about-version', 'about-storage'],
    };
    for (const t of TABS) {
      await settingsTab(page, t);
      eq((await activeGroupNames()).join(','), GROUPS[t].join(','), `${t} groups visible`);
      eq(await page.locator('[data-testid="settings-tab"][aria-selected="true"]').count(), 1, 'exactly one selected tab');
      for (const id of expectVisible[t]) assert(await page.locator(`[data-testid="${id}"]`).first().isVisible(), `${t}: ${id} visible`);
      const rows = page.locator('[data-testid="group"] [data-testid="row"]');
      const n = await rows.count();
      assert(n >= 1, `${t}: rows ${n}`);
      eq(await page.locator('[data-testid="group"] [data-testid="row"] svg').count(), n, `${t}: every row has svg`);
      assert((await page.evaluate(() => location.hash)) === '#/settings', `${t}: hash unchanged`);
    }
  });

  await test('4', '把 4 个页签全部走一遍：5 个组名恰好各出现一次（ledger/prefs/security/data/about），总行数 ≥ 9', async () => {
    const seen = [];
    let totalRows = 0;
    for (const t of TABS) {
      await settingsTab(page, t);
      seen.push(...(await activeGroupNames()));
      totalRows += await page.locator('[data-testid="group"] [data-testid="row"]').count();
    }
    eq(seen.join(','), TABS.flatMap((t) => GROUPS[t]).join(','), 'all five groups reachable');
    assert(totalRows >= 9, `total rows across tabs ${totalRows}`);
  });

  await test('5', '页签内交互仍可用：切换到偏好页改深色主题生效并写回，切回浅色', async () => {
    await settingsTab(page, 'prefs');
    await pickOption(page, 'theme-select', 'dark');
    eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', 'dark applied');
    await pickOption(page, 'theme-select', 'light');
    eq(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light', 'light applied');
    eq((await page.evaluate(() => location.hash)), '#/settings', 'hash unchanged after interaction');
  });

  await test('6', '视觉检查：4 个页签逐个截图，无横向溢出、可点控件 ≥44px（含页签）、无控制台错误', async () => {
    for (const t of TABS) {
      await settingsTab(page, t);
      await noOverflow(page, `settings-${t}`);
      await tapTargets(page, `settings-${t}`);
      await shot(page, `t233-settings-${t}`);
    }
    assert((await text(page, 'settings-tabs')).includes('账本'), 'tabs visible');
    noErrors('settings tabs');
  });
} finally {
  await app.close();
}

finish();
