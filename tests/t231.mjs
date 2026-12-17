// T-231 离线 APK 打包：scripts/build-apk.mjs 产出 dist/qingji.apk（Capacitor 壳 + www 静态资源），壳内带原生存储桥
import { suite, test, finish, assert, eq } from './harness.mjs';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const APK = join(ROOT, 'dist', 'qingji.apk');

suite('T-231', '离线 APK 打包');

function findAapt2() {
  const base = process.env.ANDROID_HOME || join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
  const bt = join(base, 'build-tools');
  if (!existsSync(bt)) return null;
  const versions = readdirSync(bt).filter((d) => existsSync(join(bt, d, 'aapt2.exe'))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return versions.length ? join(bt, versions[versions.length - 1], 'aapt2.exe') : null;
}
function findJar() {
  const candidates = [process.env.JAVA_HOME, 'C:\\Users\\29359\\.jdks\\openjdk-21.0.2', 'C:\\Users\\29359\\.jdks\\ms-17.0.18'].filter(Boolean);
  for (const home of candidates) {
    const jar = join(home, 'bin', 'jar.exe');
    if (existsSync(jar)) return jar;
  }
  return null;
}

await test('1', 'dist/qingji.apk 存在且大于 1MB', () => {
  assert(existsSync(APK), `missing ${APK}`);
  assert(statSync(APK).size > 1024 * 1024, `size ${statSync(APK).size}`);
});

await test('2', 'APK 包名 com.qingji.app、有应用名与启动 Activity、支持离线（无网络权限）', () => {
  const aapt2 = findAapt2();
  assert(aapt2, 'aapt2 not found');
  const out = execFileSync(aapt2, ['dump', 'badging', APK], { encoding: 'utf8' });
  assert(/^package: name='com\.qingji\.app'/m.test(out), `package line: ${out.split('\n')[0]}`);
  assert(/^application-label(-[a-zA-Z-]+)?:'.+'/m.test(out), 'has label');
  assert(/^launchable-activity: name='[^']+'/m.test(out), 'has launchable activity');
  assert(/^(?:minSdkVersion|sdkVersion):'\d+'/m.test(out), 'has sdkVersion');
  const perms = [...out.matchAll(/^uses-permission: name='([^']+)'/gm)].map((m) => m[1]);
  assert(!perms.some((p) => /INTERNET|ACCESS_NETWORK_STATE/.test(p)), `offline app must not request network: ${perms.join(', ')}`);
});

await test('3', 'APK 内 assets/public 含应用入口与存储层文件（index.html、app.js、storage.js、native-bridge.js），不含测试与源码构建工具', () => {
  const jar = findJar();
  assert(jar, 'jar.exe not found');
  const list = execFileSync(jar, ['tf', APK], { encoding: 'utf8' }).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const f of ['assets/public/index.html', 'assets/public/js/app.js', 'assets/public/js/storage.js', 'assets/public/js/native-bridge.js', 'assets/public/css/app.css', 'assets/public/manifest.webmanifest']) {
    assert(list.includes(f), `apk lacks ${f}`);
  }
  assert(!list.some((f) => /assets\/public\/(tests|runs|node_modules|scripts|android)\//.test(f)), 'no dev files in assets/public');
});

await test('4', 'www/ 是自包含的纯静态产物：相对路径引用、无外部域名、native-bridge.js 走 Capacitor Preferences', () => {
  const idx = readFileSync(join(ROOT, 'www', 'index.html'), 'utf8');
  assert(/<script[^>]+type="module"[^>]+src="\.?\/?js\/app\.js"/.test(idx) || /src="\.\.?\/js\/app\.js"/.test(idx), 'index.html loads js/app.js via relative path');
  const files = ['index.html', 'js/app.js', 'js/storage.js', 'js/native-bridge.js', 'sw.js', 'manifest.webmanifest'];
  for (const f of files) {
    if (!existsSync(join(ROOT, 'www', f))) continue;
    const src = readFileSync(join(ROOT, 'www', f), 'utf8');
    assert(!/https?:\/\/(?!localhost|127\.0\.0\.1)/.test(src.replace(/\/\/.*$/gm, '')), `${f} references an external URL`);
  }
  const bridge = readFileSync(join(ROOT, 'www', 'js', 'native-bridge.js'), 'utf8');
  assert(/Preferences/.test(bridge), 'bridge uses Capacitor Preferences');
});

await test('5', 'capacitor.config.json：appId com.qingji.app、webDir www、Android 不使用混合内容/明文流量；android/ 工程已生成', () => {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'capacitor.config.json'), 'utf8'));
  eq(cfg.appId, 'com.qingji.app', 'appId');
  eq(cfg.webDir, 'www', 'webDir');
  const manifest = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  assert(manifest.includes('com.qingji.app'), 'manifest package');
  const manifestSrc = existsSync(join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml')) ? manifest : '';
  assert(!/usesCleartextTraffic="true"/.test(manifestSrc), 'no cleartext traffic');
  const strings = readFileSync(join(ROOT, 'android', 'app', 'src', 'main', 'res', 'values', 'strings.xml'), 'utf8');
  assert(strings.includes('轻记'), 'app name 轻记 in strings.xml');
});

await test('6', 'package.json 有 build:apk 脚本；.gitignore 忽略 node_modules、Gradle 构建缓存与中间产物 www/，但不忽略 dist/（APK 是交付物）；dist 旁有 INSTALL.md 安装说明', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert(typeof pkg.scripts['build:apk'] === 'string', 'scripts.build:apk');
  const gi = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  for (const pat of ['node_modules', 'android/app/build', 'android/.gradle', 'www/']) assert(gi.includes(pat), `.gitignore has ${pat}`);
  assert(!/^\/?dist\/?\s*$/m.test(gi), 'dist/ must not be ignored');
  assert(existsSync(join(ROOT, 'dist', 'INSTALL.md')), 'dist/INSTALL.md');
});
finish();
