// T-249 设置页分类管理折叠：默认只展示前 6 个分类，可展开/收起
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, waitHash, pickOption, fill, noOverflow, tapTargets, shot, expectCount, storeCategories } from './e2e.mjs';

const FOLD_LIMIT = 6;

suite('T-249', '设置页分类管理折叠');

const app = await launchApp();
try {
  const { page } = app;
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');

  await test('1', '分类列表默认折叠：只渲染前 6 个，底部出现“展开其余 N 个分类”折叠按钮', async () => {
    const all = await storeCategories(page);
    assert(all.length > FOLD_LIMIT, '需要超过 6 个分类才能验证折叠');
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    const fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.count(), 1, '默认存在折叠按钮');
    assert(await fold.isVisible(), '折叠按钮可见');
    eq(await fold.getAttribute('aria-expanded'), 'false', '默认 aria-expanded=false');
    eq(await fold.getAttribute('aria-controls'), 'settings-cat-list', 'aria-controls 指向分类列表');
    eq(await page.locator('#settings-cat-list').count(), 1, '分类列表 id');
    const label = (await fold.innerText()).replace(/\s+/g, ' ');
    assert(label.includes('展开'), '默认按钮文案应提示展开');
    assert(label.includes(String(all.length - FOLD_LIMIT)), `按钮应显示剩余分类数 ${all.length - FOLD_LIMIT}`);
  });

  await test('2', '展开可看到全部，再次点击可收起，并同步 aria-expanded 与按钮文案', async () => {
    const all = await storeCategories(page);
    await tap(page, 'cat-fold');
    await expectCount(page, '[data-testid="cat-item"]', all.length);
    let fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'true', '展开后 aria-expanded=true');
    assert((await fold.innerText()).includes('收起'), '展开后按钮文案应提示收起');
    await tap(page, 'cat-fold');
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'false', '收起后 aria-expanded=false');
    assert((await fold.innerText()).includes('展开'), '收起后按钮文案应提示展开');
  });

  await test('3', '筛选联动：收入 6 条无需折叠；支出默认折叠并可展开；切换筛选重置为折叠', async () => {
    const categories = await storeCategories(page);
    const income = categories.filter((category) => category.kind === 'income');
    const expense = categories.filter((category) => category.kind === 'expense');
    await page.locator('[data-testid="cat-filter"][data-value="income"]').tap();
    await expectCount(page, '[data-testid="cat-item"]', income.length);
    eq(await page.locator('[data-testid="cat-fold"]').count(), 0, '收入不足/等于 6 条时不显示折叠按钮');
    await page.locator('[data-testid="cat-filter"][data-value="expense"]').tap();
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    let fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'false', '切换筛选后默认折叠');
    assert((await fold.innerText()).includes(String(expense.length - FOLD_LIMIT)), '剩余支出分类数');
    await tap(page, 'cat-fold');
    await expectCount(page, '[data-testid="cat-item"]', expense.length);
    await page.locator('[data-testid="cat-filter"][data-value="all"]').tap();
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'false', '从展开状态切回全部时重置折叠');
  });

  await test('4', '新增分类后自动切到所属类型并展开列表，新分类行可见；可再次收起', async () => {
    await page.locator('[data-testid="cat-filter"][data-value="all"]').tap();
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    const before = await storeCategories(page);
    await tap(page, 'cat-add');
    await page.locator('[data-testid="icon-picker"]').waitFor();
    await fill(page, 'cat-name', '咖啡');
    await page.locator('[data-testid="icon-picker"] [data-testid="icon-option"][data-name="food"]').first().tap();
    await pickOption(page, 'cat-kind', 'expense');
    await tap(page, 'cat-add-save');
    const after = await storeCategories(page);
    eq(after.length, before.length + 1, '新分类已保存');
    const added = after.find((category) => category.name === '咖啡');
    assert(added, '新分类存在');
    await page.locator(`[data-testid="cat-item"][data-id="${added.id}"]`).waitFor({ state: 'visible', timeout: 5000 });
    eq(await page.locator('[data-testid="cat-filter"][data-value="expense"]').getAttribute('aria-pressed'), 'true', '切到新增分类所在类型');
    await expectCount(page, '[data-testid="cat-item"]', after.filter((category) => category.kind === 'expense').length);
    let fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'true', '新增后列表自动展开');
    await tap(page, 'cat-fold');
    await expectCount(page, '[data-testid="cat-item"]', FOLD_LIMIT);
    fold = page.locator('[data-testid="cat-fold"]');
    eq(await fold.getAttribute('aria-expanded'), 'false');
  });

  await test('5', '安卓适配：折叠/展开状态下无横向溢出、可点控件 ≥44px、无控制台错误；截图', async () => {
    await page.locator('[data-testid="cat-filter"][data-value="all"]').tap();
    await noOverflow(page, 'settings cat-fold ');
    await tapTargets(page, 'settings cat-fold ');
    await tap(page, 'cat-fold');
    await noOverflow(page, 'settings cat-expanded ');
    await tapTargets(page, 'settings cat-expanded ');
    app.noErrors('settings cat-fold ');
    await shot(page, 't249-cat-fold');
  });
} finally {
  await app.close();
}

finish();
