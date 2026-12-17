// T-223 回收站 + 批量操作：删除的记录先进回收站（可恢复/彻底删除/清空，30 天后自动清理）；明细页可进入编辑模式多选后批量改分类、批量删除
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [
  rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'),
  rec('a2', 'expense', 1250, 'food', now.date, '午饭', '微信'),
  rec('a3', 'expense', 4800, 'shopping', now.date, 'T恤', '支付宝'),
  rec('a4', 'income', 500000, 'salary', now.date, '工资', '微信'),
];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-223', '回收站 + 批量操作');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '单条删除进回收站：编辑框删除 a1 后列表 3 行，store.listTrash() 有 a1（deletedAt 为 ISO 时间），getRecord 不再返回它', async () => {
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    await page.locator('[data-testid="record-row"]').first().waitFor();
    await page.locator('[data-testid="record-row"][data-id="a1"]').tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    await tap(page, 'edit-delete');
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    await page.locator('[data-testid="record-row"][data-id="a1"]').waitFor({ state: 'detached' });
    eq(await page.locator('[data-testid="record-row"]').count(), 3, '3 rows');
    const trash = await storeEval(page, (s) => s.listTrash());
    eq(trash.length, 1, 'trash 1');
    eq(trash[0].record.id, 'a1', 'a1 in trash');
    assert(!Number.isNaN(Date.parse(trash[0].deletedAt)), 'deletedAt');
    eq(await storeEval(page, (s) => s.getRecord('a1')), null, 'gone from records');
  });

  await test('2', '批量操作：进入编辑模式 → 选 a2、a3 → 批量改为 house → 两条记录分类变 house；再选 a3 批量删除 → 列表 2 行、回收站 2 条', async () => {
    await tap(page, 'edit-mode');
    await page.locator('[data-testid="record-check"]').first().waitFor();
    await page.locator('[data-testid="record-check"][data-id="a2"]').tap();
    await page.locator('[data-testid="record-check"][data-id="a3"]').tap();
    assert((await text(page, 'batch-count')).includes('2'), 'batch count 2');
    await tap(page, 'batch-category');
    await page.locator('[data-testid="batch-category-sheet"]').waitFor();
    await page.locator('[data-testid="batch-category-option"][data-id="house"]').tap();
    await page.locator('[data-testid="batch-category-sheet"]').waitFor({ state: 'detached' });
    const cats = await storeEval(page, (s) => s.listRecords().filter((r) => ['a2', 'a3'].includes(r.id)).map((r) => r.categoryId));
    eq(cats.join(','), 'house,house', 'recategorized');
    await page.locator('[data-testid="record-check"][data-id="a3"]').tap();
    await tap(page, 'batch-delete');
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    await page.locator('[data-testid="record-row"][data-id="a3"]').waitFor({ state: 'detached' });
    eq(await page.locator('[data-testid="record-row"]').count(), 2, '2 rows');
    eq((await storeEval(page, (s) => s.listTrash())).length, 2, 'trash 2');
    await tapTargets(page, 'edit mode');
    await shot(page, 't223-batch-mode');
    await tap(page, 'edit-mode');
    eq(await page.locator('[data-testid="record-check"]').count(), 0, 'exit edit mode');
  });

  await test('3', '回收站：设置页「数据」组有「回收站」行（副标题 2 笔）；弹层里恢复 a1 → 回到列表；彻底删除 a3 → 回收站 1 条；清空 → 0 条', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'data');
    const row = page.locator('[data-testid="trash-open"]');
    await row.waitFor();
    assert((await row.innerText()).includes('回收站') && (await row.innerText()).includes('2'), 'row shows 2');
    await row.tap();
    await page.locator('[data-testid="trash-sheet"]').waitFor();
    eq(await page.locator('[data-testid="trash-row"]').count(), 2, '2 rows');
    await tapTargets(page, 'trash sheet');
    await page.locator('[data-testid="trash-row"][data-id="a1"] [data-testid="trash-restore"]').tap();
    await page.locator('[data-testid="trash-row"][data-id="a1"]').waitFor({ state: 'detached' });
    eq((await storeEval(page, (s) => s.listRecords())).length, 3, 'a1 restored');
    eq((await storeEval(page, (s) => s.listTrash())).length, 1, 'trash 1');
    await page.locator('[data-testid="trash-row"][data-id="a3"] [data-testid="trash-delete"]').tap();
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    await page.locator('[data-testid="trash-row"][data-id="a3"]').waitFor({ state: 'detached' });
    eq((await storeEval(page, (s) => s.listTrash())).length, 0, 'a3 purged');
    eq((await storeEval(page, (s) => s.getRecord('a3'))), null, 'a3 gone');
    await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); createStore(window.localStorage).deleteRecord('a4'); });
    await page.reload({ waitUntil: 'load' });
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'data');
    await tap(page, 'trash-open');
    await page.locator('[data-testid="trash-row"]').first().waitFor();
    await tap(page, 'trash-empty');
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    await page.locator('[data-testid="trash-row"]').waitFor({ state: 'detached' });
    eq((await storeEval(page, (s) => s.listTrash())).length, 0, 'trash empty');
    await shot(page, 't223-trash-empty');
  });

  await test('4', '30 天自动清理：把回收站 deletedAt 改成 31 天前后调用 applyDueRules → 该条被彻底清除', async () => {
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const s = createStore(window.localStorage);
      s.deleteRecord('a2');
    });
    await page.evaluate(() => {
      const raw = JSON.parse(window.localStorage.getItem('qingji.v1'));
      raw.trash = raw.trash.map((t) => ({ ...t, deletedAt: new Date(Date.now() - 31 * 86400000).toISOString() }));
      window.localStorage.setItem('qingji.v1', JSON.stringify(raw));
    });
    const purged = await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); s.applyDueRules(new Date()); return s.listTrash().length; });
    eq(purged, 0, 'purged');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
