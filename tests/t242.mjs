// T-242 账户归属：默认选中并保留、首屏可见、无账户记录明确标记并可补选（Impeccable 评审 F4/F5）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, noOverflow, tapTargets, shot, storeList, seedRecords, rec, shanghaiNow, waitHash, expectCount, pickOption } from './e2e.mjs';

const now = shanghaiNow();
const today = now.date;
const SEED = [
  rec('a1', 'expense', 1250, 'food', today, '午饭', '微信'),
  rec('a2', 'expense', 300, 'food', today, '早餐', '现金'),
  rec('noacc', 'expense', 1990, 'fun', today, '电影', ''),
];

suite('T-242', '账户默认、保存保留、首屏可见与空账户标注');

const app = await launchApp();
try {
  const { page } = app;
  const chips = () => page.locator('[data-testid="account"]');
  const selected = () => page.locator('[data-testid="account"][aria-pressed="true"]');
  const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();

  await seedRecords(page, SEED);
  await tap(page, 'tab-add');
  await waitHash(page, '#/add');

  await test('1', '记一笔默认选中一个账户；再点已选账户不会清空；有记录时选中账户在首屏键盘上方可见；套用空账户最近记录不回空', async () => {
    await chips().first().waitFor({ state: 'visible', timeout: 5000 });
    await expectCount(page, '[data-testid="account"]', 4);
    eq(await selected().count(), 1, 'exactly one account selected by default');
    const defaultId = await selected().first().getAttribute('data-id');
    assert(!!defaultId, 'default account has data-id');

    await selected().first().tap();
    eq(await selected().count(), 1, 'account selection cannot be cleared by re-tapping');
    eq(await selected().first().getAttribute('data-id'), defaultId, 're-tap keeps the same account');

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(120);
    const visible = await page.evaluate(() => {
      const chip = document.querySelector('[data-testid="account"][aria-pressed="true"]');
      const dock = document.querySelector('.keydock');
      if (!chip || !dock) return { ok: false, reason: 'missing chip or keydock' };
      const r = chip.getBoundingClientRect();
      const d = dock.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        ok:
          r.top >= 0 &&
          r.left >= 0 &&
          r.right <= window.innerWidth &&
          r.bottom <= window.innerHeight &&
          r.bottom <= d.top &&
          !!hit &&
          (hit === chip || chip.contains(hit)),
        chipTop: Math.round(r.top),
        chipBottom: Math.round(r.bottom),
        dockTop: Math.round(d.top),
        hit: hit ? `${hit.tagName}.${hit.className}`.slice(0, 80) : null,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
      };
    });
    assert(visible.ok, `selected account should be visible above the keydock: ${JSON.stringify(visible)}`);

    await page.locator('[data-testid="recent"] [data-testid="recent-item"][data-id="noacc"]').first().tap();
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="account"][aria-pressed="true"]').length === 1,
      null,
      { timeout: 3000 },
    );
    eq(await selected().count(), 1, 'recent account-less record falls back to a selected account');
  });

  await page.reload({ waitUntil: 'load' });
  await chips().first().waitFor({ state: 'visible', timeout: 5000 });

  await test('2', '选择账户后保存写入该账户；保存（非再记一笔）后选中账户保留，下一次保存仍写入同一账户', async () => {
    eq(await selected().count(), 1, 'default account after reload');
    const initialId = await selected().first().getAttribute('data-id');
    const target = initialId === '微信' ? '支付宝' : '微信';
    await page.locator(`[data-testid="account"][data-id="${target}"]`).first().tap();
    eq(await page.locator(`[data-testid="account"][data-id="${target}"]`).getAttribute('aria-pressed'), 'true', 'target account pressed');

    await key('2');
    await key('5');
    await tap(page, 'save');
    await page.waitForFunction(
      () => [...document.querySelectorAll('[data-testid="toast"]')].some((t) => t.innerText.includes('已记')),
      null,
      { timeout: 5000 },
    );
    const first = (await storeList(page)).find((r) => r.amountCents === 2500 && r.kind === 'expense');
    assert(first, 'first saved record exists');
    eq(first.account, target, 'first saved record uses selected account');
    eq(await selected().count(), 1, 'save keeps one account selected');
    eq(await selected().first().getAttribute('data-id'), target, 'save keeps the just-selected account');

    await key('3');
    await key('5');
    await tap(page, 'save');
    let second;
    for (let i = 0; i < 50 && !second; i += 1) {
      second = (await storeList(page)).find((r) => r.amountCents === 3500 && r.kind === 'expense');
      if (!second) await page.waitForTimeout(100);
    }
    assert(second, 'second saved record exists');
    eq(second.account, target, 'second save without re-selecting still uses the same account');
    eq(await selected().first().getAttribute('data-id'), target, 'account remains selected after second save');
  });

  await test('3', '无账户旧记录在明细显示“未指定账户”，编辑器中可见并可补选账户', async () => {
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"][data-id="noacc"]').first();
    await row.waitFor({ state: 'visible', timeout: 5000 });
    assert((await row.innerText()).includes('未指定账户'), 'list row labels an empty account explicitly');

    await row.tap();
    const dialog = page.locator('[data-testid="edit-dialog"]').first();
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    const trigger = page.locator('[data-testid="edit-account"]').first();
    assert((await trigger.innerText()).includes('未指定账户'), 'edit dialog labels an empty account explicitly');
    await pickOption(page, 'edit-account', '支付宝');
    eq(await trigger.getAttribute('data-value'), '支付宝', 'edit picker selects an account');
    await tap(page, 'edit-save');
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
    const edited = (await storeList(page)).find((r) => r.id === 'noacc');
    eq(edited.account, '支付宝', 'supplemented account is persisted');
    await page.waitForFunction(
      () => {
        const row = document.querySelector('[data-testid="record-row"][data-id="noacc"]');
        return !!row && row.innerText.includes('支付宝');
      },
      null,
      { timeout: 5000 },
    );
  });

  await test('4', '记一笔页无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await noOverflow(page, 't242 add ');
    await tapTargets(page, 't242 add ');
    app.noErrors('t242 add ');
    await shot(page, 't242-accounts');
  });
} finally {
  await app.close();
}

finish();
