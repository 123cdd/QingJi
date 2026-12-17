// T-217 收尾审计 2.0：五种视口 × 四页无溢出 & 可点尺寸、深色模式、返回键、全站零 emoji、导出可用、README/DESIGN 更新
import { suite, test, finish, assert, eq, read, exists } from './harness.mjs';
import { launchApp, tap, text, waitHash, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('a1', 'expense', 1250, 'food', now.date, '午饭', '微信'), rec('a2', 'income', 800000, 'salary', now.date, '工资', '银行卡')];

suite('T-217', '收尾审计 2.0');

const PAGES = [['tab-add', '#/add'], ['tab-list', '#/list'], ['tab-stats', '#/stats'], ['tab-settings', '#/settings']];
const VIEWPORTS = [[360, 640], [393, 851], [412, 915], [360, 780], [414, 896]];

const app = await launchApp();
try {
  const { page, errors, noErrors } = app;
  await seedRecords(page, SEED);

  await test('1', '五种视口 × 四页：无横向溢出，所有可点控件 ≥ 44×44', async () => {
    for (const [w, h] of VIEWPORTS) {
      await page.setViewportSize({ width: w, height: h });
      for (const [tab, hash] of PAGES) {
        await page.evaluate((h) => { location.hash = h; }, hash);
        await waitHash(page, hash);
        await page.waitForTimeout(150);
        await noOverflow(page, `${w}x${h} ${hash}`);
        await tapTargets(page, `${w}x${h} ${hash}`);
      }
    }
    await page.setViewportSize({ width: 393, height: 851 });
  });

  await test('2', '深色模式四页：无溢出、可点尺寸达标、截图留证', async () => {
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    for (const [tab, hash] of PAGES) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await waitHash(page, hash);
      await page.waitForTimeout(150);
      await noOverflow(page, `dark ${hash}`);
      await tapTargets(page, `dark ${hash}`);
      await shot(page, `t217-dark-${hash.slice(2)}`);
    }
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'light' });
    });
    await page.reload({ waitUntil: 'load' });
    for (const [tab, hash] of PAGES) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await waitHash(page, hash);
      await page.waitForTimeout(150);
      await shot(page, `t217-light-${hash.slice(2)}`);
    }
  });

  await test('3', '返回键：编辑弹层 → 列表；设置子页 → 设置；设置 → 明细', async () => {
    await page.evaluate(() => { location.hash = '#/list'; });
    await waitHash(page, '#/list');
    await page.locator('[data-testid="record-row"]').first().tap();
    await page.waitForTimeout(200);
    assert(await page.locator('[data-testid="edit-dialog"]').isVisible(), 'edit dialog');
    await page.goBack();
    await page.waitForTimeout(300);
    eq(await page.locator('[data-testid="edit-dialog"]').count(), 0, 'dialog closed by back');
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await tap(page, 'cat-add');
    await page.waitForTimeout(200);
    await page.goBack();
    await page.waitForTimeout(300);
    eq(await page.locator('[data-testid="cat-add-save"]').count(), 0, 'category form closed by back');
    await page.goBack();
    await page.waitForTimeout(300);
    eq(await page.evaluate(() => location.hash), '#/list', 'back from settings lands on list');
  });

  await test('4', '全站零 emoji：四页正文与 SVG 内都没有 emoji 字符', async () => {
    const hashes = ['#/add', '#/list', '#/stats', '#/settings'];
    for (const hash of hashes) {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await waitHash(page, hash);
      await page.waitForTimeout(150);
      const all = await page.evaluate(() => document.body.innerText + document.body.innerHTML.match(/<svg[\s\S]*?<\/svg>/g)?.join(''));
      assert(!/\p{Extended_Pictographic}/u.test(all), `emoji found on ${hash}`);
    }
  });

  await test('5', '导出 JSON/CSV 可用、导入与清空入口存在；无控制台错误', async () => {
    await page.evaluate(() => { location.hash = '#/settings'; });
    await waitHash(page, '#/settings');
    await settingsTab(page, 'data');
    const [dl] = await Promise.all([page.waitForEvent('download'), tap(page, 'export-json')]);
    assert(dl.suggestedFilename().endsWith('.json'), 'json download');
    const [dl2] = await Promise.all([page.waitForEvent('download'), tap(page, 'export-csv')]);
    assert(dl2.suggestedFilename().endsWith('.csv'), 'csv download');
    for (const id of ['import-file', 'import-mode-merge', 'import-mode-replace', 'clear-all']) eq(await page.locator(`[data-testid="${id}"]`).count(), 1, id);
    await page.waitForTimeout(200);
    eq(errors.length, 0, `console errors: ${errors.join(' | ')}`);
  });

  await test('6', 'README 记录 2.0 功能与图标体系；DESIGN.md 存在并描述令牌/图标/组件', async () => {
    const readme = await read('README.md');
    assert(/2\.0/.test(readme), 'README mentions 2.0');
    assert(/图标/.test(readme) && /(账户|初始余额)/.test(readme), 'README covers icons + accounts');
    assert(exists('DESIGN.md'), 'DESIGN.md');
    const design = await read('DESIGN.md');
    for (const k of ['--primary', 'icon', 'card', 'sheet']) assert(design.includes(k), `DESIGN.md has ${k}`);
  });
} finally {
  await app.close();
}

finish();
