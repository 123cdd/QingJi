// T-224 多账本：默认账本「日常」；设置页可新建/改名/切换/删除账本；列表、统计、记一笔都只看当前账本；备份含全部账本
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'), rec('a2', 'expense', 1250, 'food', now.date, '午饭', '微信')];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-224', '多账本');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '默认有一个账本「日常」且为当前账本；旧数据迁移后记录都属于它', async () => {
    const books = await storeEval(page, (s) => s.listBooks());
    eq(books.length, 1, 'one book');
    eq(books[0].id, 'default', 'id');
    eq(books[0].name, '日常', 'name');
    eq(await storeEval(page, (s) => s.getActiveBookId()), 'default', 'active');
    eq(await storeEval(page, (s) => s.listRecords().length), 2, 'records visible');
  });

  await test('2', '设置页「账本」组有「账本」行（副标题 日常）；新建「旅行」后弹层出现两行，副标题仍为 日常', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    const row = page.locator('[data-testid="book-open"]');
    await row.waitFor();
    assert((await row.innerText()).includes('日常'), 'sub shows active');
    await row.tap();
    await page.locator('[data-testid="book-sheet"]').waitFor();
    eq(await page.locator('[data-testid="book-row"]').count(), 1, 'one row');
    await tapTargets(page, 'book sheet');
    await tap(page, 'book-add');
    await page.locator('[data-testid="book-dialog"]').waitFor();
    await fill(page, 'book-name', '旅行');
    await tap(page, 'book-save');
    await page.locator('[data-testid="book-dialog"]').waitFor({ state: 'detached' });
    eq(await page.locator('[data-testid="book-row"]').count(), 2, 'two rows');
    assert((await page.locator('[data-testid="book-open"]').innerText()).includes('日常'), 'still 日常');
    await shot(page, 't224-books');
  });

  await test('3', '切换到「旅行」：提示已切换，列表为空；记一笔 100 保存后列表 1 行；切回「日常」看到 2 行；listRecords({book:"all"}) 共 3 条', async () => {
    await page.locator('[data-testid="book-row"][data-name="旅行"]').tap();
    await page.locator('[data-testid="book-sheet"]').waitFor({ state: 'detached' });
    assert((await text(page, 'toast')).includes('旅行'), 'toast');
    const travelId = await storeEval(page, (s) => s.listBooks().find((b) => b.name === '旅行').id);
    eq(await storeEval(page, (s) => s.getActiveBookId()), travelId, 'active = 旅行');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    eq((await storeEval(page, (s) => s.listRecords())).length, 0, 'empty book');
    eq(await page.locator('[data-testid="record-row"]').count(), 0, 'no rows');
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    for (const k of ['1', '0', '0']) await key(k);
    await tap(page, 'save');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    await page.locator('[data-testid="record-row"]').first().waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 1, '1 row in 旅行');
    const active = await storeEval(page, (s) => s.getActiveBookId());
    eq((await storeEval(page, (s) => s.listRecords()[0])).bookId, active, 'bookId = active');
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await tap(page, 'book-open');
    await page.locator('[data-testid="book-row"][data-name="日常"]').tap();
    await page.locator('[data-testid="book-sheet"]').waitFor({ state: 'detached' });
    eq((await storeEval(page, (s) => s.listRecords())).length, 2, 'back to 日常');
    eq(await storeEval(page, (s) => s.listRecords({ book: 'all' }).length), 3, 'all records');
  });

  await test('4', '改名「旅行」→「出差」；删除有记录的账本被拒绝（提示中文错误）；默认账本不能删；导出 JSON 的 books 含两本', async () => {
    await tap(page, 'book-open');
    await page.locator('[data-testid="book-row"][data-name="旅行"]').waitFor();
    await page.locator('[data-testid="book-row"][data-name="旅行"] [data-testid="book-rename"]').tap();
    await page.locator('[data-testid="book-dialog"]').waitFor();
    await fill(page, 'book-name', '出差');
    await tap(page, 'book-save');
    await page.locator('[data-testid="book-row"][data-name="出差"]').waitFor();
    await page.locator('[data-testid="book-row"][data-name="出差"] [data-testid="book-delete"]').tap();
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    assert(/[\u4e00-\u9fa5]/.test(await text(page, 'toast')), 'refused toast');
    eq((await storeEval(page, (s) => s.listBooks())).length, 2, 'still two books');
    const canDeleteDefault = await storeEval(page, (s) => { try { s.deleteBook('default'); return 'deleted'; } catch (e) { return e.message; } });
    assert(/[\u4e00-\u9fa5]/.test(String(canDeleteDefault)), 'default protected');
    const data = JSON.parse(await storeEval(page, (s) => s.exportJSON()));
    eq(data.books.length, 2, 'export books');
    eq(data.records.length, 3, 'export all records');
    await noOverflow(page, 'books');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
