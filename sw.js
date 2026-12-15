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
const CACHE = 'qingji-v1';
// 只清理本应用的缓存（同一源下可能还托管着别的站点）
const CACHE_PREFIX = 'qingji-';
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
  './js/keypad.js',
  './js/money.js',
  './js/stats.js',
  './js/store.js',
  './js/ui.js',
  './js/views/add.js',
  './js/views/list.js',
  './js/views/settings.js',
  './js/views/stats.js',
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
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE && key.startsWith(CACHE_PREFIX)).map((key) => caches.delete(key))))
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
