// sw.js — 轻记 Service Worker（传统脚本，不是 ES module；由 index.html 以 navigator.serviceWorker.register('sw.js') 注册）
// 目标：应用全部是本地文件（无 CDN、无外部资源），安装时整体预缓存，之后断网也能打开并使用。
//
// 策略：
//   install  ：把 PRECACHE 里的文件全部写入缓存 CACHE（任一文件 404 都会让安装失败，所以清单必须准确），然后 skipWaiting()
//   activate ：删除旧版本缓存，并 clients.claim() 让已打开的页面立即被接管（刷新后 navigator.serviceWorker.controller 非空）
//   fetch    ：只处理同源 GET 请求，其余（非 GET、跨域）一律不碰。
//              · 导航请求（打开 / 刷新页面）：网络优先，离线时回退到缓存的页面
//              · 其他请求（js/css/图标等）：缓存优先；命中后在后台重新拉取并更新缓存，下次打开就是最新版本；
//                未命中走网络，成功响应写入缓存
// 每日提醒（T-228）：提醒设置由页面（js/reminders.js）写进 Cache REMINDER_CACHE，这里在 periodicsync（Periodic Background Sync，
//              最小间隔 12 小时，只有已安装的 PWA 才会触发）事件里按设定的时间判断要不要 showNotification；
//              同一天只提醒一次（提醒过的日期也记在那个 Cache 里）。点通知 → 聚焦已打开的页面，没有则打开「记一笔」。
// 每日预算提示通知（T-254）：同一个 Cache、同一个 periodicsync 通道，但用 tip-config / tip-last-fired 一对记录、
//              periodicsync tag 'daily-tip'，通知 tag 'daily-tip'，点开指向首页；与上面的记账提醒互不影响。
// 快捷方式：manifest 的 shortcuts（/?shortcut=expense|income）只是带参数打开应用，由 js/app.js 解析，Service Worker 不做特殊处理。
const CACHE = 'qingji-v1';
// 只清理本应用的缓存（同一源下可能还托管着别的站点）
const CACHE_PREFIX = 'qingji-';
// 与页面共享的提醒记录（设置 + 最近一次提醒的日期）；升级时不清理
const REMINDER_CACHE = 'qingji-reminder';
const REMINDER_SYNC_TAG = 'daily-reminder';
const TIP_SYNC_TAG = 'daily-tip';
const REMINDER_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
// 预缓存清单：应用运行所需的全部文件（新增 js/views 模块或图标时要同步补充）
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/categories.js',
  './js/charts.js',
  './js/domain.js',
  './js/icons.js',
  './js/keypad.js',
  './js/money.js',
  './js/reminders.js',
  './js/stats.js',
  './js/storage.js',
  './js/store.js',
  './js/tips.js',
  './js/ui.js',
  './js/views/add.js',
  './js/views/home.js',
  './js/views/list.js',
  './js/views/settings.js',
  './js/views/stats.js',
  './js/weather.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

// 把响应写入当前缓存；206（部分内容）与失败响应不允许写入
function putInCache(request, response) {
  return caches.open(CACHE).then((cache) => cache.put(request, response));
}

// 缓存优先：返回 { response, fromCache }
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return { response: cached, fromCache: true };
  const response = await fetch(request);
  if (response.ok && response.status !== 206) putInCache(request, response.clone()).catch(() => {});
  return { response, fromCache: false };
}

// 后台刷新：重新请求一次并用成功响应覆盖缓存；离线等网络错误直接忽略（保留现有缓存）
async function refresh(request) {
  try {
    const response = await fetch(request);
    if (response.ok && response.status !== 206) await putInCache(request, response);
  } catch (error) {
    /* 网络不可用：保持缓存不变 */
  }
}

