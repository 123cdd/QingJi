// native/bridge.js — 原生存储桥（T-231）
// 由 scripts/build-www.mjs 用 esbuild 打包成 www/js/native-bridge.js（把 @capacitor/preferences 一起打进去，
// 产物是纯 ES module、无外部依赖），再由 js/storage.js 在原生壳里动态 import：
//   const mod = await import('./native-bridge.js'); const bridge = mod.default || mod;
// 底层是 Capacitor Preferences（Android 端落在应用私有的 SharedPreferences）：
//   - 键名原样传入，不改写（store 用 'qingji.v1' 等键名，与浏览器 localStorage 一致，便于导出/迁移）；
//   - keys()/get()/set()/remove() 都是异步的；get 找不到键时返回 null；
//   - storage.js 的 load/save 只依赖这四个方法（remove 可选，这里一并提供）。
import { Preferences } from '@capacitor/preferences';

const bridge = {
  // 当前已持久化的全部键名（storage.js 加载时先枚举键，再逐个 get）
  async keys() {
    const { keys } = await Preferences.keys();
    return Array.isArray(keys) ? keys.slice() : [];
  },

  // 读取一个键：不存在返回 null（storage.js 把 null / undefined 都当作“没有”）
  async get(key) {
    const { value } = await Preferences.get({ key: String(key) });
    return value === undefined ? null : value;
  },

  // 写入一个键：Preferences 只接受字符串值，这里统一成 String（store 的键值本身都是字符串）
  async set(key, value) {
    await Preferences.set({ key: String(key), value: String(value) });
  },

  // 删除一个键：store 删记录、清空数据时调用；键不存在时也安全
  async remove(key) {
    await Preferences.remove({ key: String(key) });
  },
};

export default bridge;
