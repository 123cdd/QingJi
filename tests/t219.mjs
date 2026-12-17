// T-219 图标优化：从 iconfont.cn（阿里矢量图标库）抓取线性图标，替换 js/icons.js 的图形，API 与名称保持不变
import { suite, test, finish, assert, eq, read, exists } from './harness.mjs';
import { launchApp, shot, noOverflow } from './e2e.mjs';
import * as icons from '../js/icons.js';

const CRITICAL = 'add,list,stats,settings,food,transport,shopping,house,fun,medical,edu,phone,gift,pet,travel,digital,clothes,other,salary,bonus,invest,redpacket,parttime,other-income,backspace,calendar,search,filter,chevron-left,chevron-right,chevron-down,close,check,trash,pencil,download,upload,moon,sun,wallet,cash,wechat,alipay,card,plus,minus,info,budget,category,palette,database,sparkles,receipt,chart,sort,exclamation,empty-box,repeat,arrow-up,arrow-down'.split(',');

suite('T-219', '图标优化：iconfont 线性图标集');

await test('1', '图标 API 与名称不变：60 个既有名称全部存在且都能渲染出 <svg>', async () => {
  for (const n of CRITICAL) {
    assert(icons.hasIcon(n), `missing icon: ${n}`);
    const s = icons.icon(n, { size: 24 });
    assert(/^<svg[\s\S]*<\/svg>$/.test(s), `${n} renders svg`);
    assert(/<path/.test(s), `${n} has <path>`);
  }
  assert(icons.ICON_NAMES.length >= 60, `icon count ${icons.ICON_NAMES.length}`);
});

await test('2', '每个图标：currentColor 填充、无硬编码颜色、无 iconfont 残留属性（class="icon" / style= / p-id）、体积 < 6KB', async () => {
  for (const n of icons.ICON_NAMES) {
    const s = icons.icon(n);
    assert(/fill="currentColor"/.test(s), `${n} uses currentColor`);
    assert(!/fill="#[0-9a-fA-F]{3,8}"/.test(s), `${n} hard-coded fill color`);
    assert(!/p-id=|style=/.test(s), `${n} leftover iconfont attributes`);
    assert(!/\p{Extended_Pictographic}/u.test(s), `${n} emoji`);
    assert(s.length < 6000, `${n} too heavy: ${s.length} bytes`);
  }
});

await test('3', '来源留证：icons/SOURCES.md 每个图标一行（名称 | iconfont id | 作者 | 关键词），抓取脚本 icons/fetch-iconfont.mjs 存在', async () => {
  assert(exists('icons/fetch-iconfont.mjs'), 'icons/fetch-iconfont.mjs');
  const src = await read('icons/SOURCES.md');
  for (const n of CRITICAL) assert(new RegExp(`^\\|\\s*${n}\\s*\\|`, 'm').test(src), `SOURCES.md has row for ${n}`);
  const rows = src.split('\n').filter((l) => /^\|\s*[a-z-]+\s*\|\s*\d+\s*\|/.test(l));
  assert(rows.length >= 60, `SOURCES.md rows with iconfont id: ${rows.length}`);
});

await test('4', 'icons/preview.html 网格：每个图标一格（名称 + svg），无溢出，浅/深色截图留证', async () => {
  const app = await launchApp({ url: '/icons/preview.html' });
  try {
    const { page } = app;
    await page.locator('.icon-cell').first().waitFor();
    const cells = page.locator('.icon-cell');
    const n = await cells.count();
    assert(n >= 60, `cells ${n}`);
    eq(await page.locator('.icon-cell[data-name] svg').count(), n, 'every cell has svg');
    eq(await page.locator('.icon-cell[data-name] svg path').count() >= n, true, 'every svg has path');
    await noOverflow(page, 'preview');
    await shot(page, 't219-icons-light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(200);
    await shot(page, 't219-icons-dark');
    app.noErrors('preview: ');
  } finally {
    await app.close();
  }
});

await test('5', '应用内回归：设置页图标选择器全部 svg、底栏五个 tab svg、记一笔页分类网格 svg，截图留证', async () => {
  const app = await launchApp();
  try {
    const { page } = app;
    eq(await page.locator('[data-testid="tab-home"] svg, [data-testid="tab-add"] svg, [data-testid="tab-list"] svg, [data-testid="tab-stats"] svg, [data-testid="tab-settings"] svg').count(), 5, 'tab icons');
    // T-229 起启动落在首页：本用例要看记一笔页的分类网格
    await page.evaluate(() => { location.hash = '#/add'; });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="category"] svg').length >= 10, null, { timeout: 5000 });
    eq(await page.locator('[data-testid="category"] svg').count() >= 10, true, 'category icons on add page');
    await shot(page, 't219-add');
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.locator('[data-testid="cat-add"]').tap();
    await page.locator('[data-testid="icon-picker"]').first().waitFor();
    await page.waitForTimeout(1200);
    const opts = page.locator('[data-testid="icon-option"]');
    eq(await page.locator('[data-testid="icon-option"] svg').count(), await opts.count(), 'picker icons');
    await page.locator('[data-testid="icon-picker"]').scrollIntoViewIfNeeded();
    await shot(page, 't219-picker');
    app.noErrors('app: ');
  } finally {
    await app.close();
  }
});

finish();
