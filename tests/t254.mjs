// T-254 每日预算提示通知与既有记账提醒原生化
//
// 浏览器/PWA 契约：
//   - 仅当「有当月预算 + tips.enabled + tips.notify」时申请通知权限；无预算不申请。
//     若首页同时需要申请天气定位，必须先拿到定位授权结果（顺序：geo-ok → notify），再申请通知权限。
//     权限被拒时把 tips.notify 置 false，不自动重试；设置里重新打开视为手动重试。
//   - PWA 排期沿用 js/reminders.js 与 sw.js 的 Cache 'qingji-reminder' 约定：
//       tip-config      { enabled: boolean, time: 'HH:MM' | null }
//       tip-last-fired  { date: 'YYYY-MM-DD' }
//     periodicSync tag = 'daily-tip'；通知 tag = 'daily-tip'；
//     标题 '轻记 · 今日预算提示已揭晓'；body '点开小惊喜'；data.url 指向首页 '#/'。
//     SW 的 periodicsync 按 tip-config 判断：enabled!==true 不弹；未到 time 不弹；同一天只弹一次。
//     既有记账提醒（reminder-config / reminder-last-fired，tag 'daily-reminder'，标题/body 不变）继续工作。
//   - 设置（设置→偏好 settingsTab('prefs')，security 组内；保持 4 页签/5 组）新增：
//       tip-notify       checkbox，默认跟随 tips.notify（默认 true；权限被拒后 false）
//       tip-notify-time  时间选择触发器，默认 '08:30'
//     通知设置默认 { notify:true, notifyTime:'08:30' }。修改时间/开关后立即重排或取消；
//     预算、tips.enabled、tips.notify、权限任一不满足时应取消已排的每日提示通知，重新满足时恢复。
//     通知失败/权限不可用静默，不得影响首页或既有功能。
//
// 原生 APK 契约（本卡落适配文件；打包/Android 权限/最终 APK 由后续 T-255 完成）：
//   - 新增 native/notifications.js，使用 @capacitor/local-notifications 的 LocalNotifications
//     （checkPermissions/requestPermissions/schedule/cancel）；调度两条每日本地通知：
//       记账提醒 id 1001：标题/body 沿用既有文案，打开 #/add；
//       每日预算提示 id 1002：标题 '轻记 · 今日预算提示已揭晓'，body '点开小惊喜'，打开首页 #/。
//     allowWhileIdle:true、isExactNotification:false（不触发 Android 12+ 精确闹钟授权页）；
//     重新排期/关闭时用同一组 id 取消或更新。
import { suite, test, finish, assert, eq, read, exists } from './harness.mjs';
import {
  launchApp,
  tap,
  text,
  settingsTab,
  pickTime,
  noOverflow,
  tapTargets,
  waitHash,
  storeTipSettings,
} from './e2e.mjs';

suite('T-254', '每日预算通知与提醒原生化');

