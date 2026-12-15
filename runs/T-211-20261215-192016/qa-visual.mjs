// T-211 视觉 QA（临时脚本，不属于测试套件）：四个页面浅/深色截图 + 动效/图标运行时检查
import { launchApp, shot, seedRecords, rec, shanghaiNow, tapTargets, noOverflow, waitHash } from '../../tests/e2e.mjs';

const now = shanghaiNow();
const d = (day) => `${now.monthKey}-${String(day).padStart(2, '0')}`;
const records = [
  rec('r1', 'expense', 3250, 'food', d(3), '午饭', '微信'),
  rec('r2', 'expense', 1200, 'transport', d(5), '地铁', '现金'),
  rec('r3', 'expense', 29900, 'shopping', d(7), '鞋子', '支付宝'),
  rec('r4', 'income', 800000, 'salary', d(1), '工资', '银行卡'),
  rec('r5', 'expense', 8800, 'edu', d(10), '书', ''),
];
const problems = [];
const check = (ok, msg) => { if (!ok) problems.push(msg); };
const EMOJI = /\p{Extended_Pictographic}/u;

async function run(colorScheme) {
  const app = await launchApp({ colorScheme });
  const { page } = app;
  await seedRecords(page, records);
  const suffix = colorScheme === 'dark' ? '-dark' : '';
  for (const [tab, hash] of [['tab-add', '#/add'], ['tab-list', '#/list'], ['tab-stats', '#/stats'], ['tab-settings', '#/settings']]) {
    await page.locator(`[data-testid="${tab}"]`).tap();
    await waitHash(page, hash);
    await page.waitForTimeout(400);
    await shot(page, `qa-t211${suffix}-${hash.slice(2)}`);
    await tapTargets(page, `${colorScheme} ${hash} `);
    await noOverflow(page, `${colorScheme} ${hash} `);
    const pageInfo = await page.evaluate((EMOJI_SRC) => {
      const re = new RegExp(EMOJI_SRC, 'u');
      const v = document.getElementById('view');
      const icons = [...v.querySelectorAll('.category-icon')];
      return {
        emoji: re.test(v.innerText),
        optionsWithEmoji: [...v.querySelectorAll('select option')].filter((o) => re.test(o.textContent)).length,
        circles: icons.length,
        svgCircles: icons.filter((e) => e.querySelector('svg.icon')).length,
        iconColors: icons.slice(0, 3).map((e) => getComputedStyle(e).color),
      };
    }, EMOJI.source);
    console.log(colorScheme, hash, JSON.stringify(pageInfo));
    check(!pageInfo.emoji, `${colorScheme} ${hash}: 正文含 emoji`);
    check(pageInfo.optionsWithEmoji === 0, `${colorScheme} ${hash}: option 文本含 emoji`);
    check(pageInfo.svgCircles === pageInfo.circles, `${colorScheme} ${hash}: 分类图标圆 ${pageInfo.svgCircles}/${pageInfo.circles} 为 SVG`);
  }
  // 图标 / emoji 检查
  const info = await page.evaluate((EMOJI_SRC) => {
    const re = new RegExp(EMOJI_SRC, 'u');
    const tabbar = document.querySelector('[data-testid="tabbar"]');
    const svgCount = (sel) => document.querySelectorAll(sel).length;
    return {
      tabbarEmoji: re.test(tabbar.innerText),
      tabIcons: svgCount('[data-testid="tabbar"] .tab-icon svg.icon'),
      settingsCatIcons: svgCount('[data-testid="settings-view"] .cat-icon svg.icon, .cat-icon svg.icon'),
      settingsEmoji: re.test(document.querySelector('#view').innerText),
      catIconColors: [...document.querySelectorAll('.cat-icon')].slice(0, 3).map((el) => getComputedStyle(el).color),
      viewAnim: getComputedStyle(document.getElementById('view')).animationName,
      viewDuration: getComputedStyle(document.getElementById('view')).animationDuration,
      tokens: (() => { const cs = getComputedStyle(document.documentElement); return { bg: cs.getPropertyValue('--bg').trim(), ease: cs.getPropertyValue('--ease').trim(), dur: cs.getPropertyValue('--dur').trim(), glass: cs.getPropertyValue('--glass').trim() }; })(),
    };
  }, EMOJI.source);
  console.log(colorScheme, JSON.stringify(info));
  check(!info.tabbarEmoji, `${colorScheme}: tabbar 含 emoji`);
  check(info.tabIcons === 4, `${colorScheme}: tab 图标数 ${info.tabIcons} != 4`);
  check(info.settingsCatIcons >= 14, `${colorScheme}: 设置页分类 SVG 图标 ${info.settingsCatIcons} < 14`);
  check(!info.settingsEmoji, `${colorScheme}: 设置页仍有 emoji 文本`);
  check(info.viewAnim === 'view-in', `${colorScheme}: #view animationName=${info.viewAnim}`);
  app.noErrors(`${colorScheme} `);

  // 回到记一笔页：检查按下反馈与分类网格
  await page.locator('[data-testid="tab-add"]').tap();
  await waitHash(page, '#/add');
  await page.waitForTimeout(400);
  const cats = await page.evaluate((EMOJI_SRC) => {
    const re = new RegExp(EMOJI_SRC, 'u');
    const els = [...document.querySelectorAll('[data-testid="category"]')];
    return { count: els.length, emoji: els.some((e) => re.test(e.textContent)), svgs: els.filter((e) => e.querySelector('svg.icon')).length, cols: getComputedStyle(els[0].parentElement).gridTemplateColumns, sizes: els.slice(0, 5).map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)}`; }) };
  }, EMOJI.source);
  console.log('categories', JSON.stringify(cats));
  check(!cats.emoji, `${colorScheme}: 分类网格含 emoji`);
  check(cats.svgs === cats.count, `${colorScheme}: 分类 SVG 数量不符`);
  check(cats.cols.split(' ').length === 5, `${colorScheme}: 分类列数 ${cats.cols}`);
  // 按下保存按钮：读取 :active 时的 transform 与尺寸
  const save = page.locator('[data-testid="save"]');
  await save.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(200);
  const box = await save.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(250);
  const pressed = await page.evaluate(() => { const el = document.querySelector('[data-testid="save"]'); const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { transform: cs.transform, transition: cs.transitionProperty, w: r.width, h: r.height }; });
  await page.mouse.up();
  console.log('pressed', JSON.stringify(pressed));
  check(pressed.transform.includes('0.96'), `${colorScheme}: 按下时 transform=${pressed.transform}`);
  check(pressed.transition.includes('transform'), `${colorScheme}: transition 不含 transform: ${pressed.transition}`);
  check(pressed.w >= 44 && pressed.h >= 44, `${colorScheme}: 按下时尺寸 ${pressed.w}x${pressed.h} < 44`);
  // 收入分类
  await page.locator('[data-testid="kind-income"]').tap();
  await page.waitForTimeout(200);
  const income = await page.evaluate(() => [...document.querySelectorAll('[data-testid="category"]')].map((e) => e.querySelector('svg.icon') ? 'svg' : e.textContent));
  check(income.every((v) => v === 'svg'), `${colorScheme}: 收入分类有非 SVG 图标 ${JSON.stringify(income)}`);
  await shot(page, `qa-t211${suffix}-income`);
  await app.close();
}

await run('light');
await run('dark');
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'QA OK: no problems found');
process.exit(problems.length ? 1 : 0);
