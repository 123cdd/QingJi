// T-253 天气与大致定位：逐日天气、非阻塞降级、设置开关
// 测试夹具（先安装 window 上的地理定位/fetch 桩）：
//   - navigator.geolocation.getCurrentPosition 成功返回 lat=31.23456, lon=121.48321；每次调用记在 window.__geo.calls，
//     __test_geo_mode='deny' 时调用 error({code:1}) 并把权限回写 __test_geo_perm='denied'；
//     __test_geo_perm 可取 prompt|granted|denied，供实现查询系统权限；成功则回写 granted。
//   - window.fetch 拦截 https://api.open-meteo.com/v1/forecast；请求必须带 latitude、longitude（两位小数：
//     '31.23'、'121.48'）与 current=weather_code（可同时带其他 current 字段）；响应是
//     {current:{temperature_2m:18,weather_code:<__test_weather_code>}}；每次调用记在 window.__weather.calls。
//     __test_weather_mode=ok|reject|http500|delay；delay 要调用 window.__weatherRelease() 才返回。
//     其他 host 的 fetch 记为 window.__weather.other 并透传；实现只能联网天气接口。
// 实现契约：
//   - 只有存在当月预算且 tips.enabled 且 tips.weather 时，首页首次挂载才请求定位；无预算、设置页、关闭开关后均不请求。
//     首次请求定位用 navigator.geolocation.getCurrentPosition(success, error, {enableHighAccuracy:false, ...})；
//     不能查权限为 denied 后就跳过首次“系统授权”请求（浏览器由系统弹授权）。
//   - 定位拒绝（error code 1）：立即把 tips.weather 设为 false（设置里的 tip-weather 也随之未勾选），不自动重试；
//     重载首页仍显示无天气版预算提示。之后用户在 设置→偏好（settingsTab('prefs')，security 组内）重新勾选
//     tip-weather 视为手动重试；若权限已恢复，会再次请求定位并拉天气。
//   - 用户主动关闭 tip-weather：不得请求定位或天气；首页仍显示无天气版。关闭 tip-enabled：不请求且不显示 home-tip，
//     月预算卡仍在。
//   - 天气加载中或接口 reject/HTTP 500 时不得阻塞首页：先显示无天气版，加载成功后原位更新为天气版；
//     失败不产生 pageerror/console.error，不自动反复请求。
//   - 天气按天缓存：同一天重载不再 fetch；次日（本地日期）重新 fetch。
//   - 天气 chip 位于 [data-testid="home-tip-weather"]（含天气图标）；
//     卡片 [data-testid="home-tip"] 用 data-weather 标记 tone（clear/cloudy/rain/snow/fog/storm），无天气时无 chip；
//     文案放在 [data-testid="home-tip-copy"] 单个元素中，口语化且不再包含金额；空格会被规范化比较：
//       p=+6（2026-01-09，B=100000）晴天：“今天天气不错，手头可以松快些：比平时多6%。”
//       p=-8（2026-02-06，B=100000）小雨：“今天有小雨，花销收着点：比平时少8%。”
//       p=0（2026-01-13，B=100000）晴天：“今天天气不错，照常安排就好：和平时一样。”
//       无天气/降级：“手头可以松快些：比平时多6%。”
//       （完整 WMO 映射与天气句规则见 T-256）
//   - 新增开关 testid：tip-enabled、tip-weather（checkbox，设置→偏好，security 组内；不新增 settings group/tab，
//     不破坏 T-250 的 4 页签/5 组）。
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, setNow, tap, text, settingsTab, noOverflow, tapTargets, storeTipSettings } from './e2e.mjs';

suite('T-253', '天气与大致定位提示');

const NOW = '2026-01-09T09:00:00+08:00'; // 周五，p=+6
const TOMORROW = '2026-01-10T09:00:00+08:00';
const RAIN_DAY = '2026-02-06T09:00:00+08:00'; // p=-8
const ZERO_DAY = '2026-01-13T09:00:00+08:00'; // p=0
const NICE_COPY = '今天天气不错，手头可以松快些：比平时多6%。';
const FALLBACK_COPY = '手头可以松快些：比平时多6%。';
const RAIN_COPY = '今天有小雨，花销收着点：比平时少8%。';
const ZERO_COPY = '今天天气不错，照常安排就好：和平时一样。';

