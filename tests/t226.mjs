// T-226 日历视图：明细页可在「明细 / 日历」间切换；日历按月显示每天的支出金额（收入不影响），点某天查看当天明细
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, pad2 } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.year}-${pad2(now.month)}-${pad2(day)}`;
const SEED = [
  rec('a1', 'expense', 300, 'transport', d(1), '地铁', '现金'),
  rec('a2', 'expense', 1250, 'food', d(1), '午饭', '微信'),
  rec('a3', 'income', 500000, 'salary', d(1), '工资', '微信'),
  rec('a4', 'expense', 4800, 'shopping', d(2), 'T恤', '支付宝'),
  rec('a5', 'expense', 2000, 'food', `${now.year}-${pad2(now.month)}-28`, '晚饭', '微信'),
];

suite('T-226', '日历视图');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-list');
  await page.locator('[data-testid="record-row"]').first().waitFor();

  await test('1', '有「明细 / 日历」切换按钮（aria-pressed 互斥）；切到日历后出现 calendar，当前月每个日期一格（含 data-date），今天高亮', async () => {
    eq(await page.locator('[data-testid="view-mode-list"]').getAttribute('aria-pressed'), 'true', 'list default');
    await tap(page, 'view-mode-calendar');
    eq(await page.locator('[data-testid="view-mode-calendar"]').getAttribute('aria-pressed'), 'true', 'calendar pressed');
    eq(await page.locator('[data-testid="view-mode-list"]').getAttribute('aria-pressed'), 'false', 'list not pressed');
    const cal = page.locator('[data-testid="calendar"]');
    await cal.waitFor();
    const days = await page.locator('[data-testid="calendar-day"][data-date^="' + now.year + '-' + pad2(now.month) + '"]').count();
    eq(days, new Date(now.year, now.month, 0).getDate(), 'days in month');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + now.date + '"]').count(), 1, 'today cell');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + now.date + '"]').getAttribute('aria-current'), 'date', 'today marked');
    await tapTargets(page, 'calendar');
    await noOverflow(page, 'calendar');
    await shot(page, 't226-calendar');
  });

  await test('2', '每天格子的 data-total 是当日支出（分）：1 日 15.50、2 日 48.00、28 日 20.00；收入不计入；没有支出的日子 data-total="0" 且不显示金额', async () => {
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + d(1) + '"]').getAttribute('data-total'), '1550', 'day 1');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + d(2) + '"]').getAttribute('data-total'), '4800', 'day 2');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + d(28) + '"]').getAttribute('data-total'), '2000', 'day 28');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + d(3) + '"]').getAttribute('data-total'), '0', 'day 3');
    assert(!(await page.locator('[data-testid="calendar-day"][data-date="' + d(3) + '"]').innerText()).match(/\d\.\d/), 'no amount on empty day');
    assert((await text(page, 'calendar-total')).includes('83.50'), `month total ${await text(page, 'calendar-total')}`);
  });

  await test('3', '点 1 日 → 下方日明细面板显示该日 3 条记录（含收入）；点空白日 → 面板显示空态', async () => {
    await page.locator('[data-testid="calendar-day"][data-date="' + d(1) + '"]').tap();
    const panel = page.locator('[data-testid="day-panel"]');
    await panel.waitFor();
    eq(await panel.locator('[data-testid="record-row"]').count(), 3, '3 rows');
    assert((await text(page, 'day-panel-title')).includes('01'), 'title has day');
    await page.locator('[data-testid="calendar-day"][data-date="' + d(3) + '"]').tap();
    await panel.locator('[data-testid="empty"]').waitFor();
    eq(await panel.locator('[data-testid="record-row"]').count(), 0, 'empty day');
  });

  await test('4', '日历跟随月份切换：上一个月后日历显示上月日期；「回到本月」回来；切回明细视图正常显示列表', async () => {
    await tap(page, 'month-prev');
    const prev = new Date(now.year, now.month - 2, 1);
    const pm = `${prev.getFullYear()}-${pad2(prev.getMonth() + 1)}`;
    eq(await page.locator(`[data-testid="calendar-day"][data-date^="${pm}-"]`).count(), new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate(), 'prev month days');
    await tap(page, 'month-today');
    eq(await page.locator('[data-testid="calendar-day"][data-date="' + now.date + '"]').count(), 1, 'back');
    await tap(page, 'view-mode-list');
    eq(await page.locator('[data-testid="calendar"]').count(), 0, 'calendar gone');
    await page.locator('[data-testid="record-row"]').first().waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 5, 'list rows');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
