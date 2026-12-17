// T-237 每日支出柱横轴标签疏散：星期行与日号只标注少数日期（1、5、10…与今天），
// 相邻标签不挤在一起（如 30 / 31 不同时出现），标签盒子互不重叠。
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, waitHash, statTab } from './e2e.mjs';

const now = shanghaiNow();
const pad = (n) => String(n).padStart(2, '0');
const d = (day) => `${now.year}-${pad(now.month)}-${pad(day)}`;
const SEED = [
  rec('r1', 'expense', 1250, 'food', d(5), '午饭', '微信'),
  rec('r2', 'expense', 8900, 'fun', d(15), '电影', '现金'),
];

suite('T-237', '每日支出横轴标签疏散');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');
  await statTab(page, 'trend');

  await test('1', '日号标签稀疏：只保留 1/5/10/…/今天，总数 ≤ 9，且没有相邻两天的标签同时出现', async () => {
    const info = await page.locator('[data-testid="daily-bars"] .daily-days .daily-day').evaluateAll((els) => ({
      days: els.map((el, i) => ({ day: i + 1, text: (el.textContent || '').trim() })),
    }));
    const days = new Date(now.year, now.month, 0).getDate();
    eq(info.days.length, days, 'one cell per day');
    const shown = info.days.filter((x) => x.text !== '');
    assert(shown.length <= 9, `sparse day labels, got ${shown.length}: ${shown.map((x) => x.text).join(',')}`);
    assert(shown.some((x) => x.day === now.day), 'today labelled');
    for (let i = 1; i < shown.length; i += 1) {
      assert(shown[i].day - shown[i - 1].day >= 2, `adjacent labels: ${shown[i - 1].text}/${shown[i].text}`);
    }
    // 今天的前后一天让位给药丸标签：今天是 2/4/6/… 日时，1 或 5 的倍数会被跳过，这是既定行为
    const wanted = [1, 5, 10, 15, 20, 25].filter((x) => x <= days && x !== now.day && Math.abs(x - now.day) !== 1);
    for (const w of wanted) {
      assert(shown.some((x) => x.day === w && x.text === String(w)), `day ${w} label missing`);
    }
  });

  await test('2', '星期行只跟随日号标注（不再是 31 个星期字挤成一排），仍含星期文字', async () => {
    const wd = await page.locator('[data-testid="daily-bars"] .daily-wday').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    const dayTexts = await page.locator('[data-testid="daily-bars"] .daily-days .daily-day').evaluateAll((els) => els.map((el) => (el.textContent || '').trim()));
    const shownDay = dayTexts.filter((t) => t !== '').length;
    const nonEmpty = wd.filter((t) => t !== '');
    assert(nonEmpty.length <= 9, `sparse weekday labels, got ${nonEmpty.length}`);
    eq(nonEmpty.length, shownDay, 'weekday labels match day labels');
    assert(nonEmpty.some((t) => ['一', '二', '三', '四', '五', '六', '日'].includes(t)), 'weekday characters retained');
    eq(wd.length, dayTexts.length, 'weekday row still aligns one cell per day');
  });

  await test('3', '标签盒子互不重叠（星期行 / 日号行 / 今天药丸不压住相邻文字）', async () => {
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

  await test('4', '标签变化不影响点按柱子：点 5 日柱子仍显示 5日 · 12.50', async () => {
    await page.locator('[data-testid="daily-bars"] [data-testid="bar"][data-day="5"]').first().tap();
    const v = await text(page, 'bar-value');
    assert(v.includes('5日') && v.includes('12.50'), `bar value: ${v}`);
  });

  await test('5', '安卓适配：无横向溢出、可点控件 ≥44、无控制台错误；截图', async () => {
    await noOverflow(page, 'daily labels');
    await tapTargets(page, 'daily labels');
    app.noErrors('daily labels');
    await shot(page, 't237-daily-labels');
  });
} finally {
  await app.close();
}

finish();
