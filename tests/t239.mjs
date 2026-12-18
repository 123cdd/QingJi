// T-239 UI 小巧思：问候时段徽章 + 顶部柔光、底部导航选中弹跳与小圆点、空态星点闪烁、
// 统计页「今天」呼吸光晕、设置页水印柔闪；全部为装饰性动效，不影响可读性/布局/点击，安卓适配不变。
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, statTab, settingsTab } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [
  rec('r1', 'expense', 1250, 'food', now.date, '午饭', '微信'),
  rec('r2', 'income', 500000, 'salary', now.date, '工资', '银行卡'),
];

// 与 js/views/home.js 的时段映射保持一致：5–8 早上好 / 8–11 上午好 / 11–13 中午好 / 13–18 下午好 / 18–23 晚上好 / 其他 夜深了
function periodOf(hour) {
  if (hour >= 5 && hour < 8) return { greeting: '早上好', period: 'morning', icon: 'sun' };
  if (hour >= 8 && hour < 11) return { greeting: '上午好', period: 'forenoon', icon: 'sun' };
  if (hour >= 11 && hour < 13) return { greeting: '中午好', period: 'noon', icon: 'sun' };
  if (hour >= 13 && hour < 18) return { greeting: '下午好', period: 'afternoon', icon: 'sun' };
  if (hour >= 18 && hour < 23) return { greeting: '晚上好', period: 'evening', icon: 'moon' };
  return { greeting: '夜深了', period: 'night', icon: 'moon' };
}

suite('T-239', 'UI 小巧思');

