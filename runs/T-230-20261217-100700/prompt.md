# 任务卡 T-230：存储适配层 —— store 不再直接依赖 localStorage，启动时按环境选择后端（localStorage / 异步后端 / 原生桥）

背景：用户明确要求交付的是**离线运行的安卓应用**（不是浏览器页面），数据要存在原生存储里；浏览器只用于测试。本卡把存储从 `window.localStorage` 抽象出来，为 T-231（Capacitor APK + Capacitor Preferences）铺路。

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t230.mjs`（本卡契约，以它为准）、`js/store.js`（`createStore(storage)` 如何读写 `qingji.v1`、`persist()` 的节流/合并逻辑、`clearAll`、`exportJSON/importJSON`）、`js/app.js`（`createAppStore`、`boot()`、应用锁启动流程、`pagehide`/`visibilitychange` 监听）、`tests/e2e.mjs`（`launchApp({ url, initScript })`、`seedRecords` —— 它直接写 `localStorage['qingji.v1']`，这只在 local 模式下有效，是预期行为）。

## 允许修改的文件（仅这些）

- `js/storage.js`（新建）、`js/store.js`、`js/app.js`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t230`。

## 数据契约（测试按此断言）

```js
// js/storage.js
// 1) 门面：给 store 一个同步的 localStorage 形状；真正落盘走异步 load/save
export function createStorageFacade({ load, save, onError, debounceMs = 30 }) → {
  getItem(key): string | null,   // 同步；启动时由 await load() 预填内存（load 返回 { [key]: string }）
  setItem(key, value): void,    // 同步写入内存并标记脏；防抖 debounceMs 后调用一次 save(map)（多次写合并为一次）
  removeItem(key): void,
  flush(): Promise<void>,       // 立即把未保存的改动落盘；返回的 Promise 在 save 完成后 resolve；无脏数据时直接 resolve；不要重复 save
  ready: Promise<void>,          // load 已应用（成功或失败）后 resolve，永不 reject；load 完成前的 setItem/removeItem 不得被 load 覆盖
  readonly kind: string,
}
// save 抛错：调用 onError(err) 一次，门面本身不抛；内存里的值保留，下次 flush 重试
// load 抛错或返回非法数据：onError(err)，以空映射启动
// 注意：load 返回普通对象 { [key]: string }；save 收到的是 Map（测试里用 [...map] 展开成 [[key, value], ...]），
// 一次 flush 只调用一次 save，且 map 必须是 flush 时的最终内容（删除的键不在其中）

// 2) 启动入口：按环境选择后端
export async function createAppStorage(win = window) → storage（localStorage 形状，额外带 flush()/kind）
// 选择顺序：
//   a. win.Capacitor?.isNativePlatform?.() === true → 原生：bridge = win.__QINGJI_NATIVE_BRIDGE__ || (await import('./native-bridge.js')).default
//      bridge 接口 { keys(): Promise<string[]>, get(key): Promise<string|null>, set(key, value): Promise<void>, remove(key): Promise<void> }
//      kind = 'native'；若 import 失败则退回 c 并 kind = 'local'
//   b. new URLSearchParams(win.location.search).get('storage') === 'async' → 异步测试后端：内存 Map + localStorage 持久化，
//      但**键名前缀 'qingji.async.v1:'**，每次读写 setTimeout 20~40ms 模拟延迟；绝不读写 'qingji.v1'；kind = 'async'
//   c. 其他 → 直接包装 win.localStorage（读写 'qingji.v1'，与现状完全一致）；kind = 'local'
// 副作用（测试依赖）：设置 win.__QINGJI_STORAGE_KIND__ = kind；win.__qingjiStorage = { flush, kind }
```

## 必须做到

1. `js/store.js`：`createStore(storage)` 只通过传入的 `storage` 读写，模块内不得有代码级 `window.localStorage` 引用。**无参时保持纯内存存储（t202 要求），不要退回 window.localStorage**。所有现有测试（t201～t229）不得变化。
2. `js/app.js`：`boot()` 改为 `const storage = await createAppStorage(); const store = createStore(storage);`，其余启动流程（主题、应用锁、路由、`?shortcut=`、提醒）不变；`__QINGJI_STORAGE_KIND__` 必须在 `load` 事件前设置好（launchApp 在 load 后立刻读取）。
3. 可靠落盘：门面 `flush()` 挂到 `pagehide` 与 `visibilitychange → hidden`（原生 App 切后台/被杀前保存）；`debounceMs` ≤ 50。
4. 原生桥的动态 import 路径固定为 `'./native-bridge.js'`（相对 `js/storage.js`）；该文件由 T-231 生成，本卡不创建它。浏览器环境下绝不能去加载它。
5. 测试 2/3/4 中的 `addRecordViaUi` 走的是真实 UI；在 async/native 模式下 UI 必须照常工作（保存、toast、列表），不得因为存储变成异步而出现「保存后列表里没有」的情况（store 内存状态是事实来源，落盘只是持久化）。
6. `css/app.css` / `DESIGN.md`：本卡没有 UI 改动；若你加了「存储不可用」之类的提示条，风格要沿用 token，并在 DESIGN.md 记一笔。
7. 不要改 `tests/e2e.mjs` 里 `seedRecords` 的行为。

## 交付

完成后运行 `node tests/run-all.mjs t230 t202 t212 t228 t229`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、三种模式各自的数据落点说明（键名）、契约不合理之处。不要自己 commit。
