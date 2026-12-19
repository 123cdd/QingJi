// T-256 首页弹性额度卡：更多天气展示、口语化文案、首屏显眼位置。
// 契约：
//   - 卡片 [data-testid="home-tip"] 位于首页问候之后、月概览 [data-testid="home-month"] 之前；
//     卡片风格随天气变化：data-weather=clear/cloudy/rain/snow/fog/storm，背景为渐变；
//     无天气时不显示 chip，仍有默认渐变。金额 [data-testid="home-tip-amount"] 单独展示，字号 ≥36px。
//   - 天气 chip [data-testid="home-tip-weather"] 显示 WMO 标签并带 SVG 图标（无天气时无 chip）。
//   - js/weather.js 导出 weatherInfoForCode(code) -> {label,tone,lead}；
//     完整映射：0 晴/clear，1 晴间多云/clear，2 多云/cloudy，3 阴/cloudy，
//     45,48 雾/fog；51,53,55 毛毛雨/rain；56,57 冻毛毛雨/rain；
//     61 小雨/rain，63 中雨/rain，65 大雨/rain，66,67 冻雨/rain；
//     71 小雪/snow，73 中雪/snow，75 大雪/snow，77 米雪/snow；
//     80,81,82 阵雨/rain；85,86 阵雪/snow；95,96,99 雷阵雨/storm；未知/null/非法输入为空串字段。
//     对应 lead：0/1 今天天气不错，2 今天多云，3 今天天有点阴，45/48 今天有雾，
//     51/53/55 今天有毛毛雨，56/57 今天有冻毛毛雨，61/63/65 今天有小雨/中雨/大雨，
//     66/67 今天有冻雨，71/73/75 今天有小雪/中雪/大雪，77 今天有米雪，
//     80/81/82 今天有阵雨，85/86 今天有阵雪，95/96/99 今天可能有雷阵雨。
//   - buildTipCopy({tipCents,percent,weatherCode,currency}) 不再包含金额/“今日建议”：
//     `${lead ? lead + '，' : ''}${p>0?'手头可以松快些':p<0?'花销收着点':'照常安排就好'}：` +
//     `${p>0?`比平时多${p}%`:p<0?`比平时少${-p}%`:'和平时一样'}。`
//     卡片另显示 `.home-tip-diff`（平时一天 ¥base）与 `.home-tip-week`（本周还有 N 天，照平时算约 ¥total）。
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, noOverflow, tapTargets, text } from './e2e.mjs';

suite('T-256', '首页弹性额度卡：天气氛围、口语化文案与首屏位置');

const NOW = '2026-01-09T09:00:00+08:00';
const TODAY = '2026-01-09';
const norm = (s) => String(s).replace(/\s+/g, '').replace(/％/g, '%');

const WMO = [
  [0, '晴', 'clear', '今天天气不错'],
  [1, '晴间多云', 'clear', '今天天气不错'],
  [2, '多云', 'cloudy', '今天多云'],
  [3, '阴', 'cloudy', '今天天有点阴'],
  [45, '雾', 'fog', '今天有雾'],
  [48, '雾', 'fog', '今天有雾'],
  [51, '毛毛雨', 'rain', '今天有毛毛雨'],
  [53, '毛毛雨', 'rain', '今天有毛毛雨'],
  [55, '毛毛雨', 'rain', '今天有毛毛雨'],
  [56, '冻毛毛雨', 'rain', '今天有冻毛毛雨'],
  [57, '冻毛毛雨', 'rain', '今天有冻毛毛雨'],
  [61, '小雨', 'rain', '今天有小雨'],
  [63, '中雨', 'rain', '今天有中雨'],
  [65, '大雨', 'rain', '今天有大雨'],
  [66, '冻雨', 'rain', '今天有冻雨'],
  [67, '冻雨', 'rain', '今天有冻雨'],
  [71, '小雪', 'snow', '今天有小雪'],
  [73, '中雪', 'snow', '今天有中雪'],
  [75, '大雪', 'snow', '今天有大雪'],
  [77, '米雪', 'snow', '今天有米雪'],
  [80, '阵雨', 'rain', '今天有阵雨'],
  [81, '阵雨', 'rain', '今天有阵雨'],
  [82, '阵雨', 'rain', '今天有阵雨'],
  [85, '阵雪', 'snow', '今天有阵雪'],
  [86, '阵雪', 'snow', '今天有阵雪'],
  [95, '雷阵雨', 'storm', '今天可能有雷阵雨'],
  [96, '雷阵雨', 'storm', '今天可能有雷阵雨'],
  [99, '雷阵雨', 'storm', '今天可能有雷阵雨'],
];

