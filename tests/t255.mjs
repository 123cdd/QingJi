// T-255 权限落地、原生桥与本地优先交付
// 契约（实现须满足，测试由 lead 维护）：
//   1. android/.../AndroidManifest.xml 声明 INTERNET 与 ACCESS_COARSE_LOCATION（不新增精确/后台定位）。
//   2. native/geo.js 使用 @capacitor/geolocation（check/requestPermissions、enableHighAccuracy:false）；
//      js/weather.js 仅在 native 壳动态 import('./geo.js')，浏览器继续用 navigator.geolocation。
//      native/notifications.js 使用 @capacitor/local-notifications（T-254 契约见 tests/t254.mjs）；
//      js/reminders.js 仅在 native 壳动态 import('./notifications.js')，浏览器保留原 PWA 路径。
//   3. scripts/build-www.mjs 只放行 api.open-meteo.com，并把两份原生桥打包到 www/js/notifications.js、
//      www/js/geo.js（esbuild bundle），构建自检与 T-231 一起守住不越权联网。
//   4. settings.js 在现有 4 页签/5 组内补帮助与关于口径：每日预算提示/月储蓄目标/弹性额度/天气/
//      大致定位/后台定位/精确闹钟/通知/本机数据；以及“不是催你省钱”的产品理念。
//   5. README.md、AGENTS.md、dist/INSTALL.md 与 build-apk.mjs 去掉“完全离线/不申请网络权限”的旧口径，
//      写明 INTERNET、ACCESS_COARSE_LOCATION、POST_NOTIFICATIONS 与 Open-Meteo / 大致定位 / 通知的实际范围。
//   6. sw.js PRECACHE 覆盖 js/ 下全部运行时模块（离线优先；天气失败静默降级）。
import { suite, test, finish, assert, read, exists } from './harness.mjs';
import { launchApp, tap, text, settingsTab, noOverflow } from './e2e.mjs';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();

suite('T-255', '权限落地、原生桥与本地优先交付');

await test('1', 'AndroidManifest：声明 INTERNET 与 ACCESS_COARSE_LOCATION，不申请精确/后台定位', async () => {
  const manifest = await read('android/app/src/main/AndroidManifest.xml');
  const permission = (name) => new RegExp(`<uses-permission[^>]+android:name="android\\.permission\\.${name}"`).test(manifest);
  assert(permission('INTERNET'), 'AndroidManifest 应声明 INTERNET');
  assert(permission('ACCESS_COARSE_LOCATION'), 'AndroidManifest 应声明 ACCESS_COARSE_LOCATION');
  assert(!permission('ACCESS_FINE_LOCATION'), '不得申请精确位置 ACCESS_FINE_LOCATION');
  assert(!permission('ACCESS_BACKGROUND_LOCATION'), '不得申请后台位置 ACCESS_BACKGROUND_LOCATION');
});

