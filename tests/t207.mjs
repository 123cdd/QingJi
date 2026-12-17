// T-207 统计页：js/views/stats.js + js/charts.js（SVG 环图 / 每日柱状 / 6 个月趋势）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, expectCount, seedRecords, rec, shanghaiNow, shiftMonth, pad2, waitHash, statTab } from './e2e.mjs';

const now = shanghaiNow();
const prev = shiftMonth(now.year, now.month, -1);
const prev2 = shiftMonth(now.year, now.month, -2);
const d = (ym, day) => `${ym.year}-${pad2(ym.month)}-${pad2(day)}`;
const SEED = [
  rec('s1', 'expense', 1250, 'food', d(now, 15), '午饭'),
  rec('s2', 'expense', 2500, 'food', d(now, 3), '早餐'),
  rec('s3', 'expense', 300, 'transport', d(now, 5)),
  rec('s4', 'expense', 19900, 'shopping', d(now, 7)),
  rec('s5', 'income', 800000, 'salary', d(now, 10)),
  rec('p1', 'expense', 1000, 'food', d(prev, 4)),
  rec('p2', 'income', 500000, 'bonus', d(prev, 6)),
  rec('q1', 'expense', 500, 'food', d(prev2, 20)),
];

suite('T-207', '统计页 js/views/stats.js + js/charts.js');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');

  await test('1', '当月汇总卡片：支出 239.50 / 收入 8000.00 / 结余 7760.50', async () => {
    assert((await text(page, 'stat-expense')).includes('239.50'));
    assert((await text(page, 'stat-income')).includes('8000.00'));
    assert((await text(page, 'stat-balance')).includes('7760.50'));
  });

  await test('2', '支出分类占比：SVG 环图每个分段 data-cat=分类 id，图例显示金额与百分比', async () => {
    await expectCount(page, '[data-testid="donut"] [data-cat]', 3);
    const cats = await page.locator('[data-testid="donut"] [data-cat]').evaluateAll((els) => els.map((e) => e.dataset.cat).sort());
    eq(cats.join(','), 'food,shopping,transport');
    const legend = await page.locator('[data-testid="legend"] [data-cat="food"]').innerText();
    assert(legend.includes('37.50') && legend.includes('15.7%'), `legend food: ${legend}`);
  });

  await test('3', '切换收入/支出：收入环图只含 salary，切回支出恢复 3 段', async () => {
    await tap(page, 'stat-kind-income');
    await expectCount(page, '[data-testid="donut"] [data-cat="salary"]', 1);
    await expectCount(page, '[data-testid="donut"] [data-cat]', 1);
    assert((await page.locator('[data-testid="legend"] [data-cat="salary"]').innerText()).includes('8000.00'));
    await tap(page, 'stat-kind-expense');
    await expectCount(page, '[data-testid="donut"] [data-cat]', 3);
  });

  await test('4', '每日支出柱状图：当月每天一根柱（data-day/data-total），有消费的柱子高度 > 0', async () => {
    await statTab(page, 'trend');
    const days = new Date(now.year, now.month, 0).getDate();
    await expectCount(page, '[data-testid="daily-bars"] rect[data-day]', days);
    const bar15 = page.locator('[data-testid="daily-bars"] rect[data-day="15"]');
    eq(await bar15.getAttribute('data-total'), '1250', 'day 15 only has s1 (12.50)');
    // 趋势页签首次显示时柱子会按 --i 延迟播放生长动画，等动画开始后再量高度
    const grew = await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="daily-bars"] rect[data-day="15"]');
      return el && el.getBoundingClientRect().height > 0;
    }, null, { timeout: 3000 }).then(() => true, () => false);
    assert(grew, 'bar for day 15 must have height');
    eq(await page.locator('[data-testid="daily-bars"] rect[data-day="2"]').getAttribute('data-total'), '0');
  });

  await test('5', '近 6 个月趋势：g[data-month] 6 组，当月支出/收入柱 data-total 正确', async () => {
    await expectCount(page, '[data-testid="trend"] g[data-month]', 6);
    const g = page.locator(`[data-testid="trend"] g[data-month="${now.monthKey}"]`);
    eq(await g.locator('rect.expense').getAttribute('data-total'), '23950');
    eq(await g.locator('rect.income').getAttribute('data-total'), '800000');
  });

  await test('6', '月份切换：上一月汇总更新为 10.00 / 5000.00', async () => {
    await tap(page, 'month-prev');
    await page.waitForFunction(() => document.querySelector('[data-testid="stat-expense"]')?.textContent.includes('10.00'), null, { timeout: 5000 });
    assert((await text(page, 'stat-income')).includes('5000.00'));
  });

  await test('7', '安卓适配：图表不横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await tap(page, 'month-next');
    await noOverflow(page, 'stats ');
    await tapTargets(page, 'stats ');
    app.noErrors('stats ');
    await shot(page, 't206-stats');
  });
} finally {
  await app.close();
}

finish();