async function seedHome(page, { code = 55, weather = true } = {}) {
  await page.evaluate(async ({ today, code, weather }) => {
    const { createStore } = await import('/js/store.js');
    const s = createStore(localStorage);
    await s.setBudget('2026-01', 100000);
    await s.setTipSettings({ enabled: true, weather, notify: false });
    if (weather) {
      localStorage.setItem('qingji.weather.v1', JSON.stringify({
        date: today, status: 'ok', latitude: 31.23, longitude: 121.48, weatherCode: code,
      }));
    } else {
      localStorage.removeItem('qingji.weather.v1');
    }
  }, { today: TODAY, code, weather });
}

async function waitTip(page, withWeather = true) {
  await page.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
  if (withWeather) await page.locator('[data-testid="home-tip-weather"]').waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(650);
}

async function cardLook(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-testid="home-tip"]');
    const amount = document.querySelector('[data-testid="home-tip-amount"]');
    const cs = card ? getComputedStyle(card) : null;
    const as = amount ? getComputedStyle(amount) : null;
    return {
      attr: card ? card.getAttribute('data-weather') : null,
      backgroundImage: cs ? cs.backgroundImage : '',
      amountFontSize: as ? parseFloat(as.fontSize) : 0,
    };
  });
}

await test('1', '预算卡前移到问候之后、月概览之前：天气 chip、数字、口语化文案', async () => {
  const app = await launchApp({ now: NOW });
  try {
    const p = app.page;
    await seedHome(p, { code: 55 });
    await p.reload({ waitUntil: 'load' });
    await waitTip(p);

    const order = await p.evaluate(() => {
      const header = document.querySelector('.home-header');
      const tip = document.querySelector('[data-testid="home-tip"]');
      const hero = document.querySelector('[data-testid="home-month"]');
      if (!header || !tip || !hero) return null;
      const r = (el) => el.getBoundingClientRect();
      return {
        headerBeforeTip: Boolean(header.compareDocumentPosition(tip) & Node.DOCUMENT_POSITION_FOLLOWING),
        tipBeforeHero: Boolean(tip.compareDocumentPosition(hero) & Node.DOCUMENT_POSITION_FOLLOWING),
        tipTop: r(tip).top,
        heroTop: r(hero).top,
      };
    });
    assert(order, '首页应同时存在 home-header、home-tip 与 home-month');
    assert(order.headerBeforeTip, '弹性额度卡应在首页问候之后');
    assert(order.tipBeforeHero, '弹性额度卡应在月概览之前');
    assert(order.tipTop < order.heroTop, '卡片视觉位置应在月概览上方');
    assert(order.tipTop < 320, `卡片应在首屏显眼位置，实际 top=${order.tipTop}`);

    eq(norm(await text(p, 'home-tip-copy')), '今天有毛毛雨，手头可以松快些：比平时多6%。', '毛毛雨天气的口语化文案');
    eq(norm(await text(p, 'home-tip-weather')), '毛毛雨', '天气 chip 显示 WMO 55 标签');
    assert((await p.locator('[data-testid="home-tip-weather"] svg').count()) >= 1, '天气 chip 应带图标');
    eq(await p.locator('[data-testid="home-tip"]').getAttribute('data-weather'), 'rain', '卡片应标记雨天 tone');
    eq(norm(await text(p, 'home-tip-amount')), '¥46.07', '主金额应单独醒目展示');
    eq(norm(await p.locator('.home-tip-diff').innerText()), '平时一天¥43.47', '基准文案应为“平时一天”');
    eq(norm(await p.locator('.home-tip-week').innerText()), '本周还有3天，照平时算约¥130.41', '周汇总文案应更口语化');
    const cardText = norm(await text(p, 'home-tip'));
    assert(cardText.includes('今天能花'), '卡片应有“今天能花”引导语');
    assert(cardText.includes('今日弹性额度'), '卡片标题应保留');
    assert(!cardText.includes('今日建议'), '新文案不应再使用“今日建议”');
    assert(!cardText.includes('比平常'), '新文案不应再使用“比平常”');
    app.noErrors('T-256 卡片前置');
  } finally {
    await app.close();
  }
});

