// T-213 记一笔页 2.0：hero 金额卡（渐变随类型）、常用分类、一键再记、账户余额、键盘图标、保存/再记按钮
import { suite, test, finish, assert, eq, read } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, expectCount, seedRecords, rec, shanghaiNow, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.monthKey}-${String(day).padStart(2, '0')}`;
const SEED = [
  rec('a1', 'expense', 1250, 'food', d(1), '午饭', '微信'),
  rec('a2', 'expense', 300, 'transport', d(2), '地铁', '现金'),
  rec('a3', 'expense', 2690, 'food', d(3), '晚饭 和同事', '支付宝'),
  rec('a4', 'income', 800000, 'salary', d(4), '工资', '银行卡'),
  rec('a5', 'expense', 8900, 'fun', d(5), '电影', '现金'),
];

suite('T-213', '记一笔页 2.0');

const app = await launchApp();
try {
  const { page } = app;

  await test('1', '无记录时不渲染“常用”和“最近”；hero 存在，金额字号 ≥ 32px，整数部分千分位', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    eq(await page.locator('[data-testid="frequent"]').count(), 0, 'no frequent block without records');
    eq(await page.locator('[data-testid="recent"]').count(), 0, 'no recent block without records');
    assert((await page.locator('[data-testid="hero"] [data-testid="amount"]').count()) === 1, 'amount lives inside hero');
    const size = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-testid="amount"]')).fontSize));
    assert(size >= 32, `amount font-size ${size}`);
    for (const k of ['1', '2', '3', '4', '5']) await page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    eq(await text(page, 'amount'), '12,345', 'thousands separator');
    await page.locator('[data-testid="keypad"] [data-key="back"]').first().tap();
    for (let i = 0; i < 3; i++) await page.locator('[data-testid="keypad"] [data-key="back"]').first().tap();
    eq(await text(page, 'amount'), '1', 'backspace works (4 of 5 digits removed)');
    await page.locator('[data-testid="keypad"] [data-key="back"]').first().tap();
    assert((await page.locator('[data-testid="keypad"] [data-key="back"] svg').count()) === 1, 'backspace key shows an svg icon');
    assert((await text(page, 'save')).includes('保存'), 'save button label');
    assert((await text(page, 'save-again')).includes('再记'), 'save-again label');
  });

  await test('2', 'hero 渐变随支出/收入切换；分类网格选中环随常用 chip 点击变化', async () => {
    const bg = () => page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="hero"]')).backgroundImage);
    const expBg = await bg();
    assert(expBg.includes('gradient'), `hero has gradient: ${expBg}`);
    await tap(page, 'kind-income');
    await page.waitForTimeout(250);
    const incBg = await bg();
    assert(incBg !== expBg, 'income hero gradient differs from expense');
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'salary', 'first income category selected');
    await tap(page, 'kind-expense');
    await page.waitForTimeout(250);
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'food');
  });

  await seedRecords(page, SEED);
  await tap(page, 'tab-add');
  await waitHash(page, '#/add');

  await test('3', '常用分类：最近记录里按笔数排序的 chip（餐饮 2 次排第一），点击 chip 选中对应分类', async () => {
    const chips = page.locator('[data-testid="frequent"] [data-testid="freq-item"]');
    const n = await chips.count();
    assert(n >= 2 && n <= 8, `frequent chips ${n}`);
    eq(await chips.first().getAttribute('data-id'), 'food', 'most frequent first');
    await page.locator('[data-testid="freq-item"][data-id="fun"]').first().tap();
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'fun');
    await chips.first().tap();
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'food');
  });

  await test('4', '最近记录：最多 3 条、最新在前；点一条把金额/分类/账户/备注填入，再保存生成今天的新记录', async () => {
    const items = page.locator('[data-testid="recent"] [data-testid="recent-item"]');
    eq(await items.count(), 3);
    const ids = await items.evaluateAll((els) => els.map((e) => e.dataset.id));
    eq(ids.join(','), 'a5,a4,a3', 'newest first');
    await page.locator('[data-testid="recent-item"][data-id="a1"]').count().then((c) => eq(c, 0, 'only 3 items'));
    await items.nth(2).tap(); // a3: 2690 food 支付宝 '晚饭 和同事'
    eq(await text(page, 'amount'), '26.9');
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'food');
    eq(await page.locator('[data-testid="account"][aria-pressed="true"]').first().getAttribute('data-id'), '支付宝');
    eq(await page.locator('[data-testid="note"]').inputValue(), '晚饭 和同事');
    await tap(page, 'save');
    const created = await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const s = createStore(window.localStorage);
      const list = s.listRecords().filter((r) => r.note === '晚饭 和同事');
      return list.map((r) => ({ date: r.date, cents: r.amountCents, account: r.account, cat: r.categoryId }));
    });
    eq(created.length, 2, 'new record created');
    assert(created.some((r) => r.date === now.date && r.cents === 2690 && r.account === '支付宝' && r.cat === 'food'), `new record dated today: ${JSON.stringify(created)}`);
    eq(await text(page, 'amount'), '0', 'amount reset after save');
  });

  await test('5', '“再记一笔”：保存后金额清零，但分类/账户/备注保留', async () => {
    await page.locator('[data-testid="category"][data-id="transport"]').first().tap();
    await page.locator('[data-testid="account"][data-id="现金"]').first().tap();
    await fill(page, 'note', '打车');
    for (const k of ['2', '5']) await page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    await tap(page, 'save-again');
    eq(await text(page, 'amount'), '0');
    eq(await page.locator('[data-testid="category"][aria-pressed="true"]').first().getAttribute('data-id'), 'transport');
    eq(await page.locator('[data-testid="note"]').inputValue(), '打车');
    const cnt = await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      return createStore(window.localStorage).listRecords().filter((r) => r.note === '打车' && r.amountCents === 2500).length;
    });
    eq(cnt, 1, 'record saved by save-again');
  });

  await test('6', '账户 chip 显示余额：现金初始 100.00 − 本账户支出（300 + 8900 + 2500）= -17.00；微信无初始余额、支出 1250 → -12.50', async () => {
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).setAccountInitial('现金', 10000);
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    const cash = page.locator('[data-testid="account"][data-id="现金"]');
    const bal = await cash.locator('[data-testid="account-balance"]').innerText();
    assert(bal.replace(/\s/g, '').includes('-17.00'), `cash balance text: ${bal}`);
    const wx = await page.locator('[data-testid="account"][data-id="微信"] [data-testid="account-balance"]').innerText();
    assert(wx.replace(/\s/g, '').includes('-12.50'), `wechat balance: ${wx}`);
  });

  await test('7', '视觉检查：无横向溢出、可点控件 ≥44、深色模式截图', async () => {
    await noOverflow(page, 'add');
    await tapTargets(page, 'add');
    await shot(page, 't213-add');
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(300);
    eq(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await noOverflow(page, 'add-dark');
    await shot(page, 't213-add-dark');
  });

  await test('8', '动效与质感：CSS 含 ≥3 个 @keyframes、hero 叠加径向高光、按键有 :active 缩放、视图进入有动画、保存后金额 pop', async () => {
    const css = await read('css/app.css');
    assert((css.match(/@keyframes\s+[\w-]+/g) || []).length >= 3, 'keyframes');
    assert(/:active[^{]*\{[^}]*scale\(/.test(css), ':active scale feedback');
    const heroBg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="hero"]')).backgroundImage);
    assert(heroBg.includes('radial-gradient') && heroBg.includes('linear-gradient'), `hero layers: ${heroBg}`);
    const anim = await page.evaluate(() => {
      const v = document.querySelector('[data-testid="view"], main, [data-testid="page"]');
      return v ? getComputedStyle(v).animationName : 'none';
    });
    assert(anim && anim !== 'none', `view enter animation: ${anim}`);
    await page.locator('[data-testid="keypad"] [data-key="5"]').first().tap();
    await page.locator('[data-testid="save"]').first().tap();
    const popped = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid="hero"] [data-testid="amount"]');
      for (let i = 0; i < 25; i++) {
        if (el.classList.contains('pop') || getComputedStyle(el).animationName !== 'none') return true;
        await new Promise((r) => setTimeout(r, 20));
      }
      return false;
    });
    assert(popped, 'amount pops after save');
  });
} finally {
  await app.close();
}

finish();