const norm = (s) => String(s).replace(/\s+/g, '').replace(/％/g, '%');

async function installStubs() {
  const ls = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  const cfg = (key, fallback) => {
    try {
      const value = ls && ls.getItem(key);
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  };
  const setLs = (key, value) => {
    try {
      if (ls) ls.setItem(key, String(value));
    } catch {
      /* ignore */
    }
  };

  window.__geo = { calls: [] };
  window.__weather = { calls: [], settled: 0, other: [] };
  window.__weatherRelease = null;

  try {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async (desc) => ({
          state: desc && desc.name === 'geolocation' ? cfg('__test_geo_perm', 'prompt') : 'granted',
          onchange: null,
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent() {
            return false;
          },
        }),
      },
    });
  } catch {
    /* browser may expose a read-only permissions object; geolocation stub below is still active */
  }

  try {
    const geo = navigator.geolocation;
    Object.defineProperty(geo, 'getCurrentPosition', {
      configurable: true,
      value: (success, error, options) => {
        window.__geo.calls.push({ highAccuracy: !!(options && options.enableHighAccuracy) });
        const mode = cfg('__test_geo_mode', 'ok');
        setTimeout(() => {
          if (mode === 'deny') {
            setLs('__test_geo_perm', 'denied');
            if (typeof error === 'function') error({ code: 1, message: 'User denied Geolocation' });
            return;
          }
          setLs('__test_geo_perm', 'granted');
          if (typeof success === 'function') {
            success({
              coords: {
                latitude: 31.23456,
                longitude: 121.48321,
                accuracy: 12,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
              },
              timestamp: Date.now(),
            });
          }
        }, 0);
      },
    });
  } catch {
    /* leave native geolocation in place */
  }

  const realFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  const makeResponse = (code) => new Response(
    JSON.stringify({ current: { temperature_2m: 18, weather_code: code } }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );

  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (url.startsWith('https://api.open-meteo.com/v1/forecast')) {
      window.__weather.calls.push(url);
      const mode = cfg('__test_weather_mode', 'ok');
      const code = Number(cfg('__test_weather_code', '0'));
      if (mode === 'reject') {
        window.__weather.settled += 1;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if (mode === 'http500') {
        window.__weather.settled += 1;
        return Promise.resolve(new Response(JSON.stringify({ error: true }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }));
      }
      if (mode === 'delay') {
        return new Promise((resolve) => {
          window.__weatherRelease = () => {
            window.__weatherRelease = null;
            window.__weather.settled += 1;
            resolve(makeResponse(code));
          };
        });
      }
      window.__weather.settled += 1;
      return Promise.resolve(makeResponse(code));
    }
    window.__weather.other.push(url);
    if (realFetch) return realFetch(input, init);
    return Promise.reject(new TypeError(`Unsupported fetch: ${url}`));
  };
}

async function setFlags(page, flags) {
  await page.evaluate((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, String(value));
  }, Object.entries(flags));
}

async function geoCount(page) {
  return page.evaluate(() => (window.__geo ? window.__geo.calls.length : 0));
}

async function weatherCount(page) {
  return page.evaluate(() => (window.__weather ? window.__weather.calls.length : 0));
}

