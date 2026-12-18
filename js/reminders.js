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
// T-254 每日预算提示通知复用同一条通道，但用自己的一对记录：tip-config / tip-last-fired，
// periodicsync 与通知 tag 都是 'daily-tip'（标题「轻记 · 今日预算提示已揭晓」、body「点开小惊喜」、data.url 指向首页）。

const SYNC_TAG = 'daily-reminder'; // periodicsync 事件的标签
const MIN_INTERVAL_MS = 12 * 60 * 60 * 1000; // 周期同步的最小间隔：12 小时（浏览器的下限）
const CHECK_INTERVAL_MS = 60 * 1000; // 页面可见时的兜底检查间隔：1 分钟
const FIRE_WINDOW_MS = 30 * 60 * 1000; // 过了设定时间多久之内还允许补发：30 分钟
const READY_TIMEOUT_MS = 3000; // 等待 Service Worker 就绪的上限，超时就放弃（不阻塞调用方）
const REMINDER_CACHE = 'qingji-reminder'; // 与 sw.js 共用的 Cache 名
const CONFIG_NAME = 'reminder-config';
const LAST_FIRED_NAME = 'reminder-last-fired';
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TIP_SYNC_TAG = 'daily-tip';
const TIP_CONFIG_NAME = 'tip-config';
const TIP_LAST_FIRED_NAME = 'tip-last-fired';
const TIP_TITLE = '轻记 · 今日预算提示已揭晓';
const TIP_BODY = '点开小惊喜';

let timer = null; // 兜底检查的 setInterval 句柄
let scheduledTime = null; // 当前已排期的提醒时间 'HH:MM'（未排期为 null）
let tipTimer = null;
let tipScheduledTime = null;

// T-255 原生壳（Capacitor Android）：改用 @capacitor/local-notifications 的适配桥
// （native/notifications.js 打包为 www/js/notifications.js）排期，不依赖 Service Worker。
// 浏览器 / PWA 仍走上面的 periodicsync + 页面可见兜底，行为完全不变。
let nativeNotificationsPromise = null;
let nativeState = { reminder: null, tipSettings: null, budgetCents: 0 };

function isNativeShell() {
  try {
    return typeof window !== 'undefined'
      && window.Capacitor?.isNativePlatform?.() === true
      && Boolean(window.androidBridge);
  } catch {
    return false;
  }
}

function loadNativeNotifications() {
  if (!nativeNotificationsPromise) {
    nativeNotificationsPromise = import('./notifications.js').catch((error) => {
      nativeNotificationsPromise = null;
      throw error;
    });
  }
  return nativeNotificationsPromise;
}

// 原生壳里两条通知共用 syncNativeNotifications（1001 每日记账提醒 + 1002 每日预算提示）。
// 启动与设置入口会传入完整设置；首页首次授权入口只传提示相关的字段，剩下的一条沿用这里记住的值。
export function rememberNativeNotificationState(patch = {}) {
  if (!patch || typeof patch !== 'object') return nativeState;
  if (patch.reminder !== undefined) nativeState = { ...nativeState, reminder: patch.reminder };
  if (patch.tipSettings !== undefined) nativeState = { ...nativeState, tipSettings: patch.tipSettings };
  if (patch.budgetCents !== undefined) nativeState = { ...nativeState, budgetCents: patch.budgetCents };
  return nativeState;
}

/**
 * 原生壳专用的通知排期入口：把当前设置交给 native/notifications.js 的 syncNativeNotifications。
 * 非原生环境直接返回 'unsupported'（不加载原生模块，也不触碰 Service Worker）。
 * @returns {Promise<string>} syncNativeNotifications 的结果（'scheduled' | 'cancelled' | 权限状态 | 'unsupported' | 'failed'）
 */
