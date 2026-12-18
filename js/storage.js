// js/storage.js — 存储适配层（T-230）
// 职责：把「store 看到的同步 localStorage 形状」与「真正的异步落盘」隔开。
//   - createStorageFacade：给 store 一个同步的 { getItem, setItem, removeItem } 门面（内存 Map 是事实来源）；
//     setItem 同步写内存并标脏，防抖 debounceMs 后合并成一次 save(map)；flush() 立即落盘并在 save 完成后 resolve。
//   - createAppStorage：启动时按环境选后端，返回 localStorage 形状 + flush()/kind：
//       a) 原生壳（window.Capacitor.isNativePlatform() === true）→ 原生桥（window.__QINGJI_NATIVE_BRIDGE__ 或
//          动态 import('./native-bridge.js') 的 default，由 T-231 生成，经 Capacitor Preferences 落盘），kind = 'native'；
//          桥/模块不可用（import 失败）时退回 c)，kind = 'local'。
//       b) 地址栏带 ?storage=async → 异步测试后端：内存 Map + localStorage 持久化，键前缀 'qingji.async.v1:'，
//          每次读写延迟 20~40ms 模拟原生存储；绝不读写 'qingji.v1'，kind = 'async'。
//       c) 其他 → 直接包装 window.localStorage（读写 'qingji.v1'，与旧版完全一致），kind = 'local'。
// 三种模式的数据落点：
//   local ：localStorage['qingji.v1']
//   async ：localStorage['qingji.async.v1:qingji.v1']（前缀 'qingji.async.v1:'）
//   native：原生桥（Capacitor Preferences，键 'qingji.v1'），不经过 localStorage
// 测试依赖的副作用：createAppStorage 设置 window.__QINGJI_STORAGE_KIND__ = kind，以及
//   window.__qingjiStorage = { flush, kind }；其中 flush 会等待本页创建过的所有存储实例落盘。
// 本文件模块顶层不访问 window/document（只在默认参数与函数调用时读取），可在 Node 中直接 import。
// store 的键仍是 'qingji.v1'（见 store.js）；本文件不直接依赖 store.js。

// 异步测试后端的键名前缀与模拟延迟（毫秒）；store 的键 'qingji.v1' 会落在 'qingji.async.v1:qingji.v1'
const ASYNC_PREFIX = 'qingji.async.v1:';
const ASYNC_DELAY_MIN = 20;
const ASYNC_DELAY_MAX = 40;
// 合并写防抖：连续多次修改在 debounceMs 内只落盘一次（卡要求 ≤ 50）
const DEFAULT_DEBOUNCE_MS = 30;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 20~40ms 之间的整数延迟
function randomAsyncDelay() {
  return ASYNC_DELAY_MIN + Math.floor(Math.random() * (ASYNC_DELAY_MAX - ASYNC_DELAY_MIN + 1));
}

// 默认的 onError：不让异步落盘失败变成静默丢失，也不打断界面。
// 用 console.warn 而非 console.error：e2e 的 noErrors 会把 console.error 视为页面错误。
function defaultOnError(error) {
  try {
    console.warn('[轻记] 存储读写失败：', error);
  } catch {
    // 控制台不可用时忽略
  }
}

/**
 * 给 store 提供同步的 localStorage 形状门面；load/save 可以是异步的。
 * - getItem 同步读内存（load 预填 + 本次会话的写入）；load 完成前读不到还没加载的键，等待方应先 await ready。
 * - setItem / removeItem 同步改内存并标脏，防抖 debounceMs 后合并调用一次 save(map)；页面隐藏时可 flush() 立即落盘。
 * - flush() 先等 ready 与正在进行的 save，再把最新内容落盘；返回的 Promise 在落盘完成（或失败被 onError 消化）后 resolve，绝不 reject。
 * - save 抛错：onError(err) 调用一次、门面不抛、内存保留、脏标记保留，下次 flush 重试；同一时刻不并发重复 save。
 * - load 抛错或返回非法数据（非普通对象）：onError(err)，以空映射启动。
 * - ready：load 已应用（成功或失败）后 resolve，永不 reject；load 完成前的 setItem/removeItem 不会被 load 回来的旧值覆盖/复活。
 * - load 返回 { [key]: string }；save 收到 Map（key → string，顺序为键首次写入/加载的顺序，删除的键不在其中）。
 */
