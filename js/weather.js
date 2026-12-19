// js/weather.js — T-253 天气与大致定位（仅 Web 层）；T-256 扩充 WMO 映射与口语化天气句。
// 天气只影响首页弹性额度卡的氛围与文案（lead / tone / label），不参与快照金额与随机。
// 缓存只保留最近一次「日期 + 当天坐标 + 天气」：同一天直接复用，本地日期变化后旧记录失效并重新获取；
// 只保存当天最近一次，不累积位置历史。定位或天气失败后记录当天失败，避免自动反复请求。
export const WEATHER_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';
const WEATHER_CACHE_KEY = 'qingji.weather.v1';
const WEATHER_TIMEOUT_MS = 8000;

// WMO weather_code → [中文标签, 氛围 tone, 天气句 lead]（T-256 契约，完整映射见 tests/t256.mjs）。
// tone：clear / cloudy / rain / snow / fog / storm，对应首页卡片的 data-weather 与天气图标。
const WEATHER_INFO = new Map([
  [0, ['晴', 'clear', '今天天气不错']],
  [1, ['晴间多云', 'clear', '今天天气不错']],
  [2, ['多云', 'cloudy', '今天多云']],
  [3, ['阴', 'cloudy', '今天天有点阴']],
  [45, ['雾', 'fog', '今天有雾']],
  [48, ['雾', 'fog', '今天有雾']],
  [51, ['毛毛雨', 'rain', '今天有毛毛雨']],
  [53, ['毛毛雨', 'rain', '今天有毛毛雨']],
  [55, ['毛毛雨', 'rain', '今天有毛毛雨']],
  [56, ['冻毛毛雨', 'rain', '今天有冻毛毛雨']],
  [57, ['冻毛毛雨', 'rain', '今天有冻毛毛雨']],
  [61, ['小雨', 'rain', '今天有小雨']],
  [63, ['中雨', 'rain', '今天有中雨']],
  [65, ['大雨', 'rain', '今天有大雨']],
  [66, ['冻雨', 'rain', '今天有冻雨']],
  [67, ['冻雨', 'rain', '今天有冻雨']],
  [71, ['小雪', 'snow', '今天有小雪']],
  [73, ['中雪', 'snow', '今天有中雪']],
  [75, ['大雪', 'snow', '今天有大雪']],
  [77, ['米雪', 'snow', '今天有米雪']],
  [80, ['阵雨', 'rain', '今天有阵雨']],
  [81, ['阵雨', 'rain', '今天有阵雨']],
  [82, ['阵雨', 'rain', '今天有阵雨']],
  [85, ['阵雪', 'snow', '今天有阵雪']],
  [86, ['阵雪', 'snow', '今天有阵雪']],
  [95, ['雷阵雨', 'storm', '今天可能有雷阵雨']],
  [96, ['雷阵雨', 'storm', '今天可能有雷阵雨']],
  [99, ['雷阵雨', 'storm', '今天可能有雷阵雨']],
]);

// 同一天的并发挂载共用一个进行中的请求（页面切走再回来不重复拉取）。
const inFlight = new Map();

function emptyWeatherInfo() {
  return { label: '', tone: '', lead: '' };
}

// 按 WMO 码取天气信息；支持数字字符串（如 '55'）。未知 / null / 空 / 非法输入返回三个空串。
export function weatherInfoForCode(code) {
  if (typeof code !== 'number' && typeof code !== 'string') return emptyWeatherInfo();
  if (typeof code === 'string' && code.trim() === '') return emptyWeatherInfo();
  const value = Number(code);
  if (!Number.isFinite(value)) return emptyWeatherInfo();
  const entry = WEATHER_INFO.get(Math.round(value));
  if (!entry) return emptyWeatherInfo();
  return { label: entry[0], tone: entry[1], lead: entry[2] };
}

// 兼容旧调用：只取天气句前缀（lead）。
export function weatherPrefixForCode(code) {
  return weatherInfoForCode(code).lead;
}

// 首页 home-tip-copy 的唯一文案来源（T-256）：不含金额，口语化天气句 + 建议 + 趋势。
// 金额由主数字与 diff/week 单独展示；天气只改文案，不改快照 / 随机金额。
export function buildTipCopy({ percent, weatherCode = null }) {
  const p = Number(percent);
  const pct = Number.isFinite(p) ? p : 0;
  const advice = pct > 0 ? '手头可以松快些' : pct < 0 ? '花销收着点' : '照常安排就好';
  const trend = pct > 0 ? `比平时多${pct}%` : pct < 0 ? `比平时少${-pct}%` : '和平时一样';
  const lead = weatherInfoForCode(weatherCode).lead;
  return `${lead ? `${lead}，` : ''}${advice}：${trend}。`;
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
