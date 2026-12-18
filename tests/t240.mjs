// T-240 数字口径自洽：首页账户=当前余额、今日卡只比较昨日、支出笔数只算支出（Impeccable 评审 F1/F2/F3）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, waitHash, settingsTab, shanghaiNow, shiftMonth, pad2 } from './e2e.mjs';

const now = shanghaiNow();
const last = shiftMonth(now.year, now.month, -1);
const today = now.date;

function shiftDate(iso, delta) {
  const [year, month, day] = iso.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + delta * 86400000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}
const yesterday = shiftDate(today, -1);
const prevDate = `${last.year}-${pad2(last.month)}-10`;

function seededStamp(date) {
  return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - 86400000).toISOString();
}

function transfer(id, amountCents, from, to, date, note = '转账') {
  const createdAt = seededStamp(date);
  return { id, kind: 'transfer', amountCents, categoryId: '', date, note, account: from, toAccount: to, tags: [], createdAt, updatedAt: createdAt };
}

const SEED_ACCOUNTS = [
  // 上月记录：用来证明首页账户不是“本月余额”
  { id: 'p1', kind: 'expense', amountCents: 20000, categoryId: 'food', date: prevDate, note: '上月聚餐', account: '微信', createdAt: seededStamp(prevDate), updatedAt: seededStamp(prevDate) },
  { id: 'p2', kind: 'income', amountCents: 100000, categoryId: 'salary', date: prevDate, note: '上月工资', account: '现金', createdAt: seededStamp(prevDate), updatedAt: seededStamp(prevDate) },
  // 本月记录
  { id: 'c1', kind: 'expense', amountCents: 1250, categoryId: 'food', date: today, note: '午饭', account: '现金', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'c2', kind: 'income', amountCents: 500000, categoryId: 'salary', date: today, note: '工资', account: '微信', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'c3', kind: 'expense', amountCents: 8900, categoryId: 'fun', date: today, note: '电影', account: '现金', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  transfer('t1', 20000, '现金', '微信', today, '本月转账'),
];

const INITIALS = { 现金: 10000, 微信: 50000 };

// 现金：100 + 1000 - 12.50 - 89 - 200 = 798.50；微信：500 - 200 + 5000 + 200 = 5500.00
const EXPECTED = { 现金: '798.50', 微信: '5500.00', 支付宝: '0.00', 银行卡: '0.00' };

// 今日=15.00、昨日=10.00（+50%）、上月=200.00
const SEED_TODAY = [
  { id: 'y1', kind: 'expense', amountCents: 1000, categoryId: 'transport', date: yesterday, note: '昨日地铁', account: '现金', createdAt: seededStamp(yesterday), updatedAt: seededStamp(yesterday) },
  { id: 't0', kind: 'expense', amountCents: 1500, categoryId: 'food', date: today, note: '今日午饭', account: '微信', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'p0', kind: 'expense', amountCents: 20000, categoryId: 'food', date: prevDate, note: '上月聚餐', account: '微信', createdAt: seededStamp(prevDate), updatedAt: seededStamp(prevDate) },
];

// 本月：3 笔支出 + 2 笔收入 + 1 笔转账 = 6 笔；其中支出只有 3 笔
const SEED_COUNTS = [
  { id: 'e1', kind: 'expense', amountCents: 1250, categoryId: 'food', date: today, note: '午饭', account: '现金', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'e2', kind: 'expense', amountCents: 300, categoryId: 'transport', date: today, note: '地铁', account: '现金', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'e3', kind: 'expense', amountCents: 8900, categoryId: 'fun', date: today, note: '电影', account: '支付宝', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'i1', kind: 'income', amountCents: 500000, categoryId: 'salary', date: today, note: '工资', account: '微信', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  { id: 'i2', kind: 'income', amountCents: 100000, categoryId: 'bonus', date: today, note: '奖金', account: '微信', createdAt: seededStamp(today), updatedAt: seededStamp(today) },
  transfer('t2', 20000, '现金', '微信', today, '本月转账'),
  { id: 'pz', kind: 'expense', amountCents: 2000, categoryId: 'food', date: prevDate, note: '上月', account: '微信', createdAt: seededStamp(prevDate), updatedAt: seededStamp(prevDate) },
];

suite('T-240', '数字口径自洽');

const app = await launchApp();
try {
  const { page, noErrors } = app;

  async function resetApp(records, initials = {}) {
    await page.evaluate(async ({ recs, inits }) => {
      window.localStorage.clear();
      const { createStore } = await import('/js/store.js');
      const store = createStore(window.localStorage);
      for (const [id, cents] of Object.entries(inits)) store.setAccountInitial(id, cents);
      for (const record of recs) store.addRecord(record);
    }, { recs: records, inits: initials });
    await page.evaluate(() => { if (window.location.hash !== '#/') window.location.hash = '#/'; });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible', timeout: 5000 });
  }

  const homeBalance = async (id) => (await page.locator(`[data-testid="home-account"][data-id="${id}"] [data-testid="home-account-balance"]`).innerText()).replace(/[,\s]/g, '');
  const addBalance = async (id) => (await page.locator(`[data-testid="account"][data-id="${id}"] [data-testid="account-balance"]`).innerText()).replace(/[,\s]/g, '');
  const settingsBalance = async (id) => (await page.locator(`[data-testid="accounts-sheet"] [data-testid="account-row"][data-id="${id}"] [data-testid="account-row-balance"]`).innerText()).replace(/[,\s]/g, '');

  await test('1', '账户余额：首页使用当前余额（含上月记录与转账），与记一笔、设置保持一致；首页账户区不再标注「本月」', async () => {
    await resetApp(SEED_ACCOUNTS, INITIALS);
    for (const [id, expected] of Object.entries(EXPECTED)) {
      assert((await homeBalance(id)).includes(expected), `home ${id}: ${await homeBalance(id)} should be ${expected}`);
      const label = await page.locator(`[data-testid="home-account"][data-id="${id}"]`).getAttribute('aria-label');
      assert(!label.includes('本月'), `home account aria-label still says 本月: ${label}`);
    }
    const cardText = await page.locator('[data-testid="home-accounts-card"]').innerText();
    assert(!cardText.includes('本月'), `home accounts card still says 本月: ${cardText}`);

    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await page.locator('[data-testid="account"]').first().waitFor({ state: 'attached', timeout: 5000 });
    for (const [id, expected] of Object.entries(EXPECTED)) {
      assert((await addBalance(id)).includes(expected), `add ${id}: ${await addBalance(id)} should be ${expected}`);
    }

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'ledger');
    await tap(page, 'accounts-open');
    await page.locator('[data-testid="accounts-sheet"]').waitFor({ state: 'visible', timeout: 5000 });
    for (const [id, expected] of Object.entries(EXPECTED)) {
      assert((await settingsBalance(id)).includes(expected), `settings ${id}: ${await settingsBalance(id)} should be ${expected}`);
    }
    await tap(page, 'accounts-close');
  });

  await test('2', '今日卡比较昨日：同比显示“比昨日多 50% / 昨日 ¥10.00”，不再显示上月；月度比较仍在统计报告', async () => {
    await resetApp(SEED_TODAY);
    const delta = await text(page, 'home-expense-delta');
    assert(delta.includes('昨日'), `home delta should mention 昨日: ${delta}`);
    assert(!delta.includes('上月'), `home delta should not mention 上月: ${delta}`);
    assert(delta.includes('比昨日多 50%'), `home delta should compare today with yesterday: ${delta}`);
    assert(delta.includes('10.00'), `home delta should show yesterday amount: ${delta}`);

    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    await page.locator('[data-testid="stats-count"]').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('[data-testid="stats-tab"][data-tab="report"]').first().tap();
    await page.locator('[data-testid="stats-panel"][data-panel="report"]').waitFor({ state: 'visible', timeout: 5000 });
    const mom = await text(page, 'report-mom');
    assert(mom.includes('较上月'), `monthly comparison should stay in stats report: ${mom}`);
  });

  await test('3', '笔数口径：首页本月已记 6 笔（含转账 1 笔）；明细与统计头卡只算支出 3 笔', async () => {
    await resetApp(SEED_COUNTS);
    const streak = await text(page, 'home-streak');
    assert(streak.includes('本月已记 6 笔（含转账 1 笔）'), `home streak count: ${streak}`);
    const homeDelta = await text(page, 'home-expense-delta');
    assert(homeDelta.includes('昨日无支出'), `home delta no yesterday: ${homeDelta}`);

    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const listCount = await text(page, 'list-count');
    eq(listCount, '共 3 笔', 'list count is expense records only');

    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    const statsCount = await text(page, 'stats-count');
    eq(statsCount, '共 3 笔', 'stats header count is expense records only');
    const donutCount = await text(page, 'donut');
    assert(donutCount.includes('支出') && donutCount.includes('共 3 笔'), `donut count: ${donutCount}`);

    await tap(page, 'stat-mode-year');
    await page.locator('[data-testid="year-total"]').waitFor({ state: 'visible', timeout: 5000 });
    const yearExpenseCount = 3 + (prevDate.slice(0, 4) === today.slice(0, 4) ? 1 : 0);
    eq(await text(page, 'stats-count'), `共 ${yearExpenseCount} 笔`, 'stats year header count is expense records only');
  });

  await test('4', '视觉/运行时回归：无横向溢出、可点控件 ≥44px、无 JS 错误', async () => {
    await noOverflow(page, 't240');
    await tapTargets(page, 't240');
    await noErrors();
  });
} finally {
  await app.close();
}
finish();
