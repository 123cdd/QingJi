# T-230 implementer 报告：存储适配层（js/storage.js + async boot + flush）

## 结论

T-230 实现完成，验证命令全绿，未 commit。改动严格限定在 allowed_paths 内（`js/storage.js`、`js/store.js`、`js/app.js`、`DESIGN.md`；`css/app.css` 未改，本卡无 UI 改动）。

- `node tests/run-all.mjs t230 t202 t212 t228 t229` → **5/5 files passed**（t230 5/5、t202 12/12、t212 5/5、t228 6/6、t229 7/7）。
- 实现过程中发现 2 个测试问题（t230 加载失败、t230.3 toast 严格模式冲突）与 1 个契约问题（test 5 同步读取与异步 load 矛盾），均已上报 lead 并由 lead 修复测试/卡片；详见「契约与测试问题」。

## 改动文件清单

| 文件 | 类型 | 内容 |
|---|---|---|
| `js/storage.js` | **新建**（约 17.8 KB） | `createStorageFacade`（同步门面 + 异步落盘）、`createAppStorage`（按环境选后端）、异步测试后端、原生桥后端、localStorage 包装 |
| `js/app.js` | 修改（+35/−12） | 引入 `createAppStorage`；删除 `createAppStore()`；`boot()` 改为 `async`（`const storage = await createAppStorage(); const store = createStore(storage);`，其余启动流程不变）；新增 `visibilitychange → hidden` / `pagehide` / `beforeunload` 立即 flush；模块底部调用异步 `boot()` 时捕获异常 |
| `js/store.js` | 仅注释（+7/−4，**无行为改动**） | 文件头/`createBackend`/`createStore` JSDoc 注明：只读写传入的 storage 门面、模块内不引用 `window.localStorage`、无参 = 纯内存（t202 约定）。核对现有实现本就只通过参数读写，无需改代码 |
| `DESIGN.md` | 追加（+15） | 新增 `## 8. 存储适配层（T-230，js/storage.js）`：分层、门面语义、三种模式与落点表、flush 时机、已知边界 |
| `css/app.css` | 未改 | 本卡无 UI 改动（未加提示条） |

## 实现要点

- **门面 `createStorageFacade({ load, save, onError, debounceMs = 30, kind = 'async' })`**
  - 同步内存 Map 是 store 的事实来源：`getItem` 同步返回；`setItem`/`removeItem` 同步改内存并标脏，防抖 30ms（≤ 50ms）后合并成一次 `save(Map)`，删除的键不在 map 中。
  - `ready`：load 已应用（成功或失败）后 resolve、永不 reject；load 完成前的 `setItem`/`removeItem` 不会被 load 的旧值覆盖或复活（早写优先；`removedBeforeReady` 记录早删，load 回来若后端仍有该键则补一次删除落盘）。
  - `flush()`：先清防抖定时器、再 `await ready`；有在飞 save 先等它（同一时刻不并发 save）；无脏数据直接 resolve 不重复 save；保存期间又有新修改则继续落盘直到最新值落盘；`save` 抛错时调用 `onError(err)` 一次、门面不抛、内存与脏标记保留、下次 flush 重试，返回的 Promise 永不 reject。
  - `load` 抛错或返回非法数据（非普通对象）：`onError(err)` 一次，以空映射启动。
  - `onError` 默认用 `console.warn`（不用 `console.error`：e2e 的 `noErrors` 会把 `console.error` 记为页面错误）。
- **`createAppStorage(win = window)`**：按 a) 原生壳 → b) `?storage=async` → c) 默认 local 的顺序选择；三种分支都在第一个 `await` 之前同步写好 `win.__QINGJI_STORAGE_KIND__`（满足「load 事件前可读」）。`win.__qingjiStorage = { flush, kind }` 在所有实例加载完成后发布；其中 `flush` 会等待本页创建过的**所有**存储实例落盘（见契约问题 3）。
- **原生桥**：`win.__QINGJI_NATIVE_BRIDGE__` 优先，否则 `await import('./native-bridge.js')` 的 default；接口 `{ keys, get, set, remove }`。桥缺失/不可用/import 失败时退回 local 且 `kind='local'`，不抛错。本卡不创建 `native-bridge.js`（T-231 生成）；浏览器下 `isNativePlatform()` 为 false，不会去加载它。
- **异步测试后端**：内存 Map + `localStorage` 前缀 `'qingji.async.v1:'`，每次读写 `setTimeout` 20~40ms 随机延迟，绝不读写 `'qingji.v1'`；save 时清理已删除键对应的前缀键。
- **默认 local**：直接包装 `window.localStorage`（`qingji.v1` 行为与旧版一致）；localStorage 不可用时退回会话内存。`window.localStorage` getter 抛错的隐私模式也安全（`createLocalStorage` 内 try/catch，`boot` 再兜底纯内存 store）。
- **flush 时机**：可见期间防抖 ≤30ms 合并落盘；`visibilitychange → hidden`、`pagehide`、`beforeunload` 立即 `storage.flush()`（catch 同步异常，不阻塞卸载）。

