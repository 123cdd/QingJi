// T-206 明细页：js/views/list.js（按日分组、月份切换、搜索、编辑对话框、删除二次确认）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, expectCount, storeList, seedRecords, rec, shanghaiNow, shiftMonth, pad2, waitHash, pickOption } from './e2e.mjs';

const now = shanghaiNow();
const prev = shiftMonth(now.year, now.month, -1);
const d = (ym, day) => `${ym.year}-${pad2(ym.month)}-${pad2(day)}`;
const SEED = [
  rec('a1', 'expense', 1250, 'food', d(now, 15), '午饭', '微信'),
  rec('a2', 'income', 800000, 'salary', d(now, 15)),
  rec('a3', 'expense', 300, 'transport', d(now, 1)),
  rec('b1', 'expense', 2500, 'food', d(prev, 28), '火锅'),
  rec('b2', 'expense', 19900, 'shopping', d(prev, 12)),
];

suite('T-206', '明细页 js/views/list.js');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  const rows = '[data-testid="record-row"]';
  const firstRow = page.locator(rows).first();

  await tap(page, 'tab-list');
  await waitHash(page, '#/list');

  await test('1', '默认显示本月：月份标签、按日分组（组头含日期与当日支出）、每行显示分类/备注/金额、收入行 data-kind=income、月汇总', async () => {
    assert((await text(page, 'month-label')).includes(`${now.year}年${now.month}月`), 'month label');
    await expectCount(page, '[data-testid="day-group"]', 2);
    const g = await page.locator('[data-testid="day-group"]').first().innerText();
    assert(g.includes('15日') && g.includes('12.50'), `first day group text: ${g}`);
    await expectCount(page, rows, 3);
    const all = await page.locator(rows).allInnerTexts();
    const joined = all.join('\n');
    for (const s of ['12.50', '8000.00', '3.00', '午饭', '餐饮', '工资']) assert(joined.includes(s), `rows should contain ${s}`);
    eq(await page.locator(`${rows}[data-kind="income"]`).count(), 1);
    const summary = await text(page, 'month-summary');
    assert(summary.includes('15.50') && summary.includes('8000.00'), `month summary: ${summary}`);
  });

  await test('2', '月份切换：上一月 / 下一月', async () => {
    await tap(page, 'month-prev');
    await page.waitForFunction((t) => document.querySelector('[data-testid="month-label"]')?.textContent.includes(t), `${prev.year}年${prev.month}月`);
    await expectCount(page, rows, 2);
    await tap(page, 'month-next');
    await page.waitForFunction((t) => document.querySelector('[data-testid="month-label"]')?.textContent.includes(t), `${now.year}年${now.month}月`);
    await expectCount(page, rows, 3);
  });

  await test('3', '搜索：按备注或分类名过滤；无结果显示空状态', async () => {
    await fill(page, 'search', '午饭');
    await expectCount(page, rows, 1);
    await fill(page, 'search', '交通');
    await expectCount(page, rows, 1);
    await fill(page, 'search', 'zzz');
    await expectCount(page, rows, 0);
    await page.locator('[data-testid="empty"]').waitFor({ state: 'visible', timeout: 5000 });
    await fill(page, 'search', '');
    await expectCount(page, rows, 3);
  });

  await test('4', '编辑：点行打开编辑对话框（预填金额/分类/备注），修改金额与分类保存后列表与 store 同步', async () => {
    await tap(page, 'month-prev');
    await expectCount(page, rows, 2);
    await firstRow.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    eq(await page.locator('[data-testid="edit-amount"]').inputValue(), '25.00');
    eq(await page.locator('[data-testid="edit-category"]').getAttribute('data-value'), 'food');
    eq(await page.locator('[data-testid="edit-note"]').inputValue(), '火锅');
    await fill(page, 'edit-amount', '30');
    await pickOption(page, 'edit-category', 'travel');
    await tap(page, 'edit-save');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'hidden', timeout: 5000 });
    const t = await firstRow.innerText();
    assert(t.includes('30.00') && t.includes('旅行'), `row after edit: ${t}`);
    const b1 = (await storeList(page)).find((r) => r.id === 'b1');
    eq(b1.amountCents, 3000);
    eq(b1.categoryId, 'travel');
  });

  await test('5', '删除：需二次确认；取消不删（回到编辑框），确认后从列表与 store 移除', async () => {
    await firstRow.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'edit-delete');
    await page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'confirm-cancel');
    await page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'hidden', timeout: 5000 });
    assert(await page.locator('[data-testid="edit-dialog"]').isVisible(), 'edit dialog stays open after cancel');
    eq((await storeList(page)).length, 5);
    await tap(page, 'edit-delete');
    await page.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(page, 'confirm-ok');
    await expectCount(page, rows, 1);
    eq((await storeList(page)).length, 4);
    eq((await storeList(page)).some((r) => r.id === 'b1'), false);
  });

  await test('6', '安卓适配：列表页与编辑对话框均无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await noOverflow(page, 'list ');
    await tapTargets(page, 'list ');
    await firstRow.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await noOverflow(page, 'dialog ');
    await tapTargets(page, 'dialog ');
    await shot(page, 't205-edit');
    await tap(page, 'edit-cancel');
    await shot(page, 't205-list');
    app.noErrors();
  });
} finally {
  await app.close();
}

finish();
