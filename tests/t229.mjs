// T-229 主页面（首页）：启动进入 #/，底栏 5 个 tab（首页/记一笔/明细/统计/设置）；问候 + 日期、本月概览、今日支出、快捷操作、最近记录、账户余额、本周小图、预算条
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, shiftMonth, pad2, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const last = shiftMonth(now.year, now.month, -1);
const SEED = [
  rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'),
  rec('a2', 'income', 500000, 'salary', now.date, '工资', '微信'),
  rec('a3', 'expense', 1250, 'food', now.date, '午饭', '支付宝'),
  rec('b1', 'expense', 20000, 'food', `${last.year}-${pad2(last.month)}-05`, '上月聚餐', '微信'),
];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-229', '主页面');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);
  await page.reload({ waitUntil: 'load' });

  await test('1', '启动进入主页面：hash 为 #/ 或 #/home；home 容器可见；底栏 5 个 tab，tab-home 为当前项；问候语与日期', async () => {
    const hash = await page.evaluate(() => location.hash);
    assert(hash === '#/' || hash === '#/home', `hash ${hash}`);
    const home = page.locator('[data-testid="home"]');
    await home.waitFor();
    eq(await page.locator('[data-testid="tabbar"] .tab').count(), 5, 'five tabs');
    const homeTab = page.locator('[data-testid="tab-home"]');
    eq(await homeTab.getAttribute('aria-current'), 'page', 'home tab current');
    const greeting = await text(page, 'home-greeting');
    assert(/早上好|上午好|中午好|下午好|晚上好|夜深了/.test(greeting), `greeting: ${greeting}`);
    assert((await text(page, 'home-date')).includes(`${now.month}月`), `date: ${await text(page, 'home-date')}`);
  });

  await test('2', '本月概览：支出 15.50（上月 b1 不计）、收入 5000.00、结余 4984.50；今日支出 15.50；今日卡只显示昨日比较（无昨日记录时为昨日无支出）', async () => {
    assert((await text(page, 'home-month-expense')).includes('15.50'), `expense: ${await text(page, 'home-month-expense')}`);
    assert(!(await text(page, 'home-month-expense')).includes('203.00'), 'last month excluded');
    assert((await text(page, 'home-month-income')).includes('5000.00'), 'income');
    assert((await text(page, 'home-month-balance')).includes('4984.50'), `balance: ${await text(page, 'home-month-balance')}`);
    assert((await text(page, 'home-today-expense')).includes('15.50'), `today: ${await text(page, 'home-today-expense')}`);
    const delta = await text(page, 'home-expense-delta');
    assert(delta.includes('昨日'), `delta: ${delta}`);
    assert(!delta.includes('上月'), `delta should not be monthly: ${delta}`);
    await shot(page, 't229-home');
  });

  await test('3', '快捷操作：记支出 / 记收入 / 记账（转账）分别进入记一笔页并选中对应类型；点最近记录行进入明细页', async () => {
    await tap(page, 'home-quick-expense');
    await waitHash(page, '#/add');
    eq(await page.locator('[data-testid="kind-expense"]').getAttribute('aria-pressed'), 'true', 'expense pressed');
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    await tap(page, 'home-quick-income');
    await waitHash(page, '#/add');
    eq(await page.locator('[data-testid="kind-income"]').getAttribute('aria-pressed'), 'true', 'income pressed');
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    await tap(page, 'home-quick-transfer');
    await waitHash(page, '#/add');
    eq(await page.locator('[data-testid="kind-transfer"]').getAttribute('aria-pressed'), 'true', 'transfer pressed');
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    await page.locator('[data-testid="home-recent"] [data-testid="record-row"]').first().tap();
    await waitHash(page, '#/list');
  });

  await test('4', '最近记录：只列本月 3 笔（上月的 b1 不出现），每行是 record-row；「查看全部」进入明细页', async () => {
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    const rows = page.locator('[data-testid="home-recent"] [data-testid="record-row"]');
    eq(await rows.count(), 3, 'three recent rows');
    eq(await page.locator('[data-testid="home-recent"] [data-testid="record-row"][data-id="b1"]').count(), 0, 'last month hidden');
    await tap(page, 'home-recent-all');
    await waitHash(page, '#/list');
  });

  await test('5', '账户余额：现金 -3.00、微信 4800.00、支付宝 -12.50；本周小图 7 根柱子（周一到周日，今天高亮）；预算条存在', async () => {
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    for (const [id, expect] of [['现金', '-3.00'], ['微信', '4800.00'], ['支付宝', '-12.50']]) {
      const el = page.locator(`[data-testid="home-account"][data-id="${id}"]`);
      assert((await el.innerText()).includes(expect), `${id}: ${await el.innerText()}`);
    }
    const bars = page.locator('[data-testid="home-week-bar"]');
    eq(await bars.count(), 7, 'seven bars');
    eq(await bars.first().getAttribute('data-day'), '1', 'first is Monday');
    eq(await bars.last().getAttribute('data-day'), '0', 'last is Sunday');
    const todayIdx = (new Date(`${now.date}T12:00:00Z`).getUTCDay() + 6) % 7;
    eq(await bars.nth(todayIdx).getAttribute('aria-current'), 'date', 'today highlighted');
    eq(await bars.nth(todayIdx).getAttribute('data-total'), '1550', 'today total');
    assert((await page.locator('[data-testid="home-budget"]').count()) === 1, 'budget block');
    await shot(page, 't229-home-lower');
  });

  await test('6', '空数据：清空后主页面显示空态 home-empty（含「还没有」），快捷操作仍在', async () => {
    await storeEval(page, (s) => s.clearAll());
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home-empty"]').waitFor();
    assert((await text(page, 'home-empty')).includes('还没有'), `empty: ${await text(page, 'home-empty')}`);
    eq(await page.locator('[data-testid="home-recent"] [data-testid="record-row"]').count(), 0, 'no rows');
    assert((await text(page, 'home-month-expense')).includes('0.00'), 'zero expense');
    eq(await page.locator('[data-testid="home-quick-expense"]').count(), 1, 'quick action kept');
    await shot(page, 't229-home-empty');
  });

  await test('7', '所有可点控件 ≥44px、无横向溢出、无 JS 错误', async () => {
    await tapTargets(page, 'home');
    await noOverflow(page, 'home');
    await noErrors();
  });
} finally {
  await app.close();
}
finish();
