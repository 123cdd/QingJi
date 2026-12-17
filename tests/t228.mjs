// T-228 安全锁 + 记账提醒 + 桌面快捷记账：PIN 锁（盐+SHA-256，不明文）、启动锁屏；每日提醒设置；manifest shortcuts + ?shortcut= 参数直达记一笔
import { suite, test, finish, assert, eq, read } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, storeSettings, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];

suite('T-228', '安全锁 + 提醒 + 快捷记账');

const app = await launchApp();
try {
  const { page, noErrors, context, url } = app;
  await seedRecords(page, SEED);

  await test('1', '设置页「偏好」组有「安全锁」行（未开启）；设置 PIN 2468 两次一致 → 已开启；localStorage 里找不到明文 2468，settings.lock 含 salt 与 hash', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'security');
    const row = page.locator('[data-testid="lock-open"]');
    await row.waitFor();
    assert((await row.innerText()).includes('安全锁'), 'row');
    assert((await row.innerText()).includes('未开启'), 'off');
    await row.tap();
    await page.locator('[data-testid="lock-dialog"]').waitFor();
    await fill(page, 'lock-pin', '2468');
    await fill(page, 'lock-confirm', '2468');
    await tap(page, 'lock-save');
    await page.locator('[data-testid="lock-dialog"]').waitFor({ state: 'detached' });
    const settings = await storeSettings(page);
    assert(settings.lock && /^[0-9a-f]{64}$/.test(settings.lock.hash) && settings.lock.salt, 'hashed lock');
    assert(!JSON.stringify(settings).includes('2468'), 'no plaintext pin');
    assert((await page.locator('[data-testid="lock-open"]').innerText()).includes('已开启'), 'on');
  });

  await test('2', '重新加载出现锁屏（锁屏下看不到记录）；输错提示中文错误；输对 2468 解锁后正常进入', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="lock-screen"]').waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 0, 'content hidden');
    for (const k of ['1', '1', '1', '1']) await page.locator(`[data-testid="lock-digit-${k}"]`).tap();
    await page.locator('[data-testid="lock-error"]').waitFor();
    assert(/[\u4e00-\u9fa5]/.test(await text(page, 'lock-error')), 'chinese error');
    for (const k of ['2', '4', '6', '8']) await page.locator(`[data-testid="lock-digit-${k}"]`).tap();
    await page.locator('[data-testid="lock-screen"]').waitFor({ state: 'detached' });
    await page.locator('[data-testid="record-row"]').first().waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 1, 'unlocked');
    await tapTargets(page, 'lock screen');
    await shot(page, 't228-lock');
  });

  await test('3', '关闭安全锁需要输入当前 PIN；关闭后设置里不再有 lock', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'security');
    await tap(page, 'lock-open');
    await page.locator('[data-testid="lock-dialog"]').waitFor();
    await tap(page, 'lock-disable');
    await fill(page, 'lock-pin', '2468');
    await tap(page, 'lock-disable-confirm');
    await page.locator('[data-testid="lock-dialog"]').waitFor({ state: 'detached' });
    eq((await storeSettings(page)).lock, undefined, 'lock removed');
  });

  await test('4', '记账提醒：开关 + 时间；打开时间 21:30 → settings.reminder={enabled:true,time:"21:30"}；关闭后 enabled=false', async () => {
    await context.grantPermissions(['notifications'], { origin: new URL(url).origin });
    await settingsTab(page, 'security');
    await page.locator('[data-testid="reminder-toggle"]').check();
    await page.locator('[data-testid="reminder-time"]').fill('21:30');
    await page.locator('[data-testid="reminder-time"]').dispatchEvent('change');
    await page.waitForTimeout(300);
    const s1 = await storeSettings(page);
    eq(s1.reminder?.enabled, true, 'enabled');
    eq(s1.reminder?.time, '21:30', 'time');
    await page.locator('[data-testid="reminder-toggle"]').uncheck();
    eq((await storeSettings(page)).reminder?.enabled, false, 'disabled');
  });

  await test('5', 'manifest 声明 2 个 shortcuts（记一笔支出 / 记一笔收入，url 含 shortcut=expense / shortcut=income）；sw.js 监听 periodicsync；用 ?shortcut=income 打开直接进入记一笔页且「收入」已选中', async () => {
    const manifest = JSON.parse(await read('manifest.webmanifest'));
    eq(manifest.shortcuts?.length, 2, 'two shortcuts');
    assert(manifest.shortcuts.some((s) => /shortcut=income/.test(s.url) && /收入/.test(s.name)), 'income shortcut');
    assert(manifest.shortcuts.some((s) => /shortcut=expense/.test(s.url) && /支出/.test(s.name)), 'expense shortcut');
    const sw = await read('sw.js');
    assert(/periodicsync/.test(sw) && /showNotification/.test(sw), 'sw handles periodicsync');
    await page.goto(url + '/?shortcut=income', { waitUntil: 'load' });
    await page.locator('[data-testid="add-view"]').waitFor();
    eq(await page.locator('[data-testid="kind-income"]').getAttribute('aria-pressed'), 'true', 'income preselected');
    await noOverflow(page, 'shortcut add');
  });

  await test('6', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
