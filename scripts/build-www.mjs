// scripts/build-www.mjs — 生成 Capacitor 壳用的纯静态 www/ 产物（T-231）
// 用法：node scripts/build-www.mjs（或 npm run build:www）
//
// 做的事：
//   1. 清空并重建 www/；
//   2. 复制 index.html（只改 Service Worker 注册：原生壳里跳过 SW）、js/**/*.js、css/**/*.css、
//      icons/*.png、manifest.webmanifest；**不** 复制 sw.js、tests/、runs/、scripts/、node_modules/、android/；
//   3. 用 esbuild 打包原生侧模块（把对应 Capacitor 插件一起打进去，产物自包含、无外部依赖）：
//        native/bridge.js       → www/js/native-bridge.js  （@capacitor/preferences 原生存储桥，由 js/storage.js 动态 import）
//        native/back-button.js  → www/js/back-button.js    （@capacitor/app 返回键处理，由 js/app.js 在原生壳里动态 import）
//        native/notifications.js→ www/js/notifications.js  （@capacitor/local-notifications，由 js/reminders.js 在原生壳里动态 import）
//        native/geo.js          → www/js/geo.js            （@capacitor/geolocation，由 js/weather.js 在原生壳里动态 import）
//      bundle: true, format: 'esm', platform: 'browser', minify: true；target 取 es2018，
//      让可选链/空值合并等新语法在较旧的 Android System WebView 上也能跑；
//   4. 自检：关键产物只允许引用 api.open-meteo.com（每日预算提示的天气文案），localhost / 127.0.0.1 除外；
//      与 tests/t231.mjs 第 4 条同一套规则。其余外部域名一律拦下，守住本地优先与“只让天气联网”。
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const WWW = join(ROOT, 'www');

// 源码 index.html 里的 Service Worker 注册片段（index.html 不允许改，原生壳的跳过逻辑在构建时注入到 www/index.html）
const SW_REGISTER = "if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});";
// 原生壳（Capacitor）里资源由 APK 本地提供，不需要也不应该注册 Service Worker；浏览器/PWA 行为保持不变
const SW_REGISTER_NATIVE =
  "if ('serviceWorker' in navigator && !(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform())) navigator.serviceWorker.register('sw.js').catch(() => {});";

function log(message) {
  console.log(`[build-www] ${message}`);
}

function fail(message) {
  console.error(`[build-www] ✗ ${message}`);
  process.exit(1);
}

// 递归收集目录下指定扩展名的文件（返回相对该目录的路径数组，统一用 / 分隔）
function collectFiles(dir, ext) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) out.push(relative(dir, full).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

function copyInto(sourceRoot, targetRoot, relFiles) {
  for (const rel of relFiles) {
    const target = join(targetRoot, rel);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(sourceRoot, rel), target);
  }
  return relFiles.length;
}

function patchIndexHtml() {
  const source = join(ROOT, 'index.html');
  const target = join(WWW, 'index.html');
  let html = readFileSync(source, 'utf8');
  if (!html.includes(SW_REGISTER)) {
    fail('index.html 里找不到 Service Worker 注册代码（可能被改动过），无法注入原生壳跳过逻辑');
  }
  html = html.replace(SW_REGISTER, SW_REGISTER_NATIVE);
  writeFileSync(target, html, 'utf8');
}

// 自检：与 tests/t231.mjs 第 4 条相同的外部域名规则（先去掉行注释再匹配）。
// T-255：只放行 Open-Meteo 天气接口；本地开发地址照旧放行，其它外部域名一律报错。
const ALLOWED_EXTERNAL_HOSTS = new Set(['localhost', '127.0.0.1', 'api.open-meteo.com']);

