// T-216 设置页 2.0：概览头卡、分组列表（图标行）、预算摘要、账户管理弹层（初始余额 → 余额）、分类图标选择器、关于（版本/存储占用）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, storeCategories, settingsTab, pickOption } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'), rec('a2', 'expense', 1250, 'food', now.date, '午饭', '微信')];

suite('T-216', '设置页 2.0');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await page.evaluate(async (m) => {
    const { createStore } = await import('/js/store.js');
    createStore(window.localStorage).setBudget(m, 20000);
  }, now.monthKey);
  await page.reload({ waitUntil: 'load' });
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');

  await test('1', '关于页概览头卡：含“轻记”、记账笔数（2 笔）与累计支出（15.50）', async () => {
    await settingsTab(page, 'about');
    const p = await text(page, 'profile');
    assert(p.includes('轻记'), 'product name');
    assert(p.includes('2') && /笔/.test(p), `record count: ${p}`);
    assert(p.includes('15.50'), `total expense: ${p}`);
  });

  await test('2', '分组分页：4 个页签（账本/偏好/数据/关于）逐页可见，偏好页含偏好与安全两组；每组每行有 SVG 图标；账本页预算行显示本月预算 200.00；关于页显示版本与存储占用', async () => {
    const names = [];
    let total = 0;
    const expectedGroups = {
      ledger: ['ledger'],
      prefs: ['prefs', 'security'],
      data: ['data'],
      about: ['about'],
    };
    for (const [t, expected] of Object.entries(expectedGroups)) {
      await settingsTab(page, t);
      const groups = page.locator('[data-testid="group"]');
      const visible = await groups.evaluateAll((els) =>
        els.filter((e) => e.getBoundingClientRect().height > 0).map((e) => e.dataset.name),
      );
      eq(visible.join(','), expected.join(','), `${t}: visible groups`);
      names.push(...visible);
      const rows = page.locator('[data-testid="group"] [data-testid="row"]');
      const n = await rows.count();
      total += n;
      eq(await page.locator('[data-testid="group"] [data-testid="row"] svg').count(), n, `${t}: every row has an icon`);
      if (t === 'ledger') assert((await text(page, 'budget-summary')).includes('200.00'), 'budget summary');
      if (t === 'about') {
        assert(/\d+\.\d/.test(await text(page, 'about-version')), 'version');
        assert(/(KB|B|字节)/.test(await text(page, 'about-storage')), 'storage size');
      }
    }
    for (const n of ['ledger', 'prefs', 'security', 'data', 'about']) assert(names.includes(n), `group ${n}: ${names}`);
    assert(total >= 9, `rows ${total}`);
  });

  await test('3', '账户管理：四个账户各显示余额（现金 -3.00）；点行设置初始余额 500 → 余额 497.00 并持久化；非法输入提示', async () => {
    await settingsTab(page, 'ledger');
    await tap(page, 'accounts-open');
    const sheet = page.locator('[data-testid="accounts-sheet"]');
    assert(await sheet.isVisible(), 'accounts sheet');
    eq(await sheet.locator('[data-testid="account-row"]').count(), 4, '4 accounts');
    const cash = sheet.locator('[data-testid="account-row"][data-id="现金"]');
    assert((await cash.locator('[data-testid="account-row-balance"]').innerText()).includes('-3.00'), 'cash balance');
    eq(await sheet.locator('[data-testid="account-row"] svg').count(), 4, 'account icons');
    await cash.tap();
    await fill(page, 'account-initial', 'abc');
    await tap(page, 'account-save');
    await page.waitForTimeout(200);
    const toast = await page.locator('[data-testid="toast"]').last().innerText();
    assert(/余额/.test(toast), `invalid input toast: ${toast}`);
    await fill(page, 'account-initial', '500');
    await tap(page, 'account-save');
    await page.waitForTimeout(300);
    assert((await sheet.locator('[data-testid="account-row"][data-id="现金"] [data-testid="account-row-balance"]').innerText()).includes('497.00'), 'cash balance after initial');
    const stored = await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      return createStore(window.localStorage).getAccounts().find((a) => a.id === '现金').initialCents;
    });
    eq(stored, 50000, 'persisted');
    await tap(page, 'accounts-close');
    await page.waitForTimeout(200);
    eq(await page.locator('[data-testid="accounts-sheet"]').count(), 0, 'sheet closed');
  });

  await test('4', '分类图标选择器：新增分类时从 ≥20 个 SVG 图标中点选（选中态 aria-pressed），图标名写入分类数据，保存后新分类在记一笔页显示为 SVG 图标；页面上没有“手填图标名”的输入框', async () => {
    await tap(page, 'cat-add');
    await page.locator('[data-testid="icon-picker"]').first().waitFor();
    const opts = page.locator('[data-testid="icon-picker"] [data-testid="icon-option"]');
    assert((await opts.count()) >= 20, 'icon options');
    eq(await page.locator('[data-testid="icon-picker"] svg').count(), await opts.count(), 'options are svg');
    eq(await page.locator('input[data-testid="cat-icon"]').count(), 0, 'no free-text icon-name input');
    const picked = page.locator('[data-testid="icon-picker"] [data-testid="icon-option"][data-name="receipt"]').first();
    await picked.tap();
    await page.waitForTimeout(150);
    eq(await picked.getAttribute('aria-pressed'), 'true', 'picked option is pressed');
    await fill(page, 'cat-name', '咖啡');
    await pickOption(page, 'cat-kind', 'expense');
    await page.locator('[data-testid="cat-add-save"]').first().tap();
    await page.waitForTimeout(300);
    const item = page.locator('[data-testid="cat-item"][data-id^="c-"]');
    assert((await item.count()) === 1 && (await item.innerText()).includes('咖啡'), 'custom category listed');
    eq((await storeCategories(page)).find((x) => x.name === '咖啡')?.icon, 'receipt', 'icon name stored');
    eq(await item.locator('svg').count(), 1, 'custom category shows svg icon');
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    const onAdd = page.locator('[data-testid="category"][data-id^="c-"]');
    await onAdd.first().waitFor();
    eq(await onAdd.count(), 1, 'custom category on add page');
    eq(await onAdd.locator('svg').count(), 1, 'svg on add page');
    assert(!(await onAdd.innerText()).match(/\p{Extended_Pictographic}/u), 'no emoji');
  });

  await test('5', '视觉检查：无横向溢出、可点控件 ≥44、深色模式截图', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await noOverflow(page, 'settings');
    await tapTargets(page, 'settings');
    await shot(page, 't216-settings');
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    await noOverflow(page, 'settings-dark');
    await tapTargets(page, 'settings-dark');
    await shot(page, 't216-settings-dark');
  });
} finally {
  await app.close();
}

finish();
