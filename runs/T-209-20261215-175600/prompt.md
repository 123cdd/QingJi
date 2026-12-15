# 任务卡 T-209 · PWA：manifest、图标、Service Worker、离线可用

工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`（下文路径均相对此目录）

## 你的角色与规则（必须遵守）

你是本卡的 implementer（实现者），没有对话记忆，只有这张卡和仓库文件。

1. 只能创建/修改这些文件（allowed_paths）：`manifest.webmanifest`、`icons/` 目录下的文件、`sw.js`、`index.html`。
2. 绝对禁止修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`js/`、`css/` 以及其他文件。
   - 例外：生成图标时可以写一个**临时** Node 脚本（例如 `gen-icons.tmp.mjs`），用完必须删除，不能留在仓库里；不能安装任何 npm 依赖。
3. 可以**读**测试、**运行**测试（`node tests/t209.mjs`），不能改。卡与测试冲突时以测试为准，并在汇报里指出。
4. 完成与否只看 verify 退出码：`node tests/t209.mjs` 退出码 0 才算完成（静态检查 + HTTP 头检查 + 真浏览器 SW 注册/离线刷新）。改完自己跑到 0，并跑 `node tests/run-all.mjs t204 t205 t206 t207 t208` 确认页面仍通过。
5. 不引入 npm 依赖、不加构建步骤；`sw.js` 是传统 Service Worker 脚本（不能是 ES module，除非用 `type: 'module'` 注册——本卡要求普通注册 `navigator.serviceWorker.register('sw.js')`）。界面文案中文。
6. 不要 `git commit`。

## 背景（先读这些文件）

- `index.html`、`js/app.js`（应用入口，hash 路由，纯 ES modules）、`server.mjs`（静态服务器：`.webmanifest` → `application/manifest+json`，`.png` → `image/png`，`.js` → `text/javascript`）。
- 测试在 `server.mjs` 启动的 HTTP 服务上运行，并会检查响应头。
- 应用全部是本地文件（无 CDN 字体、无外部资源），所以 SW 可以把所有应用文件预缓存，实现完全离线。

## 契约（唯一事实来源：`tests/t209.mjs`，请先完整读一遍）

### 1. `manifest.webmanifest`（UTF-8 JSON）

- `name` 含“轻记”或“记账”；`short_name` ≤ 12 字符（建议“轻记”）；`start_url` 为根相对路径 `"/"`；`display` 为 `"standalone"`；`lang` 为 `"zh-CN"`。
- `theme_color`、`background_color` 为 `#rrggbb` 六位十六进制（与 `css/app.css` 的浅色主题保持一致）。
- `icons` 至少包含：192×192 PNG、512×512 PNG，以及一个 512×512 且 `purpose` 含 `"maskable"` 的图标（可以另给 `"any"`，也可以 `"purpose": "any maskable"`，但测试要求存在一条 purpose 含 maskable 的 512 图标）。
- 每个图标文件必须真实存在、是合法 PNG（签名 `89 50 4E 47 0D 0A 1A 0A`），且 IHDR 宽高与 `sizes` 一致。
- 图标内容自定（建议：圆角底色 + 白色“记”字或“¥”符号的简洁图案；maskable 版本留足安全边距）。

### 2. 图标生成（无依赖）

用临时 Node 脚本生成 PNG：手写 PNG 编码（IHDR/IDAT/IEND，`zlib.deflateSync` 压缩扫描线，每行前置 filter 字节 0），逐像素画图（圆角矩形/圆形底、简单几何图形或点阵文字）。不要用 canvas（Node 没有），不要装包。脚本运行完删除。

### 3. `sw.js`（Service Worker，传统脚本）

- 顶部声明 `const CACHE = "qingji-v1"` 之类的常量（值必须含数字），以及 `const PRECACHE = [ "./", "./index.html", "./css/app.css", "./js/app.js", ... ]` 数组，至少 3 个带引号的实际文件路径（不算 `"./"` 和 `"/"`），**每个都必须真实存在**（包含全部 js/views、js 模块、manifest、图标）。
- `self.addEventListener('install', …)`：`event.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()))`。
- `self.addEventListener('activate', …)`：清理旧缓存，并 `event.waitUntil(self.clients.claim())`（页面刷新后必须被控制：`navigator.serviceWorker.controller` 非空）。
- `self.addEventListener('fetch', …)`：仅处理同源 GET 请求；缓存命中直接返回（`caches.match(`），未命中则走网络并把成功响应放入缓存（网络优先用于导航请求亦可，但必须保证**离线刷新 `/` 与 `index.html` 能返回缓存的页面**）。不要缓存非 GET 或跨域请求。
- 安装失败（任一文件 404）会让整次 install 失败，所以 PRECACHE 必须准确。

### 4. `index.html`

- `<head>` 中加入 `<link rel="manifest" href="manifest.webmanifest">`、`<meta name="mobile-web-app-capable" content="yes">`、`<link rel="apple-touch-icon" href="icons/icon-192.png">`（文件名以你实际生成的为准）。
- 在主脚本里注册 SW：`if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})`（注册失败不能抛未处理拒绝；HTTP 非 localhost 环境下浏览器会拒绝注册，吞掉错误即可）。
- `css/app.css` 的 `.tabbar` 规则已含 `env(safe-area-inset-bottom)`，不要改动 css；若测试该项失败请在汇报里说明。

### 5. 测试会做的浏览器验证（E2E）

- 加载页面 → `await navigator.serviceWorker.ready` → `location.reload()` → `navigator.serviceWorker.controller` 非空。
- `context.setOffline(true)` 后再次刷新：底部仍有 4 个 tab，进入 `#/stats` 能渲染 `stat-expense`。

## 自检

```
node tests/t209.mjs
node tests/run-all.mjs t204 t205 t206 t207 t208
```

退出码 0 才算完成。

## 汇报（≤6 行中文）

- 改了/新增了哪些文件
- verify 命令与退出码
- 与卡片/测试不一致之处、自主决定的细节（图标画法、缓存策略）
- 未完成/有疑问之处（没有写“无”）