function externalHosts(src) {
  const clean = src.replace(/\/\/.*$/gm, '');
  const hosts = [];
  for (const match of clean.matchAll(/https?:\/\/[^\s"'`)<]+/g)) {
    try {
      hosts.push(new URL(match[0]).hostname);
    } catch {
      // 片段不是完整 URL，交由构建自检拦截
    }
  }
  return hosts;
}

function assertSelfContained(relFiles) {
  const bad = [];
  for (const rel of relFiles) {
    const src = readFileSync(join(WWW, rel), 'utf8');
    for (const host of externalHosts(src)) {
      if (!ALLOWED_EXTERNAL_HOSTS.has(host)) bad.push(`${rel}: ${host}`);
    }
  }
  if (bad.length) fail(`产物引用了未放行的外部域名（只允许 api.open-meteo.com）：\n  ${bad.join('\n  ')}`);
}

async function bundle(entry, outfile) {
  const entryPoint = join(ROOT, 'native', entry);
  if (!existsSync(entryPoint)) fail(`缺少原生模块 native/${entry}`);
  await build({
    entryPoints: [entryPoint],
    outfile: join(WWW, 'js', outfile),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    minify: true,
    legalComments: 'none',
    target: ['es2018'],
    logLevel: 'warning',
  });
}

async function main() {
  // 1) 清空并重建 www/
  rmSync(WWW, { recursive: true, force: true });
  mkdirSync(join(WWW, 'js'), { recursive: true });

  // 2) 复制静态资源：js/**/*.js、css/**/*.css、icons/*.png、manifest.webmanifest、index.html（注入 SW 跳过逻辑）
  const jsFiles = copyInto(join(ROOT, 'js'), join(WWW, 'js'), collectFiles(join(ROOT, 'js'), '.js'));
  const cssFiles = copyInto(join(ROOT, 'css'), join(WWW, 'css'), collectFiles(join(ROOT, 'css'), '.css'));
  const iconFiles = collectFiles(join(ROOT, 'icons'), '.png');
  mkdirSync(join(WWW, 'icons'), { recursive: true });
  for (const rel of iconFiles) copyFileSync(join(ROOT, 'icons', rel), join(WWW, 'icons', rel));
  for (const file of ['manifest.webmanifest', 'index.html']) {
    if (file === 'index.html') patchIndexHtml();
    else copyFileSync(join(ROOT, file), join(WWW, file));
  }

  // 3) 打包原生模块（esbuild 会把 @capacitor/preferences / @capacitor/app 一并打进去）
  await bundle('bridge.js', 'native-bridge.js');
  await bundle('back-button.js', 'back-button.js');
  await bundle('notifications.js', 'notifications.js');
  await bundle('geo.js', 'geo.js');

  // 4) 自检：关键产物不得引用外部域名（规则与 tests/t231.mjs 第 4 条一致）
  assertSelfContained(['index.html', 'js/app.js', 'js/storage.js', 'js/native-bridge.js', 'js/notifications.js', 'js/geo.js', 'js/weather.js', 'js/reminders.js', 'manifest.webmanifest']);

  const bundleNames = ['native-bridge.js', 'back-button.js', 'notifications.js', 'geo.js'];
  const totalFiles = jsFiles + cssFiles + iconFiles.length + 2 + bundleNames.length; // + manifest、index.html、四个 bundle
  const sizeOf = (rel) => statSync(join(WWW, rel)).size;
  log(`完成：www/ 共 ${totalFiles} 个文件`);
  log(`  index.html（原生壳跳过 Service Worker）、manifest.webmanifest`);
  log(`  js/ ${jsFiles} 个源文件 + native-bridge.js（${(sizeOf('js/native-bridge.js') / 1024).toFixed(1)} KB）+ back-button.js（${(sizeOf('js/back-button.js') / 1024).toFixed(1)} KB）+ notifications.js（${(sizeOf('js/notifications.js') / 1024).toFixed(1)} KB）+ geo.js（${(sizeOf('js/geo.js') / 1024).toFixed(1)} KB）`);
  log(`  css/ ${cssFiles} 个、icons/ ${iconFiles.length} 个 png`);
  log('  未复制：sw.js、tests/、runs/、scripts/、node_modules/、android/');
}

try {
  await main();
} catch (error) {
  fail(error && error.stack ? error.stack : String(error));
}
