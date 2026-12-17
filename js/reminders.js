// js/reminders.js — 每日记账提醒（T-228）
// 浏览器没有可靠的“本地定时通知”：页面关掉以后 setInterval 就不再运行。所以分两层，能用哪层算哪层，任何一层不可用都静默跳过（不报错）：
//   1) Periodic Background Sync（Chromium + 已安装到主屏幕的 PWA）：scheduleDailyReminder 向 Service Worker 注册标签为 'daily-reminder'
//      的周期同步（最小间隔 12 小时）；sw.js 在 periodicsync 事件里按设定的时间判断要不要弹通知（到了时间、且今天还没提醒过）。
//   2) 页面可见时的兜底：每分钟检查一次，到了设定时间（30 分钟窗口内）且今天还没提醒过，就用 registration.showNotification 补发一条。
//   3) 以上都不可用（非安全来源、浏览器不支持）时，提醒设置照常保存，只是不会有通知。
// 提醒设置本身存在 store 的 settings.reminder（{ enabled, time }）里；本模块只负责“调度”，不读写设置。
// 页面与 Service Worker 之间的共享记录放在 Cache 'qingji-reminder' 里（Service Worker 里没有 localStorage），sw.js 用同样的约定读写：
//   <scope>reminder-config      { enabled: boolean, time: 'HH:MM' | null }
//   <scope>reminder-last-fired  { date: 'YYYY-MM-DD' }   最近一次提醒的日期（本地时区），保证同一天只提醒一次
// 本模块不碰 DOM；三个导出函数都不会把异常抛给调用方（内部全部兜住，返回 false 表示“没排上”）。

const SYNC_TAG = 'daily-reminder'; // periodicsync 事件的标签
const MIN_INTERVAL_MS = 12 * 60 * 60 * 1000; // 周期同步的最小间隔：12 小时（浏览器的下限）
const CHECK_INTERVAL_MS = 60 * 1000; // 页面可见时的兜底检查间隔：1 分钟
const FIRE_WINDOW_MS = 30 * 60 * 1000; // 过了设定时间多久之内还允许补发：30 分钟
const READY_TIMEOUT_MS = 3000; // 等待 Service Worker 就绪的上限，超时就放弃（不阻塞调用方）
const REMINDER_CACHE = 'qingji-reminder'; // 与 sw.js 共用的 Cache 名
const CONFIG_NAME = 'reminder-config';
const LAST_FIRED_NAME = 'reminder-last-fired';
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

let timer = null; // 兜底检查的 setInterval 句柄
let scheduledTime = null; // 当前已排期的提醒时间 'HH:MM'（未排期为 null）

function pad2(value) {
  return String(value).padStart(2, '0');
}

// 本地时间 'HH:MM'
function localHHMM(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

// 本地日期 'YYYY-MM-DD'
function localDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// 'HH:MM' → 当天第几分钟（便于比较先后、计算差值）
function minutesOfDay(hhmm) {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
}

function cacheUrl(registration, name) {
  return new URL(name, registration.scope).href;
}

// 读写与 Service Worker 共享的记录；Cache API 不可用时当作没有
async function readReminderJson(url) {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(REMINDER_CACHE);
    const response = await cache.match(url);
    return response ? await response.json() : null;
  } catch {
    return null;
  }
}

async function writeReminderJson(url, value) {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(REMINDER_CACHE);
    await cache.put(url, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } }));
  } catch {
    // 存不下来就算了：最多是同一天重复提醒一次
  }
}

// 等待 Service Worker 就绪（带超时）；没有 Service Worker 时返回 null
async function readyRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(() => resolve(null), READY_TIMEOUT_MS)),
    ]);
    return registration && registration.active ? registration : null;
  } catch {
    return null;
  }
}

