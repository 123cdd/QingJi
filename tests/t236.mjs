// T-236 统计页分页（缩短篇幅）：头卡之下增加页签「分类 / 趋势 / 资产 / 报告」，仅当前页内容可见，
// 月/年切换时趋势页显示 月图表 或 年度图表，年模式下「报告」页签隐藏并回落到「分类」。
import { suite, test, finish, assert, eq, deepEq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, statTab } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.year}-${String(now.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const SEED = [
  rec('r1', 'expense', 1250, 'food', d(2), '午饭', '微信'),
  rec('r2', 'expense', 300, 'transport', d(3), '地铁', '现金'),
  rec('r3', 'expense', 8900, 'fun', d(4), '电影', '现金'),
  rec('r4', 'income', 800000, 'salary', d(5), '工资', '银行卡'),
];

const TAB_NAMES = ['category', 'trend', 'asset', 'report'];
const TAB_LABELS = ['分类', '趋势', '资产', '报告'];
const visibleCards = (page) => page.evaluate(() => {
  const view = document.querySelector('[data-testid="stats-view"]');
  if (!view) return -1;
  return [...view.querySelectorAll('section.card')].filter((el) => {
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  }).length;
});
const visibleIds = (page) => page.evaluate(() => [...document.querySelectorAll('[data-testid]')]
  .filter((el) => ['stat-breakdown', 'cat-budgets', 'daily-card', 'trend-card', 'net-worth', 'report', 'year-chart'].includes(el.dataset.testid))
  .filter((el) => {
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
  })
  .map((el) => el.dataset.testid).sort());

suite('T-236', '统计页分页');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');
  await page.locator('[data-testid="stats-tabs"]').waitFor({ state: 'visible' });

  await test('1', '页签：头卡之下有 stats-tabs（role=tablist），4 个页签 分类/趋势/资产/报告，缺省选中「分类」', async () => {
    const bar = page.locator('[data-testid="stats-tabs"]');
    eq(await bar.getAttribute('role'), 'tablist', 'tablist role');
    eq(await bar.getAttribute('aria-label'), '统计分区', 'tablist label');
    const tabs = bar.locator('[data-testid="stats-tab"]');
    eq(await tabs.count(), 4, '4 tabs');
    eq(await tabs.evaluateAll((els) => els.map((e) => e.dataset.tab).join(',')), TAB_NAMES.join(','), 'tab order');
    eq(await tabs.evaluateAll((els) => els.map((e) => (e.innerText || '').trim()).join(',')), TAB_LABELS.join(','), 'tab labels');
    eq(await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('role')).join(',')), 'tab,tab,tab,tab', 'tab roles');
    eq(await page.locator('[data-testid="stats-tab"][aria-selected="true"]').count(), 1, 'one selected');
    eq(await page.locator('[data-testid="stats-tab"][data-tab="category"]').getAttribute('aria-selected'), 'true', 'category default');
    const geo = await page.evaluate(() => {
      const hero = document.querySelector('[data-testid="stats-hero"]').getBoundingClientRect();
      const tabs = document.querySelector('[data-testid="stats-tabs"]').getBoundingClientRect();
      return { heroBottom: hero.bottom, tabsTop: tabs.top };
    });
    assert(geo.tabsTop >= geo.heroBottom - 2, `tabs below hero: ${JSON.stringify(geo)}`);
  });

  await test('2', '缺省「分类」页只显示 分类占比 + 分类预算；其余卡片隐藏；整页高度明显缩短（< 1500px）', async () => {
    eq(await page.locator('[data-testid="stats-panel"][data-panel="category"]').isVisible(), true, 'category panel visible');
    deepEq(await visibleIds(page), ['cat-budgets', 'stat-breakdown'], 'category cards');
    eq(await visibleCards(page), 2, '2 visible cards');
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    assert(h < 1500, `stats page shortened: scrollHeight=${h}`);
  });

  await test('3', '「趋势」页只显示 每日支出 + 近6月趋势；月份保持不变', async () => {
    const label = await text(page, 'month-label');
    await statTab(page, 'trend');
    deepEq(await visibleIds(page), ['daily-card', 'trend-card'], 'trend cards');
    eq(await visibleCards(page), 2, '2 visible cards');
    assert((await text(page, 'month-label')) === label, 'month label unchanged across tab switch');
    const bars = page.locator('[data-testid="daily-bars"] [data-testid="bar"]');
    const days = new Date(now.year, now.month, 0).getDate();
    eq(await bars.count(), days, 'daily bars available on trend tab');
  });

  await test('4', '「资产」页只显示 净资产 一张卡', async () => {
    await statTab(page, 'asset');
    deepEq(await visibleIds(page), ['net-worth'], 'asset cards');
    eq(await visibleCards(page), 1, '1 visible card');
    eq(await page.locator('[data-testid="net-worth-chart"] circle').count(), 12, 'net worth points');
  });

  await test('5', '「报告」页只显示 本月报告 一张卡，数值仍正确（最大单笔 89.00）', async () => {
    await statTab(page, 'report');
    deepEq(await visibleIds(page), ['report'], 'report cards');
    eq(await visibleCards(page), 1, '1 visible card');
    assert((await text(page, 'report-max')).includes('89.00'), 'report max');
    assert((await text(page, 'report-rate')).includes('99%'), 'savings rate');
  });

  await test('6', '年模式：报告页签隐藏并回落到分类；趋势页显示年度图表；切回月模式后报告页签恢复', async () => {
    await tap(page, 'stat-mode-year');
    await page.waitForTimeout(200);
    eq(await page.locator('[data-testid="stats-tab"][data-tab="report"]').isVisible(), false, 'report tab hidden in year mode');
    eq(await page.locator('[data-testid="stats-tab"][data-tab="category"]').getAttribute('aria-selected'), 'true', 'fallback to category');
    deepEq(await visibleIds(page), ['cat-budgets', 'stat-breakdown'], 'category cards in year mode');
    await statTab(page, 'trend');
    deepEq(await visibleIds(page), ['year-chart'], 'year chart on trend tab');
    eq(await page.locator('[data-testid="year-chart"] [data-testid="year-bar"]').count(), 12, '12 months');
    await tap(page, 'stat-mode-month');
    await page.waitForTimeout(200);
    deepEq(await visibleIds(page), ['daily-card', 'trend-card'], 'month charts back on trend tab');
    eq(await page.locator('[data-testid="stats-tab"][data-tab="report"]').isVisible(), true, 'report tab back');
    await statTab(page, 'report');
    deepEq(await visibleIds(page), ['report'], 'report card back');
  });

  await test('7', '切页签后再切月份：仍停在当前页签；页签状态不被月份切换重置', async () => {
    await statTab(page, 'category');
    await tap(page, 'month-prev');
    assert((await text(page, 'month-label')).includes('年'), 'month changed');
    eq(await page.locator('[data-testid="stats-tab"][data-tab="category"]').getAttribute('aria-selected'), 'true', 'still category');
    await tap(page, 'month-next');
    deepEq(await visibleIds(page), ['cat-budgets', 'stat-breakdown'], 'category cards after month shift');
  });

  await test('8', '安卓适配：页签 ≥44px、无横向溢出、无控制台错误；截图', async () => {
    await noOverflow(page, 'stats tabs');
    await tapTargets(page, 'stats tabs');
    app.noErrors('stats tabs');
    await shot(page, 't236-stats-category');
    await statTab(page, 'trend');
    await shot(page, 't236-stats-trend');
  });
} finally {
  await app.close();
}

finish();
