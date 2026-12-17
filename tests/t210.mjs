// T-210 安卓适配总审计 + README：多视口 / 深色模式 / 返回键 / 极端数据 / 完整流程回归
import { suite, test, finish, assert, eq, read } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, expectCount, seedRecords, rec, shanghaiNow, pad2, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.year}-${pad2(now.month)}-${pad2(day)}`;
const LONG = '很'.repeat(200);
const BIG = 999999999;
const SEED = [rec('m1', 'expense', BIG, 'food', d(15), LONG, '银行卡'), rec('m2', 'income', 800000, 'salary', d(10)), rec('m3', 'expense', 300, 'transport', d(5)), rec('m4', 'expense', 19900, 'shopping', d(7))];
const ROUTES = [['tab-add', '#/add'], ['tab-list', '#/list'], ['tab-stats', '#/stats'], ['tab-settings', '#/settings']];
const hashOf = (page) => page.evaluate(() => location.hash);
const visitAll = async (page) => {
  for (const [tab, hash] of ROUTES) {
    await tap(page, tab);
    await waitHash(page, hash);
  }
};

suite('T-210', '安卓适配审计 + README');

await test('1', 'README.md：包含 npm start 启动方式、安卓安装为 PWA 的步骤、数据存储说明、运行测试方式', async () => {
  const md = await read('README.md');
  assert(/npm start/.test(md), 'npm start');
  assert(/npm (run )?test/.test(md), 'npm test');
  assert(/安卓|Android/.test(md) && /PWA|添加到主屏幕|主屏幕/.test(md), 'Android PWA install steps');
  assert(/localStorage/.test(md), 'storage explanation');
});

await test('2', '五种视口（320×568 / 360×640 / 393×851 / 412×915 / 851×393 横屏）× 四个页面：无横向溢出、无控制台错误', async () => {
  for (const [w, h] of [[320, 568], [360, 640], [393, 851], [412, 915], [851, 393]]) {
    const a = await launchApp({ viewport: { width: w, height: h } });
    try {
      await seedRecords(a.page, SEED);
      for (const [tab, hash] of ROUTES) {
        await tap(a.page, tab);
        await waitHash(a.page, hash);
        await noOverflow(a.page, `${w}x${h} `);
        a.noErrors(`${w}x${h} ${hash} `);
      }
      if (w === 360 || w === 851) await shot(a.page, `t210-${w}x${h}-settings`);
    } finally {
      await a.close();
    }
  }
});

await test('3', '393 视口：四个页面及编辑对话框、确认对话框内所有可点控件 ≥44×44', async () => {
  const a = await launchApp();
  try {
    await seedRecords(a.page, SEED);
    for (const [tab, hash] of ROUTES) {
      await tap(a.page, tab);
      await waitHash(a.page, hash);
      await tapTargets(a.page, `${hash} `);
    }
    await tap(a.page, 'tab-list');
    await waitHash(a.page, '#/list');
    await a.page.locator('[data-testid="record-row"]').first().tap();
    await a.page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tapTargets(a.page, 'edit-dialog ');
    await tap(a.page, 'edit-delete');
    await a.page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tapTargets(a.page, 'confirm-dialog ');
    await tap(a.page, 'confirm-cancel');
    await tap(a.page, 'edit-cancel');
    a.noErrors();
  } finally {
    await a.close();
  }
});

await test('4', '深色模式（系统深色 + 主题 auto）：四个页面背景为深色、无横向溢出、无报错；截图', async () => {
  const a = await launchApp({ colorScheme: 'dark' });
  try {
    await seedRecords(a.page, SEED);
    for (const [tab, hash] of ROUTES) {
      await tap(a.page, tab);
      await waitHash(a.page, hash);
      await noOverflow(a.page, `dark ${hash} `);
      const lum = await a.page.evaluate(() => {
        const pick = (el) => {
          const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
          return m && m.length >= 3 && (m.length < 4 || Number(m[3]) > 0) ? m.slice(0, 3).map(Number) : null;
        };
        const c = pick(document.body) || pick(document.documentElement);
        return c ? 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] : null;
      });
      assert(lum !== null && lum < 128, `${hash}: background must be dark in dark mode (luminance ${lum})`);
    }
    await tap(a.page, 'tab-stats');
    await waitHash(a.page, '#/stats');
    await shot(a.page, 't210-dark-stats');
    a.noErrors('dark ');
  } finally {
    await a.close();
  }
});

await test('5', 'Android 返回键：页面之间按历史回退；编辑对话框打开时返回只关闭对话框、不离开当前页', async () => {
  const a = await launchApp();
  try {
    await seedRecords(a.page, SEED);
    await visitAll(a.page);
    await a.page.goBack();
    await waitHash(a.page, '#/stats');
    await a.page.goBack();
    await waitHash(a.page, '#/list');
    await a.page.locator('[data-testid="record-row"]').first().tap();
    await a.page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await a.page.goBack();
    await a.page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'hidden', timeout: 5000 });
    eq(await hashOf(a.page), '#/list');
    a.noErrors();
  } finally {
    await a.close();
  }
});

await test('6', '极端数据：200 字备注与 9999999.99 金额在明细页/统计页正常显示、不溢出', async () => {
  const a = await launchApp();
  try {
    await seedRecords(a.page, SEED);
    await tap(a.page, 'tab-list');
    await waitHash(a.page, '#/list');
    const row = await a.page.locator('[data-testid="record-row"]').first().innerText();
    assert(row.includes('9999999.99'), `row shows big amount: ${row.slice(0, 80)}`);
    assert((await a.page.locator('[data-testid="record-row"]').first().getAttribute('title'))?.includes(LONG.slice(0, 20)) || (await a.page.locator('[data-testid="record-row"]').first().textContent()).includes(LONG), 'long note is kept in the DOM');
    await noOverflow(a.page, 'list big ');
    await tap(a.page, 'tab-stats');
    await waitHash(a.page, '#/stats');
    const total = ((BIG + 300 + 19900) / 100).toFixed(2);
    assert((await text(a.page, 'stat-expense')).includes(total), `stats total ${total}`);
    await noOverflow(a.page, 'stats big ');
    a.noErrors();
  } finally {
    await a.close();
  }
});

await test('7', '完整流程回归：记一笔 → 明细页可见 → 统计页更新', async () => {
  const a = await launchApp();
  try {
    const { page } = a;
    const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    for (const k of ['8', '8', '.', '8']) await key(k);
    await page.locator('[data-testid="category"][data-id="travel"]').first().tap();
    await tap(page, 'save');
    assert((await text(page, 'toast')).includes('已记'));
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = await page.locator('[data-testid="record-row"]').first().innerText();
    assert(row.includes('88.80') && row.includes('旅行'), `list row: ${row}`);
    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    assert((await text(page, 'stat-expense')).includes('88.80'));
    a.noErrors();
  } finally {
    await a.close();
  }
});

finish();
