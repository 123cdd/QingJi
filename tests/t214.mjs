// T-214 明细页 2.0：hero 汇总卡 + 预算进度、行图标、星期标注、筛选弹层（类型/分类/账户/金额区间/排序）、空状态 CTA
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, expectCount, seedRecords, rec, shanghaiNow, shiftMonth, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const prev = shiftMonth(now.year, now.month, -1);
const next = shiftMonth(now.year, now.month, 1);
const d = (ym, day) => `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const SEED = [
  rec('a1', 'expense', 1250, 'food', d(now, 15), '午饭', '微信'),
  rec('a2', 'expense', 300, 'transport', d(now, 2), '地铁', '现金'),
  rec('a3', 'expense', 2690, 'food', d(now, 3), '晚饭', '支付宝'),
  rec('a4', 'income', 800000, 'salary', d(now, 4), '工资', '银行卡'),
  rec('a5', 'expense', 8900, 'fun', d(now, 5), '电影', '现金'),
  rec('b1', 'expense', 19900, 'shopping', d(prev, 12), '上个月'),
];

suite('T-214', '明细页 2.0');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await page.evaluate(async (m) => {
    const { createStore } = await import('/js/store.js');
    createStore(window.localStorage).setBudget(m, 20000);
  }, now.monthKey);
  await page.reload({ waitUntil: 'load' });
  await tap(page, 'tab-list');
  await waitHash(page, '#/list');
  await page.locator('[data-testid="record-row"]').first().waitFor();
  const rows = '[data-testid="record-row"]';

  await test('1', 'hero 汇总卡（渐变）含本月支出大数字与收入/结余；预算进度显示剩余金额与可用天数', async () => {
    assert((await page.locator('[data-testid="hero"]').count()) === 1, 'hero exists');
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="hero"]')).backgroundImage);
    assert(bg.includes('gradient'), 'hero gradient');
    const hero = await page.locator('[data-testid="hero"]').innerText();
    assert(hero.includes('131.40') && hero.includes('8000.00'), `hero totals: ${hero}`);
    const budget = await text(page, 'list-budget');
    assert(budget.includes('68.60') && /剩余|可用/.test(budget), `budget text: ${budget}`);
    const bar = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="list-budget"] [role="progressbar"], [data-testid="list-budget"] .bar, [data-testid="list-budget"] progress');
      return el ? el.getBoundingClientRect().width > 20 : false;
    });
    assert(bar, 'budget has a visible progress bar');
  });

  await test('2', '行与分组：每行有分类 SVG 图标圆；今天的组头带“今天”与星期；金额带正负号', async () => {
    eq(await page.locator(`${rows} svg`).count(), await page.locator(rows).count(), 'every row has an svg icon');
    const todayRec = now.date;
    await seedRecords(page, [rec('today-1', 'expense', 100, 'phone', todayRec, '今天的话费', '银行卡')]);
    await page.reload({ waitUntil: 'load' });
    await page.evaluate(() => { location.hash = '#/list'; });
    await waitHash(page, '#/list');
    const g = await page.locator('[data-testid="day-group"]').first().innerText();
    assert(g.includes('今天') && g.includes(`${now.day}日`), `today group header: ${g}`);
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    assert(weekdays.some((w) => g.includes(w)), `weekday in group header: ${g}`);
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).deleteRecord('today-1');
    });
    await page.reload({ waitUntil: 'load' });
    await page.evaluate(() => { location.hash = '#/list'; });
    await waitHash(page, '#/list');
    const first = await page.locator(rows).first().innerText();
    assert(first.includes('−12.50') || first.includes('-12.50'), `expense amount with sign: ${first}`);
    const income = await page.locator(`${rows}[data-kind="income"]`).first().innerText();
    assert(income.includes('+8000.00') || income.includes('+8,000.00'), `income amount with sign: ${income}`);
    const amounts = await page.locator(`${rows} [data-testid="record-amount"]`).allInnerTexts();
    for (const a of amounts) assert(/^[−+-]?\s?(\d{1,3}(,\d{3})*|\d+)\.\d{2}$/.test(a.trim()), `amount always two decimals: "${a}"`);
  });

  await test('3', '筛选弹层：类型 + 分类 → 2 笔；金额区间与排序生效；筛选摘要与角标；重置后恢复 4 行', async () => {
    await tap(page, 'filter-open');
    const sheet = page.locator('[data-testid="filter-sheet"]');
    assert(await sheet.isVisible(), 'filter sheet visible');
    const blur = await page.evaluate(() => {
      const s = document.querySelector('[data-testid="filter-sheet"]');
      const all = [s, ...document.querySelectorAll('[data-testid="filter-sheet"] *')];
      return [...document.querySelectorAll('body *')].some((el) => (getComputedStyle(el).backdropFilter || '').includes('blur')) || all.some((el) => (getComputedStyle(el).backdropFilter || '').includes('blur'));
    });
    eq(blur, true, 'sheet or overlay uses backdrop blur');
    const rowTransition = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="record-row"]')).transitionDuration);
    assert(rowTransition !== '0s', `rows have transition: ${rowTransition}`);
    for (const t of ['filter-kind', 'filter-category', 'filter-account', 'filter-min', 'filter-max', 'filter-sort', 'filter-reset', 'filter-apply']) assert((await page.locator(`[data-testid="${t}"]`).count()) >= 1, `${t} present`);
    await sheet.locator('[data-testid="filter-kind"][data-value="expense"]').first().tap();
    await sheet.locator('[data-testid="filter-category"][data-id="food"]').first().tap();
    await tap(page, 'filter-apply');
    await page.waitForTimeout(200);
    eq(await page.locator(rows).count(), 2, 'food expenses only');
    const summary = await text(page, 'filter-summary');
    assert(summary.includes('筛选') && summary.includes('2 笔'), `filter summary: ${summary}`);
    assert(Number(await page.locator('[data-testid="filter-open"]').getAttribute('data-count')) >= 2, 'filter badge count');

    await tap(page, 'filter-open');
    await fill(page, 'filter-min', '20');
    await page.locator('[data-testid="filter-sheet"] [data-testid="filter-sort"][data-value="amount-desc"]').first().tap();
    await tap(page, 'filter-apply');
    await page.waitForTimeout(200);
    eq(await page.locator(rows).count(), 1, 'min 20 keeps only 26.90');
    assert((await page.locator(rows).first().innerText()).includes('26.90'));

    await tap(page, 'filter-open');
    await tap(page, 'filter-reset');
    await tap(page, 'filter-apply');
    await page.waitForTimeout(200);
    eq(await page.locator(rows).count(), 5, 'reset restores all rows of the month (a1..a5)');
    eq(await page.locator('[data-testid="filter-summary"]').count(), 0, 'summary hidden after reset');
    eq(await page.locator('[data-testid="filter-open"]').getAttribute('data-count'), '0', 'badge cleared');
  });

  await test('4', '按账户筛选 + 按金额升序排序；搜索与筛选可叠加', async () => {
    await tap(page, 'filter-open');
    await page.locator('[data-testid="filter-sheet"] [data-testid="filter-account"][data-id="现金"]').first().tap();
    await page.locator('[data-testid="filter-sheet"] [data-testid="filter-sort"][data-value="amount-asc"]').first().tap();
    await tap(page, 'filter-apply');
    await page.waitForTimeout(200);
    eq(await page.locator(rows).count(), 2, 'cash rows');
    assert((await page.locator(rows).first().innerText()).includes('3.00'), 'cheapest first');
    await fill(page, 'search', '电影');
    await page.waitForTimeout(200);
    eq(await page.locator(rows).count(), 1, 'search + filter');
    await fill(page, 'search', '');
    await tap(page, 'filter-open');
    await tap(page, 'filter-reset');
    await tap(page, 'filter-apply');
  });

  await test('5', '空状态：无记录月份显示插画 + “去记一笔”按钮，点击跳到记一笔', async () => {
    await tap(page, 'month-next');
    await page.waitForFunction((t) => document.querySelector('[data-testid="month-label"]')?.textContent.includes(t), `${next.year}年${next.month}月`);
    eq(await page.locator(rows).count(), 0);
    assert(await page.locator('[data-testid="empty"]').isVisible(), 'empty state visible');
    assert((await page.locator('[data-testid="empty"] svg').count()) >= 1, 'empty state illustration');
    await tap(page, 'empty-cta');
    await waitHash(page, '#/add');
  });

  await test('6', '视觉检查：无横向溢出、可点控件 ≥44、深色模式截图', async () => {
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    await noOverflow(page, 'list');
    await tapTargets(page, 'list');
    await shot(page, 't214-list');
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    await noOverflow(page, 'list-dark');
    await tapTargets(page, 'list-dark');
    await shot(page, 't214-list-dark');
  });
} finally {
  await app.close();
}

finish();
