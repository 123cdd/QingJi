# 任务卡 T-231：离线 APK 打包 —— Capacitor 壳 + www 静态产物 + 原生 Preferences 存储桥，产出 dist/qingji.apk 与安装说明

背景：用户明确要求交付**离线运行的安卓应用**（不是浏览器页面），数据存在原生存储。应用本体是纯静态 ES modules（无构建步骤），本卡只增加「打包成 APK」的工程链路，不改变应用功能。

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t231.mjs`（本卡契约，以它为准）、`js/storage.js`（T-230：原生模式下 `await import('./native-bridge.js')` 取默认导出 `{ keys, get, set, remove }`）、`js/app.js`（Service Worker 注册处、`__QINGJI_STORAGE_KIND__`）、`index.html`、`manifest.webmanifest`、`sw.js`、`icons/`、`package.json`（当前只有 playwright-core 之类的测试依赖）、`.gitignore`。

## 环境事实（已探明，直接用）

- Node v26 / npm 11；JDK 17 在 `C:\Users\29359\.jdks\ms-17.0.18`，JDK 21 在 `C:\Users\29359\.jdks\openjdk-21.0.2`（Capacitor 9 的 Android 工程需要 **Java 21**）；Android SDK 在 `C:\Users\29359\AppData\Local\Android\Sdk`（platforms android-36/36.1，build-tools 35～37），`ANDROID_HOME` 未设置。没有连接真机/模拟器（本卡只要求构建成功，不要求安装运行）。
- npm 仓库与 services.gradle.org 可访问。首次 Gradle 构建会下载发行版与依赖，可能 5～15 分钟；**你必须自己先把完整构建跑通一次**（预热缓存），再交付，这样 verify（超时 20 分钟）才能通过。
- 当前没有 `android/`、`www/`、`dist/` 目录。

## 允许修改的文件（仅这些）

- `package.json`、`package-lock.json`、`capacitor.config.json`、`scripts/`（新建 `build-www.mjs`、`build-apk.mjs`）、`native/bridge.js`（新建）、`android/`（由 `npx cap add android` 生成并可调整）、`www/`（构建产物）、`dist/`（产物 + `INSTALL.md`）、`.gitignore`、`js/app.js`、`js/storage.js`

**禁止**修改其他任何文件（含 `tests/`、`css/`、`js/views/`、`index.html`、`manifest.webmanifest`、`sw.js`、`AGENTS.md`）。可以读测试、运行 `node scripts/build-apk.mjs && node tests/t231.mjs`。

## 必须做到（以 tests/t231.mjs 为准）

1. **依赖**：`package.json` 增加 `dependencies`：`@capacitor/core`、`@capacitor/preferences`、`@capacitor/app`（返回键处理）；`devDependencies`：`@capacitor/cli`、`@capacitor/android`、`esbuild`。保持 `"type": "module"`（若当前不是，不要改，改用 `.mjs` 脚本）。脚本：`"build:www": "node scripts/build-www.mjs"`、`"build:apk": "node scripts/build-apk.mjs"`。`npm install` 生成 `package-lock.json`。现有测试脚本不得删除。
2. **`capacitor.config.json`**：`appId: "com.qingji.app"`、`appName: "轻记"`、`webDir: "www"`、`server.androidScheme: "https"`、`android: { allowMixedContent: false }`。
3. **`scripts/build-www.mjs`**：清空并重建 `www/`：复制 `index.html`、`js/**/*.js`、`css/**/*.css`、`icons/*.png`、`manifest.webmanifest`（**不复制** `sw.js`、`tests/`、`runs/`、`scripts/`、`node_modules/`、`android/`）；用 esbuild 把 `native/bridge.js` 打包成 `www/js/native-bridge.js`（`bundle: true, format: 'esm', platform: 'browser', minify: true`，把 `@capacitor/preferences` 一起打进去）；原生壳里不需要 Service Worker：`js/app.js` 注册 SW 的地方加判断 `window.Capacitor?.isNativePlatform?.()` 为真时跳过（其他逻辑不变）。
4. **`native/bridge.js`**：默认导出 `{ keys, get, set, remove }`，基于 `@capacitor/preferences` 的 `Preferences.keys()/get/set/remove`，`get` 返回 `string | null`，键名不做改写（store 用 `qingji.v1` 等键名原样存入 Preferences）。代码里必须出现 `Preferences`。
5. **`scripts/build-apk.mjs`**（可用 `node:child_process` 调 `npx`/`gradlew`，Windows 下 `shell: true`）：① 运行 build:www；② 没有 `android/` 就 `npx cap add android`；③ 应用图标与名称：把 `icons/icon-512.png` 复制为 `android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png`（并给 `mipmap-hdpi/xhdpi/xxhdpi` 复制 `icon-192.png`，尺寸不必精确，系统会缩放），`android/app/src/main/res/values/strings.xml` 的 `app_name` 必须是 `轻记`；④ `npx cap sync android`；⑤ 设置 `JAVA_HOME`（优先 JDK 21 路径，其次沿用环境变量）、`ANDROID_HOME`（默认 `C:\Users\29359\AppData\Local\Android\Sdk`）后执行 `android\gradlew.bat assembleDebug`（`--no-daemon`），非 0 退出时把输出尾部打印并 `process.exit(1)`；⑥ 复制 `android/app/build/outputs/apk/debug/app-debug.apk` 到 `dist/qingji.apk`，并写 `dist/INSTALL.md`；⑦ 结束时打印 APK 路径与大小。
6. **离线**：不得给 AndroidManifest 添加 `INTERNET`/`ACCESS_NETWORK_STATE` 等网络权限；不得出现 `usesCleartextTraffic="true"`。
7. **返回键**：`js/app.js` 监听 `document` 的 `backbutton` 事件（由 `@capacitor/app` 触发）：有打开的 modal/sheet 就关闭；否则 hash 不是首页就回退（`history.back()`，没有历史则去 `#/`）；已在首页则 `App.exitApp()`。用动态 `import('@capacitor/app')` 仅在原生环境加载，浏览器环境不受影响（不要把它打进应用主 bundle；esbuild 只打包 `native/bridge.js`，所以返回键逻辑请放到 `native/` 目录下一个单独文件 `native/back-button.js`，同样由 build-www 打包成 `www/js/back-button.js`，`js/app.js` 在原生环境下动态 import 它）。
8. **`.gitignore`**：追加 `node_modules/`、`www/`、`android/app/build/`、`android/build/`、`android/.gradle/`、`android/capacitor-cordova-android-plugins/`、`android/local.properties`、`*.log`；**不要忽略 `dist/`**（APK 是交付物；但 `dist/*.log` 可忽略）。`android/` 的其余源码（Gradle 配置、Manifest、res）要入库。
9. **`dist/INSTALL.md`**（中文）：安装方法（数据线 `adb install dist/qingji.apk`；或把 APK 传到手机后点开安装，允许「安装未知应用」）、系统要求（Android 8+）、数据存放位置（应用私有目录，卸载即清除，换机前先在设置页导出备份）、如何重新构建（`npm install` → `npm run build:apk`）、已知限制（debug 签名、未上应用商店）。
10. 所有产物必须自包含：`www/index.html` 以相对路径加载 `js/app.js`；`www/` 内任何文件都不得引用外部域名（`localhost`/`127.0.0.1` 除外）。

## 交付

完成后运行 `node scripts/build-apk.mjs && node tests/t231.mjs`，再运行 `node tests/run-all.mjs t230 t204 t209`（浏览器路径不能回归）。全绿后在最终回复里给出：改动文件清单、构建耗时、APK 路径与大小、`aapt2 dump badging` 的包名/标签行、契约不合理之处。不要自己 commit。
