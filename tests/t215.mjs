// T-215 统计页 2.0：月/年模式、环图中心合计与笔数、图例占比条、每日柱（星期/今天/点按提示）、趋势折线双系列、本月报告、年度图表
import { suite, test, finish, assert, eq, read } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, shiftMonth, waitHash, statTab } from './e2e.mjs';

const now = shanghaiNow();
const prev = shiftMonth(now.year, now.month, -1);
const d = (ym, day) => `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const SEED = [
  rec('a1', 'expense', 1250, 'food', d(now, 15), '午饭', '微信'),
  rec('a2', 'expense', 300, 'transport', d(now, 2), '地铁', '现金'),
  rec('a3', 'expense', 2690, 'food', d(now, 3), '晚饭', '支付宝'),
  rec('a4', 'income', 800000, 'salary', d(now, 4), '工资', '银行卡'),
  rec('a5', 'expense', 8900, 'fun', d(now, 5), '电影', '现金'),
  rec('b1', 'expense', 19900, 'shopping', d(prev, 12), '上个月'),
];

suite('T-215', '统计页 2.0');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');
  const today = now.date;

  await test('1', '月模式默认：环图中心显示合计与笔数；图例每行带占比条（宽度 ≈ 百分比）', async () => {
    eq(await page.locator('[data-testid="stat-mode-month"]').first().getAttribute('aria-pressed'), 'true', 'month mode by default');
    const donut = await text(page, 'donut');
    assert(donut.includes('131.40') && donut.includes('4'), `donut center: ${donut}`);
    const rows = page.locator('[data-testid="legend"] [data-testid="legend-row"]');
    eq(await rows.count(), 3, '3 expense categories');
    eq(await rows.first().getAttribute('data-id'), 'fun', 'largest first');
    const legendText = await rows.first().innerText();
    assert(legendText.includes('67.7%') && legendText.includes('89.00'), `legend row: ${legendText}`);
    const w = await rows.first().locator('[data-testid="legend-bar"]').evaluate((el) => parseFloat(el.style.width) || el.getBoundingClientRect().width);
    assert(Math.abs(w - 67.7) < 3, `legend bar width ${w} ≈ 67.7%`);
  });

  await test('2', '每日支出柱：整月天数、今天高亮、未来日期低柱、点按柱子显示“日 · 金额”', async () => {
    await statTab(page, 'trend');
    const bars = page.locator('[data-testid="daily-bars"] [data-testid="bar"]');
    const days = new Date(now.year, now.month, 0).getDate();
    eq(await bars.count(), days, 'one bar per day of the month');
    eq(await page.locator(`[data-testid="daily-bars"] [data-testid="bar"][data-today="true"]`).count(), 1, 'today bar marked');
    const future = await page.locator('[data-testid="daily-bars"] [data-testid="bar"][data-future="true"]').count();
    eq(future, days - now.day, 'future bars marked');
    const labels = await page.locator('[data-testid="daily-bars"]').innerText();
    assert(['一', '二', '三', '四', '五', '六', '日'].some((w) => labels.includes(w)), 'weekday labels present');
    await page.locator(`[data-testid="daily-bars"] [data-testid="bar"][data-day="5"]`).first().tap();
    const v = await text(page, 'bar-value');
    assert(v.includes('5日') && v.includes('89.00'), `bar value: ${v}`);
  });

  await test('3', '趋势图：SVG 折线（含曲线/折线 path），支出与收入两个系列节点，月份标签', async () => {
    const svg = await page.locator('[data-testid="trend"]').innerHTML();
    assert(/<path[^>]+d="M[^"]*[LC]/.test(svg), 'path with line/curve segments');
    eq(await page.locator('[data-testid="trend"] [data-series="expense"]').count() >= 1, true, 'expense series');
    eq(await page.locator('[data-testid="trend"] [data-series="income"]').count() >= 1, true, 'income series');
    const t = await page.locator('[data-testid="trend"]').innerText();
    assert(t.includes('月'), 'month labels');
    const css = await read('css/app.css');
    assert(/stroke-dash(array|offset)/.test(css + (await page.locator('[data-testid="donut"]').innerHTML())), 'donut/trend animated via dash');
    assert(/scaleY|@keyframes\s+[\w-]*(bar|grow)/.test(css), 'bars grow animation');
    const barAnim = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="daily-bars"] [data-testid="bar"]');
      const s = getComputedStyle(b);
      return s.animationName !== 'none' || s.transitionDuration !== '0s' || getComputedStyle(b.firstElementChild || b).transitionDuration !== '0s';
    });
    eq(barAnim, true, 'daily bars animate');
  });

  const daysInMonth = new Date(now.year, now.month, 0).getDate();
  const money = (cents) => `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
  const expAvg = Math.round(13140 / now.day);
  const expProjected = expAvg * daysInMonth;
  await test('4', `本月报告：日均 ${money(expAvg)}、最大单笔 89.00、较上月 ↓34%、结余率 98%、预计月末 ${money(expProjected)}（按今天 ${now.day} 日动态计算）`, async () => {
    await statTab(page, 'report');
    const report = page.locator('[data-testid="report"]');
    assert(await report.isVisible(), 'report visible in month mode');
    const avg = await text(page, 'report-avg');
    assert(avg.includes(money(expAvg)), `avg: ${avg}`);
    assert((await text(page, 'report-max')).includes('89.00'), 'max');
    const mom = await text(page, 'report-mom');
    assert(mom.includes('34%') && (mom.includes('↓') || mom.includes('下降')), `mom: ${mom}`);
    assert((await text(page, 'report-rate')).includes('98%'), 'savings rate');
    assert((await text(page, 'report-projected')).includes(money(expProjected)), 'projected');
  });

  await test('5', '切换收入：环图中心与图例按收入重算', async () => {
    await statTab(page, 'category');
    await tap(page, 'stat-kind-income');
    await page.waitForTimeout(200);
    assert((await text(page, 'donut')).includes('8000.00'), 'income total in donut');
    eq(await page.locator('[data-testid="legend"] [data-testid="legend-row"]').count(), 1);
    assert((await text(page, 'stat-balance')).includes('7868.60') || (await text(page, 'stat-balance')).includes('7,868.60'), 'balance unchanged');
    await tap(page, 'stat-kind-expense');
  });

  await test('6', '年模式：12 个月的分组柱状图 + 年度合计（支出 330.40 / 收入 8000.00 / 结余）+ 月均支出；报告卡在年模式隐藏', async () => {
    await tap(page, 'stat-mode-year');
    await page.waitForTimeout(200);
    eq(await page.locator('[data-testid="stat-mode-year"]').first().getAttribute('aria-pressed'), 'true');
    await statTab(page, 'trend');
    assert(await page.locator('[data-testid="year-chart"]').isVisible(), 'year chart visible');
    eq(await page.locator('[data-testid="year-chart"] [data-testid="year-bar"]').count(), 12, '12 months');
    const total = await text(page, 'year-total');
    const yearExpense = prev.year === now.year ? '330.40' : '131.40';
    assert(total.includes(yearExpense) && total.includes('8000.00'), `year totals: ${total}`);
    const y = await page.locator('[data-testid="year-chart"]').innerText();
    assert(y.includes('27.53') || y.includes('10.95'), `monthly average = yearly expense / 12: ${y}`);
    eq(await page.locator('[data-testid="report"]').isVisible(), false, 'report hidden in year mode');
    await tap(page, 'stat-mode-month');
    await page.waitForTimeout(200);
    await statTab(page, 'report');
    assert(await page.locator('[data-testid="report"]').isVisible(), 'report back in month mode');
  });

  await test('7', '视觉检查：无横向溢出、可点控件 ≥44、深色模式截图', async () => {
    await noOverflow(page, 'stats');
    await tapTargets(page, 'stats');
    await shot(page, 't215-stats');
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    await noOverflow(page, 'stats-dark');
    await shot(page, 't215-stats-dark');
  });
} finally {
  await app.close();
}

finish();
