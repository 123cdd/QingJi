# 轻记（qingji）安卓版 · 安装说明

本目录的 qingji.apk 是「轻记」的安卓安装包：本地优先，记账、预算与设置保存在手机本机；只有每日预算提示里的天气文案会在开启「天气与大致定位」时联网读取 Open-Meteo。没有账号登录，也没有云同步。

- 包名：com.qingji.app
- 应用名：轻记
- 版本：0.1.0（versionCode 1）
- 大小：约 17.93 MB
- 系统要求：Android 8.0 及以上（minSdkVersion 26）

## 权限与联网范围

- INTERNET：仅当你在设置里开启每日预算提示的「天气与大致定位」时，用于请求 Open-Meteo 天气接口（api.open-meteo.com）；不上传账目，不接广告、统计或云同步。
- ACCESS_COARSE_LOCATION：只用于上述天气文案的大致定位，仅在前台、在你开启该功能后申请；不申请精确位置，不申请后台定位，也不在后台定位。
- POST_NOTIFICATIONS：每日记账提醒与每日预算提示的通知权限（Android 13 及以上需要授权）；两条通知都用本机本地通知排期。
- 不申请精确闹钟：本地通知使用 isExactNotification:false 的非精确排期，不申请 SCHEDULE_EXACT_ALARM 或 USE_EXACT_ALARM。
- 不开定位、不给通知权限时，应用照常可以记账；拒绝定位后天气功能关闭，拒绝通知后不排期。所有账目、预算与设置只保存在本机。

## 安装方法

### 方式一：数据线 + adb（推荐）
1. 手机打开「设置 → 关于手机 → 连点版本号」开启开发者选项，再打开「USB 调试」；
2. 用数据线连接电脑，在电脑上装好 Android SDK Platform Tools 后，在项目根目录执行：

       adb install -r dist/qingji.apk

   也可以先把 APK 复制到手机存储再执行：adb install -r /sdcard/Download/qingji.apk

### 方式二：把 APK 传到手机后点开安装
1. 把 dist/qingji.apk 通过聊天工具、网盘或蓝牙传到手机，保存到“下载”目录；
2. 用手机文件管理器点开 qingji.apk；
3. 首次安装会被系统拦截，按提示进入设置，允许该文件管理器或来源「安装未知应用」，再返回继续安装；
4. 显示“已安装”后，在桌面或应用列表里找到「轻记」打开即可。

覆盖安装：如果手机上已有同包名（com.qingji.app）且同签名（debug）的旧版本，会直接更新并保留数据；若提示签名不一致，需要先卸载旧版（卸载会清空数据，请先在旧版里导出备份）。

## 数据存放位置

- 所有账目、分类、预算与设置都保存在应用私有目录的**原生存储**（Capacitor Preferences，键名 qingji.v1），由原生桥读写，不使用浏览器 localStorage。
- 数据位于应用私有目录，其他应用与电脑无法直接读取。
- **卸载应用会同时删除全部数据**；在系统设置里“清除应用数据”也会清空。
- 换机或重装前，请先在应用内「设置 → 数据 → 导出备份」把数据导出为 JSON 文件，在新设备上再用「导入备份」恢复；建议定期导出留档。

## 重新构建

环境要求：Node.js 20+、JDK 21（Capacitor 9 的 Android 工程要求 Java 21）、Android SDK（platforms/android-36 及以上与 build-tools；默认读取环境变量 ANDROID_HOME，未设置时使用 C:\Users\29359\AppData\Local\Android\Sdk）。

在项目根目录执行：

    npm install
    npm run build:apk

脚本依次完成：生成 www/ 静态产物（build:www）→ 若没有 android/ 则 npx cap add android → npx cap sync android → 写入应用名/图标/权限清单 → Gradle assembleDebug → 合并权限自检 → 复制产物为 dist/qingji.apk 并重写本说明。首次构建需要联网下载 Gradle 与依赖（可能 5～15 分钟），之后有缓存会快很多；构建日志在 dist/build.log。

只想刷新网页产物、不做 APK：执行 npm run build:www。

## 已知限制

- **debug 签名**：这是开发调试签名的安装包，不是发布签名，也未上架任何应用商店；不支持应用内自动更新，更新请手动重新安装新 APK。
- 覆盖升级要求新旧 APK 用同一个 debug keystore 签名（同一台电脑构建）；换机器构建后若提示签名不一致，需先卸载旧包（会清数据，请先备份）。
- 本地优先：没有账号登录、云同步、联网备份或在线统计；账目、预算与设置只在本机（只有每日预算提示的天气文案会联网 Open-Meteo）。
- 冷启动速度与页面渲染依赖系统 Android System WebView 的版本，建议保持其更新。
- 目前只提供 Android 安装包；iOS 未打包。