await test('2', '完整 WMO 映射与不带金额的口语化文案规则', async () => {
  const app = await launchApp({ now: NOW });
  try {
    const p = app.page;
    const got = await p.evaluate(async (codes) => {
      const m = await import('/js/weather.js');
      const info = {};
      for (const code of codes) info[code] = m.weatherInfoForCode(code);
      info.__string = m.weatherInfoForCode('55');
      info.__unknown = m.weatherInfoForCode(5);
      info.__null = m.weatherInfoForCode(null);
      info.__bad = m.weatherInfoForCode('oops');
      const copy = {
        sunny: m.buildTipCopy({ tipCents: 4607, percent: 6, weatherCode: 0 }),
        drizzle: m.buildTipCopy({ tipCents: 4607, percent: 6, weatherCode: 55 }),
        fallbackUp: m.buildTipCopy({ tipCents: 4607, percent: 6, weatherCode: null }),
        rainDown: m.buildTipCopy({ tipCents: 3999, percent: -8, weatherCode: 61 }),
        flat: m.buildTipCopy({ tipCents: 5263, percent: 0, weatherCode: 0 }),
        fallbackFlat: m.buildTipCopy({ tipCents: 5263, percent: 0, weatherCode: null }),
      };
      return { info, copy };
    }, WMO.map(([code]) => code));

    for (const [code, label, tone, lead] of WMO) {
      const info = got.info[code];
      eq(info && info.label, label, `WMO ${code} 标签`);
      eq(info && info.tone, tone, `WMO ${code} tone`);
      eq(info && info.lead, lead, `WMO ${code} 天气句`);
    }
    eq(got.info.__string.label, '毛毛雨', '字符串码 55 也应可识别');
    for (const key of ['__unknown', '__null', '__bad']) {
      for (const field of ['label', 'tone', 'lead']) {
        eq(got.info[key] && got.info[key][field], '', `未知/非法天气的 ${field} 应为空`);
      }
    }

    eq(got.copy.sunny, '今天天气不错，手头可以松快些：比平时多6%。', '晴天 +6% 文案');
    eq(got.copy.drizzle, '今天有毛毛雨，手头可以松快些：比平时多6%。', '毛毛雨 +6% 文案');
    eq(got.copy.fallbackUp, '手头可以松快些：比平时多6%。', '无天气 +6% 文案');
    eq(got.copy.rainDown, '今天有小雨，花销收着点：比平时少8%。', '小雨 -8% 文案');
    eq(got.copy.flat, '今天天气不错，照常安排就好：和平时一样。', '晴天 p=0 文案');
    eq(got.copy.fallbackFlat, '照常安排就好：和平时一样。', '无天气 p=0 文案');
    app.noErrors('T-256 天气映射');
  } finally {
    await app.close();
  }
});

await test('3', '天气氛围渐变、金额突出：360px 不溢出且可点目标达标', async () => {
  const app = await launchApp({ now: NOW });
  try {
    const p = app.page;
    await seedHome(p, { code: 55 });
    await p.reload({ waitUntil: 'load' });
    await waitTip(p);
    const rainy = await cardLook(p);
    eq(rainy.attr, 'rain', '雨天卡片 data-weather');
    assert(/gradient\(/.test(rainy.backgroundImage), `卡片应有渐变氛围，实际：${rainy.backgroundImage}`);
    assert(rainy.amountFontSize >= 36, `主金额字号应≥36px，实际：${rainy.amountFontSize}`);

    await seedHome(p, { code: 0 });
    await p.reload({ waitUntil: 'load' });
    await waitTip(p);
    const clear = await cardLook(p);
    eq(clear.attr, 'clear', '晴天卡片 data-weather');
    assert(/gradient\(/.test(clear.backgroundImage), `晴天也应有渐变氛围，实际：${clear.backgroundImage}`);
    assert(clear.backgroundImage !== rainy.backgroundImage, '晴天与雨天的卡片氛围应不同');

    await p.setViewportSize({ width: 360, height: 760 });
    await p.reload({ waitUntil: 'load' });
    await waitTip(p);
    await noOverflow(p, 'T-256 360px 首页');
    await tapTargets(p, 'T-256 360px 首页');
    app.noErrors('T-256 卡片视觉');
  } finally {
    await app.close();
  }
});

await test('4', '关闭天气时无 chip、无天气文案，卡片仍有默认渐变', async () => {
  const app = await launchApp({ now: NOW });
  try {
    const p = app.page;
    await seedHome(p, { weather: false });
    await p.reload({ waitUntil: 'load' });
    await waitTip(p, false);
    await p.waitForTimeout(300);
    eq(await p.locator('[data-testid="home-tip-weather"]').count(), 0, '关闭天气时不应显示天气 chip');
    eq(norm(await text(p, 'home-tip-copy')), '手头可以松快些：比平时多6%。', '无天气时使用无天气版口语化文案');
    const look = await cardLook(p);
    assert(/gradient\(/.test(look.backgroundImage), `无天气时卡片也应有默认渐变，实际：${look.backgroundImage}`);
    app.noErrors('T-256 无天气卡片');
  } finally {
    await app.close();
  }
});

finish();