const NOW = '2026-01-09T09:00:00+08:00'; // 2026-01-09 p=+6，周五
const MONTH = '2026-01';
const TIP_TITLE = '轻记 · 今日预算提示已揭晓';
const TIP_BODY = '点开小惊喜';
const REMINDER_TITLE = '轻记 · 记账提醒';
const REMINDER_BODY = '今天的账记了吗？花一分钟把今天的收支记下来吧。';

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
  window.__order = [];
  window.__notify = { calls: 0, shows: [], requests: [] };
  window.__weatherRelease = null;

  try {
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async (desc) => {
          const name = desc && desc.name;
          const state = name === 'geolocation'
            ? cfg('__test_geo_perm', 'prompt')
            : name === 'notifications'
              ? cfg('__test_notify_perm', 'default')
              : 'granted';
          return {
            state,
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            dispatchEvent() {
              return false;
            },
          };
        },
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
        window.__order.push('geo');
        const mode = cfg('__test_geo_mode', 'ok');
        setTimeout(() => {
          if (mode === 'deny') {
            setLs('__test_geo_perm', 'denied');
            window.__order.push('geo-denied');
            if (typeof error === 'function') error({ code: 1, message: 'User denied Geolocation' });
            return;
          }
          setLs('__test_geo_perm', 'granted');
          window.__order.push('geo-ok');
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

  try {
    function FakeNotification(title, options) {
      window.__notify.shows.push({ title: String(title), ...(options || {}) });
    }
    Object.defineProperty(FakeNotification, 'permission', {
      configurable: true,
      get: () => cfg('__test_notify_perm', 'default'),
    });
    FakeNotification.requestPermission = async () => {
      window.__notify.calls += 1;
      window.__notify.requests.push(cfg('__test_notify_perm', 'default'));
      window.__order.push('notify');
      const result = cfg('__test_notify_result', 'denied');
      setLs('__test_notify_perm', result);
      return result;
    };
    Object.defineProperty(window, 'Notification', { configurable: true, value: FakeNotification });
  } catch {
    try {
      window.Notification = function FakeNotification(title, options) {
        window.__notify.shows.push({ title: String(title), ...(options || {}) });
      };
    } catch {
      /* ignore */
    }
  }
}

async function setFlags(page, flags) {
  await page.evaluate((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, String(value));
  }, Object.entries(flags));
}

async function seedState(page, { budgetCents, tips } = {}) {
  await page.evaluate(async ({ budgetCents, tips, month }) => {
    const { createStore } = await import('/js/store.js');
    const s = createStore(localStorage);
    if (budgetCents !== undefined) await s.setBudget(month, budgetCents);
    if (tips) await s.setTipSettings(tips);
  }, { budgetCents, tips, month: MONTH });
}

async function waitFor(fn, ok, label, timeout = 9000) {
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

async function readSyncJson(page, name) {
  return page.evaluate(async (name) => {
    const reg = await navigator.serviceWorker.ready;
    const cache = await caches.open('qingji-reminder');
    const res = await cache.match(new URL(name, reg.scope).href);
    return res ? res.json() : null;
  }, name);
}

async function writeSyncJson(page, name, value) {
  await page.evaluate(async ({ name, value }) => {
    const reg = await navigator.serviceWorker.ready;
    const cache = await caches.open('qingji-reminder');
    await cache.put(
      new URL(name, reg.scope).href,
      new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }),
    );
  }, { name, value });
}

async function removeSyncJson(page, name) {
  await page.evaluate(async (name) => {
    const reg = await navigator.serviceWorker.ready;
    const cache = await caches.open('qingji-reminder');
    await cache.delete(new URL(name, reg.scope).href);
  }, name);
}

async function waitTipConfig(page, ok, label, timeout = 9000) {
  return waitFor(() => readSyncJson(page, 'tip-config'), (cfg) => cfg && ok(cfg), label, timeout);
}

async function syncNotifications(page, tag) {
  return page.evaluate(async (tag) => {
    const reg = await navigator.serviceWorker.ready;
    const list = await reg.getNotifications({ tag });
    return list.map((n) => ({
      title: n.title,
      body: n.body,
      tag: n.tag,
      data: n.data || null,
    }));
  }, tag);
}

async function closeSyncNotifications(page, tag) {
  await page.evaluate(async (tag) => {
    const reg = await navigator.serviceWorker.ready;
    for (const n of await reg.getNotifications({ tag })) n.close();
  }, tag);
  await waitFor(() => syncNotifications(page, tag), (list) => list.length === 0, '关闭测试通知');
}

async function openSWClient(app) {
  const client = await app.context.newCDPSession(app.page);
  const regs = [];
  client.on('ServiceWorker.workerRegistrationUpdated', (event) => {
    if (event && Array.isArray(event.registrations)) regs.push(...event.registrations);
  });
  await client.send('ServiceWorker.enable');
  await waitFor(async () => regs, (list) => list.length > 0, '等待 Service Worker registration');
  const origin = new URL(app.url).origin;
  const reg = regs.find((r) => r.scopeURL && r.scopeURL.startsWith(origin)) || regs[0];
  assert(reg && reg.registrationId !== undefined && reg.registrationId !== null, '找不到可用的 Service Worker registration');
  return { client, registrationId: reg.registrationId, origin };
}

async function dispatchPeriodicSync(sw, tag) {
  await sw.client.send('ServiceWorker.dispatchPeriodicSyncEvent', {
    origin: sw.origin,
    registrationId: sw.registrationId,
    tag,
  });
}

