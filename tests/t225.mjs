// T-225 标签：记录可带多个标签（记一笔页输入/选择，编辑框可改）；列表行显示标签；搜索可按标签找到记录
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金'), rec('a2', 'expense', 1250, 'food', now.date, '午饭', '微信')];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-225', '标签');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '记一笔页有标签区：输入「出差」点添加 → 出现标签 chip；再输入「 报销 」→ 两个标签（首尾空格已去掉）；重复添加不增加', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await page.locator('[data-testid="tags"]').waitFor();
    await fill(page, 'tag-input', '出差');
    await tap(page, 'tag-add');
    await page.locator('[data-testid="tag-chip"][data-tag="出差"]').waitFor();
    await fill(page, 'tag-input', ' 报销 ');
    await tap(page, 'tag-add');
    eq(await page.locator('[data-testid="tag-chip"]').count(), 2, 'two chips');
    eq(await page.locator('[data-testid="tag-chip"][data-tag="报销"]').count(), 1, 'trimmed');
    await fill(page, 'tag-input', '出差');
    await tap(page, 'tag-add');
    eq(await page.locator('[data-testid="tag-chip"]').count(), 2, 'no duplicate');
    await tapTargets(page, 'tags');
    await noOverflow(page, 'tags');
  });

  await test('2', '保存 25.00 → 记录 tags 为 ["出差","报销"]；列表行显示标签文字；搜索「报销」只找到这一条', async () => {
    const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    for (const k of ['2', '5']) await key(k);
    await tap(page, 'save');
    const rec3 = (await storeEval(page, (s) => s.listRecords()))[0];
    eq(rec3.tags.join(','), '出差,报销', 'tags saved');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    await page.locator('[data-testid="record-row"]').first().waitFor();
    const row = page.locator('[data-testid="record-row"][data-id="' + rec3.id + '"]');
    assert((await row.locator('[data-testid="record-tags"]').innerText()).includes('出差'), 'row shows tag');
    await fill(page, 'search', '报销');
    await page.locator('[data-testid="record-row"]').first().waitFor();
    eq(await page.locator('[data-testid="record-row"]').count(), 1, 'search by tag');
    // 输入框非空时清除按钮才可见：直接点它清空（不能先 fill('') 再点，否则按钮已隐藏）
    await tap(page, 'search-clear');
    await page.locator('[data-testid="record-row"][data-id="a1"]').waitFor();
  });

  await test('3', '编辑框可改标签：把 a1 的标签改为「通勤」，保存后 a1.tags=["通勤"]', async () => {
    await page.locator('[data-testid="record-row"][data-id="a1"]').tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    await fill(page, 'edit-tags', '通勤');
    await tap(page, 'edit-save');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });
    eq((await storeEval(page, (s) => s.getRecord('a1'))).tags.join(','), '通勤', 'edited');
  });

  await test('4', '记一笔页显示已有标签的建议 chip（点即添加）；点已添加的 chip 可移除；超过 6 个或单个超过 10 字时 store 报中文错误', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await page.locator('[data-testid="tag-suggest"][data-tag="通勤"]').tap();
    eq(await page.locator('[data-testid="tag-chip"][data-tag="通勤"]').count(), 1, 'suggested added');
    await page.locator('[data-testid="tag-chip"][data-tag="通勤"]').tap();
    eq(await page.locator('[data-testid="tag-chip"][data-tag="通勤"]').count(), 0, 'tapped to remove');
    const err = await storeEval(page, (s) => { try { s.updateRecord('a1', { tags: ['一', '二', '三', '四', '五', '六', '七'] }); return 'ok'; } catch (e) { return e.message; } });
    assert(/[\u4e00-\u9fa5]/.test(String(err)) && err !== 'ok', 'too many tags rejected');
    const err2 = await storeEval(page, (s) => { try { s.updateRecord('a1', { tags: ['一二三四五六七八九十十一'] }); return 'ok'; } catch (e) { return e.message; } });
    assert(err2 !== 'ok', 'too long rejected');
    await shot(page, 't225-tags');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
