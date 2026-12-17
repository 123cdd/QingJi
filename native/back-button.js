// native/back-button.js — 安卓系统返回键处理（T-231）
// 由 scripts/build-www.mjs 用 esbuild 打包成 www/js/back-button.js（把 @capacitor/app 一起打进去），
// js/app.js 只在真正的原生壳（Capacitor 判定为原生平台且存在 Android 注入的 window.androidBridge）里
// 动态 import 本模块；浏览器 / Playwright 测试环境不会请求这个文件，也不会把 @capacitor/app 打进主 bundle。
//
// 行为（与任务卡 T-231 第 7 条一致）：
//   1. 有打开的 modal / sheet / 历史层 → 关闭栈顶：ui.js 每打开一层就 pushState 一条 { modal: true, id }，
//      并且它的 popstate 监听会走与点“关闭”/点遮罩相同的 finishModal 流程；所以这里只需 history.back()。
//   2. 否则 hash 不是首页 → history.back() 回退一条历史；若当前已是应用的第一条历史（例如从桌面快捷方式
//      直接落到 #/add，没有可退的页面），history.back() 不会触发 popstate，此时改为 replace 到首页 #/
//      （不新增历史记录）。用 250ms 超时兜底：期间收到 popstate 就说明真的回退了。
//   3. 已在首页 → 先把存储防抖窗口里的最后一次写入落盘（beforeExit），再 App.exitApp() 退出应用。
//
// 关于事件来源（任务卡写的是“document 的 backbutton 事件”）：
//   Capacitor 9 的 Android App 插件（AppPlugin.onBackPressedCallback）只有在 JS 通过 @capacitor/app 注册了
//   backbutton 监听器（hasListeners("backButton") 为真）时，才会把系统返回键交给 JS：先触发插件事件
//   backbutton（带 { canGoBack }），再通过 bridge.triggerJSEvent("backbutton", "document") 在 document 上
//   派发同名 DOM 事件；没有插件监听器时它只会做 WebView 的 goBack() 或什么都不做。所以只写
//   document.addEventListener('backbutton', ...) 是收不到事件的；这里用 @capacitor/app 的
//   App.addListener('backbutton', ...) 注册（官方推荐写法，且正是它让原生端派发返回键），不再重复监听
//   document 上的同名 DOM 事件，避免同一次按键被处理两次（例如关掉弹层后又退一页）。
import { App } from '@capacitor/app';

// 首页的几种 hash 写法（与 js/app.js 的 DEFAULT_HASH / parseHash 保持一致）：''、'#'、'#/'、'#/home'
const HOME_PATHS = new Set(['', '#', '#/', '#/home']);
// 回退超时：history.back() 后这么久都没有 popstate，就认为当前是第一条历史，直接去首页
const BACK_FALLBACK_MS = 250;

let installed = false;
let beforeExit = null;

function isHomeHash(hash) {
  const path = String(hash || '').split('?')[0];
  return HOME_PATHS.has(path);
}

// 已在首页：先等待落盘（若提供 beforeExit），再退出应用
async function exitApp() {
  try {
    if (typeof beforeExit === 'function') await beforeExit();
  } catch (error) {
    console.error('退出前保存失败', error);
  }
  try {
    await App.exitApp();
  } catch (error) {
    console.error('退出应用失败', error);
  }
}

function handleBack() {
  // 1) 有打开的 modal / sheet / 历史层：回退它占用的那条历史，由 ui.js 的 popstate 监听关闭栈顶
  const state = history.state;
  if (state && typeof state === 'object' && state.modal === true) {
    history.back();
    return;
  }

  // 2) 不在首页：回退一条历史；没有历史可退（已是第一条历史）时去首页
  if (!isHomeHash(location.hash)) {
    const hash = location.hash;
    let moved = false;
    const onPop = () => {
      moved = true;
    };
    window.addEventListener('popstate', onPop);
    history.back();
    setTimeout(() => {
      window.removeEventListener('popstate', onPop);
      if (moved) return;
      // 回退没生效：没有弹层时直接 replace 到首页（不新增历史记录）
      if (!isHomeHash(location.hash) && !(history.state && history.state.modal === true)) location.replace('#/');
    }, BACK_FALLBACK_MS);
    return;
  }

  // 3) 已在首页：落盘后退出应用
  void exitApp();
}

/**
 * 安装系统返回键处理（只应调用一次；重复调用会被忽略）。
 * @param {object} [options]
 * @param {Function} [options.beforeExit] 退出应用前调用（用于把存储防抖队列落盘），可返回 Promise
 * @returns {Promise<void>}
 */
export async function installBackButton(options = {}) {
  if (installed) return;
  installed = true;
  beforeExit = typeof options.beforeExit === 'function' ? options.beforeExit : null;
  // 注册插件监听器：让 Android 端把系统返回键交给 JS（hasListeners("backButton") 为真）
  await App.addListener('backbutton', () => {
    handleBack();
  });
}

export default installBackButton;