await test('1', '首次满足预算+提示+通知：先完成天气定位授权，再申请通知权限；授权后立即写排期，之后不重复申请', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const page = app.page;
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await app.context.grantPermissions(['notifications'], { origin: new URL(app.url).origin });
    await setFlags(page, {
      __test_geo_perm: 'prompt',
      __test_geo_mode: 'ok',
      __test_weather_mode: 'ok',
      __test_weather_code: '0',
      __test_notify_perm: 'default',
      __test_notify_result: 'granted',
    });

    await page.waitForTimeout(400);
    eq(await page.evaluate(() => window.__notify.calls), 0, '没有预算时不得申请通知权限');

    await seedState(page, {
      budgetCents: 100000,
      tips: { enabled: true, weather: true, notify: true, notifyTime: '08:30' },
    });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });

    await waitFor(() => page.evaluate(() => window.__notify.calls), (n) => n === 1, '满足条件后申请一次通知权限');
    const order = await page.evaluate(() => window.__order);
    assert(order.includes('geo-ok'), `定位应已成功返回：${JSON.stringify(order)}`);
    assert(order.includes('notify'), `应申请通知权限：${JSON.stringify(order)}`);
    assert(order.indexOf('notify') > order.indexOf('geo-ok'), `通知权限应在定位授权结果之后申请：${JSON.stringify(order)}`);
    eq(await page.evaluate(() => window.__geo.calls.length), 1, '定位只请求一次');
    eq(await page.evaluate(() => window.__geo.calls[0].highAccuracy), false, '定位必须使用低精度');

    await waitFor(
      () => page.evaluate(() => {
        const el = document.querySelector('[data-testid="home-tip-copy"]');
        return el ? el.textContent : '';
      }),
      (copy) => copy.includes('天气'),
      '等待天气文案加载',
    );
    const cfg = await waitTipConfig(page, (c) => c.enabled === true && c.time === '08:30', '授权后写入 08:30 通知排期');
    eq(cfg.time, '08:30', '排期时间');
    eq((await storeTipSettings(page)).notify, true, '授权后通知开关保持开启');

    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    eq(await page.evaluate(() => window.__notify.calls), 0, '已授权后重载不得再次申请通知权限');
    eq(await page.evaluate(() => window.__geo.calls.length), 0, '天气已按天缓存后重载不得再次定位');
    app.noErrors('T-254 首次首页通知授权');
  } finally {
    await app.close();
  }
});

await test('2', '通知权限被拒：tips.notify=false、不写启用排期、不自动重弹；设置里可手动重新开启并排期', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const page = app.page;
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await app.context.grantPermissions(['notifications'], { origin: new URL(app.url).origin });
    await setFlags(page, {
      __test_notify_perm: 'default',
      __test_notify_result: 'denied',
      __test_geo_perm: 'granted',
      __test_weather_mode: 'ok',
    });
    await seedState(page, {
      budgetCents: 100000,
      tips: { enabled: true, weather: false, notify: true, notifyTime: '08:30' },
    });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });

    await waitFor(() => page.evaluate(() => window.__notify.calls), (n) => n === 1, '首次满足条件应申请通知权限');
    await waitFor(() => storeTipSettings(page), (s) => s.notify === false, '拒绝后应把 tips.notify 置 false');
    await page.waitForTimeout(250);
    const cfg = await readSyncJson(page, 'tip-config');
    assert(!cfg || cfg.enabled !== true, `拒绝后不得写入启用的通知排期：${JSON.stringify(cfg)}`);
    eq(await page.locator('[data-testid="home-tip"]').count(), 1, '通知被拒不隐藏每日提示');

    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    eq(await page.evaluate(() => window.__notify.calls), 0, '拒绝后重载不得自动再次申请通知权限');

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'prefs');
    const toggle = page.locator('[data-testid="tip-notify"]').first();
    await toggle.waitFor({ state: 'visible' });
    eq(await toggle.isChecked(), false, '被拒后设置里的每日预算通知应为关闭');

    await setFlags(page, { __test_notify_perm: 'default', __test_notify_result: 'granted' });
    await toggle.check();
    await waitFor(() => page.evaluate(() => window.__notify.calls), (n) => n === 1, '手动重开应重新申请通知权限');
    await waitFor(() => storeTipSettings(page), (s) => s.notify === true, '授权后 tips.notify=true');
    await waitTipConfig(page, (c) => c.enabled === true && c.time === '08:30', '手动重开并授权后应写入排期');
    eq(await toggle.isChecked(), true, '重开成功后开关保持勾选');
    app.noErrors('T-254 通知权限被拒');
  } finally {
    await app.close();
  }
});

