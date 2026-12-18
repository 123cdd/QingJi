// T-245 连续记账口径：今天未记时显示截至昨天的连续天数与续记提示（Impeccable 评审 F17）
import { suite, test, finish, assert } from './harness.mjs';
import { launchApp, text, noOverflow, tapTargets, shanghaiNow, pad2 } from './e2e.mjs';

const now = shanghaiNow();
const today = now.date;

function shiftDate(iso, delta) {
  const [year, month, day] = iso.split('-').map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + delta * 86400000);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

const yesterday = shiftDate(today, -1);
const dayBefore = shiftDate(today, -2);

function seededStamp(date) {
  return new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - 86400000).toISOString();
}

function record(id, date, amountCents = 1200) {
  return {
    id,
    kind: 'expense',
    amountCents,
    categoryId: 'food',
    date,
    note: '连续记账测试',
    account: '现金',
    tags: [],
    createdAt: seededStamp(date),
    updatedAt: seededStamp(date),
  };
}

suite('T-245', '连续记账：今天未记时显示截至昨天并提示续记');

const app = await launchApp();
try {
  const { page, noErrors } = app;

  async function resetApp(records) {
    await page.evaluate(async (recs) => {
      window.localStorage.clear();
      const { createStore } = await import('/js/store.js');
      const store = createStore(window.localStorage);
      for (const item of recs) store.addRecord(item);
    }, records);
    await page.evaluate(() => { if (window.location.hash !== '#/') window.location.hash = '#/'; });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible', timeout: 5000 });
  }

  await test('1', '今天未记、昨天连续 2 天：显示「连续记账 2 天（截至昨天）」和「今天记一笔」续记提示', async () => {
    await resetApp([
      record('y1', yesterday),
      record('y2', dayBefore, 1500),
    ]);
    const streak = await text(page, 'home-streak');
    assert(streak.includes('连续记账 2 天'), `streak should stay 2 days when today is empty: ${streak}`);
    assert(streak.includes('截至昨天'), `streak should say 截至昨天 when today is empty: ${streak}`);
    assert(streak.includes('今天记一笔'), `streak should hint to record today: ${streak}`);
    assert(!streak.includes('连续记账 0 天'), `streak must not reset to 0 before today is recorded: ${streak}`);
  });

  await test('2', '今天已记且前面连续：显示「连续记账 3 天」，不出现截至昨天或待续提示', async () => {
    await resetApp([
      record('t0', today),
      record('y1', yesterday),
      record('y2', dayBefore, 1500),
    ]);
    const streak = await text(page, 'home-streak');
    assert(streak.includes('连续记账 3 天'), `streak should include today: ${streak}`);
    assert(!streak.includes('截至昨天'), `today recorded should not say 截至昨天: ${streak}`);
  });

  await test('3', '不跨缺口计数：今天已记但昨天断档时只计今天 1 天', async () => {
    await resetApp([
      record('t0', today),
      record('d2', dayBefore, 1500),
    ]);
    const streak = await text(page, 'home-streak');
    assert(streak.includes('连续记账 1 天'), `streak should stop at yesterday's gap: ${streak}`);
    assert(!streak.includes('截至昨天'), `today recorded should not use yesterday's start: ${streak}`);
  });

  await test('4', '今天与昨天都无记录：显示 0 天并保留「今天记一笔」引导，不把更早记录算作连续', async () => {
    await resetApp([record('d2', dayBefore)]);
    const streak = await text(page, 'home-streak');
    assert(streak.includes('连续记账 0 天'), `streak should be 0 after a gap: ${streak}`);
    assert(!streak.includes('截至昨天'), `no streak through yesterday should not say 截至昨天: ${streak}`);
    assert(streak.includes('今天记一笔'), `zero streak should keep a positive cue to record today: ${streak}`);
  });

  await test('5', '视觉/运行时回归：393px 无横向溢出、可点控件 ≥44px、无 JS 错误', async () => {
    await resetApp([record('y1', yesterday), record('y2', dayBefore, 1500)]);
    await noOverflow(page, 't245');
    await tapTargets(page, 't245');
    await noErrors();
  });
} finally {
  await app.close();
}
finish();
