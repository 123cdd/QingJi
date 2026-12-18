// native/notifications.js — 安卓本地通知适配（T-254）
//
// 浏览器 / PWA 的通知靠 js/reminders.js 的 Cache 排期 + sw.js 的 periodicsync（见 T-228 / T-254）。
// 原生壳里 Services Worker 不注册，改用 Capacitor LocalNotifications：它把排期交给 Android 的
// AlarmManager，应用进程被回收后仍能按每日时间弹通知。本文件只落适配模块；把 @capacitor/local-notifications
// 打进 www/js/native-notifications.js 并在 app 启动 / 设置保存时调用，由后续 T-255 完成。
//
// 约定（与 PWA 两条通知保持一致）：
//   · 记账提醒：固定 id 1001，时间取 reminder.time（缺省 21:30），标题/body 与 PWA daily-reminder 相同，点开 #/add；
//   · 每日预算提示：固定 id 1002，时间取 tips.notifyTime（缺省 08:30），标题/body 与 PWA daily-tip 相同，点开 #/；
//   · 两条都是每天重复（schedule.on + repeats），allowWhileIdle:true（低电待机也尽量送达），
//     isExactNotification:false（不触发 Android 12+ 的「闹钟和提醒」精确闹钟授权页，系统可能延迟几分钟）；
//   · 是否排期由调用方传入的设置决定：reminder.enabled；预算提示还要 tips.enabled && tips.notify && 有当月预算。
//     条件不满足 → 取消对应 id；权限只在至少有一条要排期且尚未授权时申请（requestPermission:true 才申请）。
//   · 所有函数内部兜住异常（通知是增强功能，失败不能影响记账），用返回值表达结果。
import { LocalNotifications } from '@capacitor/local-notifications';

export const REMINDER_NOTIFICATION_ID = 1001;
export const TIP_NOTIFICATION_ID = 1002;

export const REMINDER_NOTIFICATION_TITLE = '轻记 · 记账提醒';
export const REMINDER_NOTIFICATION_BODY = '今天的账记了吗？花一分钟把今天的收支记下来吧。';
export const TIP_NOTIFICATION_TITLE = '轻记 · 今日预算提示已揭晓';
export const TIP_NOTIFICATION_BODY = '点开小惊喜';

// extra.url：点击通知后交给 app 路由的 hash（与 PWA notification.data.url 指向同一页）
export const REMINDER_NOTIFICATION_URL = '#/add';
export const TIP_NOTIFICATION_URL = '#/';

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DAILY_NOTIFICATION_IDS = [REMINDER_NOTIFICATION_ID, TIP_NOTIFICATION_ID];