await test('3', '设置页通知开关与时间：默认 08:30，开启立即排期、改时间重排，关闭通知或关闭每日提示即取消，重开恢复', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  try {
    const page = app.page;
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await app.context.grantPermissions(['notifications'], { origin: new URL(app.url).origin });
    await setFlags(page, {
      __test_notify_perm: 'granted',
      __test_geo_perm: 'granted',
      __test_weather_mode: 'ok',
    });
    await seedState(page, {
      budgetCents: 100000,
      tips: { enabled: true, weather: false, notify: false },
    });
    await page.reload({ waitUntil: 'load' });
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });

    const initial = await storeTipSettings(page);
    eq(initial.notifyTime, '08:30', '通知时间默认应为 08:30');
    eq(initial.notify, false, '本用例初始通知关闭');

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'prefs');
    const toggle = page.locator('[data-testid="tip-notify"]').first();
    const timeTrigger = page.locator('[data-testid="tip-notify-time"]').first();
    await toggle.waitFor({ state: 'visible' });
    await timeTrigger.waitFor({ state: 'visible' });
    eq(await toggle.isChecked(), false, '通知初始未勾选');
    assert((await text(page, 'tip-notify-time')).includes('08:30'), '时间选择器应显示 08:30');

    await toggle.check();
    await waitFor(() => storeTipSettings(page), (s) => s.notify === true, '开启通知设置保存');
    await waitTipConfig(page, (c) => c.enabled === true && c.time === '08:30', '开启通知后应以 08:30 排期');
    eq(await page.evaluate(() => window.__notify.calls), 0, '权限已授权时不得再次弹通知权限请求');

    await pickTime(page, 'tip-notify-time', '18:45');
    await waitFor(() => storeTipSettings(page), (s) => s.notifyTime === '18:45', '通知时间保存');
    await waitTipConfig(page, (c) => c.enabled === true && c.time === '18:45', '改时间后应重排为 18:45');

    await toggle.uncheck();
    await waitFor(() => storeTipSettings(page), (s) => s.notify === false, '关闭通知设置保存');
    await waitFor(() => readSyncJson(page, 'tip-config'), (c) => !c || c.enabled !== true, '关闭通知后应取消排期');

    await toggle.check();
    await waitTipConfig(page, (c) => c.enabled === true && c.time === '18:45', '重新开启通知应恢复排期');

    const tipEnabled = page.locator('[data-testid="tip-enabled"]').first();
    await tipEnabled.uncheck();
    await waitFor(() => storeTipSettings(page), (s) => s.enabled === false, '关闭每日提示保存');
    await waitFor(() => readSyncJson(page, 'tip-config'), (c) => !c || c.enabled !== true, '关闭每日提示后应取消通知排期');
    eq((await storeTipSettings(page)).notify, true, '关闭每日提示不应改动独立的通知开关');

    await tipEnabled.check();
    await waitTipConfig(page, (c) => c.enabled === true && c.time === '18:45', '重新开启每日提示应恢复通知排期');

    await tapTargets(page, 'T-254 设置页');
    await noOverflow(page, 'T-254 设置页');
    app.noErrors('T-254 通知设置');
  } finally {
    await app.close();
  }
});