## 三种模式的数据落点

| 模式 | 触发条件 | `kind` | 数据落点（键名） | 备注 |
|---|---|---|---|---|
| local（默认） | 普通浏览器 / PWA，无 `?storage=async` | `local` | `localStorage['qingji.v1']` | 与旧版完全一致；`seedRecords` 仍只在该模式有效（预期） |
| async（异步测试后端） | 地址栏 `?storage=async` | `async` | `localStorage['qingji.async.v1:qingji.v1']`（前缀 `'qingji.async.v1:'` + store 键 `'qingji.v1'`） | 内存 Map 为事实来源，前缀键持久化；每次读写 20~40ms；绝不写 `'qingji.v1'`；`window.__qingjiStorage.flush()` 后跨刷新保留 |
| native（原生壳） | `window.Capacitor.isNativePlatform() === true` | `native`（桥不可用退回 local 时 `local`） | 原生桥：`window.__QINGJI_NATIVE_BRIDGE__` 或 `js/native-bridge.js` default → T-231 的 Capacitor Preferences（键仍为 `'qingji.v1'`）；不经过 localStorage | 测试伪桥把数据写在 `localStorage['native-fake.v1']` 仅用于证明「不经 qingji.v1」；桥 import 失败 → local |

`window.__QINGJI_STORAGE_KIND__` 在三种模式下均等于当前 `kind`；`window.__qingjiStorage = { flush, kind }`。

## 测试结果

验证命令（lead 修复测试后实际运行）：

```
node tests/run-all.mjs t230 t202 t212 t228 t229
PASS  t202.mjs  0.1s   (12/12)
PASS  t212.mjs  0.1s   (5/5)
PASS  t228.mjs  7.7s   (6/6)
PASS  t229.mjs  5.8s   (7/7)
PASS  t230.mjs  7.1s   (5/5)
5/5 files passed
```

t230 各用例：1 默认 local 写 `qingji.v1`；2 async 记一笔→刷新保留且 `qingji.v1` 不被触碰；3 async 连续 3 次快速修改→刷新后 4 笔全在；4 native 伪桥写 `native-fake.v1`、`qingji.v1` 为空且刷新保留；5 门面纯函数（ready/getItem/setItem 合并/flush 最终值/removeItem/save 抛错 onError 一次）。

全量回归（`node tests/run-all.mjs`，排除 T-231 待实现的预期红灯）：见文末「全量回归」。

额外自检：`node --input-type=module -e "import('./js/storage.js')"` 可直接在 Node 导入（模块顶层不访问 window/document）；4 个改动文件均为 UTF-8 无 BOM；`git status` 仅显示 allowed_paths 内改动（另有 lead 的 `runs/probe-features.mjs` 未跟踪，与我无关）。

## 契约与测试问题（均上报 lead 并已修复）