export function createStorageFacade({ load, save, onError, debounceMs = DEFAULT_DEBOUNCE_MS, kind = 'async' } = {}) {
  if (typeof load !== 'function') throw new TypeError('createStorageFacade：load 必须是函数');
  if (typeof save !== 'function') throw new TypeError('createStorageFacade：save 必须是函数');
  const notifyError = typeof onError === 'function' ? onError : defaultOnError;
  const delayMs = Number.isFinite(debounceMs) && debounceMs >= 0 ? debounceMs : DEFAULT_DEBOUNCE_MS;
  const facadeKind = typeof kind === 'string' && kind ? kind : 'async';

  const values = new Map(); // 同步内存态：key → string，store 的事实来源
  // load 完成前被 removeItem 的键：load 回来时不能把它们复活
  const removedBeforeReady = new Set();
  let readySettled = false;
  let version = 0; // 内存每次变更 +1（load 预填不算变更）
  let savedVersion = 0; // 最近一次成功 save 覆盖到的 version
  let timer = null; // 防抖定时器
  let inflight = null; // 正在进行的 save Promise（同一时刻最多一个）

  function reportError(error) {
    try {
      notifyError(error);
    } catch {
      // onError 自己抛错也不能把门面带崩
    }
  }

  function armDebounce() {
    if (timer !== null) return; // 已有等待中的合并写：沿用同一个定时器
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, delayMs);
  }

  // 应用 load 的结果：先校验；load 完成前的写入（values 里已有）与删除（removedBeforeReady）优先。
  function applyLoaded(raw) {
    let hadEarlyRemoval = false;
    try {
      const loaded = raw instanceof Map ? Object.fromEntries(raw) : raw;
      if (!loaded || typeof loaded !== 'object' || Array.isArray(loaded)) {
        throw new Error('load 返回了非法数据（应为普通对象 { [key]: string }）');
      }
      for (const [key, value] of Object.entries(loaded)) {
        if (removedBeforeReady.has(key)) {
          if (value !== null && value !== undefined) hadEarlyRemoval = true;
          continue;
        }
        if (values.has(key)) continue; // load 完成前的写入优先，不被旧值覆盖
        if (value === null || value === undefined) continue;
        values.set(key, String(value));
      }
    } catch (error) {
      reportError(error);
    } finally {
      // load 回来前就删掉的键虽然不在内存里，但后端里还留着：标记一次变更，让随后的 flush/合并写把它删掉
      if (hadEarlyRemoval) {
        version += 1;
        armDebounce();
      }
      removedBeforeReady.clear();
      readySettled = true;
    }
  }

  function handleLoadError(error) {
    reportError(error);
    removedBeforeReady.clear();
    readySettled = true;
  }

  // 立即启动 load（同步返回普通对象时当场预填；返回 Promise 时在它 settle 后预填）。ready 永不 reject。
  const ready = (() => {
    let raw;
    try {
      raw = load();
    } catch (error) {
      handleLoadError(error);
      return Promise.resolve();
    }
    if (raw && typeof raw.then === 'function') {
      return Promise.resolve(raw).then(applyLoaded, handleLoadError);
    }
    applyLoaded(raw);
    return Promise.resolve();
  })();

  function getItem(key) {
    const k = String(key);
    return values.has(k) ? values.get(k) : null;
  }

  function setItem(key, value) {
    const k = String(key);
    const v = String(value);
    if (values.get(k) === v) return; // 写入相同的值：不标脏、不触发落盘
    values.set(k, v);
    removedBeforeReady.delete(k);
    version += 1;
    armDebounce();
  }

  function removeItem(key) {
    const k = String(key);
    if (!readySettled) removedBeforeReady.add(k);
    if (values.has(k)) {
      values.delete(k);
      version += 1;
      armDebounce();
    }
  }

  // 启动一次落盘（若已有在飞的 save 则复用它，避免并发重复 save）；返回的 Promise 解析为是否成功，永不 reject。
  function runSave() {
    if (inflight) return inflight;
    const versionAtStart = version;
    const snapshot = new Map(values);
    const task = (async () => {
      try {
        await save(snapshot);
        if (savedVersion < versionAtStart) savedVersion = versionAtStart;
        return true;
      } catch (error) {
        reportError(error);
        return false;
      }
    })().finally(() => {
      if (inflight === task) inflight = null;
    });
    inflight = task;
    return task;
  }

  async function flush() {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    await ready;
    for (;;) {
      if (inflight) {
        await inflight; // 等正在进行的 save；期间可能有新改动，回到循环顶部再判断
        if (version <= savedVersion) return;
        continue;
      }
      if (version <= savedVersion) return; // 没有脏数据：直接 resolve，不重复 save
      const ok = await runSave();
      if (!ok) return; // 失败：onError 已调用；脏数据保留，由下次 flush 重试（不抛、不死循环）
      if (savedVersion < version) continue; // 保存期间又有新修改：继续落盘，保证 flush resolve 时最新值已落盘
      return;
    }
  }

  return {
    getItem,
    setItem,
    removeItem,
    flush,
    ready,
    get kind() {
      return facadeKind;
    },
  };
}

