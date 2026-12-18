// T-241 导入安全：未选文件禁用、选择后预览、整体覆盖二次确认、导入前备份与结果摘要（Impeccable 评审 F10）
import { readFile } from 'node:fs/promises';
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, storeList, seedRecords, rec, shanghaiNow, pad2, waitHash, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.year}-${pad2(now.month)}-${pad2(day)}`;
const SEED = [
  rec('k1', 'expense', 1250, 'food', d(15), '午饭'),
  rec('k2', 'expense', 300, 'transport', d(5), '地铁'),
  rec('k3', 'expense', 19900, 'shopping', d(7), '购物'),
];

const envelope = (records) => ({
  name: 'import.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({
    app: 'qingji',
    version: 1,
    exportedAt: new Date().toISOString(),
    records,
    categories: [],
    budgets: {},
    settings: { currency: '¥', theme: 'auto' },
  })),
});

// 与现有 3 条记录 1 条同 id（更新）+ 1 条新 id（新增）
const FILE_A = envelope([
  rec('k1', 'expense', 1300, 'food', d(15), '午饭（更新）'),
  rec('imp1', 'expense', 500, 'food', d(3), '导入测试'),
]);

suite('T-241', '导入安全与预览');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');
  await settingsTab(page, 'data');

  const runBtn = () => page.locator('[data-testid="import-run"]').first();
  const preview = () => page.locator('[data-testid="import-preview"]').first();
  const waitRunEnabled = (want) => page.waitForFunction((w) => {
    const button = document.querySelector('[data-testid="import-run"]');
    return !!button && button.disabled === !w;
  }, want, { timeout: 5000 });
  const waitPreview = (needle) => page.waitForFunction((text) => {
    const node = document.querySelector('[data-testid="import-preview"]');
    return !!node && node.innerText.includes(text);
  }, needle, { timeout: 5000 });

  await test('1', '未选文件时导入按钮禁用，预览区为状态区域；无效 JSON 不启用导入、不改数据', async () => {
    await preview().waitFor({ state: 'visible', timeout: 5000 });
    assert(await runBtn().isDisabled(), 'import-run should be disabled before a file is selected');
    eq(await preview().getAttribute('role'), 'status', 'import-preview role');
    eq(await preview().getAttribute('aria-live'), 'polite', 'import-preview aria-live');

    await page.locator('[data-testid="import-file"]').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{not-json'),
    });
    await waitPreview('导入失败');
    assert(await runBtn().isDisabled(), 'invalid file keeps import-run disabled');
    eq((await storeList(page)).length, 3, 'invalid file does not mutate the store');
  });

  await test('2', '选择文件后显示当前/导入后与新增/更新/删除条数；切换模式更新预览；可先导出当前备份', async () => {
    await page.locator('[data-testid="import-file"]').setInputFiles(FILE_A);
    await waitPreview('导入后 4 条');
    await waitRunEnabled(true);

    let box = (await preview().innerText()).replace(/\s+/g, ' ');
    for (const part of ['当前 3 条', '导入后 4 条', '新增 1 条', '更新 1 条', '删除 0 条']) {
      assert(box.includes(part), `merge preview should include ${part}, got: ${box}`);
    }
    assert(await page.locator('[data-testid="import-mode-merge"]').isChecked(), 'merge is the default mode');

    await tap(page, 'import-mode-replace');
    await waitPreview('导入后 2 条');
    box = (await preview().innerText()).replace(/\s+/g, ' ');
    for (const part of ['当前 3 条', '导入后 2 条', '新增 1 条', '更新 1 条', '删除 2 条']) {
      assert(box.includes(part), `replace preview should include ${part}, got: ${box}`);
    }

    const [download] = await Promise.all([page.waitForEvent('download'), tap(page, 'import-backup')]);
    assert(download.suggestedFilename().endsWith('.json'), `backup filename: ${download.suggestedFilename()}`);
    const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    eq(backup.app, 'qingji', 'backup app');
    eq(backup.records.length, 3, 'backup includes current records before import');
    eq(backup.records.map((record) => record.id).sort().join(','), 'k1,k2,k3', 'backup record ids');
    await shot(page, 't241-import-preview');
  });

  await test('3', '整体覆盖需二次确认并说明不可恢复；取消不改数据，确认后覆盖并显示新增/更新/删除摘要', async () => {
    await tap(page, 'import-run');
    const dialog = page.locator('[data-testid="confirm-dialog"]').first();
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
    assert(dialogText.includes('不可恢复'), `confirm should warn irreversible: ${dialogText}`);
    assert(dialogText.includes('当前 3 条') && dialogText.includes('导入后 2 条'), `confirm should include preview counts: ${dialogText}`);

    await tap(page, 'confirm-cancel');
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
    eq((await storeList(page)).length, 3, 'cancel keeps current records');

    await tap(page, 'import-run');
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'confirm-ok');
    await page.waitForFunction(async () => {
      const { createStore } = await import('/js/store.js');
      return createStore(localStorage).listRecords().length === 2;
    }, null, { timeout: 5000 });
    eq((await storeList(page)).map((record) => record.id).sort().join(','), 'imp1,k1', 'replace applied');

    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="toast"]')]
      .some((node) => node.innerText.includes('导入完成')), null, { timeout: 5000 });
    const toasts = await page.locator('[data-testid="toast"]').allInnerTexts();
    const resultToast = toasts.find((toastText) => toastText.includes('导入完成')) || '';
    for (const part of ['新增 1 条', '更新 1 条', '删除 2 条']) {
      assert(resultToast.includes(part), `result toast should include ${part}, got: ${resultToast}`);
    }

    await page.locator('[data-testid="group"][data-name="data"]').waitFor({ state: 'visible', timeout: 5000 });
    assert(await runBtn().isDisabled(), 'after refresh no file is selected, import-run should be disabled again');
  });

  await test('4', '数据页含预览时 393px 下无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await page.locator('[data-testid="import-file"]').setInputFiles(FILE_A);
    await waitPreview('当前 2 条');
    await noOverflow(page, 't241 data preview ');
    await tapTargets(page, 't241 data preview ');
    app.noErrors('t241 ');
    await shot(page, 't241-import');
  });
} finally {
  await app.close();
}

finish();