export async function syncNativeDailyNotifications({
  reminder = undefined,
  tipSettings = undefined,
  budgetCents = undefined,
  requestPermission = false,
  onDenied = null,
} = {}) {
  if (!isNativeShell()) return 'unsupported';
  rememberNativeNotificationState({ reminder, tipSettings, budgetCents });
  try {
    const mod = await loadNativeNotifications();
    return await mod.syncNativeNotifications({
      reminder: nativeState.reminder,
      tipSettings: nativeState.tipSettings,
      budgetCents: nativeState.budgetCents,
      requestPermission: Boolean(requestPermission),
      onDenied: typeof onDenied === 'function' ? onDenied : null,
    });
  } catch {
    return 'failed';
  }
}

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

function tipNotificationOptions(registration) {
  return {
    tag: TIP_SYNC_TAG,
    icon: new URL('icons/icon-192.png', registration.scope).href,
    badge: new URL('icons/icon-192.png', registration.scope).href,
    body: TIP_BODY,
    data: { url: new URL('./#/', registration.scope).href },
  };
}

// 每日预算提示的页面可见兜底：与 daily-reminder 的 fireIfDue 同款规则，读写 tip-last-fired 去重
async function fireTipIfDue(now = new Date()) {
  if (!tipScheduledTime || typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  const deltaMs = (minutesOfDay(localHHMM(now)) - minutesOfDay(tipScheduledTime)) * 60 * 1000;
  if (deltaMs < 0 || deltaMs >= FIRE_WINDOW_MS) return false;
  const registration = await readyRegistration();
  if (!registration || typeof registration.showNotification !== 'function') return false;
  const lastFiredUrl = cacheUrl(registration, TIP_LAST_FIRED_NAME);
  const today = localDateKey(now);
  const last = await readReminderJson(lastFiredUrl);
  if (last && last.date === today) return false;
  try {
    await registration.showNotification(TIP_TITLE, tipNotificationOptions(registration));
  } catch {
    return false;
  }
  await writeReminderJson(lastFiredUrl, { date: today });
  return true;
}

// 页面从后台回到前台时立刻查一次（后台的定时器会被浏览器节流）
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      fireIfDue().catch(() => {});
      fireTipIfDue().catch(() => {});
    }
  });
}

/**
 * 请求通知权限（已经授权时不再弹窗）。
 * @returns {Promise<'granted' | 'denied' | 'default' | 'unsupported'>}
 */
