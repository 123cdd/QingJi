// T-232 顶部安全区：首页、记一笔页、设置页顶部内容避开状态栏/挖孔（env(safe-area-inset-top)，用 --safe-top 变量统一）
import { readFileSync } from 'node:fs';
import { suite, test, finish, assert } from './harness.mjs';
import { launchApp, tap, noOverflow, shot, waitHash, settingsTab } from './e2e.mjs';

suite('T-232', '顶部安全区');

const app = await launchApp();
try {
  const { page, noErrors } = app;

  await test('1', 'CSS 契约：:root 定义 --safe-top 取自 env(safe-area-inset-top)；.header、.home-header、.add-form、.settings-hero 使用 var(--safe-top)', async () => {
    const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
    assert(/--safe-top\s*:\s*env\(\s*safe-area-inset-top/.test(css), 'root token --safe-top: env(safe-area-inset-top, ...)');
    const block = (selector) => {
      const re = new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`);
      const m = css.match(re);
      assert(m, `missing rule ${selector}`);
      return m[1];
    };
    for (const sel of ['.header', '.home-header', '.add-form', '.settings-hero']) {
      assert(block(sel).includes('var(--safe-top)'), `${sel} must use var(--safe-top)`);
    }
  });

  await test('2', '首页：模拟状态栏 44px 时问候语与右上「记一笔」按钮都在安全区以下；恢复 0 时回到顶部', async () => {
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '44px'));
    await page.waitForTimeout(100);
    const g = await page.locator('[data-testid="home-greeting"]').boundingBox();
    const a = await page.locator('[data-testid="home-add"]').boundingBox();
    assert(g && g.y >= 44, `greeting top=${g && g.y} should be >= 44`);
    assert(a && a.y >= 44, `home-add top=${a && a.y} should be >= 44`);
    await shot(page, 't232-home-safe');
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '0px'));
    await page.waitForTimeout(100);
    const g0 = await page.locator('[data-testid="home-greeting"]').boundingBox();
    assert(g0 && g0.y < 44, `greeting top=${g0 && g0.y} with 0px safe area`);
  });

  await test('3', '记一笔页：44px 安全区下头卡（hero）顶部 ≥44；明细/统计/设置页页头内容同样在安全区以下', async () => {
    await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '44px'));
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await page.locator('[data-testid="hero"]').first().waitFor();
    const hero = await page.locator('[data-testid="hero"]').first().boundingBox();
    assert(hero && hero.y >= 44, `add hero top=${hero && hero.y}`);

    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const prev = await page.locator('[data-testid="month-prev"]').first().boundingBox();
    assert(prev && prev.y >= 44, `list month-prev top=${prev && prev.y}`);

    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    const statsTitle = await page.locator('.header .header-title').first().boundingBox();
    assert(statsTitle && statsTitle.y >= 44, `stats title top=${statsTitle && statsTitle.y}`);

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'about');
    const profile = await page.locator('[data-testid="profile"]').boundingBox();
    assert(profile && profile.y >= 44, `settings profile top=${profile && profile.y}`);

    await page.evaluate(() => document.documentElement.style.setProperty('--safe-top', '0px'));
  });

  await test('4', '无横向溢出、无控制台错误；截图', async () => {
    await noOverflow(page, 'settings-safe');
    noErrors('safe area');
    await shot(page, 't232-settings-safe');
  });
} finally {
  await app.close();
}

finish();