await test('4', 'PWA Service Worker：periodicsync 弹出每日预算提示并同日去重、关闭配置不弹；既有记账提醒仍正常', async () => {
  const app = await launchApp({ now: NOW, initScript: installStubs });
  let sw;
  try {
    const page = app.page;
    await page.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    await app.context.grantPermissions(['notifications'], { origin: new URL(app.url).origin });
    await setFlags(page, {
      __test_notify_perm: 'granted',
      __test_geo_perm: 'granted',
      __test_weather_mode: 'ok',
    });
    // 本用例只测 SW 端；关闭首页提示/通知，避免页面侧排期干扰手工写入的 SW 排期
    await seedState(page, { tips: { enabled: false, weather: false, notify: false } });
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });

    await closeSyncNotifications(page, 'daily-tip');
    await closeSyncNotifications(page, 'qingji-reminder');
    await removeSyncJson(page, 'tip-last-fired');
    await writeSyncJson(page, 'tip-config', { enabled: true, time: '00:00' });

    sw = await openSWClient(app);
    await dispatchPeriodicSync(sw, 'daily-tip');
    const notes = await waitFor(
      () => syncNotifications(page, 'daily-tip'),
      (list) => list.length === 1,
      'SW periodicsync 应弹出每日预算提示通知',
    );
    eq(notes[0].title, TIP_TITLE, '每日预算提示通知标题');
    eq(notes[0].body, TIP_BODY, '每日预算提示通知 body');
    eq(notes[0].tag, 'daily-tip', '每日预算提示通知 tag');
    assert(String(notes[0].data && notes[0].data.url).endsWith('#/'), '每日预算提示通知应打开首页 #/');
    const last = await readSyncJson(page, 'tip-last-fired');
    assert(last && /^\d{4}-\d{2}-\d{2}$/.test(String(last.date)), '应写入 tip-last-fired 日期');

    await closeSyncNotifications(page, 'daily-tip');
    await dispatchPeriodicSync(sw, 'daily-tip');
    await page.waitForTimeout(1200);
    eq((await syncNotifications(page, 'daily-tip')).length, 0, '同一天再次触发 periodicsync 不得重复弹出');

    await writeSyncJson(page, 'tip-config', { enabled: false, time: null });
    await removeSyncJson(page, 'tip-last-fired');
    await dispatchPeriodicSync(sw, 'daily-tip');
    await page.waitForTimeout(1000);
    eq((await syncNotifications(page, 'daily-tip')).length, 0, 'tip-config.enabled=false 时不得弹出');

    await closeSyncNotifications(page, 'qingji-reminder');
    await removeSyncJson(page, 'reminder-last-fired');
    await writeSyncJson(page, 'reminder-config', { enabled: true, time: '00:00' });
    await dispatchPeriodicSync(sw, 'daily-reminder');
    const reminders = await waitFor(
      () => syncNotifications(page, 'qingji-reminder'),
      (list) => list.length === 1,
      '既有记账提醒仍应由 SW periodicsync 弹出',
    );
    eq(reminders[0].title, REMINDER_TITLE, '记账提醒标题保持不变');
    eq(reminders[0].body, REMINDER_BODY, '记账提醒 body 保持不变');
    eq(reminders[0].tag, 'qingji-reminder', '记账提醒 tag 保持不变');
    assert(String(reminders[0].data && reminders[0].data.url).endsWith('#/add'), '记账提醒仍应打开记一笔');
    app.noErrors('T-254 PWA 服务端通知');
  } finally {
    if (sw) await sw.client.detach().catch(() => {});
    await app.close();
  }
});

await test('5', '原生适配文件：native/notifications.js 使用本地通知插件调度 1001/1002 两条每日通知，低精确度、固定文案与插件依赖', async () => {
  assert(await exists('native/notifications.js'), '应新增 native/notifications.js');
  const src = await read('native/notifications.js');
  assert(/@capacitor\/local-notifications/.test(src), '应使用 @capacitor/local-notifications 插件');
  assert(/LocalNotifications/.test(src), '应引用 LocalNotifications');
  assert(/checkPermissions/.test(src) && /requestPermissions/.test(src), '应检查并申请通知权限');
  assert(/\.schedule\s*\(/.test(src) && /\.cancel\s*\(/.test(src), '应支持 schedule 与 cancel');
  assert(/\b1001\b/.test(src) && /\b1002\b/.test(src), '应使用稳定通知 id 1001（记账提醒）与 1002（每日预算提示）');
  assert(/isExactNotification\s*:\s*false/.test(src), '不得触发 Android 12+ 精确闹钟授权页，应设 isExactNotification:false');
  assert(/allowWhileIdle\s*:\s*true/.test(src), '应允许低电待机时通知（allowWhileIdle:true）');
  assert(/repeats\s*:\s*true|on\s*:\s*\{|every\s*:\s*['"]day['"]/.test(src), '两条通知都应按每日重复排期');
  assert(src.includes(TIP_TITLE) && src.includes(TIP_BODY), '每日预算提示通知文案应与 PWA 一致');
  assert(src.includes(REMINDER_TITLE) && src.includes(REMINDER_BODY), '记账提醒通知文案应保持不变');
  assert(/#\/add/.test(src) && /#\/['"]/.test(src), '通知应分别指向记一笔与首页');
  const pkg = JSON.parse(await read('package.json'));
  assert(pkg.dependencies && pkg.dependencies['@capacitor/local-notifications'], 'package.json 应有 @capacitor/local-notifications 依赖');
  assert(pkg.dependencies['@capacitor/geolocation'], 'package.json 应保留 @capacitor/geolocation 依赖');
});

finish();