1. **t230 test 5 同步读取 vs 异步 load 矛盾（契约不合理，lead 已改测试/卡片）**：原 test 5 在 `createStorageFacade({ load: async () => ({ pre: '1' }) })` 之后**同步**调用 `f.getItem('pre')` 并期望 `'1'`，但 `async` load 的结果只能在一个微任务后可用，同步返回 `'1'` 在 JS 语义上不可能（Node 实测：同步 null，两个微任务后 '1'）。已上报；lead 给契约补了 `ready: Promise<void>`（load 应用后 resolve、永不 reject、load 完成前写入/删除不被覆盖）并在 test 5 中加 `await f.ready;`。实现按新契约完成。
2. **t230.mjs:4 命名导入不存在的 `noErrors`（测试 bug，lead 已修）**：`import { ..., noErrors, ... } from './e2e.mjs'`，但 `e2e.mjs` 的 `noErrors` 只是 `launchApp()` 返回对象上的方法，没有命名导出 → 整个 t230 文件 SyntaxError、一个用例都跑不了。t230 内部已写 `const { page, noErrors } = app;`，lead 删除多余命名导入后通过。
3. **t230.mjs:29 toast locator 严格模式冲突（测试 bug，lead 已修）**：`addRecordViaUi` 里 `page.locator('[data-testid="toast"]').waitFor()`；`ui.toast` 每次追加新 `.toast` 节点、2200ms 后才移除（既有行为，t205:106 用 `.last()`），test 3 连续 3 次快速保存时同时存在 2 个 toast → strict mode violation。lead 改为 `.last().waitFor()` 后通过。ui.js 不在 T-230 allowed_paths，且 toast 叠加是有意设计，未改实现。
4. **卡片文字与测试冲突（lead 已修卡片）**：原卡 item 1 写「没有参数时才退回 `window.localStorage`」，但 `tests/t202.mjs` 第一个用例及 14 处无参 `createStore()`（Node 环境）要求「无参 = 纯内存」；按「冲突以测试为准」上报，lead 修正卡片文字，`store.js` 保持无参纯内存、模块内无代码级 `window.localStorage` 引用。
5. **`__qingjiStorage.flush` 的多实例语义（实现决定，已在 DESIGN.md 记录）**：t230 test 2/3/4 reload 后在 `page.evaluate` 里再 `createAppStorage()` 会新建临时存储实例；若 `__qingjiStorage` 只指向最后创建的实例，test 3 的 `flush()` 会刷不到应用自己的存储而丢最后一笔。因此 `createAppStorage` 维护模块级 `instances`，`__qingjiStorage.flush` 统一 flush 本页全部已创建实例（`Promise.all`）。这样无论测试后续建多少临时实例，`flush()` 都覆盖应用实例。
6. **boot 异常处理**：`boot()` 改 async 后，模块底部用 `boot().catch(error => console.error(error))` 避免未处理拒绝；正常路径不会触发 console.error（e2e 的 `noErrors` 仍为 0）。

## 已知边界 / 后续卡（不在 T-230 allowed_paths，未改）

- `js/views/settings.js` 的「存储占用 / 数据构成」仍直接读 `window.localStorage['qingji.v1']`：async/native 模式下会显示 0 B；建议后续卡改为经 `ctx.store`/存储门面统计（或按 `__QINGJI_STORAGE_KIND__` 提示不适用）。
- `index.html` 首屏主题预读脚本仍直接读 `localStorage['qingji.v1']`：async/native 下退回默认主题（无功能影响）；后续可在 `__QINGJI_STORAGE_KIND__ !== 'local'` 时跳过。
- `sw.js` PRECACHE 清单未包含 `js/storage.js`（离线可用性由后续缓存版本更新覆盖；本轮未改 `sw.js`）。
- `js/native-bridge.js`（Capacitor Preferences 桥）按分工由 T-231 生成；本卡只消费 `window.__QINGJI_NATIVE_BRIDGE__` 或动态 import 该文件。

## 全量回归

`node tests/run-all.mjs`（全量 30 个测试文件）：**29/30 files passed**；唯一失败为 `t231.mjs`（T-231 离线 APK 打包，尚未实现：无 `dist/qingji.apk`、`www/`、`capacitor.config.json`、`native-bridge.js`），与本卡无关、属预期红灯。

```
PASS  t201..t230（29 个文件；t202 12/12、t212 5/5、t228 6/6、t229 7/7、t230 5/5）
FAIL  t231.mjs  (0/6；待 T-231 实现)
29/30 files passed
```

另外用临时 Node 探针对 `createStorageFacade` 做了 14 项边界自检（不落库、不改 tests）：同步 load、load 完成前写入优先、load 完成前删除不复活、load 其它键保留、删除键不进 save、load 抛错/非法数据走 onError 且空映射启动、防抖 5 次合并为 1 次 save、无脏数据 flush 不 save、save 抛错只 onError 一次且下次 flush 重试成功、onError 自身抛错不影响门面、并发 flush 能在 resolve 前保存最新值、相同值 setItem 不标脏 —— **14/14 通过**。
