// T-208 设置页：预算、分类管理、主题、货币符号、导出 JSON/CSV、导入、清空
import { readFile } from 'node:fs/promises';
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, expectCount, storeList, storeBudget, storeSettings, storeCategories, seedRecords, rec, shanghaiNow, pad2, waitHash, settingsTab, pickOption } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.year}-${pad2(now.month)}-${pad2(day)}`;
const SEED = [rec('k1', 'expense', 1250, 'food', d(15), '午饭'), rec('k2', 'expense', 300, 'transport', d(5)), rec('k3', 'expense', 19900, 'shopping', d(7))];

suite('T-208', '设置页 js/views/settings.js');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');

  await test('1', '预算：保存本月预算后显示已花 214.50 / 剩余 785.50；非法输入提示且不保存', async () => {
    await fill(page, 'budget-input', '1000');
    await tap(page, 'budget-save');
    eq(await storeBudget(page, now.monthKey), 100000);
    assert((await text(page, 'budget-spent')).includes('214.50'), 'spent = 1250+300+19900 = 214.50');
    assert((await text(page, 'budget-remaining')).includes('785.50'));
    assert(await page.locator('[data-testid="budget-bar"]').isVisible(), 'budget-bar');
    await fill(page, 'budget-input', 'abc');
    await tap(page, 'budget-save');
    assert((await text(page, 'toast')).includes('预算'), 'invalid budget toast');
    eq(await storeBudget(page, now.monthKey), 100000);
  });

  await test('2', '分类管理：新增自定义分类（名称/点选图标/类型）后出现在设置列表与记一笔页', async () => {
    // 2.0 起图标只能从图标选择器点选（不再手填图标名），提交按钮是 cat-add-save
    await tap(page, 'cat-add');
    await page.locator('[data-testid="icon-picker"]').first().waitFor();
    await fill(page, 'cat-name', '咖啡');
    await page.locator('[data-testid="icon-picker"] [data-testid="icon-option"][data-name="food"]').first().tap();
    await pickOption(page, 'cat-kind', 'expense');
    await tap(page, 'cat-add-save');
    await expectCount(page, '[data-testid="cat-item"][data-id^="c-"]', 1);
    assert((await page.locator('[data-testid="cat-item"][data-id^="c-"]').innerText()).includes('咖啡'));
    const c = (await storeCategories(page)).find((x) => x.name === '咖啡');
    assert(c && c.kind === 'expense' && /^c-\d+$/.test(c.id), 'custom category in store');
    await tap(page, 'tab-add');
    await expectCount(page, '[data-testid="category"][data-name="咖啡"]', 1);
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
  });

  await test('3', '隐藏分类：隐藏“宠物”后记一笔页不再显示，已有记录不受影响', async () => {
    const fold = page.locator('[data-testid="cat-fold"]');
    if ((await fold.count()) && (await fold.getAttribute('aria-expanded')) === 'false') await tap(page, 'cat-fold');
    await page.locator('[data-testid="cat-item"][data-id="pet"] [data-testid="cat-toggle"]').first().tap();
    eq((await storeCategories(page)).find((x) => x.id === 'pet').hidden, true);
    await tap(page, 'tab-add');
    await expectCount(page, '[data-testid="category"][data-id="pet"]', 0);
    eq((await storeList(page)).length, 3);
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
  });

  await test('4', '主题：dark/light 写入 <html data-theme>，auto 移除属性；刷新后保持', async () => {
    const attr = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    await settingsTab(page, 'prefs');
    await pickOption(page, 'theme-select', 'dark');
    eq(await attr(), 'dark');
    eq((await storeSettings(page)).theme, 'dark');
    await page.reload({ waitUntil: 'load' });
    eq(await attr(), 'dark');
    await settingsTab(page, 'prefs');
    await pickOption(page, 'theme-select', 'light');
    eq(await attr(), 'light');
    await pickOption(page, 'theme-select', 'auto');
    eq(await attr(), null);
  });

  await test('5', '货币符号：切换为 $ 后明细页金额使用 $', async () => {
    await settingsTab(page, 'prefs');
    await pickOption(page, 'currency-select', '$');
    eq((await storeSettings(page)).currency, '$');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    assert((await text(page, 'month-summary')).includes('$'), 'list uses $');
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'prefs');
    await pickOption(page, 'currency-select', '¥');
  });

  await test('6', '导出 JSON / CSV：下载文件内容正确', async () => {
    await settingsTab(page, 'data');
    const [dl] = await Promise.all([page.waitForEvent('download'), tap(page, 'export-json')]);
    const json = JSON.parse(await readFile(await dl.path(), 'utf8'));
    eq(json.app, 'qingji');
    eq(json.records.length, 3);
    const [dl2] = await Promise.all([page.waitForEvent('download'), tap(page, 'export-csv')]);
    const csv = await readFile(await dl2.path(), 'utf8');
    eq(csv.trim().split(/\r?\n/)[0], 'id,kind,amount,date,category,account,note,createdAt,tags');
    assert(csv.includes('12.50'));
  });

  await test('7', '导入：merge 模式追加记录，replace 模式预览后需确认再整体覆盖', async () => {
    await settingsTab(page, 'data');
    const envelope = (records) => {
      const data = { app: 'qingji', version: 1, exportedAt: new Date().toISOString(), records, categories: [], budgets: {}, settings: { currency: '¥', theme: 'auto' } };
      return { name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) };
    };
    await page.locator('[data-testid="import-file"]').setInputFiles(envelope([rec('imp1', 'expense', 500, 'food', d(3), '导入测试')]));
    assert(await page.locator('[data-testid="import-mode-merge"]').isChecked(), 'merge is the default mode');
    await page.waitForFunction(() => !document.querySelector('[data-testid="import-run"]').disabled, null, { timeout: 5000 });
    await tap(page, 'import-run');
    await page.waitForFunction(async () => (await import('/js/store.js')) && true, null).catch(() => {});
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('qingji.v1') || '{}').records?.some((r) => r.note === '导入测试'), null, { timeout: 5000 });
    eq((await storeList(page)).length, 4);
    await page.locator('[data-testid="import-file"]').setInputFiles(envelope([rec('imp2', 'expense', 700, 'food', d(4), '覆盖')]));
    await tap(page, 'import-mode-replace');
    await page.waitForFunction(() => !document.querySelector('[data-testid="import-run"]').disabled, null, { timeout: 5000 });
    await tap(page, 'import-run');
    await page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'confirm-ok');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('qingji.v1') || '{}').records?.length === 1, null, { timeout: 5000 });
    deepEqIds: eq((await storeList(page)).map((r) => r.id).join(','), 'imp2');
  });

  await test('8', '清空数据：需确认，确认后记录与预算清空', async () => {
    await settingsTab(page, 'ledger');
    await fill(page, 'budget-input', '500');
    await tap(page, 'budget-save');
    await settingsTab(page, 'data');
    await tap(page, 'clear-all');
    await page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'confirm-ok');
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('qingji.v1') || '{}').records || []).length === 0, null, { timeout: 5000 });
    eq((await storeList(page)).length, 0);
    eq(await storeBudget(page, now.monthKey), 0);
  });

  await test('9', '安卓适配：设置页无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await noOverflow(page, 'settings ');
    await tapTargets(page, 'settings ');
    app.noErrors('settings ');
    await shot(page, 't207-settings');
  });
} finally {
  await app.close();
}

finish();
