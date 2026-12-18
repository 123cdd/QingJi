// T-238 统计页趋势页签收口：
//  - 每日支出横轴再收紧（1 / 10 的倍数 / 今天 / 月末，今天前后 3 天让位药丸，相邻标签不同时出现）；
//  - 每日柱固定详情卡（bar-value）不残留选中态：点其他区域、切换页签或切回后回到“点按日期”的初始提示。
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, statTab } from './e2e.mjs';

const now = shanghaiNow();
const pad = (n) => String(n).padStart(2, '0');
const d = (day) => `${now.year}-${pad(now.month)}-${pad(day)}`;
const SEED = [
  rec('r1', 'expense', 1250, 'food', d(5), '午饭', '微信'),
  rec('r2', 'expense', 8900, 'fun', d(15), '电影', '现金'),
];

suite('T-238', '趋势页签：横轴更稀疏 + 选择可复位（固定详情卡）');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');
  await statTab(page, 'trend');

  await test('1', '日号只标 1 / 10 的倍数 / 今天 / 月末，今天前后 3 天让位，总数 ≤ 6', async () => {
    const info = await page.locator('[data-testid="daily-bars"] .daily-days .daily-day').evaluateAll((els) => ({
      days: els.map((el, i) => ({ day: i + 1, text: (el.textContent || '').trim() })),
    }));
    const days = new Date(now.year, now.month, 0).getDate();
    eq(info.days.length, days, 'one cell per day');
    const shown = info.days.filter((x) => x.text !== '');
    assert(shown.length <= 6, `sparse day labels, got ${shown.length}: ${shown.map((x) => x.text).join(',')}`);
    assert(shown.some((x) => x.day === now.day && x.text === String(now.day)), 'today labelled');
    const cand = new Set([1, days, now.day]);
    for (let w = 10; w <= days; w += 10) cand.add(w);
    const expected = [];
    for (const w of [...cand].sort((a, b) => a - b)) {
      if (w !== now.day && Math.abs(w - now.day) <= 3) continue;
      if (expected.length && w - expected[expected.length - 1] < 2) continue;
      expected.push(w);
    }
    eq(shown.map((x) => x.day).join(','), expected.join(','), `labels: ${expected.join(',')}`);
  });

  await test('2', '星期行只跟随日号标注、逐格对齐且含星期字', async () => {
    const wd = await page.locator('[data-testid="daily-bars"] .daily-wday').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    const dayTexts = await page.locator('[data-testid="daily-bars"] .daily-days .daily-day').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    const nonEmpty = wd.filter((t) => t !== '');
    assert(nonEmpty.length <= 6, `sparse weekday labels, got ${nonEmpty.length}`);
    eq(nonEmpty.length, dayTexts.filter((t) => t !== '').length, 'weekday labels match day labels');
    assert(nonEmpty.some((t) => ['一', '二', '三', '四', '五', '六', '日'].includes(t)), 'weekday characters retained');
    eq(wd.length, dayTexts.length, 'weekday row still aligns one cell per day');
  });

  await test('3', '标签盒子互不重叠（星期行 / 日号行）', async () => {
    const overlaps = await page.evaluate(() => {
      const out = [];
      const groups = [...document.querySelectorAll('[data-testid="daily-bars"] .daily-labels')];
      for (const row of groups) {
        const items = [...row.children]
          .map((el) => ({ text: (el.textContent || '').trim(), r: el.getBoundingClientRect() }))
          .filter((x) => x.text !== '')
          .sort((a, b) => a.r.left - b.r.left);
        for (let i = 1; i < items.length; i += 1) {
          if (items[i].r.left < items[i - 1].r.right - 0.5) out.push(`${items[i - 1].text}|${items[i].text}`);
        }
      }
      return out;
    });
    eq(overlaps.join(','), '', 'no overlapping labels');
  });

  await test('4', '固定详情卡点选后：点柱外区域回到提示；切页签再切回不残留', async () => {
    const bar5 = page.locator('[data-testid="day-pick"][data-day="5"]').first();
    await bar5.tap();
    const v = await text(page, 'bar-value');
    assert(v.includes('5日') && v.includes('12.50'), `bar value: ${v}`);
    // 点柱图外（顶部 hero）→ 清除选择，固定详情卡回到提示
    await tap(page, 'stats-hero');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && /点按.*(日期|日)/.test(el.textContent || '') && !(el.textContent || '').includes('5日');
    }, null, { timeout: 3000 });
    eq(await page.locator('[data-testid="daily-bars"] .bar.is-selected').count(), 0, 'selection cleared');
    assert(await page.locator('[data-testid="bar-value"]').isVisible(), 'fixed detail card remains visible');
    // 再点一次日期按钮后切到分类再切回趋势 → 仍回到提示、无选中柱
    await bar5.tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && (el.textContent || '').includes('5日');
    }, null, { timeout: 3000 });
    await statTab(page, 'category');
    await statTab(page, 'trend');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && /点按.*(日期|日)/.test(el.textContent || '') && !(el.textContent || '').includes('5日');
    }, null, { timeout: 3000 });
    eq(await page.locator('[data-testid="daily-bars"] .bar.is-selected').count(), 0, 'selection cleared after tab switch');
  });

  await test('5', '安卓适配：无横向溢出、可点控件 ≥44、无控制台错误；截图', async () => {
    await noOverflow(page, 'trend tooltip');
    await tapTargets(page, 'trend tooltip');
    app.noErrors('trend tooltip');
    await shot(page, 't238-trend');
  });
} finally {
  await app.close();
}

finish();
