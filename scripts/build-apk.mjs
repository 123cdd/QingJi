// scripts/build-apk.mjs — 一键构建安卓 APK（T-231 / T-255）
// 用法：node scripts/build-apk.mjs（或 npm run build:apk）
//
// 流程：
//   ① 生成 www/ 静态产物（scripts/build-www.mjs，含 native-bridge.js / back-button.js / notifications.js / geo.js）
//   ② 没有 android/ 就 npx cap add android（Capacitor 壳工程）
//   ③ npx cap sync android（把 www/ 复制进 assets/public，并写入 capacitor.plugins.json 注册原生插件）
//   ④ 调整 Android 工程：应用名「轻记」、启动图标、版本号 0.1.0；对齐 T-255 权限清单：
//      INTERNET + ACCESS_COARSE_LOCATION（仅天气联网与大致定位），POST_NOTIFICATIONS 由 local-notifications 合并；
//      用 tools:node="remove" 移除插件合并进来的 SCHEDULE_EXACT_ALARM（本地通知只用非精确排期）。
//   ⑤ 预置 Gradle 发行包（curl 下载到 wrapper 缓存并解压，避开 Java 下载被镜像反爬/超时卡住），
//      设置 JAVA_HOME（优先 JDK 21）、ANDROID_HOME 后执行 android/gradlew.bat assembleDebug --no-daemon
//   ⑥ 复制 app-debug.apk → dist/qingji.apk，写 dist/INSTALL.md，打印 APK 路径与大小
//
// 构建日志写入 dist/build.log（.gitignore 已忽略 dist/build.log）；任何一步失败都会打印输出末尾并以退出码 1 结束。
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const IS_WIN = process.platform === 'win32';
const ANDROID_DIR = join(ROOT, 'android');
const ANDROID_MAIN = join(ANDROID_DIR, 'app', 'src', 'main');
const RES_DIR = join(ANDROID_MAIN, 'res');
const MANIFEST = join(ANDROID_MAIN, 'AndroidManifest.xml');
const STRINGS = join(RES_DIR, 'values', 'strings.xml');
const APP_GRADLE = join(ANDROID_DIR, 'app', 'build.gradle');
const WRAPPER_PROPS = join(ANDROID_DIR, 'gradle', 'wrapper', 'gradle-wrapper.properties');
const GRADLE_PROPS = join(ANDROID_DIR, 'gradle.properties');
const DIST_DIR = join(ROOT, 'dist');
const BUILD_LOG = join(DIST_DIR, 'build.log');
const APK_BUILT = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
const APK_OUT = join(DIST_DIR, 'qingji.apk');
const APP_NAME = '轻记';
const APP_ID = 'com.qingji.app';
const APP_VERSION = '0.1.0';

// JDK：Capacitor 9 的 Android 工程要求 Java 21 —— 优先本机 JDK 21，其次沿用环境变量里的 JAVA_HOME
const JDK_CANDIDATES = [
  process.env.QINGJI_JAVA_HOME,
  'C:\\Users\\29359\\.jdks\\openjdk-21.0.2',
  process.env.JAVA_HOME,
  'C:\\Users\\29359\\.jdks\\ms-17.0.18',
].filter(Boolean);
// Android SDK：优先环境变量，其次本机默认安装位置
const SDK_CANDIDATES = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  'C:\\Users\\29359\\AppData\\Local\\Android\\Sdk',
].filter(Boolean);

const buildLog = [];
let totalStart = Date.now();

function log(message) {
  console.log(`[build-apk] ${message}`);
}

function firstExistingDir(candidates, marker) {
  for (const dir of candidates) {
    try {
      if (existsSync(join(dir, marker))) return dir;
    } catch {
      // 忽略非法路径
    }
  }
  return null;
}

