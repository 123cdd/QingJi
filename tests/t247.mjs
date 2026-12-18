// T-247 统计图表可用性收尾：每日支出 y 轴/摘要/键盘日期按钮、净资产大热区与不重叠月份标签、年度月份按钮、空分类预算唯一 CTA
import { suite, test, finish, assert, eq } from './harness.mjs';
import {
  launchApp, tap, text, noOverflow, tapTargets, shot, seedRecords, rec,
  shanghaiNow, shiftMonth, pad2, statTab, waitHash,
} from './e2e.mjs';

const now = shanghaiNow();
const prev = shiftMonth(now.year, now.month, -1);
const prev2 = shiftMonth(prev.year, prev.month, -1);
const dateIn = (ym, day) => `${ym.year}-${pad2(ym.month)}-${pad2(day)}`;
const days = new Date(now.year, now.month, 0).getDate();
const totalExpenseCents = 10150; // 12.50 + 89.00
const avgDailyCents = Math.round(totalExpenseCents / now.day);
const yuan = (cents) => (cents / 100).toFixed(2);

const SEED = [
  rec('t247-e1', 'expense', 1250, 'food', dateIn(now, 5), '午饭', '微信'),
  rec('t247-e2', 'expense', 8900, 'fun', dateIn(now, 15), '电影', '现金'),
  rec('t247-i1', 'income', 500000, 'salary', dateIn(now, 1), '工资', '银行卡'),
  rec('t247-p1', 'expense', 20000, 'food', dateIn(prev, 10), '上月', '微信'),
  rec('t247-p2', 'income', 600000, 'salary', dateIn(prev, 5), '上月工资', '银行卡'),
  rec('t247-q1', 'expense', 5000, 'food', dateIn(prev2, 3), '前月', '微信'),
];

const OVERLAP = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

async function monthMode(page) {
  const m = page.locator('[data-testid="stat-mode-month"]').first();
  if ((await m.getAttribute('aria-pressed')) !== 'true') {
    await m.tap();
    await page.waitForTimeout(160);
  }
  await page.waitForTimeout(60);
}

async function trendMonth(page) {
  await statTab(page, 'trend');
  await monthMode(page);
}

async function visibleNwLabels(page) {
  return page.locator('[data-testid="net-worth"] .nw-labels span').evaluateAll((els) => els
    .map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent || '').trim(),
        w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
        visible: r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.01,
      };
    })
    .filter((x) => x.visible));
}

const buttonRects = (page, selector) => page.locator(selector).evaluateAll((els) => els.map((el) => {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return {
    w: r.width, h: r.height, day: el.dataset.day, month: el.dataset.month,
    label: el.getAttribute('aria-label') || '', pressed: el.getAttribute('aria-pressed'),
    text: (el.textContent || '').trim(), testid: el.dataset.testid,
    visible: r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden',
  };
}));

suite('T-247', '统计图表可用性收尾');