async function waitUntil(fn, ok, label, timeout = 9000) {
  const deadline = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await fn();
    } catch {
      last = undefined;
    }
    if (ok(last)) return last;
    if (Date.now() > deadline) throw new Error(`${label} 超时，实际：${JSON.stringify(last)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function waitCopy(page, expected, label, timeout = 9000) {
  const deadline = Date.now() + timeout;
  let last = '';
  while (Date.now() < deadline) {
    try {
      const loc = page.locator('[data-testid="home-tip-copy"]').first();
      if (await loc.count()) {
        last = norm(await loc.innerText());
        const ok = typeof expected === 'string' ? last === expected : expected.test(last);
        if (ok) return last;
      }
    } catch {
      /* navigation in progress */
    }
    await page.waitForTimeout(100);
  }
  throw new Error(`${label}：等待 home-tip-copy 超时；期望 ${expected}，实际「${last}」`);
}

async function seedActiveTip(page, { month = '2026-01', budgetCents = 100000, tipSettings = { enabled: true, weather: true, notify: false } } = {}) {
  await page.evaluate(async ({ month, budgetCents, tipSettings }) => {
    const { createStore } = await import('/js/store.js');
    const s = createStore(localStorage);
    s.setBudget(month, budgetCents);
    s.setTipSettings(tipSettings);
  }, { month, budgetCents, tipSettings });
}

function daysLeftFor(date) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month, 0).getDate() - day + 1;
}

async function seedDay(page, date) {
  const { buildTipSnapshot } = await import('../js/tips.js');
  const snapshot = buildTipSnapshot({
    date,
    budgetCents: 100000,
    goalCents: 0,
    spentCents: 0,
    daysLeft: daysLeftFor(date),
  });
  await page.evaluate(async ({ date, snapshot }) => {
    const { createStore } = await import('/js/store.js');
    const s = createStore(localStorage);
    s.setBudget(date.slice(0, 7), 100000);
    s.setTipSettings({ enabled: true, weather: true, notify: false });
    s.setTipDay(date, snapshot);
  }, { date, snapshot });
}

async function assertWeatherChip(page, label, tone, tag) {
  const chip = page.locator('[data-testid="home-tip-weather"]').first();
  await chip.waitFor({ state: 'visible', timeout: 5000 });
  eq(norm(await chip.innerText()), label, `${tag}：天气 chip 文本`);
  assert((await chip.locator('svg').count()) >= 1, `${tag}：天气 chip 应带图标`);
  eq(await page.locator('[data-testid="home-tip"]').first().getAttribute('data-weather'), tone, `${tag}：data-weather`);
}

await test('1', '首次有预算时请求大致定位并拉取 Open-Meteo 当前天气，展示天气 chip 与口语化文案', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app.page;
    eq(await geoCount(p), 0, '无月预算时首页不应请求定位');
    eq(await weatherCount(p), 0, '无月预算时首页不应请求天气');

    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p);
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
    await waitCopy(p, NICE_COPY, '晴天文案');
    await assertWeatherChip(p, '晴', 'clear', '晴天');
    await waitUntil(() => geoCount(p), (n) => n === 1, '应发起且只发起 1 次定位请求');

    const geo = await p.evaluate(() => window.__geo.calls);
    assert(geo.length === 1, `定位请求次数应为 1，实际 ${geo.length}`);
    eq(geo[0].highAccuracy, false, '天气定位不得要求高精度');

    await waitUntil(() => weatherCount(p), (n) => n === 1, '应发起且只发起 1 次天气请求');
    const calls = await p.evaluate(() => window.__weather.calls);
    const url = new URL(calls[0]);
    eq(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast', '天气接口地址');
    eq(url.searchParams.get('latitude'), '31.23', '纬度应保留两位小数');
    eq(url.searchParams.get('longitude'), '121.48', '经度应保留两位小数');
    const current = (url.searchParams.get('current') || '').split(',').map((s) => s.trim());
    assert(current.includes('weather_code'), 'current 应请求 weather_code');
    assert((await p.evaluate(() => window.__weather.other.length)) === 0, '实现不得请求天气接口以外的联网地址');
    await noOverflow(p, 'T-253 首页');
    app.noErrors('T-253 首次天气');
  } finally {
    await app.close();
  }
});

await test('2', '天气按天缓存：同日重载不重复请求，次日重新获取', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p);
    await p.reload({ waitUntil: 'load' });
    await waitCopy(p, NICE_COPY, '首日晴天文案');
    await assertWeatherChip(p, '晴', 'clear', '首日晴天');
    await waitUntil(() => weatherCount(p), (n) => n === 1, '首日应请求一次天气');

    await p.reload({ waitUntil: 'load' });
    await waitCopy(p, NICE_COPY, '同日重载仍为晴天');
    await p.waitForTimeout(300);
    eq(await weatherCount(p), 0, '同一天重载不应再次请求天气');

    await setFlags(p, { '__test_weather_code': '61' });
    await setNow(p, TOMORROW);
    const copy = await waitCopy(
      p,
      /^今天有小雨，(?:手头可以松快些|花销收着点|照常安排就好)：(?:比平时(?:多|少)\d+%|和平时一样)。$/,
      '次日应显示雨天文案',
    );
    await assertWeatherChip(p, '小雨', 'rain', '次日雨天');
    await waitUntil(() => weatherCount(p), (n) => n >= 1, '次日应重新请求天气');
    assert(copy.startsWith('今天有小雨，'), `次日天气变化后文案应更新，实际：${copy}`);
    app.noErrors('T-253 天气缓存');
  } finally {
    await app.close();
  }
});

await test('3', '天气加载中首页不阻塞：先显示无天气版，返回后原位更新', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'delay',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p);
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
    await waitUntil(() => weatherCount(p), (n) => n === 1, '应发起天气请求');
    await waitUntil(() => p.evaluate(() => typeof window.__weatherRelease), (v) => v === 'function', '天气请求应处于延迟返回状态');
    await waitCopy(p, FALLBACK_COPY, '加载中先显示无天气版');
    eq(await p.locator('[data-testid="home-tip-weather"]').count(), 0, '加载中尚无天气 chip');
    await noOverflow(p, 'T-253 加载中');
    eq(await weatherCount(p), 1, '加载中不应重复请求天气');

    await p.evaluate(() => {
      if (window.__weatherRelease) window.__weatherRelease();
    });
    await waitCopy(p, NICE_COPY, '延迟返回后更新为天气版');
    await assertWeatherChip(p, '晴', 'clear', '延迟返回');
    app.noErrors('T-253 非阻塞');
  } finally {
    await app.close();
  }
});

await test('4', '天气接口 reject 或 HTTP 500 时静默降级，仍显示预算提示且无页面错误', async () => {
  for (const mode of ['reject', 'http500']) {
    const app = await launchApp({ now: NOW, initScript: installStubs });
    try {
      const p = app.page;
      await setFlags(p, {
        '__test_geo_perm': 'prompt',
        '__test_geo_mode': 'ok',
        '__test_weather_mode': mode,
        '__test_weather_code': '0',
      });
      await seedActiveTip(p);
      await p.reload({ waitUntil: 'load' });
      await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
      await waitUntil(() => weatherCount(p), (n) => n === 1, `${mode}：应发起天气请求`);
      await waitUntil(() => p.evaluate(() => window.__weather.settled), (n) => n >= 1, `${mode}：天气请求应结束`);
      await waitCopy(p, FALLBACK_COPY, `${mode}：降级无天气文案`);
      await p.waitForTimeout(250);
      eq(norm(await text(p, 'home-tip-copy')), FALLBACK_COPY, `${mode}：不应显示天气句`);
      eq(await p.locator('[data-testid="home-tip-weather"]').count(), 0, `${mode}：失败时不应显示天气 chip`);
      eq(await weatherCount(p), 1, `${mode}：失败后不应自动反复请求天气`);
      app.noErrors(`T-253 ${mode}`);
    } finally {
      await app.close();
    }
  }
});

await test('5', '定位拒绝后关闭天气开关、不自动重试；设置中重新勾选可手动重试', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'deny',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p);
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
    await waitUntil(() => geoCount(p), (n) => n === 1, '应尝试请求定位');
    await waitCopy(p, FALLBACK_COPY, '拒绝定位后显示无天气版');
    await waitUntil(async () => (await storeTipSettings(p)).weather, (v) => v === false, '拒绝定位后应把天气开关置为 false');
    eq(await weatherCount(p), 0, '拒绝定位后不应请求天气');

    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
    await waitCopy(p, FALLBACK_COPY, '重载后仍显示无天气版');
    await p.waitForTimeout(300);
    eq(await geoCount(p), 0, '拒绝后重载不应自动再次请求定位');
    eq(await weatherCount(p), 0, '拒绝后重载不应请求天气');

    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await tap(p, 'tab-settings');
    await settingsTab(p, 'prefs');
    const weatherBox = p.locator('[data-testid="tip-weather"]').first();
    await weatherBox.waitFor({ state: 'visible', timeout: 5000 });
    eq(await weatherBox.isChecked(), false, '拒绝定位后设置里的天气开关应关闭');
    await tap(p, 'tip-weather');
    await waitUntil(async () => (await storeTipSettings(p)).weather, (v) => v === true, '手动重新开启天气');
    await tap(p, 'tab-home');
    await waitCopy(p, NICE_COPY, '手动重试后恢复天气文案');
    await assertWeatherChip(p, '晴', 'clear', '手动重试');
    await waitUntil(() => geoCount(p), (n) => n >= 1, '手动重试应请求定位');
    await waitUntil(() => weatherCount(p), (n) => n >= 1, '手动重试应请求天气');
    app.noErrors('T-253 定位拒绝与重试');
  } finally {
    await app.close();
  }
});

await test('6', '天气映射与下浮文案：雨天 p<0、晴天 p=0', async () => {
  let app = await launchApp({ now: RAIN_DAY, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '61',
    });
    await seedDay(p, '2026-02-06');
    await p.reload({ waitUntil: 'load' });
    await waitCopy(p, RAIN_COPY, '雨天/下浮文案');
    await assertWeatherChip(p, '小雨', 'rain', '小雨');
    app.noErrors('T-253 雨天文案');
  } finally {
    await app.close();
  }

  app = await launchApp({ now: ZERO_DAY, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedDay(p, '2026-01-13');
    await p.reload({ waitUntil: 'load' });
    await waitCopy(p, ZERO_COPY, '天气/持平文案');
    await assertWeatherChip(p, '晴', 'clear', '晴天持平');
    app.noErrors('T-253 持平文案');
  } finally {
    await app.close();
  }
});

await test('7', '设置开关：关闭天气不再请求；关闭每日提示隐藏卡片且即使天气开也不请求', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p);
    await tap(p, 'tab-settings');
    await p.reload({ waitUntil: 'load' });
    await settingsTab(p, 'prefs');
    eq(await geoCount(p), 0, '设置页不应自动请求定位');
    eq(await weatherCount(p), 0, '设置页不应自动请求天气');

    const weatherBox = p.locator('[data-testid="tip-weather"]').first();
    await weatherBox.waitFor({ state: 'visible', timeout: 5000 });
    eq(await weatherBox.isChecked(), true, '天气提示默认开启');
    await tap(p, 'tip-weather');
    await waitUntil(async () => (await storeTipSettings(p)).weather, (v) => v === false, '关闭天气提示');

    const enabledBox = p.locator('[data-testid="tip-enabled"]').first();
    await enabledBox.waitFor({ state: 'visible', timeout: 5000 });
    eq(await enabledBox.isChecked(), true, '每日预算提示默认开启');
    await tapTargets(p, 'T-253 设置页');
    await noOverflow(p, 'T-253 设置页');

    await tap(p, 'tab-home');
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible', timeout: 5000 });
    await waitCopy(p, FALLBACK_COPY, '关闭天气后仍显示预算文案');
    await p.waitForTimeout(300);
    eq(await p.locator('[data-testid="home-tip-weather"]').count(), 0, '关闭天气时不应显示天气 chip');
    eq(await geoCount(p), 0, '关闭天气后不应请求定位');
    eq(await weatherCount(p), 0, '关闭天气后不应请求天气');

    await tap(p, 'tab-settings');
    await settingsTab(p, 'prefs');
    await tap(p, 'tip-enabled');
    await waitUntil(async () => (await storeTipSettings(p)).enabled, (v) => v === false, '关闭每日预算提示');
    await tap(p, 'tab-home');
    await p.waitForFunction(() => !document.querySelector('[data-testid="home-tip"]'), null, { timeout: 5000 });
    await p.locator('[data-testid="home-budget"]').waitFor({ state: 'visible', timeout: 5000 });
    await p.waitForTimeout(200);
    eq(await geoCount(p), 0, '关闭每日提示后不应请求定位');
    eq(await weatherCount(p), 0, '关闭每日提示后不应请求天气');
    app.noErrors('T-253 设置开关');
  } finally {
    await app.close();
  }

  const app2 = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const p = app2.page;
    await setFlags(p, {
      '__test_geo_perm': 'prompt',
      '__test_geo_mode': 'ok',
      '__test_weather_mode': 'ok',
      '__test_weather_code': '0',
    });
    await seedActiveTip(p, { tipSettings: { enabled: false, weather: true, notify: false } });
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-budget"]').waitFor({ state: 'visible', timeout: 5000 });
    await p.waitForTimeout(400);
    eq(await p.locator('[data-testid="home-tip"]').count(), 0, '关闭每日提示后首页不应显示提示卡');
    eq(await geoCount(p), 0, '关闭每日提示时即使天气开也不应请求定位');
    eq(await weatherCount(p), 0, '关闭每日提示时即使天气开也不应请求天气');
    app2.noErrors('T-253 关闭每日提示');
  } finally {
    await app2.close();
  }
});

finish();