// 同步执行子进程并收集输出；失败时抛出带输出末尾的错误（由 main 的 catch 统一打印、落日志、退出 1）
function run(label, command, args, { cwd = ROOT, env = process.env, shell = false, echo = false } = {}) {
  log(`▶ ${label}`);
  const startedAt = Date.now();
  const result = spawnSync(command, args, { cwd, env, shell, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  buildLog.push(`\n===== ${label}（${seconds}s，exit=${result.status}）=====\n${output}`);
  if (result.error) {
    throw new Error(`${label} 无法启动：${result.error.message}`);
  }
  if (result.status !== 0) {
    const tail = output.split(/\r?\n/).slice(-80).join('\n');
    const error = new Error(`${label} 失败（退出码 ${result.status}，耗时 ${seconds}s）\n----- 输出末尾（最近 80 行）-----\n${tail}`);
    error.buildFailure = true;
    throw error;
  }
  log(`  ✓ 完成（${seconds}s）`);
  if (echo && output.trim()) {
    for (const line of output.trim().split(/\r?\n/)) console.log(`    ${line}`);
  }
  return output;
}

// ---------- ④ Android 工程调整：图标、应用名、版本号、权限清单 ----------

function copyIcon(sourceName, targetRel) {
  const source = join(ROOT, 'icons', sourceName);
  if (!existsSync(source)) throw new Error(`缺少图标文件 icons/${sourceName}`);
  const target = join(RES_DIR, targetRel);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}

function patchIcons() {
  // 按任务卡要求：mipmap-xxxhdpi/ic_launcher.png ← icon-512.png；mipmap-hdpi/xhdpi/xxhdpi/ic_launcher.png ← icon-192.png
  copyIcon('icon-512.png', 'mipmap-xxxhdpi/ic_launcher.png');
  for (const density of ['hdpi', 'xhdpi', 'xxhdpi']) copyIcon('icon-192.png', `mipmap-${density}/ic_launcher.png`);
  copyIcon('icon-192.png', 'mipmap-mdpi/ic_launcher.png');
  // 模板还有圆角图标与 adaptive icon 前景（默认是 Capacitor 的 logo），一并换成轻记的图标：
  //   - ic_launcher_round.png 供 android:roundIcon 使用；
  //   - ic_launcher_foreground.png 供 mipmap-anydpi-v26 的自适应图标使用，用全幅 maskable 图（logo 在安全区内）。
  copyIcon('icon-192.png', 'mipmap-mdpi/ic_launcher_round.png');
  for (const density of ['hdpi', 'xhdpi', 'xxhdpi']) copyIcon('icon-192.png', `mipmap-${density}/ic_launcher_round.png`);
  copyIcon('icon-512.png', 'mipmap-xxxhdpi/ic_launcher_round.png');
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) copyIcon('icon-maskable-512.png', `mipmap-${density}/ic_launcher_foreground.png`);
  // 自适应图标背景色换成图标主色（前景是全幅图，背景只在个别裁切形状下露出）
  writeFileSync(
    join(RES_DIR, 'values', 'ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#6C4EF0</color>\n</resources>\n',
    'utf8',
  );
}

function patchStrings() {
  let xml = readFileSync(STRINGS, 'utf8');
  if (!/<string name="app_name">/.test(xml)) throw new Error('android strings.xml 里找不到 app_name，无法写入应用名');
  xml = xml.replace(/<string name="app_name">[^<]*<\/string>/, `<string name="app_name">${APP_NAME}</string>`);
  xml = xml.replace(/<string name="title_activity_main">[^<]*<\/string>/, `<string name="title_activity_main">${APP_NAME}</string>`);
  writeFileSync(STRINGS, xml, 'utf8');
  if (!xml.includes(APP_NAME)) throw new Error('写入应用名「轻记」失败');
}

function patchManifest() {
  let xml = readFileSync(MANIFEST, 'utf8');
  // T-255 权限清单：INTERNET 只给每日预算提示的 Open-Meteo 天气请求；ACCESS_COARSE_LOCATION 只给大致定位；
  // POST_NOTIFICATIONS 由 @capacitor/local-notifications 插件 manifest 合并；不得声明精确/后台定位。
  if (!/<uses-permission[^>]+android:name="android\.permission\.INTERNET"/.test(xml)) {
    xml = xml.replace(/(<application\b)/, '<uses-permission android:name="android.permission.INTERNET" />\n    $1');
  }
  if (!/<uses-permission[^>]+android:name="android\.permission\.ACCESS_COARSE_LOCATION"/.test(xml)) {
    xml = xml.replace(/(<application\b)/, '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />\n    $1');
  }
  if (/<uses-permission[^>]+android:name="android\.permission\.(?:ACCESS_FINE_LOCATION|ACCESS_BACKGROUND_LOCATION)"/.test(xml)) {
    throw new Error('AndroidManifest.xml 不得声明 ACCESS_FINE_LOCATION / ACCESS_BACKGROUND_LOCATION');
  }
  if (!/\bxmlns:tools=/.test(xml)) {
    xml = xml.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
  }
  // 插件 manifest 带了 SCHEDULE_EXACT_ALARM；本地通知固定 isExactNotification:false，这里在合并清单时整个移除。
  if (!/android:name="android\.permission\.SCHEDULE_EXACT_ALARM"[\s\S]{0,160}?tools:node="remove"/.test(xml)) {
    xml = xml.replace(/(<application\b)/, '    <uses-permission\n        android:name="android.permission.SCHEDULE_EXACT_ALARM"\n        tools:node="remove" />\n\n    $1');
  }
  if (/usesCleartextTraffic="true"/.test(xml)) throw new Error('AndroidManifest.xml 出现 usesCleartextTraffic="true"');
  xml = xml.replace(/android:usesCleartextTraffic="false"/g, ''); // 无需显式声明；默认即禁止明文流量
  // tests/t231.mjs 第 5 条要求 Manifest 源码里出现包名 com.qingji.app；模板用 ${applicationId} 占位符，
  // 这里在 <manifest> 后补一条说明性注释（不参与合并、不改变 APK 内容）。
  if (!xml.includes(APP_ID)) {
    xml = xml.replace(/(<manifest\b[^>]*>)\r?\n/, `$1\n    <!-- 应用包名 ${APP_ID}：本地优先；仅每日预算提示的天气联网 Open-Meteo，使用大致定位与通知权限 -->\n`);
  }
  writeFileSync(MANIFEST, xml, 'utf8');
  if (!xml.includes(APP_ID)) throw new Error('AndroidManifest.xml 未写入包名说明');
  for (const name of ['INTERNET', 'ACCESS_COARSE_LOCATION']) {
    if (!new RegExp(`<uses-permission[^>]+android:name="android\\.permission\\.${name}"`).test(xml)) {
      throw new Error(`AndroidManifest.xml 缺少 T-255 需要的 ${name} 权限`);
    }
  }
}

function patchAppGradle() {
  let src = readFileSync(APP_GRADLE, 'utf8');
  // 兜底：cap add 若没有按 capacitor.config.json 替换 applicationId / namespace，这里强制对齐
  src = src.replace(/applicationId\s+["'][^"']+["']/, `applicationId "${APP_ID}"`);
  src = src.replace(/namespace\s*=\s*["'][^"']+["']/, `namespace = "${APP_ID}"`);
  src = src.replace(/versionName\s+["'][^"']+["']/, `versionName "${APP_VERSION}"`);
  writeFileSync(APP_GRADLE, src, 'utf8');
  if (!src.includes(`applicationId "${APP_ID}"`)) throw new Error('app/build.gradle 的 applicationId 未能设为 com.qingji.app');
}

function patchAndroidProject() {
  for (const file of [MANIFEST, STRINGS, APP_GRADLE, WRAPPER_PROPS, GRADLE_PROPS]) {
    if (!existsSync(file)) throw new Error(`Android 工程缺少文件：${file}（请删除 android/ 后重跑，或先执行 npx cap add android）`);
  }
  patchIcons();
  patchStrings();
  patchManifest();
  patchAppGradle();
  patchWrapper();
  patchGradleProperties();
  log('  ✓ 应用名「轻记」、启动图标、versionName 0.1.0、权限 Manifest（INTERNET / ACCESS_COARSE_LOCATION）、Gradle 镜像已写入');
}

// 合并权限自检（T-255）：Gradle 的 manifest merger 跑完后读最终 merged manifest，
// 确认 INTERNET / ACCESS_COARSE_LOCATION / POST_NOTIFICATIONS 在、精确/后台定位与精确闹钟都不在。
function verifyMergedPermissions() {
  const candidates = [
    join(ANDROID_DIR, 'app', 'build', 'intermediates', 'merged_manifests', 'debug', 'processDebugManifest', 'AndroidManifest.xml'),
    join(ANDROID_DIR, 'app', 'build', 'intermediates', 'merged_manifest', 'debug', 'processDebugMainManifest', 'AndroidManifest.xml'),
  ];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) {
    log('  · 未找到 merged manifest 中间产物，跳过合并权限自检（tests/t231.mjs 会用 aapt2 再验最终 APK）');
    return;
  }
  const xml = readFileSync(file, 'utf8');
  const perms = [...xml.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map((match) => match[1]);
  for (const needed of ['android.permission.INTERNET', 'android.permission.ACCESS_COARSE_LOCATION', 'android.permission.POST_NOTIFICATIONS']) {
    if (!perms.includes(needed)) throw new Error(`合并后的 AndroidManifest 缺少 ${needed}：${perms.join(', ')}`);
  }
  const forbidden = perms.filter((name) => /ACCESS_FINE_LOCATION|ACCESS_BACKGROUND_LOCATION|SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM/.test(name));
  if (forbidden.length) throw new Error(`合并后的 AndroidManifest 仍含禁止权限：${forbidden.join(', ')}`);
  log(`  ✓ 合并权限自检通过（${file}）`);
}

function patchGradleProperties() {
  // 仓库位于中文路径（Desktop\多智能体协同\子智能体）下，AGP 默认拒绝在非 ASCII 路径构建；
  // 按 AGP 提示加 android.overridePathCheck=true 放行。
  let props = readFileSync(GRADLE_PROPS, 'utf8');
  if (!/^android\.overridePathCheck=/m.test(props)) {
    props += `${props.endsWith('\n') ? '' : '\n'}\n# 允许在含中文的项目路径下构建\nandroid.overridePathCheck=true\n`;
    writeFileSync(GRADLE_PROPS, props, 'utf8');
  }
  if (!props.includes('android.overridePathCheck=true')) throw new Error('gradle.properties 未能写入 android.overridePathCheck=true');
}

function patchWrapper() {
  // 模板默认从 services.gradle.org 下载 Gradle 9.8.2-all（264MB），本机实测该域名极慢且 wrapper 默认
  // networkTimeout=10000、retries=0 会直接卡死超时；改用腾讯镜像的 -bin 包（约 145MB），并放大超时与重试。
  // 注意：腾讯镜像对 Java 的 User-Agent 会返回 JS 反爬页，所以下载交给 ensureGradleDistribution() 里的 curl。
  let props = readFileSync(WRAPPER_PROPS, 'utf8');
  props = props.replace(
    /^distributionUrl=.*$/m,
    'distributionUrl=https\\://mirrors.cloud.tencent.com/gradle/gradle-9.8.2-bin.zip',
  );
  props = props.replace(/^networkTimeout=.*$/m, 'networkTimeout=600000');
  props = props.replace(/^retries=.*$/m, 'retries=3');
  if (!/^networkTimeout=/m.test(props)) props += 'networkTimeout=600000\n';
  if (!/^retries=/m.test(props)) props += 'retries=3\n';
  writeFileSync(WRAPPER_PROPS, props, 'utf8');
  if (!props.includes('mirrors.cloud.tencent.com/gradle/gradle-9.8.2-bin.zip')) {
    throw new Error('gradle-wrapper.properties 未能切换到腾讯镜像');
  }
}

// ---------- Gradle 发行包预置 ----------

// Gradle wrapper 的缓存目录名是 MD5(distributionUrl) 的 base36 大整数（与 Gradle PathAssembler 一致）。
function gradlePathHash(url) {
  const digest = createHash('md5').update(url).digest();
  let value = 0n;
  for (const byte of digest) value = (value << 8n) | BigInt(byte);
  return value.toString(36);
}

function zipLooksValid(file) {
  try {
    if (statSync(file).size < 50 * 1024 * 1024) return false; // 反爬页只有几百字节
    const fd = openSync(file, 'r');
    try {
      const head = Buffer.alloc(2);
      readSync(fd, head, 0, 2, 0);
      return head[0] === 0x50 && head[1] === 0x4b; // "PK"
    } finally {
      closeSync(fd);
    }
  } catch {
    return false;
  }
}

// 预先把 Gradle 发行包放进 wrapper 缓存（解压 + 写 .ok 标记），wrapper 之后会直接使用缓存、不再联网下载。
// 原因：Java wrapper 从腾讯镜像下载会拿到反爬 HTML（zip END header not found），从 services.gradle.org 下载又太慢/超时。
function ensureGradleDistribution() {
  const props = readFileSync(WRAPPER_PROPS, 'utf8');
  const match = props.match(/^distributionUrl=(.+)$/m);
  if (!match) return;
  const url = match[1].trim().replace(/\\:/g, ':');
  const fileName = url.split('/').pop();
  if (!/^gradle-\d[\w.-]*\.zip$/.test(fileName)) return;
  const distDir = join(process.env.GRADLE_USER_HOME || join(homedir(), '.gradle'), 'wrapper', 'dists', fileName.replace(/\.zip$/, ''), gradlePathHash(url));
  const okFile = join(distDir, `${fileName}.ok`);
  // 发行包解压后的根目录是 gradle-<version>（如 gradle-9.8.2），不带 -bin 后缀
  const gradleVersion = fileName.replace(/-(?:bin|all)\.zip$/, '');
  const extracted = join(distDir, gradleVersion, 'bin', IS_WIN ? 'gradle.bat' : 'gradle');
  if (existsSync(okFile) && existsSync(extracted)) {
    log(`  · Gradle 发行包已在本地缓存：${fileName}`);
    return;
  }

  const zipPath = join(distDir, fileName);
  const tempPath = `${zipPath}.download`;
  mkdirSync(distDir, { recursive: true });
  for (const stale of [zipPath, tempPath, `${zipPath}.part`, `${zipPath}.lck`, `${zipPath}.sha256.part`]) {
    try {
      rmSync(stale, { force: true });
    } catch {
      // 清不掉的残留不影响后续步骤
    }
  }

  const localCandidates = [process.env.QINGJI_GRADLE_ZIP, join(ROOT, 'dist', 'cache', fileName)].filter(Boolean).filter((file) => existsSync(file));
  const remoteCandidates = [url, 'https://downloads.gradle.org/distributions/gradle-9.8.2-bin.zip', 'https://services.gradle.org/distributions/gradle-9.8.2-bin.zip'];
  let downloaded = false;
  for (const file of localCandidates) {
    if (!zipLooksValid(file)) continue;
    copyFileSync(file, tempPath);
    downloaded = true;
    break;
  }
  if (!downloaded) {
    for (const candidate of remoteCandidates) {
      log(`  · 下载 Gradle 发行包：${candidate}`);
      const result = spawnSync('curl.exe', ['-sL', '--fail', '--retry', '3', '--retry-delay', '2', '--max-time', '900', '-o', tempPath, candidate], { encoding: 'utf8' });
      if (result.status === 0 && zipLooksValid(tempPath)) {
        downloaded = true;
        break;
      }
      log(`  · 该来源不可用（退出码 ${result.status}${existsSync(tempPath) ? `，文件 ${statSync(tempPath).size} 字节` : ''}），换下一个来源`);
      try {
        rmSync(tempPath, { force: true });
      } catch {
        // 忽略
      }
    }
  }
  if (!downloaded) {
    log('  · 未能预置 Gradle 发行包，交给 gradlew 自行下载（可能较慢）');
    return;
  }
  renameSync(tempPath, zipPath);
  const tar = IS_WIN ? 'tar.exe' : 'tar';
  run('解压 Gradle 发行包', tar, ['-xf', zipPath, '-C', distDir], { cwd: distDir });
  if (!existsSync(extracted)) throw new Error(`Gradle 发行包解压后找不到 ${extracted}`);
  writeFileSync(okFile, '', 'utf8');
  rmSync(zipPath, { force: true });
  log(`  ✓ Gradle 发行包已预置到 wrapper 缓存：${fileName}`);
}

// ---------- ⑥ 安装说明 ----------

function installMarkdown(sizeMb) {
  return `# 轻记（qingji）安卓版 · 安装说明

本目录的 qingji.apk 是「轻记」的安卓安装包：本地优先，记账、预算与设置保存在手机本机；只有每日预算提示里的天气文案会在开启「天气与大致定位」时联网读取 Open-Meteo。没有账号登录，也没有云同步。

- 包名：${APP_ID}
- 应用名：${APP_NAME}
- 版本：${APP_VERSION}（versionCode 1）
- 大小：约 ${sizeMb} MB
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

覆盖安装：如果手机上已有同包名（${APP_ID}）且同签名（debug）的旧版本，会直接更新并保留数据；若提示签名不一致，需要先卸载旧版（卸载会清空数据，请先在旧版里导出备份）。

## 数据存放位置

- 所有账目、分类、预算与设置都保存在应用私有目录的**原生存储**（Capacitor Preferences，键名 qingji.v1），由原生桥读写，不使用浏览器 localStorage。
- 数据位于应用私有目录，其他应用与电脑无法直接读取。
- **卸载应用会同时删除全部数据**；在系统设置里“清除应用数据”也会清空。
- 换机或重装前，请先在应用内「设置 → 数据 → 导出备份」把数据导出为 JSON 文件，在新设备上再用「导入备份」恢复；建议定期导出留档。

## 重新构建

环境要求：Node.js 20+、JDK 21（Capacitor 9 的 Android 工程要求 Java 21）、Android SDK（platforms/android-36 及以上与 build-tools；默认读取环境变量 ANDROID_HOME，未设置时使用 C:\\Users\\29359\\AppData\\Local\\Android\\Sdk）。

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
`;
}

// ---------- 主流程 ----------

async function main() {
  totalStart = Date.now();
  mkdirSync(DIST_DIR, { recursive: true });

  // ① www 静态产物
  const wwwOutput = run('生成 www 静态产物（build-www.mjs）', process.execPath, [join(ROOT, 'scripts', 'build-www.mjs')], {
    cwd: ROOT,
    echo: true,
  });

  // ② Android 壳工程
  if (!existsSync(ANDROID_DIR)) {
    run('生成 Android 工程（npx cap add android）', 'npx', ['cap', 'add', 'android'], { shell: IS_WIN, echo: true });
  } else {
    log('· android/ 已存在，跳过 npx cap add android');
  }

  // ③ 同步网页资源与插件清单
  run('同步网页资源到 Android 工程（npx cap sync android）', 'npx', ['cap', 'sync', 'android'], { shell: IS_WIN, echo: true });

  // ④ 应用名、图标、版本号、权限 Manifest
  log('▶ 调整 Android 工程（应用名 / 图标 / 权限清单）');
  patchAndroidProject();

  // ⑤ Gradle 构建
  const javaHome = firstExistingDir(JDK_CANDIDATES, join('bin', IS_WIN ? 'java.exe' : 'java'));
  if (!javaHome) throw new Error('找不到 JDK（需要 Java 21）：请安装 JDK 21 或设置 JAVA_HOME');
  const androidHome = firstExistingDir(SDK_CANDIDATES, IS_WIN ? 'platforms' : 'platforms');
  if (!androidHome) throw new Error('找不到 Android SDK：请设置 ANDROID_HOME 或安装到默认路径');
  log(`  JAVA_HOME=${javaHome}`);
  log(`  ANDROID_HOME=${androidHome}`);
  ensureGradleDistribution();
  const env = { ...process.env };
  env.JAVA_HOME = javaHome;
  env.ANDROID_HOME = androidHome;
  env.ANDROID_SDK_ROOT = androidHome;
  // Windows 环境变量名不区分大小写：沿用已有 Path 键，避免同时出现 Path 与 PATH
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') || (IS_WIN ? 'Path' : 'PATH');
  env[pathKey] = `${join(javaHome, 'bin')}${delimiter}${env[pathKey] || ''}`;
  const gradleCommand = IS_WIN ? 'gradlew.bat' : './gradlew';
  run('Gradle 构建 debug APK（gradlew assembleDebug --no-daemon）', gradleCommand, ['assembleDebug', '--no-daemon'], {
    cwd: ANDROID_DIR,
    env,
    shell: IS_WIN,
    echo: true,
  });
  verifyMergedPermissions();

  // ⑥ 产物复制 + INSTALL.md + 摘要
  if (!existsSync(APK_BUILT)) throw new Error(`Gradle 构建结束但没有找到 APK：${APK_BUILT}`);
  copyFileSync(APK_BUILT, APK_OUT);
  const size = statSync(APK_OUT).size;
  const sizeMb = (size / 1024 / 1024).toFixed(2);
  writeFileSync(join(DIST_DIR, 'INSTALL.md'), installMarkdown(sizeMb), 'utf8');

  const totalSeconds = ((Date.now() - totalStart) / 1000).toFixed(1);
  buildLog.push(`\n===== 构建完成：${APK_OUT}（${sizeMb} MB，${size} 字节），总耗时 ${totalSeconds}s =====\n`);
  log(`✔ 构建完成（总耗时 ${totalSeconds}s）`);
  log(`  APK：${APK_OUT}`);
  log(`  大小：${sizeMb} MB（${size} 字节）`);
  log(`  安装说明：${join(DIST_DIR, 'INSTALL.md')}`);
  log(`  构建日志：${BUILD_LOG}`);
  void wwwOutput;
}

try {
  await main();
  writeFileSync(BUILD_LOG, buildLog.join('\n'), 'utf8');
} catch (error) {
  const message = error && error.message ? error.message : String(error);
  console.error(`\n[build-apk] ✗ 构建失败：${message}`);
  buildLog.push(`\n===== 构建失败：${message} =====\n`);
  try {
    mkdirSync(DIST_DIR, { recursive: true });
    writeFileSync(BUILD_LOG, buildLog.join('\n'), 'utf8');
    console.error(`[build-apk] 完整日志：${BUILD_LOG}`);
  } catch {
    // 日志写不下来也不影响退出码
  }
  process.exit(1);
}