await test('2', '原生定位/通知桥：插件适配文件存在，weather/reminders 在 native 壳动态加载对应 bridge', async () => {
  assert(await exists('native/geo.js'), '应新增 native/geo.js');
  const geo = await read('native/geo.js');
  assert(/@capacitor\/geolocation/.test(geo), 'native/geo.js 应使用 @capacitor/geolocation');
  assert(/checkPermissions/.test(geo) && /requestPermissions/.test(geo), 'native/geo.js 应检查并申请定位权限');
  assert(/getCurrentPosition/.test(geo), 'native/geo.js 应调用 getCurrentPosition');
  assert(/enableHighAccuracy\s*:\s*false/.test(geo), '定位只申请大致位置，enableHighAccuracy 应为 false');
  const weather = await read('js/weather.js');
  assert(/isNativePlatform/.test(weather), 'weather.js 应识别 Capacitor 原生壳');
  assert(/import\(\s*['"]\.\/geo\.js['"]\s*\)/.test(weather), 'weather.js 原生分支应动态加载 ./geo.js');

  assert(await exists('native/notifications.js'), '应保留 native/notifications.js');
  const notices = await read('native/notifications.js');
  assert(/@capacitor\/local-notifications/.test(notices) && /LocalNotifications/.test(notices), 'native/notifications.js 应使用 @capacitor/local-notifications');
  assert(/isExactNotification\s*:\s*false/.test(notices), '不得申请精确闹钟：通知应设 isExactNotification:false');
  const reminders = await read('js/reminders.js');
  assert(/isNativePlatform/.test(reminders), 'reminders.js 应识别 Capacitor 原生壳');
  assert(/import\(\s*['"]\.\/notifications\.js['"]\s*\)/.test(reminders), 'reminders.js 原生分支应动态加载 ./notifications.js');
});

await test('3', 'build-www：允许 Open-Meteo，打包 notifications.js/geo.js 两个原生桥到 www/js/', async () => {
  const build = await read('scripts/build-www.mjs');
  assert(/api\.open-meteo\.com/.test(build), 'build-www 的外部域名白名单应放行 api.open-meteo.com');
  try {
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-www.mjs')], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    throw new Error(`build-www 失败：${error.stderr || error.message}`);
  }
  for (const [file, needle] of [
    ['www/js/notifications.js', 'local'],
    ['www/js/geo.js', 'geolocation'],
  ]) {
    assert(await exists(file), `build-www 应产出 ${file}`);
    const src = await read(file);
    assert(src.length > 1000, `${file} 看起来是空 bundle（${src.length} 字符）`);
    assert(src.toLowerCase().includes(needle), `${file} 应包含 ${needle} 插件 bundle`);
  }
});

await test('4', '设置→关于/帮助：保留 4 页签 5 组，并说明产品理念与本地/权限边界', async () => {
  const app = await launchApp({ now: '2026-01-09T09:00:00+08:00' });
  try {
    const p = app.page;
    await tap(p, 'tab-settings');
    await settingsTab(p, 'about');
    const about = await text(p, 'settings-view');
    assert(about.includes('不是催你省钱'), '关于页应说明：不是催你省钱');
    await tap(p, 'help-open');
    await p.locator('[data-testid="help-sheet"]').waitFor({ state: 'visible' });
    const help = await text(p, 'help-sheet');
    for (const phrase of ['每日预算提示', '月储蓄目标', '弹性额度', 'Open-Meteo', '大致定位', '后台定位', '精确闹钟', '通知', '本机', '不是催你省钱']) {
      assert(help.includes(phrase), `帮助说明缺少「${phrase}」口径`);
    }
    await tap(p, 'help-close');
    await noOverflow(p, 'T-255 设置');
    app.noErrors('T-255 关于与帮助');
  } finally {
    await app.close();
  }
});

await test('5', '文档与构建脚本：去掉“完全离线/不申请网络权限”旧口径，写明真实权限与平台依赖', async () => {
  const required = ['Open-Meteo', 'INTERNET', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS'];
  const banned = ['不申请网络权限', '不申请任何网络权限', '无网络权限', '完全离线', '不申请 INTERNET', '不申请 `INTERNET`'];
  for (const file of ['README.md', 'AGENTS.md', 'dist/INSTALL.md']) {
    const src = await read(file);
    for (const phrase of banned) assert(!src.includes(phrase), `${file} 仍有旧口径「${phrase}」`);
    for (const phrase of required) assert(src.includes(phrase), `${file} 缺少真实权限/联网说明「${phrase}」`);
  }
  const readme = await read('README.md');
  for (const phrase of ['@capacitor/geolocation', '@capacitor/local-notifications']) {
    assert(readme.includes(phrase), `README.md 应写明天气/通知的 Capacitor 插件依赖「${phrase}」`);
  }
  const build = await read('scripts/build-apk.mjs');
  assert(!/不申请网络权限|不申请任何网络权限|不满足离线要求|完全离线/.test(build), 'build-apk.mjs 仍写着“离线 APK/不申请网络权限”旧逻辑');
  for (const phrase of ['INTERNET', 'ACCESS_COARSE_LOCATION', 'POST_NOTIFICATIONS']) {
    assert(build.includes(phrase), `build-apk.mjs 应处理/说明权限 ${phrase}`);
  }
});

await test('6', 'sw.js PRECACHE 覆盖 js/ 下全部运行时模块；构建脚本只打包运行时源码（含原生桥）', async () => {
  const sw = await read('sw.js');
  function collect(dir) {
    const files = [];
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) files.push(...collect(rel));
      else if (entry.name.endsWith('.js')) files.push(rel);
    }
    return files;
  }
  const jsFiles = collect('js');
  assert(jsFiles.length > 0, 'js/ 应有运行时源码');
  for (const file of jsFiles) {
    assert(sw.includes(`./${file}`), `sw.js PRECACHE 缺少运行时模块 ./${file}`);
  }
  assert(sw.includes('./css/app.css') && sw.includes('./index.html'), 'sw.js PRECACHE 应包含入口与样式');
});

finish();