// 导航请求：网络优先并把成功响应写回缓存；网络失败（离线）时回退到缓存的页面
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok && response.status !== 206) putInCache(request, response.clone()).catch(() => {});
    return response;
  } catch (error) {
    const cached = (await caches.match(request)) || (await caches.match('./index.html'));
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE && key !== REMINDER_CACHE && key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // 只缓存 GET
  if (new URL(request.url).origin !== self.location.origin) return; // 跨域请求不处理
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }
  const lookup = cacheFirst(request);
  event.respondWith(lookup.then((result) => result.response));
  // 命中缓存时在后台刷新，不阻塞响应；waitUntil 保证刷新完成前 Service Worker 不被终止
  event.waitUntil(lookup.then((result) => (result.fromCache ? refresh(request) : null)));
});

// ---------- 每日提醒（与 js/reminders.js 共用 Cache 'qingji-reminder'）----------

function pad2(value) {
  return String(value).padStart(2, '0');
}

function localHHMM(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function reminderUrl(name) {
  return new URL(name, self.registration.scope).href;
}

async function readReminderJson(name) {
  try {
    const cache = await caches.open(REMINDER_CACHE);
    const response = await cache.match(reminderUrl(name));
    return response ? await response.json() : null;
  } catch {
    return null;
  }
}

async function writeReminderJson(name, value) {
  try {
    const cache = await caches.open(REMINDER_CACHE);
    await cache.put(reminderUrl(name), new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // 写不进去就算了
  }
}

// 到点了（且今天还没提醒过）就弹一条「记账提醒」
async function showDailyReminder() {
  const config = await readReminderJson('reminder-config');
  if (!config || config.enabled !== true || typeof config.time !== 'string' || !REMINDER_TIME_RE.test(config.time)) return;
  const now = new Date();
  if (localHHMM(now) < config.time) return; // 还没到设定的时间
  const today = localDateKey(now);
  const last = await readReminderJson('reminder-last-fired');
  if (last && last.date === today) return; // 今天已经提醒过
  const scope = self.registration.scope;
  try {
    await self.registration.showNotification('轻记 · 记账提醒', {
      tag: 'qingji-reminder',
      icon: new URL('icons/icon-192.png', scope).href,
      badge: new URL('icons/icon-192.png', scope).href,
      body: '今天的账记了吗？花一分钟把今天的收支记下来吧。',
      data: { url: new URL('./#/add', scope).href },
    });
  } catch {
    return; // 通知权限被收回等情况：静默
  }
  await writeReminderJson('reminder-last-fired', { date: today });
}

// 每日预算提示（T-254）：配置在 tip-config，去重在 tip-last-fired；未到时间或今天已弹过都不弹
async function showDailyTip() {
  const config = await readReminderJson('tip-config');
  if (!config || config.enabled !== true || typeof config.time !== 'string' || !REMINDER_TIME_RE.test(config.time)) return;
  const now = new Date();
  if (localHHMM(now) < config.time) return; // 还没到设定的时间
  const today = localDateKey(now);
  const last = await readReminderJson('tip-last-fired');
  if (last && last.date === today) return; // 今天已经提示过
  const scope = self.registration.scope;
  try {
    await self.registration.showNotification('轻记 · 今日预算提示已揭晓', {
      tag: 'daily-tip',
      icon: new URL('icons/icon-192.png', scope).href,
      badge: new URL('icons/icon-192.png', scope).href,
      body: '点开小惊喜',
      data: { url: new URL('./#/', scope).href },
    });
  } catch {
    return; // 通知权限被收回等情况：静默
  }
  await writeReminderJson('tip-last-fired', { date: today });
}

// 周期同步：浏览器大约每 12 小时（或更久）给一次机会，具体几点由浏览器决定，所以这里要自己判断时间
self.addEventListener('periodicsync', (event) => {
  if (event.tag === REMINDER_SYNC_TAG) event.waitUntil(showDailyReminder());
  else if (event.tag === TIP_SYNC_TAG) event.waitUntil(showDailyTip());
});

// 点通知：聚焦已打开的页面；没有打开的页面就打开「记一笔」
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || new URL('./', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const focusable = windows.find((client) => typeof client.focus === 'function');
      if (focusable) return focusable.focus();
      return self.clients.openWindow(target);
    }),
  );
});
