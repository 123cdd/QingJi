// T-227 资产走势 + 分类预算：统计页新增「净资产」卡片（近 12 个月月末净资产折线）与「分类预算」卡片（每个设了预算的分类一条进度），分类预算可设置/清除
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, pad2, shiftMonth, pickOption, statTab } from './e2e.mjs';

const now = shanghaiNow();
const ym = (delta) => { const m = shiftMonth(now.year, now.month, delta); return `${m.year}-${pad2(m.month)}`; };
const SEED = [
  rec('a1', 'expense', 300000, 'transport', `${ym(-2)}-05`, '买车', '现金'),
  rec('a2', 'income', 500000, 'salary', `${ym(-1)}-10`, '工资', '微信'),
  rec('a3', 'expense', 1250, 'food', now.date, '午饭', '微信'),
  rec('a4', 'expense', 4800, 'food', now.date, '晚饭', '微信'),
  rec('a5', 'expense', 700, 'transport', now.date, '公交', '现金'),
];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-227', '资产走势 + 分类预算');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', 'netWorthSeries(records, accounts, today, 12) 返回 12 个月；两个月前月末 -3000.00；上月末 2000.00；本月 2000.00 - 67.50', async () => {
    const series = await page.evaluate(async ({ today }) => { const { createStore } = await import('/js/store.js'); const { netWorthSeries } = await import('/js/stats.js'); const s = createStore(window.localStorage); return netWorthSeries(s.listRecords(), s.getAccounts(), today, 12); }, { today: now.date });
    eq(series.length, 12, '12 points');
    eq(series[8].ym, ym(-3), 'index 8 month');
    eq(series[9].cents, -300000, 'two months ago end');
    eq(series[10].cents, 200000, 'last month end');
    eq(series[11].cents, 200000 - 6750, 'this month');
    eq(series[7].cents, 0, 'before any record');
  });

  await test('2', '统计页月视图有「净资产」卡片：SVG 折线含 12 个数据点、最新值显示 1932.50', async () => {
    await tap(page, 'tab-stats');
    await statTab(page, 'asset');
    await page.locator('[data-testid="net-worth"]').waitFor();
    const svg = page.locator('[data-testid="net-worth-chart"]');
    eq(await svg.locator('circle').count(), 12, 'points');
    assert((await text(page, 'net-worth-latest')).includes('1932.50'), `latest ${await text(page, 'net-worth-latest')}`);
    await tapTargets(page, 'net worth');
    await noOverflow(page, 'net worth');
    await shot(page, 't227-net-worth');
  });

  await test('3', '分类预算：没有设置时卡片显示空态；设置 餐饮 100.00、交通 50.00 后两行进度（餐饮已用 60.50 / 100.00，交通 7.00 / 50.00），data-spent/data-limit 正确', async () => {
    await statTab(page, 'category');
    const card = page.locator('[data-testid="cat-budgets"]');
    await card.waitFor();
    eq(await card.locator('[data-testid="cat-budget-row"]').count(), 0, 'empty');
    await tap(page, 'cat-budget-open');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor();
    await pickOption(page, 'cat-budget-category', 'food');
    await fill(page, 'cat-budget-amount', '100');
    await tap(page, 'cat-budget-save');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor({ state: 'detached' });
    await tap(page, 'cat-budget-open');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor();
    await pickOption(page, 'cat-budget-category', 'transport');
    await fill(page, 'cat-budget-amount', '50');
    await tap(page, 'cat-budget-save');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor({ state: 'detached' });
    const food = card.locator('[data-testid="cat-budget-row"][data-category="food"]');
    const transport = card.locator('[data-testid="cat-budget-row"][data-category="transport"]');
    eq(await food.getAttribute('data-spent'), '6050', 'food spent');
    eq(await food.getAttribute('data-limit'), '10000', 'food limit');
    eq(await transport.getAttribute('data-spent'), '700', 'transport spent');
    eq(await transport.getAttribute('data-limit'), '5000', 'transport limit');
    eq(await food.locator('[data-testid="cat-budget-bar"]').getAttribute('aria-valuenow'), '61', 'bar 61%');
    const budgets = await storeEval(page, (s) => s.getCategoryBudgets());
    eq(budgets.food, 10000, 'stored food');
    eq(budgets.transport, 5000, 'stored transport');
    await shot(page, 't227-cat-budgets');
  });

  await test('4', '分类预算随月份生效：上月餐饮无支出 → 上月行 spent 0；清除餐饮预算（金额留空保存）后只剩交通一行', async () => {
    await tap(page, 'month-prev');
    await page.locator('[data-testid="cat-budget-row"][data-category="food"]').waitFor();
    eq(await page.locator('[data-testid="cat-budget-row"][data-category="food"]').getAttribute('data-spent'), '0', 'last month spent 0');
    await tap(page, 'month-next');
    await page.locator('[data-testid="cat-budget-row"][data-category="food"]').waitFor();
    await tap(page, 'cat-budget-open');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor();
    await pickOption(page, 'cat-budget-category', 'food');
    await fill(page, 'cat-budget-amount', '');
    await tap(page, 'cat-budget-save');
    await page.locator('[data-testid="cat-budget-dialog"]').waitFor({ state: 'detached' });
    eq(await page.locator('[data-testid="cat-budget-row"]').count(), 1, 'one row left');
    eq((await storeEval(page, (s) => s.getCategoryBudgets())).food, undefined, 'food cleared');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