const app = await launchApp();
try {
  const { page } = app;
  await seedRecords(page, SEED);
  await tap(page, 'tab-stats');
  await waitHash(page, '#/stats');

  await test('1', '每日支出：3 档 y 轴、摘要、常驻详情与 ≥44px 日期按钮，旧小柱不再是交互元素', async () => {
    await trendMonth(page);

    const ticks = await page.locator('[data-testid="daily-card"] [data-testid="daily-tick"]').evaluateAll((els) => els.map((el) => {
      const nums = (el.textContent || '').match(/\d+(?:\.\d+)?/g) || [];
      return Number(nums.join(''));
    }));
    eq(ticks.length, 3, 'daily y axis should have 3 ticks');
    const sorted = [...ticks].sort((a, b) => a - b);
    assert(sorted[0] === 0 && Math.abs(sorted[1] - 44.5) < 0.001 && Math.abs(sorted[2] - 89) < 0.001,
      `daily y ticks should be 0 / 44.50 / 89.00 (seed max 89.00), got ${JSON.stringify(ticks)}`);
    assert(await page.locator('[data-testid="daily-grid"] line').count() >= 3, 'daily grid should have at least 3 horizontal lines');

    const summary = await text(page, 'daily-summary');
    assert(summary.includes('最高') && /15\s*日/.test(summary) && summary.includes('89.00'), `daily summary highest: ${summary}`);
    assert(summary.includes('日均') && summary.includes(yuan(avgDailyCents)), `daily summary average should be ${yuan(avgDailyCents)}: ${summary}`);

    const pickLocator = page.locator('[data-testid="day-pick"]');
    const picks = await buttonRects(page, '[data-testid="day-pick"]');
    eq(picks.length, days, 'one large date button per day of the month');
    for (const b of picks) {
      assert(b.visible, `day-pick ${b.day} should be visible`);
      assert(b.w >= 44 && b.h >= 44, `day-pick ${b.day} should be ≥44×44, got ${b.w.toFixed(1)}×${b.h.toFixed(1)}`);
      assert(b.label.includes(`${b.day}日`), `day-pick ${b.day} aria-label should include the day: ${b.label}`);
      assert(b.pressed === 'false', `day-pick ${b.day} should start with aria-pressed=false`);
    }
    const day5Label = picks.find((b) => b.day === '5')?.label || '';
    const day15Label = picks.find((b) => b.day === '15')?.label || '';
    const day6Label = picks.find((b) => b.day === '6')?.label || '';
    assert(day5Label.includes('12.50'), `day 5 aria-label should include 12.50: ${day5Label}`);
    assert(day15Label.includes('89.00'), `day 15 aria-label should include 89.00: ${day15Label}`);
    assert(/没有支出|无支出/.test(day6Label), `day 6 aria-label should say no spending: ${day6Label}`);
    eq(await pickLocator.count(), days);

    const legacyInteractive = await page.locator('[data-testid="daily-card"] .bar').evaluateAll((els) => els.filter((el) => (
      el.hasAttribute('tabindex') || el.getAttribute('role') === 'button' || typeof el.onclick === 'function'
    )).length);
    eq(legacyInteractive, 0, 'old daily <g> bars must not stay interactive');
    eq(await page.locator('.daily-svg').first().getAttribute('role'), 'img', 'daily svg keeps role=img');

    const detail = page.locator('[data-testid="bar-value"]');
    assert(await detail.isVisible(), 'bar-value should be a fixed, always-visible detail card');
    const hint = (await detail.innerText()).trim();
    assert(/点按.*(日期|日)/.test(hint), `unselected detail should show a pick-date hint: ${hint}`);
    eq(await detail.getAttribute('role'), 'status');
    eq(await detail.getAttribute('aria-live'), 'polite');
  });

  await test('2', '点击/键盘选择与清除：日期按钮、固定详情卡、切页签重置', async () => {
    await trendMonth(page);
    const pick = (d) => page.locator(`[data-testid="day-pick"][data-day="${d}"]`).first();
    const detail = page.locator('[data-testid="bar-value"]');

    await pick(15).tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && el.textContent.includes('15日') && el.textContent.includes('89.00');
    });
    eq(await pick(15).getAttribute('aria-pressed'), 'true');
    eq(await page.locator('.bar.is-selected').count(), 1, 'exactly one selected bar');
    eq(await page.locator('.bar.is-selected').first().getAttribute('data-day'), '15');

    await pick(5).focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && el.textContent.includes('5日') && el.textContent.includes('12.50');
    });
    eq(await pick(5).getAttribute('aria-pressed'), 'true');
    eq(await pick(15).getAttribute('aria-pressed'), 'false');
    eq(await page.locator('.bar.is-selected').first().getAttribute('data-day'), '5');

    await pick(6).focus();
    await page.keyboard.press('Space');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && el.textContent.includes('6日') && /(没有支出|无支出)/.test(el.textContent);
    });
    eq(await pick(6).getAttribute('aria-pressed'), 'true');

    await page.locator('[data-testid="stats-hero"]').tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && /点按.*(日期|日)/.test(el.textContent) && !el.textContent.includes('6日');
    });
    eq(await pick(6).getAttribute('aria-pressed'), 'false');
    eq(await page.locator('.bar.is-selected').count(), 0, 'outside click clears the selected bar');
    assert(await detail.isVisible(), 'fixed detail card stays visible after clearing');

    await pick(15).tap();
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && el.textContent.includes('15日');
    });
    await statTab(page, 'category');
    await statTab(page, 'trend');
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="bar-value"]');
      return !!el && /点按.*(日期|日)/.test(el.textContent) && !el.textContent.includes('15日');
    });
    eq(await page.locator('.bar.is-selected').count(), 0, 'switching stat tab clears selected day');
  });

  await test('3', '净资产：12 个 ≥44px 月份按钮、键盘选择、SVG aria 与不重叠的可见标签', async () => {
    await monthMode(page);
    await statTab(page, 'asset');

    const months = await buttonRects(page, '[data-testid="nw-month"]');
    eq(months.length, 12, '12 net-worth month buttons');
    for (const b of months) {
      assert(b.visible, `nw-month ${b.month} should be visible`);
      assert(b.w >= 44 && b.h >= 44, `nw-month ${b.month} should be ≥44×44, got ${b.w.toFixed(1)}×${b.h.toFixed(1)}`);
      assert(/^\d{4}-\d{2}$/.test(b.month || ''), `nw-month data-month should be YYYY-MM: ${b.month}`);
      assert(b.label.includes('月') && b.label.includes('净资产'), `nw-month accessible name: ${b.label}`);
      assert(b.pressed === 'true' || b.pressed === 'false', `nw-month ${b.month} needs aria-pressed`);
    }
    const latest = page.locator(`[data-testid="nw-month"][data-month="${now.year}-${pad2(now.month)}"]`).first();
    assert((await latest.getAttribute('aria-pressed')) === 'true', 'latest month should be selected by default');

    const nwSvg = page.locator('[data-testid="net-worth-chart"]');
    eq(await nwSvg.getAttribute('role'), 'img');

    const labels0 = await visibleNwLabels(page);
    assert(labels0.length >= 1 && labels0.length <= 4, `visible net-worth labels should be 1..4, got ${labels0.length}`);
    for (let i = 0; i < labels0.length; i += 1) {
      for (let j = i + 1; j < labels0.length; j += 1) {
        assert(!OVERLAP(labels0[i], labels0[j]), `net-worth labels overlap: ${labels0[i].text} / ${labels0[j].text}`);
      }
    }

    const prevKey = `${prev.year}-${pad2(prev.month)}`;
    const prevBtn = page.locator(`[data-testid="nw-month"][data-month="${prevKey}"]`).first();
    await prevBtn.tap();
    await page.waitForFunction(() => {
      const svg = document.querySelector('[data-testid="net-worth-chart"]');
      return !!svg && /^\d{4}-\d{2}$/.test(document.querySelector('[data-testid="nw-month"][aria-pressed="true"]')?.dataset.month || '') && (svg.getAttribute('aria-label') || '').includes(`${Number((document.querySelector('[data-testid="nw-month"][aria-pressed="true"]')?.dataset.month || '').slice(5))}月`);
    });
    eq(await prevBtn.getAttribute('aria-pressed'), 'true');
    assert((await nwSvg.getAttribute('aria-label') || '').includes(`${prev.month}月`), 'chart aria-label should follow the selected month');
    const labels1 = await visibleNwLabels(page);
    assert(labels1.length >= 1 && labels1.length <= 4, `visible net-worth labels after select should be 1..4, got ${labels1.length}`);
    for (let i = 0; i < labels1.length; i += 1) {
      for (let j = i + 1; j < labels1.length; j += 1) {
        assert(!OVERLAP(labels1[i], labels1[j]), `net-worth labels overlap after select: ${labels1[i].text} / ${labels1[j].text}`);
      }
    }
    assert(labels1.some((l) => l.text.includes(`${prev.month}月`)), `selected month ${prev.month} should remain visible among labels`);

    const first = page.locator('[data-testid="nw-month"]').first();
    const firstKey = await first.getAttribute('data-month');
    await first.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const active = document.querySelector('[data-testid="nw-month"][aria-pressed="true"]');
      const svg = document.querySelector('[data-testid="net-worth-chart"]');
      return !!active && !!svg && (svg.getAttribute('aria-label') || '').includes(`${Number(active.dataset.month.slice(5))}月`);
    });
    eq(await first.getAttribute('aria-pressed'), 'true');

    const legacyInteractive = await page.locator('[data-testid="net-worth"] .nw-col').evaluateAll((els) => els.filter((el) => (
      el.hasAttribute('tabindex') || el.getAttribute('role') === 'button' || typeof el.onclick === 'function'
    )).length);
    eq(legacyInteractive, 0, 'old nw-col columns must not stay interactive');
    eq(firstKey, months[0]?.month, 'month buttons should keep chronological order');
  });

  await test('4', '年度图：12 个 ≥44px 月份按钮可用键盘跳到月模式，旧 year-bar 无交互', async () => {
    await statTab(page, 'trend');
    await monthMode(page);
    await tap(page, 'stat-mode-year');
    await page.waitForTimeout(180);
    await statTab(page, 'trend');

    const yearChart = page.locator('[data-testid="year-chart"]');
    assert(await yearChart.isVisible(), 'year chart should be visible');
    const months = await buttonRects(page, '[data-testid="year-month"]');
    eq(months.length, 12, '12 year month buttons');
    for (const b of months) {
      assert(b.visible, `year-month ${b.month} should be visible`);
      assert(b.w >= 44 && b.h >= 44, `year-month ${b.month} should be ≥44×44, got ${b.w.toFixed(1)}×${b.h.toFixed(1)}`);
      assert(b.label.includes(`${now.year}年`) && b.label.includes(`${b.month}月`), `year-month accessible name: ${b.label}`);
      assert(b.pressed === 'true' || b.pressed === 'false', `year-month ${b.month} needs aria-pressed`);
    }

    const legacyInteractive = await page.locator('[data-testid="year-chart"] .year-bar').evaluateAll((els) => els.filter((el) => (
      el.hasAttribute('tabindex') || el.getAttribute('role') === 'button' || typeof el.onclick === 'function'
    )).length);
    eq(legacyInteractive, 0, 'old year-bar <g> must not stay interactive');

    const target = now.month === 1 ? 2 : 1;
    const targetBtn = page.locator(`[data-testid="year-month"][data-month="${target}"]`).first();
    await targetBtn.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(180);
    eq(await page.locator('[data-testid="stat-mode-month"]').first().getAttribute('aria-pressed'), 'true', 'choosing a year month should return to month mode');
    assert((await text(page, 'month-label')).includes(`${target}月`), `month label should show ${target}月`);
  });

  await test('5', '分类预算空态：只有一个可见「设置预算」入口，提示不含「右上角」', async () => {
    await monthMode(page);
    await statTab(page, 'category');

    const cardText = await page.locator('[data-testid="cat-budgets"]').innerText();
    assert(!cardText.includes('右上角'), `empty budget hint must not point at a corner: ${cardText}`);

    const buttons = await page.locator('[data-testid="cat-budgets"] button').evaluateAll((els) => els
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
      })
      .map((el) => (el.textContent || '').trim()));
    const budgetCtas = buttons.filter((t) => t.includes('设置预算'));
    eq(budgetCtas.length, 1, `exactly one visible budget CTA, got ${JSON.stringify(budgetCtas)}`);
  });

  await test('6', '视觉与适配：390/320 视口统计趋势与资产页无溢出、可点控件 ≥44、无页面错误', async () => {
    await monthMode(page);
    await statTab(page, 'trend');
    await noOverflow(page, 't247 390 trend ');
    await tapTargets(page, 't247 390 trend ');
    await shot(page, 't247-daily-chart');
    await statTab(page, 'asset');
    await noOverflow(page, 't247 390 asset ');
    await tapTargets(page, 't247 390 asset ');
    app.noErrors('t247 390 ');

    const small = await launchApp({ viewport: { width: 320, height: 568 } });
    try {
      await seedRecords(small.page, SEED);
      await tap(small.page, 'tab-stats');
      await waitHash(small.page, '#/stats');
      await statTab(small.page, 'trend');
      await noOverflow(small.page, 't247 320 trend ');
      await tapTargets(small.page, 't247 320 trend ');
      await statTab(small.page, 'asset');
      await noOverflow(small.page, 't247 320 asset ');
      await tapTargets(small.page, 't247 320 asset ');
      await shot(small.page, 't247-320-asset');
      small.noErrors('t247 320 ');
    } finally {
      await small.close();
    }
  });
} finally {
  await app.close();
}

finish();