// 页面可见时的兜底：到了设定时间且今天还没提醒过 → 补发一条通知。返回是否真的发了
async function fireIfDue(now = new Date()) {
  if (!scheduledTime || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  const deltaMs = (minutesOfDay(localHHMM(now)) - minutesOfDay(scheduledTime)) * 60 * 1000;
  if (deltaMs < 0 || deltaMs >= FIRE_WINDOW_MS) return false; // 还没到点，或已经过了太久（这时候用户多半正开着应用）
  const registration = await readyRegistration();
  if (!registration || typeof registration.showNotification !== 'function') return false;
  const lastFiredUrl = cacheUrl(registration, LAST_FIRED_NAME);
  const today = localDateKey(now);
  const last = await readReminderJson(lastFiredUrl);
  if (last && last.date === today) return false;
  try {
    await registration.showNotification('轻记 · 记账提醒', notificationOptions(registration));
  } catch {
    return false;
  }
  await writeReminderJson(lastFiredUrl, { date: today });
  return true;
}

function notificationOptions(registration) {
  return {
    tag: 'qingji-reminder',
    icon: new URL('icons/icon-192.png', registration.scope).href,
    badge: new URL('icons/icon-192.png', registration.scope).href,
    body: '今天的账记了吗？花一分钟把今天的收支记下来吧。',
    data: { url: new URL('./#/add', registration.scope).href },
  };
}

// 页面从后台回到前台时立刻查一次（后台的定时器会被浏览器节流）
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') fireIfDue().catch(() => {});
  });
}

/**
 * 请求通知权限（已经授权时不再弹窗）。
 * @returns {Promise<'granted' | 'denied' | 'default' | 'unsupported'>}
 */
export async function requestReminderPermission() {
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') return 'unsupported';
  try {
    if (Notification.permission === 'granted') return 'granted';
    const result = await Notification.requestPermission();
    return typeof result === 'string' ? result : 'default';
  } catch {
    return 'denied';
  }
}

/**
 * 开启每日提醒：记录提醒时间、注册周期同步，并启动页面可见时的每分钟兜底检查。
 * 重复调用会先取消上一次的排期；time 不合法时不排期（返回 false）。
 * @param {string} time 'HH:MM'
 * @returns {Promise<boolean>} 是否已交给 Service Worker
 */
export function scheduleDailyReminder(time) {
  scheduledTime = typeof time === 'string' && TIME_RE.test(time) ? time : null;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  if (scheduledTime === null) return Promise.resolve(false);
  timer = setInterval(() => {
    fireIfDue().catch(() => {});
  }, CHECK_INTERVAL_MS);
  return (async () => {
    const registration = await readyRegistration();
    if (!registration) return false;
    await writeReminderJson(cacheUrl(registration, CONFIG_NAME), { enabled: true, time: scheduledTime });
    try {
      if ('periodicSync' in registration) await registration.periodicSync.register(SYNC_TAG, { minInterval: MIN_INTERVAL_MS });
    } catch {
      // 浏览器不支持或没有授权周期同步：只靠页面可见时的兜底
    }
    // 设定的时间今天已经过了：今天视为提醒过，避免一开启就补发一条
    const now = new Date();
    if (localHHMM(now) >= scheduledTime) await writeReminderJson(cacheUrl(registration, LAST_FIRED_NAME), { date: localDateKey(now) });
    return true;
  })().catch(() => false);
}

/**
 * 关闭每日提醒：取消周期同步、清掉共享记录里的开关、停止兜底检查。
 * @returns {Promise<boolean>} 是否已通知到 Service Worker
 */
export function unregisterDailyReminder() {
  scheduledTime = null;
  if (timer !== null) {
    clearInterval(timer);
    timer = null;
  }
  return (async () => {
    const registration = await readyRegistration();
    if (!registration) return false;
    try {
      if ('periodicSync' in registration) await registration.periodicSync.unregister(SYNC_TAG);
    } catch {
      // 没注册过或不支持：忽略
    }
    await writeReminderJson(cacheUrl(registration, CONFIG_NAME), { enabled: false, time: null });
    return true;
  })().catch(() => false);
}