const app = await launchApp();
try {
  const { page } = app;

  await test('1', '首页问候：按时段显示小徽章（太阳/月亮），h1 文字仍只有问候语；页头有柔光装饰', async () => {
    const hour = await page.evaluate(() => new Date().getHours());
    const expect = periodOf(hour);
    const info = await page.evaluate(() => {
      const g = document.querySelector('[data-testid="home-greeting"]');
      const icon = g && g.querySelector('.home-greeting-icon');
      const header = document.querySelector('.home-header');
      const before = header ? getComputedStyle(header, '::before') : null;
      return {
        greeting: g ? (g.textContent || '').trim() : '',
        period: g ? g.dataset.period : '',
        headerPeriod: header ? header.dataset.period : '',
        hasIcon: !!icon,
        iconName: icon ? icon.dataset.icon : '',
        svg: icon ? icon.querySelectorAll('svg').length : 0,
        ariaHidden: icon ? icon.getAttribute('aria-hidden') : '',
        iconAnim: icon ? getComputedStyle(icon).animationName : '',
        beforeContent: before ? before.content : '',
        beforeBg: before ? before.backgroundImage : '',
        beforeAnim: before ? before.animationName : '',
      };
    });
    eq(info.greeting, expect.greeting, 'greeting text');
    eq(info.period, expect.period, 'greeting period');
    eq(info.headerPeriod, expect.period, 'header period');
    eq(info.hasIcon, true, 'greeting icon element');
    eq(info.iconName, expect.icon, 'greeting icon name');
    eq(info.svg, 1, 'one svg in icon badge');
    eq(info.ariaHidden, 'true', 'icon aria-hidden');
    assert(info.iconAnim.includes('home-icon-float'), `icon animation: ${info.iconAnim}`);
    assert(info.beforeContent !== 'none', `header ::before content: ${info.beforeContent}`);
    assert(info.beforeBg.includes('radial-gradient'), `header ::before glow: ${info.beforeBg}`);
    assert(info.beforeAnim.includes('home-ambient'), `header ::before animation: ${info.beforeAnim}`);
  });

  await test('2', '空态：empty-art 带两枚闪烁小星点（::before / ::after），不遮挡按钮', async () => {
    await page.locator('[data-testid="home-empty"]').waitFor({ state: 'visible' });
    const info = await page.evaluate(() => {
      const art = document.querySelector('.home-empty .empty-art');
      const b = getComputedStyle(art, '::before');
      const a = getComputedStyle(art, '::after');
      const btn = document.querySelector('[data-testid="home-empty-add"]').getBoundingClientRect();
      const artRect = art.getBoundingClientRect();
      return {
        bContent: b.content,
        aContent: a.content,
        bAnim: b.animationName,
        aAnim: a.animationName,
        bSize: [parseFloat(b.width), parseFloat(b.height)].join('x'),
        aSize: [parseFloat(a.width), parseFloat(a.height)].join('x'),
        bPos: b.position,
        bBg: b.backgroundColor,
        overlap: !(btn.top >= artRect.bottom - 1),
      };
    });
    assert(info.bContent !== 'none', `::before content: ${info.bContent}`);
    assert(info.aContent !== 'none', `::after content: ${info.aContent}`);
    assert(info.bAnim.includes('empty-twinkle'), `::before animation: ${info.bAnim}`);
    assert(info.aAnim.includes('empty-twinkle'), `::after animation: ${info.aAnim}`);
    eq(info.bSize, '6x6', '::before size');
    eq(info.aSize, '4x4', '::after size');
    eq(info.bPos, 'absolute', '::before positioned');
    assert(info.bBg !== 'rgba(0, 0, 0, 0)' && info.bBg !== 'transparent', `::before background: ${info.bBg}`);
    eq(info.overlap, false, 'empty action button below art, not overlapped');
    await shot(page, 't239-home-empty');
  });

  await test('3', '底部导航：选中 Tab 图标弹跳一次，文字后带小圆点；未选中无圆点', async () => {
    const read = () => page.evaluate(() => {
      const active = document.querySelector('.tab.active');
      const icon = active && active.querySelector('.tab-icon');
      const label = active && active.querySelector('.tab-label');
      const dot = label ? getComputedStyle(label, '::after') : null;
      const inactive = document.querySelector('.tab:not(.active) .tab-label');
      const idleDot = inactive ? getComputedStyle(inactive, '::after') : null;
      return {
        testid: active ? active.dataset.testid : '',
        iconAnim: icon ? getComputedStyle(icon).animationName : '',
        dotContent: dot ? dot.content : '',
        dotSize: dot ? [parseFloat(dot.width), parseFloat(dot.height)].join('x') : '',
        dotBg: dot ? dot.backgroundColor : '',
        idleContent: idleDot ? idleDot.content : '',
      };
    });
    let cur = await read();
    eq(cur.testid, 'tab-home', 'home tab active');
    assert(cur.iconAnim.includes('tab-bounce'), `active icon animation: ${cur.iconAnim}`);
    assert(cur.dotContent !== 'none', `active tab dot content: ${cur.dotContent}`);
    eq(cur.dotSize, '4x4', 'active tab dot size');
    assert(cur.dotBg !== 'rgba(0, 0, 0, 0)' && cur.dotBg !== 'transparent', `active tab dot color: ${cur.dotBg}`);
    eq(cur.idleContent, 'none', 'inactive tab has no dot');
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    cur = await read();
    eq(cur.testid, 'tab-list', 'list tab active');
    assert(cur.iconAnim.includes('tab-bounce'), `list tab icon animation: ${cur.iconAnim}`);
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
  });

  await test('4', '有数据首页：装饰正常，最近记录/快捷操作仍可用', async () => {
    await seedRecords(page, SEED);
    await page.locator('[data-testid="home-month"]').waitFor({ state: 'visible' });
    eq(await page.locator('[data-testid="home-empty"]').count(), 0, 'empty state gone');
    eq(await page.locator('.home-greeting-icon svg').count(), 1, 'greeting icon still present');
    assert((await text(page, 'home-month-expense')).includes('12.50'), `expense: ${await text(page, 'home-month-expense')}`);
    assert((await page.locator('[data-testid="home-recent"]').innerText()).includes('午饭'), 'recent record kept');
    await shot(page, 't239-home');
  });

  await test('5', '统计页：趋势图的「今天」药丸有呼吸光晕（today-pulse）', async () => {
    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    await statTab(page, 'trend');
    await page.locator('.daily-day.is-today').waitFor({ state: 'visible' });
    const info = await page.evaluate(() => {
      const el = document.querySelector('.daily-day.is-today');
      const cs = getComputedStyle(el);
      return { anim: cs.animationName, radius: cs.borderRadius, count: document.querySelectorAll('.daily-day.is-today').length };
    });
    eq(info.count, 1, 'one today pill');
    assert(info.anim.includes('today-pulse'), `today animation: ${info.anim}`);
    await shot(page, 't239-stats-trend');
  });

  await test('6', '关于页：头卡水印星标柔闪（settings-twinkle），不影响品牌文字', async () => {
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'about');
    await page.locator('.settings-hero-mark .icon').first().waitFor({ state: 'visible' });
    const info = await page.evaluate(() => {
      const mark = document.querySelector('.settings-hero-mark .icon');
      const brand = document.querySelector('.settings-brand-name');
      return {
        anim: mark ? getComputedStyle(mark).animationName : '',
        brand: brand ? (brand.textContent || '').trim() : '',
      };
    });
    assert(info.anim.includes('settings-twinkle'), `settings mark animation: ${info.anim}`);
    eq(info.brand, '轻记', 'brand name');
    await shot(page, 't239-settings');
  });

  await test('7', '安卓适配：各页无横向溢出、可点控件 ≥44px、无控制台错误', async () => {
    await tap(page, 'tab-home');
    await waitHash(page, '#/');
    await noOverflow(page, 't239 home');
    await tapTargets(page, 't239 home');
    await tap(page, 'tab-stats');
    await waitHash(page, '#/stats');
    await noOverflow(page, 't239 stats');
    await tapTargets(page, 't239 stats');
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await noOverflow(page, 't239 settings');
    await tapTargets(page, 't239 settings');
    app.noErrors('t239');
  });
} finally {
  await app.close();
}

finish();
