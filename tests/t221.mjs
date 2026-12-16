// T-221 模板记账：把一笔的「类型/分类/账户/备注/金额」存为命名模板；记一笔页顶部模板区一键套用；可管理（删除）；随备份导出/导入
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

suite('T-221', '模板记账');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '没有模板时不显示模板区；点「存为模板」填名称「打车」保存 → 提示已存为模板，模板区出现 chip「打车」', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    eq(await page.locator('[data-testid="templates"]').count(), 0, 'no templates block');
    const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
    for (const k of ['2', '5']) await key(k);
    await page.locator('[data-testid="category"][data-id="transport"]').first().tap();
    await fill(page, 'note', '滴滴');
    await page.locator('[data-testid="account"][data-id="微信"]').first().tap();
    await tap(page, 'template-save');
    await page.locator('[data-testid="template-dialog"]').waitFor();
    await fill(page, 'template-name', '打车');
    await tap(page, 'template-save-confirm');
    assert((await text(page, 'toast')).includes('已存为模板'), 'toast');
    const chip = page.locator('[data-testid="template-chip"][data-name="打车"]');
    await chip.waitFor();
    assert((await chip.innerText()).includes('打车'), 'chip text');
    const saved = await storeEval(page, (s) => s.listTemplates());
    eq(saved.length, 1, 'one template');
    eq(saved[0].amountCents, 2500, 'amount');
    eq(saved[0].categoryId, 'transport', 'category');
    eq(saved[0].note, '滴滴', 'note');
    await tapTargets(page, 'templates');
    await noOverflow(page, 'templates');
    await shot(page, 't221-templates');
  });

  await test('2', '点模板 chip 一键套用：金额 25.00、分类 transport、账户 微信、备注 滴滴；保存后生成记录', async () => {
    await page.reload({ waitUntil: 'load' });
    await waitHash(page, '#/add');
    await page.locator('[data-testid="template-chip"][data-name="打车"]').tap();
    assert((await text(page, 'amount')).includes('25'), `amount ${await text(page, 'amount')}`);
    eq(await page.locator('[data-testid="note"]').inputValue(), '滴滴', 'note');
    eq(await page.locator('[data-testid="account"][data-id="微信"]').getAttribute('aria-pressed'), 'true', 'account');
    await tap(page, 'save');
    const list = await storeEval(page, (s) => s.listRecords());
    eq(list.length, 2, 'two records');
    eq(list[0].amountCents, 2500, 'saved amount');
    eq(list[0].note, '滴滴', 'saved note');
  });

  await test('3', '管理模板：进入管理模式后点 chip → 确认删除 → 模板区消失，store.listTemplates() 为空', async () => {
    await page.reload({ waitUntil: 'load' });
    await waitHash(page, '#/add');
    await tap(page, 'template-manage');
    await page.locator('[data-testid="template-chip"][data-name="打车"]').tap();
    await page.locator('[data-testid="confirm-dialog"]').waitFor();
    await tap(page, 'confirm-ok');
    eq((await storeEval(page, (s) => s.listTemplates())).length, 0, 'deleted');
    eq(await page.locator('[data-testid="templates"]').count(), 0, 'block gone');
  });

  await test('4', '导出 JSON 含 templates 字段；replace 导入旧备份（无 templates 字段）不报错且模板为空', async () => {
    const json = await storeEval(page, (s) => { s.addTemplate({ name: '咖啡', kind: 'expense', amountCents: 1500, categoryId: 'food', account: '微信', note: '' }); return s.exportJSON(); });
    const data = JSON.parse(json);
    eq(Array.isArray(data.templates) && data.templates.length, 1, 'export has templates');
    delete data.templates;
    const r = await page.evaluate(async (text) => { const { createStore } = await import('/js/store.js'); return createStore(window.localStorage).importJSON(text, 'replace'); }, JSON.stringify(data));
    eq(r.updated >= 1, true, 'imported');
    eq((await storeEval(page, (s) => s.listTemplates())).length, 0, 'templates empty');
  });

  await test('5', '无 JS 错误', async () => noErrors());
} finally {
  await app.close();
}
finish();
