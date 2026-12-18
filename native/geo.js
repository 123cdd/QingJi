// native/geo.js — 安卓原生壳的大致定位适配（T-255）
//
// 只在原生壳里由 js/weather.js 动态 import('./geo.js') 使用。这里只申请并使用
// Android 的 ACCESS_COARSE_LOCATION（@capacitor/geolocation 的 coarseLocation 别名），
// 不申请精确位置、也不申请后台定位；坐标只用于向 Open-Meteo 查询当天天气。
import { Geolocation } from '@capacitor/geolocation';

const POSITION_TIMEOUT_MS = 8000;
const COARSE_PERMISSIONS = { permissions: ['coarseLocation'] };
const PERMISSION_DENIED_CODE = 1;

export function coarsePermissionGranted(status) {
  return Boolean(status && (status.coarseLocation === 'granted' || status.location === 'granted'));
}

function permissionDeniedError(message) {
  const error = new Error(message || '未授权大致定位');
  // 与浏览器 GeolocationPositionError.PERMISSION_DENIED 对齐：weather.js 据此标记 denied，
  // 不自动重试、不写入 failed 缓存。
  error.code = PERMISSION_DENIED_CODE;
  return error;
}

function looksDenied(error) {
  if (!error) return false;
  if (Number(error.code) === PERMISSION_DENIED_CODE) return true;
  const code = String(error.code || '');
  const message = String(error.message || '');
  return /OS-PLUG-GLOC-0003|PERMISSION_DENIED/i.test(code) || /permission.*denied|denied.*permission|未授权/i.test(message);
}

/**
 * 取一次大致位置（enableHighAccuracy:false）。
 * 返回 { latitude, longitude }；权限被拒时抛出带 code=1 的 Error，其它失败抛普通 Error。
 * @param {{ timeout?: number }} [options]
 * @returns {Promise<{ latitude: number, longitude: number }>}
 */
export async function getCoarsePosition(options = {}) {
  const timeout = Number.isFinite(options.timeout) && options.timeout > 0 ? options.timeout : POSITION_TIMEOUT_MS;

  let status;
  try {
    status = await Geolocation.checkPermissions();
  } catch {
    status = null;
  }
  if (!coarsePermissionGranted(status)) {
    let requested = null;
    try {
      // 只请求 coarseLocation 别名 → Android 只申请 ACCESS_COARSE_LOCATION。
      requested = await Geolocation.requestPermissions(COARSE_PERMISSIONS);
    } catch (error) {
      if (looksDenied(error)) throw permissionDeniedError(error && error.message);
      throw error;
    }
    if (!coarsePermissionGranted(requested)) throw permissionDeniedError();
  }

  let position;
  try {
    // 明确关闭高精度：只用网络/基站等大致定位，不触发 GPS 精确位置。
    position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: false,
      maximumAge: 0,
      timeout,
    });
  } catch (error) {
    if (looksDenied(error)) throw permissionDeniedError(error && error.message);
    throw error;
  }

  const coords = position && position.coords ? position.coords : null;
  const latitude = coords ? Number(coords.latitude) : NaN;
  const longitude = coords ? Number(coords.longitude) : NaN;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('定位结果无效');
  }
  return { latitude, longitude };
}

export default getCoarsePosition;
