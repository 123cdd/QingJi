// js/weather.js — T-253 天气与大致定位（仅 Web 层）
// 晴天/多云 →「今天天气不错」，雨天 →「今天有雨」；与当天已锁定的建议金额、涨跌合为一句。
// 缓存只保留最近一次「日期 + 当天坐标 + 天气」：同一天直接复用，本地日期变化后旧记录失效并重新获取；
// 只保存当天最近一次，不累积位置历史。定位或天气失败后记录当天失败，避免自动反复请求。
import { formatMoney } from './money.js';

export const WEATHER_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const WEATHER_CACHE_KEY = 'qingji.weather.v1';
const WEATHER_TIMEOUT_MS = 8000;

// WMO weather_code：0 晴、1-3 多云/阴；61/63/65 小雨/中雨/大雨。
const WEATHER_PREFIX = new Map([
  [0, '今天天气不错'],
  [1, '今天天气不错'],
  [2, '今天天气不错'],
  [3, '今天天气不错'],
  [61, '今天有雨'],
  [63, '今天有雨'],
  [65, '今天有雨'],
]);

// 同一天的并发挂载共用一个进行中的请求（页面切走再回来不重复拉取）。
const inFlight = new Map();

export function weatherPrefixForCode(code) {
  if (code === null || code === undefined || code === '') return '';
  const value = Number(code);
  if (!Number.isFinite(value)) return '';
  return WEATHER_PREFIX.get(Math.round(value)) || '';
}

// 首页 home-tip-copy 的唯一文案来源。金额取当天快照，天气只改前缀，不改快照/随机金额。
export function buildTipCopy({ tipCents, percent, weatherCode = null, currency = '¥' }) {
  const diffText = percent > 0
    ? `比平常多${percent}%`
    : percent < 0
      ? `比平常少${Math.abs(percent)}%`
      : '与平常持平';
  const prefix = weatherPrefixForCode(weatherCode);
  return `${prefix ? `${prefix}，` : ''}今日建议${formatMoney(tipCents, currency)}，${diffText}。`;
}

function storageOrNull() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

// 只有日期匹配的最近一条记录才有效：{ date, status:'ok', latitude, longitude, weatherCode } 或 { date, status:'failed' }
export function readWeatherDay(date) {
  const storage = storageOrNull();
  if (!storage) return null;
  try {
    const raw = storage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || entry.date !== date) return null;
    if (entry.status === 'ok' && Number.isFinite(Number(entry.weatherCode))) return entry;
    if (entry.status === 'failed') return entry;
    return null;
  } catch {
    return null;
  }
}

function writeWeatherDay(entry) {
  const storage = storageOrNull();
  if (!storage) return;
  try {
    storage.setItem(WEATHER_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // 缓存写入失败只影响下次是否复用，不影响本次展示与记账。
  }
}

function writeWeatherFailure(date) {
  writeWeatherDay({ date, status: 'failed' });
}

// 用户重新勾选「天气与大致定位」视为手动重试：清掉当天的失败缓存（成功的当天缓存仍复用）。
export function clearWeatherFailure(date) {
  const storage = storageOrNull();
  if (!storage) return;
  try {
    const raw = storage.getItem(WEATHER_CACHE_KEY);
    if (!raw) return;
    const entry = JSON.parse(raw);
    if (entry && entry.date === date && entry.status === 'failed') storage.removeItem(WEATHER_CACHE_KEY);
  } catch {
    // 缓存损坏时忽略；下次写回会覆盖。
  }
}

function isNativeShell() {
  try {
    return typeof window !== 'undefined'
      && window.Capacitor?.isNativePlatform?.() === true
      && Boolean(window.androidBridge);
  } catch {
    return false;
  }
}

function requestCoarsePosition() {
  if (isNativeShell()) {
    // T-255：安卓原生壳里用 @capacitor/geolocation 的大致定位适配（native/geo.js → www/js/geo.js）；
    // 浏览器 / PWA 仍走 navigator.geolocation，行为不变。
    return import('./geo.js').then((mod) => mod.getCoarsePosition());
  }
  return new Promise((resolve, reject) => {
    const geo = typeof navigator !== 'undefined' ? navigator.geolocation : null;
    if (!geo || typeof geo.getCurrentPosition !== 'function') {
      reject(new Error('当前环境不支持定位'));
      return;
    }
    geo.getCurrentPosition(
      (position) => {
        const latitude = Number(position && position.coords && position.coords.latitude);
        const longitude = Number(position && position.coords && position.coords.longitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          reject(new Error('定位结果无效'));
          return;
        }
        resolve({ latitude, longitude });
      },
      (error) => reject(error),
      { enableHighAccuracy: false, maximumAge: 0, timeout: WEATHER_TIMEOUT_MS },
    );
  });
}

async function fetchWeatherCode(latitude, longitude) {
  const url = new URL(WEATHER_ENDPOINT);
  url.searchParams.set('latitude', latitude.toFixed(2));
  url.searchParams.set('longitude', longitude.toFixed(2));
  url.searchParams.set('current', 'weather_code,temperature_2m');
  url.searchParams.set('timezone', 'auto');

  let timer = 0;
  let controller = null;
  try {
    if (typeof AbortController === 'function') controller = new AbortController();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (controller) controller.abort();
        reject(new Error('天气请求超时'));
      }, WEATHER_TIMEOUT_MS);
    });
    const response = await Promise.race([
      fetch(url.toString(), controller ? { signal: controller.signal } : undefined),
      timeout,
    ]);
    if (!response || !response.ok) throw new Error('天气请求失败');
    const data = await response.json();
    const value = data && data.current ? data.current.weather_code : null;
    if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
      throw new Error('天气数据无效');
    }
    return Number(value);
  } finally {
    clearTimeout(timer);
  }
}

async function runWeatherRequest(date) {
  let position;
  try {
    position = await requestCoarsePosition();
  } catch (error) {
    // code 1 = 用户拒绝（或系统拒绝）定位：不改缓存，由首页立即把 tips.weather 置 false。
    if (error && Number(error.code) === 1) return { status: 'denied' };
    writeWeatherFailure(date);
    return { status: 'failed' };
  }
  try {
    const weatherCode = await fetchWeatherCode(position.latitude, position.longitude);
    writeWeatherDay({
      date,
      status: 'ok',
      latitude: Number(position.latitude.toFixed(2)),
      longitude: Number(position.longitude.toFixed(2)),
      weatherCode,
    });
    return { status: 'ok', code: weatherCode };
  } catch {
    writeWeatherFailure(date);
    return { status: 'failed' };
  }
}

// 返回 { status:'ok', code } | { status:'failed' } | { status:'denied' }。永不 reject。
export function loadWeatherForDate(date) {
  const cached = readWeatherDay(date);
  if (cached) {
    if (cached.status === 'ok') return Promise.resolve({ status: 'ok', code: Number(cached.weatherCode) });
    return Promise.resolve({ status: 'failed' });
  }
  const pending = inFlight.get(date);
  if (pending) return pending;
  const request = runWeatherRequest(date);
  inFlight.set(date, request);
  request.then(() => {
    if (inFlight.get(date) === request) inFlight.delete(date);
  });
  return request;
}