export async function requestReminderPermission() {
  if (isNativeShell()) {
    try {
      const mod = await loadNativeNotifications();
      const result = await mod.requestNativeNotificationPermission();
      return typeof result === 'string' ? result : 'default';
    } catch {
      return 'denied';
    }
  }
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
  if (isNativeShell()) {
    return syncNativeDailyNotifications({
      reminder: { ...(nativeState.reminder || {}), enabled: true, time: scheduledTime },
      requestPermission: false,
    }).then((result) => result === 'scheduled');
  }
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
  if (isNativeShell()) {
    return syncNativeDailyNotifications({
      reminder: { ...(nativeState.reminder || {}), enabled: false },
      requestPermission: false,
    }).then((result) => result === 'scheduled' || result === 'cancelled');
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

/**
 * 每日预算提示通知的排期条件（纯判断，不含权限）：有当月预算 + tips.enabled + tips.notify。
 * @param {object | null} tipSettings store.getTipSettings()
 * @param {number} budgetCents 当月预算（分）
 */
export function tipNotificationEligible(tipSettings, budgetCents) {
  return Boolean(tipSettings)
    && tipSettings.enabled === true
    && tipSettings.notify === true
    && Number.isFinite(budgetCents)
    && budgetCents > 0;
}

/**
 * 开启每日预算提示通知：写入 tip-config、注册 'daily-tip' 的 periodicsync，并启动页面内的兜底检查。
 * 和 scheduleDailyReminder 一样，同一天是否已经弹过由 tip-last-fired 去重。
 * @param {string} time 'HH:MM'
 * @returns {Promise<boolean>}
 */
export function scheduleDailyTip(time) {
  tipScheduledTime = typeof time === 'string' && TIME_RE.test(time) ? time : null;
  if (tipTimer !== null) {
    clearInterval(tipTimer);
    tipTimer = null;
  }
  if (tipScheduledTime === null) return Promise.resolve(false);
  tipTimer = setInterval(() => {
    fireTipIfDue().catch(() => {});
  }, CHECK_INTERVAL_MS);
  return (async () => {
    const registration = await readyRegistration();
    if (!registration) return false;
    await writeReminderJson(cacheUrl(registration, TIP_CONFIG_NAME), { enabled: true, time: tipScheduledTime });
    try {
      if ('periodicSync' in registration) await registration.periodicSync.register(TIP_SYNC_TAG, { minInterval: MIN_INTERVAL_MS });
    } catch {
      // 浏览器不支持或没有授权周期同步：只靠页面可见时的兜底
    }
    const now = new Date();
    if (localHHMM(now) >= tipScheduledTime) await writeReminderJson(cacheUrl(registration, TIP_LAST_FIRED_NAME), { date: localDateKey(now) });
    return true;
  })().catch(() => false);
}

/**
 * 关闭每日预算提示通知：取消 'daily-tip' 的周期同步、清掉 tip-config 的开关、停止兜底检查。
 * @returns {Promise<boolean>}
 */
export function unregisterDailyTip() {
  tipScheduledTime = null;
  if (tipTimer !== null) {
    clearInterval(tipTimer);
    tipTimer = null;
  }
  if (isNativeShell()) {
    return syncNativeDailyNotifications({
      tipSettings: { ...(nativeState.tipSettings || {}), notify: false },
      requestPermission: false,
    }).then((result) => result === 'scheduled' || result === 'cancelled');
  }
  return (async () => {
    const registration = await readyRegistration();
    if (!registration) return false;
    try {
      if ('periodicSync' in registration) await registration.periodicSync.unregister(TIP_SYNC_TAG);
    } catch {
      // 没注册过或不支持：忽略
    }
    await writeReminderJson(cacheUrl(registration, TIP_CONFIG_NAME), { enabled: false, time: null });
    return true;
  })().catch(() => false);
}

/**
 * 按当前设置同步每日预算提示通知（T-254）。
 * - 条件（当月预算 / tips.enabled / tips.notify）不满足 → 取消排期，不申请权限；
 * - 已授权 → 立即按 tips.notifyTime 写 tip-config + 注册 periodicsync；
 * - 权限 default 且 requestPermission=true → 申请；申请后仍非 granted 则调用 onDenied（调用方据此持久化 tips.notify=false）；
 * - 权限 denied → 调用 onDenied 并取消排期，不自动再次申请。
 * @returns {Promise<'scheduled' | 'cancelled' | 'granted' | 'denied' | 'default' | 'unsupported' | 'failed'>}
 */
export async function syncDailyTipNotification({ tipSettings, budgetCents = 0, requestPermission = false, onDenied = null } = {}) {
  if (isNativeShell()) {
    // 原生壳：由 native/notifications.js 统一排期两条每日本地通知（不经过 Service Worker）。
    // 条件同浏览器路径：有当月预算 + tips.enabled + tips.notify + 合法的 notifyTime。
    rememberNativeNotificationState({ tipSettings, budgetCents });
    if (!tipNotificationEligible(tipSettings, budgetCents) || !TIME_RE.test(String(tipSettings && tipSettings.notifyTime))) {
      return syncNativeDailyNotifications({ requestPermission: false });
    }
    return syncNativeDailyNotifications({ requestPermission, onDenied });
  }
  if (!tipNotificationEligible(tipSettings, budgetCents) || !TIME_RE.test(String(tipSettings && tipSettings.notifyTime))) {
    await unregisterDailyTip();
    return 'cancelled';
  }
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    await unregisterDailyTip();
    return 'unsupported';
  }
  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await requestReminderPermission();
  }
  if (permission === 'granted') {
    const ok = await scheduleDailyTip(tipSettings.notifyTime);
    return ok ? 'scheduled' : 'failed';
  }
  if (permission === 'denied' || requestPermission) {
    // 权限被拒（或申请后仍未授权）：持久化关闭提示通知，避免每次进首页都自动重弹
    if (typeof onDenied === 'function') {
      try {
        onDenied(permission);
      } catch {
        // 调用方持久化失败不影响取消排期
      }
    }
  }
  await unregisterDailyTip();
  return permission;
}