// ---------- 异步测试后端（?storage=async） ----------

// 内存 Map + localStorage 持久化：键名前缀 'qingji.async.v1:'；每次读写都等 20~40ms 模拟原生存储的异步延迟。
// 绝不读写 'qingji.v1'。读写出错（隐私模式/配额）直接抛给门面，由 onError 处理与重试。
function createAsyncBackend(win) {
  return {
    async load() {
      await wait(randomAsyncDelay());
      const local = win.localStorage;
      const out = {};
      for (let index = 0; index < local.length; index += 1) {
        const key = local.key(index);
        if (typeof key === 'string' && key.startsWith(ASYNC_PREFIX)) {
          const value = local.getItem(key);
          if (typeof value === 'string') out[key.slice(ASYNC_PREFIX.length)] = value;
        }
      }
      return out;
    },
    async save(map) {
      await wait(randomAsyncDelay());
      const local = win.localStorage;
      const next = map instanceof Map ? map : new Map(Object.entries(map || {}));
      // 先收集后端里已不在当前映射中的前缀键（删除的键不能残留），再统一写入最新值
      const stale = [];
      for (let index = 0; index < local.length; index += 1) {
        const key = local.key(index);
        if (typeof key === 'string' && key.startsWith(ASYNC_PREFIX) && !next.has(key.slice(ASYNC_PREFIX.length))) stale.push(key);
      }
      for (const key of stale) local.removeItem(key);
      for (const [key, value] of next) local.setItem(ASYNC_PREFIX + key, String(value));
    },
  };
}

// ---------- 原生桥后端（Capacitor + Preferences，T-231 生成 js/native-bridge.js） ----------

// bridge 接口：{ keys(): Promise<string[]>, get(key): Promise<string|null>, set(key, value): Promise<void>, remove(key): Promise<void> }
async function resolveNativeBridge(win) {
  const provided = win.__QINGJI_NATIVE_BRIDGE__;
  let bridge = provided;
  if (!bridge) {
    // 动态 import 路径固定为 './native-bridge.js'（相对本文件）；文件由 T-231 生成。
    // 浏览器环境不会走到这里（isNativePlatform() 为 false）；即使原生壳里缺文件，也由调用方退回 localStorage。
    const mod = await import('./native-bridge.js');
    bridge = mod && mod.default ? mod.default : mod;
  }
  const usable = bridge
    && typeof bridge.keys === 'function'
    && typeof bridge.get === 'function'
    && typeof bridge.set === 'function';
  if (!usable) throw new Error('原生存储桥不可用（需要 keys / get / set）');
  return bridge;
}

function createNativeBackend(bridge) {
  return {
    async load() {
      const keys = await bridge.keys();
      const out = {};
      for (const key of Array.isArray(keys) ? keys : []) {
        if (typeof key !== 'string' || !key) continue;
        const value = await bridge.get(key);
        if (value !== null && value !== undefined) out[key] = String(value);
      }
      return out;
    },
    async save(map) {
      const next = map instanceof Map ? map : new Map(Object.entries(map || {}));
      // 先删掉后端里已不在当前映射中的键（例如 removeItem 掉的键），再写入最新值
      let existing = [];
      try {
        const keys = await bridge.keys();
        existing = Array.isArray(keys) ? keys : [];
      } catch {
        existing = [];
      }
      for (const key of existing) {
        if (!next.has(key) && typeof bridge.remove === 'function') await bridge.remove(key);
      }
      for (const [key, value] of next) await bridge.set(key, String(value));
    },
  };
}

// ---------- 默认后端：包装 window.localStorage（与旧版行为完全一致） ----------

