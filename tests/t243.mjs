// T-243 忘记 PIN：锁屏恢复面板、二次确认清除重置、设置 PIN 提示（F12）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, storeSettings, storeList, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [
  rec('a1', 'expense', 300, 'food', now.date, '早餐', '现金'),
  rec('a2', 'income', 5000, 'salary', now.date, '工资', '微信'),
];

suite('T-243', '忘记 PIN：锁屏恢复面板与清除重置');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '设置 PIN 的提示写明无法找回、需清除本机数据并重置、可先导出备份；PIN 设置成功', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'security');
    await tap(page, 'lock-open');
    const dialog = page.locator('[data-testid="lock-dialog"]');
    await dialog.waitFor();
    const copy = (await dialog.innerText()).replace(/\s+/g, ' ');
    assert(copy.includes('无法找回'), `setup copy should say PIN cannot be recovered: ${copy}`);
    assert(copy.includes('清除'), `setup copy should state reset requires clearing data: ${copy}`);
    assert(copy.includes('备份'), `setup copy should recommend exporting a backup: ${copy}`);
    assert(copy.includes('导入'), `setup copy should say the backup can be imported later: ${copy}`);
    assert(!copy.includes('清除浏览器数据'), `setup copy must not be browser-only: ${copy}`);
    await fill(page, 'lock-pin', '2468');
    await fill(page, 'lock-confirm', '2468');
    await tap(page, 'lock-save');
    await dialog.waitFor({ state: 'detached' });
    const settings = await storeSettings(page);
    assert(settings.lock && /^[0-9a-f]{64}$/.test(settings.lock.hash), 'lock should be set');
  });

  await test('2', '锁屏有「忘记 PIN？」入口；恢复面板说明无法找回/清除/备份导入，焦点进入面板；取消后回到 PIN 键盘', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="lock-screen"]').waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 0, 'records hidden while locked');
    const forgot = page.locator('[data-testid="lock-forgot"]');
    await forgot.waitFor();
    await forgot.tap();
    const panel = page.locator('[data-testid="lock-forgot-panel"]');
    await panel.waitFor();
    eq(await panel.getAttribute('role'), 'alertdialog', 'forgot panel role');
    eq(await panel.getAttribute('aria-modal'), 'true', 'forgot panel aria-modal');
    const copy = (await panel.innerText()).replace(/\s+/g, ' ');
    assert(copy.includes('无法找回'), `recovery copy: ${copy}`);
    assert(copy.includes('清除'), `recovery copy should explain clearing data: ${copy}`);
    assert(copy.includes('备份'), `recovery copy should mention a backup: ${copy}`);
    assert(copy.includes('导入'), `recovery copy should say how to restore the backup: ${copy}`);
    assert(
      await page.evaluate(() => {
        const el = document.querySelector('[data-testid="lock-forgot-panel"]');
        return Boolean(el && el.contains(document.activeElement));
      }),
      'focus should move into the recovery panel',
    );
    await noOverflow(page, 'forgot panel ');
    await tapTargets(page, 'forgot panel ');
    await tap(page, 'lock-forgot-cancel');
    await panel.waitFor({ state: 'detached' });
    await page.locator('[data-testid="lock-digit-1"]').waitFor();
    await noOverflow(page, 'lock screen ');
  });

  await test('3', '清除需二次确认：取消保留锁与数据；确认后清空记录和锁、解锁到空首页，重载不再上锁', async () => {
    eq((await storeList(page)).length, 2, 'records before reset');
    await tap(page, 'lock-forgot');
    await page.locator('[data-testid="lock-forgot-panel"]').waitFor();
    await tap(page, 'lock-forgot-reset');
    const confirm = page.locator('[data-testid="lock-forgot-confirm"]');
    await confirm.waitFor();
    eq(await confirm.getAttribute('role'), 'alertdialog', 'reset confirm role');
    eq(await confirm.getAttribute('aria-modal'), 'true', 'reset confirm aria-modal');
    const confirmCopy = (await confirm.innerText()).replace(/\s+/g, ' ');
    assert(confirmCopy.includes('无法恢复'), `reset confirm should say irreversible: ${confirmCopy}`);
    assert(confirmCopy.includes('清除'), `reset confirm should say clearing: ${confirmCopy}`);
    await tap(page, 'lock-forgot-confirm-cancel');
    await confirm.waitFor({ state: 'detached' });
    await page.locator('[data-testid="lock-forgot-panel"]').waitFor();
    await page.locator('[data-testid="lock-screen"]').waitFor();
    eq((await storeList(page)).length, 2, 'records kept after cancelling reset');
    await tap(page, 'lock-forgot-reset');
    await confirm.waitFor();
    await tap(page, 'lock-forgot-confirm-ok');
    await page.locator('[data-testid="lock-screen"]').waitFor({ state: 'detached' });
    await page.locator('[data-testid="home"]').waitFor();
    await waitHash(page, '#/');
    eq((await storeList(page)).length, 0, 'records cleared after reset');
    eq((await storeSettings(page)).lock, undefined, 'lock cleared after reset');
    await page.locator('[data-testid="home-empty"]').waitFor();
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor();
    eq(await page.locator('[data-testid="lock-screen"]').count(), 0, 'no lock after reload');
    eq(await page.locator('[data-testid="record-row"]').count(), 0, 'no records after reload');
    await noOverflow(page, 'home after reset ');
    await shot(page, 't243-after-reset');
  });

  await test('4', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