// 'HH:MM' → { hour, minute }；不合法时退回 fallback
function timeParts(hhmm, fallback) {
  const match = TIME_RE.exec(typeof hhmm === 'string' ? hhmm : '') || TIME_RE.exec(fallback);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function dailySchedule(hhmm, fallback) {
  const { hour, minute } = timeParts(hhmm, fallback);
  return {
    // 不指定 day，只给 hour/minute + repeats → 每天同一时间重复
    on: { hour, minute },
    repeats: true,
    allowWhileIdle: true,
  };
}

/** 记账提醒的 LocalNotificationSchema（id 1001） */
export function buildReminderNotification(reminder = {}) {
  return {
    id: REMINDER_NOTIFICATION_ID,
    title: REMINDER_NOTIFICATION_TITLE,
    body: REMINDER_NOTIFICATION_BODY,
    extra: { url: REMINDER_NOTIFICATION_URL, kind: 'daily-reminder' },
    schedule: dailySchedule(reminder && reminder.time, '21:30'),
    isExactNotification: false,
  };
}

/** 每日预算提示的 LocalNotificationSchema（id 1002） */
export function buildTipNotification(tipSettings = {}) {
  return {
    id: TIP_NOTIFICATION_ID,
    title: TIP_NOTIFICATION_TITLE,
    body: TIP_NOTIFICATION_BODY,
    extra: { url: TIP_NOTIFICATION_URL, kind: 'daily-tip' },
    schedule: dailySchedule(tipSettings && tipSettings.notifyTime, '08:30'),
    isExactNotification: false,
  };
}

/** 当前通知权限（'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unsupported'） */
export async function checkNativeNotificationPermission() {
  try {
    const status = await LocalNotifications.checkPermissions();
    return status && typeof status.display === 'string' ? status.display : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** 申请通知权限，返回申请后的 display 状态 */
export async function requestNativeNotificationPermission() {
  try {
    const status = await LocalNotifications.requestPermissions();
    return status && typeof status.display === 'string' ? status.display : 'denied';
  } catch {
    return 'denied';
  }
}

/**
 * 取消给定的每日通知 id（默认 1001 / 1002）；通知不存在时也安全。
 * @param {number[]} [ids]
 * @returns {Promise<boolean>}
 */
export async function cancelNativeDailyNotifications(ids = DAILY_NOTIFICATION_IDS) {
  const list = Array.isArray(ids) && ids.length > 0 ? ids : DAILY_NOTIFICATION_IDS;
  try {
    await LocalNotifications.cancel({ notifications: list.map((id) => ({ id })) });
    return true;
  } catch {
    return false;
  }
}

/**
 * 按当前设置同步两条原生每日通知。
 * @param {object} state
 * @param {{ enabled?: boolean, time?: string }} [state.reminder] store.getReminder()
 * @param {{ enabled?: boolean, notify?: boolean, notifyTime?: string }} [state.tipSettings] store.getTipSettings()
 * @param {number} [state.budgetCents] 当月预算（分）；>0 才排期每日预算提示
 * @param {boolean} [state.requestPermission] 权限尚未 granted 时是否申请
 * @param {(permission: string) => void} [state.onDenied] 申请后仍未授权时调用（调用方可持久化 tips.notify=false）
 * @returns {Promise<'scheduled' | 'cancelled' | 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale' | 'unsupported' | 'failed'>}
 */
export async function syncNativeNotifications({
  reminder = null,
  tipSettings = null,
  budgetCents = 0,
  requestPermission = false,
  onDenied = null,
} = {}) {
  const reminderEnabled = Boolean(reminder && reminder.enabled === true);
  const tipEnabled = Boolean(
    tipSettings
    && tipSettings.enabled === true
    && tipSettings.notify === true
    && Number.isFinite(budgetCents)
    && budgetCents > 0,
  );

  // 没有要启用的通知：清掉两条排期，不申请权限
  if (!reminderEnabled && !tipEnabled) {
    await cancelNativeDailyNotifications();
    return 'cancelled';
  }

  let permission = await checkNativeNotificationPermission();
  if (permission === 'unsupported') {
    await cancelNativeDailyNotifications();
    return 'unsupported';
  }
  if (permission !== 'granted' && requestPermission) {
    permission = await requestNativeNotificationPermission();
  }
  if (permission !== 'granted') {
    // 未授权：不排期（并清掉旧排期）；被拒时回调调用方持久化关闭通知开关
    await cancelNativeDailyNotifications();
    if (requestPermission && typeof onDenied === 'function') {
      try {
        onDenied(permission);
      } catch {
        // 调用方持久化失败不影响取消排期
      }
    }
    return permission;
  }

  // 先取消再排期：保证关闭的那条立刻消失，开启的按最新时间重排
  await cancelNativeDailyNotifications();
  const notifications = [];
  if (reminderEnabled) notifications.push(buildReminderNotification(reminder));
  if (tipEnabled) notifications.push(buildTipNotification(tipSettings));
  try {
    await LocalNotifications.schedule({ notifications });
    return 'scheduled';
  } catch {
    return 'failed';
  }
}

/**
 * 监听通知点击：把 notification.extra.url 交给 handler（建议接到 location.hash 的路由跳转）。
 * @param {(url: string) => void} handler
 * @returns {Promise<object | null>} LocalNotifications 的 listener handle
 */
export async function onNativeNotificationAction(handler) {
  try {
    return await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
      const extra = event && event.notification && event.notification.extra;
      const url = extra && typeof extra.url === 'string' ? extra.url : '';
      if (url && typeof handler === 'function') handler(url);
    });
  } catch {
    return null;
  }
}

export default syncNativeNotifications;
