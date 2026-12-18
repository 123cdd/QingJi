// T-248 帮助说明口径修正（真机冒烟发现）：首页本月已记含全部记录，明细/统计头卡只统计支出；
// 合并导入按记录 id 合并并更新同 id 记录，替换导入先预览再覆盖。
import { suite, test, finish, assert } from './harness.mjs';
import { launchApp, tap, settingsTab } from './e2e.mjs';

suite('T-248 帮助口径');

{
  const app = await launchApp();
  try {
    const page = app.page;
    await test('1', '帮助说明：笔数口径与导入合并/替换语义准确', async () => {
      await tap(page, 'tab-settings');
      await settingsTab(page, 'about');
      await tap(page, 'help-open');
      const sheet = page.locator('[data-testid="help-sheet"]');
      await sheet.waitFor({ state: 'visible', timeout: 5000 });
      const content = (await sheet.innerText()).replace(/\s+/g, ' ');

      assert(!/首页、明细和概览里的笔数按记录条数统计/.test(content), '帮助仍包含旧的错误笔数口径');
      const countStart = content.indexOf('记账笔数怎么算');
      const importStart = content.indexOf('数据导入：合并与替换');
      assert(countStart >= 0 && importStart > countStart, '帮助缺少记账笔数或导入章节');
      const countSection = content.slice(countStart, importStart);
      assert(/首页[^。]*本月已记[^。]*(记录条数|记录数)/.test(countSection), `帮助未说明首页本月已记按全部记录统计：${countSection}`);
      assert(/各算 ?1 ?笔/.test(countSection), `帮助未说明支出、收入、转账各算 1 笔：${countSection}`);
      assert(/转账[^。]*(注明|额外)/.test(countSection), `帮助未说明有转账时会注明转账笔数：${countSection}`);
      assert(/明细[^。]*统计[^。]*只统计支出/.test(countSection), `帮助未说明明细与统计头卡只统计支出：${countSection}`);
      assert(/收入[与和、]?转账[^。]*(不计入|不计|不算)/.test(countSection), `帮助未说明收入与转账不计入头卡笔数：${countSection}`);

      const importSection = content.slice(importStart, content.indexOf('应用锁 PIN 忘记怎么办'));
      assert(!/合并模式会把导入的记录追加到现有数据后面/.test(content), '帮助仍包含旧的合并导入描述');
      assert(/合并模式[^。]*按记录\s*id\s*合并/i.test(importSection), `帮助未说明合并模式按记录 id 合并：${importSection}`);
      assert(/同\s*id[^。]*(更新|覆盖)/i.test(importSection), `帮助未说明同 id 记录会被更新：${importSection}`);
      assert(/替换模式[^。]*预览[^。]*覆盖/.test(importSection), `帮助未说明替换模式先预览再覆盖：${importSection}`);

      await tap(page, 'help-close');
      await sheet.waitFor({ state: 'detached', timeout: 5000 });
      app.noErrors('t248 ');
    });
  } finally {
    await app.close();
  }
}

finish();