function createLocalStorage(win) {
  let backing = null;
  try {
    backing = win.localStorage || null;
  } catch {
    backing = null;
  }
  if (!backing) {
    // 存储不可用（隐私模式/被禁用）：退回本次会话的内存实现，界面照常可用（与旧版 createAppStore 的兜底一致）
    const memory = new Map();
    return {
      kind: 'local',
      getItem(key) {
        const k = String(key);
        return memory.has(k) ? memory.get(k) : null;
      },
      setItem(key, value) {
        memory.set(String(key), String(value));
      },
      removeItem(key) {
        memory.delete(String(key));
      },
      flush() {
        return Promise.resolve();
      },
    };
  }
  return {
    kind: 'local',
    getItem(key) {
      try {
        const value = backing.getItem(String(key));
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    setItem(key, value) {
      try {
        backing.setItem(String(key), String(value));
      } catch {
        // 配额/隐私模式等写失败：内存态继续可用（与 store.js 的 createBackend 行为一致）
      }
    },
    removeItem(key) {
      try {
        backing.removeItem(String(key));
      } catch {
        // 忽略
      }
    },
    flush() {
      return Promise.resolve();
    },
  };
}

// ---------- 启动入口：按环境选后端 ----------

// 本页创建过的所有存储实例：window.__qingjiStorage.flush 统一等待它们落盘。
// （测试会在 reload 后先通过 createAppStorage() 再建临时实例；统一 flush 保证应用自己的存储也已落盘。）
const instances = new Set();

function setStorageKind(win, kind) {
  try {
    win.__QINGJI_STORAGE_KIND__ = kind;
  } catch {
    // 忽略（极少数只读 window 的环境）
  }
}

function publishStorage(win, storage) {
  instances.add(storage);
  setStorageKind(win, storage.kind);
  try {
    win.__qingjiStorage = {
      kind: storage.kind,
      // 同步读取接口：localStorage / 异步后端 / 原生桥的数据都在门面的内存快照里，
      // 供设置页「关于」等只需要同步读取的界面使用（不再直接依赖 window.localStorage）。
      getItem: (key) => storage.getItem(String(key)),
      flush: () => Promise.all(Array.from(instances, (item) => Promise.resolve().then(() => item.flush()))).then(() => undefined),
    };
  } catch {
    // 忽略
  }
  return storage;
}

function isNativeShell(win) {
  try {
    return win.Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

function wantsAsyncBackend(win) {
  try {
    const search = win?.location?.search;
    return new URLSearchParams(search || '').get('storage') === 'async';
  } catch {
    return false;
  }
}

function createLocalAppStorage(win) {
  return publishStorage(win, createLocalStorage(win));
}

/**
 * 启动时按环境创建存储（localStorage 形状，额外带 flush() 与 kind）：
 *   a) 原生壳 → 原生桥，kind = 'native'；桥不可用/import 失败 → c)，kind = 'local'
 *   b) ?storage=async → 异步测试后端，kind = 'async'
 *   c) 默认 → 包装 window.localStorage，kind = 'local'
 * 副作用：win.__QINGJI_STORAGE_KIND__ = kind（同步设置，早于 load 事件）；win.__qingjiStorage = { getItem, flush, kind }（数据加载完成后）。
 */
export async function createAppStorage(win = window) {
  // a) 原生壳（Capacitor）：优先走原生桥
  if (isNativeShell(win)) {
    setStorageKind(win, 'native'); // 同步设置：即使后面 import 需要等待，load 事件前也能读到正确类型
    try {
      const bridge = await resolveNativeBridge(win);
      const backend = createNativeBackend(bridge);
      const storage = createStorageFacade({
        load: backend.load,
        save: backend.save,
        onError: defaultOnError,
        debounceMs: DEFAULT_DEBOUNCE_MS,
        kind: 'native',
      });
      await storage.ready; // 先把原生存储里的数据读进内存，再交给 store
      return publishStorage(win, storage);
    } catch (error) {
      // T-231 的 native-bridge.js 尚未生成、或运行在普通浏览器：退回默认 localStorage，不抛错
      try {
        console.warn('[轻记] 原生存储桥不可用，退回 localStorage：', error);
      } catch {
        // 忽略
      }
      return createLocalAppStorage(win);
    }
  }
  // b) 异步测试后端（模拟原生存储的异步读写）
  if (wantsAsyncBackend(win)) {
    setStorageKind(win, 'async');
    const backend = createAsyncBackend(win);
    const storage = createStorageFacade({
      load: backend.load,
      save: backend.save,
      onError: defaultOnError,
      debounceMs: DEFAULT_DEBOUNCE_MS,
      kind: 'async',
    });
    await storage.ready;
    return publishStorage(win, storage);
  }
  // c) 默认：直接包装 localStorage（读写 'qingji.v1'，与旧版完全一致）
  return createLocalAppStorage(win);
}
